import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { realpathSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { binary, native } from '../native.js';
import { graphics } from '../display.js';
import { configPath, loadConfig } from '../config.js';
import { openHook } from './claude-hook.js';

export function locateClaude(
  search = process.env.PATH,
  platform = process.platform,
  override = process.env.AGENT_CLI_RENDER_CLAUDE_BIN ?? process.env.AI_RENDER_CLAUDE_BIN,
) {
  if (override) {
    const exe = isAbsolute(override) && binary(override, platform);
    if (!exe)
      throw Error('AGENT_CLI_RENDER_CLAUDE_BIN must be an absolute path to a native Claude executable.');
    return { exe, kind: 'AGENT_CLI_RENDER_CLAUDE_BIN' };
  }
  const win = platform === 'win32';
  const bin = win ? 'claude.exe' : 'claude';
  for (const dir of (search || '').split(delimiter)) {
    if (!isAbsolute(dir) || resolve(dir) === process.cwd()) continue;
    const direct = binary(join(dir, bin), platform);
    if (direct) return { exe: direct, kind: 'PATH' };
    const roots = [join(dir, 'node_modules/@anthropic-ai/claude-code')];
    if (!win) {
      roots.push(resolve(dir, '../lib/node_modules/@anthropic-ai/claude-code'));
      try {
        const shim = realpathSync(join(dir, bin));
        if (shim.endsWith('/@anthropic-ai/claude-code/cli.js')) roots.unshift(resolve(shim, '..'));
      } catch {
        /* Not an npm symlink. */
      }
    }
    for (const root of roots) {
      const exe = binary(join(root, 'bin', bin), platform);
      if (exe) return { exe, kind: 'npm' };
      const launcher = join(root, 'cli.js');
      if (existsSync(launcher)) return { exe: process.execPath, launcher, kind: 'npm' };
    }
  }
  throw Error(
    'Cannot locate Claude Code on PATH. Set AGENT_CLI_RENDER_CLAUDE_BIN to its native executable.',
  );
}
function inspect({ exe, launcher }) {
  const result = spawnSync(exe, launcher ? [launcher, '--version'] : ['--version'], {
    windowsHide: true,
    encoding: 'utf8',
    timeout: 5000,
  });
  return result.status === 0 ? result.stdout.trim() : 'unknown';
}
export function supportsDisplay(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:\s|$)/.exec(version);
  if (!match) return false;
  const [, major, minor, patch] = match.map(Number);
  return major > 2 || (major === 2 && (minor > 1 || (minor === 1 && patch >= 152)));
}
// Conservative allowlist: leave print, JSON, custom settings and management commands alone.
export function interactive(args) {
  const commands = new Set(
    'auth agents auto-mode update upgrade install doctor mcp plugin plugins setup-token remote-control remote ssh daemon server desktop version help config managed-settings skills project tasks'.split(
      ' ',
    ),
  );
  let positional = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') return true;
    if (/^(?:-c|--continue|-r|--resume|--fork-session|--ide|--chrome|--no-chrome)$/.test(arg)) continue;
    if (/^--(?:model|effort|resume|permission-mode|agent|name)=.+/.test(arg)) continue;
    if (/^--(?:model|effort|permission-mode|agent|name)$/.test(arg)) {
      if (!args[++i] || args[i].startsWith('-')) return false;
      continue;
    }
    if (arg.startsWith('-') || commands.has(arg) || positional) return false;
    positional = true;
  }
  return true;
}
export { locateClaude as detect };
export function probe() {
  const item = {
    id: 'claude',
    label: 'Claude Code',
    command: 'claude',
    minVersion: '2.1.152',
    installed: false,
    ready: false,
    version: null,
  };
  try {
    const install = locateClaude();
    item.installed = true;
    const version = inspect(install);
    item.version = version.match(/^\d+\.\d+\.\d+(?:-[\w.-]+)?/)?.[0] ?? null;
    item.ready = supportsDisplay(version);
  } catch {
    // A failed inspection must not prevent setup of other CLIs.
  }
  const statusCode = !item.installed ? 'missing' : item.ready ? 'ready' : 'outdated';
  return { ...item, statusCode };
}

export async function diagnose(args, overrides) {
  const install = locateClaude();
  const version = inspect(install);
  const cfg = { ...loadConfig(), ...overrides };
  const ready = supportsDisplay(version);
  const { status, reason } = await graphics(cfg, true);
  return [
    install.launcher ?? install.exe,
    version,
    `Install: ${install.kind}`,
    `MessageDisplay: ${ready ? 'supported (version check)' : 'requires Claude Code >= 2.1.152'}`,
    `Interactive route: ${ready && cfg.enabled && interactive(args) ? 'enhanced' : 'native'}`,
    `Config: ${configPath()}`,
    `Graphics: ${status ?? `text (${reason})`}`,
  ].join('\n');
}
export async function launch(args, { integration, bypass, overrides }) {
  const install = locateClaude();
  if (bypass || !process.stdin.isTTY || !process.stdout.isTTY || !interactive(args))
    return native(install, args);
  const direct = (reason) => {
    if (
      reason &&
      (!integration || (process.env.AGENT_CLI_RENDER_DEBUG ?? process.env.AI_RENDER_DEBUG) === '1')
    )
      console.error('agent-cli-render: ' + reason);
    return native(install, args);
  };
  if (!supportsDisplay(inspect(install)))
    return direct('MessageDisplay 需要 Claude Code ≥ 2.1.152，使用原版。');
  let hook, terminal;
  try {
    const cfg = { ...loadConfig(), ...overrides };
    if (!cfg.enabled) return direct();
    ({ terminal } = await graphics(cfg));
    hook = await openHook(cfg);
  } catch (e) {
    return direct(e.message);
  }
  const params = ['--settings', JSON.stringify(hook.settings), ...args];
  try {
    const child = terminal
      ? terminal(install.exe, install.launcher ? [install.launcher, ...params] : params, process.env)
      : native(install, params);
    child.once('exit', (code) => {
      hook.close();
      if (terminal) process.exitCode = code ?? 1;
    });
    child.once('error', hook.close);
  } catch (e) {
    hook.close();
    throw e;
  }
}
