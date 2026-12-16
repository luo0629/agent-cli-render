import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, delimiter } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { findCodex } from '../src/bridge.js';
import { manageProfile, profilePath } from '../src/profile.js';

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'agent-cli-render-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function executable(file, content = '') {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content, { mode: 0o755 });
  return file;
}

test('Codex discovery: npm global, nested, hoisted and legacy vendor binaries', (t) => {
  const dir = scratch(t);
  for (const [platform, suffix] of [
    ['win32', 'pc-windows-msvc'],
    ['linux', 'unknown-linux-musl'],
    ['darwin', 'apple-darwin'],
  ]) {
    for (const [arch, cpu] of [
      ['arm64', 'aarch64'],
      ['x64', 'x86_64'],
    ]) {
      const win = platform === 'win32';
      const prefix = join(dir, platform, arch);
      const bin = win ? prefix : join(prefix, 'bin');
      const root = join(prefix, win ? '' : 'lib', 'node_modules/@openai/codex');
      executable(join(root, 'bin/codex.js'));
      const pkg = `codex-${platform}-${arch}`;
      const base = arch === 'arm64' ? join(root, '..', pkg) : join(root, 'node_modules/@openai', pkg);
      const vendor = `vendor/${cpu}-${suffix}`;
      const name = win ? 'codex.exe' : 'codex';
      const legacy = executable(join(root, vendor, 'codex', name));
      assert.equal(findCodex(bin, platform, arch), legacy);
      const current = executable(join(base, vendor, 'bin', name));
      assert.equal(findCodex(['.', process.cwd(), bin].join(delimiter), platform, arch), current);
    }
  }
  assert.throws(() => findCodex('', 'linux', 'x64'), /npm install/);
  assert.throws(() => findCodex(dir, 'linux', 'ia32'), /Unsupported/);
});

test(
  'follow Unix npm symlinks, but never launch an arbitrary PATH script',
  { skip: process.platform === 'win32' },
  (t) => {
    const dir = scratch(t);
    const root = join(dir, 'custom/node_modules/@openai/codex');
    const entry = executable(join(root, 'bin/codex.js'));
    symlinkSync(entry, join(dir, 'codex'));
    assert.throws(() => findCodex(dir, 'darwin', 'arm64'), /npm install/);
    const bin = executable(join(root, 'vendor/aarch64-apple-darwin/bin/codex'));
    assert.equal(findCodex(dir, 'darwin', 'arm64'), realpathSync(bin));
  },
);

test('Unix profiles: safe shell selection, idempotent edits, quoting and exact restoration', (t) => {
  const dir = scratch(t);
  assert.equal(profilePath(null, 'linux', { SHELL: '/bin/bash' }), join(homedir(), '.bashrc'));
  assert.equal(profilePath(null, 'darwin', { SHELL: '/bin/zsh', ZDOTDIR: dir }), join(dir, '.zshrc'));
  assert.throws(() => profilePath(null, 'linux', { SHELL: '/bin/fish' }), /Unknown/);
  assert.throws(() => profilePath('package.json', 'linux'), /Expected/);
  const script = join(dir, "it’s OK ' $(false) .js");
  for (const shell of ['bash', 'zsh']) {
    const file = profilePath(join(dir, `.${shell}rc`), 'darwin');
    writeFileSync(file, '# existing');
    assert.equal(manageProfile('enable', file, script), 'enabled');
    assert.equal(manageProfile('enable', file, script), 'already enabled');
    assert.throws(() => manageProfile('enable', file, 'other'), /different/);
    const enabled = readFileSync(file, 'utf8');
    assert.doesNotMatch(enabled, /\r|node\.exe/);
    assert.match(enabled, /command codex "\$@"/);
    if (process.platform !== 'win32' && (shell === 'bash' || process.platform === 'darwin')) {
      const flags = shell === 'bash' ? ['--noprofile', '--norc'] : ['-f'];
      const run = (command) =>
        execFileSync(shell, [...flags, '-c', command, shell, file], { encoding: 'utf8' });
      assert.match(run('source "$1"; typeset -f codex'), /--as-codex/);
      assert.equal(run('codex() { echo kept; }; source "$1"; codex'), 'kept\n');
    }
    assert.equal(manageProfile('disable', file), 'disabled');
    assert.equal(readFileSync(file, 'utf8'), '# existing');
    writeFileSync(file, enabled.replace('--as-codex', '--changed'));
    assert.throws(() => manageProfile('disable', file), /modified/);
  }
});

test('Both command names share one packaged executable and the lock file agrees', () => {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const cli = 'bin/agent-cli-render.js';
  assert.equal(manifest.name, 'agent-cli-render');
  assert.equal(lock.name, manifest.name);
  assert.equal(lock.packages[''].name, manifest.name);
  assert.deepEqual(manifest.bin, { 'agent-cli-render': cli, 'agent-render': cli });
  assert.deepEqual(lock.packages[''].bin, manifest.bin);
  assert.match(readFileSync(cli, 'utf8'), /^#!\/usr\/bin\/env node\n/);
});

test('New configuration wins over legacy paths and init copies settings without overwriting', (t) => {
  const home = scratch(t);
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  for (const name of ['AGENT_CLI_RENDER_CONFIG', 'AI_RENDER_CONFIG', 'CODEX_RENDER_CONFIG'])
    delete env[name];
  const run = (...args) =>
    execFileSync(process.execPath, ['bin/agent-cli-render.js', 'config', ...args], {
      env,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  const original = executable(join(home, '.codex-render', 'config.json'), '{"theme":"dark"}');
  assert.equal(run().split('\n')[0], original);
  const previous = executable(join(home, '.ai-render', 'config.json'), '{"theme":"light"}');
  assert.equal(run().split('\n')[0], previous);
  const current = join(home, '.agent-cli-render', 'config.json');
  assert.equal(run('init'), current);
  assert.equal(JSON.parse(readFileSync(current, 'utf8')).theme, 'light');
  assert.equal(readFileSync(previous, 'utf8'), '{"theme":"light"}');
  assert.equal(run().split('\n')[0], current);
  assert.throws(() => run('init'), /EEXIST/);
  env.CODEX_RENDER_CONFIG = original;
  env.AI_RENDER_CONFIG = previous;
  assert.equal(run().split('\n')[0], previous);
  env.AGENT_CLI_RENDER_CONFIG = current;
  assert.equal(run().split('\n')[0], current);
});

test('Updating the former ai-render profile migrates both CLI wrappers and preserves unrelated content', (t) => {
  const home = scratch(t);
  for (const file of ['.bashrc', '.zshrc', 'profile.ps1']) {
    const path = join(home, file);
    const old = join(home, 'old install', 'bin', 'ai-render.js');
    const original = '# user setting';
    writeFileSync(path, original);
    manageProfile('enable', path, old, 'claude');
    manageProfile('enable', path, old, 'codex');
    const legacy = readFileSync(path, 'utf8').replaceAll(
      'agent-cli-render managed',
      'ai-render managed',
    );
    writeFileSync(path, legacy);
    assert.match(manageProfile('status', path, undefined, 'claude'), /legacy/);
    assert.equal(manageProfile('enable', path), 'enabled');
    const updated = readFileSync(path, 'utf8');
    assert.match(updated, /agent-cli-render managed[\s\S]*--as-codex[\s\S]*--as-claude/);
    assert.doesNotMatch(updated, /ai-render/);
    assert.equal(manageProfile('enable', path, undefined, 'claude'), 'already enabled');
    manageProfile('disable', path);
    manageProfile('disable', path, undefined, 'claude');
    assert.equal(readFileSync(path, 'utf8'), original);
    const changed = legacy.replace('--as-claude', '--changed');
    writeFileSync(path, changed);
    assert.throws(() => manageProfile('enable', path), /modified/);
    assert.equal(readFileSync(path, 'utf8'), changed);
  }
});
