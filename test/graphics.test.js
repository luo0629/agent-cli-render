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
import { appearance, backgroundOf, Headings } from '../src/appearance.js';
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
      assert.equal(query, '\x1b]11;?\x1b\\\x1b[c\x1b[16t');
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

test('LR chains wrap left to right at terminal width, retaining every label and edge', () => {
  const code = sample('horizontal').split('```')[1].slice('mermaid\n'.length).trim();
  const chain = vector(code);
  const labels = [...code.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
  for (const [maxWidth, zoom, expected] of [
    [1440, 1, 10],
    [800, 1, 5],
    [560, 1, 4],
    [1120, 0.85, 10],
    [960, 0.75, 5],
  ]) {
    const { svg } = chain.layout(maxWidth, 575, zoom);
    const boxes = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)"/g)];
    assert.equal(boxes.length, labels.length);
    assert.equal(svg.match(/<path /g).length, labels.length - 1);
    assert.equal(boxes.filter((m) => m[2] === boxes[0][2]).length, expected);
    for (const [i, m] of boxes.entries()) {
      if (i % expected) assert.ok(+m[1] > +boxes[i - 1][1]);
      else assert.equal(m[1], boxes[0][1]);
      const node = svg.slice(m.index, boxes[i + 1]?.index);
      assert.equal(
        [...node.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((t) => t[1]).join(''),
        labels[i],
      );
    }
    const image = raster(chain, maxWidth, 575, zoom);
    assert.ok(image.width <= maxWidth && image.height <= 575);
  }
  assert.equal(vector(code.replace('LR', 'TD')).layout, undefined);
  assert.equal(vector(code + '\nB --> K[分支]').layout, undefined);
});

test('an existing LR picture reflows when more columns become available', () => {
  const screen = { columns: 88, rows: 34 };
  const p = new Pictures(wtCell, screen);
  render(sample('horizontal'), { ...defaults, picture: p.picture });
  const item = [...p.byId.values()][0];
  const before = decode(p.band(item, 80, 0, item.rows));
  screen.columns = 152;
  const after = decode(p.band(item, 144, 0, item.rows));
  assert.ok(after.width > before.width && after.height < before.height / 2);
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

test('OSC 11 colors: split replies, both terminators, forced themes, no input leakage', async () => {
  const st = '\x1b]11;rgb:ffff/8080/0000\x1b\\';
  assert.equal(backgroundOf(st), '#ff8000');
  assert.equal(backgroundOf('\x1b]11;rgb:c/c/c\x07'), '#cccccc');
  const result = await probe({}, wtDA, '\x1b[6;20;10t', 'abc', st.slice(0, 10), st.slice(10));
  assert.equal(result.background, '#ff8000');
  assert.equal(result.rest, 'abc');
  assert.equal(appearance('auto', '#101725').bg, '#101725');
  assert.equal(appearance('auto', '#f9f9ff').name, 'light');
  assert.equal(appearance('auto', null, { COLORFGBG: '0;15' }).name, 'light');
  assert.equal(appearance('dark', '#ffffff').name, 'dark');
  assert.equal(appearance('light', '#000000').name, 'light');
  assert.throws(() => validate({ theme: 'pink' }));
  for (const scale of [0, 0.5, 1.6, '1', NaN]) assert.throws(() => validate({ scale }));
});

test('theme affects real pixels; tall diagrams use extra width, smaller terminals stay bounded', () => {
  const dark = vector(src, appearance('auto', '#0d1014'));
  const light = vector(src, appearance('light'));
  assert.notEqual(dark.svg, light.svg);
  assert.doesNotMatch(dark.svg, /fill="#fee2e2"/);
  assert.match(light.svg, /fill="#fee2e2"/);
  assert.match(dark.svg, /rx="14"/);
  const image = raster(dark, 660, 575);
  assert.ok(image.width > 570 && image.width <= 660 && image.height <= 575);
  assert.deepEqual([...image.pixels.subarray(0, 4)], [13, 16, 20, 255]);
  const small = raster(light, 340, 395);
  assert.ok(small.width <= 340 && small.height <= 395);
  assert.deepEqual([...small.pixels.subarray(0, 4)], [255, 255, 255, 255]);
  const v = vector('graph LR\nA[开始] --> B[结束]');
  assert.ok(raster(v, 980, 950, 0.8).width < raster(v, 980, 950, 1.2).width);
});

test('headings are stream-safe, colored only on output, and leave code untouched', () => {
  const h = new Headings(appearance('dark'), true);
  const input =
    '# 登录流程\r\n说明\n## **步骤** ##\n```sh\n# comment\n```\n~~~\n## example\n~~~\n### 最后';
  const cfg = { ...defaults, heading: h.native };
  const out = render(input, cfg);
  const stream = new MarkdownStream(cfg);
  assert.equal([...input].map((c) => stream.feed(c)).join('') + stream.feed('', true), out);
  assert.match(out, /^\*\*▌ 登录流程\*\*\r\n说明\n\*\*▎ 步骤\*\*/);
  assert.match(out, /# comment\n```\n~~~\n## example/);
  assert.doesNotMatch(out, /\x1b/);
  assert.match(h.paint('\x1b[1m▌ 登录流程\x1b[m'), /^\x1b\[1;38;2;/);
  assert.equal(h.paint('\x1b[1m▌ unknown\x1b[m'), '\x1b[1m▌ unknown\x1b[m');
  assert.match(render(input, { ...defaults, heading: h.preview }), /^\x1b\[1;38;2;.*▌ 登录流程\x1b\[0m/);
  assert.equal(new Headings(appearance('light'), false).preview(2, '说明'), '▎ 说明');
});

test('preview uses exactly the reserved rows and keeps adjacent text on its own line', () => {
  const p = new Pictures(wtCell, { columns: 74, rows: 34 });
  const block = p.picture(src, 66).split('\n').slice(1, -1).join('\r\n');
  const item = [...p.byId.values()][0];
  const preview = p.preview(`标题\r\n\r\n${block}\r\n\r\n说明\r\n`);
  assert.ok(preview.startsWith('标题\r\n' + '\r\n'.repeat(item.rows) + `\x1b7\x1b[${item.rows}A`));
  assert.ok(preview.endsWith('\x1b8说明\r\n'));
});
