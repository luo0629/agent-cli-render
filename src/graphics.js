import { createRequire } from 'node:module';
import { formula } from './formula.js';
import { localImage } from './images.js';
import { imageId, queryKitty, transport, kittyPayload, transmitKitty } from './kitty.js';
import {
  appearance,
  channels,
  backgroundOf,
  backgroundReply,
  foregroundReply,
  foregroundOf,
} from './appearance.js';
import { randomBytes } from 'node:crypto';
import { fenced } from './cells.js';
import { vector, raster, encode } from './art.js';

const require = createRequire(import.meta.url);
function mathVector(source, theme) {
  const parsed = formula(source);
  if (!parsed?.complex) return;
  try {
    return require('./math-svg.cjs')(parsed.tex, theme, parsed.text);
  } catch {
    return;
  }
}

export const wtCell = { width: 10, height: 20 };
// A Windows Terminal session can inherit TERM=dumb from its launcher. These
// hints allow a probe, but cannot enable graphics without an affirmative DA1.
const windowsTerminal = (env) => !!(env.WT_SESSION || env.WT_PROFILE_ID);
export function candidate(mode, env = process.env) {
  return (
    mode === 'sixel' ||
    mode === 'kitty' ||
    (mode === 'auto' && !env.STY && (windowsTerminal(env) || env.TERM !== 'dumb'))
  );
}
function attributes(s) {
  return /\x1b\[\?([\d;]+)c/.exec(s)?.[1].split(';').slice(1);
}
const cellReply = /\x1b\[6;(\d+);(\d+)t/;
export function capabilities(s) {
  if (attributes(s)?.includes('4')) return geometry(s);
}
function geometry(s) {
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
  allowTmux = false,
) {
  if (mode === 'off') return { reason: 'graphics 已关闭' };
  if (!output.isTTY) return { reason: '输出不是交互终端' };
  const passthrough = !!(env.TMUX && allowTmux);
  if (mode === 'sixel' || mode === 'kitty')
    return { cell: wtCell, protocol: mode, passthrough, reason: '手动指定' };
  if (!input.isTTY) return { reason: '输入不是交互终端' };
  if (!candidate(mode, env)) return { reason: '当前终端环境不适合自动探测' };
  const askKitty = passthrough || (!env.TMUX && !windowsTerminal(env) && env.TERM_PROGRAM !== 'vscode');
  const id = imageId();
  const kittyReply = new RegExp(`\\x1b_Gi=${id}(?:,[^;\\x1b]*)?;([^\\x1b]*)\\x1b\\\\`);
  const raw = input.isRaw;
  let reply = '';
  try {
    input.setRawMode(true);
    await new Promise((resolve) => {
      let grace;
      const timer = setTimeout(done, env.SSH_TTY ? 1200 : 500);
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
          if (
            (!askKitty || kittyReply.test(reply)) &&
            (theme !== 'auto' || (backgroundReply.test(reply) && foregroundReply.test(reply)))
          )
            return done();
          grace ??= setTimeout(done, 70);
        }
      }
      input.on('data', read);
      input.resume();
      const queries = [
        theme === 'auto' ? '\x1b]10;?\x1b\\' : '',
        theme === 'auto' ? '\x1b]11;?\x1b\\' : '',
        askKitty ? queryKitty(id) : '',
        '\x1b[c',
        '\x1b[16t',
      ];
      output.write(queries.map((q) => transport(q, passthrough)).join(''));
    });
  } finally {
    input.pause();
    input.setRawMode(!!raw);
    const rest = (askKitty ? reply.replace(kittyReply, '') : reply)
      .replace(backgroundReply, '')
      .replace(foregroundReply, '')
      .replace(/\x1b\[(?:\?[\d;]+c|6;\d+;\d+t)/g, '');
    if (rest) input.unshift(Buffer.from(rest, 'latin1'));
  }
  const background = backgroundOf(reply);
  const foreground = foregroundOf(reply);
  const kitty = askKitty && kittyReply.exec(reply)?.[1] === 'OK';
  const protocol = kitty ? 'kitty' : 'sixel';
  const cell = kitty ? geometry(reply) : capabilities(reply);
  if (cell) return { cell, background, foreground, protocol, passthrough, reason: '终端已确认' };
  if (kitty) return { reason: 'Kitty 已确认，但未取得有效的单元格尺寸（CSI 16 t）' };
  if (env.TMUX && !passthrough)
    return { reason: 'tmux 未确认图形和单元格尺寸；可在允许透传后设置 tmuxPassthrough: true' };
  const da = attributes(reply);
  if (!da) return { reason: '未收到终端能力应答（DA1）' };
  if (!da.includes('4')) return { reason: '终端未确认 Sixel 或 Kitty 支持' };
  if (cellReply.test(reply)) return { reason: '终端返回的单元格尺寸超出范围' };
  // Windows Terminal uses fixed virtual Sixel cells, independent of font DPI.
  if (windowsTerminal(env))
    return {
      cell: wtCell,
      protocol,
      passthrough,
      background,
      foreground,
      reason: '已确认 Sixel，使用 Windows Terminal 默认尺寸',
    };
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
    if (options.foreground) this.theme.fg = options.foreground;
    this.imageRoot = options.imageRoot;
    this.scale = options.scale ?? 1;
    this.fixedWidth = options.width || 0;
    this.cell = cell;
    this.protocol = options.protocol ?? 'sixel';
    this.passthrough = options.passthrough;
    // Each interior tile must end on a complete six-pixel Sixel band.
    this.tileRows = this.protocol === 'kitty' ? 0 : cell.height % 2 === 0 ? 9 : 6;
    this.screen = screen;
  }
  picture = (src, columns, kind = 'mermaid') => {
    const key = kind === 'mermaid' ? src : kind + '\0' + src;
    const existing = this.bySource.get(key);
    if (existing) return existing.block;
    if (this.byId.size >= 64 || columns < 20) return;
    const v =
      kind === 'math'
        ? mathVector(src, this.theme)
        : kind === 'image'
          ? localImage(src, this.imageRoot, this.theme)
          : vector(src, this.theme);
    if (!v) return;
    const { width, height } = this.cell;
    if (this.screen.rows < 4) return;
    const maxWidth = Math.min(columns, this.screen.columns - 6) * width;
    const image = this.fit(v, maxWidth);
    if (!image) return;
    const id = randomBytes(5).toString('hex');
    const rows = image.rows ?? Math.ceil((image.height + 5) / height);
    const block = fenced(
      Array.from({ length: rows }, (_, i) => `~${id}.${String(i).padStart(2, '0')}~`),
    );
    const item = { id, src, v, rows, block, maxWidth, inset: this.screen.columns - columns };
    this.bySource.set(key, item);
    this.byId.set(id, item);
    this.remember(item, maxWidth, image);
    return block;
  };
  fit(v, limit, slots = 96) {
    // Leave space for the composer and surrounding prose. Use the same
    // policy on first paint, cache misses and width / height changes.
    const height = this.cell.height;
    const viewport = Math.max(1, this.screen.rows - 2) * height * 0.78;
    const hiDpi = v.ink && this.protocol === 'kitty' && height <= 24;
    const image = raster(v, limit, slots * height - 5, this.scale, height, viewport, hiDpi ? 2 : 1);
    if (image && v.ink) {
      // Kitty accepts straight alpha. Sixel only has transparent/opaque pixels:
      // blend the edge coverage against the terminal, leaving empty pixels clear.
      const fg = channels(v.ink);
      const bg = channels(this.theme.bg);
      const pixels = image.pixels;
      for (let i = 0; i < pixels.length; i += 4) {
        const alpha = pixels[i + 3] / 255;
        if (!alpha) continue;
        // Sixel clients may enlarge the bitmap. Give fine strokes the coverage
        // of two passes at the same position, preserving fully transparent gaps.
        // Kitty carries the original alpha separately and needs straight RGB.
        const coverage = this.protocol === 'kitty' ? 1 : alpha * (2 - alpha);
        for (let c = 0; c < 3; c++) {
          // Resvg returns premultiplied channels, including explicit TeX colors.
          const ink = v.colored ? Math.min(255, pixels[i + c] / alpha) : fg[c];
          pixels[i + c] = Math.round(ink * coverage + bg[c] * (1 - coverage));
        }
        if (this.protocol !== 'kitty') pixels[i + 3] = 255;
      }
      if (image.density > 1) {
        // Use whole transparent cells so the client never stretches a fraction
        // bar or rescales a clipped band differently from the full equation.
        const cellWidth = this.cell.width * image.density;
        const cellHeight = height * image.density;
        const columns = Math.ceil(image.width / cellWidth);
        const rows = Math.ceil((image.height + 5 * image.density) / cellHeight);
        const w = columns * cellWidth,
          h = rows * cellHeight;
        const padded = Buffer.alloc(w * h * 4);
        for (let y = 0; y < image.height; y++) {
          const start = y * image.width * 4;
          padded.set(pixels.subarray(start, start + image.width * 4), y * w * 4);
        }
        return { width: w, height: h, pixels: padded, columns, rows, cellHeight };
      }
    }
    return image;
  }
  remember(item, limit, image) {
    // Keep only a few pixel buffers, regenerating historical images on demand.
    const cached = { limit, screenRows: this.screen.rows, image, bands: new Map() };
    this.cache.set(item.id, cached);
    if (this.cache.size > 6) this.cache.delete(this.cache.keys().next().value);
    return cached;
  }
  band(item, cols, first, count, placement) {
    const { width, height } = this.cell;
    // When a narrow terminal expands, use its newly available columns. Keep
    // the original row allocation and honor any explicit --width cap.
    const expanded = this.fixedWidth
      ? item.maxWidth
      : Math.max(item.maxWidth, (this.screen.columns - item.inset) * width);
    const limit = Math.min(expanded, cols * width);
    let cached = this.cache.get(item.id);
    if (!cached || cached.limit !== limit || cached.screenRows !== this.screen.rows) {
      const image = this.fit(item.v, limit, item.rows);
      if (!image) return;
      cached = this.remember(item, limit, image);
    }
    const key = `${first}/${count}`;
    if (!cached.bands.has(key)) {
      const bandHeight = cached.image.cellHeight ?? height;
      const top = first * bandHeight;
      // Sixel writes six pixels per band. Only an incomplete band could
      // spill into the next text row. Keep full bands at interior cuts.
      const data =
        this.protocol === 'kitty'
          ? kittyPayload(cached.image, top, top + count * bandHeight)
          : transport(
              encode(cached.image, top, top + Math.floor((count * height) / 6) * 6),
              this.passthrough,
            );
      if (cached.bands.size >= 20) cached.bands.delete(cached.bands.keys().next().value);
      cached.bands.set(key, data);
    }
    const data = cached.bands.get(key);
    return this.protocol === 'kitty' ? transmitKitty(data, placement, this.passthrough) : data;
  }
  // Measure the raster selected by band() in logical terminal pixels.
  offset(item, cols) {
    const image = this.cache.get(item.id)?.image;
    if (!image) return 0;
    const { width } = this.cell;
    const pixels = image.columns ? image.columns * width : image.width / (image.density ?? 1);
    if (pixels >= cols * width * 0.6) return 0;
    const occupied = image.columns ?? Math.ceil(pixels / width);
    return Math.max(0, Math.floor((cols - occupied) / 2));
  }
  // Offline preview is linear: reserve the space before positioning the cursor.
  preview(text) {
    return text.replace(
      /^(?<!\r)(?:\r?\n){0,4}~([0-9a-f]{10})\.00~(?:\r?\n~\1\.\d{2}~)*(?=\r?$)(?:\r?\n){0,5}/gm,
      (s, id) => {
        const item = this.byId.get(id);
        if (!item) return s;
        // Reserve one viewport at a time: cursor-up cannot reach scrollback.
        // Align interior cuts to six rows so no source pixels are skipped.
        const room = Math.max(1, this.screen.rows - 2);
        const step = item.rows <= room ? room : Math.max(1, Math.floor(room / 6) * 6);
        let result = '';
        for (let first = 0; first < item.rows; first += step) {
          const count = Math.min(step, item.rows - first);
          const data = this.band(item, this.screen.columns, first, count);
          const pad = this.offset(item, this.screen.columns);
          result +=
            '\r\n'.repeat(count) + `\x1b7\x1b[${count}A${pad ? `\x1b[${pad}C` : ''}` + data + '\x1b8';
        }
        return result;
      },
    );
  }
}
