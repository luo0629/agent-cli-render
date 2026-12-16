<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/hero-dark.svg">
    <img src="docs/hero.svg" width="332" alt="Codex Render">
  </picture>
</p>

<p align="center">Read Mermaid diagrams, aligned tables, and callouts right in Codex CLI without switching windows.</p>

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

> [!NOTE]
> **Requirements**: Windows, Linux (glibc) or macOS · x64 or ARM64 · Node.js ≥ 22.12 · `@openai/codex` installed via npm. Inline graphics use installed system fonts and require a Sixel-capable terminal. Otherwise, auto mode keeps text formatting.

```sh
npm install -g codex-render
codex-render graphics-test    # Test inline Sixel rendering offline
codex-render                  # Start a Codex session
```

> [!TIP]
> Seeing text boxes instead of graphics? Run `codex-render --check` to verify Sixel support.

### Keep Using the `codex` Command (Optional)

Prefer typing `codex` instead of `codex-render`? Run this once and **reopen your terminal**, then run `codex` or `codex resume --last` directly:

```sh
codex-render enable

# Optional: target a specific shell profile manually
# codex-render enable --profile-file $PROFILE.CurrentUserAllHosts  # Windows PowerShell
# codex-render enable --profile-file ~/.zshrc                      # macOS / Linux Zsh
# codex-render enable --profile-file ~/.bashrc                     # Linux Bash
```

It automatically detects your shell, backs up your existing profile first, and never modifies the official binary.

> To revert or uninstall, run `codex-render disable` (reopen your terminal to restore native `codex`), then `npm uninstall -g codex-render`.

## Example

Tables align CJK, Latin, and emoji columns by true terminal width, and automatically switch to stacked field cards in narrow panes. ([Source](examples/showcase.en.md))

<p align="center">
  <img src="docs/preview-en.png" width="780" alt="">
</p>

> Graphics mode supports common flowcharts, sequence, class, ER, state, XY, and simple pie diagrams. Gantt charts and mind maps render as structured text.

## Common Commands

| Task | Command |
| :--- | :--- |
| Re-render the last session | `codex-render resume --last` |
| Preview a local Markdown file offline | `codex-render preview ./design.md` |
| Scale diagrams to 90% | `codex-render --scale 0.9` |
| Force light / dark theme | `codex-render --theme light` |
| Keep text formatting without graphics | `codex-render --graphics off` |
| View original source in official CLI | `codex-render --native resume --last` |

## Configuration

Run `codex-render config init` to create `~/.codex-render/config.json` (or override with `CODEX_RENDER_CONFIG`), and `codex-render config` to inspect active settings:

```json
{
  "theme": "auto",
  "scale": 0.9,
  "tables": "grid"
}
```

| Setting | Default | Options |
| :--- | :--- | :--- |
| `graphics` | `auto` | `auto` (detect), `sixel` (force), `off` |
| `theme` | `auto` | `auto` (match terminal), `dark`, `light` |
| `scale` | `1` | `0.75`–`1.5`, diagrams only |
| `tables` | `auto` | `auto`, `grid`, `stack`, `off` |
| `mermaid` | `auto` | `auto` (enables graphics), `compact`, `native`, `off` |
| `headings` / `alerts` | `true` | Set either to `false` to disable |

## How It Works

Codex Render is an unofficial cross-platform local display adapter. It processes a copy of assistant replies strictly in memory and renders diagrams inside the same terminal. Input, approvals, and session history remain managed by the official CLI, with zero binary patching and no extra model requests.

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
