using System;
using System.IO;
using System.Linq;
using SmartMarkdown.Desktop.Services;

var tempRoot = Path.Combine(Path.GetTempPath(), "SmartMarkdownTests_" + Guid.NewGuid().ToString("N")[..8]);
Directory.CreateDirectory(tempRoot);

int passed = 0;
void Assert(bool cond, string name)
{
    if (!cond) throw new Exception($"FAIL: {name}");
    passed++;
    Console.WriteLine($"PASS: {name}");
}

try
{
    var fs = new FileSystemService();

    // 1. Create folder & file
    var subDir = fs.CreateNewFolder(tempRoot, "notes");
    Assert(Directory.Exists(subDir), "CreateNewFolder creates directory");

    var file1 = fs.CreateNewFile(subDir, "hello");
    Assert(file1.EndsWith("hello.md") && File.Exists(file1), "CreateNewFile appends .md and creates file");

    // 2. Write & read UTF-8 content
    var sample = "# 标题\n\n这是测试内容 **SmartMarkdown**。\n";
    fs.WriteTextFile(file1, sample);
    Assert(fs.ReadTextFile(file1) == sample, "WriteTextFile and ReadTextFile preserve UTF-8");

    // 3. GetFolderTree
    var tree = fs.GetFolderTree(tempRoot);
    Assert(tree.Count == 1 && tree[0].IsDirectory && tree[0].Name == "notes", "GetFolderTree lists subdirectory");
    Assert(tree[0].Children != null && tree[0].Children!.Any(c => c.Name == "hello.md"), "GetFolderTree lists markdown child");

    // 4. SearchInFolder
    var matches = fs.SearchInFolder(tempRoot, "SmartMarkdown");
    Assert(matches.Count == 1 && matches[0].Line == 3 && matches[0].FileName == "hello.md", "SearchInFolder finds matching line");

    // 5. Rename & Delete
    var renamed = fs.RenameEntry(file1, "renamed.md");
    Assert(File.Exists(renamed) && !File.Exists(file1), "RenameEntry moves file");

    // 6. SaveImageFromBase64 relative to doc
    var tinyPngBase64 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    var relImg = fs.SaveImageFromBase64(tinyPngBase64, "png", renamed, tempRoot, "assets", "assets");
    Assert(relImg.StartsWith("assets/image-") && relImg.EndsWith(".png"), "SaveImageFromBase64 returns relative assets path");
    Assert(File.Exists(Path.Combine(subDir, relImg.Replace('/', Path.DirectorySeparatorChar))), "SaveImageFromBase64 writes image file on disk");

    fs.DeleteEntry(renamed);
    Assert(!File.Exists(renamed), "DeleteEntry removes file");

    // 7. SettingsService
    var settingsSvc = new SettingsService();
    settingsSvc.AddRecentFile(Path.Combine(tempRoot, "a.md"));
    Assert(settingsSvc.Current.RecentFiles.Count >= 1, "SettingsService records recent file");

    Console.WriteLine($"\nAll {passed} C# service tests passed!");
}
finally
{
    try { Directory.Delete(tempRoot, true); } catch { }
}
