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

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const doc = mathjax.document('', {
  InputJax: new TeX({
    packages: ['base', 'ams', 'boldsymbol'],
    formatError(_jax, error) {
      throw error;
    },
  }),
  OutputJax: new SVG({ fontCache: 'none' }),
});

// Only called after formula() has validated the complete input. MathJax uses
// 1000 SVG units per em. Leave a small ink margin, not a card around the math.
module.exports = function typeset(source, theme, text) {
  // AMS uses an omitted alignment for centered continued fractions.
  source = source.replace(/\\cfrac\s*\[\s*c\s*\]/g, '\\cfrac ');
  const node = adaptor.firstChild(doc.convert(source, { display: true }));
  const [x, y, w, h] = adaptor.getAttribute(node, 'viewBox').split(/\s+/).map(Number);
  if (!(w > 0 && h > 0 && w < 80000 && h < 32000)) return;
  const fontSize = 20;
  const width = Math.ceil(((w + 300) * fontSize) / 1000);
  const height = Math.ceil(((h + 300) * fontSize) / 1000);
  adaptor.setAttribute(node, 'viewBox', `${x - 150} ${y - 150} ${w + 300} ${h + 300}`);
  adaptor.setAttribute(node, 'width', String(width));
  adaptor.setAttribute(node, 'height', String(height));
  const svg = adaptor
    .serializeXML(node)
    .replaceAll('currentColor', theme.fg)
    .replace(/(<text\b[^>]*\bfont-family=)"serif"/g, '$1"sans-serif"');
  if (
    !svg.includes('<path') ||
    svg.includes('data-mml-node="merror"') ||
    /<(?:image|use|foreignObject|script|style)\b|\bhref\s*=|url\(|<!/i.test(svg)
  )
    return;
  const hasText = /<text\b/.test(svg);
  return { svg, width, height, fontSize, text, ink: theme.fg, hasText };
};
