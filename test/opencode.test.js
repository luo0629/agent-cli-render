import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { locateOpencode, opencodeColumns, parseCapabilities, route } from '../src/adapters/opencode.js';
import {
  createEventFilter,
  openProxy,
  transformMessagesPayload,
} from '../src/adapters/opencode-proxy.js';
import { defaults } from '../src/config.js';
import { manageProfile } from '../src/profile.js';

function temp(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'render-opencode-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function file(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data, { mode: 0o755 });
  return realpathSync(path);
}

test('OpenCode discovery accepts native executables, nested and hoisted npm variants, not wrappers', (t) => {
  const dir = temp(t);
  const elf = Buffer.from('7f454c46', 'hex');
  const standalone = file(join(dir, 'opencode'), elf);
  assert.deepEqual(locateOpencode(dir, 'linux', 'arm64', ''), { exe: standalone, kind: 'PATH' });
  assert.equal(locateOpencode('', 'linux', 'arm64', standalone).exe, standalone);
  file(standalone, '#!/bin/sh\n');
  for (const invalid of [standalone, 'relative', process.execPath])
    assert.throws(() => locateOpencode('', 'linux', 'arm64', invalid), /absolute path/);
  assert.throws(() => locateOpencode(dir, 'linux', 'x64', ''), /Cannot locate OpenCode/);
  const root = join(dir, 'node_modules/opencode-ai');
  const launcher = file(join(root, 'bin/opencode'), '');
  const nested = file(
    join(root, 'node_modules/opencode-windows-x64/bin/opencode.exe'),
    Buffer.from('4d5a0000', 'hex'),
  );
  assert.deepEqual(locateOpencode(dir, 'win32', 'x64', ''), { exe: nested, launcher, kind: 'npm' });
  const hoisted = file(join(root, '../opencode-linux-x64-baseline-musl/bin/opencode'), elf);
  assert.equal(locateOpencode(dir, 'linux', 'x64', '').exe, hoisted);
  const cached = file(join(root, 'bin/.opencode'), elf);
  assert.equal(locateOpencode(dir, 'linux', 'x64', '').exe, cached);
});

test('OpenCode routes only attach-compatible calls and reserves 42 columns on wide screens', () => {
  assert.deepEqual(
    [0, 119, 120, 140].map((columns) => opencodeColumns({ columns })),
    [88, 119, 78, 98],
  );
  const help =
    'Commands:\n  opencode [project]  start\n  opencode new-cmd <name>  future [aliases: nc, other]\n\nOptions:\n  --help';
  const api = parseCapabilities(help, '--port --hostname', '--dir OPENCODE_SERVER_PASSWORD');
  assert.deepEqual(api, { serve: true, attach: true, ready: true, names: ['new-cmd', 'nc', 'other'] });
  assert.equal(parseCapabilities(help, '--port', '--dir --password').ready, false);
  assert.equal(parseCapabilities(help, '--port --hostname', '--dir').ready, false);
  for (const arg of [
    'run',
    'acp',
    'attach',
    'providers',
    'auth',
    'plug',
    'db',
    'new-cmd',
    'nc',
    '--help',
    '-h',
    '-v',
    '--version',
    '-s',
    '-s=',
    '--session=',
    '--log-level',
  ])
    assert.deepEqual(route([arg], api.names), { enhanced: false }, arg);
  for (const option of [
    '--model',
    '-m',
    '--agent',
    '--prompt',
    '--port',
    '--hostname',
    '--mdns',
    '--mdns-domain',
    '--cors',
    '--unknown',
  ])
    assert.match(route([option]).reason, /原样交给 OpenCode/);
  assert.equal(route(['p', 'q']).enhanced, false);
  assert.equal(route(['--session', '--fork']).enhanced, false);
  assert.deepEqual(route(['--pure', '-c', '--log-level=INFO', '--fork', '--print-logs', '--', 'run']), {
    enhanced: true,
    project: 'run',
    serveArgs: ['--pure', '--log-level', 'INFO', '--print-logs'],
    attachArgs: ['--pure', '-c', '--log-level', 'INFO', '--fork', '--print-logs'],
  });
  for (const args of [['-s', 'id'], ['-sid'], ['-s=id'], ['--session=id'], ['--session', 'id']]) {
    const plan = route(['my project', ...args, '--log-level', 'WARN']);
    assert.equal(plan.project, 'my project');
    assert.deepEqual(plan.attachArgs, [
      args[0].startsWith('--') ? '--session' : '-s',
      'id',
      '--log-level',
      'WARN',
    ]);
    assert.deepEqual(plan.serveArgs, ['--log-level', 'WARN']);
  }
});

const source = '```mermaid\nflowchart LR\nA[Queue] --> B[Done]\n```\n';
const note = '> [!NOTE]\n> 测试';
const info = { id: 'm', sessionID: 's', role: 'assistant' };
const part = { id: 'p', messageID: 'm', sessionID: 's', type: 'text', text: '' };
const entry = () => ({
  info,
  parts: [
    { ...part, text: source },
    { ...part, id: 'r', type: 'reasoning', text: note },
  ],
});
const frame = (event) => `data: ${JSON.stringify(event)}\n\n`;
const delta = (text, extra) => ({
  type: 'message.part.delta',
  properties: { sessionID: 's', messageID: 'm', partID: 'p', field: 'text', delta: text, ...extra },
});
const globalEvent = (payload) => ({ directory: '项目', project: 'project', payload });
const parse = (s) => JSON.parse(s.slice(s.indexOf('data:') + 5));

test('history rewrites only assistant text, single or array, and seeds bounded metadata', () => {
  const roles = new Map(),
    parts = new Map();
  const user = { info: { ...info, id: 'u', role: 'user' }, parts: [{ ...part, id: 'q', text: source }] };
  const result = transformMessagesPayload([user, entry()], defaults, undefined, roles, parts);
  assert.ok(result.changed);
  assert.match(result.payload[1].parts[0].text, /Queue[\s\S]*↓[\s\S]*Done/);
  assert.equal(user.parts[0].text, source);
  assert.equal(result.payload[1].parts[1].text, note);
  assert.equal(roles.get('u'), 'user');
  assert.equal(parts.get('r'), 'reasoning');
  assert.equal(transformMessagesPayload(entry()).changed, true);
  assert.equal(transformMessagesPayload(entry(), { ...defaults, enabled: false }).changed, false);
  transformMessagesPayload(
    Array.from({ length: 2050 }, (_, i) => ({
      info: { id: `m${i}`, role: 'user' },
      parts: [{ id: `p${i}`, type: 'tool' }],
    })),
    defaults,
    undefined,
    roles,
    parts,
  );
  assert.equal(roles.size, 1024);
  assert.equal(parts.size, 2048);
  assert.ok(!roles.has('m') && !parts.has('p'));
});

test('direct and global sync events track roles and part types, stream chunks and replace final snapshots', () => {
  for (const sync of [true, false]) {
    const filter = createEventFilter();
    const out = [];
    const handle = (raw) => filter.handleFrame(raw, (s) => out.push(s));
    const wrap = (event) => frame(sync ? globalEvent(event) : event);
    const update = (type, data) =>
      wrap(sync ? { type: 'sync', syncEvent: { type: type + '.1', data } } : { type, properties: data });
    const same = (raw) => {
      handle(raw);
      assert.equal(out.pop(), raw);
    };
    for (const raw of [
      ': ping\n\n',
      'data: invalid\r\n\r\n',
      wrap(delta(source)),
      update('message.updated', { info: { ...info, role: 'user' } }),
      update('message.part.updated', { part }),
      wrap(delta(source)),
      update('message.updated', { info }),
      update('message.part.updated', { part: { ...part, type: 'reasoning' } }),
      wrap(delta(source)),
      update('message.part.updated', { part }),
      wrap(delta(source, { field: 'tool' })),
      wrap(delta('plain\n')),
    ])
      same(raw);
    for (const chunk of ['```mer', 'maid\nflowchart LR\n', 'A[Queue] --> B[Done]\n'])
      handle(wrap(delta(chunk)));
    assert.equal(out.length, 0);
    handle(wrap(delta('```\n')));
    const reply = parse(out.pop());
    assert.match((reply.payload ?? reply).properties.delta, /Queue[\s\S]*↓/);
    handle(wrap(delta(note)));
    handle(update('message.part.updated', { part: { ...part, text: note, time: { end: 1 } } }));
    assert.match(out.pop(), /提示 · NOTE/);
    same(wrap({ type: 'session.idle', properties: { sessionID: 's' } }));
    assert.equal(out.length, 0);
  }
});

test('live and historical OpenCode text share heading, formula and opt-in image rendering', () => {
  const cfg = {
    ...defaults,
    imageRoot: 'fixture',
    heading: (level, text) => `heading ${level}: ${text}`,
    picture: (src, cols, kind) => `${kind}: ${src}`,
  };
  const text = '## Title\n\n$$x+y$$\n\n$$\\frac{a}{b}$$\n\n![local](chart.png)\n';
  const expected = 'heading 2: Title\n\nx + y\n\nmath: \\frac{a}{b}\n\nimage: ![local](chart.png)\n';
  const history = { info, parts: [{ ...part, text }] };
  assert.equal(transformMessagesPayload(history, cfg).payload.parts[0].text, expected);
  const filter = createEventFilter(cfg);
  filter.seedMessages({ info, parts: [part] });
  const out = [];
  for (const chunk of ['## Ti', 'tle\n\n$$x', '+y$$\n\n$$\\frac{a}{b}$$\n\n![local]', '(chart.png)\n'])
    filter.handleFrame(frame(delta(chunk)), (s) => out.push(parse(s).properties.delta));
  assert.equal(out.join(''), expected);
});

test('OpenCode renders boxed formulas in assistant history and deltas', () => {
  const filter = createEventFilter();
  const text = '\\[\\boxed{\\displaystyle k^2}\\]\n';
  const history = { info, parts: [{ ...part, text }] };
  filter.seedMessages(history);
  assert.match(history.parts[0].text, /^k²\n$/);
  const out = [];
  filter.handleFrame(frame(delta(text)), (s) => out.push(parse(s).properties.delta));
  assert.equal(out.join(''), history.parts[0].text);
});

test('step finish and idle flush only the right session, retaining SSE metadata and CRLF', () => {
  for (const event of [
    { type: 'message.part.updated', properties: { part: { ...part, id: 'step', type: 'step-finish' } } },
    { type: 'session.idle', properties: { sessionID: 's' } },
    { type: 'session.status', properties: { sessionID: 's', status: { type: 'idle' } } },
  ]) {
    const filter = createEventFilter();
    filter.seedMessages(entry());
    const out = [];
    const handle = (raw) => filter.handleFrame(raw, (s) => out.push(s));
    const meta = 'event: message\r\nid: 8\r\nretry: 500\r\n';
    const data = JSON.stringify(globalEvent(delta(note))).replace(',"payload"', ',\r\ndata: "payload"');
    handle(`${meta}data: ${data}\r\n\r\n`);
    const other = frame({ type: 'session.idle', properties: { sessionID: 'other' } });
    handle(other);
    assert.deepEqual(out, [other]);
    handle(frame(event));
    assert.equal(out.length, 3);
    assert.ok(out[1].startsWith(meta) && out[1].endsWith('\r\n\r\n'));
    assert.match(parse(out[1]).payload.properties.delta, /提示 · NOTE/);
    assert.equal(out[2], frame(event));
  }
});

test('loopback proxy authenticates, shares history with chunked SSE and leaves other traffic opaque', async (t) => {
  const seen = [];
  const upstream = createServer(async (req, res) => {
    seen.push([req.url, req.headers['accept-encoding'], req.headers.authorization]);
    if (req.url.startsWith('/event') || req.url.startsWith('/global/event')) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      const event = delta(note + '\n\n');
      const bytes = Buffer.from(
        ': ping\r\n\r\n' +
          frame(req.url.startsWith('/global') ? globalEvent(event) : event).replaceAll('\n', '\r\n'),
      );
      const split = bytes.indexOf('测') + 1;
      res.write(bytes.subarray(0, split));
      res.write(bytes.subarray(split, -1));
      return res.end(bytes.subarray(-1));
    }
    if (req.method === 'GET' && req.url.startsWith('/session/')) {
      const body = req.url.endsWith('bad')
        ? '{invalid'
        : JSON.stringify(req.url.endsWith('/m') ? entry() : [entry()]);
      return res
        .writeHead(200, {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          'content-encoding': 'identity',
        })
        .end(body);
    }
    req.pipe(res);
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  const proxy = await openProxy(`http://127.0.0.1:${upstream.address().port}`, 'secret');
  t.after(() => {
    proxy.close();
    upstream.close();
    upstream.closeAllConnections();
  });
  const authorization = 'Basic ' + Buffer.from('opencode:secret').toString('base64');
  const get = (path, opts = {}) =>
    fetch(proxy.url + path, { headers: { authorization, 'accept-encoding': 'gzip' }, ...opts });
  assert.equal((await get('/event', { headers: { authorization: 'bad' } })).status, 401);
  assert.equal(
    (await get('/event', { headers: { authorization, origin: 'http://localhost' } })).status,
    403,
  );
  assert.equal(seen.length, 0);
  for (const path of ['/session/s/message?limit=100', '/session/s/message/m']) {
    const res = await get(path);
    const body = await res.text();
    assert.equal(Number(res.headers.get('content-length')), Buffer.byteLength(body));
    assert.equal(res.headers.get('content-encoding'), null);
    assert.match(body, /↓/);
  }
  for (const path of ['/event', '/global/event?directory=x']) {
    const body = await (await get(path)).text();
    assert.ok(body.startsWith(': ping\r\n\r\n'));
    assert.match(body, /提示 · NOTE.*测试/);
  }
  assert.equal(await (await get('/session/s/message/bad')).text(), '{invalid');
  assert.ok(seen.every(([, encoding, auth]) => encoding === 'identity' && auth === authorization));
  const body = JSON.stringify(entry());
  assert.equal(await (await get('/session/s/message', { method: 'POST', body })).text(), body);
  assert.equal(seen.at(-1)[1], 'gzip');
  proxy.close();
  await assert.rejects(get('/event'));
});

test('three shell integrations toggle independently and restore the original bytes', (t) => {
  const dir = temp(t);
  for (const name of ['profile.ps1', '.bashrc', '.zshrc']) {
    const path = file(join(dir, name), '# 原始');
    const manage = (action, id) => manageProfile(action, path, undefined, id);
    for (const id of ['codex', 'opencode', 'claude']) assert.equal(manage('enable', id), 'enabled');
    assert.match(readFileSync(path, 'utf8'), /--as-opencode/);
    assert.equal(manage('disable', 'claude'), 'disabled');
    for (const id of ['opencode', 'codex']) {
      assert.equal(manage('status', id), 'enabled');
      assert.equal(manage('disable', id), 'disabled');
    }
    assert.equal(readFileSync(path, 'utf8'), '# 原始');
  }
});

test('doctor detects an incompatible npm binary; native and shell routes preserve stdin, argv and status', (t) => {
  const dir = temp(t);
  const root = join(dir, 'node_modules/opencode-ai/bin');
  file(
    join(root, 'opencode'),
    `console.log(JSON.stringify([process.argv.slice(2),require('node:fs').readFileSync(0,'utf8')]));process.exitCode=27`,
  );
  copyFileSync(process.execPath, join(root, '.opencode'));
  const run = (...args) =>
    spawnSync(process.execPath, ['bin/agent-cli-render.js', ...args], {
      env: {
        ...process.env,
        PATH: dir,
        AGENT_CLI_RENDER_OPENCODE_BIN: '',
        AGENT_CLI_RENDER_CONFIG: join(dir, 'missing'),
      },
      encoding: 'utf8',
      input: '你好',
    });
  const doctor = run('doctor', 'opencode');
  assert.equal(doctor.status, 0, doctor.stderr);
  assert.match(doctor.stdout, /\[opencode\][\s\S]*Install: npm[\s\S]*native only/);
  for (const prefix of [['--as-opencode'], ['opencode'], ['--native', 'opencode']]) {
    const args = ['codex', '--graphics', 'kitty', '--', '中文 "hello"', '$shell'];
    const result = run(...prefix, ...args);
    assert.equal(result.status, 27, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), [args, '你好']);
  }
});
