import { imageId, deleteKitty } from './kitty.js';
import { diagram } from './diagrams.js';
import { defaults } from './config.js';
import { wrap, width } from './cells.js';
import { formula } from './formula.js';
import pty from 'node-pty';
import xterm from '@xterm/headless';
import { EventEmitter } from 'node:events';

const move = (y, x) => `\x1b[${y + 1};${x + 1}H`;
const begin = '\x1b[?2026h';
const end = '\x1b[?2026l';

// Keep one synchronized update, but avoid making an entire screen of text and
// pixel data one very large console write. Never bisect a UTF-16 character.
export function writeFrame(output, frame) {
  const limit = 8192;
  for (let i = 0; i < frame.length; ) {
    let stop = Math.min(i + limit, frame.length);
    if (stop < frame.length && /[\ud800-\udbff]/.test(frame[stop - 1])) stop--;
    output.write(frame.slice(i, stop));
    i = stop;
  }
}

// ConPTY packets can split a CSI, a marker, or a whole synchronized update.
// Do not release a partial Codex scroll frame before its pixels are ready.
export class SyncFrames {
  tail = '';
  feed(data) {
    data = this.tail + data;
    const frames = [];
    this.tail = '';
    let i = 0;
    while (i < data.length) {
      const start = data.indexOf(begin, i);
      if (start < 0) {
        let n = Math.min(begin.length - 1, data.length - i);
        while (n && !data.endsWith(begin.slice(0, n))) n--;
        if (data.length - n > i) frames.push(data.slice(i, data.length - n));
        this.tail = data.slice(data.length - n);
        break;
      }
      if (start > i) frames.push(data.slice(i, start));
      const stop = data.indexOf(end, start + begin.length);
      if (stop < 0) {
        this.tail = data.slice(start);
        if (this.tail.length > 512 * 1024) frames.push(this.flush());
        break;
      }
      i = stop + end.length;
      frames.push(data.slice(start, i));
    }
    return frames;
  }
  flush() {
    const rest = this.tail;
    this.tail = '';
    return rest;
  }
}
// Never occupy rows the TUI has not reserved. Reflow first, then prefer a
// source summary to cutting a character diagram in the middle of a box.
export function compactRows(item, cols) {
  const src = item.src?.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, ' ') ?? '';
  if (cols < 2 || !src) return [];
  if (item.v?.ink && item.rows >= 2) {
    const rows = formula(src, cols)?.rows;
    if (rows && rows.length <= item.rows) return rows;
  }
  const body = !item.v?.ink && cols >= 16 && diagram(src, cols, { ...defaults, mermaid: 'compact' }, '');
  const lines = body && /^```text\n([\s\S]*)\n```$/.exec(body)?.[1].split('\n');
  if (lines && lines.length <= item.rows && lines.every((s) => width(s) <= cols)) return lines;
  const summary = wrap(
    item.v?.text ??
      src
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .join(' · '),
    cols,
  );
  if (summary.length > item.rows) {
    summary.length = item.rows;
    const remaining = cols - width('…');
    const prefix = wrap(summary.at(-1), remaining)[0];
    summary[item.rows - 1] = (width(prefix) <= remaining ? prefix : '') + '…';
  }
  return summary.filter((s) => width(s) <= cols);
}
// Only paint contiguous, identifiable, otherwise empty rows. Never assume an
// image remains at its previous coordinates after a scroll, modal or resize.
export class Overlay {
  previous = new Set();
  occupied = new Map();
  placements = new Map();
  release() {
    let out = '';
    for (const id of this.placements.values()) out += deleteKitty(id, this.pictures.passthrough);
    this.placements.clear();
    return out;
  }
  // A delta can change only the last digit of a marker. Paint before the
  // synchronized update closes, even if it did not contain a complete ID.
  compose(term, frame, dirty) {
    const old = this.occupied;
    // A TUI may erase the tail of a marker row without changing any of
    // its text. The mirror still has the same key but the pixels are gone.
    if (old.size && /\x1b\[[\d;]*[KX]/.test(frame)) {
      for (const [, row] of frame.matchAll(/\x1b\[(\d+);\d+H/g)) {
        if (old.has(+row - 1)) {
          dirty = true;
          break;
        }
      }
    }
    const layer = this.draw(term, dirty);
    let erase = '';
    if (term.buffer.active.type === 'alternate' && !frame.includes('\x1b[?1049')) {
      for (const [y, { x, cols, marker }] of old) {
        if (this.occupied.has(y) || y >= term.rows || x >= term.cols - 1) continue;
        const clearCols = Math.min(cols ?? term.cols - x - 1, term.cols - x - 1);
        erase += move(y, x) + `\x1b[${clearCols}X`;
        // An unchanged cell is omitted from the TUI diff. If the old ID
        // shares a letter with the new text, restore just that letter.
        const line = term.buffer.active.getLine(y);
        for (let i = 0; i < marker.length; i++) {
          if (line?.getCell(x + i)?.getChars() === marker[i]) erase += move(y, x + i) + marker[i];
        }
      }
    }
    // Clear vacated image rows BEFORE applying the text diff, never after.
    const prefix = erase ? '\x1b7' + erase + '\x1b8' : '';
    // A multi-screen update may already have sent its opening delimiter.
    const opening = frame.startsWith(begin) ? begin : '';
    return opening + prefix + frame.slice(opening.length, -end.length) + layer + end;
  }
  constructor(pictures) {
    this.pictures = pictures;
  }
  draw(term, dirty = false) {
    const b = term.buffer.active;
    const groups = [];
    this.occupied = new Map();
    for (let y = 0; y < term.rows - 1; y++) {
      const line = b.getLine(b.baseY + y);
      const text = line?.translateToString(true) || '';
      const m = /^([ •●]*)~([0-9a-f]{10})\.(\d{2})~(.*)/.exec(text);
      if (!m) continue;
      const item = this.pictures.byId.get(m[2]);
      const x = m[1].length,
        i = Number(m[3]);
      if (!item || i >= item.rows) continue;
      // OpenTUI fills empty cells and may draw a separate pane on the same row.
      const markerLen = 15;
      const baseCell = line.getCell(x);
      const baseBg = baseCell?.getBgColor(),
        baseBgMode = baseCell?.getBgColorMode();
      let rightEdge = x + markerLen;
      for (; rightEdge < term.cols; rightEdge++) {
        const cell = line.getCell(rightEdge);
        if (
          cell.getChars().trim() ||
          cell.getBgColor() !== baseBg ||
          cell.getBgColorMode() !== baseBgMode
        )
          break;
      }
      if (rightEdge < term.cols && (rightEdge - x - markerLen < 2 || rightEdge - x < 20)) continue;
      const rowCols = rightEdge - x - 1;
      if (rowCols < 2) continue;
      if (b.type === 'alternate')
        this.occupied.set(y, { x, cols: rowCols, marker: text.slice(x, x + markerLen) });
      const prev = groups.at(-1);
      if (
        prev?.item === item &&
        prev.x === x &&
        prev.y + prev.count === y &&
        prev.first + prev.count === i
      ) {
        prev.count++;
        prev.cols = Math.min(prev.cols, rowCols);
      } else groups.push({ item, x, y, first: i, count: 1, cols: rowCols });
    }
    const seen = new Set();
    const next = new Map();
    let out = '';
    for (const { item, x, y, first, count, cols } of groups) {
      const key = [item.id, x, y, first, count, cols, b.type].join(':');
      seen.add(key);
      if (this.previous.has(key) && dirty !== true && !dirty?.has?.(item.id)) {
        if (this.placements.has(key)) {
          next.set(key, this.placements.get(key));
          this.placements.delete(key);
        }
        continue;
      }
      const placement =
        this.pictures.protocol === 'kitty' && b.type === 'alternate' ? imageId() : undefined;
      let data;
      try {
        // Start at the first visible row. Only the last tile can be short:
        // a partial six-pixel band in the middle would leave a blank seam.
        const step = this.pictures.tileRows || count;
        data = '';
        let shift = 0;
        for (let i = first; i < first + count; ) {
          const n = Math.min(first + count - i, step);
          const bytes = this.pictures.band(item, cols, i, n, placement);
          if (bytes == null) {
            data = undefined;
            break;
          }
          if (i === first) shift = this.pictures.offset?.(item, cols) ?? 0;
          if (bytes) data += move(y + i - first, x + shift) + bytes;
          i += n;
        }
      } catch {
        data = undefined;
      }
      for (let j = 0; j < count; j++) out += move(y + j, x) + `\x1b[${cols}X`;
      if (data != null) {
        if (placement && data) next.set(key, placement);
        out += data;
      } else {
        const rows = compactRows(item, cols);
        for (let j = 0; j < count; j++) if (rows[first + j]) out += move(y + j, x) + rows[first + j];
      }
    }
    out = this.release() + out;
    this.placements = next;
    this.previous = seen;
    return out ? out + move(b.cursorY, Math.min(term.cols - 1, b.cursorX)) : '';
  }
}
// ConPTY can send multiple screens in one write. Commit each completed image
// before the next line scrolls its top into terminal history. A parser callback
// serializes the original bytes and their overlay in exactly the same order.
export function frameParts(data, pictures, rows, tail = '', alternate = false) {
  // Normal-screen updates can append more than a viewport in a single synchronized
  // frame. Paint at completed images inside the original begin/end pair. Alternate
  // screens are differential redraws: only their final positions are safe to paint.
  if (data.startsWith(begin) && (alternate || data.includes('\x1b[?1049'))) return [data];
  const parts = [];
  let start = 0;
  for (const match of (tail + data).matchAll(/~([\da-f]{10})\.(\d{2})~[^\n~]*\n/g)) {
    const item = pictures.byId.get(match[1]);
    const i = Number(match[2]) + 1;
    if (!item || (i !== item.rows && i % Math.max(1, rows - 3))) continue;
    const end = match.index + match[0].length - tail.length;
    parts.push(data.slice(start, end));
    start = end;
  }
  if (start < data.length) parts.push(data.slice(start));
  return parts;
}
export function startTerminal(exe, args, env, pictures, screen, tables) {
  const images = pictures?.byId ?? new Map();
  const input = process.stdin,
    output = process.stdout;
  const cols = output.columns,
    rows = output.rows;
  const term = new xterm.Terminal({ cols, rows, scrollback: 0, allowProposedApi: true });
  const overlay = screen ?? new Overlay(pictures);
  const handle = new EventEmitter();
  // The system ConPTY can lose blank cells following double-width glyphs
  // during differential scrolling. The bundled DLL preserves native VT.
  const windows = process.platform === 'win32';
  const child = pty.spawn(exe, args, {
    env,
    cwd: process.cwd(),
    cols,
    rows,
    ...(windows ? { useConptyDll: true } : { name: env.TERM || 'xterm-256color' }),
  });
  const raw = input.isRaw;
  const frames = new SyncFrames();
  let flushTimer;
  // Win32 may not emit a resize event until the next keyboard event in raw mode.
  const sizePoll = windows ? setInterval(() => output._refreshSize?.(), 300) : undefined;
  sizePoll?.unref();
  let ended = false,
    timer,
    settleTimer,
    pending = 0,
    dirty = true,
    tail = '';
  handle.exitCode = null;
  function cleanup() {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    clearTimeout(settleTimer);
    clearTimeout(flushTimer);
    clearInterval(sizePoll);
    output.off('resize', resize);
    input.off('data', forward);
    input.pause();
    input.setRawMode(!!raw);
    process.off('exit', cleanup);
    const clear = overlay.release?.();
    if (clear) writeFrame(output, clear);
    term.dispose();
  }
  handle.kill = () => {
    cleanup();
    child.kill();
  };
  child.onExit(({ exitCode }) => {
    handle.exitCode = exitCode;
    cleanup();
    handle.emit('exit', exitCode);
  });
  function forward(bytes) {
    child.write(bytes.toString('utf8'));
  }
  // The physical terminal can invalidate a just-painted image during a
  // burst of wheel updates. Repair once after the last change, using the
  // current mirror (never stale positions, normal scrollback or a modal).
  function settle() {
    clearTimeout(settleTimer);
    if (!overlay.occupied.size) return;
    settleTimer = setTimeout(() => {
      if (ended || term.buffer.active.type !== 'alternate') return;
      if (pending || frames.tail) return settle();
      const layer = overlay.draw(term, true);
      if (layer) writeFrame(output, begin + layer + end);
    }, 120);
  }
  function schedule() {
    if (ended || pending || timer || (!screen && !images.size && !tables?.rows.size)) return;
    timer = setTimeout(() => {
      timer = null;
      if (ended || pending || frames.tail) return;
      if (screen) {
        const layer = screen.draw(term);
        if (layer) writeFrame(output, begin + layer + end);
        return;
      }
      const layer = (images.size ? overlay.draw(term, dirty) : '') + (tables?.draw(term) ?? '');
      dirty = false;
      if (layer) {
        writeFrame(output, begin + layer + end);
        settle();
      }
    }, 30);
  }
  function resize() {
    const w = output.columns,
      h = output.rows;
    if (!w || !h || ended) return;
    dirty = true;
    screen?.reset();
    term.resize(w, h);
    child.resize(w, h);
    schedule();
  }
  child.onData((data) => {
    if (ended) return;
    clearTimeout(flushTimer);
    for (const frame of frames.feed(data)) enqueue(frame);
    // Never stall interactive input if a child omits a closing control.
    if (frames.tail) flushTimer = setTimeout(() => enqueue(frames.flush()), 100);
  });
  function enqueue(data) {
    if (ended || !data) return;
    const synchronized = data.startsWith(begin) && data.endsWith(end);
    const parts = pictures?.byId.size
      ? frameParts(data, pictures, term.rows, tail, term.buffer.active.type === 'alternate')
      : [data];
    tail = (tail + data).slice(-100).split('\n').at(-1);
    for (const part of parts) {
      pending++;
      term.write(part, () => {
        pending--;
        if (ended) return;
        if (screen) {
          // Restore the original cells before Codex applies its incremental diff.
          clearTimeout(timer);
          timer = null;
          const restore = screen.before();
          if (synchronized) {
            const layer = screen.draw(term);
            writeFrame(output, begin + restore + part.slice(begin.length, -end.length) + layer + end);
          } else {
            writeFrame(output, restore + part);
            schedule();
          }
          return;
        }
        if (/\x1b\[(?:[02]?J|\?1049[hl])/.test(part)) dirty = true;
        else if (dirty !== true && part.includes('~')) {
          const ids = [...part.matchAll(/~([\da-f]{10})\.\d\d~/g)].map((m) => m[1]);
          if (!ids.length) dirty = true;
          else {
            dirty ||= new Set();
            for (const id of ids) dirty.add(id);
          }
        }
        let layer = '';
        if (images.size && part.endsWith('\n') && dirty) {
          layer = overlay.draw(term, dirty);
          dirty = false;
        }
        // The mirror needs the sentinels, but they must not flash on the physical terminal.
        const display = part.replace(/~([\da-f]{10})\.\d\d~/g, (text, id) =>
          images.has(id) ? ' '.repeat(text.length) : text,
        );
        let painted = pictures?.headings?.paint(display) ?? display;
        if (synchronized && part.endsWith(end) && tables?.rows.size) {
          const styled = tables.draw(term);
          if (styled) painted = painted.slice(0, -end.length) + styled + end;
        }
        if (images.size && synchronized && part.endsWith(end)) {
          const composed = overlay.compose(term, painted, dirty);
          writeFrame(output, composed);
          if (composed.includes('\x1bP0;1;q')) settle();
          dirty = false;
        } else {
          writeFrame(output, painted + layer);
          if (layer) settle();
          if (!synchronized) schedule();
        }
      });
    }
  }
  output.on('resize', resize);
  process.on('exit', cleanup);
  input.setRawMode(true);
  input.on('data', forward);
  input.resume();
  return handle;
}
