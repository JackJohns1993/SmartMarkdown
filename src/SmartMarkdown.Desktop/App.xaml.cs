using System.Windows;

namespace SmartMarkdown.Desktop;

public partial class App : Application
{
    public static string? StartupFilePath { get; private set; }
    public static string? StartupFolderPath { get; private set; }

    protected override void OnStartup(StartupEventArgs e)
    {
        if (e.Args.Length > 0)
        {
            if (System.IO.File.Exists(e.Args[0]))
            {
                StartupFilePath = System.IO.Path.GetFullPath(e.Args[0]);
            }
            else if (System.IO.Directory.Exists(e.Args[0]))
            {
                StartupFolderPath = System.IO.Path.GetFullPath(e.Args[0]);
            }
        }
        base.OnStartup(e);
    }
}
