<div align="center">

<img src="src/SmartMarkdown.Desktop/wwwroot/assets/logo.png" alt="SmartMarkdown Logo" width="108" height="108" />

# SmartMarkdown

**一款致敬 Typora 的 Windows 原生所见即所得（WYSIWYG）离线 Markdown 桌面编辑器**

*A lightweight, offline-first, Typora-inspired WYSIWYG Markdown desktop editor for Windows built with .NET 8 (WPF + WebView2).*

[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D4?logo=windows)](https://github.com/JackJohns1993/SmartMarkdown/releases)
[![.NET](https://img.shields.io/badge/.NET-8.0%20WPF%20%2B%20WebView2-512BD4?logo=dotnet)](https://dotnet.microsoft.com/)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/JackJohns1993/SmartMarkdown?include_prereleases&label=Release)](https://github.com/JackJohns1993/SmartMarkdown/releases)

[功能特性](#-功能特性) · [下载安装](#-下载与使用) · [快捷键](#-常用快捷键) · [从源码构建](#-从源码构建) · [贡献指南](CONTRIBUTING.md)

</div>

---

## ✨ 功能特性

- **无缝实时所见即所得（WYSIWYG）**：单栏沉浸式写作，输入 `# `、`> `、`- `、`1. `、`- [ ] `、```` ```lang ````、`$$`、`---`、`[TOC]`、`| a | b |`、`**粗体**`、`*斜体*`、`==高亮==`、`~~删除线~~`、`[链接](url)`、`:emoji:` 即时渲染，无需分栏预览。
- **源代码模式（`Ctrl+/`）**：带行号与双向无损同步，随时在富文本与纯 Markdown 源码间切换。
- **14 套精选主题 + 自定义背景图片**：
  - 浅色 / 护眼：`Github`、`Vue`、`Newsprint`、`Pixyll`、`Whitey`、`Solarized Light`、`Matcha`、`Sakura`
  - 深色 / 夜间：`Night`、`Gothic`、`Nord`、`Dracula`、`One Dark`、`Solarized Dark`（自动联动 Windows 原生深色标题栏）
  - **背景图片设置**：支持本地壁纸、网络 URL 与内置渐变预设，自由调节背景透明度、模糊度、正文磨砂纸张底板透明度与适配方式。
- **全能图片插入**：支持 **网络 URL**、**本地图片浏览/拖入**、**系统剪贴板截图/图片文件直接 `Ctrl+V` 粘贴**，可选自动保存到 `./assets`、同级目录、原路径引用或 Base64 内嵌。
- **文件直接拖放打开**：将本地 `.md` / `.txt` 文件直接拖入窗口打开，拖入文件夹自动展开侧边栏文件树，拖入图片直接插入正文光标处。
- **可视化表格编辑器**：浮动表格工具栏（插行/删行、插列/删列、左中右对齐、`Tab` 跳转单元格）。
- **100% 离线数学公式、代码高亮与流程图**：
  - 内置离线 LaTeX → MathML 渲染器（支持分式、根号、积分、求和、希腊字母、矩阵），点击即可实时预览编辑；
  - 内置多语言代码块语法高亮（JS/TS、Python、C#/C++/Java/Go/Rust、HTML/CSS、JSON/YAML、SQL、Shell/PowerShell）；
  - 内置离线 Mermaid SVG 渲染器（支持 `flowchart`/`graph`、`sequenceDiagram`、`pie` 饼图）；
  - 支持 GitHub / Typora 风格 Callout 提示块（`[!NOTE]`、`[!TIP]`、`[!IMPORTANT]`、`[!WARNING]`、`[!CAUTION]`）、YAML Front Matter 与脚注。
- **工作区与导出**：侧边栏大纲/文件树/文件夹全文搜索、专注模式（`F8`）、打字机模式（`F9`）、全屏（`F11`）、查找与替换（`Ctrl+F` / `Ctrl+H`）、字数与阅读时长统计，支持导出 **PDF**、**HTML**、**纯文本** 及打印。

---

## 📦 下载与使用

前往 [**Releases 页面**](https://github.com/JackJohns1993/SmartMarkdown/releases) 下载最新版本：

- **便携压缩包（`SmartMarkdown-v*-win-x64-portable.zip`）**：已内置 .NET 8 独立运行时，解压后双击 `SmartMarkdown.exe` 即可运行，无需额外安装 .NET。
- **系统要求**：Windows 10 / Windows 11 (64 位)，需系统内置 Microsoft Edge WebView2 运行时（Win11 及已安装新版 Edge 的 Win10 默认自带）。

---

## ⌨️ 常用快捷键

| 功能 | 快捷键 |
| :--- | :--- |
| 新建 / 打开 / 保存 / 另存为 | `Ctrl+N` / `Ctrl+O` / `Ctrl+S` / `Ctrl+Shift+S` |
| 标题 1 ~ 6 / 正文段落 | `Ctrl+1` ~ `Ctrl+6` / `Ctrl+0` |
| 加粗 / 斜体 / 下划线 / 删除线 | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` / `Alt+Shift+5` |
| 行内代码 / 超链接 / 插入图片 | `Ctrl+Shift+`` ` / `Ctrl+K` / `Ctrl+Shift+I` |
| 表格 / 代码块 / 数学块 / 引用 | `Ctrl+T` / `Ctrl+Shift+K` / `Ctrl+Shift+M` / `Ctrl+Shift+Q` |
| 有序 / 无序 / 任务列表 | `Ctrl+Shift+[` / `Ctrl+Shift+]` / `Ctrl+Shift+X` |
| 切换侧边栏 / 大纲 / 文件 / 搜索 | `Ctrl+Shift+L` / `Ctrl+Shift+1` / `Ctrl+Shift+2` / `Ctrl+Shift+F` |
| 源代码模式 / 专注模式 / 打字机 / 全屏 | `Ctrl+/` / `F8` / `F9` / `F11` |
| 查找 / 替换 / 偏好设置 | `Ctrl+F` / `Ctrl+H` / `Ctrl+,` |

---

## 🛠️ 从源码构建

### 环境要求
- Windows 10 / 11 (x64)
- [.NET 8 SDK](https://dotnet.microsoft.com/download/dotnet/8.0)（或更高版本）

### 编译与运行

```powershell
# 克隆仓库
git clone https://github.com/JackJohns1993/SmartMarkdown.git
cd SmartMarkdown

# 编译并运行
dotnet build SmartMarkdown.sln -c Release
dotnet run --project src/SmartMarkdown.Desktop/SmartMarkdown.Desktop.csproj

# 发布独立便携版 (Self-Contained win-x64)
dotnet publish src/SmartMarkdown.Desktop/SmartMarkdown.Desktop.csproj -c Release -r win-x64 --self-contained true -o dist/SmartMarkdown-win-x64
```

### 运行测试

```powershell
# C# 服务层单元测试
dotnet run --project tests/SmartMarkdown.Tests/SmartMarkdown.Tests.csproj

# 前端 Markdown / Math / Mermaid / 高亮引擎测试（需要 Node.js）
node tests/engine-tests.js
```

---

## 📁 项目结构

```text
SmartMarkdown/
├── SmartMarkdown.sln
├── src/SmartMarkdown.Desktop/
│   ├── App.xaml / MainWindow.xaml(.cs)   # WPF 桌面壳与 WebView2 桥接
│   ├── Assets/app-icon.ico               # 多分辨率 Windows 应用图标
│   ├── Services/                         # 文件系统、设置持久化服务
│   └── wwwroot/
│       ├── index.html                    # 主界面与弹窗结构
│       ├── assets/logo.png               # 应用品牌 Logo
│       ├── css/                          # 14 套主题与编辑器样式
│       └── js/                           # Markdown/Math/Mermaid/高亮/WYSIWYG 引擎
├── tests/                                # C# 与 JS 自动化测试
└── .github/workflows/                    # CI 自动测试与 Tag 自动发布 Release
```

---

## 🤝 参与贡献与开源协议

欢迎提交 Issue 或 Pull Request！详情请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。

本项目基于 [MIT License](LICENSE) 开源。
