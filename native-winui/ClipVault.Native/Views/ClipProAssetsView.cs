using ClipEcosystem.Core;
using ClipEcosystem.Core.Data;
using ClipEcosystem.Core.Models;
using ClipEcosystem.UI.Controls;
using ClipEcosystem.UI.Theme;
using ClipPro.Engine.Bridge;
using ClipPro.Engine.Plugins;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace ClipVault.Native.Views;

internal sealed class ClipProAssetsView : Grid
{
    private readonly WorkspacePaths _paths;
    private readonly ClipEcosystemStore _store;
    private readonly ClipThemePalette _palette;
    private readonly ClipFxMode _fxMode;
    private readonly MatureEditorBridge _bridge;
    private readonly PluginLockManager _pluginMgr = new();
    private readonly bool _readOnlySelfTest;
    private readonly Action _onChanged;
    private readonly Action<string> _onNotify;

    private int _activeTab; // 0=音乐, 1=模板, 2=格式, 3=工程
    private readonly StackPanel _tabBar = new() { Orientation = Orientation.Horizontal, Spacing = 8 };
    private readonly Grid _bodyHost = new();
    private readonly TextBlock _summaryText = new() { FontSize = 12.5 };

    public ClipProAssetsView(
        WorkspacePaths paths,
        ClipEcosystemStore store,
        ClipThemePalette palette,
        ClipFxMode fxMode,
        MatureEditorBridge bridge,
        bool readOnlySelfTest,
        Action onChanged,
        Action<string> onNotify)
    {
        _paths = paths;
        _store = store;
        _palette = palette;
        _fxMode = fxMode;
        _bridge = bridge;
        _readOnlySelfTest = readOnlySelfTest;
        _onChanged = onChanged;
        _onNotify = onNotify;

        Padding = new Thickness(18, 14, 18, 18);
        RowSpacing = 12;
        RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Hero overview + mature editors bar
        RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Tabs
        RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // List

        var heroStack = new StackPanel { Spacing = 10 };
        var heroGrid = new Grid { ColumnSpacing = 12 };
        heroGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        heroGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var left = new StackPanel { Spacing = 4 };
        left.Children.Add(new TextBlock { Text = "ClipPro 资产枢纽（零拷贝直连成熟剪辑器）", FontSize = 17, FontWeight = FontWeights.Bold, Foreground = palette.InkBrush });
        _summaryText.Foreground = palette.Ink2Brush;
        left.Children.Add(_summaryText);
        SetColumn(left, 0);
        heroGrid.Children.Add(left);

        var right = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, VerticalAlignment = VerticalAlignment.Center };
        right.Children.Add(ViewHelpers.BuildPillButton("🧩 插件版本锁", palette, false, () => _ = ShowPluginsDialogAsync()));
        right.Children.Add(ViewHelpers.BuildPillButton("新建格式规范", palette, false, () => _ = ShowNewFormatDialogAsync()));
        right.Children.Add(ViewHelpers.BuildPillButton("打开共享目录", palette, true, () => ViewHelpers.OpenInExplorer(_paths.ClipProDir)));
        SetColumn(right, 1);
        heroGrid.Children.Add(right);
        heroStack.Children.Add(heroGrid);

        // Mature editors status strip
        var editors = _bridge.DetectInstalledEditors(_paths);
        var editorStrip = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
        foreach (var ed in editors)
        {
            var icon = ed.Id switch { "adudir" => "🎬", "popost" => "🎨", "jianying" => "✂", _ => "🧰" };
            var stateText = ed.IsAvailable ? $"{icon} {ed.Name} · 已就绪" : $"{icon} {ed.Name} · 待同步";
            var btn = ViewHelpers.BuildPillButton(stateText, palette, ed.IsAvailable && ed.Id is "adudir" or "jianying", () =>
            {
                if (!ed.IsAvailable) { _ = ShowPluginsDialogAsync(); return; }
                _bridge.LaunchEditor(ed, ed.Category == "desktop_nle" ? null : ed.PathOrDir);
                _onNotify($"已打开 {ed.Name}");
            }, 11.5);
            editorStrip.Children.Add(btn);
        }
        heroStack.Children.Add(new ScrollViewer { HorizontalScrollBarVisibility = ScrollBarVisibility.Auto, Content = editorStrip });

        var hero = new Border
        {
            Padding = new Thickness(16),
            CornerRadius = new CornerRadius(14),
            Background = palette.SurfaceBrush,
            BorderBrush = palette.BorderBrush,
            BorderThickness = new Thickness(1),
            Child = heroStack,
        };
        SetRow(hero, 0);
        Children.Add(hero);

        SetRow(_tabBar, 1);
        Children.Add(_tabBar);

        SetRow(_bodyHost, 2);
        Children.Add(_bodyHost);

        Refresh();
        MotionEffects.PlayEnter(this, _fxMode, 10f);
    }

    public void Refresh()
    {
        var stats = _store.GetAssetsStats();
        _summaryText.Text = $"音乐节拍 {stats.MusicAssetsCount} · 模板 {stats.TemplatesCount} · 格式规范 {stats.FormatsCount} · 剪辑工程 {stats.ProjectsCount}  |  零拷贝共享库";

        _tabBar.Children.Clear();
        var tabs = new[]
        {
            $"♪ 音乐与节拍 ({stats.MusicAssetsCount})",
            $"🧩 模板资产 ({stats.TemplatesCount})",
            $"📐 格式规范 ({stats.FormatsCount})",
            $"🎬 关联工程 ({stats.ProjectsCount})",
        };
        for (int i = 0; i < tabs.Length; i++)
        {
            int idx = i;
            _tabBar.Children.Add(ViewHelpers.BuildPillButton(tabs[i], _palette, _activeTab == idx, () =>
            {
                _activeTab = idx;
                Refresh();
            }));
        }

        _bodyHost.Children.Clear();
        var stack = new StackPanel { Spacing = 10 };
        switch (_activeTab)
        {
            case 1:
                RenderTemplates(stack);
                break;
            case 2:
                RenderFormats(stack);
                break;
            case 3:
                RenderProjects(stack);
                break;
            default:
                RenderMusic(stack);
                break;
        }
        _bodyHost.Children.Add(new ScrollViewer { Content = stack, VerticalScrollBarVisibility = ScrollBarVisibility.Auto });
    }

    private void RenderMusic(StackPanel stack)
    {
        var items = _store.ListMusicAssets();
        if (items.Count == 0)
        {
            stack.Children.Add(BuildEmptyCard("尚未纳入音乐资产", "打开任意含真实音轨的视频 → 点击「纳入 ClipPro」或「去剪辑 →」，零拷贝引用原 audio.m4a 与 BPM 节拍，阿杜导演 / 剪映 / Popost 立即可用。"));
            return;
        }
        foreach (var m in items)
        {
            var wave = new AcousticWaveformView(42);
            wave.ApplyTheme(_palette);
            wave.UpdateData(m.EnergyProfile, m.HighlightBeatsSec, m.DurationSec, 0);

            stack.Children.Add(BuildAssetCard(
                $"♪ {m.Title}",
                $"作者：{m.Author} · 平台：{ViewHelpers.PlatformLabel(m.Platform)} · BPM {(m.Bpm > 0 ? $"{m.Bpm:0.#}" : "—")} · 置信度 {(m.BeatConfidence * 100):0}%",
                m.ComplianceNote,
                wave,
                () => { if (!_readOnlySelfTest) { _store.DeleteMusicAsset(m.Id); Refresh(); _onChanged(); _onNotify("已移除音乐资产（不删除原视频）"); } }));
        }
    }

    private void RenderTemplates(StackPanel stack)
    {
        var items = _store.ListTemplates();
        if (items.Count == 0)
        {
            stack.Children.Add(BuildEmptyCard("暂无模板资产", "已安装的 Popost 与阿杜导演 (.motion) 模板会在「插件版本锁」中按需同步，也可以在放映室将任意参考视频登记为待复刻模板。"));
            return;
        }
        foreach (var t in items)
        {
            stack.Children.Add(BuildAssetCard(
                $"🧩 {t.Name}",
                $"来源插件：{t.SourcePlugin} · 画幅：{t.AspectRatio} · 时长：{t.DurationSec:0.#}s",
                t.Notes,
                null,
                () => { if (!_readOnlySelfTest) { _store.DeleteTemplate(t.Id); Refresh(); _onChanged(); } }));
        }
    }

    private void RenderFormats(StackPanel stack)
    {
        var items = _store.ListFormats();
        if (items.Count == 0)
        {
            stack.Children.Add(BuildEmptyCard("暂无格式与节奏规范", "点击上方「新建格式规范」或在任意视频上点「→ ClipPro」，即可沉淀你的常用画幅、FPS、钩子公式与节拍结构。"));
            return;
        }
        foreach (var f in items)
        {
            stack.Children.Add(BuildAssetCard(
                $"📐 {f.Name}",
                $"{f.AspectRatio} ({f.Resolution}) · {f.Fps}fps · 钩子：{(string.IsNullOrWhiteSpace(f.HookType) ? "通用" : f.HookType)} · 节奏 BPM {(f.PacingBpm > 0 ? $"{f.PacingBpm:0.#}" : "—")}",
                f.Notes,
                null,
                () => { if (!_readOnlySelfTest) { _store.DeleteFormat(f.Id); Refresh(); _onChanged(); } }));
        }
    }

    private void RenderProjects(StackPanel stack)
    {
        var items = _store.ListProjects();
        if (items.Count == 0)
        {
            stack.Children.Add(BuildEmptyCard("暂无剪辑直通工程", "在双栏放映室点击「去剪辑 →」选择阿杜导演 / Popost / 剪映专业版，会自动生成硬链接零拷贝素材包、SRT 字幕和节拍标记。"));
            return;
        }
        foreach (var p in items)
        {
            stack.Children.Add(BuildAssetCard(
                $"🎬 {p.Name}",
                $"状态：{p.Status} · 版本：rev {p.Revision} · 成片：{(string.IsNullOrWhiteSpace(p.OutputVideoPath) ? "待导出" : p.OutputVideoPath)}",
                p.Notes,
                null,
                () => { if (!_readOnlySelfTest) { _store.DeleteProject(p.Id); Refresh(); _onChanged(); } },
                () => ViewHelpers.OpenInExplorer(p.ProjectDir)));
        }
    }

    private Border BuildAssetCard(string title, string meta, string notes, UIElement? extra, Action onDelete, Action? onOpenFolder = null)
    {
        var stack = new StackPanel { Spacing = 6 };
        var head = new Grid { ColumnSpacing = 8 };
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        head.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var info = new StackPanel { Spacing = 2 };
        info.Children.Add(new TextBlock { Text = title, FontSize = 14, FontWeight = FontWeights.SemiBold, Foreground = _palette.InkBrush });
        info.Children.Add(new TextBlock { Text = meta, FontSize = 12, Foreground = _palette.Ink2Brush, TextWrapping = TextWrapping.Wrap });
        SetColumn(info, 0);
        head.Children.Add(info);

        var ops = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6, VerticalAlignment = VerticalAlignment.Top };
        if (onOpenFolder != null) ops.Children.Add(ViewHelpers.BuildPillButton("打开目录", _palette, false, onOpenFolder, 11));
        ops.Children.Add(ViewHelpers.BuildPillButton("移除", _palette, false, onDelete, 11));
        SetColumn(ops, 1);
        head.Children.Add(ops);
        stack.Children.Add(head);

        if (extra != null) stack.Children.Add(extra);
        if (!string.IsNullOrWhiteSpace(notes))
            stack.Children.Add(new TextBlock { Text = notes, FontSize = 11.5, Foreground = _palette.InkMutedBrush, TextWrapping = TextWrapping.Wrap });

        return new Border
        {
            Padding = new Thickness(14),
            CornerRadius = new CornerRadius(12),
            Background = _palette.SurfaceBrush,
            BorderBrush = _palette.BorderBrush,
            BorderThickness = new Thickness(1),
            Child = stack,
        };
    }

    private Border BuildEmptyCard(string title, string desc) => new()
    {
        Padding = new Thickness(24),
        CornerRadius = new CornerRadius(14),
        Background = _palette.SurfaceBrush,
        BorderBrush = _palette.BorderBrush,
        BorderThickness = new Thickness(1),
        Child = new StackPanel
        {
            Spacing = 6,
            Children =
            {
                new TextBlock { Text = title, FontSize = 15, FontWeight = FontWeights.SemiBold, Foreground = _palette.InkBrush },
                new TextBlock { Text = desc, FontSize = 12.5, Foreground = _palette.InkMutedBrush, TextWrapping = TextWrapping.Wrap },
            },
        },
    };

    private async Task ShowPluginsDialogAsync()
    {
        var lockPath = FindSiblingClipProFile("plugins-lock.json");
        var lockFile = _pluginMgr.LoadLock(lockPath);
        var stack = new StackPanel { Spacing = 10, Width = 500 };
        stack.Children.Add(new TextBlock { Text = "零捆绑政策：第三方开源项目（阿杜导演 / MEP / Popost）均按已验证 Commit SHA 隔离安装在本地数据目录，绝不污染软件源码。", FontSize = 12, Foreground = _palette.InkMutedBrush, TextWrapping = TextWrapping.Wrap });
        foreach (var entry in lockFile.Plugins)
        {
            var (installed, sha, localPath) = _pluginMgr.InspectLocalInstall(entry, _paths);
            var row = new Grid { ColumnSpacing = 8 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
            row.Children.Add(new StackPanel
            {
                Spacing = 2,
                Children =
                {
                    new TextBlock { Text = $"{entry.Name} ({entry.Id})", FontWeight = FontWeights.SemiBold, Foreground = _palette.InkBrush, FontSize = 13 },
                    new TextBlock { Text = $"{(installed ? "✅ 已装本机" : "○ 未安装")} · 锁定 {ShortSha(entry.VerifiedRef)} · 当前 {ShortSha(sha)}", FontSize = 11.5, Foreground = installed ? _palette.DoneBrush : _palette.InkMutedBrush },
                },
            });
            var opBtn = ViewHelpers.BuildPillButton(installed ? "打开目录" : "一键拉取", _palette, !installed && !string.IsNullOrEmpty(entry.VerifiedRef), async () =>
            {
                if (installed) { ViewHelpers.OpenInExplorer(localPath); return; }
                _onNotify($"正在拉取官方锁定版 {entry.Id}…");
                var (_, msg, _) = await _pluginMgr.InstallOrSyncPluginAsync(entry, _paths);
                _onNotify(msg);
            }, 11);
            SetColumn(opBtn, 1);
            row.Children.Add(opBtn);
            stack.Children.Add(new Border
            {
                Padding = new Thickness(12),
                CornerRadius = new CornerRadius(10),
                Background = _palette.InsetBrush,
                Child = row,
            });
        }
        var dlg = new ContentDialog { Title = "成熟开源插件生态（隔离目录）", Content = stack, CloseButtonText = "关闭", XamlRoot = XamlRoot };
        await dlg.ShowAsync();
    }

    private async Task ShowNewFormatDialogAsync()
    {
        if (_readOnlySelfTest) return;
        var nameBox = new TextBox { Header = "规范名称", PlaceholderText = "如：竖屏快节奏口播 9:16" };
        var aspectBox = new ComboBox { Header = "画幅比例", SelectedIndex = 0, HorizontalAlignment = HorizontalAlignment.Stretch };
        aspectBox.Items.Add("9:16");
        aspectBox.Items.Add("16:9");
        aspectBox.Items.Add("3:4");
        aspectBox.Items.Add("1:1");
        var hookBox = new TextBox { Header = "常用开场钩子", PlaceholderText = "如：反常识 / 数据冲击 / 痛点直击" };
        var body = new StackPanel { Spacing = 10, Width = 380, Children = { nameBox, aspectBox, hookBox } };

        var dlg = new ContentDialog
        {
            Title = "新建格式与节奏规范",
            Content = body,
            PrimaryButtonText = "保存规范",
            CloseButtonText = "取消",
            XamlRoot = XamlRoot,
        };
        if (await dlg.ShowAsync() == ContentDialogResult.Primary && !string.IsNullOrWhiteSpace(nameBox.Text))
        {
            _store.UpsertFormat(new ClipProFormatRecord
            {
                Name = nameBox.Text.Trim(),
                AspectRatio = aspectBox.SelectedItem?.ToString() ?? "9:16",
                HookType = hookBox.Text.Trim(),
                Fps = 30,
            });
            _activeTab = 2;
            Refresh();
            _onChanged();
            _onNotify("已新增格式规范");
        }
    }

    private static string ShortSha(string sha) => string.IsNullOrWhiteSpace(sha) ? "待验证" : (sha.Length > 10 ? sha[..10] : sha);

    private static string FindSiblingClipProFile(string fileName)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        for (int i = 0; i < 10 && dir != null; i++)
        {
            var p1 = Path.Combine(dir.FullName, "ClipPro", fileName);
            if (File.Exists(p1)) return p1;
            var p2 = Path.Combine(dir.FullName, fileName);
            if (File.Exists(p2)) return p2;
            dir = dir.Parent;
        }
        return fileName;
    }
}
