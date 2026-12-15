import width from 'string-width';
export { width };
const words = new Intl.Segmenter('zh', { granularity: 'word' });
const segments = new Intl.Segmenter('zh', { granularity: 'grapheme' });
export function wrap(s, max) {
  const result = [];
  for (const line of s.replace(/\t/g, '    ').split(/<br\s*\/?>|\r?\n/i)) {
    let current = '',
      n = 0;
    function* parts() {
      for (const item of words.segment(line)) {
        if (width(item.segment) <= max) yield item;
        else yield* segments.segment(item.segment);
      }
    }
    for (const { segment } of parts()) {
      const size = width(segment);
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
export function pad(s, n, align = 'left') {
  const extra = Math.max(0, n - width(s));
  const before = align === 'right' ? extra : align === 'center' ? Math.floor(extra / 2) : 0;
  return ' '.repeat(before) + s + ' '.repeat(extra - before);
}
export function panel(lines, n) {
  return [
    '╭' + '─'.repeat(n + 2) + '╮',
    ...lines.map((line) => '│ ' + pad(line, n) + ' │'),
    '╰' + '─'.repeat(n + 2) + '╯',
  ];
}
export function fenced(lines) {
  const body = lines.join('\n');
  const size = Math.max(3, ...Array.from(body.matchAll(/^ *(`{3,})/gm), (m) => m[1].length + 1));
  const marker = '`'.repeat(size);
  return marker + 'text\n' + body + '\n' + marker;
}
