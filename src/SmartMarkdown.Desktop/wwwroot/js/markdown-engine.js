(function (global) {
  'use strict';

  const EMOJI_MAP = {
    smile: '😄', grin: '😁', joy: '😂', rofl: '🤣', wink: '😉', blush: '😊',
    heart: '❤️', fire: '🔥', rocket: '🚀', star: '⭐', sparkles: '✨', tada: '🎉',
    thumbsup: '👍', '+1': '👍', thumbsdown: '👎', '-1': '👎', clap: '👏', pray: '🙏',
    check: '✅', white_check_mark: '✅', x: '❌', warning: '⚠️', bulb: '💡',
    memo: '📝', book: '📖', bookmark: '🔖', link: '🔗', lock: '🔒', key: '🔑',
    bug: '🐛', wrench: '🔧', hammer: '🔨', gear: '⚙️', zap: '⚡', coffee: '☕',
    thinking: '🤔', eyes: '👀', wave: '👋', ok_hand: '👌', muscle: '💪',
    hourglass: '⏳', calendar: '📅', folder: '📁', file: '📄', pin: '📌', bell: '🔔',
    info: 'ℹ️', question: '❓', exclamation: '❗', 100: '💯', crown: '👑'
  };

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(str) {
    return escapeHtml(str).replace(/'/g, '&#39;');
  }

  function slugify(text) {
    return String(text)
      .trim()
      .toLowerCase()
      .replace(/[^\w\u4e00-\u9fa5\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-') || 'section';
  }

  function resolveImageUrl(rawSrc, currentFilePath, forExport) {
    if (!rawSrc) return '';
    const trimmed = rawSrc.trim();
    if (
      forExport ||
      trimmed.startsWith('http://') ||
      trimmed.startsWith('https://') ||
      trimmed.startsWith('data:') ||
      trimmed.startsWith('blob:')
    ) {
      return trimmed;
    }
    if (typeof window !== 'undefined' && window.chrome && window.chrome.webview) {
      const docParam = currentFilePath ? '&doc=' + encodeURIComponent(currentFilePath) : '';
      return 'https://localfs/?path=' + encodeURIComponent(trimmed) + docParam;
    }
    return trimmed;
  }

  function renderInlineMathSpan(latex) {
    let rendered = escapeHtml(latex);
    if (global.MathRenderer && typeof global.MathRenderer.renderInline === 'function') {
      try {
        rendered = global.MathRenderer.renderInline(latex);
      } catch (_) {
        rendered = escapeHtml(latex);
      }
    }
    return `<span class="md-inline-math" contenteditable="false" data-latex="${escapeAttr(latex)}" title="点击编辑行内公式">${rendered}</span>`;
  }

  function renderImageSpan(alt, src, title, options) {
    const cleanSrc = src.trim();
    const resolved = resolveImageUrl(cleanSrc, options.currentFilePath, options.forExport);
    const titleAttr = title ? ` title="${escapeAttr(title)}" data-title="${escapeAttr(title)}"` : '';
    return `<span class="md-image-wrap" contenteditable="false" data-raw-src="${escapeAttr(cleanSrc)}" data-alt="${escapeAttr(alt)}"${titleAttr}><img src="${escapeAttr(resolved)}" alt="${escapeAttr(alt)}"${title ? ` title="${escapeAttr(title)}"` : ''} draggable="false" /><span class="md-image-caption">${alt ? escapeHtml(alt) : ''}</span></span>`;
  }

  function parseInlineToHtml(text, options = {}) {
    if (!text) return '';
    const tokens = [];
    const stash = (html) => {
      const idx = tokens.length;
      tokens.push(html);
      return `\u0000T${idx}\u0000`;
    };

    let s = String(text);

    // 1. Escaped characters
    s = s.replace(/\\([\\`*_{}[\]()#+\-.!~^=|$<>])/g, (_, ch) => stash(escapeHtml(ch)));

    // 2. Inline code spans (preserve verbatim)
    s = s.replace(/``([^`]+)``|`([^`\n]+)`/g, (_, dbl, single) => {
      const code = dbl !== undefined ? dbl : single;
      return stash(`<code>${escapeHtml(code)}</code>`);
    });

    // 3. Inline LaTeX math $...$
    s = s.replace(/\$([^\n$]+?)\$/g, (full, latex, offset, whole) => {
      if (!latex.trim()) return full;
      // Avoid matching currency like "$10 and $20"
      if (/^\d/.test(latex) && /\s/.test(latex)) return full;
      return stash(renderInlineMathSpan(latex.trim()));
    });

    // 4. Images ![alt](src "title")
    s = s.replace(/!\[([^\]]*)\]\((?:<([^>\n]+)>|([^)\n]+?))(?:\s+"([^"]*)")?\)/g, (_, alt, angleSrc, plainSrc, title) => {
      const src = (angleSrc || plainSrc || '').trim();
      return stash(renderImageSpan(alt, src, title || '', options));
    });

    // 5. Links [text](url "title")
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+"([^"]*)")?\)/g, (_, label, url, title) => {
      const renderedLabel = parseInlineToHtml(label, options);
      const tAttr = title ? ` title="${escapeAttr(title)}"` : '';
      return stash(`<a href="${escapeAttr(url)}"${tAttr} data-href="${escapeAttr(url)}">${renderedLabel}</a>`);
    });

    // 6. Autolinks <https://...>
    s = s.replace(/<(https?:\/\/[^\s>]+)>/g, (_, url) => {
      return stash(`<a href="${escapeAttr(url)}" data-href="${escapeAttr(url)}">${escapeHtml(url)}</a>`);
    });

    // 7. Footnote references [^id]
    s = s.replace(/\[\^([A-Za-z0-9_-]+)\]/g, (_, id) => {
      return stash(`<sup class="md-footnote-ref" contenteditable="false" data-fn="${escapeAttr(id)}"><a href="#fn-${escapeAttr(id)}">[${escapeHtml(id)}]</a></sup>`);
    });

    // 8. Safe inline HTML tags (<u>, <kbd>, <mark>, <sup>, <sub>, <br>)
    s = s.replace(/<(u|kbd|mark|sup|sub)>([\s\S]*?)<\/\1>/gi, (_, tag, inner) => {
      const t = tag.toLowerCase();
      return stash(`<${t}>${parseInlineToHtml(inner, options)}</${t}>`);
    });
    s = s.replace(/<br\s*\/?>/gi, () => stash('<br />'));

    // 9. Escape remaining raw HTML
    s = escapeHtml(s);

    // 10. Formatting rules
    s = s.replace(/\*\*\*([^\n*]+?)\*\*\*|___([^\n_]+?)___/g, (_, a, b) => `<strong><em>${a || b}</em></strong>`);
    s = s.replace(/\*\*([^\n*]+?)\*\*|__([^\n_]+?)__/g, (_, a, b) => `<strong>${a || b}</strong>`);
    s = s.replace(/(^|[^*])\*([^\s*](?:[^\n*]*[^\s*])?)\*(?!\*)/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^\w])_([^\s_](?:[^\n_]*[^\s_])?)_(?![\w_])/g, '$1<em>$2</em>');
    s = s.replace(/~~([^\n~]+?)~~/g, '<del>$1</del>');
    s = s.replace(/==([^\n=]+?)==/g, '<mark>$1</mark>');
    s = s.replace(/\^([^\s^\n][^\n^]*?)\^/g, '<sup>$1</sup>');
    s = s.replace(/~([^\s~\n][^\n~]*?)~/g, '<sub>$1</sub>');

    // 11. Emoji shortcodes
    s = s.replace(/:([a-z0-9_+-]+):/gi, (m, code) => {
      const emoji = EMOJI_MAP[code.toLowerCase()];
      return emoji || m;
    });

    // 12. Restore tokens
    s = s.replace(/\u0000T(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
    return s;
  }

  function renderCodeBlockHtml(lang, code, options = {}) {
    const cleanLang = (lang || '').trim();
    if (cleanLang.toLowerCase() === 'mermaid') {
      let svgHtml = '';
      if (global.MermaidRenderer && typeof global.MermaidRenderer.render === 'function') {
        svgHtml = global.MermaidRenderer.render(code);
      } else {
        svgHtml = `<pre>${escapeHtml(code)}</pre>`;
      }
      return `<div class="md-block md-mermaid-block" contenteditable="false" data-lang="mermaid" data-code="${escapeAttr(code)}">
        <div class="md-mermaid-toolbar">
          <span class="md-block-badge">Mermaid 图表</span>
          <button type="button" class="md-mini-btn md-mermaid-toggle">编辑源码</button>
        </div>
        <div class="md-mermaid-preview">${svgHtml}</div>
        <textarea class="md-mermaid-editor" spellcheck="false" style="display:none">${escapeHtml(code)}</textarea>
      </div>`;
    }

    let highlighted = escapeHtml(code);
    if (global.SyntaxHighlighter && typeof global.SyntaxHighlighter.highlight === 'function') {
      highlighted = global.SyntaxHighlighter.highlight(code, cleanLang);
    }

    const lines = code.split('\n');
    const lineNums = lines.map((_, i) => `<span>${i + 1}</span>`).join('');
    const showLines = options.showLineNumbers !== false;

    return `<div class="md-block md-code-block${showLines ? ' show-line-numbers' : ''}" contenteditable="false" data-lang="${escapeAttr(cleanLang)}">
      <div class="md-code-header">
        <span class="md-code-dot-group"><i></i><i></i><i></i></span>
        <div class="md-code-actions">
          <button type="button" class="md-mini-btn md-code-copy" title="复制代码">复制</button>
        </div>
      </div>
      <div class="md-code-body">
        <div class="md-code-gutter" aria-hidden="true">${lineNums}</div>
        <div class="md-code-stage">
          <pre class="md-code-highlight" aria-hidden="true"><code>${highlighted}\n</code></pre>
          <textarea class="md-code-textarea" spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" rows="${Math.max(1, lines.length)}">${escapeHtml(code)}</textarea>
        </div>
      </div>
      <div class="md-code-footer">
        <input type="text" class="md-code-lang-input" value="${escapeAttr(cleanLang)}" placeholder="语言 (如 js, python, sql...)" />
      </div>
    </div>`;
  }

  function renderMathBlockHtml(latex) {
    let rendered = escapeHtml(latex);
    if (global.MathRenderer && typeof global.MathRenderer.renderDisplay === 'function') {
      try {
        rendered = global.MathRenderer.renderDisplay(latex);
      } catch (_) {
        rendered = `<pre>${escapeHtml(latex)}</pre>`;
      }
    }
    return `<div class="md-block md-math-block" contenteditable="false" data-latex="${escapeAttr(latex)}">
      <div class="md-math-editor-wrap" style="display:none">
        <div class="md-math-editor-bar">
          <span>$$ 公式块 (LaTeX)</span>
          <button type="button" class="md-mini-btn md-math-done">完成</button>
        </div>
        <textarea class="md-math-textarea" spellcheck="false" rows="3">${escapeHtml(latex)}</textarea>
      </div>
      <div class="md-math-preview" title="点击编辑数学公式">${rendered}</div>
    </div>`;
  }

  function splitTableRow(line) {
    let s = line.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|')) s = s.slice(0, -1);
    const cells = [];
    let cur = '';
    let escaped = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (escaped) {
        cur += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        cur += ch;
        escaped = true;
        continue;
      }
      if (ch === '|') {
        cells.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cells.push(cur.trim());
    return cells;
  }

  function isTableSeparator(line) {
    const trimmed = line.trim();
    if (!trimmed.includes('-')) return false;
    const cells = splitTableRow(trimmed);
    return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
  }

  function parseAlignments(sepLine) {
    return splitTableRow(sepLine).map((cell) => {
      const c = cell.trim();
      const left = c.startsWith(':');
      const right = c.endsWith(':');
      if (left && right) return 'center';
      if (right) return 'right';
      if (left) return 'left';
      return '';
    });
  }

  function parseBlocks(markdown, options = {}) {
    const raw = String(markdown || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const lines = raw.split('\n');
    const blocks = [];
    let i = 0;

    // 1. YAML Front Matter
    if (lines.length >= 3 && lines[0].trim() === '---') {
      let endIdx = -1;
      for (let j = 1; j < lines.length; j++) {
        if (lines[j].trim() === '---' || lines[j].trim() === '...') {
          endIdx = j;
          break;
        }
      }
      if (endIdx > 0) {
        const yaml = lines.slice(1, endIdx).join('\n');
        blocks.push({ type: 'frontmatter', yaml });
        i = endIdx + 1;
      }
    }

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (trimmed === '') {
        i++;
        continue;
      }

      // 2. Fenced Code Block ``` or ~~~
      const fenceMatch = line.match(/^(\s*)(`{3,}|~{3,})(.*)$/);
      if (fenceMatch) {
        const fence = fenceMatch[2];
        const fenceChar = fence[0];
        const fenceLen = fence.length;
        const lang = fenceMatch[3].trim();
        const codeLines = [];
        i++;
        while (i < lines.length) {
          const closeMatch = lines[i].match(new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`));
          if (closeMatch) {
            i++;
            break;
          }
          codeLines.push(lines[i]);
          i++;
        }
        blocks.push({ type: 'code', lang, code: codeLines.join('\n') });
        continue;
      }

      // 3. Display Math Block $$ ... $$
      if (trimmed.startsWith('$$')) {
        if (trimmed.length > 2 && trimmed.endsWith('$$') && trimmed.length > 4) {
          blocks.push({ type: 'math', latex: trimmed.slice(2, -2).trim() });
          i++;
          continue;
        }
        const mathLines = [];
        const firstRest = trimmed.slice(2).trim();
        if (firstRest) mathLines.push(firstRest);
        i++;
        while (i < lines.length) {
          const cur = lines[i].trim();
          if (cur.endsWith('$$')) {
            const before = cur.slice(0, -2).trim();
            if (before) mathLines.push(before);
            i++;
            break;
          }
          mathLines.push(lines[i]);
          i++;
        }
        blocks.push({ type: 'math', latex: mathLines.join('\n') });
        continue;
      }

      // 4. [TOC]
      if (/^\[toc\]$/i.test(trimmed)) {
        blocks.push({ type: 'toc' });
        i++;
        continue;
      }

      // 5. Horizontal Rule
      if (/^(\*{3,}|-{3,}|_{3,})\s*$/.test(trimmed)) {
        blocks.push({ type: 'hr' });
        i++;
        continue;
      }

      // 6. ATX Heading # ...
      const headingMatch = line.match(/^(#{1,6})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2].replace(/\s+#+\s*$/, '').trim();
        blocks.push({ type: 'heading', level, text });
        i++;
        continue;
      }

      // 7. Footnote Definition [^id]: text
      const fnMatch = line.match(/^\[\^([A-Za-z0-9_-]+)\]:\s*(.*)$/);
      if (fnMatch) {
        const id = fnMatch[1];
        const parts = [fnMatch[2]];
        i++;
        while (i < lines.length && (/^\s{2,}/.test(lines[i]) || lines[i].trim() === '')) {
          if (lines[i].trim() === '') {
            if (i + 1 < lines.length && /^\s{2,}/.test(lines[i + 1])) {
              parts.push('');
              i++;
              continue;
            }
            break;
          }
          parts.push(lines[i].trim());
          i++;
        }
        blocks.push({ type: 'footnote', id, text: parts.join('\n').trim() });
        continue;
      }

      // 8. GFM Table
      if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const headers = splitTableRow(line);
        const alignments = parseAlignments(lines[i + 1]);
        const rows = [];
        i += 2;
        while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        blocks.push({ type: 'table', headers, alignments, rows });
        continue;
      }

      // 9. Blockquote / Callout
      if (/^\s*>/.test(line)) {
        const quoteLines = [];
        while (i < lines.length && (/^\s*>/.test(lines[i]) || (lines[i].trim() !== '' && quoteLines.length > 0 && !/^(#{1,6}\s|[-*+]\s|\d+\.\s|```|~~~|\$\$)/.test(lines[i].trim())))) {
          if (/^\s*>/.test(lines[i])) {
            quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
          } else {
            quoteLines.push(lines[i]);
          }
          i++;
        }
        let callout = '';
        if (quoteLines.length > 0) {
          const calloutMatch = quoteLines[0].match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
          if (calloutMatch) {
            callout = calloutMatch[1].toUpperCase();
            if (calloutMatch[2]) {
              quoteLines[0] = calloutMatch[2];
            } else {
              quoteLines.shift();
            }
          }
        }
        blocks.push({ type: 'blockquote', callout, inner: parseBlocks(quoteLines.join('\n'), options) });
        continue;
      }

      // 10. Lists (Unordered, Ordered, Task List)
      const listStart = matchListItem(line);
      if (listStart) {
        const listResult = parseList(lines, i, options);
        blocks.push(listResult.node);
        i = listResult.nextIndex;
        continue;
      }

      // 11. Paragraph (collect contiguous lines until blank or block starter)
      const paraLines = [line];
      i++;
      while (i < lines.length) {
        const next = lines[i];
        const nt = next.trim();
        if (
          nt === '' ||
          /^(#{1,6}\s|```|~~~|\$\$|>|\*{3,}\s*$|-{3,}\s*$|__\s*$|\[toc\]$)/i.test(nt) ||
          matchListItem(next) ||
          (next.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
        ) {
          break;
        }
        paraLines.push(next);
        i++;
      }
      // Setext Heading check (=== or ---)
      if (paraLines.length === 2 && /^=+\s*$/.test(paraLines[1].trim())) {
        blocks.push({ type: 'heading', level: 1, text: paraLines[0].trim() });
      } else if (paraLines.length === 2 && /^-+\s*$/.test(paraLines[1].trim())) {
        blocks.push({ type: 'heading', level: 2, text: paraLines[0].trim() });
      } else {
        blocks.push({ type: 'paragraph', text: paraLines.join('\n') });
      }
    }

    return blocks;
  }

  function matchListItem(line) {
    const m = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (!m) return null;
    const indent = m[1].replace(/\t/g, '    ').length;
    const marker = m[2];
    const ordered = /\d/.test(marker);
    let text = m[3];
    let isTask = false;
    let checked = false;
    const taskMatch = text.match(/^\[([ xX])\]\s*(.*)$/);
    if (taskMatch) {
      isTask = true;
      checked = taskMatch[1].toLowerCase() === 'x';
      text = taskMatch[2];
    }
    return { indent, ordered, marker, isTask, checked, text };
  }

  function parseList(lines, startIndex, options) {
    const first = matchListItem(lines[startIndex]);
    const baseIndent = first.indent;
    const ordered = first.ordered;
    const items = [];
    let i = startIndex;

    while (i < lines.length) {
      if (lines[i].trim() === '') {
        if (i + 1 < lines.length) {
          const nextItem = matchListItem(lines[i + 1]);
          if (nextItem && nextItem.indent >= baseIndent) {
            i++;
            continue;
          }
        }
        break;
      }

      const item = matchListItem(lines[i]);
      if (!item || item.indent < baseIndent || (item.indent === baseIndent && item.ordered !== ordered)) {
        break;
      }

      if (item.indent > baseIndent) {
        if (items.length > 0) {
          const sub = parseList(lines, i, options);
          items[items.length - 1].children.push(sub.node);
          i = sub.nextIndex;
          continue;
        }
      }

      const currentItem = {
        isTask: item.isTask,
        checked: item.checked,
        textLines: [item.text],
        children: []
      };
      items.push(currentItem);
      i++;

      // Continuation lines
      while (i < lines.length) {
        const nextLine = lines[i];
        if (nextLine.trim() === '') break;
        const nextItem = matchListItem(nextLine);
        if (nextItem) {
          if (nextItem.indent > baseIndent) {
            const sub = parseList(lines, i, options);
            currentItem.children.push(sub.node);
            i = sub.nextIndex;
            continue;
          }
          break;
        }
        if (/^\s{2,}/.test(nextLine)) {
          currentItem.textLines.push(nextLine.trim());
          i++;
        } else {
          break;
        }
      }
    }

    const startNum = ordered ? parseInt(first.marker, 10) || 1 : 1;
    const hasTasks = items.some((it) => it.isTask);
    return {
      node: { type: 'list', ordered, startNum, hasTasks, items },
      nextIndex: i
    };
  }

  function renderBlocksToHtml(blocks, options = {}, headingCollector = null) {
    const htmlParts = [];
    const counts = {};

    const collectHeading = (level, text) => {
      const base = slugify(text.replace(/[*_`~]/g, ''));
      counts[base] = (counts[base] || 0) + 1;
      const id = counts[base] === 1 ? base : `${base}-${counts[base]}`;
      if (headingCollector) headingCollector.push({ level, text, id });
      return id;
    };

    for (const block of blocks) {
      switch (block.type) {
        case 'frontmatter': {
          htmlParts.push(`<div class="md-block md-frontmatter" contenteditable="false" data-yaml="${escapeAttr(block.yaml)}">
            <div class="md-frontmatter-header"><span>YAML Front Matter</span></div>
            <textarea class="md-frontmatter-textarea" spellcheck="false" rows="${Math.max(2, block.yaml.split('\n').length)}">${escapeHtml(block.yaml)}</textarea>
          </div>`);
          break;
        }
        case 'heading': {
          const id = collectHeading(block.level, block.text);
          const inner = parseInlineToHtml(block.text, options);
          htmlParts.push(`<h${block.level} class="md-block" id="${escapeAttr(id)}">${inner || '<br />'}</h${block.level}>`);
          break;
        }
        case 'paragraph': {
          const inner = parseInlineToHtml(block.text, options).replace(/\n/g, '<br />');
          htmlParts.push(`<p class="md-block">${inner || '<br />'}</p>`);
          break;
        }
        case 'hr': {
          htmlParts.push('<hr class="md-block" contenteditable="false" />');
          break;
        }
        case 'toc': {
          htmlParts.push('<div class="md-block md-toc" contenteditable="false"><div class="md-toc-title">目录 (TOC)</div><div class="md-toc-list"></div></div>');
          break;
        }
        case 'code': {
          htmlParts.push(renderCodeBlockHtml(block.lang, block.code, options));
          break;
        }
        case 'math': {
          htmlParts.push(renderMathBlockHtml(block.latex));
          break;
        }
        case 'blockquote': {
          const innerHtml = renderBlocksToHtml(block.inner, options);
          if (block.callout) {
            const labels = {
              NOTE: '提示 Note', TIP: '技巧 Tip', IMPORTANT: '重要 Important',
              WARNING: '警告 Warning', CAUTION: '注意 Caution'
            };
            htmlParts.push(`<blockquote class="md-block md-callout" data-callout="${escapeAttr(block.callout)}">
              <div class="md-callout-title" contenteditable="false">${labels[block.callout] || block.callout}</div>
              ${innerHtml || '<p><br /></p>'}
            </blockquote>`);
          } else {
            htmlParts.push(`<blockquote class="md-block">${innerHtml || '<p><br /></p>'}</blockquote>`);
          }
          break;
        }
        case 'list': {
          htmlParts.push(renderListHtml(block, options));
          break;
        }
        case 'table': {
          const colCount = Math.max(block.headers.length, ...block.rows.map((r) => r.length), 1);
          const ths = Array.from({ length: colCount }, (_, idx) => {
            const align = block.alignments[idx] || '';
            const style = align ? ` style="text-align:${align}" data-align="${align}"` : ' data-align=""';
            return `<th${style}>${parseInlineToHtml(block.headers[idx] || '', options) || '<br />'}</th>`;
          }).join('');
          const trs = block.rows.map((row) => {
            const tds = Array.from({ length: colCount }, (_, idx) => {
              const align = block.alignments[idx] || '';
              const style = align ? ` style="text-align:${align}" data-align="${align}"` : '';
              return `<td${style}>${parseInlineToHtml(row[idx] || '', options) || '<br />'}</td>`;
            }).join('');
            return `<tr>${tds}</tr>`;
          }).join('');
          htmlParts.push(`<div class="md-block md-table-wrap"><table class="md-table"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`);
          break;
        }
        case 'footnote': {
          htmlParts.push(`<div class="md-block md-footnote-def" id="fn-${escapeAttr(block.id)}" data-fn="${escapeAttr(block.id)}">
            <span class="md-footnote-label" contenteditable="false">[^${escapeHtml(block.id)}]:</span>
            <span class="md-footnote-text">${parseInlineToHtml(block.text, options) || '<br />'}</span>
          </div>`);
          break;
        }
      }
    }

    return htmlParts.join('\n');
  }

  function renderListHtml(listNode, options) {
    const tag = listNode.ordered ? 'ol' : 'ul';
    const startAttr = listNode.ordered && listNode.startNum !== 1 ? ` start="${listNode.startNum}"` : '';
    const cls = listNode.hasTasks ? ' class="md-block md-task-list"' : ' class="md-block"';
    const itemsHtml = listNode.items.map((item) => {
      const textHtml = parseInlineToHtml(item.textLines.join(' '), options);
      const subHtml = item.children.map((c) => renderListHtml(c, options)).join('');
      if (item.isTask) {
        const checkedAttr = item.checked ? ' checked' : '';
        return `<li class="md-task-item${item.checked ? ' is-checked' : ''}" data-task="true"><span class="md-task-checkbox-wrap" contenteditable="false"><input type="checkbox"${checkedAttr} /></span><span class="md-task-text">${textHtml || '<br />'}</span>${subHtml}</li>`;
      }
      return `<li>${textHtml || '<br />'}${subHtml}</li>`;
    }).join('');
    return `<${tag}${cls}${startAttr}>${itemsHtml}</${tag}>`;
  }

  function parseToHtml(markdown, options = {}) {
    const blocks = parseBlocks(markdown, options);
    const headings = [];
    let html = renderBlocksToHtml(blocks, options, headings);
    if (!html.trim()) {
      html = '<p class="md-block"><br /></p>';
    }
    return { html, headings };
  }

  function extractHeadings(markdown) {
    const blocks = parseBlocks(markdown);
    const headings = [];
    const counts = {};
    for (const block of blocks) {
      if (block.type === 'heading') {
        const plain = block.text.replace(/[*_`~[\]]/g, '');
        const base = slugify(plain);
        counts[base] = (counts[base] || 0) + 1;
        const id = counts[base] === 1 ? base : `${base}-${counts[base]}`;
        headings.push({ level: block.level, text: plain, id });
      }
    }
    return headings;
  }

  // =========================================================================
  // DOM -> Markdown Serializer (Lossless round-trip!)
  // =========================================================================

  function serializeInline(node) {
    if (!node) return '';
    if (node.nodeType === 3) {
      return node.nodeValue.replace(/\u200B/g, '');
    }
    if (node.nodeType !== 1) return '';

    const tag = node.tagName.toLowerCase();
    if (tag === 'br') {
      // Ignore trailing <br> inside empty blocks
      if (!node.nextSibling && (!node.previousSibling || (node.previousSibling.nodeType === 3 && !node.previousSibling.nodeValue))) {
        return '';
      }
      return '\n';
    }
    if (node.classList.contains('md-inline-math')) {
      return `$${node.getAttribute('data-latex') || ''}$`;
    }
    if (node.classList.contains('md-image-wrap')) {
      const src = node.getAttribute('data-raw-src') || '';
      const alt = node.getAttribute('data-alt') || '';
      const title = node.getAttribute('data-title') || '';
      return title ? `![${alt}](${src} "${title}")` : `![${alt}](${src})`;
    }
    if (tag === 'img') {
      const src = node.getAttribute('data-raw-src') || node.getAttribute('src') || '';
      const alt = node.getAttribute('alt') || '';
      return `![${alt}](${src})`;
    }
    if (node.classList.contains('md-footnote-ref')) {
      return `[^${node.getAttribute('data-fn') || '1'}]`;
    }

    let inner = '';
    for (const child of node.childNodes) {
      inner += serializeInline(child);
    }

    switch (tag) {
      case 'strong':
      case 'b':
        return inner ? `**${inner}**` : '';
      case 'em':
      case 'i':
        return inner ? `*${inner}*` : '';
      case 'del':
      case 's':
      case 'strike':
        return inner ? `~~${inner}~~` : '';
      case 'u':
        return inner ? `<u>${inner}</u>` : '';
      case 'mark':
        return inner ? `==${inner}==` : '';
      case 'sup':
        return inner ? `^${inner}^` : '';
      case 'sub':
        return inner ? `~${inner}~` : '';
      case 'kbd':
        return inner ? `<kbd>${inner}</kbd>` : '';
      case 'code':
        return inner.includes('`') ? `\`\`${inner}\`\`` : `\`${inner}\``;
      case 'a': {
        const href = node.getAttribute('data-href') || node.getAttribute('href') || '';
        const title = node.getAttribute('title');
        return title ? `[${inner}](${href} "${title}")` : `[${inner}](${href})`;
      }
      default:
        return inner;
    }
  }

  function serializeBlock(el, indentPrefix = '') {
    if (!el || el.nodeType !== 1) return '';
    const tag = el.tagName.toLowerCase();

    if (el.classList.contains('md-frontmatter')) {
      const ta = el.querySelector('.md-frontmatter-textarea');
      const yaml = ta ? ta.value : (el.getAttribute('data-yaml') || '');
      return `---\n${yaml.replace(/\n$/, '')}\n---`;
    }

    if (el.classList.contains('md-code-block')) {
      const langInput = el.querySelector('.md-code-lang-input');
      const ta = el.querySelector('.md-code-textarea');
      const lang = langInput ? langInput.value.trim() : (el.getAttribute('data-lang') || '');
      const code = ta ? ta.value : '';
      const fence = code.includes('```') ? '~~~~' : '```';
      return `${fence}${lang}\n${code}\n${fence}`;
    }

    if (el.classList.contains('md-mermaid-block')) {
      const ta = el.querySelector('.md-mermaid-editor');
      const code = ta ? ta.value : (el.getAttribute('data-code') || '');
      return `\`\`\`mermaid\n${code}\n\`\`\``;
    }

    if (el.classList.contains('md-math-block')) {
      const ta = el.querySelector('.md-math-textarea');
      const latex = ta ? ta.value : (el.getAttribute('data-latex') || '');
      return `$$\n${latex}\n$$`;
    }

    if (el.classList.contains('md-toc')) {
      return '[TOC]';
    }

    if (tag === 'hr') {
      return '---';
    }

    if (/^h[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      const text = serializeInlineChildren(el).trim();
      return `${'#'.repeat(level)} ${text}`;
    }

    if (tag === 'blockquote') {
      const callout = el.getAttribute('data-callout');
      const lines = [];
      if (callout) {
        lines.push(`> [!${callout}]`);
      }
      const children = Array.from(el.children).filter((c) => !c.classList.contains('md-callout-title'));
      if (children.length === 0) {
        const txt = serializeInlineChildren(el).trim();
        lines.push(`> ${txt}`);
      } else {
        children.forEach((child, idx) => {
          const serialized = serializeBlock(child);
          serialized.split('\n').forEach((l) => lines.push(l ? `> ${l}` : '>'));
          if (idx < children.length - 1) lines.push('>');
        });
      }
      return lines.join('\n');
    }

    if (tag === 'ul' || tag === 'ol') {
      const isOrdered = tag === 'ol';
      let num = parseInt(el.getAttribute('start') || '1', 10) || 1;
      const out = [];
      for (const li of el.children) {
        if (li.tagName.toLowerCase() !== 'li') continue;
        const isTask = li.getAttribute('data-task') === 'true' || li.classList.contains('md-task-item');
        const checkbox = li.querySelector(':scope > .md-task-checkbox-wrap input[type="checkbox"]');
        const prefix = isOrdered ? `${num++}. ` : '- ';
        const taskPart = isTask ? (checkbox && checkbox.checked ? '[x] ' : '[ ] ') : '';

        let itemText = '';
        const subLists = [];
        for (const child of li.childNodes) {
          if (child.nodeType === 1 && (child.tagName.toLowerCase() === 'ul' || child.tagName.toLowerCase() === 'ol')) {
            subLists.push(serializeBlock(child, indentPrefix + (isOrdered ? '   ' : '  ')));
          } else if (child.nodeType === 1 && child.classList.contains('md-task-checkbox-wrap')) {
            continue;
          } else if (child.nodeType === 1 && child.classList.contains('md-task-text')) {
            itemText += serializeInlineChildren(child);
          } else {
            itemText += serializeInline(child);
          }
        }
        out.push(`${indentPrefix}${prefix}${taskPart}${itemText.replace(/\n+$/, '')}`);
        for (const sub of subLists) {
          if (sub) out.push(sub);
        }
      }
      return out.join('\n');
    }

    if (el.classList.contains('md-table-wrap') || tag === 'table') {
      const table = tag === 'table' ? el : el.querySelector('table');
      if (!table) return '';
      const headerRow = table.querySelector('thead tr') || table.querySelector('tr');
      if (!headerRow) return '';
      const ths = Array.from(headerRow.children);
      const headers = ths.map((th) => serializeInlineChildren(th).replace(/\|/g, '\\|').trim());
      const seps = ths.map((th) => {
        const align = th.getAttribute('data-align') || th.style.textAlign || '';
        if (align === 'center') return ':---:';
        if (align === 'right') return '---:';
        if (align === 'left') return ':---';
        return '---';
      });
      const bodyRows = Array.from(table.querySelectorAll('tbody tr')).map((tr) => {
        const tds = Array.from(tr.children);
        const cells = Array.from({ length: ths.length }, (_, idx) =>
          tds[idx] ? serializeInlineChildren(tds[idx]).replace(/\|/g, '\\|').trim() : ''
        );
        return `| ${cells.join(' | ')} |`;
      });
      return [`| ${headers.join(' | ')} |`, `| ${seps.join(' | ')} |`, ...bodyRows].join('\n');
    }

    if (el.classList.contains('md-footnote-def')) {
      const id = el.getAttribute('data-fn') || '1';
      const textEl = el.querySelector('.md-footnote-text');
      const txt = textEl ? serializeInlineChildren(textEl).trim() : '';
      return `[^${id}]: ${txt}`;
    }

    if (tag === 'p' || tag === 'div') {
      return serializeInlineChildren(el).replace(/\n+$/, '');
    }

    return serializeInlineChildren(el);
  }

  function serializeInlineChildren(el) {
    let out = '';
    for (const child of el.childNodes) {
      out += serializeInline(child);
    }
    return out;
  }

  function serializeFromDom(root) {
    if (!root) return '';
    const blocks = [];
    for (const child of root.childNodes) {
      if (child.nodeType === 3) {
        const txt = child.nodeValue.replace(/\u200B/g, '').trim();
        if (txt) blocks.push(txt);
      } else if (child.nodeType === 1) {
        blocks.push(serializeBlock(child));
      }
    }
    // Trim trailing empty lines while keeping intentional empty paragraphs inside doc
    while (blocks.length > 1 && blocks[blocks.length - 1] === '') {
      blocks.pop();
    }
    return blocks.join('\n\n');
  }

  function countStats(markdown) {
    const raw = String(markdown || '');
    const lines = raw === '' ? 0 : raw.split(/\r\n|\r|\n/).length;
    const paragraphs = raw.trim() === '' ? 0 : raw.trim().split(/\n\s*\n/).length;
    const charsWithSpaces = raw.length;
    const charsNoSpaces = raw.replace(/\s/g, '').length;

    // Strip markdown symbols for word count (CJK characters count individually + space-separated words)
    const plain = raw
      .replace(/```[\s\S]*?```/g, (m) => m.replace(/```[^\n]*\n?/g, ''))
      .replace(/[#>*`~\[\]()!|$]/g, ' ');
    const cjkMatches = plain.match(/[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/g) || [];
    const nonCjk = plain.replace(/[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/g, ' ');
    const latinWords = nonCjk.trim() ? nonCjk.trim().split(/\s+/).filter(Boolean).length : 0;
    const words = cjkMatches.length + latinWords;
    const readingMinutes = Math.max(1, Math.ceil(words / 300));

    return { words, charsWithSpaces, charsNoSpaces, lines, paragraphs, readingMinutes };
  }

  global.MarkdownEngine = {
    parseBlocks,
    parseToHtml,
    parseInlineToHtml,
    serializeFromDom,
    serializeInlineChildren,
    extractHeadings,
    countStats,
    resolveImageUrl,
    renderCodeBlockHtml,
    renderMathBlockHtml,
    renderImageSpan,
    renderInlineMathSpan,
    escapeHtml,
    EMOJI_MAP
  };
})(typeof window !== 'undefined' ? window : globalThis);
