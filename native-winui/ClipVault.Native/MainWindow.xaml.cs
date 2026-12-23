using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using ClipEcosystem.Core;
using ClipEcosystem.Core.Data;
using ClipEcosystem.Core.Ipc;
using ClipEcosystem.Core.Services;
using ClipPro.Engine.Bridge;
using ClipVault.Native.Host;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Media.Imaging;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using Windows.Graphics;
using Windows.Storage.Streams;
using WinRT.Interop;

namespace ClipVault.Native;

public sealed partial class MainWindow : Window
{
    private const int DwmwaUseImmersiveDarkMode = 20;
    private const string AutoLaunchRegKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string AutoLaunchValueName = "ClipVault";

    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr hWnd);

    private readonly bool _selfTest;
    private readonly string? _reportPath;
    private readonly string? _screenshotPath;
    private readonly WorkspacePaths _paths;
    private readonly ClipEcosystemStore _store;
    private readonly ClipVaultEngineClient _engine;
    private readonly ClipIpcBus _ipc;
    private readonly MatureEditorBridge _editorBridge = new();
    private readonly UpdateDownloader _updater;
    private readonly string _updatesDir;
    private readonly string _baseUrl;
    private readonly Uri _baseUri;
    private bool _engineHealthy;
    private bool _selfTestStarted;

    public MainWindow(bool selfTest = false, string? reportPath = null, string? screenshotPath = null)
    {
        _selfTest = selfTest;
        _reportPath = reportPath;
        _screenshotPath = screenshotPath;

        InitializeComponent();

        // Standard native Windows 11 title bar (zero duplicated chrome)
        ExtendsContentIntoTitleBar = false;
        Title = "ClipVault · 短视频知识策展工作台";

        var icoPath = Path.Combine(AppContext.BaseDirectory, "Assets", "icon.ico");
        if (File.Exists(icoPath)) AppWindow.SetIcon(icoPath);
        var pngPath = Path.Combine(AppContext.BaseDirectory, "Assets", "icon.png");
        if (File.Exists(pngPath)) LoadingIcon.Source = new BitmapImage(new Uri(pngPath));

        AppWindow.Resize(new SizeInt32(1440, 920));
        CenterOnDisplay();
        if (AppWindow.Presenter is OverlappedPresenter presenter)
        {
            presenter.IsResizable = true;
            presenter.IsMaximizable = true;
        }
        ApplyTitleBarDarkMode(isDark: true);

        _paths = WorkspaceLocator.Resolve();
        _paths.EnsureClipProDirectories();
        _store = new ClipEcosystemStore(_paths);
        _store.EnsureSharedTables();
        _engine = new ClipVaultEngineClient(_paths.ClipVaultPort);
        _ipc = new ClipIpcBus();

        _baseUrl = $"http://127.0.0.1:{_paths.ClipVaultPort}";
        _baseUri = new Uri(_baseUrl);

        var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        _updatesDir = Path.Combine(localAppData, "ClipVault", "updates");
        _updater = new UpdateDownloader(_updatesDir, payload =>
        {
            DispatcherQueue.TryEnqueue(() => PostEvent("update-download-progress", payload));
        });

        _ipc.MessageReceived += msg =>
        {
            DispatcherQueue.TryEnqueue(() =>
            {
                if (msg.Type == "FocusClipVault")
                {
                    RestoreAndFocus();
                }
            });
        };
        if (!_selfTest) _ipc.StartListening();

        Closed += (_, _) =>
        {
            _updater.Cancel();
            _ipc.Dispose();
            _engine.Dispose();
        };

        _ = BootstrapAsync();
    }

    private void CenterOnDisplay()
    {
        try
        {
            var area = DisplayArea.GetFromWindowId(AppWindow.Id, DisplayAreaFallback.Primary);
            var x = area.WorkArea.X + (area.WorkArea.Width - 1440) / 2;
            var y = area.WorkArea.Y + (area.WorkArea.Height - 920) / 2;
            AppWindow.Move(new PointInt32(Math.Max(area.WorkArea.X, x), Math.Max(area.WorkArea.Y, y)));
        }
        catch { }
    }

    private void RestoreAndFocus()
    {
        try
        {
            if (AppWindow.Presenter is OverlappedPresenter p && p.State == OverlappedPresenterState.Minimized)
                p.Restore();
            Activate();
            var hwnd = WindowNative.GetWindowHandle(this);
            SetForegroundWindow(hwnd);
        }
        catch { }
    }

    private void ApplyTitleBarDarkMode(bool isDark)
    {
        try
        {
            var hwnd = WindowNative.GetWindowHandle(this);
            int val = isDark ? 1 : 0;
            DwmSetWindowAttribute(hwnd, DwmwaUseImmersiveDarkMode, ref val, sizeof(int));
        }
        catch { }
    }

    private async Task BootstrapAsync()
    {
        try
        {
            _engineHealthy = await _engine.IsHealthyAsync();
            if (!_engineHealthy)
            {
                var appRoot = FindClipVaultAppRoot();
                if (!string.IsNullOrEmpty(appRoot))
                {
                    _engineHealthy = await _engine.EnsureEngineRunningAsync(appRoot, dataDir: _paths.DataDir);
                }
            }

            if (!_engineHealthy)
            {
                SelfTestLog.Errors.Add($"无法在端口 {_paths.ClipVaultPort} 启动本地 ClipVault 后端服务");
                if (_selfTest)
                {
                    await FinishSelfTestReportAsync(ok: false, new Dictionary<string, object?> { ["error"] = "backend_unreachable" });
                    return;
                }
                return;
            }

            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var userDataFolder = Path.Combine(localAppData, "ClipVault", "WebView2Main");
            Directory.CreateDirectory(userDataFolder);

            var env = await CoreWebView2Environment.CreateWithOptionsAsync(null, userDataFolder, null);
            await AppWebView.EnsureCoreWebView2Async(env);

            var core = AppWebView.CoreWebView2;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.AreBrowserAcceleratorKeysEnabled = true;
            core.Settings.AreDevToolsEnabled = true;

            await core.AddScriptToExecuteOnDocumentCreatedAsync(DesktopBridgeScript.Build());

            core.WebMessageReceived += OnWebMessageReceived;
            core.NewWindowRequested += OnNewWindowRequested;
            core.NavigationStarting += OnNavigationStarting;
            core.NavigationCompleted += OnNavigationCompleted;

            core.Navigate(_baseUrl);
        }
        catch (Exception ex)
        {
            SelfTestLog.RecordException(ex);
            if (_selfTest)
            {
                await FinishSelfTestReportAsync(ok: false, new Dictionary<string, object?> { ["error"] = ex.Message });
            }
        }
    }

    private void OnNewWindowRequested(CoreWebView2 sender, CoreWebView2NewWindowRequestedEventArgs args)
    {
        args.Handled = true;
        OpenExternalSafe(args.Uri);
    }

    private void OnNavigationStarting(CoreWebView2 sender, CoreWebView2NavigationStartingEventArgs args)
    {
        if (string.IsNullOrWhiteSpace(args.Uri)) return;
        if (!Uri.TryCreate(args.Uri, UriKind.Absolute, out var uri))
        {
            args.Cancel = true;
            return;
        }
        if (uri.Scheme is "http" or "https")
        {
            if (!string.Equals(uri.Authority, _baseUri.Authority, StringComparison.OrdinalIgnoreCase) ||
                !string.Equals(uri.Scheme, _baseUri.Scheme, StringComparison.OrdinalIgnoreCase))
            {
                args.Cancel = true;
                OpenExternalSafe(args.Uri);
            }
        }
    }

    private void OnNavigationCompleted(CoreWebView2 sender, CoreWebView2NavigationCompletedEventArgs args)
    {
        LoadingOverlay.Visibility = Visibility.Collapsed;
        AppWebView.Focus(FocusState.Programmatic);

        if (_selfTest && !_selfTestStarted)
        {
            _selfTestStarted = true;
            _ = RunSelfTestAsync();
        }
    }

    private async void OnWebMessageReceived(CoreWebView2 sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        try
        {
            using var doc = JsonDocument.Parse(args.WebMessageAsJson);
            var root = doc.RootElement;
            if (!root.TryGetProperty("kind", out var kindEl)) return;
            var kind = kindEl.GetString();

            if (kind == "theme")
            {
                var theme = root.TryGetProperty("theme", out var tEl) ? tEl.GetString() : "";
                ApplyTitleBarDarkMode(string.Equals(theme, "starry-obsidian", StringComparison.OrdinalIgnoreCase));
                return;
            }

            if (kind != "rpc") return;
            var id = root.TryGetProperty("id", out var idEl) ? idEl.GetInt32() : 0;
            var method = root.TryGetProperty("method", out var mEl) ? mEl.GetString() ?? "" : "";
            var argsEl = root.TryGetProperty("args", out var aEl) ? aEl.Clone() : default;

            try
            {
                var result = await DispatchRpcAsync(method, argsEl);
                PostReply(id, ok: true, result: result, error: null);
            }
            catch (Exception ex)
            {
                PostReply(id, ok: false, result: null, error: ex.Message);
            }
        }
        catch { }
    }

    private async Task<object?> DispatchRpcAsync(string method, JsonElement args)
    {
        switch (method)
        {
            case "getAppInfo":
                return new
                {
                    version = GetAppVersion(),
                    isPackaged = false,
                    isPortable = false,
                    dataDir = _paths.DataDir,
                    distilleryDir = _paths.DistilleryDir,
                    baseUrl = _baseUrl,
                };

            case "openDataDir":
                if (Directory.Exists(_paths.DataDir))
                    Process.Start(new ProcessStartInfo("explorer.exe", $"\"{_paths.DataDir}\"") { UseShellExecute = true });
                return true;

            case "revealPath":
                return RevealPathSafe(GetString(args, "targetPath"));

            case "openExternal":
                return OpenExternalSafe(GetString(args, "url"));

            case "showNotification":
                return true;

            case "getAutoLaunch":
                return GetAutoLaunch();

            case "setAutoLaunch":
                return SetAutoLaunch(GetBool(args, "enabled"));

            case "openPlatformLogin":
            {
                var pid = GetString(args, "platformId");
                var url = GetString(args, "loginUrl");
                var name = GetString(args, "displayName");
                var authDir = Path.Combine(_paths.DataDir, "auth");
                var loginWin = new PlatformLoginWindow(pid, url, name, authDir, _paths.ClipVaultPort);
                loginWin.Activate();
                return await loginWin.CompletionTask;
            }

            case "captureRect":
                return await CaptureRectAsync(args);

            case "downloadUpdate":
            {
                var url = GetString(args, "url");
                var filename = GetString(args, "filename");
                var version = GetString(args, "version");
                var routeMode = GetString(args, "routeMode");
                if (string.IsNullOrWhiteSpace(routeMode))
                    routeMode = GetBool(args, "useMirror") ? "mirror" : "auto";
                var expectedSha = GetString(args, "expectedSha256");
                return await _updater.DownloadAsync(url, filename, version, routeMode, expectedSha);
            }

            case "cancelUpdateDownload":
                _updater.Cancel();
                return true;

            case "switchUpdateRoute":
                _updater.SwitchRoute();
                return true;

            case "installDownloadedUpdate":
            {
                var fp = GetString(args, "filePath");
                var (ok, err) = _updater.LaunchInstaller(fp);
                if (!ok) return new { ok = false, error = err };
                _ = Task.Delay(350).ContinueWith(_ =>
                {
                    DispatcherQueue.TryEnqueue(() => Application.Current.Exit());
                });
                return new { ok = true, launching = true };
            }

            case "clippro.detectEditors":
                return _editorBridge.DetectInstalledEditors(_paths);

            case "clippro.prepareHandoff":
            {
                var videoId = GetLong(args, "videoId");
                var editorId = GetString(args, "editorId");
                var video = _store.GetVideoById(videoId);
                if (video == null) return new { ok = false, error = "未找到指定视频" };
                return _editorBridge.PrepareHandoffWorkspace(video, _paths, _store, editorId);
            }

            case "clippro.launchEditor":
            {
                var editorId = GetString(args, "editorId");
                var workspaceDir = GetString(args, "workspaceDir");
                var ed = _editorBridge.DetectInstalledEditors(_paths)
                    .FirstOrDefault(e => string.Equals(e.Id, editorId, StringComparison.OrdinalIgnoreCase));
                if (ed == null) return false;
                return _editorBridge.LaunchEditor(ed, string.IsNullOrWhiteSpace(workspaceDir) ? null : workspaceDir);
            }

            case "clippro.openDesktop":
            {
                var tab = GetString(args, "tab");
                return await OpenOrFocusClipProDesktopAsync(string.IsNullOrWhiteSpace(tab) ? "ideas" : tab);
            }

            default:
                throw new NotSupportedException($"Unknown bridge method: {method}");
        }
    }

    private async Task<object?> CaptureRectAsync(JsonElement args)
    {
        if (AppWebView.CoreWebView2 == null) return null;
        var width = GetDouble(args, "width");
        var height = GetDouble(args, "height");
        if (width < 24 || height < 24) return null;

        // CRITICAL: Never use CDP Page.captureScreenshot with clip.scale < 1 on WebView2!
        // Chromium's CDP clip-scale mutates Blink's pageScaleFactor and can leave the entire
        // WebView2 stuck shrunk at ~52% in the top-left corner.
        // CoreWebView2.CapturePreviewAsync reads the compositor surface passively with ZERO
        // viewport/scale side effects; DesktopBridgeScript crops & downscales the exact rect in JS.
        using var mem = new InMemoryRandomAccessStream();
        await AppWebView.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Jpeg, mem);
        mem.Seek(0);
        var size = (uint)mem.Size;
        if (size == 0) return null;
        using var reader = new DataReader(mem);
        await reader.LoadAsync(size);
        var bytes = new byte[size];
        reader.ReadBytes(bytes);

        return new
        {
            fullFrame = true,
            mime = "image/jpeg",
            dataBase64 = Convert.ToBase64String(bytes),
        };
    }

    private bool RevealPathSafe(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return false;
        try
        {
            var abs = Path.GetFullPath(raw.Trim());
            var allowedRoots = new[]
            {
                _paths.DataDir,
                _paths.MediaDir,
                _paths.DistilleryDir,
                _paths.ClipProDir,
                _updatesDir,
            };
            bool inside = allowedRoots.Any(r =>
            {
                var norm = Path.GetFullPath(r).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
                return abs.Equals(Path.GetFullPath(r), StringComparison.OrdinalIgnoreCase) ||
                       abs.StartsWith(norm, StringComparison.OrdinalIgnoreCase);
            });
            if (!inside || (!File.Exists(abs) && !Directory.Exists(abs))) return false;
            if (Directory.Exists(abs))
                Process.Start(new ProcessStartInfo("explorer.exe", $"\"{abs}\"") { UseShellExecute = true });
            else
                Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{abs}\"") { UseShellExecute = true });
            return true;
        }
        catch { return false; }
    }

    private static bool OpenExternalSafe(string? url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return false;
        if (uri.Scheme is not ("http" or "https")) return false;
        try
        {
            Process.Start(new ProcessStartInfo(uri.AbsoluteUri) { UseShellExecute = true });
            return true;
        }
        catch { return false; }
    }

    private static bool GetAutoLaunch()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(AutoLaunchRegKey, false);
            return key?.GetValue(AutoLaunchValueName) is string s && !string.IsNullOrWhiteSpace(s);
        }
        catch { return false; }
    }

    private static bool SetAutoLaunch(bool enabled)
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(AutoLaunchRegKey, true);
            if (key == null) return false;
            if (enabled)
            {
                var exe = Environment.ProcessPath;
                if (string.IsNullOrWhiteSpace(exe)) return false;
                key.SetValue(AutoLaunchValueName, $"\"{exe}\" --hidden");
            }
            else
            {
                key.DeleteValue(AutoLaunchValueName, false);
            }
            return GetAutoLaunch();
        }
        catch { return false; }
    }

    private void PostReply(int id, bool ok, object? result, string? error)
    {
        try
        {
            var json = JsonSerializer.Serialize(new { kind = "reply", id, ok, result, error });
            AppWebView.CoreWebView2?.PostWebMessageAsJson(json);
        }
        catch { }
    }

    private void PostEvent(string eventName, object payload)
    {
        try
        {
            var json = JsonSerializer.Serialize(new { kind = "event", @event = eventName, payload });
            AppWebView.CoreWebView2?.PostWebMessageAsJson(json);
        }
        catch { }
    }

    private string GetAppVersion()
    {
        var appRoot = FindClipVaultAppRoot();
        if (!string.IsNullOrEmpty(appRoot))
        {
            try
            {
                var pkg = Path.Combine(appRoot, "package.json");
                if (File.Exists(pkg))
                {
                    using var doc = JsonDocument.Parse(File.ReadAllText(pkg));
                    if (doc.RootElement.TryGetProperty("version", out var vEl) && vEl.ValueKind == JsonValueKind.String)
                        return vEl.GetString() ?? "3.6.2";
                }
            }
            catch { }
        }
        return "3.6.2";
    }

    private static string? FindClipVaultAppRoot()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        for (int i = 0; i < 10 && dir != null; i++)
        {
            var serverMjs = Path.Combine(dir.FullName, "app", "src", "server", "server.mjs");
            if (File.Exists(serverMjs)) return Path.Combine(dir.FullName, "app");
            dir = dir.Parent;
        }
        return null;
    }

    private async Task<object> OpenOrFocusClipProDesktopAsync(string tab)
    {
        try
        {
            var focused = await ClipIpcBus.SendToPipeAsync(
                "ClipPro.Desktop.Bus.v1",
                new ClipIpcMessage { Type = "FocusClipPro", Payload = tab },
                timeoutMs: 650);
            if (focused) return new { ok = true, focused = true, launched = false };
        }
        catch { }

        var exe = FindClipProDesktopExe();
        if (string.IsNullOrWhiteSpace(exe) || !File.Exists(exe))
        {
            return new { ok = false, error = "未找到 ClipPro.Desktop.exe，请先完成构建" };
        }

        try
        {
            var args = string.IsNullOrWhiteSpace(tab) ? string.Empty : $"--tab={tab}";
            Process.Start(new ProcessStartInfo(exe, args)
            {
                WorkingDirectory = Path.GetDirectoryName(exe) ?? string.Empty,
                UseShellExecute = true,
            });
            return new { ok = true, focused = false, launched = true, exe };
        }
        catch (Exception ex)
        {
            return new { ok = false, error = ex.Message };
        }
    }

    private static string? FindClipProDesktopExe()
    {
        var envExe = Environment.GetEnvironmentVariable("CLIPPRO_DESKTOP_EXE");
        if (!string.IsNullOrWhiteSpace(envExe) && File.Exists(envExe)) return envExe;

        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        for (int i = 0; i < 10 && dir != null; i++)
        {
            var sibling = Path.Combine(dir.FullName, "ClipPro", "src", "ClipPro.Desktop", "bin", "Release", "net8.0-windows10.0.19041.0", "win-x64", "ClipPro.Desktop.exe");
            if (File.Exists(sibling)) return sibling;
            var siblingDbg = Path.Combine(dir.FullName, "ClipPro", "src", "ClipPro.Desktop", "bin", "Debug", "net8.0-windows10.0.19041.0", "win-x64", "ClipPro.Desktop.exe");
            if (File.Exists(siblingDbg)) return siblingDbg;
            dir = dir.Parent;
        }
        return null;
    }

    private async Task RunSelfTestAsync()
    {
        var report = new Dictionary<string, object?>
        {
            ["ok"] = false,
            ["base_url"] = _baseUrl,
            ["data_dir"] = _paths.DataDir,
            ["resolved_via"] = _paths.ResolvedVia,
            ["engine_healthy"] = _engineHealthy,
            ["bridge_ok"] = false,
            ["capture_rect_ok"] = false,
            ["original_ui_markers_ok"] = false,
            ["video_cards_rendered"] = 0,
        };

        try
        {
            // Wait for React #root hydration (up to 5s)
            bool hydrated = false;
            for (int i = 0; i < 25; i++)
            {
                var check = await AppWebView.CoreWebView2.ExecuteScriptAsync(
                    "Boolean(document.querySelector('[data-tour=\"creator-zone\"]') && document.querySelectorAll('article').length > 0)");
                if (string.Equals(check?.Trim(), "true", StringComparison.OrdinalIgnoreCase))
                {
                    hydrated = true;
                    break;
                }
                await Task.Delay(200);
            }

            // Wait a tiny beat for covers/animations to settle before screenshot
            await Task.Delay(500);

            var testJs = """
            (async () => {
              const out = {
                isDesktop: Boolean(window.clipvaultDesktop && window.clipvaultDesktop.isDesktop),
                appInfo: null,
                markers: {
                  creatorZone: Boolean(document.querySelector('[data-tour="creator-zone"]')),
                  compoundStudio: Boolean(document.querySelector('[data-tour="compound-studio"]')),
                  distilleryPool: Boolean(document.querySelector('[data-tour="distillery-pool"]')),
                  aiEditingEntry: Boolean(document.querySelector('[data-tour="ai-editing-entry"]')),
                },
                videoCardsRendered: document.querySelectorAll('article').length,
                theme: document.documentElement.dataset.theme || '',
                captureRect: null,
                captureMs: 0,
              };
              try {
                out.appInfo = await window.clipvaultDesktop.getAppInfo();
              } catch (e) {
                out.appInfoError = String(e);
              }
              try {
                const t0 = performance.now();
                const cap = await window.clipvaultDesktop.captureRect({ left: 80, top: 80, width: 320, height: 200 });
                out.captureMs = Math.round(performance.now() - t0);
                out.captureRect = cap
                  ? { width: cap.width, height: cap.height, byteLength: cap.bgra ? cap.bgra.byteLength : 0 }
                  : null;
              } catch (e) {
                out.captureError = String(e);
              }
              return JSON.stringify(out);
            })()
            """;

            // ExecuteScriptAsync doesn't await top-level Promise directly; bridge via a global slot and poll
            await AppWebView.CoreWebView2.ExecuteScriptAsync($"window.__cvSelfTestDone = false; window.__cvSelfTestResult = null; ({testJs}).then(r => {{ window.__cvSelfTestResult = r; window.__cvSelfTestDone = true; }}).catch(e => {{ window.__cvSelfTestResult = JSON.stringify({{ err: String(e) }}); window.__cvSelfTestDone = true; }});");
            string resultJson = "{}";
            for (int i = 0; i < 40; i++)
            {
                var done = await AppWebView.CoreWebView2.ExecuteScriptAsync("window.__cvSelfTestDone === true");
                if (string.Equals(done?.Trim(), "true", StringComparison.OrdinalIgnoreCase))
                {
                    var wrapped = await AppWebView.CoreWebView2.ExecuteScriptAsync("window.__cvSelfTestResult");
                    resultJson = JsonSerializer.Deserialize<string>(wrapped) ?? "{}";
                    break;
                }
                await Task.Delay(150);
            }

            using var doc = JsonDocument.Parse(resultJson);
            var r = doc.RootElement;
            bool isDesktop = r.TryGetProperty("isDesktop", out var idEl) && idEl.ValueKind == JsonValueKind.True;
            bool appInfoOk = r.TryGetProperty("appInfo", out var aiEl) && aiEl.ValueKind == JsonValueKind.Object;
            int cards = r.TryGetProperty("videoCardsRendered", out var cEl) ? cEl.GetInt32() : 0;
            bool markersOk = false;
            if (r.TryGetProperty("markers", out var mkEl) && mkEl.ValueKind == JsonValueKind.Object)
            {
                markersOk =
                    mkEl.GetProperty("creatorZone").GetBoolean() &&
                    mkEl.GetProperty("compoundStudio").GetBoolean() &&
                    mkEl.GetProperty("distilleryPool").GetBoolean() &&
                    mkEl.GetProperty("aiEditingEntry").GetBoolean();
            }
            bool capOk = false;
            if (r.TryGetProperty("captureRect", out var cpEl) && cpEl.ValueKind == JsonValueKind.Object)
            {
                int cw = cpEl.GetProperty("width").GetInt32();
                int ch = cpEl.GetProperty("height").GetInt32();
                int bl = cpEl.GetProperty("byteLength").GetInt32();
                capOk = cw > 0 && ch > 0 && bl == cw * ch * 4;
                report["capture_rect_detail"] = new { width = cw, height = ch, byte_length = bl, ms = r.TryGetProperty("captureMs", out var msEl) ? msEl.GetInt32() : -1 };
            }

            report["hydrated"] = hydrated;
            report["bridge_ok"] = isDesktop && appInfoOk;
            report["original_ui_markers_ok"] = markersOk;
            report["video_cards_rendered"] = cards;
            report["theme"] = r.TryGetProperty("theme", out var thEl) ? thEl.GetString() : "";
            report["capture_rect_ok"] = capOk;

            if (!string.IsNullOrWhiteSpace(_screenshotPath))
            {
                Directory.CreateDirectory(Path.GetDirectoryName(_screenshotPath)!);
                using var mem = new InMemoryRandomAccessStream();
                await AppWebView.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, mem);
                mem.Seek(0);
                using var reader = new DataReader(mem);
                await reader.LoadAsync((uint)mem.Size);
                var bytes = new byte[mem.Size];
                reader.ReadBytes(bytes);
                await File.WriteAllBytesAsync(_screenshotPath, bytes);
                report["screenshot_path"] = _screenshotPath;
                report["screenshot_bytes"] = bytes.Length;
            }

            bool ok = SelfTestLog.Errors.Count == 0 && hydrated && isDesktop && appInfoOk && markersOk && cards > 0 && capOk;
            await FinishSelfTestReportAsync(ok, report);
        }
        catch (Exception ex)
        {
            SelfTestLog.RecordException(ex);
            await FinishSelfTestReportAsync(false, report);
        }
    }

    private async Task FinishSelfTestReportAsync(bool ok, Dictionary<string, object?> report)
    {
        report["ok"] = ok;
        report["errors"] = SelfTestLog.Errors;
        if (!string.IsNullOrWhiteSpace(_reportPath))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_reportPath)!);
            await File.WriteAllTextAsync(_reportPath, JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true }));
        }
        Environment.ExitCode = ok ? 0 : 1;
        Application.Current.Exit();
    }

    private static string GetString(JsonElement el, string prop) =>
        el.ValueKind == JsonValueKind.Object && el.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.String
            ? v.GetString() ?? string.Empty
            : string.Empty;

    private static bool GetBool(JsonElement el, string prop) =>
        el.ValueKind == JsonValueKind.Object && el.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.True;

    private static long GetLong(JsonElement el, string prop) =>
        el.ValueKind == JsonValueKind.Object && el.TryGetProperty(prop, out var v) && v.TryGetInt64(out var l) ? l : 0;

    private static double GetDouble(JsonElement el, string prop) =>
        el.ValueKind == JsonValueKind.Object && el.TryGetProperty(prop, out var v) && v.TryGetDouble(out var d) ? d : 0;
}
