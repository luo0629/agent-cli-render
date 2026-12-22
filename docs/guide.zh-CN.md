# Agent CLI Render 使用手册

[返回首页](../README.md) · [English](../README.en.md) · [维护者发布流程](publishing.md)

以下示例在项目根目录执行。

## 选择 CLI

`agent-cli-render` 和 `agent-render` 是同一程序的两个命令，参数、配置和 Shell 接入共用。

```sh
agent-cli-render doctor                     # 检查所有适配器；缺少其中一个不影响其他 CLI
agent-cli-render codex resume --last
agent-cli-render claude --continue
agent-cli-render opencode --continue
agent-cli-render --graphics off claude      # 强制文字排版
agent-cli-render --native claude            # 绕过增强
agent-cli-render --check claude --model sonnet
```

渲染选项放在 `codex` / `claude` / `opencode` **之前**，后面是相应 CLI 的参数。带启动参数但省略 CLI 名时默认使用 Codex；不带参数时，交互式终端会打开接入选择界面，非交互环境则显示帮助。可分别用 `AGENT_CLI_RENDER_CODEX_BIN`、`AGENT_CLI_RENDER_CLAUDE_BIN`、`AGENT_CLI_RENDER_OPENCODE_BIN` 指向原生可执行文件的绝对路径。三者独立安装，互不依赖。

**Claude Code**：需要 ≥ 2.1.152；实际测试版本为 2.1.348。通过一次性的 `--settings` 注入 [MessageDisplay](https://code.claude.com/docs/en/hooks#messagedisplay) HTTP Hook，仅监听 `127.0.0.1` 随机端口和本次启动的随机路径，进程退出时关闭。无需安装插件，不读 transcript，不写 Claude 配置。按会话、轮次和消息分别缓存未结束的 Markdown 块；图片由外层 PTY 在预留行绘制，Hook 本身只返回显示文本。只增强新回复，不重写历史记录；恢复的旧消息、详细模式及受组织策略限制的 Hook 可能显示原文。复制图形占位区不等于复制源码，可配置 `diagramSource: "below"`。图形异常时先用 `agent-cli-render --graphics off claude` 对照。

`claude -p`、帮助、管理命令、非交互输入输出、自带 `--settings`、未知选项和不满足版本要求的调用按原命令执行。`doctor` 仅检查版本和本机环境，不能确认 Hook 策略。`agent-cli-render pipe` 从标准输入流式读取纯 Markdown（不是 JSON 事件流），不启动任何模型；输入为管道时无法自动协商图形协议，可明确指定 `agent-cli-render --graphics sixel pipe`。输出重定向时不生成图形控制码。

## OpenCode 工作方式与边界

```sh
agent-render opencode                       # 临时启动
agent-render opencode ./project -c          # 在项目目录继续上次会话
agent-render opencode -s <会话ID>            # 恢复指定会话
agent-render --check opencode               # 检查 serve 和 attach 接口
agent-render --native opencode -c           # 用原版查看原文
```

在 OpenCode 1.14.33 上验证。增强模式在项目目录启动官方 `opencode serve`，再用 `opencode attach` 连接临时 HTTP 代理。两端仅监听 `127.0.0.1`，使用随机端口和每次启动新生成的密码。退出界面后关闭代理和后台服务，无需改动 OpenCode 的安装文件或配置。

代理只处理发往界面的助手文本，包括实时 SSE 增量、完成后的消息和加载的历史记录。用户输入、推理、工具结果和发往服务器的请求不做转换，存储的会话和模型上下文保留原文。复制界面内容时可能得到排版后的文本。终端宽度达到 120 列时，排版为右侧栏预留 42 列；图形按可见聊天区域绘制，不覆盖侧栏。

交互模式支持一个项目目录、`-c` / `--continue`、`-s` / `--session`、`--fork`、`--pure`、`--print-logs` 和 `--log-level`。子命令（如 `run`、`serve`、`attach`）、帮助、版本查询、非交互输入输出，以及 `--model`、`--agent`、`--prompt`、网络选项或未知参数均交回原版。接口不兼容或后台服务启动失败时也会回退。可用 `agent-render doctor opencode` 检查安装和接口。

## 图形渲染

- **滚动与长图**：默认 Codex 会话在同一次屏幕更新里处理文字和可见图片，清除移出区域的旧图。可见区域分块写入；滚动停止约 120 毫秒后，在备用屏幕按当前可见位置补画一次。复杂登录图、时序图等高度超出一屏时可分段显示（最多 96 行、1920 像素，宽度仍需足够）。离线预览分段预留位置。使用新版本时请退出旧会话，再用新版 `agent-cli-render resume --last` 打开。
- **配色**：默认在启动时通过 OSC 11 查询实际背景色，按亮度选择深浅配色。未收到背景色应答时会参考 `COLORFGBG`，最后默认深色。`--graphics sixel` 和 `--graphics kitty` 跳过全部探测，浅色终端可加 `--theme light`。更换终端配色后重新启动即可。流程图的普通步骤、判断、起止分别采用蓝灰圆角矩形、暖色圆角菱形、青绿色胶囊。`style` 和 `classDef` 中常见的红色和绿色十六进制填充会映射到柔和的红色和青绿色；文字颜色随主题调整，不逐字复刻作者配色。
- **尺寸与文字**：默认参考终端单元格高度控制字号，预留 6 行交互区域后，以剩余高度的 70% 为优先目标。纵向单行标签分支图优先收紧菱形留白，保留文字比例。简单单入口重试图会尝试让起点回到顶部，保留回路箭头。图太长时优先保留可读字号，再分屏显示；窗口缩放后已显示的图仍受原有占位行数限制。`--scale` 调整期望大小，仍受可用列数、行数和像素上限约束。示例会紧凑排列标题、图和说明。`#` 到 `######` 标题在交互预览和图形会话中显示为分级标题，代码围栏内的注释不变；`NO_COLOR` 可关闭新增标题颜色。重定向预览仍保留 Markdown 标题，不写入图形或颜色转义序列。
- **怎么判断成功**：`graphics-test` 应显示彩色的「用户登录」流程图，含橙色菱形、红色错误分支、绿色成功节点；图下方的说明不应重叠。若是字符框，先确认没有重定向、且配置为 `mermaid: auto`。在已知支持 Sixel 的终端中可尝试 `agent-cli-render --graphics sixel graphics-test`，显示正常后再试 `agent-cli-render --graphics sixel`。强制模式跳过协商，假定每格 10×20 个像素，不支持的终端可能不显示图片。
- **图形范围**：常用流程图（包括分支、回路、子图）、时序图、类图、ER 图、状态图、XY 图、简单饼图。无分支的长横向矩形链（`flowchart LR`）优先排成单行，宽度不足时先折行节点文字，再按可用宽度分排。每排都从左往右读，行尾的箭头连接到下一排开头。使用本地 SVG 排版和位图渲染，不执行 Mermaid 脚本或下载字体、图片。不是完整的 Mermaid.js；不支持的语法、过大或难以辨认的图走原有字符/源码路径。甘特图支持 `YYYY-MM-DD`、按天工期、单个 `after` 依赖和分组；思维导图支持缩进树。复杂日历等仍用文字表示。
- **终端协议**：`auto` 在支持探测的终端优先使用明确应答的 Kitty Graphics，再尝试 Sixel。可在 Kitty、Ghostty 等终端用 `agent-cli-render --graphics kitty graphics-test` 试画。VS Code 和 SSH 不再一律跳过探测。tmux 默认只协商它自身的能力；若外层终端支持且 tmux 管理员已允许透传，可打开 `tmuxPassthrough`。多窗格、滚动历史与嵌套会话仍可能受终端限制。未实现 iTerm2 专用协议。
- **公式**：行内 `$...$`、`\(...\)` 和简单独立公式显示为可复制的文字，例如 `E = mc²`。复杂公式请用 `\[...\]`、`$$...$$` 或 `math` / `latex` 代码块独立展示。支持图形时由本地 MathJax 排版，无需安装 LaTeX。无图形时，空间足够就用三行文字显示分式和求和、连乘、积分的上下限。支持多重与环路积分、逻辑与几何符号、带注释箭头、上下堆叠、颜色、公式编号、星号矩阵和常见 `\ce` 化学式。`\fbox` 接受普通文字，化学式不接受嵌入的任意 TeX 宏。未知命令、语法错误或超出支持范围的公式保留原文。
- **图片**：仅当 `imageRoot` 配置为专用目录绝对路径时，才会读取独占一行的 `![示例](图.png)`；以该目录而非当前工作目录为根，拒绝越界、绝对路径和 URL。仅支持不超过 1 MiB、400 万像素、单边 4096 像素的 PNG。请勿将含敏感文件的目录用作图片目录。
- **工作方式**：自动模式以终端实际应答为准。即使 Windows Terminal 继承了 `TERM=dumb`，仍会探测 Sixel 和单元格尺寸。只有明确声明 Sixel 的 Windows Terminal 缺少尺寸应答时才使用 10×20 默认值。没有可用协议应答或输出重定向时保留文字，`graphics-test` 和 `--check` 会显示具体原因。图形开启时通过系统伪终端（Windows ConPTY 或 Unix PTY）启动同一个官方界面，为图形预留行，镜像屏幕定位后再向外层终端写入对应图形协议。每次会话最多注册 64 张不同的图，在内存里保留最近使用的几张位图。会话文件保存原文；像素本身不能框选复制；使用 `diagramSource: "below"` 在下方附上可复制的源码，或用 `"only"` 单独显示源码。
- **已知边界**：窗口变窄时在原有行数内重绘可见部分，空间不足时改画紧凑字符图或截断的源码摘要，不会重新排布已经进入终端滚动历史的像素。极窄窗口、快速缩放、特殊输入法与终端主题仍需实机验证。`--graphics off` 可绕过伪终端；`--native` 完全绕过适配器。不会修改官方二进制。

## 从源码试用

支持 Windows、Linux（glibc）、macOS 的 x64 和 ARM64 环境。需要 Node.js ≥ 22.12；使用交互功能前请安装所需的官方 CLI，确保其命令目录在 `PATH` 上；也可用上述环境变量指定原生程序的绝对路径，不要指向脚本。只做本地 `preview` 或 `graphics-test` 无需安装任何模型 CLI。

```sh
git clone https://github.com/luo0629/agent-cli-render.git
cd agent-cli-render
npm ci --ignore-scripts --no-audit --no-fund
npm run demo
node ./bin/agent-cli-render.js --check
node ./bin/agent-cli-render.js codex
```

图表中的 Emoji 使用随包分发的单色 Noto Emoji（[字体许可](../src/fonts/OFL.txt)），普通文字使用系统字体。需要显示中文时请确保系统装有覆盖中文的字体。无可用字体、没有可用图形协议或没有可靠的单元格尺寸时，可直接使用 `agent-cli-render --graphics off`。

### 安装和接入 Shell

推荐直接使用 `npm install -g agent-cli-render` 安装；也可以在仓库根目录用 `npm pack --ignore-scripts` 打包，再运行 `npm install -g ./agent-cli-render-0.7.0.tgz`。离线安装时只需从 GitHub Release 下载当前 Node.js 平台和架构对应的 `.tgz`。将文件的 SHA-256 与 GitHub 在该附件旁显示的 `sha256:` 值核对后，运行 `npm install -g --offline --ignore-scripts --no-audit --no-fund ./文件名.tgz`。附件包含运行依赖，不包含 Node.js、Codex、Claude Code、OpenCode 或系统字体。用 `node -p "process.platform + '-' + process.arch"` 查看目标标识。

在交互式终端运行 `agent-render`（或 `agent-render setup`）。首次接入时会预选所有可用的 CLI；已有接入时则显示当前勾选状态。用 ↑↓ 或 j/k 移动，空格切换勾选，a 全选或取消全选可用项。确认 Shell 配置路径和待生效的改动后按 Enter 保存，按 Esc 取消。保留勾选的旧版接入会自动迁移；即使 CLI 已卸载，也能取消勾选来移除接入。

重新打开同类型的 Shell 后，直接运行已接入的 `codex`、`claude` 或 `opencode`。若不想修改配置，用 `agent-render codex`、`agent-render claude` 或 `agent-render opencode` 临时启动。

脚本或非交互环境可以直接指定操作：

```sh
agent-render enable codex       # 接入 Codex CLI
agent-render enable claude      # 接入 Claude Code
agent-render enable opencode    # 接入 OpenCode
agent-render status --all       # 检查接入状态
agent-render disable claude     # 只停用 Claude Code
```

- **Windows**：默认选 PowerShell 7 的 CurrentUserAllHosts，其次 Windows PowerShell。可指定 `--profile-file $PROFILE.CurrentUserAllHosts`。`-NoProfile` 启动的终端不会加载此接入。
- **Linux / macOS**：根据 `$SHELL` 选择 `~/.bashrc` 或 `${ZDOTDIR:-$HOME}/.zshrc`。如登录 Shell 与当前 Shell 不同，显式指定 `--profile-file ~/.bashrc` 或 `--profile-file ~/.zshrc`。Bash 登录会话需要由登录配置加载 `.bashrc`。其他 Shell 可用上述临时启动命令。

`enable` 只追加有边界标记的函数，不覆盖同名函数或别名。对已有文件先做同目录备份，升级后可重新 `enable` 原位更新完好的区块，不重复追加，发现已修改的管理区块、签名或不支持的编码时停止。不会修改 `PATH`、执行策略、官方安装文件或 `~/.codex/config.toml`。

### 暂时绕过、停用、卸载

```sh
agent-cli-render --native resume --last
agent-cli-render disable --all
npm uninstall -g agent-cli-render
```

使用与启用时一致的 profile 文件。`disable` 只移除自己管理的片段，保留其他新增内容、备份及个人配置。重新打开 Shell 后生效。

## 渲染策略

- **Mermaid 文字模式**：Codex 会把短图交还原生渲染；Claude、OpenCode 和 `pipe` 模式也会为短流程图生成字符图。长横图根据估算宽度和边数改成紧凑纵向字符图；节点按终端显示宽度换行，优先使用中文词边界。不拆分 emoji 或组合字符。带回路、子图、多个分支的图表放不下时，用编号和有方向的连线表达相邻关系。
- **紧凑流程**支持 `--x`、`--o`、标签中的 `<br/>` 和引号内的方括号。文字模式下，25 个节点及以上的线性流程按箭头顺序折行，保留节点和连线文字。图形模式优先为适合横向分排的简单矩形链绘图。
- **结构化文字**在图形和文字模式下都适用。`journey` 按阶段列出任务、评分和参与者，`timeline` 按时期列出事件，`gitGraph` 展示提交、分支和合并。`quadrantChart`、`sankey-beta`、`block-beta`、`kanban`、`architecture-beta` 和 `radar-beta` 展示对应数据、分组或连接。布局和主题指令不会按 Mermaid 网页样式重现。
- **扩展图表**：支持常用 `sequenceDiagram`、`classDiagram`、`erDiagram`、`stateDiagram-v2`、`xychart-beta` 的字符转换。饼图以百分比条形图显示，思维导图以缩进树显示，甘特图以分组任务清单显示（不计算日历跨度）。这些是终端表示，不保证复刻 Mermaid.js 的全部语法、配色和布局。非常复杂、过大或无法解析的输入尽量原样交还官方 CLI。
- **表格**：以实际显示列宽对齐中英文、emoji 和数字；根据内容分配列宽、支持折行和冒号指定对齐。列太多时改成逐行字段列表。建议在行首使用 `|`；无外侧竖线的表头需要另起段落且第一处分隔符位于前 17 个字符内。交互终端中，行内代码按主题高亮，粗体、斜体和删除线使用终端样式，链接带下划线；支持超链接的终端可点击 HTTP(S) 链接。代码中的 `|` 不会分列。重定向输出或设置 `NO_COLOR=1` 时只显示文字。
- **提示块**：将 `> [!NOTE]`、`TIP`、`IMPORTANT`、`WARNING`、`CAUTION` 转为带中文标题的字符框。正文沿用表格的行内样式，按可见文字折行，关闭表格不影响提示块。普通引用、代码块与嵌套示例不做转换。
- **流式与历史**：按会话、轮次、消息分别处理。首行短暂等待，以判断是不是表头；代码块、表格和提示块在边界明确后输出。回复完成、中断或历史加载时处理剩余文本。终端变宽后，已发送的字符图不会自动重排，可以重新 `resume`。

## 配置

`agent-cli-render config` 显示有效值和文件位置。`agent-cli-render config init` 新建 `~/.agent-cli-render/config.json`（不会覆盖已有文件）。默认文件不存在时依次尝试 `~/.ai-render/config.json`、`~/.codex-render/config.json`。自定义路径按 `AGENT_CLI_RENDER_CONFIG`、`AI_RENDER_CONFIG`、`CODEX_RENDER_CONFIG` 的顺序优先于默认文件。下次启动时生效。

```json
{
  "width": 0,
  "margin": 8,
  "mermaid": "auto",
  "graphics": "auto",
  "diagramSource": "hidden",
  "tmuxPassthrough": false,
  "math": true,
  "imageRoot": "",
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
| `margin` | 0–32，给 CLI 的缩进、边栏等预留的列数 |
| `theme` | `auto` 自动适配终端背景，`dark` 或 `light` 固定主题 |
| `scale` | 0.75–1.5，默认 1；缩放图形，不修改终端字体设置 |
| `headings` | 是否增强图形会话和交互预览里的 Markdown 标题 |
| `diagramSource` | `hidden` 默认不附源码，`below` 图下附源码，`only` 只显示源码 |
| `tmuxPassthrough` | 是否对自动探测和图形数据使用 tmux 透传，默认关闭 |
| `math` | 是否渲染行内和独立公式 |
| `imageRoot` | 允许读取 PNG 的专用目录绝对路径，默认为空（禁用） |
| `graphics` | `auto` 协商 Kitty / Sixel；`kitty` 或 `sixel` 强制按每格 10×20 像素绘制；`off` 关闭图形，不影响文字公式 |
| `mermaid` | `auto` 智能选择；`compact` 优先字符图；`native` 只调整流程方向和部分矩形节点换行；`off` 原样传给 CLI |
| `nodeWidth` | 6–80，紧凑流程图节点文字最大显示列数 |
| `tables` | `auto` 中文、带格式或过宽的表格自适应；`grid` 优先网格；`stack` 每行一组字段；`off` 原样传递 |
| `alerts` | 是否处理提示块 |
| `enabled` | `false` 直接启动原版，不启用消息适配器 |

`agent-cli-render preview ./examples/demo.md --width 56` 可预览自己的 Markdown。它演示本项目施加的变换，不是一个独立的完整 Markdown 阅读器。

### 检查中文终端的列宽

在仓库根目录运行 `agent-render preview examples/terminal-width.md --graphics off`，可以同时查看积分下标、分数、提示框、中文表格和甘特图。交互式 Windows Terminal 在启动时通过光标位置报告分别测量数学符号、框线、条形、间隔点和里程碑。探测最多等待 250 毫秒。管道输入、重定向输出、tmux 和 GNU Screen 会跳过探测。没有有效结果时，东亚宽度不确定的字符按一列排版。

若终端报告的列宽与字体显示不符，或希望把管道输出用于双列环境，可在 PowerShell 中手动指定列宽，预览后恢复自动检测。

```powershell
$env:AGENT_CLI_RENDER_AMBIGUOUS_WIDTH = '2'
agent-render preview examples/terminal-width.md --graphics off
Remove-Item Env:AGENT_CLI_RENDER_AMBIGUOUS_WIDTH
```

设为 `1` 可以强制使用单列。两个值都会跳过列宽探测，均不改变图形尺寸。

文字模式用数学粗体字母保留 `\mathbf{F}` 等拉丁字母的粗体。独立公式中，积分上下标默认放在积分号右侧，`\limits` 指定上下居中。居中时，双列符号和分数线上的单个字母或数字可能用全角形式显示。复制排版结果会保留这些 Unicode 字符，原始 LaTeX 保持不变。

## Codex 工作方式与边界

1. 消息增强模式启动官方 `codex --remote` 作为唯一可见的终端界面；后台运行同一官方程序的 `app-server --stdio`。本地连接只绑定 `127.0.0.1` 临时端口，每次生成新的连接凭据，且只接入一个客户端。
2. `src/protocol.js` 仅处理从 App Server 发往界面的助手消息副本。使用者输入、执行命令、审批和工具事件不做渲染变换。适配器在内存中接触当前会话数据，不记录正文，不发送给其他服务。Codex 本身照常使用模型和保存会话。界面内复制到的内容可能是转换后的版本，查看原文请用 `agent-cli-render --native resume --last`。
3. `agent-cli-render enable` 后，`codex` 不解析渲染器的管理参数。`-m`、`-C`、`-i`、`--search`、`--no-alt-screen`、兼容的 `-c`、`--enable`、`--disable`、`resume` 和 `fork` 可进入增强模式，支持分离值、短选项附值、长选项等号及 `--` 分隔符。PowerShell 中要把 `--` 当作字面参数传给函数，请写成 `'--'`。不通过拼接字符串重新执行命令。
4. Codex 的交互参数不再触发原版回退。`--no-daemon` 使用本次会话独占的本地 `app-server --stdio`，不连接共享守护进程，也不把这个与 `--remote` 互斥的开关传给界面。审批和沙箱参数不会由渲染器自动添加。指定 `--profile`、`--sandbox`、`--add-dir`、`--worktree`、自定义 `--remote` 或未知选项时，以原始参数启动 Codex，在伪终端上增强显示。此模式仅对可识别、完整且能放入原行数的可见块做字符排版，不能恢复已被 Codex 截断的内容或显示图片。参数是否合法仍由 Codex 判断。帮助、版本、非交互命令和管道保留官方行为。
5. 在 `agent-render --check codex` 后附加实际启动参数，检查 `Interactive route`。`enhanced (bridge)` 表示消息增强，`enhanced (terminal)` 表示终端字符增强。没有兼容的消息接口时也使用终端增强。这不是对全部 JSON-RPC 事件的保证；会话建立后不会静默重试或重复提交提示词。遇到异常可用 `agent-cli-render --native resume --last` 对照。

## 开发、测试与打包

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run test:e2e
npm run test:claude
npm run test:opencode
npm pack --ignore-scripts
npm run pack:platform
```

`npm pack` 创建可联网安装的通用 npm 包，`npm run pack:platform` 将当前平台的离线包和 SHA-256 写入 `dist/`。不要把某个平台的离线包作为通用 npm 包发布。

`test/claude-e2e.js` 在临时目录和隔离配置中启动真实 Claude Code，配合本地模拟模型检查字符图、Sixel、Kitty、表格和提示块。

`test/opencode-e2e.js` 使用隔离的临时目录、真实 OpenCode 和本地模拟模型，检查三种显示模式下的流式回复、历史恢复、宽屏侧栏和存储原文。

`test/native.cjs` 使用 npm 版 Codex、临时 `CODEX_HOME`、临时 Shell 配置和本地模拟服务，不会调用真实模型。测试通过伪终端模拟 Sixel 能力应答、检查 Kitty 输出与命令参数，解码图像，检查滚动、缩放、输入和历史恢复。它不能代替在具体终端中进行视觉验收。测试夹具保存在 `work/`，不打入安装包。

## 开源许可

本项目采用 [MIT License](../LICENSE) 开源。第三方依赖、官方 Codex CLI、Claude Code 与 OpenCode 分别遵循其自身的许可。
