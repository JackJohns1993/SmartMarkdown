(function (global) {
  'use strict';

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  const KEYWORDS_BY_FAMILY = {
    clike: new Set([
      'abstract', 'as', 'async', 'await', 'break', 'case', 'catch', 'class', 'const',
      'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export',
      'extends', 'false', 'finally', 'for', 'from', 'function', 'get', 'if',
      'implements', 'import', 'in', 'instanceof', 'interface', 'let', 'namespace',
      'new', 'null', 'of', 'override', 'package', 'private', 'protected', 'public',
      'readonly', 'return', 'set', 'static', 'struct', 'super', 'switch', 'this',
      'throw', 'true', 'try', 'typeof', 'undefined', 'using', 'var', 'virtual',
      'void', 'while', 'with', 'yield', 'fn', 'mut', 'pub', 'impl', 'match', 'trait',
      'use', 'mod', 'func', 'defer', 'go', 'chan', 'select', 'type', 'range'
    ]),
    python: new Set([
      'False', 'None', 'True', 'and', 'as', 'assert', 'async', 'await', 'break',
      'class', 'continue', 'def', 'del', 'elif', 'else', 'except', 'finally', 'for',
      'from', 'global', 'if', 'import', 'in', 'is', 'lambda', 'nonlocal', 'not',
      'or', 'pass', 'raise', 'return', 'try', 'while', 'with', 'yield', 'match', 'case'
    ]),
    sql: new Set([
      'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET',
      'DELETE', 'CREATE', 'TABLE', 'DROP', 'ALTER', 'ADD', 'INDEX', 'JOIN',
      'INNER', 'LEFT', 'RIGHT', 'OUTER', 'ON', 'GROUP', 'BY', 'ORDER', 'ASC',
      'DESC', 'HAVING', 'LIMIT', 'OFFSET', 'AS', 'AND', 'OR', 'NOT', 'NULL',
      'IS', 'IN', 'LIKE', 'BETWEEN', 'DISTINCT', 'UNION', 'ALL', 'CASE', 'WHEN',
      'THEN', 'ELSE', 'END', 'PRIMARY', 'KEY', 'FOREIGN', 'REFERENCES', 'DEFAULT'
    ]),
    shell: new Set([
      'if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'do', 'done', 'case',
      'esac', 'in', 'function', 'return', 'exit', 'echo', 'export', 'local',
      'readonly', 'source', 'cd', 'ls', 'grep', 'awk', 'sed', 'curl', 'git',
      'dotnet', 'npm', 'pnpm', 'python', 'param', 'foreach', 'switch', 'try', 'catch'
    ])
  };

  function normalizeLang(lang) {
    const l = String(lang || '').trim().toLowerCase();
    if (['js', 'javascript', 'jsx', 'ts', 'typescript', 'tsx', 'mjs', 'cjs'].includes(l)) return 'js';
    if (['py', 'python', 'python3'].includes(l)) return 'python';
    if (['cs', 'csharp', 'c#', 'java', 'cpp', 'c++', 'c', 'h', 'hpp', 'go', 'golang', 'rust', 'rs', 'swift', 'kotlin', 'kt'].includes(l)) return 'clike';
    if (['html', 'htm', 'xml', 'svg', 'xaml', 'vue'].includes(l)) return 'xml';
    if (['css', 'scss', 'less'].includes(l)) return 'css';
    if (['json', 'jsonc'].includes(l)) return 'json';
    if (['yaml', 'yml'].includes(l)) return 'yaml';
    if (['sql', 'mysql', 'postgres', 'postgresql', 'sqlite', 'tsql'].includes(l)) return 'sql';
    if (['sh', 'bash', 'zsh', 'shell', 'powershell', 'ps1', 'pwsh', 'cmd', 'bat'].includes(l)) return 'shell';
    if (['md', 'markdown'].includes(l)) return 'markdown';
    return 'plain';
  }

  function highlightXml(code) {
    return esc(code).replace(
      /(&lt;!--[\s\S]*?--&gt;)|(&lt;\/?[a-zA-Z0-9:_-]+)((?:\s+[^&]*?)?)(\/?&gt;)/g,
      (_, comment, open, attrs, close) => {
        if (comment) return `<span class="hl-comment">${comment}</span>`;
        const coloredAttrs = (attrs || '').replace(
          /([a-zA-Z0-9:_-]+)(=)(&quot;[^&]*?&quot;|'[^']*?')/g,
          '<span class="hl-attr">$1</span>$2<span class="hl-string">$3</span>'
        );
        return `<span class="hl-tag">${open}</span>${coloredAttrs}<span class="hl-tag">${close}</span>`;
      }
    );
  }

  function highlightJson(code) {
    const regex = /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
    let out = '';
    let last = 0;
    let m;
    while ((m = regex.exec(code)) !== null) {
      out += esc(code.slice(last, m.index));
      if (m[1]) {
        if (m[2]) {
          out += `<span class="hl-attr">${esc(m[1])}</span>${esc(m[2])}`;
        } else {
          out += `<span class="hl-string">${esc(m[1])}</span>`;
        }
      } else if (m[3]) {
        out += `<span class="hl-keyword">${esc(m[3])}</span>`;
      } else {
        out += `<span class="hl-number">${esc(m[0])}</span>`;
      }
      last = regex.lastIndex;
    }
    return out + esc(code.slice(last));
  }

  function highlightYaml(code) {
    return code.split('\n').map((line) => {
      if (/^\s*#/.test(line)) return `<span class="hl-comment">${esc(line)}</span>`;
      const m = line.match(/^(\s*)([A-Za-z0-9_.-]+)(\s*:)(.*)$/);
      if (m) {
        const val = m[4];
        let coloredVal = esc(val);
        if (/^\s*(true|false|null|~)\s*$/i.test(val)) coloredVal = `<span class="hl-keyword">${esc(val)}</span>`;
        else if (/^\s*-?\d+(?:\.\d+)?\s*$/.test(val)) coloredVal = `<span class="hl-number">${esc(val)}</span>`;
        else if (/^\s*["']/.test(val)) coloredVal = `<span class="hl-string">${esc(val)}</span>`;
        return `${esc(m[1])}<span class="hl-attr">${esc(m[2])}</span>${esc(m[3])}${coloredVal}`;
      }
      return esc(line);
    }).join('\n');
  }

  function highlightGeneric(code, langType) {
    const kwSet = langType === 'python'
      ? KEYWORDS_BY_FAMILY.python
      : langType === 'sql'
      ? KEYWORDS_BY_FAMILY.sql
      : langType === 'shell'
      ? KEYWORDS_BY_FAMILY.shell
      : KEYWORDS_BY_FAMILY.clike;

    let pattern;
    if (langType === 'python' || langType === 'shell') {
      pattern = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_][A-Za-z0-9_]*)\b/g;
    } else if (langType === 'sql') {
      pattern = /(--[^\n]*|\/\*[\s\S]*?\*\/)|('(?:''|[^'])*')|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_][A-Za-z0-9_]*)\b/g;
    } else if (langType === 'css') {
      pattern = /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(#[0-9a-fA-F]{3,8}\b|\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms)?\b)|([a-z-]+(?=\s*:))/gi;
    } else {
      pattern = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|\b(0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b|\b([A-Za-z_$][A-Za-z0-9_$]*)\b/g;
    }

    let out = '';
    let last = 0;
    let m;
    while ((m = pattern.exec(code)) !== null) {
      out += esc(code.slice(last, m.index));
      if (m[1]) {
        out += `<span class="hl-comment">${esc(m[1])}</span>`;
      } else if (m[2]) {
        out += `<span class="hl-string">${esc(m[2])}</span>`;
      } else if (m[3]) {
        out += `<span class="hl-number">${esc(m[3])}</span>`;
      } else if (m[4]) {
        const word = m[4];
        const checkWord = langType === 'sql' ? word.toUpperCase() : word;
        if (langType === 'css') {
          out += `<span class="hl-attr">${esc(word)}</span>`;
        } else if (kwSet.has(checkWord)) {
          out += `<span class="hl-keyword">${esc(word)}</span>`;
        } else if (/^[A-Z][A-Za-z0-9_]*$/.test(word)) {
          out += `<span class="hl-type">${esc(word)}</span>`;
        } else if (code[pattern.lastIndex] === '(') {
          out += `<span class="hl-func">${esc(word)}</span>`;
        } else {
          out += esc(word);
        }
      }
      last = pattern.lastIndex;
    }
    return out + esc(code.slice(last));
  }

  function highlight(code, lang) {
    const type = normalizeLang(lang);
    if (!code) return '';
    if (type === 'xml') return highlightXml(code);
    if (type === 'json') return highlightJson(code);
    if (type === 'yaml') return highlightYaml(code);
    if (type === 'plain' || type === 'markdown') return esc(code);
    return highlightGeneric(code, type);
  }

  global.SyntaxHighlighter = { highlight, normalizeLang };
})(typeof window !== 'undefined' ? window : globalThis);
