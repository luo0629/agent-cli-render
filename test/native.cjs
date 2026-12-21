const fs = require('node:fs'),
  path = require('node:path'),
  http = require('node:http'),
  assert = require('node:assert/strict'),
  { spawnSync } = require('node:child_process');
const pty = require('node-pty'),
  { Terminal } = require('@xterm/headless');
const root = path.resolve(__dirname, '..');
const cli = path.resolve(process.env.RENDER_CLI || path.join(root, 'bin/agent-cli-render.js'));
const work = path.join(root, 'work');
fs.mkdirSync(work, { recursive: true });
const home = fs.mkdtempSync(path.join(work, 'native-'));
const cwd = path.join(home, 'project');
fs.mkdirSync(cwd);
let text = fs.readFileSync(path.join(root, 'examples/demo.md'), 'utf8') + '\n\nEND-DEMO';
let chunkSize = 7;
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
      send('response.output_text.delta', { ...ref, delta: text.slice(i, (i += chunkSize)) });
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
  env.AGENT_CLI_RENDER_CONFIG = path.join(home, 'config.json');

  fs.writeFileSync(env.AGENT_CLI_RENDER_CONFIG, JSON.stringify({ graphics: 'off' }));
  const run = (args) => {
    const r = spawnSync(process.execPath, [cli, ...args], { env, cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const windows = process.platform === 'win32';
  const zsh = process.platform === 'darwin';
  const profile = path.join(home, windows ? 'profile.ps1' : zsh ? '.zshrc' : '.bashrc');
  const profileArgs = ['--profile-file', profile];
  const screenTest = (label, program, args) =>
    new Promise((resolve, reject) => {
      const wheel = label === 'sixel-wheel';
      const rows = wheel || label === 'sixel' || label === 'sixel-burst' ? 34 : 145,
        cols = wheel ? 120 : 88;
      const term = new Terminal({ rows, cols, allowProposedApi: true, scrollback: 300 });
      const orca = label === 'kitty-orca';
      const kitty = label.startsWith('kitty');
      const graphics = label.startsWith('sixel') || kitty;
      const childEnv = { ...env };
      if (orca) {
        childEnv.TERM = 'xterm-256color';
        for (const key of ['WT_SESSION', 'WT_PROFILE_ID', 'TERM_PROGRAM', 'STY', 'TMUX'])
          delete childEnv[key];
      }
      if (graphics) {
        term.parser.registerCsiHandler({ final: 'c' }, () => {
          child.write(orca ? '\x1b[?62;1;6;22c' : '\x1b[?65;1;4;6;22c');
          return true;
        });
      }
      const child = pty.spawn(program, args, {
        cwd,
        env: childEnv,
        cols,
        rows,
        ...(windows ? { useConptyDll: graphics } : {}),
      });
      let vt = '',
        stage = 0;
      let finished = false;
      let linger;
      let answered = false;
      child.onData((data) => {
        if (graphics) vt += data;
        if (orca && !answered && vt.includes('\x1b[16t')) {
          const id = /\x1b_Gi=(\d+),a=q/.exec(vt)?.[1];
          if (id) {
            answered = true;
            child.write(
              '\x1b]10;rgb:2222/2222/2222\x1b\\\x1b]11;rgb:ffff/ffff/ffff\x1b\\' +
                `\x1b_Gi=${id};OK\x1b\\\x1b[6;16;8t`,
            );
          }
        } else if (!orca && graphics && data.includes('\x1b[16t')) child.write('\x1b[6;20;10t');
        term.write(data);
      });
      term.onData((d) => child.write(d));
      function snapshot() {
        let b = term.buffer.active;
        return Array.from({ length: b.length }, (_, i) => b.getLine(i).translateToString(true))
          .filter(Boolean)
          .join('\n');
      }
      const timer = setTimeout(() => finish(true), wheel ? 120000 : 60000);
      const snapshots = [];
      let down = false;
      const interval = setInterval(
        () => {
          const s = snapshot();
          if (wheel) {
            if (!stage) {
              if (!s.includes('END-DEMO')) return;
              child.write('input-alive');
              stage++;
              return;
            }
            if (!s.includes('input-alive')) return;
            snapshots.push(s);
            if (s.includes('电商下单流程')) down = true;
            if (down && s.includes('END-DEMO') && !s.includes('Back to bottom')) return finish(false);
            // Scroll in both directions through sliced images and the CJK grid.
            child.write(`\x1b[<${down ? 65 : 64};20;10M`.repeat(12));
            return;
          }
          if (!s.includes('END-DEMO') || (!stage && !s.includes('for shortcuts'))) return;
          if (label === 'local-screen' && !s.includes('∑')) return;
          if (!graphics) return finish(false);
          if (!vt.includes(kitty ? '\x1b_Ga=T' : '\x1bP0;1;q')) return;
          if (stage === 0) {
            stage = 1;
            child.write('input-alive');
            return;
          }
          if (!s.includes('input-alive')) return;
          if (label === 'sixel-resume' && stage === 1) {
            stage = 2;
            term.resize(64, rows);
            child.resize(64, rows);
            return;
          }
          if (stage >= 2) {
            if (!vt.includes('"1;1;610;')) return;
            if (stage++ < 5) return;
          }
          finish(false);
        },
        wheel ? 240 : 400,
      );
      child.onExit(() => {
        if (!finished) finish(true);
        else if (linger) linger();
      });
      function finish(bad) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        clearInterval(interval);
        const output = wheel ? snapshots.join('\n--- frame ---\n') : snapshot();
        if (graphics) fs.writeFileSync(path.join(home, label + '.vt'), vt);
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
    assert.match(run(['--check', '-s', 'workspace-write']), /Interactive route: enhanced \(terminal\)/);
    const launch = ['--dangerously-bypass-approvals-and-sandbox', '--no-daemon'];
    const orca = ['-c', 'disable_paste_burst=true', '--dangerously-bypass-approvals-and-sandbox'];
    assert.match(run(['--check', 'codex', ...launch]), /Interactive route: enhanced \(bridge\)/);
    assert.match(run(['--check', 'codex', ...orca]), /Interactive route: enhanced \(bridge\)/);
    assert.match(run(['--check', '-m', 'gpt-5', 'resume', '--last']), /Interactive route: enhanced/);
    const baseline = await screenTest('original', exe, [
      '--no-daemon',
      '--no-alt-screen',
      'please display fixture',
    ]);
    assert.match(baseline, /doesn't fit the current terminal width/);
    console.log('PASS original width failure reproduced');
    fs.writeFileSync(profile, '# temporary integration fixture');
    run(['enable', ...profileArgs]);
    const invokeShell = (args) =>
      spawnSync(
        windows ? 'pwsh.exe' : zsh ? 'zsh' : 'bash',
        windows
          ? [
              '-NoProfile',
              '-Command',
              `. '${profile.replaceAll("'", "''")}'; codex ${args}; exit $LASTEXITCODE`,
            ]
          : [
              ...(zsh ? ['-f'] : ['--noprofile', '--norc']),
              '-c',
              `source "$1"; codex ${args}`,
              'fixture',
              profile,
            ],
        { cwd, env, encoding: 'utf8' },
      );
    for (const args of [
      '--version',
      '--help',
      'exec --help',
      '-m gpt-5 resume --help',
      '--graphics kitty',
      '--yolo --help',
      '-s read-only --help',
      '--full-auto --help',
      'fork --help',
      '--unknown-fixture-flag',
    ]) {
      const expected = spawnSync(exe, args.split(' '), {
        cwd,
        env,
        encoding: 'utf8',
      });
      const actual = invokeShell(args);
      for (const k of ['status', 'stdout', 'stderr'])
        assert.equal(actual[k], expected[k], `${args}: ${k}: ${actual.stderr}`);
    }
    console.log('PASS enabled shell matches native CLI help, commands, invalid flags and exit codes');
    const enhanced = windows
      ? await screenTest('enhanced', 'pwsh.exe', [
          '-NoProfile',
          '-NoLogo',
          '-Command',
          `. '${profile.replaceAll("'", "''")}'; codex -C . -m gpt-5 --search -c 'model_reasoning_effort=low' 'please display fixture'`,
        ])
      : await screenTest('enhanced', zsh ? 'zsh' : 'bash', [
          ...(zsh ? ['-f'] : ['--noprofile', '--norc']),
          '-c',
          `source "$1"; codex -C . -m gpt-5 --search -c 'model_reasoning_effort=low' 'please display fixture'`,
          'fixture',
          profile,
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
    console.log('PASS shell codex integration + native streaming');
    const resumed = await screenTest('resumed', process.execPath, [
      cli,
      '--no-alt-screen',
      'resume',
      '--last',
    ]);
    verify(resumed);
    console.log('PASS resume --last');
    delete env.NO_COLOR;
    if (windows) {
      env.WT_SESSION = 'test-terminal';
      env.TERM = 'dumb'; // Inherited by Windows Terminal when launched from a noninteractive host.
    }
    fs.writeFileSync(env.AGENT_CLI_RENDER_CONFIG, JSON.stringify({ graphics: 'auto' }));
    for (const label of ['sixel', 'sixel-burst', 'sixel-resume']) {
      // One delta can put all four diagrams into one synchronized update spanning
      // multiple screens. Earlier images must be painted before they scroll off.
      chunkSize = label === 'sixel-burst' ? text.length : 7;
      const args = label === 'sixel-resume' ? ['resume', '--last'] : ['please display fixture'];
      const flags = label === 'sixel-burst' ? launch : [];
      const inline = await screenTest(label, process.execPath, [
        cli,
        ...flags,
        '--no-alt-screen',
        ...args,
      ]);
      const vt = fs.readFileSync(path.join(home, label + '.vt'), 'utf8');
      const images = [...vt.matchAll(/\x1bP0;1;q([\s\S]*?)\x1b\\/g)];
      assert.match(inline, /课件中心/);
      assert.match(inline, /▌ 课件发布与审核/);
      assert.match(inline, /▎ 服务状态/);
      assert.match(vt, /\x1b\[1;38;2;\d+;\d+;\d+m[▌▎]/);
      assert.match(inline, /input-alive/);
      assert.doesNotMatch(inline, /~[a-f0-9]{10}\.\d{2}~|flowchart LR/);
      const sizes = new Set();
      for (const [, data] of images) {
        const image = require('sixel').decode(data);
        assert.ok(image.width >= 100 && image.height > 0);
        if (image.height > 100) sizes.add(image.width);
      }
      console.log(label, 'Sixel frames', images.length, 'widths', [...sizes]);
      assert.ok(sizes.size >= 4, `${label}: expected four diagram widths, got ${[...sizes]}`);
      if (label === 'sixel-resume') assert.ok(sizes.has(610));
    }
    console.log(
      'PASS Sixel, scroll, resume, resize and input through PTY with emulated terminal responses',
    );
    const kitty = await screenTest('kitty', process.execPath, [
      cli,
      '--graphics',
      'kitty',
      '--no-alt-screen',
      'resume',
      '--last',
    ]);
    assert.match(kitty, /input-alive/);
    const kittyVT = fs.readFileSync(path.join(home, 'kitty.vt'), 'utf8');
    assert.match(kittyVT, /\x1b_Ga=T,t=d,f=32,o=z,s=\d+,v=\d+,C=1,/);
    assert.doesNotMatch(kittyVT, /\x1bP0;1;q/);
    console.log('PASS Kitty resume and input through PTY');
    const fixture = fs.readFileSync(path.join(root, 'examples/scroll.md'), 'utf8').replaceAll('\r', '');
    const grid = fixture.slice(fixture.indexOf('| 语法'), fixture.indexOf('## 登录流程')).trim();
    text = fixture + '\n\n' + grid + '\n\nEND-DEMO';
    const wheel = await screenTest('sixel-wheel', process.execPath, [cli, 'please display fixture']);
    const vt = fs.readFileSync(path.join(home, 'sixel-wheel.vt'), 'utf8');
    assert.match(wheel, /Back to bottom/);
    assert.ok(
      /\x1b\[38;2;\d+;\d+;\d+mparticipant\x1b\[0m/.test(vt),
      'missing inline code color in table',
    );
    assert.match(wheel, /用户认证时序图/);
    assert.match(wheel, /登录流程/);
    assert.match(wheel, /电商下单流程/);
    assert.doesNotMatch(
      wheel,
      /~[a-f0-9]{10}|^ +[0-9.]{1,3}~? *$|提交认证请求|提示验证失败|\[Mermaid\]/m,
    );
    const { render } = await import('../src/stream.js');
    const expected = render(grid)
      .split('\n')
      .filter((s) => s.startsWith('│'));
    const seen = wheel
      .split('\n')
      .map((s) => s.trim())
      .filter((s) => s.startsWith('│'));
    for (const line of seen) assert.ok(expected.includes(line), `Damaged table row: ${line}`);
    for (const line of expected) assert.ok(seen.includes(line), `Missing table row: ${line}`);
    const pixels = [...vt.matchAll(/\x1bP0;1;q"1;1;(\d+);(\d+)/g)];
    assert.ok(new Set(pixels.map((m) => m[1])).size >= 3);
    assert.ok(pixels.every((m) => +m[2] <= 34 * 20));
    console.log(
      'PASS default TUI mouse wheel up/down:',
      seen.length,
      'CJK rows,',
      pixels.length,
      'Sixel bands',
    );
    run(['disable', ...profileArgs]);
    assert.equal(fs.readFileSync(profile, 'utf8'), '# temporary integration fixture');
    console.log('PASS profile byte restoration');
    const files = fs.readdirSync(home, { recursive: true }).filter((s) => /rollout-.*jsonl$/.test(s));
    assert.ok(files.length >= 2);
    for (const file of files) {
      const src = fs.readFileSync(path.join(home, file), 'utf8');
      assert.match(src, /flowchart LR/);
      assert.ok(
        !src.includes('警告 · WARNING') && !src.includes('╭─') && !/~[a-f0-9]{10}\.\d{2}~/.test(src),
      );
    }
    console.log('PASS backend originals remain unchanged');
    // Both paths use the same isolated provider. No real model or tool calls.
    text = String.raw`Formula: \(E=mc^2\)

\[
\boxed{\displaystyle \sum_{k=1}^{n} k^2 = \frac{n(n+1)(2n+1)}{6}}
\]

END-DEMO`;
    const hybrid = await screenTest('sixel-math', process.execPath, [
      cli,
      '--graphics',
      'sixel',
      'codex',
      ...launch,
      'please display fixture',
    ]);
    assert.match(hybrid, /E = mc²/);
    assert.match(hybrid, /input-alive/);
    assert.doesNotMatch(hybrid, /~[a-f0-9]{10}\.\d{2}~|\\boxed|\\displaystyle|∑/);
    console.log('PASS hybrid: inline text and typeset sum through Sixel');
    const originalMath = text;
    const gaussian = fs.readFileSync(path.join(root, 'test/fixtures/gaussian.md'), 'utf8');
    const retina = fs.readFileSync(path.join(root, 'test/fixtures/retina.md'), 'utf8');
    text = text.replace('END-DEMO', gaussian + '\n' + retina + '\nEND-DEMO');
    const light = await screenTest('kitty-orca', process.execPath, [
      cli,
      '--as-codex',
      ...orca,
      'please display fixture',
    ]);
    assert.match(light, /E = mc²/);
    assert.match(light, /input-alive/);
    assert.doesNotMatch(light, /~[a-f0-9]{10}\.\d{2}~|\\boxed|\\displaystyle|\\begin|\\frac|∑|∫/);
    const mathVT = fs.readFileSync(path.join(home, 'kitty-orca.vt'), 'utf8');
    const frames = [...mathVT.matchAll(/\x1b_Ga=T,t=d,f=32,o=z,s=(\d+),v=(\d+),C=1,c=(\d+),r=(\d+),/g)];
    assert.ok(new Set(frames.map((m) => m[1])).size >= 7, 'Missing high-resolution equations');
    for (const [, w, h, c, r] of frames) {
      assert.equal(Number(w), c * 16);
      assert.equal(Number(h), r * 32);
    }
    assert.ok(
      frames.some((m) => Number(m[4]) > 6),
      'Missing aligned integral',
    );
    console.log('PASS Orca flags: eight display equations with 2x Kitty pixels on 8x16 cells');
    text = originalMath;
    fs.writeFileSync(env.AGENT_CLI_RENDER_CONFIG, JSON.stringify({ graphics: 'off' }));
    for (const [label, flags] of [
      ['private-bridge', launch],
      ['local-screen', ['--no-daemon', '-s', 'read-only']],
    ]) {
      const result = await screenTest(label, process.execPath, [
        cli,
        'codex',
        ...flags,
        'please display fixture',
      ]);
      assert.match(result, /n +n\(n \+ 1\)\(2n \+ 1\) *\n +∑ +k² = ─{18} *\n +k=1 +6/);
      assert.match(result, label === 'local-screen' ? /E ?= ?mc²/ : /E = mc²/);
      assert.doesNotMatch(result, /\\boxed|\\displaystyle/);
      console.log(`PASS ${label}: boxed formula in text mode`);
    }
    process.exitCode = 0;
  } catch (e) {
    console.error(e);
    process.exitCode = 1;
  } finally {
    mock.close();
    setTimeout(() => process.exit(process.exitCode), 250);
  }
});
