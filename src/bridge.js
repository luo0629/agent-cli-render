import path from 'node:path';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { WebSocketServer, WebSocket } from 'ws';
import { createFilter } from './protocol.js';
export function findCodex() {
  const dirs = process.env.PATH.split(path.delimiter).filter(
    (p) => path.isAbsolute(p) && path.resolve(p) !== process.cwd(),
  );
  for (const dir of dirs) {
    const root = path.join(dir, 'node_modules/@openai/codex');
    if (!fs.existsSync(path.join(root, 'bin/codex.js'))) continue;
    for (const base of [
      path.join(root, 'node_modules/@openai/codex-win32-x64'),
      path.join(dir, 'node_modules/@openai/codex-win32-x64'),
      root,
    ]) {
      const file = path.join(base, 'vendor/x86_64-pc-windows-msvc/bin/codex.exe');
      if (fs.existsSync(file)) return file;
    }
  }
  throw Error('Cannot locate the official npm installation of @openai/codex on PATH (Windows x64).');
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
