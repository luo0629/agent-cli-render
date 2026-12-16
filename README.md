<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg">
    <img src="docs/hero.svg" width="332" alt="Codex Render">
  </picture>
</p>

<p align="center">在 Codex CLI 的回复里直接看 Mermaid 图、对齐表格与提示块，无需切换窗口。</p>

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

> [!NOTE]
> **运行环境**：Windows、Linux（glibc）或 macOS，支持 x64 和 ARM64。需要 Node.js ≥ 22.12 和官方 Codex CLI（npm、Homebrew 或独立可执行文件）。图形模式自动使用系统字体，需要支持 Sixel 或 Kitty 图形协议的终端；未探测到支持时保留文字排版。

```sh
npm install -g codex-render
codex-render graphics-test    # 离线预览登录流程图，验证图形支持
codex-render                  # 启动 Codex 会话
```

> [!TIP]
> 若仅显示字符框，可运行 `codex-render --check` 检查 Codex 版本、接口、系统字体和终端图形协议。

### 用原来的 `codex` 命令启动（可选）

不想每次都输入 `codex-render`？运行下面命令后**重开终端**，之后直接运行 `codex` 或 `codex resume --last` 就会自动启用渲染增强：

```sh
codex-render enable

# 若系统有多个 Shell 需手动指定配置文件（可选）：
# codex-render enable --profile-file $PROFILE.CurrentUserAllHosts  # Windows PowerShell
# codex-render enable --profile-file ~/.zshrc                      # macOS / Linux Zsh
# codex-render enable --profile-file ~/.bashrc                     # Linux Bash
```

该命令会自动适配当前终端，写入前先备份原配置文件，不修改官方程序。

**启用后仍使用官方 `codex` 的命令和参数**，例如 `codex -m gpt-5 -C . --search`、`codex resume --last`。参数不会被当成 `codex-render` 的管理命令。升级后可再运行一次 `codex-render enable` 来更新接入片段。

- 兼容的交互会话启用增强。`exec`、帮助、管道、重定向和未知选项交给官方 CLI。沙箱、额外目录、自定义远程连接等无法保证等价的调用（如 `-s`、`--add-dir`、`--remote`）也使用原版，不删除参数来强行画图。参数是否有效以你安装的 Codex 为准。用 `codex-render --check -m gpt-5` 预判交互启动方式，不会执行该命令。
- 可用 `CODEX_RENDER_CODEX_BIN` 指定官方原生程序的绝对路径；`CODEX_RENDER_DEBUG=1` 可查看交互调用改用原版的原因。渲染设置请用 `codex-render config` 查看，而不是传给 `codex`。

> 需要取消或卸载时，运行 `codex-render disable`（重开终端恢复原版），再执行 `npm uninstall -g codex-render`。

## 渲染示例

表格按中英文和 Emoji 的实际终端宽度对齐；窗口较窄时自动转为字段列表，避免长句挤进窄列。（[示例源码](examples/showcase.md)）

<p align="center">
  <img src="docs/preview-zh.png" width="780" alt="">
</p>

> 图形模式支持常用流程图、时序图、类图、ER 图、状态图、XY 图与简单饼图；也支持简单甘特图、缩进思维导图和基础块级公式。复杂语法保留文字或源码。

## 常用命令

| 场景 | 命令 |
| :--- | :--- |
| 重新渲染上次会话 | `codex-render resume --last` |
| 离线预览本地 Markdown | `codex-render preview ./design.md` |
| 将图表缩放比例设为 90% | `codex-render --scale 0.9` |
| 强制使用浅色 / 深色主题 | `codex-render --theme light` |
| 关闭图形，仅保留文字排版 | `codex-render --graphics off` |
| 用原版界面查看原始回复 | `codex-render --native resume --last` |

## 配置

运行 `codex-render config init` 创建配置文件（`~/.codex-render/config.json`），运行 `codex-render config` 查看当前生效值：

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

也可通过环境变量 `CODEX_RENDER_CONFIG` 指定配置文件路径，更多参数见 [完整使用手册](docs/guide.zh-CN.md#配置)。

## 工作原理

Codex Render 是一个非官方的跨平台本地显示适配器。它仅在内存中处理助手回复副本，并将图表直接绘制在原终端窗口中；输入、审批与会话历史仍完全由官方 CLI 管理，不修改官方二进制文件，也不会发起额外模型请求。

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
