using ClipEcosystem.Core;
using ClipEcosystem.Core.Models;
using ClipEcosystem.UI.Controls;
using ClipEcosystem.UI.Theme;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace ClipVault.Native.Views;

internal sealed class VaultLibraryView : Grid
{
    private readonly WorkspacePaths _paths;
    private readonly ClipThemePalette _palette;
    private readonly ClipFxMode _fxMode;
    private readonly Action<VideoRecord> _onOpenVideo;
    private readonly Action<VideoRecord> _onToggleStar;
    private readonly Action<VideoRecord, string> _onSetStatus;
    private readonly Action<VideoRecord> _onPromoteClipPro;
    private readonly Action<List<VideoRecord>, string>? _onBatchStatus;

    private readonly HashSet<long> _selectedIds = [];
    private readonly Border _batchBar;
    private readonly TextBlock _batchCountText;
    private readonly ItemsRepeater _repeater;
    private List<VideoRecord> _items = [];
    private bool _multiSelectMode;

    public VaultLibraryView(
        WorkspacePaths paths,
        ClipThemePalette palette,
        ClipFxMode fxMode,
        List<VideoRecord> items,
        Action<VideoRecord> onOpenVideo,
        Action<VideoRecord> onToggleStar,
        Action<VideoRecord, string> onSetStatus,
        Action<VideoRecord> onPromoteClipPro,
        Action<List<VideoRecord>, string>? onBatchStatus = null)
    {
        _paths = paths;
        _palette = palette;
        _fxMode = fxMode;
        _items = items;
        _onOpenVideo = onOpenVideo;
        _onToggleStar = onToggleStar;
        _onSetStatus = onSetStatus;
        _onPromoteClipPro = onPromoteClipPro;
        _onBatchStatus = onBatchStatus;

        RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

        // Batch bar
        _batchCountText = new TextBlock { FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = palette.InkBrush, VerticalAlignment = VerticalAlignment.Center };
        var batchRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
        batchRow.Children.Add(_batchCountText);
        batchRow.Children.Add(ViewHelpers.BuildPillButton("批量待实操", palette, false, () => ApplyBatch("todo"), 11.5));
        batchRow.Children.Add(ViewHelpers.BuildPillButton("批量已吸收", palette, false, () => ApplyBatch("done"), 11.5));
        batchRow.Children.Add(ViewHelpers.BuildPillButton("移入回收站", palette, false, () => ApplyBatch("trash"), 11.5));
        batchRow.Children.Add(ViewHelpers.BuildPillButton("退出多选", palette, false, () => { _selectedIds.Clear(); _multiSelectMode = false; RefreshBatchBar(); ReloadItems(_items); }, 11.5));

        _batchBar = new Border
        {
            Visibility = Visibility.Collapsed,
            Margin = new Thickness(18, 12, 18, 0),
            Padding = new Thickness(14, 8, 14, 8),
            CornerRadius = new CornerRadius(12),
            Background = palette.AccentSoftBrush,
            BorderBrush = palette.AccentBrush,
            BorderThickness = new Thickness(1),
            Child = batchRow,
        };
        SetRow(_batchBar, 0);
        Children.Add(_batchBar);

        if (items.Count == 0)
        {
            var empty = new StackPanel
            {
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
                Spacing = 10,
            };
            empty.Children.Add(new TextBlock { Text = "当前筛选下暂无视频", FontSize = 18, FontWeight = FontWeights.SemiBold, Foreground = palette.InkBrush, HorizontalAlignment = HorizontalAlignment.Center });
            empty.Children.Add(new TextBlock { Text = "可清空搜索关键词、切换队列，或在设置中配置 6 平台抓取范围。", FontSize = 13, Foreground = palette.InkMutedBrush, HorizontalAlignment = HorizontalAlignment.Center });
            SetRow(empty, 1);
            Children.Add(empty);
            _repeater = new ItemsRepeater();
            return;
        }

        _repeater = new ItemsRepeater
        {
            ItemsSource = _items,
            Layout = new UniformGridLayout
            {
                MinItemWidth = 286,
                MinItemHeight = 316,
                MinRowSpacing = 14,
                MinColumnSpacing = 14,
                ItemsStretch = UniformGridLayoutItemsStretch.Fill,
            },
            ItemTemplate = new VideoCardTemplateFactory(BuildCard),
        };

        var scroller = new ScrollViewer
        {
            Padding = new Thickness(18, 14, 18, 22),
            VerticalScrollBarVisibility = ScrollBarVisibility.Auto,
            Content = _repeater,
        };
        SetRow(scroller, 1);
        Children.Add(scroller);
        MotionEffects.PlayEnter(scroller, _fxMode, 10f);
    }

    public void SetMultiSelectMode(bool enabled)
    {
        _multiSelectMode = enabled;
        if (!enabled) _selectedIds.Clear();
        RefreshBatchBar();
        ReloadItems(_items);
    }

    private void ReloadItems(List<VideoRecord> items)
    {
        _items = items;
        _repeater.ItemsSource = null;
        _repeater.ItemsSource = _items;
    }

    private void ApplyBatch(string status)
    {
        var picked = _items.Where(v => _selectedIds.Contains(v.Id)).ToList();
        if (picked.Count == 0) return;
        _onBatchStatus?.Invoke(picked, status);
        _selectedIds.Clear();
        _multiSelectMode = false;
        RefreshBatchBar();
    }

    private void RefreshBatchBar()
    {
        _batchBar.Visibility = _multiSelectMode ? Visibility.Visible : Visibility.Collapsed;
        _batchCountText.Text = $"已选 {_selectedIds.Count} 条视频";
    }

    private FrameworkElement BuildCard(VideoRecord v)
    {
        var card = new Border
        {
            Background = _palette.SurfaceBrush,
            BorderBrush = _selectedIds.Contains(v.Id) ? _palette.AccentBrush : _palette.BorderBrush,
            BorderThickness = new Thickness(_selectedIds.Contains(v.Id) ? 2 : 1),
            CornerRadius = new CornerRadius(14),
            Padding = new Thickness(10),
        };

        var root = new Grid { RowSpacing = 8 };
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Cover
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Meta
        root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Title + TLDR
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Actions

        // Cover overlay stack
        var coverHost = new Grid { Height = 148 };
        coverHost.Children.Add(ViewHelpers.BuildCoverElement(_paths, v, _palette, 148));

        var (catFg, catBg) = _palette.GetCategoryPigment(v.EffectiveCategory);
        var topLeft = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            Spacing = 5,
            Margin = new Thickness(8),
            VerticalAlignment = VerticalAlignment.Top,
            HorizontalAlignment = HorizontalAlignment.Left,
        };
        topLeft.Children.Add(ViewHelpers.BuildBadge(v.EffectiveCategory, catFg, catBg));
        topLeft.Children.Add(ViewHelpers.BuildBadge(v.PenetrationLevel, _palette.Ink, _palette.SurfaceElevated));
        if (v.HasLocalVideo)
            topLeft.Children.Add(ViewHelpers.BuildBadge("可播", _palette.Done, _palette.DoneSoft));
        coverHost.Children.Add(topLeft);

        var bottomRight = new StackPanel
        {
            Orientation = Orientation.Horizontal,
            Spacing = 5,
            Margin = new Thickness(8),
            VerticalAlignment = VerticalAlignment.Bottom,
            HorizontalAlignment = HorizontalAlignment.Right,
        };
        if (v.HasLocalAudio || !string.IsNullOrWhiteSpace(v.MusicMeta?.Title))
            bottomRight.Children.Add(ViewHelpers.BuildBadge("♪ 音乐", _palette.BeatAmber, ClipThemePalette.Hex("#18181B", 215)));
        if (!string.IsNullOrWhiteSpace(v.Duration))
            bottomRight.Children.Add(ViewHelpers.BuildBadge(v.Duration, ClipThemePalette.Hex("#FFFFFF"), ClipThemePalette.Hex("#0F172A", 205)));
        coverHost.Children.Add(bottomRight);

        if (_multiSelectMode)
        {
            var chk = new CheckBox
            {
                IsChecked = _selectedIds.Contains(v.Id),
                HorizontalAlignment = HorizontalAlignment.Right,
                VerticalAlignment = VerticalAlignment.Top,
                Margin = new Thickness(4),
                MinWidth = 28,
            };
            chk.Click += (_, _) =>
            {
                if (chk.IsChecked == true) _selectedIds.Add(v.Id);
                else _selectedIds.Remove(v.Id);
                card.BorderBrush = _selectedIds.Contains(v.Id) ? _palette.AccentBrush : _palette.BorderBrush;
                card.BorderThickness = new Thickness(_selectedIds.Contains(v.Id) ? 2 : 1);
                RefreshBatchBar();
            };
            coverHost.Children.Add(chk);
        }

        coverHost.PointerEntered += (_, _) => MotionEffects.PlayCardHoverScale(card, _fxMode, true);
        coverHost.PointerExited += (_, _) => MotionEffects.PlayCardHoverScale(card, _fxMode, false);
        coverHost.Tapped += (_, _) =>
        {
            if (_multiSelectMode)
            {
                if (!_selectedIds.Add(v.Id)) _selectedIds.Remove(v.Id);
                card.BorderBrush = _selectedIds.Contains(v.Id) ? _palette.AccentBrush : _palette.BorderBrush;
                card.BorderThickness = new Thickness(_selectedIds.Contains(v.Id) ? 2 : 1);
                RefreshBatchBar();
                return;
            }
            _onOpenVideo(v);
        };
        SetRow(coverHost, 0);
        root.Children.Add(coverHost);

        // Meta row
        var metaText = $"{(!string.IsNullOrWhiteSpace(v.Author) ? $"@{v.Author}" : "未知博主")} · {ViewHelpers.PlatformLabel(v.Platform)}" +
                       (v.DiggCount > 0 ? $" · ♥ {ViewHelpers.FormatCompactNumber(v.DiggCount)}" : "") +
                       (v.CollectedAt.Length >= 10 ? $" · {v.CollectedAt[5..10]}" : "");
        var metaBlock = new TextBlock
        {
            Text = metaText,
            FontSize = 11.5,
            Foreground = _palette.InkMutedBrush,
            TextTrimming = TextTrimming.CharacterEllipsis,
            MaxLines = 1,
        };
        SetRow(metaBlock, 1);
        root.Children.Add(metaBlock);

        // Title + TLDR
        var bodyStack = new StackPanel { Spacing = 4 };
        var titleBlock = new TextBlock
        {
            Text = v.Title,
            FontSize = 14,
            FontWeight = FontWeights.SemiBold,
            Foreground = _palette.InkBrush,
            TextWrapping = TextWrapping.Wrap,
            MaxLines = 2,
            TextTrimming = TextTrimming.CharacterEllipsis,
        };
        var tldrBlock = new TextBlock
        {
            Text = string.IsNullOrWhiteSpace(v.Tldr) ? "点击进入双栏沉浸放映室查看穿透详情、逐字稿与音乐节拍。" : v.Tldr,
            FontSize = 12,
            Foreground = _palette.Ink2Brush,
            TextWrapping = TextWrapping.Wrap,
            MaxLines = 2,
            TextTrimming = TextTrimming.CharacterEllipsis,
        };
        bodyStack.Children.Add(titleBlock);
        bodyStack.Children.Add(tldrBlock);
        bodyStack.Tapped += (_, _) => _onOpenVideo(v);
        SetRow(bodyStack, 2);
        root.Children.Add(bodyStack);

        // Footer actions
        var footer = new Grid { ColumnSpacing = 6 };
        footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        footer.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        footer.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var starBtn = ViewHelpers.BuildPillButton(v.Starred ? "★" : "☆", _palette, v.Starred, () => _onToggleStar(v), 11.5);
        starBtn.Padding = new Thickness(8, 4, 8, 4);
        SetColumn(starBtn, 0);
        footer.Children.Add(starBtn);

        var nextStatus = v.Status == "done" ? "inbox" : (v.Status == "todo" ? "done" : "todo");
        var nextLabel = v.Status == "done" ? "回检阅" : (v.Status == "todo" ? "标吸收" : "待实操");
        var stBtn = ViewHelpers.BuildPillButton(nextLabel, _palette, false, () => _onSetStatus(v, nextStatus), 11);
        SetColumn(stBtn, 1);
        footer.Children.Add(stBtn);

        var clipBtn = ViewHelpers.BuildPillButton("→ ClipPro", _palette, false, () => _onPromoteClipPro(v), 11);
        clipBtn.HorizontalAlignment = HorizontalAlignment.Right;
        SetColumn(clipBtn, 2);
        footer.Children.Add(clipBtn);

        var openBtn = ViewHelpers.BuildPillButton("放映室", _palette, true, () => _onOpenVideo(v), 11);
        SetColumn(openBtn, 3);
        footer.Children.Add(openBtn);

        SetRow(footer, 3);
        root.Children.Add(footer);

        card.Child = root;
        return card;
    }

    private sealed class VideoCardTemplateFactory : IElementFactory
    {
        private readonly Func<VideoRecord, FrameworkElement> _builder;
        public VideoCardTemplateFactory(Func<VideoRecord, FrameworkElement> builder) => _builder = builder;

        public UIElement GetElement(ElementFactoryGetArgs args)
        {
            if (args.Data is VideoRecord v) return _builder(v);
            return new Border();
        }

        public void RecycleElement(ElementFactoryRecycleArgs args) { }
    }
}
