using ClipEcosystem.Core;
using ClipEcosystem.Core.Models;
using ClipEcosystem.UI.Controls;
using ClipEcosystem.UI.Theme;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;

namespace ClipVault.Native.Views;

internal sealed class CreatorZoneView : Grid
{
    private readonly WorkspacePaths _paths;
    private readonly ClipThemePalette _palette;
    private readonly ClipFxMode _fxMode;
    private readonly List<FollowedCreatorRecord> _creators;
    private readonly List<VideoRecord> _allCreatorVideos;
    private readonly Action<VideoRecord> _onOpenVideo;
    private readonly Action<string, string> _onAddCreator;
    private readonly Action<FollowedCreatorRecord> _onRemoveCreator;

    private long? _selectedCreatorId;
    private int _activeIndex;
    private readonly StackPanel _creatorBar = new() { Orientation = Orientation.Horizontal, Spacing = 8 };
    private readonly Grid _stageHost = new();
    private readonly TextBlock _counterText = new() { FontSize = 12.5, HorizontalAlignment = HorizontalAlignment.Center };

    public CreatorZoneView(
        WorkspacePaths paths,
        ClipThemePalette palette,
        ClipFxMode fxMode,
        List<FollowedCreatorRecord> creators,
        List<VideoRecord> allCreatorVideos,
        Action<VideoRecord> onOpenVideo,
        Action<string, string> onAddCreator,
        Action<FollowedCreatorRecord> onRemoveCreator)
    {
        _paths = paths;
        _palette = palette;
        _fxMode = fxMode;
        _creators = creators;
        _allCreatorVideos = allCreatorVideos;
        _onOpenVideo = onOpenVideo;
        _onAddCreator = onAddCreator;
        _onRemoveCreator = onRemoveCreator;

        Padding = new Thickness(20, 14, 20, 20);
        RowSpacing = 14;
        RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Creator selector bar
        RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Stacked deck stage
        RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Controls

        var topGrid = new Grid { ColumnSpacing = 10 };
        topGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        topGrid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var barScroll = new ScrollViewer
        {
            HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
            VerticalScrollBarVisibility = ScrollBarVisibility.Disabled,
            Content = _creatorBar,
        };
        SetColumn(barScroll, 0);
        topGrid.Children.Add(barScroll);

        var rightOps = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
        rightOps.Children.Add(ViewHelpers.BuildPillButton("+ 关注博主", _palette, true, () => _ = ShowAddCreatorDialogAsync()));
        SetColumn(rightOps, 1);
        topGrid.Children.Add(rightOps);

        SetRow(topGrid, 0);
        Children.Add(topGrid);

        SetRow(_stageHost, 1);
        Children.Add(_stageHost);

        var navRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 14, HorizontalAlignment = HorizontalAlignment.Center };
        navRow.Children.Add(ViewHelpers.BuildPillButton("← 上一张", _palette, false, () => StepCard(-1)));
        _counterText.Foreground = _palette.Ink2Brush;
        _counterText.VerticalAlignment = VerticalAlignment.Center;
        navRow.Children.Add(_counterText);
        navRow.Children.Add(ViewHelpers.BuildPillButton("下一张 →", _palette, false, () => StepCard(1)));
        SetRow(navRow, 2);
        Children.Add(navRow);

        RenderCreatorBar();
        RenderStage();
    }

    private List<VideoRecord> FilteredVideos()
    {
        if (!_selectedCreatorId.HasValue) return _allCreatorVideos;
        var creator = _creators.FirstOrDefault(c => c.Id == _selectedCreatorId.Value);
        if (creator == null) return _allCreatorVideos;
        return _allCreatorVideos.Where(v =>
            string.Equals(v.Platform, creator.Platform, StringComparison.OrdinalIgnoreCase) &&
            ((!string.IsNullOrWhiteSpace(creator.SecUid) && string.Equals(v.AuthorSecUid, creator.SecUid, StringComparison.OrdinalIgnoreCase)) ||
             string.Equals(v.Author, creator.Nickname, StringComparison.OrdinalIgnoreCase))).ToList();
    }

    private void RenderCreatorBar()
    {
        _creatorBar.Children.Clear();
        _creatorBar.Children.Add(ViewHelpers.BuildPillButton($"全部重点博主 ({_allCreatorVideos.Count})", _palette, !_selectedCreatorId.HasValue, () =>
        {
            _selectedCreatorId = null;
            _activeIndex = 0;
            RenderCreatorBar();
            RenderStage();
        }));
        foreach (var c in _creators)
        {
            var isSelected = _selectedCreatorId == c.Id;
            var chip = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 4 };
            chip.Children.Add(ViewHelpers.BuildPillButton($"@{c.Nickname} ({c.VideoCount})", _palette, isSelected, () =>
            {
                _selectedCreatorId = c.Id;
                _activeIndex = 0;
                RenderCreatorBar();
                RenderStage();
            }));
            if (isSelected)
            {
                var del = ViewHelpers.BuildPillButton("×", _palette, false, () => _onRemoveCreator(c), 11);
                del.Padding = new Thickness(7, 4, 7, 4);
                ToolTipService.SetToolTip(del, "取消重点关注（保留主库视频）");
                chip.Children.Add(del);
            }
            _creatorBar.Children.Add(chip);
        }
    }

    private void StepCard(int delta)
    {
        var list = FilteredVideos();
        if (list.Count == 0) return;
        _activeIndex = (_activeIndex + delta + list.Count) % list.Count;
        RenderStage();
    }

    private void RenderStage()
    {
        _stageHost.Children.Clear();
        var list = FilteredVideos();
        if (list.Count == 0)
        {
            _counterText.Text = "0 / 0";
            _stageHost.Children.Add(new TextBlock
            {
                Text = "该重点博主暂无同步视频，点击上方「+ 关注博主」或回到主库查看。",
                FontSize = 14,
                Foreground = _palette.InkMutedBrush,
                HorizontalAlignment = HorizontalAlignment.Center,
                VerticalAlignment = VerticalAlignment.Center,
            });
            return;
        }

        if (_activeIndex >= list.Count) _activeIndex = list.Count - 1;
        _counterText.Text = $"{_activeIndex + 1} / {list.Count}";

        // Prev / Next side preview cards (layered iOS-style deck)
        if (list.Count > 1)
        {
            var prev = BuildDeckCard(list[(_activeIndex - 1 + list.Count) % list.Count], false);
            prev.Margin = new Thickness(-260, 26, 0, 26);
            prev.HorizontalAlignment = HorizontalAlignment.Center;
            prev.Opacity = 0.48;
            prev.Tapped += (_, _) => StepCard(-1);
            _stageHost.Children.Add(prev);

            var next = BuildDeckCard(list[(_activeIndex + 1) % list.Count], false);
            next.Margin = new Thickness(260, 26, 0, 26);
            next.HorizontalAlignment = HorizontalAlignment.Center;
            next.Opacity = 0.48;
            next.Tapped += (_, _) => StepCard(1);
            _stageHost.Children.Add(next);
        }

        var center = BuildDeckCard(list[_activeIndex], true);
        center.HorizontalAlignment = HorizontalAlignment.Center;
        _stageHost.Children.Add(center);
        MotionEffects.PlayEnter(center, _fxMode, 14f);
    }

    private Border BuildDeckCard(VideoRecord v, bool focused)
    {
        var card = new Border
        {
            Width = focused ? 560 : 420,
            MaxHeight = focused ? 520 : 430,
            Background = _palette.SurfaceElevatedBrush,
            BorderBrush = focused ? _palette.AccentBrush : _palette.BorderBrush,
            BorderThickness = new Thickness(focused ? 1.5 : 1),
            CornerRadius = new CornerRadius(18),
            Padding = new Thickness(16),
        };

        var root = new Grid { RowSpacing = 10 };
        root.RowDefinitions.Add(new RowDefinition { Height = new GridLength(focused ? 290 : 230) });
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        root.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

        var cover = ViewHelpers.BuildCoverElement(_paths, v, _palette, focused ? 290 : 230);
        SetRow(cover, 0);
        root.Children.Add(cover);

        var (fg, bg) = _palette.GetCategoryPigment(v.EffectiveCategory);
        var badges = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        badges.Children.Add(ViewHelpers.BuildBadge(v.EffectiveCategory, fg, bg));
        badges.Children.Add(ViewHelpers.BuildBadge($"@{v.Author}", _palette.Accent, _palette.AccentSoft));
        if (v.HasLocalVideo) badges.Children.Add(ViewHelpers.BuildBadge("本地可播", _palette.Done, _palette.DoneSoft));
        if (!string.IsNullOrWhiteSpace(v.Duration)) badges.Children.Add(ViewHelpers.BuildBadge(v.Duration, _palette.Ink2, _palette.Inset));
        SetRow(badges, 1);
        root.Children.Add(badges);

        var info = new StackPanel { Spacing = 5 };
        info.Children.Add(new TextBlock
        {
            Text = v.Title,
            FontSize = focused ? 18 : 14,
            FontWeight = FontWeights.Bold,
            Foreground = _palette.InkBrush,
            TextWrapping = TextWrapping.Wrap,
            MaxLines = 2,
        });
        info.Children.Add(new TextBlock
        {
            Text = string.IsNullOrWhiteSpace(v.Tldr) ? "暂无核心记忆钩子，打开放映室查看全部穿透内容。" : v.Tldr,
            FontSize = 12.5,
            Foreground = _palette.Ink2Brush,
            TextWrapping = TextWrapping.Wrap,
            MaxLines = 2,
        });
        SetRow(info, 2);
        root.Children.Add(info);

        if (focused)
        {
            var actions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, HorizontalAlignment = HorizontalAlignment.Right };
            actions.Children.Add(ViewHelpers.BuildPillButton("原视频链接 ↗", _palette, false, () => ViewHelpers.OpenExternalUrl(v.Url)));
            actions.Children.Add(ViewHelpers.BuildPillButton("查看穿透详情", _palette, true, () => _onOpenVideo(v)));
            SetRow(actions, 3);
            root.Children.Add(actions);
        }

        card.Child = root;
        return card;
    }

    private async Task ShowAddCreatorDialogAsync()
    {
        var platBox = new ComboBox { Header = "平台", SelectedIndex = 0, HorizontalAlignment = HorizontalAlignment.Stretch };
        platBox.Items.Add(new ComboBoxItem { Content = "抖音", Tag = "douyin" });
        platBox.Items.Add(new ComboBoxItem { Content = "B站", Tag = "bilibili" });
        platBox.Items.Add(new ComboBoxItem { Content = "小红书", Tag = "xiaohongshu" });
        platBox.Items.Add(new ComboBoxItem { Content = "快手", Tag = "kuaishou" });
        platBox.Items.Add(new ComboBoxItem { Content = "YouTube", Tag = "youtube" });
        platBox.Items.Add(new ComboBoxItem { Content = "视频号", Tag = "channels" });
        var nickBox = new TextBox { Header = "博主昵称", PlaceholderText = "例如：某个你重点关注的创作者" };
        var body = new StackPanel { Spacing = 10 };
        body.Children.Add(platBox);
        body.Children.Add(nickBox);

        var dlg = new ContentDialog
        {
            Title = "添加重点关注博主",
            Content = body,
            PrimaryButtonText = "保存关注",
            CloseButtonText = "取消",
            XamlRoot = XamlRoot,
        };
        if (await dlg.ShowAsync() == ContentDialogResult.Primary && !string.IsNullOrWhiteSpace(nickBox.Text))
        {
            var plat = (platBox.SelectedItem as ComboBoxItem)?.Tag?.ToString() ?? "douyin";
            _onAddCreator(plat, nickBox.Text.Trim());
        }
    }
}
