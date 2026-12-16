<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg">
    <img src="docs/hero.svg" width="434" alt="Agent CLI Render">
  </picture>
</p>

<p align="center">Read Mermaid diagrams, aligned tables, and callouts right in Codex CLI and Claude Code without switching windows.</p>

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

You need Node.js ≥ 22.12 and either Codex CLI or Claude Code (≥ 2.1.152).

```sh
npm install -g agent-cli-render
```

Start the CLI you use:

```sh
agent-render codex     # Codex CLI
agent-render claude    # Claude Code
```

Try asking: **Draw a user login flowchart in Mermaid.**

If you only see text, exit the session and run `agent-render graphics-test` to check whether your terminal can display images.

### Keep using `codex` or `claude` directly (optional)

If you prefer the original commands, enable your CLI and reopen your terminal (your shell profile is backed up before any edits):

```sh
agent-render enable codex     # Enable for Codex CLI
agent-render enable claude    # Enable for Claude Code
```

To restore the original commands, run `agent-render disable --all` and reopen your terminal. Do this before uninstalling with `npm uninstall -g agent-cli-render`.

## Example

Tables align CJK, Latin, and emoji columns by true terminal width, and automatically switch to stacked field cards in narrow panes. ([Source](examples/showcase.en.md))

<p align="center">
  <img src="docs/preview-en.png" width="780" alt="">
</p>

> Graphics mode supports common flowcharts, sequence, class, ER, state, XY, and simple pie diagrams. Simple dated Gantt charts, indented mind maps and basic display math also render inline. Unsupported syntax stays readable as text or source.

## Common Commands

| Task | Command |
| :--- | :--- |
| Check your setup and terminal support | `agent-render doctor` |
| Resume the last Claude Code session | `agent-render claude --continue` |
| Resume the last Codex session | `agent-render codex resume --last` |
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
| `math` | `true` | Basic display formulas in `$$...$$` or `math` fences in graphics mode |
| `imageRoot` | `""` | Disabled by default. An absolute directory enables relative PNG links inside that directory only. No network requests |
| `theme` | `auto` | `auto` (match terminal), `dark`, `light` |
| `scale` | `1` | `0.75`–`1.5`, diagrams only |
| `tables` | `auto` | `auto`, `grid`, `stack`, `off` |
| `mermaid` | `auto` | `auto` (enables graphics), `compact`, `native`, `off` |
| `headings` / `alerts` | `true` | Set either to `false` to disable |

## How It Works

Agent CLI Render is an unofficial cross-platform local display adapter. It processes a copy of assistant replies strictly in memory and renders diagrams inside the same terminal. Input, approvals, and session history remain managed by the official CLI, with zero binary patching and no extra model requests.

<p align="center">
  <img src="docs/pipeline.svg" width="840" alt="">
</p>

## Community & Acknowledgments

Special thanks to the **[LINUX DO](https://linux.do/)** community for its open-source spirit, feedback, and support.

<p align="center">
  <img src="docs/divider.svg" width="840" alt="">
</p>

<p align="center">
  <sub>Licensed under the <a href="LICENSE">MIT License</a></sub>
</p>
