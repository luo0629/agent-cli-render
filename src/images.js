import { realpathSync, statSync, readFileSync } from 'node:fs';
import { join, relative, isAbsolute, sep } from 'node:path';

// Only explicitly opted-in, relative PNG links under a dedicated directory.
// Never hand a file name, URL, or arbitrary SVG from Markdown to the renderer.
export function localImage(markdown, root, theme) {
  if (!root || !isAbsolute(root)) return;
  const match = /^!\[[^\]\r\n]*\]\(([^()\\:\x00-\x1f?#]+\.png)\)$/i.exec(markdown);
  if (!match || isAbsolute(match[1]) || match[1].split('/').includes('..')) return;
  try {
    const base = realpathSync(root);
    const path = realpathSync(join(base, match[1]));
    const rel = relative(base, path);
    if (!rel || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) return;
    const stat = statSync(path);
    if (!stat.isFile() || stat.size > 1024 * 1024) return;
    const data = readFileSync(path);
    if (
      data.length !== stat.size ||
      data.subarray(0, 16).toString('hex') !== '89504e470d0a1a0a0000000d49484452'
    )
      return;
    const width = data.readUInt32BE(16),
      height = data.readUInt32BE(20);
    if (!width || !height || width > 4096 || height > 4096 || width * height > 4000000) return;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}"><image width="${width}" height="${height}" xlink:href="data:image/png;base64,${data.toString('base64')}"/></svg>`;
    return { svg, width, height, bitmap: true, background: theme.bg };
  } catch {
    return;
  }
}
