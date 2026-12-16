<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg">
    <img src="docs/hero.svg" width="434" alt="Agent CLI Render">
  </picture>
</p>

<p align="center">在 Codex CLI 和 Claude Code 的回复里直接看 Mermaid 图、对齐表格与提示块，无需切换窗口。</p>

<p align="center"><strong>Windows · Linux · macOS</strong> &nbsp;|&nbsp; x64 · ARM64</p>

<p align="center">
  简体中文 &nbsp;·&nbsp; <a href="README.en.md">English</a>
</p>

<br>

<p align="center">
  <picture>
    <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/compare-zh-dark-narrow.png">
    <source media="(max-width: 600px)" srcset="docs/compare-zh-light-narrow.png">
    <source media="(prefers-color-scheme: dark)" srcset="docs/compare-zh-dark.png">
    <img src="docs/compare-zh-light.png" width="868" alt="Mermaid 源码与 Codex CLI 终端 Sixel 渲染对照">
  </picture>
</p>

<br>

## 快速开始

需要 Node.js ≥ 22.12 和你要使用的官方 CLI。只用 Claude Code 不需要安装 Codex，反之亦然。仅预览 Markdown 不需要安装任何 AI CLI。

**Agent CLI Render** 原名 `codex-render`。npm 包名是 `agent-cli-render`，安装后可用 `agent-render` 作为命令简写。

**从 npm 安装**（新包发布后可用）：

```sh
npm install -g agent-cli-render
```

**从源码安装**（首次发布前可用）：下载本仓库，在项目根目录运行：

```sh
npm pack --ignore-scripts
npm install -g ./agent-cli-render-0.5.0.tgz
```

检查环境，然后选择一个 CLI 启动：

```sh
agent-render doctor              # 查看两个 CLI 的安装、接入方式和图形支持
agent-render codex               # 启动 Codex；也可以直接运行 agent-cli-render
agent-render claude              # 启动 Claude Code
```

| CLI | 增强方式 | 使用示例 |
| :--- | :--- | :--- |
| Codex CLI | 官方 `app-server` + `--remote`，支持重新渲染历史回复 | `agent-cli-render codex resume --last` |
| Claude Code ≥ 2.1.152 | 官方 `MessageDisplay` Hook，处理本次会话中新生成的助手回复 | `agent-cli-render claude --continue` |

支持 Sixel 或 Kitty 的终端可显示内联图片，其他终端保留文字排版。运行 `agent-cli-render graphics-test` 离线试画。**渲染选项放在 CLI 名之前**，例如 `agent-cli-render --graphics off claude --model sonnet`。CLI 名之后的参数交给官方程序。`agent-cli-render --native claude` 可完全绕过增强。

Claude Code 的显示 Hook 仅在启动时通过 `--settings` 临时加载，不写入 `~/.claude/settings.json`。旧版本、`-p`、已有 `--settings`、帮助、管理命令、管道和无法确认兼容的参数均走原版。组织策略禁用 Hook 时可能只显示原文。需要渲染非交互 Markdown 时，显式使用 `claude -p "用表格对比两种排序算法" | agent-cli-render pipe`。

### 保留原来的 `codex` / `claude` 命令（可选）

```sh
agent-render enable codex        # 只接入 Codex
agent-render enable claude       # 只接入 Claude Code
# 或者一次接入已安装的两个 CLI：agent-cli-render enable --all
agent-render status --all
```

重新打开终端后，直接使用 `codex` 或 `claude`。工具会先备份 Shell 配置，不改官方程序。可以追加 `--profile-file` 指定 `$PROFILE.CurrentUserAllHosts`、`~/.zshrc` 或 `~/.bashrc`。可分别执行 `agent-cli-render disable claude` 或 `agent-cli-render disable codex`。卸载前请先运行 `agent-cli-render disable --all`，重开终端，再运行 `npm uninstall -g agent-cli-render`。

**从旧版迁移**：用过 `codex-render` 的用户先运行 `agent-render disable codex`，再运行 `agent-render enable codex`。用过 `ai-render` 的用户可直接运行 `agent-render enable --all` 更新托管片段。`agent-render config init` 会将旧配置复制到新目录，不删除旧文件。

## 渲染示例

表格按中英文和 Emoji 的实际终端宽度对齐；窗口较窄时自动转为字段列表，避免长句挤进窄列。（[示例源码](examples/showcase.md)）

<p align="center">
  <img src="docs/preview-zh.png" width="780" alt="">
</p>

> 图形模式支持常用流程图、时序图、类图、ER 图、状态图、XY 图与简单饼图；也支持简单甘特图、缩进思维导图和基础块级公式。复杂语法保留文字或源码。

## 常用命令

| 场景 | 命令 |
| :--- | :--- |
| 重新渲染上次会话 | `agent-cli-render resume --last` |
| 离线预览本地 Markdown | `agent-cli-render preview ./design.md` |
| 将图表缩放比例设为 90% | `agent-cli-render --scale 0.9` |
| 强制使用浅色 / 深色主题 | `agent-cli-render --theme light` |
| 关闭图形，仅保留文字排版 | `agent-cli-render --graphics off` |
| 用原版界面查看原始回复 | `agent-cli-render --native resume --last` |

## 配置

运行 `agent-cli-render config init` 创建配置文件（`~/.agent-cli-render/config.json`），运行 `agent-cli-render config` 查看当前生效值：

```json
{
  "theme": "auto",
  "scale": 0.9,
  "tables": "grid"
}
```

| 选项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `graphics` | `auto` | `auto` 自动检测、`sixel` / `kitty` 强制协议、`off` 关闭 |
| `diagramSource` | `hidden` | `below` 在图下附可复制的 Mermaid 源码，`only` 只显示源码 |
| `tmuxPassthrough` | `false` | VS Code、SSH、tmux 默认探测；仅在 tmux 已允许透传时开启此项 |
| `math` | `true` | 图形模式下显示 `$$...$$` / `math` 围栏中的基础公式 |
| `imageRoot` | `""` | 默认不读图片。填入专用目录绝对路径后，仅显示目录内的相对路径 PNG，不联网 |
| `theme` | `auto` | `auto` 跟随终端背景，或固定 `dark` / `light` |
| `scale` | `1` | `0.75`–`1.5`，仅缩放图表，不改变终端字体 |
| `tables` | `auto` | `auto` 自适应、`grid` 网格对齐、`stack` 堆叠视图、`off` |
| `mermaid` | `auto` | `auto`（启用图形）、`compact`、`native`、`off` |
| `headings` / `alerts` | `true` | 设为 `false` 可分别关闭标题或提示块增强 |

也可通过环境变量 `AGENT_CLI_RENDER_CONFIG` 指定配置文件路径，更多参数见 [完整使用手册](docs/guide.zh-CN.md#配置)。

## 工作原理

Agent CLI Render 是一个非官方的跨平台本地显示适配器。它仅在内存中处理助手回复副本，并将图表直接绘制在原终端窗口中；输入、审批与会话历史仍完全由官方 CLI 管理，不修改官方二进制文件，也不会发起额外模型请求。

<p align="center">
  <img src="docs/pipeline.svg" width="840" alt="">
</p>

## 社区与致谢

本项目感谢 **[LINUX DO](https://linux.do/)** 社区的开放分享氛围与佬友们的反馈支持！

<p align="center">
  <img src="docs/divider.svg" width="840" alt="">
</p>

<p align="center">
  <sub>基于 <a href="LICENSE">MIT License</a> 开源</sub>
</p>
