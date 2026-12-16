import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { WebSocketServer, WebSocket } from 'ws';
import { createFilter } from './protocol.js';
export { findCodex, version, interactive } from './launcher.js';
export function native({ exe, launcher }, args) {
  const p = spawn(launcher ? process.execPath : exe, launcher ? [launcher, ...args] : args, {
    stdio: 'inherit',
  });
  p.once('error', (e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
  p.once('exit', (code, signal) => {
    if (signal && process.platform !== 'win32') process.kill(process.pid, signal);
    else process.exitCode = code ?? 1;
  });
}
export function bridge(exe, args, cfg, terminal, serverArgs = ['--stdio']) {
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
        console.error('Graphics unavailable: ' + e.message);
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
    backend = spawn(exe, ['app-server', ...serverArgs], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    backend.on('error', (e) => stop(1, e.message));
    backend.on('exit', (code) => {
      if (!stopping && ws.readyState === WebSocket.OPEN) {
        if (code)
          console.error(
            `codex-render: app-server exited (${code}); check codex-render --check or retry manually with --native.`,
          );
        ws.close();
      }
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
