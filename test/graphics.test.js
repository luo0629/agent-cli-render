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
import { Overlay, SyncFrames, frameParts, writeFrame } from '../src/terminal.js';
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
    assert.equal(candidate('auto', { ...env, ...extra }), true);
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
      assert.equal(
        query.replace(/\x1b_Gi=\d+,a=q,.*?\x1b\\/, ''),
        '\x1b]10;?\x1b\\\x1b]11;?\x1b\\\x1b[c\x1b[16t',
      );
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

const sales = `xychart-beta
title "月度销量"
x-axis [1月, 2月, 3月, 4月, 5月, 6月]
y-axis "销量 (万件)" 0 --> 120
bar [45, 62, 58, 81, 95, 110]
line [45, 62, 58, 81, 95, 110]`;
test('xychart graphics keep themed series and text after CSS removal', () => {
  for (const colors of [appearance('dark'), appearance('auto', '#0d1014'), appearance('light')]) {
    const v = vector(sales, colors);
    assert.doesNotMatch(v.svg, /<style|\sstyle=|var\(/);
    const tag = (name) => v.svg.match(new RegExp(`<[^>]+ class="${name}"[^>]*>`))?.[0];
    const bar = tag('xychart-bar xychart-color-0');
    const line = tag('xychart-line xychart-color-1');
    const fill = bar.match(/ fill="(#[0-9a-f]{6})"/)[1];
    const [blue, teal] = colors.chart;
    assert.notEqual(blue, teal);
    assert.notEqual(fill, colors.bg);
    assert.notEqual(fill, blue);
    assert.ok(bar.includes(`stroke="${blue}"`));
    assert.ok(line.includes(`stroke="${teal}"`));
    assert.match(line, /fill="none"/);
    assert.match(tag('xychart-line-shadow xychart-color-1'), /fill="none"/);
    const dot = tag('xychart-dot xychart-color-1');
    assert.ok(dot.includes(`fill="${teal}"`) && dot.includes(`stroke="${colors.bg}"`));
    assert.ok(tag('xychart-legend-line xychart-color-1').includes(`stroke="${teal}"`));
    for (const [role, key] of [
      ['title', '_text'],
      ['axis-title', '_text-sec'],
      ['label', '_text-muted'],
      ['grid', '_inner-stroke'],
    ])
      assert.ok(tag(`xychart-${role}`).includes(`fill="${colors[key]}"`), role);

    const image = raster(v, 980, 720);
    const counts = new Map();
    let bright = 0;
    const { pixels } = image;
    for (let i = 0; i < pixels.length; i += 4) {
      const rgb = pixels.readUIntBE(i, 3);
      counts.set(rgb, (counts.get(rgb) ?? 0) + 1);
      if (0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2] > 140) bright++;
    }
    const count = (hex) => counts.get(parseInt(hex.slice(1), 16)) ?? 0;
    assert.equal(count('#000000'), 0);
    assert.ok(count(fill) > 10000 && count(blue) > 200 && count(teal) > 200);
    if (colors.name === 'dark') assert.ok(bright > 1000);
    assert.equal(decode(encode(image)).width, image.width);
  }
});

test('horizontal xycharts reuse series colors for legend swatches and wrap the palette', () => {
  const colors = appearance('dark');
  const lines = 'line [1, 2, 3]\n'.repeat(colors.chart.length);
  const { svg } = vector('xychart horizontal\nbar [3, 2, 1]\n' + lines, colors);
  const bars = svg.match(/<(?:path|rect) [^>]*class="xychart-bar xychart-color-0"[^>]*>/g);
  assert.equal(bars.length, 4);
  for (const bar of bars) assert.ok(bar.includes(`stroke="${colors.chart[0]}"`));
  const last = svg.match(/<path [^>]*class="xychart-line [^"]+"[^>]*>/g).at(-1);
  assert.ok(last.includes(`stroke="${colors.chart[0]}"`));
});

const schedule = `gantt
title 复杂甘特图
dateFormat YYYY-MM-DD
axisFormat %m-%d
excludes weekends
section 设计
原型设计 :done, des1, 2026-12-21, 2026-12-25
视觉设计 :active, des2, after des1, 4d
section 开发
核心模块 :crit, dev1, after des2, 7d
里程碑评审 :milestone, m1, after dev1, 0d
上线准备 :dev2, after m1, 3d`;
test('Gantt renders the issue #4 schedule, calendar ticks and milestones in both themes', () => {
  for (const theme of ['dark', 'light']) {
    const colors = appearance(theme);
    const chart = vector(schedule, colors);
    assert.match(chart.svg, /12-21.*12-25.*01-14/);
    assert.match(chart.svg, /<line [^>]*stroke-dasharray="2 3"/);
    assert.match(chart.svg, /<polygon [^>]*stroke-width="1.5"/);
    assert.doesNotMatch(chart.svg, /<style|style=|undefined|NaN/);
    for (const role of ['success', 'start', 'error', 'decision', 'step'])
      assert.ok(chart.svg.includes(`fill="${colors[role][1]}"`));
    const image = raster(chart, 1100, 800);
    const decoded = decode(encode(image));
    assert.equal(decoded.width, image.width);
    assert.equal(decoded.height, image.height);
  }
});

const sequence = `sequenceDiagram
actor U as User
participant C as Client
participant A as API
participant S as Auth
participant D as Store
participant L as Log
U->>C: Sign in
C->>+A: Request
A->>S: Validate
S->>D: Lookup
D-->>S: Record
S->>S: Verify
alt Valid
S-->>A: Token
A->>L: Record success
L-->>A: Saved
else Denied
S-->>A: Error
A->>L: Record failure
end
A-->>-C: Result
Note over C,A: Session
C->>A: Refresh
A->>S: Check
S-->>A: Status
C-->>U: Display`;
const mindmap = `mindmap
  root((Release))
    Build
      Test
    Publish`;

test('preview and overlay center narrow graphics and leave wide charts flush with the marker', async () => {
  const screen = { columns: 110, rows: 40 };
  for (const protocol of ['sixel', 'kitty']) {
    const p = new Pictures(wtCell, screen, { protocol });
    const prefix = protocol === 'kitty' ? '\x1b_G' : '\x1bP';
    for (const [code, narrow] of [
      [src, true],
      [mindmap, true],
      [schedule, false],
      [sales, false],
    ]) {
      const markers = p.picture(code, 102).split('\n').slice(1, -1);
      const item = p.bySource.get(code);
      const { image } = p.cache.get(item.id);
      const cells = Math.ceil(image.width / wtCell.width);
      const pad = narrow ? Math.floor((110 - cells) / 2) : 0;
      assert.equal(p.offset(item, 110), pad);
      assert.equal(pad > 0, narrow);
      const preview = p.preview(markers.join('\n'));
      const shift = pad ? `\x1b[${pad}C` : '';
      assert.ok(preview.includes(`\x1b[${item.rows}A${shift}${prefix}`));
      if (!narrow) assert.doesNotMatch(preview, /\x1b\[\d+C/);

      const term = new xterm.Terminal({ cols: 110, rows: 40, allowProposedApi: true });
      await write(term, '\x1b[?1049h' + markers.map((m) => '  ' + m).join('\r\n'));
      const overlay = new Overlay(p);
      const frame = overlay.draw(term);
      const col = 3 + (narrow ? Math.floor((107 - cells) / 2) : 0);
      for (let i = 0; i < item.rows; i++) {
        assert.ok(frame.includes(`\x1b[${i + 1};3H\x1b[107X`));
        assert.deepEqual(overlay.occupied.get(i), { x: 2, cols: 107, marker: markers[i] });
        if (i % (p.tileRows || item.rows) === 0 && i * wtCell.height < image.height)
          assert.ok(frame.includes(`\x1b[${i + 1};${col}H${prefix}`));
      }
      term.dispose();
    }
  }
});

test('centering uses unrounded logical pixels with a strict 60% cutoff', () => {
  const p = new Pictures(wtCell, screen);
  const item = { id: 'test' };
  assert.equal(p.offset(item, 110), 0);
  for (const [width, expected] of [
    [1319, 22],
    [1320, 0],
    [1321, 0],
  ]) {
    p.remember(item, 1100, { width, density: 2 });
    assert.equal(p.offset(item, 110), expected);
  }
});

test('compact sequences preserve actor, loop, note and block geometry', () => {
  const { svg, height } = vector(sequence);
  const values = (tag, attr) =>
    [...tag.matchAll(new RegExp(` ${attr}="([\\d.]+)"`, 'g'))].map((m) => +m[1]);
  const near = (actual, expected) =>
    assert.ok(Math.abs(actual - expected) < 0.001, `${actual} ≠ ${expected}`);
  assert.equal(svg.match(/<g class="actor"/g).length, 6);
  assert.match(svg, /<g transform="translate\([\d.]+,14\) scale\(1\.5\)"/);
  assert.match(svg, /<text [^>]*y="66"[^>]*>User<\/text>/);
  assert.match(svg, /<rect [^>]*y="12"[^>]*height="40"/);
  assert.match(svg, /<defs>[\s\S]*<polygon points="0 0, 8 2.5, 0 5"/);
  for (const [line] of svg.matchAll(/<line class="lifeline"[^>]*>/g)) {
    assert.equal(values(line, 'y1')[0], 52);
    near(values(line, 'y2')[0], height - 12);
  }
  const messages = [...svg.matchAll(/<g class="message"[^>]*>[\s\S]*?<\/g>/g)];
  assert.equal(messages.length, 16);
  for (const [group] of messages) {
    const [label] = values(group, 'y');
    if (group.includes('data-self="true"')) {
      const [top, right, bottom, left] = [...group.matchAll(/,([\d.]+)/g)].map((m) => +m[1]);
      assert.equal(top, right);
      assert.equal(bottom, left);
      near(bottom - top, 20);
      near(label - top, 10);
    } else {
      const [arrow] = values(group, 'y1');
      assert.equal(values(group, 'y2')[0], arrow);
      near(arrow - label, 10);
    }
  }
  const [block] = svg.match(/<g class="block"[^>]*>[\s\S]*?<\/g>/);
  const [border, tab, title, divider] = values(block, 'y');
  assert.equal(tab, border);
  assert.equal(values(block, 'height')[1], 18);
  near(title - tab, 9);
  near(divider - values(block, 'y1')[0], 14);
  const [activation] = svg.match(/<rect class="activation"[^>]*>/);
  near(values(activation, 'y')[0], values(messages[1][0], 'y1')[0]);
  near(values(activation, 'y')[0] + values(activation, 'height')[0], values(messages[11][0], 'y1')[0]);
  const [note] = svg.match(/<g class="note"[^>]*>[\s\S]*?<\/g>/);
  const ys = [...note.matchAll(/,([\d.]+)/g)].map((m) => +m[1]);
  near(ys[2] - ys[1], 6);
  near(ys[3] - ys[0], 23);
  near(values(note, 'y')[0], (ys[0] + ys[3]) / 2);
  assert.ok(ys[3] < values(messages[12][0], 'y')[0] - 6);
});

test('all diagram families render in both themes across screen and cell sizes', () => {
  const charts = [
    src,
    sequence,
    `classDiagram
Order --> Product`,
    `erDiagram
CUSTOMER ||--o{ ORDER : places`,
    mindmap,
    `pie title Services
"API" : 3
"Web" : 2`,
    schedule,
    sales,
  ];
  for (const theme of ['dark', 'light']) {
    for (const cell of [wtCell, { width: 8, height: 16 }]) {
      for (const [columns, rows] of [
        [110, 40],
        [80, 30],
        [160, 50],
      ]) {
        const p = new Pictures(cell, { columns, rows }, { theme });
        for (const code of charts) {
          const context = `${code.split('\n')[0]} ${theme} ${columns}×${rows} at ${cell.width}×${cell.height}`;
          assert.ok(p.picture(code, columns - 8), context);
          const item = p.bySource.get(code);
          assert.doesNotMatch(item.v.svg, /NaN|undefined|Infinity/, context);
          const { image } = p.cache.get(item.id);
          assert.ok(image.width > 0 && image.width <= (columns - 8) * cell.width, context);
          assert.ok(image.height > 0 && image.height <= item.rows * cell.height, context);
          if (code === sequence && columns === 110 && cell.height === 20) {
            assert.ok(item.rows <= 28, context);
            assert.ok((image.width / item.v.width) * item.v.fontSize >= 12.4, context);
          }
        }
      }
    }
  }
});

test('Gantt shows today only inside the range and ignores custom marker styles', () => {
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.parse(today) - 86400000).toISOString().slice(0, 10);
  const source = `gantt\nA :${yesterday}, 12h\nB :2w`;
  const marker = /stroke-dasharray="3 2"/;
  assert.match(vector(source).svg, marker);
  assert.doesNotMatch(vector(source + '\ntodayMarker off').svg, marker);
  assert.doesNotMatch(vector(`gantt\nA :${today}, 2w`).svg, marker);
  const styled = vector(source + '\ntodayMarker stroke-width:5px,stroke:#abcdef').svg;
  assert.match(styled, marker);
  assert.doesNotMatch(styled, /#abcdef|5px/);
});

test('Gantt uses calendar boundaries on long axes and expands a lone milestone', () => {
  const chart = (duration) => vector(`gantt\naxisFormat %b %y\nA :2026-11-16, ${duration}`).svg;
  assert.match(chart('150d'), /Nov 26.*Jan 27.*Apr 27/);
  assert.match(chart('540d'), /Nov 26.*Apr 27.*Oct 27/);
  assert.match(chart('3000d'), /Nov 26.*Jan 29.*Jan 33/);
  const point = vector('gantt\nA & B :milestone, crit, 2028-02-29, 0d').svg;
  assert.match(point, /2028-02-29.*2028-03-01.*A &amp; B.*<polygon/);
  assert.doesNotMatch(point, /Infinity|NaN/);
});

test('different emoji produce different glyphs in the same flowchart boxes', () => {
  const flow = vector('flowchart TD\nA[🚀 启动] --> B[✅ 成功]');
  assert.match(flow.svg, />🚀 启动<\/text>/);
  assert.match(flow.svg, />✅ 成功<\/text>/);
  const renderPixels = (svg) => raster({ ...flow, svg }, 1100, 800).pixels;
  const actual = renderPixels(flow.svg);
  for (const mark of ['🚀', '✅']) {
    // Keep the layout fixed so a missing glyph cannot pass by changing box width.
    const other = renderPixels(flow.svg.replaceAll(mark, '🔥'));
    assert.equal(actual.length, other.length);
    assert.ok(!actual.equals(other));
  }
});

test('oversized vertical chains keep every step in a compact summary in either mode', () => {
  const pictures = new Pictures(wtCell, { columns: 110, rows: 40 });
  for (const count of [30, 40, 100]) {
    const steps = Array.from({ length: count }, (_, i) => `A${i}[节点${i}]`);
    const source = 'flowchart TD\n' + steps.join(' --> ').replace('-->', '-->|继续|');
    const raw = '```mermaid\n' + source + '\n```';
    const plain = render(raw, defaults, () => 110);
    const options = { ...defaults, picture: pictures.picture };
    assert.equal(
      render(raw, options, () => 110),
      plain,
    );
    assert.doesNotMatch(plain, /flowchart|mermaid/);
    assert.match(plain, /节点0 ─ 继续 → 节点1/);
    assert.deepEqual(
      plain.match(/节点\d+/g),
      steps.map((_, i) => '节点' + i),
    );
    assert.equal(plain.match(/→/g).length, count - 1);
    assert.ok(plain.split('\n').length < 20);
    assert.ok(render(raw, { ...options, diagramSource: 'below' }, () => 110).includes(source));
  }
  const ids = Array.from({ length: 40 }, (_, i) => 'A' + i);
  const compact = render('```mermaid\nflowchart TD\n' + ids.join('-->') + '\n```', defaults);
  assert.deepEqual(compact.match(/A\d+/g), ids);
  assert.doesNotMatch(compact, /flowchart|-->/);
  assert.equal(pictures.byId.size, 0);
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
  const tile = decode(frame.match(/\x1bP.*?\x1b\\/)[0]);
  const pad = Math.floor((term.cols - 3 - Math.ceil(tile.width / wtCell.width)) / 2);
  assert.ok(pad > 0 && frame.includes(`\x1b[1;${3 + pad}H\x1bP0;1;q`));
  assert.ok(tile.height <= 6 * 20);
  assert.equal(layer.draw(term), '');
  await write(term, '\x1b[3;1H\x1b[2KApproval?');
  assert.equal(layer.draw(term).match(/\x1bP/g).length, 2);
  const last = rows.at(-1) + '\r\n';
  assert.deepEqual(frameParts(last + 'next', p, 44), [last, 'next']);
  assert.deepEqual(frameParts(last.slice(4) + 'next', p, 44, last.slice(0, 4)), [last.slice(4), 'next']);
  term.dispose();
});

test('OSC 10/11 colors: split replies, both terminators, forced themes, no input leakage', async () => {
  const st = '\x1b]11;rgb:ffff/8080/0000\x1b\\';
  assert.equal(backgroundOf(st), '#ff8000');
  assert.equal(backgroundOf('\x1b]11;rgb:c/c/c\x07'), '#cccccc');
  const result = await probe(
    {},
    wtDA,
    '\x1b[6;20;10t',
    'abc',
    '\x1b]10;rgb:1234/abcd/0000\x07',
    st.slice(0, 10),
    st.slice(10),
  );
  assert.equal(result.background, '#ff8000');
  assert.equal(result.foreground, '#12ab00');
  assert.equal(result.rest, 'abc');
  assert.equal(appearance('auto', '#101725').bg, '#101725');
  assert.equal(appearance('auto', '#f9f9ff').name, 'light');
  assert.equal(appearance('auto', null, { COLORFGBG: '0;15' }).name, 'light');
  assert.equal(appearance('dark', '#ffffff').name, 'dark');
  assert.equal(appearance('light', '#000000').name, 'light');
  assert.throws(() => validate({ theme: 'pink' }));
  for (const scale of [0, 0.5, 1.6, '1', NaN]) assert.throws(() => validate({ scale }));
});

test('theme affects real pixels; small charts stay proportional instead of expanding to fill the terminal', () => {
  const dark = vector(src, appearance('auto', '#0d1014'));
  const light = vector(src, appearance('light'));
  assert.notEqual(dark.svg, light.svg);
  assert.doesNotMatch(dark.svg, /fill="#fee2e2"/);
  assert.match(light.svg, /fill="#fee2e2"/);
  assert.match(dark.svg, /rx="14"/);
  const image = raster(dark, 660, 575);
  assert.ok(image.width >= 280 && image.width <= 380 && image.height <= 400);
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

test('synchronized scrolling survives packet breaks inside control sequences and slot IDs', () => {
  const frame = '\x1b[?2026h\x1b[1;3H~0123abcdef.02~\x1b[?2026l';
  for (let i = 0; i < frame.length; i++) {
    const split = new SyncFrames();
    assert.deepEqual(split.feed(frame.slice(0, i)), []);
    assert.deepEqual(split.feed(frame.slice(i) + frame + 'next'), [frame, frame, 'next']);
    assert.equal(split.flush(), '');
  }
});

test('a synchronized burst paints before scrolling without reopening the update', async () => {
  const term = new xterm.Terminal({ cols: 80, rows: 6, allowProposedApi: true });
  const id = '0123abcdef';
  const p = { byId: new Map([[id, { id, rows: 2 }]]), band: () => 'pixels' };
  const overlay = new Overlay(p);
  const first = `\x1b[?2026h~${id}.00~\r\n~${id}.01~\r\n`;
  const rest = 'next line\r\n'.repeat(term.rows) + 'prompt\x1b[?2026l';
  const frame = first + rest;
  assert.deepEqual(frameParts(frame, p, term.rows), [first, rest]);
  assert.deepEqual(frameParts(frame, p, term.rows, '', true), [frame]);
  const switched = frame.replace('2026h', '2026h\x1b[?1049h');
  assert.deepEqual(frameParts(switched, p, term.rows), [switched]);
  await write(term, first);
  assert.match(overlay.draw(term), /pixels/);
  await write(term, rest);
  assert.equal(overlay.compose(term, rest, false), rest);
  term.dispose();
});

test('one-digit slot updates repaint inside the frame; retiring a picture restores shared characters', async () => {
  const options = { cols: 80, rows: 10, allowProposedApi: true };
  const mirror = new xterm.Terminal(options),
    display = new xterm.Terminal(options);
  const id = 'a123456789';
  const p = {
    byId: new Map([[id, { id, rows: 12 }]]),
    band: (_, cols, first) => `\x1bP0;1;q#${first}~\x1b\\`,
  };
  const overlay = new Overlay(p);
  const frame = (data) => `\x1b[?2026h${data}\x1b[?2026l`;
  await write(mirror, `\x1b[?1049h\x1b[2;3H~${id}.00~`);
  await write(display, '\x1b[?1049h' + overlay.draw(mirror));
  const digit = frame('\x1b[2;16H1\x1b[9;1Hinput');
  await write(mirror, digit);
  const painted = overlay.compose(mirror, digit, false);
  assert.match(painted, /\x1bP0;1;q#1~\x1b\\.*\x1b\[\?2026l$/);
  await write(display, painted);
  assert.equal(display.buffer.active.getLine(1).translateToString(true).trim(), '');
  // 'a' is skipped in the delta because the old ID started with 'a'.
  const next = frame('\x1b[2;3Hp\x1b[2;5Hrticipant\x1b[K\x1b[9;6H');
  await write(mirror, next);
  await write(display, overlay.compose(mirror, next, false));
  assert.equal(display.buffer.active.getLine(1).translateToString(true), '  participant');
  assert.equal(display.buffer.active.getLine(8).translateToString(true), 'input');
  assert.equal(display.buffer.active.cursorX, 5);
  mirror.dispose();
  display.dispose();
});

test('tall login and authentication diagrams stay graphical, including across offline page breaks', () => {
  const screen = { columns: 120, rows: 22 };
  const p = new Pictures(wtCell, screen);
  const rendered = render(sample('scroll'), { ...defaults, picture: p.picture }, () => screen.columns);
  assert.equal(p.byId.size, 3);
  const preview = p.preview(rendered.replace(/^```text\n([\s\S]*?)\n```(?=\r?$)/gm, '$1'));
  assert.doesNotMatch(preview, /~[0-9a-f]{10}\.00~|提交认证请求|提示验证失败/);
  const chunks = [...preview.matchAll(/\x1b7\x1b\[(\d+)A(?:\x1b\[(\d+)C)?(\x1bP[^\x1b]+\x1b\\)\x1b8/g)];
  for (const item of p.byId.values()) {
    const full = decode(p.band(item, screen.columns, 0, item.rows));
    const pad = p.offset(item, screen.columns);
    let first = 0;
    while (first < item.rows) {
      const [, n, shift, band] = chunks.shift();
      assert.equal(shift, pad ? String(pad) : undefined);
      assert.ok(+n <= screen.rows - 2);
      const image = decode(band);
      const offset = first * wtCell.height * full.width * 4;
      assert.equal(image.width, full.width);
      assert.ok(
        Buffer.from(image.data8).equals(
          Buffer.from(full.data8.subarray(offset, offset + image.data8.length)),
        ),
      );
      first += +n;
    }
    assert.equal(first, item.rows);
  }
  assert.equal(chunks.length, 0);
  assert.ok([...p.byId.values()].slice(1).every((item) => item.rows > screen.rows));
});

test('the 17-node decision chart stays readable in 30 rows on a 110×40 screen', () => {
  const code = sample('branches').split('```')[1].slice('mermaid\n'.length).trim();
  const p = new Pictures(wtCell, { columns: 110, rows: 40 });
  assert.ok(p.picture(code, 102));
  const [item] = p.byId.values();
  const { image } = p.cache.get(item.id);
  assert.ok((image.width / item.v.width) * item.v.fontSize >= 14);
  assert.ok(item.rows <= 30);
});

test('decision charts follow screen height and terminal text size, without a larger overflow mode', () => {
  const code = sample('branches').split('```')[1].slice('mermaid\n'.length).trim();
  const screen = { columns: 168, rows: 72 };
  const p = new Pictures(wtCell, screen);
  p.picture(code, 160);
  const item = [...p.byId.values()][0];
  const large = decode(p.band(item, 160, 0, item.rows));
  assert.ok(large.height <= 740 && large.width <= 1000);
  assert.ok((large.width / item.v.width) * item.v.fontSize >= 15);
  screen.rows = 34;
  const small = decode(p.band(item, 160, 0, item.rows));
  assert.ok(small.height <= 500 && small.width < large.width);
  assert.ok((small.width / item.v.width) * item.v.fontSize >= 12);
  screen.rows = 72;
  assert.equal(decode(p.band(item, 160, 0, item.rows)).height, large.height);
  assert.ok(
    p.fit(item.v, 1600).width > new Pictures({ width: 8, height: 16 }, screen).fit(item.v, 1600).width,
  );
  assert.ok(new Pictures(wtCell, screen, { scale: 0.85 }).fit(item.v, 1600).width < large.width);
  assert.ok(new Pictures(wtCell, screen, { scale: 1.15 }).fit(item.v, 1600).width > large.width);
});

test('retry flow preserves back arrows, rounds corners and maps bright class styles by role', () => {
  const theme = appearance('dark');
  const v = vector(sample('branches').split('```')[1].slice(8).trim(), theme);
  const nodes = new Map(
    [...v.svg.matchAll(/<g class="node" data-id="(\w+)"[^>]*>([\s\S]*?)<\/g>/g)].map((m) => [
      m[1],
      m[2],
    ]),
  );
  assert.equal(nodes.size, 17);
  const y = (id) => +nodes.get(id).match(/<text [^>]* y="([\d.]+)"/)[1];
  for (const id of [...nodes.keys()].slice(1)) assert.ok(y('A') < y(id));
  assert.equal(v.svg.match(/class="edge"/g).length, 19);
  for (const id of ['E', 'I']) {
    const edge = v.svg.match(new RegExp(`<path class="edge" data-from="${id}" data-to="C"[^>]*>`))[0];
    const ys = [...edge.matchAll(/,([\d.]+)/g)].map((m) => +m[1]);
    assert.ok(ys[0] > ys.at(-1));
    assert.match(edge, /marker-end="url\(#arrowhead\)"/);
  }
  assert.match(v.svg, /class="edge-label" data-from="I" data-to="C" data-label="否"/);
  assert.match(nodes.get('D'), /<path d="M[^"\n]*Q[^"\n]* Z"/);
  assert.match(nodes.get('B'), /rx="7"/);
  const fills = new Set();
  for (const [id, role] of [
    ['A', 'start'],
    ['B', 'step'],
    ['D', 'decision'],
    ['E', 'error'],
  ]) {
    const [fill, stroke, text] = theme[role];
    fills.add(fill);
    assert.ok(nodes.get(id).includes(`fill="${fill}" stroke="${stroke}"`));
    assert.ok(nodes.get(id).includes(`fill="${text}"`));
  }
  assert.equal(fills.size, 4);
  assert.doesNotMatch(v.svg, /#fef3c7|#fee2e2|#d1fae5/i);
});

test('scroll bottom to center to clipped top and back: every visible pixel, even after EL', async () => {
  const p = new Pictures(wtCell, { columns: 120, rows: 46 }, { theme: 'dark' });
  const markers = p
    .picture(sample('branches').split('```')[1].slice(8).trim(), 112)
    .split('\n')
    .slice(1, -1);
  const item = [...p.byId.values()][0];
  const full = decode(p.band(item, 112, 0, item.rows));
  const mirror = new xterm.Terminal({ cols: 120, rows: 46, allowProposedApi: true });
  await write(mirror, '\x1b[?1049h');
  const overlay = new Overlay(p);
  for (const top of [39, 7, 7, -1, -5, 7, 39]) {
    const first = Math.max(0, -top),
      // Leave the last three rows for the prompt and status.
      count = Math.min(mirror.rows - 3 - top, markers.length) - first;
    const same =
      top === 7 &&
      overlay.occupied.has(7) &&
      overlay.occupied.size === markers.length &&
      overlay.occupied.has(7 + markers.length - 1);
    const changes = same
      ? '\x1b[10;18H\x1b[K'
      : '\x1b[2J' +
        markers
          .slice(first, first + count)
          .map((m, i) => `\x1b[${top + first + i + 1};3H${m}`)
          .join('');
    const frame = `\x1b[?2026h${changes}\x1b[44;3H输入\x1b[?2026l`;
    await write(mirror, frame);
    const painted = overlay.compose(mirror, frame, false);
    const tiles = [...painted.matchAll(/\x1b\[(\d+);(\d+)H(\x1bP[^\x1b]+\x1b\\)/g)];
    assert.ok(tiles.length);
    let offset = first * 20;
    for (const [, row, col, data] of tiles) {
      assert.equal(+col, 3 + p.offset(item, mirror.cols - 3));
      assert.equal((+row - 1 - top) * 20, offset);
      const img = decode(data);
      assert.ok(img.height <= 180);
      const start = offset * full.width * 4;
      assert.ok(
        Buffer.from(full.data8.subarray(start, start + img.data8.length)).equals(Buffer.from(img.data8)),
      );
      offset += img.height;
    }
    assert.equal(offset, Math.min(full.height, first * 20 + Math.floor((count * 20) / 6) * 6));
    assert.ok(painted.endsWith('\x1b[44;7H\x1b[?2026l'));
  }
  mirror.dispose();
});

test('large synchronized updates keep Unicode and DCS bytes intact across bounded console writes', () => {
  const frame = 'x'.repeat(8191) + '💻登录\x1bP0;1;q' + '!300~'.repeat(24000) + '\x1b\\\x1b[?2026l';
  const chunks = [];
  writeFrame({ write: (s) => chunks.push(Buffer.from(s)) }, frame);
  assert.ok(chunks.length > 10 && chunks.every((chunk) => chunk.toString().length <= 8192));
  assert.equal(Buffer.concat(chunks).toString(), frame);
});

test('OpenTUI filled rows stop at sidebar colors or text, and repaint when the sidebar closes', async () => {
  const term = new xterm.Terminal({ cols: 140, rows: 10, allowProposedApi: true });
  const id = 'a123456789';
  const widths = [];
  const overlay = new Overlay({
    byId: new Map([[id, { id, rows: 3 }]]),
    band(_, cols) {
      widths.push(cols);
      return 'pixels';
    },
  });
  const bg = '\x1b[48;2;10;10;10m',
    sidebar = '\x1b[48;2;20;20;20m';
  const row = (n) => `\x1b[${n + 1};1H${bg}     ~${id}.0${n}~`;
  await write(
    term,
    '\x1b[?1049h' +
      row(0) +
      ' '.repeat(78) +
      sidebar +
      '   Context' +
      row(1) +
      ' '.repeat(80) +
      'LSP' +
      row(2) +
      ' inline text',
  );
  const first = overlay.draw(term);
  assert.deepEqual(widths, [92]);
  assert.equal(first.match(/\x1b\[92X/g).length, 2);
  assert.equal(overlay.occupied.size, 2);
  assert.equal(overlay.draw(term), '');
  const frame = '\x1b[?2026h\x1b[1;1H' + bg + ' '.repeat(98) + '\x1b[?2026l';
  await write(term, frame);
  const cleared = overlay.compose(term, frame, false);
  assert.ok(cleared.includes('\x1b[1;6H\x1b[92X'));
  assert.ok(!cleared.includes('\x1b[134X'));
  assert.deepEqual(widths, [92, 94]);
  await write(term, row(1) + ' '.repeat(120));
  assert.ok(overlay.draw(term).includes('\x1b[134X'));
  assert.deepEqual(widths, [92, 94, 134]);
  term.dispose();
});
