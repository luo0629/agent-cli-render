import { randomInt } from 'node:crypto';
import { deflateSync } from 'node:zlib';

export const imageId = () => randomInt(1, 0x100000000);
// Only wrap control sequences generated here, never text received from the TUI.
export const transport = (bytes, tmux) =>
  tmux && bytes ? `\x1bPtmux;${bytes.replaceAll('\x1b', '\x1b\x1b')}\x1b\\` : bytes;
export const queryKitty = (id) => `\x1b_Gi=${id},a=q,t=d,f=24,s=1,v=1;AAAA\x1b\\`;
export const deleteKitty = (id, tmux) => transport(`\x1b_Ga=d,d=I,i=${id},q=2\x1b\\`, tmux);

// Compress just the visible RGBA rows. IDs belong to placements, not cached
// diagrams: the same diagram may be on screen more than once.
export function kittyPayload(image, top, bottom) {
  const { width, height, pixels } = image;
  bottom = Math.min(height, bottom);
  if (top >= bottom) return '';
  const bytes = pixels.subarray(4 * width * top, 4 * width * bottom);
  const placement = image.cellHeight
    ? { columns: image.columns, rows: (bottom - top) / image.cellHeight }
    : {};
  return {
    width,
    height: bottom - top,
    ...placement,
    data: deflateSync(bytes, { level: 3 }).toString('base64'),
  };
}
export function transmitKitty(payload, id, tmux) {
  if (!payload) return '';
  const { width, height, data } = payload;
  const size = payload.columns ? `c=${payload.columns},r=${payload.rows},` : '';
  let out = '';
  for (let i = 0; i < data.length; i += 4096) {
    const header = i ? '' : `a=T,t=d,f=32,o=z,s=${width},v=${height},C=1,${size}${id ? `i=${id},` : ''}`;
    out += transport(
      `\x1b_G${header}q=2,m=${Number(i + 4096 < data.length)};${data.slice(i, i + 4096)}\x1b\\`,
      tmux,
    );
  }
  return out;
}
