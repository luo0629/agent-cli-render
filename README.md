<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg">
    <img src="docs/hero.svg" width="434" alt="Agent CLI Render">
  </picture>
</p>

<p align="center">在 Codex CLI、Claude Code 和 OpenCode 的回复里直接看 Mermaid 图、对齐表格与提示块，无需切换窗口。</p>

<p align="center">
  <a href="https://www.npmjs.com/package/agent-cli-render"><img src="https://img.shields.io/npm/v/agent-cli-render?color=cb3837&amp;logo=npm&amp;logoColor=white" alt="npm version"></a>
  <a href="#下载趋势"><img src="https://raw.githubusercontent.com/luo0629/agent-cli-render/charts/downloads-badge.svg" alt="Cumulative project npm downloads"></a>
  <a href="https://github.com/luo0629/agent-cli-render/releases"><img src="https://img.shields.io/github/downloads/luo0629/agent-cli-render/total?label=release%20downloads&amp;logo=github&amp;color=087e77" alt="GitHub Release downloads"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%3E%3D22.12-339933?logo=node.js&amp;logoColor=white" alt="Node.js ≥ 22.12"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
</p>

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

需要 Node.js ≥ 22.12，以及 Codex CLI、Claude Code（≥ 2.1.152）或 OpenCode（支持 `serve` 和 `attach`）。

**1. 安装或更新**

```sh
npm install -g agent-cli-render@latest
```

已接入的用户更新后重启 CLI 即可，无需重复配置。

**2. 首次使用：打开配置界面，选择要接入的 CLI**

```sh
agent-render
```

<p align="center"><img src="docs/setup-zh.png" width="760" alt="agent-render 交互式接入选择界面"></p>

重新打开终端，直接运行 `codex`、`claude` 或 `opencode`，试着问：**用 Mermaid 画一个用户登录流程图。**

如果只看到文字，退出会话后运行 `agent-render graphics-test`，检查终端能否显示图片。

### 临时启动、恢复与卸载

不想修改 Shell 配置时，可直接临时启动：

```sh
agent-render codex
agent-render claude
agent-render opencode
```

Codex 带启动参数也可渲染。若启动器不加载 Shell 配置，把启动命令中的 `codex` 换成 `agent-render codex`，后面的参数照旧。部分本地专用参数使用终端字符增强，仅处理能放入原有行数的完整内容。

OpenCode 的新回复和恢复的历史消息都能渲染，保存在会话里的仍是原始 Markdown。若找不到 `opencode`，可将 `AGENT_CLI_RENDER_OPENCODE_BIN` 设为原生可执行文件的绝对路径（不是启动脚本）。

取消接入或卸载（接入时会自动备份 Shell 配置）：

```sh
agent-render disable --all         # 恢复原命令，然后重开终端
npm uninstall -g agent-cli-render  # 卸载
```

## 渲染示例

支持深浅主题自动切换的终端图表与数学公式总览；表格同样按中英文和 Emoji 的实际终端宽度对齐，窗口较窄时自动转为字段列表。

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/showcase-zh-dark.jpg">
    <img src="docs/showcase-zh-light.jpg" width="760" alt="Agent CLI Render 渲染示例总览：流程图、数学公式、甘特图、XY 图、饼图、时序图与思维导图">
  </picture>
</p>

- **图表**支持常用流程图、时序图、类图、ER 图、状态图、XY 图、简单饼图和甘特图，以及缩进思维导图。节点中的 Emoji 使用随包提供的单色字体。
- **结构化文字**适用于用户旅程、时间线、Git 分支图、四象限图、桑基图、块图、看板、架构图和雷达图。长流程链可以按顺序紧凑显示，设置 `diagramSource: "below"` 可同时查看源码。
- **公式与提示块**支持多重积分、带文字的箭头、上下堆叠和常用化学式。行内公式保留可复制文字，复杂独立公式可用图形排版。提示块内的粗体、代码和链接按可见宽度对齐。

## 常用命令

| 场景 | 命令 |
| :--- | :--- |
| 检查安装和终端支持 | `agent-render doctor` |
| 继续上次 Claude Code 会话 | `agent-render claude --continue` |
| 继续上次 Codex 会话 | `agent-render codex resume --last` |
| 继续上次 OpenCode 会话 | `agent-render opencode --continue` |
| 检查 OpenCode 交互启动方式 | `agent-render --check opencode` |
| 离线预览本地 Markdown | `agent-render preview ./design.md` |
| 将图表缩放比例设为 90% | `agent-render --scale 0.9` |
| 强制使用浅色 / 深色主题 | `agent-render --theme light` |
| 关闭图形，仅保留文字排版 | `agent-render --graphics off` |
| 用原版界面查看原始回复 | `agent-render --native resume --last` |

## 配置

运行 `agent-render config init` 创建配置文件（`~/.agent-cli-render/config.json`），运行 `agent-render config` 查看当前生效值：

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
| `math` | `true` | 识别 `$...$`、`\(...\)`、`$$...$$`、`\[...\]` 和 `math` / `latex` 代码块。不支持图形时显示文本 |
| `imageRoot` | `""` | 默认不读图片。填入专用目录绝对路径后，仅显示目录内的相对路径 PNG，不联网 |
| `theme` | `auto` | `auto` 跟随终端背景，或固定 `dark` / `light` |
| `scale` | `1` | `0.75`–`1.5`，缩放图形，不改变终端字体 |
| `tables` | `auto` | `auto` 自适应、`grid` 网格对齐、`stack` 堆叠视图、`off` |
| `mermaid` | `auto` | `auto`、`compact`、`native`、`off` |
| `headings` / `alerts` | `true` | 设为 `false` 可分别关闭标题或提示块增强 |

也可通过环境变量 `AGENT_CLI_RENDER_CONFIG` 指定配置文件路径，更多参数见 [完整使用手册](docs/guide.zh-CN.md#配置)。

交互式 Windows Terminal 会在渲染前测量数学符号、框线和条形的列宽。用 `agent-render preview examples/terminal-width.md --graphics off` 可检查当前字体。管道、重定向或探测超时时，宽度不确定的字符默认占一列。可将 `AGENT_CLI_RENDER_AMBIGUOUS_WIDTH` 设为 `2` 或 `1` 手动指定并跳过探测。

文字模式用数学粗体保留 `\mathbf{F}` 中的拉丁字母，积分上下标默认靠右，写成 `\int\limits` 可改为上下居中。Sixel 模式增强了细笔画的对比度。用 `agent-render preview examples/terminal-width.md --graphics auto --scale 1.5` 可在支持图形的终端放大查看。

## 工作原理

Agent CLI Render 是一个非官方的跨平台本地显示适配器。它仅在内存中处理助手回复副本，并将图表直接绘制在原终端窗口中；输入、审批与会话历史仍完全由官方 CLI 管理，不修改官方二进制文件，也不会发起额外模型请求。

<p align="center">
  <img src="docs/pipeline.svg" width="840" alt="">
</p>

## 下载趋势

<p align="center">
  <a href="https://github.com/luo0629/agent-cli-render/blob/charts/daily.json">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/luo0629/agent-cli-render/charts/downloads-dark.svg">
      <img src="https://raw.githubusercontent.com/luo0629/agent-cli-render/charts/downloads-light.svg" width="100%" alt="Agent CLI Render 项目累计 npm 下载量（含历史版本）">
    </picture>
  </a>
</p>

## 社区与致谢

本项目感谢 **[LINUX DO](https://linux.do/)** 社区的开放分享氛围与佬友们的反馈支持！

<p align="center">
  <img src="docs/divider.svg" width="840" alt="">
</p>

<p align="center">
  <sub>基于 <a href="LICENSE">MIT License</a> 开源</sub>
</p>
