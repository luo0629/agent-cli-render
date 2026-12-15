import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import sixel from 'sixel';
import { renderMermaidSVG, parseMermaid } from 'beautiful-mermaid';
import { pathOrder } from './diagrams.js';
import { width } from './cells.js';

const font = 'Microsoft YaHei';
const fonts = ['msyh.ttc', 'msyhbd.ttc']
  .map((name) => join(process.env.SystemRoot || 'C:/Windows', 'Fonts', name))
  .filter(existsSync);
const colors = {
  bg: '#f8fafc',
  fg: '#172554',
  _text: '#153668',
  '_text-sec': '#344b69',
  '_text-muted': '#526786',
  _line: '#506c92',
  _arrow: '#35557e',
  '_node-fill': '#e1efff',
  '_node-stroke': '#568bd3',
  '_inner-stroke': '#c5d5e8',
  '_group-fill': '#eff4fb',
  '_group-hdr': '#dbeafe',
};
const xml = (s) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
function canvas(w, h, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
}
// Wrap long linear workflows into alternating rows, without reordering steps.
function workflow(list) {
  const box = Math.max(130, Math.ceil(Math.max(...list.map((n) => width(n.label))) * 7.5) + 34);
  const dx = box + 40,
    dy = 72,
    h = Math.ceil(list.length / 2) * dy;
  let body = '';
  for (const [i, n] of list.entries()) {
    const right = i % 4 === 1 || i % 4 === 2;
    const x = 14 + (right ? dx : 0),
      y = 16 + Math.floor(i / 2) * dy;
    const last = i === list.length - 1;
    body += `<rect x="${x}" y="${y}" width="${box}" height="40" rx="10" fill="${last ? '#d1fae5' : '#e1efff'}" stroke="${last ? '#059669' : '#568bd3'}"/><text x="${x + box / 2}" y="${y + 25}" font-size="14" text-anchor="middle" fill="#153668">${xml(n.label)}</text>`;
    if (!last) {
      const [cx, cy, angle] = i % 2 ? [x + box / 2, y + 56, 90] : [box + 34, y + 20, right ? 180 : 0];
      body += `<path transform="translate(${cx} ${cy}) rotate(${angle})" d="M-12 0H10 M4 -5L10 0L4 5" fill="none" stroke="#35557e" stroke-width="1.7" stroke-linecap="round"/>`;
    }
  }
  return canvas(dx * 2 - 12, h, body);
}
function pie(src) {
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
  let body = `<text x="18" y="26" font-size="15" fill="#172554">${xml(title)}</text>`;
  const point = (a) => `${98 + 78 * Math.sin(a)} ${128 - 78 * Math.cos(a)}`;
  let angle = 0;
  slices.forEach(([, name, value], i) => {
    const ratio = Number(value) / total,
      end = angle + ratio * 2 * Math.PI,
      y = 128 + (i - (slices.length - 1) / 2) * 23;
    if (ratio === 1) body += `<circle cx="98" cy="128" r="78" fill="${palette[i]}"/>`;
    else if (ratio)
      body += `<path d="M98 128 L${point(angle)} A78 78 0 ${ratio > 0.5 ? 1 : 0} 1 ${point(end)} Z" fill="${palette[i]}" stroke="#f8fafc"/>`;
    body += `<circle cx="205" cy="${y}" r="5" fill="${palette[i]}"/><text x="218" y="${y + 4}" font-size="13" fill="#153668">${xml(name)}  ${value} (${(ratio * 100).toFixed(1)}%)</text>`;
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
export function vector(src) {
  // Only render generated, self-contained vector primitives. No user SVGs, resources or CSS.
  if (
    src.length > 6000 ||
    src.split('\n').length > 90 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]|@\{|^\s*click\s|url\s*\(|<\/?[a-z]|@import/im.test(src)
  )
    return;
  const kind = src.trim().split(/[\s;]/)[0];
  let svg;
  if (kind === 'pie') svg = pie(src.trim());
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
        svg = workflow(list);
    }
    svg ??= renderMermaidSVG(src, { padding: 14, nodeSpacing: 24, layerSpacing: 32, font });
  }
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
  return { svg, width: +match[1], height: +match[2] };
}
export function raster(v, maxWidth, maxHeight) {
  if (!fonts.length) throw Error('Microsoft YaHei not found');
  const scale = Math.min(1.6, maxWidth / v.width, maxHeight / v.height, 1280 / v.width, 960 / v.height);
  if (scale < 0.8) return;
  const target = Math.floor(v.width * scale);
  const renderer = new Resvg(v.svg, {
    font: { fontFiles: fonts, loadSystemFonts: false, defaultFontFamily: font },
    background: colors.bg,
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
