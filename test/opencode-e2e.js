import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import pty from 'node-pty';
import xterm from '@xterm/headless';
import { locateOpencode } from '../src/adapters/opencode.js';

const mode = process.argv[2] ?? 'off';
assert.ok(['off', 'sixel', 'kitty'].includes(mode));
const { exe } = locateOpencode();
const home = mkdtempSync(join(tmpdir(), 'agent-cli-render-opencode-'));
const cwd = join(home, 'project');
mkdirSync(cwd);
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
  'END-FIXTURE\n\nAll done.',
];
// Send deltas only after the TUI has loaded the new session, and hold the final
// snapshot until the test has verified the live rendering.
const ready = Promise.withResolvers();
const live = Promise.withResolvers();
const title = 'Fixture Session';
let chatStreams = 0;
let titleRequests = 0;
let chunksSent = 0;
let chatClosedEarly = 0;
const server = createServer(async (req, res) => {
  if (req.url !== '/v1/chat/completions') return res.writeHead(404).end();
  let body = '';
  for await (const chunk of req.setEncoding('utf8')) body += chunk;
  const { model, stream } = JSON.parse(body);
  // Title generation also includes the user's prompt. It must never wait for the chat UI.
  const chat = model === 'local';
  if (model === 'title') titleRequests++;
  const base = { id: `chatcmpl-${model}`, created: 1, model };
  if (!stream)
    return res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        ...base,
        object: 'chat.completion',
        choices: [{ index: 0, message: { role: 'assistant', content: title }, finish_reason: 'stop' }],
      }),
    );
  const closed = Promise.withResolvers();
  let isClosed = false;
  res.once('close', () => {
    isClosed = true;
    if (chat && !res.writableFinished) chatClosedEarly++;
    closed.resolve();
  });
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  res.flushHeaders();
  if (chat) {
    chatStreams++;
    await Promise.race([ready.promise, closed.promise]);
    if (isClosed || res.destroyed) return;
  }
  const send = (delta, finish_reason = null) =>
    res.write(
      `data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] })}\n\n`,
    );
  send({ role: 'assistant' });
  for (const content of chat ? answer : [title]) {
    send({ content });
    if (chat) chunksSent++;
    await delay(100);
    if (isClosed || res.destroyed) return;
  }
  if (chat) {
    await Promise.race([live.promise, closed.promise]);
    if (isClosed || res.destroyed) return;
  }
  send({}, 'stop');
  res.end('data: [DONE]\n\n');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const env = {};
for (const key of [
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
])
  if (process.env[key]) env[key] = process.env[key];
Object.assign(env, {
  HOME: home,
  USERPROFILE: home,
  XDG_DATA_HOME: join(home, 'data'),
  XDG_CONFIG_HOME: join(home, 'config'),
  XDG_STATE_HOME: join(home, 'state'),
  XDG_CACHE_HOME: join(home, 'cache'),
  OPENCODE_DISABLE_AUTOUPDATE: '1',
  OPENCODE_DISABLE_MODELS_FETCH: '1',
  OPENCODE_DISABLE_DEFAULT_PLUGINS: '1',
  TERM: 'xterm-256color',
  AGENT_CLI_RENDER_CONFIG: join(home, 'render.json'),
  AGENT_CLI_RENDER_OPENCODE_BIN: exe,
});
writeFileSync(
  join(cwd, 'opencode.json'),
  JSON.stringify({
    enabled_providers: ['fixture'],
    model: 'fixture/local',
    small_model: 'fixture/title',
    provider: {
      fixture: {
        npm: '@ai-sdk/openai-compatible',
        name: 'Fixture',
        options: { baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'local-only' },
        models: { local: { name: 'Local test' }, title: { name: 'Title' } },
      },
    },
  }),
);

async function run(session) {
  const cols = 140,
    rows = 54;
  const term = new xterm.Terminal({ rows, cols, allowProposedApi: true });
  const args = [resolve('bin/agent-cli-render.js'), '--graphics', mode, 'opencode', '--pure'];
  if (session) args.push('-s', session);
  const child = pty.spawn(process.execPath, args, {
    env,
    cwd,
    rows,
    cols,
    ...(process.platform === 'win32' ? { useConptyDll: true } : {}),
  });
  let raw = '',
    exited = false;
  child.onExit(() => {
    exited = true;
  });
  child.onData((s) => {
    term.write(s);
    raw += s;
    if (s.includes('\x1b]11;?')) child.write('\x1b]11;rgb:0c0c/0c0c/0c0c\x1b\\');
    if (s.includes('\x1b]10;?')) child.write('\x1b]10;rgb:ffff/ffff/ffff\x1b\\');
  });
  term.onData((s) => child.write(s));
  const screen = (start = 0, end = cols) =>
    Array.from({ length: rows }, (_, i) =>
      term.buffer.active.getLine(i)?.translateToString(true, start, end).trimEnd(),
    )
      .filter(Boolean)
      .join('\n');
  async function waitFor(text, matches = () => screen().includes(text)) {
    const deadline = Date.now() + 60000;
    while (!matches() && !exited && Date.now() < deadline) await delay(100);
    const stats = { chatStreams, titleRequests, chunksSent, chatClosedEarly };
    assert.ok(matches(), `Missing ${text} (${mode}, ${JSON.stringify(stats)}):\n${screen()}`);
  }
  try {
    if (!session) {
      await waitFor('Ask anything');
      await delay(700);
      child.write('Local fixture');
      await delay(150);
      child.write('\r');
      await waitFor('active chat session', () => {
        const chat = screen(0, 98);
        return (
          chatStreams >= 1 &&
          screen(98).includes('Context') &&
          chat.includes('Local fixture') &&
          chat.includes('▣') &&
          screen().includes('esc interrupt')
        );
      });
      // Let the initial session snapshot settle before sending live deltas.
      await delay(500);
      ready.resolve();
    }
    await waitFor('END-FIXTURE');
    await delay(500);
    verify();
    if (!session) {
      live.resolve();
      await delay(900);
      verify();
    }
  } finally {
    ready.resolve();
    live.resolve();
    if (!exited) {
      child.write('\x04');
      for (let i = 0; i < 60 && !exited; i++) await delay(100);
      if (!exited) child.kill();
    }
    term.dispose();
  }
  assert.ok(exited, 'OpenCode did not exit after Ctrl+D');
  function verify() {
    assert.doesNotMatch(raw.slice(0, 1000), /agent-cli-render: .*使用原版/);
    const chat = screen(0, 98);
    assert.match(chat, /│ 名称 │ 值 +│/);
    if (!env.NO_COLOR) {
      assert.ok(raw.includes('\x1b[1m测试\x1b[0m'), 'missing bold table label');
      assert.ok(/\x1b\[38;2;\d+;\d+;\d+m42\x1b\[0m/.test(raw), 'missing table code color');
    }
    assert.match(chat, /提示 · NOTE/);
    assert.match(chat, /Energy: E = mc² and x₁/);
    if (mode === 'off') assert.match(chat, /a \+ b[^\n]*\n[^\n]*─{7}[^\n]*\n[^\n]*2/);
    else assert.doesNotMatch(chat, /\\frac|\(a \+ b\) \/ 2/);
    assert.doesNotMatch(chat, /```mermaid|flowchart LR|~[\da-f]{10}\.\d\d~|\| --- \|/);
    assert.match(screen(98), /Context[\s\S]*LSP/);
    if (mode === 'off') assert.match(chat, /│\s*Queue\s*│[\s\S]*↓[\s\S]*│\s*Done\s*│/);
    else
      assert.ok(
        raw.includes(mode === 'sixel' ? '\x1bP0;1;q' : '\x1b_Ga=T,t=d,f=32'),
        `No ${mode} image`,
      );
  }
}

try {
  await run();
  assert.equal(chatStreams, 1, 'Only the main reply should stream the fixture');
  const query = (...args) =>
    JSON.parse(
      execFileSync(exe, args, {
        cwd,
        env,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 20000,
        stdio: ['ignore', 'pipe', 'pipe'],
      }),
    );
  const [{ id }] = query('session', 'list', '--format', 'json');
  const stored = query('export', id).messages.find((m) => m.info.role === 'assistant');
  assert.equal(stored.parts.find((p) => p.type === 'text').text, answer.join(''));
  await run(id);
  console.log(`PASS OpenCode: ${mode}, live and resumed diagram, table, alert, sidebar and raw storage`);
} finally {
  server.close();
  server.closeAllConnections();
  rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}

// ConPTY can retain a pipe after both PTYs have exited.
setTimeout(() => process.exit(0), 1500).unref();
