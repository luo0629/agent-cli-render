import { pad, width, rule, roundRule } from './cells.js';

const operators = new Map(
  'arg max min sup inf dim ker deg gcd hom Pr det lim sin cos tan log ln exp sinh cosh tanh arcsin arccos arctan sec csc cot'
    .split(' ')
    .map((name) => [name, name]),
);
operators.set('limsup', 'lim sup');
operators.set('liminf', 'lim inf');

const symbols = new Map([
  ...operators,
  ...Object.entries({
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
    zeta: 'ζ',
    iota: 'ι',
    kappa: 'κ',
    xi: 'ξ',
    upsilon: 'υ',
    chi: 'χ',
    varepsilon: 'ε',
    varphi: 'φ',
    vartheta: 'ϑ',
    varrho: 'ϱ',
    varsigma: 'ς',
    varpi: 'ϖ',
    Gamma: 'Γ',
    Theta: 'Θ',
    Lambda: 'Λ',
    Xi: 'Ξ',
    Pi: 'Π',
    Upsilon: 'Υ',
    Phi: 'Φ',
    Psi: 'Ψ',
    ne: '≠',
    mid: '|',
    nmid: '∤',
    parallel: '∥',
    perp: '⊥',
    propto: '∝',
    equiv: '≡',
    cong: '≅',
    sim: '∼',
    simeq: '≃',
    ll: '≪',
    gg: '≫',
    mp: '∓',
    otimes: '⊗',
    oplus: '⊕',
    odot: '⊙',
    star: '⋆',
    ast: '∗',
    dagger: '†',
    ddagger: '‡',
    circ: '∘',
    angle: '∠',
    bmod: 'mod',
    in: '∈',
    notin: '∉',
    ni: '∋',
    cup: '∪',
    cap: '∩',
    bigcup: '⋃',
    bigcap: '⋂',
    subset: '⊂',
    supset: '⊃',
    subseteq: '⊆',
    supseteq: '⊇',
    setminus: '∖',
    emptyset: '∅',
    varnothing: '∅',
    forall: '∀',
    exists: '∃',
    nexists: '∄',
    land: '∧',
    wedge: '∧',
    lor: '∨',
    vee: '∨',
    bigwedge: '⋀',
    bigvee: '⋁',
    lnot: '¬',
    neg: '¬',
    implies: '⟹',
    iff: '⟺',
    Rightarrow: '⇒',
    Leftarrow: '⇐',
    Leftrightarrow: '⇔',
    leftarrow: '←',
    gets: '←',
    leftrightarrow: '↔',
    mapsto: '↦',
    models: '⊨',
    vdash: '⊢',
    top: '⊤',
    bot: '⊥',
    neq: '≠',
    approx: '≈',
    infty: '∞',
    to: '→',
    rightarrow: '→',
    sum: '∑',
    prod: '∏',
    int: '∫',
    iint: '∬',
    iiint: '∭',
    oint: '∮',
    triangle: '△',
    dots: '…',
    vdots: '⋮',
    ddots: '⋱',
    prime: '′',
    hbar: 'ℏ',
    Re: 'ℜ',
    Im: 'ℑ',
    aleph: 'ℵ',
    lfloor: '⌊',
    rfloor: '⌋',
    lceil: '⌈',
    rceil: '⌉',
    langle: '⟨',
    rangle: '⟩',
    '|': '‖',
    '{': '{',
    '}': '}',
    '%': '%',
    $: '$',
    _: '_',
    ' ': ' ',
    nabla: '∇',
    ell: 'ℓ',
    ldots: '…',
    cdots: '⋯',
    ',': ' ',
    ';': ' ',
    ':': ' ',
    quad: ' ',
    qquad: ' ',
    partial: '∂',
  }),
]);
const blackboard = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ', E: '𝔼', P: 'ℙ', H: 'ℍ' };
const accents = new Map(
  Object.entries({
    hat: '\u0302',
    widehat: '\u0302',
    tilde: '\u0303',
    widetilde: '\u0303',
    bar: '\u0304',
    overline: '\u0305',
    underline: '\u0332',
    vec: '\u20d7',
    dot: '\u0307',
    ddot: '\u0308',
    check: '\u030c',
    acute: '\u0301',
    grave: '\u0300',
    breve: '\u0306',
  }),
);
const scripts = {
  '^': ['0123456789+-=()ni∘', '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ°'],
  _: ['0123456789+-=()nikx', '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙᵢₖₓ'],
};
function script(type, value) {
  const [plain, raised] = scripts[type];
  const chars = [...value.replaceAll(' ', '')].map((ch) => raised[plain.indexOf(ch)]);
  if (chars.every(Boolean)) return chars.join('');
}
// Mathematical bold keeps TeX's vector/scalar distinction in plain text,
// including messages where inserting terminal styling is not allowed.
function boldLetter(ch) {
  const first = ch >= 'a' ? 'a' : 'A';
  const base = first === 'a' ? 0x1d41a : 0x1d400;
  return String.fromCodePoint(base + ch.charCodeAt(0) - first.charCodeAt(0));
}
const simple = (s) => /^(?:[a-zA-Zα-ωΑ-Ω𝐀-𝐳]|[0-9]+)$/u.test(s);
const largeOperator = /^[∑∏∫∬∭∮⋃⋂⋀⋁]$/;
const parens = (s) => (simple(s) ? s : `(${s})`);

// A single ASCII digit or letter cannot straddle two terminal cells. Use
// its fullwidth form only in a display stack with a double-width anchor.
function centerScript(text, size, wideAnchor) {
  if (wideAnchor && size % 2 === 0 && /^[a-zA-Z0-9]$/.test(text))
    text = String.fromCharCode(text.charCodeAt(0) + 0xfee0);
  return pad(text, size, 'center');
}

// Each stack occupies a single baseline slot. Nested expressions stay linear
// so each equation in an aligned display can use at most three rows.
function displayRows(parts, columns) {
  const rows = ['', '', ''];
  let used = 0;
  for (const part of parts) {
    const [top, middle, bottom, side] = typeof part === 'string' ? ['', part, ''] : part;
    const span = Math.max(width(top), width(bottom));
    const baseline = middle ?? rule(roundRule(span + 2));
    const size = side ? width(baseline) + span : Math.max(span, width(baseline));
    used += size;
    if (used > columns) return;
    if (side) {
      const offset = ' '.repeat(width(baseline));
      rows[0] += offset + pad(top, span);
      rows[1] += pad(baseline, size);
      rows[2] += offset + pad(bottom, span);
      continue;
    }
    const wideAnchor =
      middle == null ? width('─') === 2 : largeOperator.test(middle) && width(middle) === 2;
    rows[0] += centerScript(top, size, wideAnchor);
    rows[1] += pad(baseline, size, 'center');
    rows[2] += centerScript(bottom, size, wideAnchor);
  }
  return rows.map((line) => line.trimEnd()).filter(Boolean);
}

// This is also the allowlist before typesetting. Never pass arbitrary TeX,
// macros, resource references or unbounded environments to the SVG engine.
export function formula(source, columns = 0) {
  if (!source || source.length > 2048) return;
  if (
    source.length > 512 &&
    !/\\begin\{(?:aligned|gathered|align\*?|gather\*?|cases|array|split|multline\*?)\}/.test(source)
  )
    return;
  // Keep literal text together, including spaces. Outside it, skip only TeX whitespace.
  const lexemes = [
    ...source.matchAll(
      /\\text(?:rm|bf|it|tt|sf)?[ \t]*\{[^{}\\]*\}|\\(?:[a-zA-Z]+|[\\,;:!%{}|_$ ])|[^ \n\r\t]/gu,
    ),
  ];
  const tokens = lexemes.map(([token]) => token);
  let tex = source;
  let annotations = new Set();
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
  function literalGroup(open = '{', close = '}') {
    expect(open);
    const start = lexemes[i - 1].index + 1;
    let nested = 0;
    while (i < tokens.length) {
      if (tokens[i] === open && ++nested > 8) throw Error('too deep');
      if (tokens[i] === close && nested-- === 0) return source.slice(start, lexemes[i++].index);
      i++;
    }
    throw Error('unclosed argument');
  }
  function brackets(depth) {
    expect('[');
    const result = sequence(depth + 1);
    expect(']');
    return result.text;
  }
  function enclosed(depth, open) {
    expect(open);
    const parts = [sequence(depth + 1, false, true)];
    while (tokens[i] === ',') {
      i++;
      parts.push(sequence(depth + 1, false, true));
    }
    const close = tokens[i++];
    if (close !== ')' && close !== ']') throw Error('unmatched delimiter');
    // Only a two-endpoint interval may mix round and square delimiters.
    const expected = open === '(' ? ')' : ']';
    if (close !== expected && parts.length !== 2) throw Error('mismatched delimiter');
    return `${open}${parts.map((p) => p.text).join(',')}${close}`;
  }
  function environment(depth, slot) {
    expect('{');
    let name = '';
    while (/^[a-zA-Z]$/.test(tokens[i])) name += tokens[i++];
    if (tokens[i] === '*') name += tokens[i++];
    expect('}');
    const aligned = /^(?:aligned|gathered|align\*?|gather\*?|split|equation\*?|multline\*?)$/.test(name);
    const cases = name === 'cases';
    const rectangular = !aligned && !cases;
    const matrix = /^(?:[pbBvV]?matrix|smallmatrix)\*?$/.test(name);
    let cols;
    if (name === 'array') {
      expect('{');
      let spec = '';
      while (/^[lcr|]$/.test(tokens[i])) spec += tokens[i++];
      expect('}');
      cols = spec.replaceAll('|', '').length;
      if (!cols || cols > 8 || spec.length > 20) throw Error('invalid array columns');
    } else if (matrix && name.endsWith('*') && tokens[i] === '[') {
      i++;
      if (!/^[lcr]$/.test(tokens[i++])) throw Error('invalid matrix alignment');
      expect(']');
    } else if (!aligned && !cases && !matrix) throw Error('unsupported environment');
    const outerAnnotations = annotations;
    const rows = [],
      lines = [],
      grid = [];
    do {
      annotations = new Set();
      const row = [];
      do {
        if (row.length) i++;
        // A leading & aligns continuation lines against an empty left column.
        if (aligned && !row.length && tokens[i] === '&') row.push({ text: '' });
        else row.push(sequence(depth + 1, aligned && !!slot));
      } while (tokens[i] === '&');
      cols ??= row.length;
      if ((rectangular && row.length !== cols) || row.length > (cases ? 2 : 8) || rows.length >= 8)
        throw Error('invalid grid');
      const values = row.map((cell) => cell.text);
      if (rectangular) grid.push(values);
      const line = values.join(rectangular ? ', ' : ' ').trim();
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
    annotations = outerAnnotations;
    if (cases) {
      lines[0] = '{ ' + lines[0];
      lines[lines.length - 1] += ' }';
    }
    if (slot && !rectangular && lines.every((line) => width(line) <= columns)) slot.lines = lines;
    if (cases) return '{ ' + rows.join('; ') + ' }';
    if (/^[vV]matrix\*?$/.test(name)) {
      const bar = name[0] === 'v' ? '│' : '║';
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
  function color() {
    const model = tokens[i] === '[' ? literalGroup('[', ']').trim() : 'named';
    const value = literalGroup().trim();
    if (model === 'named' || !model) {
      if (!/^(?:[a-z]{1,32}|#[\da-f]{3}(?:[\da-f]{3})?)$/i.test(value)) throw Error('invalid color');
      return;
    }
    if (!['rgb', 'RGB', 'gray'].includes(model)) throw Error('unsupported color model');
    const components = value.split(',').map((part) => part.trim());
    const max = model === 'RGB' ? 255 : 1;
    const number = model === 'RGB' ? /^\d{1,3}$/ : /^(?:\d+(?:\.\d*)?|\.\d+)$/;
    if (
      components.length !== (model === 'gray' ? 1 : 3) ||
      components.some((part) => !number.test(part) || Number(part) > max)
    )
      throw Error('invalid color components');
  }
  function extended(depth, token) {
    switch (token) {
      case '\\xrightarrow':
      case '\\xleftarrow': {
        const below = tokens[i] === '[' ? brackets(depth) : '';
        const above = argument(depth).text;
        const arrow = token === '\\xrightarrow' ? '→' : '←';
        return ' ' + arrow + '^(' + above + ')' + (below ? '_(' + below + ')' : '') + ' ';
      }
      case '\\overrightarrow':
      case '\\overleftarrow':
        return (token === '\\overrightarrow' ? '→' : '←') + '(' + argument(depth).text + ')';
      case '\\overset':
      case '\\underset':
      case '\\stackrel': {
        const note = argument(depth).text;
        const base = argument(depth).text;
        const annotated = base + (token === '\\underset' ? '_(' : '^(') + note + ')';
        return /^[=<>≤≥≈≠→←]$/.test(base) ? ' ' + annotated + ' ' : annotated;
      }
      case '\\substack': {
        expect('{');
        const rows = [sequence(depth + 1).text];
        while (tokens[i] === '\\\\') {
          if (rows.length === 8) throw Error('too many stacked rows');
          i++;
          rows.push(sequence(depth + 1).text);
        }
        expect('}');
        return rows.join('; ');
      }
      case '\\cancel':
        return 'cancel(' + argument(depth).text + ')';
      case '\\color':
      case '\\textcolor':
        color();
        return token === '\\textcolor' ? argument(depth).text : '';
      case '\\tag': {
        if (annotations.has(token)) throw Error('duplicate tag');
        annotations.add(token);
        const star = tokens[i] === '*';
        if (star) i++;
        const tag = group(depth).text;
        return star ? ' ' + tag : ' (' + tag + ')';
      }
      case '\\label':
        if (annotations.has(token)) throw Error('duplicate label');
        annotations.add(token);
        if (!/^[\w.:/-]{1,80}$/.test(literalGroup().trim())) throw Error('invalid label');
        return '';
      case '\\ce': {
        // mhchem parses its own notation. Keep spaces and braces, and reject embedded TeX macros.
        const chemistry = literalGroup().trim();
        if (!/^[\w\s^+*/=<>.,:;!?'"|()[\]{}-]+$/u.test(chemistry))
          throw Error('invalid chemical notation');
        return chemistry.replaceAll('<=>', '⇌').replaceAll('->', '→').replaceAll('<-', '←');
      }
      case '\\fbox': {
        const text = literalGroup().trim();
        if (!text || /[\\{}$%#&_^~\p{C}\p{Zl}\p{Zp}]/u.test(text)) throw Error('invalid box text');
        return '【' + text + '】';
      }
      case '\\phantom':
        argument(depth);
        return ' ';
      case '\\hspace': {
        const dimension = /^([+-]?(?:\d{1,2}(?:\.\d+)?|\.\d+))\s*(?:em|ex|pt|pc|px|in|cm|mm|mu)$/.exec(
          literalGroup().trim(),
        );
        if (!dimension || Math.abs(Number(dimension[1])) > 24) throw Error('invalid spacing');
        return ' ';
      }
      default:
        return undefined;
    }
  }
  function atom(depth, slot) {
    if (tokens[i] === '{') return parens(group(depth).text);
    if (tokens[i] === '(' || tokens[i] === '[') return enclosed(depth, tokens[i]);
    const t = tokens[i++];
    if (!t || /^(?:[}&_^]|\\\\|\\end)$/.test(t)) throw Error('expected symbol');
    if (largeOperator.test(symbols.get(t.slice(1))) || /^\\(?:begin|boxed|lim|limsup|liminf)$/.test(t))
      complex = true;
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
    if (/^\\(?:mathrm|mathbf|mathbb|mathcal|mathfrak|mathsf|mathtt|mathit|boldsymbol)$/.test(t)) {
      const { text } = argument(depth);
      if (t !== '\\mathrm' && t !== '\\mathit') complex = true;
      if (t === '\\mathbf' && /^[A-Za-z]+$/.test(text)) return [...text].map(boldLetter).join('');
      if (t === '\\mathbb' && /^[RNZQCEPH]+$/.test(text))
        return [...text].map((ch) => blackboard[ch]).join('');
      return text;
    }
    if (t === '\\operatorname') {
      if (tokens[i] === '*') i++;
      complex = true;
      return group(depth).text;
    }
    if (t === '\\pmod') return ` (mod ${argument(depth).text})`;
    const extendedText = extended(depth, t);
    if (extendedText !== undefined) {
      complex = true;
      return extendedText;
    }
    const accent = accents.get(t.slice(1));
    if (accent) {
      complex = true;
      const { text } = argument(depth);
      return [...text].length === 1 ? text + accent : `${t.slice(1)}(${text})`;
    }
    if (t === '\\underbrace' || t === '\\overbrace') {
      complex = true;
      return parens(argument(depth).text);
    }
    if (/^\\(?:left|right|[bB]igg?[lr]?)$/.test(t)) {
      const delimiter = tokens[i++];
      if (delimiter === '.') return '';
      if (['(', ')', '[', ']', '|'].includes(delimiter)) return delimiter;
      if (!/^\\(?:[{}|]|[lr](?:angle|floor|ceil))$/.test(delimiter)) throw Error('invalid delimiter');
      return symbols.get(delimiter.slice(1));
    }
    if (t === '\\!' || /^\\(?:display|text|script)style$/.test(t)) return '';
    if (t === '\\sqrt') {
      complex = true;
      const root = tokens[i] === '[' ? brackets(depth) : '';
      const body = parens(argument(depth).text);
      if (root === '3') return `∛${body}`;
      if (root === '4') return `∜${body}`;
      return `${root && (script('^', root) || parens(root))}√${body}`;
    }
    if (/^\\[dt]?binom$/.test(t)) {
      complex = true;
      return `binom(${argument(depth).text}, ${argument(depth).text})`;
    }
    if (/^\\[dtc]?frac$/.test(t)) {
      complex = true;
      if (t === '\\cfrac' && tokens[i] === '[') {
        i++;
        if (!/^[lrc]$/.test(tokens[i++])) throw Error('invalid fraction alignment');
        expect(']');
      }
      const a = argument(depth),
        b = argument(depth);
      if (slot) slot.stack = [a.text, null, b.text];
      const ratio = `${a.additive ? parens(a.text) : a.text} / ${parens(b.text)}`;
      // Keep the fraction together when the next atom multiplies or raises it.
      const next = tokens[i];
      return next &&
        ![
          '}',
          ')',
          ']',
          '+',
          '-',
          '=',
          ',',
          '&',
          '\\\\',
          '\\end',
          '\\pm',
          '\\right',
          '\\tag',
          '\\label',
        ].includes(next)
        ? `(${ratio})`
        : ratio;
    }
    if (!t.startsWith('\\') && !/^[a-zA-Z0-9+\-*/=<>.,:;!|']$/.test(t)) throw Error('invalid character');
    const label = t.startsWith('\\') ? symbols.get(t.slice(1)) : t;
    if (!label) throw Error('unknown symbol');
    return label === '*' ? '·' : label;
  }
  function sequence(depth, display = false, stopOnComma = false) {
    if (depth > 8) throw Error('too deep');
    const parts = [];
    let offset = 0;
    let text = '',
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
    while (
      i < tokens.length &&
      !['}', ')', ']', '&', '\\\\', '\\end'].includes(tokens[i]) &&
      !(stopOnComma && !fences && tokens[i] === ',')
    ) {
      const token = tokens[i];
      const starred = token === '\\operatorname' && tokens[i + 1] === '*';
      const start = text.length;
      const slot = display ? {} : undefined;
      if (token === '\\left' && ++fences > 8) throw Error('too many delimiters');
      if (token === '\\right' && --fences < 0) throw Error('unmatched delimiter');
      const a = atom(depth, slot);
      const large = largeOperator.test(a);
      if (slot?.lines && !start && !fences && (i === tokens.length || tokens[i] === '}'))
        return { text: a, rows: slot.lines };
      const relation = token === '\\mid' || /^[=<>≤≥≈≠→∤∥⊥∈∉∋⊂⊃⊆⊇⟹⟺⇒⇐⇔←↔↦∝≡≅∼≃≪≫⊨⊢]$/.test(a);
      const sign = /^[+\-±∓]$/.test(a);
      const operator = relation || sign || /^[×·÷/∪∩∖⊗⊕⊙⋆∗∘∧∨]$/.test(a) || token === '\\bmod';
      if (!fences && (relation || sign || /^[∪∩∖∧∨]$/.test(a))) additive = true;
      const unary = sign && (!text || /[ (]$/.test(text));
      if (/^[∀∃∄]$/.test(a)) text += ` ${a} `;
      else text += operator && !unary ? ` ${a} ` : a;
      const indices = new Map();
      const limits = display && large && tokens[i] !== '\\nolimits';
      // Integral scripts follow the sign on the right unless TeX explicitly
      // requests stacked limits. Sums and products keep centered limits.
      const side = /^[∫∬∭∮]$/.test(a) && tokens[i] !== '\\limits';
      if (
        (large || starred || /^\\(?:lim|limsup|liminf|max|min|sup|inf)$/.test(token)) &&
        (tokens[i] === '\\limits' || tokens[i] === '\\nolimits')
      )
        i++;
      while (tokens[i] === '^' || tokens[i] === '_') {
        const type = tokens[i++];
        if (indices.has(type)) throw Error('duplicate script');
        indices.set(type, tokens[i] === '{' ? group(depth).text : atom(depth));
      }
      // Adjacent Unicode scripts make the upper bound look like an exponent
      // on the lower bound. Use a single range in linear text instead.
      if (indices.size === 2 && large) {
        text += `(${indices.get('_')}…${indices.get('^')}) `;
        if (limits)
          stack(start, text.length - 1, [
            indices.get('^'),
            a,
            indices.get('_').replace(' = ', '='),
            side,
          ]);
        continue;
      }
      // A power on a fraction applies to the whole ratio, not its numerator.
      if (slot?.stack && !indices.size) stack(start, text.length, slot.stack);
      for (const [type, value] of indices) {
        const raised = script(type, value);
        if (raised) text += raised;
        else {
          complex = true;
          if (a === 'e' && type === '^' && indices.size === 1)
            text = text.slice(0, start) + `exp(${value})`;
          else text += type + parens(value);
        }
      }
      if (limits && indices.size === 1)
        stack(start, text.length, [
          indices.get('^') ?? '',
          a,
          indices.get('_')?.replace(' = ', '=') ?? '',
          side,
        ]);
      if (
        large ||
        ((operators.has(token.slice(1)) || token === '\\operatorname') &&
          !['(', '[', '\\left'].includes(tokens[i]))
      )
        text += ' ';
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
