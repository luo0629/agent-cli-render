import { capabilities, locateCodex, route, version } from '../launcher.js';
import { native, bridge } from '../bridge.js';
import { loadConfig, configPath } from '../config.js';
import { graphics } from '../display.js';
import { calibrate } from '../terminal-width.js';

export { locateCodex as detect };
export function probe() {
  const item = {
    id: 'codex',
    label: 'Codex CLI',
    command: 'codex',
    installed: false,
    ready: false,
    version: null,
  };
  try {
    const { exe } = locateCodex();
    item.installed = true;
    item.version = version(exe).match(/\d+\.\d+\.\d+(?:-[\w.-]+)?/)?.[0] ?? null;
    item.ready = capabilities(exe).ready;
  } catch {
    // A failed inspection must not prevent setup of other CLIs.
  }
  const statusCode = !item.installed ? 'missing' : item.ready ? 'ready' : 'incompatible';
  return { ...item, statusCode, reason: item.ready ? null : statusCode };
}

export async function diagnose(params, overrides) {
  const { exe, kind } = locateCodex();

  const api = capabilities(exe, route(params).backend);
  const plan = route(params, api.names);
  const fonts = await import('../art.js')
    .then((m) => (m.fontsAvailable() ? 'available' : 'not found'))
    .catch(() => 'renderer unavailable');
  const cfg = loadConfig();
  const { status, reason } = await graphics({ ...cfg, ...overrides }, true);
  const mode = !cfg.enabled ? '配置已关闭' : !plan.enhanced ? '非交互命令或参数错误' : null;
  const screen = plan.terminal || !api.ready;
  const details = [
    exe,
    version(exe),
    `Node ${process.version} · ${process.platform} ${process.arch}`,
    `Install: ${kind}`,
    `Bridge: ${api.ready ? `--remote + app-server ${api.stdio.join(' ')} (help check)` : 'unavailable: missing remote/auth, stdio or server option'}`,
    `Interactive route: ${mode ? `native (${mode})` : screen ? 'enhanced (terminal)' : 'enhanced (bridge)'}`,
    `System fonts: ${fonts}`,
    `Config: ${configPath()}`,
    `Graphics: ${screen && !mode ? 'text (terminal overlay)' : (status ?? `text（${reason}） · 在支持图形的终端运行 graphics-test --graphics kitty 或 sixel`)}`,
  ];
  return details.join('\n');
}
export async function launch(args, { integration, bypass, overrides }) {
  const install = locateCodex();
  if (bypass) return native(install, args);
  if (!process.stdin.isTTY || !process.stdout.isTTY) return native(install, args);
  const initial = route(args);
  const direct = (reason) => {
    if (
      reason &&
      (!integration || (process.env.AGENT_CLI_RENDER_DEBUG ?? process.env.AI_RENDER_DEBUG) === '1')
    )
      console.error('agent-cli-render: ' + reason);
    return native(install, args);
  };
  if (!initial.enhanced) return direct();
  const api = capabilities(install.exe, initial.backend);
  const plan = route(args, api.names);
  if (!plan.enhanced) return direct();
  let cfg;
  try {
    cfg = loadConfig();
  } catch (e) {
    return direct(e.message);
  }
  if (!cfg.enabled) return direct();
  Object.assign(cfg, overrides);
  if (plan.terminal || !api.ready) {
    await calibrate();
    const { startTerminal } = await import('../terminal.js');
    const { codexScreen } = await import('../codex-screen.js');
    const child = startTerminal(install.exe, args, process.env, undefined, codexScreen(cfg));
    child.once('exit', (code) => {
      process.exitCode = code ?? 1;
    });
    return child;
  }
  const { terminal } = await graphics(cfg);
  bridge(install.exe, plan.args, cfg, terminal, [...api.stdio, ...plan.backend]);
}
