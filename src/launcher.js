import { spawnSync } from 'node:child_process';
import {
  constants,
  accessSync,
  openSync,
  closeSync,
  readSync,
  realpathSync,
  statSync,
  existsSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(new URL('../bin/codex-render.js', import.meta.url));
const targets = { win32: 'pc-windows-msvc', linux: 'unknown-linux-musl', darwin: 'apple-darwin' };
const cpus = { x64: 'x86_64', arm64: 'aarch64' };
function executable(file) {
  try {
    if (!statSync(file, { throwIfNoEntry: false })?.isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}
// Resolve Homebrew and standalone links, but don't mistake a shell function's
// wrapper script (possibly codex-render itself) for the official binary.
function binary(file, platform) {
  if (!executable(file)) return;
  let fd;
  try {
    const real = realpathSync(file);
    if (real === realpathSync(self) || real === realpathSync(process.execPath)) return;
    fd = openSync(real, 'r');
    const bytes = Buffer.alloc(4);
    if (readSync(fd, bytes) !== 4) return;
    const magic = bytes.toString('hex');
    if (
      platform === 'win32'
        ? magic.startsWith('4d5a')
        : platform === 'linux'
          ? magic === '7f454c46'
          : ['cffaedfe', 'feedfacf', 'cafebabe', 'bebafeca', 'cafebabf', 'bfbafeca'].includes(magic)
    )
      return real;
  } catch {
    /* Continue through PATH if a link is missing or unreadable. */
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}
export function locateCodex(
  search = process.env.PATH,
  platform = process.platform,
  arch = process.arch,
  override = process.env.CODEX_RENDER_CODEX_BIN,
) {
  if (override) {
    const exe = path.isAbsolute(override) && binary(override, platform);
    if (!exe)
      throw Error(
        'CODEX_RENDER_CODEX_BIN must be an absolute path to a native Codex executable (not a script).',
      );
    return { exe, kind: 'CODEX_RENDER_CODEX_BIN' };
  }
  const target = targets[platform],
    cpu = cpus[arch];
  if (!target || !cpu) throw Error(`Unsupported platform: ${platform}-${arch}`);
  const pkg = `codex-${platform}-${arch}`;
  const bin = platform === 'win32' ? 'codex.exe' : 'codex';
  for (const dir of (search || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir) || path.resolve(dir) === process.cwd()) continue;
    const standalone = binary(path.join(dir, bin), platform);
    if (standalone) return { exe: standalone, kind: 'PATH' };
    const roots = new Set();
    if (platform !== 'win32') {
      try {
        const shim = realpathSync(path.join(dir, 'codex'));
        if (shim.endsWith(`${path.sep}bin${path.sep}codex.js`))
          roots.add(path.dirname(path.dirname(shim)));
      } catch {
        /* No symlink in this directory. */
      }
      roots.add(path.resolve(dir, '../lib/node_modules/@openai/codex'));
    }
    roots.add(path.join(dir, 'node_modules/@openai/codex'));
    for (const root of roots) {
      const launcher = path.join(root, 'bin/codex.js');
      if (!existsSync(launcher)) continue;
      for (const base of [
        path.join(root, 'node_modules/@openai', pkg),
        path.join(root, '..', pkg),
        root,
      ]) {
        for (const subdir of ['bin', 'codex']) {
          const exe = path.join(base, 'vendor', `${cpu}-${target}`, subdir, bin);
          if (executable(exe)) return { exe, launcher, kind: 'npm' };
        }
      }
    }
  }
  throw Error(
    `Cannot locate Codex on PATH (${platform}-${arch}). Set CODEX_RENDER_CODEX_BIN or run npm install -g @openai/codex.`,
  );
}
export const findCodex = (...args) => locateCodex(...args).exe;

// This is a routing decision, NOT an argv rewrite. Native invocations retain
// their launcher (including npm's update metadata), argv, stdio and exit status.
const commands = new Set(
  'agents exec e review login logout mcp plugin app-server remote-control app completion update doctor sandbox debug queue archive delete migrate-rollouts migrate-nfs-db unarchive exec-server features help'.split(
    ' ',
  ),
);
const values = new Map(
  Object.entries({
    '-m': '--model',
    '-C': '--cd',
    '-i': '--image',
    '-a': '--ask-for-approval',
    '-c': '--config',
  }),
);
const longValues = new Set([...values.values(), '--enable', '--disable']);
const switches = new Set(['--no-alt-screen', '--search', '--strict-config']);
const resumeFlags = new Set(['--last', '--all', '--include-non-interactive']);
const passthrough = { enhanced: false };
const localOnly = { enhanced: false, reason: '该调用需要官方本地启动方式，参数原样交给 Codex' };
export function route(args, extraCommands = []) {
  let command,
    literal = false,
    positional = 0;
  const backend = [];
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!literal && token === '--') {
      literal = true;
      continue;
    }
    if (!literal && token.startsWith('-')) {
      if (['--help', '-h', '--version', '-V'].includes(token)) return passthrough;
      if (switches.has(token)) {
        if (token === '--strict-config') backend.push(token);
        continue;
      }
      if (
        command &&
        resumeFlags.has(token) &&
        (token !== '--include-non-interactive' || command === 'resume')
      )
        continue;
      const short = values.get(token.slice(0, 2));
      const name = short || token.split('=', 1)[0];
      if (!longValues.has(name)) return localOnly;
      const attached = short ? token.length > 2 : token.includes('=');
      const value = attached
        ? short
          ? token.slice(2).replace(/^=/, '')
          : token.slice(name.length + 1)
        : args[++i];
      if (!value || (!attached && value.startsWith('-'))) return passthrough;
      // Remote Codex filters local-only config keys; never discard them or
      // silently change the effective sandbox, approvals, provider or profile.
      if (
        name === '--config' &&
        !/^(model|model_reasoning_effort|model_verbosity|personality|web_search)=/.test(value)
      )
        return localOnly;
      if (name === '--ask-for-approval' && value !== 'on-request') return localOnly;
      if (['--enable', '--disable', '--config'].includes(name)) backend.push(name, value);
      continue;
    }
    if (!literal && !command && !positional) {
      if (token === 'resume' || token === 'fork') {
        command = token;
        continue;
      }
      if (commands.has(token) || extraCommands.includes(token)) return passthrough;
    }
    if (++positional > (command ? 2 : 1)) return passthrough;
  }
  return { enhanced: true, backend };
}
export const interactive = (args) => route(args).enhanced;
function inspect(exe, args) {
  const r = spawnSync(exe, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 4000,
    maxBuffer: 512 * 1024,
  });
  return r.status === 0 ? r.stdout.trim() : '';
}
export const version = (exe) => inspect(exe, ['--version']) || 'unknown';
export function capabilities(exe, backend = []) {
  const help = inspect(exe, ['--help']);
  const server = inspect(exe, ['app-server', '--help']);
  return parseCapabilities(help, server, backend);
}
export function parseCapabilities(help, server, backend = []) {
  const remote = /--remote\s/.test(help) && help.includes('--remote-auth-token-env');
  const stdio = /--stdio\b/.test(server)
    ? ['--stdio']
    : /--listen\b/.test(server) && server.includes('stdio://')
      ? ['--listen', 'stdio://']
      : null;
  const section = help.split('Commands:')[1]?.split(/\n\S/)[0] || '';
  const names = Array.from(section.matchAll(/^  ([\w-]+)\s+/gm), (m) => m[1]);
  for (const match of section.matchAll(/\[aliases: ([^\]]+)\]/g)) names.push(...match[1].split(/,\s*/));
  const backendOK = backend.every((arg) => !arg.startsWith('--') || server.includes(arg));
  return { remote, stdio, names, ready: !!(remote && stdio && backendOK) };
}
