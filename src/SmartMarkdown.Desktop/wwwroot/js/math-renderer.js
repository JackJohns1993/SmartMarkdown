(function (global) {
  'use strict';

  const SYMBOLS = {
    // Lowercase Greek
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ϵ', varepsilon: 'ε',
    zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
    lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ',
    rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ',
    phi: 'ϕ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    // Uppercase Greek
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π',
    Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
    // Big operators
    sum: '∑', prod: '∏', coprod: '∐', int: '∫', iint: '∬', iiint: '∭', oint: '∮',
    bigcup: '⋃', bigcap: '⋂', bigoplus: '⨁', bigotimes: '⨂',
    // Relations & binary ops
    pm: '±', mp: '∓', times: '×', div: '÷', cdot: '·', ast: '∗', star: '⋆',
    circ: '∘', bullet: '•', oplus: '⊕', ominus: '⊖', otimes: '⊗',
    le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
    approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝',
    ll: '≪', gg: '≫', prec: '≺', succ: '≻',
    in: '∈', notin: '∉', ni: '∋', subset: '⊂', subseteq: '⊆',
    supset: '⊃', supseteq: '⊇', cup: '∪', cap: '∩', setminus: '∖',
    // Logic & misc
    forall: '∀', exists: '∃', nexists: '∄', neg: '¬', lnot: '¬',
    land: '∧', wedge: '∧', lor: '∨', vee: '∨', top: '⊤', bot: '⊥',
    vdash: '⊢', models: '⊨', therefore: '∴', because: '∵',
    infty: '∞', partial: '∂', nabla: '∇', hbar: 'ℏ', ell: 'ℓ',
    emptyset: '∅', varnothing: '∅', Re: 'ℜ', Im: 'ℑ', aleph: 'ℵ', wp: '℘',
    angle: '∠', triangle: '△', square: '□',
    // Arrows
    to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔',
    Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⟺',
    implies: '⟹', impliedby: '⟸', mapsto: '↦', uparrow: '↑', downarrow: '↓',
    nearrow: '↗', searrow: '↘',
    // Dots & delimiters
    dots: '…', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
    langle: '⟨', rangle: '⟩', lceil: '⌈', rceil: '⌉', lfloor: '⌊', rfloor: '⌋',
    '|': '‖', '{': '{', '}': '}', '%': '%', '&': '&', '$': '$', '#': '#', '_': '_',
    ',': '\u2009', ';': '\u2004', ':': '\u2005', '!': '', quad: '\u2001', qquad: '\u2001\u2001'
  };

  const LARGE_OPS = new Set(['sum', 'prod', 'coprod', 'int', 'iint', 'iiint', 'oint', 'bigcup', 'bigcap', 'bigoplus', 'bigotimes']);
  const TEXT_OPS = new Set([
    'lim', 'limsup', 'liminf', 'sup', 'inf', 'max', 'min', 'arg', 'det', 'dim',
    'gcd', 'hom', 'ker', 'lg', 'ln', 'log', 'exp', 'sin', 'cos', 'tan', 'cot',
    'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'Pr', 'mod'
  ]);

  const BLACKBOARD = {
    R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', P: 'ℙ', E: '𝔼', F: '𝔽', H: 'ℍ'
  };

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  function tokenize(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (ch === '\\') {
        if (i + 1 < src.length) {
          const next = src[i + 1];
          if (/[a-zA-Z]/.test(next)) {
            let j = i + 1;
            while (j < src.length && /[a-zA-Z]/.test(src[j])) j++;
            tokens.push({ type: 'cmd', value: src.slice(i + 1, j) });
            i = j;
            continue;
          } else {
            tokens.push({ type: 'cmd', value: next });
            i += 2;
            continue;
          }
        }
        i++;
        continue;
      }
      if (ch === '{' || ch === '}' || ch === '^' || ch === '_' || ch === '&' || ch === '[' || ch === ']') {
        tokens.push({ type: ch, value: ch });
        i++;
        continue;
      }
      if (/[0-9]/.test(ch)) {
        let j = i;
        while (j < src.length && /[0-9.]/.test(src[j])) j++;
        tokens.push({ type: 'num', value: src.slice(i, j) });
        i = j;
        continue;
      }
      if (/[a-zA-Z]/.test(ch)) {
        tokens.push({ type: 'ident', value: ch });
        i++;
        continue;
      }
      tokens.push({ type: 'op', value: ch });
      i++;
    }
    return tokens;
  }

  function parseMath(src) {
    const tokens = tokenize(src);
    let pos = 0;

    const peek = () => tokens[pos] || null;
    const consume = () => tokens[pos++] || null;

    function parseSequence(stopFn) {
      const items = [];
      while (pos < tokens.length) {
        const tok = peek();
        if (stopFn && stopFn(tok)) break;
        items.push(parseScripted());
      }
      if (items.length === 0) return '<mrow></mrow>';
      if (items.length === 1) return items[0];
      return `<mrow>${items.join('')}</mrow>`;
    }

    function parseScripted() {
      let base = parseAtom();
      let sub = null;
      let sup = null;
      const isUnderOver = base.includes('data-underover="1"');

      while (pos < tokens.length) {
        const tok = peek();
        if (tok.type === '_' && sub === null) {
          consume();
          sub = parseAtom(true);
        } else if (tok.type === '^' && sup === null) {
          consume();
          sup = parseAtom(true);
        } else {
          break;
        }
      }

      if (sub !== null && sup !== null) {
        return isUnderOver ? `<munderover>${base}${sub}${sup}</munderover>` : `<msubsup>${base}${sub}${sup}</msubsup>`;
      }
      if (sub !== null) {
        return isUnderOver ? `<munder>${base}${sub}</munder>` : `<msub>${base}${sub}</msub>`;
      }
      if (sup !== null) {
        return isUnderOver ? `<mover>${base}${sup}</mover>` : `<msup>${base}${sup}</msup>`;
      }
      return base;
    }

    function parseGroupOrAtom() {
      const tok = peek();
      if (!tok) return '<mrow></mrow>';
      if (tok.type === '{') {
        consume();
        const inner = parseSequence((t) => t.type === '}');
        if (peek()?.type === '}') consume();
        return inner;
      }
      return parseAtom(true);
    }

    function parseRawGroupText() {
      const tok = peek();
      if (!tok) return '';
      if (tok.type === '{') {
        consume();
        let txt = '';
        let depth = 1;
        while (pos < tokens.length && depth > 0) {
          const t = consume();
          if (t.type === '{') { depth++; txt += '{'; }
          else if (t.type === '}') { depth--; if (depth > 0) txt += '}'; }
          else if (t.type === 'cmd') txt += '\\' + t.value + ' ';
          else txt += t.value + (t.type === 'ident' ? '' : '');
        }
        return txt.trim();
      }
      const single = consume();
      return single ? single.value : '';
    }

    function parseAtom(allowBracket) {
      const tok = peek();
      if (!tok) return '<mrow></mrow>';

      if (tok.type === '{') {
        consume();
        const inner = parseSequence((t) => t.type === '}');
        if (peek()?.type === '}') consume();
        return inner;
      }

      if (tok.type === 'num') {
        consume();
        return `<mn>${esc(tok.value)}</mn>`;
      }

      if (tok.type === 'ident') {
        consume();
        return `<mi>${esc(tok.value)}</mi>`;
      }

      if (tok.type === '[' || tok.type === ']' || tok.type === 'op') {
        consume();
        if (tok.value === "'") return '<mo>′</mo>';
        return `<mo>${esc(tok.value)}</mo>`;
      }

      if (tok.type === 'cmd') {
        consume();
        const cmd = tok.value;

        if (cmd === '\\') {
          return '<mspace linebreak="newline" />';
        }

        if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
          const num = parseGroupOrAtom();
          const den = parseGroupOrAtom();
          return `<mfrac>${num}${den}</mfrac>`;
        }

        if (cmd === 'binom') {
          const top = parseGroupOrAtom();
          const bot = parseGroupOrAtom();
          return `<mrow><mo>(</mo><mfrac linethickness="0">${top}${bot}</mfrac><mo>)</mo></mrow>`;
        }

        if (cmd === 'sqrt') {
          let indexNode = null;
          if (peek()?.type === '[') {
            consume();
            indexNode = parseSequence((t) => t.type === ']');
            if (peek()?.type === ']') consume();
          }
          const radicand = parseGroupOrAtom();
          return indexNode ? `<mroot>${radicand}${indexNode}</mroot>` : `<msqrt>${radicand}</msqrt>`;
        }

        if (cmd === 'text' || cmd === 'textrm' || cmd === 'mbox' || cmd === 'mathrm') {
          const txt = parseRawGroupText();
          return `<mtext>${esc(txt)}</mtext>`;
        }

        if (cmd === 'mathbf' || cmd === 'boldsymbol' || cmd === 'bm') {
          const inner = parseGroupOrAtom();
          return `<mstyle mathvariant="bold">${inner}</mstyle>`;
        }

        if (cmd === 'mathbb') {
          const txt = parseRawGroupText();
          const mapped = txt.split('').map((c) => BLACKBOARD[c] || c).join('');
          return `<mi>${esc(mapped)}</mi>`;
        }

        if (cmd === 'mathcal' || cmd === 'mathscr') {
          const inner = parseGroupOrAtom();
          return `<mstyle mathvariant="script">${inner}</mstyle>`;
        }

        if (cmd === 'color') {
          const color = parseRawGroupText();
          const inner = parseGroupOrAtom();
          return `<mstyle mathcolor="${esc(color)}">${inner}</mstyle>`;
        }

        if (cmd === 'hat' || cmd === 'widehat') {
          return `<mover accent="true">${parseGroupOrAtom()}<mo>^</mo></mover>`;
        }
        if (cmd === 'bar' || cmd === 'overline') {
          return `<mover accent="true">${parseGroupOrAtom()}<mo>¯</mo></mover>`;
        }
        if (cmd === 'underline') {
          return `<munder accentunder="true">${parseGroupOrAtom()}<mo>_</mo></munder>`;
        }
        if (cmd === 'vec' || cmd === 'overrightarrow') {
          return `<mover accent="true">${parseGroupOrAtom()}<mo>→</mo></mover>`;
        }
        if (cmd === 'tilde' || cmd === 'widetilde') {
          return `<mover accent="true">${parseGroupOrAtom()}<mo>~</mo></mover>`;
        }
        if (cmd === 'dot') {
          return `<mover accent="true">${parseGroupOrAtom()}<mo>˙</mo></mover>`;
        }
        if (cmd === 'ddot') {
          return `<mover accent="true">${parseGroupOrAtom()}<mo>¨</mo></mover>`;
        }
        if (cmd === 'overbrace') {
          return `<mover>${parseGroupOrAtom()}<mo>⏞</mo></mover>`;
        }
        if (cmd === 'underbrace') {
          return `<munder>${parseGroupOrAtom()}<mo>⏟</mo></munder>`;
        }

        if (cmd === 'left') {
          const openTok = consume();
          const openChar = openTok ? (SYMBOLS[openTok.value] || openTok.value) : '(';
          const inner = parseSequence((t) => t.type === 'cmd' && t.value === 'right');
          let closeChar = ')';
          if (peek()?.type === 'cmd' && peek().value === 'right') {
            consume();
            const closeTok = consume();
            closeChar = closeTok ? (SYMBOLS[closeTok.value] || closeTok.value) : ')';
          }
          const openMo = openChar === '.' ? '' : `<mo fence="true" stretchy="true">${esc(openChar)}</mo>`;
          const closeMo = closeChar === '.' ? '' : `<mo fence="true" stretchy="true">${esc(closeChar)}</mo>`;
          return `<mrow>${openMo}${inner}${closeMo}</mrow>`;
        }

        if (cmd === 'begin') {
          const env = parseRawGroupText();
          return parseEnvironment(env);
        }

        if (LARGE_OPS.has(cmd)) {
          return `<mo largeop="true" movablelimits="true" data-underover="1">${SYMBOLS[cmd]}</mo>`;
        }

        if (TEXT_OPS.has(cmd)) {
          const under = cmd === 'lim' || cmd === 'limsup' || cmd === 'liminf' || cmd === 'sup' || cmd === 'inf' || cmd === 'max' || cmd === 'min';
          return `<mi mathvariant="normal"${under ? ' data-underover="1"' : ''}>${esc(cmd)}</mi>`;
        }

        if (SYMBOLS[cmd] !== undefined) {
          const sym = SYMBOLS[cmd];
          if (/^[α-ωΑ-Ωℏℓℜℑℵ℘]$/.test(sym)) {
            return `<mi>${esc(sym)}</mi>`;
          }
          return `<mo>${esc(sym)}</mo>`;
        }

        return `<mi>${esc(cmd)}</mi>`;
      }

      consume();
      return `<mo>${esc(tok.value)}</mo>`;
    }

    function parseEnvironment(envName) {
      const rows = [];
      let currentRow = [];

      while (pos < tokens.length) {
        const tok = peek();
        if (tok.type === 'cmd' && tok.value === 'end') {
          consume();
          parseRawGroupText();
          break;
        }
        const cell = parseSequence((t) =>
          t.type === '&' ||
          (t.type === 'cmd' && (t.value === '\\' || t.value === 'end'))
        );
        currentRow.push(`<mtd>${cell}</mtd>`);

        const sep = peek();
        if (sep && sep.type === '&') {
          consume();
        } else if (sep && sep.type === 'cmd' && sep.value === '\\') {
          consume();
          rows.push(`<mtr>${currentRow.join('')}</mtr>`);
          currentRow = [];
        }
      }
      if (currentRow.length > 0) {
        rows.push(`<mtr>${currentRow.join('')}</mtr>`);
      }

      const table = `<mtable>${rows.join('')}</mtable>`;
      if (envName === 'pmatrix') return `<mrow><mo>(</mo>${table}<mo>)</mo></mrow>`;
      if (envName === 'bmatrix') return `<mrow><mo>[</mo>${table}<mo>]</mo></mrow>`;
      if (envName === 'Bmatrix') return `<mrow><mo>{</mo>${table}<mo>}</mo></mrow>`;
      if (envName === 'vmatrix') return `<mrow><mo>|</mo>${table}<mo>|</mo></mrow>`;
      if (envName === 'Vmatrix') return `<mrow><mo>‖</mo>${table}<mo>‖</mo></mrow>`;
      if (envName === 'cases') return `<mrow><mo>{</mo>${table}</mrow>`;
      return table;
    }

    return parseSequence();
  }

  function renderInline(latex) {
    const body = parseMath(String(latex || ''));
    return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="inline">${body}</math>`;
  }

  function renderDisplay(latex) {
    const body = parseMath(String(latex || ''));
    return `<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">${body}</math>`;
  }

  global.MathRenderer = { renderInline, renderDisplay };
})(typeof window !== 'undefined' ? window : globalThis);
