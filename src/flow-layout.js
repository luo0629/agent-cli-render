// ELK can break several retry loops by placing the initial steps below the
// decisions. For a flat, single-entry chart, route DFS back edges as forward
// links for layout only, then restore their labels, points and arrow direction.
const shapes = new Map([
  ['rectangle', ['[', ']']],
  ['rounded', ['(', ')']],
  ['stadium', ['([', '])']],
  ['diamond', ['{', '}']],
]);
export function retryLayout(graph, svg, render) {
  if (!['TD', 'TB'].includes(graph.direction) || graph.subgraphs.length || graph.linkStyles.size)
    return svg;
  const nodes = [...graph.nodes.values()];
  const roots = nodes.filter((n) => !graph.edges.some((e) => e.target === n.id));
  if (roots.length !== 1) return svg;
  const first = roots[0].id;
  const positions = new Map(
    [...svg.matchAll(/<g class="node" data-id="([\w-]+)"[^>]*>\s*<rect [^>]*?y="([\d.]+)"/g)].map(
      (m) => [m[1], +m[2]],
    ),
  );
  if (!(positions.get(first) > 60)) return svg;
  const lines = ['flowchart TD'];
  for (const n of nodes) {
    const pair = shapes.get(n.shape);
    if (!pair || !/^\w+$/.test(n.id) || !/^[\p{L}\p{N} ,，.。_?？!！-]+$/u.test(n.label)) return svg;
    lines.push(n.id + pair[0] + n.label + pair[1]);
  }
  const visiting = new Set(),
    seen = new Set(),
    back = new Set();
  function visit(id) {
    visiting.add(id);
    seen.add(id);
    for (const e of graph.edges) {
      if (e.source !== id) continue;
      if (visiting.has(e.target)) back.add(e);
      else if (!seen.has(e.target)) visit(e.target);
    }
    visiting.delete(id);
  }
  visit(first);
  if (!back.size || seen.size !== nodes.length) return svg;
  const reversed = new Set(),
    pairs = new Set();
  for (const e of graph.edges) {
    if (
      !e.hasArrowEnd ||
      e.hasArrowStart ||
      e.style !== 'solid' ||
      e.source === e.target ||
      (e.label && !/^[\p{L}\p{N} _?？-]+$/u.test(e.label))
    )
      return svg;
    const [a, b] = back.has(e) ? [e.target, e.source] : [e.source, e.target];
    const key = a + ':' + b;
    if (pairs.has(key)) return svg;
    pairs.add(key);
    if (back.has(e)) reversed.add(key);
    lines.push(`${a} -->${e.label ? '|' + e.label + '|' : ''} ${b}`);
  }
  let restored = 0;
  const result = render(lines.join('\n')).replace(
    /<(polyline|g) class="(edge|edge-label)" data-from="(\w+)" data-to="(\w+)"[^>]*>/g,
    (tag, element, kind, a, b) => {
      if (!reversed.has(a + ':' + b)) return tag;
      tag = tag.replace(`data-from="${a}" data-to="${b}"`, `data-from="${b}" data-to="${a}"`);
      if (kind === 'edge-label') return tag;
      return tag.replace(/points="([\d., -]+)"/, (_, pts) => {
        restored++;
        return `points="${pts.trim().split(/\s+/).reverse().join(' ')}"`;
      });
    },
  );
  return restored === back.size &&
    result.split('class="edge"').length === graph.edges.length + 1 &&
    result.split('class="node"').length === nodes.length + 1
    ? result
    : svg;
}
