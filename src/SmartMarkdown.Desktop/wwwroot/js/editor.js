(function (global) {
  'use strict';

  class TyporaEditor {
    constructor(options) {
      this.root = options.root;
      this.scroller = options.scroller;
      this.sourceTextarea = options.sourceTextarea;
      this.sourceGutter = options.sourceGutter;
      this.onChange = options.onChange || (() => {});
      this.onOutlineChange = options.onOutlineChange || (() => {});
      this.onActiveBlockChange = options.onActiveBlockChange || (() => {});
      this.onRequestImageSave = options.onRequestImageSave || null;
      this.onRequestClipboardImage = options.onRequestClipboardImage || null;
      this.onOpenExternal = options.onOpenExternal || ((url) => window.open(url, '_blank'));

      this.currentFilePath = null;
      this.showLineNumbers = true;
      this.sourceMode = false;
      this.typewriterMode = false;
      this.focusMode = false;

      this.undoStack = [];
      this.redoStack = [];
      this.lastSavedSnapshot = '';
      this.snapshotTimer = null;
      this.isApplying = false;

      this.activeTableCell = null;
      this.activeLinkEl = null;
      this.activeImageEl = null;
      this.activeInlineMathEl = null;
      this.savedRange = null;
      this.savedSourceSelection = null;

      this.initElements();
      this.bindEvents();
    }

    initElements() {
      this.tableToolbar = document.getElementById('table-toolbar');
      this.linkPopover = document.getElementById('link-popover');
      this.imagePopover = document.getElementById('image-popover');
      this.mathPopover = document.getElementById('inline-math-popover');
    }

    bindEvents() {
      this.root.addEventListener('input', (e) => this.handleEditorInput(e));
      this.root.addEventListener('keydown', (e) => this.handleEditorKeydown(e));
      this.root.addEventListener('click', (e) => this.handleEditorClick(e));
      this.root.addEventListener('paste', (e) => this.handlePaste(e));
      this.root.addEventListener('copy', (e) => this.handleCopy(e));
      this.root.addEventListener('keyup', () => this.updateCaretState());
      this.root.addEventListener('mouseup', () => this.updateCaretState());

      document.addEventListener('selectionchange', () => {
        if (document.activeElement === this.root || this.root.contains(document.activeElement)) {
          this.updateCaretState();
        }
      });

      this.sourceTextarea.addEventListener('input', () => {
        this.updateSourceGutter();
        this.scheduleHistorySnapshot();
        this.emitChange();
      });

      this.sourceTextarea.addEventListener('scroll', () => {
        this.sourceGutter.scrollTop = this.sourceTextarea.scrollTop;
      });

      this.sourceTextarea.addEventListener('paste', (e) => this.handleSourcePaste(e));

      this.sourceTextarea.addEventListener('keydown', (e) => {
        if (e.key === 'Tab') {
          e.preventDefault();
          const start = this.sourceTextarea.selectionStart;
          const end = this.sourceTextarea.selectionEnd;
          const val = this.sourceTextarea.value;
          this.sourceTextarea.value = val.slice(0, start) + '  ' + val.slice(end);
          this.sourceTextarea.selectionStart = this.sourceTextarea.selectionEnd = start + 2;
          this.updateSourceGutter();
          this.emitChange();
        }
      });

      this.bindPopovers();
    }

    bindPopovers() {
      // Table toolbar actions
      this.tableToolbar.addEventListener('mousedown', (e) => {
        const btn = e.target.closest('button[data-taction]');
        if (!btn) return;
        e.preventDefault();
        this.execTableAction(btn.dataset.taction);
      });

      // Link popover
      document.getElementById('link-save-btn').addEventListener('click', () => {
        if (!this.activeLinkEl) return;
        const text = document.getElementById('link-text-input').value;
        const href = document.getElementById('link-url-input').value.trim() || '#';
        this.activeLinkEl.textContent = text || href;
        this.activeLinkEl.setAttribute('href', href);
        this.activeLinkEl.setAttribute('data-href', href);
        this.hideAllPopovers();
        this.pushHistoryNow();
        this.emitChange();
      });
      document.getElementById('link-open-btn').addEventListener('click', () => {
        const href = document.getElementById('link-url-input').value.trim();
        if (href) this.onOpenExternal(href);
      });
      document.getElementById('link-unlink-btn').addEventListener('click', () => {
        if (!this.activeLinkEl) return;
        const txt = document.createTextNode(this.activeLinkEl.textContent);
        this.activeLinkEl.replaceWith(txt);
        this.hideAllPopovers();
        this.pushHistoryNow();
        this.emitChange();
      });

      // Image popover
      document.getElementById('img-save-btn').addEventListener('click', () => {
        if (!this.activeImageEl) return;
        const alt = document.getElementById('img-alt-input').value;
        const src = document.getElementById('img-src-input').value.trim();
        this.activeImageEl.setAttribute('data-alt', alt);
        this.activeImageEl.setAttribute('data-raw-src', src);
        const img = this.activeImageEl.querySelector('img');
        if (img) {
          img.alt = alt;
          img.src = global.MarkdownEngine.resolveImageUrl(src, this.currentFilePath, false);
        }
        const cap = this.activeImageEl.querySelector('.md-image-caption');
        if (cap) cap.textContent = alt;
        this.hideAllPopovers();
        this.pushHistoryNow();
        this.emitChange();
      });
      document.querySelectorAll('.img-size-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!this.activeImageEl) return;
          const img = this.activeImageEl.querySelector('img');
          if (img) img.style.width = btn.dataset.size;
        });
      });
      document.getElementById('img-del-btn').addEventListener('click', () => {
        if (!this.activeImageEl) return;
        this.activeImageEl.remove();
        this.hideAllPopovers();
        this.pushHistoryNow();
        this.emitChange();
      });

      // Inline Math popover
      const mathInput = document.getElementById('inline-math-input');
      mathInput.addEventListener('input', () => {
        if (!this.activeInlineMathEl) return;
        const latex = mathInput.value;
        this.activeInlineMathEl.setAttribute('data-latex', latex);
        this.activeInlineMathEl.innerHTML = global.MathRenderer.renderInline(latex);
      });
      document.getElementById('inline-math-done-btn').addEventListener('click', () => {
        this.hideAllPopovers();
        this.pushHistoryNow();
        this.emitChange();
      });

      document.addEventListener('mousedown', (e) => {
        if (
          !this.linkPopover.contains(e.target) &&
          !this.imagePopover.contains(e.target) &&
          !this.mathPopover.contains(e.target) &&
          !this.tableToolbar.contains(e.target) &&
          !e.target.closest('a') &&
          !e.target.closest('.md-image-wrap') &&
          !e.target.closest('.md-inline-math') &&
          !e.target.closest('table')
        ) {
          this.hideAllPopovers();
        }
      });
    }

    hideAllPopovers() {
      this.tableToolbar.classList.remove('visible');
      this.linkPopover.classList.remove('visible');
      this.imagePopover.classList.remove('visible');
      this.mathPopover.classList.remove('visible');
    }

    setFilePath(filePath) {
      this.currentFilePath = filePath;
    }

    setMarkdown(markdown, { resetHistory = true, silent = false } = {}) {
      this.isApplying = true;
      const md = String(markdown || '');
      if (this.sourceMode) {
        this.sourceTextarea.value = md;
        this.updateSourceGutter();
      }
      const { html, headings } = global.MarkdownEngine.parseToHtml(md, {
        currentFilePath: this.currentFilePath,
        showLineNumbers: this.showLineNumbers
      });
      this.root.innerHTML = html;
      this.hydrateInteractiveBlocks();
      this.refreshTocBlocks(headings);
      this.onOutlineChange(headings);

      if (resetHistory) {
        this.undoStack = [md];
        this.redoStack = [];
        this.lastSavedSnapshot = md;
      }
      this.isApplying = false;
      if (!silent) this.emitChange();
    }

    getMarkdown() {
      if (this.sourceMode) {
        return this.sourceTextarea.value;
      }
      return global.MarkdownEngine.serializeFromDom(this.root);
    }

    toggleSourceMode(force) {
      const next = typeof force === 'boolean' ? force : !this.sourceMode;
      if (next === this.sourceMode) return;

      if (next) {
        const md = global.MarkdownEngine.serializeFromDom(this.root);
        this.sourceTextarea.value = md;
        this.updateSourceGutter();
        this.sourceMode = true;
        document.body.classList.add('source-mode');
        this.hideAllPopovers();
        this.sourceTextarea.focus();
      } else {
        const md = this.sourceTextarea.value;
        this.sourceMode = false;
        document.body.classList.remove('source-mode');
        this.setMarkdown(md, { resetHistory: false, silent: true });
        this.root.focus();
      }
      return this.sourceMode;
    }

    updateSourceGutter() {
      const lines = (this.sourceTextarea.value || '').split('\n').length;
      let html = '';
      for (let i = 1; i <= lines; i++) {
        html += `<div>${i}</div>`;
      }
      this.sourceGutter.innerHTML = html;
    }

    hydrateInteractiveBlocks() {
      // Code blocks
      this.root.querySelectorAll('.md-code-block').forEach((block) => {
        if (block.dataset.bound) return;
        block.dataset.bound = '1';
        const ta = block.querySelector('.md-code-textarea');
        const pre = block.querySelector('.md-code-highlight code');
        const gutter = block.querySelector('.md-code-gutter');
        const langInput = block.querySelector('.md-code-lang-input');
        const copyBtn = block.querySelector('.md-code-copy');

        const syncCode = () => {
          const code = ta.value;
          const lang = langInput.value.trim();
          block.setAttribute('data-lang', lang);
          pre.innerHTML = global.SyntaxHighlighter.highlight(code, lang) + '\n';
          const lines = code.split('\n');
          ta.rows = Math.max(1, lines.length);
          gutter.innerHTML = lines.map((_, i) => `<span>${i + 1}</span>`).join('');
        };

        ta.addEventListener('input', () => {
          syncCode();
          this.scheduleHistorySnapshot();
          this.emitChange();
        });

        ta.addEventListener('keydown', (e) => {
          if (e.key === 'Tab') {
            e.preventDefault();
            const s = ta.selectionStart;
            const end = ta.selectionEnd;
            ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(end);
            ta.selectionStart = ta.selectionEnd = s + 2;
            syncCode();
            this.emitChange();
          } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            this.insertParagraphAfterBlock(block);
          } else if (e.key === 'Backspace' && ta.value === '') {
            e.preventDefault();
            const p = document.createElement('p');
            p.className = 'md-block';
            p.innerHTML = '<br />';
            block.replaceWith(p);
            this.placeCaretAtStart(p);
            this.pushHistoryNow();
            this.emitChange();
          }
        });

        langInput.addEventListener('input', () => {
          syncCode();
          if (langInput.value.trim().toLowerCase() === 'mermaid') {
            const mermaidHtml = global.MarkdownEngine.renderCodeBlockHtml('mermaid', ta.value);
            const temp = document.createElement('div');
            temp.innerHTML = mermaidHtml;
            const newBlock = temp.firstElementChild;
            block.replaceWith(newBlock);
            this.hydrateInteractiveBlocks();
          }
          this.emitChange();
        });

        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(ta.value);
            copyBtn.textContent = '已复制';
            setTimeout(() => (copyBtn.textContent = '复制'), 1200);
          } catch (_) {}
        });
      });

      // Math blocks
      this.root.querySelectorAll('.md-math-block').forEach((block) => {
        if (block.dataset.bound) return;
        block.dataset.bound = '1';
        const preview = block.querySelector('.md-math-preview');
        const editorWrap = block.querySelector('.md-math-editor-wrap');
        const ta = block.querySelector('.md-math-textarea');
        const doneBtn = block.querySelector('.md-math-done');

        const openEditor = () => {
          editorWrap.style.display = 'block';
          block.classList.add('editing');
          ta.focus();
        };
        const closeEditor = () => {
          editorWrap.style.display = 'none';
          block.classList.remove('editing');
        };

        preview.addEventListener('click', openEditor);
        doneBtn.addEventListener('click', () => {
          closeEditor();
          this.pushHistoryNow();
          this.emitChange();
        });
        ta.addEventListener('input', () => {
          block.setAttribute('data-latex', ta.value);
          preview.innerHTML = global.MathRenderer.renderDisplay(ta.value);
          this.scheduleHistorySnapshot();
          this.emitChange();
        });
        ta.addEventListener('keydown', (e) => {
          if ((e.key === 'Enter' && (e.ctrlKey || e.metaKey)) || e.key === 'Escape') {
            e.preventDefault();
            closeEditor();
            this.pushHistoryNow();
          }
        });
      });

      // Mermaid blocks
      this.root.querySelectorAll('.md-mermaid-block').forEach((block) => {
        if (block.dataset.bound) return;
        block.dataset.bound = '1';
        const btn = block.querySelector('.md-mermaid-toggle');
        const preview = block.querySelector('.md-mermaid-preview');
        const ta = block.querySelector('.md-mermaid-editor');

        btn.addEventListener('click', () => {
          const editing = ta.style.display !== 'none';
          ta.style.display = editing ? 'none' : 'block';
          btn.textContent = editing ? '编辑源码' : '完成';
          if (!editing) ta.focus();
        });
        ta.addEventListener('input', () => {
          block.setAttribute('data-code', ta.value);
          preview.innerHTML = global.MermaidRenderer.render(ta.value);
          this.scheduleHistorySnapshot();
          this.emitChange();
        });
      });

      // Frontmatter
      this.root.querySelectorAll('.md-frontmatter').forEach((block) => {
        if (block.dataset.bound) return;
        block.dataset.bound = '1';
        const ta = block.querySelector('.md-frontmatter-textarea');
        ta.addEventListener('input', () => {
          ta.rows = Math.max(2, ta.value.split('\n').length);
          this.scheduleHistorySnapshot();
          this.emitChange();
        });
      });

      // Task checkboxes
      this.root.querySelectorAll('.md-task-checkbox-wrap input[type="checkbox"]').forEach((cb) => {
        if (cb.dataset.bound) return;
        cb.dataset.bound = '1';
        cb.addEventListener('change', () => {
          const li = cb.closest('li.md-task-item');
          if (li) li.classList.toggle('is-checked', cb.checked);
          this.pushHistoryNow();
          this.emitChange();
        });
      });

      // Make table cells editable
      this.root.querySelectorAll('.md-table th, .md-table td').forEach((cell) => {
        cell.setAttribute('contenteditable', 'true');
      });
    }

    refreshTocBlocks(headings) {
      const list = headings || this.collectHeadingsFromDom();
      this.root.querySelectorAll('.md-toc-list').forEach((container) => {
        if (!list.length) {
          container.innerHTML = '<div style="color:var(--text-faint);font-size:12px;">暂无标题</div>';
          return;
        }
        container.innerHTML = list.map((h) =>
          `<a class="md-toc-link" data-target-id="${global.MarkdownEngine.escapeHtml(h.id)}" style="padding-left:${(h.level - 1) * 14}px">${global.MarkdownEngine.escapeHtml(h.text)}</a>`
        ).join('');
      });
    }

    collectHeadingsFromDom() {
      const headings = [];
      this.root.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((el, idx) => {
        const level = Number(el.tagName[1]);
        const text = el.textContent.trim();
        if (!el.id) el.id = 'heading-' + idx;
        headings.push({ level, text, id: el.id });
      });
      return headings;
    }

    // =========================================================================
    // Typora Live Input Rules (Block & Inline!)
    // =========================================================================
    handleEditorInput(e) {
      if (this.isApplying) return;
      if (e.target && e.target !== this.root && !e.target.isContentEditable) {
        return;
      }

      this.ensureNonEmptyRoot();
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const block = this.getCurrentEditableBlock(sel.anchorNode);
        if (block) {
          if (this.tryBlockInputTrigger(block)) {
            this.pushHistoryNow();
            this.syncOutlineAndToc();
            this.emitChange();
            return;
          }
          if (this.tryInlineInputTrigger(sel)) {
            this.pushHistoryNow();
          }
        }
      }

      this.scheduleHistorySnapshot();
      this.syncOutlineAndToc();
      this.emitChange();
    }

    tryBlockInputTrigger(block) {
      if (!block) return false;
      const tag = block.tagName.toLowerCase();

      // Task list trigger inside li: "[ ] " or "[x] "
      if (tag === 'li' && !block.classList.contains('md-task-item')) {
        const txt = block.textContent;
        const tm = txt.match(/^\[([ xX])\]\s(.*)$/);
        if (tm) {
          const checked = tm[1].toLowerCase() === 'x';
          const rest = tm[2];
          const ul = block.closest('ul');
          if (ul) ul.classList.add('md-task-list');
          block.className = 'md-task-item' + (checked ? ' is-checked' : '');
          block.setAttribute('data-task', 'true');
          block.innerHTML = `<span class="md-task-checkbox-wrap" contenteditable="false"><input type="checkbox"${checked ? ' checked' : ''} /></span><span class="md-task-text">${global.MarkdownEngine.escapeHtml(rest) || '<br />'}</span>`;
          this.hydrateInteractiveBlocks();
          const textSpan = block.querySelector('.md-task-text');
          this.placeCaretAtEnd(textSpan);
          return true;
        }
      }

      // Callout trigger inside blockquote > p
      if (tag === 'p' && block.parentElement && block.parentElement.tagName.toLowerCase() === 'blockquote') {
        const bq = block.parentElement;
        if (!bq.classList.contains('md-callout')) {
          const cm = block.textContent.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
          if (cm) {
            const type = cm[1].toUpperCase();
            const labels = {
              NOTE: '提示 Note', TIP: '技巧 Tip', IMPORTANT: '重要 Important',
              WARNING: '警告 Warning', CAUTION: '注意 Caution'
            };
            bq.classList.add('md-callout');
            bq.setAttribute('data-callout', type);
            const titleEl = document.createElement('div');
            titleEl.className = 'md-callout-title';
            titleEl.setAttribute('contenteditable', 'false');
            titleEl.textContent = labels[type];
            bq.insertBefore(titleEl, bq.firstChild);
            block.innerHTML = cm[2] ? global.MarkdownEngine.escapeHtml(cm[2]) : '<br />';
            this.placeCaretAtEnd(block);
            return true;
          }
        }
      }

      if (tag !== 'p') return false;
      const text = block.textContent.replace(/\u00A0/g, ' ');

      // Heading: "# " .. "###### "
      const hm = text.match(/^(#{1,6})\s(.*)$/);
      if (hm) {
        const level = hm[1].length;
        const h = document.createElement(`h${level}`);
        h.className = 'md-block';
        h.innerHTML = hm[2] ? global.MarkdownEngine.parseInlineToHtml(hm[2], { currentFilePath: this.currentFilePath }) : '<br />';
        block.replaceWith(h);
        this.placeCaretAtEnd(h);
        return true;
      }

      // Blockquote: "> "
      const qm = text.match(/^>\s(.*)$/);
      if (qm) {
        const bq = document.createElement('blockquote');
        bq.className = 'md-block';
        const p = document.createElement('p');
        p.innerHTML = qm[1] ? global.MarkdownEngine.parseInlineToHtml(qm[1], { currentFilePath: this.currentFilePath }) : '<br />';
        bq.appendChild(p);
        block.replaceWith(bq);
        this.placeCaretAtEnd(p);
        return true;
      }

      // Task list directly: "- [ ] " or "- [x] "
      const tlm = text.match(/^[-*+]\s\[([ xX])\]\s(.*)$/);
      if (tlm) {
        const checked = tlm[1].toLowerCase() === 'x';
        const ul = document.createElement('ul');
        ul.className = 'md-block md-task-list';
        ul.innerHTML = `<li class="md-task-item${checked ? ' is-checked' : ''}" data-task="true"><span class="md-task-checkbox-wrap" contenteditable="false"><input type="checkbox"${checked ? ' checked' : ''} /></span><span class="md-task-text">${global.MarkdownEngine.escapeHtml(tlm[2]) || '<br />'}</span></li>`;
        block.replaceWith(ul);
        this.hydrateInteractiveBlocks();
        this.placeCaretAtEnd(ul.querySelector('.md-task-text'));
        return true;
      }

      // Unordered list: "- ", "* ", "+ "
      const ulm = text.match(/^[-*+]\s(.*)$/);
      if (ulm) {
        const ul = document.createElement('ul');
        ul.className = 'md-block';
        const li = document.createElement('li');
        li.innerHTML = ulm[1] ? global.MarkdownEngine.parseInlineToHtml(ulm[1], { currentFilePath: this.currentFilePath }) : '<br />';
        ul.appendChild(li);
        block.replaceWith(ul);
        this.placeCaretAtEnd(li);
        return true;
      }

      // Ordered list: "1. "
      const olm = text.match(/^(\d+)\.\s(.*)$/);
      if (olm) {
        const ol = document.createElement('ol');
        ol.className = 'md-block';
        if (olm[1] !== '1') ol.setAttribute('start', olm[1]);
        const li = document.createElement('li');
        li.innerHTML = olm[2] ? global.MarkdownEngine.parseInlineToHtml(olm[2], { currentFilePath: this.currentFilePath }) : '<br />';
        ol.appendChild(li);
        block.replaceWith(ol);
        this.placeCaretAtEnd(li);
        return true;
      }

      return false;
    }

    tryInlineInputTrigger(sel) {
      const range = sel.getRangeAt(0);
      if (!range.collapsed) return false;
      const node = range.startContainer;
      if (node.nodeType !== 3) return false;
      // Don't convert inline markdown inside <code>
      if (node.parentElement && node.parentElement.closest('code')) return false;

      const offset = range.startOffset;
      const before = node.nodeValue.slice(0, offset);
      const after = node.nodeValue.slice(offset);

      const patterns = [
        { re: /\*\*([^*\n]+)\*\*$/, make: (m) => { const el = document.createElement('strong'); el.textContent = m[1]; return el; } },
        { re: /__([^_\n]+)__$/, make: (m) => { const el = document.createElement('strong'); el.textContent = m[1]; return el; } },
        { re: /(?:^|[^*])\*([^\s*][^*\n]*?)\*$/, groupOffset: true, make: (m) => { const el = document.createElement('em'); el.textContent = m[1]; return el; } },
        { re: /~~([^~\n]+)~~$/, make: (m) => { const el = document.createElement('del'); el.textContent = m[1]; return el; } },
        { re: /==([^=\n]+)==$/, make: (m) => { const el = document.createElement('mark'); el.textContent = m[1]; return el; } },
        { re: /`([^`\n]+)`$/, make: (m) => { const el = document.createElement('code'); el.textContent = m[1]; return el; } },
        { re: /\^([^\s^\n][^\n^]*)\^$/, make: (m) => { const el = document.createElement('sup'); el.textContent = m[1]; return el; } },
        { re: /\$([^\n$]+)\$$/, make: (m) => {
          const span = document.createElement('span');
          span.className = 'md-inline-math';
          span.setAttribute('contenteditable', 'false');
          span.setAttribute('data-latex', m[1].trim());
          span.title = '点击编辑行内公式';
          span.innerHTML = global.MathRenderer.renderInline(m[1].trim());
          return span;
        }},
        { re: /!\[([^\]]*)\]\(([^)\s]+)\)$/, make: (m) => {
          const tmp = document.createElement('span');
          tmp.innerHTML = global.MarkdownEngine.renderImageSpan(m[1], m[2], '', { currentFilePath: this.currentFilePath });
          return tmp.firstElementChild;
        }},
        { re: /(?:\[([^\]]+)\]\(([^)\s]+)\))$/, make: (m) => {
          // Ensure not preceded by '!'
          const a = document.createElement('a');
          a.href = m[2];
          a.setAttribute('data-href', m[2]);
          a.textContent = m[1];
          return a;
        }},
        { re: /:([a-z0-9_+-]+):$/i, make: (m) => {
          const em = global.MarkdownEngine.EMOJI_MAP[m[1].toLowerCase()];
          return em ? document.createTextNode(em) : null;
        }}
      ];

      for (const pat of patterns) {
        const m = before.match(pat.re);
        if (!m) continue;
        // Skip link pattern if preceded by '!'
        if (pat.re.source.includes('\\[([^\\]]+)\\]') && before[m.index - 1] === '!') continue;

        let matchStart = m.index;
        if (pat.groupOffset && m[0][0] !== '*') {
          matchStart += 1;
        }
        const el = pat.make(m);
        if (!el) continue;

        const prefixText = before.slice(0, matchStart);
        const parent = node.parentNode;
        const frag = document.createDocumentFragment();
        if (prefixText) frag.appendChild(document.createTextNode(prefixText));
        frag.appendChild(el);
        const afterNode = document.createTextNode(after ? after : '\u200B');
        frag.appendChild(afterNode);

        parent.replaceChild(frag, node);
        const newRange = document.createRange();
        newRange.setStart(afterNode, after ? 0 : 1);
        newRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(newRange);
        return true;
      }
      return false;
    }

    handleEditorKeydown(e) {
      if (e.target && e.target !== this.root && !e.target.isContentEditable) {
        return;
      }

      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;

      // Table navigation with Tab / Shift+Tab
      const cell = sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement)?.closest('td, th') : null;
      if (cell) {
        if (e.key === 'Tab') {
          e.preventDefault();
          const table = cell.closest('table');
          const cells = Array.from(table.querySelectorAll('th, td'));
          const idx = cells.indexOf(cell);
          if (e.shiftKey) {
            if (idx > 0) this.focusTableCell(cells[idx - 1]);
          } else if (idx < cells.length - 1) {
            this.focusTableCell(cells[idx + 1]);
          } else {
            this.activeTableCell = cell;
            this.execTableAction('row-below');
            const updatedCells = Array.from(table.querySelectorAll('th, td'));
            if (updatedCells[idx + 1]) this.focusTableCell(updatedCells[idx + 1]);
          }
          return;
        }
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          this.activeTableCell = cell;
          this.execTableAction('row-below');
          return;
        }
      }

      const block = this.getCurrentEditableBlock(sel.anchorNode);

      // Tab / Shift+Tab in lists
      if (e.key === 'Tab' && block && block.tagName.toLowerCase() === 'li') {
        e.preventDefault();
        if (e.shiftKey) {
          this.outdentListItem(block);
        } else {
          this.indentListItem(block);
        }
        this.pushHistoryNow();
        this.emitChange();
        return;
      }

      if (e.key === 'Enter' && !e.shiftKey) {
        if (block) {
          const tag = block.tagName.toLowerCase();
          const trimmed = block.textContent.replace(/\u200B/g, '').trim();

          // Enter triggers on paragraph: ```lang, $$, ---, [TOC], | a | b |
          if (tag === 'p') {
            if (/^(\*{3,}|-{3,}|_{3,})$/.test(trimmed)) {
              e.preventDefault();
              const hr = document.createElement('hr');
              hr.className = 'md-block';
              hr.setAttribute('contenteditable', 'false');
              const p = document.createElement('p');
              p.className = 'md-block';
              p.innerHTML = '<br />';
              block.replaceWith(hr, p);
              this.placeCaretAtStart(p);
              this.pushHistoryNow();
              this.emitChange();
              return;
            }
            const fenceMatch = trimmed.match(/^(?:```|~~~)(.*)$/);
            if (fenceMatch) {
              e.preventDefault();
              const lang = fenceMatch[1].trim();
              const tmp = document.createElement('div');
              tmp.innerHTML = global.MarkdownEngine.renderCodeBlockHtml(lang, '', { showLineNumbers: this.showLineNumbers });
              const codeBlock = tmp.firstElementChild;
              block.replaceWith(codeBlock);
              this.hydrateInteractiveBlocks();
              const ta = codeBlock.querySelector('.md-code-textarea, .md-mermaid-editor');
              if (ta) {
                if (ta.style.display === 'none') {
                  codeBlock.querySelector('.md-mermaid-toggle')?.click();
                }
                ta.focus();
              }
              this.pushHistoryNow();
              this.emitChange();
              return;
            }
            if (trimmed === '$$') {
              e.preventDefault();
              const tmp = document.createElement('div');
              tmp.innerHTML = global.MarkdownEngine.renderMathBlockHtml('');
              const mathBlock = tmp.firstElementChild;
              block.replaceWith(mathBlock);
              this.hydrateInteractiveBlocks();
              mathBlock.querySelector('.md-math-preview')?.click();
              this.pushHistoryNow();
              this.emitChange();
              return;
            }
            if (/^\[toc\]$/i.test(trimmed)) {
              e.preventDefault();
              const toc = document.createElement('div');
              toc.className = 'md-block md-toc';
              toc.setAttribute('contenteditable', 'false');
              toc.innerHTML = '<div class="md-toc-title">目录 (TOC)</div><div class="md-toc-list"></div>';
              const p = document.createElement('p');
              p.className = 'md-block';
              p.innerHTML = '<br />';
              block.replaceWith(toc, p);
              this.refreshTocBlocks();
              this.placeCaretAtStart(p);
              this.pushHistoryNow();
              this.emitChange();
              return;
            }
            if (/^\|.+\|$/.test(trimmed)) {
              const cells = trimmed.slice(1, -1).split('|').map((c) => c.trim());
              if (cells.length >= 1) {
                e.preventDefault();
                this.replaceBlockWithTable(block, cells);
                return;
              }
            }
          }

          // Enter in Heading -> create <p> after heading when at end
          if (/^h[1-6]$/.test(tag) && this.isCaretAtEnd(block, sel)) {
            e.preventDefault();
            const p = document.createElement('p');
            p.className = 'md-block';
            p.innerHTML = '<br />';
            block.after(p);
            this.placeCaretAtStart(p);
            this.pushHistoryNow();
            this.emitChange();
            return;
          }

          // Enter in empty List Item -> outdent or exit list
          if (tag === 'li') {
            const textOnly = block.classList.contains('md-task-item')
              ? (block.querySelector('.md-task-text')?.textContent.replace(/\u200B/g, '').trim() || '')
              : trimmed;
            if (textOnly === '') {
              e.preventDefault();
              this.exitEmptyListItem(block);
              this.pushHistoryNow();
              this.emitChange();
              return;
            }
            // Task item Enter -> create new unchecked task item!
            if (block.classList.contains('md-task-item')) {
              e.preventDefault();
              const newLi = document.createElement('li');
              newLi.className = 'md-task-item';
              newLi.setAttribute('data-task', 'true');
              newLi.innerHTML = '<span class="md-task-checkbox-wrap" contenteditable="false"><input type="checkbox" /></span><span class="md-task-text"><br /></span>';
              block.after(newLi);
              this.hydrateInteractiveBlocks();
              this.placeCaretAtStart(newLi.querySelector('.md-task-text'));
              this.pushHistoryNow();
              this.emitChange();
              return;
            }
          }

          // Enter in empty paragraph inside blockquote -> exit blockquote
          if (tag === 'p' && trimmed === '' && block.parentElement?.tagName.toLowerCase() === 'blockquote') {
            const bq = block.parentElement;
            if (!block.nextElementSibling) {
              e.preventDefault();
              block.remove();
              const p = document.createElement('p');
              p.className = 'md-block';
              p.innerHTML = '<br />';
              bq.after(p);
              if (bq.children.length === 0) bq.remove();
              this.placeCaretAtStart(p);
              this.pushHistoryNow();
              this.emitChange();
              return;
            }
          }
        }
      }

      // Backspace at start of heading / blockquote -> unwrap to paragraph
      if (e.key === 'Backspace' && block) {
        const tag = block.tagName.toLowerCase();
        if (this.isCaretAtStart(block, sel)) {
          if (/^h[1-6]$/.test(tag)) {
            e.preventDefault();
            const p = document.createElement('p');
            p.className = 'md-block';
            p.innerHTML = block.innerHTML || '<br />';
            block.replaceWith(p);
            this.placeCaretAtStart(p);
            this.syncOutlineAndToc();
            this.pushHistoryNow();
            this.emitChange();
            return;
          }
          if (tag === 'p' && block.parentElement?.tagName.toLowerCase() === 'blockquote' && !block.previousElementSibling) {
            e.preventDefault();
            const bq = block.parentElement;
            const p = document.createElement('p');
            p.className = 'md-block';
            p.innerHTML = block.innerHTML || '<br />';
            bq.before(p);
            block.remove();
            if (!bq.querySelector('p, blockquote, ul, ol')) bq.remove();
            this.placeCaretAtStart(p);
            this.pushHistoryNow();
            this.emitChange();
            return;
          }
        }
      }
    }

    handleEditorClick(e) {
      // TOC link click -> scroll to heading
      const tocLink = e.target.closest('.md-toc-link');
      if (tocLink) {
        e.preventDefault();
        const target = document.getElementById(tocLink.dataset.targetId);
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }

      // Link click
      const link = e.target.closest('a');
      if (link && this.root.contains(link)) {
        e.preventDefault();
        const href = link.getAttribute('data-href') || link.getAttribute('href') || '';
        if (e.ctrlKey || e.metaKey) {
          if (href.startsWith('#')) {
            const target = document.getElementById(href.slice(1));
            if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          } else {
            this.onOpenExternal(href);
          }
          return;
        }
        this.showLinkPopover(link);
        return;
      }

      // Image click
      const imgWrap = e.target.closest('.md-image-wrap');
      if (imgWrap) {
        e.preventDefault();
        this.showImagePopover(imgWrap);
        return;
      }

      // Inline Math click
      const inlineMath = e.target.closest('.md-inline-math');
      if (inlineMath) {
        e.preventDefault();
        this.showInlineMathPopover(inlineMath);
        return;
      }

      // Table cell click
      const cell = e.target.closest('.md-table td, .md-table th');
      if (cell) {
        this.showTableToolbar(cell);
      }
    }

    showTableToolbar(cell) {
      this.activeTableCell = cell;
      const table = cell.closest('table');
      if (!table) return;
      const rect = table.getBoundingClientRect();
      this.tableToolbar.style.left = Math.max(12, rect.left) + 'px';
      this.tableToolbar.style.top = Math.max(40, rect.top - 38) + 'px';
      this.tableToolbar.classList.add('visible');
    }

    showLinkPopover(link) {
      this.hideAllPopovers();
      this.activeLinkEl = link;
      document.getElementById('link-text-input').value = link.textContent;
      document.getElementById('link-url-input').value = link.getAttribute('data-href') || link.getAttribute('href') || '';
      const rect = link.getBoundingClientRect();
      this.linkPopover.style.left = Math.min(window.innerWidth - 330, Math.max(12, rect.left)) + 'px';
      this.linkPopover.style.top = Math.min(window.innerHeight - 170, rect.bottom + 6) + 'px';
      this.linkPopover.classList.add('visible');
      document.getElementById('link-url-input').focus();
    }

    showImagePopover(imgWrap) {
      this.hideAllPopovers();
      this.activeImageEl = imgWrap;
      document.getElementById('img-alt-input').value = imgWrap.getAttribute('data-alt') || '';
      document.getElementById('img-src-input').value = imgWrap.getAttribute('data-raw-src') || '';
      const rect = imgWrap.getBoundingClientRect();
      this.imagePopover.style.left = Math.min(window.innerWidth - 340, Math.max(12, rect.left)) + 'px';
      this.imagePopover.style.top = Math.min(window.innerHeight - 210, Math.max(44, rect.top + 8)) + 'px';
      this.imagePopover.classList.add('visible');
    }

    showInlineMathPopover(span) {
      this.hideAllPopovers();
      this.activeInlineMathEl = span;
      const input = document.getElementById('inline-math-input');
      input.value = span.getAttribute('data-latex') || '';
      const rect = span.getBoundingClientRect();
      this.mathPopover.style.left = Math.min(window.innerWidth - 330, Math.max(12, rect.left)) + 'px';
      this.mathPopover.style.top = Math.min(window.innerHeight - 130, rect.bottom + 6) + 'px';
      this.mathPopover.classList.add('visible');
      input.focus();
    }

    execTableAction(action) {
      const cell = this.activeTableCell;
      if (!cell) return;
      const tr = cell.closest('tr');
      const table = cell.closest('table');
      if (!tr || !table) return;
      const colIdx = Array.from(tr.children).indexOf(cell);
      const colCount = table.querySelector('thead tr')?.children.length || tr.children.length;

      if (action === 'row-above' || action === 'row-below') {
        const newTr = document.createElement('tr');
        for (let c = 0; c < colCount; c++) {
          const td = document.createElement('td');
          td.setAttribute('contenteditable', 'true');
          const th = table.querySelectorAll('thead th')[c];
          const align = th?.getAttribute('data-align');
          if (align) td.style.textAlign = align;
          td.innerHTML = '<br />';
          newTr.appendChild(td);
        }
        const tbody = table.querySelector('tbody');
        if (tr.parentElement.tagName.toLowerCase() === 'thead') {
          tbody.prepend(newTr);
        } else if (action === 'row-above') {
          tr.before(newTr);
        } else {
          tr.after(newTr);
        }
        this.focusTableCell(newTr.children[colIdx] || newTr.children[0]);
      } else if (action === 'row-del') {
        if (tr.parentElement.tagName.toLowerCase() === 'tbody') {
          tr.remove();
        }
      } else if (action === 'col-left' || action === 'col-right') {
        const insertAfter = action === 'col-right';
        table.querySelectorAll('tr').forEach((row) => {
          const isHead = row.parentElement.tagName.toLowerCase() === 'thead';
          const newCell = document.createElement(isHead ? 'th' : 'td');
          newCell.setAttribute('contenteditable', 'true');
          newCell.innerHTML = isHead ? '列' : '<br />';
          const ref = row.children[colIdx];
          if (ref) {
            insertAfter ? ref.after(newCell) : ref.before(newCell);
          } else {
            row.appendChild(newCell);
          }
        });
      } else if (action === 'col-del') {
        if (colCount <= 1) return;
        table.querySelectorAll('tr').forEach((row) => {
          if (row.children[colIdx]) row.children[colIdx].remove();
        });
      } else if (action === 'align-left' || action === 'align-center' || action === 'align-right') {
        const align = action.replace('align-', '');
        table.querySelectorAll('tr').forEach((row) => {
          const target = row.children[colIdx];
          if (target) {
            target.style.textAlign = align;
            if (target.tagName.toLowerCase() === 'th') {
              target.setAttribute('data-align', align);
            }
          }
        });
      } else if (action === 'table-del') {
        const wrap = table.closest('.md-table-wrap') || table;
        const p = document.createElement('p');
        p.className = 'md-block';
        p.innerHTML = '<br />';
        wrap.replaceWith(p);
        this.hideAllPopovers();
        this.placeCaretAtStart(p);
      }

      this.pushHistoryNow();
      this.emitChange();
    }

    focusTableCell(cell) {
      if (!cell) return;
      cell.focus();
      this.placeCaretAtEnd(cell);
      this.showTableToolbar(cell);
    }

    replaceBlockWithTable(block, headers) {
      const ths = headers.map((h) => `<th contenteditable="true" data-align="">${global.MarkdownEngine.escapeHtml(h) || '<br />'}</th>`).join('');
      const tds = headers.map(() => '<td contenteditable="true"><br /></td>').join('');
      const wrap = document.createElement('div');
      wrap.className = 'md-block md-table-wrap';
      wrap.innerHTML = `<table class="md-table"><thead><tr>${ths}</tr></thead><tbody><tr>${tds}</tr></tbody></table>`;
      block.replaceWith(wrap);
      const firstTd = wrap.querySelector('tbody td');
      this.focusTableCell(firstTd);
      this.pushHistoryNow();
      this.emitChange();
    }

    insertTable(rows, cols) {
      const ths = Array.from({ length: cols }, (_, i) => `<th contenteditable="true" data-align="">列 ${i + 1}</th>`).join('');
      const tds = Array.from({ length: cols }, () => '<td contenteditable="true"><br /></td>').join('');
      const bodyRows = Array.from({ length: Math.max(1, rows - 1) }, () => `<tr>${tds}</tr>`).join('');
      const wrap = document.createElement('div');
      wrap.className = 'md-block md-table-wrap';
      wrap.innerHTML = `<table class="md-table"><thead><tr>${ths}</tr></thead><tbody>${bodyRows}</tbody></table>`;
      this.insertBlockAtSelection(wrap);
      const firstTh = wrap.querySelector('th');
      this.focusTableCell(firstTh);
      this.pushHistoryNow();
      this.emitChange();
    }

    // =========================================================================
    // Formatting & Paragraph Commands (Menu + Shortcuts)
    // =========================================================================
    applyInlineFormat(type) {
      if (this.sourceMode) {
        const markers = {
          bold: ['**', '**'], italic: ['*', '*'], underline: ['<u>', '</u>'],
          strike: ['~~', '~~'], code: ['`', '`'], highlight: ['==', '=='],
          sup: ['^', '^'], sub: ['~', '~']
        };
        const pair = markers[type];
        if (pair) this.wrapSourceSelection(pair[0], pair[1]);
        return;
      }

      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (!this.root.contains(range.commonAncestorContainer)) return;

      const tagMap = {
        bold: 'strong', italic: 'em', underline: 'u', strike: 'del',
        code: 'code', highlight: 'mark', sup: 'sup', sub: 'sub'
      };
      const targetTag = tagMap[type];
      if (!targetTag) return;

      const existing = this.findAncestorTag(range.commonAncestorContainer, targetTag);
      if (existing && this.root.contains(existing)) {
        // Toggle off: unwrap
        const parent = existing.parentNode;
        while (existing.firstChild) parent.insertBefore(existing.firstChild, existing);
        parent.removeChild(existing);
        this.pushHistoryNow();
        this.emitChange();
        return;
      }

      const el = document.createElement(targetTag);
      if (range.collapsed) {
        el.textContent = '文本';
        range.insertNode(el);
        const r = document.createRange();
        r.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(r);
      } else {
        const frag = range.extractContents();
        el.appendChild(frag);
        range.insertNode(el);
        const r = document.createRange();
        r.setStartAfter(el);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      }
      this.pushHistoryNow();
      this.emitChange();
    }

    wrapSourceSelection(prefix, suffix) {
      const ta = this.sourceTextarea;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const selected = ta.value.slice(start, end) || '文本';
      ta.value = ta.value.slice(0, start) + prefix + selected + suffix + ta.value.slice(end);
      ta.selectionStart = start + prefix.length;
      ta.selectionEnd = start + prefix.length + selected.length;
      ta.focus();
      this.updateSourceGutter();
      this.pushHistoryNow();
      this.emitChange();
    }

    clearInlineFormat() {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      if (!this.root.contains(range.commonAncestorContainer)) return;
      const text = range.toString();
      if (text) {
        range.deleteContents();
        range.insertNode(document.createTextNode(text));
        this.pushHistoryNow();
        this.emitChange();
      }
    }

    insertLink() {
      if (this.sourceMode) {
        this.wrapSourceSelection('[', '](https://)');
        return;
      }
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      const selectedText = range.toString() || '链接文本';
      const a = document.createElement('a');
      a.href = 'https://';
      a.setAttribute('data-href', 'https://');
      a.textContent = selectedText;
      range.deleteContents();
      range.insertNode(a);
      this.showLinkPopover(a);
      this.pushHistoryNow();
      this.emitChange();
    }

    saveSelection() {
      if (this.sourceMode) {
        this.savedSourceSelection = {
          start: this.sourceTextarea.selectionStart,
          end: this.sourceTextarea.selectionEnd
        };
        return;
      }
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && this.root.contains(sel.anchorNode)) {
        this.savedRange = sel.getRangeAt(0).cloneRange();
      }
    }

    restoreSelection() {
      if (this.sourceMode) {
        this.sourceTextarea.focus();
        if (this.savedSourceSelection) {
          this.sourceTextarea.setSelectionRange(this.savedSourceSelection.start, this.savedSourceSelection.end);
        }
        return;
      }
      this.root.focus();
      if (this.savedRange && this.root.contains(this.savedRange.startContainer)) {
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(this.savedRange);
      }
    }

    insertImage(src, alt = '', title = '') {
      if (!src) return;
      if (this.sourceMode) {
        this.restoreSelection();
        const ta = this.sourceTextarea;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const md = title ? `![${alt}](${src} "${title}")` : `![${alt}](${src})`;
        ta.value = ta.value.slice(0, start) + md + ta.value.slice(end);
        ta.selectionStart = ta.selectionEnd = start + md.length;
        ta.focus();
        this.updateSourceGutter();
        this.pushHistoryNow();
        this.emitChange();
        this.savedSourceSelection = null;
        return;
      }
      this.restoreSelection();
      const tmp = document.createElement('span');
      tmp.innerHTML = global.MarkdownEngine.renderImageSpan(alt, src, title, { currentFilePath: this.currentFilePath });
      const imgWrap = tmp.firstElementChild;
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0 && this.root.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(imgWrap);
        const space = document.createTextNode('\u200B');
        imgWrap.after(space);
        const r = document.createRange();
        r.setStartAfter(space);
        r.collapse(true);
        sel.removeAllRanges();
        sel.addRange(r);
      } else {
        const p = document.createElement('p');
        p.className = 'md-block';
        p.appendChild(imgWrap);
        this.root.appendChild(p);
      }
      this.savedRange = null;
      this.pushHistoryNow();
      this.emitChange();
    }

    insertInlineMath() {
      if (this.sourceMode) {
        this.wrapSourceSelection('$', '$');
        return;
      }
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const range = sel.getRangeAt(0);
      const latex = range.toString().trim() || 'E = mc^2';
      const tmp = document.createElement('span');
      tmp.innerHTML = global.MarkdownEngine.renderInlineMathSpan(latex);
      const span = tmp.firstElementChild;
      range.deleteContents();
      range.insertNode(span);
      this.showInlineMathPopover(span);
      this.pushHistoryNow();
      this.emitChange();
    }

    setParagraphBlock(type, level = 1) {
      if (this.sourceMode) return;
      const sel = window.getSelection();
      const block = sel && sel.rangeCount > 0 ? this.getTopLevelBlock(sel.anchorNode) : this.root.lastElementChild;

      if (type === 'heading') {
        const h = document.createElement(`h${level}`);
        h.className = 'md-block';
        if (block && /^(p|h[1-6])$/i.test(block.tagName)) {
          h.innerHTML = block.innerHTML || '<br />';
          block.replaceWith(h);
        } else {
          h.innerHTML = '<br />';
          this.insertBlockAtSelection(h);
        }
        this.placeCaretAtEnd(h);
      } else if (type === 'paragraph') {
        const p = document.createElement('p');
        p.className = 'md-block';
        if (block && /^h[1-6]$/i.test(block.tagName)) {
          p.innerHTML = block.innerHTML || '<br />';
          block.replaceWith(p);
        } else {
          p.innerHTML = '<br />';
          this.insertBlockAtSelection(p);
        }
        this.placeCaretAtEnd(p);
      } else if (type === 'quote') {
        const bq = document.createElement('blockquote');
        bq.className = 'md-block';
        const p = document.createElement('p');
        p.innerHTML = (block && block.tagName.toLowerCase() === 'p') ? (block.innerHTML || '<br />') : '<br />';
        bq.appendChild(p);
        if (block && block.tagName.toLowerCase() === 'p') block.replaceWith(bq);
        else this.insertBlockAtSelection(bq);
        this.placeCaretAtEnd(p);
      } else if (type === 'ul' || type === 'ol' || type === 'task') {
        const list = document.createElement(type === 'ol' ? 'ol' : 'ul');
        list.className = type === 'task' ? 'md-block md-task-list' : 'md-block';
        if (type === 'task') {
          list.innerHTML = '<li class="md-task-item" data-task="true"><span class="md-task-checkbox-wrap" contenteditable="false"><input type="checkbox" /></span><span class="md-task-text"><br /></span></li>';
        } else {
          list.innerHTML = '<li><br /></li>';
        }
        if (block && block.tagName.toLowerCase() === 'p' && block.textContent.trim() === '') {
          block.replaceWith(list);
        } else {
          this.insertBlockAtSelection(list);
        }
        this.hydrateInteractiveBlocks();
        this.placeCaretAtStart(list.querySelector('.md-task-text, li'));
      } else if (type === 'code') {
        const tmp = document.createElement('div');
        tmp.innerHTML = global.MarkdownEngine.renderCodeBlockHtml('javascript', '', { showLineNumbers: this.showLineNumbers });
        const cb = tmp.firstElementChild;
        this.insertBlockAtSelection(cb);
        this.hydrateInteractiveBlocks();
        cb.querySelector('.md-code-textarea')?.focus();
      } else if (type === 'math') {
        const tmp = document.createElement('div');
        tmp.innerHTML = global.MarkdownEngine.renderMathBlockHtml('f(x) = \\int_{-\\infty}^{\\infty} \\hat f(\\xi)\\,e^{2 \\pi i \\xi x} \\,d\\xi');
        const mb = tmp.firstElementChild;
        this.insertBlockAtSelection(mb);
        this.hydrateInteractiveBlocks();
        mb.querySelector('.md-math-preview')?.click();
      } else if (type === 'mermaid') {
        const sample = 'flowchart TD\n  A[开始] --> B{条件判断}\n  B -->|是| C[执行任务]\n  B -->|否| D[结束]';
        const tmp = document.createElement('div');
        tmp.innerHTML = global.MarkdownEngine.renderCodeBlockHtml('mermaid', sample);
        const mm = tmp.firstElementChild;
        this.insertBlockAtSelection(mm);
        this.hydrateInteractiveBlocks();
      } else if (type === 'hr') {
        const hr = document.createElement('hr');
        hr.className = 'md-block';
        hr.setAttribute('contenteditable', 'false');
        const p = document.createElement('p');
        p.className = 'md-block';
        p.innerHTML = '<br />';
        this.insertBlockAtSelection(hr);
        hr.after(p);
        this.placeCaretAtStart(p);
      } else if (type === 'toc') {
        const toc = document.createElement('div');
        toc.className = 'md-block md-toc';
        toc.setAttribute('contenteditable', 'false');
        toc.innerHTML = '<div class="md-toc-title">目录 (TOC)</div><div class="md-toc-list"></div>';
        this.insertBlockAtSelection(toc);
      } else if (type === 'frontmatter') {
        if (!this.root.querySelector('.md-frontmatter')) {
          const fm = document.createElement('div');
          fm.className = 'md-block md-frontmatter';
          fm.setAttribute('contenteditable', 'false');
          fm.innerHTML = '<div class="md-frontmatter-header"><span>YAML Front Matter</span></div><textarea class="md-frontmatter-textarea" spellcheck="false" rows="3">title: 未命名文档\ndate: ' + new Date().toISOString().slice(0, 10) + '\ntags: []</textarea>';
          this.root.prepend(fm);
          this.hydrateInteractiveBlocks();
          fm.querySelector('textarea')?.focus();
        }
      }

      this.syncOutlineAndToc();
      this.pushHistoryNow();
      this.emitChange();
    }

    adjustHeadingLevel(delta) {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const block = this.getTopLevelBlock(sel.anchorNode);
      if (!block) return;
      const m = block.tagName.toLowerCase().match(/^h([1-6])$/);
      if (m) {
        const next = Math.min(6, Math.max(1, Number(m[1]) + delta));
        this.setParagraphBlock('heading', next);
      } else if (delta > 0 && block.tagName.toLowerCase() === 'p') {
        this.setParagraphBlock('heading', 1);
      }
    }

    // =========================================================================
    // Paste & Copy
    // =========================================================================
    async handleSourcePaste(e) {
      const cd = e.clipboardData;
      if (!cd) return;
      const items = Array.from(cd.items || []);
      const imgItem = items.find((it) => it.type.startsWith('image/'));
      if (imgItem) {
        e.preventDefault();
        this.saveSelection();
        const file = imgItem.getAsFile();
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = reader.result;
          const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
          const savedPath = this.onRequestImageSave ? await this.onRequestImageSave(dataUrl, ext) : dataUrl;
          this.insertImage(savedPath || dataUrl, 'image');
        };
        reader.readAsDataURL(file);
        return;
      }
      const plain = cd.getData('text/plain');
      if (!plain && this.onRequestClipboardImage) {
        e.preventDefault();
        this.saveSelection();
        const clip = await this.onRequestClipboardImage(true);
        if (clip && clip.found && clip.path) {
          this.insertImage(clip.path, clip.alt || 'image');
        }
      }
    }

    async handlePaste(e) {
      if (e.target && e.target !== this.root && !e.target.isContentEditable) return;
      const cd = e.clipboardData;
      if (!cd) return;

      // Check pasted image (bitmap or file)
      const items = Array.from(cd.items || []);
      const imgItem = items.find((it) => it.type.startsWith('image/'));
      if (imgItem) {
        e.preventDefault();
        this.saveSelection();
        const file = imgItem.getAsFile();
        if (!file) return;
        const reader = new FileReader();
        reader.onload = async () => {
          const dataUrl = reader.result;
          const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
          if (this.onRequestImageSave) {
            const savedPath = await this.onRequestImageSave(dataUrl, ext);
            this.insertImage(savedPath || dataUrl, 'image');
          } else {
            this.insertImage(dataUrl, 'image');
          }
        };
        reader.readAsDataURL(file);
        return;
      }

      const plain = cd.getData('text/plain');
      if (!plain) {
        if (this.onRequestClipboardImage) {
          e.preventDefault();
          this.saveSelection();
          const clip = await this.onRequestClipboardImage(true);
          if (clip && clip.found && clip.path) {
            this.insertImage(clip.path, clip.alt || 'image');
          }
        }
        return;
      }

      // Detect Markdown syntax or multi-line paste
      const looksLikeMd = /\n/.test(plain) || /^(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```|\$\$|\|.+\|)/m.test(plain) || /\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\)|`[^`]+`/.test(plain);
      if (looksLikeMd) {
        e.preventDefault();
        if (/^(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```|\$\$|\|.+\|)/m.test(plain) || /\n\s*\n/.test(plain)) {
          const { html } = global.MarkdownEngine.parseToHtml(plain, {
            currentFilePath: this.currentFilePath,
            showLineNumbers: this.showLineNumbers
          });
          const tmp = document.createElement('div');
          tmp.innerHTML = html;
          const nodes = Array.from(tmp.children);
          nodes.forEach((n) => this.insertBlockAtSelection(n));
          this.hydrateInteractiveBlocks();
        } else {
          const inlineHtml = global.MarkdownEngine.parseInlineToHtml(plain, { currentFilePath: this.currentFilePath });
          document.execCommand('insertHTML', false, inlineHtml);
        }
        this.syncOutlineAndToc();
        this.pushHistoryNow();
        this.emitChange();
      }
    }

    handleCopy(e) {
      if (e.target && e.target !== this.root && !e.target.isContentEditable) return;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      const range = sel.getRangeAt(0);
      const tmp = document.createElement('div');
      tmp.appendChild(range.cloneContents());
      const md = global.MarkdownEngine.serializeFromDom(tmp);
      if (md && e.clipboardData) {
        e.preventDefault();
        e.clipboardData.setData('text/plain', md);
        e.clipboardData.setData('text/html', tmp.innerHTML);
      }
    }

    copyAsMarkdown() {
      const sel = window.getSelection();
      let md = '';
      if (sel && !sel.isCollapsed && !this.sourceMode) {
        const tmp = document.createElement('div');
        tmp.appendChild(sel.getRangeAt(0).cloneContents());
        md = global.MarkdownEngine.serializeFromDom(tmp);
      } else {
        md = this.getMarkdown();
      }
      navigator.clipboard?.writeText(md);
    }

    copyAsHtml() {
      const html = this.root.innerHTML;
      navigator.clipboard?.writeText(html);
    }

    // =========================================================================
    // Undo / Redo
    // =========================================================================
    scheduleHistorySnapshot() {
      clearTimeout(this.snapshotTimer);
      this.snapshotTimer = setTimeout(() => this.pushHistoryNow(), 350);
    }

    pushHistoryNow() {
      clearTimeout(this.snapshotTimer);
      const md = this.getMarkdown();
      if (this.undoStack.length === 0 || this.undoStack[this.undoStack.length - 1] !== md) {
        this.undoStack.push(md);
        if (this.undoStack.length > 120) this.undoStack.shift();
        this.redoStack = [];
      }
    }

    undo() {
      if (this.undoStack.length <= 1) return;
      const current = this.undoStack.pop();
      this.redoStack.push(current);
      const prev = this.undoStack[this.undoStack.length - 1];
      this.setMarkdown(prev, { resetHistory: false });
    }

    redo() {
      if (this.redoStack.length === 0) return;
      const next = this.redoStack.pop();
      this.undoStack.push(next);
      this.setMarkdown(next, { resetHistory: false });
    }

    // =========================================================================
    // Helpers
    // =========================================================================
    ensureNonEmptyRoot() {
      if (this.root.children.length === 0) {
        const p = document.createElement('p');
        p.className = 'md-block';
        p.innerHTML = '<br />';
        this.root.appendChild(p);
        this.placeCaretAtStart(p);
      }
    }

    getTopLevelBlock(node) {
      let cur = node && node.nodeType === 3 ? node.parentElement : node;
      while (cur && cur.parentElement !== this.root) {
        cur = cur.parentElement;
      }
      return cur && cur.parentElement === this.root ? cur : null;
    }

    getCurrentEditableBlock(node) {
      let cur = node && node.nodeType === 3 ? node.parentElement : node;
      while (cur && cur !== this.root) {
        const tag = cur.tagName.toLowerCase();
        if (['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th'].includes(tag)) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }

    findAncestorTag(node, tagName) {
      let cur = node && node.nodeType === 3 ? node.parentElement : node;
      while (cur && cur !== this.root) {
        if (cur.tagName && cur.tagName.toLowerCase() === tagName.toLowerCase()) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    insertBlockAtSelection(newBlock) {
      const sel = window.getSelection();
      const current = sel && sel.rangeCount > 0 ? this.getTopLevelBlock(sel.anchorNode) : null;
      if (current && current.parentElement === this.root) {
        if (current.tagName.toLowerCase() === 'p' && current.textContent.trim() === '' && !current.querySelector('img')) {
          current.replaceWith(newBlock);
        } else {
          current.after(newBlock);
        }
      } else {
        this.root.appendChild(newBlock);
      }
    }

    insertParagraphAfterBlock(block) {
      const p = document.createElement('p');
      p.className = 'md-block';
      p.innerHTML = '<br />';
      block.after(p);
      this.root.focus();
      this.placeCaretAtStart(p);
      this.pushHistoryNow();
      this.emitChange();
    }

    indentListItem(li) {
      const prev = li.previousElementSibling;
      if (!prev) return;
      const parentList = li.parentElement;
      let subList = prev.querySelector(':scope > ul, :scope > ol');
      if (!subList) {
        subList = document.createElement(parentList.tagName.toLowerCase());
        if (parentList.classList.contains('md-task-list')) subList.classList.add('md-task-list');
        prev.appendChild(subList);
      }
      subList.appendChild(li);
      this.placeCaretAtEnd(li.querySelector('.md-task-text') || li);
    }

    outdentListItem(li) {
      const list = li.parentElement;
      const parentLi = list.parentElement;
      if (!parentLi || parentLi.tagName.toLowerCase() !== 'li') return;
      parentLi.after(li);
      if (list.children.length === 0) list.remove();
      this.placeCaretAtEnd(li.querySelector('.md-task-text') || li);
    }

    exitEmptyListItem(li) {
      const list = li.parentElement;
      const parentLi = list.parentElement;
      if (parentLi && parentLi.tagName.toLowerCase() === 'li') {
        this.outdentListItem(li);
        return;
      }
      const p = document.createElement('p');
      p.className = 'md-block';
      p.innerHTML = '<br />';
      const afterItems = [];
      let next = li.nextElementSibling;
      while (next) {
        afterItems.push(next);
        next = next.nextElementSibling;
      }
      li.remove();
      if (afterItems.length > 0) {
        const newList = document.createElement(list.tagName.toLowerCase());
        newList.className = list.className;
        afterItems.forEach((it) => newList.appendChild(it));
        list.after(p, newList);
      } else {
        list.after(p);
      }
      if (list.children.length === 0) list.remove();
      this.placeCaretAtStart(p);
    }

    isCaretAtStart(block, sel) {
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
      const r = sel.getRangeAt(0).cloneRange();
      r.selectNodeContents(block);
      r.setEnd(sel.getRangeAt(0).startContainer, sel.getRangeAt(0).startOffset);
      return r.toString().replace(/\u200B/g, '') === '';
    }

    isCaretAtEnd(block, sel) {
      if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
      const r = sel.getRangeAt(0).cloneRange();
      r.selectNodeContents(block);
      r.setStart(sel.getRangeAt(0).endContainer, sel.getRangeAt(0).endOffset);
      return r.toString().replace(/\u200B/g, '') === '';
    }

    placeCaretAtStart(el) {
      if (!el) return;
      const sel = window.getSelection();
      const range = document.createRange();
      range.setStart(el, 0);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
    }

    placeCaretAtEnd(el) {
      if (!el) return;
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      sel.removeAllRanges();
      sel.addRange(range);
    }

    updateCaretState() {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return;
      const topBlock = this.getTopLevelBlock(sel.anchorNode);

      // Focus mode highlight
      this.root.querySelectorAll('.is-focused').forEach((el) => el.classList.remove('is-focused'));
      if (topBlock) {
        topBlock.classList.add('is-focused');
        this.onActiveBlockChange(topBlock);
      }

      // Typewriter mode center scrolling
      if (this.typewriterMode && topBlock) {
        const range = sel.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        if (rect && rect.height > 0) {
          const scrollerRect = this.scroller.getBoundingClientRect();
          const targetY = scrollerRect.top + scrollerRect.height * 0.45;
          const delta = rect.top - targetY;
          if (Math.abs(delta) > 18) {
            this.scroller.scrollTop += delta;
          }
        }
      }
    }

    syncOutlineAndToc() {
      const headings = this.collectHeadingsFromDom();
      this.refreshTocBlocks(headings);
      this.onOutlineChange(headings);
    }

    emitChange() {
      const md = this.getMarkdown();
      this.onChange(md);
    }
  }

  global.TyporaEditor = TyporaEditor;
})(typeof window !== 'undefined' ? window : globalThis);
