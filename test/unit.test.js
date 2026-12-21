import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';

import { defaults, validate, available, loadConfig } from '../src/config.js';
import { wrap, width } from '../src/cells.js';
import { cells } from '../src/markdown.js';
import { MarkdownStream, render } from '../src/stream.js';
import { createFilter } from '../src/protocol.js';
import { manageProfile } from '../src/profile.js';
import { interactive } from '../src/bridge.js';
const sample = readFileSync(new URL('../examples/demo.md', import.meta.url), 'utf8');
const graph = sample.match(/```mermaid[\s\S]*?```/)[0];
const table = sample.match(/\| 模块[\s\S]*?记录 \|/)[0];
const fmt = (s, opts = {}, cols = 88) => render(s, { ...defaults, ...opts }, () => cols);
const md = (s) => '```mermaid\n' + s + '\n```';
const narrow = (text, w) => {
  for (const line of text.split('\n')) assert.ok(width(line) <= w, `${width(line)}/${w} ${line}`);
};
const streaming = (s, size, opts = {}) => {
  const p = new MarkdownStream({ ...defaults, ...opts }, () => 88);
  let str = '';
  for (let i = 0; i < s.length; i += size) str += p.feed(s.slice(i, i + size));
  return str + p.feed('', true);
};
test('original ten Chinese nodes, compact direct arrow layout', () => {
  const value = fmt(graph);
  assert.equal(value.match(/↓/g).length, 9);
  assert.doesNotMatch(value, /flowchart|mermaid/);
  for (const [, label] of graph.matchAll(/\[([^\]]+)\]/g)) assert.ok(value.includes(label));
  narrow(value, 24);
});
test('short graph stays native; explicit compact override and orientation retry', () => {
  const s = md('flowchart LR\nA --> B');
  assert.equal(fmt(s), s);
  assert.match(fmt(s, { mermaid: 'compact' }), /↓/);
  assert.match(fmt(graph, { mermaid: 'native' }), /flowchart TD/);
  assert.match(fmt(graph.replace(' LR', ' RL'), { mermaid: 'native' }), /flowchart BT/);
});
test('wrap by cells, not bytes or code units', () => {
  const s = '中文👨‍👩‍👧‍👦e\u0301';
  assert.equal(width(s), 7);
  assert.deepEqual(wrap(s, 4), ['中文', '👨‍👩‍👧‍👦e\u0301']);
  const long = md('graph TD\nA[第一段中文超长课程标题还包含很多文字] --> B[完成]');
  const value = fmt(long, { nodeWidth: 8 });
  narrow(value, 13);
  assert.ok(value.includes('课程'));
  assert.match(fmt(long, { mermaid: 'native', nodeWidth: 8 }), /<br\/>/);
});
test('complex graphs retain forks, subgraph, decisions and back edge', () => {
  const out = fmt(sample);
  for (const name of ['▸ 后台任务', '◇ 审核通过?', '是 →', '否 →', '▶ #1', '发布课件', '90.0%'])
    assert.ok(out.includes(name), name);
});
test('Gantt text aligns proportional bars and keeps directives out of fallback lists', () => {
  const source = `gantt
title 发布
dateFormat YYYY-MM-DD
axisFormat %m-%d
excludes weekends, Monday 2026-12-29
weekday monday
todayMarker off
section 设计
审核 :a, 2026-12-24, 2d
准备 :b, 2026-12-24, 1d
发布 :milestone, after a b, 0d`;
  const directives = /dateFormat|axisFormat|excludes|todayMarker|weekday/i;
  const output = fmt(md(source));
  assert.doesNotMatch(output, directives);
  assert.match(output, /12-24 +12-30/);
  assert.match(output, /├─ 审核  12-24\.\.12-26\n +█{12}·{24}/);
  assert.match(output, /├─ 准备  12-24\.\.12-25\n +█{6}·{30}/);
  assert.match(output, /├─ 发布  12-30\n +·{35}◆/);
  const fallback = fmt(md(source.replace('YYYY-MM-DD', 'HH:mm')));
  assert.doesNotMatch(fallback, directives);
  assert.match(fallback, /▸ 设计[\s\S]*├─ 审核[\s\S]*after a b/);
  for (const cols of [24, 32, 50]) {
    const text = fmt(md(source.replace('审核', '长任务名称'.repeat(10))), {}, cols);
    assert.match(text, /█.*\n[\s\S]*◆/);
    narrow(text, cols);
  }
});

test('Gantt keeps explicit dates and counts working hours across weekends', () => {
  const source = `gantt
excludes weekends
axisFormat %m-%d %H:%M
A :a, 2026-12-25, 12h
B :after a, 24h
C :2026-12-26, 2026-12-27
D :2026-12-29
E :milestone, 2026-12-26, 0d`;
  const output = fmt(md(source));
  assert.match(output, /B  12-25 12:00\.\.12-28 12:00/);
  assert.match(output, /C  12-26 00:00\.\.12-27 00:00/);
  assert.match(output, /D  12-28 00:00\.\.12-29 00:00/);
  assert.match(output, /E  12-26 00:00\n +·+◆/);
});

test('Gantt text handles implicit starts, partial days, weeks and formatted dates', () => {
  const source = `gantt
dateFormat YYYY-MM-DD
todayMarker off
A :2026-01-01, 12h
B :b, 12h
C :2w
D :milestone, after b, 0d`;
  const output = fmt(md(source));
  assert.doesNotMatch(output, /dateFormat|todayMarker/);
  assert.match(output, /01-01 00:00\.\.01-01 12:00/);
  assert.match(output, /01-01 12:00\.\.01-02 00:00/);
  assert.match(output, /2026-01-02\.\.2026-01-16/);
  assert.match(output, /█[\s\S]*◆/);
  const formatted = fmt(md(source + '\naxisFormat %b %d %y %H:%M %%'));
  assert.match(formatted, /Jan 01 26 12:00 %/);
});

test('additional Mermaid families', () => {
  const cases = [
    ['mindmap\n root((教学))\n   课程\n   学生', '└─学生'],
    ['gantt\n title 发布\n section 准备\n  审核 :a, 2026-12-15, 3d', '├─ 审核'],
    ['classDiagram\nUser --> Comment', 'User'],
    ['erDiagram\nA ||--o{ B : has', 'has'],
    ['stateDiagram-v2\n[*] --> Idle\nIdle --> Done', 'Idle'],
    ['xychart-beta\n bar [1,2,3]', '█'],
  ];
  for (const [src, label] of cases) {
    const out = fmt(md(src));
    assert.ok(out.startsWith('```text') && out.includes(label), out);
  }
});
test('xycharts omit only the axis title that the character renderer skips', () => {
  const chart = `xychart-beta
title "月度销量"
x-axis [1月, 2月, 3月, 4月, 5月, 6月]
y-axis "销量 (万件)" 0 --> 120
bar [45, 62, 58, 81, 95, 110]
line [45, 62, 58, 81, 95, 110]`;
  for (const source of [
    chart,
    chart.replace('销量 (万件)', '销量（万件）'),
    chart.replace('销量 (万件)', '销售额 (€) 📈'),
    `xychart-beta
title "月度销量"
x-axis "月份" [1月, 2月, 3月]
y-axis "单位" 0 --> 10
bar [2, 5, 8]`,
  ]) {
    const out = fmt(md(source), {}, 76);
    assert.match(out, /^```text/);
    assert.doesNotMatch(out, /```mermaid/);
    for (const label of ['月度销量', '1月', '2月', '3月', '█']) assert.ok(out.includes(label), out);
    if (source.includes('月份')) assert.match(out, /月份/);
    narrow(out, 76);
  }
  const horizontal = chart
    .replace('xychart-beta', 'xychart horizontal')
    .replace('销量 (万件)', '销售额 (€)')
    .replace('x-axis ', 'x-axis "月份" ');
  const out = fmt(md(horizontal), {}, 76);
  assert.match(out, /^```text/);
  assert.match(out, /销售额 \(€\)/);
  assert.match(out, /6月/);
  narrow(out, 76);

  // Clipping a visible title or category must still preserve the original source.
  for (const label of ['月度销量', '1月']) {
    const input = md(chart.replace(label, '长'.repeat(70) + '末'));
    assert.equal(fmt(input), input);
  }
});
test('unknown syntax, quoted examples and open fences preserved exactly', () => {
  for (const src of [
    md('unknown-diagram\nA,B,1'),
    graph.slice(0, -1),
    '````markdown\n' + sample + '\n````',
    '```js\n' + table + '\n```',
    '~~~text\n> [!TIP]\n~~~',
    md('flowchart LR\nA[' + 'a'.repeat(17000) + ']-->B'),
  ])
    assert.equal(streaming(src, 13), src);
});
test('streaming matches final reply for varying chunk sizes including CRLF and EOF', () => {
  for (const s of [
    graph,
    graph.replace(/```/g, '~~~').replaceAll('\n', '\r\n'),
    sample,
    'A\n\n' + table + '\n\n> [!TIP]\n> 多语言🌏',
  ]) {
    const expected = fmt(s);
    for (const size of [1, 2, 5, 7, 11, 53, 88, 130, 205, 512])
      assert.equal(streaming(s, size), expected, `split ${size}`);
  }
});
test('grid aligns CJK + Latin + emoji, wraps at requested width', () => {
  for (const cols of [52, 70, 90]) {
    const grid = fmt(table.replace('FastAPI', 'A👩‍💻B'), { tables: 'grid' }, cols)
      .split('\n')
      .slice(1, -1);
    assert.ok(grid[0].includes('┬'));
    assert.equal(new Set(grid.map((s) => width(s))).size, 1);
    narrow(grid.join('\n'), cols - 8);
  }
});
test('separators, escaped pipes, inline literals and non-table text', () => {
  assert.deepEqual(cells('| a \\| b | `a|b` |'), ['a | b', '`a|b`']);
  const simple = '字段 | 说明\n:--- | ---:\n接口 | `A|B`';
  const grid = fmt(simple);
  assert.match(grid, /┬/);
  assert.ok(grid.includes('A|B'));
  assert.ok(!grid.includes('`A|B`'));
  assert.equal(fmt('x | y\nabc|def'), 'x | y\nabc|def');
  assert.equal(fmt('a|b\n---|---\n1|2'), 'a|b\n---|---\n1|2');
});
test('formatted cells use their visible width in grids, stacked rows and streamed replies', () => {
  const input = [
    '| **模块** | _改动内容_ |',
    '| :--- | ---: |',
    '| `student-frontend` | **无需结构变更** |',
    '| `student-service` | [**复核接口**](https://example.org/api(v2)) |',
    '| Student BFF | *身份检查*、~~旧版~~、__恢复__ |',
  ].join('\n');
  const plain = [
    '| 模块 | 改动内容 |',
    '| :--- | ---: |',
    '| student-frontend | 无需结构变更 |',
    '| student-service | 复核接口 |',
    '| Student BFF | 身份检查、旧版、恢复 |',
  ].join('\n');
  for (const tables of ['auto', 'grid', 'stack']) {
    for (const cols of [35, 88])
      assert.equal(fmt(input, { tables }, cols), fmt(plain, { tables }, cols));
    for (const size of [1, 7, 46])
      assert.equal(streaming(input, size, { tables }), fmt(plain, { tables }));
  }
  assert.equal(fmt(input, { tables: 'off' }), input);
  const fenced = '```md\n' + input + '\n```';
  assert.equal(fmt(fenced), fenced);
});

test('auto keeps compact plain ASCII tables native but renders styled cells', () => {
  const plain = '| Module | Change |\n| --- | --- |\n| app | OK |';
  const styled = plain.replace('app | OK', '`app` | **OK**');
  assert.equal(fmt(plain), plain);
  const compact = 'a|b|c|d\n---|---|---|---\n1|2|3|4';
  assert.equal(fmt(compact, {}, 36), compact);
  assert.equal(fmt(styled), fmt(plain, { tables: 'grid' }));
  assert.equal(fmt(styled, { tables: 'off' }), styled);
});

test('table labels preserve code contents, escapes, identifiers and unmatched markup', () => {
  const row = (cell) => fmt('| 字段 | 示例 |\n| --- | --- |\n| 结果 | ' + cell + ' |');
  for (const [markup, literal] of [
    ['`**A|B**`', '**A|B**'],
    ['``a`b|c``', 'a`b|c'],
    ['[`a|b`](./guide.md)', 'a|b'],
    ['`[text](path)`', '[text](path)'],
    ['\\*literal\\*', '*literal*'],
    ['***重要***', '重要'],
    ['foo_bar_baz + a*b*c', 'foo_bar_baz + a*b*c'],
    ['2 * 3 * 4', '2 * 3 * 4'],
    ['**未闭合 [说明](url', '**未闭合 [说明](url'],
  ]) {
    const fields = row(markup)
      .split('\n')
      .find((line) => line.includes('结果'))
      .split('│');
    assert.equal(fields.length, 4);
    assert.equal(fields[2].trim(), literal);
  }
});

test('very narrow terminal stacks without dropping data', () => {
  const out = fmt(table, {}, 39);
  assert.ok(out.includes('模块 : 课件中心'));
  assert.ok(out.includes('PostgreSQL'));
  narrow(out, 31);
});
test('five alert styles and a normal quote', () => {
  for (const type of ['IMPORTANT', 'NOTE', 'TIP', 'WARNING', 'CAUTION']) {
    const out = fmt(`> [!${type}]\n> 第一句\n> 第二句\n\n后文`);
    assert.ok(
      out.includes('· ' + type) &&
        out.includes('第一句') &&
        out.includes('第二句') &&
        out.endsWith('后文'),
    );
  }
  assert.equal(fmt('> Hello'), '> Hello');
});
test('independent toggles, width and config validation', () => {
  assert.equal(fmt(sample, { enabled: false }), sample);
  assert.equal(fmt(sample, { tables: 'off', alerts: false, mermaid: 'off' }), sample);
  assert.equal(available(defaults, 88), 80);
  assert.throws(() => validate({ x: 1 }));
  assert.throws(() => validate({ nodeWidth: 0 }));
  assert.throws(() => validate({ tables: 'oops' }));
  assert.equal(loadConfig('non-existent-config.json').margin, 8);
});
test('interleaved threads, same item id, flush final fence at EOF', () => {
  const f = createFilter(defaults, () => 88),
    messages = [];
  const send = (method, p) =>
    f(JSON.stringify({ method, params: { turnId: 'u', ...p } }), (v) => messages.push(JSON.parse(v)));
  for (let i = 0; i < graph.length; i += 5) {
    for (const [threadId, src] of [
      ['A', graph],
      ['B', 'ordinary'],
    ])
      send('item/agentMessage/delta', { threadId, itemId: 'a', delta: src.slice(i, i + 5) });
  }
  for (const [threadId, text] of [
    ['A', graph],
    ['B', 'ordinary'],
  ])
    send('item/completed', { threadId, item: { type: 'agentMessage', id: 'a', text } });
  for (const [id, text] of [
    ['A', fmt(graph)],
    ['B', 'ordinary'],
  ]) {
    const group = messages.filter((m) => m.params.threadId === id);
    assert.equal(group.map((m) => m.params.delta).join(''), text);
    assert.equal(group.at(-1).params.item.text, text);
  }
});
test('approval, tool and user messages stay byte-identical', () => {
  const f = createFilter();
  for (const event of [
    { id: 7, method: 'item/commandExecution/requestApproval', params: { command: graph } },
    { method: 'item/completed', params: { item: { type: 'userMessage', text: graph } } },
    { method: 'item/commandExecution/outputDelta', params: { delta: graph } },
    {
      method: 'item/fileChange/requestApproval',
      params: { item: { type: 'agentMessage', text: sample } },
    },
  ]) {
    const s = JSON.stringify(event);
    let out;
    f(s, (x) => (out = x));
    assert.equal(out, s);
  }
});
test('paginated and nested history', () => {
  const f = createFilter(defaults, () => 88);
  const item = { type: 'agentMessage', text: graph };
  const row = { items: [item, { type: 'userMessage', text: graph }] };
  const result = { thread: { turns: [row] }, data: [row, { item }] };
  let out;
  f(JSON.stringify({ id: 2, result }), (s) => (out = JSON.parse(s).result));
  assert.equal(out.thread.turns[0].items[0].text, fmt(graph));
  assert.equal(out.data[0].items[1].text, graph);
  assert.equal(out.data[1].item.text, fmt(graph));
});
test('PowerShell markers idempotent, BOM, UTF16, line endings and unrelated edits preserved', () => {
  const scratch = join(process.cwd(), 'work');
  mkdirSync(scratch, { recursive: true });
  const dir = mkdtempSync(join(scratch, 'profile-'));
  let i = 0;
  for (const [src, encoding] of [
    ['', 'utf8'],
    ['# 保留', 'utf8'],
    ['\ufeff# first\r\n', 'utf16le'],
    ['\ufeff# line\n', 'utf8'],
  ]) {
    const p = join(dir, `file${i++}.ps1`);
    const original = Buffer.from(src, encoding);
    writeFileSync(p, original);
    assert.equal(manageProfile('enable', p), 'enabled');
    const enabled = readFileSync(p, encoding);
    assert.equal(manageProfile('enable', p), 'already enabled');
    assert.equal(manageProfile('disable', p), 'disabled');
    assert.deepEqual(readFileSync(p), original);
    writeFileSync(p, enabled.replace('node.exe', 'changed.exe'), encoding);
    assert.throws(() => manageProfile('disable', p));
  }
});
test('keep non-UI requests out of interactive rendering', () => {
  for (const args of [
    ['exec', 'help'],
    ['--version'],
    ['--remote', 'ws://localhost:1234', 'exec'],
    ['-s', 'read-only', 'exec'],
    ['login'],
  ])
    assert.equal(interactive(args), false);
  for (const args of [[], ['hello'], ['resume', '--last'], ['--no-alt-screen', 'resume', '123']])
    assert.ok(interactive(args));
});

test('ordinary prose streams before the line ends, following structures stay aligned', () => {
  const p = new MarkdownStream();
  const lead = '这里是第一段较长的普通文字，不需要等待整轮回答结束。';
  assert.equal(p.feed(lead), lead);
  assert.equal(p.feed('继续'), '继续');
  assert.equal(p.feed('\n\n' + graph, true), '\n\n' + fmt(graph));
});
test('incomplete diagram flushes on interrupted turn and no extra data is injected', () => {
  const f = createFilter();
  const text = graph.slice(0, -5);
  const log = [];
  for (const m of [
    {
      method: 'item/agentMessage/delta',
      params: { threadId: 't', turnId: 'u', itemId: 'i', delta: text },
    },
    { method: 'turn/completed', params: { threadId: 't', turn: { id: 'u', status: 'interrupted' } } },
  ])
    f(JSON.stringify(m), (s) => log.push(JSON.parse(s)));
  assert.equal(log.length, 2);
  assert.equal(log[0].params.delta, text);
  assert.equal(log[1].params.turn.status, 'interrupted');
});
test('profile disable preserves edits after the managed section', () => {
  const dir = mkdtempSync(join(process.cwd(), 'work', 'profile-'));
  const p = join(dir, 'profile.ps1');
  writeFileSync(p, '# user settings\n');
  manageProfile('enable', p);
  writeFileSync(p, readFileSync(p, 'utf8') + '# another program\n');
  manageProfile('disable', p);
  assert.equal(readFileSync(p, 'utf8'), '# user settings\n# another program\n');
});
