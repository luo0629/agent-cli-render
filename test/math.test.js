import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { defaults } from '../src/config.js';
import { MarkdownStream, render } from '../src/stream.js';
import { Pictures, wtCell } from '../src/graphics.js';
import { compactRows } from '../src/terminal.js';
import { formula } from '../src/formula.js';

const screen = { columns: 100, rows: 32 };
function check(input, expected, cfg = defaults) {
  assert.equal(render(input, cfg), expected);
  for (const n of [1, 2, 5, 19, 128]) {
    const stream = new MarkdownStream(cfg);
    let output = '';
    for (let i = 0; i < input.length; i += n) output += stream.feed(input.slice(i, i + n));
    assert.equal(output + stream.feed('', true), expected, `split ${n}: ${input}`);
  }
}

test('simple math flows as native text in prose and display blocks without reserving image rows', () => {
  const p = new Pictures(wtCell, screen);
  const cfg = { ...defaults, picture: p.picture };
  const input =
    '能量 $E=mc^2$，其中 \\(x_1+\\pi\\)。\r\n\r\n$$a^2+b^2=c^2$$\n```math\nx \\to \\infty\n```';
  check(input, '能量 E = mc²，其中 x₁ + π。\r\n\r\na² + b² = c²\nx → ∞', cfg);
  check('Also $\\frac{1}{2}$ and $5 + 3$ here.', 'Also 1 / 2 and 5 + 3 here.', cfg);
  check(input, input, { ...cfg, math: false });
  assert.equal(p.byId.size, 0);
});

test('literal text in math keeps words and CJK readable across stream boundaries', () => {
  check('$$x < 1 \\text{ when } y > 0$$', 'x < 1 when y > 0');
  check('$$x < 1 \\text{时} y > 0$$', 'x < 1 时 y > 0');
  check('If $a^2\\text{ is less than }b_1$.', 'If a² is less than b₁.');
  check('\\[\\text{当} x < 1 \\text{时，} y > 0\\]', '当 x < 1 时， y > 0');
  check('$$x < 1 \\quad y > 0$$', 'x < 1 y > 0');
});

test('math with literal text uses glyph paths when possible and readable rows otherwise', () => {
  for (const protocol of ['kitty', 'sixel']) {
    const p = new Pictures(wtCell, screen, { protocol });
    const cfg = { ...defaults, picture: p.picture };
    check('$$x < 1 \\text{时} y > 0$$', 'x < 1 时 y > 0', cfg);
    const src = String.raw`\frac{1}{2}\text{ when }x > 0`;
    const input = '$$' + src + '$$';
    const output = render(input, cfg);
    assert.match(output, /~\w+\.00~/);
    check(input, output, cfg);
    const item = p.bySource.get('math\0' + src);
    assert.match(item.v.svg, /<path /);
    assert.doesNotMatch(item.v.svg, /<text|<image/);
    const chinese = input.replace(' when ', '当');
    const fallback = render(chinese, defaults);
    assert.match(fallback, /─+ 当 x > 0/);
    check(chinese, fallback, cfg);
    assert.equal(p.byId.size, 1);
  }
});

test('streaming keeps code, escapes, currencies, and incomplete or unsupported math intact', () => {
  for (const input of [
    'Total: $5 and $10, or US$3.50. $100$; $PATH and $HOME',
    'Use `$x^2$` and `` ` \\(x^2\\) ` `` as code',
    '```md\n$x^2$ and \\(y^2\\)\n```\n',
    '~~~js\nconst x = "$x^2$"\n~~~',
    'escaped \\$x^2\\$ or \\\\(x^2\\\\)',
    'ordinary long paragraph followed by \\(x^2',
    'text $x^2\nnext line$',
    'test $\\unknown{x}$ and \\(\\input{file}\\)',
    'large $' + 'a'.repeat(520) + '$ end',
  ])
    check(input, input);
  check('Price $5 and $x^2$, `$x^2$` and \\(y^2\\).', 'Price $5 and x², `$x^2$` and y².');
  const stream = new MarkdownStream();
  const lead = 'This long paragraph costs $5 per user: ';
  assert.equal(stream.feed(lead + '$x^'), lead);
  assert.equal(stream.pendingSource(), '$x^');
  assert.equal(stream.feed('2$ '), 'x² ');
  assert.equal(stream.feed('unfinished \\('), 'unfinished ');
  assert.equal(stream.feed('', true), '\\(');
});

test('linear math separates paired bounds without changing ordinary scripts', () => {
  check(
    String.raw`$\sum^n_{k=1} k^2$ and $\prod_{i=0}^{n-1} x_i$`,
    '∑(k = 1…n) k² and ∏(i = 0…n - 1) xᵢ',
  );
  check(String.raw`$\sum_k x_k + \sum^n x_1 + \sum x^2$`, '∑ₖ xₖ + ∑ⁿ x₁ + ∑ x²');
  assert.equal(formula(String.raw`\sum_i_k^n x`), undefined);
});

test('display text keeps adjacent fractions separate and respects the available cells', () => {
  const cfg = { ...defaults, plainBlocks: true, graphics: 'off' };
  check(String.raw`$$\frac{a}{b}\frac{c}{d}$$`, ' a   c\n─── ───\n b   d', cfg);
  check(String.raw`$$\frac{a}{b}^2$$`, '(a / b)²', cfg);
  check(String.raw`$$\prod^n_{i=1} x_i$$`, ' n\n ∏  xᵢ\ni=1', cfg);
  const expr = String.raw`\sum_{k=1}^n k^2`;
  check(`$$${expr}$$`, '∑(k = 1…n) k²', { ...cfg, mathRows: 1 });
  assert.equal(formula(expr, 5).rows, undefined);
  assert.deepEqual(formula(expr, 6).rows, [' n', ' ∑  k²', 'k=1']);
});

const displays = [
  [
    String.raw`x=\frac{-b\pm\sqrt{b^2-4ac}}{2a}`,
    'x = (-b ± √(b² - 4ac)) / (2a)',
    ['     -b ± √(b² - 4ac)', 'x = ──────────────────', '            2a'],
  ],
  [String.raw`\begin{pmatrix}1&2\\3&4\end{pmatrix}`, '[[1, 2], [3, 4]]'],
  [String.raw`\begin{aligned}a&=b+c\\d&=e\end{aligned}`, 'a = b + c; d = e', ['a = b + c', 'd = e']],
  [
    String.raw`\int_0^\infty e^{-x^2}\,dx=\frac{\sqrt{\pi}}{2}`,
    '∫(0…∞) exp(-x²) dx = √π / 2',
    ['∞                √π', '∫ exp(-x²) dx = ────', '0                2'],
  ],
];
test('display equations use offline glyph paths on transparent backgrounds, independent of Mermaid', () => {
  for (const protocol of ['kitty', 'sixel']) {
    const p = new Pictures(wtCell, screen, { protocol, foreground: '#abcdef', background: '#071523' });
    const cfg = { ...defaults, mermaid: 'off', picture: p.picture };
    for (const [src, text, rows] of displays) {
      const input = `\\[${src}\\]`;
      const fallback = rows ? ['```text', ...rows, '```'].join('\n') : text;
      check(input, fallback, { ...cfg, graphics: 'off' });
      check(input, fallback, {
        ...cfg,
        picture() {
          throw Error('unavailable');
        },
      });
      const output = render(input, cfg);
      assert.match(output, /~\w+\.00~/);
      check(input, output, cfg);
      const item = p.bySource.get('math\0' + src);
      assert.match(item.v.svg, /<path /);
      assert.doesNotMatch(item.v.svg, /<text|<image|<use|currentColor/);
      assert.deepEqual(compactRows(item, 80), item.rows >= 3 && rows ? rows : [text]);
      assert.deepEqual(compactRows({ ...item, rows: 1 }, 80), [text]);
      const { pixels } = p.cache.get(item.id).image;
      assert.equal(pixels[3], 0);
      const alpha = pixels.filter((_, i) => i % 4 === 3);
      assert.ok(alpha.some((a) => a === 255));
      assert.equal(
        alpha.some((a) => a > 0 && a < 255),
        protocol === 'kitty',
      );
      const ix = pixels.findIndex((v, i) => i % 4 === 0 && v === 171);
      assert.notEqual(ix, -1);
      assert.deepEqual([...pixels.slice(ix, ix + 3)], [171, 205, 239]);
      assert.ok(p.band(item, 80, 0, item.rows).length > 100);
    }
    assert.equal(p.byId.size, displays.length);
  }
});

const gaussian = readFileSync(new URL('./fixtures/gaussian.md', import.meta.url), 'utf8').trim();
const retina = readFileSync(new URL('./fixtures/retina.md', import.meta.url), 'utf8').trim();
test('all five display equations render in both protocols, including constraints and determinants', () => {
  for (const protocol of ['kitty', 'sixel']) {
    const p = new Pictures({ width: 8, height: 16 }, screen, { protocol });
    const cfg = { ...defaults, picture: p.picture };
    const output = render(retina, cfg);
    check(retina, output, cfg);
    assert.equal(p.byId.size, 5);
    assert.doesNotMatch(output, /\\|∑|∫|det\(/);
    const [first, , , fourth] = p.byId.values();
    assert.match(first.v.text, /a > 0/);
    assert.equal(fourth.v.svg.match(/data-mml-node="mtr"/g)?.length, 3);
    for (const item of p.byId.values()) {
      assert.doesNotMatch(item.v.svg, /merror|<text/);
      const data = p.band(item, 80, 0, item.rows);
      assert.ok(data.length > 100);
      if (protocol === 'sixel') assert.ok(data.startsWith('\x1bP'));
    }
  }
  const plain = render(retina, { ...defaults, plainBlocks: true, graphics: 'off' });
  assert.match(plain, /a > 0/);
  assert.match(plain, /det\(A\) = │ a₂₁  a₂₂  a₂₃ │/);
  assert.equal(formula('x<y').text, 'x < y');
  for (const env of ['vmatrix', 'Vmatrix', 'Bmatrix']) {
    assert.ok(formula(`\\begin{${env}}a&b\\\\c&d\\end{${env}}`));
    assert.equal(formula(`\\begin{${env}}a&b\\\\c\\end{${env}}`), undefined);
  }
});

test('Kitty math doubles vector resolution without stretching cells or breaking scroll bands', () => {
  const p = new Pictures({ width: 8, height: 16 }, screen, { protocol: 'kitty' });
  render(retina, { ...defaults, picture: p.picture });
  const [, item] = p.byId.values();
  const { image } = p.cache.get(item.id);
  assert.equal(image.width, image.columns * 16);
  assert.equal(image.height, item.rows * 32);
  assert.equal(image.pixels.at(-1), 0);
  function decode(first, count) {
    const vt = p.band(item, 80, first, count, 42);
    const packets = [...vt.matchAll(/\x1b_G([^;]+);([^\x1b]+)\x1b\\/g)];
    assert.ok(
      packets[0][1].includes(`s=${image.width},v=${32 * count},C=1,c=${image.columns},r=${count},i=42,`),
    );
    return inflateSync(Buffer.from(packets.map((m) => m[2]).join(''), 'base64'));
  }
  assert.deepEqual(Buffer.concat([decode(0, 1), decode(1, item.rows - 1)]), image.pixels);
  const large = new Pictures({ width: 16, height: 32 }, screen, { protocol: 'kitty' });
  large.picture(item.src, 80, 'math');
  const [normal] = large.byId.values();
  assert.doesNotMatch(large.band(normal, 80, 0, normal.rows), /,c=\d+,r=/);
});

test('a source label preserves only the next copyable equation across stream boundaries', () => {
  const cfg = { ...defaults, picture: () => 'GRAPH' };
  const eq = String.raw`\frac{\pi}{4}`;
  for (const label of ['对应的 LaTeX 源码，可直接复制：', 'LaTeX source code:']) {
    const prefix = '$$' + eq + '$$\n\n' + label + '\n\n';
    for (const sample of ['```latex\n' + eq + '\n```', '\\[\n' + eq + '\n\\]', '$$' + eq + '$$']) {
      const suffix = sample + '\n\n';
      check(
        prefix + suffix + '$$' + eq + '$$',
        prefix.replace('$$' + eq + '$$', 'GRAPH') + suffix + 'GRAPH',
        cfg,
      );
    }
  }
});

test('Orca equations render borderless with actual powers, radicals and all three aligned rows', () => {
  for (const protocol of ['kitty', 'sixel']) {
    const p = new Pictures(
      { width: 8, height: 16 },
      { columns: 88, rows: 32 },
      {
        protocol,
        foreground: '#222222',
        background: '#ffffff',
      },
    );
    const cfg = { ...defaults, picture: p.picture };
    const output = render(gaussian, cfg);
    assert.equal(p.byId.size, 2);
    assert.doesNotMatch(output, /\\boxed|\\begin|exp\(|∫/);
    check(gaussian, output, cfg);
    const [first, second] = [...p.byId.values()];
    for (const item of [first, second]) {
      assert.doesNotMatch(item.v.svg, /menclose|merror|<text/);
      assert.match(item.v.svg, /data-mml-node="msup"/);
      assert.match(item.v.svg, /data-mml-node="msqrt"/);
      assert.ok(p.band(item, 80, 0, item.rows).length > 100);
    }
    assert.equal(second.v.svg.match(/data-mml-node="mtr"/g)?.length, 3);
    assert.match(second.v.svg, /data-mml-node="mfrac"/);
    const bare = formula(first.src).tex;
    p.picture(bare, 80, 'math');
    assert.equal(first.v.svg, p.bySource.get('math\0' + bare).v.svg);
    const text = render(gaussian, { ...cfg, graphics: 'off', plainBlocks: true });
    assert.match(text, /∫  exp\(-x²\) dx = √π/);
    assert.doesNotMatch(text, /\\|【|】/);
    assert.match(text, /H₂ₙ/);
    assert.match(text, /k=0/);
    assert.ok(compactRows({ ...second, rows: 3 }, 80).length <= 3);
  }
});

test('unwrap only whole equations and preserve legitimate TeX grouping', () => {
  for (const src of [String.raw`\boxed{a}+\boxed{b}`, String.raw`x=\boxed{a+b}`])
    assert.equal(formula(src).tex, src);
  assert.equal(formula(String.raw`\displaystyle \boxed {a^{2}}`).tex, 'a^{2}');
  assert.equal(formula(String.raw`\frac12`).text, '1 / 2');
  assert.equal(formula(String.raw`\int\limits_0^1 x\,\mathrm d x=\sqrt\pi`).text, '∫(0…1) x dx = √π');
});

test('invalid syntax never reaches typesetting, and too narrow displays retain full source', () => {
  for (const src of [
    String.raw`\begin{matrix}1&2\\3\end{matrix}`,
    String.raw`\begin{aligned}x&=1\end{matrix}`,
    String.raw`\begin{matrix}1&\require{html}\end{matrix}`,
    String.raw`\boxed{\href{foo}{x}}`,
    String.raw`x\text{\href{foo}{x}}`,
    String.raw`x\text{\input{abc}}`,
    String.raw`x\text{when`,
    String.raw`x\text{a{b}}`,
    String.raw`x\text{时}中`,
    String.raw`x\text{a%}y`,
    String.raw`x\text{a$b}`,
    'x\\text{a\x1bb}',
    String.raw`\frac{1}{2}\def\x{1}`,
    String.raw`\boxed{\begin{aligned}&x\\[999pt]&y\end{aligned}}`,
    String.raw`\begin{aligned}&x\\[\input{abc}]&y\end{aligned}`,
    String.raw`\begin{aligned}&x\\[6pt]&\mathrm{\href{x}{y}}\end{aligned}`,
    String.raw`\frac1\input{a}`,
    String.raw`\left\require{html}\right)`,
    String.raw`\left(x^2+1`,
    String.raw`\begin{aligned}` + 'x'.repeat(2048) + String.raw`\end{aligned}`,
    String.raw`\frac{1}{2}`.repeat(60),
  ]) {
    assert.equal(formula(src), undefined);
    const input = `$$${src}$$`;
    check(input, input);
  }
  const input = `$$${displays[0][0]}$$`;
  assert.equal(
    render(input, defaults, () => 20),
    input,
  );
});
