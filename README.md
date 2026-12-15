# Codex Render 0.2.0

在官方 Codex CLI 的原终端里阅读长流程图、中文表格和 GitHub 风格提示块。不弹窗、不替换 Codex、不需要第二次模型调用。它是**非官方的本地显示适配器**，不是 OpenAI 内置插件，也不是 Codex 的 Fork。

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
npm install -g --offline --ignore-scripts --no-audit --no-fund .\outputs\codex-render-local-0.2.0.tgz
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

- **Mermaid**：短图默认交还原生渲染。长横图根据估算宽度和边数改成紧凑纵向字符图；节点按终端显示宽度换行，优先使用中文词边界。不拆分 emoji 或组合字符。带回路、子图、多个分支的图表放不下时，用编号和有方向的连线表达相邻关系。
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

`test/native.cjs` 需要 Windows、pwsh 和 npm 版 Codex。它用临时 `CODEX_HOME`、临时 PowerShell profile、本地模拟流式响应和 88 列伪终端运行官方程序；先复现原版超宽报错，再测试命令接入、历史恢复、原文保留与 profile 还原。不会用用户账号发起真实模型调用。测试夹具生成在项目 `work/` 下，不打入安装包。预览样例见 `examples/demo.md`。

## 开源许可

本项目采用 [MIT License](LICENSE) 开源。第三方依赖与官方 Codex CLI 分别遵循其自身的许可。
