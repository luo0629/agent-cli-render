import assert from 'node:assert/strict';
import test from 'node:test';
import { width } from '../src/cells.js';
import { diagram } from '../src/diagrams.js';
import { structuredDiagram } from '../src/structured-diagrams.js';

const examples = [
  [
    `journey
 title 用户购物旅程
 section 浏览
  打开首页: 5: 用户
  查看商品: 4: 用户
 section 购买
  完成支付: 5: 用户, 系统`,
    ['用户购物旅程', '浏览', '打开首页  [5/5]', '完成支付  [5/5]  ·  用户, 系统'],
  ],
  [
    `timeline
 title 公司发展史
 2020 : 成立
 section 产品
 2022 : 产品上线 : 用户破百万
      : 开放海外市场`,
    ['公司发展史', '● 2020', '● 2022', '• 产品上线', '• 用户破百万', '• 开放海外市场'],
  ],
  [
    `---
title: "开发历史"
config:
  gitGraph:
    mainBranchName: trunk
---
gitGraph TB:
 commit id: "init"
 branch develop order: 2
 checkout develop
 commit id: "feature" type: HIGHLIGHT
 switch trunk
 merge develop id: "combined" tag: "v1.0"
 cherry-pick id: "feature"`,
    [
      '开发历史',
      'trunk  ●  init',
      'trunk ──↳ develop',
      'develop  ●  feature  ·  highlight',
      'develop ──→ trunk (merge)  ·  combined  ·  v1.0',
      'trunk  ◈  feature (cherry-pick)',
    ],
  ],
  [
    `quadrantChart
  title 渠道效果
  x-axis 低覆盖 --> 高覆盖
  y-axis 低参与 --> 高参与
  quadrant-1 推广
  quadrant-3 改进
  渠道 A:::active: [0.7, 0.8] radius: 12
  渠道 B: [0.2, 0.1]
  classDef active color: #109060`,
    [
      '渠道效果',
      'X  低覆盖 → 高覆盖',
      'Y  低参与 → 高参与',
      'Q1  推广',
      '渠道 A  (0.7, 0.8)',
      'Q3  改进',
      '渠道 B  (0.2, 0.1)',
    ],
  ],
  [
    `sankey-beta
  %% source,target,value
  电网,"家庭, ""峰值""",113.726
  电网,工业,27.14`,
    ['电网', '→ 家庭, "峰值"  ·  113.726', '→ 工业  ·  27.14'],
  ],
  [
    `block-beta
  columns 3
  db(("数据库")):2
  block:api
    start["读取 [记录]"] finish["成功"]
    start-- "完成" -->finish
  end
  db --> api
  style finish fill:#123456`,
    ['Columns: 3', '数据库  ×2', '▣ api', '读取 [记录] → 成功  ·  完成', '数据库 → api'],
  ],
  [
    `kanban
  待办
    [创建文档]
    t1[检查文件]@{ ticket: DOC-7, priority: 'High' }
  done[完成]
    发布`,
    ['待办', '  • 创建文档', '  • 检查文件', "    ticket: DOC-7, priority: 'High'", '完成\n  • 发布'],
  ],
  [
    `architecture-beta
  group api(cloud)[应用]
  group internal(disk)[内部] in api
  service db(database)[数据库] in internal
  service server(server)[网关] in api
  junction junctionCenter
  db:L -- R:server
  server:B --> T:junctionCenter
  align row db server`,
    [
      '▣ 应用  ·  cloud',
      '  ▣ 内部  ·  disk',
      '    • 数据库  ·  database',
      '数据库 ─ 网关',
      '网关 → junctionCenter',
    ],
  ],
  [
    `radar-beta
  title 团队能力
  axis a["沟通"], b["代码"], c["交付"]
  curve aa["小组 A"]{ 60, 90, 85 }, bb["小组 B"]{ b: 55, a: 80, c: 100 }
  max 100
  min 0`,
    [
      '团队能力',
      'max 100  ·  min 0',
      '小组 A\n  • 沟通  ·  60\n  • 代码  ·  90',
      '小组 B\n  • 沟通  ·  80\n  • 代码  ·  55',
    ],
  ],
];

for (const [source, expected] of examples) {
  const name = source.split(/\r?\n/).find((line) => /^(?:\w+)(?:-|$)/.test(line)) || 'Git graph';
  test(`${name} renders useful, bounded text in compact and graphics-auto modes`, () => {
    const original = '\x60\x60\x60mermaid\n' + source + '\n\x60\x60\x60';
    for (const cfg of [{ mermaid: 'compact' }, { mermaid: 'auto', picture: () => null }]) {
      const rendered = diagram(source, 70, cfg, original);
      assert.match(rendered, /^`{3}text\n/);
      for (const fragment of expected) assert.ok(rendered.includes(fragment), rendered);
      const narrow = diagram(source, 16, cfg, original);
      assert.match(narrow, /^`{3}text\n/);
      for (const row of narrow.split('\n')) assert.ok(width(row) <= 16, row);
    }
  });
}

test('unsupported syntax or inconsistent values leave the original Mermaid accessible', () => {
  const invalid = [
    'flowchart\nA --> B',
    'journey\nTask: seven: Me',
    'timeline\n: no period',
    'gitGraph\ncommit\ncheckout missing',
    'quadrantChart\nP: [1.5, 0.1]',
    'sankey-beta\nA,B,-1',
    'block-beta\nblock:one\nB',
    'kanban\ncolumn[Unclosed',
    'architecture-beta\nservice a[Database] in missing',
    'radar-beta\naxis a, b\ncurve first{1}',
  ];
  for (const source of invalid) {
    assert.equal(structuredDiagram(source.split('\n'), 60), null, source);
    assert.equal(diagram(source, 60, { mermaid: 'compact' }, source), source);
  }
});
