import { capabilities, locateCodex, route, version } from '../launcher.js';
import { native, bridge } from '../bridge.js';
import { loadConfig, configPath } from '../config.js';
import { graphics } from '../display.js';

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
  return details.join('\n');
}
export async function launch(args, { integration, bypass, overrides }) {
  const install = locateCodex();
  if (bypass) return native(install, args);
  if (!process.stdin.isTTY || !process.stdout.isTTY) return native(install, args);
  const plan = route(args);
  const direct = (reason) => {
    if (
      reason &&
      (!integration || (process.env.AGENT_CLI_RENDER_DEBUG ?? process.env.AI_RENDER_DEBUG) === '1')
    )
      console.error('agent-cli-render: ' + reason);
    return native(install, args);
  };
  if (!plan.enhanced) return direct(plan.reason);
  const api = capabilities(install.exe, plan.backend);
  if (!api.ready)
    return direct('未检测到兼容的 Codex 远程接口，使用原版。运行 agent-cli-render --check 查看详情。');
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
