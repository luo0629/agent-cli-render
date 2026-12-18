// Run against the installation, never the repository's own native modules.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { existsSync, readFileSync } from 'node:fs';

const prefix = resolve(process.argv[2]);
const win = process.platform === 'win32';
const root = join(prefix, win ? '' : 'lib', 'node_modules/agent-cli-render');
const cli = join(root, 'bin/agent-cli-render.js');
const { version } = JSON.parse(readFileSync('package.json'));
const run = (...args) =>
  execFileSync(process.execPath, [cli, ...args], { cwd: prefix, encoding: 'utf8' }).trim();
assert.equal(run('--version'), `agent-cli-render ${version}`);
for (const name of ['agent-cli-render', 'agent-render']) {
  const shim = win ? join(prefix, name + '.cmd') : join(prefix, 'bin', name);
  assert.ok(existsSync(shim), `Missing installed command: ${name}`);
}
assert.match(run('--check'), /codex-cli \d/);
assert.match(run('--native', '--version'), /codex-cli \d/);
assert.match(run('codex', '--version'), /codex-cli \d/);
assert.match(run('doctor'), /\[claude\]/);
assert.ok(run('preview', '--graphics', 'off').length > 100);
const require = createRequire(cli);
const { Pictures, wtCell } = require(join(root, 'src/graphics.js'));
const pictures = new Pictures(wtCell, { columns: 80, rows: 24 });
assert.match(pictures.picture('\\frac{a+b}{2}', 72, 'math'), /~\w+\.00~/);
const pty = require('node-pty');
const child = pty.spawn(process.execPath, [cli, '--graphics', 'sixel', 'graphics-test'], {
  cols: 100,
  rows: 45,
  cwd: prefix,
  ...(win ? { useConptyDll: true } : {}),
});
let output = '';
child.onData((s) => {
  output += s;
});
const timer = setTimeout(() => child.kill(), 30000);
const exit = await new Promise((done) => child.onExit(done));
clearTimeout(timer);
assert.equal(exit.exitCode, 0, output.slice(-500));
assert.ok(output.includes('\x1bP0;1;q'), `No Sixel image: ${output.slice(-500)}`);
console.log(`PASS ${process.platform}-${process.arch} installed CLI, native Codex, PTY and Sixel`);
// ConPTY's message port can outlive the exited child.
process.exit(0);
