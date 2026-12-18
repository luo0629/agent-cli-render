import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { interactive, locateClaude, supportsDisplay } from '../src/adapters/claude.js';
import { messageDisplay, openHook } from '../src/adapters/claude-hook.js';
import { defaults } from '../src/config.js';
import { manageProfile } from '../src/profile.js';

const temp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-cli-render-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const batch = (delta, index = 0, final = true, message_id = 'a') => ({
  hook_event_name: 'MessageDisplay',
  session_id: 's',
  turn_id: 't',
  message_id,
  index,
  final,
  delta,
});
const output = (display, event) => display(event).hookSpecificOutput?.displayContent ?? event.delta;
const diagram = '```mermaid\nflowchart LR\n A[Queue] --> B[Done]\n```\n';
const grid = '| 列 | 值 |\n| --- | --- |\n| 名称 | 42 |\n';

test('Claude: version boundaries and CLI calls which must not receive settings', () => {
  for (const v of ['unknown', '2.1.151 (Claude Code)', '2.0.999', '1.9.999', '2.1.152-rc1'])
    assert.equal(supportsDisplay(v), false);
  for (const v of ['2.1.152 (Claude Code)', '2.1.348', '2.2.0', '3.0.0'])
    assert.equal(supportsDisplay(v), true);
  for (const args of [
    [],
    ['--model', 'sonnet', 'hello'],
    ['--resume', 'abc'],
    ['--continue'],
    ['--', '--print'],
  ])
    assert.equal(interactive(args), true);
  for (const args of [
    ['-p', 'ask'],
    ['--print'],
    ['--settings={}'],
    ['--settings', 'x'],
    ['--bare'],
    ['--version'],
    ['--help'],
    ['mcp', 'list'],
    ['auth'],
    ['update'],
    ['plugin'],
    ['--output-format', 'json'],
    ['--unknown'],
  ])
    assert.equal(interactive(args), false);
  assert.throws(() => locateClaude('', process.platform, 'relative'), /absolute/);
});

test('MessageDisplay buffers only open blocks and flushes a final empty delta; isolates other sessions', () => {
  const display = messageDisplay(defaults, () => 84);
  const lines = diagram.split(/(?<=\n)/);
  assert.equal(output(display, batch('Hello\n' + lines[0], 0, false)), 'Hello\n');
  assert.equal(output(display, batch(grid, 0, false, 'b')), '');
  assert.equal(output(display, batch(lines[1], 1, false)), '');
  assert.deepEqual(display({ ...batch('hello'), session_id: 'other' }), {});
  const rendered = output(display, batch(lines.slice(2).join(''), 2));
  assert.match(rendered, /Queue[\s\S]*↓[\s\S]*Done/);
  assert.doesNotMatch(rendered, /名称|flowchart/);
  assert.match(output(display, batch('', 1, true, 'b')), /╭[─┬]+╮[\s\S]*名称/);
  assert.equal(output(display, batch(lines[0])), lines[0]);
  assert.deepEqual(display({ ...batch(diagram), hook_event_name: 'PostToolUse' }), {});
  assert.deepEqual(display({ ...batch(diagram), index: -1 }), {});
  assert.deepEqual(messageDisplay({ ...defaults, enabled: false })(batch(grid)), {});
  assert.deepEqual(display(batch('plain')), {});
  assert.equal(output(display, batch('```js\n' + grid + '```\n')), '```js\n' + grid + '```\n');
});

test('Claude displays bracketed formulas split across MessageDisplay events', () => {
  const display = messageDisplay(defaults);
  assert.equal(output(display, batch('\\[\n\\boxed{', 0, false)), '');
  assert.match(output(display, batch('\\displaystyle k^2}\n\\]', 1)), /│ k² │/);
});

test('MessageDisplay recovers held source on missing chunks and passes subsequent chunks unchanged', () => {
  const display = messageDisplay(defaults);
  assert.equal(output(display, batch('```mermaid\n', 0, false)), '');
  assert.equal(output(display, batch('A-->B\n', 2, false)), '```mermaid\nA-->B\n');
  assert.deepEqual(display(batch(grid, 3)), {});
});

test('Claude hook uses a fresh loopback endpoint, rejects unrelated requests, and closes', async () => {
  const hook = await openHook(defaults);
  const { url, type } = hook.settings.hooks.MessageDisplay[0].hooks[0];
  assert.equal(type, 'http');
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/[a-f\d]{48}$/);
  const post = (body, headers = {}) => fetch(url, { method: 'POST', headers, body });
  try {
    assert.equal((await fetch(url)).status, 404);
    assert.equal((await fetch(url + 'other', { method: 'POST' })).status, 404);
    assert.equal((await post('{}', { origin: 'http://example.org' })).status, 404);
    assert.deepEqual(await (await post('{')).json(), {});
    const r = await (await post(JSON.stringify(batch(grid)))).json();
    assert.equal(r.hookSpecificOutput.hookEventName, 'MessageDisplay');
    assert.match(r.hookSpecificOutput.displayContent, /名称/);
  } finally {
    hook.close();
  }
  await assert.rejects(post('{}'));
});

test('Claude-only npm install: doctor, shell alias, native mode and redirected output never require Codex', (t) => {
  const dir = temp(t),
    root = join(dir, 'node_modules/@anthropic-ai/claude-code');
  mkdirSync(root, { recursive: true });
  writeFileSync(
    join(root, 'cli.js'),
    `const args=process.argv.slice(2); if(args[0]==='--version') console.log('2.1.348 (Claude Code)'); else { console.log(JSON.stringify([args, require('node:fs').readFileSync(0,'utf8')]));process.exitCode=29; }`,
  );
  const env = {
    ...process.env,
    PATH: dir,
    AGENT_CLI_RENDER_CODEX_BIN: '',
    AGENT_CLI_RENDER_CLAUDE_BIN: '',
    AGENT_CLI_RENDER_CONFIG: join(dir, 'no-file'),
  };
  const run = (...args) =>
    spawnSync(process.execPath, ['bin/agent-cli-render.js', ...args], {
      env,
      encoding: 'utf8',
      input: '你好\n',
    });
  const doctor = run('doctor');
  assert.equal(doctor.status, 0, doctor.stderr);
  assert.match(doctor.stdout, /MessageDisplay: supported/);
  for (const prefix of [['claude'], ['--native', 'claude'], ['--as-claude']]) {
    const args = ['codex', '--graphics', 'kitty', '--settings', '{}', '--', '中文 "hello"', '$shell'];
    const result = run(...prefix, ...args);
    assert.equal(result.status, 29, result.stderr);
    assert.equal(result.stderr, '');
    assert.deepEqual(JSON.parse(result.stdout), [args, '你好\n']);
  }
});

test('Both managed shell functions can be toggled independently, preserving the exact original bytes', (t) => {
  const dir = temp(t);
  for (const file of ['profile.ps1', '.bashrc', '.zshrc']) {
    const path = join(dir, file);
    const original = '# 配置';
    writeFileSync(path, original);
    const manage = (action, name) => manageProfile(action, path, undefined, name);
    manage('enable', 'claude');
    manage('enable', 'codex');
    assert.equal(manage('enable', 'claude'), 'already enabled');
    assert.match(readFileSync(path, 'utf8'), /--as-codex[\s\S]*--as-claude/);
    manage('disable', 'codex');
    assert.equal(manage('status', 'claude'), 'enabled');
    assert.doesNotMatch(readFileSync(path, 'utf8'), /--as-codex/);
    manage('disable', 'claude');
    assert.equal(readFileSync(path, 'utf8'), original);
    manage('enable', 'codex');
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replaceAll('agent-cli-render managed', 'codex-render managed'),
    );
    assert.throws(() => manage('enable', 'codex'), /legacy/);
    manage('disable', 'codex');
    assert.equal(readFileSync(path, 'utf8'), original);
  }
});

test('agent-cli-render pipe renders small Mermaid graphs and CJK grids without leaking terminal control bytes', (t) => {
  const result = spawnSync(process.execPath, ['bin/agent-cli-render.js', 'pipe', '--width', '80'], {
    env: { ...process.env, AGENT_CLI_RENDER_CONFIG: join(temp(t), 'empty') },
    input: '\x1b[31mplain\n' + diagram + '\n' + grid,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Queue[\s\S]*↓[\s\S]*Done[\s\S]*名称/);
  assert.doesNotMatch(result.stdout, /```|\x1b/);
});
