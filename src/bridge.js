import path from 'node:path';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { WebSocketServer, WebSocket } from 'ws';
import { createFilter } from './protocol.js';
// The npm bin directory is <prefix> on Windows and <prefix>/bin on Unix.
// Follow npm's symlink as well, for installations managed by version managers.
export function findCodex(search = process.env.PATH, platform = process.platform, arch = process.arch) {
  const target = { win32: 'pc-windows-msvc', linux: 'unknown-linux-musl', darwin: 'apple-darwin' }[
    platform
  ];
  const cpu = { x64: 'x86_64', arm64: 'aarch64' }[arch];
  if (!target || !cpu) throw Error(`Unsupported platform: ${platform}-${arch}`);
  const pkg = `codex-${platform}-${arch}`;
  const bin = platform === 'win32' ? 'codex.exe' : 'codex';
  for (const dir of (search || '').split(path.delimiter)) {
    if (!path.isAbsolute(dir) || path.resolve(dir) === process.cwd()) continue;
    const roots = new Set();
    if (platform !== 'win32') {
      try {
        const shim = fs.realpathSync(path.join(dir, 'codex'));
        if (shim.endsWith(`${path.sep}bin${path.sep}codex.js`))
          roots.add(path.dirname(path.dirname(shim)));
      } catch {
        /* Not a Codex bin directory. */
      }
      roots.add(path.resolve(dir, '../lib/node_modules/@openai/codex'));
    }
    roots.add(path.join(dir, 'node_modules/@openai/codex'));
    for (const root of roots) {
      if (!fs.existsSync(path.join(root, 'bin/codex.js'))) continue;
      for (const base of [
        path.join(root, 'node_modules/@openai', pkg),
        path.join(root, '..', pkg),
        root,
      ]) {
        // Both the current and older npm layouts ship a native executable.
        for (const subdir of ['bin', 'codex']) {
          const file = path.join(base, 'vendor', `${cpu}-${target}`, subdir, bin);
          try {
            if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
            fs.accessSync(file, fs.constants.X_OK);
            return file;
          } catch {
            /* Try the next installation. */
          }
        }
      }
    }
  }
  throw Error(
    `Cannot locate @openai/codex on PATH (${platform}-${arch}). Run npm install -g @openai/codex.`,
  );
}
export function version(exe) {
  return (
    spawnSync(exe, ['--version'], { encoding: 'utf8', windowsHide: true }).stdout?.trim() || 'unknown'
  );
}
const commands = new Set(
  'agents exec e review login logout mcp plugin app-server remote-control app completion update doctor sandbox debug queue archive delete migrate-rollouts migrate-nfs-db unarchive exec-server features help'.split(
    ' ',
  ),
);
// Only allow interactive forms known to work with --remote. Do not silently
// drop policy flags, custom backends or config options: forward them unchanged.
export function interactive(args) {
  const plain = args.filter((a) => a !== '--no-alt-screen');
  if (plain.some((a) => commands.has(a))) return false;
  if (plain[0] === 'resume' || plain[0] === 'fork')
    return plain.slice(1).every((a) => !a.startsWith('-') || a === '--last' || a === '--all');
  return plain.length === 0 || (plain.length === 1 && !plain[0].startsWith('-'));
}
export function native(exe, args) {
  const p = spawn(exe, args, { stdio: 'inherit' });
  p.once('error', (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  p.once('exit', (code) => {
    process.exitCode = code ?? 1;
  });
}
export function bridge(exe, args, cfg, terminal) {
  const key = crypto.randomBytes(32).toString('hex');
  const wss = new WebSocketServer({
    port: 0,
    host: '127.0.0.1',
    perMessageDeflate: false,
    verifyClient: ({ req }) => !req.headers.origin && req.headers.authorization === 'Bearer ' + key,
  });
  let tui,
    backend,
    uiSocket,
    stopping = false;
  function stop(code, message) {
    if (stopping) return;
    stopping = true;
    uiSocket?.terminate();
    wss.close();
    if (tui && tui.exitCode === null) tui.kill();
    if (backend && backend.exitCode === null) {
      backend.stdin.end();
      setTimeout(() => {
        if (backend.exitCode === null) backend.kill();
      }, 1500).unref();
    }
    if (message) console.error('codex-render: ' + message);
    process.exitCode = code;
    setTimeout(() => process.exit(code), 2300).unref();
  }
  wss.on('error', (e) => stop(1, e.message));
  wss.once('listening', () => {
    const address = 'ws://127.0.0.1:' + wss.address().port;
    const params = ['--remote', address, '--remote-auth-token-env', 'CODEX_RENDER_LOCAL', ...args];
    const env = { ...process.env, CODEX_RENDER_LOCAL: key };
    if (terminal) {
      try {
        tui = terminal(exe, params, env);
      } catch (e) {
        delete cfg.picture;
        delete cfg.heading;
        console.error('Sixel unavailable: ' + e.message);
      }
    }
    tui ??= spawn(exe, params, { stdio: 'inherit', env });
    tui.on('error', (e) => stop(1, e.message));
    tui.on('exit', (code) => stop(code ?? 1));
  });
  wss.on('connection', (ws) => {
    if (uiSocket || stopping) {
      ws.terminate();
      return;
    }
    uiSocket = ws;
    const filter = createFilter(cfg);
    backend = spawn(exe, ['app-server', '--stdio'], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    backend.on('error', (e) => stop(1, e.message));
    backend.on('exit', () => {
      if (!stopping) ws.close();
    });
    backend.stdin.on('error', () => {
      if (!stopping) ws.close();
    });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      backend.stdin.end();
      setTimeout(() => {
        if (!stopping) stop(1, 'UI disconnected.');
      }, 3000).unref();
    });
    ws.on('message', (data, binary) => {
      const line = data.toString();
      if (binary || /[\r\n]/.test(line)) {
        ws.close(1003);
        return;
      }
      if (!backend.stdin.write(line + '\n')) {
        ws.pause();
        backend.stdin.once('drain', () => ws.resume());
      }
    });
    const send = (line) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(line);
    };
    readline.createInterface({ input: backend.stdout, crlfDelay: Infinity }).on('line', (line) => {
      try {
        filter(line, send);
      } catch {
        send(line);
      }
    });
  });
  process.on('SIGTERM', () => stop(143));
  process.on('SIGHUP', () => stop(129));
  process.on('SIGINT', () => {
    if (!tui) stop(130);
  });
}
