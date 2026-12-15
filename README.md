<h1 align="center">Codex Render</h1>

<p align="center"><strong>在 Codex CLI 里直接读流程图、表格和提示块。</strong></p>

<p align="center">
  <img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-5078a1?style=flat-square">
  <img alt="Node.js 22.12 or newer" src="https://img.shields.io/badge/Node.js-%E2%89%A522.12-357c72?style=flat-square">
  <img alt="Sixel graphics" src="https://img.shields.io/badge/Graphics-Sixel-8b693b?style=flat-square">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-586579?style=flat-square"></a>
</p>

<p align="center">简体中文 · <a href="README.en.md">English</a>　 /　<a href="#快速开始">快速开始</a> · <a href="#效果对比">效果对比</a> · <a href="docs/guide.zh-CN.md">使用手册</a></p>

![订单履约：六步横向流程图、异常处理表格和支付回调提示](docs/preview-zh.png)

<sub>取自 [订单示例](examples/showcase.md)。图像由 Sixel 解码，文字按终端输出重新排版；外框仅用于展示。</sub>

Codex Render 是一个非官方的本地显示适配器。你仍然在原来的终端里输入、审批、滚动和恢复会话。它只改变助手回复的显示方式，不修改官方程序，不另开预览窗口，也不额外调用模型。

## 快速开始

需要 Windows x64、PowerShell、Node.js 22.12 或以上，以及通过 npm 安装的官方 `@openai/codex`。要显示图片，还需要支持 Sixel 的 Windows Terminal 和微软雅黑字体。

**从源码试用** · 无需修改 PowerShell 配置。首次 npm 发布前请用这个方式。

```powershell
git clone https://github.com/luo0629/codex-render.git
cd codex-render
npm ci --ignore-scripts --no-audit --no-fund
node .\bin\codex-render.js preview .\examples\showcase.md
node .\bin\codex-render.js
```

**通过 npm 安装** · 适用于已发布到 npm 的版本。

```powershell
npm install -g codex-render
codex-render --check          # 检查官方 CLI 和终端能力
codex-render graphics-test    # 离线显示登录流程图
codex-render                  # 进入会话
```

看到彩色登录流程图，就可以开始使用了。如果看到的是字符框，先看[图形排查](#为什么只显示字符框)。

<details>
<summary><strong>继续使用原来的 codex 命令</strong>（可选）</summary>

全局安装后，在常用的 PowerShell 中执行：

```powershell
codex-render enable --profile-file $PROFILE.CurrentUserAllHosts
```

新开一个同类型的 PowerShell，运行 `codex` 或 `codex resume --last`。`enable` 会先备份已有的 profile，再追加一段可移除的函数。它不会改写官方二进制文件。只想临时使用时，直接运行 `codex-render` 即可。

如果之前全局安装过 `codex-render-local`，请先用旧版 `disable` 停用接入，再卸载旧包，避免命令冲突。

</details>

## 效果对比

同一条登录流程，先看「开始」在哪里，再沿着「否」分支找到重试入口。新版把起点移到顶部，收紧判断框的留白，用形状和文字区分分支，不必只靠颜色。

| 旧版 · 终端截图 | v0.4.4 · Sixel 渲染结果 |
| :---: | :---: |
| [![旧版登录图，起点在左下方](docs/login-before.png)](docs/login-before.png) | [![新版登录图，从上到下阅读，保留两条重试回路](docs/login-flow.png)](docs/login-flow.png) |

点击图片查看大图。右图使用[相同逻辑的示例](examples/branches.md)重新生成，左图是旧版窗口截图的裁剪。

| 想看什么 | 在项目根目录试一试 |
| --- | --- |
| 判断、失败与重试 | `node .\bin\codex-render.js preview .\examples\branches.md` |
| 宽屏横向流程与窄屏折行 | `node .\bin\codex-render.js preview .\examples\horizontal.md` |
| 中文表格、提示块、时序图和饼图 | `node .\bin\codex-render.js preview .\examples\demo.md` |
| 多屏图文混排 | `node .\bin\codex-render.js preview .\examples\scroll.md` |

## 日常使用

```powershell
codex-render resume --last                # 重新渲染上次会话
codex-render --theme dark --scale 0.9     # 缩小图表，不改变终端字号
codex-render preview .\design.md          # 离线预览本地 Markdown
codex-render --graphics off               # 本次仅使用文字增强
codex-render --native resume --last       # 用原版查看消息源码
```

运行 `codex-render config init` 创建配置文件，再用 `codex-render config` 查看路径和当前值。例如，让所有表格都按列对齐，同时保持图形自动探测：

```json
{
  "graphics": "auto",
  "theme": "auto",
  "scale": 0.95,
  "tables": "grid"
}
```

[完整配置](docs/guide.zh-CN.md#配置) · [图形支持范围](docs/guide.zh-CN.md#图形渲染) · [开发与测试](docs/guide.zh-CN.md#开发测试与打包)

## 常见问题

### 为什么只显示字符框？

检查 `codex-render --check` 的 `Graphics` 行。在 Windows Terminal 里直接运行，避免输出重定向，并确认 `mermaid` 和 `graphics` 都是 `auto`。只在确认终端支持 Sixel 时尝试 `codex-render --graphics sixel graphics-test`。强制模式按每格 10 × 20 像素处理，不代表检测成功。

### 为什么滚动或缩放后图像发生变化？

图形模式仍在实验中。长图按可见行分块绘制，滚动停止后再补画一次。窗口缩放受原先预留行数限制，已经进入终端历史的像素不会重新排版。必要时用 `codex-render resume --last` 重新打开会话。

### 会改动原始会话吗？

适配器在本机通过临时回环连接处理助手消息副本，不记录正文，也不把消息传给其他服务。官方 Codex 仍按原方式访问模型和保存会话。复制图形区域可能得到占位符；需要原文时请用 `codex.cmd resume --last`。详见[工作方式与边界](docs/guide.zh-CN.md#工作方式与边界)。

### 如何停用或卸载？

```powershell
# 仅在启用过 PowerShell 接入时执行，使用启用时的同一个文件
codex-render disable --profile-file $PROFILE.CurrentUserAllHosts
# 重新打开 PowerShell 后执行
npm uninstall -g codex-render
```

---

[MIT 许可](LICENSE) · [反馈问题](https://github.com/luo0629/codex-render/issues) · [维护者发布流程](docs/publishing.md)
