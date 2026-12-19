import { appearance, barFill, nodePalette } from './appearance.js';
import { Resvg } from '@resvg/resvg-js';
import sixel from 'sixel';
import { renderMermaidSVG, parseMermaid } from 'beautiful-mermaid';
import { retryLayout } from './flow-layout.js';
import { pathOrder } from './diagrams.js';
import { width, wrap } from './cells.js';

// Use the host font database, including its fallback faces for mixed scripts.
const font = 'sans-serif';
const systemFonts = { loadSystemFonts: true };
let hasFonts;
export function fontsAvailable() {
  // A fontless host silently produces empty labels instead of a render error.
  const probe = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><text font-family="${font}" y="20">A</text></svg>`;
  return (hasFonts ??= !!new Resvg(probe, { font: systemFonts }).innerBBox()?.width);
}
const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function canvas(w, h, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
}
// Keep LR chains left-to-right on every row. Wrap labels before sacrificing
// columns, then choose the fewest balanced rows with readable text.
function workflow(list, colors) {
  const labels = list.map(({ label }) => {
    const size = width(label);
    if (size <= 10) return [label];
    const half = Math.ceil(size / 2);
    const lines = wrap(label, half);
    return lines.length <= 2 ? lines : wrap(label, half + 2);
  });
  const box = Math.max(72, Math.ceil(Math.max(...labels.flat().map((line) => width(line))) * 8.4) + 18);
  const h = 20 * Math.max(...labels.map((lines) => lines.length)) + 16;
  const dx = box + 26,
    dy = h + 34;
  function layout(limit, height, zoom) {
    let best;
    for (let rows = 1; rows <= list.length; rows++) {
      const cols = Math.ceil(list.length / rows);
      if (Math.ceil(list.length / cols) !== rows) continue;
      const w = cols * dx - 10,
        total = rows * dy - 18;
      const scale = Math.min(limit / w, height / total);
      if (!best || scale > best.scale) best = { cols, w, total, scale };
      if (scale >= Math.max(0.8, zoom)) break;
    }
    if (best.scale < 0.8) return;
    const { cols, w, total } = best;
    let body = '';
    const arrow = `fill="none" stroke="${colors._arrow}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"`;
    for (const [i, lines] of labels.entries()) {
      const col = i % cols,
        x = 8 + col * dx,
        y = 8 + Math.floor(i / cols) * dy;
      const cx = x + box / 2,
        cy = y + h / 2;
      const last = i === labels.length - 1;
      const [fill, stroke, text] = last ? colors.success : i === 0 ? colors.start : colors.step;
      body += `<rect x="${x}" y="${y}" width="${box}" height="${h}" rx="10" fill="${fill}" stroke="${stroke}"/>`;
      for (const [j, line] of lines.entries()) {
        const baseline = cy + 6 + 20 * (j - (lines.length - 1) / 2);
        body += `<text x="${cx}" y="${baseline}" font-size="16" font-weight="500" text-anchor="middle" fill="${text}">${xml(line)}</text>`;
      }
      if (last) continue;
      if (col < cols - 1) {
        body += `<path d="M${x + box + 5} ${cy}h16 m-5 -5l5 5 -5 5" ${arrow}/>`;
      } else {
        // The return connector stays entirely in the gap between rows.
        const turn = cols === 1 ? 'v26' : `v6 q0 7 -7 7 H${8 + box / 2 + 7} q-7 0 -7 7 v6`;
        body += `<path d="M${cx} ${y + h + 4}${turn} m-5 -5l5 5 5 -5" ${arrow}/>`;
      }
    }
    return finishVector(canvas(w, total, body), colors);
  }
  return { layout };
}
// A compact indented tree; indentation must resolve to exactly one parent.
function mindTree(src, colors) {
  const stack = [];
  let body = '',
    right = 0,
    y = 20;
  for (const line of src.trimEnd().split('\n').slice(1)) {
    const depth = line.match(/^\s*/)[0].replaceAll('\t', '    ').length;
    while (stack.length && stack.at(-1).depth >= depth) stack.pop();
    if ((!stack.length && body) || stack.length > 8) return;
    const label = line
      .trim()
      .replace(/^(?:\w+)?(?:\(\((.+)\)\)|\[(.+)\]|\((.+)\))$/, (_, a, b, c) => a || b || c);
    if (!label || /^(?:class|::)/.test(label) || width(label) > 46) return;
    const x = 12 + stack.length * 30,
      w = width(label) * 9 + 24;
    const [bg, stroke, fg] = stack.length ? colors.step : colors.start;
    const parent = stack.at(-1);
    if (parent)
      body += `<path d="M${x - 15} ${parent.y + 13} V${y} H${x}" fill="none" stroke="${colors._line}"/>`;
    body += `<rect x="${x}" y="${y - 13}" width="${w}" height="26" rx="7" fill="${bg}" stroke="${stroke}"/><text x="${x + 10}" y="${y + 5}" fill="${fg}" font-size="14">${xml(label)}</text>`;
    stack.push({ depth, y });
    right = Math.max(right, x + w);
    y += 34;
  }
  if (body) return canvas(right + 12, y - 12, body);
}

// Only draw dates that can be represented exactly. Business calendars,
// multiple dependencies, milestones etc. retain their structured text.
function timeline(src, colors) {
  const dates = new Map(),
    rows = [];
  const day = (s) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return;
    const t = Date.parse(s + 'T00:00:00Z');
    if (Number.isFinite(t) && new Date(t).toISOString().startsWith(s)) return t / 86400000;
  };
  let min = Infinity,
    max = -Infinity,
    left = 90;
  for (const line of src.trim().split('\n').slice(1)) {
    const s = line.trim();
    if (/^dateFormat\s+YYYY-MM-DD$/.test(s)) continue;
    if (/^(title|section)\s+/.test(s)) {
      const label = s.slice(s.indexOf(' ') + 1);
      if (width(label) > 42) return;
      rows.push({ label });
      continue;
    }
    const m = /^([^:]+):(.+)$/.exec(s);
    if (!m) return;
    const label = m[1].trim(),
      fields = m[2].split(',').map((x) => x.trim());
    let color = colors.step[1];
    while (['active', 'done', 'crit'].includes(fields[0]))
      color = colors[{ active: 'start', done: 'success', crit: 'error' }[fields.shift()]][1];
    const id = fields.length === 3 ? fields.shift() : undefined;
    if (fields.length !== 2 || (id !== undefined && (!/^[\w-]+$/.test(id) || dates.has(id)))) return;
    const [a, b] = fields;
    const start = a.startsWith('after ') ? dates.get(a.slice(6)) : day(a);
    const end = /^\d{1,4}d$/.test(b) ? start + Number(b.slice(0, -1)) : day(b);
    if (!(end > start) || end > 2932896) return;
    if (id) dates.set(id, end);
    min = Math.min(min, start);
    max = Math.max(max, end);
    left = Math.max(left, width(label) * 9 + 22);
    rows.push({ label, start, end, color });
  }
  if (!Number.isFinite(min) || max - min > 3650) return;
  const iso = (t) => new Date(t * 86400000).toISOString().slice(0, 10);
  const span = 280,
    unit = span / (max - min);
  let body = `<g font-size="13" fill="${colors._text}"><text x="${left}" y="20">${iso(min)}</text><text x="${left + span}" y="20" text-anchor="end">${iso(max)}</text>`;
  for (const [i, { label, start, end, color }] of rows.entries()) {
    const y = 45 + 26 * i;
    body += `<text x="10" y="${y}" font-weight="${color ? 400 : 700}">${xml(label)}</text>`;
    if (color)
      body += `<rect x="${left}" y="${y - 12}" width="${span}" height="14" rx="4" fill="${colors['_node-fill']}"/><rect x="${left + (start - min) * unit}" y="${y - 12}" width="${(end - start) * unit}" height="14" rx="4" fill="${color}"/>`;
  }
  return canvas(left + span + 12, 34 + rows.length * 26, body + '</g>');
}

function pie(src, colors) {
  const [header, ...lines] = src.split(/\r?\n/).map((s) => s.trim());
  let title = header.replace(/^pie\s*(?:showData\s*)?(?:title\s*)?/i, '');
  if (lines[0]?.startsWith('title ')) title = lines.shift().slice(6);
  const slices = lines.map((s) => /^"([^"]+)"\s*:\s*(\d+(?:\.\d+)?)\s*;?$/.exec(s));
  if (!slices.length || slices.length > 8 || slices.some((m) => !m)) return;
  const total = slices.reduce((v, m) => v + Number(m[2]), 0);
  if (!Number.isFinite(total) || !total) return;
  const palette = [
    '#2563eb',
    '#0d9488',
    '#d97706',
    '#9333ea',
    '#e11d48',
    '#0891b2',
    '#65a30d',
    '#475569',
  ];
  let body = `<text x="18" y="26" font-size="16" font-weight="600" fill="${colors.fg}">${xml(title)}</text>`;
  const point = (a) => `${98 + 78 * Math.sin(a)} ${128 - 78 * Math.cos(a)}`;
  let angle = 0;
  slices.forEach(([, name, value], i) => {
    const ratio = Number(value) / total,
      end = angle + ratio * 2 * Math.PI,
      y = 128 + (i - (slices.length - 1) / 2) * 23;
    if (ratio === 1) body += `<circle cx="98" cy="128" r="78" fill="${palette[i]}"/>`;
    else if (ratio)
      body += `<path d="M98 128 L${point(angle)} A78 78 0 ${ratio > 0.5 ? 1 : 0} 1 ${point(end)} Z" fill="${palette[i]}" stroke="${colors.bg}"/>`;
    body += `<circle cx="205" cy="${y}" r="5" fill="${palette[i]}"/><text x="218" y="${y + 4}" font-size="13" fill="${colors._text}">${xml(name)}  ${value} (${(ratio * 100).toFixed(1)}%)</text>`;
    angle = end;
  });
  return canvas(
    Math.max(380, width(title) * 9 + 36, ...slices.map((m) => 310 + 8 * (width(m[1]) + m[2].length))),
    230,
    body,
  );
}
function curved(line, attrs, points, tail) {
  const pts = points.split(' ').map((p) => p.split(',').map(Number));
  if (pts.length < 3 || pts.some((p) => p.length !== 2 || !p.every(Number.isFinite))) return line;
  function bend([x, y], [u, v]) {
    const k = Math.min(0.45, 8 / Math.hypot(u - x, v - y));
    return `${x + (u - x) * k},${y + (v - y) * k}`;
  }
  let d = `M${pts[0]}`;
  for (let i = 1; i < pts.length - 1; i++)
    d += ` L${bend(pts[i], pts[i - 1])} Q${pts[i]} ${bend(pts[i], pts[i + 1])}`;
  return `<path ${attrs}d="${d} L${pts.at(-1)}"${tail}>`;
}
// Scope paint changes to graphics attributes, never to label content.
// Trim each corner along its two incident edges. Keep the original vertices
// as control points so the arrow anchors remain on the diamond outline.
function softDiamond(tag, points, attrs) {
  const corners = points
    .trim()
    .split(/\s+/)
    .map((p) => p.split(',').map(Number));
  if (corners.length !== 4 || corners.some((p) => p.length !== 2 || !p.every(Number.isFinite)))
    return tag;
  const along = ([x, y], [u, v]) => `${x + (u - x) * 0.085},${y + (v - y) * 0.085}`;
  let d = '';
  for (const [i, p] of corners.entries()) {
    d += `${i ? ' L' : 'M'}${along(p, corners[(i + 3) % 4])} Q${p} ${along(p, corners[(i + 1) % 4])}`;
  }
  return `<path d="${d} Z"${attrs}>`;
}
function styleFlow(svg, graph, colors) {
  return svg.replace(/<g class="(node|edge-label)" [^>]*>[\s\S]*?<\/g>/g, (group, kind) => {
    const id = /data-id="([^"]+)"/.exec(group)?.[1];
    const shape = /data-shape="([^"]+)"/.exec(group)?.[1];
    if (kind === 'edge-label') return group.replace('rx="2" ry="2"', 'rx="14" ry="14"');
    const style = {
      ...graph.classDefs.get(graph.classAssignments.get(id)),
      ...graph.nodeStyles.get(id),
    };
    if (shape === 'diamond') group = group.replace(/<polygon points="([\d., -]+)"([^>]*)>/, softDiamond);
    const paint = nodePalette(shape, style, colors);
    group = group
      .replaceAll('rx="0" ry="0"', 'rx="7" ry="7"')
      .replace('stroke-width="0.75"', 'stroke-width="1"');
    const [fill, stroke, text] = paint;
    return group.replace(/<(rect|ellipse|circle|polygon|path|text)\b[^>]*>/g, (tag, element) => {
      if (element === 'text') return tag.replace(/ fill="[^"]+"/, ` fill="${text}"`);
      return tag
        .replace(/ fill="(?!none")[^"]+"/, ` fill="${fill}"`)
        .replace(/ stroke="[^"]+"/, ` stroke="${stroke}"`);
    });
  });
}
// Materialize the chart's CSS as presentation attributes before finishVector strips styles.
function styleXYChart(svg, colors) {
  const labels = {
    grid: { fill: colors['_inner-stroke'], stroke: 'none', opacity: 0.65 },
    label: { fill: colors['_text-muted'] },
    'axis-title': { fill: colors['_text-sec'] },
    title: { fill: colors._text },
  };
  const series = colors.chart.map((stroke) => {
    const line = { fill: 'none', stroke, 'stroke-width': 2.5, 'stroke-linecap': 'round' };
    return {
      bar: { fill: barFill(stroke, colors), stroke, 'stroke-width': 1.5 },
      'legend-line': line,
      line: { ...line, 'stroke-linejoin': 'round' },
      'line-shadow': { ...line, 'stroke-linejoin': 'round', 'stroke-width': 5, opacity: 0.14 },
      dot: { fill: stroke, stroke: colors.bg, 'stroke-width': 2 },
    };
  });
  return svg.replace(
    /<(?:circle|path|rect|line|text)\b[^>]* class="xychart-([\w-]+)(?: xychart-color-(\d+))?"[^>]*>/g,
    (tag, role, index) => {
      const attrs = index === undefined ? labels[role] : series[index % series.length][role];
      if (!attrs) return tag;
      const paint = Object.entries(attrs)
        .filter(([key]) => !tag.includes(` ${key}="`))
        .map(([key, value]) => ` ${key}="${value}"`)
        .join('');
      return tag.replace(/\/?>$/, paint + '$&');
    },
  );
}

export function vector(src, colors = appearance('light')) {
  // Only render generated, self-contained vector primitives. No user SVGs, resources or CSS.
  if (
    src.length > 6000 ||
    src.split('\n').length > 90 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]|@\{|^\s*click\s|url\s*\(|<\/?[a-z]|@import/im.test(src)
  )
    return;
  const kind = src.trim().split(/[\s;]/)[0];
  let svg, flow;
  if (kind === 'mindmap') svg = mindTree(src, colors);
  else if (kind === 'gantt') svg = timeline(src, colors);
  else if (kind === 'pie') svg = pie(src.trim(), colors);
  else {
    if (
      !/^(?:graph|flowchart|sequenceDiagram|stateDiagram(?:-v2)?|classDiagram|erDiagram|xychart(?:-beta)?)$/.test(
        kind,
      )
    )
      return;
    if (kind === 'graph' || kind === 'flowchart') {
      const graph = parseMermaid(src);
      const edges = src.replace(/\[[^\]\n]*\]/g, '').match(/-->|-\.->|==>|---/g) || [];
      if (
        !graph.nodes.size ||
        graph.nodes.size > 60 ||
        graph.edges.length > 90 ||
        edges.length > graph.edges.length
      )
        return;
      const list = pathOrder(graph);
      if (
        list?.length >= 5 &&
        graph.direction === 'LR' &&
        list.every((n) => n.shape === 'rectangle' && !n.caption) &&
        !/(?:style|classDef|linkStyle)\s|:::/.test(src)
      )
        return workflow(list, colors);
      flow = graph;
    }
    const layout = (code) =>
      renderMermaidSVG(code, { padding: 9, nodeSpacing: 34, layerSpacing: 22, font });
    svg = layout(src);
    if (flow) svg = styleFlow(retryLayout(flow, svg, layout), flow, colors);
    else if (/^xychart(?:-beta)?$/.test(kind)) svg = styleXYChart(svg, colors);
  }
  return finishVector(svg, colors, flow);
}
function finishVector(svg, colors, flow) {
  if (!svg) return;
  svg = svg
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/\sstyle="[^"]*"/g, '')
    .replace(/<svg /, `<svg font-family="${font}" `)
    .replace(/var\(--([\w-]+)\)/g, (_, name) => colors[name] || '#526786')
    .replaceAll('rx="0" ry="0"', 'rx="9" ry="9"')
    .replace(/<polyline (class="edge" [^>]*?)points="([\d,. -]+)"([^>]*)>/g, curved);
  if (
    svg.length > 250000 ||
    /<(?:image|use|foreignObject|script|style)\b|\bhref\s*=|url\((?!#)|<!/i.test(svg)
  )
    return;
  const match = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  if (!match || !match.slice(1).every((n) => +n > 0 && +n <= 12000)) return;
  const v = { svg, width: +match[1], height: +match[2], background: colors.bg, fontSize: 13 };
  // Only flat, single-line decision charts have predictable vertical padding.
  // Preserve circles, subgraphs, multiline labels and custom geometry as-is.
  if (
    flow &&
    !flow.subgraphs.length &&
    ['TD', 'TB'].includes(flow.direction) &&
    !/<tspan\b|<text [^>]*transform=/.test(svg)
  ) {
    const nodes = [...flow.nodes.values()];
    const diamonds = nodes.filter((n) => n.shape === 'diamond').length;
    if (
      diamonds &&
      nodes.every((n) => ['rectangle', 'rounded', 'stadium', 'diamond'].includes(n.shape))
    ) {
      return { ...v, decisions: diamonds, fontSize: 14 };
    }
  }
  return v;
}

// Collapse empty vertical space in tall diamonds, not the text or the
// neighbouring process boxes. Map shared coordinates identically on all
// paths, including the ends of return arrows. Only used for flat TD charts.
function compactFlow(v, viewport) {
  const bands = [];
  for (const [, group] of v.svg.matchAll(/<g class="node" [^>]*data-shape="diamond">([\s\S]*?)<\/g>/g)) {
    const ys = [...group.matchAll(/Q[\d.]+,([\d.]+)/g)].map((m) => +m[1]);
    if (ys.length === 4) bands.push([Math.min(...ys), Math.max(...ys)]);
  }
  const spans = [];
  for (const [top, bottom] of bands.sort((a, b) => a[0] - b[0])) {
    const prev = spans.at(-1);
    if (prev && prev[1] >= top) prev[1] = Math.max(bottom, prev[1]);
    else spans.push([top, bottom]);
  }
  const roomy = Math.min(1, Math.max(0, (viewport - 400) / 500));
  const normal = v.decisions === 1 ? 0.77 : 0.63 + 0.065 * roomy;
  const tight = v.decisions === 1 ? 0.65 : 0.29 + 0.06 * roomy;
  function at(y) {
    let offset = 0;
    for (const [a, b] of spans) offset += Math.max(0, Math.min(y, b) - a);
    return y * normal - offset * (normal - tight);
  }
  const height = at(v.height);
  const svg = v.svg
    .replace(/<(?:path|polyline|rect|text)\b[^>]*>/g, (tag) => {
      if (tag.startsWith('<text '))
        return tag
          .replace(/ y="([\d.]+)"/, (_, y) => ` y="${at(+y)}"`)
          .replace('font-size="13"', 'font-size="14"')
          .replace('font-size="11"', 'font-size="12"');
      if (tag.startsWith('<rect '))
        return tag.replace(/ y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/, (_, y, w, h) => {
          const center = at(+y + +h / 2);
          const size = Math.max(+h > 32 ? 23 : 17, at(+y + +h) - at(+y));
          return ` y="${center - size / 2}" width="${w}" height="${size}"`;
        });
      return tag.replace(
        / (points|d)="([^"]+)"/,
        (_, key, coords) => ` ${key}="${coords.replace(/,([\d.]+)/g, (_, y) => ',' + at(+y))}"`,
      );
    })
    .replace(
      /<svg [^>]+>/,
      `<svg xmlns="http://www.w3.org/2000/svg" font-family="${font}" viewBox="0 0 ${v.width} ${height}" width="${v.width}" height="${height}">`,
    );
  return { ...v, svg, height };
}

export function raster(
  v,
  maxWidth,
  maxHeight,
  zoom = 1,
  cellHeight = 20,
  viewport = maxHeight,
  density = 1,
) {
  if (!v.bitmap && (!v.ink || v.hasText) && !fontsAvailable()) return;
  const limit = Math.min(1440, maxWidth);
  const height = Math.min(1920, maxHeight);
  const chain = !!v.layout;
  if (chain) {
    v = v.layout(limit, Math.min(height, viewport), zoom) ?? v.layout(limit, height, zoom);
    if (!v) return;
  }
  if (v.decisions) v = compactFlow(v, viewport);
  // Match the terminal body type instead of filling the whole screen. A
  // chart may exceed the preferred area only to keep labels legible. The
  // physical width and the already reserved rows remain hard boundaries.
  const em = cellHeight / (chain ? 16 : v.fontSize);
  const preferred = Math.min(
    v.ink ? em : 0.81 * em,
    (chain ? limit : limit * 0.78) / v.width,
    viewport / v.height,
  );
  const scale = v.bitmap
    ? Math.min(zoom, limit / v.width, height / v.height, viewport / v.height)
    : Math.min(
        2 * zoom,
        limit / v.width,
        // The rasterizer rounds pixel height; keep the same width on cache rebuild.
        (height + 0.499 / density) / v.height,
        Math.max(0.8, Math.max(0.62 * em, preferred) * zoom),
      );
  if (v.bitmap ? scale * v.width < 1 : scale < 0.8) return;
  // Scale the vector paths, never interpolate a finished low-resolution bitmap.
  // Keep large frames within the original rasterizer's allocation budget.
  if (v.width * v.height * scale ** 2 * density ** 2 > 1440 * 1920) density = 1;
  const target = Math.floor(v.width * scale + 1e-7) * density;
  const renderer = new Resvg(v.svg, {
    font: v.bitmap || (v.ink && !v.hasText) ? { loadSystemFonts: false } : systemFonts,
    background: v.background,
    fitTo: { mode: 'width', value: target },
  });
  if (v.bitmap && !renderer.innerBBox()) return;
  const image = renderer.render();
  if (image.width > maxWidth * density || image.height > maxHeight * density) return;
  return { width: image.width, height: image.height, pixels: image.pixels, density };
}
export function encode(image, top = 0, bottom = image.height) {
  const { pixels, width, height } = image;
  bottom = Math.min(bottom, height);
  if (top >= bottom) return '';
  // Use a single palette across cropped bands to prevent color shifts on scroll.
  image.indexed ??= quantize(pixels);
  const { palette, mapped } = image.indexed;
  const data = mapped.slice(top * width * 4, bottom * width * 4);
  // No bare LF/CR within a DCS on Windows console streams.
  return (
    sixel.introducer(1) +
    sixel.sixelEncode(data, width, bottom - top, palette).replace(/[\r\n]/g, '') +
    sixel.FINALIZER
  );
}
// sixelEncode 0.16 treats missing palette entries as transparent. Map every
// antialias shade explicitly, rather than leaving holes in text and curves.
function quantize(pixels) {
  const mapped = Uint8Array.from(pixels);
  const rgba = new Uint32Array(mapped.buffer);
  const histogram = new Map();
  for (const c of rgba) if (c) histogram.set(c, (histogram.get(c) || 0) + 1);
  if (!histogram.size) return { palette: [0], mapped };
  const shades = [...histogram].map(([color, count]) => ({ color, count, distance: Infinity }));
  const palette = [];
  let next = shades.reduce((a, b) => (a.count >= b.count ? a : b));
  while (next && palette.length < 64) {
    const base = next.color;
    palette.push(base);
    next = null;
    let max = 0;
    for (const shade of shades) {
      const c = shade.color;
      const dr = (c & 255) - (base & 255),
        dg = ((c >>> 8) & 255) - ((base >>> 8) & 255),
        db = ((c >>> 16) & 255) - ((base >>> 16) & 255);
      const d = dr * dr + dg * dg + db * db;
      if (d < shade.distance) {
        shade.distance = d;
        shade.nearest = base;
      }
      const score = shade.distance * Math.sqrt(shade.count);
      if (score > max) {
        next = shade;
        max = score;
      }
    }
  }
  const lookup = new Map(shades.map((s) => [s.color, s.nearest]));
  for (let i = 0; i < rgba.length; i++) rgba[i] = lookup.get(rgba[i]) ?? 0;
  return { palette, mapped };
}
