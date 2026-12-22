import { parseMermaid, renderMermaidASCII } from 'beautiful-mermaid';
import { fenced, pad, width, wrap, rule, roundRule } from './cells.js';
import { formatDate, parseGantt } from './gantt.js';
import { structuredDiagram } from './structured-diagrams.js';
import { normalizeMermaid } from './mermaid-compat.js';

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Beyond this point a vertical chain needs around two or more screens.
export const longChain = 25;

export function pathOrder(g) {
  if (g.nodes.size < 2 || g.edges.length !== g.nodes.size - 1 || g.subgraphs.length) return;
  const next = new Map(),
    sources = new Set(g.nodes.keys());
  for (const e of g.edges) {
    if (
      next.has(e.source) ||
      !sources.delete(e.target) ||
      !e.hasArrowEnd ||
      e.hasArrowStart ||
      e.style !== 'solid'
    )
      return;
    next.set(e.source, e);
  }
  let id = [...sources][0];
  const list = [];
  while (id && list.length < g.nodes.size) {
    const node = g.nodes.get(id);
    if (!node) return;
    const edge = next.get(id);
    list.push({ ...node, caption: edge?.label });
    id = edge?.target;
  }
  return list.length === g.nodes.size ? list : undefined;
}
const label = (node) =>
  (node.shape === 'diamond' ? '◇ ' : node.shape === 'cylinder' ? '▤ ' : '') + node.label;
function chain(list, w, limit) {
  if (list.length >= longChain) {
    const lines = [];
    let row = '';
    for (const [i, node] of list.entries()) {
      const caption = list[i - 1]?.caption;
      const step = (i ? (caption ? `─ ${caption} → ` : '→ ') : '') + label(node);
      if (row && width(row) + 1 + width(step) > w) {
        lines.push(row);
        row = '';
      }
      const parts = wrap(step, w);
      if (parts.length > 1) {
        if (row) lines.push(row);
        row = '';
        lines.push(...parts.slice(0, -1));
      }
      row += (row ? ' ' : '') + parts.at(-1);
    }
    if (row) lines.push(row);
    return lines;
  }
  const edges = 2 * width('│ ');
  const space = w - edges;
  const blocks = list.map((n) => wrap(label(n), Math.min(limit, space - (space % width('─')))));
  let size = roundRule(Math.max(6, ...blocks.flat().map((s) => width(s))));
  if (size % 2 === 0 && size < space && width('─') === 1) size++;
  const center = pad('↓', size + edges, 'center').trimEnd();
  const lines = [];
  for (const [i, block] of blocks.entries()) {
    if (i) {
      const caption = list[i - 1].caption;
      if (caption)
        for (const part of wrap(caption, w - 2)) lines.push(pad(part, size + edges, 'center').trimEnd());
      lines.push(center);
    }
    lines.push(
      '╭' + rule(size + 2) + '╮',
      ...block.map((s) => '│ ' + pad(s, size, 'center') + ' │'),
      '╰' + rule(size + 2) + '╯',
    );
  }
  return lines;
}
// A narrow adjacency drawing is safer than cropping a branch, cycle or edge label.
function branches(g, w, limit) {
  const lines = [],
    numbers = new Map([...g.nodes.keys()].map((id, i) => [id, i + 1]));
  const add = (prefix, value) =>
    lines.push(
      ...wrap(value, Math.min(limit, w - width(prefix))).map(
        (s, i) => (i ? ' '.repeat(width(prefix)) : prefix) + s,
      ),
    );
  const group = (s, depth) => {
    const names = s.nodeIds
      .map((id) => numbers.get(id))
      .filter(Boolean)
      .map((n) => '#' + n)
      .join(' ');
    add('  '.repeat(Math.min(depth, 3)) + '▸ ', s.label + '  ' + names);
    for (const child of s.children) group(child, depth + 1);
  };
  g.subgraphs.forEach((s) => group(s, 0));
  for (const node of g.nodes.values()) {
    add(`#${numbers.get(node.id)}  `, label(node));
    const connections = g.edges.filter((e) => e.source === node.id);
    for (const [i, edge] of connections.entries()) {
      const line = edge.style === 'dotted' ? '┄' : edge.style === 'thick' ? '━' : '─';
      const lead =
        '  ' +
        (i === connections.length - 1 ? '└' : '├') +
        (edge.markerStart === 'x'
          ? '×'
          : edge.markerStart === 'o'
            ? '○'
            : edge.hasArrowStart
              ? '◀'
              : line) +
        line +
        (edge.markerEnd === 'x' ? '×' : edge.markerEnd === 'o' ? '○' : edge.hasArrowEnd ? '▶' : line) +
        ' ';
      add(
        lead,
        (edge.label ? edge.label + ' → ' : '') +
          `#${numbers.get(edge.target)}  ` +
          g.nodes.get(edge.target).label,
      );
    }
  }
  return lines;
}
// The library sizes characters by JS length. Use equal-cell-width placeholders
// for wide graphemes so that restoring them does not move any connectors.
function stateSummary(src, w, limit) {
  const graph = parseMermaid(src);
  const groups = [...graph.subgraphs];
  const named = new Map();
  for (const group of groups) {
    named.set(group.id, group.label);
    groups.push(...group.children);
  }
  for (const edge of graph.edges) {
    for (const id of [edge.source, edge.target]) {
      if (!graph.nodes.has(id)) graph.nodes.set(id, { id, label: named.get(id) ?? id });
    }
  }
  for (const node of graph.nodes.values()) {
    if (node.shape === 'state-start') node.label = '● Start';
    if (node.shape === 'state-end') node.label = '◉ End';
  }
  return branches(graph, w, limit);
}

function characterGraph(src, w) {
  if (src.length > 3000 || src.split('\n').length > 60) return;
  // The ASCII renderer prints only the bottom axis title. Keep the range and category labels.
  const chart = /^\s*xychart(?:-beta)?\b(.*)/.exec(src);
  if (chart) {
    const omitted = /\bhorizontal\b/i.test(chart[1]) ? 'x' : 'y';
    src = src.replace(/^[ \t]*([xy])-axis[ \t]+"[^"\n]*"/gm, (title, axis) =>
      axis === omitted ? axis + '-axis ""' : title,
    );
  }
  const chars = new Map();
  const substitutions = new Map();
  const singleCell = new Set();
  const suffixes = '0123456789abcdefghijklmnopqrstuvwxyz';
  let id = 0;
  const proxy = Array.from(graphemes.segment(src), ({ segment }) => {
    if (/^[\x00-\x7f]$/.test(segment)) return segment;
    const cells = width(segment);
    if (cells === 1 && segment.length === 1) {
      singleCell.add(segment);
      return segment;
    }
    if (cells !== 2) throw Error('unsupported display width');
    // Chart labels can overlap or be clipped. Verify every occurrence in
    // charts, while keeping repeated node and actor identifiers stable.
    if (!chart && substitutions.has(segment)) return substitutions.get(segment);
    let code;
    do {
      if (id >= 26 * suffixes.length) throw Error('too many symbols');
      // Disjoint prefixes and suffixes avoid splitting adjacent tokens.
      code =
        String.fromCharCode(65 + Math.floor(id / suffixes.length)) + suffixes[id++ % suffixes.length];
    } while (src.includes(code));
    chars.set(code, segment);
    substitutions.set(segment, code);
    return code;
  }).join('');
  const draw = (useAscii) =>
    renderMermaidASCII(proxy, {
      useAscii,
      colorMode: 'none',
      paddingX: 3,
      paddingY: 2,
      boxBorderPadding: 1,
    });
  let output = draw(false);
  // The library positions connectors on a single-cell grid. Expand the
  // grid, keeping labels intact, before replacing the two-letter proxies.
  if (output.split('\n').some((row) => width(row) > row.length)) {
    const expanded = output.replace(
      /[─-╿█·◆▶◀▲▼]| +|[^ \n─-╿█·◆▶◀▲▼]+(?: [^ \n─-╿█·◆▶◀▲▼]+)*/g,
      (run) => pad(run, 2 * run.length, 'center'),
    );
    output = expanded.split('\n').every((line) => width(line.trimEnd()) <= w) ? expanded : draw(true);
  }
  const keys = [...chars.keys()];
  const restored = keys.length
    ? output.replace(new RegExp(keys.join('|'), 'g'), (s) => chars.get(s))
    : output;
  const lines = restored
    .trimEnd()
    .split('\n')
    .map((s) => s.trimEnd());
  if (
    !lines.length ||
    lines.length > 240 ||
    !restored.trim() ||
    lines.some((s) => width(s) > w) ||
    [...chars.values(), ...singleCell].some((ch) => !restored.includes(ch))
  )
    return;
  return lines;
}
function flow(src, w, cfg) {
  if (/@\{|^\s*click\s/im.test(src)) return;
  const compatible = normalizeMermaid(src.replace(/\r\n/g, '\n'));
  const g = compatible.graph;
  if (
    !g.nodes.size ||
    g.nodes.size > 160 ||
    g.edges.length > 240 ||
    g.edges.some((e) => !g.nodes.has(e.source) || !g.nodes.has(e.target))
  )
    return;
  const count = (compatible.source.replace(/\[[^\]\n]*\]/g, '').match(/-->|-\.->|==>|---/g) || [])
    .length;
  if (count > g.edges.length) return;
  const list = pathOrder(g),
    nodes = [...g.nodes.values()];
  const max = Math.max(...nodes.map((n) => width(label(n))));
  const horizontal = ['LR', 'RL'].includes(g.direction);
  const long =
    horizontal &&
    (g.edges.length >= 4 || nodes.reduce((v, n) => v + width(label(n)) + 4, 0) + g.edges.length * 8 > w);
  const custom =
    g.subgraphs.length > 0 ||
    g.nodes.size > 16 ||
    g.edges.length > 24 ||
    nodes.some((n) => !['rectangle', 'diamond', 'stadium'].includes(n.shape)) ||
    /\b(classDef|style|linkStyle|class)\s|:::|==>/.test(src);
  if (cfg.mermaid === 'native') {
    const rotated = long
      ? src.replace(
          /^(\s*(?:graph|flowchart)\s+)(RL|LR)\b/im,
          (_, a, d) => a + (d === 'LR' ? 'TD' : 'BT'),
        )
      : src;
    return {
      native: rotated.replace(/\[([^\[\]"\n<>]+)\]/g, (whole, value) =>
        width(value) <= cfg.nodeWidth
          ? whole
          : '[' + wrap(value, Math.min(38, cfg.nodeWidth, w - 8)).join('<br/>') + ']',
      ),
    };
  }
  if (
    cfg.mermaid === 'auto' &&
    !cfg.compactFallback &&
    !compatible.changed &&
    !/\p{RGI_Emoji}/v.test(src) &&
    cfg.diagramSource !== 'below' &&
    !long &&
    !custom &&
    max <= Math.min(cfg.nodeWidth, w - 12) &&
    g.edges.length * 2 + max + 12 <= w &&
    g.nodes.size < 5
  )
    return;
  if (list) return chain(list, w, cfg.nodeWidth);
  if (
    !g.edges.some((edge) => edge.markerStart || edge.markerEnd) &&
    g.nodes.size <= 18 &&
    g.edges.length <= 28 &&
    !src.includes('&') &&
    !g.subgraphs.length &&
    !/\b(RL|BT)\b/.test(src)
  ) {
    try {
      const art = characterGraph(
        long ? compatible.source.replace(/^(\s*(?:flowchart|graph) +)LR\b/m, '$1TD') : compatible.source,
        w,
      );
      if (art) {
        const restored = art.map(compatible.restore);
        const lines = restored.join('\n');
        if (
          [...nodes.map((n) => n.label), ...g.edges.map((e) => e.label).filter(Boolean)].every((s) =>
            s.split('\n').every((part) => lines.includes(part)),
          )
        )
          return restored;
      }
    } catch {
      /* use labeled drawing below */
    }
  }
  return branches(g, w, cfg.nodeWidth);
}
function pie(lines, w) {
  const header = lines.shift().replace(/^pie\s*(?:showData\s*)?(?:title\s*)?/i, '');
  const result = header ? wrap(header, w) : [],
    parts = [];
  for (const row of lines) {
    if (/^title\s/.test(row)) {
      result.push(...wrap(row.slice(6), w));
      continue;
    }
    const m = /^"([^"]+)"\s*:\s*(\d+(?:\.\d+)?)\s*;?$/.exec(row);
    if (!m) return;
    parts.push([m[1], Number(m[2])]);
  }
  const total = parts.reduce((a, [, v]) => a + v, 0);
  if (!Number.isFinite(total) || total <= 0) return;
  for (const [name, num] of parts) {
    const ratio = num / total;
    result.push(
      ...wrap(`${name}  ${num}  (${(100 * ratio).toFixed(1)}%)`, w),
      '█'.repeat(Math.round(Math.floor(Math.min(w, 40) / width('█')) * ratio)),
    );
  }
  return result;
}
function mindmap(lines, w) {
  const levels = [],
    out = [];
  for (const row of lines.slice(1)) {
    const depth = row.match(/^\s*/)[0].length;
    while (levels.length && depth <= levels.at(-1)) levels.pop();
    const indent = '  '.repeat(Math.min(levels.length, Math.floor((w - 8) / 2)));
    const name = row.trim().replace(/^(?:\w+)?\(\((.+)\)\)$/, '$1');
    const prefix = levels.length ? '└─' : '◆ ';
    out.push(
      ...wrap(name, w - indent.length - width(prefix)).map(
        (s, i) => indent + (i ? ' '.repeat(width(prefix)) : prefix) + s,
      ),
    );
    levels.push(depth);
  }
  return out;
}
function gantt(rows, w) {
  const chart = parseGantt(rows.join('\n'));
  if (!chart) return ganttList(rows, w);
  const { title, rangeMin, rangeMax, axisFormat } = chart;
  const out = title ? wrap(title, w) : [];
  const indent = ' '.repeat(Math.min(width('  ├─ '), Math.max(0, w - 12)));
  const unit = Math.max(width('█'), width('·'), width('◆'));
  const slots = Math.floor(Math.min(36, Math.max(12, w - 8), w) / unit);
  const track = slots * unit;
  const column = (day) => Math.round(((day - rangeMin) / (rangeMax - rangeMin)) * slots);
  const empty = '·'.repeat(unit / width('·'));
  const filled = '█'.repeat(unit / width('█'));
  let first = formatDate(rangeMin, axisFormat),
    last = formatDate(rangeMax, axisFormat);
  const compact = width(first) + width(last) + 1 > track;
  if (compact) {
    first = formatDate(rangeMin, '%m-%d');
    last = formatDate(rangeMax, '%m-%d');
  }
  const gap = Math.max(1, track - width(first) - width(last));
  out.push(...wrap(indent + first + ' '.repeat(gap) + last, w));

  for (const { section, label, start, end, milestone } of chart.rows) {
    if (section) {
      out.push(...wrap('▸ ' + label, w));
      continue;
    }
    const from = Math.min(slots - 1, column(start));
    const to = milestone ? from + 1 : Math.max(from + 1, column(end));
    const bar =
      empty.repeat(from) +
      (milestone ? pad('◆', unit) : filled.repeat(to - from)) +
      empty.repeat(slots - to);
    let format = axisFormat;
    if (format === '%Y-%m-%d') {
      if (!Number.isInteger(start) || !Number.isInteger(end)) format = '%m-%d %H:%M';
      else if (compact) format = '%m-%d';
    }
    const range = formatDate(start, format) + (milestone ? '' : '..' + formatDate(end, format));
    out.push(...wrap('  ├─ ' + label + '  ' + range, w), indent + bar);
  }
  return out;
}

function ganttList(rows, w) {
  const out = [];
  let hasTask = false;
  for (const s of rows.slice(1)) {
    if (/^(?:dateFormat|axisFormat|excludes|todayMarker|weekday)\b/i.test(s)) continue;
    if (/^title\s/i.test(s)) out.push(...wrap(s.slice(6), w));
    else if (/^section\s/i.test(s)) out.push(...wrap('▸ ' + s.slice(8), w));
    else if (s.includes(':')) {
      const k = s.indexOf(':');
      out.push(
        ...wrap('  ├─ ' + s.slice(0, k).trim(), w),
        ...wrap(' '.repeat(width('  ├─ ')) + s.slice(k + 1).trim(), w),
      );
      hasTask = true;
    } else out.push(...wrap(s, w));
  }
  return hasTask ? out : undefined;
}
export function diagram(source, w, cfg, original) {
  if (
    cfg.mermaid === 'off' ||
    source.length > 16384 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(source)
  )
    return original;
  try {
    const sourceBlock = () => fenced(source.split(/\r?\n/));
    if (cfg.diagramSource === 'only') return sourceBlock();
    const displayed = (result) =>
      cfg.diagramSource === 'below' ? result + '\n\n' + sourceBlock() : result;
    const clean = source.split(/\r?\n/).filter((s) => s.trim() && !/^\s*%%/.test(s));
    if (!clean.length || clean.length > 160) return original;
    const lineLimit = /^\s*(?:flowchart|graph)\b/.test(clean[0]) ? 6000 : 1500;
    if (clean.some((s) => s.length > lineLimit)) return original;
    const rows = clean.map((s) => s.trim());
    const kind = rows[0].split(/[\s;]/)[0];
    if (cfg.picture && cfg.mermaid === 'auto') {
      try {
        const image = cfg.picture(clean.join('\n'), w);
        if (image) return displayed(image);
      } catch {
        /* Raster errors must not disable the character renderer. */
      }
    }
    let result;
    if (['graph', 'flowchart'].includes(kind)) result = flow(source, w, cfg);
    else if (cfg.mermaid === 'native') return original;
    else if (kind === 'pie') result = pie(rows, w);
    else if (kind === 'mindmap') result = mindmap(clean, w);
    else if (kind.toLowerCase() === 'gantt') result = gantt(rows, w);
    else if (
      /^(sequenceDiagram|classDiagram|erDiagram|stateDiagram(?:-v2)?|xychart(?:-beta)?)$/.test(kind)
    ) {
      const compatible = normalizeMermaid(clean.join('\n'));
      result =
        compatible.changed && /^stateDiagram/.test(kind)
          ? stateSummary(compatible.source, w, cfg.nodeWidth)
          : characterGraph(compatible.source, w);
      if (compatible.notes?.length && (result || /^classDiagram\s*$/.test(compatible.source))) {
        const notes = compatible.notes.flatMap(({ target, text }) =>
          wrap(`${target ? `Note for ${target}: ` : 'Note: '}${text}`, w),
        );
        result = result?.length ? [...result, '', ...notes] : notes;
      }
    } else result = structuredDiagram(clean, w);
    if (result?.native) return displayed(original.replace(source, () => result.native));
    return result?.length && result.every((s) => width(s) <= w) ? displayed(fenced(result)) : original;
  } catch {
    return original;
  }
}
