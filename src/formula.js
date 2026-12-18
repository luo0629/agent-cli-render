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
// so a display never needs more than the three rows of a delimited block.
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
  if (!source || source.length > 512 || /[^a-zA-Z0-9+\-*/=.,():|^_{}\\ &\n\r]/.test(source)) return;
  const tokens = source.match(/\\(?:[a-zA-Z]+|[\\,])|\S/g) ?? [];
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
  function environment(depth) {
    expect('{');
    let name = '';
    while (/^[a-z]$/.test(tokens[i])) name += tokens[i++];
    expect('}');
    const aligned = name === 'aligned' || name === 'gathered';
    if (!aligned && !['matrix', 'pmatrix', 'bmatrix'].includes(name))
      throw Error('unsupported environment');
    const rows = [];
    let cols;
    do {
      const row = [];
      do {
        if (row.length) i++;
        row.push(sequence(depth + 1).text);
      } while (tokens[i] === '&');
      cols ??= row.length;
      if (row.length !== cols || cols > 8 || rows.length >= 8) throw Error('invalid grid');
      rows.push(row.join(aligned ? ' ' : ', '));
      if (tokens[i] !== '\\\\') break;
      i++;
    } while (true);
    expect('\\end');
    for (const ch of `{${name}}`) expect(ch);
    return aligned ? rows.join('; ') : `[[${rows.join('], [')}]]`;
  }
  function atom(depth, slot) {
    if (tokens[i] === '{') return parens(group(depth).text);
    const t = tokens[i++];
    if (!t || /^(?:[}&_^]|\\\\|\\end)$/.test(t)) throw Error('expected symbol');
    if (/^\\(?:begin|boxed|sqrt|d?frac|sum|prod|int|lim)$/.test(t)) complex = true;
    if (t === '\\begin') return environment(depth);
    if (t === '\\boxed') {
      const inner = group(depth, !!slot);
      if (slot) slot.boxed = inner.rows;
      return `【${inner.text}】`;
    }
    if (t === '\\sqrt') return `√(${group(depth).text})`;
    if (t === '\\frac' || t === '\\dfrac') {
      const a = group(depth),
        b = group(depth);
      if (slot) slot.stack = [a.text, null, b.text];
      const ratio = `${a.additive ? parens(a.text) : a.text} / ${parens(b.text)}`;
      // Keep the fraction together when the next atom multiplies or raises it.
      const next = tokens[i];
      return next && !['}', ')', '+', '-', '=', ',', '&', '\\\\', '\\end', '\\pm'].includes(next)
        ? `(${ratio})`
        : ratio;
    }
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
      const a = atom(depth, slot);
      if (slot?.boxed && !start && i === tokens.length) return { text: a, rows: slot.boxed };
      if (a === '(') level++;
      if (a === ')') level--;
      const operator = /^[+\-±=×·÷≤≥≈≠→/]$/.test(a);
      if (!level && /^[+\-±=≤≥≈≠→]$/.test(a)) additive = true;
      const unary = /^[+\-±]$/.test(a) && (!text || /[ (]$/.test(text));
      text += operator && !unary ? ` ${a} ` : a;
      const indices = new Map();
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
          text += type + parens(value);
        }
      }
      if (/^(?:[∑∏∫]|lim|sin|cos|tan|log|ln)$/.test(a)) text += ' ';
    }
    if (parts.length) parts.push(text.slice(offset).trimEnd().replace(/ +/g, ' '));
    text = text.trim().replace(/ +/g, ' ');
    if (!text) throw Error('empty expression');
    return { text, additive, rows: parts.length ? displayRows(parts, columns) : undefined };
  }
  try {
    const { text, rows } = sequence(0, columns > 0);
    if (i !== tokens.length) return;
    return { text: text.replace(/^【([^【】]+)】$/, '$1'), complex, rows };
  } catch {
    return;
  }
}
