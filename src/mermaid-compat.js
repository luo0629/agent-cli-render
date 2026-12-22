import { parseMermaid } from 'beautiful-mermaid';
import width from 'string-width';
import { wrapSvg as wrap } from './cells.js';

const lineBreak = /<br\s*\/?>/gi;
const esc = (s) =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c],
  );

function flowCompatibility(source) {
  // A character with the same cell width keeps bracket placeholders from
  // changing text layout. Pick unused characters to preserve literal labels.
  const tokens = [];
  for (let cp = 0xe000; tokens.length < 3; cp++) {
    const ch = String.fromCharCode(cp);
    if (!source.includes(ch)) tokens.push(ch);
  }
  const [open, close, link] = tokens;
  const restore = (s) => s.replaceAll(open, '[').replaceAll(close, ']');
  const labels = source
    .replace(lineBreak, '\\n')
    .replace(/"[^"\r\n]*"/g, (s) => s.replaceAll('[', open).replaceAll(']', close));
  const markers = [];
  const normalized = [];
  const probe = [];
  for (const line of labels.split('\n')) {
    if (/^\s*(?:%%|linkStyle\s|classDef\s|class\s|style\s)/.test(line)) {
      normalized.push(line);
      probe.push(line);
      continue;
    }
    const marked = line.replace(
      /"[^"\r\n]*"|\[[^\]\r\n]*\]|\([^\)\r\n]*\)|\{[^}\r\n]*\}|\|[^|\r\n]*\||(?<=\w)-->|(?:(?<![\w-])[ox]--+[ox]?|--+[ox])(?:\|[^|\r\n]*\|)?/g,
      (part) => {
        // Without a separator the parser consumes the hyphens as part of a bare ID.
        if (part === '-->') return ' -->';
        const edge = /^([ox])?--+([ox])?(?:\|([^|]*)\|)?$/.exec(part);
        if (!edge) return part;
        const [, start, end, label = ''] = edge;
        const index = markers.push({ start, end }) - 1;
        return ` ---|${link}${index}${link}${label}| `;
      },
    );
    probe.push(marked);
    normalized.push(
      marked.replace(new RegExp(`\\|${link}\\d+${link}([^|]*)\\|`, 'g'), (_, label) =>
        label ? `|${label}|` : '',
      ),
    );
  }
  const code = normalized.join('\n');
  const graph = parseMermaid((markers.length ? probe : normalized).join('\n'));
  for (const node of graph.nodes.values()) node.label = restore(node.label);
  for (const edge of graph.edges) {
    if (!edge.label) continue;
    const marker = new RegExp(`^${link}(\\d+)${link}`).exec(edge.label);
    if (marker) {
      const { start, end } = markers[Number(marker[1])];
      edge.markerStart = start;
      edge.markerEnd = end;
    }
    edge.label = restore(marker ? edge.label.slice(marker[0].length) : edge.label) || undefined;
  }
  function restoreGroups(groups) {
    for (const group of groups) {
      group.label = restore(group.label);
      restoreGroups(group.children);
    }
  }
  restoreGroups(graph.subgraphs);
  return {
    source: code,
    changed: code !== source,
    graph,
    restore,
    decorate: (svg) => restore(markers.length ? drawFlowMarkers(svg, graph.edges) : svg),
  };
}

function drawFlowMarkers(svg, edges) {
  // Edges inside subgraphs can be emitted in a different order from the
  // input. Parallel edges between the same two nodes retain their order.
  const endpoints = new Map();
  for (const edge of edges) {
    const key = `${esc(edge.source)}:${esc(edge.target)}`;
    if (!endpoints.has(key)) endpoints.set(key, []);
    endpoints.get(key).push(edge);
  }
  const definitions = [];
  svg = svg.replace(
    /<polyline class="edge" data-from="([^"]+)" data-to="([^"]+)"[^>]*\/>/g,
    (tag, from, to) => {
      const edge = endpoints.get(`${from}:${to}`)?.shift();
      if (!edge?.markerStart && !edge?.markerEnd) return tag;
      const stroke = /\bstroke="([^"]+)"/.exec(tag)?.[1] ?? 'var(--_line)';
      let attrs = '';
      for (const [side, marker] of [
        ['start', edge.markerStart],
        ['end', edge.markerEnd],
      ]) {
        if (!marker) continue;
        const id = `flow-${marker === 'o' ? 'circle' : 'cross'}-${definitions.length}`;
        const shape =
          marker === 'o'
            ? `<circle cx="5" cy="5" r="3.25" fill="var(--bg)" stroke="${stroke}" stroke-width="1.2" />`
            : `<path d="M2 2L8 8M2 8L8 2" stroke="${stroke}" stroke-width="1.4" />`;
        // Keep the whole marker visible just outside the target or source box.
        definitions.push(
          `<marker id="${id}" refX="${side === 'end' ? 9 : 1}" refY="5" markerWidth="10" markerHeight="10" orient="auto">${shape}</marker>`,
        );
        attrs += ` marker-${side}="url(#${id})"`;
      }
      return tag.replace(/\s*\/>$/, `${attrs} />`);
    },
  );
  return svg.replace('</defs>', `${definitions.join('\n')}\n</defs>`);
}

function stateCompatibility(source) {
  const states = new Map();
  const code = source.replace(
    /^[ \t]*state[ \t]+([\w\p{L}-]+)[ \t]+<<(choice|fork|join)>>[ \t]*;?[ \t]*$/gmu,
    (_, id, type) => {
      states.set(id, type);
      return `${id} : ${id} (${type})`;
    },
  );
  if (!states.size) return { source, changed: false };
  // The underlying parser keeps the first definition of a state. Move
  // declarations within each composite to precede its transitions.
  const levels = [[]];
  const reordered = [];
  for (const line of code.split('\n')) {
    const match = /^([^:]+) : \S+ \((choice|fork|join)\)$/.exec(line);
    if (match && states.get(match[1]) === match[2]) {
      levels.at(-1).push(line);
      continue;
    }
    if (/^\s*state\s+[^\n]+\{\s*$/.test(line)) {
      levels.push([]);
      reordered.push({ line, declarations: levels.at(-1) });
    } else {
      if (/^\s*}\s*$/.test(line) && levels.length > 1) levels.pop();
      reordered.push({ line });
    }
  }
  const header = reordered.findIndex(({ line }) => /^\s*stateDiagram(?:-v2)?\s*$/.test(line));
  const normalized = reordered
    .flatMap(({ line, declarations }, i) => [line, ...(i === header ? levels[0] : (declarations ?? []))])
    .join('\n');
  return {
    source: normalized,
    changed: true,
    decorate: (svg) => drawPseudostates(svg, states, /direction\s+(?:LR|RL)\b/i.test(code)),
  };
}

function drawPseudostates(svg, states, horizontal) {
  const bounds = new Map();
  const body = svg.replace(/<g class="node" data-id="([^"]+)"[^>]*>[\s\S]*?<\/g>/g, (group, id) => {
    const kind = states.get(id);
    const box = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/.exec(group);
    if (!kind || !box) return group;
    const [x, y, w, h] = box.slice(1).map(Number);
    const cx = x + w / 2,
      cy = y + h / 2;
    const shape =
      kind === 'choice'
        ? `<polygon points="${cx},${y} ${x + w},${cy} ${cx},${y + h} ${x},${cy}" fill="var(--_node-fill)" stroke="var(--_line)" />`
        : horizontal
          ? `<rect x="${cx - 3}" y="${y}" width="6" height="${h}" fill="var(--_text)" />`
          : `<rect x="${x}" y="${cy - 3}" width="${w}" height="6" fill="var(--_text)" />`;
    if (kind !== 'choice') bounds.set(id, { x, y, w, h, cx, cy });
    return `<g class="state-${kind}" data-id="${id}"><title>${id} (${kind})</title>${shape}</g>`;
  });
  function attach(point, box) {
    if (!box) return point;
    const [x, y] = point.split(',').map(Number);
    if (horizontal && Math.abs(x - box.cx) > 3) return `${box.cx + Math.sign(x - box.cx) * 3},${y}`;
    if (!horizontal && Math.abs(y - box.cy) > 3) return `${x},${box.cy + Math.sign(y - box.cy) * 3}`;
    return point;
  }
  return body.replace(
    /(<polyline class="edge" data-from="([^"]+)" data-to="([^"]+)"[^>]*\bpoints=")([\d., -]+)/g,
    (tag, prefix, from, to, points) => {
      if (!bounds.has(from) && !bounds.has(to)) return tag;
      const coordinates = points.trim().split(/\s+/);
      coordinates[0] = attach(coordinates[0], bounds.get(from));
      coordinates[coordinates.length - 1] = attach(coordinates.at(-1), bounds.get(to));
      return prefix + coordinates.join(' ');
    },
  );
}

function classCompatibility(source) {
  const notes = [];
  const declared = new Set();
  const references = new Map();
  const generic = /^([\w\p{L}-]+)~(\w+)~$/u;
  function classId(s) {
    const m = generic.exec(s);
    if (!m) return s;
    if (!references.has(m[1])) references.set(m[1], m[2]);
    return m[1];
  }
  const code = source.split('\n').map((line) => {
    const note = /^\s*note(?:\s+for\s+(\S+))?\s+"([^"\r\n]*)"\s*;?\s*$/.exec(line);
    if (note) {
      notes.push({
        target: note[1] ? classId(note[1]) : '',
        text: note[2].replace(lineBreak, '\n').replace(/\\n/g, '\n'),
      });
      return '';
    }
    const decl = /^\s*class\s+([^\s{]+)/.exec(line);
    if (decl) {
      declared.add(generic.exec(decl[1])?.[1] ?? decl[1]);
      return line;
    }
    const relation =
      /^(\s*)(\S+)(\s+(?:"[^"]*"\s+)?(?:<\|--|<\|\.\.|\*--|o--|-->|--\*|--o|--\|>|\.\.>|\.\.\|>|<--|<\.\.?|--)\s+(?:"[^"]*"\s+)?)([^\s:]+)(.*)$/.exec(
        line,
      );
    if (relation) {
      const [, indent, from, arrow, to, label] = relation;
      return indent + classId(from) + arrow + classId(to) + label;
    }
    return line;
  });
  const inferred = [...references]
    .filter(([id]) => !declared.has(id))
    .map(([id, arg]) => `class ${id}~${arg}~`);
  const header = code.findIndex((line) => /^\s*classDiagram\s*$/.test(line));
  code.splice(header + 1, 0, ...inferred);
  const normalized = code.join('\n');
  return {
    source: normalized,
    changed: normalized !== source,
    notes,
    decorate: (svg) => (notes.length ? drawClassNotes(svg, notes) : svg),
  };
}

function drawClassNotes(svg, notes) {
  const viewport = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!viewport) return svg;
  const rows = notes.map(({ target, text }) => `${target ? `Note for ${target}: ` : 'Note: '}${text}`);
  const w = Math.max(+viewport[1], Math.min(360, 36 + Math.max(...rows.map((row) => width(row))) * 8));
  let y = +viewport[2];
  const panels = rows.map((row) => {
    const lines = wrap(row, Math.floor((Math.min(w, 580) - 36) / 8));
    const h = 16 + 18 * lines.length;
    const text = lines
      .map(
        (s, i) =>
          `<text x="20" y="${y + 21 + i * 18}" font-size="13" fill="var(--_text)">${esc(s)}</text>`,
      )
      .join('');
    const panel = `<g class="class-note"><rect x="9" y="${y}" width="${Math.min(w, 580) - 18}" height="${h}" rx="6" fill="var(--_node-fill)" stroke="var(--_line)" />${text}</g>`;
    y += h + 8;
    return panel;
  });
  return svg
    .replace(/<svg\b[^>]*>/, (tag) =>
      tag
        .replace(viewport[0], `viewBox="0 0 ${w} ${y}"`)
        .replace(/\bwidth="[^"]+"/, `width="${w}"`)
        .replace(/\bheight="[^"]+"/, `height="${y}"`),
    )
    .replace('</svg>', panels.join('\n') + '\n</svg>');
}

function sequenceCompatibility(source) {
  let number;
  let step;
  const code = source
    .split('\n')
    .map((line) => {
      const command = /^\s*autonumber(?:\s+(\d+)(?:\s+(\d+))?)?\s*;?\s*$/.exec(line);
      if (command) {
        number = +(command[1] ?? 1);
        step = +(command[2] ?? 1);
        return '';
      }
      if (number === undefined || /^\s*(?:%%|Note\s)/i.test(line)) return line;
      return line.replace(
        /^(\s*\S+?\s*--?(?:>>?|\)|x)\s*[+-]?[^:\s]+\s*:\s*)(.+)$/,
        (_, prefix, label) => {
          const numbered = `${prefix}${number}. ${label}`;
          number += step;
          return numbered;
        },
      );
    })
    .join('\n');
  return { source: code, changed: code !== source };
}

// Normalize the subset supported by the terminal's SVG and character
// renderers. Always retain the user's original text for source mode.
export function normalizeMermaid(source) {
  const kind = source
    .trimStart()
    .replace(/^(?:%%[^\n]*\n\s*)+/, '')
    .split(/[\s;]/)[0];
  if (kind === 'graph' || kind === 'flowchart') return flowCompatibility(source);
  if (/^stateDiagram(?:-v2)?$/.test(kind)) return stateCompatibility(source);
  if (kind === 'classDiagram') return classCompatibility(source);
  if (kind === 'sequenceDiagram') return sequenceCompatibility(source);
  return { source, changed: false };
}
