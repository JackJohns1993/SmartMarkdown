using System;
using System.Collections.Generic;
using System.IO;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace SmartMarkdown.Desktop.Services;

public sealed class AppSettings
{
    public string Theme { get; set; } = "github";
    public int FontSize { get; set; } = 16;
    public int EditorMaxWidth { get; set; } = 860;
    public double LineHeight { get; set; } = 1.65;
    public bool AutoSave { get; set; } = false;
    public bool TypewriterMode { get; set; } = false;
    public bool FocusMode { get; set; } = false;
    public bool ShowStatusBar { get; set; } = true;
    public bool SidebarOpen { get; set; } = true;
    public string SidebarTab { get; set; } = "outline";
    public bool ShowLineNumbersInCode { get; set; } = true;
    public string ImageSaveMode { get; set; } = "assets"; // "assets" | "same-folder" | "base64"
    public string ImageAssetsFolder { get; set; } = "assets";
    public string? BackgroundImage { get; set; } = null;
    public double BackgroundOpacity { get; set; } = 0.35;
    public int BackgroundBlur { get; set; } = 0;
    public string BackgroundSize { get; set; } = "cover"; // "cover" | "contain" | "repeat"
    public double EditorPaperOpacity { get; set; } = 0.88;
    public string Language { get; set; } = "zh-CN";
    public string? LastFolder { get; set; }
    public List<string> RecentFiles { get; set; } = new();
    public List<string> RecentFolders { get; set; } = new();
    public double WindowWidth { get; set; } = 1320;
    public double WindowHeight { get; set; } = 860;
    public bool WindowMaximized { get; set; } = false;
}

public sealed class SettingsService
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        WriteIndented = true,
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    private readonly string _settingsPath;

    public AppSettings Current { get; private set; }

    public SettingsService()
    {
        var appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var dir = Path.Combine(appData, "SmartMarkdown");
        Directory.CreateDirectory(dir);
        _settingsPath = Path.Combine(dir, "settings.json");
        Current = Load();
    }

    private AppSettings Load()
    {
        try
        {
            if (File.Exists(_settingsPath))
            {
                var json = File.ReadAllText(_settingsPath);
                var loaded = JsonSerializer.Deserialize<AppSettings>(json, JsonOptions);
                if (loaded != null) return loaded;
            }
        }
        catch
        {
            // Ignore malformed settings and fall back to defaults
        }
        return new AppSettings();
    }

    public void Save()
    {
        try
        {
            var dir = Path.GetDirectoryName(_settingsPath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            var json = JsonSerializer.Serialize(Current, JsonOptions);
            File.WriteAllText(_settingsPath, json);
        }
        catch
        {
            // Best-effort persistence
        }
    }

    public void AddRecentFile(string filePath)
    {
        var full = Path.GetFullPath(filePath);
        Current.RecentFiles.RemoveAll(f => string.Equals(f, full, StringComparison.OrdinalIgnoreCase));
        Current.RecentFiles.Insert(0, full);
        if (Current.RecentFiles.Count > 15)
        {
            Current.RecentFiles.RemoveRange(15, Current.RecentFiles.Count - 15);
        }
        Save();
    }

    public void AddRecentFolder(string folderPath)
    {
        var full = Path.GetFullPath(folderPath);
        Current.RecentFolders.RemoveAll(f => string.Equals(f, full, StringComparison.OrdinalIgnoreCase));
        Current.RecentFolders.Insert(0, full);
        if (Current.RecentFolders.Count > 10)
        {
            Current.RecentFolders.RemoveRange(10, Current.RecentFolders.Count - 10);
        }
        Current.LastFolder = full;
        Save();
    }
}
