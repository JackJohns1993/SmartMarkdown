(function (global) {
  'use strict';

  function esc(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  const PALETTE = ['#4f86f7', '#52c41a', '#faad14', '#eb2f96', '#722ed1', '#13c2c2', '#fa541c', '#2f54eb'];

  function parseNodeToken(raw) {
    const t = raw.trim();
    let m;
    if ((m = t.match(/^([A-Za-z0-9_.-]+)\(\((.+?)\)\)$/))) return { id: m[1], label: m[2], shape: 'circle' };
    if ((m = t.match(/^([A-Za-z0-9_.-]+)\[\((.+?)\)\]$/))) return { id: m[1], label: m[2], shape: 'db' };
    if ((m = t.match(/^([A-Za-z0-9_.-]+)\[(.+?)\]$/))) return { id: m[1], label: m[2], shape: 'rect' };
    if ((m = t.match(/^([A-Za-z0-9_.-]+)\((.+?)\)$/))) return { id: m[1], label: m[2], shape: 'round' };
    if ((m = t.match(/^([A-Za-z0-9_.-]+)\{(.+?)\}$/))) return { id: m[1], label: m[2], shape: 'diamond' };
    const id = t.replace(/[^A-Za-z0-9_.-]/g, '') || 'node';
    return { id, label: t, shape: 'rect' };
  }

  function renderFlowchart(lines) {
    const header = lines[0].trim();
    const dirMatch = header.match(/^(?:flowchart|graph)\s+(TD|TB|LR|RL|BT)/i);
    const dir = dirMatch ? dirMatch[1].toUpperCase() : 'TD';
    const isHorizontal = dir === 'LR' || dir === 'RL';

    const nodes = new Map();
    const edges = [];

    const ensureNode = (tok) => {
      const parsed = parseNodeToken(tok);
      if (!nodes.has(parsed.id)) {
        nodes.set(parsed.id, { id: parsed.id, label: parsed.label, shape: parsed.shape, level: 0, order: 0 });
      } else if (parsed.label !== parsed.id) {
        const existing = nodes.get(parsed.id);
        existing.label = parsed.label;
        existing.shape = parsed.shape;
      }
      return parsed.id;
    };

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('%%') || line.startsWith('subgraph') || line === 'end' || line.startsWith('style ') || line.startsWith('classDef ')) {
        continue;
      }
      // Split chained edges like A --> B --> C
      const edgeRe = /(-->|-\.->|==>|---)\s*(?:\|([^|]+)\|)?\s*/g;
      const parts = [];
      let lastIdx = 0;
      let m;
      while ((m = edgeRe.exec(line)) !== null) {
        parts.push({ node: line.slice(lastIdx, m.index).trim(), arrow: m[1], label: m[2] ? m[2].trim() : '' });
        lastIdx = edgeRe.lastIndex;
      }
      if (parts.length > 0) {
        const tail = line.slice(lastIdx).trim();
        for (let p = 0; p < parts.length; p++) {
          const fromId = ensureNode(parts[p].node);
          const toTok = p + 1 < parts.length ? parts[p + 1].node : tail;
          const toId = ensureNode(toTok);
          edges.push({ from: fromId, to: toId, arrow: parts[p].arrow, label: parts[p].label });
        }
      } else {
        ensureNode(line);
      }
    }

    if (nodes.size === 0) {
      return '<div class="md-mermaid-empty">空流程图</div>';
    }

    // Topological layering (BFS relaxation)
    const inDeg = new Map();
    for (const id of nodes.keys()) inDeg.set(id, 0);
    for (const e of edges) {
      if (e.from !== e.to) inDeg.set(e.to, (inDeg.get(e.to) || 0) + 1);
    }

    for (let step = 0; step < nodes.size; step++) {
      let changed = false;
      for (const e of edges) {
        const u = nodes.get(e.from);
        const v = nodes.get(e.to);
        if (u && v && e.from !== e.to && v.level <= u.level && u.level < nodes.size) {
          v.level = u.level + 1;
          changed = true;
        }
      }
      if (!changed) break;
    }

    const levels = new Map();
    for (const n of nodes.values()) {
      if (!levels.has(n.level)) levels.set(n.level, []);
      levels.get(n.level).push(n);
    }

    const nodeW = 148;
    const nodeH = 44;
    const gapX = isHorizontal ? 76 : 44;
    const gapY = isHorizontal ? 38 : 66;
    const pad = 28;

    const sortedLevels = Array.from(levels.keys()).sort((a, b) => a - b);
    let maxPerLayer = 1;
    for (const lv of sortedLevels) {
      maxPerLayer = Math.max(maxPerLayer, levels.get(lv).length);
    }

    for (const lv of sortedLevels) {
      const arr = levels.get(lv);
      arr.forEach((n, idx) => {
        const offset = (maxPerLayer - arr.length) / 2;
        if (isHorizontal) {
          n.x = pad + lv * (nodeW + gapX);
          n.y = pad + (idx + offset) * (nodeH + gapY);
        } else {
          n.x = pad + (idx + offset) * (nodeW + gapX);
          n.y = pad + lv * (nodeH + gapY);
        }
        n.w = nodeW;
        n.h = nodeH;
      });
    }

    const totalW = isHorizontal
      ? pad * 2 + sortedLevels.length * nodeW + Math.max(0, sortedLevels.length - 1) * gapX
      : pad * 2 + maxPerLayer * nodeW + Math.max(0, maxPerLayer - 1) * gapX;
    const totalH = isHorizontal
      ? pad * 2 + maxPerLayer * nodeH + Math.max(0, maxPerLayer - 1) * gapY
      : pad * 2 + sortedLevels.length * nodeH + Math.max(0, sortedLevels.length - 1) * gapY;

    const markerId = 'arrow-' + Math.random().toString(36).slice(2, 8);
    let svg = `<svg class="md-mermaid-svg" viewBox="0 0 ${totalW} ${totalH}" width="${totalW}" height="${totalH}" xmlns="http://www.w3.org/2000/svg">`;
    svg += `<defs><marker id="${markerId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" class="mm-arrow-head"/></marker></defs>`;

    for (const e of edges) {
      const u = nodes.get(e.from);
      const v = nodes.get(e.to);
      if (!u || !v) continue;
      let x1, y1, x2, y2;
      if (isHorizontal) {
        x1 = u.x + u.w; y1 = u.y + u.h / 2;
        x2 = v.x; y2 = v.y + v.h / 2;
      } else {
        x1 = u.x + u.w / 2; y1 = u.y + u.h;
        x2 = v.x + v.w / 2; y2 = v.y;
      }
      const midX = (x1 + x2) / 2;
      const midY = (y1 + y2) / 2;
      const pathD = isHorizontal
        ? `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`
        : `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;
      const dash = e.arrow === '-.->' ? ' stroke-dasharray="5,4"' : '';
      const width = e.arrow === '==>' ? ' stroke-width="2.6"' : '';
      const marker = e.arrow === '---' ? '' : ` marker-end="url(#${markerId})"`;
      svg += `<path d="${pathD}" class="mm-edge"${dash}${width}${marker} fill="none" />`;
      if (e.label) {
        const lw = Math.max(34, e.label.length * 8 + 12);
        svg += `<rect x="${midX - lw / 2}" y="${midY - 10}" width="${lw}" height="20" rx="4" class="mm-edge-label-bg" />`;
        svg += `<text x="${midX}" y="${midY + 4}" text-anchor="middle" class="mm-edge-label">${esc(e.label)}</text>`;
      }
    }

    for (const n of nodes.values()) {
      const cx = n.x + n.w / 2;
      const cy = n.y + n.h / 2;
      if (n.shape === 'diamond') {
        svg += `<polygon points="${cx},${n.y - 4} ${n.x + n.w + 6},${cy} ${cx},${n.y + n.h + 4} ${n.x - 6},${cy}" class="mm-node" />`;
      } else if (n.shape === 'round') {
        svg += `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="20" class="mm-node" />`;
      } else if (n.shape === 'circle') {
        svg += `<ellipse cx="${cx}" cy="${cy}" rx="${n.w / 2 - 14}" ry="${n.h / 2 + 4}" class="mm-node" />`;
      } else {
        svg += `<rect x="${n.x}" y="${n.y}" width="${n.w}" height="${n.h}" rx="6" class="mm-node" />`;
      }
      const displayLabel = n.label.length > 18 ? n.label.slice(0, 17) + '…' : n.label;
      svg += `<text x="${cx}" y="${cy + 5}" text-anchor="middle" class="mm-node-text">${esc(displayLabel)}</text>`;
    }

    svg += '</svg>';
    return svg;
  }

  function renderSequence(lines) {
    const participants = [];
    const ensureP = (name) => {
      const clean = name.trim();
      if (clean && !participants.includes(clean)) participants.push(clean);
      return participants.indexOf(clean);
    };
    const messages = [];

    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('%%')) continue;
      let m;
      if ((m = line.match(/^(?:participant|actor)\s+([A-Za-z0-9_.-]+)(?:\s+as\s+(.+))?$/i))) {
        ensureP(m[1]);
        continue;
      }
      if ((m = line.match(/^([A-Za-z0-9_.\u4e00-\u9fa5-]+)\s*(-->>|->>|-->|->)\s*([A-Za-z0-9_.\u4e00-\u9fa5-]+)\s*:\s*(.*)$/))) {
        const fromIdx = ensureP(m[1]);
        const toIdx = ensureP(m[3]);
        messages.push({ fromIdx, toIdx, dashed: m[2].startsWith('--'), text: m[4].trim() });
      }
    }

    if (participants.length === 0) return '<div class="md-mermaid-empty">空时序图</div>';

    const colW = 160;
    const rowH = 44;
    const padX = 30;
    const topY = 20;
    const boxW = 116;
    const boxH = 34;
    const w = padX * 2 + (participants.length - 1) * colW + boxW;
    const h = topY + boxH + 30 + Math.max(1, messages.length) * rowH + 30;
    const markerId = 'seq-' + Math.random().toString(36).slice(2, 8);

    let svg = `<svg class="md-mermaid-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">`;
    svg += `<defs><marker id="${markerId}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M 0 1 L 10 5 L 0 9 z" class="mm-arrow-head"/></marker></defs>`;

    participants.forEach((p, idx) => {
      const cx = padX + boxW / 2 + idx * colW;
      svg += `<rect x="${cx - boxW / 2}" y="${topY}" width="${boxW}" height="${boxH}" rx="6" class="mm-node" />`;
      svg += `<text x="${cx}" y="${topY + 22}" text-anchor="middle" class="mm-node-text">${esc(p)}</text>`;
      svg += `<line x1="${cx}" y1="${topY + boxH}" x2="${cx}" y2="${h - 20}" class="mm-lifeline" stroke-dasharray="4,4" />`;
    });

    messages.forEach((msg, idx) => {
      const y = topY + boxH + 34 + idx * rowH;
      const x1 = padX + boxW / 2 + msg.fromIdx * colW;
      const x2 = padX + boxW / 2 + msg.toIdx * colW;
      const dash = msg.dashed ? ' stroke-dasharray="5,4"' : '';
      svg += `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" class="mm-edge"${dash} marker-end="url(#${markerId})" />`;
      svg += `<text x="${(x1 + x2) / 2}" y="${y - 7}" text-anchor="middle" class="mm-edge-label">${esc(msg.text)}</text>`;
    });

    svg += '</svg>';
    return svg;
  }

  function renderPie(lines) {
    const items = [];
    let title = '';
    for (const raw of lines) {
      const l = raw.trim();
      const tm = l.match(/^pie(?:\s+showData)?(?:\s+title\s+(.+))?$/i);
      if (tm) {
        if (tm[1]) title = tm[1].replace(/^["']|["']$/g, '');
        continue;
      }
      const tm2 = l.match(/^title\s+(.+)$/i);
      if (tm2) {
        title = tm2[1];
        continue;
      }
      const im = l.match(/^"([^"]+)"\s*:\s*([0-9]+(?:\.[0-9]+)?)$/);
      if (im) {
        items.push({ label: im[1], value: parseFloat(im[2]) });
      }
    }
    const total = items.reduce((s, it) => s + it.value, 0);
    if (!items.length || total <= 0) return '<div class="md-mermaid-empty">空饼图</div>';

    const cx = 130, cy = title ? 145 : 120, r = 90;
    const w = 440, h = title ? 265 : 240;
    let svg = `<svg class="md-mermaid-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg">`;
    if (title) {
      svg += `<text x="${w / 2}" y="26" text-anchor="middle" class="mm-pie-title">${esc(title)}</text>`;
    }
    let angle = -Math.PI / 2;
    items.forEach((it, idx) => {
      const slice = (it.value / total) * Math.PI * 2;
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(angle + slice);
      const y2 = cy + r * Math.sin(angle + slice);
      const large = slice > Math.PI ? 1 : 0;
      const color = PALETTE[idx % PALETTE.length];
      svg += `<path d="M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2} Z" fill="${color}" stroke="#fff" stroke-width="2" />`;
      const ly = (title ? 65 : 40) + idx * 24;
      const pct = ((it.value / total) * 100).toFixed(1);
      svg += `<rect x="255" y="${ly - 11}" width="13" height="13" rx="3" fill="${color}" />`;
      svg += `<text x="276" y="${ly}" class="mm-node-text">${esc(it.label)} (${pct}%)</text>`;
      angle += slice;
    });
    svg += '</svg>';
    return svg;
  }

  function render(code) {
    const lines = String(code || '').trim().split(/\r?\n/);
    if (!lines.length || !lines[0].trim()) {
      return '<div class="md-mermaid-empty">请输入 Mermaid 图表语法</div>';
    }
    const first = lines[0].trim().toLowerCase();
    if (first.startsWith('flowchart') || first.startsWith('graph')) {
      return renderFlowchart(lines);
    }
    if (first.startsWith('sequencediagram')) {
      return renderSequence(lines);
    }
    if (first.startsWith('pie')) {
      return renderPie(lines);
    }
    return `<pre class="md-mermaid-fallback">${esc(code)}</pre>`;
  }

  global.MermaidRenderer = { render };
})(typeof window !== 'undefined' ? window : globalThis);
