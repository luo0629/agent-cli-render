#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { configPath, initConfig, loadConfig, validate } from '../src/config.js';
import { findCodex, interactive, native, bridge, version } from '../src/bridge.js';
import { profilePath, manageProfile } from '../src/profile.js';
import { render } from '../src/stream.js';
const help = `codex-render 0.2.0  •  非官方 Codex CLI 终端增强工具
  codex-render [--no-alt-screen] ["提示词"]
  codex-render resume [--last | 会话 ID]
  codex-render preview [文件.md | -] [--width 80]    离线预览，- 为标准输入
  codex-render config [init]                         查看配置 / 新建配置文件
  codex-render enable | disable | status [--profile-file <.ps1>]
  codex-render --check                             检查本机环境
  codex-render --native [参数...]                   强制使用原版
不支持的参数和非交互式命令交还原版处理。`;
function main(args) {
  const [cmd, action, ...rest] = args;
  const integration = cmd === '--as-codex';
  if (!integration) {
    if (['-h', '--help'].includes(cmd)) return console.log(help);
    if (cmd === '--version') return console.log('codex-render 0.2.0');
    if (cmd === '--check') {
      const exe = findCodex();
      loadConfig();
      console.log(
        `${exe}\n${version(exe)}\nNode ${process.version} · ${process.platform} ${process.arch}\nConfig: ${configPath()}`,
      );
      return;
    }
    if (['enable', 'disable', 'status'].includes(cmd)) {
      if (args.length !== 1 && !(args.length === 3 && action === '--profile-file')) throw Error(help);
      const profile = profilePath(rest[0]);
      const result = manageProfile(cmd, profile);
      console.log(`${result} · ${profile}`);
      if (cmd !== 'status') console.log('请重新打开 PowerShell 使改动生效。');
      return;
    }
    if (cmd === 'config') {
      if (action === 'init') return console.log(initConfig());
      if (action) throw Error(help);
      return console.log(configPath() + '\n' + JSON.stringify(loadConfig(), null, 2));
    }
    if (cmd === 'preview') {
      const params = args.slice(1),
        index = params.indexOf('--width');
      const cfg = loadConfig();
      if (index >= 0) {
        cfg.width = Number(params[index + 1]);
        params.splice(index, 2);
        validate(cfg);
      }
      if (params.length > 1) throw Error(help);
      const input = readFileSync(
        params[0] === '-' ? 0 : params[0] || new URL('../examples/demo.md', import.meta.url),
        'utf8',
      );
      const out = render(input, cfg).replace(/^```text\n([\s\S]*?)\n```(?=\r?$)/gm, '$1');
      process.stdout.write(out.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, ''));
      return;
    }
  }
  const exe = findCodex();
  if (cmd === '--native') return native(exe, args.slice(1));
  if (integration) args = args.slice(1);
  if (!process.stdin.isTTY || !process.stdout.isTTY || !interactive(args)) return native(exe, args);
  let cfg;
  try {
    cfg = loadConfig();
  } catch (e) {
    console.error(e.message);
    return native(exe, args);
  }
  if (!cfg.enabled) return native(exe, args);
  bridge(exe, args, cfg);
}
try {
  main(process.argv.slice(2));
} catch (e) {
  console.error('codex-render: ' + e.message);
  process.exitCode = 1;
}
