import { pad, width } from './cells.js';

const symbols = new Map(
  Object.entries({
    alpha: 'α',
    beta: 'β',
    gamma: 'γ',
    delta: 'δ',
    theta: 'θ',
    lambda: 'λ',
    mu: 'μ',
    sigma: 'σ',
    pi: 'π',
    omega: 'ω',
    phi: 'φ',
    epsilon: 'ϵ',
    rho: 'ρ',
    tau: 'τ',
    eta: 'η',
    nu: 'ν',
    psi: 'ψ',
    Delta: 'Δ',
    Sigma: 'Σ',
    Omega: 'Ω',
    cdot: '·',
    times: '×',
    div: '÷',
    pm: '±',
    le: '≤',
    ge: '≥',
    leq: '≤',
    geq: '≥',
    gt: '>',
    lt: '<',
    det: 'det',
    neq: '≠',
    approx: '≈',
    infty: '∞',
    to: '→',
    rightarrow: '→',
    sum: '∑',
    prod: '∏',
    int: '∫',
    lim: 'lim',
    nabla: '∇',
    ell: 'ℓ',
    ldots: '…',
    cdots: '⋯',
    ',': ' ',
    ';': ' ',
    ':': ' ',
    quad: ' ',
    qquad: ' ',
    exp: 'exp',
    partial: '∂',
    sin: 'sin',
    cos: 'cos',
    tan: 'tan',
    log: 'log',
    ln: 'ln',
  }),
);
const scripts = {
  '^': ['0123456789+-=()ni', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ'],
  _: ['0123456789+-=()nikx', '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙᵢₖₓ'],
};
const simple = (s) => /^(?:[a-zA-Zα-ωΑ-Ω]|[0-9]+)$/.test(s);
const parens = (s) => (simple(s) ? s : `(${s})`);

// Each stack occupies a single baseline slot. Nested expressions stay linear
// so each equation in an aligned display can use at most three rows.
function displayRows(parts, columns) {
  const rows = ['', '', ''];
  let used = 0;
  for (const part of parts) {
    const [top, middle, bottom] = typeof part === 'string' ? ['', part, ''] : part;
    const span = Math.max(width(top), width(bottom));
    const baseline = middle ?? '─'.repeat(span + 2);
    const size = Math.max(span, width(baseline));
    used += size;
    if (used > columns) return;
    rows[0] += pad(top, size, 'center');
    rows[1] += pad(baseline, size, 'center');
    rows[2] += pad(bottom, size, 'center');
  }
  return rows.map((line) => line.trimEnd());
}

// This is also the allowlist before typesetting. Never pass arbitrary TeX,
// macros, resource references or unbounded environments to the SVG engine.
export function formula(source, columns = 0) {
  if (!source || source.length > 2048) return;
  if (source.length > 512 && !/\\begin\{(?:aligned|gathered)\}/.test(source)) return;
  // Keep literal text together, including spaces. Outside it, skip only TeX whitespace.
  const tokens = source.match(/\\text[ \t]*\{[^{}\\]*\}|\\(?:[a-zA-Z]+|[\\,;:!])|[^ \n\r\t]/gu) ?? [];
  let tex = source;
  let i = 0,
    complex = false;
  function expect(t) {
    if (tokens[i++] !== t) throw Error('unexpected token');
  }
  function group(depth, display = false) {
    expect('{');
    const result = sequence(depth + 1, display);
    expect('}');
    return result;
  }
  function environment(depth, slot) {
    expect('{');
    let name = '';
    while (/^[a-zA-Z]$/.test(tokens[i])) name += tokens[i++];
    expect('}');
    const aligned = name === 'aligned' || name === 'gathered';
    if (!aligned && !['matrix', 'pmatrix', 'bmatrix', 'vmatrix', 'Vmatrix', 'Bmatrix'].includes(name))
      throw Error('unsupported environment');
    const rows = [],
      lines = [],
      grid = [];
    let cols;
    do {
      const row = [];
      do {
        if (row.length) i++;
        // A leading & aligns continuation lines against an empty left column.
        if (aligned && !row.length && tokens[i] === '&') row.push({ text: '' });
        else row.push(sequence(depth + 1, aligned && !!slot));
      } while (tokens[i] === '&');
      cols ??= row.length;
      if ((!aligned && row.length !== cols) || row.length > 8 || rows.length >= 8)
        throw Error('invalid grid');
      const values = row.map((cell) => cell.text);
      if (!aligned) grid.push(values);
      const line = values.join(aligned ? ' ' : ', ').trim();
      rows.push(line);
      const cells = row.filter((cell) => cell.text);
      if (cells.length === 1 && cells[0].rows) lines.push(...cells[0].rows);
      else lines.push(line);
      if (tokens[i] !== '\\\\') break;
      i++;
      if (tokens[i] === '[') {
        // Permit only bounded point sizes, not arbitrary TeX dimensions.
        expect('[');
        let size = '';
        while (/^\d$/.test(tokens[i])) size += tokens[i++];
        if (!/^(?:\d|1\d|2[0-4])$/.test(size)) throw Error('invalid row spacing');
        expect('p');
        expect('t');
        expect(']');
      }
    } while (true);
    expect('\\end');
    for (const ch of `{${name}}`) expect(ch);
    if (slot && aligned && lines.every((line) => width(line) <= columns)) slot.lines = lines;
    if (name === 'vmatrix' || name === 'Vmatrix') {
      const bar = name === 'vmatrix' ? '│' : '║';
      if (slot && rows.length === 3) {
        const sizes = grid[0].map((_, j) => Math.max(...grid.map((row) => width(row[j]))));
        slot.stack = grid.map(
          (row) =>
            bar + ' ' + row.map((cell, j) => pad(cell, sizes[j], 'center')).join('  ') + ' ' + bar,
        );
      }
      return bar + rows.join('; ') + bar;
    }
    return aligned ? rows.join('; ') : `[[${rows.join('], [')}]]`;
  }
  function argument(depth) {
    if (tokens[i] === '{') return group(depth);
    // Unbraced TeX arguments consume exactly one token, e.g. \frac12.
    if (tokens[i]?.startsWith('\\') && symbols.has(tokens[i].slice(1)))
      return { text: symbols.get(tokens[i++].slice(1)) };
    if (!/^[a-zA-Z0-9]$/.test(tokens[i])) throw Error('invalid argument');
    return { text: tokens[i++] };
  }
  function atom(depth, slot) {
    if (tokens[i] === '{') return parens(group(depth).text);
    const t = tokens[i++];
    if (!t || /^(?:[}&_^\[\]]|\\\\|\\end)$/.test(t)) throw Error('expected symbol');
    if (/^\\(?:begin|boxed|sqrt|[dt]?frac|sum|prod|int|lim)$/.test(t)) complex = true;
    if (t === '\\begin') return environment(depth, slot);
    if (t === '\\boxed') {
      const outer = !depth && (i === 1 || (i === 2 && tokens[0] === '\\displaystyle'));
      const inner = group(depth, !!slot);
      // Only unwrap an entire answer, never a highlighted subexpression.
      if (outer && i === tokens.length) {
        tex = source.slice(source.indexOf('{') + 1, source.lastIndexOf('}'));
        if (slot) slot.lines = inner.rows;
      }
      return `【${inner.text}】`;
    }
    if (t.startsWith('\\text') && t.endsWith('}')) {
      const literal = t.slice(t.indexOf('{') + 1, -1);
      // No TeX metacharacters, control codes or line breaks inside a literal.
      if (/[$%#&_^~\p{C}\p{Zl}\p{Zp}]/u.test(literal)) throw Error('invalid literal text');
      return ` ${literal} `;
    }
    if (t === '\\mathrm') return argument(depth).text;
    if (t === '\\left' || t === '\\right') {
      const delimiter = tokens[i++];
      if (!(t === '\\left' ? ['(', '[', '|'] : [')', ']', '|']).includes(delimiter))
        throw Error('invalid delimiter');
      return delimiter;
    }
    if (t === '\\!') return '';
    if (t === '\\sqrt') return `√${parens(argument(depth).text)}`;
    if (t === '\\frac' || t === '\\dfrac' || t === '\\tfrac') {
      const a = argument(depth),
        b = argument(depth);
      if (slot) slot.stack = [a.text, null, b.text];
      const ratio = `${a.additive ? parens(a.text) : a.text} / ${parens(b.text)}`;
      // Keep the fraction together when the next atom multiplies or raises it.
      const next = tokens[i];
      return next &&
        !['}', ')', '+', '-', '=', ',', '&', '\\\\', '\\end', '\\pm', '\\right'].includes(next)
        ? `(${ratio})`
        : ratio;
    }
    if (!t.startsWith('\\') && !/^[a-zA-Z0-9+\-*/=<>.,():;!|]$/.test(t))
      throw Error('invalid character');
    const label = t.startsWith('\\') ? symbols.get(t.slice(1)) : t;
    if (!label) throw Error('unknown symbol');
    return label === '*' ? '·' : label;
  }
  function sequence(depth, display = false) {
    if (depth > 8) throw Error('too deep');
    const parts = [];
    let offset = 0;
    let text = '',
      level = 0,
      fences = 0,
      additive = false;
    function stack(start, end, rows) {
      // Leave a gap between adjacent bars so they cannot merge into one ratio.
      const gap = text.slice(offset, start).replace(/ +/g, ' ');
      if (gap || parts.length) parts.push(gap || ' ');
      parts.push(rows);
      offset = end;
    }
    if (tokens[i] === '\\displaystyle') i++;
    while (i < tokens.length && !['}', '&', '\\\\', '\\end'].includes(tokens[i])) {
      const start = text.length;
      const slot = display ? {} : undefined;
      if (tokens[i] === '\\left' && ++fences > 8) throw Error('too many delimiters');
      if (tokens[i] === '\\right' && --fences < 0) throw Error('unmatched delimiter');
      const a = atom(depth, slot);
      if (slot?.lines && !start && (i === tokens.length || tokens[i] === '}'))
        return { text: a, rows: slot.lines };
      if (a === '(' || a === '[') level++;
      if (a === ')' || a === ']') level--;
      const operator = /^[+\-±=<>×·÷≤≥≈≠→/]$/.test(a);
      if (!level && /^[+\-±=<>≤≥≈≠→]$/.test(a)) additive = true;
      const unary = /^[+\-±]$/.test(a) && (!text || /[ (]$/.test(text));
      text += operator && !unary ? ` ${a} ` : a;
      const indices = new Map();
      if (/^[∑∏∫]$/.test(a) && tokens[i] === '\\limits') i++;
      while (tokens[i] === '^' || tokens[i] === '_') {
        const type = tokens[i++];
        if (indices.has(type)) throw Error('duplicate script');
        indices.set(type, tokens[i] === '{' ? group(depth).text : atom(depth));
      }
      // Adjacent Unicode scripts make the upper bound look like an exponent
      // on the lower bound. Use a single range in linear text instead.
      if (indices.size === 2 && /^[∑∏∫]$/.test(a)) {
        text += `(${indices.get('_')}…${indices.get('^')}) `;
        if (display)
          stack(start, text.length - 1, [indices.get('^'), a, indices.get('_').replace(' = ', '=')]);
        continue;
      }
      // A power on a fraction applies to the whole ratio, not its numerator.
      if (slot?.stack && !indices.size) stack(start, text.length, slot.stack);
      for (const [type, value] of indices) {
        const [plain, raised] = scripts[type];
        const chars = [...value.replaceAll(' ', '')].map((ch) => raised[plain.indexOf(ch)]);
        if (chars.every(Boolean)) text += chars.join('');
        else {
          complex = true;
          if (a === 'e' && type === '^' && indices.size === 1)
            text = text.slice(0, start) + `exp(${value})`;
          else text += type + parens(value);
        }
      }
      if (/^(?:[∑∏∫]|lim|sin|cos|tan|log|ln)$/.test(a)) text += ' ';
    }
    if (parts.length) parts.push(text.slice(offset).trimEnd().replace(/ +/g, ' '));
    text = text.trim().replace(/ +/g, ' ');
    if (fences) throw Error('unmatched delimiter');
    if (!text) throw Error('empty expression');
    return { text, additive, rows: parts.length ? displayRows(parts, columns) : undefined };
  }
  try {
    const { text, rows } = sequence(0, columns > 0);
    if (i !== tokens.length) return;
    return { text: text.replace(/^【([^【】]+)】$/, '$1'), complex, rows, tex };
  } catch {
    return;
  }
}
