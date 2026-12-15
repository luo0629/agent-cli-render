import { wrap, width, pad, fenced, panel } from './cells.js';
// Accept both outer-pipe GFM and unbordered tables. Never guess a missing column.
export function cells(line) {
  if (!line.includes('|') || /^( {4}|\t)/.test(line)) return null;
  let text = line.trim(),
    current = '',
    ticks = 0;
  const parts = [];
  if (text.startsWith('|')) text = text.slice(1);
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length) {
      current += text[i + 1] === '|' ? '|' : ch + text[i + 1];
      i++;
      continue;
    }
    if (ch === '`') {
      let n = 1;
      while (text[i + n] === '`') n++;
      if (ticks === 0) ticks = n;
      else if (ticks === n) ticks = 0;
      current += '`'.repeat(n);
      i += n - 1;
      continue;
    }
    if (ch === '|' && !ticks) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current || !text.endsWith('|')) parts.push(current.trim());
  return !ticks && parts.length >= 2 && parts.length <= 32 ? parts : null;
}
export function divider(row, count) {
  return row?.length === count && row.every((s) => /^:?-+:?$/.test(s));
}
function stacked(header, rows, w) {
  const lines = [];
  for (const [index, row] of rows.entries()) {
    if (index) lines.push('─'.repeat(w));
    for (const [j, value] of row.entries()) {
      const name = (header[j] || `#${j + 1}`) + ' : ',
        space = width(name);
      if (space > w / 2) {
        lines.push(...wrap(name, w), ...wrap(value, w - 2).map((s) => '  ' + s));
      } else lines.push(...wrap(value, w - space).map((s, k) => (k ? ' '.repeat(space) : name) + s));
    }
  }
  return fenced(lines);
}
export function table(rows, w, mode, original) {
  const [head, sep, ...data] = rows;
  if (!data.length || mode === 'off' || !divider(sep, head.length)) return original;
  const n = head.length,
    budget = w - 3 * n - 1;
  const align = sep.map((s) => (s.endsWith(':') ? (s.startsWith(':') ? 'center' : 'right') : 'left'));
  const content = [head, ...data];
  const want = head.map((_, j) => Math.max(3, ...content.map((row) => width(row[j]))));
  if (mode === 'auto' && want.reduce((a, b) => a + b, 0) <= budget && !/[^\x00-\x7f]/.test(original))
    return original;
  if (mode === 'stack' || budget < 4 * n || (mode === 'auto' && budget < 7 * n && n >= 4))
    return stacked(head, data, w);
  const sizes = want.map((v) => Math.min(v, 4));
  let spare = budget - sizes.reduce((a, b) => a + b, 0);
  while (spare > 0) {
    let best = -1;
    for (let i = 0; i < n; i++)
      if (sizes[i] < want[i] && (best < 0 || want[i] / sizes[i] > want[best] / sizes[best])) best = i;
    if (best < 0) break;
    sizes[best]++;
    spare--;
  }
  const rule = (a, b, c) => a + sizes.map((v) => '─'.repeat(v + 2)).join(b) + c;
  const lines = [rule('╭', '┬', '╮')];
  for (const [r, row] of content.entries()) {
    const blocks = row.map((val, j) => wrap(val, sizes[j]));
    const h = Math.max(...blocks.map((b) => b.length));
    for (let y = 0; y < h; y++)
      lines.push('│ ' + blocks.map((b, j) => pad(b[y] || '', sizes[j], align[j])).join(' │ ') + ' │');
    if (!r || (h > 1 && r < data.length)) lines.push(rule('├', '┼', '┤'));
  }
  lines.push(rule('╰', '┴', '╯'));
  return fenced(lines);
}
const titles = { NOTE: '提示', TIP: '建议', IMPORTANT: '重要', WARNING: '警告', CAUTION: '注意' };
export const alertStart = /^ {0,3}>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i;
export function alertBlock(raw, w) {
  const [head, ...body] = raw.split(/\r?\n/);
  const [, k, caption] = head.match(alertStart);
  const title = k.toUpperCase();
  const lines = [
    ...wrap(`${titles[title]} · ${title}` + (caption ? '  ' + caption : ''), w - 4),
    ...body.flatMap((s) => wrap(s.replace(/^ {0,3}> ?/, ''), w - 4)),
  ];
  return fenced(panel(lines, Math.min(w - 4, Math.max(...lines.map((s) => width(s))))));
}
