#!/usr/bin/env node
import { appearance, Headings } from '../src/appearance.js';
import { readFileSync } from 'node:fs';
import { configPath, initConfig, loadConfig, validate } from '../src/config.js';
import { findCodex, interactive, native, bridge, version } from '../src/bridge.js';
import { profilePath, manageProfile } from '../src/profile.js';
import { render } from '../src/stream.js';
const pkgVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const help = `codex-render ${pkgVersion}  •  非官方 Codex CLI 终端增强工具
  codex-render [--graphics auto|sixel|off] [--no-alt-screen] ["提示词"]
  codex-render [--theme auto|dark|light] [--scale 0.75..1.5]
  codex-render resume [--last | 会话 ID]
  codex-render preview [文件.md | -] [--width 80]    离线预览，- 为标准输入
  codex-render graphics-test                       本地 Sixel 图形测试（无需登录）
  codex-render config [init]                         查看配置 / 新建配置文件
  codex-render enable | disable | status [--profile-file <.ps1>]
  codex-render --check                             检查本机环境
  codex-render --native [参数...]                   强制使用原版
不支持的参数和非交互式命令交还原版处理。`;
async function graphics(cfg, preview = false) {
  if (cfg.mermaid !== 'auto') return { reason: 'mermaid 配置不是 auto' };
  if (cfg.graphics === 'off') return { reason: 'graphics 已关闭' };
  if (!process.stdout.isTTY) return { reason: '输出不是交互终端' };
  try {
    const { detect, Pictures } = await import('../src/graphics.js');
    const { cell, background, reason } = await detect(
      cfg.graphics,
      process.stdin,
      process.stdout,
      process.env,
      cfg.theme,
    );
    if (!cell) return { reason };
    const pictures = new Pictures(cell, process.stdout, {
      theme: cfg.theme,
      scale: cfg.scale,
      width: cfg.width,
      background,
    });
    const status = `Sixel ${cell.width}x${cell.height}（${reason} · ${pictures.theme.name}）`;
    if (preview) return { pictures, status };
    const { startTerminal } = await import('../src/terminal.js');
    cfg.picture = pictures.picture;
    if (cfg.headings) {
      pictures.headings = new Headings(pictures.theme);
      cfg.heading = pictures.headings.native;
    }
    return { terminal: (exe, args, env) => startTerminal(exe, args, env, pictures) };
  } catch (e) {
    if (!preview) console.error('Sixel unavailable: ' + e.message);
    return { reason: e.message };
  }
}
async function main(args) {
  const overrides = {};
  const options = ['--graphics', '--theme', '--scale'];
  function take(params, i) {
    const [option, value] = params.splice(i, 2);
    const key = option.slice(2);
    overrides[key] = key === 'scale' ? Number(value) : value;
    validate(overrides);
  }
  while (options.includes(args[0])) take(args, 0);
  const [cmd, action, ...rest] = args;
  const integration = cmd === '--as-codex';
  if (!integration) {
    if (['-h', '--help'].includes(cmd)) return console.log(help);
    if (cmd === '--version') return console.log(`codex-render ${pkgVersion}`);
    if (cmd === '--check') {
      const exe = findCodex();
      const cfg = loadConfig();
      const { status, reason } = await graphics({ ...cfg, ...overrides }, true);
      console.log(
        `${exe}\n${version(exe)}\nNode ${process.version} · ${process.platform} ${process.arch}\nConfig: ${configPath()}\nGraphics: ${status ?? `text（${reason}）`}`,
      );
      return;
    }
    if (['enable', 'disable', 'status'].includes(cmd)) {
      if (args.length !== 1 && !(args.length === 3 && action === '--profile-file')) throw Error(help);
      const profile = profilePath(rest[0]);
      const result = manageProfile(cmd, profile);
      console.log(`${result} · ${profile}`);
      if (cmd !== 'status') console.log('请重新打开 PowerShell 使改动生效。');
      return;
    }
    if (cmd === 'config') {
      if (action === 'init') return console.log(initConfig());
      if (action) throw Error(help);
      return console.log(configPath() + '\n' + JSON.stringify(loadConfig(), null, 2));
    }
    if (cmd === 'preview' || cmd === 'graphics-test') {
      const params = args.slice(1);
      const cfg = loadConfig();
      for (let i = 0; i < params.length; ) {
        if (options.includes(params[i])) take(params, i);
        else i++;
      }
      Object.assign(cfg, overrides);
      const wi = params.indexOf('--width');
      if (wi >= 0) {
        cfg.width = Number(params[wi + 1]);
        params.splice(wi, 2);
        validate(cfg);
      }
      if (params.length > 1) throw Error(help);
      const input = readFileSync(
        params[0] === '-'
          ? 0
          : params[0] ||
              new URL(
                cmd === 'graphics-test' ? '../examples/graphics.md' : '../examples/demo.md',
                import.meta.url,
              ),
        'utf8',
      );
      const { pictures: images, status, reason } = await graphics(cfg, true);
      if (images) cfg.picture = images.picture;
      if (cfg.headings && process.stdout.isTTY)
        cfg.heading = new Headings(images?.theme ?? appearance(cfg.theme)).preview;
      // Remove user control bytes before adding our own color and graphics sequences.
      const clean = input.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '');
      const out = render(clean, cfg).replace(/^```text\n([\s\S]*?)\n```(?=\r?$)/gm, '$1');
      if (cmd === 'graphics-test')
        console.log(
          images?.byId.size
            ? status
            : `字符模式：${reason ?? '图形无法绘制，请检查窗口大小和微软雅黑字体'}`,
        );
      process.stdout.write(images ? images.preview(out) : out);
      return;
    }
  }
  const exe = findCodex();
  if (cmd === '--native') return native(exe, args.slice(1));
  if (integration) args = args.slice(1);
  if (!process.stdin.isTTY || !process.stdout.isTTY || !interactive(args)) return native(exe, args);
  let cfg;
  try {
    cfg = loadConfig();
  } catch (e) {
    console.error(e.message);
    return native(exe, args);
  }
  if (!cfg.enabled) return native(exe, args);
  Object.assign(cfg, overrides);
  const { terminal } = await graphics(cfg);
  bridge(exe, args, cfg, terminal);
}
try {
  await main(process.argv.slice(2));
} catch (e) {
  console.error('codex-render: ' + e.message);
  process.exitCode = 1;
}
