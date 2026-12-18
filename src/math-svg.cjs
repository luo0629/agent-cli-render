// Loaded only on the first complex display equation in a graphics session.
const { mathjax } = require('@mathjax/src/js/mathjax.js');
const { TeX } = require('@mathjax/src/js/input/tex.js');
const { SVG } = require('@mathjax/src/js/output/svg.js');
const { liteAdaptor } = require('@mathjax/src/js/adaptors/liteAdaptor.js');
const { RegisterHTMLHandler } = require('@mathjax/src/js/handlers/html.js');
require('@mathjax/src/js/input/tex/ams/AmsConfiguration.js');

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const doc = mathjax.document('', {
  InputJax: new TeX({
    packages: ['base', 'ams'],
    formatError(_jax, error) {
      throw error;
    },
  }),
  OutputJax: new SVG({ fontCache: 'none' }),
});

// Only called after formula() has validated the complete input. MathJax uses
// 1000 SVG units per em. Leave a small ink margin, not a card around the math.
module.exports = function typeset(source, theme, text) {
  const node = adaptor.firstChild(doc.convert(source, { display: true }));
  const [x, y, w, h] = adaptor.getAttribute(node, 'viewBox').split(/\s+/).map(Number);
  if (!(w > 0 && h > 0 && w < 80000 && h < 32000)) return;
  const fontSize = 20;
  const width = Math.ceil(((w + 300) * fontSize) / 1000);
  const height = Math.ceil(((h + 300) * fontSize) / 1000);
  adaptor.setAttribute(node, 'viewBox', `${x - 150} ${y - 150} ${w + 300} ${h + 300}`);
  adaptor.setAttribute(node, 'width', String(width));
  adaptor.setAttribute(node, 'height', String(height));
  const svg = adaptor.outerHTML(node).replaceAll('currentColor', theme.fg);
  if (!svg.includes('<path') || /<text|data-mml-node="merror"/.test(svg)) return;
  return { svg, width, height, fontSize, text, ink: theme.fg };
};
