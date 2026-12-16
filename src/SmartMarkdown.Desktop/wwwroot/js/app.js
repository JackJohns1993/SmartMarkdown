(function () {
  'use strict';

  const WELCOME_MARKDOWN = `---
title: 欢迎使用 SmartMarkdown
theme: Github
---

# 欢迎使用 SmartMarkdown

**SmartMarkdown** 是一款致力于还原 **Typora** 沉浸式所见即所得（WYSIWYG）体验的轻量级 Markdown 桌面编辑器。输入 Markdown 语法后即可实时渲染，无需分栏预览。

[TOC]

## 1. 所见即所得实时语法

试着在编辑器中直接输入以下语法：

- 输入 \`# \` 到 \`###### \` 立即生成 **一至六级标题**
- 输入 \`**加粗**\`、\`*斜体*\`、\`~~删除线~~\`、\`==高亮==\`、\`<u>下划线</u>\`、\`^上标^\`、\`~下标~\`
- 输入 \`- \` 或 \`1. \` 生成无序 / 有序列表，按 \`Tab\` / \`Shift+Tab\` 缩进
- 输入 \`- [ ] \` 生成可勾选的任务列表：
  - [x] 无缝实时渲染引擎与 6 套 Typora 经典主题
  - [x] 可视化表格编辑器与浮动工具栏
  - [x] 离线 LaTeX 数学公式、代码高亮与 Mermaid 图表
  - [ ] 开始撰写你的第一篇笔记 :rocket:

## 2. 引用与提示块 (Callouts)

> 保持写作的专注与宁静，把排版交给编辑器。

> [!TIP]
> 按 \`F8\` 开启 **专注模式**，按 \`F9\` 开启 **打字机模式**，按 \`Ctrl+/\` 随时切换 **源代码模式**。

## 3. 可视化表格

点击任意单元格即可唤出 **表格浮动工具栏**，支持插行/删行、插列/删列、左中右对齐，使用 \`Tab\` 快速跳转单元格：

| 功能模块 | 快捷键 | 说明 |
| :--- | :---: | ---: |
| 标题 1 ~ 6 | \`Ctrl+1\` ~ \`Ctrl+6\` | 段落级别切换 |
| 插入表格 | \`Ctrl+T\` | 可视化行列编辑 |
| 代码块 | \`Ctrl+Shift+K\` | 支持多语言高亮与行号 |
| 数学公式块 | \`Ctrl+Shift+M\` | 离线 LaTeX 实时预览 |

## 4. 代码块高亮

\`\`\`javascript
function greet(name) {
  const message = \`Hello, \${name}!\`;
  console.log(message);
  return message;
}
\`\`\`

## 5. 数学公式 (LaTeX)

行内公式如质能方程 $E = mc^2$ 或欧拉公式 $e^{i\\pi} + 1 = 0$，点击公式可随时修改。

$$
f(x) = \\int_{-\\infty}^{\\infty} \\hat{f}(\\xi) e^{2\\pi i \\xi x} d\\xi = \\sum_{n=0}^{\\infty} \\frac{f^{(n)}(0)}{n!} x^n
$$

## 6. Mermaid 流程图

\`\`\`mermaid
flowchart LR
  A[Markdown 输入] --> B{实时引擎}
  B --> C[WYSIWYG 排版]
  B --> D[大纲与 TOC]
  C --> E[导出 PDF / HTML]
\`\`\`
`;

  const isWebView = !!(window.chrome && window.chrome.webview);
  const pendingRequests = new Map();
  let reqSeq = 1;

  function postToHost(type, payload = {}) {
    if (!isWebView) return;
    window.chrome.webview.postMessage({ type, payload });
  }

  function invokeHost(type, payload = {}) {
    if (!isWebView) return Promise.resolve(null);
    return new Promise((resolve) => {
      const requestId = 'req_' + reqSeq++;
      pendingRequests.set(requestId, resolve);
      window.chrome.webview.postMessage({ type, requestId, payload });
    });
  }

  const state = {
    settings: {
      theme: 'github',
      fontSize: 16,
      editorMaxWidth: 860,
      lineHeight: 1.65,
      autoSave: false,
      typewriterMode: false,
      focusMode: false,
      showStatusBar: true,
      sidebarOpen: true,
      sidebarTab: 'outline',
      showLineNumbersInCode: true,
      imageSaveMode: 'assets',
      imageAssetsFolder: 'assets',
      backgroundImage: '',
      backgroundOpacity: 0.35,
      backgroundBlur: 0,
      backgroundSize: 'cover',
      editorPaperOpacity: 0.88
    },
    currentFilePath: null,
    currentFolderPath: null,
    folderTree: [],
    recentFiles: [],
    isDirty: false,
    savedContent: '',
    autoSaveTimer: null,
    expandedDirs: new Set(),
    findMatches: [],
    findIndex: -1
  };

  const editor = new window.TyporaEditor({
    root: document.getElementById('editor-root'),
    scroller: document.getElementById('editor-scroller'),
    sourceTextarea: document.getElementById('source-textarea'),
    sourceGutter: document.getElementById('source-gutter'),
    onChange: (md) => handleDocumentChanged(md),
    onOutlineChange: (headings) => renderOutline(headings),
    onActiveBlockChange: (block) => highlightActiveOutline(block),
    onRequestImageSave: async (dataUrl, ext) => {
      if (!isWebView) return dataUrl;
      const res = await invokeHost('image:saveBase64', { data: dataUrl, ext });
      return res && res.path ? res.path : dataUrl;
    },
    onRequestClipboardImage: async (onlyImageData = true) => {
      if (!isWebView) return null;
      return await invokeHost('image:fromClipboard', { onlyImageData });
    },
    onOpenExternal: (url) => {
      if (isWebView) postToHost('shell:openExternal', { url });
      else window.open(url, '_blank');
    }
  });

  // =========================================================================
  // Host Bridge Listeners
  // =========================================================================
  if (isWebView) {
    window.chrome.webview.addEventListener('message', (event) => {
      const msg = event.data;
      if (!msg || !msg.type) return;

      switch (msg.type) {
        case 'host:response': {
          const { requestId, data } = msg.payload || {};
          const resolver = pendingRequests.get(requestId);
          if (resolver) {
            pendingRequests.delete(requestId);
            resolver(data);
          }
          break;
        }
        case 'host:init': {
          const p = msg.payload || {};
          if (p.settings) Object.assign(state.settings, p.settings);
          state.currentFilePath = p.currentFilePath || null;
          state.currentFolderPath = p.currentFolderPath || null;
          state.folderTree = p.folderTree || [];
          state.recentFiles = p.recentFiles || [];

          applySettingsToUI();
          renderRecentFiles();
          renderFileTree();

          const initialMd = typeof p.initialContent === 'string' ? p.initialContent : WELCOME_MARKDOWN;
          loadDocument(initialMd, state.currentFilePath);
          break;
        }
        case 'file:opened': {
          const p = msg.payload || {};
          state.recentFiles = p.recentFiles || state.recentFiles;
          if (p.folderPath) state.currentFolderPath = p.folderPath;
          if (p.folderTree) state.folderTree = p.folderTree;
          renderRecentFiles();
          renderFileTree();
          loadDocument(p.content || '', p.filePath);
          showToast(`已打开 ${getFileName(p.filePath)}`);
          break;
        }
        case 'folder:loaded': {
          const p = msg.payload || {};
          state.currentFolderPath = p.folderPath || null;
          state.folderTree = p.tree || [];
          renderFileTree();
          switchSidebarTab('files');
          if (!state.settings.sidebarOpen) toggleSidebar(true);
          break;
        }
        case 'editor:insertImage': {
          const p = msg.payload || {};
          if (p.path) editor.insertImage(p.path, p.alt || '');
          break;
        }
        case 'host:requestOpenFile': {
          const p = msg.payload || {};
          if (p.path) confirmUnsavedThen(() => postToHost('file:openPath', { path: p.path }));
          break;
        }
        case 'host:dropEnded': {
          hideFileDropOverlay();
          break;
        }
        case 'host:confirmClose': {
          confirmUnsavedThen(() => postToHost('window:closeConfirmed'));
          break;
        }
        case 'host:toast': {
          const p = msg.payload || {};
          showToast(p.message || '', p.kind || 'info');
          break;
        }
      }
    });
  } else {
    // Browser standalone fallback
    applySettingsToUI();
    loadDocument(WELCOME_MARKDOWN, null);
  }

  // =========================================================================
  // Document Lifecycle
  // =========================================================================
  function loadDocument(md, filePath) {
    state.currentFilePath = filePath || null;
    state.savedContent = md;
    state.isDirty = false;
    editor.setFilePath(state.currentFilePath);
    editor.setMarkdown(md, { resetHistory: true, silent: true });
    updateStatsUI(md);
    updateDirtyStatus(false);
    updateFileInfoUI();
    renderFileTree();
  }

  function handleDocumentChanged(md) {
    updateStatsUI(md);
    const dirty = md !== state.savedContent;
    if (dirty !== state.isDirty) {
      updateDirtyStatus(dirty);
    }

    if (state.settings.autoSave && state.currentFilePath && dirty) {
      clearTimeout(state.autoSaveTimer);
      state.autoSaveTimer = setTimeout(() => saveDocument(false, true), 1500);
    }
  }

  function updateDirtyStatus(dirty) {
    state.isDirty = dirty;
    postToHost('doc:dirty', { isDirty: dirty });
    const badge = document.getElementById('status-save-badge');
    badge.textContent = dirty ? '未保存' : (state.currentFilePath ? '已保存' : '');
  }

  function updateFileInfoUI() {
    const el = document.getElementById('status-file-info');
    el.textContent = state.currentFilePath ? state.currentFilePath : '未命名文档';
  }

  async function saveDocument(saveAs = false, silent = false) {
    const content = editor.getMarkdown();
    if (isWebView) {
      const res = await invokeHost('file:save', { content, saveAs });
      if (res && res.saved) {
        state.currentFilePath = res.filePath;
        state.savedContent = content;
        editor.setFilePath(res.filePath);
        updateDirtyStatus(false);
        updateFileInfoUI();
        if (!silent) showToast(`已保存 ${getFileName(res.filePath)}`, 'success');
        return true;
      }
      return false;
    } else {
      const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'document.md';
      a.click();
      state.savedContent = content;
      updateDirtyStatus(false);
      return true;
    }
  }

  function confirmUnsavedThen(callback) {
    if (!state.isDirty) {
      callback();
      return;
    }
    const modal = document.getElementById('unsaved-modal');
    modal.classList.add('visible');

    const cleanup = () => modal.classList.remove('visible');
    document.getElementById('unsaved-cancel-btn').onclick = cleanup;
    document.getElementById('unsaved-discard-btn').onclick = () => {
      cleanup();
      callback();
    };
    document.getElementById('unsaved-save-btn').onclick = async () => {
      const saved = await saveDocument(false);
      cleanup();
      if (saved) callback();
    };
  }

  // =========================================================================
  // Settings & Themes
  // =========================================================================
  function applySettingsToUI() {
    const s = state.settings;
    document.documentElement.setAttribute('data-theme', s.theme || 'github');
    document.documentElement.style.setProperty('--editor-font-size', (s.fontSize || 16) + 'px');
    document.documentElement.style.setProperty('--editor-line-height', String(s.lineHeight || 1.65));
    document.documentElement.style.setProperty('--editor-max-width', (s.editorMaxWidth || 860) + 'px');

    document.body.classList.toggle('focus-mode', !!s.focusMode);
    document.body.classList.toggle('typewriter-mode', !!s.typewriterMode);
    editor.focusMode = !!s.focusMode;
    editor.typewriterMode = !!s.typewriterMode;
    editor.showLineNumbers = s.showLineNumbersInCode !== false;

    document.getElementById('sidebar').classList.toggle('collapsed', !s.sidebarOpen);
    document.getElementById('statusbar').classList.toggle('hidden', !s.showStatusBar);

    switchSidebarTab(s.sidebarTab || 'outline', false);

    // Menu checkmarks & quick buttons
    document.getElementById('chk-autosave').textContent = s.autoSave ? '✓' : '';
    document.getElementById('chk-sidebar').textContent = s.sidebarOpen ? '✓' : '';
    document.getElementById('chk-source').textContent = editor.sourceMode ? '✓' : '';
    document.getElementById('chk-focus').textContent = s.focusMode ? '✓' : '';
    document.getElementById('chk-typewriter').textContent = s.typewriterMode ? '✓' : '';
    document.getElementById('chk-statusbar').textContent = s.showStatusBar ? '✓' : '';

    document.getElementById('qbtn-focus').classList.toggle('active', !!s.focusMode);
    document.getElementById('qbtn-typewriter').classList.toggle('active', !!s.typewriterMode);
    document.getElementById('qbtn-source').classList.toggle('active', !!editor.sourceMode);
    document.getElementById('sbtn-source').classList.toggle('active', !!editor.sourceMode);
    document.getElementById('sbtn-sidebar').classList.toggle('active', !!s.sidebarOpen);

    document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      const chk = btn.querySelector('.menu-check');
      if (chk) chk.textContent = btn.dataset.themeChoice === s.theme ? '✓' : '';
    });

    // Prefs modal fields
    document.getElementById('pref-theme').value = s.theme;
    document.getElementById('pref-fontsize').value = s.fontSize;
    document.getElementById('pref-lineheight').value = s.lineHeight;
    document.getElementById('pref-maxwidth').value = s.editorMaxWidth;
    document.getElementById('pref-autosave').checked = !!s.autoSave;
    document.getElementById('pref-codelines').checked = s.showLineNumbersInCode !== false;
    document.getElementById('pref-imgmode').value = s.imageSaveMode || 'assets';

    applyBackgroundToUI();
  }

  const BG_GRADIENTS = {
    'gradient:mist': 'linear-gradient(135deg, #e0f2fe 0%, #ede9fe 52%, #fce7f3 100%)',
    'gradient:warm': 'linear-gradient(135deg, #fef3c7 0%, #fde68a 48%, #ffedd5 100%)',
    'gradient:aurora': 'linear-gradient(135deg, #0f172a 0%, #1e3a5f 50%, #312e81 100%)',
    'gradient:forest': 'linear-gradient(135deg, #d1fae5 0%, #a7f3d0 50%, #e0f2fe 100%)'
  };

  function applyBackgroundToUI() {
    const s = state.settings;
    const bgLayer = document.getElementById('editor-bg-layer');
    const rawBg = (s.backgroundImage || '').trim();
    const opacity = Math.min(1, Math.max(0.05, Number(s.backgroundOpacity ?? 0.35)));
    const blur = Math.min(20, Math.max(0, Number(s.backgroundBlur ?? 0)));
    const paperOpacity = Math.min(1, Math.max(0, Number(s.editorPaperOpacity ?? 0.88)));
    const size = s.backgroundSize || 'cover';

    document.documentElement.style.setProperty('--editor-paper-opacity', String(paperOpacity));

    if (!rawBg) {
      document.body.classList.remove('has-bg-image');
      bgLayer.style.backgroundImage = 'none';
      bgLayer.style.opacity = '0';
      bgLayer.style.filter = 'none';
    } else {
      document.body.classList.add('has-bg-image');
      if (BG_GRADIENTS[rawBg]) {
        bgLayer.style.backgroundImage = BG_GRADIENTS[rawBg];
        bgLayer.style.backgroundSize = 'cover';
        bgLayer.style.backgroundRepeat = 'no-repeat';
      } else {
        const resolved = window.MarkdownEngine.resolveImageUrl(rawBg, state.currentFilePath, false);
        bgLayer.style.backgroundImage = `url("${resolved.replace(/"/g, '\\"')}")`;
        if (size === 'repeat') {
          bgLayer.style.backgroundSize = 'auto';
          bgLayer.style.backgroundRepeat = 'repeat';
        } else {
          bgLayer.style.backgroundSize = size;
          bgLayer.style.backgroundRepeat = 'no-repeat';
        }
      }
      bgLayer.style.opacity = String(opacity);
      bgLayer.style.filter = blur > 0 ? `blur(${blur}px)` : 'none';
    }

    // Sync bg modal controls
    document.getElementById('bg-url-input').value = rawBg;
    document.getElementById('bg-opacity-range').value = String(Math.round(opacity * 100));
    document.getElementById('bg-opacity-val').textContent = `${Math.round(opacity * 100)}%`;
    document.getElementById('bg-blur-range').value = String(blur);
    document.getElementById('bg-blur-val').textContent = `${blur}px`;
    document.getElementById('bg-paper-range').value = String(Math.round(paperOpacity * 100));
    document.getElementById('bg-paper-val').textContent = `${Math.round(paperOpacity * 100)}%`;
    document.getElementById('bg-size-select').value = size;

    document.querySelectorAll('.bg-preset-chip').forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.bgPreset === rawBg);
    });
  }

  function persistSettings() {
    applySettingsToUI();
    postToHost('settings:update', state.settings);
  }

  // =========================================================================
  // Menus & Commands
  // =========================================================================
  document.querySelectorAll('.menu-item').forEach((item) => {
    const trigger = item.querySelector('.menu-trigger');
    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const wasOpen = item.classList.contains('open');
      closeAllMenus();
      if (!wasOpen) item.classList.add('open');
    });
    trigger.addEventListener('mouseenter', () => {
      if (document.querySelector('.menu-item.open')) {
        closeAllMenus();
        item.classList.add('open');
      }
    });
  });

  function closeAllMenus() {
    document.querySelectorAll('.menu-item.open').forEach((m) => m.classList.remove('open'));
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.menubar')) closeAllMenus();
    if (!e.target.closest('#stats-popover') && !e.target.closest('#sbtn-wordcount')) {
      document.getElementById('stats-popover').classList.remove('visible');
    }
  });

  document.querySelectorAll('[data-cmd]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeAllMenus();
      runCommand(btn.dataset.cmd);
    });
  });

  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeAllMenus();
      state.settings.theme = btn.dataset.themeChoice;
      persistSettings();
    });
  });

  function runCommand(cmd) {
    switch (cmd) {
      case 'file:new':
        confirmUnsavedThen(() => {
          postToHost('file:new');
          loadDocument('', null);
        });
        break;
      case 'file:newWindow':
        postToHost('window:new');
        break;
      case 'file:open':
        confirmUnsavedThen(() => postToHost('file:openDialog'));
        break;
      case 'folder:open':
        postToHost('folder:openDialog');
        break;
      case 'file:save':
        saveDocument(false);
        break;
      case 'file:saveAs':
        saveDocument(true);
        break;
      case 'file:toggleAutoSave':
        state.settings.autoSave = !state.settings.autoSave;
        persistSettings();
        break;
      case 'export:pdf':
        postToHost('export:pdf');
        break;
      case 'export:html':
        exportHtml();
        break;
      case 'export:text':
        postToHost('export:text', { text: document.getElementById('editor-root').innerText });
        break;
      case 'export:print':
        if (isWebView) postToHost('export:print');
        else window.print();
        break;
      case 'app:prefs':
        document.getElementById('prefs-modal').classList.add('visible');
        break;
      case 'edit:undo':
        editor.undo();
        break;
      case 'edit:redo':
        editor.redo();
        break;
      case 'edit:copyMd':
        editor.copyAsMarkdown();
        showToast('已复制为 Markdown');
        break;
      case 'edit:copyHtml':
        editor.copyAsHtml();
        showToast('已复制为 HTML');
        break;
      case 'edit:selectAll':
        if (editor.sourceMode) {
          editor.sourceTextarea.select();
        } else {
          const r = document.createRange();
          r.selectNodeContents(document.getElementById('editor-root'));
          const sel = window.getSelection();
          sel.removeAllRanges();
          sel.addRange(r);
        }
        break;
      case 'edit:find':
        openFindBar(false);
        break;
      case 'edit:replace':
        openFindBar(true);
        break;
      case 'para:h1': editor.setParagraphBlock('heading', 1); break;
      case 'para:h2': editor.setParagraphBlock('heading', 2); break;
      case 'para:h3': editor.setParagraphBlock('heading', 3); break;
      case 'para:h4': editor.setParagraphBlock('heading', 4); break;
      case 'para:h5': editor.setParagraphBlock('heading', 5); break;
      case 'para:h6': editor.setParagraphBlock('heading', 6); break;
      case 'para:p': editor.setParagraphBlock('paragraph'); break;
      case 'para:incHeading': editor.adjustHeadingLevel(-1); break;
      case 'para:decHeading': editor.adjustHeadingLevel(1); break;
      case 'para:table':
        document.getElementById('table-modal').classList.add('visible');
        break;
      case 'para:code': editor.setParagraphBlock('code'); break;
      case 'para:math': editor.setParagraphBlock('math'); break;
      case 'para:mermaid': editor.setParagraphBlock('mermaid'); break;
      case 'para:quote': editor.setParagraphBlock('quote'); break;
      case 'para:ol': editor.setParagraphBlock('ol'); break;
      case 'para:ul': editor.setParagraphBlock('ul'); break;
      case 'para:task': editor.setParagraphBlock('task'); break;
      case 'para:hr': editor.setParagraphBlock('hr'); break;
      case 'para:toc': editor.setParagraphBlock('toc'); break;
      case 'para:frontmatter': editor.setParagraphBlock('frontmatter'); break;
      case 'fmt:bold': editor.applyInlineFormat('bold'); break;
      case 'fmt:italic': editor.applyInlineFormat('italic'); break;
      case 'fmt:underline': editor.applyInlineFormat('underline'); break;
      case 'fmt:strike': editor.applyInlineFormat('strike'); break;
      case 'fmt:highlight': editor.applyInlineFormat('highlight'); break;
      case 'fmt:code': editor.applyInlineFormat('code'); break;
      case 'fmt:math': editor.insertInlineMath(); break;
      case 'fmt:sup': editor.applyInlineFormat('sup'); break;
      case 'fmt:sub': editor.applyInlineFormat('sub'); break;
      case 'fmt:link': editor.insertLink(); break;
      case 'fmt:image':
        openInsertImageModal();
        break;
      case 'fmt:pasteImage':
        pasteImageFromClipboard();
        break;
      case 'fmt:clear': editor.clearInlineFormat(); break;
      case 'view:toggleSidebar':
        toggleSidebar();
        break;
      case 'view:tabOutline':
        if (!state.settings.sidebarOpen) toggleSidebar(true);
        switchSidebarTab('outline');
        break;
      case 'view:tabFiles':
        if (!state.settings.sidebarOpen) toggleSidebar(true);
        switchSidebarTab('files');
        break;
      case 'view:tabSearch':
        if (!state.settings.sidebarOpen) toggleSidebar(true);
        switchSidebarTab('search');
        setTimeout(() => document.getElementById('folder-search-input').focus(), 50);
        break;
      case 'view:sourceMode':
        editor.toggleSourceMode();
        applySettingsToUI();
        break;
      case 'view:focusMode':
        state.settings.focusMode = !state.settings.focusMode;
        persistSettings();
        break;
      case 'view:typewriterMode':
        state.settings.typewriterMode = !state.settings.typewriterMode;
        persistSettings();
        break;
      case 'view:fullscreen':
        postToHost('view:fullscreen');
        break;
      case 'view:toggleStatusBar':
        state.settings.showStatusBar = !state.settings.showStatusBar;
        persistSettings();
        break;
      case 'view:zoomIn':
        state.settings.fontSize = Math.min(28, (state.settings.fontSize || 16) + 1);
        persistSettings();
        break;
      case 'view:zoomOut':
        state.settings.fontSize = Math.max(12, (state.settings.fontSize || 16) - 1);
        persistSettings();
        break;
      case 'theme:bgSettings':
        document.getElementById('bg-modal').classList.add('visible');
        break;
      case 'help:guide':
        confirmUnsavedThen(() => {
          postToHost('file:new');
          loadDocument(WELCOME_MARKDOWN, null);
        });
        break;
      case 'help:shortcuts':
        document.getElementById('shortcuts-modal').classList.add('visible');
        break;
      case 'help:about':
        showToast('SmartMarkdown v1.0 · Typora 风格全功能 Markdown 编辑器');
        break;
    }
  }

  // =========================================================================
  // Insert Image Modal (URL / Local / Clipboard) & Right-Click Context Menu
  // =========================================================================
  const insertImageModal = document.getElementById('insert-image-modal');
  const imgUrlInput = document.getElementById('img-modal-url-input');
  const imgUrlAlt = document.getElementById('img-modal-url-alt');
  const imgUrlTitle = document.getElementById('img-modal-url-title');
  const imgLocalPath = document.getElementById('img-modal-local-path');
  const imgLocalAlt = document.getElementById('img-modal-local-alt');
  const imgLocalMode = document.getElementById('img-modal-local-mode');
  const imgClipMode = document.getElementById('img-modal-clip-mode');
  const imgClipAlt = document.getElementById('img-modal-clip-alt');
  const imgClipStatus = document.getElementById('img-clipboard-status');
  const imgPreviewEl = document.getElementById('img-modal-preview-img');
  const imgPreviewHint = document.getElementById('img-modal-preview-hint');

  let activeImgTab = 'url';
  let clipboardPendingResult = null;

  function updateImageModalPreview(rawSrc) {
    if (!rawSrc || !rawSrc.trim()) {
      imgPreviewEl.style.display = 'none';
      imgPreviewEl.removeAttribute('src');
      imgPreviewHint.style.display = 'inline';
      imgPreviewHint.textContent = '图片预览区域';
      return;
    }
    const resolved = window.MarkdownEngine.resolveImageUrl(rawSrc.trim(), state.currentFilePath, false);
    imgPreviewHint.style.display = 'inline';
    imgPreviewHint.textContent = '正在加载预览...';
    imgPreviewEl.style.display = 'none';
    imgPreviewEl.onload = () => {
      imgPreviewHint.style.display = 'none';
      imgPreviewEl.style.display = 'block';
    };
    imgPreviewEl.onerror = () => {
      imgPreviewEl.style.display = 'none';
      imgPreviewHint.style.display = 'inline';
      imgPreviewHint.textContent = '无法加载预览，请检查链接或路径是否正确';
    };
    imgPreviewEl.src = resolved;
  }

  function switchInsertImageTab(tabName) {
    activeImgTab = tabName;
    document.querySelectorAll('.img-tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.imgtab === tabName));
    document.querySelectorAll('.img-tab-panel').forEach((p) => p.classList.toggle('active', p.id === 'img-panel-' + tabName));

    if (tabName === 'url') {
      updateImageModalPreview(imgUrlInput.value);
      setTimeout(() => imgUrlInput.focus(), 30);
    } else if (tabName === 'local') {
      updateImageModalPreview(imgLocalPath.value);
    } else if (tabName === 'clipboard') {
      if (clipboardPendingResult && clipboardPendingResult.path) {
        updateImageModalPreview(clipboardPendingResult.path);
      } else {
        readClipboardIntoModal();
      }
    }
  }

  function openInsertImageModal(initialTab = 'url') {
    editor.saveSelection();
    imgUrlInput.value = '';
    imgUrlAlt.value = '';
    imgUrlTitle.value = '';
    imgLocalPath.value = '';
    imgLocalAlt.value = '';
    imgClipAlt.value = 'image';
    clipboardPendingResult = null;
    imgClipStatus.textContent = '正在检测剪贴板中的图片...';
    insertImageModal.classList.add('visible');
    switchInsertImageTab(initialTab);
  }

  async function readClipboardIntoModal() {
    imgClipStatus.textContent = '正在读取系统剪贴板...';
    clipboardPendingResult = null;
    updateImageModalPreview('');

    if (isWebView) {
      const mode = imgClipMode.value || 'auto';
      const res = await invokeHost('image:fromClipboard', { mode, onlyImageData: false });
      if (res && res.found && res.path) {
        clipboardPendingResult = res;
        if (!imgClipAlt.value || imgClipAlt.value === 'image') {
          imgClipAlt.value = res.alt || 'image';
        }
        const kindMap = { bitmap: '剪贴板截图/位图', file: '剪贴板图片文件', url: '剪贴板图片链接' };
        imgClipStatus.textContent = `已读取（${kindMap[res.kind] || '图片'}）`;
        updateImageModalPreview(res.path);
        return;
      }
      imgClipStatus.textContent = '剪贴板中未检测到图片（支持截图、复制的图片文件或图片 URL）';
      return;
    }

    // Browser fallback
    if (navigator.clipboard && navigator.clipboard.read) {
      try {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imgType = item.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await item.getType(imgType);
            const dataUrl = await new Promise((resolve) => {
              const r = new FileReader();
              r.onload = () => resolve(r.result);
              r.readAsDataURL(blob);
            });
            clipboardPendingResult = { found: true, kind: 'bitmap', path: dataUrl, alt: 'image' };
            imgClipStatus.textContent = '已读取剪贴板图片';
            updateImageModalPreview(dataUrl);
            return;
          }
        }
      } catch (_) {}
    }
    imgClipStatus.textContent = '未检测到剪贴板图片，或请直接在正文中按 Ctrl+V 粘贴';
  }

  async function pasteImageFromClipboard() {
    editor.saveSelection();
    if (isWebView) {
      const res = await invokeHost('image:fromClipboard', { mode: 'auto', onlyImageData: false });
      if (res && res.found && res.path) {
        editor.insertImage(res.path, res.alt || 'image');
        showToast('已插入剪贴板图片', 'success');
      } else {
        showToast('剪贴板中没有可用的图片或图片链接', 'error');
      }
    } else {
      openInsertImageModal('clipboard');
    }
  }

  document.querySelectorAll('.img-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchInsertImageTab(btn.dataset.imgtab));
  });

  imgUrlInput.addEventListener('input', () => updateImageModalPreview(imgUrlInput.value));
  imgLocalPath.addEventListener('input', () => updateImageModalPreview(imgLocalPath.value));

  document.getElementById('img-local-browse-btn').addEventListener('click', async () => {
    if (isWebView) {
      const res = await invokeHost('image:pickDialog', { mode: imgLocalMode.value || 'auto' });
      if (res && res.path) {
        imgLocalPath.value = res.path;
        if (!imgLocalAlt.value) imgLocalAlt.value = res.fileName || getFileName(res.path).replace(/\.[^.]+$/, '');
        updateImageModalPreview(res.path);
      }
    } else {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return;
        const r = new FileReader();
        r.onload = () => {
          imgLocalPath.value = r.result;
          if (!imgLocalAlt.value) imgLocalAlt.value = file.name.replace(/\.[^.]+$/, '');
          updateImageModalPreview(r.result);
        };
        r.readAsDataURL(file);
      };
      input.click();
    }
  });

  // Drag & drop inside local dropzone
  const imgDropzone = document.getElementById('img-local-dropzone');
  imgDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    imgDropzone.classList.add('dragover');
  });
  imgDropzone.addEventListener('dragleave', () => imgDropzone.classList.remove('dragover'));
  imgDropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    imgDropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = reader.result;
      const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
      if (isWebView && (imgLocalMode.value === 'auto' || imgLocalMode.value === 'assets' || imgLocalMode.value === 'same-folder')) {
        const res = await invokeHost('image:saveBase64', { data: dataUrl, ext, mode: imgLocalMode.value });
        imgLocalPath.value = (res && res.path) || dataUrl;
      } else {
        imgLocalPath.value = dataUrl;
      }
      if (!imgLocalAlt.value) imgLocalAlt.value = file.name.replace(/\.[^.]+$/, '');
      updateImageModalPreview(imgLocalPath.value);
    };
    reader.readAsDataURL(file);
  });

  document.getElementById('img-clipboard-read-btn').addEventListener('click', readClipboardIntoModal);
  imgClipMode.addEventListener('change', readClipboardIntoModal);

  document.getElementById('img-modal-insert-btn').addEventListener('click', () => {
    let src = '';
    let alt = '';
    let title = '';
    if (activeImgTab === 'url') {
      src = imgUrlInput.value.trim();
      alt = imgUrlAlt.value.trim();
      title = imgUrlTitle.value.trim();
    } else if (activeImgTab === 'local') {
      src = imgLocalPath.value.trim();
      alt = imgLocalAlt.value.trim();
    } else if (activeImgTab === 'clipboard') {
      src = clipboardPendingResult?.path || '';
      alt = imgClipAlt.value.trim() || 'image';
    }
    if (!src) {
      showToast('请先输入链接、选择本地图片或读取剪贴板图片', 'error');
      return;
    }
    insertImageModal.classList.remove('visible');
    editor.insertImage(src, alt, title);
  });

  imgUrlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      document.getElementById('img-modal-insert-btn').click();
    }
  });

  // Right-click Context Menu on Editor
  const ctxMenu = document.getElementById('editor-context-menu');
  function showContextMenu(e) {
    e.preventDefault();
    editor.saveSelection();
    closeAllMenus();
    ctxMenu.classList.add('visible');
    const x = Math.min(window.innerWidth - 260, e.clientX);
    const y = Math.min(window.innerHeight - 320, e.clientY);
    ctxMenu.style.left = x + 'px';
    ctxMenu.style.top = y + 'px';
  }
  document.getElementById('editor-root').addEventListener('contextmenu', showContextMenu);
  document.getElementById('source-textarea').addEventListener('contextmenu', showContextMenu);

  ctxMenu.querySelectorAll('[data-ctx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      ctxMenu.classList.remove('visible');
      editor.restoreSelection();
      runCommand(btn.dataset.ctx);
    });
  });

  document.addEventListener('mousedown', (e) => {
    if (!ctxMenu.contains(e.target)) ctxMenu.classList.remove('visible');
  });

  // =========================================================================
  // Global File Drag & Drop (Open File / Folder / Insert Image)
  // =========================================================================
  const fileDropOverlay = document.getElementById('file-drop-overlay');

  function showFileDropOverlay() {
    if (insertImageModal.classList.contains('visible')) return;
    editor.saveSelection();
    fileDropOverlay.classList.add('visible');
  }

  function hideFileDropOverlay() {
    fileDropOverlay.classList.remove('visible');
  }

  function hasDraggedFiles(e) {
    const dt = e.dataTransfer;
    if (!dt || !dt.types) return false;
    return Array.from(dt.types).includes('Files');
  }

  window.addEventListener('dragenter', (e) => {
    if (!hasDraggedFiles(e)) return;
    if (insertImageModal.classList.contains('visible')) return;
    showFileDropOverlay();
  });

  fileDropOverlay.addEventListener('dragleave', (e) => {
    if (
      e.relatedTarget === null ||
      e.clientX <= 0 ||
      e.clientY <= 0 ||
      e.clientX >= window.innerWidth ||
      e.clientY >= window.innerHeight
    ) {
      hideFileDropOverlay();
    }
  });

  // In WebView2, do NOT preventDefault on the non-editable overlay so Chromium fires
  // CoreWebView2.NavigationStarting with the exact local file:/// path.
  // In standalone browser mode, read the File via FileReader directly.
  if (!isWebView) {
    fileDropOverlay.addEventListener('dragover', (e) => {
      e.preventDefault();
    });
    fileDropOverlay.addEventListener('drop', async (e) => {
      e.preventDefault();
      hideFileDropOverlay();
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = () => editor.insertImage(reader.result, file.name.replace(/\.[^.]+$/, ''));
        reader.readAsDataURL(file);
      } else {
        const text = await file.text();
        confirmUnsavedThen(() => {
          loadDocument(text, file.name);
          showToast(`已打开 ${file.name}`, 'success');
        });
      }
    });
  } else {
    fileDropOverlay.addEventListener('drop', () => {
      setTimeout(hideFileDropOverlay, 120);
    });
  }

  window.addEventListener('blur', hideFileDropOverlay);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideFileDropOverlay();
  });
  window.addEventListener('mousemove', (e) => {
    if (e.buttons === 0 && fileDropOverlay.classList.contains('visible')) {
      hideFileDropOverlay();
    }
  });

  function exportHtml() {
    const md = editor.getMarkdown();
    const { html } = window.MarkdownEngine.parseToHtml(md, { forExport: true });
    const title = state.currentFilePath ? getFileName(state.currentFilePath) : 'SmartMarkdown Document';
    const isDark = ['night', 'gothic', 'nord', 'dracula', 'onedark', 'solarized-dark'].includes(state.settings.theme);
    const fullHtml = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<title>${window.MarkdownEngine.escapeHtml(title)}</title>
<style>
  body { font-family: "Open Sans", "Microsoft YaHei UI", sans-serif; line-height: 1.7; max-width: 860px; margin: 40px auto; padding: 0 24px; color: ${isDark ? '#d8dee9' : '#24292f'}; background: ${isDark ? '#22262c' : '#ffffff'}; }
  h1, h2 { border-bottom: 1px solid ${isDark ? '#383e4a' : '#e5e8ec'}; padding-bottom: 0.25em; }
  code { font-family: Consolas, monospace; background: ${isDark ? '#1a1d22' : '#f6f8fa'}; padding: 2px 5px; border-radius: 4px; }
  pre { background: ${isDark ? '#1a1d22' : '#f6f8fa'}; padding: 14px; border-radius: 8px; overflow-x: auto; }
  blockquote { border-left: 4px solid #0969da; margin: 1em 0; padding: 6px 14px; color: #57606a; background: ${isDark ? 'rgba(255,255,255,0.03)' : '#f6f8fa'}; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; }
  th, td { border: 1px solid ${isDark ? '#383e4a' : '#d0d7de'}; padding: 8px 12px; }
  th { background: ${isDark ? '#282c34' : '#f6f8fa'}; }
  img { max-width: 100%; }
  .md-code-header, .md-code-footer, .md-code-gutter, .md-code-textarea, .md-math-editor-wrap, .md-mermaid-toolbar { display: none; }
</style>
</head>
<body>
${html}
</body>
</html>`;
    if (isWebView) {
      postToHost('export:html', { html: fullHtml });
    } else {
      const blob = new Blob([fullHtml], { type: 'text/html;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = title + '.html';
      a.click();
    }
  }

  // Quick bar & status bar buttons
  document.getElementById('qbtn-image').addEventListener('click', () => runCommand('fmt:image'));
  document.getElementById('qbtn-save').addEventListener('click', () => runCommand('file:save'));
  document.getElementById('qbtn-focus').addEventListener('click', () => runCommand('view:focusMode'));
  document.getElementById('qbtn-typewriter').addEventListener('click', () => runCommand('view:typewriterMode'));
  document.getElementById('qbtn-source').addEventListener('click', () => runCommand('view:sourceMode'));
  document.getElementById('sbtn-sidebar').addEventListener('click', () => runCommand('view:toggleSidebar'));
  document.getElementById('sbtn-source').addEventListener('click', () => runCommand('view:sourceMode'));

  document.getElementById('sbtn-wordcount').addEventListener('click', (e) => {
    e.stopPropagation();
    updateStatsUI(editor.getMarkdown());
    document.getElementById('stats-popover').classList.toggle('visible');
  });

  // =========================================================================
  // Sidebar: Outline, Files, Search, Resizer
  // =========================================================================
  function toggleSidebar(force) {
    state.settings.sidebarOpen = typeof force === 'boolean' ? force : !state.settings.sidebarOpen;
    persistSettings();
  }

  function switchSidebarTab(tabName, save = true) {
    state.settings.sidebarTab = tabName;
    document.querySelectorAll('.sidebar-tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tabName));
    document.querySelectorAll('.sidebar-panel').forEach((p) => p.classList.toggle('active', p.id === 'panel-' + tabName));
    if (save) postToHost('settings:update', state.settings);
  }

  document.querySelectorAll('.sidebar-tab').forEach((tab) => {
    tab.addEventListener('click', () => switchSidebarTab(tab.dataset.tab));
  });

  function renderOutline(headings) {
    const container = document.getElementById('outline-list');
    if (!headings || headings.length === 0) {
      container.innerHTML = '<div class="sidebar-empty">文档中暂无标题</div>';
      return;
    }
    container.innerHTML = '';
    headings.forEach((h) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'outline-item';
      btn.dataset.targetId = h.id;
      btn.style.paddingLeft = (8 + (h.level - 1) * 14) + 'px';
      btn.textContent = h.text || '(空标题)';
      btn.addEventListener('click', () => {
        if (editor.sourceMode) editor.toggleSourceMode(false);
        const target = document.getElementById(h.id);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      container.appendChild(btn);
    });
  }

  function highlightActiveOutline(block) {
    if (!block) return;
    let cur = block;
    while (cur && !/^h[1-6]$/i.test(cur.tagName)) {
      cur = cur.previousElementSibling;
    }
    const activeId = cur ? cur.id : null;
    document.querySelectorAll('.outline-item').forEach((item) => {
      item.classList.toggle('active', activeId && item.dataset.targetId === activeId);
    });
  }

  function renderRecentFiles() {
    const menu = document.getElementById('recent-files-menu');
    if (!state.recentFiles || state.recentFiles.length === 0) {
      menu.innerHTML = '<div style="padding:6px 10px;color:var(--text-faint);font-size:12px;">暂无最近文件</div>';
      return;
    }
    menu.innerHTML = '';
    state.recentFiles.forEach((fp) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'menu-action';
      btn.innerHTML = `<span class="menu-label">${window.MarkdownEngine.escapeHtml(getFileName(fp))}</span>`;
      btn.title = fp;
      btn.addEventListener('click', () => {
        closeAllMenus();
        confirmUnsavedThen(() => postToHost('file:openPath', { path: fp }));
      });
      menu.appendChild(btn);
    });
  }

  function renderFileTree() {
    const folderLabel = document.getElementById('sidebar-folder-name');
    const container = document.getElementById('file-tree-container');
    if (!state.currentFolderPath) {
      folderLabel.textContent = '未打开文件夹';
      return;
    }
    folderLabel.textContent = getFileName(state.currentFolderPath);
    folderLabel.title = state.currentFolderPath;

    if (!state.folderTree || state.folderTree.length === 0) {
      container.innerHTML = '<div class="sidebar-empty">当前文件夹暂无 Markdown 文件</div>';
      return;
    }

    container.innerHTML = '';
    const renderNodes = (nodes, depth) => {
      nodes.forEach((node) => {
        const row = document.createElement('div');
        row.className = 'tree-row';
        row.style.paddingLeft = (8 + depth * 14) + 'px';

        if (!node.isDirectory && state.currentFilePath && node.path.toLowerCase() === state.currentFilePath.toLowerCase()) {
          row.classList.add('active');
        }

        const isOpen = state.expandedDirs.has(node.path);
        const icon = node.isDirectory ? (isOpen ? '📂' : '📁') : '📄';
        row.innerHTML = `<span>${icon}</span><span class="tree-name">${window.MarkdownEngine.escapeHtml(node.name)}</span>
          <span class="tree-actions">
            <button type="button" class="icon-btn tree-rename" title="重命名">✎</button>
            <button type="button" class="icon-btn tree-delete" title="删除">🗑</button>
          </span>`;

        row.addEventListener('click', (e) => {
          if (e.target.closest('.tree-actions')) return;
          if (node.isDirectory) {
            if (isOpen) state.expandedDirs.delete(node.path);
            else state.expandedDirs.add(node.path);
            renderFileTree();
          } else {
            confirmUnsavedThen(() => postToHost('file:openPath', { path: node.path }));
          }
        });

        row.querySelector('.tree-rename').addEventListener('click', async (e) => {
          e.stopPropagation();
          const newName = await promptDialog('重命名', node.name);
          if (newName && newName !== node.name) {
            postToHost('folder:rename', { path: node.path, newName });
          }
        });

        row.querySelector('.tree-delete').addEventListener('click', (e) => {
          e.stopPropagation();
          if (confirm(`确定要删除 "${node.name}" 吗？`)) {
            postToHost('folder:delete', { path: node.path });
          }
        });

        container.appendChild(row);
        if (node.isDirectory && isOpen && node.children) {
          renderNodes(node.children, depth + 1);
        }
      });
    };

    renderNodes(state.folderTree, 0);
  }

  document.getElementById('btn-open-folder').addEventListener('click', () => postToHost('folder:openDialog'));
  document.getElementById('btn-empty-open-folder').addEventListener('click', () => postToHost('folder:openDialog'));
  document.getElementById('btn-refresh-tree').addEventListener('click', () => postToHost('folder:refresh'));
  document.getElementById('btn-new-file-tree').addEventListener('click', async () => {
    if (!state.currentFolderPath) {
      postToHost('folder:openDialog');
      return;
    }
    const name = await promptDialog('新建 Markdown 文件', '新笔记.md');
    if (name) postToHost('folder:createFile', { dirPath: state.currentFolderPath, name });
  });
  document.getElementById('btn-new-dir-tree').addEventListener('click', async () => {
    if (!state.currentFolderPath) {
      postToHost('folder:openDialog');
      return;
    }
    const name = await promptDialog('新建文件夹', '新文件夹');
    if (name) postToHost('folder:createDir', { dirPath: state.currentFolderPath, name });
  });

  // Folder search
  const folderSearchInput = document.getElementById('folder-search-input');
  folderSearchInput.addEventListener('keydown', async (e) => {
    if (e.key !== 'Enter') return;
    const query = folderSearchInput.value.trim();
    const resContainer = document.getElementById('folder-search-results');
    if (!query) {
      resContainer.innerHTML = '<div class="sidebar-empty">输入关键词按回车搜索</div>';
      return;
    }
    const res = await invokeHost('folder:search', { query });
    const matches = (res && res.matches) || [];
    if (matches.length === 0) {
      resContainer.innerHTML = '<div class="sidebar-empty">未找到匹配内容</div>';
      return;
    }
    resContainer.innerHTML = '';
    matches.forEach((m) => {
      const item = document.createElement('div');
      item.className = 'search-result-item';
      item.innerHTML = `<div class="search-result-file"><span>${window.MarkdownEngine.escapeHtml(m.fileName)}</span><span>:${m.line}</span></div>
        <div class="search-result-line">${window.MarkdownEngine.escapeHtml(m.preview)}</div>`;
      item.addEventListener('click', () => {
        confirmUnsavedThen(() => postToHost('file:openPath', { path: m.filePath }));
      });
      resContainer.appendChild(item);
    });
  });

  // Sidebar resizer
  (function initResizer() {
    const resizer = document.getElementById('sidebar-resizer');
    const sidebar = document.getElementById('sidebar');
    let dragging = false;
    resizer.addEventListener('mousedown', () => {
      dragging = true;
      resizer.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
    });
    window.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const w = Math.min(480, Math.max(180, e.clientX));
      sidebar.style.width = w + 'px';
    });
    window.addEventListener('mouseup', () => {
      if (!dragging) return;
      dragging = false;
      resizer.classList.remove('dragging');
      document.body.style.cursor = '';
    });
  })();

  // =========================================================================
  // Find & Replace
  // =========================================================================
  const findBar = document.getElementById('find-bar');
  const findInput = document.getElementById('find-input');
  const replaceInput = document.getElementById('replace-input');
  const replaceRow = document.getElementById('replace-row');
  const findCountEl = document.getElementById('find-count');
  let findCaseSensitive = false;

  function openFindBar(showReplace) {
    findBar.classList.add('visible');
    replaceRow.style.display = showReplace ? 'flex' : 'none';
    findInput.focus();
    findInput.select();
    updateFindMatches();
  }

  function closeFindBar() {
    findBar.classList.remove('visible');
    state.findMatches = [];
    state.findIndex = -1;
    findCountEl.textContent = '0/0';
  }

  function updateFindMatches() {
    const q = findInput.value;
    state.findMatches = [];
    state.findIndex = -1;
    if (!q) {
      findCountEl.textContent = '0/0';
      return;
    }

    if (editor.sourceMode) {
      const val = editor.sourceTextarea.value;
      const hay = findCaseSensitive ? val : val.toLowerCase();
      const needle = findCaseSensitive ? q : q.toLowerCase();
      let idx = 0;
      while ((idx = hay.indexOf(needle, idx)) !== -1) {
        state.findMatches.push({ start: idx, end: idx + q.length });
        idx += Math.max(1, q.length);
      }
    } else {
      const root = document.getElementById('editor-root');
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const needle = findCaseSensitive ? q : q.toLowerCase();
      let node;
      while ((node = walker.nextNode())) {
        const text = findCaseSensitive ? node.nodeValue : node.nodeValue.toLowerCase();
        let idx = 0;
        while ((idx = text.indexOf(needle, idx)) !== -1) {
          state.findMatches.push({ node, start: idx, end: idx + q.length });
          idx += Math.max(1, q.length);
        }
      }
    }

    if (state.findMatches.length > 0) {
      jumpToMatch(0);
    } else {
      findCountEl.textContent = '0/0';
    }
  }

  function jumpToMatch(index) {
    if (state.findMatches.length === 0) return;
    const len = state.findMatches.length;
    state.findIndex = ((index % len) + len) % len;
    findCountEl.textContent = `${state.findIndex + 1}/${len}`;
    const m = state.findMatches[state.findIndex];
    if (editor.sourceMode) {
      editor.sourceTextarea.focus();
      editor.sourceTextarea.setSelectionRange(m.start, m.end);
    } else {
      const r = document.createRange();
      r.setStart(m.node, m.start);
      r.setEnd(m.node, m.end);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      m.node.parentElement?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }

  findInput.addEventListener('input', updateFindMatches);
  findInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      jumpToMatch(state.findIndex + (e.shiftKey ? -1 : 1));
    } else if (e.key === 'Escape') {
      closeFindBar();
    }
  });
  document.getElementById('find-case-btn').addEventListener('click', (e) => {
    findCaseSensitive = !findCaseSensitive;
    e.currentTarget.classList.toggle('active', findCaseSensitive);
    updateFindMatches();
  });
  document.getElementById('find-next-btn').addEventListener('click', () => jumpToMatch(state.findIndex + 1));
  document.getElementById('find-prev-btn').addEventListener('click', () => jumpToMatch(state.findIndex - 1));
  document.getElementById('find-close-btn').addEventListener('click', closeFindBar);

  document.getElementById('replace-one-btn').addEventListener('click', () => {
    if (state.findIndex < 0 || state.findIndex >= state.findMatches.length) return;
    const m = state.findMatches[state.findIndex];
    const rep = replaceInput.value;
    if (editor.sourceMode) {
      const val = editor.sourceTextarea.value;
      editor.sourceTextarea.value = val.slice(0, m.start) + rep + val.slice(m.end);
      editor.updateSourceGutter();
    } else {
      const v = m.node.nodeValue;
      m.node.nodeValue = v.slice(0, m.start) + rep + v.slice(m.end);
    }
    editor.pushHistoryNow();
    editor.emitChange();
    updateFindMatches();
  });

  document.getElementById('replace-all-btn').addEventListener('click', () => {
    const q = findInput.value;
    if (!q) return;
    const rep = replaceInput.value;
    const flags = findCaseSensitive ? 'g' : 'gi';
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    if (editor.sourceMode) {
      editor.sourceTextarea.value = editor.sourceTextarea.value.replace(re, rep);
      editor.updateSourceGutter();
      editor.emitChange();
    } else {
      const md = editor.getMarkdown().replace(re, rep);
      editor.setMarkdown(md, { resetHistory: false });
    }
    updateFindMatches();
  });

  // =========================================================================
  // Modals & Preferences Bindings
  // =========================================================================
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.closeModal).classList.remove('visible');
    });
  });

  document.getElementById('table-insert-confirm').addEventListener('click', () => {
    const rows = Math.max(2, parseInt(document.getElementById('table-rows-input').value, 10) || 3);
    const cols = Math.max(1, parseInt(document.getElementById('table-cols-input').value, 10) || 3);
    document.getElementById('table-modal').classList.remove('visible');
    editor.insertTable(rows, cols);
  });

  document.getElementById('pref-theme').addEventListener('change', (e) => {
    state.settings.theme = e.target.value;
    persistSettings();
  });
  document.getElementById('pref-fontsize').addEventListener('change', (e) => {
    state.settings.fontSize = Math.min(28, Math.max(12, Number(e.target.value) || 16));
    persistSettings();
  });
  document.getElementById('pref-lineheight').addEventListener('change', (e) => {
    state.settings.lineHeight = Math.min(2.4, Math.max(1.2, Number(e.target.value) || 1.65));
    persistSettings();
  });
  document.getElementById('pref-maxwidth').addEventListener('change', (e) => {
    state.settings.editorMaxWidth = Math.min(1400, Math.max(580, Number(e.target.value) || 860));
    persistSettings();
  });
  document.getElementById('pref-autosave').addEventListener('change', (e) => {
    state.settings.autoSave = e.target.checked;
    persistSettings();
  });
  document.getElementById('pref-codelines').addEventListener('change', (e) => {
    state.settings.showLineNumbersInCode = e.target.checked;
    document.querySelectorAll('.md-code-block').forEach((b) => b.classList.toggle('show-line-numbers', e.target.checked));
    persistSettings();
  });
  document.getElementById('pref-imgmode').addEventListener('change', (e) => {
    state.settings.imageSaveMode = e.target.value;
    persistSettings();
  });
  document.getElementById('pref-open-bg-btn').addEventListener('click', () => {
    document.getElementById('prefs-modal').classList.remove('visible');
    document.getElementById('bg-modal').classList.add('visible');
  });

  // Background Image Settings Modal Controls
  document.getElementById('bg-url-input').addEventListener('change', (e) => {
    state.settings.backgroundImage = e.target.value.trim();
    persistSettings();
  });
  document.getElementById('bg-pick-btn').addEventListener('click', async () => {
    if (isWebView) {
      const res = await invokeHost('bg:pickDialog');
      if (res && res.path) {
        state.settings.backgroundImage = res.path;
        persistSettings();
      }
    } else {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = () => {
        const file = input.files?.[0];
        if (!file) return;
        const r = new FileReader();
        r.onload = () => {
          state.settings.backgroundImage = r.result;
          persistSettings();
        };
        r.readAsDataURL(file);
      };
      input.click();
    }
  });
  document.querySelectorAll('.bg-preset-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.settings.backgroundImage = chip.dataset.bgPreset || '';
      persistSettings();
    });
  });
  document.getElementById('bg-opacity-range').addEventListener('input', (e) => {
    state.settings.backgroundOpacity = Math.min(1, Math.max(0.05, Number(e.target.value) / 100));
    applyBackgroundToUI();
  });
  document.getElementById('bg-opacity-range').addEventListener('change', () => persistSettings());

  document.getElementById('bg-blur-range').addEventListener('input', (e) => {
    state.settings.backgroundBlur = Math.min(20, Math.max(0, Number(e.target.value) || 0));
    applyBackgroundToUI();
  });
  document.getElementById('bg-blur-range').addEventListener('change', () => persistSettings());

  document.getElementById('bg-paper-range').addEventListener('input', (e) => {
    state.settings.editorPaperOpacity = Math.min(1, Math.max(0, Number(e.target.value) / 100));
    applyBackgroundToUI();
  });
  document.getElementById('bg-paper-range').addEventListener('change', () => persistSettings());

  document.getElementById('bg-size-select').addEventListener('change', (e) => {
    state.settings.backgroundSize = e.target.value;
    persistSettings();
  });
  document.getElementById('bg-clear-btn').addEventListener('click', () => {
    state.settings.backgroundImage = '';
    persistSettings();
    showToast('已清除背景图片');
  });

  function promptDialog(title, defaultVal = '') {
    return new Promise((resolve) => {
      const modal = document.getElementById('prompt-modal');
      const input = document.getElementById('prompt-input');
      document.getElementById('prompt-title').textContent = title;
      input.value = defaultVal;
      modal.classList.add('visible');
      input.focus();
      input.select();

      const finish = (val) => {
        modal.classList.remove('visible');
        input.onkeydown = null;
        document.getElementById('prompt-ok-btn').onclick = null;
        resolve(val);
      };
      document.getElementById('prompt-ok-btn').onclick = () => finish(input.value.trim());
      input.onkeydown = (e) => {
        if (e.key === 'Enter') finish(input.value.trim());
        else if (e.key === 'Escape') finish(null);
      };
    });
  }

  // =========================================================================
  // Global Keyboard Shortcuts (Typora Fidelity!)
  // =========================================================================
  document.addEventListener('keydown', (e) => {
    const ctrl = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;
    const alt = e.altKey;
    const key = e.key.toLowerCase();

    if (e.key === 'F8') { e.preventDefault(); runCommand('view:focusMode'); return; }
    if (e.key === 'F9') { e.preventDefault(); runCommand('view:typewriterMode'); return; }
    if (e.key === 'F11') { e.preventDefault(); runCommand('view:fullscreen'); return; }
    if (alt && shift && e.code === 'Digit5') { e.preventDefault(); runCommand('fmt:strike'); return; }

    if (!ctrl) return;

    if (key === 'n' && !shift) { e.preventDefault(); runCommand('file:new'); }
    else if (key === 'n' && shift) { e.preventDefault(); runCommand('file:newWindow'); }
    else if (key === 'o' && !shift) { e.preventDefault(); runCommand('file:open'); }
    else if (key === 's' && !shift) { e.preventDefault(); runCommand('file:save'); }
    else if (key === 's' && shift) { e.preventDefault(); runCommand('file:saveAs'); }
    else if (key === 'p' && !shift) { e.preventDefault(); runCommand('export:print'); }
    else if (key === ',' && !shift) { e.preventDefault(); runCommand('app:prefs'); }
    else if (key === 'f' && !shift) { e.preventDefault(); runCommand('edit:find'); }
    else if (key === 'f' && shift) { e.preventDefault(); runCommand('view:tabSearch'); }
    else if (key === 'h' && !shift) { e.preventDefault(); runCommand('edit:replace'); }
    else if (key === 'z' && !shift) {
      if (document.activeElement?.tagName !== 'TEXTAREA' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault(); runCommand('edit:undo');
      }
    }
    else if ((key === 'y' && !shift) || (key === 'z' && shift)) {
      if (document.activeElement?.tagName !== 'TEXTAREA' && document.activeElement?.tagName !== 'INPUT') {
        e.preventDefault(); runCommand('edit:redo');
      }
    }
    else if (key === 'b' && !shift) { e.preventDefault(); runCommand('fmt:bold'); }
    else if (key === 'i' && !shift) { e.preventDefault(); runCommand('fmt:italic'); }
    else if (key === 'u' && !shift) { e.preventDefault(); runCommand('fmt:underline'); }
    else if (key === 'k' && !shift) { e.preventDefault(); runCommand('fmt:link'); }
    else if (key === 'k' && shift) { e.preventDefault(); runCommand('para:code'); }
    else if (key === 'm' && shift) { e.preventDefault(); runCommand('para:math'); }
    else if (key === 'q' && shift) { e.preventDefault(); runCommand('para:quote'); }
    else if (key === 'x' && shift) { e.preventDefault(); runCommand('para:task'); }
    else if (key === 'i' && shift) { e.preventDefault(); runCommand('fmt:image'); }
    else if (key === 'l' && shift) { e.preventDefault(); runCommand('view:toggleSidebar'); }
    else if (key === '[' && shift) { e.preventDefault(); runCommand('para:ol'); }
    else if (key === ']' && shift) { e.preventDefault(); runCommand('para:ul'); }
    else if (e.key === '/' && !shift) { e.preventDefault(); runCommand('view:sourceMode'); }
    else if (e.key === '\\' && !shift) { e.preventDefault(); runCommand('fmt:clear'); }
    else if (e.key === '`' && shift) { e.preventDefault(); runCommand('fmt:code'); }
    else if (key === 't' && !shift) { e.preventDefault(); runCommand('para:table'); }
    else if (key === '1' && shift) { e.preventDefault(); runCommand('view:tabOutline'); }
    else if (key === '2' && shift) { e.preventDefault(); runCommand('view:tabFiles'); }
    else if (!shift && !alt && /^[1-6]$/.test(e.key)) { e.preventDefault(); editor.setParagraphBlock('heading', Number(e.key)); }
    else if (!shift && !alt && e.key === '0') { e.preventDefault(); editor.setParagraphBlock('paragraph'); }
    else if (e.key === '=' && !shift) { e.preventDefault(); runCommand('para:incHeading'); }
    else if (e.key === '-' && !shift) { e.preventDefault(); runCommand('para:decHeading'); }
    else if (e.key === '=' && shift) { e.preventDefault(); runCommand('view:zoomIn'); }
    else if (e.key === '-' && shift) { e.preventDefault(); runCommand('view:zoomOut'); }
  });

  // =========================================================================
  // Stats & Toast Utilities
  // =========================================================================
  function updateStatsUI(md) {
    const s = window.MarkdownEngine.countStats(md);
    document.getElementById('sbtn-wordcount').textContent = `${s.words} 字`;
    document.getElementById('stat-words').textContent = s.words;
    document.getElementById('stat-chars').textContent = s.charsWithSpaces;
    document.getElementById('stat-chars-no-space').textContent = s.charsNoSpaces;
    document.getElementById('stat-lines').textContent = s.lines;
    document.getElementById('stat-paras').textContent = s.paragraphs;
    document.getElementById('stat-read').textContent = `${s.readingMinutes} 分钟`;
  }

  function showToast(message, kind = 'info') {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function getFileName(p) {
    if (!p) return '';
    return String(p).split(/[/\\]/).pop() || p;
  }
})();
