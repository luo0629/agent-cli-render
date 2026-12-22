import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import stringWidth from 'string-width';
import xterm from '@xterm/headless';
import { configureCells, width } from '../src/cells.js';
import { calibrate } from '../src/terminal-width.js';
import { defaults } from '../src/config.js';
import { render } from '../src/stream.js';
import { tableStyles } from '../src/table-style.js';
import { formula } from '../src/formula.js';
import { vector } from '../src/art.js';
import { createSetupState, renderSetupFrame } from '../src/setup.js';

const example = new URL('../examples/terminal-width.md', import.meta.url);
const sample = readFileSync(example, 'utf8').replaceAll('\r', '').trim();
const [integrals, fraction, alert, table, gantt] = sample.split('\n\n');
const options = { ...defaults, width: 80, margin: 0, graphics: 'off', plainBlocks: true };
const wide = (text) => stringWidth(text, { ambiguousIsNarrow: false });
afterEach(() => configureCells());

async function terminal(chunks, env = { WT_SESSION: 'test' }, tty = true) {
  const input = new PassThrough();
  input.isTTY = tty;
  input.setRawMode = (raw) => {
    input.isRaw = raw;
  };
  input.pause();
  let written = '';
  const output = {
    isTTY: true,
    columns: 80,
    write(query) {
      written += query;
      for (const chunk of chunks) input.write(Buffer.from(chunk));
    },
  };
  await calibrate(input, output, env);
  assert.ok(!input.isRaw);
  assert.equal(input.listenerCount('data'), 0);
  assert.equal(input.readableFlowing, false);
  const rest = input.read()?.toString() ?? '';
  input.destroy();
  return { written, rest };
}

test('Windows Terminal probe accepts split cursor reports and preserves typed UTF-8', async () => {
  const { written, rest } = await terminal([
    '你\x1b[4;3R\x1b[4;',
    '5R\x1b[4;6R\x1b[4;8R',
    '好\x1b[4;9R\x1b[4;11R',
    '\x1b[4;12R\x1b[4;13R\x1b[4;15R',
  ]);
  assert.equal(rest, '你好');
  assert.equal(written.match(/\x1b\[6n/g).length, 9);
  assert.match(written, /^\x1b7.*\x1b8/);
  assert.deepEqual(
    [...'∧∨─│╭█·◆∮∬'].map((s) => width(s)),
    [2, 1, 1, 1, 1, 2, 1, 2, 1, 2],
  );
  assert.deepEqual(formula('\\oint_C f + \\iint_S g', 30).rows, ['∮  f + ∬  g', ' C       S']);
  assert.equal(render(fraction, options).split('\n')[0], ' '.repeat(14) + '1');
  const rows = render(gantt, options).split('\n');
  for (const i of [2, 4, 6]) assert.equal(width(rows[i]), width(rows[0]));
  assert.ok(rows[2].includes('█'.repeat(9) + '·'.repeat(18)));
});

test('a headless terminal answers the query and restores the cursor without visible probe text', async (t) => {
  const term = new xterm.Terminal({ cols: 80, rows: 8, allowProposedApi: true });
  t.after(() => term.dispose());
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = (raw) => {
    input.isRaw = raw;
  };
  const reports = [];
  term.onData((data) => {
    reports.push(data);
    input.write(data);
  });
  await new Promise((resolve) => term.write('abc', resolve));
  await calibrate(
    input,
    { isTTY: true, columns: 80, write: (s) => term.write(s) },
    { WT_SESSION: 'test' },
  );
  await new Promise((resolve) => term.write('xyz', resolve));
  assert.deepEqual(
    reports,
    [4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => '\x1b[1;' + n + 'R'),
  );
  assert.equal(term.buffer.active.getLine(0).translateToString(true), 'abcxyz');
  assert.equal(term.buffer.active.cursorX, 6);
  input.destroy();
});

test('timeout, invalid reports, noninteractive input and overrides keep terminal input safe', async () => {
  assert.equal((await terminal(['x\x1b[1;1R'])).rest, 'x');
  assert.equal(width('─'), 1);
  await terminal([[1, 3, 5, 9, 11, 13, 15, 17, 19].map((col) => '\x1b[1;' + col + 'R').join('')]);
  assert.equal(width('∧─'), 2);
  assert.equal((await terminal([], {}, true)).written, '');
  assert.equal((await terminal([], { WT_SESSION: 'test' }, false)).written, '');
  for (const n of ['2', '1']) {
    assert.equal(
      (await terminal([], { WT_PROFILE_ID: 'test', AGENT_CLI_RENDER_AMBIGUOUS_WIDTH: n })).written,
      '',
    );
    assert.equal(width('─'), Number(n));
  }
});

test('one-sided limits stack in display math, with linear fallback and graphics priority', () => {
  assert.deepEqual(formula('\\sum_{k=1} x', 30).rows, [' ∑  x', 'k=1']);
  assert.deepEqual(formula('\\int^b x', 30).rows, [' b', '∫  x']);
  assert.deepEqual(formula('\\oint\\limits_C f', 30).rows, ['∮ f', 'C']);
  assert.equal(formula('\\oint\\nolimits_C f', 30).rows, undefined);
  assert.equal(formula('\\sum\\nolimits_k x', 30).rows, undefined);
  assert.equal(formula('\\sum_{k=1} x', 4).rows, undefined);
  assert.equal(formula('\\oint_C f').text, '∮_C f');
  assert.equal(
    render(integrals, { ...options, mathRows: 2 }),
    '∮  𝐅 · d𝐫 = ∬  (∇ × 𝐅) · d𝐒\n C           S',
  );
  assert.equal(render(fraction, { ...options, mathRows: 2 }), 'P ∧ Q ∨ R + 1 / 2');
  configureCells({ general: 2 });
  const [operators, limits] = render(integrals, options).split('\n');
  assert.equal(operators, '∮  𝐅 · d𝐫 = ∬  (∇ × 𝐅) · d𝐒');
  assert.deepEqual(formula('\\oint\\limits_C f', 30).rows, ['∮ f', 'Ｃ']);
  assert.equal(formula('\\oint_C f + \\iint_S g').text, '∮_C f + ∬_S g');
  for (const [op, lower] of [
    ['∮', 'C'],
    ['∬', 'S'],
  ]) {
    assert.ok(limits.includes(lower));
    assert.equal(
      wide(limits.slice(0, limits.indexOf(lower))),
      wide(operators.slice(0, operators.indexOf(op))) + wide(op),
    );
  }
  assert.equal(render(integrals, { ...options, graphics: 'auto', picture: () => 'image' }), 'image');
  assert.equal(
    render(integrals, { ...options, graphics: 'auto', picture: () => undefined }),
    [operators, limits].join('\n'),
  );
});

test('fractions center both rows after logical operators under both cell policies', () => {
  assert.equal(render(fraction, options), '             1\nP ∧ Q ∨ R + ───\n             2');
  for (const general of [1, 2])
    for (const box of [1, 2]) {
      configureCells({ general, box });
      const [top, mid, bottom] = render(fraction, options).split('\n');
      const start = (general === 2 ? wide : stringWidth)('P ∧ Q ∨ R + ');
      assert.equal(mid, 'P ∧ Q ∨ R + ' + '─'.repeat(box === 2 ? 2 : 3));
      const end = start + box * mid.match(/─+$/)[0].length;
      for (const [i, line] of [top, bottom].entries()) {
        const digit = line.trim();
        assert.equal(digit.normalize('NFKC'), String(i + 1));
        assert.equal(2 * line.indexOf(digit) + stringWidth(digit), start + end);
      }
    }
  assert.equal(formula('\\frac{1}{2}').text, '1 / 2');
  assert.deepEqual(formula('\\frac{12}{34}', 4).rows, [' 12', '──', ' 34']);
});

test('double-width rounded boxes keep borders and separators aligned on odd and even screens', () => {
  configureCells({ general: 2 });
  const styles = tableStyles(options, undefined, {});
  const painted = render(alert, { ...options, tableRow: styles.preview });
  assert.match(painted, /\x1b\[1m粗体/);
  assert.match(painted, /\x1b\[38;2;[\d;]+m代码/);
  assert.ok(painted.includes('\x1b]8;;https://example.com/'));
  for (let cols = 26; cols <= 81; cols++) {
    for (const src of [table, alert]) {
      const lines = render(src, { ...options, width: cols, tableRow: styles.preview }).split('\n');
      assert.match(lines[0], /^╭─.*─╮$/);
      assert.match(lines.at(-1), /^╰─.*─╯$/);
      const joins = (line) =>
        [...line.matchAll(/[╭╰╯╮│┬┴┼├┤]/g)].map((m) => wide(line.slice(0, m.index)));
      for (const line of lines) {
        assert.ok(wide(line) <= cols);
        assert.deepEqual(joins(line), joins(lines[0]));
      }
    }
  }
  const stacked = render(table, { ...options, width: 25 });
  assert.ok(stacked.includes('─'.repeat(12)));
  assert.ok(stacked.split('\n').every((s) => wide(s) <= 25));
});

test('interactive styles validate xterm offsets and draw at physical columns', async (t) => {
  configureCells({ general: 2 });
  const styles = tableStyles(options, undefined, {});
  const text = render(alert, { ...options, tableRow: styles.record });
  const term = new xterm.Terminal({ cols: 80, rows: 8, allowProposedApi: true });
  t.after(() => term.dispose());
  await new Promise((resolve) => term.write(text.replaceAll('\n', '\r\n') + '\r\n', resolve));
  const line = text.split('\n')[2];
  const col = wide(line.slice(0, line.indexOf('粗体'))) + 1;
  assert.ok(styles.draw(term).includes('\x1b[3;' + col + 'H\x1b[1m粗体'));
});

test('Gantt bars, milestone and dates use the same physical track even on narrow screens', () => {
  configureCells({ general: 2 });
  for (let cols = 16; cols <= 80; cols++) {
    const rows = render(gantt, { ...options, width: cols }).split('\n');
    const bars = rows.filter((line) => /^ +[█◆·]+$/.test(line));
    assert.equal(bars.length, 3);
    assert.ok(bars[2].endsWith('◆'));
    assert.ok(rows.every((line) => wide(line) <= cols));
    for (const bar of bars) {
      assert.equal(wide(bar), wide(rows[0]));
      assert.equal(bar.search(/\S/), rows[0].search(/\S/));
    }
  }
});

test('wide character diagrams and setup stay aligned without changing SVG layout', () => {
  const chain = 'flowchart TD\nA[新·项目] --> B[测试]';
  const svg = vector(chain)?.svg;
  configureCells({ general: 2 });
  assert.equal(vector(chain)?.svg, svg);
  const graph = (s) =>
    render('~~~mermaid\n' + s + '\n~~~', { ...options, mermaid: 'compact' }).split('\n');
  for (const src of [chain, 'sequenceDiagram\n甲->>乙: Hello World']) {
    const [top, body, base] = graph(src);
    assert.match(top, /[╭┌]─/);
    assert.equal(wide(top), wide(body));
    assert.equal(wide(base), wide(body));
  }
  const state = createSetupState([{ label: 'Codex CLI', command: 'codex', ready: true }]);
  const rows = renderSetupFrame(state, {
    width: 69,
    version: 'test',
    profile: '长'.repeat(55),
    color: false,
  }).split('\n');
  assert.ok(rows.every((line) => wide(line) === wide(rows[0])));
});

test('CLI preview and pipe honor an explicit width without sending control bytes to redirected output', () => {
  for (const args of [['preview', 'examples/terminal-width.md'], ['pipe']]) {
    const result = spawnSync(
      process.execPath,
      ['bin/agent-cli-render.js', ...args, '--graphics', 'off', '--width', '88'],
      {
        env: {
          ...process.env,
          WT_SESSION: 'test',
          AGENT_CLI_RENDER_AMBIGUOUS_WIDTH: '2',
          AGENT_CLI_RENDER_CONFIG: 'work/no-issue10-config.json',
        },
        encoding: 'utf8',
        input: sample,
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stdout, /\x1b/);
    configureCells({ general: 2 });
    assert.equal(result.stdout.replaceAll('\r', '').trimEnd(), render(sample, options));
  }
});
