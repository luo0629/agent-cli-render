// Real Claude Code, a fresh empty project and a loopback model fixture only.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import pty from 'node-pty';
import xterm from '@xterm/headless';
const mode = process.argv[2] ?? 'off';
assert.ok(['off', 'sixel', 'kitty'].includes(mode));
const home = mkdtempSync(join(tmpdir(), 'agent-cli-render-claude-'));
const cwd = join(home, 'project');
mkdirSync(cwd);
const cfg = join(home, '.claude');
mkdirSync(cfg);
const answer = [
  'Start fixture\n\n',
  '```mermaid\n',
  'flowchart LR\n',
  ' A[Queue] --> B[Done]\n',
  '```\n\n',
  '| 名称 | 值 |\n',
  '| --- | --- |\n',
  '| **测试** | `42` |\n\n',
  '> [!NOTE]\n',
  '> local fixture\n\n',
  'Energy: $E=mc',
  '^2$ and \\(x_1\\)\n\n',
  '\\[\\frac{a+b}{2}\\]\n\n',
  'END-FIXTURE\n',
];
const server = createServer((req, res) => {
  req.resume();
  if (!req.url.startsWith('/v1/messages')) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  const send = (type, data) =>
    res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
  send('message_start', {
    message: {
      id: 'msg_fixture',
      type: 'message',
      role: 'assistant',
      model: 'claude-sonnet-4-6',
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 4, output_tokens: 0 },
    },
  });
  send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
  let i = 0;
  const timer = setInterval(() => {
    if (i < answer.length)
      return send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: answer[i++] } });
    clearInterval(timer);
    send('content_block_stop', { index: 0 });
    send('message_delta', {
      delta: { stop_reason: 'end_turn', stop_sequence: null },
      usage: { output_tokens: 60 },
    });
    send('message_stop', {});
    res.end();
  }, 85);
});
server.listen(0, '127.0.0.1', () => {
  const env = {};
  for (const k of [
    'PATH',
    'Path',
    'SYSTEMROOT',
    'SystemRoot',
    'ComSpec',
    'PATHEXT',
    'TEMP',
    'TMP',
    'LANG',
    'SHELL',
    'AGENT_CLI_RENDER_CLAUDE_BIN',
  ])
    if (process.env[k]) env[k] = process.env[k];
  Object.assign(env, {
    HOME: home,
    USERPROFILE: home,
    CLAUDE_CONFIG_DIR: cfg,
    ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}`,
    ANTHROPIC_AUTH_TOKEN: 'local-fixture-only',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    TERM: 'xterm-256color',
    AGENT_CLI_RENDER_CONFIG: join(cwd, 'render.json'),
  });
  writeFileSync(
    join(cfg, '.claude.json'),
    JSON.stringify({
      hasCompletedOnboarding: true,
      theme: 'dark',
      projects: { [cwd.replaceAll('\\', '/')]: { hasTrustDialogAccepted: true } },
    }),
  );
  const rows = 54,
    cols = 112;
  const term = new xterm.Terminal({ rows, cols, allowProposedApi: true, scrollback: 500 });
  const child = pty.spawn(
    process.execPath,
    [
      resolve('bin/agent-cli-render.js'),
      '--graphics',
      mode,
      'claude',
      '--model',
      'claude-sonnet-4-6',
      'Local fixture',
    ],
    { env, cwd, rows, cols, ...(process.platform === 'win32' ? { useConptyDll: true } : {}) },
  );
  let raw = '',
    last = '';
  child.onData((s) => {
    term.write(s);
    raw += s;
  });
  term.onData((s) => child.write(s));
  let done = false;
  const readBuffer = () => {
    const b = term.buffer.active;
    return Array.from({ length: b.length }, (_, i) => b.getLine(i).translateToString(true))
      .filter(Boolean)
      .join('\n');
  };
  const interval = setInterval(() => {
    last = readBuffer();
    if (last.includes('END-FIXTURE') && (env.NO_COLOR || raw.includes('\x1b[1m测试\x1b[0m'))) {
      clearInterval(interval);
      setTimeout(finish, 650);
    }
  }, 250);
  const timeout = setTimeout(finish, 35000);
  child.onExit(finish);
  function finish() {
    if (done) return;
    done = true;
    clearTimeout(timeout);
    clearInterval(interval);
    last = readBuffer();
    server.close();
    server.closeAllConnections();
    term.dispose();
    child.kill();
    try {
      assert.match(last, /END-FIXTURE/);
      assert.match(last, /│\s*测试\s*│\s*42/);
      if (!env.NO_COLOR) {
        assert.ok(raw.includes('\x1b[1m测试\x1b[0m'), 'missing bold table label');
        assert.ok(/\x1b\[38;2;\d+;\d+;\d+m42\x1b\[0m/.test(raw), 'missing table code color');
      }
      assert.match(last, /提示 · NOTE/);
      assert.match(last, /Energy: E = mc² and x₁/);
      if (mode === 'off') assert.match(last, /a \+ b[^\n]*\n[^\n]*─{7}[^\n]*\n[^\n]*2/);
      else assert.doesNotMatch(last, /\\frac|\(a \+ b\) \/ 2/);
      assert.doesNotMatch(last, /```|flowchart LR|~[\da-f]{10}\.\d\d~|\| --- \|/);
      if (mode === 'off') assert.match(last, /│\s*Queue\s*│[\s\S]*↓[\s\S]*│\s*Done\s*│/);
      else
        assert.ok(
          raw.includes(mode === 'sixel' ? '\x1bP0;1;q' : '\x1b_Ga=T,t=d,f=32'),
          `No ${mode} image`,
        );
      console.log(`PASS Claude Code MessageDisplay: ${mode}, streamed diagram, table and alert`);
    } catch (e) {
      console.error(e.message);
      process.exitCode = 1;
    }
    setTimeout(() => process.exit(process.exitCode || 0), 1500).unref();
  }
});
