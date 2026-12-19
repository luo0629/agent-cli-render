// OSC 10 and 11 replies use one to four hex digits per channel and either ST or BEL.
export const backgroundReply =
  /\x1b\]11;rgb:([0-9a-f]{1,4})\/([0-9a-f]{1,4})\/([0-9a-f]{1,4})(?:\x07|\x1b\\)/i;
export const foregroundReply = new RegExp(backgroundReply.source.replace('11;', '10;'), 'i');
const hex = (n) => Math.round(n).toString(16).padStart(2, '0');
export const backgroundOf = (reply) => colorOf(backgroundReply.exec(reply));
export const foregroundOf = (reply) => colorOf(foregroundReply.exec(reply));
function colorOf(match) {
  if (match)
    return (
      '#' +
      match
        .slice(1)
        .map((v) => hex((255 * parseInt(v, 16)) / (16 ** v.length - 1)))
        .join('')
    );
}
export const channels = (color) =>
  color
    .slice(1)
    .match(/../g)
    .map((s) => parseInt(s, 16));
function isDark(color) {
  const [r, g, b] = channels(color);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 143;
}
const dark = {
  bg: '#0c0c0c',
  fg: '#e5edf7',
  _text: '#dceeff',
  '_text-sec': '#c5d4e9',
  '_text-muted': '#a4b5ce',
  _line: '#94a8c2',
  _arrow: '#b6c9e0',
  '_node-fill': '#142d49',
  '_node-stroke': '#5a9de2',
  '_inner-stroke': '#43556e',
  '_group-fill': '#111d2d',
  '_group-hdr': '#1b314e',
  step: ['#202d3b', '#7796b6', '#f1f5fa'],
  start: ['#173632', '#6db5a9', '#f1f5fa'],
  decision: ['#392f22', '#cda669', '#f1f5fa'],
  success: ['#173632', '#6db5a9', '#f1f5fa'],
  error: ['#39252b', '#c78994', '#f1f5fa'],
  chart: ['#60a5fa', '#2dd4bf', '#fbbf24', '#c084fc', '#fb7185', '#38bdf8', '#a3e635', '#94a3b8'],
  heading: ['#8bc5ff', '#70dec8', '#c1b2ff'],
};
const light = {
  bg: '#ffffff',
  fg: '#172554',
  _text: '#163862',
  '_text-sec': '#344b69',
  '_text-muted': '#526786',
  _line: '#587191',
  _arrow: '#405e80',
  '_node-fill': '#eaf4ff',
  '_node-stroke': '#65a2ea',
  '_inner-stroke': '#bdcde3',
  '_group-fill': '#f1f6fd',
  '_group-hdr': '#dbeafe',
  step: ['#edf3fa', '#7496b8', '#193450'],
  start: ['#ddf4ef', '#458c80', '#134d43'],
  error: ['#fee2e2', '#bd7680', '#722c38'],
  decision: ['#fff5d9', '#d78a15', '#7b4302'],
  success: ['#ddf9ee', '#14a27a', '#055b48'],
  chart: ['#2563eb', '#0d9488', '#d97706', '#9333ea', '#e11d48', '#0891b2', '#65a30d', '#475569'],
  heading: ['#1257a5', '#046859', '#6942a6'],
};
export function appearance(theme = 'auto', background, env = process.env) {
  const auto = theme === 'auto';
  const bg = auto && /^#[0-9a-f]{6}$/i.test(background) ? background : null;
  const fallback = /^(7|15)$/.test(env.COLORFGBG?.split(';').at(-1)) ? 'light' : 'dark';
  const name = auto ? (bg ? (isDark(bg) ? 'dark' : 'light') : fallback) : theme;
  const palette = name === 'light' ? light : dark;
  return { ...palette, name, bg: bg || palette.bg };
}
export function barFill(color, theme) {
  const bg = channels(theme.bg);
  const weight = theme.name === 'dark' ? 0.32 : 0.24;
  return (
    '#' +
    channels(color)
      .map((c, i) => hex(bg[i] + (c - bg[i]) * weight))
      .join('')
  );
}

// Keep semantic fills subdued even if generated Mermaid uses bright classDef
// or style overrides. Read color attributes only, never infer status from text.
export function nodePalette(shape, style, theme) {
  if (shape === 'diamond') return theme.decision;
  for (const color of [style?.fill, style?.stroke]) {
    const hex = color?.replace(/^#([a-f\d])([a-f\d])([a-f\d])$/i, '#$1$1$2$2$3$3');
    if (!/^#[a-f\d]{6}$/i.test(hex)) continue;
    const [r, g, b] = channels(hex);
    if (r - g >= 14 && r - b >= 8) return theme.error;
    if (g - r >= 12 && g >= b) return theme.success;
    if (b - r >= 14) break;
  }
  if (shape === 'stadium' || shape === 'circle' || shape === 'doublecircle') return theme.start;
  return theme.step;
}
export function headingStyle(level, theme) {
  const rgb = channels(theme.heading[Math.min(2, level - 1)]);
  return `\x1b[1;38;2;${rgb.join(';')}m`;
}

const marks = ['▌', '▎', '▏'];
// The protocol sees Markdown only. Color is added after Codex has finished
// laying out each title, without inserting or deleting any terminal cells.
export class Headings {
  titles = new Set();
  constructor(theme, color = !process.env.NO_COLOR) {
    this.theme = theme;
    this.color = color;
  }
  label(level, title) {
    return `${marks[Math.min(level, 3) - 1]} ${title.replace(/^\*\*(.+)\*\*$/, '$1')}`;
  }
  native = (level, title) => {
    const label = this.label(level, title);
    if (this.titles.size < 512) this.titles.add(label);
    return label.includes('**') ? label : `**${label}**`;
  };
  preview = (level, title) => {
    const label = this.label(level, title);
    return this.color ? `${headingStyle(level, this.theme)}${label}\x1b[0m` : label;
  };
  paint(data) {
    if (!this.color || !this.titles.size) return data;
    // Passthrough ConPTY retains Codex's foreground SGR and absolute
    // positions between CJK glyphs. Match the visible title, not VT bytes.
    return data.replace(
      /\x1b\[1m(?:\x1b\[[\d;]*m)*([▌▎▏] (?:[^\x1b\r\n]|\x1b\[\d+;\d+H){1,512})(?=\x1b\[)/g,
      (all, label) => {
        if (!this.titles.has(label.replace(/\x1b\[\d+;\d+H/g, ''))) return all;
        return headingStyle(marks.indexOf(label[0]) + 1, this.theme) + label + '\x1b[39m';
      },
    );
  }
}
