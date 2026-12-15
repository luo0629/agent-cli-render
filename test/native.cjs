const fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http'),
  assert = require('node:assert/strict'),
  { spawnSync } = require('node:child_process');
const pty = require('node-pty'),
  { Terminal } = require('@xterm/headless');
const root = path.resolve(__dirname, '..');
const cli = path.resolve(process.env.RENDER_CLI || path.join(root, 'bin/codex-render.js'));
const work = path.join(root, 'work');
fs.mkdirSync(work, { recursive: true });
const home = fs.mkdtempSync(path.join(work, 'native-'));
const cwd = path.join(home, 'project');
fs.mkdirSync(cwd);
const text = fs.readFileSync(path.join(root, 'examples/demo.md'), 'utf8') + '\n\nEND-DEMO';
const mock = http.createServer((req, res) => {
  req.resume();
  if (!req.url.endsWith('/responses')) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
  let seq = 0;
  const send = (type, payload) => {
    res.write(
      'event: ' +
        type +
        '\ndata: ' +
        JSON.stringify({ type, sequence_number: seq++, ...payload }) +
        '\n\n',
    );
  };
  const item = {
    type: 'message',
    id: 'msg_demo',
    role: 'assistant',
    phase: 'final_answer',
    status: 'in_progress',
    content: [],
  };
  const response = {
    id: 'resp_demo',
    object: 'response',
    created_at: 1750000000,
    model: 'gpt-5',
    status: 'in_progress',
    output: [],
  };
  send('response.created', { response });
  send('response.output_item.added', { output_index: 0, item });
  const ref = { item_id: item.id, output_index: 0, content_index: 0 };
  send('response.content_part.added', {
    ...ref,
    part: { type: 'output_text', text: '', annotations: [] },
  });
  let i = 0;
  const timer = setInterval(() => {
    if (i < text.length) {
      send('response.output_text.delta', { ...ref, delta: text.slice(i, (i += 7)) });
      return;
    }
    clearInterval(timer);
    const part = { type: 'output_text', text, annotations: [] };
    send('response.output_text.done', { ...ref, text });
    send('response.content_part.done', { ...ref, part });
    item.content = [part];
    item.status = 'completed';
    send('response.output_item.done', { output_index: 0, item });
    send('response.completed', {
      response: {
        ...response,
        output: [item],
        status: 'completed',
        usage: { input_tokens: 8, output_tokens: 16, total_tokens: 24 },
      },
    });
    res.end();
  }, 6);
});
mock.listen(0, '127.0.0.1', async () => {
  const config = `model_provider = "fixture"
model = "gpt-5"
check_for_update_on_startup = false
sandbox_mode = "read-only"
[model_providers.fixture]
name = "Fixture"
base_url = "http://127.0.0.1:${mock.address().port}/v1"
wire_api = "responses"
[projects.'${cwd}']
trust_level = "trusted"
[analytics]
enabled = false
`;
  fs.writeFileSync(path.join(home, 'config.toml'), config);
  const env = { ...process.env, CODEX_HOME: home, NO_COLOR: '1', TERM: 'xterm-256color' };
  for (const k of Object.keys(env)) if (/^(OPENAI_|CODEX_(?!HOME)|AZURE_)/i.test(k)) delete env[k];
  env.CODEX_RENDER_CONFIG = path.join(home, 'config.json');

  const run = (args) => {
    const r = spawnSync(process.execPath, [cli, ...args], { env, cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const ps1 = path.join(home, 'profile.ps1');
  const profileArgs = ['--profile-file', ps1];
  const screenTest = (label, program, args) =>
    new Promise((resolve, reject) => {
      const rows = 145,
        cols = 88;
      const term = new Terminal({ rows, cols, allowProposedApi: true, scrollback: 300 });
      const child = pty.spawn(program, args, { cwd, env, cols, rows });
      let finished = false;
      let linger;
      child.onData((data) => term.write(data));
      term.onData((d) => child.write(d));
      function snapshot() {
        let b = term.buffer.active;
        return Array.from({ length: b.length }, (_, i) => b.getLine(i).translateToString(true))
          .filter(Boolean)
          .join('\n');
      }
      const timer = setTimeout(() => finish(true), 24000);
      const interval = setInterval(() => {
        const s = snapshot();
        if (s.includes('END-DEMO') && s.includes('for shortcuts')) finish(false);
      }, 400);
      child.onExit(() => {
        if (!finished) finish(true);
        else if (linger) linger();
      });
      function finish(bad) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        clearInterval(interval);
        const output = snapshot();
        fs.writeFileSync(path.join(home, label + '.txt'), output);
        const complete = () => {
          if (!linger) return;
          linger = null;
          clearTimeout(kill);
          clearTimeout(ctrl);
          term.dispose();
          if (bad) reject(Error('TUI did not finish: ' + output.slice(-500)));
          else resolve(output);
        };
        const ctrl = setTimeout(() => {
          try {
            child.write('\x03');
          } catch {}
        }, 350);
        const kill = setTimeout(() => {
          try {
            child.kill();
          } catch {}
          complete();
        }, 2400);
        linger = complete;
        try {
          child.write('\x03');
        } catch {}
      }
    });
  try {
    console.log(`Isolated fixture: ${home}`);
    const exe = run(['--check']).split(/\r?\n/)[0];
    const baseline = await screenTest('original', exe, [
      '--no-daemon',
      '--no-alt-screen',
      'please display fixture',
    ]);
    assert.match(baseline, /doesn't fit the current terminal width/);
    console.log('PASS original width failure reproduced');
    fs.writeFileSync(ps1, '# temporary integration fixture');
    run(['enable', ...profileArgs]);
    const enhanced = await screenTest('enhanced', 'pwsh.exe', [
      '-NoProfile',
      '-NoLogo',
      '-Command',
      `. '${ps1.replaceAll("'", "''")}'; codex 'please display fixture'`,
    ]);
    function verify(screen) {
      for (const name of [
        '教师生成或编辑课件',
        '供后续学生学习使用',
        '课件中心',
        'PostgreSQL',
        '警告 · WARNING',
        '后台任务',
        '发布课件',
        '90.0%',
        'END-DEMO',
      ])
        assert.ok(screen.includes(name), 'Missing: ' + name);
      assert.doesNotMatch(screen, /flowchart LR|doesn.t fit|\[!WARNING\]/);
      assert.ok((screen.match(/↓/g) || []).length >= 9);
    }
    verify(enhanced);
    console.log('PASS PowerShell codex integration + native streaming');
    const resumed = await screenTest('resumed', process.execPath, [
      cli,
      '--no-alt-screen',
      'resume',
      '--last',
    ]);
    verify(resumed);
    console.log('PASS resume --last');
    run(['disable', ...profileArgs]);
    assert.equal(fs.readFileSync(ps1, 'utf8'), '# temporary integration fixture');
    console.log('PASS profile byte restoration');
    const files = fs.readdirSync(home, { recursive: true }).filter((s) => /rollout-.*jsonl$/.test(s));
    assert.ok(files.length >= 2);
    for (const file of files) {
      const src = fs.readFileSync(path.join(home, file), 'utf8');
      assert.match(src, /flowchart LR/);
      assert.ok(!src.includes('警告 · WARNING') && !src.includes('╭─'));
    }
    console.log('PASS backend originals remain unchanged');
    process.exitCode = 0;
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    mock.close();
    setTimeout(() => process.exit(process.exitCode), 250);
  }
});
