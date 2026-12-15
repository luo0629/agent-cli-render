import test from 'node:test';
import { PassThrough } from 'node:stream';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import sixel from 'sixel';
import xterm from '@xterm/headless';
import { validate, defaults } from '../src/config.js';
import { render, MarkdownStream } from '../src/stream.js';
import { vector, raster, encode } from '../src/art.js';
import { candidate, capabilities, detect, Pictures, wtCell } from '../src/graphics.js';
import { Overlay, frameParts } from '../src/terminal.js';
const sample = (name) =>
  readFileSync(new URL(`../examples/${name}.md`, import.meta.url), 'utf8').replaceAll('\r', '');
const src = sample('graphics').split('```')[1].slice('mermaid\n'.length).trim();
const decode = (data) => sixel.decode(data.slice(data.indexOf('q') + 1, -2));
const screen = { columns: 88, rows: 44 };
const write = (term, s) => new Promise((resolve) => term.write(s, resolve));

test('only negotiated Sixel and bounded cell geometry enable auto mode', async () => {
  const env = { WT_SESSION: 'x' };
  assert.equal(candidate('auto', env), true);
  for (const extra of [{ TERM_PROGRAM: 'vscode' }, { TMUX: '1' }, { SSH_TTY: 'p' }])
    assert.equal(candidate('auto', { ...env, ...extra }), false);
  assert.equal(candidate('off', env), false);
  assert.equal(candidate('auto', { TERM: 'dumb' }), false);
  assert.equal(candidate('auto', { ...env, TERM: 'dumb' }), true);
  assert.deepEqual(capabilities('\x1b[?65;1;4;22c\x1b[6;20;10t'), wtCell);
  for (const reply of ['\x1b[?65;1;22c\x1b[6;20;10t', '\x1b[?65;4c', '\x1b[?65;4c\x1b[6;999;1t'])
    assert.equal(capabilities(reply), undefined);
  assert.equal((await detect('sixel', {}, { isTTY: false })).cell, undefined);
  assert.throws(() => validate({ graphics: 'yes' }));
});

const wtDA = '\x1b[?61;4;6;7;14;21;22;23;24;28;32;42;52c';
async function probe(env, ...chunks) {
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = (raw) => {
    input.isRaw = raw;
  };
  input.pause();
  const output = {
    isTTY: true,
    write(query) {
      assert.equal(query, '\x1b[c\x1b[16t');
      for (const chunk of chunks) input.write(Buffer.from(chunk));
    },
  };
  const result = await detect('auto', input, output, env);
  assert.equal(input.isRaw, false);
  assert.equal(input.listenerCount('data'), 0);
  const rest = input.read()?.toString() ?? '';
  input.destroy();
  return { ...result, rest };
}

test('Windows Terminal replies override inherited TERM=dumb, including a split response', async () => {
  const result = await probe(
    { WT_SESSION: 'test', TERM: 'dumb' },
    '你好',
    wtDA.slice(0, 7),
    wtDA.slice(7),
    '\x1b[6;20;',
    '10t',
  );
  assert.deepEqual(result.cell, wtCell);
  assert.equal(result.rest, '你好');
  assert.deepEqual((await probe({}, '\x1b[6;20;10t', wtDA)).cell, wtCell);
});

test('only positive Sixel DA1 allows Windows Terminal to supply missing geometry', async () => {
  const env = { WT_PROFILE_ID: 'test' };
  const [confirmed, missing, unknown] = await Promise.all([
    probe(env, wtDA),
    probe(env, '\x1b[6;20;10t'),
    probe({}, wtDA),
  ]);
  assert.deepEqual(confirmed.cell, wtCell);
  assert.equal(missing.cell, undefined);
  assert.match(missing.reason, /DA1/);
  assert.equal(unknown.cell, undefined);
  assert.equal((await probe(env, '\x1b[?61;6c\x1b[6;20;10t')).cell, undefined);
  assert.equal((await probe(env, wtDA, '\x1b[6;999;10t')).cell, undefined);
});

test('login diagram contains colored nodes, anti-aliased labels, curved paths and genuine Sixel pixels', () => {
  const v = vector(src);
  assert.match(v.svg, /<path class="edge"/);
  assert.match(v.svg, /验证密码/);
  assert.doesNotMatch(v.svg, /<style|@import|var\(/);
  const image = raster(v, 550, 690);
  const data = encode(image);
  assert.match(data, /^\x1bP0;1;q[^\r\n]+\x1b\\$/);
  const result = decode(data);
  assert.equal(result.width, image.width);
  assert.equal(result.height, image.height);
  assert.ok(new Set(result.data32).size >= 24);
  assert.ok(!result.data32.includes(0xff000000), 'no missing Sixel colors');
  assert.deepEqual(
    decode(encode(image, 60, 135)).data8,
    result.data8.slice(60 * image.width * 4, 135 * image.width * 4),
  );
});

test('graphical parsing is bounded, with no external images or untrusted controls', () => {
  for (const bad of [
    'flowchart LR\nA[<image href="file:///X"/>]',
    'flowchart TD\nA --> B\nclick B "link"',
    'flowchart TD\nA[\x1b[2J]',
    'x'.repeat(6001),
    'pie\n"zero" : 0',
    'gantt\ntitle hi',
  ])
    assert.equal(vector(bad), undefined);
  const text = sample('demo');
  assert.equal(
    render(text, {
      ...defaults,
      picture: () => {
        throw Error('missing font');
      },
    }),
    render(text, defaults),
  );
});

test('inline slots remain identical across deltas and replay; preview emits only completed pictures', () => {
  const p = new Pictures(wtCell, screen),
    cfg = { ...defaults, picture: p.picture };
  const md = sample('graphics');
  const stream = new MarkdownStream(cfg);
  const out = Array.from(md, (c) => stream.feed(c)).join('') + stream.feed('', true);
  assert.equal(out, render(md, cfg));
  assert.equal(p.byId.size, 1);
  assert.doesNotMatch(out, /\x1b/);
  const preview = p.preview(out);
  assert.match(preview, /\x1bP0;1;q/);
  assert.doesNotMatch(preview, /~[a-f0-9]{10}/);
  const partial = md.split('```')[0] + '```mermaid\n' + src;
  assert.equal(render(partial, cfg), partial);
  assert.equal(render(md, { ...cfg, mermaid: 'off' }), md);
});

test('long Chinese chain, sequence, subgraph and pie are rendered as four images', () => {
  const p = new Pictures(wtCell, { columns: 88, rows: 34 });
  const out = render(sample('demo'), { ...defaults, picture: p.picture });
  assert.equal(p.byId.size, 4);
  assert.match(out, /课件中心/);
  for (const item of p.byId.values()) {
    const img = decode(p.band(item, 80, 0, item.rows));
    assert.ok(img.width <= 800 && img.height <= item.rows * 20);
  }
});

test('paint only visible rows, preserve input cursor, skip unchanged frames and split before scroll', async () => {
  const p = new Pictures(wtCell, screen);
  const block = p.picture(src, 80);
  const rows = block.split('\n').slice(1, -1);
  const term = new xterm.Terminal({ cols: 88, rows: 12, allowProposedApi: true });
  const layer = new Overlay(p);
  const part = rows
    .slice(4, 10)
    .map((line) => '  ' + line + '\r\n')
    .join('');
  await write(term, part + '› input-alive');
  const b = term.buffer.active;
  const frame = layer.draw(term);
  assert.ok(frame.endsWith(`\x1b[${b.cursorY + 1};${b.cursorX + 1}H`));
  assert.match(frame, /\x1b\[1;3H\x1bP0;1;q/);
  assert.ok(decode(frame.match(/\x1bP.*?\x1b\\/)[0]).height <= 6 * 20);
  assert.equal(layer.draw(term), '');
  await write(term, '\x1b[3;1H\x1b[2KApproval?');
  assert.equal(layer.draw(term).match(/\x1bP/g).length, 2);
  const last = rows.at(-1) + '\r\n';
  assert.deepEqual(frameParts(last + 'next', p, 44), [last, 'next']);
  assert.deepEqual(frameParts(last.slice(4) + 'next', p, 44, last.slice(0, 4)), [last.slice(4), 'next']);
  term.dispose();
});
