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

Requires Node.js ≥ 22.12 and the official CLI you want to run. Codex and Claude Code are independently optional. Offline preview needs neither.

**Agent CLI Render** was previously called `codex-render`. The `agent-cli-render` npm package provides both `agent-cli-render` and its shorter alias, `agent-render`.

**Install from npm** (once the new package is published):

```sh
npm install -g agent-cli-render
```

**Install from source** (also available before the first release): download this repository and run the following in its root directory:

```sh
npm pack --ignore-scripts
npm install -g ./agent-cli-render-0.5.0.tgz
```

Check your setup, then start either CLI:

```sh
agent-render doctor              # CLI and graphics diagnostics
agent-render codex               # Default when no CLI is specified
agent-render claude              # Start Claude Code
```

| CLI | Integration | Example |
| :--- | :--- | :--- |
| Codex CLI | Official `app-server` + `--remote`, including history replay | `agent-cli-render codex resume --last` |
| Claude Code ≥ 2.1.152 | Official `MessageDisplay` hook for newly generated assistant messages | `agent-cli-render claude --continue` |

Run `agent-cli-render graphics-test` for an offline Sixel / Kitty check. Other terminals keep text formatting. **Place renderer options before the CLI name**, e.g. `agent-cli-render --graphics off claude --model sonnet`. Arguments after that name belong to the official CLI. Use `agent-cli-render --native claude` to bypass rendering.

The Claude adapter supplies session-only settings without editing `~/.claude/settings.json`. Older versions, `-p`, existing `--settings`, help, management commands, redirections and unrecognized options run natively. Managed policies may disable hooks. To render plain Markdown output explicitly, use `claude -p "Compare two algorithms in a table" | agent-cli-render pipe`.

### Keep the `codex` and `claude` commands (optional)

```sh
agent-render enable codex
agent-render enable claude
# Or enable all installed CLIs: agent-cli-render enable --all
agent-render status --all
```

Reopen your terminal. The installer backs up the shell profile first. To choose a profile, append `--profile-file` and `$PROFILE.CurrentUserAllHosts`, `~/.bashrc` or `~/.zshrc`. Disable either CLI independently with `agent-cli-render disable claude` or `agent-cli-render disable codex`. Before uninstalling, run `agent-cli-render disable --all`, reopen the shell, then run `npm uninstall -g agent-cli-render`.

**Upgrading**: For `codex-render`, run `agent-render disable codex` before `agent-render enable codex`. For `ai-render`, run `agent-render enable --all` to migrate the managed shell block. `agent-render config init` copies your previous settings without removing the original file.

## Example

Tables align CJK, Latin, and emoji columns by true terminal width, and automatically switch to stacked field cards in narrow panes. ([Source](examples/showcase.en.md))

<p align="center">
  <img src="docs/preview-en.png" width="780" alt="">
</p>

> Graphics mode supports common flowcharts, sequence, class, ER, state, XY, and simple pie diagrams. Simple dated Gantt charts, indented mind maps and basic display math also render inline. Unsupported syntax stays readable as text or source.

## Common Commands

| Task | Command |
| :--- | :--- |
| Re-render the last session | `agent-cli-render resume --last` |
| Preview a local Markdown file offline | `agent-cli-render preview ./design.md` |
| Scale diagrams to 90% | `agent-cli-render --scale 0.9` |
| Force light / dark theme | `agent-cli-render --theme light` |
| Keep text formatting without graphics | `agent-cli-render --graphics off` |
| View original source in official CLI | `agent-cli-render --native resume --last` |

## Configuration

Run `agent-cli-render config init` to create `~/.agent-cli-render/config.json` (or override with `AGENT_CLI_RENDER_CONFIG`), and `agent-cli-render config` to inspect active settings:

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
