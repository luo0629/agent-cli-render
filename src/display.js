import { Headings } from './appearance.js';
export async function graphics(cfg, preview = false) {
  if (cfg.mermaid !== 'auto' && !cfg.math && !cfg.imageRoot) return { reason: '未启用图形内容' };
  if (cfg.graphics === 'off') return { reason: 'graphics 已关闭' };
  if (!process.stdout.isTTY) return { reason: '输出不是交互终端' };
  try {
    const { detect, Pictures } = await import('./graphics.js');
    const { cell, background, foreground, reason, protocol, passthrough } = await detect(
      cfg.graphics,
      process.stdin,
      process.stdout,
      process.env,
      cfg.theme,
      cfg.tmuxPassthrough,
    );
    if (!cell) return { reason };
    const pictures = new Pictures(cell, process.stdout, {
      theme: cfg.theme,
      scale: cfg.scale,
      width: cfg.width,
      imageRoot: cfg.imageRoot,
      background,
      foreground,
      protocol,
      passthrough,
    });
    const status = `${protocol === 'kitty' ? 'Kitty' : 'Sixel'}${passthrough ? ' / tmux' : ''} ${cell.width}x${cell.height}（${reason} · ${pictures.theme.name}）`;
    if (preview) return { pictures, status };
    const { startTerminal } = await import('./terminal.js');
    cfg.picture = pictures.picture;
    if (cfg.headings) {
      pictures.headings = new Headings(pictures.theme);
      cfg.heading = pictures.headings.native;
    }
    return { terminal: (exe, args, env) => startTerminal(exe, args, env, pictures) };
  } catch (e) {
    if (!preview) console.error('Graphics unavailable: ' + e.message);
    return { reason: e.message };
  }
}
