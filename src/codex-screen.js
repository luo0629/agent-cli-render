import { width } from './cells.js';
import { formula } from './formula.js';
import { alertStart } from './markdown.js';
import { render } from './stream.js';

// A profile, a custom server or a worktree has to be initialized by Codex itself.
// Only use the rows already occupied by a complete visible block. No transcript,
// config writes, simulated input, or file/image loading from terminal contents.
export function codexScreen(cfg) {
  const options = {
    ...cfg,
    plainBlocks: true,
    compactFallback: true,
    picture: undefined,
    imageRoot: '',
  };
  let restore = '';
  return {
    reset() {
      restore = '';
    },
    before() {
      const previous = restore;
      restore = '';
      return previous;
    },
    draw(term) {
      const b = term.buffer.active;
      const cols = term.cols - 3;
      if (cols < 16) return '';
      let assistant = false,
        out = '',
        undo = '';
      const pos = (y) => `\x1b[${y + 1};3H\x1b[${cols}X`;
      const rows = [];
      for (let y = 0; y < term.rows - 1; y++) {
        const line = b.getLine(b.baseY + y);
        const raw = line?.translateToString(true).trimEnd() ?? '';
        if (/^• /.test(raw)) assistant = true;
        else if (raw && !raw.startsWith('  ')) assistant = false;
        const text = raw.slice(2);
        rows.push(
          assistant &&
            raw &&
            !line.isWrapped &&
            y !== b.cursorY &&
            !/[\x00-\x1f\x7f-\x9f]/.test(text) &&
            width(text) <= cols
            ? text
            : null,
        );
      }
      for (let i = 0; i < rows.length; i++) {
        const first = rows[i]?.trim();
        if (!first) continue;
        let last = i;
        const close =
          first === '\\['
            ? '\\]'
            : first === '$$'
              ? '$$'
              : /^```(?:math|latex|mermaid)$/.test(first)
                ? '```'
                : null;
        if (close) {
          last++;
          while (last - i < 64 && rows[last] != null && rows[last].trim() !== close) last++;
          if (rows[last]?.trim() !== close) continue;
        } else if (alertStart.test(first)) {
          while (last - i < 64 && rows[last + 1]?.startsWith('>')) last++;
        } else if (first.startsWith('|')) {
          while (last - i < 64 && rows[last + 1]?.startsWith('|')) last++;
        } else if (!/^(?:\\\[|\$\$)/.test(first)) continue;
        const lines = rows.slice(i, last + 1);
        const src = lines.join('\n');
        if (src.length > 4096) continue;
        const result = render(src, options, () => term.cols);
        if (result === src) {
          i = last;
          continue;
        }
        let replacement = result.split('\n');
        // A TUI diff cannot gain lines: omit only the outer box, never data.
        if (alertStart.test(first) || first.startsWith('|')) {
          if (!result.startsWith('╭') || !result.endsWith('╯')) continue;
          replacement = replacement.slice(1, -1);
        } else if (
          replacement.length > lines.length &&
          replacement.length === 3 &&
          cfg.math &&
          !first.includes('mermaid')
        ) {
          const text = formula(close ? lines.slice(1, -1).join('\n') : first.slice(2, -2))?.text;
          if (text) replacement = [text];
        }
        if (
          replacement.length > lines.length ||
          replacement.some((s) => width(s) > cols || /[\x00-\x1f\x7f-\x9f]/.test(s))
        )
          continue;
        for (let j = 0; j < lines.length; j++) {
          undo += pos(i + j) + lines[j];
          out += pos(i + j) + (replacement[j] ?? '');
        }
        i = last;
      }
      restore = undo ? '\x1b7' + undo + '\x1b8' : '';
      return out ? '\x1b7' + out + '\x1b8' : '';
    },
  };
}
