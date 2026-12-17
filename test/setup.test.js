import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { width } from '../src/cells.js';
import { integrationStatus, manageProfile } from '../src/profile.js';
import { applySetupChanges, createSetupState, reduceSetupKey, renderSetupFrame } from '../src/setup.js';
import * as codex from '../src/adapters/codex.js';
import * as claude from '../src/adapters/claude.js';
import * as opencode from '../src/adapters/opencode.js';

const ready = { installed: true, ready: true, statusCode: 'ready', integration: 'disabled' };
const first = { ...ready, id: 'codex', label: 'Codex CLI', command: 'codex', version: '0.177.4' };
const second = {
  ...ready,
  id: 'claude',
  label: 'Claude Code',
  command: 'claude',
  version: '2.1.348',
  minVersion: '2.1.152',
};
const third = { ...ready, id: 'opencode', label: 'OpenCode', command: 'opencode', version: '1.14.33' };
const missing = { ...first, installed: false, ready: false, statusCode: 'missing', version: null };
const outdated = { ...second, ready: false, statusCode: 'outdated', version: '2.1.100' };
const options = {
  version: '0.5.1',
  profile: 'C:\\Users\\测试\\Documents\\PowerShell\\profile.ps1',
  color: false,
};
const checked = (state) => state.items.map((item) => item.checked);
const press = (state, ...keys) => keys.reduce((s, key) => reduceSetupKey(s, key).state, state);

function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'agent-setup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('probes report missing CLIs without throwing when discovery fails', () => {
  for (const [adapter, item] of [
    [codex, first],
    [claude, second],
    [opencode, third],
  ]) {
    const key = `AGENT_CLI_RENDER_${item.id.toUpperCase()}_BIN`;
    const old = process.env[key];
    try {
      process.env[key] = 'invalid-relative-path';
      const result = adapter.probe();
      assert.equal(result.statusCode, 'missing');
      assert.equal(result.installed, false);
      assert.equal(result.ready, false);
      assert.equal(result.version, null);
      for (const field of ['id', 'label', 'command', 'minVersion'])
        assert.equal(result[field], item[field]);
    } finally {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    }
  }
});

test('first setup selects ready CLIs and focuses the first available row', () => {
  const state = createSetupState([missing, second]);
  assert.equal(state.cursor, 1);
  assert.equal(state.notice, null);
  assert.deepEqual(checked(state), [false, true]);
  assert.deepEqual(checked(createSetupState([first, second])), [true, true]);
  const unavailable = createSetupState([missing, outdated]);
  assert.deepEqual(checked(unavailable), [false, false]);
  assert.equal(unavailable.cursor, 0);
  assert.deepEqual(checked(press(unavailable, 'a')), [false, false]);
  assert.ok(!('checked' in first));
});

test('live integrations win, including removed CLIs; toggle-all only affects ready rows', () => {
  for (const integration of ['enabled', 'legacy-ai', 'legacy-codex']) {
    const state = createSetupState([{ ...missing, integration }, second]);
    assert.deepEqual(checked(state), [true, false]);
    assert.deepEqual(checked(press(state, 'a')), [true, true]);
    assert.deepEqual(checked(press(state, 'a', 'a')), [true, false]);
    const off = press(state, 'up', 'space');
    assert.deepEqual(checked(off), [false, false]);
    assert.equal(off.notice, null);
    assert.match(renderSetupFrame(off, options), /→ 将停用/);
    const blocked = press(off, 'space');
    assert.deepEqual(checked(blocked), [false, false]);
    assert.match(blocked.notice, /未检测到 Codex CLI/);
    assert.equal(press(blocked, 'j').notice, null);
    assert.deepEqual(checked(state), [true, false]);
  }
});

test('navigation wraps, preserves the input, and returns explicit submit and cancel actions', () => {
  const state = createSetupState([first, second]);
  for (const name of ['down', 'up', 'j', 'k']) {
    assert.equal(press(state, { name }).cursor, 1);
    assert.equal(press(state, name, name).cursor, 0);
  }
  assert.deepEqual(checked(press(state, 'j', 'space')), [true, false]);
  assert.deepEqual(checked(press(state, 'j', 'space', 'a')), [true, true]);
  assert.deepEqual(checked(press(state, 'a')), [false, false]);
  assert.deepEqual(checked(state), [true, true]);
  for (const key of ['escape', 'q', { name: 'c', ctrl: true }])
    assert.deepEqual(reduceSetupKey(state, key), { state, action: 'cancel' });
  for (const key of ['return', 'enter'])
    assert.deepEqual(reduceSetupKey(state, key), { state, action: 'submit' });
  assert.deepEqual(reduceSetupKey(state, { name: 'c' }), { state, action: null });
});

test('status, diffs and inline explanations are localized', () => {
  const state = createSetupState([{ ...first, integration: 'legacy-codex' }, outdated]);
  const blocked = press(state, 'down', 'space');
  assert.match(blocked.notice, /Claude Code 需升级至 ≥ 2\.1\.152/);
  const zh = renderSetupFrame(blocked, options);
  assert.match(zh, /\[✓\].*● v0\.177\.4.*将迁移/);
  assert.match(zh, /❯ \[–\].*▲ v2\.1\.100 \(需 ≥ 2\.1\.152\).*未接入/);
  const en = renderSetupFrame(blocked, { ...options, locale: 'en' });
  assert.match(en, /Migrate/);
  assert.match(en, /Upgrade Claude Code/);
  assert.doesNotMatch(en.replace(options.profile, ''), /\p{Script=Han}/u);
  const unavailable = createSetupState([{ ...first, ready: false, statusCode: 'incompatible' }]);
  assert.match(press(unavailable, 'space').notice, /接口不兼容/);
  const pending = press(createSetupState([first, { ...second, integration: 'enabled' }]), 'space');
  assert.match(renderSetupFrame(pending, options), /→ 将接入[\s\S]*已接入/);
  assert.match(renderSetupFrame(pending, { ...options, locale: 'en' }), /→ Enable[\s\S]*Enabled/);
});

test('all rows align by terminal cells across themes, widths, CJK paths, notices and NO_COLOR', () => {
  const state = press(createSetupState([missing, outdated, third]), 'up', 'space');
  const profile = 'C:\\Users\\' + '用户目录📁'.repeat(20) + '\\profile.ps1';
  for (const locale of ['zh', 'en'])
    for (const cols of [50, 62, 68, 71, 80, 110]) {
      const opts = { ...options, profile, locale, width: cols };
      const plain = renderSetupFrame(state, opts);
      assert.match(plain, /C:\\Users\\.*….*profile\.ps1/);
      assert.doesNotMatch(plain, /\x1b/);
      for (const theme of ['dark', 'light']) {
        const frame = renderSetupFrame(state, { ...opts, theme, color: true });
        assert.match(frame, theme === 'dark' ? /38;2;15;188;152m/ : /38;2;8;126;119m/);
        assert.equal(stripVTControlCharacters(frame), plain);
        for (const row of frame.split('\n'))
          assert.equal(width(row), Math.min(78, Math.max(58, cols - 4)), row);
      }
    }
  const old = process.env.NO_COLOR;
  try {
    process.env.NO_COLOR = '1';
    assert.doesNotMatch(renderSetupFrame(state, { ...options, color: undefined }), /\x1b/);
  } finally {
    if (old === undefined) delete process.env.NO_COLOR;
    else process.env.NO_COLOR = old;
  }
});

test('apply writes only requested differences and refuses unreadable profiles before any write', () => {
  const calls = [];
  const apply = (items) =>
    applySetupChanges({ items }, 'file', {
      manageProfileFn(...args) {
        calls.push(args);
        return 'ok';
      },
      script: 'entry',
    });
  const enabled = { ...first, integration: 'enabled', checked: true };
  assert.deepEqual(apply([enabled, { ...second, checked: false }]), [
    { id: 'codex', status: 'unchanged', detail: 'already enabled' },
    { id: 'claude', status: 'unchanged', detail: 'already disabled' },
  ]);
  assert.throws(() =>
    apply([
      { ...first, checked: true },
      { ...second, integration: 'error' },
    ]),
  );
  assert.deepEqual(calls, []);
  assert.deepEqual(
    apply([
      { ...enabled, checked: false },
      { ...second, checked: true },
    ]),
    [
      { id: 'codex', status: 'disabled', detail: 'ok' },
      { id: 'claude', status: 'enabled', detail: 'ok' },
    ],
  );
  assert.deepEqual(calls, [
    ['disable', 'file', 'entry', 'codex'],
    ['enable', 'file', 'entry', 'claude'],
  ]);
  calls.length = 0;
  assert.deepEqual(
    apply([
      { ...enabled, integration: 'legacy-codex' },
      { ...second, integration: 'legacy-ai', checked: true },
    ]),
    [
      { id: 'codex', status: 'migrated', detail: 'migrated' },
      { id: 'claude', status: 'enabled', detail: 'ok' },
    ],
  );
  assert.deepEqual(calls, [
    ['disable', 'file', 'entry', 'codex'],
    ['enable', 'file', 'entry', 'codex'],
    ['enable', 'file', 'entry', 'claude'],
  ]);
});

test('legacy migration preserves the old profile backup, user bytes and checksum protection', (t) => {
  for (const [name, item, integration] of [
    ['codex-render', first, 'legacy-codex'],
    ['ai-render', second, 'legacy-ai'],
  ]) {
    const dir = temp(t);
    const file = join(dir, 'profile.ps1');
    const original = '# 个人配置';
    writeFileSync(file, original);
    manageProfile('enable', file, 'old.js', item.id);
    const legacy = readFileSync(file, 'utf8').replaceAll('agent-cli-render managed', `${name} managed`);
    writeFileSync(file, legacy);
    assert.equal(integrationStatus(file, item.id), integration);
    const state = createSetupState([{ ...item, integration }]);
    applySetupChanges(state, file);
    assert.equal(integrationStatus(file, item.id), 'enabled');
    assert.ok(
      readdirSync(dir).some(
        (name) => name.endsWith('.bak') && readFileSync(join(dir, name), 'utf8') === legacy,
      ),
    );
    const current = readFileSync(file, 'utf8');
    const modified = current.replace('--as-', '--edited-');
    writeFileSync(file, modified);
    assert.throws(() => integrationStatus(file, item.id), /modified/);
    assert.equal(readFileSync(file, 'utf8'), modified);
    writeFileSync(file, legacy);
    applySetupChanges(press(state, 'space'), file);
    assert.equal(readFileSync(file, 'utf8'), original);
  }
});

test('non-TTY bare invocation shows help, explicit setup fails, launch routes stay native', () => {
  const run = (...args) =>
    spawnSync(process.execPath, ['bin/agent-cli-render.js', ...args], {
      env: {
        ...process.env,
        AGENT_CLI_RENDER_CODEX_BIN: 'invalid',
        AGENT_CLI_RENDER_CLAUDE_BIN: 'invalid',
        AGENT_CLI_RENDER_OPENCODE_BIN: 'invalid',
      },
      encoding: 'utf8',
      input: '\n',
      timeout: 5000,
    });
  const help = run('--help').stdout;
  assert.match(help, /agent-render setup/);
  for (const args of [[], ['--profile-file', 'profile.ps1']]) {
    const result = run(...args);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, help);
  }
  const explicit = run('setup');
  assert.equal(explicit.status, 1);
  assert.match(
    explicit.stderr,
    /交互式终端.*agent-render enable codex.*agent-render enable claude.*agent-render enable opencode/,
  );
  for (const args of [
    ['--graphics', 'off'],
    ['--theme', 'light'],
    ['--scale', '0.9'],
    ['resume', '--last'],
    ['--as-codex', 'setup'],
    ['--as-claude', 'setup'],
    ['--as-opencode', 'setup'],
    ['--native'],
  ])
    assert.match(run(...args).stderr, /must be an absolute path/);
});
