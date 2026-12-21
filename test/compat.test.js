import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { inflateSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { resolve, join } from 'node:path';
import { mkdtempSync, writeFileSync, rmSync, symlinkSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { Resvg } from '@resvg/resvg-js';
import xterm from '@xterm/headless';
import { Pictures, wtCell, detect } from '../src/graphics.js';
import { kittyPayload, transmitKitty, transport } from '../src/kitty.js';
import { defaults, validate } from '../src/config.js';
import { compactRows, Overlay } from '../src/terminal.js';
import { render, MarkdownStream } from '../src/stream.js';
import { width } from '../src/cells.js';
import { vector } from '../src/art.js';
import { codexScreen } from '../src/codex-screen.js';
import { formula } from '../src/formula.js';
import { appearance } from '../src/appearance.js';
import { tableStyles } from '../src/table-style.js';
import { localImage } from '../src/images.js';
const screen = { rows: 42, columns: 92 };
const chart = 'flowchart LR\nA[开始] --> B[Good] --> C[结束]';
const md = '```mermaid\n%% hello\n' + chart + '\n```';
function streamMatch(text, cfg) {
  const stream = new MarkdownStream(cfg);
  const output = [...text].map((s) => stream.feed(s)).join('') + stream.feed('', true);
  assert.equal(output, render(text, cfg));
  return output;
}

test('Kitty and tmux capability replies: match our query, preserve input and prefer confirmed graphics', async () => {
  for (const tmux of [false, true]) {
    const input = new PassThrough();
    input.isTTY = true;
    input.setRawMode = (x) => {
      input.isRaw = x;
    };
    const unrelated = '\x1b_Gi=0;OK\x1b\\';
    const output = {
      isTTY: true,
      write(q) {
        assert.equal(q.includes('\x1bPtmux;'), tmux);
        const id = /Gi=(\d+),a=q/.exec(q)[1];
        const bytes = Buffer.from(`你好${unrelated}\x1b_Gi=${id};OK\x1b\\\x1b[?61;4c\x1b[6;19;9t`);
        for (const byte of bytes) input.write(Buffer.from([byte]));
      },
    };
    const result = await detect(
      'auto',
      input,
      output,
      { TERM: 'xterm-kitty', SSH_TTY: 't', TMUX: tmux },
      'light',
      tmux,
    );
    assert.equal(result.protocol, 'kitty');
    assert.equal(result.passthrough, tmux);
    assert.deepEqual(result.cell, { height: 19, width: 9 });
    assert.equal(input.read().toString(), '你好' + unrelated);
    input.destroy();
  }
  assert.equal((await detect('kitty', {}, { isTTY: true }, {})).protocol, 'kitty');
  assert.equal((await detect('kitty', {}, { isTTY: false }, {})).cell, undefined);
  assert.equal(transport('\x1bPabc\x1b\\', true), '\x1bPtmux;\x1b\x1bPabc\x1b\x1b\\\x1b\\');
});

test('Kitty RGBA payload round-trips exactly, including chunk boundaries and cropped rows', () => {
  const image = { width: 86, height: 80, pixels: randomBytes(86 * 80 * 4) };
  const payload = kittyPayload(image, 11, 69);
  const bytes = transmitKitty(payload, 123, false);
  const parts = [...bytes.matchAll(/\x1b_G([^;]+);([^\x1b]+)\x1b\\/g)];
  assert.ok(parts.length > 2);
  assert.match(parts[0][1], /f=32,o=z,s=86,v=58,C=1,i=123,q=2,m=1/);
  for (const [, headers, chunk] of parts.slice(0, -1)) {
    assert.equal(chunk.length, 4096);
    assert.match(headers, /m=1$/);
  }
  assert.equal(parts.at(-1)[1], 'q=2,m=0');
  assert.deepEqual(
    inflateSync(Buffer.from(parts.map((m) => m[2]).join(''), 'base64')),
    image.pixels.subarray(11 * 86 * 4, 69 * 86 * 4),
  );
});

test('Kitty placements are scoped to visible groups and delete only owned IDs; resize fallback fits reserved cells', async () => {
  const pictures = new Pictures(wtCell, screen, { protocol: 'kitty' });
  const block = pictures.picture(chart, 80);
  const item = [...pictures.byId.values()][0];
  const rows = block.split('\n').slice(1, -1).join('\r\n');
  const mirror = new xterm.Terminal({ cols: 92, rows: 36, allowProposedApi: true });
  const write = (s) => new Promise((done) => mirror.write(s, done));
  const layer = new Overlay(pictures);
  await write('\x1b[?1049h' + rows + '\r\n');
  const first = layer.draw(mirror);
  const id = /,i=(\d+),q=2/.exec(first)[1];
  assert.equal(layer.draw(mirror), '');
  await write('\x1b[2J');
  assert.ok(layer.draw(mirror).includes(`a=d,d=I,i=${id},q=2`));
  assert.equal(layer.release(), '');
  mirror.resize(19, 36);
  await write('\x1b[H' + rows);
  const narrow = layer.draw(mirror);
  assert.match(narrow, /开始|Good/);
  assert.doesNotMatch(narrow, /\[Mermaid\]|\x1b_G/);
  const summary = compactRows(item, 16);
  assert.ok(summary.length <= item.rows && summary.every((s) => width(s) <= 16));
  mirror.dispose();
});

test('source modes preserve comments and streaming; unsupported diagrams are not duplicated', () => {
  const cfg = { ...defaults, picture: () => 'GRAPH', diagramSource: 'below' };
  assert.equal(streamMatch(md, cfg), 'GRAPH\n\n```text\n%% hello\n' + chart + '\n```');
  assert.equal(
    streamMatch(md, { ...cfg, diagramSource: 'only' }),
    '```text\n%% hello\n' + chart + '\n```',
  );
  const bad = '```mermaid\nunsupported\n```';
  assert.equal(render(bad, { ...cfg, picture: undefined }), bad);
  for (const c of [
    { diagramSource: 'x' },
    { tmuxPassthrough: 'true' },
    { imageRoot: '../local' },
    { math: 1 },
  ])
    assert.throws(() => validate(c));
});

test('mindmap and dated gantt produce local SVG; unsupported calendars stay as text', () => {
  assert.match(vector('mindmap\n root((教学))\n  课程\n   学生').svg, /教学.*课程.*学生/);
  const source =
    'gantt\n title 发布\n dateFormat YYYY-MM-DD\n section 计划\n A :done, a, 2026-01-01, 2d\n B :after a, 3d';
  assert.match(vector(source).svg, /2026-01-01.*2026-01-06/);
  assert.match(vector('%% comment\n\n' + source).svg, /2026-01-01.*2026-01-06/);
  assert.match(vector(source).svg, /text-anchor="middle">2026-01-03/);
  assert.match(vector(source + '\nexcludes weekends').svg, /2026-01-01.*2026-01-08/);
  for (const v of [
    source + '\nexcludes bogus',
    source + '\nexcludes 2026-02-30',
    source + '\nexcludes weekends monday tuesday wednesday thursday friday',
    source + '\nweekday someday',
    source + '\ndateFormat HH:mm',
    source + '\naxisFormat %m&%d',
    source + '\nunknown directive',
    source + '\nC :a, 2d',
    source + '\nC :0d',
    source + '\nC :3651d',
    source + '\nC :after a missing, 2d',
    source + '\nC :1d'.repeat(58),
    source + '\naxisFormat ' + 'x'.repeat(25),
    'gantt\nA :9999-12-31, 1h',
    source.replace('01-01', '02-30'),
    source.replace('after a', 'after b'),
  ])
    assert.equal(vector(v), undefined);
});

test('display math is bounded, stream-safe and never expands macros or rewrites code examples', () => {
  const pictures = new Pictures(wtCell, screen, { protocol: 'kitty' });
  const cfg = { ...defaults, picture: pictures.picture };
  const expr = 'x_1^2=\\frac{\\sqrt{a}}{\\pi}';
  for (const text of ['$$' + expr + '$$', '$$\n' + expr + '\n$$', '```math\n' + expr + '\n```'])
    assert.match(streamMatch(text, cfg), /~\w+\.00~/);
  for (const text of ['$$\\input{file}$$', '$$\nx', '```js\n$$x$$\n```', '$$a^$$', '$$\\href{a}{b}$$'])
    assert.equal(streamMatch(text, cfg), text);
  assert.equal(formula('{'.repeat(500), appearance()), undefined);
});

const boxed = String.raw`\boxed{\displaystyle \sum_{k=1}^{n} k^2 = \frac{n(n+1)(2n+1)}{6}}`;
const sumRows = [' n        n(n + 1)(2n + 1)', ' ∑  k² = ──────────────────', 'k=1              6'];
test('boxed display math survives arbitrary stream boundaries, with and without graphics', () => {
  const inputs = [
    `\\[${boxed}\\]`,
    `\\[\r\n${boxed}\r\n\\]`,
    `$$${boxed}$$`,
    '```latex\n' + boxed + '\n```',
  ];
  for (const protocol of ['sixel', 'kitty']) {
    const pictures = new Pictures(wtCell, screen, { protocol });
    const cfg = { ...defaults, picture: pictures.picture };
    for (const sample of inputs) {
      const input = 'Formula:\n' + sample + '\nDone.';
      assert.match(streamMatch(input, cfg), /~\w+\.00~/);
      assert.equal(
        streamMatch(input, defaults),
        ['Formula:', '```text', ...sumRows, '```', 'Done.'].join('\n'),
      );
      assert.equal(streamMatch(sample, { ...defaults, plainBlocks: true }), sumRows.join('\n'));
      assert.equal(streamMatch(input, { ...cfg, math: false }), input);
    }
    const [item] = pictures.byId.values();
    assert.doesNotMatch(item.v.svg, /data-mml-node="menclose"/);
    assert.match(item.v.svg, /data-mml-node="mfrac"/);
    assert.ok(pictures.band(item, 80, 0, item.rows).length > 100);
  }
  for (const src of [
    '\\[\nx\n$$',
    '\\[\\input{file}\\]',
    '```js\n\\[x\\]\n```',
    '$$\\boxed{}$$',
    '\\[x\\] trailing',
    '\\[\n' + 'a'.repeat(33000) + '\n\\]',
  ])
    assert.equal(render(src), src);
});

const styledTable = [
  '| **模块** | 改动内容 |',
  '| :---: | ---: |',
  '| `student-frontend` | **无需结构变更** |',
  '| [**文档**](https://example.org/guide) | *斜体*、~~旧版~~ |',
].join('\n');

test('alerts format inline spans after wrapping, independently of table settings', () => {
  const src = '> [!NOTE]\r\n> 这是提示，包含 **粗体** 和 `代码`。\r\n> **很长的文字跨越好几列 🚀 继续**';
  const plain = src.replace(/\*\*|`/g, '');
  const options = { ...defaults, tables: 'off', plainBlocks: true };
  const styles = tableStyles(options, undefined, {});
  const cfg = { ...options, tableRow: styles.preview };
  const display = streamMatch(src, cfg);
  assert.ok(display.includes('\x1b[1m粗体\x1b[0m'));
  assert.match(display, /\x1b\[38;2;[\d;]+m代码\x1b\[0m/);
  for (const cols of [24, 32, 110]) {
    const actual = render(src, cfg, () => cols);
    const unstyled = actual.replace(/\x1b\[[\d;]+m/g, '');
    assert.equal(
      unstyled,
      render(plain, options, () => cols),
    );
    const rows = unstyled.split(/\r?\n/);
    assert.ok(rows.every((line) => width(line) === width(rows[0]) && width(line) <= cols - cfg.margin));
  }
  assert.equal(render(src, { ...cfg, alerts: false }), src);
  assert.equal(streamMatch(src, { ...options, tableRow: styles.record }), render(plain, options));
  assert.ok(styles.rows.size);
});

test('Codex paints styled alert rows and restores the original text', async (t) => {
  const term = new xterm.Terminal({ cols: 80, rows: 8, allowProposedApi: true });
  t.after(() => term.dispose());
  const write = (text) => new Promise((resolve) => term.write(text, resolve));
  const layer = codexScreen(defaults);
  const lines = ['• > [!NOTE]', '  > **bold** and `code`', '› user'];
  await write(lines.join('\r\n'));
  const vt = layer.draw(term);
  if (tableStyles(defaults)) assert.ok(vt.includes('\x1b[1mbold\x1b[0m'));
  await write(vt);
  const row = (i) => term.buffer.active.getLine(i).translateToString(true);
  assert.match(row(1), /│ bold and code/);
  await write(layer.before());
  assert.deepEqual(
    lines.map((_, i) => row(i)),
    lines,
  );
});

test('table preview applies scoped SGR and web links without changing layout or stream boundaries', () => {
  const strip = (s) => s.replace(/\x1b\]8;;[^\x1b]*\x1b\\|\x1b\[[\d;]+m/g, '');
  for (const theme of ['light', 'dark']) {
    const styles = tableStyles({ ...defaults, theme }, undefined, {});
    const cfg = { ...defaults, plainBlocks: true, tableRow: styles.preview };
    const styled = streamMatch(styledTable, cfg);
    const color = theme === 'light' ? '4;104;89' : '112;222;200';
    assert.ok(styled.includes('\x1b[38;2;' + color + 'mstudent-frontend\x1b[0m'));
    assert.ok(styled.includes('\x1b[1m无需结构变更\x1b[0m'));
    assert.ok(styled.includes('\x1b[3m斜体\x1b[0m、\x1b[9m旧版\x1b[0m'));
    assert.match(
      styled,
      /\x1b\]8;;https:\/\/example\.org\/guide\x1b\\\x1b\[1;4;38;2;[\d;]+m文档\x1b\[0m\x1b\]8;;\x1b\\/,
    );
    for (const tables of ['grid', 'stack']) {
      for (const cols of [31, 88]) {
        const input = styledTable.replace('无需结构变更', '无需结构变更且不会修改业务逻辑');
        const actual = render(input, { ...cfg, tables }, () => cols);
        assert.equal(
          strip(actual),
          render(input, { ...cfg, tables, tableRow: undefined }, () => cols),
        );
        for (const line of actual.split('\n')) {
          assert.equal(
            (line.match(/\x1b\[[1-9]/g) ?? []).length,
            (line.match(/\x1b\[0m/g) ?? []).length,
          );
        }
      }
    }
    for (const target of [
      'file:///example',
      'javascript:foo',
      'https://user@example.org/',
      './guide.md',
    ]) {
      const result = render(styledTable.replace('https://example.org/guide', target), cfg);
      assert.doesNotMatch(result, /\x1b\]8;/);
      assert.match(result, /1;4;38;2;[\d;]+m文档/);
    }
    assert.equal(render('```md\n' + styledTable + '\n```', cfg), '```md\n' + styledTable + '\n```');
  }
  assert.equal(tableStyles(defaults, undefined, { NO_COLOR: '1' }), undefined);
  assert.equal(tableStyles(defaults, undefined, { TERM: 'dumb' }), undefined);
});

test('interactive table styles stay out of messages and repaint only matched cells, not the prompt or sidebar', async (t) => {
  const term = new xterm.Terminal({ cols: 96, rows: 12, allowProposedApi: true });
  t.after(() => term.dispose());
  const write = (text) => new Promise((resolve) => term.write(text, resolve));
  const styles = tableStyles(defaults, undefined, {});
  const plain = streamMatch(styledTable, { ...defaults, plainBlocks: true, tableRow: styles.record });
  assert.doesNotMatch(plain, /\x1b/);
  const rows = plain.split('\n');
  const screen = rows.map((line) => '  ' + line + '    Sidebar').join('\r\n') + '\r\n› ' + rows[3];
  await write(screen);
  const snapshot = () =>
    Array.from({ length: term.rows }, (_, i) => term.buffer.active.getLine(i).translateToString(true));
  const before = snapshot();
  const cursor = [term.buffer.active.cursorX, term.buffer.active.cursorY];
  const layer = styles.draw(term);
  assert.match(layer, /\x1b\[1m无需结构变更/);
  assert.match(layer, /student-frontend/);
  assert.match(layer, /\x1b\]8;;https:/);
  assert.equal(layer.split('student-frontend').length, 2);
  assert.doesNotMatch(layer, /Sidebar/);
  await write(layer);
  assert.deepEqual(snapshot(), before);
  assert.deepEqual([term.buffer.active.cursorX, term.buffer.active.cursorY], cursor);
  await write('\x1b[4;1H\x1b[2Kchanged\x1b[10;1H');
  assert.doesNotMatch(styles.draw(term), /student-frontend/);
  render(styledTable.replace('example.org', 'example.net'), { ...defaults, tableRow: styles.record });
  assert.doesNotMatch(styles.draw(term), /\x1b\]8;;/);
});

test('Codex screen draws the correct style for identical labels and restores the raw table', async (t) => {
  const term = new xterm.Terminal({ cols: 96, rows: 12, allowProposedApi: true });
  t.after(() => term.dispose());
  const write = (text) => new Promise((resolve) => term.write(text, resolve));
  const layer = codexScreen(defaults);
  const lines = [
    '• | 模块 | 状态 |',
    '  | --- | --- |',
    '  | API | **完成** |',
    '  | API | *完成* |',
    '› user',
  ];
  await write(lines.join('\r\n'));
  const vt = layer.draw(term);
  if (tableStyles(defaults)) {
    assert.ok(vt.includes('\x1b[1m完成\x1b[0m'));
    assert.ok(vt.includes('\x1b[3m完成\x1b[0m'));
  }
  await write(vt);
  const row = (i) => term.buffer.active.getLine(i).translateToString(true);
  assert.doesNotMatch(row(2), /\*/);
  assert.equal(row(2), row(3));
  await write(layer.before());
  assert.deepEqual(
    lines.map((_, i) => row(i)),
    lines,
  );
});

test('Codex screen rendering restores the original before a diff and never paints the prompt', async () => {
  const term = new xterm.Terminal({ rows: 14, cols: 96, allowProposedApi: true });
  const write = (text) => new Promise((resolve) => term.write(text, resolve));
  const layer = codexScreen(defaults);
  await write(
    `› user\r\n  \\[x^2\\]\r\n• Formula: $E=mc^2$\r\n \r\n  \\[\r\n  ${boxed}\r\n  \\]\r\n  > [!NOTE]\r\n  > hello\r\n› \\[x^2\\]`,
  );
  const before = term.buffer.active;
  const row = (i) => before.getLine(i).translateToString(true);
  const original = Array.from({ length: 14 }, (_, i) => row(i));
  const cursor = [before.cursorX, before.cursorY];
  await write(layer.draw(term));
  assert.equal(row(2), '• Formula: E = mc²');
  assert.deepEqual(
    [row(4), row(5), row(6)],
    sumRows.map((line) => '  ' + line),
  );
  assert.match(row(7), /提示 · NOTE/);
  assert.equal(row(1), original[1]);
  assert.equal(row(9), original[9]);
  assert.deepEqual([before.cursorX, before.cursorY], cursor);
  await write(layer.before());
  assert.deepEqual(
    Array.from({ length: 14 }, (_, i) => row(i)),
    original,
  );
  assert.equal(layer.before(), '');
  term.dispose();
});

test('only opt-in PNGs inside imageRoot can render; external URLs, traversal and links stay literal', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'render-image-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'allowed');
  mkdirSync(root);
  mkdirSync(join(dir, 'other'));
  const png = new Resvg(
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><rect width="20" height="20" fill="red"/></svg>',
    { font: { loadSystemFonts: false } },
  )
    .render()
    .asPng();
  for (const file of ['allowed/a.png', 'other/a.png']) writeFileSync(join(dir, file), png);
  symlinkSync(join(dir, 'other'), join(root, 'link'), 'junction');
  const pictures = new Pictures(wtCell, screen, { imageRoot: root });
  const cfg = { ...defaults, imageRoot: root, picture: pictures.picture };
  const good = '![preview](a.png)';
  assert.equal(render(good, { ...cfg, imageRoot: '' }), good);
  assert.match(streamMatch(good, cfg), /~\w+\.00~/);
  assert.deepEqual([...pictures.cache.values()][0].image.pixels.slice(0, 4).join(','), '255,0,0,255');
  for (const name of [
    '../other/a.png',
    'file:///a.png',
    'link/a.png',
    'https://example.org/a.png',
    '/a.png',
    'a.svg',
  ]) {
    const text = `![test](${name})`;
    assert.equal(streamMatch(text, cfg), text);
    assert.equal(localImage(text, root, appearance()), undefined);
  }
});
