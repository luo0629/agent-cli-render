import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, realpathSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, isAbsolute, join, resolve, sep } from 'node:path';
import { binary, native } from '../native.js';
import { graphics } from '../display.js';
import { configPath, loadConfig } from '../config.js';
import { openProxy } from './opencode-proxy.js';

export function locateOpencode(
  search = process.env.PATH,
  platform = process.platform,
  arch = process.arch,
  override = process.env.AGENT_CLI_RENDER_OPENCODE_BIN,
) {
  if (override) {
    const exe = isAbsolute(override) && binary(override, platform);
    if (!exe)
      throw Error(
        'AGENT_CLI_RENDER_OPENCODE_BIN must be an absolute path to a native OpenCode executable.',
      );
    return { exe, kind: 'AGENT_CLI_RENDER_OPENCODE_BIN' };
  }
  const win = platform === 'win32';
  const bin = win ? 'opencode.exe' : 'opencode';
  const pkg = `opencode-${win ? 'windows' : platform}-${arch}`;
  const packages = [pkg];
  if (arch === 'x64') packages.push(pkg + '-baseline');
  if (platform === 'linux') packages.push(...packages.map((name) => name + '-musl'));
  for (const dir of (search || '').split(delimiter)) {
    if (!isAbsolute(dir) || resolve(dir) === process.cwd()) continue;
    const direct = binary(join(dir, bin), platform);
    if (direct) return { exe: direct, kind: 'PATH' };
    const roots = [join(dir, 'node_modules/opencode-ai')];
    if (!win) {
      roots.push(resolve(dir, '../lib/node_modules/opencode-ai'));
      try {
        const shim = realpathSync(join(dir, bin));
        if (shim.endsWith(sep + join('opencode-ai/bin/opencode'))) roots.unshift(resolve(shim, '../..'));
      } catch {
        /* Not an npm symlink. */
      }
    }
    for (const root of roots) {
      if (!existsSync(root)) continue;
      const launcher = join(root, 'bin/opencode');
      let exe = binary(join(root, 'bin/.opencode'), platform);
      for (const name of packages) {
        if (exe) break;
        exe =
          binary(join(root, 'node_modules', name, 'bin', bin), platform) ||
          binary(join(root, '..', name, 'bin', bin), platform);
      }
      if (exe) return { exe, launcher: existsSync(launcher) ? launcher : undefined, kind: 'npm' };
    }
  }
  throw Error(
    'Cannot locate OpenCode on PATH. Set AGENT_CLI_RENDER_OPENCODE_BIN or run npm install -g opencode-ai.',
  );
}
export { locateOpencode as detect };

export function opencodeColumns(stdout = process.stdout) {
  const cols = stdout?.columns || 88;
  return cols >= 120 ? cols - 42 : cols;
}

function inspect(exe, ...args) {
  const result = spawnSync(exe, args, { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  // OpenCode 1.14 writes help to stderr, even on success.
  return result.status === 0 ? (result.stdout + result.stderr).trim() : '';
}
export function parseCapabilities(mainHelp, serveHelp, attachHelp) {
  const serve = serveHelp.includes('--hostname') && serveHelp.includes('--port');
  const attach =
    attachHelp.includes('--dir') &&
    (attachHelp.includes('--password') || attachHelp.includes('OPENCODE_SERVER_PASSWORD'));
  const section = mainHelp.split('Commands:')[1]?.split(/\n\S/)[0] || '';
  const names = Array.from(section.matchAll(/^ +opencode +([\w-]+)\b/gm), (m) => m[1]);
  for (const match of section.matchAll(/\[aliases: ([^\]]+)\]/g)) names.push(...match[1].split(/,\s*/));
  return { serve, attach, names, ready: !!(serve && attach) };
}
export function capabilities(exe) {
  return parseCapabilities(
    inspect(exe, '--help'),
    inspect(exe, 'serve', '--help'),
    inspect(exe, 'attach', '--help'),
  );
}

const commands = new Set(
  'completion acp mcp attach run debug providers auth agent upgrade uninstall serve web models stats export import github pr session plugin plug db'.split(
    ' ',
  ),
);
const passthrough = { enhanced: false };
export function route(args, extraCommands = []) {
  const attachArgs = [],
    serveArgs = [];
  let project,
    literal = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!literal && arg === '--') {
      literal = true;
      continue;
    }
    if (!literal && arg.startsWith('-')) {
      if (['-h', '--help', '-v', '--version'].includes(arg)) return passthrough;
      if (['-c', '--continue', '--fork', '--pure', '--print-logs'].includes(arg)) {
        attachArgs.push(arg);
        if (arg === '--pure' || arg === '--print-logs') serveArgs.push(arg);
        continue;
      }
      const flag = arg.startsWith('-s') ? '-s' : arg.split('=', 1)[0];
      if (!['--session', '-s', '--log-level'].includes(flag))
        return { enhanced: false, reason: '该调用需要官方本地启动方式，参数原样交给 OpenCode' };
      const value = arg === flag ? args[++i] : arg.slice(flag.length).replace(/^=/, '');
      if (!value || value.startsWith('-')) return passthrough;
      attachArgs.push(flag, value);
      if (flag === '--log-level') serveArgs.push(flag, value);
      continue;
    }
    if (project !== undefined || (!literal && (commands.has(arg) || extraCommands.includes(arg))))
      return passthrough;
    project = arg;
  }
  return { enhanced: true, project, attachArgs, serveArgs };
}

export function probe() {
  const item = {
    id: 'opencode',
    label: 'OpenCode',
    command: 'opencode',
    installed: false,
    ready: false,
    version: null,
  };
  try {
    const { exe } = locateOpencode();
    item.installed = true;
    item.version = inspect(exe, '--version').match(/\d+\.\d+\.\d+(?:-[\w.-]+)?/)?.[0] ?? null;
    item.ready = capabilities(exe).ready;
  } catch {
    // Keep setup available for the other CLIs.
  }
  const statusCode = !item.installed ? 'missing' : item.ready ? 'ready' : 'incompatible';
  return { ...item, statusCode, reason: item.ready ? null : statusCode };
}

export async function diagnose(args, overrides) {
  const { exe, kind } = locateOpencode();
  const api = capabilities(exe);
  const plan = route(args, api.names);
  const cfg = { ...loadConfig(), ...overrides };
  const { status, reason } = await graphics(cfg, true);
  const mode = !cfg.enabled
    ? '配置已关闭'
    : !plan.enhanced
      ? (plan.reason ?? '原生命令或参数')
      : !api.ready
        ? '接口不兼容'
        : null;
  return [
    exe,
    inspect(exe, '--version') || 'unknown',
    `Install: ${kind}`,
    `Bridge: ${api.ready ? 'serve + attach (help check)' : 'native only: missing ' + (!api.serve ? 'serve --hostname/--port' : 'attach --dir/password')}`,
    `Interactive route: ${mode ? `native (${mode})` : 'enhanced'}`,
    `Config: ${configPath()}`,
    `Graphics: ${status ?? `text (${reason})`}`,
  ].join('\n');
}

// OpenCode treats --port 0 as a request to try its usual port first.
async function freePort() {
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  socket.close();
  await once(socket, 'close');
  return port;
}
function listening(server) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail(Error('serve timeout')), 20000);
    let output = '';
    function fail(error) {
      clearTimeout(timer);
      reject(error);
    }
    server.once('error', fail);
    server.once('exit', (code) => fail(Error(`serve exited (${code})`)));
    server.stdout.setEncoding('utf8').on('data', function read(chunk) {
      output += chunk;
      const match = /http:\/\/127\.0\.0\.1:\d+(?=\s|\/)/.exec(output);
      if (!match) {
        output = output.slice(-256);
        return;
      }
      server.stdout.off('data', read);
      server.stdout.resume();
      clearTimeout(timer);
      resolve(match[0]);
    });
  });
}

export async function launch(args, { integration, bypass, overrides }) {
  const install = locateOpencode();
  if (bypass || !process.stdin.isTTY || !process.stdout.isTTY) return native(install, args);
  const direct = (reason) => {
    if (reason && (!integration || process.env.AGENT_CLI_RENDER_DEBUG === '1'))
      console.error('agent-cli-render: ' + reason);
    return native(install, args);
  };
  const plan = route(args);
  if (!plan.enhanced) return direct(plan.reason);
  const { exe } = install;
  const api = capabilities(exe);
  if (!route(args, api.names).enhanced) return direct();
  if (!api.ready) return direct('未检测到兼容的 OpenCode serve / attach 接口，使用原版。');
  const cwd = plan.project ? resolve(plan.project) : process.cwd();
  const password = randomBytes(32).toString('hex');
  const env = {
    ...process.env,
    OPENCODE_SERVER_USERNAME: 'opencode',
    OPENCODE_SERVER_PASSWORD: password,
  };
  let server,
    proxy,
    tui,
    stopped = false;
  const signals = {
    SIGTERM: () => stop(143),
    SIGHUP: () => stop(129),
    SIGINT: () => {
      if (!tui) stop(130);
    },
  };
  function stop(code) {
    if (stopped) return;
    stopped = true;
    for (const [signal, handler] of Object.entries(signals)) process.off(signal, handler);
    if (tui?.exitCode === null) tui.kill();
    proxy?.close();
    if (server?.exitCode === null && !server.signalCode) {
      server.kill();
      setTimeout(() => {
        if (server.exitCode === null && !server.signalCode) server.kill('SIGKILL');
      }, 1500).unref();
    }
    if (code !== undefined) {
      process.exitCode = code;
      // ConPTY may retain a pipe even after the child exits.
      setTimeout(() => process.exit(code), 2300).unref();
    }
  }
  try {
    const cfg = { ...loadConfig(), ...overrides };
    if (!cfg.enabled) return direct();
    const { terminal } = await graphics(cfg);
    const port = await freePort();
    for (const [signal, handler] of Object.entries(signals)) process.on(signal, handler);
    server = spawn(
      exe,
      ['serve', '--hostname', '127.0.0.1', '--port', String(port), ...plan.serveArgs],
      {
        cwd,
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', plan.serveArgs.includes('--print-logs') ? 'inherit' : 'ignore'],
      },
    );
    const url = await listening(server);
    proxy = await openProxy(url, password, cfg, opencodeColumns);
    if (stopped) return proxy.close();
    if (server.exitCode !== null || server.signalCode) throw Error('serve exited');
    server.once('exit', () => stop(1));
    const params = ['attach', proxy.url, '--dir', cwd, ...plan.attachArgs];
    if (terminal) {
      try {
        tui = terminal(exe, params, env);
      } catch (e) {
        delete cfg.picture;
        delete cfg.heading;
        console.error('Graphics unavailable: ' + e.message);
      }
    }
    tui ??= spawn(exe, params, { stdio: 'inherit', env });
    tui.once('exit', (code) => stop(code ?? 1));
    tui.once('error', (e) => {
      console.error('agent-cli-render: ' + e.message);
      stop(1);
    });
  } catch (e) {
    if (stopped) return;
    stop();
    return direct(`OpenCode 增强启动失败，使用原版：${e.message}`);
  }
}
