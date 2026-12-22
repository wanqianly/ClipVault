using Microsoft.UI.Xaml;

namespace ClipVault.Native;

public partial class App : Application
{
    private MainWindow? _window;

    public App()
    {
        InitializeComponent();
        UnhandledException += (_, e) =>
        {
            SelfTestLog.RecordException(e.Exception);
        };
    }

    protected override void OnLaunched(LaunchActivatedEventArgs args)
    {
        var cliArgs = Environment.GetCommandLineArgs();
        var selfTest = cliArgs.Contains("--self-test", StringComparer.OrdinalIgnoreCase);
        var reportArg = cliArgs.FirstOrDefault(a => a.StartsWith("--report=", StringComparison.OrdinalIgnoreCase));
        var reportPath = reportArg?["--report=".Length..];
        _window = new MainWindow(selfTest, reportPath);
        _window.Activate();
    }
}

public static class SelfTestLog
{
    public static List<string> Errors { get; } = [];
    public static void RecordException(Exception ex)
    {
        Errors.Add($"{ex.GetType().Name}: {ex.Message}");
    }
}
