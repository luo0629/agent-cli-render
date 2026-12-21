import { formula } from './formula.js';

// Reject likely prices as soon as we know they aren't expressions. Don't
// withhold a paragraph following e.g. '$5 per user' in a streaming answer.
const price = /^\d[\d.,]*(?:\s+[^\s+\-*/=^_]|[元美£€])/;

function endOfFormula(text, delimiter) {
  for (let i = 0; i < text.length; i++) {
    if (text.startsWith(delimiter, i)) return i;
    if (text[i] === '\\') i++;
  }
  return -1;
}

// Only retain an unfinished delimiter or expression, never a whole paragraph.
export class InlineMath {
  pending = '';
  ticks = 0;
  previous = '';
  feed(chunk, end) {
    if (!this.pending && !this.ticks && !/[`$\\]/.test(chunk)) {
      this.previous = end ? '' : (chunk.at(-1) ?? this.previous);
      return chunk;
    }
    const s = this.pending + chunk;
    let i = 0,
      out = '';
    while (i < s.length) {
      const c = s[i];
      if (c === '`') {
        let j = i + 1;
        while (s[j] === '`') j++;
        if (!end && j === s.length && j - i < 512) break;
        if (!this.ticks) this.ticks = j - i;
        else if (this.ticks === j - i) this.ticks = 0;
        out += s.slice(i, j);
        i = j;
        continue;
      }
      if (this.ticks || (c !== '$' && c !== '\\')) {
        out += s[i++];
        continue;
      }
      if (i + 1 === s.length && !end) break;
      const dollar = c === '$';
      const next = s[i + 1];
      if ((!dollar && next !== '(') || (dollar && next === '$')) {
        out += s.slice(i, i + 2);
        i += 2;
        continue;
      }
      const left = i + (dollar ? 1 : 2);
      const close = dollar ? '$' : '\\)';
      const lookahead = s.slice(left, left + 512 + close.length);
      const right = endOfFormula(lookahead, close);
      const source = right < 0 ? lookahead : lookahead.slice(0, right);
      const prev = i ? s[i - 1] : this.previous;
      if (
        source.includes('`') ||
        (dollar && (/\s/.test(next) || /[\w$]/.test(prev) || price.test(source)))
      ) {
        out += s[i++];
        continue;
      }
      if (right < 0) {
        if (!end && lookahead.length < 512 + close.length) break;
        out += s[i++];
        continue;
      }
      if (dollar && (/\s$/.test(source) || /^\d[\d.,]*$/.test(source))) {
        out += s[i++];
        continue;
      }
      const stop = left + right + close.length;
      out += formula(source)?.text ?? s.slice(i, stop);
      i = stop;
    }
    this.pending = s.slice(i);
    if (i) this.previous = s[Math.min(i, s.length) - 1];
    if (end) {
      this.ticks = 0;
      this.previous = '';
    }
    return out;
  }
}
