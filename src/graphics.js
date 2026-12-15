import { appearance, backgroundOf, backgroundReply } from './appearance.js';
import { randomBytes } from 'node:crypto';
import { fenced } from './cells.js';
import { vector, raster, encode } from './art.js';

export const wtCell = { width: 10, height: 20 };
// A Windows Terminal session can inherit TERM=dumb from its launcher. These
// hints allow a probe, but cannot enable graphics without an affirmative DA1.
const windowsTerminal = (env) => !!(env.WT_SESSION || env.WT_PROFILE_ID);
export function candidate(mode, env = process.env) {
  return (
    mode === 'sixel' ||
    (mode === 'auto' &&
      !env.SSH_TTY &&
      !env.TMUX &&
      !env.STY &&
      env.TERM_PROGRAM !== 'vscode' &&
      (windowsTerminal(env) || env.TERM !== 'dumb'))
  );
}
function attributes(s) {
  return /\x1b\[\?([\d;]+)c/.exec(s)?.[1].split(';').slice(1);
}
const cellReply = /\x1b\[6;(\d+);(\d+)t/;
export function capabilities(s) {
  if (!attributes(s)?.includes('4')) return;
  const size = cellReply.exec(s);
  const height = Number(size?.[1]),
    width = Number(size?.[2]);
  if (height >= 8 && height <= 80 && width >= 4 && width <= 40) return { width, height };
}
export async function detect(
  mode,
  input = process.stdin,
  output = process.stdout,
  env = process.env,
  theme = 'auto',
) {
  if (mode === 'off') return { reason: 'graphics 已关闭' };
  if (!output.isTTY) return { reason: '输出不是交互终端' };
  if (mode === 'sixel') return { cell: wtCell, reason: '手动指定' };
  if (!input.isTTY) return { reason: '输入不是交互终端' };
  if (!candidate(mode, env)) return { reason: '当前 IDE、远程会话或终端环境不适合自动探测' };
  const raw = input.isRaw;
  let reply = '';
  try {
    input.setRawMode(true);
    await new Promise((resolve) => {
      let grace;
      const timer = setTimeout(done, 500);
      function done() {
        clearTimeout(timer);
        clearTimeout(grace);
        input.off('data', read);
        resolve();
      }
      function read(chunk) {
        reply += chunk.toString('latin1');
        if (reply.length > 2048) return done();
        if (attributes(reply) && cellReply.test(reply)) {
          if (theme !== 'auto' || backgroundReply.test(reply)) return done();
          grace ??= setTimeout(done, 70);
        }
      }
      input.on('data', read);
      input.resume();
      output.write((theme === 'auto' ? '\x1b]11;?\x1b\\' : '') + '\x1b[c\x1b[16t');
    });
  } finally {
    input.pause();
    input.setRawMode(!!raw);
    const rest = reply.replace(backgroundReply, '').replace(/\x1b\[(?:\?[\d;]+c|6;\d+;\d+t)/g, '');
    if (rest) input.unshift(Buffer.from(rest, 'latin1'));
  }
  const background = backgroundOf(reply);
  const cell = capabilities(reply);
  if (cell) return { cell, background, reason: '终端已确认' };
  const da = attributes(reply);
  if (!da) return { reason: '未收到终端能力应答（DA1）' };
  if (!da.includes('4')) return { reason: '终端应答未声明 Sixel 支持' };
  if (cellReply.test(reply)) return { reason: '终端返回的单元格尺寸超出范围' };
  // Windows Terminal uses fixed virtual Sixel cells, independent of font DPI.
  if (windowsTerminal(env))
    return { cell: wtCell, background, reason: '已确认 Sixel，使用 Windows Terminal 默认尺寸' };
  return { reason: '未收到单元格尺寸应答（CSI 16 t）' };
}

// No escape sequences in the WebSocket or in the assistant's stored text. The
// markers are random per session, and each row identifies its original offset.
export class Pictures {
  bySource = new Map();
  byId = new Map();
  cache = new Map();
  constructor(cell, screen, options = {}) {
    this.theme = appearance(options.theme, options.background);
    this.scale = options.scale ?? 1;
    this.fixedWidth = options.width || 0;
    this.cell = cell;
    this.screen = screen;
  }
  picture = (src, columns) => {
    const existing = this.bySource.get(src);
    if (existing) return existing.block;
    if (this.byId.size >= 64 || columns < 20) return;
    const v = vector(src, this.theme);
    if (!v) return;
    const { width, height } = this.cell;
    const preferredRows = Math.round((this.screen.rows - 5) * this.scale);
    const maxRows = Math.min(56, Math.max(20, preferredRows), this.screen.rows - 2);
    const maxWidth = Math.min(columns, this.screen.columns - 6) * width;
    const image = raster(v, maxWidth, maxRows * height - 5, this.scale);
    if (!image) return;
    const id = randomBytes(5).toString('hex');
    const rows = Math.ceil((image.height + 5) / height);
    const block = fenced(
      Array.from({ length: rows }, (_, i) => `~${id}.${String(i).padStart(2, '0')}~`),
    );
    const item = { id, v, rows, block, maxWidth, inset: this.screen.columns - columns };
    this.bySource.set(src, item);
    this.byId.set(id, item);
    this.remember(item, maxWidth, image);
    return block;
  };
  remember(item, limit, image) {
    // Keep only a few pixel buffers, regenerating historical images on demand.
    const cached = { limit, image, band: null };
    this.cache.set(item.id, cached);
    if (this.cache.size > 6) this.cache.delete(this.cache.keys().next().value);
    return cached;
  }
  band(item, cols, first, count) {
    const { width, height } = this.cell;
    // When a narrow terminal expands, use its newly available columns. Keep
    // the original row allocation and honor any explicit --width cap.
    const expanded = this.fixedWidth
      ? item.maxWidth
      : Math.max(item.maxWidth, (this.screen.columns - item.inset) * width);
    const limit = Math.min(expanded, cols * width);
    let cached = this.cache.get(item.id);
    if (!cached || cached.limit !== limit) {
      const image = raster(item.v, limit, item.rows * height - 5, this.scale);
      if (!image) return;
      cached = this.remember(item, limit, image);
    }
    const key = `${first}/${count}`;
    if (cached.band?.key !== key) {
      const top = first * height;
      const data = encode(cached.image, top, top + count * height - 5);
      cached.band = { key, data };
    }
    return cached.band.data;
  }
  // Offline preview is linear: reserve the space before positioning the cursor.
  preview(text) {
    return text.replace(
      /^(?<!\r)(?:\r?\n){0,4}~([0-9a-f]{10})\.00~(?:\r?\n~\1\.\d{2}~)*(?=\r?$)(?:\r?\n){0,5}/gm,
      (s, id) => {
        const item = this.byId.get(id);
        if (!item) return s;
        const data = this.band(item, this.screen.columns, 0, item.rows);
        return '\r\n'.repeat(item.rows) + `\x1b7\x1b[${item.rows}A` + data + '\x1b8';
      },
    );
  }
}
