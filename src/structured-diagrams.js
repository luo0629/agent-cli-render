import { wrap } from './cells.js';

const decimal = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?';
const numeric = new RegExp('^' + decimal + '$', 'i');
const number = (value) => (numeric.test(value) && Number.isFinite(Number(value)) ? Number(value) : NaN);
const label = (value) => value.trim().replace(/^"([\s\S]*)"$/, '$1');
const id = String.raw`[\p{L}\p{N}_][\p{L}\p{N}_./-]*`;
const labeled = new RegExp('^(' + id + ')?\\[(.*)\\]$', 'u');

function journey(rows, add) {
  let section = false;
  let tasks = 0;
  for (const row of rows) {
    const heading = /^section\s+(.+)$/.exec(row);
    if (heading) {
      add(heading[1]);
      section = true;
      continue;
    }
    const task = /^(.+?)\s*:\s*([1-5])(?:\s*:\s*(.+))?$/.exec(row);
    if (!task) return false;
    const [, name, score, actors] = task;
    add('• ' + name + '  [' + score + '/5]' + (actors ? '  ·  ' + actors : ''), section ? 1 : 0);
    tasks++;
  }
  return tasks > 0;
}

function timeline(rows, add) {
  let section = false;
  let hasPeriod = false;
  let periods = 0;
  for (const row of rows) {
    const heading = /^section\s+(.+)$/.exec(row);
    if (heading) {
      add(heading[1]);
      section = true;
      hasPeriod = false;
      continue;
    }
    const [period, ...events] = row.split(/\s*:\s*/);
    if (period) {
      add('● ' + period, section ? 1 : 0);
      hasPeriod = true;
      periods++;
    }
    if (!hasPeriod || events.some((event) => !event)) return false;
    for (const event of events) add('• ' + event, section ? 2 : 1);
  }
  return periods > 0;
}

function gitProperties(value, keys) {
  const properties = new Map();
  let rest = value.trim();
  while (rest) {
    const match = /^(\w+)\s*:\s*("(?:[^"\\]|\\.)*"|[^\s"]+)\s*/.exec(rest);
    if (!match || !keys.includes(match[1]) || properties.has(match[1])) return null;
    properties.set(match[1], label(match[2]).replace(/\\(["\\])/g, '$1'));
    rest = rest.slice(match[0].length);
  }
  return properties;
}

function gitGraph(rows, add, main) {
  const branches = new Set([main]);
  const commits = new Set();
  let branch = main;
  let revision = 0;
  const branchName = /^("(?:[^"\\]|\\.)*"|[^"\s:]+)\s*(.*)$/;
  for (const row of rows) {
    const match = /^(branch|checkout|switch|merge|cherry-pick|commit)(?:\s+(.*))?$/.exec(row);
    if (!match) return false;
    const [, command, rest = ''] = match;
    if (command === 'branch' || command === 'checkout' || command === 'switch' || command === 'merge') {
      const target = branchName.exec(rest);
      if (!target) return false;
      const name = label(target[1]);
      const options = gitProperties(
        target[2],
        command === 'branch' ? ['order'] : command === 'merge' ? ['id', 'tag', 'type'] : [],
      );
      if (!options || !name) return false;
      if (command === 'branch') {
        if (branches.has(name) || (options.has('order') && !/^\d+$/.test(options.get('order'))))
          return false;
        add(branch + ' ──↳ ' + name + ' (branch)');
        branches.add(name);
      } else {
        if (!branches.has(name)) return false;
        if (command === 'merge') {
          if (branch === name) return false;
          if (options.has('id')) commits.add(options.get('id'));
          add(name + ' ──→ ' + branch + ' (merge)' + describeRevision(options));
        }
      }
      if (command !== 'merge') branch = name;
    } else {
      const options = gitProperties(
        rest,
        command === 'commit' ? ['id', 'tag', 'type'] : ['id', 'parent', 'tag'],
      );
      if (!options) return false;
      const commit = options.get('id');
      if (command === 'cherry-pick') {
        if (
          !commit ||
          !commits.has(commit) ||
          (options.has('parent') && !commits.has(options.get('parent')))
        )
          return false;
        add(branch + '  ◈  ' + commit + ' (cherry-pick)' + describeRevision(options, false));
      } else {
        revision++;
        if (commit) commits.add(commit);
        add(branch + '  ●  ' + (commit || '#' + revision) + describeRevision(options, false));
      }
    }
  }
  return revision > 0;
}

function describeRevision(options, includeId = true) {
  const details = [
    includeId && options.get('id'),
    options.get('tag'),
    options.get('parent') && 'parent ' + options.get('parent'),
    ['REVERSE', 'HIGHLIGHT'].includes(options.get('type')) && options.get('type').toLowerCase(),
  ].filter(Boolean);
  return details.length ? '  ·  ' + details.join('  ·  ') : '';
}

function quadrant(rows, add) {
  const groups = [[], [], [], []];
  const headings = new Map();
  let content = false;
  for (const row of rows) {
    const axis = /^([xy])-axis\s+(.+?)(?:\s*-->\s*(.+))?$/.exec(row);
    const heading = /^quadrant-([1-4])\s+(.+)$/.exec(row);
    if (axis) {
      const [, key, start, end] = axis;
      add(key.toUpperCase() + '  ' + label(start) + (end ? ' → ' + label(end) : ''));
      content = true;
    } else if (heading) {
      headings.set(Number(heading[1]), label(heading[2]));
      content = true;
    } else if (!/^classDef\s+\S+\s+.+$/.test(row)) {
      const point = /^(.+?)\s*:\s*\[\s*([^,]+),\s*([^\]]+)\](?:\s+.+)?$/.exec(row);
      if (!point) return false;
      const [, name, x, y] = point.map((part) => part.trim());
      const px = number(x);
      const py = number(y);
      if (!(px >= 0 && px <= 1 && py >= 0 && py <= 1)) return false;
      const group = py >= 0.5 ? (px >= 0.5 ? 1 : 2) : px >= 0.5 ? 4 : 3;
      groups[group - 1].push(label(name.replace(/:::[^:\s]+$/, '')) + '  (' + x + ', ' + y + ')');
      content = true;
    }
  }
  for (const [i, points] of groups.entries()) {
    const heading = headings.get(i + 1);
    if (!heading && !points.length) continue;
    add('Q' + (i + 1) + (heading ? '  ' + heading : ''));
    for (const point of points) add('• ' + point, 1);
  }
  return content;
}

function sankey(rows, add) {
  const field = '("(?:[^"]|"")*"|[^",]+)';
  const edge = new RegExp(
    '^\\s*' + field + '\\s*,\\s*' + field + '\\s*,\\s*(' + decimal + ')\\s*$',
    'i',
  );
  const values = new Map();
  const csvLabel = (value) => label(value).replace(/""/g, '"').trim();
  for (const row of rows) {
    const match = edge.exec(row);
    if (!match) return false;
    const [, from, to, raw] = match;
    const source = csvLabel(from);
    const target = csvLabel(to);
    const magnitude = number(raw);
    if (!source || !target || !(magnitude >= 0)) return false;
    if (!values.has(source)) values.set(source, []);
    values.get(source).push([target, raw]);
  }
  for (const [source, targets] of values) {
    add(source);
    for (const [target, amount] of targets) add('→ ' + target + '  ·  ' + amount, 1);
  }
  return values.size > 0;
}

function kanban(rows, add) {
  let lane = false;
  const nesting = (row) => row.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length;
  const base = Math.min(...rows.map(nesting));
  for (const raw of rows) {
    const [row, metadata] = raw.trim().split(/\s*@\{\s*(?=[\s\S]*\}\s*$)/);
    const match = labeled.exec(row);
    if (!match && /[\[\]{}]/.test(row)) return false;
    const name = label(match ? match[2] : row);
    if (!name) return false;
    if (nesting(raw) === base) {
      if (metadata) return false;
      add(name);
      lane = true;
    } else {
      if (!lane) return false;
      add('• ' + name, 1);
      if (metadata) add(label(metadata.replace(/\s*\}\s*$/, '')), 2);
    }
  }
  return lane;
}

function architecture(rows, add) {
  const nodes = new Map();
  const edges = [];
  const declarations = new RegExp(
    '^(group|service|junction)\\s+(' +
      id +
      ')(?:\\(([^)]+)\\))?(?:\\[(.+)\\])?(?:\\s+in\\s+(' +
      id +
      '))?$',
    'u',
  );
  const links = new RegExp(
    '^(' + id + ')(?:\\{group\\})?:[TBLR]\\s*(<)?--(>)?\\s*[TBLR]:(' + id + ')(?:\\{group\\})?$',
    'u',
  );
  for (const row of rows) {
    const node = declarations.exec(row.trim());
    const link = links.exec(row.trim());
    if (node) {
      const [, type, name, icon, title, parent] = node;
      if (nodes.has(name)) return false;
      nodes.set(name, { type, name: title ? label(title) : name, icon, parent, children: [] });
    } else if (link) {
      edges.push(link.slice(1));
    } else if (!/^align\s+(?:row|column)\s+\S+(?:\s+\S+)+$/.test(row)) return false;
  }

  const roots = [];
  for (const node of nodes.values()) {
    if (!node.parent) roots.push(node);
    else {
      const parent = nodes.get(node.parent);
      if (!parent || parent.type !== 'group') return false;
      parent.children.push(node);
    }
  }
  let visited = 0;
  function emit(node, level) {
    visited++;
    add(
      (node.type === 'group' ? '▣ ' : '• ') + node.name + (node.icon ? '  ·  ' + node.icon : ''),
      level,
    );
    for (const child of node.children) emit(child, level + 1);
  }
  for (const root of roots) emit(root, 0);
  if (visited !== nodes.size) return false;
  if (edges.length) add('Connections');
  for (const [from, left, right, to] of edges) {
    const a = nodes.get(from);
    const b = nodes.get(to);
    if (!a || !b) return false;
    const arrow = left && right ? ' ↔ ' : left ? ' ← ' : right ? ' → ' : ' ─ ';
    add(a.name + arrow + b.name, 1);
  }
  return nodes.size > 0;
}

function radar(rows, add) {
  const axes = new Map();
  const curves = [];
  const range = new Map();
  const axis = new RegExp('^(' + id + ')(?:\\[("(?:[^"\\\\]|\\\\.)*"|[^\\]]+)\\])?\\s*(,\\s*|$)', 'u');
  const curve = new RegExp(
    '^(' + id + ')(?:\\[("(?:[^"\\\\]|\\\\.)*"|[^\\]]+)\\])?\\s*\\{([^}]+)\\}\\s*(,\\s*|$)',
    'u',
  );

  for (const row of rows) {
    const group = /^(axis|curve)\s+(.+)$/.exec(row);
    const bound = /^(min|max)\s+(.+)$/.exec(row);
    if (bound) {
      const value = number(bound[2]);
      if (!Number.isFinite(value)) return false;
      range.set(bound[1], value);
    } else if (group) {
      const isAxis = group[1] === 'axis';
      let rest = group[2];
      while (rest) {
        const member = (isAxis ? axis : curve).exec(rest);
        if (!member || (member[0].trimEnd().endsWith(',') && !rest.slice(member[0].length)))
          return false;
        if (isAxis) {
          if (axes.has(member[1])) return false;
          axes.set(member[1], label(member[2] ?? member[1]));
        } else {
          curves.push({
            name: label(member[2] ?? member[1]),
            data: member[3].split(/\s*,\s*/).map((value) => value.trim()),
          });
        }
        rest = rest.slice(member[0].length);
      }
    } else if (!/^(?:showLegend\s+(?:true|false)|graticule\s+(?:circle|polygon)|ticks\s+\d+)$/.test(row))
      return false;
  }

  if (!axes.size || !curves.length || range.get('min') > range.get('max')) return false;
  if (range.size) add([...range].map(([key, value]) => key + ' ' + value).join('  ·  '));
  const names = [...axes.keys()];
  for (const { name, data } of curves) {
    let positional = 0;
    const scores = new Map();
    for (const item of data) {
      const kv = /^(.+?)\s*:\s*(.+)$/.exec(item);
      const key = kv ? kv[1] : names[positional++];
      const value = kv ? kv[2] : item;
      if (!axes.has(key) || !Number.isFinite(number(value)) || scores.has(key)) return false;
      scores.set(key, value);
    }
    if (scores.size !== axes.size) return false;
    add(name);
    for (const [key, axisLabel] of axes) add('• ' + axisLabel + '  ·  ' + scores.get(key), 1);
  }
  return true;
}

function block(rows, add) {
  const items = new Set();
  const composites = new Set();
  const ordered = [];
  let depth = 0;
  const connections = [];
  const names = new Map();
  const blockId = String.raw`[\p{L}\p{N}_](?:[\p{L}\p{N}_./]|-(?![-.>]))*`;
  const token = new RegExp(
    '^(' +
      blockId +
      ')(?:' +
      [
        /<\["(?:[^"\\]|\\.)*"\]>\([^)]*\)/.source,
        /(?:\[+|\[?\(+|\{+|>|\[[/\\])\s*"(?:[^"\\]|\\.)*"\s*(?:\)+\]?|[/\\]?\]+|\}+|\]\)+)/.source,
        /\[[^\[\]]*\]|\([^()]*\)|\{[^{}]*\}/.source,
      ].join('|') +
      ')?(?::(\\d+))?',
    'u',
  );
  for (const raw of rows) {
    let row = raw.replace(/;\s*$/, '').trim();
    if (row === 'end') {
      if (!depth) return false;
      depth--;
      continue;
    }
    if (/^(?:style|classDef|class)\s+\S+\s+.+$/.test(row)) continue;
    const layout = /^columns\s+([1-9]\d*|auto)$/.exec(row);
    if (layout) {
      if (layout[1] !== 'auto') ordered.push(['Columns: ' + layout[1], depth]);
      continue;
    }
    const composite = new RegExp('^block(?::(' + blockId + '))?(?::([1-9]\\d*))?$', 'u').exec(row);
    if (composite) {
      const [, key, span] = composite;
      if (key && (composites.has(key) || names.has(key))) return false;
      if (key) composites.add(key);
      ordered.push(['▣ ' + (key ?? 'Group') + (span ? '  ×' + span : ''), depth]);
      depth++;
      continue;
    }
    let previous;
    let edge;
    while (row) {
      const member = token.exec(row);
      if (!member || (edge && member[1] === 'space')) return false;
      const [declaration, key, span] = member;
      if (span === '0' || /^\d+$/.test(key)) return false;
      const shape = declaration.slice(key.length, span ? -span.length - 1 : undefined);
      const quoted = /"((?:[^"\\]|\\.)*)"/.exec(shape);
      const direction = /^<\[[\s\S]*\]>\(([^)]*)\)$/.exec(shape);
      if (shape) {
        const name = quoted
          ? quoted[1].replace(/\\(["\\])/g, '$1')
          : shape.replace(/^[\[({>/\\]+|[\])}/\\]+$/g, '');
        names.set(
          key,
          (name.trim() || key).replace(/&nbsp;/gi, ' ') + (direction ? ' (' + direction[1] + ')' : ''),
        );
      }
      if (edge) connections.push([previous, key, edge[0], edge[1]]);
      if (key !== 'space' && !items.has(key)) {
        items.add(key);
        ordered.push([{ key, span }, depth]);
      }
      row = row.slice(declaration.length).trimStart();
      const labeledEdge = /^--\s*"([^"]+)"\s*-->\s*/.exec(row);
      const operator = /^(<-->|<--|-->|---|-\.\->|==>|--|-(?=\s))\s*(?:\|([^|]+)\|\s*)?/.exec(row);
      edge = labeledEdge ? ['-->', labeledEdge[1]] : operator?.slice(1);
      if (edge) {
        previous = key;
        if (key === 'space') return false;
        row = row.slice((labeledEdge ?? operator)[0].length);
        if (!row) return false;
      }
    }
  }
  if (depth !== 0 || !items.size) return false;
  for (const [item, level] of ordered) {
    if (typeof item === 'string') add(item, level);
    else if (!composites.has(item.key)) {
      const name = names.get(item.key) ?? item.key;
      add('• ' + name + (item.span ? '  ×' + item.span : ''), level);
    }
  }
  if (connections.length) add('Connections');
  for (const [from, to, operator, name] of connections) {
    const a = names.get(from) ?? from;
    const b = names.get(to) ?? to;
    const arrow =
      operator === '<-->' ? ' ↔ ' : operator === '<--' ? ' ← ' : operator.endsWith('>') ? ' → ' : ' ─ ';
    add(a + arrow + b + (name ? '  ·  ' + label(name) : ''), 1);
  }
  return true;
}

const formats = new Map([
  ['journey', ['User journey', journey]],
  ['timeline', ['Timeline', timeline]],
  ['gitGraph', ['Git graph', gitGraph]],
  ['quadrantChart', ['Quadrant chart', quadrant]],
  ['sankey', ['Sankey diagram', sankey]],
  ['kanban', ['Kanban board', kanban]],
  ['architecture', ['Architecture diagram', architecture]],
  ['radar', ['Radar chart', radar]],
  ['block', ['Block diagram', block]],
]);

export function structuredDiagram(lines, columns) {
  if (!lines.length || !Number.isFinite(columns) || columns < 12) return null;
  let first = 0;
  let title;
  let main = 'main';
  if (lines[0].trim() === '---') {
    first = lines.findIndex((row, i) => i > 0 && row.trim() === '---') + 1;
    if (!first) return null;
    for (const row of lines.slice(1, first - 1)) {
      const field = /^\s*(title|mainBranchName):\s*(['"]?)(.*?)\2\s*$/.exec(row);
      if (field?.[1] === 'title') title = field[3];
      if (field?.[1] === 'mainBranchName') main = field[3];
    }
  }
  const header = /^([A-Za-z]+)(-beta)?\s*:?(?:\s+(?:LR|TD|TB|BT|RL)\s*:?)?$/.exec(
    lines[first]?.trim() ?? '',
  );
  if (!header || (header[2] && !['architecture', 'block', 'sankey', 'radar'].includes(header[1])))
    return null;
  const kind = header[1];
  const format = formats.get(kind);
  if (!format) return null;
  const rows = [];
  for (const line of lines.slice(first + 1)) {
    const row = line.trim();
    if (!row || row.startsWith('%%') || /^acc(?:Title|Descr)\s*:/.test(row)) continue;
    const heading = /^title(?:\s*:\s*|\s+)(.+)$/.exec(row);
    if (heading && ['journey', 'timeline', 'quadrantChart', 'radar'].includes(kind))
      title = label(heading[1]);
    else rows.push(kind === 'kanban' ? line : row);
  }
  const output = [[format[0] + (title ? ' · ' + title : ''), 0]];
  const result = format[1](rows, (line, level = 0) => output.push([line, level]), main);
  if (!result && !(kind === 'quadrantChart' && !rows.length && title)) return null;
  return output.flatMap(([line, level]) => {
    const indent = Math.min(level * 2, columns - 8);
    return wrap(line, columns - indent).map((part) => ' '.repeat(indent) + part.trimEnd());
  });
}
