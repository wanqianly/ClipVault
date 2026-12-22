using ClipEcosystem.Core;
using ClipEcosystem.Core.Data;
using ClipEcosystem.Core.Models;
using ClipEcosystem.Core.Services;
using ClipEcosystem.UI.Controls;
using ClipEcosystem.UI.Theme;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Windows.Media.Core;
using Windows.Media.Playback;

namespace ClipVault.Native.Views;

internal sealed class ReadingStudioView : Grid, IDisposable
{
    private readonly WorkspacePaths _paths;
    private readonly ClipEcosystemStore _store;
    private readonly ClipVaultEngineClient _engine;
    private readonly ClipThemePalette _palette;
    private readonly ClipFxMode _fxMode;
    private readonly List<VideoRecord> _playlist;
    private readonly Action _onClose;
    private readonly Action _onChanged;
    private readonly Action<VideoRecord> _onPromoteAndOpenClipPro;
    private readonly Action<string> _onNotify;
    private readonly bool _readOnlySelfTest;

    private VideoRecord _video;
    private int _activeTab; // 0=重点, 1=深度, 2=热评, 3=逐字稿, 4=音乐节拍
    private bool _portraitFit;
    private ColumnDefinition? _leftColDef;
    private ColumnDefinition? _rightColDef;
    private MediaPlayer? _videoPlayer;
    private MediaPlayer? _audioPlayer;
    private DispatcherTimer? _posTimer;
    private AcousticWaveformView? _waveform;
    private readonly Grid _deckContent = new();
    private readonly StackPanel _tabBar = new() { Orientation = Orientation.Horizontal, Spacing = 6 };
    private readonly TextBlock _audioTimeText = new() { FontSize = 11.5 };
    private Button? _videoPlayBtn;
    private Button? _audioPlayBtn;

    public string CurrentVideoTitle => _video.Title;
    public long CurrentVideoId => _video.Id;
    public int ActiveTabIndex => _activeTab;

    public ReadingStudioView(
        WorkspacePaths paths,
        ClipEcosystemStore store,
        ClipVaultEngineClient engine,
        ClipThemePalette palette,
        ClipFxMode fxMode,
        VideoRecord video,
        List<VideoRecord> playlist,
        bool defaultPortraitFit,
        bool readOnlySelfTest,
        Action onClose,
        Action onChanged,
        Action<VideoRecord> onPromoteAndOpenClipPro,
        Action<string> onNotify)
    {
        _paths = paths;
        _store = store;
        _engine = engine;
        _palette = palette;
        _fxMode = fxMode;
        _video = store.GetVideoById(video.Id) ?? video;
        _playlist = playlist;
        _portraitFit = defaultPortraitFit;
        _readOnlySelfTest = readOnlySelfTest;
        _onClose = onClose;
        _onChanged = onChanged;
        _onPromoteAndOpenClipPro = onPromoteAndOpenClipPro;
        _onNotify = onNotify;

        Background = palette.BgBrush;
        RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Single-row header
        RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Split body

        BuildHeader();
        BuildSplitBody();
        MotionEffects.PlayEnter(this, fxMode, 10f);
    }

    public void SelectTab(int index)
    {
        _activeTab = Math.Clamp(index, 0, 4);
        RenderTabBar();
        RenderActiveTab();
    }

    private void BuildHeader()
    {
        var bar = new Border
        {
            Padding = new Thickness(14, 10, 14, 10),
            Background = _palette.TopbarBrush,
            BorderBrush = _palette.BorderBrush,
            BorderThickness = new Thickness(0, 0, 0, 1),
        };
        var grid = new Grid { ColumnSpacing = 10 };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });

        var left = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        left.Children.Add(ViewHelpers.BuildPillButton("← 返回", _palette, false, () => { Dispose(); _onClose(); }));
        left.Children.Add(ViewHelpers.BuildPillButton("‹", _palette, false, () => StepPlaylist(-1)));
        left.Children.Add(ViewHelpers.BuildPillButton("›", _palette, false, () => StepPlaylist(1)));
        SetColumn(left, 0);
        grid.Children.Add(left);

        var titleStack = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        titleStack.Children.Add(new TextBlock
        {
            Text = _video.Title,
            FontSize = 14.5,
            FontWeight = FontWeights.SemiBold,
            Foreground = _palette.InkBrush,
            MaxLines = 1,
            TextTrimming = TextTrimming.CharacterEllipsis,
        });
        titleStack.Children.Add(new TextBlock
        {
            Text = $"@{_video.Author} · {ViewHelpers.PlatformLabel(_video.Platform)} · {_video.PenetrationLevel}",
            FontSize = 11.5,
            Foreground = _palette.InkMutedBrush,
            MaxLines = 1,
        });
        SetColumn(titleStack, 1);
        grid.Children.Add(titleStack);

        var right = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        foreach (var (code, label) in new[] { ("inbox", "待检阅"), ("todo", "待实操"), ("done", "已吸收") })
        {
            right.Children.Add(ViewHelpers.BuildPillButton(label, _palette, _video.Status == code, () =>
            {
                if (_readOnlySelfTest) return;
                _store.UpdateVideoUserState(_video.VideoKey, status: code);
                _video.Status = code;
                _onChanged();
                _onNotify($"已标记为「{label}」");
            }, 11));
        }
        right.Children.Add(ViewHelpers.BuildPillButton(_video.Starred ? "★" : "☆", _palette, _video.Starred, () =>
        {
            if (_readOnlySelfTest) return;
            _video.Starred = !_video.Starred;
            _store.UpdateVideoUserState(_video.VideoKey, starred: _video.Starred);
            _onChanged();
        }, 11.5));
        right.Children.Add(ViewHelpers.BuildPillButton("复制核心思想", _palette, false, () =>
        {
            var prompt = $"标题：{_video.Title}\n核心结论：{_video.Tldr}\n重点：\n{string.Join("\n", _video.KeyPoints.Select(k => $"- {k}"))}";
            ViewHelpers.CopyText(prompt);
            _onNotify("已复制核心思想到剪贴板，可直接发给 Agent");
        }, 11));
        right.Children.Add(ViewHelpers.BuildPillButton("沉淀笔记", _palette, false, () =>
        {
            if (_readOnlySelfTest) return;
            _store.UpsertDistilledNote(new DistilledNoteRecord
            {
                Title = _video.Title,
                Summary = _video.Tldr,
                Category = _video.EffectiveCategory,
                ContentMd = $"# {_video.Title}\n\n> {_video.Tldr}\n\n## 核心重点\n{string.Join("\n", _video.KeyPoints.Select(k => $"- {k}"))}\n",
            });
            _onChanged();
            _onNotify("已沉淀到个人沉淀池（删原视频不丢）");
        }, 11));
        right.Children.Add(ViewHelpers.BuildPillButton("回收", _palette, false, () =>
        {
            if (_readOnlySelfTest) return;
            _store.DeleteVideoSoftOrHard(_video.Id, permanent: false);
            _onChanged();
            _onNotify("已移入回收站");
            Dispose();
            _onClose();
        }, 11));
        right.Children.Add(ViewHelpers.BuildPillButton("纳入 ClipPro", _palette, false, () => _ = ShowPromoteDialogAsync(), 11));
        right.Children.Add(ViewHelpers.BuildPillButton("去剪辑 →", _palette, true, () =>
        {
            if (_readOnlySelfTest) return;
            _onPromoteAndOpenClipPro(_video);
        }, 11));
        SetColumn(right, 2);
        grid.Children.Add(right);

        bar.Child = grid;
        SetRow(bar, 0);
        Children.Add(bar);
    }

    private void BuildSplitBody()
    {
        var split = new Grid { ColumnSpacing = 14, Padding = new Thickness(16, 12, 16, 14) };
        _leftColDef = new ColumnDefinition { Width = new GridLength(_portraitFit ? 0.62 : 1.05, GridUnitType.Star) };
        _rightColDef = new ColumnDefinition { Width = new GridLength(_portraitFit ? 1.38 : 1.0, GridUnitType.Star) };
        split.ColumnDefinitions.Add(_leftColDef);
        split.ColumnDefinitions.Add(_rightColDef);

        // Left: Native Media Stage + Keyframe Filmstrip
        var leftCard = new Border
        {
            Background = _palette.SurfaceBrush,
            BorderBrush = _palette.BorderBrush,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(14),
            Padding = new Thickness(12),
        };
        var leftStack = new Grid { RowSpacing = 10 };
        leftStack.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        leftStack.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        leftStack.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

        var localVideoAbs = ViewHelpers.ResolveLocalMediaPath(_paths, _video.LocalVideoPath);
        if (!string.IsNullOrEmpty(localVideoAbs))
        {
            var mpe = new MediaPlayerElement
            {
                AreTransportControlsEnabled = true,
                AutoPlay = false,
                Stretch = _portraitFit ? Stretch.Uniform : Stretch.Uniform,
                CornerRadius = new CornerRadius(10),
                Background = new SolidColorBrush(ClipThemePalette.Hex("#090C12")),
            };
            _videoPlayer = new MediaPlayer();
            _videoPlayer.Source = MediaSource.CreateFromUri(new Uri(localVideoAbs));
            mpe.SetMediaPlayer(_videoPlayer);
            SetRow(mpe, 0);
            leftStack.Children.Add(mpe);

            _posTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(220) };
            _posTimer.Tick += (_, _) =>
            {
                var pos = _audioPlayer?.PlaybackSession?.PlaybackState == MediaPlaybackState.Playing
                    ? _audioPlayer.PlaybackSession.Position.TotalSeconds
                    : _videoPlayer?.PlaybackSession?.Position.TotalSeconds ?? 0;
                _waveform?.UpdatePosition(pos);
                var dur = _audioPlayer?.PlaybackSession?.NaturalDuration.TotalSeconds ?? _video.MusicMeta.AudioDurationSec;
                _audioTimeText.Text = $"{ViewHelpers.FormatTime(pos)} / {ViewHelpers.FormatTime(dur)}";
            };
            _posTimer.Start();
        }
        else
        {
            var cover = new Grid { CornerRadius = new CornerRadius(10) };
            cover.Children.Add(ViewHelpers.BuildCoverElement(_paths, _video, _palette, 320));
            cover.Children.Add(new Border
            {
                VerticalAlignment = VerticalAlignment.Bottom,
                Margin = new Thickness(12),
                Padding = new Thickness(10, 6, 10, 6),
                CornerRadius = new CornerRadius(8),
                Background = new SolidColorBrush(ClipThemePalette.Hex("#0F172A", 205)),
                Child = new TextBlock { Text = "当前条目暂无本地 MP4 缓存，仅展示高清封面与穿透笔记", Foreground = new SolidColorBrush(ClipThemePalette.Hex("#FFFFFF")), FontSize = 12 },
            });
            SetRow(cover, 0);
            leftStack.Children.Add(cover);
        }

        // Video controls strip
        var ctrlRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
        _videoPlayBtn = ViewHelpers.BuildPillButton("播放 / 暂停", _palette, true, ToggleVideoPlay, 11.5);
        ctrlRow.Children.Add(_videoPlayBtn);
        foreach (var speed in new[] { 1.0, 1.25, 1.5, 2.0 })
        {
            ctrlRow.Children.Add(ViewHelpers.BuildPillButton($"{speed:0.##}x", _palette, false, () =>
            {
                if (_videoPlayer?.PlaybackSession != null) _videoPlayer.PlaybackSession.PlaybackRate = speed;
            }, 11));
        }
        Button? portraitBtn = null;
        portraitBtn = ViewHelpers.BuildPillButton(_portraitFit ? "竖屏适配: 开" : "竖屏适配: 关", _palette, _portraitFit, () =>
        {
            _portraitFit = !_portraitFit;
            if (_leftColDef != null && _rightColDef != null)
            {
                _leftColDef.Width = new GridLength(_portraitFit ? 0.62 : 1.05, GridUnitType.Star);
                _rightColDef.Width = new GridLength(_portraitFit ? 1.38 : 1.0, GridUnitType.Star);
            }
            if (portraitBtn != null) portraitBtn.Content = _portraitFit ? "竖屏适配: 开" : "竖屏适配: 关";
            _onNotify(_portraitFit ? "已切换竖屏双栏紧凑适配" : "已恢复默认画幅比例");
        }, 11);
        ctrlRow.Children.Add(portraitBtn);
        ctrlRow.Children.Add(ViewHelpers.BuildPillButton("编辑卡片", _palette, false, () => _ = ShowEditVideoDialogAsync(), 11));
        SetRow(ctrlRow, 1);
        leftStack.Children.Add(ctrlRow);

        // Keyframe filmstrip
        if (_video.Keyframes.Count > 0)
        {
            var strip = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8 };
            foreach (var kf in _video.Keyframes)
            {
                var absKf = ViewHelpers.ResolveLocalMediaPath(_paths, kf.EffectiveSrc);
                var frameBtn = new Border
                {
                    Width = 104,
                    Height = 68,
                    CornerRadius = new CornerRadius(8),
                    BorderBrush = _palette.BorderBrush,
                    BorderThickness = new Thickness(1),
                    Background = _palette.InsetBrush,
                };
                var frameGrid = new Grid();
                if (!string.IsNullOrEmpty(absKf))
                {
                    frameGrid.Children.Add(new Image
                    {
                        Source = new Microsoft.UI.Xaml.Media.Imaging.BitmapImage(new Uri(absKf)),
                        Stretch = Stretch.UniformToFill,
                    });
                }
                frameGrid.Children.Add(new Border
                {
                    VerticalAlignment = VerticalAlignment.Bottom,
                    HorizontalAlignment = HorizontalAlignment.Right,
                    Margin = new Thickness(3),
                    Padding = new Thickness(4, 1, 4, 1),
                    CornerRadius = new CornerRadius(4),
                    Background = new SolidColorBrush(ClipThemePalette.Hex("#0F172A", 205)),
                    Child = new TextBlock { Text = string.IsNullOrWhiteSpace(kf.Timestamp) ? "帧" : kf.Timestamp, FontSize = 10, Foreground = new SolidColorBrush(ClipThemePalette.Hex("#FFFFFF")) },
                });
                frameBtn.Child = frameGrid;
                var sec = kf.TimeSec > 0 ? kf.TimeSec : (ViewHelpers.ParseLeadingTimestampSec(kf.Timestamp) ?? 0);
                frameBtn.Tapped += (_, _) => SeekVideo(sec);
                strip.Children.Add(frameBtn);
            }
            var filmScroll = new ScrollViewer
            {
                HorizontalScrollBarVisibility = ScrollBarVisibility.Auto,
                VerticalScrollBarVisibility = ScrollBarVisibility.Disabled,
                Content = strip,
            };
            SetRow(filmScroll, 2);
            leftStack.Children.Add(filmScroll);
        }

        leftCard.Child = leftStack;
        SetColumn(leftCard, 0);
        split.Children.Add(leftCard);

        // Right: 5-Tab Reading Companion Deck + Quick Note Footer
        var rightCard = new Border
        {
            Background = _palette.SurfaceBrush,
            BorderBrush = _palette.BorderBrush,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(14),
            Padding = new Thickness(14),
        };
        var rightGrid = new Grid { RowSpacing = 10 };
        rightGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Hook card
        rightGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // 5 Tabs
        rightGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) }); // Body
        rightGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto }); // Quick note

        var hookCard = new Border
        {
            Padding = new Thickness(12, 9, 12, 9),
            CornerRadius = new CornerRadius(10),
            Background = _palette.AccentSoftBrush,
            Child = new StackPanel
            {
                Spacing = 2,
                Children =
                {
                    new TextBlock { Text = "核心记忆钩子", FontSize = 11, FontWeight = FontWeights.SemiBold, Foreground = _palette.AccentBrush },
                    new TextBlock { Text = string.IsNullOrWhiteSpace(_video.Tldr) ? "暂无摘要，可点击「编辑卡片」补充。" : _video.Tldr, FontSize = 13, FontWeight = FontWeights.Medium, Foreground = _palette.InkBrush, TextWrapping = TextWrapping.Wrap },
                },
            },
        };
        SetRow(hookCard, 0);
        rightGrid.Children.Add(hookCard);

        SetRow(_tabBar, 1);
        rightGrid.Children.Add(_tabBar);

        SetRow(_deckContent, 2);
        rightGrid.Children.Add(_deckContent);

        // Quick note bar
        var noteBox = new TextBox
        {
            Text = _video.UserNotes,
            PlaceholderText = "随手记一条我的批注（自动保存）…",
            CornerRadius = new CornerRadius(8),
        };
        noteBox.LostFocus += (_, _) =>
        {
            if (_readOnlySelfTest) return;
            _video.UserNotes = noteBox.Text;
            _store.UpdateVideoUserState(_video.VideoKey, userNotes: noteBox.Text);
        };
        SetRow(noteBox, 3);
        rightGrid.Children.Add(noteBox);

        rightCard.Child = rightGrid;
        SetColumn(rightCard, 1);
        split.Children.Add(rightCard);

        SetRow(split, 1);
        Children.Add(split);

        RenderTabBar();
        RenderActiveTab();
    }

    private void RenderTabBar()
    {
        _tabBar.Children.Clear();
        var tabs = new[]
        {
            $"重点讲解 {_video.KeyPoints.Count}",
            "深度精读",
            $"评论热评 {_video.Comments.Count}",
            "同步逐字稿",
            "♪ 音乐节拍",
        };
        for (int i = 0; i < tabs.Length; i++)
        {
            int idx = i;
            _tabBar.Children.Add(ViewHelpers.BuildPillButton(tabs[i], _palette, _activeTab == idx, () =>
            {
                _activeTab = idx;
                RenderTabBar();
                RenderActiveTab();
            }, 11.5));
        }
    }

    private void RenderActiveTab()
    {
        _deckContent.Children.Clear();
        UIElement view = _activeTab switch
        {
            1 => BuildDeepTab(),
            2 => BuildCommentsTab(),
            3 => BuildTranscriptTab(),
            4 => BuildMusicTab(),
            _ => BuildKeyPointsTab(),
        };
        _deckContent.Children.Add(view);
    }

    private UIElement BuildKeyPointsTab()
    {
        var stack = new StackPanel { Spacing = 8 };
        if (_video.KeyPoints.Count == 0)
        {
            stack.Children.Add(new TextBlock { Text = "暂无重点讲解条目。", Foreground = _palette.InkMutedBrush, FontSize = 13 });
        }
        foreach (var kp in _video.KeyPoints)
        {
            var sec = ViewHelpers.ParseLeadingTimestampSec(kp);
            var row = new Border
            {
                Padding = new Thickness(11, 8, 11, 8),
                CornerRadius = new CornerRadius(10),
                Background = _palette.InsetBrush,
                BorderBrush = _palette.BorderBrush,
                BorderThickness = new Thickness(1),
                Child = new TextBlock { Text = kp, FontSize = 12.5, Foreground = _palette.InkBrush, TextWrapping = TextWrapping.Wrap },
            };
            if (sec.HasValue) row.Tapped += (_, _) => SeekVideo(sec.Value);
            stack.Children.Add(row);
        }

        if (!string.IsNullOrWhiteSpace(_video.Pitfalls))
        {
            stack.Children.Add(new Border
            {
                Padding = new Thickness(11, 8, 11, 8),
                CornerRadius = new CornerRadius(10),
                Background = _palette.TodoSoftBrush,
                Child = new TextBlock { Text = $"避坑提醒：{_video.Pitfalls}", FontSize = 12, Foreground = _palette.TodoBrush, TextWrapping = TextWrapping.Wrap },
            });
        }

        if (_video.Steps.Count > 0)
        {
            stack.Children.Add(new TextBlock { Text = "实操清单", FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = _palette.Ink2Brush, Margin = new Thickness(0, 6, 0, 0) });
            for (int i = 0; i < _video.Steps.Count; i++)
            {
                int idx = i;
                var chk = new CheckBox
                {
                    Content = new TextBlock { Text = _video.Steps[i], TextWrapping = TextWrapping.Wrap, FontSize = 12.5, Foreground = _palette.InkBrush },
                    IsChecked = _video.ChecklistDone.Contains(idx),
                };
                chk.Click += (_, _) =>
                {
                    if (_readOnlySelfTest) return;
                    if (chk.IsChecked == true)
                    {
                        if (!_video.ChecklistDone.Contains(idx)) _video.ChecklistDone.Add(idx);
                    }
                    else _video.ChecklistDone.Remove(idx);
                    _store.UpdateVideoUserState(_video.VideoKey, checklistDone: _video.ChecklistDone);
                };
                stack.Children.Add(chk);
            }
        }
        return new ScrollViewer { Content = stack, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }

    private UIElement BuildDeepTab()
    {
        var stack = new StackPanel { Spacing = 10 };
        stack.Children.Add(new Border
        {
            Padding = new Thickness(12),
            CornerRadius = new CornerRadius(10),
            Background = _palette.InsetBrush,
            Child = new StackPanel
            {
                Spacing = 4,
                Children =
                {
                    new TextBlock { Text = "通俗解读", FontSize = 12, FontWeight = FontWeights.SemiBold, Foreground = _palette.AccentBrush },
                    new TextBlock { Text = string.IsNullOrWhiteSpace(_video.PlainExplainer) ? "暂无通俗解读。" : _video.PlainExplainer, FontSize = 13, Foreground = _palette.InkBrush, TextWrapping = TextWrapping.Wrap },
                },
            },
        });
        if (!string.IsNullOrWhiteSpace(_video.DeepInsights?.CoreThesis))
        {
            stack.Children.Add(new Border
            {
                Padding = new Thickness(12),
                CornerRadius = new CornerRadius(10),
                Background = _palette.InsetBrush,
                Child = new TextBlock { Text = $"核心论点：{_video.DeepInsights.CoreThesis}", FontSize = 12.5, Foreground = _palette.InkBrush, TextWrapping = TextWrapping.Wrap },
            });
        }
        if (_video.Resources.Count > 0)
        {
            stack.Children.Add(new TextBlock { Text = "提及资源", FontSize = 12.5, FontWeight = FontWeights.SemiBold, Foreground = _palette.Ink2Brush });
            foreach (var r in _video.Resources)
            {
                stack.Children.Add(new Border
                {
                    Padding = new Thickness(10, 6, 10, 6),
                    CornerRadius = new CornerRadius(8),
                    Background = _palette.InsetBrush,
                    Child = new TextBlock { Text = r, FontSize = 12, Foreground = _palette.InkBrush, TextWrapping = TextWrapping.Wrap },
                });
            }
        }
        return new ScrollViewer { Content = stack, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }

    private UIElement BuildCommentsTab()
    {
        var stack = new StackPanel { Spacing = 8 };
        if (!string.IsNullOrWhiteSpace(_video.CommentHighlights))
        {
            stack.Children.Add(new Border
            {
                Padding = new Thickness(11),
                CornerRadius = new CornerRadius(10),
                Background = _palette.AccentSoftBrush,
                Child = new TextBlock { Text = _video.CommentHighlights, FontSize = 12.5, Foreground = _palette.InkBrush, TextWrapping = TextWrapping.Wrap },
            });
        }
        if (_video.Comments.Count == 0)
            stack.Children.Add(new TextBlock { Text = "暂无高赞评论。", Foreground = _palette.InkMutedBrush, FontSize = 13 });
        foreach (var c in _video.Comments)
        {
            stack.Children.Add(new Border
            {
                Padding = new Thickness(11, 8, 11, 8),
                CornerRadius = new CornerRadius(10),
                Background = _palette.InsetBrush,
                Child = new StackPanel
                {
                    Spacing = 2,
                    Children =
                    {
                        new TextBlock { Text = $"{c.Author} · ♥ {ViewHelpers.FormatCompactNumber(c.EffectiveLikes)}", FontSize = 11, Foreground = _palette.InkMutedBrush },
                        new TextBlock { Text = c.EffectiveText, FontSize = 12.5, Foreground = _palette.InkBrush, TextWrapping = TextWrapping.Wrap },
                    },
                },
            });
        }
        return new ScrollViewer { Content = stack, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }

    private UIElement BuildTranscriptTab()
    {
        var grid = new Grid { RowSpacing = 8 };
        grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        grid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

        var top = new Grid { ColumnSpacing = 8 };
        top.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        top.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        var search = new TextBox { PlaceholderText = "在逐字稿中搜索关键词…" };
        var bodyBlock = new TextBlock
        {
            Text = string.IsNullOrWhiteSpace(_video.Transcript) ? "暂无逐字稿。" : _video.Transcript,
            FontSize = 13,
            LineHeight = 22,
            Foreground = _palette.InkBrush,
            TextWrapping = TextWrapping.Wrap,
            IsTextSelectionEnabled = true,
        };
        search.TextChanged += (_, _) =>
        {
            var q = search.Text.Trim();
            if (string.IsNullOrEmpty(q)) bodyBlock.Text = _video.Transcript;
            else
            {
                var lines = _video.Transcript.Split('\n').Where(l => l.Contains(q, StringComparison.OrdinalIgnoreCase)).ToList();
                bodyBlock.Text = lines.Count > 0 ? string.Join("\n", lines) : $"未找到包含「{q}」的片段。";
            }
        };
        SetColumn(search, 0);
        top.Children.Add(search);
        var copy = ViewHelpers.BuildPillButton("复制逐字稿", _palette, false, () => { ViewHelpers.CopyText(_video.Transcript); _onNotify("已复制逐字稿"); });
        SetColumn(copy, 1);
        top.Children.Add(copy);
        SetRow(top, 0);
        grid.Children.Add(top);

        var scroll = new ScrollViewer { Content = bodyBlock, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        SetRow(scroll, 1);
        grid.Children.Add(scroll);
        return grid;
    }

    private UIElement BuildMusicTab()
    {
        var m = _video.MusicMeta ?? new MusicMeta();
        var stack = new StackPanel { Spacing = 10 };
        var localAudioAbs = ViewHelpers.ResolveLocalMediaPath(_paths, m.LocalAudioPath);

        // Header track card
        var trackTitle = !string.IsNullOrWhiteSpace(m.Title) ? m.Title : (string.IsNullOrEmpty(localAudioAbs) ? "尚未识别或提取音乐" : "本地提取音轨");
        var bpmLabel = m.Bpm > 0 ? (m.BeatConfidence >= 0.16 ? $"BPM {m.Bpm:0.#} · 置信度 {(m.BeatConfidence * 100):0}%" : $"BPM — · 偏口播 / 弱节拍 ({(m.BeatConfidence * 100):0}%)") : "BPM 待分析";

        var trackCard = new Border
        {
            Padding = new Thickness(12),
            CornerRadius = new CornerRadius(10),
            Background = _palette.InsetBrush,
            BorderBrush = _palette.BorderBrush,
            BorderThickness = new Thickness(1),
            Child = new StackPanel
            {
                Spacing = 6,
                Children =
                {
                    new TextBlock { Text = $"♪ {trackTitle}", FontSize = 14.5, FontWeight = FontWeights.SemiBold, Foreground = _palette.InkBrush, TextWrapping = TextWrapping.Wrap },
                    new TextBlock { Text = $"作者：{(string.IsNullOrWhiteSpace(m.Author) ? "未知" : m.Author)} · {bpmLabel}", FontSize = 12, Foreground = _palette.Ink2Brush },
                    new StackPanel
                    {
                        Orientation = Orientation.Horizontal,
                        Spacing = 8,
                        Children =
                        {
                            ViewHelpers.BuildPillButton("提取 / 重新分析音轨", _palette, true, () => _ = ExtractMusicNowAsync(), 11.5),
                            ViewHelpers.BuildPillButton("收入 ClipPro 音乐池", _palette, false, () =>
                            {
                                if (_readOnlySelfTest) return;
                                _store.PromoteVideoToClipPro(_video.Id, includeMusic: true, includeFormat: false);
                                _onChanged();
                                _onNotify("已零拷贝纳入 ClipPro 音乐资产池");
                            }, 11.5),
                        },
                    },
                },
            },
        };
        stack.Children.Add(trackCard);

        // Win2D Acoustic Waveform
        _waveform = new AcousticWaveformView(68);
        _waveform.ApplyTheme(_palette);
        var dur = m.AudioDurationSec > 0 ? m.AudioDurationSec : ViewHelpers.ParseDurationSec(_video.Duration);
        _waveform.UpdateData(m.EnergyProfile, m.HighlightBeatsSec, dur, 0);
        _waveform.SeekRequested += sec =>
        {
            if (_audioPlayer?.Source != null) _audioPlayer.PlaybackSession.Position = TimeSpan.FromSeconds(sec);
            SeekVideo(sec);
        };
        stack.Children.Add(_waveform);

        // Audio preview controls
        if (!string.IsNullOrEmpty(localAudioAbs))
        {
            var pRow = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 10 };
            _audioPlayBtn = ViewHelpers.BuildPillButton("独立试听音频", _palette, false, () => ToggleAudioPreview(localAudioAbs), 11.5);
            pRow.Children.Add(_audioPlayBtn);
            _audioTimeText.Foreground = _palette.Ink2Brush;
            _audioTimeText.VerticalAlignment = VerticalAlignment.Center;
            _audioTimeText.Text = $"00:00 / {ViewHelpers.FormatTime(dur)}";
            pRow.Children.Add(_audioTimeText);
            stack.Children.Add(pRow);
        }

        if (m.HighlightBeatsSec.Count > 0)
        {
            stack.Children.Add(new TextBlock { Text = "强拍卡点时间戳（点击跳转）", FontSize = 12, FontWeight = FontWeights.SemiBold, Foreground = _palette.Ink2Brush });
            var wrap = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 6 };
            foreach (var sec in m.HighlightBeatsSec.Take(10))
            {
                wrap.Children.Add(ViewHelpers.BuildPillButton(ViewHelpers.FormatTime(sec), _palette, false, () => SeekVideo(sec), 11));
            }
            stack.Children.Add(new ScrollViewer { HorizontalScrollBarVisibility = ScrollBarVisibility.Auto, Content = wrap });
        }

        stack.Children.Add(new Border
        {
            Padding = new Thickness(10, 7, 10, 7),
            CornerRadius = new CornerRadius(8),
            Background = _palette.TodoSoftBrush,
            Child = new TextBlock
            {
                Text = string.IsNullOrWhiteSpace(m.ComplianceNote) ? ClipEcosystemStore.DefaultComplianceNote : m.ComplianceNote,
                FontSize = 11.5,
                Foreground = _palette.TodoBrush,
                TextWrapping = TextWrapping.Wrap,
            },
        });

        return new ScrollViewer { Content = stack, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    }

    private async Task ExtractMusicNowAsync()
    {
        if (_readOnlySelfTest) return;
        _onNotify("正在提取独立音轨与计算 48 柱声学波形…");
        var (ok, msg) = await _engine.ExtractMusicAsync(_video.Id);
        if (ok)
        {
            _video = _store.GetVideoById(_video.Id) ?? _video;
            RenderActiveTab();
            _onChanged();
        }
        _onNotify(msg);
    }

    private void ToggleVideoPlay()
    {
        if (_videoPlayer == null) return;
        _audioPlayer?.Pause();
        if (_videoPlayer.PlaybackSession.PlaybackState == MediaPlaybackState.Playing) _videoPlayer.Pause();
        else _videoPlayer.Play();
    }

    private void ToggleAudioPreview(string absAudio)
    {
        _videoPlayer?.Pause();
        if (_audioPlayer == null)
        {
            _audioPlayer = new MediaPlayer { Source = MediaSource.CreateFromUri(new Uri(absAudio)) };
        }
        if (_audioPlayer.PlaybackSession.PlaybackState == MediaPlaybackState.Playing)
        {
            _audioPlayer.Pause();
            if (_audioPlayBtn != null) _audioPlayBtn.Content = "独立试听音频";
        }
        else
        {
            _audioPlayer.Play();
            if (_audioPlayBtn != null) _audioPlayBtn.Content = "暂停试听";
        }
    }

    private void SeekVideo(double sec)
    {
        if (_videoPlayer?.PlaybackSession == null) return;
        _videoPlayer.PlaybackSession.Position = TimeSpan.FromSeconds(Math.Max(0, sec));
    }

    private void StepPlaylist(int delta)
    {
        if (_playlist.Count <= 1) return;
        int idx = _playlist.FindIndex(v => v.Id == _video.Id);
        if (idx < 0) return;
        int nextIdx = (idx + delta + _playlist.Count) % _playlist.Count;
        DisposeMedia();
        _video = _store.GetVideoById(_playlist[nextIdx].Id) ?? _playlist[nextIdx];
        Children.Clear();
        BuildHeader();
        BuildSplitBody();
    }

    private async Task ShowPromoteDialogAsync()
    {
        if (_readOnlySelfTest) return;
        var chkMusic = new CheckBox { Content = "音乐与节拍（零拷贝引用 audio.m4a + BPM 波形）", IsChecked = _video.HasLocalAudio || !string.IsNullOrWhiteSpace(_video.MusicMeta.Title) };
        var chkFmt = new CheckBox { Content = "格式与节奏规范（画幅 / FPS / 钩子结构）", IsChecked = true };
        var chkTpl = new CheckBox { Content = "登记为待复刻模板（ClipPro 模板资产）", IsChecked = false };
        var chkPrj = new CheckBox { Content = "同时创建关联剪辑草稿工程", IsChecked = false };
        var body = new StackPanel { Spacing = 8, Children = { chkMusic, chkFmt, chkTpl, chkPrj } };
        var dlg = new ContentDialog
        {
            Title = "零拷贝纳入 ClipPro 共享资产",
            Content = body,
            PrimaryButtonText = "立即纳入",
            CloseButtonText = "取消",
            XamlRoot = XamlRoot,
        };
        if (await dlg.ShowAsync() == ContentDialogResult.Primary)
        {
            _store.PromoteVideoToClipPro(
                _video.Id,
                chkMusic.IsChecked == true,
                chkFmt.IsChecked == true,
                chkTpl.IsChecked == true,
                chkPrj.IsChecked == true);
            _onChanged();
            _onNotify("已零拷贝纳入 ClipPro 共享资产池，打开 ClipPro 立即可用");
        }
    }

    private async Task ShowEditVideoDialogAsync()
    {
        if (_readOnlySelfTest) return;
        var titleBox = new TextBox { Header = "标题", Text = _video.Title };
        var tldrBox = new TextBox { Header = "核心记忆钩子 (TLDR)", Text = _video.Tldr, AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, Height = 72 };
        var catBox = new TextBox { Header = "分类", Text = _video.EffectiveCategory };
        var plainBox = new TextBox { Header = "通俗解读", Text = _video.PlainExplainer, AcceptsReturn = true, TextWrapping = TextWrapping.Wrap, Height = 84 };
        var body = new StackPanel { Spacing = 10, Width = 440, Children = { titleBox, tldrBox, catBox, plainBox } };
        var dlg = new ContentDialog
        {
            Title = "编辑卡片信息",
            Content = body,
            PrimaryButtonText = "保存修改",
            CloseButtonText = "取消",
            XamlRoot = XamlRoot,
        };
        if (await dlg.ShowAsync() == ContentDialogResult.Primary)
        {
            _store.UpdateVideoEditorial(_video.Id, titleBox.Text.Trim(), tldrBox.Text.Trim(), catBox.Text.Trim(), plainBox.Text.Trim());
            _video = _store.GetVideoById(_video.Id) ?? _video;
            Children.Clear();
            BuildHeader();
            BuildSplitBody();
            _onChanged();
            _onNotify("已保存卡片修改");
        }
    }

    private void DisposeMedia()
    {
        _posTimer?.Stop();
        _posTimer = null;
        try { _videoPlayer?.Pause(); _videoPlayer?.Dispose(); } catch { }
        _videoPlayer = null;
        try { _audioPlayer?.Pause(); _audioPlayer?.Dispose(); } catch { }
        _audioPlayer = null;
    }

    public void Dispose() => DisposeMedia();
}
