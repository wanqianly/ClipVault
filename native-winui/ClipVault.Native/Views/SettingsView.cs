using ClipEcosystem.Core;
using ClipEcosystem.Core.Data;
using ClipEcosystem.Core.Models;
using ClipEcosystem.Core.Services;
using ClipEcosystem.UI.Controls;
using ClipEcosystem.UI.Theme;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace ClipVault.Native.Views;

internal sealed class SettingsView : Grid
{
    public SettingsView(
        WorkspacePaths paths,
        ClipEcosystemStore store,
        ClipVaultEngineClient engine,
        ClipThemePalette palette,
        ClipFxMode fxMode,
        bool defaultPortraitFit,
        bool readOnlySelfTest,
        bool engineHealthy,
        Action<ClipThemeId> onThemeChanged,
        Action<ClipFxMode> onFxChanged,
        Action<bool> onPortraitChanged,
        Action<string> onNotify)
    {
        var scroller = new ScrollViewer
        {
            Padding = new Thickness(20, 16, 20, 24),
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
        };
        var root = new StackPanel { Spacing = 14, MaxWidth = 860, HorizontalAlignment = HorizontalAlignment.Left };

        // 1. Appearance & Native Motion
        var themeRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
        foreach (var (id, label) in new[]
        {
            (ClipThemeId.LiquidGlass, "苹果液态玻璃"),
            (ClipThemeId.WarmPaper, "高级暖白纸感"),
            (ClipThemeId.StarryObsidian, "黑色星空"),
        })
        {
            themeRow.Children.Add(ViewHelpers.BuildPillButton(label, palette, palette.ThemeId == id, () => onThemeChanged(id)));
        }
        var fxRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
        foreach (var (mode, label) in new[]
        {
            (ClipFxMode.Basic, "普通（极速低负载）"),
            (ClipFxMode.Smooth, "流畅（120fps 弹簧）"),
            (ClipFxMode.Particle, "粒子（旗舰视效）"),
        })
        {
            fxRow.Children.Add(ViewHelpers.BuildPillButton(label, palette, fxMode == mode, () => onFxChanged(mode)));
        }
        var portraitToggle = new ToggleSwitch { Header = "双栏放映室默认开启竖屏适配", IsOn = defaultPortraitFit };
        portraitToggle.Toggled += (_, _) => onPortraitChanged(portraitToggle.IsOn);

        root.Children.Add(Section(palette, "外观主题与原生动效", new StackPanel { Spacing = 10, Children = { themeRow, fxRow, portraitToggle } }));

        // 2. Per-platform crawl scopes
        var cfg = store.GetAppConfig();
        var platPanel = new StackPanel { Spacing = 8 };
        var platforms = new[]
        {
            ("douyin", "抖音"),
            ("bilibili", "哔哩哔哩 B站"),
            ("xiaohongshu", "小红书"),
            ("kuaishou", "快手"),
            ("youtube", "YouTube 油管"),
            ("channels", "微信视频号（本地收件箱）"),
        };
        foreach (var (pid, label) in platforms)
        {
            var row = new Grid { ColumnSpacing = 12 };
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(220) });
            row.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

            var enabled = cfg.Platforms.Contains(pid, StringComparer.OrdinalIgnoreCase);
            var chk = new CheckBox { Content = label, IsChecked = enabled };
            var scopeBox = new ComboBox { HorizontalAlignment = HorizontalAlignment.Left, MinWidth = 170 };
            if (pid == "channels")
            {
                scopeBox.Items.Add(new ComboBoxItem { Content = "本地 MP4 / 收件箱", Tag = "inbox" });
                scopeBox.SelectedIndex = 0;
                scopeBox.IsEnabled = false;
            }
            else
            {
                scopeBox.Items.Add(new ComboBoxItem { Content = "仅收藏", Tag = "favorite" });
                scopeBox.Items.Add(new ComboBoxItem { Content = "仅喜爱 / 点赞", Tag = "like" });
                scopeBox.Items.Add(new ComboBoxItem { Content = "收藏 + 喜爱", Tag = "both" });
                var cur = cfg.PlatformScopes.TryGetValue(pid, out var list) ? list : ["favorite"];
                scopeBox.SelectedIndex = (cur.Contains("favorite") && cur.Contains("like")) ? 2 : (cur.Contains("like") ? 1 : 0);
            }

            void PersistPlatform()
            {
                if (readOnlySelfTest) return;
                cfg.Platforms.RemoveAll(p => string.Equals(p, pid, StringComparison.OrdinalIgnoreCase));
                if (chk.IsChecked == true) cfg.Platforms.Add(pid);
                if (pid != "channels")
                {
                    var tag = (scopeBox.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "favorite";
                    cfg.PlatformScopes[pid] = tag == "both" ? ["favorite", "like"] : [tag];
                }
                store.SaveAppConfig(cfg);
                onNotify($"已更新 {label} 抓取范围");
            }
            chk.Click += (_, _) => PersistPlatform();
            scopeBox.SelectionChanged += (_, _) => PersistPlatform();

            Grid.SetColumn(chk, 0);
            Grid.SetColumn(scopeBox, 1);
            row.Children.Add(chk);
            row.Children.Add(scopeBox);
            platPanel.Children.Add(row);
        }
        root.Children.Add(Section(palette, "6 平台独立抓取范围", platPanel));

        // 3. Penetration & Storage
        var musicToggle = new ToggleSwitch { Header = "穿透时同步提取真实音乐与 48 柱节拍波形", IsOn = cfg.ExtractMusic };
        musicToggle.Toggled += (_, _) =>
        {
            if (readOnlySelfTest) return;
            cfg.ExtractMusic = musicToggle.IsOn;
            store.SaveAppConfig(cfg);
            onNotify(cfg.ExtractMusic ? "已开启音乐同步穿透" : "已关闭音乐同步穿透");
        };
        var backupBtn = ViewHelpers.BuildPillButton("一键创建全库备份 ZIP", palette, false, async () =>
        {
            if (readOnlySelfTest) return;
            var (_, msg) = await engine.CreateBackupZipAsync();
            onNotify(msg);
        });
        root.Children.Add(Section(palette, "音画穿透与数据备份", new StackPanel { Spacing = 10, Children = { musicToggle, backupBtn } }));

        // 4. Shared Ecosystem Paths
        var infoStack = new StackPanel
        {
            Spacing = 6,
            Children =
            {
                new TextBlock { Text = $"共享数据目录：{paths.DataDir}（解析来源：{paths.ResolvedVia}）", FontSize = 12, Foreground = palette.Ink2Brush, TextWrapping = TextWrapping.Wrap },
                new TextBlock { Text = $"SQLite WAL 数据库：{paths.DbPath}", FontSize = 12, Foreground = palette.Ink2Brush, TextWrapping = TextWrapping.Wrap },
                new TextBlock { Text = $"ClipPro 共享资产目录：{paths.ClipProDir}", FontSize = 12, Foreground = palette.Ink2Brush, TextWrapping = TextWrapping.Wrap },
                new TextBlock { Text = $"本地后端引擎（127.0.0.1:{paths.ClipVaultPort}）：{(engineHealthy ? "在线" : "离线（基础库仍可直读直写）")}", FontSize = 12, Foreground = engineHealthy ? palette.DoneBrush : palette.TodoBrush },
                new StackPanel
                {
                    Orientation = Orientation.Horizontal,
                    Spacing = 8,
                    Children =
                    {
                        ViewHelpers.BuildPillButton("打开数据目录", palette, false, () => ViewHelpers.OpenInExplorer(paths.DataDir)),
                        ViewHelpers.BuildPillButton("打开 ClipPro 资产目录", palette, false, () => ViewHelpers.OpenInExplorer(paths.ClipProDir)),
                    },
                },
            },
        };
        root.Children.Add(Section(palette, "双端互通与本地引擎", infoStack));

        scroller.Content = root;
        Children.Add(scroller);
        MotionEffects.PlayEnter(root, fxMode, 10f);
    }

    private static Border Section(ClipThemePalette palette, string title, UIElement body)
    {
        return new Border
        {
            Padding = new Thickness(16),
            CornerRadius = new CornerRadius(14),
            Background = palette.SurfaceBrush,
            BorderBrush = palette.BorderBrush,
            BorderThickness = new Thickness(1),
            Child = new StackPanel
            {
                Spacing = 10,
                Children =
                {
                    new TextBlock { Text = title, FontSize = 14.5, FontWeight = FontWeights.SemiBold, Foreground = palette.InkBrush },
                    body,
                },
            },
        };
    }
}
