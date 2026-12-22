import stringWidth from 'string-width';

// One CLI process renders to one terminal. SVG layout keeps its own fixed metrics.
export let width = stringWidth;
export function configureCells({
  general = 1,
  box = general,
  bar = general,
  dot = general,
  diamond = general,
  vee = general,
  contour = general,
  doubleIntegral = general,
} = {}) {
  const measure = general === 1 ? stringWidth : (s) => stringWidth(s, { ambiguousIsNarrow: false });
  const units = { '█': bar, '·': dot, '◆': diamond, '∨': vee, '∮': contour, '∬': doubleIntegral };
  if (box === general && Object.values(units).every((n) => n === general)) {
    width = measure;
    return;
  }
  // Font fallback can give individual math symbols different advances.
  // Substitute only for measuring, preserving the original glyphs in output.
  width = (s) => measure(s.replace(/[─-╿█·◆∨∮∬]/g, (ch) => ((units[ch] ?? box) === 2 ? '中' : 'x')));
}

export function rule(columns) {
  return '─'.repeat(Math.floor(columns / width('─')));
}
export function roundRule(columns) {
  const unit = width('─');
  return Math.ceil(columns / unit) * unit;
}
const words = new Intl.Segmenter('zh', { granularity: 'word' });
const segments = new Intl.Segmenter('zh', { granularity: 'grapheme' });
export function wrap(s, max, measure = width) {
  const result = [];
  for (const line of s.replace(/\t/g, '    ').split(/<br\s*\/?>|\r?\n/i)) {
    let current = '',
      n = 0;
    function* parts() {
      for (const item of words.segment(line)) {
        if (measure(item.segment) <= max) yield item;
        else yield* segments.segment(item.segment);
      }
    }
    for (const { segment } of parts()) {
      const size = measure(segment);
      if (n + size > max && n > 0) {
        result.push(current);
        current = '';
        n = 0;
      }
      current += segment;
      n += size;
    }
    result.push(current);
  }
  return result;
}
export const wrapSvg = (s, max) => wrap(s, max, stringWidth);
export function pad(s, n, align = 'left') {
  const extra = Math.max(0, n - width(s));
  const before = align === 'right' ? extra : align === 'center' ? Math.floor(extra / 2) : 0;
  return ' '.repeat(before) + s + ' '.repeat(extra - before);
}
export function fenced(lines) {
  const body = lines.join('\n');
  const size = Math.max(3, ...Array.from(body.matchAll(/^ *(`{3,})/gm), (m) => m[1].length + 1));
  const marker = '`'.repeat(size);
  return marker + 'text\n' + body + '\n' + marker;
}
