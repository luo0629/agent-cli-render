import { fenced, panel, width } from './cells.js';
// Small, offline display-math subset. No macro expansion or resource loading.
// An unsupported token cancels the entire conversion, preserving the source.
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
    partial: '∂',
    sin: 'sin',
    cos: 'cos',
    tan: 'tan',
    log: 'log',
    ln: 'ln',
  }),
);
const move = (box, x, y, scale = 1) =>
  `<g transform="translate(${x} ${y}) scale(${scale})">${box.svg}</g>`;
const superscripts = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ';
const subscripts = '₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₙᵢₖₓ';
function scriptText(type, text) {
  const alphabet = type === '^' ? superscripts : subscripts;
  const chars = [...text].map((ch) => alphabet['0123456789+-=()nikx'.indexOf(ch)]);
  return chars.every(Boolean) ? chars.join('') : `${type}(${text})`;
}
const parens = (text) => (/^(?:[a-zA-Z]|[0-9]+)$/.test(text) ? text : `(${text})`);
export function formula(source, theme = { fg: 'currentColor' }) {
  if (!source || source.length > 512 || /[^a-zA-Z0-9+\-*/=.,():|^_{}\\ \n\r]/.test(source)) return;
  const tokens = source.match(/\\[a-zA-Z]+|\S/g) ?? [];
  let i = 0;
  function group(depth) {
    if (tokens[i++] !== '{') throw Error('expected group');
    const result = sequence(depth + 1);
    if (tokens[i++] !== '}') throw Error('missing brace');
    return result;
  }
  function atom(depth) {
    if (tokens[i] === '{') {
      const a = group(depth);
      return { ...a, text: parens(a.text) };
    }
    const t = tokens[i++];
    if (t === '\\boxed') {
      const a = group(depth);
      return {
        w: a.w + 16,
        up: a.up + 8,
        down: a.down + 8,
        text: `【${a.text}】`,
        svg:
          `<rect x="0" y="${-a.up - 8}" width="${a.w + 16}" height="${a.up + a.down + 16}" fill="none" stroke="${theme.fg}"/>` +
          move(a, 8, 0),
      };
    }
    if (t === '\\frac') {
      const a = group(depth),
        b = group(depth),
        w = Math.max(a.w, b.w) + 8;
      return {
        w,
        text: `${parens(a.text)}/${parens(b.text)}`,
        up: a.up + a.down + 10,
        down: b.up + b.down + 2,
        svg:
          move(a, (w - a.w) / 2, -a.down - 9) +
          `<path d="M0 -5 H${w}" stroke="${theme.fg}"/>` +
          move(b, (w - b.w) / 2, b.up - 1),
      };
    }
    if (t === '\\sqrt') {
      const a = group(depth);
      return {
        text: `√(${a.text})`,
        w: a.w + 22,
        up: a.up + 4,
        down: a.down,
        svg:
          `<path d="M1 -6 L5 -7 L10 ${a.down - 1} L17 ${-a.up - 3} H${a.w + 21}" fill="none" stroke="${theme.fg}"/>` +
          move(a, 20, 0),
      };
    }
    if (!t || /^[}_^]$/.test(t)) throw Error('expected symbol');
    const label = t.startsWith('\\') ? symbols.get(t.slice(1)) : t;
    if (!label) throw Error('unknown symbol');
    const w = label.length > 1 ? label.length * 11 : /[+×=∑∏→±]/.test(label) ? 20 : 13;
    return {
      w,
      text: label,
      up: 17,
      down: 6,
      svg: `<text x="${w / 2}" y="0" text-anchor="middle">${label}</text>`,
    };
  }
  function sequence(depth) {
    if (depth > 8) throw Error('too deep');
    let w = 0,
      up = 0,
      down = 0,
      text = '',
      svg = '';
    // All outer formulas are display math already.
    if (tokens[i] === '\\displaystyle') i++;
    while (i < tokens.length && tokens[i] !== '}') {
      const a = atom(depth);
      text += a.text;
      const limits = a.text === '∑' || a.text === '∏';
      const scripts = new Map();
      while (tokens[i] === '^' || tokens[i] === '_') {
        const type = tokens[i++];
        if (scripts.has(type)) throw Error('duplicate script');
        const script = tokens[i] === '{' ? group(depth) : atom(depth);
        scripts.set(type, script);
        text += scriptText(type, script.text);
      }
      const extra = Math.max(0, ...[...scripts.values()].map((script) => script.w * 0.68));
      const span = limits ? Math.max(a.w, extra) : a.w;
      svg += move(a, w + (span - a.w) / 2, 0);
      up = Math.max(up, a.up);
      down = Math.max(down, a.down);
      for (const [type, script] of scripts) {
        const x = limits ? w + (span - script.w * 0.68) / 2 : w + a.w;
        const y =
          type === '^'
            ? -a.up + (limits ? -1 : 7) - script.down * 0.68
            : a.down + (limits ? 1 : -6) + script.up * 0.68;
        svg += move(script, x, y, 0.68);
        up = Math.max(up, script.up * 0.68 - y);
        down = Math.max(down, script.down * 0.68 + y);
      }
      if (limits) text += ' ';
      w += limits ? span + 5 : span + extra;
    }
    if (!w) throw Error('empty expression');
    return { w, up, down, svg, text };
  }
  try {
    const box = sequence(0);
    if (i !== tokens.length || box.w > 1400) return;
    const width = Math.ceil(box.w + 22),
      height = Math.ceil(box.up + box.down + 20);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="sans-serif" font-size="18" fill="${theme.fg}">${move(box, 11, box.up + 10)}</svg>`;
    return {
      svg,
      width,
      height,
      text: box.text.replaceAll('=', ' = '),
      fontSize: 16,
      background: theme.bg,
    };
  } catch {
    return;
  }
}

// Use exactly the same bounded grammar for image and character output.
export function textFormula(source, columns) {
  const text = formula(source)?.text;
  if (!text) return;
  const boxed = /^【([^【】]+)】$/.exec(text)?.[1];
  if (boxed && width(boxed) + 4 <= columns) return fenced(panel([boxed], width(boxed)));
  if (width(text) <= columns) return fenced([text]);
}
