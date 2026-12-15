<div align="center">

<h1>Codex Render</h1>

<p><strong>在 Codex CLI 中原生渲染 Mermaid 流程图、对齐表格与提示块</strong></p>

<p>
  <img alt="Windows x64" src="https://img.shields.io/badge/Platform-Windows%20x64-2f5d8a?style=flat-square">
  <img alt="Node.js 22.12+" src="https://img.shields.io/badge/Node.js-%E2%89%A522.12-2d7a68?style=flat-square">
  <img alt="Sixel Graphics" src="https://img.shields.io/badge/Graphics-Sixel-8a6b38?style=flat-square">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-4f5b6b?style=flat-square"></a>
</p>

<p>
  <strong>简体中文</strong> · <a href="README.en.md">English</a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="#核心特性">核心特性</a> · <a href="#快速开始">快速开始</a> · <a href="#常用命令">常用命令</a> · <a href="#配置说明">配置说明</a> · <a href="docs/guide.zh-CN.md">使用手册</a>
</p>

<br>

<img src="docs/preview-zh.png" alt="Codex Render 渲染效果预览" width="760">

</div>

<br>

**Codex Render** 是一个非官方的本地显示适配器。你在原来的终端里照常输入、审批、滚动与恢复会话，它仅优化助手回复的呈现方式，不修改官方程序，不另开预览窗口，也不额外调用模型。

## 核心特性

| 特性 | 说明 |
| :--- | :--- |
| **内联图形渲染** | 通过 Sixel 直接在终端绘制 Mermaid 流程图、时序图、类图、ER 图、状态图、XY 图与饼图，自动适配深浅主题与窗口尺寸。 |
| **复杂流程优化** | 自动理顺多分支与重试回路，使用圆角矩形、菱形、胶囊与分支标签区分节点逻辑，长图支持分屏滚动显示。 |
| **表格与排版增强** | 按真实终端列宽对齐中英文与 Emoji 表格，过宽自动切换堆叠视图；同步增强分级标题与 GitHub 风格提示块。 |
| **无侵入本地运行** | 完全在本地内存处理显示层，不篡改官方 CLI 二进制文件，不记录或上传会话内容，随时可用 `--native` 回到原版。 |

<details>
<summary>查看复杂分支流程图渲染效果</summary>

<p align="center">
  <img src="docs/login-flow.png" alt="复杂分支流程图渲染效果" width="560">
</p>

</details>

## 快速开始

> **环境要求**：Windows x64 · PowerShell · Node.js ≥ 22.12 · 官方 `@openai/codex`（通过 npm 安装）· 支持 Sixel 的 Windows Terminal（建议安装微软雅黑字体）

```powershell
# 全局安装
npm install -g codex-render

# 检查环境与终端图形支持
codex-render --check
codex-render graphics-test

# 启动会话
codex-render
```

<details>
<summary><strong>继续使用原来的 <code>codex</code> 命令</strong>（可选）</summary>

全局安装后，在常用的 PowerShell 中执行：

```powershell
codex-render enable --profile-file $PROFILE.CurrentUserAllHosts
```

重新打开一个同类型的 PowerShell，即可直接使用 `codex` 或 `codex resume --last`。`enable` 会先备份原有 profile，再追加一段可随时移除的函数，不会修改官方二进制文件。

如需停用或卸载：

```powershell
# 停用接入（使用启用时的同一个 profile 文件）
codex-render disable --profile-file $PROFILE.CurrentUserAllHosts

# 重新打开 PowerShell 后卸载
npm uninstall -g codex-render
```

</details>

<details>
<summary><strong>从源码试用</strong>（无需修改 PowerShell 配置）</summary>

```powershell
git clone https://github.com/luo0629/codex-render.git
cd codex-render
npm ci --ignore-scripts --no-audit --no-fund
node .\bin\codex-render.js
```

</details>

## 常用命令

```powershell
codex-render resume --last              # 重新渲染上次会话
codex-render --theme dark --scale 0.9   # 指定深色主题并缩放图表
codex-render preview .\design.md        # 离线预览本地 Markdown 文件
codex-render --graphics off             # 本次仅使用文字与表格增强
codex-render --native resume --last     # 临时使用原版界面查看原文
```

## 配置说明

运行 `codex-render config init` 创建配置文件，运行 `codex-render config` 查看文件路径与当前生效值：

```json
{
  "graphics": "auto",
  "theme": "auto",
  "scale": 0.95,
  "tables": "grid"
}
```

更多配置项、图形支持范围与排查细节，请参阅 [完整使用手册](docs/guide.zh-CN.md)。

## 开源协议

本项目基于 [MIT License](LICENSE) 开源。
