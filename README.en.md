<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg">
    <img src="docs/hero.svg" width="434" alt="Agent CLI Render">
  </picture>
</p>

<p align="center">Read Mermaid diagrams, aligned tables, and callouts right in Codex CLI, Claude Code, and OpenCode without switching windows.</p>

<p align="center">
  <a href="https://www.npmjs.com/package/agent-cli-render"><img src="https://img.shields.io/npm/v/agent-cli-render?color=cb3837&amp;logo=npm&amp;logoColor=white" alt="npm version"></a>
  <a href="#download-history"><img src="https://raw.githubusercontent.com/luo0629/agent-cli-render/charts/downloads-badge.svg" alt="Cumulative project npm downloads"></a>
  <a href="https://github.com/luo0629/agent-cli-render/releases"><img src="https://img.shields.io/github/downloads/luo0629/agent-cli-render/total?label=release%20downloads&amp;logo=github&amp;color=087e77" alt="GitHub Release downloads"></a>
  <a href="https://nodejs.org/"><img src="https://img.shields.io/badge/Node.js-%3E%3D22.12-339933?logo=node.js&amp;logoColor=white" alt="Node.js ≥ 22.12"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg" alt="License: MIT"></a>
</p>

<p align="center"><strong>Windows · Linux · macOS</strong> &nbsp;|&nbsp; x64 · ARM64</p>

<p align="center">
  <a href="README.md">简体中文</a> &nbsp;·&nbsp; English
</p>

<br>

<p align="center">
  <picture>
    <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/compare-en-dark-narrow.png">
    <source media="(max-width: 600px)" srcset="docs/compare-en-light-narrow.png">
    <source media="(prefers-color-scheme: dark)" srcset="docs/compare-en-dark.png">
    <img src="docs/compare-en-light.png" width="868" alt="Mermaid source beside its Codex CLI Sixel terminal output">
  </picture>
</p>

<br>

## Quick Start

You need Node.js ≥ 22.12 and one of Codex CLI, Claude Code (≥ 2.1.152), or OpenCode (with `serve` and `attach`).

**1. Install or update**

```sh
npm install -g agent-cli-render@latest
```

Already set up? Restart your CLI after updating. You don't need to repeat setup.

**2. First time only: open setup and choose your CLIs**

```sh
agent-render
```

<p align="center"><img src="docs/setup-en.png" width="760" alt="agent-render interactive CLI setup screen"></p>

Reopen your terminal and run `codex`, `claude`, or `opencode` directly. Try asking: **Draw a user login flowchart in Mermaid.**

If you only see text, exit the session and run `agent-render graphics-test` to check whether your terminal can display images.

### Run once, restore, or uninstall

Run a single session without editing your shell profile:

```sh
agent-render codex
agent-render claude
agent-render opencode
```

Codex also renders with launch options. If a launcher skips your shell profile, replace `codex` with `agent-render codex` and keep your arguments. Local-only options use text overlays for complete blocks that fit the original rows.

OpenCode renders both new replies and resumed history while keeping the original Markdown in the session. If `opencode` isn't found, set `AGENT_CLI_RENDER_OPENCODE_BIN` to the absolute path of its native executable, not a launcher script.

Restore the original commands or uninstall (your shell profile is backed up before any edits):

```sh
agent-render disable --all         # Restore original commands, then reopen your terminal
npm uninstall -g agent-cli-render  # Uninstall
```

## Example

Terminal diagram and math formula showcase with automatic light/dark theme switching. Tables also align CJK, Latin, and emoji columns by true terminal width, switching to stacked field cards in narrow panes.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/showcase-zh-dark.jpg">
    <img src="docs/showcase-zh-light.jpg" width="760" alt="Agent CLI Render showcase: flowchart, math formulas, Gantt chart, XY chart, pie chart, sequence diagram, and mind map">
  </picture>
</p>

- **Graphics** cover common flowcharts, sequence, class, ER, state and XY diagrams, simple pies and Gantt charts, and indented mind maps. Diagram labels use a bundled monochrome font for emoji.
- **Structured text** covers user journeys, timelines, Git histories, quadrants, Sankey flows, block diagrams, Kanban boards, architecture diagrams and radar charts. Long chains can display as compact paths. Set `diagramSource: "below"` to keep the source visible.
- **Math and alerts** support multiple integrals, labeled arrows, stacked expressions and common chemical equations. Inline math stays selectable. Graphics terminals can typeset display equations. Alert boxes align bold text, code and links by visible width.

## Common Commands

| Task | Command |
| :--- | :--- |
| Check your setup and terminal support | `agent-render doctor` |
| Resume the last Claude Code session | `agent-render claude --continue` |
| Resume the last Codex session | `agent-render codex resume --last` |
| Resume the last OpenCode session | `agent-render opencode --continue` |
| Check the OpenCode launch mode | `agent-render --check opencode` |
| Preview a local Markdown file offline | `agent-render preview ./design.md` |
| Scale diagrams to 90% | `agent-render --scale 0.9` |
| Force light / dark theme | `agent-render --theme light` |
| Keep text formatting without graphics | `agent-render --graphics off` |
| View original source in official CLI | `agent-render --native resume --last` |

## Configuration

Run `agent-render config init` to create `~/.agent-cli-render/config.json` (or override with `AGENT_CLI_RENDER_CONFIG`), and `agent-render config` to inspect active settings:

```json
{
  "theme": "auto",
  "scale": 0.9,
  "tables": "grid"
}
```

| Setting | Default | Options |
| :--- | :--- | :--- |
| `graphics` | `auto` | `auto` (detect), `sixel` / `kitty` (force), `off` |
| `diagramSource` | `hidden` | `below` adds copyable Mermaid source below diagrams; `only` shows source instead |
| `tmuxPassthrough` | `false` | VS Code, SSH and tmux are probed by default. Only enable passthrough if tmux allows it |
| `math` | `true` | `$...$`, `\(...\)`, `$$...$$`, `\[...\]`, and `math` / `latex` fences. Falls back to text without graphics |
| `imageRoot` | `""` | Disabled by default. An absolute directory enables relative PNG links inside that directory only. No network requests |
| `theme` | `auto` | `auto` (match terminal), `dark`, `light` |
| `scale` | `1` | `0.75`–`1.5`, graphics only |
| `tables` | `auto` | `auto`, `grid`, `stack`, `off` |
| `mermaid` | `auto` | `auto`, `compact`, `native`, `off` |
| `headings` / `alerts` | `true` | Set either to `false` to disable |

Interactive Windows Terminal sessions measure the column widths of math symbols, borders and bars before rendering. Run `agent-render preview examples/terminal-width.md --graphics off` from the repository to check your font. Pipes, redirected output and probe timeouts default to one column for ambiguous characters. Set `AGENT_CLI_RENDER_AMBIGUOUS_WIDTH` to `2` or `1` to override the width and skip detection.

Text mode preserves bold Latin letters in expressions such as `\mathbf{F}` and places integral scripts on the right. Use `\int\limits` to center them above and below the sign. Sixel rendering increases contrast for fine strokes. To enlarge the sample on a graphics terminal, run `agent-render preview examples/terminal-width.md --graphics auto --scale 1.5`.

## How It Works

Agent CLI Render is an unofficial cross-platform local display adapter. It processes a copy of assistant replies strictly in memory and renders diagrams inside the same terminal. Input, approvals, and session history remain managed by the official CLI, with zero binary patching and no extra model requests.

<p align="center">
  <img src="docs/pipeline.svg" width="840" alt="">
</p>

## Download History

<p align="center">
  <a href="https://github.com/luo0629/agent-cli-render/blob/charts/daily.json">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/luo0629/agent-cli-render/charts/downloads-dark.svg">
      <img src="https://raw.githubusercontent.com/luo0629/agent-cli-render/charts/downloads-light.svg" width="100%" alt="Cumulative npm downloads for Agent CLI Render, including prior releases">
    </picture>
  </a>
</p>

## Community & Acknowledgments

Special thanks to the **[LINUX DO](https://linux.do/)** community for its open-source spirit, feedback, and support.

<p align="center">
  <img src="docs/divider.svg" width="840" alt="">
</p>

<p align="center">
  <sub>Licensed under the <a href="LICENSE">MIT License</a></sub>
</p>
