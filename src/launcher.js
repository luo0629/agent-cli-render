import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { executable, binary } from './native.js';
const targets = { win32: 'pc-windows-msvc', linux: 'unknown-linux-musl', darwin: 'apple-darwin' };
const cpus = { x64: 'x86_64', arm64: 'aarch64' };
export function locateCodex(
  search = process.env.PATH,
  platform = process.platform,
  arch = process.arch,
  override = process.env.AGENT_CLI_RENDER_CODEX_BIN ??
    process.env.AI_RENDER_CODEX_BIN ??
    process.env.CODEX_RENDER_CODEX_BIN,
) {
  if (override) {
    const exe = path.isAbsolute(override) && binary(override, platform);
    if (!exe)
      throw Error(
        'AGENT_CLI_RENDER_CODEX_BIN must be an absolute path to a native Codex executable (not a script).',
      );
    return { exe, kind: 'AGENT_CLI_RENDER_CODEX_BIN' };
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
    `Cannot locate Codex on PATH (${platform}-${arch}). Set AGENT_CLI_RENDER_CODEX_BIN or run npm install -g @openai/codex.`,
  );
}
export const findCodex = (...args) => locateCodex(...args).exe;

// Only consume --no-daemon when the bridge owns a private stdio server. A
// terminal-only session always gets the original argv, including literal prompts.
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
    '-s': '--sandbox',
    '-p': '--profile',
  }),
);
const localValues = new Set([
  '--profile',
  '--sandbox',
  '--add-dir',
  '--remote',
  '--remote-auth-token-env',
  '--env',
  '--local-provider',
]);
const longValues = new Set([...values.values(), ...localValues, '--enable', '--disable']);
const switches = new Set([
  '--no-alt-screen',
  '--search',
  '--strict-config',
  '--dangerously-bypass-approvals-and-sandbox',
  '--yolo',
]);
const resumeFlags = new Set(['--last', '--all', '--include-non-interactive']);
const passthrough = { enhanced: false };
function bridgeConfig(value) {
  // Orca passes this TUI preference at startup. Keep the override on both
  // the original UI argv and the private server, like the model settings.
  return (
    /^(model|model_reasoning_effort|model_verbosity|personality|web_search)=/.test(value) ||
    /^[ \t]*disable_paste_burst[ \t]*=[ \t]*(true|false)[ \t]*$/.test(value)
  );
}
export function route(args, extraCommands = []) {
  let command,
    literal = false,
    positional = 0;
  const backend = [];
  let terminal = false,
    noDaemon = -1;
  for (let i = 0; i < args.length; i++) {
    const token = args[i];
    if (!literal && token === '--') {
      literal = true;
      continue;
    }
    if (!literal && token.startsWith('-')) {
      if (['--help', '-h', '--version', '-V'].includes(token)) return passthrough;
      if (token === '--no-daemon') {
        if (noDaemon !== -1) terminal = true; // let Codex validate duplicates
        noDaemon = i;
        continue;
      }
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
      if (!longValues.has(name)) {
        // Unknown or local-only switches still receive display enhancements.
        terminal = true;
        continue;
      }
      const attached = short ? token.length > 2 : token.includes('=');
      const value = attached
        ? short
          ? token.slice(2).replace(/^=/, '')
          : token.slice(name.length + 1)
        : args[++i];
      if (!value || (!attached && value.startsWith('-'))) return passthrough;
      // Remote Codex filters local-only config keys; never discard them or
      // silently change the effective sandbox, approvals, provider or profile.
      if (localValues.has(name) || (name === '--config' && !bridgeConfig(value))) terminal = true;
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
    if (++positional > (command ? 2 : 1) && !terminal) return passthrough;
  }
  if (terminal) return { enhanced: true, terminal: true, args };
  const ui = noDaemon < 0 ? args : args.filter((_, i) => i !== noDaemon);
  return { enhanced: true, backend, args: ui };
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
