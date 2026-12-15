import { appearance, nodePalette } from './appearance.js';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import sixel from 'sixel';
import { renderMermaidSVG, parseMermaid } from 'beautiful-mermaid';
import { pathOrder } from './diagrams.js';
import { width, wrap } from './cells.js';

const font = 'Microsoft YaHei';
const fonts = ['msyh.ttc', 'msyhbd.ttc']
  .map((name) => join(process.env.SystemRoot || 'C:/Windows', 'Fonts', name))
  .filter(existsSync);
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
      const [fill, stroke, text] = last
        ? colors.success
        : i === 0
          ? colors.start
          : [colors['_node-fill'], colors['_node-stroke'], colors._text];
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
function styleFlow(svg, graph, colors) {
  return svg.replace(/<g class="(node|edge-label)" [^>]*>[\s\S]*?<\/g>/g, (group, kind) => {
    const id = /data-id="([^"]+)"/.exec(group)?.[1];
    const shape = /data-shape="([^"]+)"/.exec(group)?.[1];
    if (kind === 'edge-label') return group.replace('rx="2" ry="2"', 'rx="14" ry="14"');
    const style = graph.nodeStyles.get(id) ?? (graph.classAssignments.has(id) ? {} : undefined);
    const paint = nodePalette(shape, style, colors);
    group = group
      .replaceAll('rx="0" ry="0"', 'rx="11" ry="11"')
      .replace('stroke-width="0.75"', 'stroke-width="1"');
    if (!paint) return group;
    const [fill, stroke, text] = paint;
    return group.replace(/<(rect|ellipse|circle|polygon|path|text)\b[^>]*>/g, (tag, element) => {
      if (element === 'text') return tag.replace(/ fill="[^"]+"/, ` fill="${text}"`);
      return tag
        .replace(/ fill="(?!none")[^"]+"/, ` fill="${fill}"`)
        .replace(/ stroke="[^"]+"/, ` stroke="${stroke}"`);
    });
  });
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
  if (kind === 'pie') svg = pie(src.trim(), colors);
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
    svg ??= renderMermaidSVG(src, { padding: 9, nodeSpacing: 34, layerSpacing: 22, font });
    if (flow) svg = styleFlow(svg, flow, colors);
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
  return {
    svg,
    width: +match[1],
    height: +match[2],
    background: colors.bg,
    flow: !!flow && !/<(?:circle|ellipse)\b/.test(svg),
  };
}
// Widen tall flowcharts into unused columns, not their text. The inverse
// transform keeps glyphs proportional; the extra space buys larger labels.
function fitFlow(v, stretch) {
  const w = v.width * stretch;
  const markup = v.svg.replace(/<text\b[^>]+>/g, (tag) => {
    const anchor = /\bx="([\d.-]+)"/.exec(tag);
    if (!anchor || tag.includes('transform=')) return tag;
    const x = Number(anchor[1]);
    const gain = Math.min(1.36, stretch);
    return tag
      .replace(
        '<text ',
        `<text transform="translate(${x} 0) scale(${1 / stretch} 1) translate(${-x} 0)" `,
      )
      .replace(/font-size="([\d.]+)"/, (_, n) => `font-size="${n * gain}"`)
      .replace(/dy="([\d.-]+)"/, (_, n) => `dy="${n * gain}"`);
  });
  return markup
    .replace(
      /<svg [^>]+>/,
      `<svg xmlns="http://www.w3.org/2000/svg" font-family="${font}" viewBox="0 0 ${w} ${v.height}" width="${w}" height="${v.height}"><g transform="scale(${stretch} 1)">`,
    )
    .replace('</svg>', '</g></svg>');
}
export function raster(v, maxWidth, maxHeight, zoom = 1) {
  if (!fonts.length) throw Error('Microsoft YaHei not found');
  const limit = Math.min(1440, maxWidth);
  const height = Math.min(1120, maxHeight);
  if (v.layout) {
    v = v.layout(limit, height, zoom);
    if (!v) return;
  }
  const scale = Math.min(2 * zoom, limit / v.width, height / v.height);
  if (scale < 0.8) return;
  const stretch =
    v.flow && v.height > v.width ? Math.max(1, Math.min(1.52, limit / (v.width * scale))) : 1;
  const target = Math.floor(Math.min(limit, v.width * scale * stretch) + 1e-7);
  const renderer = new Resvg(stretch > 1 ? fitFlow(v, stretch) : v.svg, {
    font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: font },
    background: v.background,
    fitTo: { mode: 'width', value: target },
  });
  const image = renderer.render();
  if (image.width > maxWidth || image.height > maxHeight) return;
  return { width: image.width, height: image.height, pixels: image.pixels };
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
  for (const c of rgba) histogram.set(c, (histogram.get(c) || 0) + 1);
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
  for (let i = 0; i < rgba.length; i++) rgba[i] = lookup.get(rgba[i]);
  return { palette, mapped };
}
