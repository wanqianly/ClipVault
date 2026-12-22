using ClipEcosystem.Core.Ipc;
using Microsoft.UI.Xaml;

namespace ClipVault.Native;

public partial class App : Application
{
    private const string SingleInstanceMutexName = @"Local\ClipVault.Native.SingleInstance.v1";
    private Mutex? _instanceMutex;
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
        var screenshotArg = cliArgs.FirstOrDefault(a => a.StartsWith("--screenshot=", StringComparison.OrdinalIgnoreCase));
        var screenshotPath = screenshotArg?["--screenshot=".Length..];

        if (!selfTest)
        {
            _instanceMutex = new Mutex(initiallyOwned: true, SingleInstanceMutexName, out var createdNew);
            if (!createdNew)
            {
                try
                {
                    using var bus = new ClipIpcBus();
                    bus.SendAsync(new ClipIpcMessage { Type = "FocusClipVault" }).GetAwaiter().GetResult();
                }
                catch { }
                Exit();
                return;
            }
        }

        _window = new MainWindow(selfTest, reportPath, screenshotPath);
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
