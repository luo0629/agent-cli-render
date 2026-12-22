import { wrap, width, pad, fenced, rule, roundRule } from './cells.js';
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

// Resolve matched delimiters only after splitting the columns. Track styles
// separately: neither escape sequences nor link targets take up terminal cells.
function cellText(value) {
  value = value.replaceAll('\t', '    ');
  if (!/[`*_~\[\\]/.test(value)) return { text: value, runs: [] };
  const out = [],
    links = [],
    open = new Map();
  const tokens = /\\[\\`*_~\[\]!]|`+|\*+|_+|~+|!?\[|\]/g;
  let end = 0,
    code = '';
  for (const { 0: mark, index } of value.matchAll(tokens)) {
    if (index < end) continue;
    if (code) {
      if (mark !== code) continue;
      out.push({ on: 'code' }, value.slice(end, index), { off: 'code' });
      end = index + mark.length;
      code = '';
      continue;
    }
    out.push(value.slice(end, index));
    end = index + mark.length;
    if (mark[0] === '`') {
      code = mark;
      continue;
    }
    if (mark[0] === '\\') {
      out.push(mark === '\\\\' ? mark : mark.slice(1));
      continue;
    }
    if (mark.endsWith('[')) links.push(out.length);
    else if (mark === ']' && links.length) {
      const start = links.pop();
      // Accept balanced parentheses in a destination, not a partial link.
      const target = /^\((?:[^()\\]|\\.|\((?:[^()\\]|\\.)*\))*\)/.exec(value.slice(end));
      if (target && value[index - 1] !== '[') {
        out[start] = { on: 'link', target: target[0].slice(1, -1) };
        out.push({ off: 'link' });
        end += target[0].length;
        continue;
      }
    } else if (/^(?:\*{1,3}|_{1,3}|~~)$/.test(mark)) {
      const before = value[index - 1] ?? '',
        after = value[end] ?? '';
      // Don't treat snake_case identifiers or products like a*b*c as emphasis.
      const internal = /\w/.test(before) && /\w/.test(after);
      if (!internal && /\S/.test(before) && open.has(mark)) {
        out[open.get(mark)] = { on: mark };
        out.push({ off: mark });
        open.delete(mark);
        continue;
      }
      if (!internal && /\S/.test(after)) open.set(mark, out.length);
    }
    out.push(mark);
  }
  if (code) return { text: value, runs: [] };
  out.push(value.slice(end));
  const active = new Map(),
    runs = [];
  let text = '';
  for (const item of out) {
    if (typeof item === 'string') {
      if (item && active.size)
        runs.push({
          start: text.length,
          end: text.length + item.length,
          marks: [...active.keys()],
          target: active.get('link'),
        });
      text += item;
    } else if (item.on) active.set(item.on, item.target);
    else active.delete(item.off);
  }
  return { text, runs };
}

// Clip each run to the wrapped line and shift it past the column padding.
function cellLines(cell, size, align) {
  const { text, runs } = cell;
  let offset = 0,
    next = 0;
  return wrap(text, size).map((part) => {
    const start = text.indexOf(part, offset);
    offset = start + part.length;
    const line = align ? pad(part, size, align) : part;
    const gap = line.length - part.length;
    const left = align === 'right' ? gap : align === 'center' ? Math.floor(gap / 2) : 0;
    const spans = [];
    while (next < runs.length && runs[next].end <= start) next++;
    for (let i = next; i < runs.length && runs[i].start < offset; i++) {
      const run = runs[i];
      spans.push({
        ...run,
        start: left + Math.max(0, run.start - start),
        end: left + Math.min(offset, run.end) - start,
      });
    }
    return { text: line, runs: spans };
  });
}

function tableLine(parts, paint) {
  let text = '';
  const runs = [];
  for (const part of parts) {
    if (typeof part === 'string') text += part;
    else {
      for (const run of part.runs)
        runs.push({ ...run, start: text.length + run.start, end: text.length + run.end });
      text += part.text;
    }
  }
  return paint ? paint(text, runs) : text;
}

function stacked(header, rows, w, paint) {
  const lines = [];
  for (const [index, row] of rows.entries()) {
    if (index) lines.push(rule(w));
    for (const [j, value] of row.entries()) {
      const name = { ...header[j], text: (header[j].text || `#${j + 1}`) + ' : ' };
      const space = width(name.text);
      if (space > w / 2) {
        for (const line of cellLines(name, w)) lines.push(tableLine([line], paint));
        for (const line of cellLines(value, w - 2)) lines.push(tableLine(['  ', line], paint));
      } else {
        for (const [k, line] of cellLines(value, w - space).entries())
          lines.push(tableLine([k ? ' '.repeat(space) : name, line], paint));
      }
    }
  }
  return fenced(lines);
}
export function table(rows, w, mode, original, paint) {
  const [header, sep, ...records] = rows;
  if (!records.length || mode === 'off' || !divider(sep, header.length)) return original;
  const n = header.length,
    unit = width('─'),
    budget = w - 2 * n - (n + 1) * width('│');
  const align = sep.map((s) => (s.endsWith(':') ? (s.startsWith(':') ? 'center' : 'right') : 'left'));
  const raw = [header, ...records];
  const content = raw.map((row) => row.map(cellText));
  const [head, ...data] = content;
  const want = head.map((_, j) => roundRule(Math.max(3, ...content.map((row) => width(row[j].text)))));
  // Only pass through compact ASCII tables if no inline markup needed rendering.
  if (
    mode === 'auto' &&
    want.reduce((a, b) => a + b, 0) <= budget &&
    !/[^\x00-\x7f]/.test(original) &&
    content.every((row, i) => row.every((cell, j) => cell.text === raw[i][j]))
  )
    return original;
  if (mode === 'stack' || budget < 4 * n || (mode === 'auto' && budget < 7 * n && n >= 4))
    return stacked(head, data, w, paint);
  const sizes = want.map((v) => Math.min(v, 4));
  let spare = budget - sizes.reduce((a, b) => a + b, 0);
  while (spare >= unit) {
    let best = -1;
    for (let i = 0; i < n; i++)
      if (sizes[i] < want[i] && (best < 0 || want[i] / sizes[i] > want[best] / sizes[best])) best = i;
    if (best < 0) break;
    sizes[best] += unit;
    spare -= unit;
  }
  const border = (a, b, c) => a + sizes.map((v) => rule(v + 2)).join(b) + c;
  const lines = [border('╭', '┬', '╮')];
  for (const [r, row] of content.entries()) {
    const blocks = row.map((val, j) => cellLines(val, sizes[j], align[j]));
    const h = Math.max(...blocks.map((b) => b.length));
    for (let y = 0; y < h; y++) {
      const parts = ['│'];
      for (const [j, block] of blocks.entries()) parts.push(' ', block[y] ?? ' '.repeat(sizes[j]), ' │');
      lines.push(tableLine(parts, paint));
    }
    if (!r || (h > 1 && r < data.length)) lines.push(border('├', '┼', '┤'));
  }
  lines.push(border('╰', '┴', '╯'));
  return fenced(lines);
}
const titles = { NOTE: '提示', TIP: '建议', IMPORTANT: '重要', WARNING: '警告', CAUTION: '注意' };
export const alertStart = /^ {0,3}>\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i;
export function alertBlock(raw, w, paint) {
  const [head, ...body] = raw.split(/\r?\n/);
  const [, k, caption] = head.match(alertStart);
  const title = k.toUpperCase();
  const available = w - 2 * width('│ ');
  const lines = [
    `${titles[title]} · ${title}` + (caption ? '  ' + caption : ''),
    ...body.map((s) => s.replace(/^ {0,3}> ?/, '')),
  ].flatMap((s) => cellLines(cellText(s), available - (available % width('─'))));
  const size = roundRule(Math.max(...lines.map(({ text }) => width(text))));
  const edge = rule(size + 2);
  return fenced([
    '╭' + edge + '╮',
    ...lines.map((line) => tableLine(['│ ', line, ' '.repeat(size - width(line.text)) + ' │'], paint)),
    '╰' + edge + '╯',
  ]);
}
