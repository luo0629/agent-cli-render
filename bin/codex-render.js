#!/usr/bin/env node
import { appearance, Headings } from '../src/appearance.js';
import { readFileSync } from 'node:fs';
import { configPath, initConfig, loadConfig, validate } from '../src/config.js';
import { capabilities, locateCodex, route, version } from '../src/launcher.js';
import { native, bridge } from '../src/bridge.js';
import { profilePath, manageProfile } from '../src/profile.js';
import { render } from '../src/stream.js';
const pkgVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const help = `codex-render ${pkgVersion}  •  非官方 Codex CLI 终端增强工具
  codex-render [--graphics auto|sixel|kitty|off] [--no-alt-screen] ["提示词"]
  codex-render [--theme auto|dark|light] [--scale 0.75..1.5]
  codex-render resume [--last | 会话 ID]
  codex-render preview [文件.md | -] [--width 80]    离线预览，- 为标准输入
  codex-render graphics-test                       本地 Sixel / Kitty 图形测试（无需登录）
  codex-render config [init]                         查看配置 / 新建配置文件
  codex-render enable | disable | status [--profile-file <.ps1|.bashrc|.zshrc>]
  codex-render --check [Codex 参数...]              检查本机环境和交互启动方式
  codex-render --native [参数...]                   强制使用原版
启用后 codex 的参数由官方 CLI 解释；无法通过增强模式等价执行时原样交给原版。`;
async function graphics(cfg, preview = false) {
  if (cfg.mermaid !== 'auto') return { reason: 'mermaid 配置不是 auto' };
  if (cfg.graphics === 'off') return { reason: 'graphics 已关闭' };
  if (!process.stdout.isTTY) return { reason: '输出不是交互终端' };
  try {
    const { detect, Pictures } = await import('../src/graphics.js');
    const { cell, background, reason, protocol, passthrough } = await detect(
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
      protocol,
      passthrough,
    });
    const status = `${protocol === 'kitty' ? 'Kitty' : 'Sixel'}${passthrough ? ' / tmux' : ''} ${cell.width}x${cell.height}（${reason} · ${pictures.theme.name}）`;
    if (preview) return { pictures, status };
    const { startTerminal } = await import('../src/terminal.js');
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
      const { exe, kind } = locateCodex();
      const params = args.slice(1);
      const api = capabilities(exe, route(params).backend);
      const plan = route(params, api.names);
      const fonts = await import('../src/art.js')
        .then((m) => (m.fontsAvailable() ? 'available' : 'not found'))
        .catch(() => 'renderer unavailable');
      const cfg = loadConfig();
      const { status, reason } = await graphics({ ...cfg, ...overrides }, true);
      const mode = !cfg.enabled
        ? '配置已关闭'
        : !plan.enhanced
          ? (plan.reason ?? '原生命令或参数')
          : !api.ready
            ? '接口不兼容'
            : null;
      const details = [
        exe,
        version(exe),
        `Node ${process.version} · ${process.platform} ${process.arch}`,
        `Install: ${kind}`,
        `Bridge: ${api.ready ? `--remote + app-server ${api.stdio.join(' ')} (help check)` : 'native only: missing remote/auth, stdio or server option'}`,
        `Interactive route: ${mode ? `native (${mode})` : 'enhanced'}`,
        `System fonts: ${fonts}`,
        `Config: ${configPath()}`,
        `Graphics: ${status ?? `text（${reason}） · 在支持图形的终端运行 graphics-test --graphics kitty 或 sixel`}`,
      ];
      console.log(details.join('\n'));
      return;
    }
    if (['enable', 'disable', 'status'].includes(cmd)) {
      if (args.length !== 1 && !(args.length === 3 && action === '--profile-file')) throw Error(help);
      const profile = profilePath(rest[0]);
      const result = manageProfile(cmd, profile);
      console.log(`${result} · ${profile}`);
      if (cmd !== 'status') console.log('请重新打开对应的 Shell 使改动生效。');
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
          images?.byId.size ? status : `字符模式：${reason ?? '图形无法绘制，请检查窗口大小和系统字体'}`,
        );
      process.stdout.write(images ? images.preview(out) : out);
      return;
    }
  }
  const install = locateCodex();
  if (integration) args = args.slice(1);
  else if (cmd === '--native') return native(install, args.slice(1));
  if (!process.stdin.isTTY || !process.stdout.isTTY) return native(install, args);
  const plan = route(args);
  const direct = (reason) => {
    if (reason && (!integration || process.env.CODEX_RENDER_DEBUG === '1'))
      console.error('codex-render: ' + reason);
    return native(install, args);
  };
  if (!plan.enhanced) return direct(plan.reason);
  const api = capabilities(install.exe, plan.backend);
  if (!api.ready)
    return direct('未检测到兼容的 Codex 远程接口，使用原版。运行 codex-render --check 查看详情。');
  if (!route(args, api.names).enhanced) return direct();
  let cfg;
  try {
    cfg = loadConfig();
  } catch (e) {
    return direct(e.message);
  }
  if (!cfg.enabled) return direct();
  Object.assign(cfg, overrides);
  const { terminal } = await graphics(cfg);
  bridge(install.exe, args, cfg, terminal, [...api.stdio, ...plan.backend]);
}
try {
  await main(process.argv.slice(2));
} catch (e) {
  console.error('codex-render: ' + e.message);
  process.exitCode = 1;
}
