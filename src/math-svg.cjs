// Loaded only on the first complex display equation in a graphics session.
const path = require('node:path');
const { mathjax } = require('@mathjax/src/js/mathjax.js');
const mathjaxRoot = path.dirname(require.resolve('@mathjax/src/js/mathjax.js'));
mathjax.asyncLoad = (name) => require(name.startsWith('.') ? path.resolve(mathjaxRoot, name) : name);
mathjax.asyncIsSynchronous = true;
const { TeX } = require('@mathjax/src/js/input/tex.js');
const { SVG } = require('@mathjax/src/js/output/svg.js');
const { liteAdaptor } = require('@mathjax/src/js/adaptors/liteAdaptor.js');
const { RegisterHTMLHandler } = require('@mathjax/src/js/handlers/html.js');
require('@mathjax/src/js/input/tex/ams/AmsConfiguration.js');
require('@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js');
require('@mathjax/src/js/input/tex/cancel/CancelConfiguration.js');
require('@mathjax/src/js/input/tex/color/ColorConfiguration.js');
require('@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js');
require('@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js');
const { MathJaxMhchemFontExtension } = require('@mathjax/mathjax-mhchem-font-extension/js/svg.js');

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const input = new TeX({
  packages: ['base', 'ams', 'boldsymbol', 'cancel', 'color', 'mathtools', 'mhchem'],
  formatError(_jax, error) {
    throw error;
  },
});
const output = new SVG({ fontCache: 'none' });
output.addExtension(MathJaxMhchemFontExtension);
const doc = mathjax.document('', { InputJax: input, OutputJax: output });

// Only called after formula() has validated the complete input. MathJax uses
// 1000 SVG units per em. Leave a small ink margin, not a card around the math.
module.exports = function typeset(source, theme, text) {
  // AMS uses an omitted alignment for centered continued fractions.
  source = source.replace(/\\cfrac\s*\[\s*c\s*\]/g, '\\cfrac ');
  // Each source is rendered independently, including its equation labels.
  input.reset();
  const node = adaptor.firstChild(doc.convert(source, { display: true }));
  const relativeBox = adaptor.getAttribute(node, 'data-mjx-viewBox');
  const box = adaptor.getAttribute(node, 'viewBox') || relativeBox;
  if (!box) return;
  const [x, y, w, h] = box.split(/\s+/).map(Number);
  if (!(w > 0 && h > 0 && w < 80000 && h < 32000)) return;
  const fontSize = 20;
  const width = Math.ceil(((w + 300) * fontSize) / 1000);
  const height = Math.ceil(((h + 300) * fontSize) / 1000);
  if (relativeBox) {
    // Tagged equations use a browser viewport with two nested SVGs. Give both
    // a fixed viewport at MathJax's minimum width for standalone rasterization.
    const transform = adaptor.getAttribute(adaptor.firstChild(node), 'transform');
    const scale = Number(/^scale\(([\d.]+),-/.exec(transform)?.[1]);
    if (!(scale > 0)) return;
    adaptor.removeAttribute(node, 'style');
    adaptor.removeAttribute(node, 'data-mjx-viewBox');
    for (const part of adaptor.tags(node, 'svg')) {
      if (part === node) continue;
      adaptor.setAttribute(part, 'width', (w * scale).toFixed(4));
      adaptor.setAttribute(part, 'height', (h * scale).toFixed(4));
      adaptor.setAttribute(part, 'overflow', 'visible');
    }
    adaptor.setAttribute(
      node,
      'viewBox',
      [-150, -150, w + 300, h + 300].map((value) => (value * scale).toFixed(4)).join(' '),
    );
  } else {
    adaptor.setAttribute(node, 'viewBox', `${x - 150} ${y - 150} ${w + 300} ${h + 300}`);
  }
  adaptor.setAttribute(node, 'width', String(width));
  adaptor.setAttribute(node, 'height', String(height));
  const svg = adaptor
    .serializeXML(node)
    .replaceAll('currentColor', theme.fg)
    .replace(/<text\b[^>]*\bdata-id-align="true"[^>]*\/>/g, '')
    .replace(/(<text\b[^>]*\bfont-family=)"serif"/g, '$1"sans-serif"');
  if (
    !svg.includes('<path') ||
    svg.includes('data-mml-node="merror"') ||
    /<(?:image|use|foreignObject|script|style)\b|\bhref\s*=|url\(|<!/i.test(svg)
  )
    return;
  const hasText = /<text\b/.test(svg);
  const colored = /\\(?:textcolor|color)\b/.test(source);
  return { svg, width, height, fontSize, text, ink: theme.fg, hasText, colored };
};
