using System.Text.Json;
using ClipEcosystem.Core;
using ClipEcosystem.Core.Data;
using ClipEcosystem.Core.Ipc;
using ClipEcosystem.Core.Models;
using ClipEcosystem.Core.Services;
using ClipEcosystem.UI.Theme;
using ClipPro.Engine.Bridge;
using ClipVault.Native.Views;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Windows.System;

namespace ClipVault.Native;

public sealed partial class MainWindow : Window
{
    private enum PageMode { Library, CreatorZone, Distillery, ClipProAssets, Settings }

    private readonly WorkspacePaths _paths;
    private readonly ClipEcosystemStore _store;
    private readonly ClipVaultEngineClient _engine;
    private readonly ClipIpcBus _ipc;
    private readonly MatureEditorBridge _editorBridge = new();
    private readonly bool _selfTest;
    private readonly string? _reportPath;

    private ClipThemeId _themeId = ClipThemeId.LiquidGlass;
    private ClipFxMode _fxMode = ClipFxMode.Smooth;
    private bool _defaultPortraitFit;
    private bool _engineHealthy;

    private PageMode _pageMode = PageMode.Library;
    private readonly VideoQueryFilter _filter = new();
    private VaultOverviewStats _stats = new();
    private List<VideoRecord> _currentVideos = [];
    private VaultLibraryView? _libraryView;
    private ReadingStudioView? _activeStudio;
    private bool _multiSelectMode;
    private TextBox? _searchBox;
    private DispatcherTimer? _toastTimer;

    public MainWindow(bool selfTest = false, string? reportPath = null)
    {
        _selfTest = selfTest;
        _reportPath = reportPath;

        InitializeComponent();
        ExtendsContentIntoTitleBar = true;
        SetTitleBar(TitleBarDragArea);
        SystemBackdrop = new MicaBackdrop();

        // Native window & taskbar icon + title bar emblem
        var icoPath = Path.Combine(AppContext.BaseDirectory, "Assets", "icon.ico");
        if (File.Exists(icoPath)) AppWindow.SetIcon(icoPath);
        var pngPath = Path.Combine(AppContext.BaseDirectory, "Assets", "icon.png");
        if (File.Exists(pngPath)) TitleBarIcon.Source = new BitmapImage(new Uri(pngPath));

        _paths = WorkspaceLocator.Resolve();
        _paths.EnsureClipProDirectories();
        _store = new ClipEcosystemStore(_paths);
        _store.EnsureSharedTables();
        _engine = new ClipVaultEngineClient(_paths.ClipVaultPort);
        _ipc = new ClipIpcBus();

        _ipc.MessageReceived += msg =>
        {
            DispatcherQueue.TryEnqueue(() =>
            {
                if (msg.Type == "AssetChanged")
                {
                    RefreshDataAndUi();
                    ShowToast($"已同步来自 ClipPro 的更新：{msg.Kind}");
                }
                else if (msg.Type == "FocusClipVault")
                {
                    Activate();
                }
            });
        };
        if (!_selfTest) _ipc.StartListening();

        Closed += (_, _) =>
        {
            _activeStudio?.Dispose();
            _ipc.Dispose();
            _engine.Dispose();
        };

        // Ctrl+K search focus
        RootShell.KeyDown += (_, e) =>
        {
            if (e.Key == VirtualKey.K && Microsoft.UI.Input.InputKeyboardSource.GetKeyStateForCurrentThread(VirtualKey.Control).HasFlag(Windows.UI.Core.CoreVirtualKeyStates.Down))
            {
                _searchBox?.Focus(FocusState.Programmatic);
                e.Handled = true;
            }
        };

        ApplyThemeAndRender();
        _ = InitEngineAndMaybeSelfTestAsync();
    }

    private ClipThemePalette Palette => ClipThemePalette.Get(_themeId);

    private async Task InitEngineAndMaybeSelfTestAsync()
    {
        _engineHealthy = await _engine.IsHealthyAsync();
        if (!_engineHealthy && !_selfTest)
        {
            var appRoot = FindClipVaultAppRoot();
            if (!string.IsNullOrEmpty(appRoot))
                _engineHealthy = await _engine.EnsureEngineRunningAsync(appRoot);
        }
        DispatcherQueue.TryEnqueue(() =>
        {
            RenderSidebar();
            if (_selfTest) _ = RunSelfTestAsync();
        });
    }

    private void ApplyThemeAndRender()
    {
        var p = Palette;
        if (Content is FrameworkElement fe) fe.RequestedTheme = p.ElementTheme;
        RootShell.Background = p.BgBrush;
        SidebarBorder.Background = p.SidebarBrush;
        SidebarBorder.BorderBrush = p.BorderBrush;
        TopBarBorder.Background = p.TopbarBrush;
        TopBarBorder.BorderBrush = p.BorderBrush;
        RefreshDataAndUi();
    }

    private void RefreshDataAndUi()
    {
        _stats = _store.GetVaultStats();
        _currentVideos = _store.ListVideos(_filter);
        RenderSidebar();
        RenderTopBar();
        RenderCurrentPage();
    }

    private void RenderSidebar()
    {
        var p = Palette;
        SidebarContent.Children.Clear();

        // Brand + theme dots
        var brandRow = new Grid();
        brandRow.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        brandRow.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var brandLeft = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 9, VerticalAlignment = VerticalAlignment.Center };
        var pngPath = Path.Combine(AppContext.BaseDirectory, "Assets", "icon.png");
        if (File.Exists(pngPath))
        {
            brandLeft.Children.Add(new Border
            {
                Width = 34,
                Height = 34,
                CornerRadius = new CornerRadius(9),
                Child = new Image { Source = new BitmapImage(new Uri(pngPath)), Stretch = Stretch.UniformToFill },
            });
        }
        brandLeft.Children.Add(new StackPanel
        {
            VerticalAlignment = VerticalAlignment.Center,
            Children =
            {
                new TextBlock { Text = "ClipVault", FontSize = 17, FontWeight = FontWeights.Bold, Foreground = p.InkBrush },
                new TextBlock { Text = "短视频知识策展台", FontSize = 10.5, Foreground = p.InkMutedBrush },
            },
        });
        brandRow.Children.Add(brandLeft);
        var themeRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 4, VerticalAlignment = VerticalAlignment.Center };
        foreach (var (tid, dot) in new[] { (ClipThemeId.LiquidGlass, "玻"), (ClipThemeId.WarmPaper, "纸"), (ClipThemeId.StarryObsidian, "夜") })
        {
            var btn = ViewHelpers.BuildPillButton(dot, p, _themeId == tid, () => { _themeId = tid; ApplyThemeAndRender(); }, 10.5);
            btn.Padding = new Thickness(7, 3, 7, 3);
            themeRow.Children.Add(btn);
        }
        Grid.SetColumn(themeRow, 1);
        brandRow.Children.Add(themeRow);
        SidebarContent.Children.Add(brandRow);

        // 3 Featured Cards
        SidebarContent.Children.Add(BuildFeaturedEntry("✨ 重点博主专区", $"{_stats.FollowedCreatorsCount} 位追更 · 堆叠滑轨", _stats.CreatorZoneCount, p.Accent, p.AccentSoft, () => Navigate(PageMode.CreatorZone)));
        SidebarContent.Children.Add(BuildFeaturedEntry("💎 个人沉淀池", "永久笔记 · 删视频不丢", _stats.DistilleryNotesCount, p.Done, p.DoneSoft, () => Navigate(PageMode.Distillery)));
        var cpTotal = _stats.ClipProStats.TemplatesCount + _stats.ClipProStats.FormatsCount + _stats.ClipProStats.MusicAssetsCount + _stats.ClipProStats.ProjectsCount;
        SidebarContent.Children.Add(BuildFeaturedEntry("🎬 ClipPro 资产", "模板 · 格式 · 音乐 · 工程", cpTotal, p.Todo, p.TodoSoft, () => Navigate(PageMode.ClipProAssets)));

        // Queues
        SidebarContent.Children.Add(SectionLabel("收藏队列", p));
        foreach (var (status, label, cnt) in new[]
        {
            ("all", "全部有效收藏", _stats.AllCount),
            ("inbox", "待检阅", _stats.InboxCount),
            ("todo", "待实操", _stats.TodoCount),
            ("done", "已吸收", _stats.DoneCount),
            ("starred", "标星精选", _stats.StarredCount),
            ("trash", "回收站", _stats.TrashCount),
        })
        {
            var active = _pageMode == PageMode.Library && _filter.Status == status;
            SidebarContent.Children.Add(BuildNavRow(label, cnt, active, p, () =>
            {
                _filter.Status = status;
                _filter.CreatorZoneOnly = false;
                Navigate(PageMode.Library);
            }));
        }

        // Platforms
        SidebarContent.Children.Add(SectionLabel("平台筛选", p));
        var platWrap = new StackPanel { Spacing = 3 };
        foreach (var pid in new[] { "all", "douyin", "channels", "bilibili", "xiaohongshu", "kuaishou", "youtube" })
        {
            var cnt = pid == "all" ? _stats.AllCount : _stats.Platforms.GetValueOrDefault(pid);
            if (pid != "all" && cnt == 0 && _filter.Platform != pid) continue;
            var label = pid == "all" ? "全部平台" : ViewHelpers.PlatformLabel(pid);
            var active = _pageMode == PageMode.Library && _filter.Platform == pid;
            platWrap.Children.Add(BuildNavRow(label, cnt, active, p, () => { _filter.Platform = pid; Navigate(PageMode.Library); }));
        }
        SidebarContent.Children.Add(platWrap);

        // Top categories
        if (_stats.Categories.Count > 0)
        {
            SidebarContent.Children.Add(SectionLabel("高频领域", p));
            foreach (var (cat, cnt) in _stats.Categories.Take(6))
            {
                var active = _pageMode == PageMode.Library && _filter.Category == cat;
                SidebarContent.Children.Add(BuildNavRow(cat, cnt, active, p, () =>
                {
                    _filter.Category = active ? "all" : cat;
                    Navigate(PageMode.Library);
                }));
            }
        }

        // Footer actions
        SidebarContent.Children.Add(new Border { Height = 1, Background = p.BorderBrush, Margin = new Thickness(0, 6, 0, 4) });
        SidebarContent.Children.Add(new TextBlock
        {
            Text = _engineHealthy ? "● 共享后端在线 (4688)" : "○ 直读模式（引擎离线）",
            FontSize = 11,
            Foreground = _engineHealthy ? p.DoneBrush : p.InkMutedBrush,
        });
        var bottomBtns = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        bottomBtns.Children.Add(ViewHelpers.BuildPillButton("⚙ 设置", p, _pageMode == PageMode.Settings, () => Navigate(PageMode.Settings), 11.5));
        bottomBtns.Children.Add(ViewHelpers.BuildPillButton("成熟剪辑器", p, true, () => _ = ShowMatureEditorPickerAsync(null), 11.5));
        SidebarContent.Children.Add(bottomBtns);
    }

    private Border BuildFeaturedEntry(string title, string sub, int count, Windows.UI.Color fg, Windows.UI.Color bg, Action onClick)
    {
        var p = Palette;
        var card = new Border
        {
            Padding = new Thickness(11, 9, 11, 9),
            CornerRadius = new CornerRadius(12),
            Background = new SolidColorBrush(bg),
            BorderBrush = new SolidColorBrush(Windows.UI.Color.FromArgb(95, fg.R, fg.G, fg.B)),
            BorderThickness = new Thickness(1),
            Child = new Grid
            {
                ColumnDefinitions =
                {
                    new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) },
                    new ColumnDefinition { Width = GridLength.Auto },
                },
                Children =
                {
                    new StackPanel
                    {
                        Spacing = 1,
                        Children =
                        {
                            new TextBlock { Text = title, FontSize = 12.5, FontWeight = FontWeights.Bold, Foreground = p.InkBrush },
                            new TextBlock { Text = sub, FontSize = 10.5, Foreground = p.Ink2Brush },
                        },
                    },
                },
            },
        };
        var badge = ViewHelpers.BuildBadge(count.ToString(), p.AccentInk, fg, 11);
        badge.VerticalAlignment = VerticalAlignment.Center;
        Grid.SetColumn(badge, 1);
        ((Grid)card.Child).Children.Add(badge);
        card.Tapped += (_, _) => onClick();
        return card;
    }

    private static TextBlock SectionLabel(string text, ClipThemePalette p) => new()
    {
        Text = text,
        FontSize = 11,
        FontWeight = FontWeights.SemiBold,
        Foreground = p.InkMutedBrush,
        Margin = new Thickness(4, 6, 0, 0),
    };

    private static Button BuildNavRow(string label, int count, bool active, ClipThemePalette p, Action onClick)
    {
        var grid = new Grid();
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        grid.Children.Add(new TextBlock { Text = label, FontSize = 12.5, Foreground = active ? p.AccentBrush : p.Ink2Brush, FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal });
        var cnt = new TextBlock { Text = count.ToString(), FontSize = 11.5, Foreground = p.InkMutedBrush };
        Grid.SetColumn(cnt, 1);
        grid.Children.Add(cnt);

        var btn = new Button
        {
            Content = grid,
            HorizontalAlignment = HorizontalAlignment.Stretch,
            HorizontalContentAlignment = HorizontalAlignment.Stretch,
            Padding = new Thickness(10, 6, 10, 6),
            CornerRadius = new CornerRadius(8),
            Background = active ? p.AccentSoftBrush : new SolidColorBrush(Microsoft.UI.Colors.Transparent),
            BorderThickness = new Thickness(0),
        };
        btn.Click += (_, _) => onClick();
        return btn;
    }

    private void RenderTopBar()
    {
        var p = Palette;
        TopBarHost.Children.Clear();
        TopBarHost.ColumnDefinitions.Clear();
        TopBarHost.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        TopBarHost.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        TopBarHost.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var heading = _pageMode switch
        {
            PageMode.CreatorZone => "重点博主专区",
            PageMode.Distillery => "个人沉淀池",
            PageMode.ClipProAssets => "ClipPro 资产枢纽",
            PageMode.Settings => "设置与平台中心",
            _ => $"{ViewHelpers.StatusLabel(_filter.Status)} ({_currentVideos.Count})",
        };
        var titleBlock = new TextBlock { Text = heading, FontSize = 15.5, FontWeight = FontWeights.SemiBold, Foreground = p.InkBrush, VerticalAlignment = VerticalAlignment.Center };
        Grid.SetColumn(titleBlock, 0);
        TopBarHost.Children.Add(titleBlock);

        _searchBox = new TextBox
        {
            PlaceholderText = "搜标题、结论、博主、音乐（Ctrl+K）…",
            Text = _filter.Query,
            MaxWidth = 420,
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            Width = 340,
            CornerRadius = new CornerRadius(9),
        };
        _searchBox.TextChanged += (_, _) =>
        {
            _filter.Query = _searchBox.Text;
            if (_pageMode == PageMode.Library)
            {
                _currentVideos = _store.ListVideos(_filter);
                RenderCurrentPage();
            }
        };
        Grid.SetColumn(_searchBox, 1);
        TopBarHost.Children.Add(_searchBox);

        var ops = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6, VerticalAlignment = VerticalAlignment.Center };
        if (_pageMode == PageMode.Library)
        {
            ops.Children.Add(ViewHelpers.BuildPillButton("本地可播", p, _filter.LocalVideoOnly, () => { _filter.LocalVideoOnly = !_filter.LocalVideoOnly; RefreshDataAndUi(); }, 11));
            ops.Children.Add(ViewHelpers.BuildPillButton("含音乐", p, _filter.HasMusicOnly, () => { _filter.HasMusicOnly = !_filter.HasMusicOnly; RefreshDataAndUi(); }, 11));
            ops.Children.Add(ViewHelpers.BuildPillButton(_multiSelectMode ? "取消多选" : "多选", p, _multiSelectMode, () =>
            {
                _multiSelectMode = !_multiSelectMode;
                _libraryView?.SetMultiSelectMode(_multiSelectMode);
                RenderTopBar();
            }, 11));
        }
        ops.Children.Add(ViewHelpers.BuildPillButton("刷新", p, false, RefreshDataAndUi, 11));
        Grid.SetColumn(ops, 2);
        TopBarHost.Children.Add(ops);
    }

    private void Navigate(PageMode mode)
    {
        _pageMode = mode;
        RefreshDataAndUi();
    }

    private void RenderCurrentPage()
    {
        var p = Palette;
        PageHost.Children.Clear();
        switch (_pageMode)
        {
            case PageMode.CreatorZone:
                var creators = _store.ListFollowedCreators("follow");
                var creatorVideos = _store.ListVideos(new VideoQueryFilter { Status = "all", CreatorZoneOnly = true, Limit = 500 });
                PageHost.Children.Add(new CreatorZoneView(
                    _paths, p, _fxMode, creators, creatorVideos,
                    v => OpenReadingStudio(v, creatorVideos),
                    (plat, nick) => { if (!_selfTest) { _store.UpsertFollowedCreator(plat, nick); RefreshDataAndUi(); ShowToast($"已关注 @{nick}"); } },
                    c => { if (!_selfTest) { _store.RemoveFollowedCreator(c.Id); RefreshDataAndUi(); ShowToast($"已取消关注 @{c.Nickname}"); } }));
                break;

            case PageMode.Distillery:
                PageHost.Children.Add(new DistilleryView(
                    _store, p, _fxMode, _selfTest, RefreshDataAndUi,
                    note =>
                    {
                        var prj = _store.UpsertProject(new ClipProProjectRecord
                        {
                            Name = $"{note.Title} · 口播脚本",
                            SourceNoteIds = [note.Id],
                            Status = "draft",
                            Notes = note.Summary,
                        });
                        _ = _ipc.SendAsync(new ClipIpcMessage { Type = "OpenProjectInClipPro", Kind = "project", Id = prj.Id, Payload = prj.Name });
                        ShowToast($"已送进 ClipPro 关联工程：{prj.Name}");
                        RefreshDataAndUi();
                    },
                    ShowToast));
                break;

            case PageMode.ClipProAssets:
                PageHost.Children.Add(new ClipProAssetsView(_paths, _store, p, _fxMode, _editorBridge, _selfTest, RefreshDataAndUi, ShowToast));
                break;

            case PageMode.Settings:
                PageHost.Children.Add(new SettingsView(
                    _paths, _store, _engine, p, _fxMode, _defaultPortraitFit, _selfTest, _engineHealthy,
                    t => { _themeId = t; ApplyThemeAndRender(); },
                    fx => { _fxMode = fx; RefreshDataAndUi(); },
                    port => _defaultPortraitFit = port,
                    ShowToast));
                break;

            default:
                _libraryView = new VaultLibraryView(
                    _paths, p, _fxMode, _currentVideos,
                    v => OpenReadingStudio(v, _currentVideos),
                    v =>
                    {
                        if (_selfTest) return;
                        _store.UpdateVideoUserState(v.VideoKey, starred: !v.Starred);
                        RefreshDataAndUi();
                    },
                    (v, st) =>
                    {
                        if (_selfTest) return;
                        _store.UpdateVideoUserState(v.VideoKey, status: st);
                        RefreshDataAndUi();
                        ShowToast($"已移至「{ViewHelpers.StatusLabel(st)}」");
                    },
                    v =>
                    {
                        if (_selfTest) return;
                        _store.PromoteVideoToClipPro(v.Id, includeMusic: v.HasLocalAudio || !string.IsNullOrWhiteSpace(v.MusicMeta.Title), includeFormat: true);
                        _ = _ipc.SendAsync(new ClipIpcMessage { Type = "AssetChanged", Kind = "promote", Id = v.Id });
                        RefreshDataAndUi();
                        ShowToast($"已零拷贝纳入 ClipPro 资产：{v.Title}");
                    },
                    (list, st) =>
                    {
                        if (_selfTest) return;
                        foreach (var item in list) _store.UpdateVideoUserState(item.VideoKey, status: st);
                        _multiSelectMode = false;
                        RefreshDataAndUi();
                        ShowToast($"已批量更新 {list.Count} 条视频");
                    });
                PageHost.Children.Add(_libraryView);
                break;
        }
    }

    private void OpenReadingStudio(VideoRecord video, List<VideoRecord> playlist)
    {
        _activeStudio?.Dispose();
        _activeStudio = new ReadingStudioView(
            _paths, _store, _engine, Palette, _fxMode, video, playlist, _defaultPortraitFit, _selfTest,
            () =>
            {
                _activeStudio = null;
                StudioOverlay.Children.Clear();
                StudioOverlay.Visibility = Visibility.Collapsed;
                RefreshDataAndUi();
            },
            RefreshDataAndUi,
            v =>
            {
                _ = ShowMatureEditorPickerAsync(v);
            },
            ShowToast);
        StudioOverlay.Children.Clear();
        StudioOverlay.Children.Add(_activeStudio);
        StudioOverlay.Visibility = Visibility.Visible;
    }

    private async Task ShowMatureEditorPickerAsync(VideoRecord? video)
    {
        if (_selfTest) return;
        var editors = _editorBridge.DetectInstalledEditors(_paths);
        var stack = new StackPanel { Spacing = 8, Width = 440 };
        stack.Children.Add(new TextBlock
        {
            Text = video != null
                ? $"为「{video.Title}」选择要直连的成熟剪辑器（零拷贝硬链接 + 自动生成 SRT 字幕与节拍标记）："
                : "本机已探测到的成熟剪辑生态（零捆绑 · 直连开剪）：",
            FontSize = 12,
            Foreground = Palette.Ink2Brush,
            TextWrapping = TextWrapping.Wrap,
        });

        ContentDialog? dlg = null;
        foreach (var ed in editors)
        {
            var icon = ed.Id switch { "adudir" => "🎬", "popost" => "🎨", "jianying" => "✂", _ => "🧰" };
            var btn = new Button
            {
                HorizontalAlignment = HorizontalAlignment.Stretch,
                HorizontalContentAlignment = HorizontalAlignment.Left,
                Padding = new Thickness(12, 9, 12, 9),
                CornerRadius = new CornerRadius(10),
                Background = Palette.InsetBrush,
                BorderBrush = ed.IsAvailable ? Palette.AccentBrush : Palette.BorderBrush,
                BorderThickness = new Thickness(1),
                Content = new StackPanel
                {
                    Spacing = 2,
                    Children =
                    {
                        new TextBlock { Text = $"{icon} {ed.Name} {(ed.IsAvailable ? "· 已就绪" : "· 未安装")}", FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = Palette.InkBrush },
                        new TextBlock { Text = ed.Description, FontSize = 11, Foreground = Palette.InkMutedBrush, TextWrapping = TextWrapping.Wrap },
                    },
                },
            };
            btn.Click += (_, _) =>
            {
                dlg?.Hide();
                if (video != null)
                {
                    var res = _editorBridge.PrepareHandoffWorkspace(video, _paths, _store, ed.Id);
                    ViewHelpers.CopyText(res.AgentPrompt);
                    _editorBridge.LaunchEditor(ed, res.WorkspaceDir);
                    RefreshDataAndUi();
                    ShowToast($"{res.Summary}（接管指令已复制）");
                }
                else
                {
                    _editorBridge.LaunchEditor(ed, ed.Category == "desktop_nle" ? null : ed.PathOrDir);
                    ShowToast($"已打开 {ed.Name}");
                }
            };
            stack.Children.Add(btn);
        }

        dlg = new ContentDialog
        {
            Title = video != null ? "一键直连成熟剪辑器" : "成熟剪辑器直通车",
            Content = stack,
            CloseButtonText = "关闭",
            XamlRoot = Content.XamlRoot,
        };
        await dlg.ShowAsync();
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

    private void ShowToast(string message)
    {
        ToastBar.Message = message;
        ToastBar.IsOpen = true;
        _toastTimer?.Stop();
        _toastTimer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(3.2) };
        _toastTimer.Tick += (_, _) => { ToastBar.IsOpen = false; _toastTimer?.Stop(); };
        _toastTimer.Start();
    }

    private async Task RunSelfTestAsync()
    {
        var report = new Dictionary<string, object?>
        {
            ["ok"] = true,
            ["data_dir"] = _paths.DataDir,
            ["resolved_via"] = _paths.ResolvedVia,
            ["loaded_videos"] = _stats.AllCount,
            ["followed_creators"] = _stats.FollowedCreatorsCount,
            ["distillery_notes"] = _stats.DistilleryNotesCount,
            ["clippro_stats"] = _stats.ClipProStats,
            ["editors_detected"] = _editorBridge.DetectInstalledEditors(_paths).Where(e => e.IsAvailable).Select(e => e.Id).ToList(),
            ["icon_ico_exists"] = File.Exists(Path.Combine(AppContext.BaseDirectory, "Assets", "icon.ico")),
            ["icon_png_exists"] = File.Exists(Path.Combine(AppContext.BaseDirectory, "Assets", "icon.png")),
            ["visited_pages"] = new List<string>(),
            ["studio_tabs_tested"] = new List<int>(),
            ["themes_tested"] = new List<string>(),
        };

        try
        {
            var pages = (List<string>)report["visited_pages"]!;
            var tabs = (List<int>)report["studio_tabs_tested"]!;
            var themes = (List<string>)report["themes_tested"]!;

            await Task.Delay(250);
            pages.Add("library");

            Navigate(PageMode.CreatorZone);
            await Task.Delay(200);
            pages.Add("creator_zone");

            var sample = _currentVideos.FirstOrDefault(v => v.HasLocalVideo) ?? _currentVideos.FirstOrDefault();
            if (sample != null)
            {
                OpenReadingStudio(sample, _currentVideos);
                report["studio_video_id"] = sample.Id;
                report["studio_video_title"] = sample.Title;
                for (int i = 0; i < 5; i++)
                {
                    _activeStudio?.SelectTab(i);
                    await Task.Delay(120);
                    tabs.Add(i);
                }
                _activeStudio?.Dispose();
                StudioOverlay.Children.Clear();
                StudioOverlay.Visibility = Visibility.Collapsed;
            }

            Navigate(PageMode.Distillery);
            await Task.Delay(180);
            pages.Add("distillery");

            Navigate(PageMode.ClipProAssets);
            await Task.Delay(180);
            pages.Add("clippro_assets");

            Navigate(PageMode.Settings);
            await Task.Delay(180);
            pages.Add("settings");

            foreach (var tid in new[] { ClipThemeId.WarmPaper, ClipThemeId.StarryObsidian, ClipThemeId.LiquidGlass })
            {
                _themeId = tid;
                ApplyThemeAndRender();
                await Task.Delay(120);
                themes.Add(tid.ToString());
            }

            report["errors"] = SelfTestLog.Errors;
            report["ok"] = SelfTestLog.Errors.Count == 0 && _stats.AllCount > 0;
        }
        catch (Exception ex)
        {
            SelfTestLog.RecordException(ex);
            report["errors"] = SelfTestLog.Errors;
            report["ok"] = false;
        }

        if (!string.IsNullOrWhiteSpace(_reportPath))
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_reportPath)!);
            await File.WriteAllTextAsync(_reportPath, JsonSerializer.Serialize(report, new JsonSerializerOptions { WriteIndented = true }));
        }
        Environment.ExitCode = report["ok"] is true ? 0 : 1;
        Application.Current.Exit();
    }
}
