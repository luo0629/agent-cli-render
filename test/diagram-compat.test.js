import assert from 'node:assert/strict';
import test from 'node:test';
import { vector } from '../src/art.js';
import { width } from '../src/cells.js';
import { defaults } from '../src/config.js';
import { render } from '../src/stream.js';

const fence = (source) => '```mermaid\n' + source + '\n```';
function terminal(source, columns = 110) {
  const output = render(fence(source), defaults, () => columns);
  assert.match(output, /^```text\n/);
  for (const line of output.split('\n')) assert.ok(width(line) <= columns, line);
  return output;
}

test('flowchart cross and circle connections retain target labels and edge captions', () => {
  const source = 'flowchart LR\nA[甲] --x|失败| B[乙]\nB --o C[丙]';
  const output = terminal(source);
  assert.match(output, /× 失败 → #2  乙/);
  assert.match(output, /○ #3  丙/);
  const { svg } = vector(source);
  assert.match(svg, /data-from="A" data-to="B"[^>]*marker-end="url\(#flow-cross-/);
  assert.match(svg, /data-from="B" data-to="C"[^>]*marker-end="url\(#flow-circle-/);
  for (const label of ['甲', '乙', '丙', '失败']) assert.ok(svg.includes(`>${label}<`));
});

test('quoted brackets and HTML line breaks keep complete flowchart labels', () => {
  for (const label of ['第一行<br>第二行', '"第一行<br/>第二行 [方括号]"']) {
    const source = `flowchart TD\nA[${label}] --> B[正常]`;
    const output = terminal(source);
    const { svg } = vector(source);
    assert.match(output, /第一行[^\n]*\n[^\n]*第二行/);
    assert.match(svg, /<tspan[^>]*>第一行<\/tspan><tspan[^>]*>第二行/);
    assert.match(svg, />正常<\/text>/);
    if (label.includes('方括号')) {
      assert.match(output, /\[方括号\]/);
      assert.match(svg, /\[方括号\]<\/tspan>/);
    }
  }
});

test('state choice, fork and join preserve transitions and render their symbols', () => {
  const source = [
    'stateDiagram-v2',
    '[*] --> split',
    'state split <<fork>>',
    'state route <<choice>>',
    'state gather <<join>>',
    'split --> 任务A',
    'split --> route',
    'route --> 任务B : 是',
    'route --> 任务C : 否',
    '任务A --> gather',
    '任务B --> gather',
    '任务C --> gather',
    'gather --> [*]',
  ].join('\n');
  const output = terminal(source);
  for (const label of ['split (fork)', 'route (choice)', 'gather (join)', '任务A', '任务B', '任务C'])
    assert.ok(output.includes(label), label);
  const { svg } = vector(source);
  assert.match(svg, /class="state-fork" data-id="split"/);
  assert.match(svg, /class="state-choice" data-id="route"/);
  assert.match(svg, /class="state-join" data-id="gather"/);
  assert.equal([...svg.matchAll(/class="edge"/g)].length, 9);
});

test('class notes display and generic references reuse the declared class', () => {
  const source = 'classDiagram\nclass List~T~\nList~String~ <|-- StringList\nnote for List "列表说明"';
  const output = terminal(source);
  assert.match(output, /List<T>/);
  assert.match(output, /Note for List: 列表说明/);
  assert.doesNotMatch(output, /List~String~/);
  const { svg } = vector(source);
  assert.equal([...svg.matchAll(/class="class-node"/g)].length, 2);
  assert.match(svg, /data-from="List" data-to="StringList"/);
  assert.match(svg, /List&lt;T&gt;/);
  assert.match(svg, /class="class-note".*Note for List: 列表说明/);
});

test('sequence autonumber counts messages without counting notes', () => {
  const source = 'sequenceDiagram\nautonumber\nA->>B: 第一条\nNote over A: 提示\nB-->>A: 第二条';
  const output = terminal(source);
  assert.match(output, /1\. 第一条/);
  assert.match(output, /2\. 第二条/);
  assert.doesNotMatch(output, /\d\. 提示/);
  const { svg } = vector(source);
  assert.match(svg, />1\. 第一条<\/text>/);
  assert.match(svg, />2\. 第二条<\/text>/);
  assert.doesNotMatch(svg, /\d\. 提示/);
});

test('flowchart emoji and compound graphemes are preserved in compact text', () => {
  const output = terminal('flowchart TD\nA[🚀 启动] --> B[✅ 成功]\nA --> C[👩‍💻 开发]', 44);
  for (const label of ['🚀 启动', '✅ 成功', '👩‍💻 开发']) assert.ok(output.includes(label), label);
});

test('source mode preserves original Mermaid and graphics still block raw markup', () => {
  const source = 'flowchart TD\nA[第一行<br/>第二行] --x B["包含 [方括号]"]';
  const output = render(fence(source), { ...defaults, diagramSource: 'below' }, () => 110);
  assert.ok(output.endsWith(fence(source).replace('```mermaid', '```text')));
  assert.equal(vector('flowchart TD\nA[<script>unsafe</script>] --> B'), undefined);
});
