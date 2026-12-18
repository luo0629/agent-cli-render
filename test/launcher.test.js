import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, rmSync, chmodSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { route, locateCodex, capabilities, parseCapabilities } from '../src/launcher.js';

test('interactive options, attached values, literal prompts and subcommand options keep argv intact', () => {
  for (const args of [
    ['-mgpt-5', '--search', '-C', 'my path', 'hi'],
    ['--model=exec', '--cd=here', '--', '--version'],
    ['-i', 'a.png', 'resume', '--last', '--all'],
    ['--no-alt-screen', 'fork', '--last', '-m', 'review'],
    ['resume', '--include-non-interactive', 'abc', 'hi'],
    ['--', 'exec'],
    ['-aon-request', '-C.'],
  ]) {
    assert.equal(route(Object.freeze(args)).enhanced, true, args.join(' '));
  }
  assert.deepEqual(
    route(['--strict-config', '--enable', 'foo', '--disable=boo', '-cmodel="a=b"']).backend,
    ['--strict-config', '--enable', 'foo', '--disable', 'boo', '--config', 'model="a=b"'],
  );
});

test('Codex private bridge consumes only its own no-daemon switch', () => {
  const yolo = '--dangerously-bypass-approvals-and-sandbox';
  for (const flags of [[yolo], ['--yolo'], ['-a', 'never'], [], ['resume', '--last']]) {
    const args = Object.freeze(['--no-daemon', ...flags]);
    const plan = route(args);
    assert.equal(plan.enhanced, true);
    assert.deepEqual(plan.backend, []);
    assert.deepEqual(plan.args, flags);
  }
  assert.deepEqual(route([yolo, '--no-daemon']).args, [yolo]);
  assert.deepEqual(route(['--no-daemon', '--', '--no-daemon']).args, ['--', '--no-daemon']);
  assert.deepEqual(route(['-m=--no-daemon']).args, ['-m=--no-daemon']);
});

test('Orca paste handling preserves both UI and server overrides on the graphics bridge', () => {
  const flag = '--dangerously-bypass-approvals-and-sandbox';
  const value = 'disable_paste_burst=true';
  for (const [args, override] of [
    [['-c', value, flag], value],
    [['-c' + value], value],
    [['-c=' + value], value],
    [['--config=' + value, '--no-daemon'], value],
    [['--config', 'disable_paste_burst = false'], 'disable_paste_burst = false'],
  ]) {
    assert.deepEqual(route(Object.freeze(args)), {
      enhanced: true,
      args: args.filter((s) => s !== '--no-daemon'),
      backend: ['--config', override],
    });
  }
  assert.deepEqual(route(['-c', value, '--', '--no-daemon']).args, ['-c', value, '--', '--no-daemon']);
  assert.equal(route(['-c', value, 'exec']).enhanced, false);
});

test('local and future interactive options keep every argument on the terminal path', () => {
  for (const args of [
    ['--remote', 'ws://example.invalid'],
    ['--new-option', 'value', 'prompt'],
    ['--no-daemon', '--no-daemon'],
    ['-sworkspace-write'],
    ['--full-auto'],
    ['--add-dir', 'x'],
    ['-c', 'sandbox_mode="read-only"'],
    ['-c', 'disable_paste_burst=true', '-s', 'read-only'],
    ['-c', 'disable_paste_burst=true', '--config=other=true'],
    ['--config=disable_paste_burst=trueish'],
    ['--config=disable_paste_burst.extra=true'],
    ['--profile=dev'],
    ['--no-daemon', '-p', 'dev', 'resume', '--last'],
    ['--cloud', '--env', 'work'],
    ['--worktree'],
    ['--oss', '--local-provider', 'ollama'],
  ]) {
    assert.deepEqual(route(Object.freeze(args)), { enhanced: true, terminal: true, args });
  }
});

test('non-UI commands stay native, even behind global options', () => {
  for (const args of [
    ['--no-daemon', 'exec'],
    ['--profile', 'dev', 'login'],
    ['--yolo', '--help'],
    ['--sandbox=read-only', 'exec'],
    ['-m', 'gpt', 'exec'],
    ['-Crepo', 'review'],
    ['--search', 'e'],
    ['resume', '--help'],
    ['-m'],
    ['-m', '--help'],
    ['--search', 'future-command'],
    ['--', 'exec', 'foo'],
  ])
    assert.equal(route(Object.freeze(args), ['future-command']).enhanced, false, args.join(' '));
});

test('standalone PATH binary, explicit override, invalid files and missing remote API', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'render-bin-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, process.platform === 'win32' ? 'codex.exe' : 'codex');
  const magic = { linux: '7f454c46', darwin: 'cffaedfe', win32: '4d5a0000' };
  for (const [platform, header] of Object.entries(magic)) {
    writeFileSync(file, Buffer.from(header, 'hex'));
    chmodSync(file, 0o755);
    assert.equal(locateCodex('', platform, 'x64', file).exe, realpathSync(file));
    if (platform === process.platform) assert.equal(locateCodex(dir, platform, 'x64', '').kind, 'PATH');
  }
  writeFileSync(file, '#!/bin/sh\nexit 1');
  for (const invalid of ['relative', file, process.execPath])
    assert.throws(() => locateCodex('', process.platform, process.arch, invalid), /absolute path/);
  assert.equal(capabilities(join(dir, 'missing')).ready, false);
});

test('as-codex passes wrapper option names, special arguments, stdin and status to the npm launcher', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'render-argv-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  const root = join(dir, 'node_modules/@openai/codex');
  const target =
    { x64: 'x86_64', arm64: 'aarch64' }[process.arch] +
    '-' +
    { linux: 'unknown-linux-musl', darwin: 'apple-darwin', win32: 'pc-windows-msvc' }[process.platform];
  const bin = join(root, 'vendor', target, 'bin');
  mkdirSync(join(root, 'bin'), { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, process.platform === 'win32' ? 'codex.exe' : 'codex'), '', { mode: 0o755 });
  writeFileSync(
    join(root, 'bin/codex.js'),
    `console.log(JSON.stringify([process.argv.slice(2),require('node:fs').readFileSync(0,'utf8')]));process.exitCode=42`,
  );
  const args = [
    '--native',
    '--graphics',
    'kitty',
    '--as-codex',
    '--',
    '',
    '中文 文字',
    'a"b',
    '$notShell',
    'a=b',
    'C:\\some path\\',
  ];
  const r = spawnSync(process.execPath, ['bin/agent-cli-render.js', '--as-codex', ...args], {
    env: { ...process.env, PATH: dir, AGENT_CLI_RENDER_CODEX_BIN: '' },
    encoding: 'utf8',
    input: '!\n你好',
  });
  assert.equal(r.status, 42, r.stderr);
  assert.equal(r.stderr, '');
  assert.deepEqual(JSON.parse(r.stdout), [args, '!\n你好']);
});

test('use advertised transport and subcommands, require remote authentication and backend flags', () => {
  const help =
    'Commands:\n  future   New command [aliases: f]\n\nOptions:\n  --remote <URL>\n  --remote-auth-token-env <NAME>';
  const api = parseCapabilities(help, '--listen <URL> [default: stdio://]');
  assert.equal(api.ready, true);
  assert.deepEqual(api.stdio, ['--listen', 'stdio://']);
  assert.deepEqual(api.names, ['future', 'f']);
  assert.equal(parseCapabilities(help, '--stdio', ['--strict-config']).ready, false);
  assert.equal(parseCapabilities('--remote <URL>', '--stdio').ready, false);
  assert.equal(parseCapabilities(help, '--listen <URL>').ready, false);
});
