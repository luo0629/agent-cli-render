import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import xterm from '@xterm/headless';
import { fontsAvailable, raster } from '../src/art.js';
import { defaults } from '../src/config.js';
import { MarkdownStream, render } from '../src/stream.js';
import { Pictures, wtCell } from '../src/graphics.js';
import { compactRows, Overlay } from '../src/terminal.js';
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

function checkMathImage(p, src, hasText = false) {
  const cfg = { ...defaults, picture: p.picture };
  const input = `$$${src}$$`;
  const output = render(input, cfg);
  assert.match(output, /~\w+\.00~/, src);
  check(input, output, cfg);
  const item = p.bySource.get('math\0' + src);
  assert.match(item.v.svg, /<path /);
  assert.doesNotMatch(item.v.svg, /merror|<image|<use|<foreignObject|<script|<style/);
  assert.equal(item.v.hasText, hasText);
  if (hasText) assert.match(item.v.svg, /<text [^>]*font-family="sans-serif"/);
  else assert.doesNotMatch(item.v.svg, /<text/);
  const { pixels } = p.cache.get(item.id).image;
  assert.ok(
    pixels.some((value, i) => i % 4 === 3 && value > 0),
    src,
  );
  assert.ok(p.band(item, 80, 0, item.rows).length > 0, src);
  return item.v.svg;
}

test('math loads system fonts only for literal glyphs missing from the SVG paths', () => {
  for (const protocol of ['kitty', 'sixel']) {
    const p = new Pictures(wtCell, screen, { protocol });
    const cfg = { ...defaults, picture: p.picture };
    check('$$x < 1 \\text{时} y > 0$$', 'x < 1 时 y > 0', cfg);
    checkMathImage(p, String.raw`\frac{1}{2}\text{ when }x > 0`);
    for (const src of [
      String.raw`\frac{1}{2}\text{当}x > 0`,
      String.raw`\frac{a}{b} \text{当}`,
      String.raw`\boxed{E = mc^2} \quad \text{当} x < 1 \text{ 时成立}`,
    ]) {
      const input = `$$${src}$$`;
      const fallback = render(input, defaults);
      assert.match(fallback, /当/);
      assert.doesNotMatch(fallback, /[$\\]/);
      if (src.includes('x > 0')) assert.match(fallback, /─+ 当 x > 0/);
      check(input, fallback, { ...cfg, graphics: 'off' });
      if (fontsAvailable()) assert.match(checkMathImage(p, src, true), />当<\/text>/);
      else check(input, fallback, cfg);
    }
  }
});

test('common inline and simple display math stays readable without images', () => {
  const p = new Pictures(wtCell, screen);
  const cfg = { ...defaults, picture: p.picture };
  for (const [src, text] of [
    [String.raw`\theta \in [0, 2\pi)`, 'θ ∈ [0,2π)'],
    [String.raw`x \in (0,1]`, 'x ∈ (0,1]'],
    [String.raw`x \in [0,\infty)`, 'x ∈ [0,∞)'],
    [String.raw`x \in (-\infty,0]`, 'x ∈ (-∞,0]'],
    [
      String.raw`\alpha + \beta = \gamma, \quad \theta \in [0, 2\pi), \quad \Delta x \approx \lambda`,
      'α + β = γ, θ ∈ [0,2π), Δx ≈ λ',
    ],
    [String.raw`x \in [a,b) \cup (c,d]`, 'x ∈ [a,b) ∪ (c,d]'],
    ['[f(x), g(x))', '[f(x),g(x))'],
    ['((a+b)/2, 1]', '((a + b) / 2,1]'],
    ['(-2, -1]', '(-2,-1]'],
    ['[f(x,y), z)', '[f(x,y),z)'],
    [String.raw`[f\left(x,y\right), z)`, '[f(x,y),z)'],
    ['(x, y, z)', '(x,y,z)'],
    ['[0, 1]', '[0,1]'],
    [String.raw`P(A \mid B)`, 'P(A | B)'],
    [String.raw`|x| + \left|y\right| + \|z\|`, '|x| + |y| + ‖z‖'],
    [String.raw`x \in A \notin B \cup C \cap D \subset E`, 'x ∈ A ∉ B ∪ C ∩ D ⊂ E'],
    [String.raw`\forall x \exists y`, '∀ x ∃ y'],
    [String.raw`a \ne b`, 'a ≠ b'],
    [String.raw`\varepsilon`, 'ε'],
    [String.raw`\angle ABC = 90^\circ`, '∠ABC = 90°'],
    [String.raw`f \circ g`, 'f ∘ g'],
    [String.raw`50\%`, '50%'],
    [String.raw`\{a\_b\ c\}`, '{a_b c}'],
    [String.raw`a \equiv b \pmod{m}`, 'a ≡ b (mod m)'],
    ["f'(x) = 2x", "f'(x) = 2x"],
    ["f''(x)", "f''(x)"],
  ]) {
    check(`$${src}$`, text, cfg);
    check(`$$${src}$$`, text, cfg);
  }
  check(
    String.raw`$\mathbb{R}^n$, $\hat{y}$, $\mathcal{L}$, $x \in A$, $f'(x)$`,
    "ℝⁿ, ŷ, L, x ∈ A, f'(x)",
    cfg,
  );
  assert.equal(p.byId.size, 0);
});

test('complex math renders in both protocols and has a linear text fallback', () => {
  const examples = [
    [String.raw`\begin{cases} x^2, & x \geq 0 \\ -x, & x < 0 \end{cases}`, '{ x², x ≥ 0; -x, x < 0 }'],
    [String.raw`f: [0,1) \to \mathbb{R}`, 'f:[0,1) → ℝ'],
    [String.raw`P(X \in (0, 1]) = \frac{1}{2}`, 'P(X ∈ (0,1]) = 1 / 2'],
    [String.raw`\int_{[0, 2\pi)} \sin x\,dx`, '∫_([0,2π)) sin x dx'],
    [String.raw`[\frac{1}{2}, 1)`, '[1 / 2,1)'],
    [String.raw`\binom{n}{k}`, 'binom(n, k)'],
    [String.raw`\cfrac{1}{2}`, '1 / 2'],
    [String.raw`\cfrac[c]{1}{2}`, '1 / 2'],
    [String.raw`P(A \mid B) = \frac{P(B \mid A)P(A)}{P(B)}`, 'P(A | B) = P(B | A)P(A) / (P(B))'],
    [String.raw`\mathbf{E}`, '𝐄'],
    [String.raw`\mathbb{R}`, 'ℝ'],
    [String.raw`\mathcal{L}`, 'L'],
    [String.raw`\operatorname{softmax}(x)`, 'softmax(x)'],
    [
      String.raw`\mathbf{E}[\mathbb{R}] + \mathcal{L} + \operatorname{softmax}(x)`,
      '𝐄[ℝ] + L + softmax(x)',
    ],
    [
      String.raw`\mathfrak{g} + \mathsf{T} + \mathtt{x} + \mathit{x} + \boldsymbol{x}`,
      'g + T + x + x + x',
    ],
    [String.raw`\hat{y}`, 'y\u0302'],
    [String.raw`\vec{v}`, 'v\u20d7'],
    [String.raw`\overline{x}`, 'x\u0305'],
    [String.raw`\underbrace{a+b}_{n}`, '(a + b)ₙ'],
    [String.raw`\sqrt[3]{8}`, '∛8'],
    [String.raw`\begin{align} a &= b \\ c &= d \end{align}`, 'a = b; c = d'],
    [String.raw`\begin{align*} a &= b \\ c &= d \end{align*}`, 'a = b; c = d'],
    [String.raw`\begin{array}{cc} a & b \\ c & d \end{array}`, '[[a, b], [c, d]]'],
    [String.raw`\arg\max_\theta L(\theta)`, 'arg max_θ L(θ)'],
    [String.raw`\operatorname*{arg\,max}\limits_\theta L(\theta)`, 'arg max_θ L(θ)'],
  ];
  for (const [src, text] of examples) {
    check(`$${src}$`, text);
    check(`$$${src}$$`, text, { ...defaults, mathRows: 1 });
  }
  for (const protocol of ['kitty', 'sixel']) {
    const p = new Pictures(wtCell, screen, { protocol });
    for (const [src] of examples) {
      const svg = checkMathImage(p, src);
      if (src.includes('<')) assert.match(svg, /&lt;/);
    }
  }
});

test('Stokes formula preserves vectors, differentials and integral domains in both renderers', () => {
  const sample = readFileSync(new URL('../examples/terminal-width.md', import.meta.url), 'utf8').split(
    /\r?\n/,
  )[0];
  const src = sample.slice(2, -2);
  const linear = '∮_C 𝐅 · d𝐫 = ∬_S (∇ × 𝐅) · d𝐒';
  const rows = ['∮  𝐅 · d𝐫 = ∬  (∇ × 𝐅) · d𝐒', ' C           S'];
  assert.equal(formula(src).tex, src);
  check('$' + src + '$', linear);
  check(sample, linear, { ...defaults, mathRows: 1 });
  check(sample, rows.join('\n'), { ...defaults, graphics: 'off', plainBlocks: true });
  assert.equal(formula('\\frac{1}{\\mathbf{F}}').text, '1 / 𝐅');
  assert.equal(formula('\\mathbf{Az} + \\mathbf r').text, '𝐀𝐳 + 𝐫');
  for (const protocol of ['sixel', 'kitty']) {
    const p = new Pictures(wtCell, screen, { protocol });
    const svg = checkMathImage(p, src);
    const glyphs = [...svg.matchAll(/data-c="([0-9A-F]+)"/g)]
      .map(([, code]) => String.fromCodePoint(parseInt(code, 16)))
      .join('');
    assert.equal(glyphs, '∮𝐶𝐅⋅𝑑𝐫=∬𝑆(∇×𝐅)⋅𝑑𝐒');
    assert.equal(svg.match(/data-mml-node="msub"/g)?.length, 2);
    const item = p.bySource.get('math\0' + src);
    assert.deepEqual(compactRows({ ...item, rows: 2 }, 80), rows);
    assert.deepEqual(compactRows({ ...item, rows: 1 }, 80), [linear]);
  }
});

test('multiline environments preserve row and column bounds in text mode', () => {
  const cases = String.raw`\begin{cases} x, & x > 0 \\ 0 \end{cases}`;
  assert.deepEqual(formula(cases, 20).rows, ['{ x, x > 0', '0 }']);
  assert.equal(formula(cases, 5).rows, undefined);
  for (const name of ['align', 'align*', 'gather', 'gather*', 'split', 'multline', 'multline*']) {
    const src = String.raw`\begin{${name}}a=b\\c=d\end{${name}}`;
    assert.deepEqual(formula(src, 20).rows, ['a = b', 'c = d']);
    assert.ok(formula(src.replace('a=b', 'x'.repeat(512))));
  }
  for (const name of ['equation', 'equation*']) {
    const src = String.raw`\begin{${name}}a=b\end{${name}}`;
    assert.deepEqual(formula(src, 20).rows, ['a = b']);
    assert.equal(formula(src.replace('a=b', 'x'.repeat(512))), undefined);
  }
  for (const src of [
    String.raw`\begin{array}{|l|cr|}1&2&3\\4&5&6\end{array}`,
    String.raw`\begin{smallmatrix}1&2&3\\4&5&6\end{smallmatrix}`,
  ])
    assert.equal(formula(src).text, '[[1, 2, 3], [4, 5, 6]]');
});

test('roots, scalable delimiters and operator limits use bounded arguments', () => {
  for (const [src, text] of [
    [String.raw`\sqrt[4]{16}+\sqrt[n+1]{x}`, '∜16 + ⁿ⁺¹√x'],
    [String.raw`\sqrt[k+1]{a+b}`, '(k + 1)√(a + b)'],
    [String.raw`\left\langle x\right\rangle + \Bigl\lfloor y\Bigr\rfloor`, '⟨x⟩ + ⌊y⌋'],
    [String.raw`\left.\frac{a}{b}\right|_0`, 'a / b|₀'],
    [String.raw`\mathbb{RNZQCEPH}`, 'ℝℕℤℚℂ𝔼ℙℍ'],
    [String.raw`\lim\limits_{x\to 0}\sin x`, 'lim_(x → 0) sin x'],
    [String.raw`\bigcup\limits_{i=1}^n A_i`, '⋃(i = 1…n) Aᵢ'],
    [String.raw`\scriptstyle\overbrace{x+y}^{2}`, '(x + y)²'],
  ])
    assert.equal(formula(src).text, text, src);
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
    [' ∞                √π', '∫  exp(-x²) dx = ────', ' 0                2'],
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

test('display equations center by logical cell width in preview and live overlays', async () => {
  const equation = String.raw`\frac{-b\pm\sqrt{b^2-4ac}}{2a}`;
  for (const protocol of ['sixel', 'kitty']) {
    const prefix = protocol === 'kitty' ? '\x1b_G' : '\x1bP';
    for (const theme of ['dark', 'light']) {
      for (const cell of [wtCell, { width: 8, height: 16 }]) {
        for (const [columns, rows] of [
          [110, 40],
          [80, 30],
          [160, 50],
        ]) {
          const p = new Pictures(cell, { columns, rows }, { protocol, theme });
          const block = p.picture(equation, columns - 8, 'math');
          assert.ok(block);
          const [item] = p.byId.values();
          const { image } = p.cache.get(item.id);
          const cells = Math.ceil(image.width / (cell.width * (protocol === 'kitty' ? 2 : 1)));
          const pad = Math.floor((columns - cells) / 2);
          assert.ok(pad > 0);
          assert.equal(p.offset(item, columns), pad);
          const markers = block.split('\n').slice(1, -1);
          assert.ok(p.preview(markers.join('\n')).includes(`\x1b[${item.rows}A\x1b[${pad}C${prefix}`));
          const term = new xterm.Terminal({ cols: columns, rows, allowProposedApi: true });
          await new Promise((resolve) => term.write(markers.map((m) => '  ' + m).join('\r\n'), resolve));
          const col = 3 + Math.floor((columns - 3 - cells) / 2);
          assert.ok(new Overlay(p).draw(term).includes(`\x1b[1;${col}H${prefix}`));
          term.dispose();
        }
      }
    }
  }
});

test('Sixel math strengthens thin strokes without filling gaps or changing dimensions', () => {
  const src = String.raw`\oint_C \mathbf{F} \cdot d\mathbf{r}`;
  for (const light of [false, true]) {
    const p = new Pictures(wtCell, screen, {
      protocol: 'sixel',
      foreground: light ? '#000000' : '#ffffff',
      background: light ? '#ffffff' : '#000000',
      scale: 1.5,
    });
    p.picture(src, 80, 'math');
    const [item] = p.byId.values();
    const { image } = p.cache.get(item.id);
    const raw = raster(item.v, 800, 500, 1.5);
    assert.equal(image.width, raw.width);
    assert.equal(image.height, raw.height);
    let edges = 0;
    for (let i = 0; i < raw.pixels.length; i += 4) {
      const alpha = raw.pixels[i + 3];
      assert.equal(image.pixels[i + 3], alpha ? 255 : 0);
      if (!alpha) continue;
      const contrast = light ? 255 - image.pixels[i] : image.pixels[i];
      if (alpha === 255) assert.equal(contrast, 255);
      if (alpha >= 64 && alpha <= 160) {
        assert.ok(contrast > alpha && contrast < 255);
        edges++;
      }
    }
    assert.ok(edges > 0);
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
    assert.match(text, /∫   exp\(-x²\) dx = √π/);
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

test('mismatched, empty and unclosed delimiters preserve the original math source', () => {
  for (const src of [
    '(a+b]',
    '[a+b)',
    '[a, b, c)',
    '(a, b, c]',
    '[a, )',
    '(, b]',
    '[a,,b)',
    '[f(a,b))',
    '(a+b',
    'a+b)',
    'a+b]',
    '('.repeat(9) + 'x' + ')'.repeat(9),
    String.raw`\mathbf{E}[x`,
    String.raw`\frac{1}{2`,
    String.raw`\sqrt[3,4){8}`,
  ]) {
    assert.equal(formula(src), undefined, src);
    check(`$${src}$`, `$${src}$`);
    check(`$$${src}$$`, `$$${src}$$`);
  }
});

test('reported TeX constructs render in Kitty and Sixel and stay readable in prose', () => {
  const samples = [
    [String.raw`\oint_C f + \iint_S g + \iiint_V h`, '∮_C f + ∬_S g + ∭_V h'],
    [String.raw`P \wedge Q \vee R`, 'P ∧ Q ∨ R'],
    [String.raw`\bigwedge_i x \quad \bigvee_j y`, '⋀ᵢ x ⋁_j y'],
    [String.raw`\triangle ABC \cong \triangle DEF`, '△ABC ≅ △DEF'],
    [String.raw`a \xrightarrow{\text{映射}} b`, 'a →^(映射) b', true],
    [String.raw`a \xleftarrow[below]{above} b`, 'a ←^(above)_(below) b'],
    [String.raw`\overrightarrow{AB} + \overleftarrow{CD}`, '→(AB) + ←(CD)'],
    [String.raw`\overset{a}{b} + \underset{c}{d} \stackrel{e}{=} f`, 'b^(a) + d_(c) =^(e) f'],
    [String.raw`\sum_{\substack{0 \leq i \leq n \\ i \ne j}} a_{ij}`, '∑_(0 ≤ i ≤ n; i ≠ j) a_(ij)'],
    [String.raw`\cancel{x} + {\color{red} y} + \textcolor[RGB]{20,80,120}{z}`, 'cancel(x) + y + z'],
    [String.raw`\ce{2 H2 + O2 -> 2 H2O}`, '2 H2 + O2 → 2 H2O'],
    [String.raw`\ce{Fe^{2+} <=> Fe^{3+}}`, 'Fe^{2+} ⇌ Fe^{3+}'],
    [String.raw`\$5 + \fbox{a word}`, '$5 + 【a word】'],
    [String.raw`a \phantom{b} \hspace{1em} c`, 'a c'],
    [String.raw`\int\limits_a^b x + \sum\nolimits_{i=1}^n y`, '∫(a…b) x + ∑(i = 1…n) y'],
    [String.raw`\begin{pmatrix*}[r] 1&2\\3&4 \end{pmatrix*}`, '[[1, 2], [3, 4]]'],
  ];
  for (const protocol of ['kitty', 'sixel']) {
    const p = new Pictures(wtCell, screen, { protocol });
    const cfg = { ...defaults, picture: p.picture, mathRows: 1 };
    for (const [expr, text, hasText] of samples) {
      const src = expr + String.raw` + \frac{1}{2}`;
      const fallback = text + ' + 1 / 2';
      check(`Math $${src}$ in prose.`, `Math ${fallback} in prose.`, cfg);
      check(`$$${src}$$`, fallback, { ...cfg, graphics: 'off' });
      const svg = checkMathImage(p, src, hasText);
      if (expr.includes('\\ce')) assert.match(svg, /<path data-c="E4[0-9A-F]{2}"/);
    }
  }
});

test('equation tags rasterize independently of labels from earlier equations', () => {
  for (const protocol of ['kitty', 'sixel']) {
    const p = new Pictures(wtCell, screen, { protocol });
    const cfg = { ...defaults, picture: p.picture, mathRows: 1 };
    const tagPixels = [];
    for (const tag of [7, 8]) {
      const src = String.raw`\frac{1}{2}\tag{${tag}}\label{eq:sample}`;
      const svg = checkMathImage(p, src);
      assert.match(svg, new RegExp(`data-labels="true".*data-c="3${tag}"`));
      const item = p.bySource.get('math\0' + src);
      tagPixels.push(p.cache.get(item.id).image.pixels);
      const text = `1 / 2 (${tag})`;
      check(`$$${src}$$`, text, { ...cfg, graphics: 'off' });
      check(`Math $${src}$.`, `Math ${text}.`, cfg);
    }
    assert.notDeepEqual(tagPixels[0], tagPixels[1], 'the tag must change the rendered pixels');
    const aligned = String.raw`\begin{align}a&=1\tag{a}\\b&=2\tag*{b}\end{align}`;
    assert.match(checkMathImage(p, aligned), /data-labels="true"/);
  }
});

test('explicit TeX colors preserve the terminal foreground on the rest of the equation', () => {
  const src = String.raw`\textcolor{red}{\frac{MMM}{MMM}} + \frac{MMM}{MMM}`;
  for (const protocol of ['kitty', 'sixel']) {
    const p = new Pictures(wtCell, screen, { protocol, foreground: '#abcdef', background: '#071523' });
    checkMathImage(p, src);
    const item = p.bySource.get('math\0' + src);
    assert.ok(item.v.colored);
    const { pixels } = p.cache.get(item.id).image;
    assert.ok(
      pixels.some(
        (r, i) =>
          i % 4 === 0 && r > 200 && pixels[i + 1] < 30 && pixels[i + 2] < 30 && pixels[i + 3] > 0,
      ),
      'expected the explicit red glyphs',
    );
    assert.ok(
      pixels.some(
        (r, i) =>
          i % 4 === 0 &&
          r === 171 &&
          pixels[i + 1] === 205 &&
          pixels[i + 2] === 239 &&
          pixels[i + 3] > 0,
      ),
      'expected the terminal foreground glyphs',
    );
  }
});

test('extended TeX validates argument boundaries and preserves malformed source', () => {
  const invalid = [
    String.raw`\frac{1}{`,
    String.raw`x+\unknowncommand{a}`,
    String.raw`a \xrightarrow`,
    String.raw`a \xleftarrow[missing`,
    String.raw`\overset{a}`,
    String.raw`\sum_{\substack{a \\ }}`,
    String.raw`\phantom{\unknowncommand}`,
    String.raw`\textcolor{url(foo)}{x}`,
    String.raw`\color[RGB]{255,0,256} x`,
    String.raw`x \tag{a} \tag{b}`,
    String.raw`x \label{eq:a} \label{eq:b}`,
    String.raw`\ce{H2 \require{html}}`,
    String.raw`\hspace{999em}x`,
    String.raw`\begin{pmatrix*}[x] 1&2\\3&4\end{pmatrix*}`,
    String.raw`x\nolimits_y`,
  ];
  for (const src of invalid) {
    assert.equal(formula(src), undefined, src);
    const display = `$$${src}$$`;
    check(display, display);
    const inline = `Math $${src}$ in prose.`;
    check(inline, inline);
  }
  check(String.raw`Math $\$5 + \frac12$ or \(\$7 + x\).`, 'Math $5 + 1 / 2 or $7 + x.');
});

test('invalid syntax never reaches typesetting, and too narrow displays retain full source', () => {
  for (const src of [
    String.raw`\begin{matrix}1&2\\3\end{matrix}`,
    String.raw`\begin{array}{p{1cm}}a\end{array}`,
    String.raw`\begin{array}{c@{x}c}a&b\end{array}`,
    String.raw`\begin{array}{||}a\end{array}`,
    String.raw`\begin{array}{ccccccccc}1&2&3&4&5&6&7&8&9\end{array}`,
    String.raw`\begin{array}{||||||||||||||||||||c}x\end{array}`,
    String.raw`\begin{array}{cc}a&b\\c\end{array}`,
    String.raw`\begin{array}{cc}a\end{array}`,
    String.raw`\begin{cases}x&y&z\end{cases}`,
    String.raw`\begin{cases}1\\2\\3\\4\\5\\6\\7\\8\\9\end{cases}`,
    String.raw`\begin{align*}x\end{align}`,
    String.raw`\sqrt[\input{a}]{x}`,
    String.raw`\sqrt[3&4]{x}`,
    String.raw`\sqrt[]{x}`,
    String.raw`\sqrt[[3]{x}`,
    String.raw`\sqrt[3\\4]{x}`,
    String.raw`\sqrt[3\end{array}]{x}`,
    String.raw`\sqrt[3{x}`,
    String.raw`\cfrac[99pt]{1}{2}`,
    String.raw`\binom{n}`,
    String.raw`\operatorname{\href{a}{b}}`,
    String.raw`\operatorname{x}\limits_y`,
    String.raw`\mathbb{\def\x{y}}`,
    String.raw`\textbf{\input{a}}`,
    String.raw`\Bigl\require{html}`,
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
