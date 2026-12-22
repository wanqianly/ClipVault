using ClipEcosystem.Core.Data;
using ClipEcosystem.Core.Models;
using ClipEcosystem.UI.Controls;
using ClipEcosystem.UI.Theme;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;

namespace ClipVault.Native.Views;

internal sealed class DistilleryView : Grid
{
    private readonly ClipEcosystemStore _store;
    private readonly ClipThemePalette _palette;
    private readonly ClipFxMode _fxMode;
    private readonly bool _readOnlySelfTest;
    private readonly Action _onChanged;
    private readonly Action<DistilledNoteRecord> _onSendToClipPro;
    private readonly Action<string> _onNotify;

    private List<DistilledNoteRecord> _notes;
    private DistilledNoteRecord? _selected;
    private readonly StackPanel _listPanel = new() { Spacing = 8 };
    private readonly Grid _editorHost = new();

    public DistilleryView(
        ClipEcosystemStore store,
        ClipThemePalette palette,
        ClipFxMode fxMode,
        bool readOnlySelfTest,
        Action onChanged,
        Action<DistilledNoteRecord> onSendToClipPro,
        Action<string> onNotify)
    {
        _store = store;
        _palette = palette;
        _fxMode = fxMode;
        _readOnlySelfTest = readOnlySelfTest;
        _onChanged = onChanged;
        _onSendToClipPro = onSendToClipPro;
        _onNotify = onNotify;
        _notes = store.ListDistilledNotes();
        _selected = _notes.FirstOrDefault();

        Padding = new Thickness(18, 14, 18, 18);
        ColumnSpacing = 14;
        ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(320) });
        ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });

        var leftCard = new Border
        {
            Background = palette.SurfaceBrush,
            BorderBrush = palette.BorderBrush,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(14),
            Padding = new Thickness(12),
        };
        var leftGrid = new Grid { RowSpacing = 10 };
        leftGrid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        leftGrid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });

        var leftHead = new Grid();
        leftHead.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(1, GridUnitType.Star) });
        leftHead.ColumnDefinitions.Add(new ColumnDefinition { Width = GridLength.Auto });
        leftHead.Children.Add(new TextBlock { Text = $"个人沉淀池（{_notes.Count}）", FontSize = 14.5, FontWeight = FontWeights.SemiBold, Foreground = palette.InkBrush, VerticalAlignment = VerticalAlignment.Center });
        var addBtn = ViewHelpers.BuildPillButton("+ 新建", palette, true, () =>
        {
            if (_readOnlySelfTest) return;
            var created = _store.UpsertDistilledNote(new DistilledNoteRecord { Title = "新沉淀笔记", Category = "知识沉淀", ContentMd = "" });
            _notes = _store.ListDistilledNotes();
            _selected = _notes.FirstOrDefault(n => n.Id == created.Id) ?? created;
            RenderList();
            RenderEditor();
            _onChanged();
        }, 11.5);
        SetColumn(addBtn, 1);
        leftHead.Children.Add(addBtn);
        SetRow(leftHead, 0);
        leftGrid.Children.Add(leftHead);

        var listScroll = new ScrollViewer { Content = _listPanel, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
        SetRow(listScroll, 1);
        leftGrid.Children.Add(listScroll);
        leftCard.Child = leftGrid;
        SetColumn(leftCard, 0);
        Children.Add(leftCard);

        var rightCard = new Border
        {
            Background = palette.SurfaceBrush,
            BorderBrush = palette.BorderBrush,
            BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(14),
            Padding = new Thickness(16),
            Child = _editorHost,
        };
        SetColumn(rightCard, 1);
        Children.Add(rightCard);

        RenderList();
        RenderEditor();
        MotionEffects.PlayEnter(this, _fxMode, 10f);
    }

    private void RenderList()
    {
        _listPanel.Children.Clear();
        if (_notes.Count == 0)
        {
            _listPanel.Children.Add(new TextBlock { Text = "暂无沉淀笔记。\n在双栏放映室或点上方「+ 新建」开始沉淀，原视频删除也不会丢失。", Foreground = _palette.InkMutedBrush, TextWrapping = TextWrapping.Wrap, FontSize = 12.5 });
            return;
        }
        foreach (var note in _notes)
        {
            var isSel = _selected?.Id == note.Id;
            var item = new Border
            {
                Padding = new Thickness(10, 8, 10, 8),
                CornerRadius = new CornerRadius(10),
                Background = isSel ? _palette.AccentSoftBrush : _palette.InsetBrush,
                BorderBrush = isSel ? _palette.AccentBrush : _palette.BorderBrush,
                BorderThickness = new Thickness(1),
                Child = new StackPanel
                {
                    Spacing = 3,
                    Children =
                    {
                        new TextBlock { Text = note.Title, FontSize = 13, FontWeight = FontWeights.SemiBold, Foreground = _palette.InkBrush, MaxLines = 1, TextTrimming = TextTrimming.CharacterEllipsis },
                        new TextBlock { Text = string.IsNullOrWhiteSpace(note.Summary) ? note.Category : note.Summary, FontSize = 11.5, Foreground = _palette.InkMutedBrush, MaxLines = 2, TextTrimming = TextTrimming.CharacterEllipsis },
                    },
                },
            };
            item.Tapped += (_, _) =>
            {
                _selected = note;
                RenderList();
                RenderEditor();
            };
            _listPanel.Children.Add(item);
        }
    }

    private void RenderEditor()
    {
        _editorHost.Children.Clear();
        if (_selected == null)
        {
            _editorHost.Children.Add(new TextBlock { Text = "选择左侧一篇沉淀笔记，或点击「+ 新建」创建你的独有知识资产。", Foreground = _palette.InkMutedBrush, HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center });
            return;
        }

        var note = _selected;
        var grid = new Grid { RowSpacing = 10 };
        grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });
        grid.RowDefinitions.Add(new RowDefinition { Height = new GridLength(1, GridUnitType.Star) });
        grid.RowDefinitions.Add(new RowDefinition { Height = GridLength.Auto });

        var titleBox = new TextBox { Header = "笔记标题", Text = note.Title };
        var summaryBox = new TextBox { Header = "一句话摘要", Text = note.Summary };
        var contentBox = new TextBox
        {
            Header = "正文（Markdown）",
            Text = note.ContentMd,
            AcceptsReturn = true,
            TextWrapping = TextWrapping.Wrap,
            VerticalAlignment = VerticalAlignment.Stretch,
        };

        var actions = new StackPanel { Orientation = Orientation.Horizontal, Spacing = 8, HorizontalAlignment = HorizontalAlignment.Right };
        actions.Children.Add(ViewHelpers.BuildPillButton("删除笔记", _palette, false, () => _ = ConfirmDeleteAsync(note), 11.5));
        actions.Children.Add(ViewHelpers.BuildPillButton("保存笔记", _palette, true, () =>
        {
            if (_readOnlySelfTest) return;
            note.Title = titleBox.Text.Trim();
            note.Summary = summaryBox.Text.Trim();
            note.ContentMd = contentBox.Text;
            _store.UpsertDistilledNote(note);
            _notes = _store.ListDistilledNotes();
            RenderList();
            _onChanged();
            _onNotify("已保存沉淀笔记");
        }, 11.5));
        actions.Children.Add(ViewHelpers.BuildPillButton("送进 ClipPro 当脚本 →", _palette, false, () =>
        {
            if (_readOnlySelfTest) return;
            _onSendToClipPro(note);
        }, 11.5));

        SetRow(titleBox, 0);
        SetRow(summaryBox, 1);
        SetRow(contentBox, 2);
        SetRow(actions, 3);
        grid.Children.Add(titleBox);
        grid.Children.Add(summaryBox);
        grid.Children.Add(contentBox);
        grid.Children.Add(actions);

        _editorHost.Children.Add(grid);
    }

    private async Task ConfirmDeleteAsync(DistilledNoteRecord note)
    {
        if (_readOnlySelfTest) return;
        var dlg = new ContentDialog
        {
            Title = "确认删除沉淀笔记？",
            Content = $"将永久删除「{note.Title}」，此操作不可撤销。",
            PrimaryButtonText = "确认删除",
            CloseButtonText = "取消",
            XamlRoot = XamlRoot,
        };
        if (await dlg.ShowAsync() == ContentDialogResult.Primary)
        {
            _store.DeleteDistilledNote(note.Id);
            _notes = _store.ListDistilledNotes();
            _selected = _notes.FirstOrDefault();
            RenderList();
            RenderEditor();
            _onChanged();
            _onNotify("已删除沉淀笔记");
        }
    }
}
