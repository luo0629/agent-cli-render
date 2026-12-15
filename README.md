<div align="center">

<img src="docs/hero.svg" alt="" width="840">

<p><strong>在 Codex CLI 中原生渲染 Mermaid 流程图、对齐表格与提示块</strong></p>

<p>
  <strong>简体中文</strong> · <a href="README.en.md">English</a>
  &nbsp;&nbsp;/&nbsp;&nbsp;
  <a href="#工作原理">工作原理</a> · <a href="#快速开始">快速开始</a> · <a href="#常用命令">常用命令</a> · <a href="#配置">配置</a> · <a href="docs/guide.zh-CN.md">使用手册</a>
</p>

<br>

<img src="docs/preview-zh.png" alt="" width="780">

</div>

<br>

**Codex Render** 是面向 Windows 的非官方本地显示适配器。你在原来的终端里照常输入、审批、滚动与恢复会话，它仅增强助手回复的渲染效果，不修改官方程序，不另开预览窗口，也不额外调用模型。

## 工作原理

<p align="center">
  <img src="docs/pipeline.svg" alt="" width="840">
</p>

- **原生内联图形** — 通过 Sixel 在终端直接绘制 Mermaid 流程图、时序图、类图、ER 图、状态图、XY 图与饼图，自动探测终端深浅背景与窗口尺寸。
- **复杂流程优化** — 理顺多分支与重试回路，以胶囊、圆角矩形、菱形和分支标签清晰区分节点语义，长图支持分段滚动。
- **精准表格与排版** — 按实际终端显示列宽对齐中英文与 Emoji，窄屏自动切为堆叠视图，同步美化分级标题与 GitHub 风格提示块。
- **零侵入本地运行** — 仅在本地内存处理助手消息副本，不篡改官方 CLI 二进制文件，不记录或外传对话，随时可用 `--native` 切回原版。

<br>

<p align="center">
  <a href="docs/login-flow.png"><img src="docs/login-flow.png" alt="" width="520"></a>
  <br>
  <sub>复杂分支与重试回路的 Sixel 渲染效果（点击查看大图）</sub>
</p>

<p align="center">
  <img src="docs/divider.svg" alt="" width="840">
</p>

## 快速开始

> [!NOTE]
> 运行环境：Windows x64 · PowerShell · Node.js ≥ 22.12 · 官方 `@openai/codex`（npm 安装）· 支持 Sixel 的 Windows Terminal（建议安装微软雅黑字体）

### 安装与启动

```powershell
npm install -g codex-render
codex-render --check          # 检查环境与终端图形支持
codex-render graphics-test    # 离线测试图形渲染
codex-render                  # 启动 Codex 会话
```

### 用 `codex` 直接启动（可选）

如果习惯直接输入 `codex` 而不是 `codex-render`，执行一次 `enable` 即可接入 PowerShell：

```powershell
codex-render enable --profile-file $PROFILE.CurrentUserAllHosts
```

重新打开 PowerShell 后，直接运行 `codex` 或 `codex resume --last` 即可自动启用渲染增强。该操作会先备份原有 profile，不会改动官方程序。

如需取消接入或卸载：

```powershell
codex-render disable --profile-file $PROFILE.CurrentUserAllHosts
npm uninstall -g codex-render
```

### 从源码运行

```powershell
git clone https://github.com/luo0629/codex-render.git
cd codex-render
npm ci --ignore-scripts --no-audit --no-fund
node .\bin\codex-render.js
```

## 常用命令

| 场景 | 命令 |
| :--- | :--- |
| 重新渲染上次会话 | `codex-render resume --last` |
| 指定深色主题并缩放图表 | `codex-render --theme dark --scale 0.9` |
| 离线预览本地 Markdown | `codex-render preview .\design.md` |
| 本次仅启用文字与表格增强 | `codex-render --graphics off` |
| 临时切回原版查看原文 | `codex-render --native resume --last` |

## 配置

运行 `codex-render config init` 生成默认配置文件（`%USERPROFILE%\.codex-render\config.json`），运行 `codex-render config` 查看路径与当前生效值：

```json
{
  "graphics": "auto",
  "theme": "auto",
  "scale": 0.95,
  "tables": "grid"
}
```

| 字段 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `graphics` | `auto` | `auto` 自动协商 Sixel、`sixel` 强制图形、`off` 关闭 |
| `theme` | `auto` | `auto` 跟随终端背景，或固定为 `dark` / `light` |
| `scale` | `1` | `0.75`–`1.5`，调整图表比例，不改变终端字体 |
| `tables` | `auto` | `auto` 自适应、`grid` 网格对齐、`stack` 堆叠视图、`off` |
| `mermaid` | `auto` | `auto` 智能渲染、`compact` 紧凑字符图、`native`、`off` |

更多参数、图形支持范围与排查说明见 [完整使用手册](docs/guide.zh-CN.md)。

<br>

<p align="center">
  <img src="docs/divider.svg" alt="" width="840">
</p>

<p align="center">
  <sub>基于 <a href="LICENSE">MIT License</a> 开源</sub>
</p>
