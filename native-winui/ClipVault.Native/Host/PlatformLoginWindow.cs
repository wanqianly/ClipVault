using System.Text;
using System.Text.Json;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.Web.WebView2.Core;
using Windows.Graphics;

namespace ClipVault.Native.Host;

/// <summary>
/// Native WinUI 3 secondary login window hosting a persistent WebView2 profile per platform.
/// Saves Playwright-compatible cookies to {DataDir}\auth\{platformId}_cookies.json upon login detection.
/// </summary>
public sealed class PlatformLoginWindow : Window
{
    private const string ModernUa =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36";

    private static readonly Dictionary<string, string[]> LoginCookieHints = new(StringComparer.OrdinalIgnoreCase)
    {
        ["douyin"] = ["sessionid", "sessionid_ss", "sid_tt", "uid_tt", "passport_csrf_token"],
        ["channels"] = ["sessionid", "wxuin", "finder_username", "uin"],
        ["bilibili"] = ["SESSDATA", "bili_jct", "DedeUserID"],
        ["xiaohongshu"] = ["web_session", "a1", "id_token"],
        ["kuaishou"] = ["passToken", "userId", "kuaishou.server.web_st"],
        ["youtube"] = ["SAPISID", "SID", "HSID", "__Secure-3PSID", "__Secure-1PSID"],
    };

    private static readonly Dictionary<string, string> PlatformDomains = new(StringComparer.OrdinalIgnoreCase)
    {
        ["douyin"] = "douyin.com",
        ["channels"] = "weixin.qq.com",
        ["bilibili"] = "bilibili.com",
        ["xiaohongshu"] = "xiaohongshu.com",
        ["kuaishou"] = "kuaishou.com",
        ["youtube"] = "youtube.com",
    };

    private static readonly Dictionary<string, string> PlatformLoginUrls = new(StringComparer.OrdinalIgnoreCase)
    {
        ["douyin"] = "https://www.douyin.com/",
        ["channels"] = "https://channels.weixin.qq.com/",
        ["bilibili"] = "https://www.bilibili.com/",
        ["xiaohongshu"] = "https://www.xiaohongshu.com/",
        ["kuaishou"] = "https://www.kuaishou.com/",
        ["youtube"] = "https://www.youtube.com/",
    };

    private static readonly HttpClient SharedHttp = new() { Timeout = TimeSpan.FromSeconds(5) };

    private readonly string _platformId;
    private readonly string _displayName;
    private readonly string _targetUrl;
    private readonly string _domain;
    private readonly string[] _hints;
    private readonly string _authDir;
    private readonly int _port;
    private readonly WebView2 _webView = new();
    private readonly TaskCompletionSource<object> _tcs = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private DispatcherTimer? _pollTimer;
    private bool _settled;
    private bool _polling;

    public Task<object> CompletionTask => _tcs.Task;

    public PlatformLoginWindow(string platformId, string? loginUrl, string? displayName, string authDir, int port)
    {
        _platformId = string.IsNullOrWhiteSpace(platformId) ? "douyin" : platformId.Trim().ToLowerInvariant();
        _displayName = string.IsNullOrWhiteSpace(displayName) ? _platformId : displayName.Trim();
        _targetUrl = !string.IsNullOrWhiteSpace(loginUrl)
            ? loginUrl.Trim()
            : PlatformLoginUrls.GetValueOrDefault(_platformId, "https://www.douyin.com/");
        _domain = PlatformDomains.GetValueOrDefault(_platformId, string.Empty);
        if (string.IsNullOrEmpty(_domain))
        {
            if (Uri.TryCreate(_targetUrl, UriKind.Absolute, out var uri))
                _domain = uri.Host.StartsWith("www.", StringComparison.OrdinalIgnoreCase) ? uri.Host[4..] : uri.Host;
            else
                _domain = "douyin.com";
        }
        _hints = LoginCookieHints.GetValueOrDefault(_platformId, ["sessionid", "sid_tt", "SESSDATA", "web_session"]);
        _authDir = authDir;
        _port = port;

        Title = $"ClipVault 安全登录 · 请在窗口内登录 {_displayName}（完成后将自动保存并关闭）";
        var icoPath = Path.Combine(AppContext.BaseDirectory, "Assets", "icon.ico");
        if (File.Exists(icoPath)) AppWindow.SetIcon(icoPath);
        AppWindow.Resize(new SizeInt32(1120, 780));
        CenterOnDisplay();

        Content = _webView;
        Closed += (_, _) =>
        {
            StopTimer();
            TrySetResult(new
            {
                ok = false,
                connected = false,
                status = "cancelled",
                reason = "登录窗口已关闭，未检测到完整登录态",
            });
        };

        _ = InitializeAsync();
    }

    private void CenterOnDisplay()
    {
        try
        {
            var area = DisplayArea.GetFromWindowId(AppWindow.Id, DisplayAreaFallback.Primary);
            var x = area.WorkArea.X + (area.WorkArea.Width - 1120) / 2;
            var y = area.WorkArea.Y + (area.WorkArea.Height - 780) / 2;
            AppWindow.Move(new PointInt32(Math.Max(area.WorkArea.X, x), Math.Max(area.WorkArea.Y, y)));
        }
        catch { }
    }

    private async Task InitializeAsync()
    {
        try
        {
            var localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var userDataFolder = Path.Combine(localAppData, "ClipVault", "WebView2Auth", _platformId);
            Directory.CreateDirectory(userDataFolder);
            var env = await CoreWebView2Environment.CreateWithOptionsAsync(null, userDataFolder, null);
            await _webView.EnsureCoreWebView2Async(env);
            if (_settled) return;

            _webView.CoreWebView2.Settings.UserAgent = ModernUa;
            _webView.CoreWebView2.Settings.IsStatusBarEnabled = false;
            _webView.CoreWebView2.Navigate(_targetUrl);

            _pollTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(1800) };
            _pollTimer.Tick += async (_, _) => await InspectCookiesAsync();
            _pollTimer.Start();
        }
        catch (Exception ex)
        {
            StopTimer();
            TrySetResult(new
            {
                ok = false,
                connected = false,
                status = "error",
                reason = $"登录窗口初始化失败：{ex.Message}",
            });
            try { Close(); } catch { }
        }
    }

    private async Task InspectCookiesAsync()
    {
        if (_settled || _polling || _webView.CoreWebView2 == null) return;
        _polling = true;
        try
        {
            var allCookies = await _webView.CoreWebView2.CookieManager.GetCookiesAsync(_targetUrl);
            var scoped = allCookies.Where(c => (c.Domain ?? string.Empty).Contains(_domain, StringComparison.OrdinalIgnoreCase)).ToList();
            var names = new HashSet<string>(scoped.Select(c => c.Name), StringComparer.Ordinal);
            var hasAuth = _hints.Any(names.Contains);
            if (hasAuth && scoped.Count >= 3)
            {
                var pwCookies = scoped.Select(c =>
                {
                    var obj = new Dictionary<string, object?>
                    {
                        ["name"] = c.Name,
                        ["value"] = c.Value,
                        ["domain"] = c.Domain,
                        ["path"] = string.IsNullOrEmpty(c.Path) ? "/" : c.Path,
                        ["secure"] = c.IsSecure,
                        ["httpOnly"] = c.IsHttpOnly,
                        ["sameSite"] = c.SameSite switch
                        {
                            CoreWebView2CookieSameSiteKind.Strict => "Strict",
                            CoreWebView2CookieSameSiteKind.None => "None",
                            _ => "Lax",
                        },
                    };
                    if (!c.IsSession && double.IsFinite(c.Expires) && c.Expires > 0)
                    {
                        obj["expires"] = c.Expires;
                    }
                    return obj;
                }).ToList();

                Directory.CreateDirectory(_authDir);
                var authFile = Path.Combine(_authDir, $"{_platformId}_cookies.json");
                var json = JsonSerializer.Serialize(pwCookies, new JsonSerializerOptions { WriteIndented = true });
                await File.WriteAllTextAsync(authFile, json, new UTF8Encoding(false));

                try
                {
                    var body = JsonSerializer.Serialize(new
                    {
                        connected = true,
                        account_label = $"{_displayName}已登录",
                        message = "已通过桌面原生登录窗安全保存登录态",
                    });
                    using var content = new StringContent(body, Encoding.UTF8, "application/json");
                    await SharedHttp.PostAsync($"http://127.0.0.1:{_port}/api/adapters/{Uri.EscapeDataString(_platformId)}/mark-connected", content);
                }
                catch { }

                StopTimer();
                TrySetResult(new
                {
                    ok = true,
                    connected = true,
                    platform = _platformId,
                    account_label = $"{_displayName}已登录",
                    auth_file = authFile,
                    cookie_count = pwCookies.Count,
                });
                Close();
            }
        }
        catch { }
        finally
        {
            _polling = false;
        }
    }

    private void StopTimer()
    {
        if (_pollTimer != null)
        {
            _pollTimer.Stop();
            _pollTimer = null;
        }
    }

    private void TrySetResult(object result)
    {
        if (_settled) return;
        _settled = true;
        _tcs.TrySetResult(result);
    }
}
