using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;

namespace SmartMarkdown.Desktop.Services;

public sealed class FileTreeNode
{
    public string Name { get; set; } = string.Empty;
    public string Path { get; set; } = string.Empty;
    public bool IsDirectory { get; set; }
    public List<FileTreeNode>? Children { get; set; }
}

public sealed class SearchMatchItem
{
    public string FilePath { get; set; } = string.Empty;
    public string FileName { get; set; } = string.Empty;
    public int Line { get; set; }
    public string Preview { get; set; } = string.Empty;
}

public sealed class FileSystemService
{
    private static readonly HashSet<string> IgnoredFolders = new(StringComparer.OrdinalIgnoreCase)
    {
        ".git", ".svn", ".hg", "node_modules", "bin", "obj", ".vs", ".idea", "__pycache__"
    };

    private static readonly HashSet<string> SupportedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".md", ".markdown", ".mdown", ".mkd", ".txt"
    };

    public List<FileTreeNode> GetFolderTree(string rootPath, int maxDepth = 6)
    {
        if (string.IsNullOrWhiteSpace(rootPath) || !Directory.Exists(rootPath))
            return new List<FileTreeNode>();

        return ReadDirectoryChildren(rootPath, 0, maxDepth);
    }

    private List<FileTreeNode> ReadDirectoryChildren(string dirPath, int depth, int maxDepth)
    {
        var nodes = new List<FileTreeNode>();
        if (depth >= maxDepth) return nodes;

        try
        {
            foreach (var dir in Directory.GetDirectories(dirPath).OrderBy(Path.GetFileName, StringComparer.OrdinalIgnoreCase))
            {
                var name = Path.GetFileName(dir);
                if (string.IsNullOrEmpty(name) || IgnoredFolders.Contains(name))
                    continue;

                nodes.Add(new FileTreeNode
                {
                    Name = name,
                    Path = dir,
                    IsDirectory = true,
                    Children = ReadDirectoryChildren(dir, depth + 1, maxDepth)
                });
            }

            foreach (var file in Directory.GetFiles(dirPath).OrderBy(Path.GetFileName, StringComparer.OrdinalIgnoreCase))
            {
                var ext = Path.GetExtension(file);
                if (!SupportedExtensions.Contains(ext))
                    continue;

                nodes.Add(new FileTreeNode
                {
                    Name = Path.GetFileName(file),
                    Path = file,
                    IsDirectory = false
                });
            }
        }
        catch
        {
            // Skip inaccessible directories
        }

        return nodes;
    }

    public string ReadTextFile(string filePath)
    {
        return File.ReadAllText(filePath, Encoding.UTF8);
    }

    public void WriteTextFile(string filePath, string content)
    {
        var dir = Path.GetDirectoryName(filePath);
        if (!string.IsNullOrEmpty(dir))
            Directory.CreateDirectory(dir);
        File.WriteAllText(filePath, content, new UTF8Encoding(encoderShouldEmitUTF8Identifier: false));
    }

    public string CreateNewFile(string folderPath, string fileName)
    {
        if (!fileName.EndsWith(".md", StringComparison.OrdinalIgnoreCase) &&
            !fileName.EndsWith(".markdown", StringComparison.OrdinalIgnoreCase) &&
            !fileName.EndsWith(".txt", StringComparison.OrdinalIgnoreCase))
        {
            fileName += ".md";
        }
        var target = Path.Combine(folderPath, fileName);
        if (File.Exists(target))
            throw new IOException($"文件已存在: {fileName}");

        WriteTextFile(target, string.Empty);
        return target;
    }

    public string CreateNewFolder(string parentPath, string folderName)
    {
        var target = Path.Combine(parentPath, folderName);
        if (Directory.Exists(target))
            throw new IOException($"文件夹已存在: {folderName}");

        Directory.CreateDirectory(target);
        return target;
    }

    public string RenameEntry(string oldPath, string newName)
    {
        var parent = Path.GetDirectoryName(oldPath) ?? throw new InvalidOperationException("无法获取父目录");
        var newPath = Path.Combine(parent, newName);
        if (Directory.Exists(oldPath))
        {
            Directory.Move(oldPath, newPath);
        }
        else if (File.Exists(oldPath))
        {
            File.Move(oldPath, newPath);
        }
        else
        {
            throw new FileNotFoundException("找不到目标文件或目录", oldPath);
        }
        return newPath;
    }

    public void DeleteEntry(string targetPath)
    {
        if (Directory.Exists(targetPath))
        {
            Directory.Delete(targetPath, recursive: true);
        }
        else if (File.Exists(targetPath))
        {
            File.Delete(targetPath);
        }
    }

    public List<SearchMatchItem> SearchInFolder(string rootPath, string query, int maxResults = 150)
    {
        var results = new List<SearchMatchItem>();
        if (string.IsNullOrWhiteSpace(rootPath) || !Directory.Exists(rootPath) || string.IsNullOrWhiteSpace(query))
            return results;

        SearchRecursive(rootPath, query, results, maxResults);
        return results;
    }

    private void SearchRecursive(string dirPath, string query, List<SearchMatchItem> results, int maxResults)
    {
        if (results.Count >= maxResults) return;

        try
        {
            foreach (var file in Directory.GetFiles(dirPath))
            {
                if (results.Count >= maxResults) return;
                if (!SupportedExtensions.Contains(Path.GetExtension(file))) continue;

                try
                {
                    var lines = File.ReadAllLines(file, Encoding.UTF8);
                    for (int i = 0; i < lines.Length; i++)
                    {
                        if (lines[i].Contains(query, StringComparison.OrdinalIgnoreCase))
                        {
                            var preview = lines[i].Trim();
                            if (preview.Length > 140) preview = preview.Substring(0, 140) + "...";
                            results.Add(new SearchMatchItem
                            {
                                FilePath = file,
                                FileName = Path.GetFileName(file),
                                Line = i + 1,
                                Preview = preview
                            });
                            if (results.Count >= maxResults) return;
                        }
                    }
                }
                catch
                {
                    // Skip unreadable files
                }
            }

            foreach (var sub in Directory.GetDirectories(dirPath))
            {
                var name = Path.GetFileName(sub);
                if (IgnoredFolders.Contains(name)) continue;
                SearchRecursive(sub, query, results, maxResults);
                if (results.Count >= maxResults) return;
            }
        }
        catch
        {
            // Skip inaccessible folders
        }
    }

    public string SaveImageFromBase64(string base64Data, string ext, string? currentFilePath, string? currentFolderPath, string saveMode, string assetsFolderName)
    {
        var cleanExt = string.IsNullOrWhiteSpace(ext) ? "png" : ext.TrimStart('.').ToLowerInvariant();
        if (cleanExt is not ("png" or "jpg" or "jpeg" or "gif" or "webp" or "svg"))
            cleanExt = "png";

        var baseDir = !string.IsNullOrEmpty(currentFilePath)
            ? Path.GetDirectoryName(currentFilePath)!
            : (!string.IsNullOrEmpty(currentFolderPath) ? currentFolderPath : Environment.GetFolderPath(Environment.SpecialFolder.MyPictures));

        var targetDir = string.Equals(saveMode, "same-folder", StringComparison.OrdinalIgnoreCase)
            ? baseDir
            : Path.Combine(baseDir, string.IsNullOrWhiteSpace(assetsFolderName) ? "assets" : assetsFolderName);

        Directory.CreateDirectory(targetDir);
        var fileName = $"image-{DateTime.Now:yyyyMMdd-HHmmss}-{Guid.NewGuid().ToString("N")[..6]}.{cleanExt}";
        var fullPath = Path.Combine(targetDir, fileName);

        var commaIndex = base64Data.IndexOf(',');
        var rawBase64 = commaIndex >= 0 ? base64Data[(commaIndex + 1)..] : base64Data;
        var bytes = Convert.FromBase64String(rawBase64);
        File.WriteAllBytes(fullPath, bytes);

        if (!string.IsNullOrEmpty(currentFilePath))
        {
            var docDir = Path.GetDirectoryName(currentFilePath)!;
            return Path.GetRelativePath(docDir, fullPath).Replace('\\', '/');
        }
        return fullPath;
    }

    public string CopyImageToAssets(string sourceImagePath, string? currentFilePath, string? currentFolderPath, string saveMode, string assetsFolderName)
    {
        var ext = Path.GetExtension(sourceImagePath);
        if (string.IsNullOrEmpty(ext)) ext = ".png";

        var baseDir = !string.IsNullOrEmpty(currentFilePath)
            ? Path.GetDirectoryName(currentFilePath)!
            : (!string.IsNullOrEmpty(currentFolderPath) ? currentFolderPath : Path.GetDirectoryName(sourceImagePath)!);

        var targetDir = string.Equals(saveMode, "same-folder", StringComparison.OrdinalIgnoreCase)
            ? baseDir
            : Path.Combine(baseDir, string.IsNullOrWhiteSpace(assetsFolderName) ? "assets" : assetsFolderName);

        Directory.CreateDirectory(targetDir);
        var destName = Path.GetFileNameWithoutExtension(sourceImagePath) + "-" + Guid.NewGuid().ToString("N")[..4] + ext;
        var destPath = Path.Combine(targetDir, destName);
        File.Copy(sourceImagePath, destPath, overwrite: true);

        if (!string.IsNullOrEmpty(currentFilePath))
        {
            var docDir = Path.GetDirectoryName(currentFilePath)!;
            return Path.GetRelativePath(docDir, destPath).Replace('\\', '/');
        }
        return destPath;
    }
}
