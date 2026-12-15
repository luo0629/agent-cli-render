<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg">
    <img src="docs/hero.svg" width="332" alt="Codex Render">
  </picture>
</p>

<p align="center">在 Codex CLI 的回复里直接看 Mermaid 图、对齐表格与提示块，无需切换窗口。</p>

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
> **运行环境**：Windows x64 · PowerShell · Node.js ≥ 22.12 · npm 版 `@openai/codex`。图形模式需要支持 Sixel 的 Windows Terminal 与微软雅黑字体。

```powershell
npm install -g codex-render
codex-render graphics-test    # 离线预览登录流程图，验证图形支持
codex-render                  # 启动 Codex 会话
```

> [!TIP]
> 若仅显示字符框，可运行 `codex-render --check` 检查终端的 Sixel 支持。

### 使用 `codex` 命令直接启动（可选）

接入 PowerShell 后，重开终端即可直接运行 `codex`（自动备份原配置，不修改官方程序）：

```powershell
codex-render enable --profile-file $PROFILE.CurrentUserAllHosts
```

如需取消接入或卸载：

```powershell
codex-render disable --profile-file $PROFILE.CurrentUserAllHosts
npm uninstall -g codex-render
```

## 渲染示例

### 订单履约 · 横向流程图、中文表格与提示块

表格按中英文和 Emoji 的实际终端宽度对齐；窗口较窄时自动转为字段列表，避免长句挤进窄列。（[示例源码](examples/showcase.md)）

<p align="center">
  <img src="docs/preview-zh.png" width="780" alt="">
</p>

### 用户登录 · 条件分支、失败重试与长图滚动

从顶部起点自上而下阅读，圆角矩形表示步骤、菱形标出判断、红绿语义区分异常与成功，长图自动分段绘制。（[示例源码](examples/branches.md)）

<p align="center">
  <a href="docs/login-flow.png"><img src="docs/login-flow.png" width="580" alt=""></a>
</p>

> 图形模式支持常用流程图、时序图、类图、ER 图、状态图、XY 图与简单饼图；甘特图与思维导图以清晰文字排版展示。

## 常用命令

| 场景 | 命令 |
| :--- | :--- |
| 重新渲染上次会话 | `codex-render resume --last` |
| 离线预览本地 Markdown | `codex-render preview .\design.md` |
| 将图表缩放比例设为 90% | `codex-render --scale 0.9` |
| 强制使用浅色 / 深色主题 | `codex-render --theme light` |
| 关闭图形，仅保留文字排版 | `codex-render --graphics off` |
| 用原版界面查看原始回复 | `codex-render --native resume --last` |

## 配置

运行 `codex-render config init` 创建配置文件（`%USERPROFILE%\.codex-render\config.json`），运行 `codex-render config` 查看当前生效值：

```json
{
  "theme": "auto",
  "scale": 0.9,
  "tables": "grid"
}
```

| 选项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `graphics` | `auto` | `auto` 自动检测、`sixel` 强制图形、`off` 关闭 |
| `theme` | `auto` | `auto` 跟随终端背景，或固定 `dark` / `light` |
| `scale` | `1` | `0.75`–`1.5`，仅缩放图表，不改变终端字体 |
| `tables` | `auto` | `auto` 自适应、`grid` 网格对齐、`stack` 堆叠视图、`off` |
| `mermaid` | `auto` | `auto`（启用图形）、`compact`、`native`、`off` |
| `headings` / `alerts` | `true` | 设为 `false` 可分别关闭标题或提示块增强 |

也可通过环境变量 `CODEX_RENDER_CONFIG` 指定配置文件路径，更多参数见 [完整使用手册](docs/guide.zh-CN.md#配置)。

## 工作原理

Codex Render 是一个非官方的 Windows 本地显示适配器。它仅在内存中处理助手回复副本，并将图表直接绘制在原终端窗口中；输入、审批与会话历史仍完全由官方 CLI 管理，不修改官方二进制文件，也不会发起额外模型请求。

<p align="center">
  <img src="docs/pipeline.svg" width="840" alt="">
</p>

<p align="center">
  <img src="docs/divider.svg" width="840" alt="">
</p>

<p align="center">
  <sub>基于 <a href="LICENSE">MIT License</a> 开源</sub>
</p>
