using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using System.Web;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;
using SmartMarkdown.Desktop.Services;

namespace SmartMarkdown.Desktop;

public partial class MainWindow : Window
{
    private readonly SettingsService _settings = new();
    private readonly FileSystemService _fs = new();

    private string? _currentFilePath;
    private string? _currentFolderPath;
    private bool _isDirty;
    private bool _isFullscreen;
    private WindowState _prevWindowState;
    private WindowStyle _prevWindowStyle;
    private bool _allowCloseAfterPrompt;
    private bool _webViewReady;

    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase
    };

    [DllImport("dwmapi.dll", PreserveSig = true)]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

    public MainWindow()
    {
        InitializeComponent();
        ApplySavedWindowBounds();
        Loaded += OnLoaded;
        Closing += OnClosing;
        PreviewDragOver += OnPreviewDragOver;
        Drop += OnWindowDrop;
    }

    private void ApplySavedWindowBounds()
    {
        var s = _settings.Current;
        if (s.WindowWidth >= 820) Width = s.WindowWidth;
        if (s.WindowHeight >= 560) Height = s.WindowHeight;
        if (s.WindowMaximized) WindowState = WindowState.Maximized;
        UpdateTitlebarTheme(s.Theme);
    }

    private async void OnLoaded(object sender, RoutedEventArgs e)
    {
        await InitializeWebViewAsync();
    }

    private async Task InitializeWebViewAsync()
    {
        var userDataFolder = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "SmartMarkdown",
            "WebView2Data");
        Directory.CreateDirectory(userDataFolder);

        var env = await CoreWebView2Environment.CreateAsync(null, userDataFolder);
        await WebView.EnsureCoreWebView2Async(env);

        var core = WebView.CoreWebView2;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.AreDevToolsEnabled = true;

        var wwwroot = Path.Combine(AppContext.BaseDirectory, "wwwroot");
        core.SetVirtualHostNameToFolderMapping(
            "smartmarkdown.local",
            wwwroot,
            CoreWebView2HostResourceAccessKind.Allow);

        // Local image/file resolver for relative & absolute paths in Markdown documents
        core.AddWebResourceRequestedFilter("https://localfs/*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += OnLocalFsResourceRequested;

        core.WebMessageReceived += OnWebMessageReceived;
        core.NavigationStarting += OnNavigationStarting;
        core.NewWindowRequested += (s, args) =>
        {
            args.Handled = true;
            if (string.IsNullOrWhiteSpace(args.Uri)) return;
            if (args.Uri.StartsWith("file://", StringComparison.OrdinalIgnoreCase))
            {
                PostToWeb("host:dropEnded", new { });
                if (Uri.TryCreate(args.Uri, UriKind.Absolute, out var fileUri))
                {
                    HandleDroppedPath(fileUri.LocalPath);
                }
            }
            else if (args.Uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                     args.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            {
                OpenExternalUrl(args.Uri);
            }
        };

        core.NavigationCompleted += (s, args) =>
        {
            if (!_webViewReady)
            {
                _webViewReady = true;
                SendInitPayload();
            }
        };

        core.Navigate("https://smartmarkdown.local/index.html");
    }

    private void OnLocalFsResourceRequested(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        try
        {
            var uri = new Uri(e.Request.Uri);
            string? rawPath = null;
            string? docPath = null;
            foreach (var part in uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries))
            {
                var eq = part.IndexOf('=');
                var key = eq >= 0 ? Uri.UnescapeDataString(part[..eq]) : Uri.UnescapeDataString(part);
                var val = eq >= 0 ? Uri.UnescapeDataString(part[(eq + 1)..]) : string.Empty;
                if (key == "path") rawPath = val;
                else if (key == "doc") docPath = val;
            }
            if (string.IsNullOrWhiteSpace(rawPath))
                return;

            var decoded = rawPath.Trim();
            if (decoded.StartsWith("file:///", StringComparison.OrdinalIgnoreCase) && Uri.TryCreate(decoded, UriKind.Absolute, out var fileUri))
            {
                decoded = fileUri.LocalPath;
            }
            string fullPath;
            if (Path.IsPathRooted(decoded))
            {
                fullPath = Path.GetFullPath(decoded);
            }
            else
            {
                var baseDir = !string.IsNullOrEmpty(docPath)
                    ? Path.GetDirectoryName(docPath)!
                    : (!string.IsNullOrEmpty(_currentFilePath)
                        ? Path.GetDirectoryName(_currentFilePath)!
                        : (_currentFolderPath ?? Environment.CurrentDirectory));
                fullPath = Path.GetFullPath(Path.Combine(baseDir, decoded));
            }

            if (!File.Exists(fullPath))
                return;

            var ext = Path.GetExtension(fullPath).ToLowerInvariant();
            var contentType = ext switch
            {
                ".png" => "image/png",
                ".jpg" or ".jpeg" => "image/jpeg",
                ".gif" => "image/gif",
                ".webp" => "image/webp",
                ".svg" => "image/svg+xml",
                ".bmp" => "image/bmp",
                ".ico" => "image/x-icon",
                _ => "application/octet-stream"
            };

            var stream = new FileStream(fullPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            e.Response = WebView.CoreWebView2.Environment.CreateWebResourceResponse(
                stream, 200, "OK", $"Content-Type: {contentType}");
        }
        catch
        {
            // Ignore unreadable local resource
        }
    }

    private void SendInitPayload()
    {
        string? initialContent = null;
        string? initialFile = App.StartupFilePath;
        if (!string.IsNullOrEmpty(initialFile) && File.Exists(initialFile))
        {
            _currentFilePath = initialFile;
            _currentFolderPath = Path.GetDirectoryName(initialFile);
            initialContent = _fs.ReadTextFile(initialFile);
            _settings.AddRecentFile(initialFile);
        }
        else if (!string.IsNullOrEmpty(App.StartupFolderPath) && Directory.Exists(App.StartupFolderPath))
        {
            _currentFolderPath = App.StartupFolderPath;
            _settings.AddRecentFolder(_currentFolderPath);
        }
        else if (!string.IsNullOrEmpty(_settings.Current.LastFolder) && Directory.Exists(_settings.Current.LastFolder))
        {
            _currentFolderPath = _settings.Current.LastFolder;
        }

        UpdateWindowTitle();

        PostToWeb("host:init", new
        {
            settings = _settings.Current,
            currentFilePath = _currentFilePath,
            currentFolderPath = _currentFolderPath,
            initialContent,
            folderTree = _currentFolderPath != null ? _fs.GetFolderTree(_currentFolderPath) : new List<FileTreeNode>(),
            recentFiles = _settings.Current.RecentFiles
        });
    }

    private async void OnWebMessageReceived(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            var doc = JsonNode.Parse(e.WebMessageAsJson);
            if (doc == null) return;

            var type = doc["type"]?.GetValue<string>();
            var reqId = doc["requestId"]?.GetValue<string>();
            var payload = doc["payload"];

            switch (type)
            {
                case "doc:dirty":
                {
                    _isDirty = payload?["isDirty"]?.GetValue<bool>() ?? false;
                    UpdateWindowTitle();
                    break;
                }
                case "file:new":
                {
                    _currentFilePath = null;
                    _isDirty = false;
                    UpdateWindowTitle();
                    break;
                }
                case "file:openDialog":
                {
                    var dlg = new OpenFileDialog
                    {
                        Title = "打开 Markdown 文件",
                        Filter = "Markdown 文件 (*.md;*.markdown;*.mdown;*.mkd;*.txt)|*.md;*.markdown;*.mdown;*.mkd;*.txt|所有文件 (*.*)|*.*"
                    };
                    if (dlg.ShowDialog(this) == true)
                    {
                        OpenFileOnHost(dlg.FileName, reqId);
                    }
                    break;
                }
                case "file:openPath":
                {
                    var path = payload?["path"]?.GetValue<string>();
                    if (!string.IsNullOrEmpty(path) && File.Exists(path))
                    {
                        OpenFileOnHost(path, reqId);
                    }
                    else if (!string.IsNullOrEmpty(path))
                    {
                        PostToWeb("host:toast", new { kind = "error", message = $"找不到文件: {path}" });
                    }
                    break;
                }
                case "file:save":
                {
                    var content = payload?["content"]?.GetValue<string>() ?? string.Empty;
                    var forceDialog = payload?["saveAs"]?.GetValue<bool>() ?? false;
                    var resultPath = SaveFileOnHost(content, forceDialog);
                    PostResponse(reqId, new { saved = resultPath != null, filePath = resultPath });
                    break;
                }
                case "folder:openDialog":
                {
                    var dlg = new OpenFolderDialog
                    {
                        Title = "打开文件夹"
                    };
                    if (!string.IsNullOrEmpty(_currentFolderPath) && Directory.Exists(_currentFolderPath))
                    {
                        dlg.InitialDirectory = _currentFolderPath;
                    }
                    if (dlg.ShowDialog(this) == true)
                    {
                        _currentFolderPath = dlg.FolderName;
                        _settings.AddRecentFolder(_currentFolderPath);
                        PostToWeb("folder:loaded", new
                        {
                            folderPath = _currentFolderPath,
                            tree = _fs.GetFolderTree(_currentFolderPath)
                        });
                    }
                    break;
                }
                case "folder:refresh":
                {
                    if (!string.IsNullOrEmpty(_currentFolderPath) && Directory.Exists(_currentFolderPath))
                    {
                        PostToWeb("folder:loaded", new
                        {
                            folderPath = _currentFolderPath,
                            tree = _fs.GetFolderTree(_currentFolderPath)
                        });
                    }
                    break;
                }
                case "folder:createFile":
                {
                    var dir = payload?["dirPath"]?.GetValue<string>() ?? _currentFolderPath;
                    var name = payload?["name"]?.GetValue<string>();
                    if (!string.IsNullOrEmpty(dir) && !string.IsNullOrEmpty(name))
                    {
                        var created = _fs.CreateNewFile(dir, name);
                        RefreshFolderTree();
                        OpenFileOnHost(created, reqId);
                    }
                    break;
                }
                case "folder:createDir":
                {
                    var dir = payload?["dirPath"]?.GetValue<string>() ?? _currentFolderPath;
                    var name = payload?["name"]?.GetValue<string>();
                    if (!string.IsNullOrEmpty(dir) && !string.IsNullOrEmpty(name))
                    {
                        _fs.CreateNewFolder(dir, name);
                        RefreshFolderTree();
                    }
                    break;
                }
                case "folder:rename":
                {
                    var target = payload?["path"]?.GetValue<string>();
                    var newName = payload?["newName"]?.GetValue<string>();
                    if (!string.IsNullOrEmpty(target) && !string.IsNullOrEmpty(newName))
                    {
                        var updated = _fs.RenameEntry(target, newName);
                        if (string.Equals(_currentFilePath, target, StringComparison.OrdinalIgnoreCase))
                        {
                            _currentFilePath = updated;
                            UpdateWindowTitle();
                        }
                        RefreshFolderTree();
                        PostResponse(reqId, new { path = updated });
                    }
                    break;
                }
                case "folder:delete":
                {
                    var target = payload?["path"]?.GetValue<string>();
                    if (!string.IsNullOrEmpty(target))
                    {
                        _fs.DeleteEntry(target);
                        if (string.Equals(_currentFilePath, target, StringComparison.OrdinalIgnoreCase))
                        {
                            _currentFilePath = null;
                            _isDirty = false;
                            UpdateWindowTitle();
                        }
                        RefreshFolderTree();
                    }
                    break;
                }
                case "folder:search":
                {
                    var query = payload?["query"]?.GetValue<string>() ?? string.Empty;
                    var matches = !string.IsNullOrEmpty(_currentFolderPath)
                        ? _fs.SearchInFolder(_currentFolderPath, query)
                        : new List<SearchMatchItem>();
                    PostResponse(reqId, new { matches });
                    break;
                }
                case "image:pickDialog":
                {
                    var modeOverride = payload?["mode"]?.GetValue<string>();
                    var dlg = new OpenFileDialog
                    {
                        Title = "选择本地图片",
                        Filter = "图片文件 (*.png;*.jpg;*.jpeg;*.gif;*.webp;*.svg;*.bmp)|*.png;*.jpg;*.jpeg;*.gif;*.webp;*.svg;*.bmp|所有文件 (*.*)|*.*"
                    };
                    if (dlg.ShowDialog(this) == true)
                    {
                        var imgPath = dlg.FileName;
                        var resultRef = ResolvePickedLocalImage(imgPath, modeOverride);
                        PostResponse(reqId, new
                        {
                            path = resultRef,
                            fileName = Path.GetFileNameWithoutExtension(imgPath)
                        });
                    }
                    else
                    {
                        PostResponse(reqId, new { path = (string?)null });
                    }
                    break;
                }
                case "image:saveBase64":
                {
                    var data = payload?["data"]?.GetValue<string>();
                    var ext = payload?["ext"]?.GetValue<string>() ?? "png";
                    var modeOverride = payload?["mode"]?.GetValue<string>();
                    var effectiveMode = string.IsNullOrWhiteSpace(modeOverride) || modeOverride == "auto"
                        ? _settings.Current.ImageSaveMode
                        : modeOverride;
                    if (!string.IsNullOrEmpty(data))
                    {
                        if (effectiveMode == "base64")
                        {
                            PostResponse(reqId, new { path = data });
                        }
                        else
                        {
                            var savedPath = _fs.SaveImageFromBase64(data, ext, _currentFilePath, _currentFolderPath,
                                effectiveMode, _settings.Current.ImageAssetsFolder);
                            RefreshFolderTree();
                            PostResponse(reqId, new { path = savedPath });
                        }
                    }
                    break;
                }
                case "image:fromClipboard":
                {
                    var modeOverride = payload?["mode"]?.GetValue<string>();
                    var onlyImageData = payload?["onlyImageData"]?.GetValue<bool>() ?? false;
                    var result = ReadImageFromWindowsClipboard(modeOverride, onlyImageData);
                    PostResponse(reqId, result);
                    break;
                }
                case "export:html":
                {
                    var htmlContent = payload?["html"]?.GetValue<string>() ?? string.Empty;
                    var defaultName = !string.IsNullOrEmpty(_currentFilePath)
                        ? Path.GetFileNameWithoutExtension(_currentFilePath) + ".html"
                        : "document.html";
                    var dlg = new SaveFileDialog
                    {
                        Title = "导出 HTML",
                        FileName = defaultName,
                        Filter = "HTML 文件 (*.html)|*.html"
                    };
                    if (dlg.ShowDialog(this) == true)
                    {
                        _fs.WriteTextFile(dlg.FileName, htmlContent);
                        PostToWeb("host:toast", new { kind = "success", message = $"已导出 HTML: {Path.GetFileName(dlg.FileName)}" });
                    }
                    break;
                }
                case "export:text":
                {
                    var textContent = payload?["text"]?.GetValue<string>() ?? string.Empty;
                    var defaultName = !string.IsNullOrEmpty(_currentFilePath)
                        ? Path.GetFileNameWithoutExtension(_currentFilePath) + ".txt"
                        : "document.txt";
                    var dlg = new SaveFileDialog
                    {
                        Title = "导出纯文本",
                        FileName = defaultName,
                        Filter = "纯文本 (*.txt)|*.txt"
                    };
                    if (dlg.ShowDialog(this) == true)
                    {
                        _fs.WriteTextFile(dlg.FileName, textContent);
                        PostToWeb("host:toast", new { kind = "success", message = $"已导出纯文本: {Path.GetFileName(dlg.FileName)}" });
                    }
                    break;
                }
                case "export:pdf":
                {
                    var defaultName = !string.IsNullOrEmpty(_currentFilePath)
                        ? Path.GetFileNameWithoutExtension(_currentFilePath) + ".pdf"
                        : "document.pdf";
                    var dlg = new SaveFileDialog
                    {
                        Title = "导出 PDF",
                        FileName = defaultName,
                        Filter = "PDF 文件 (*.pdf)|*.pdf"
                    };
                    if (dlg.ShowDialog(this) == true)
                    {
                        var printSettings = WebView.CoreWebView2.Environment.CreatePrintSettings();
                        printSettings.ShouldPrintBackgrounds = true;
                        printSettings.ShouldPrintHeaderAndFooter = false;
                        printSettings.MarginTop = 0.6;
                        printSettings.MarginBottom = 0.6;
                        printSettings.MarginLeft = 0.6;
                        printSettings.MarginRight = 0.6;
                        var ok = await WebView.CoreWebView2.PrintToPdfAsync(dlg.FileName, printSettings);
                        PostToWeb("host:toast", new
                        {
                            kind = ok ? "success" : "error",
                            message = ok ? $"已导出 PDF: {Path.GetFileName(dlg.FileName)}" : "PDF 导出失败"
                        });
                    }
                    break;
                }
                case "export:print":
                {
                    await WebView.CoreWebView2.ExecuteScriptAsync("window.print()");
                    break;
                }
                case "settings:update":
                {
                    if (payload != null)
                    {
                        var updated = JsonSerializer.Deserialize<AppSettings>(payload.ToJsonString(), JsonOptions);
                        if (updated != null)
                        {
                            updated.RecentFiles = _settings.Current.RecentFiles;
                            updated.RecentFolders = _settings.Current.RecentFolders;
                            updated.LastFolder = _settings.Current.LastFolder;
                            updated.WindowWidth = _settings.Current.WindowWidth;
                            updated.WindowHeight = _settings.Current.WindowHeight;
                            updated.WindowMaximized = _settings.Current.WindowMaximized;

                            _settings.Current.Theme = updated.Theme;
                            _settings.Current.FontSize = updated.FontSize;
                            _settings.Current.EditorMaxWidth = updated.EditorMaxWidth;
                            _settings.Current.LineHeight = updated.LineHeight;
                            _settings.Current.AutoSave = updated.AutoSave;
                            _settings.Current.TypewriterMode = updated.TypewriterMode;
                            _settings.Current.FocusMode = updated.FocusMode;
                            _settings.Current.ShowStatusBar = updated.ShowStatusBar;
                            _settings.Current.SidebarOpen = updated.SidebarOpen;
                            _settings.Current.SidebarTab = updated.SidebarTab;
                            _settings.Current.ShowLineNumbersInCode = updated.ShowLineNumbersInCode;
                            _settings.Current.ImageSaveMode = updated.ImageSaveMode;
                            _settings.Current.ImageAssetsFolder = updated.ImageAssetsFolder;
                            _settings.Current.BackgroundImage = updated.BackgroundImage;
                            _settings.Current.BackgroundOpacity = updated.BackgroundOpacity;
                            _settings.Current.BackgroundBlur = updated.BackgroundBlur;
                            _settings.Current.BackgroundSize = updated.BackgroundSize;
                            _settings.Current.EditorPaperOpacity = updated.EditorPaperOpacity;
                            _settings.Current.Language = updated.Language;
                            _settings.Save();
                            UpdateTitlebarTheme(updated.Theme);
                        }
                    }
                    break;
                }
                case "bg:pickDialog":
                {
                    var dlg = new OpenFileDialog
                    {
                        Title = "选择背景图片",
                        Filter = "图片文件 (*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif)|*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.gif|所有文件 (*.*)|*.*"
                    };
                    PostResponse(reqId, new { path = dlg.ShowDialog(this) == true ? dlg.FileName : null });
                    break;
                }
                case "view:fullscreen":
                {
                    ToggleFullscreen();
                    break;
                }
                case "shell:openExternal":
                {
                    var url = payload?["url"]?.GetValue<string>();
                    if (!string.IsNullOrWhiteSpace(url))
                    {
                        OpenExternalUrl(url);
                    }
                    break;
                }
                case "shell:revealInExplorer":
                {
                    var path = payload?["path"]?.GetValue<string>() ?? _currentFilePath ?? _currentFolderPath;
                    if (!string.IsNullOrEmpty(path) && (File.Exists(path) || Directory.Exists(path)))
                    {
                        Process.Start("explorer.exe", File.Exists(path) ? $"/select,\"{path}\"" : $"\"{path}\"");
                    }
                    break;
                }
                case "window:closeConfirmed":
                {
                    _allowCloseAfterPrompt = true;
                    Close();
                    break;
                }
                case "window:new":
                {
                    var exe = Process.GetCurrentProcess().MainModule?.FileName;
                    if (!string.IsNullOrEmpty(exe))
                    {
                        Process.Start(new ProcessStartInfo(exe) { UseShellExecute = true });
                    }
                    break;
                }
            }
        }
        catch (Exception ex)
        {
            PostToWeb("host:toast", new { kind = "error", message = ex.Message });
        }
    }

    private void OpenFileOnHost(string filePath, string? reqId)
    {
        var fullPath = Path.GetFullPath(filePath);
        var content = _fs.ReadTextFile(fullPath);
        _currentFilePath = fullPath;
        _isDirty = false;
        _settings.AddRecentFile(fullPath);

        if (string.IsNullOrEmpty(_currentFolderPath))
        {
            _currentFolderPath = Path.GetDirectoryName(fullPath);
        }

        UpdateWindowTitle();
        var data = new
        {
            filePath = fullPath,
            content,
            recentFiles = _settings.Current.RecentFiles,
            folderPath = _currentFolderPath,
            folderTree = _currentFolderPath != null ? _fs.GetFolderTree(_currentFolderPath) : new List<FileTreeNode>()
        };
        PostToWeb("file:opened", data);
        if (!string.IsNullOrEmpty(reqId))
        {
            PostResponse(reqId, data);
        }
    }

    private string? SaveFileOnHost(string content, bool forceDialog)
    {
        var targetPath = _currentFilePath;
        if (forceDialog || string.IsNullOrEmpty(targetPath))
        {
            var dlg = new SaveFileDialog
            {
                Title = "保存 Markdown 文件",
                FileName = !string.IsNullOrEmpty(targetPath) ? Path.GetFileName(targetPath) : "未命名.md",
                DefaultExt = ".md",
                Filter = "Markdown 文件 (*.md;*.markdown;*.txt)|*.md;*.markdown;*.txt|所有文件 (*.*)|*.*"
            };
            if (!string.IsNullOrEmpty(_currentFolderPath) && Directory.Exists(_currentFolderPath))
            {
                dlg.InitialDirectory = _currentFolderPath;
            }
            if (dlg.ShowDialog(this) != true)
                return null;

            targetPath = dlg.FileName;
        }

        _fs.WriteTextFile(targetPath, content);
        _currentFilePath = targetPath;
        _isDirty = false;
        _settings.AddRecentFile(targetPath);
        UpdateWindowTitle();
        RefreshFolderTree();
        return targetPath;
    }

    private void RefreshFolderTree()
    {
        if (!string.IsNullOrEmpty(_currentFolderPath) && Directory.Exists(_currentFolderPath))
        {
            PostToWeb("folder:loaded", new
            {
                folderPath = _currentFolderPath,
                tree = _fs.GetFolderTree(_currentFolderPath)
            });
        }
    }

    private void UpdateWindowTitle()
    {
        var name = string.IsNullOrEmpty(_currentFilePath) ? "未命名" : Path.GetFileName(_currentFilePath);
        var dirtyMark = _isDirty ? " *" : string.Empty;
        Title = $"{name}{dirtyMark} - SmartMarkdown";
    }

    private void UpdateTitlebarTheme(string theme)
    {
        var isDark = theme is "night" or "gothic" or "nord" or "dracula" or "onedark" or "solarized-dark";
        Background = isDark ? new SolidColorBrush(Color.FromRgb(24, 26, 31)) : Brushes.White;
        var hwnd = new WindowInteropHelper(this).Handle;
        if (hwnd != IntPtr.Zero)
        {
            int useDark = isDark ? 1 : 0;
            DwmSetWindowAttribute(hwnd, 20, ref useDark, sizeof(int));
        }
    }

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        UpdateTitlebarTheme(_settings.Current.Theme);
    }

    private void ToggleFullscreen()
    {
        if (!_isFullscreen)
        {
            _prevWindowState = WindowState;
            _prevWindowStyle = WindowStyle;
            WindowStyle = WindowStyle.None;
            WindowState = WindowState.Maximized;
            _isFullscreen = true;
        }
        else
        {
            WindowStyle = _prevWindowStyle;
            WindowState = _prevWindowState;
            _isFullscreen = false;
        }
    }

    private static void OpenExternalUrl(string url)
    {
        try
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
        }
        catch
        {
            // Ignore malformed URLs
        }
    }

    private void OnPreviewDragOver(object sender, DragEventArgs e)
    {
        if (e.Data.GetDataPresent(DataFormats.FileDrop))
        {
            e.Effects = DragDropEffects.Copy;
            e.Handled = true;
        }
    }

    private void OnNavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (string.IsNullOrWhiteSpace(e.Uri)) return;

        if (e.Uri.StartsWith("https://smartmarkdown.local/", StringComparison.OrdinalIgnoreCase) ||
            e.Uri.StartsWith("https://localfs/", StringComparison.OrdinalIgnoreCase) ||
            e.Uri.StartsWith("about:", StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        e.Cancel = true;

        if (e.Uri.StartsWith("file://", StringComparison.OrdinalIgnoreCase))
        {
            PostToWeb("host:dropEnded", new { });
            if (Uri.TryCreate(e.Uri, UriKind.Absolute, out var fileUri))
            {
                HandleDroppedPath(fileUri.LocalPath);
            }
            return;
        }

        if (e.Uri.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
            e.Uri.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            OpenExternalUrl(e.Uri);
        }
    }

    private void OnWindowDrop(object sender, DragEventArgs e)
    {
        if (!e.Data.GetDataPresent(DataFormats.FileDrop)) return;
        if (e.Data.GetData(DataFormats.FileDrop) is not string[] files || files.Length == 0) return;
        PostToWeb("host:dropEnded", new { });
        HandleDroppedPath(files[0]);
    }

    private void HandleDroppedPath(string rawPath)
    {
        if (string.IsNullOrWhiteSpace(rawPath)) return;
        var path = rawPath.Trim();

        if (Directory.Exists(path))
        {
            _currentFolderPath = path;
            _settings.AddRecentFolder(path);
            PostToWeb("folder:loaded", new { folderPath = path, tree = _fs.GetFolderTree(path) });
            PostToWeb("host:toast", new { kind = "success", message = $"已打开文件夹: {Path.GetFileName(path)}" });
            return;
        }

        if (!File.Exists(path)) return;

        var ext = Path.GetExtension(path).ToLowerInvariant();
        if (ext is ".png" or ".jpg" or ".jpeg" or ".gif" or ".webp" or ".svg" or ".bmp")
        {
            var imgRef = ResolvePickedLocalImage(path, "auto");
            PostToWeb("editor:insertImage", new { path = imgRef, alt = Path.GetFileNameWithoutExtension(path) });
            PostToWeb("host:toast", new { kind = "success", message = $"已插入图片: {Path.GetFileName(path)}" });
            return;
        }

        if (ext is ".exe" or ".dll" or ".zip" or ".rar" or ".7z" or ".pdf" or ".doc" or ".docx" or ".xls" or ".xlsx" or ".ppt" or ".pptx" or ".mp4" or ".mp3" or ".avi" or ".mkv")
        {
            PostToWeb("host:toast", new { kind = "error", message = $"不支持直接打开该格式文件: {Path.GetFileName(path)}" });
            return;
        }

        PostToWeb("host:requestOpenFile", new { path });
    }

    private string ResolvePickedLocalImage(string imgPath, string? modeOverride)
    {
        var effectiveMode = string.IsNullOrWhiteSpace(modeOverride) || modeOverride == "auto"
            ? _settings.Current.ImageSaveMode
            : modeOverride;

        if (effectiveMode == "base64")
        {
            var ext = Path.GetExtension(imgPath).TrimStart('.').ToLowerInvariant();
            var mime = ext switch
            {
                "jpg" or "jpeg" => "image/jpeg",
                "gif" => "image/gif",
                "webp" => "image/webp",
                "svg" => "image/svg+xml",
                "bmp" => "image/bmp",
                _ => "image/png"
            };
            var bytes = File.ReadAllBytes(imgPath);
            return $"data:{mime};base64,{Convert.ToBase64String(bytes)}";
        }

        if (effectiveMode is "assets" or "same-folder" && (!string.IsNullOrEmpty(_currentFilePath) || !string.IsNullOrEmpty(_currentFolderPath)))
        {
            var copied = _fs.CopyImageToAssets(imgPath, _currentFilePath, _currentFolderPath,
                effectiveMode, _settings.Current.ImageAssetsFolder);
            RefreshFolderTree();
            return copied;
        }

        if (!string.IsNullOrEmpty(_currentFilePath))
        {
            return Path.GetRelativePath(Path.GetDirectoryName(_currentFilePath)!, imgPath).Replace('\\', '/');
        }

        return imgPath;
    }

    private object ReadImageFromWindowsClipboard(string? modeOverride, bool onlyImageData)
    {
        var effectiveMode = string.IsNullOrWhiteSpace(modeOverride) || modeOverride == "auto"
            ? _settings.Current.ImageSaveMode
            : modeOverride;

        byte[]? pngBytes = null;
        if (Clipboard.ContainsData("PNG") && Clipboard.GetData("PNG") is MemoryStream pngStream)
        {
            pngBytes = pngStream.ToArray();
        }
        else if (Clipboard.ContainsImage())
        {
            var bmp = Clipboard.GetImage();
            if (bmp != null)
            {
                var encoder = new PngBitmapEncoder();
                encoder.Frames.Add(BitmapFrame.Create(bmp));
                using var ms = new MemoryStream();
                encoder.Save(ms);
                pngBytes = ms.ToArray();
            }
        }

        if (pngBytes != null && pngBytes.Length > 0)
        {
            var dataUri = "data:image/png;base64," + Convert.ToBase64String(pngBytes);
            if (effectiveMode == "base64")
            {
                return new { found = true, kind = "bitmap", path = dataUri, alt = "image" };
            }
            var saved = _fs.SaveImageFromBase64(dataUri, "png", _currentFilePath, _currentFolderPath,
                effectiveMode == "reference" ? "assets" : effectiveMode, _settings.Current.ImageAssetsFolder);
            RefreshFolderTree();
            return new { found = true, kind = "bitmap", path = saved, alt = "image" };
        }

        if (Clipboard.ContainsFileDropList())
        {
            var files = Clipboard.GetFileDropList();
            foreach (string? file in files)
            {
                if (string.IsNullOrEmpty(file) || !File.Exists(file)) continue;
                var ext = Path.GetExtension(file).ToLowerInvariant();
                if (ext is ".png" or ".jpg" or ".jpeg" or ".gif" or ".webp" or ".svg" or ".bmp")
                {
                    var resolved = ResolvePickedLocalImage(file, effectiveMode);
                    return new
                    {
                        found = true,
                        kind = "file",
                        path = resolved,
                        alt = Path.GetFileNameWithoutExtension(file)
                    };
                }
            }
        }

        if (!onlyImageData && Clipboard.ContainsText())
        {
            var text = Clipboard.GetText().Trim();
            if (text.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
                text.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ||
                text.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase))
            {
                return new { found = true, kind = "url", path = text, alt = "image" };
            }
            if (File.Exists(text))
            {
                var ext = Path.GetExtension(text).ToLowerInvariant();
                if (ext is ".png" or ".jpg" or ".jpeg" or ".gif" or ".webp" or ".svg" or ".bmp")
                {
                    var resolved = ResolvePickedLocalImage(text, effectiveMode);
                    return new { found = true, kind = "file", path = resolved, alt = Path.GetFileNameWithoutExtension(text) };
                }
            }
        }

        return new { found = false };
    }

    private void OnClosing(object? sender, CancelEventArgs e)
    {
        _settings.Current.WindowMaximized = WindowState == WindowState.Maximized;
        if (WindowState == WindowState.Normal)
        {
            _settings.Current.WindowWidth = Width;
            _settings.Current.WindowHeight = Height;
        }
        _settings.Save();

        if (_isDirty && !_allowCloseAfterPrompt && _webViewReady)
        {
            e.Cancel = true;
            PostToWeb("host:confirmClose", new { });
        }
    }

    private void PostResponse(string? requestId, object data)
    {
        if (string.IsNullOrEmpty(requestId)) return;
        PostToWeb("host:response", new { requestId, data });
    }

    private void PostToWeb(string type, object payload)
    {
        if (WebView.CoreWebView2 == null) return;
        var json = JsonSerializer.Serialize(new { type, payload }, JsonOptions);
        Dispatcher.Invoke(() => WebView.CoreWebView2.PostWebMessageAsJson(json));
    }
}
