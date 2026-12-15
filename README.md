# Codex Render 0.4.4

在官方 Codex CLI 的原终端里阅读长流程图、中文表格和 GitHub 风格提示块。不弹窗、不替换 Codex、不需要第二次模型调用。它是**非官方的本地显示适配器**，不是 OpenAI 内置插件，也不是 Codex 的 Fork。

## 0.4.4：在原生会话里显示彩色图（实验性）

图形模式在**当前 Windows Terminal** 里显示真实像素，不开浏览器、侧栏或第二个窗口。保留官方 Codex 输入框。需要 Windows x64、微软雅黑字体及支持 Sixel 的 Windows Terminal。安装后先运行：

```powershell
codex-render graphics-test .\examples\branches.md    # 自适应判断分支图（项目目录）
codex-render graphics-test .\examples\scroll.md      # 多屏图文预览（项目目录）
codex-render graphics-test .\examples\horizontal.md  # 在项目目录预览横向流程
codex-render graphics-test                # 离线登录流程示例，不调用模型
codex-render graphics-test --theme dark    # 深色图，自动适配可用宽高
codex-render graphics-test --theme light   # 亮色图
codex-render --theme dark --scale 1.15     # 进入原生会话，适当放大图表
codex-render --check                      # Graphics: Sixel 10x20 或 text
codex-render                              # 自动检测后进入官方界面
codex-render --graphics off               # 单次退回 0.2 的文字模式
```

- **滚动与长图**：默认 Codex 会话在同一次屏幕更新里处理文字和可见图片，清除移出区域的旧图。可见区域分块写入；滚动停止约 120 毫秒后，在备用屏幕按当前可见位置补画一次。复杂登录图、时序图等高度超出一屏时可分段显示（最多 96 行、1920 像素，宽度仍需足够）。离线预览分段预留位置。使用新版本时请退出旧会话，再用新版 `codex-render resume --last` 打开。
- **配色**：默认在启动时通过 OSC 11 查询实际背景色，按亮度选择深浅配色。未收到背景色应答时会参考 `COLORFGBG`，最后默认深色。`--graphics sixel` 跳过全部探测，浅色终端可加 `--theme light`。更换终端配色后重新启动即可。流程图的普通步骤、判断、起止分别采用蓝灰圆角矩形、暖色圆角菱形、青绿色胶囊。`style` 和 `classDef` 中常见的红色和绿色十六进制填充会映射到柔和的红色和青绿色；文字颜色随主题调整，不逐字复刻作者配色。
- **尺寸与文字**：默认参考终端单元格高度控制字号，预留 6 行交互区域后，以剩余高度的 70% 为优先目标。纵向单行标签分支图优先收紧菱形留白，保留文字比例。简单单入口重试图会尝试让起点回到顶部，保留回路箭头。图太长时优先保留可读字号，再分屏显示；窗口缩放后已显示的图仍受原有占位行数限制。`--scale` 调整期望大小，仍受可用列数、行数和像素上限约束。示例会紧凑排列标题、图和说明。`#` 到 `######` 标题在交互预览和图形会话中显示为分级标题，代码围栏内的注释不变；`NO_COLOR` 可关闭新增标题颜色。重定向预览仍保留 Markdown 标题，不写入图形或颜色转义序列。
- **怎么判断成功**：`graphics-test` 应显示彩色的「用户登录」流程图，含橙色菱形、红色错误分支、绿色成功节点；图下方的说明不应重叠。若是字符框，先确认没有重定向、未处于 IDE/多路复用器中，且配置为 `mermaid: auto`。在已知支持 Sixel 的 Windows Terminal 中可尝试 `codex-render --graphics sixel graphics-test`，显示正常后再试 `codex-render --graphics sixel`。强制模式跳过协商，假定每格 10×20 个 Sixel 像素，不支持的终端可能不显示图片。
- **图形范围**：常用流程图（包括分支、回路、子图）、时序图、类图、ER 图、状态图、XY 图、简单饼图。无分支的长横向矩形链（`flowchart LR`）优先排成单行，宽度不足时先折行节点文字，再按可用宽度分排。每排都从左往右读，行尾的箭头连接到下一排开头。使用本地 SVG 排版和位图渲染，不执行 Mermaid 脚本或下载字体、图片。不是完整的 Mermaid.js；不支持的语法、过大或难以辨认的图走原有字符/源码路径。甘特图、思维导图、表格和提示块仍使用文字；未实现任意 Markdown 图片、公式图片或 Kitty/iTerm2 协议。
- **工作方式**：自动模式以终端实际应答为准。即使 Windows Terminal 继承了 `TERM=dumb`，仍会探测 Sixel 和单元格尺寸。只有明确声明 Sixel 的 Windows Terminal 缺少尺寸应答时才使用 10×20 默认值。没有 Sixel 应答或输出重定向时保留文字，`graphics-test` 和 `--check` 会显示具体原因。图形开启时通过 ConPTY 启动同一个官方界面，按完整 Mermaid 块预留行，镜像屏幕定位后再向外层终端写入 Sixel。每次会话最多注册 64 张不同的图，在内存里保留最近使用的几张位图。会话文件保存原文；TUI 复制文本可能包含占位符，若需源码请用原版打开会话。
- **已知边界**：窗口变窄时在原有行数内重绘可见部分，不会重新排布已经进入终端滚动历史的像素。极窄窗口、快速缩放、特殊输入法与终端主题仍需实机验证。`--graphics off` 可绕过伪终端；`--native` 完全绕过适配器。不会修改官方二进制。

## 先试一下

当前针对 **Windows x64、PowerShell、Node.js ≥22.12 和通过 npm 安装的官方 Codex**。验证版本：Node 24.9.0、Codex CLI 0.177.4。在 PowerShell 中克隆仓库并安装依赖：

```powershell
git clone https://github.com/luo0629/codex-render.git
cd codex-render
npm ci --ignore-scripts --no-audit --no-fund
npm run demo                              # 离线示例，不连接模型
node .\bin\codex-render.js --check       # 检查官方程序和配置
node .\bin\codex-render.js               # 当前终端试用，不修改 PowerShell
```

### 从仓库打包并接入 PowerShell

在上一步的仓库目录中执行。安装包包含运行依赖，打包后可离线安装。

```powershell
New-Item -ItemType Directory -Force .\outputs | Out-Null
npm pack --ignore-scripts --pack-destination .\outputs
npm install -g --offline --ignore-scripts --no-audit --no-fund .\outputs\codex-render-local-0.4.4.tgz
codex-render --check
codex-render preview --width 60
codex-render enable --profile-file $PROFILE.CurrentUserAllHosts
```

关闭后新开一个**同类型的 PowerShell**，进入平时的项目目录，直接运行 `codex` 或 `codex resume --last`。若不想改配置，跳过 `enable`，只在需要时运行 `codex-render`。npm 包名为 `codex-render-local`，命令为 `codex-render`；不需要从 npm 公共仓库搜索同名项目。

`enable` 只向本用户指定的 PowerShell profile 追加有边界标记的函数。若不指定文件，优先选 PowerShell 7 的 CurrentUserAllHosts，其次 Windows PowerShell。对已有文件先做同目录备份，重复启用不追加，检测到区块被手动修改、签名文件或不支持的编码时停止。未改 `PATH`、执行策略、官方安装文件或 `~/.codex/config.toml`。已存在的同名函数/别名不会被强行覆盖。用 `Get-Command codex` 检查新会话是否显示 Function。使用 `-NoProfile` 的终端不会加载此接入。

### 暂时绕过、停用、卸载

```powershell
codex.cmd                                 # 本次直接进入 npm 官方版
codex-render --native resume --last       # 也可显式请求原版
codex-render status --profile-file $PROFILE.CurrentUserAllHosts
codex-render disable --profile-file $PROFILE.CurrentUserAllHosts
# 新开 PowerShell 后，如不再需要工具：
npm uninstall -g codex-render-local
```

使用与启用时一致的 profile 文件。`disable` 移除自己管理的片段，不用旧备份覆盖其他新增内容。备份及个人配置保留。若先卸载，已生成的函数会在找不到入口时尝试调用 `codex.cmd`。

## 渲染策略

- **Mermaid 文字模式**：短图默认交还原生渲染。长横图根据估算宽度和边数改成紧凑纵向字符图；节点按终端显示宽度换行，优先使用中文词边界。不拆分 emoji 或组合字符。带回路、子图、多个分支的图表放不下时，用编号和有方向的连线表达相邻关系。
- **扩展图表**：支持常用 `sequenceDiagram`、`classDiagram`、`erDiagram`、`stateDiagram-v2`、`xychart-beta` 的字符转换。饼图以百分比条形图显示，思维导图以缩进树显示，甘特图以分组任务清单显示（不计算日历跨度）。这些是终端表示，不保证复刻 Mermaid.js 的全部语法、配色和布局。非常复杂、过大或无法解析的输入尽量原样交还 Codex。
- **表格**：以实际显示列宽对齐中英文、emoji 和数字；根据内容分配列宽、支持折行和冒号指定对齐。列太多时改成逐行字段列表。建议在行首使用 `|`；无外侧竖线的表头需要另起段落且第一处分隔符位于前 17 个字符内。文本框中的 Markdown 链接和样式可能按字面展示。
- **提示块**：将 `> [!NOTE]`、`TIP`、`IMPORTANT`、`WARNING`、`CAUTION` 转为带中文标题的字符框。普通引用、代码块与嵌套示例不做转换。
- **流式与历史**：按会话、轮次、消息分别处理。首行短暂等待，以判断是不是表头；代码块、表格和提示块在边界明确后输出。回复完成、中断或历史加载时处理剩余文本。终端变宽后，已发送的字符图不会自动重排，可以重新 `resume`。

## 配置

`codex-render config` 显示有效值和文件位置。`codex-render config init` 新建 `%USERPROFILE%\.codex-render\config.json`（不会覆盖已有文件）。也可用 `CODEX_RENDER_CONFIG` 指向指定 JSON 文件。下次启动时生效。

```json
{
  "width": 0,
  "margin": 8,
  "mermaid": "auto",
  "graphics": "auto",
  "theme": "auto",
  "scale": 1,
  "headings": true,
  "nodeWidth": 28,
  "tables": "auto",
  "alerts": true,
  "enabled": true
}
```

| 字段 | 取值 |
|---|---|
| `width` | 0 自动读取窗口列数，或 24–500 固定列数 |
| `margin` | 0–32，给 Codex 的缩进、边栏等预留的列数 |
| `theme` | `auto` 自动适配终端背景，`dark` 或 `light` 固定主题 |
| `scale` | 0.75–1.5，默认 1；缩放图表，不修改终端字体设置 |
| `headings` | 是否增强图形会话和交互预览里的 Markdown 标题 |
| `graphics` | `auto` 协商 Sixel；`sixel` 强制 Windows Terminal 几何；`off` 关闭图形。只在 `mermaid` 为 `auto` 时生效 |
| `mermaid` | `auto` 智能选择；`compact` 优先字符图；`native` 只调整流程方向和部分矩形节点换行；`off` 原样传给 Codex |
| `nodeWidth` | 6–80，紧凑流程图节点文字最大显示列数 |
| `tables` | `auto` 中文或过宽表格自适应；`grid` 优先网格；`stack` 每行一组字段；`off` 原样传递 |
| `alerts` | 是否处理提示块 |
| `enabled` | `false` 直接启动原版，不启用消息适配器 |

`codex-render preview .\examples\demo.md --width 56` 可预览自己的 Markdown。它演示本项目施加的变换，不是一个独立的完整 Markdown 阅读器。

## 工作方式与边界

1. 启动官方 `codex.exe --remote` 作为唯一可见的终端界面；后台运行同一官方程序的 `app-server --stdio`。本地连接只绑定 `127.0.0.1` 临时端口，每次生成新的连接凭据，且只接入一个客户端。
2. `src/protocol.js` 仅处理从 App Server 发往界面的助手消息副本。使用者输入、执行命令、审批和工具事件不做渲染变换。适配器在内存中接触当前会话数据，不记录正文，不发送给其他服务。Codex 本身照常使用模型和保存会话。界面内复制到的内容可能是转换后的版本，查看原文请用 `codex.cmd resume --last`。
3. 主要面向普通交互启动、单个提示词、`--no-alt-screen` 和基本 `resume`、`fork` 调用。管道、`exec`、`login`、`--help`、自定义启动参数等不在支持范围内的调用交给原版，不会擅自删掉权限或配置参数。`--remote` 模式和默认本地模式可能存在功能差异，App Server 接口升级也可能影响兼容性。未覆盖所有登录、MCP 和工具组合；有疑问先用 `codex.cmd` 对照。

## 开发、测试与打包

```powershell
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run test:e2e
New-Item -ItemType Directory -Force .\outputs | Out-Null
npm pack --ignore-scripts --pack-destination .\outputs
```

图形测试采用模拟的 Sixel 终端能力应答，实际捕获并解码穿过 ConPTY 的图像，检查默认界面内鼠标滚轮来回滚动、中文表格逐行内容、长图分段、历史恢复、缩放和输入；这不等于对实际 Windows Terminal 窗口的屏幕截图验收。

`test/native.cjs` 需要 Windows、pwsh 和 npm 版 Codex。它用临时 `CODEX_HOME`、临时 PowerShell profile、本地模拟流式响应和 88 / 120 列伪终端运行官方程序；先复现原版超宽报错，再测试命令接入、历史恢复、原文保留与 profile 还原。不会用用户账号发起真实模型调用。测试夹具生成在项目 `work/` 下，不打入安装包。预览样例见 `examples/demo.md`。

## 开源许可

本项目采用 [MIT License](LICENSE) 开源。第三方依赖与官方 Codex CLI 分别遵循其自身的许可。
