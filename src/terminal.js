import pty from 'node-pty';
import xterm from '@xterm/headless';
import { EventEmitter } from 'node:events';

const move = (y, x) => `\x1b[${y + 1};${x + 1}H`;
// Only paint contiguous, identifiable, otherwise empty rows. Never assume an
// image remains at its previous coordinates after a scroll, modal or resize.
export class Overlay {
  previous = new Set();
  constructor(pictures) {
    this.pictures = pictures;
  }
  draw(term, dirty = false) {
    const b = term.buffer.active;
    const groups = [];
    for (let y = 0; y < term.rows - 1; y++) {
      const text = b.getLine(b.baseY + y)?.translateToString(true) || '';
      const m = /^([ •]*)~([0-9a-f]{10})\.(\d{2})~$/.exec(text);
      if (!m) continue;
      const item = this.pictures.byId.get(m[2]);
      const x = m[1].length,
        i = Number(m[3]);
      if (!item || i >= item.rows) continue;
      const prev = groups.at(-1);
      if (
        prev?.item === item &&
        prev.x === x &&
        prev.y + prev.count === y &&
        prev.first + prev.count === i
      )
        prev.count++;
      else groups.push({ item, x, y, first: i, count: 1 });
    }
    const seen = new Set();
    let out = '';
    for (const { item, x, y, first, count } of groups) {
      const key = [item.id, x, y, first, count, term.cols, b.type].join(':');
      seen.add(key);
      if (this.previous.has(key) && dirty !== true && !dirty?.has?.(item.id)) continue;
      const cols = term.cols - x - 1;
      let data;
      try {
        data = this.pictures.band(item, cols, first, count);
      } catch {}
      for (let j = 0; j < count; j++) out += move(y + j, x) + `\x1b[${cols}X`;
      out += move(y, x) + (data ?? '[Mermaid]');
    }
    this.previous = seen;
    return out ? out + move(b.cursorY, Math.min(term.cols - 1, b.cursorX)) : '';
  }
}
// ConPTY can send multiple screens in one write. Commit each completed image
// before the next line scrolls its top into terminal history. A parser callback
// serializes the original bytes and their overlay in exactly the same order.
export function frameParts(data, pictures, rows, tail = '') {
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
export function startTerminal(exe, args, env, pictures) {
  const input = process.stdin,
    output = process.stdout;
  const cols = output.columns,
    rows = output.rows;
  const term = new xterm.Terminal({ cols, rows, scrollback: 0, allowProposedApi: true });
  const overlay = new Overlay(pictures);
  const handle = new EventEmitter();
  const child = pty.spawn(exe, args, { env, cwd: process.cwd(), cols, rows });
  const raw = input.isRaw;
  // Win32 may not emit a resize event until the next keyboard event in raw mode.
  const sizePoll = setInterval(() => output._refreshSize?.(), 300);
  sizePoll.unref();
  let ended = false,
    timer,
    pending = 0,
    dirty = true,
    tail = '';
  handle.exitCode = null;
  function cleanup() {
    if (ended) return;
    ended = true;
    clearTimeout(timer);
    clearInterval(sizePoll);
    output.off('resize', resize);
    input.off('data', forward);
    input.pause();
    input.setRawMode(!!raw);
    process.off('exit', cleanup);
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
  function schedule() {
    if (ended || pending || timer || !pictures.byId.size) return;
    timer = setTimeout(() => {
      timer = null;
      if (ended || pending) return;
      const layer = overlay.draw(term, dirty);
      dirty = false;
      if (layer) output.write(layer);
    }, 30);
  }
  function resize() {
    const w = output.columns,
      h = output.rows;
    if (!w || !h || ended) return;
    dirty = true;
    term.resize(w, h);
    child.resize(w, h);
    schedule();
  }
  child.onData((data) => {
    if (ended) return;
    const parts = pictures.byId.size ? frameParts(data, pictures, term.rows, tail) : [data];
    tail = (tail + data).slice(-100).split('\n').at(-1);
    for (const part of parts) {
      pending++;
      term.write(part, () => {
        pending--;
        if (ended) return;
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
        if (pictures.byId.size && part.endsWith('\n') && dirty) {
          layer = overlay.draw(term, dirty);
          dirty = false;
        }
        // The mirror needs the sentinels, but they must not flash on the physical terminal.
        const display = part.replace(/~([\da-f]{10})\.\d\d~/g, (text, id) =>
          pictures.byId.has(id) ? ' '.repeat(text.length) : text,
        );
        output.write((pictures.headings?.paint(display) ?? display) + layer);
        schedule();
      });
    }
  });
  output.on('resize', resize);
  process.on('exit', cleanup);
  input.setRawMode(true);
  input.on('data', forward);
  input.resume();
  return handle;
}
