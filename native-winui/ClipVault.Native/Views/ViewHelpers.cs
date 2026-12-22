using System.Diagnostics;
using System.Text.RegularExpressions;
using ClipEcosystem.Core;
using ClipEcosystem.Core.Models;
using ClipEcosystem.UI.Theme;
using Microsoft.UI.Text;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using Microsoft.UI.Xaml.Media.Imaging;
using Windows.ApplicationModel.DataTransfer;
using Windows.UI;

namespace ClipVault.Native.Views;

internal static class ViewHelpers
{
    public static string PlatformLabel(string? id) => (id ?? "douyin").ToLowerInvariant() switch
    {
        "channels" => "视频号",
        "bilibili" => "B站",
        "xiaohongshu" => "小红书",
        "kuaishou" => "快手",
        "youtube" => "YouTube",
        _ => "抖音",
    };

    public static string StatusLabel(string? status) => (status ?? "inbox").ToLowerInvariant() switch
    {
        "todo" => "待实操",
        "done" => "已吸收",
        "trash" => "回收站",
        "starred" => "标星精选",
        "all" => "全部收藏",
        _ => "待检阅",
    };

    public static string FormatCompactNumber(long n)
    {
        if (n >= 10000) return $"{n / 10000.0:0.#}万";
        if (n >= 1000) return $"{n / 1000.0:0.#}k";
        return n.ToString();
    }

    public static string FormatTime(double sec)
    {
        if (double.IsNaN(sec) || sec < 0) sec = 0;
        var ts = TimeSpan.FromSeconds(sec);
        return ts.TotalHours >= 1 ? $"{(int)ts.TotalHours}:{ts.Minutes:D2}:{ts.Seconds:D2}" : $"{ts.Minutes:D2}:{ts.Seconds:D2}";
    }

    public static double? ParseLeadingTimestampSec(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var m = Regex.Match(text, @"(?:\[|^|\s)(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\]|\s|$|[-–—])");
        if (!m.Success) return null;
        int a = int.Parse(m.Groups[1].Value);
        int b = int.Parse(m.Groups[2].Value);
        if (m.Groups[3].Success)
            return a * 3600 + b * 60 + int.Parse(m.Groups[3].Value);
        return a * 60 + b;
    }

    public static double ParseDurationSec(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return 0;
        var s = raw.Trim();
        if (double.TryParse(s, out var plain)) return plain;
        var parts = s.Split(':');
        if (parts.Length == 2 && double.TryParse(parts[0], out var m) && double.TryParse(parts[1], out var sec))
            return m * 60 + sec;
        if (parts.Length == 3 && double.TryParse(parts[0], out var h) && double.TryParse(parts[1], out var m3) && double.TryParse(parts[2], out var s3))
            return h * 3600 + m3 * 60 + s3;
        return 0;
    }

    public static string ResolveLocalMediaPath(WorkspacePaths paths, string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
        try
        {
            var resolved = paths.ResolveMediaAbsolutePath(raw);
            return File.Exists(resolved) ? resolved : string.Empty;
        }
        catch
        {
            return string.Empty;
        }
    }

    public static FrameworkElement BuildCoverElement(
        WorkspacePaths paths,
        VideoRecord video,
        ClipThemePalette palette,
        double height = 148)
    {
        var (fg, bg) = palette.GetCategoryPigment(video.EffectiveCategory);
        var host = new Grid
        {
            Height = height,
            CornerRadius = new CornerRadius(10),
            Background = new SolidColorBrush(bg),
        };

        var mono = new TextBlock
        {
            Text = string.IsNullOrWhiteSpace(video.EffectiveCategory) ? "CV" : video.EffectiveCategory[..Math.Min(2, video.EffectiveCategory.Length)],
            FontSize = 26,
            FontWeight = FontWeights.Bold,
            Foreground = new SolidColorBrush(fg),
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            Opacity = 0.55,
        };
        host.Children.Add(mono);

        var candidate = video.Keyframes.FirstOrDefault()?.EffectiveSrc;
        var localPath = ResolveLocalMediaPath(paths, candidate);
        if (string.IsNullOrEmpty(localPath)) localPath = ResolveLocalMediaPath(paths, video.CoverUrl);

        if (!string.IsNullOrEmpty(localPath))
        {
            var img = new Image
            {
                Stretch = Stretch.UniformToFill,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                VerticalAlignment = VerticalAlignment.Stretch,
            };
            try
            {
                img.Source = new BitmapImage(new Uri(localPath));
                host.Children.Add(img);
            }
            catch { }
        }
        else if (!string.IsNullOrWhiteSpace(video.CoverUrl) && video.CoverUrl.StartsWith("http", StringComparison.OrdinalIgnoreCase))
        {
            var img = new Image
            {
                Stretch = Stretch.UniformToFill,
                HorizontalAlignment = HorizontalAlignment.Stretch,
                VerticalAlignment = VerticalAlignment.Stretch,
            };
            try
            {
                img.Source = new BitmapImage(new Uri(video.CoverUrl));
                img.ImageFailed += (_, _) => img.Visibility = Visibility.Collapsed;
                host.Children.Add(img);
            }
            catch { }
        }

        return host;
    }

    public static Border BuildBadge(string text, Color fg, Color bg, double fontSize = 10.5)
    {
        return new Border
        {
            Background = new SolidColorBrush(bg),
            CornerRadius = new CornerRadius(999),
            Padding = new Thickness(7, 2, 7, 2),
            Child = new TextBlock
            {
                Text = text,
                FontSize = fontSize,
                FontWeight = FontWeights.SemiBold,
                Foreground = new SolidColorBrush(fg),
            },
        };
    }

    public static Button BuildPillButton(
        string text,
        ClipThemePalette palette,
        bool active = false,
        Action? onClick = null,
        double fontSize = 12)
    {
        var btn = new Button
        {
            Content = text,
            FontSize = fontSize,
            FontWeight = active ? FontWeights.SemiBold : FontWeights.Normal,
            Padding = new Thickness(10, 5, 10, 5),
            CornerRadius = new CornerRadius(8),
            Background = active ? palette.AccentBrush : palette.SurfaceBrush,
            Foreground = active ? palette.AccentInkBrush : palette.Ink2Brush,
            BorderBrush = active ? palette.AccentBrush : palette.BorderBrush,
            BorderThickness = new Thickness(1),
        };
        if (onClick != null) btn.Click += (_, _) => onClick();
        return btn;
    }

    public static void CopyText(string text)
    {
        try
        {
            var dp = new DataPackage();
            dp.SetText(text);
            Clipboard.SetContent(dp);
        }
        catch { }
    }

    public static void OpenInExplorer(string path)
    {
        try
        {
            if (Directory.Exists(path))
                Process.Start(new ProcessStartInfo("explorer.exe", $"\"{path}\"") { UseShellExecute = true });
            else if (File.Exists(path))
                Process.Start(new ProcessStartInfo("explorer.exe", $"/select,\"{path}\"") { UseShellExecute = true });
        }
        catch { }
    }

    public static void OpenExternalUrl(string? url)
    {
        if (string.IsNullOrWhiteSpace(url)) return;
        if (!url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) && !url.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) return;
        try
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch { }
    }
}
