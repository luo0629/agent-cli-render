import { appearance, channels } from './appearance.js';
import { width } from './cells.js';
import bufferWidth from 'string-width';

export function tableStyles(cfg, theme, env = process.env) {
  if ((cfg.tables === 'off' && !cfg.alerts) || env.NO_COLOR || (env.TERM === 'dumb' && !env.WT_SESSION))
    return;
  return new TableStyles(theme ?? appearance(cfg.theme, undefined, env));
}

// Never copy arbitrary Markdown destinations into a terminal control string.
function webLink(target) {
  if (!target || target.length > 2048 || !/^https?:\/\//i.test(target) || /[\s\p{C}\\]/u.test(target))
    return;
  try {
    const url = new URL(target);
    if (!url.username && !url.password) return url.href;
  } catch {
    // Relative and invalid links still get an underlined label.
  }
}

export class TableStyles {
  rows = new Map();
  constructor(theme) {
    this.code = channels(theme.heading[1]).join(';');
    this.link = channels(theme.heading[0]).join(';');
  }
  span(text, { marks, target }) {
    const codes = [];
    if (marks.some((m) => /^(?:\*{2,3}|_{2,3})$/.test(m))) codes.push(1);
    if (marks.some((m) => /^(?:\*{1,3}|_{1,3})$/.test(m) && m.length !== 2)) codes.push(3);
    if (marks.includes('~~')) codes.push(9);
    if (marks.includes('link')) codes.push(4);
    if (marks.includes('code')) codes.push('38;2;' + this.code);
    else if (marks.includes('link')) codes.push('38;2;' + this.link);
    const styled = '\x1b[' + codes.join(';') + 'm' + text + '\x1b[0m';
    const url = webLink(target);
    return url ? '\x1b]8;;' + url + '\x1b\\' + styled + '\x1b]8;;\x1b\\' : styled;
  }
  preview = (text, runs) => {
    let out = '',
      offset = 0;
    for (const run of runs) {
      out += text.slice(offset, run.start) + this.span(text.slice(run.start, run.end), run);
      offset = run.end;
    }
    return out + text.slice(offset);
  };

  // The CLI gets plain Markdown, never ANSI. Keep a bounded index of styled
  // rows, and decorate only matching visible cells after a TUI redraw.
  record = (text, runs) => {
    if (/[\x00-\x1f\x7f-\x9f]/.test(text) || text.length > 4096) return text;
    const key = text.trim();
    if (!key || runs.length > 128 || (!runs.length && !this.rows.has(key))) return text;
    const indent = text.length - text.trimStart().length;
    const spans = runs.map((run) => {
      const label = text.slice(run.start, run.end);
      const prefix = text.slice(indent, run.start);
      return { x: width(prefix), bufferX: bufferWidth(prefix), label, value: this.span(label, run) };
    });
    const previous = this.rows.get(key);
    // Never pick an arbitrary URL when two visually identical rows disagree.
    if (
      previous !== undefined &&
      (previous === null ||
        previous.length !== spans.length ||
        previous.some((s, i) => s.x !== spans[i].x || s.value !== spans[i].value))
    ) {
      this.rows.set(key, null);
    } else {
      if (previous === undefined && this.rows.size >= 512)
        this.rows.delete(this.rows.keys().next().value);
      this.rows.set(key, spans);
    }
    return text;
  };

  draw(term) {
    if (!this.rows.size) return '';
    const b = term.buffer.active;
    let out = '';
    for (let y = 0; y < term.rows - 1; y++) {
      if (y === b.cursorY) continue;
      const line = b.getLine(b.baseY + y);
      if (!line || line.isWrapped) continue;
      const raw = line.translateToString(true).trimEnd();
      const start = raw.match(/^[ •●]*/)[0].length;
      let key = raw.slice(start);
      // OpenCode can have a sidebar after the grid.
      if (key.startsWith('│') && !this.rows.has(key)) {
        for (const match of key.matchAll(/│(?= {2,})/g)) {
          const candidate = key.slice(0, match.index + 1);
          if (this.rows.has(candidate)) {
            key = candidate;
            break;
          }
        }
      }
      const spans = this.rows.get(key);
      const prefix = raw.slice(0, start);
      if (!spans || width(prefix) + width(key) >= term.cols) continue;
      // A wrapped stacked value can be an ordinary word. Only repaint it
      // alongside its field, not on an unrelated line in the conversation.
      if (!key.startsWith('│') && !key.includes(' : ')) {
        const above = b
          .getLine(b.baseY + y - 1)
          ?.translateToString(true)
          .trimEnd();
        if (!start || !above || (!above.includes(' : ') && !above.endsWith(' :'))) continue;
      }
      // Reject stale positions (e.g. a TUI using different emoji widths).
      for (const { x, bufferX, label, value } of spans) {
        // xterm's headless buffer uses narrow ambiguous cells even if the
        // physical terminal reports wide ones.
        const col = bufferWidth(prefix) + bufferX;
        if (!label.trim() || line.translateToString(false, col, col + bufferWidth(label)) !== label)
          continue;
        out += `\x1b[${y + 1};${width(prefix) + x + 1}H` + value;
      }
    }
    return out ? '\x1b7' + out + '\x1b8' : '';
  }
}
