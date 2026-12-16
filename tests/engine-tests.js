'use strict';

const fs = require('fs');
const path = require('path');
const assert = require('assert');

const jsDir = path.resolve(__dirname, '../src/SmartMarkdown.Desktop/wwwroot/js');

require(path.join(jsDir, 'syntax-highlight.js'));
require(path.join(jsDir, 'math-renderer.js'));
require(path.join(jsDir, 'mermaid-renderer.js'));
require(path.join(jsDir, 'markdown-engine.js'));

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('PASS:', name);
}

// 1. MarkdownEngine block & inline parsing
test('Parses frontmatter, headings, formatting, callout, lists, tasks, table, code, math, toc', () => {
  const md = [
    '---',
    'title: SmartMarkdown',
    '---',
    '',
    '# Title 1',
    '## Title 2',
    '',
    'Text with **bold**, *italic*, ~~del~~, ==mark==, `code`, <u>u</u>, ^2^, ~i~, $E=mc^2$, and [link](https://example.com).',
    '',
    '> [!WARNING]',
    '> Watch out!',
    '',
    '- [x] Done',
    '- [ ] Pending',
    '',
    '| Name | Align |',
    '| :--- | :---: |',
    '| A | B |',
    '',
    '```python',
    'def hello():',
    '    return "world"',
    '```',
    '',
    '$$',
    '\\frac{1}{2}',
    '$$',
    '',
    '[TOC]',
    '',
    '[^fn1]: Footnote detail'
  ].join('\n');

  const { html, headings } = globalThis.MarkdownEngine.parseToHtml(md);
  assert.strictEqual(headings.length, 2);
  assert.strictEqual(headings[0].level, 1);
  assert.strictEqual(headings[1].level, 2);
  assert(html.includes('md-frontmatter'));
  assert(html.includes('<strong>bold</strong>'));
  assert(html.includes('<em>italic</em>'));
  assert(html.includes('<del>del</del>'));
  assert(html.includes('<mark>mark</mark>'));
  assert(html.includes('<code>code</code>'));
  assert(html.includes('<u>u</u>'));
  assert(html.includes('<sup>2</sup>'));
  assert(html.includes('<sub>i</sub>'));
  assert(html.includes('md-inline-math'));
  assert(html.includes('data-callout="WARNING"'));
  assert(html.includes('md-task-item'));
  assert(html.includes('md-table'));
  assert(html.includes('data-lang="python"'));
  assert(html.includes('md-math-block'));
  assert(html.includes('md-toc'));
  assert(html.includes('md-footnote-def'));
});

test('Counts CJK + Latin words and reading stats accurately', () => {
  const stats = globalThis.MarkdownEngine.countStats('你好世界 hello world\n\n第二段');
  assert.strictEqual(stats.words, 9); // 4 + 2 + 3
  assert.strictEqual(stats.paragraphs, 2);
  assert.strictEqual(stats.lines, 3);
});

test('Extracts headings with deduplicated anchor slugs', () => {
  const headings = globalThis.MarkdownEngine.extractHeadings('# Intro\n## Intro\n### Sub');
  assert.deepStrictEqual(
    headings.map((h) => h.id),
    ['intro', 'intro-2', 'sub']
  );
});

// 2. MathRenderer
test('Renders LaTeX fractions, roots, sums, integrals, Greek, matrices to MathML', () => {
  const out = globalThis.MathRenderer.renderDisplay(
    '\\sum_{i=1}^n \\frac{\\alpha + \\sqrt{x_i}}{\\beta} = \\begin{pmatrix}1 & 0 \\\\ 0 & 1\\end{pmatrix}'
  );
  assert(out.startsWith('<math '));
  assert(out.includes('<munderover>'));
  assert(out.includes('<mfrac>'));
  assert(out.includes('<msqrt>'));
  assert(out.includes('<mtable>'));
  assert(out.includes('α') && out.includes('β'));
});

// 3. MermaidRenderer
test('Renders flowchart, sequenceDiagram, and pie charts to SVG', () => {
  const flow = globalThis.MermaidRenderer.render('flowchart LR\nA[Input] -->|ok| B{Valid}\nB --> C((End))');
  assert(flow.includes('<svg') && flow.includes('Input') && flow.includes('Valid') && flow.includes('ok'));

  const seq = globalThis.MermaidRenderer.render('sequenceDiagram\nUser->>App: Save\nApp-->>User: Done');
  assert(seq.includes('<svg') && seq.includes('User') && seq.includes('Save'));

  const pie = globalThis.MermaidRenderer.render('pie title Share\n"A": 75\n"B": 25');
  assert(pie.includes('<svg') && pie.includes('75.0%'));
});

// 4. SyntaxHighlighter
test('Highlights JS, Python, SQL, JSON, XML, YAML', () => {
  assert(globalThis.SyntaxHighlighter.highlight('const x = 1; // hi', 'js').includes('hl-keyword'));
  assert(globalThis.SyntaxHighlighter.highlight('def f():\n  return True # ok', 'py').includes('hl-keyword'));
  assert(globalThis.SyntaxHighlighter.highlight('SELECT * FROM users WHERE id = 1', 'sql').includes('hl-keyword'));
  assert(globalThis.SyntaxHighlighter.highlight('{"a": 123, "b": true}', 'json').includes('hl-attr'));
  assert(globalThis.SyntaxHighlighter.highlight('<div class="x">hi</div>', 'html').includes('hl-tag'));
  assert(globalThis.SyntaxHighlighter.highlight('title: Demo\nflag: true', 'yaml').includes('hl-attr'));
});

// 5. Verify DOM serializer with minimal mock DOM nodes
test('Serializes DOM nodes back to canonical Markdown', () => {
  function makeNode(tag, attrs = {}, children = [], text = null) {
    return {
      nodeType: text !== null ? 3 : 1,
      nodeValue: text,
      tagName: tag ? tag.toUpperCase() : '',
      classList: {
        _set: new Set((attrs.class || '').split(/\s+/).filter(Boolean)),
        contains(c) { return this._set.has(c); }
      },
      getAttribute(k) { return attrs[k] ?? null; },
      style: attrs.style || {},
      childNodes: children,
      children: children.filter((c) => c.nodeType === 1),
      querySelector(sel) {
        if (sel === '.md-code-lang-input') return { value: attrs['data-lang'] || '' };
        if (sel === '.md-code-textarea') return { value: attrs['data-code'] || '' };
        if (sel === '.md-math-textarea') return { value: attrs['data-latex'] || '' };
        return null;
      },
      querySelectorAll() { return []; }
    };
  }

  const root = makeNode('div', {}, [
    makeNode('h1', {}, [makeNode(null, {}, [], 'Hello')]),
    makeNode('p', {}, [
      makeNode(null, {}, [], 'A '),
      makeNode('strong', {}, [makeNode(null, {}, [], 'bold')]),
      makeNode(null, {}, [], ' '),
      makeNode('a', { 'data-href': 'https://a.com' }, [makeNode(null, {}, [], 'link')])
    ]),
    makeNode('div', { class: 'md-code-block', 'data-lang': 'ts', 'data-code': 'let n = 1;' }),
    makeNode('div', { class: 'md-math-block', 'data-latex': 'a^2+b^2=c^2' }),
    makeNode('hr', {})
  ]);

  const md = globalThis.MarkdownEngine.serializeFromDom(root);
  assert.strictEqual(
    md,
    '# Hello\n\nA **bold** [link](https://a.com)\n\n```ts\nlet n = 1;\n```\n\n$$\na^2+b^2=c^2\n$$\n\n---'
  );
});

// 6. Cross-check DOM element IDs referenced by editor.js & app.js exist in index.html
test('All getElementById references exist in index.html', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../src/SmartMarkdown.Desktop/wwwroot/index.html'), 'utf8');
  const editorJs = fs.readFileSync(path.join(jsDir, 'editor.js'), 'utf8');
  const appJs = fs.readFileSync(path.join(jsDir, 'app.js'), 'utf8');
  const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
  const refs = [...(editorJs + '\n' + appJs).matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
  const missing = refs.filter((id) => !htmlIds.has(id));
  assert.strictEqual(missing.length, 0, 'Missing IDs: ' + missing.join(', '));
});

test('Parses and serializes URL, local (with spaces), and base64 clipboard images', () => {
  const md = [
    '![web](https://example.com/a.png "Web Title")',
    '![local](assets/my photo.png)',
    '![clip](data:image/png;base64,iVBORw0KGgo=)'
  ].join('\n\n');
  const { html } = globalThis.MarkdownEngine.parseToHtml(md);
  assert(html.includes('data-raw-src="https://example.com/a.png"') && html.includes('data-title="Web Title"'));
  assert(html.includes('data-raw-src="assets/my photo.png"'));
  assert(html.includes('data-raw-src="data:image/png;base64,iVBORw0KGgo="'));
});

console.log(`\nAll ${passed} JS engine tests passed!`);
