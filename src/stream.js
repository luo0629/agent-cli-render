import { formula } from './formula.js';
import { InlineMath } from './inline-math.js';
import { fenced, width } from './cells.js';
import { table, divider, cells, alertStart, alertBlock } from './markdown.js';
import { diagram } from './diagrams.js';
import { defaults, available } from './config.js';
const opener = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const closer = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const maxBlock = 32768;
// A source example immediately after a rendered answer should stay copyable.
const sourceLabel =
  /latex\s*(?:源码|源代码|代码|source(?: code)?|code)(?:[^。.!?]{0,48})[:：]\s*[*_]*\s*$/i;
// Bound the lookahead for a possible first unbordered GFM table column. Keep
// the same rule for batched playback and incremental delivery.
const canBeHeader = (s) => /^ {0,3}\|/.test(s) || s.slice(0, 17).includes('|');
// One parser per assistant item, shared by stream handling and history playback.
// Only a provisional header, open rich block or inline delimiter needs lookahead.
export class MarkdownStream {
  constructor(cfg = defaults, columns = () => process.stdout.columns || 88) {
    this.cfg = cfg;
    if (cfg.math) this.inline = new InlineMath();
    this.columns = columns;
    this.tail = '';
    this.inLine = false;
    this.block = null;
    this.paragraph = false;
  }
  // Renderers which own the terminal need no Markdown fences around generated output.
  formatBlock(text, original) {
    if (text === original || !this.cfg.plainBlocks) return text;
    return text.replace(/^(`{3,})text\n([\s\S]*?)\n\1(?=\r?$)/gm, '$2');
  }
  pendingSource() {
    return (this.block?.raw ?? '') + this.tail + (this.inline?.pending ?? '');
  }
  math(source, w) {
    const maxRows = this.cfg.mathRows ?? Infinity;
    const parsed = formula(source, maxRows < 2 ? 0 : w);
    if (!parsed) return;
    if (parsed.complex && this.cfg.picture && this.cfg.graphics !== 'off') {
      try {
        const image = this.cfg.picture(source, w, 'math');
        if (image) return image;
      } catch {
        // A failed rasterization must not discard the readable text.
      }
    }
    if (parsed.rows && parsed.rows.length <= maxRows) return fenced(parsed.rows);
    if (width(parsed.text) <= w) return parsed.text;
  }
  prose(raw, end = true) {
    return this.inline ? this.inline.feed(raw, end) : raw;
  }
  finish() {
    const b = this.block;
    if (!b) return '';
    this.block = null;
    const raw = b.raw;
    if (b.kind === 'header') return this.prose(raw);
    const eol = raw.match(/\r?\n$/)?.[0] || '';
    const body = eol ? raw.slice(0, -eol.length) : raw;
    const w = available(this.cfg, this.columns());
    try {
      const formatted = (text) => this.formatBlock(text, body) + eol;
      if (b.kind === 'table')
        return formatted(table(b.rows, w, this.cfg.tables, body, this.cfg.tableRow));
      if (b.kind === 'alert') return formatted(alertBlock(body, w, this.cfg.tableRow));
      if ((b.kind === 'mermaid' || b.kind === 'math') && b.closed) {
        const source = body.slice(body.indexOf('\n') + 1, body.lastIndexOf('\n')).replace(/\r$/, '');
        if (b.kind === 'math') return formatted(this.math(source, w) || body);
        return formatted(diagram(source, w, this.cfg, body));
      }
    } catch {
      /* Preserve the complete source on unsupported input. */
    }
    return raw;
  }
  line(raw) {
    const s = raw.replace(/\r?\n$/, '');
    let prefix = '';
    const b = this.block;
    if (b) {
      if (b.mark) {
        const end = closer.exec(s);
        b.closed = b.close
          ? s.trim() === b.close
          : end && end[1][0] === b.mark[0] && end[1].length >= b.mark.length;
        if (b.kind === 'literal') {
          if (b.closed) this.block = null;
          return raw;
        }
        b.raw += raw;
        if (b.closed) return this.finish();
        if (b.raw.length > maxBlock) {
          this.block = { kind: 'literal', mark: b.mark, close: b.close, raw: '' };
          return b.raw;
        }
        return '';
      }
      if (b.raw.length + raw.length <= maxBlock) {
        if (b.kind === 'alert' && /^ {0,3}>/.test(s)) {
          b.raw += raw;
          return '';
        }
        if (b.kind === 'header' || b.kind === 'table') {
          const row = cells(s);
          if (
            row &&
            row.length === b.rows[0].length &&
            (b.kind === 'table' || divider(row, b.rows[0].length))
          ) {
            b.rows.push(row);
            b.kind = 'table';
            b.raw += raw;
            return '';
          }
        }
      }
      prefix = this.finish();
    }
    const start = opener.exec(s);
    const source = this.showSource;
    if (s.trim()) this.showSource = sourceLabel.test(s.slice(-128));
    const wasParagraph = this.paragraph;
    this.paragraph = false;
    if (start) {
      const render = this.cfg.mermaid !== 'off' && /^mermaid$/i.test(start[2].trim());
      const math = this.cfg.math && !source && /^(math|latex)$/i.test(start[2].trim());
      this.block = {
        kind: render ? 'mermaid' : math ? 'math' : 'literal',
        mark: start[1],
        raw: render || math ? raw : '',
      };
      return prefix + (render || math ? '' : raw);
    }
    const line = s.trim();
    if (this.cfg.math && (line === '$$' || line === '\\[')) {
      this.block = {
        kind: source ? 'literal' : 'math',
        mark: line,
        close: line === '$$' ? '$$' : '\\]',
        raw,
      };
      return prefix + (source ? raw : '');
    }
    const expr = this.cfg.math && (/^\$\$(.+)\$\$$/.exec(line) || /^\\\[(.+)\\\]$/.exec(line));
    if (source && expr) return prefix + raw;
    if (expr || (this.cfg.picture && this.cfg.imageRoot && line.startsWith('!['))) {
      try {
        const w = available(this.cfg, this.columns());
        const image = expr ? this.math(expr[1], w) : this.cfg.picture(line, w, 'image');
        if (image) return prefix + this.formatBlock(image, s) + raw.slice(s.length);
      } catch {
        /* Keep original markup if rasterization fails. */
      }
      return prefix + raw;
    }
    if (this.cfg.heading) {
      const title = /^ {0,3}(#{1,6})[ \t]+(.+)$/.exec(s);
      if (title) {
        const label = title[2].replace(/[ \t]+#+[ \t]*$/, '').trim();
        if (label)
          return prefix + this.cfg.heading(title[1].length, this.prose(label)) + raw.slice(s.length);
      }
    }
    if (this.cfg.alerts && alertStart.test(s)) {
      this.block = { kind: 'alert', raw };
      return prefix;
    }
    const header =
      this.cfg.tables !== 'off' &&
      raw.length < maxBlock &&
      canBeHeader(s) &&
      (!wasParagraph || /^ {0,3}\|/.test(s)) &&
      cells(s);
    if (header) {
      this.block = { kind: 'header', raw, rows: [header] };
      return prefix;
    }
    this.paragraph = !!s.trim();
    return prefix + this.prose(raw);
  }
  feed(chunk, final = false) {
    if (!this.cfg.enabled) return chunk;
    let out = '',
      start = 0;
    const text = this.tail + chunk;
    this.tail = '';
    while (start < text.length) {
      const nl = text.indexOf('\n', start);
      const raw = text.slice(start, nl < 0 ? text.length : nl + 1);
      start += raw.length;
      if (this.inLine) {
        this.labelTail = (this.labelTail + raw).slice(-128);
        if (nl >= 0 || final) this.showSource = !this.literalLine && sourceLabel.test(this.labelTail);
        out += this.literalLine ? raw : this.prose(raw, nl >= 0 || final);
        this.inLine = nl < 0;
        continue;
      }
      if (nl >= 0 || final) {
        out += this.line(raw);
        continue;
      }
      if (
        !this.block &&
        !(this.cfg.math && /^ {0,3}(?:\$(?:$|\$)|\\(?:$|\[))/.test(raw)) &&
        !(this.cfg.picture && this.cfg.imageRoot && /^ {0,3}!($|\[)/.test(raw)) &&
        !(this.cfg.heading && /^ {0,3}#{1,6}(?:[ \t]|$)/.test(raw)) &&
        !/^ {0,3}(?:[`~>|]|\s*$)/.test(raw) &&
        (this.paragraph ||
          this.cfg.tables === 'off' ||
          (raw.length >= 17 && !canBeHeader(raw)) ||
          /^#{1,6} /.test(raw))
      ) {
        this.inLine = true;
        this.paragraph = true;
        this.labelTail = raw.slice(-128);
        this.literalLine = false;
        out += this.prose(raw, false);
      } else if (raw.length > maxBlock) {
        if (this.block?.mark) {
          out += this.block.raw;
          this.block = { kind: 'literal', raw: '', mark: this.block.mark, close: this.block.close };
        } else out += this.finish();
        this.inLine = true;
        this.literalLine = true;
        this.labelTail = '';
        out += raw;
      } else this.tail = raw;
    }
    if (final) out += this.finish() + this.prose('');
    return out;
  }
}
export const render = (text, cfg = defaults, columns) =>
  new MarkdownStream(cfg, columns).feed(text, true);
