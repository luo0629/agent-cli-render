#!/usr/bin/env node
import { appearance, Headings } from '../src/appearance.js';
import { tableStyles } from '../src/table-style.js';
import { readFileSync } from 'node:fs';
import { configPath, initConfig, loadConfig, validate } from '../src/config.js';
import { graphics } from '../src/display.js';
import * as codex from '../src/adapters/codex.js';
import * as claude from '../src/adapters/claude.js';
import * as opencode from '../src/adapters/opencode.js';
import { profilePath, manageProfile } from '../src/profile.js';
import { MarkdownStream, render } from '../src/stream.js';
import { once } from 'node:events';
const adapters = new Map([
  ['codex', codex],
  ['claude', claude],
  ['opencode', opencode],
]);

const pkgVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const help = `agent-cli-render ${pkgVersion}  •  Codex CLI / Claude Code / OpenCode 非官方终端增强工具
  短命令 agent-render 与 agent-cli-render 完全等价。
  agent-render 或 agent-render setup [--profile-file <路径>]  交互式选择要接入 Shell 的 CLI
  agent-cli-render codex | claude | opencode [官方 CLI 参数...]   临时启动，不修改 Shell 配置
  agent-cli-render doctor [codex | claude | opencode]             诊断已安装的 CLI
  agent-cli-render [--graphics auto|sixel|kitty|off] [--no-alt-screen] ["提示词"]
  agent-cli-render [--theme auto|dark|light] [--scale 0.75..1.5]
  agent-cli-render resume [--last | 会话 ID]
  agent-cli-render pipe [--width 80]                   流式渲染标准输入的 Markdown
  agent-cli-render preview [文件.md | -] [--width 80]    离线预览，- 为标准输入
  agent-cli-render graphics-test                       本地 Sixel / Kitty 图形测试（无需登录）
  agent-cli-render config [init]                         查看配置 / 新建配置文件
  agent-cli-render enable | disable | status [codex | claude | opencode | --all] [--profile-file <.ps1|.bashrc|.zshrc>]
  agent-cli-render --check [codex | claude | opencode] [参数...]              检查本机环境和交互启动方式
  agent-cli-render --native [codex | claude | opencode] [参数...]                   强制使用原版
Codex 交互启动支持消息增强或终端字符增强；帮助、版本查询和非交互命令保留原输出。`;
const cleanInput = (input) => input.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '');
async function main(args) {
  const setup = args[0] === 'setup';
  if (setup || !args.length || (args.length === 2 && args[0] === '--profile-file')) {
    const params = setup ? args.slice(1) : args;
    if (params.length && !(params.length === 2 && params[0] === '--profile-file' && params[1]))
      throw Error(help);
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      if (setup)
        throw Error(
          'setup 需要交互式终端。请改用 agent-render enable codex、agent-render enable claude 或 agent-render enable opencode。',
        );
      return console.log(help);
    }
    const { runSetup } = await import('../src/setup.js');
    return runSetup({ profileFile: params[1], version: pkgVersion, adapters });
  }
  const overrides = {};
  const options = ['--graphics', '--theme', '--scale'];
  function take(params, i) {
    const [option, value] = params.splice(i, 2);
    const key = option.slice(2);
    overrides[key] = key === 'scale' ? Number(value) : value;
    validate(overrides);
  }
  while (options.includes(args[0])) take(args, 0);
  const [cmd, action] = args;
  const integration = Boolean(cmd?.startsWith('--as-') && adapters.has(cmd.slice(5)));
  if (!integration) {
    if (['-h', '--help'].includes(cmd)) return console.log(help);
    if (cmd === '--version') return console.log(`agent-cli-render ${pkgVersion}`);
    if (cmd === 'doctor' || cmd === '--check') {
      const selected = adapters.has(action)
        ? [action]
        : cmd === 'doctor'
          ? [...adapters.keys()]
          : ['codex'];
      if (cmd === 'doctor' && action && !adapters.has(action)) throw Error(help);
      let found = false;
      for (const name of selected) {
        try {
          const result = await adapters
            .get(name)
            .diagnose(args.slice(adapters.has(action) ? 2 : 1), overrides);
          console.log(cmd === 'doctor' ? `[${name}]\n${result}` : result);
          found = true;
        } catch (e) {
          console.log(`[${name}] ${e.message}`);
        }
      }
      if (!found) process.exitCode = 1;
      return;
    }
    if (['enable', 'disable', 'status'].includes(cmd)) {
      const params = args.slice(1);
      const target = adapters.has(action) || action === '--all' ? params.shift() : 'codex';
      if (params.length && !(params.length === 2 && params[0] === '--profile-file')) throw Error(help);
      const profile = profilePath(params[1]);
      for (const name of target === '--all' ? adapters.keys() : [target]) {
        if (cmd === 'enable' && target === '--all') {
          try {
            adapters.get(name).detect();
          } catch (e) {
            console.log(`${name}: skipped · ${e.message}`);
            continue;
          }
        }
        const result = manageProfile(cmd, profile, undefined, name);
        console.log(`${name}: ${result} · ${profile}`);
      }
      if (cmd !== 'status') console.log('请重新打开对应的 Shell 使改动生效。');
      return;
    }
    if (cmd === 'config') {
      if (action === 'init') return console.log(initConfig());
      if (action) throw Error(help);
      return console.log(configPath() + '\n' + JSON.stringify(loadConfig(), null, 2));
    }
    if (cmd === 'preview' || cmd === 'graphics-test' || cmd === 'pipe') {
      const params = args.slice(1);
      const cfg = loadConfig();
      for (let i = 0; i < params.length; ) {
        if (options.includes(params[i])) take(params, i);
        else i++;
      }
      Object.assign(cfg, overrides);
      const wi = params.indexOf('--width');
      if (wi >= 0) {
        cfg.width = Number(params[wi + 1]);
        params.splice(wi, 2);
        validate(cfg);
      }
      if (params.length > 1 || (cmd === 'pipe' && params.length)) throw Error(help);
      cfg.plainBlocks = true;
      if (cmd === 'pipe') {
        // Only explicitly requested protocols can work without an input TTY.
        const { pictures } = await graphics(cfg, true);
        if (process.stdout.isTTY) cfg.tableRow = tableStyles(cfg, pictures?.theme)?.preview;
        const stream = new MarkdownStream({ ...cfg, compactFallback: true, picture: pictures?.picture });
        const write = async (plain) => {
          if (plain && !process.stdout.write(pictures ? pictures.preview(plain) : plain))
            await once(process.stdout, 'drain');
        };
        for await (const chunk of process.stdin.setEncoding('utf8'))
          await write(stream.feed(cleanInput(chunk)));
        return write(stream.feed('', true));
      }
      const input = readFileSync(
        params[0] === '-'
          ? 0
          : params[0] ||
              new URL(
                cmd === 'graphics-test' ? '../examples/graphics.md' : '../examples/demo.md',
                import.meta.url,
              ),
        'utf8',
      );
      const { pictures: images, status, reason } = await graphics(cfg, true);
      if (images) cfg.picture = images.picture;
      if (process.stdout.isTTY) cfg.tableRow = tableStyles(cfg, images?.theme)?.preview;
      if (cfg.headings && process.stdout.isTTY)
        cfg.heading = new Headings(images?.theme ?? appearance(cfg.theme)).preview;
      // Remove user control bytes before adding our own color and graphics sequences.
      const out = render(cleanInput(input), cfg);
      if (cmd === 'graphics-test')
        console.log(
          images?.byId.size ? status : `字符模式：${reason ?? '图形无法绘制，请检查窗口大小和系统字体'}`,
        );
      process.stdout.write(images ? images.preview(out) : out);
      return;
    }
  }
  const bypass = cmd === '--native';
  if (integration || bypass) args.shift();
  // Shell integrations already know their CLI. Never consume a prompt as a selector.
  const name = integration ? cmd.slice(5) : adapters.has(args[0]) ? args.shift() : 'codex';
  return adapters.get(name).launch(args, { integration, bypass, overrides });
}
try {
  await main(process.argv.slice(2));
} catch (e) {
  console.error('agent-cli-render: ' + e.message);
  process.exitCode = 1;
}
