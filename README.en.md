<div align="center">

<img src="docs/hero.svg" alt="" width="840">

<p><strong>Render Mermaid diagrams, aligned tables, and callouts inline in Codex CLI</strong></p>

<p>
  <a href="README.md">简体中文</a> · <strong>English</strong>
  &nbsp;&nbsp;/&nbsp;&nbsp;
  <a href="#how-it-works">How It Works</a> · <a href="#quick-start">Quick Start</a> · <a href="#common-commands">Commands</a> · <a href="#configuration">Configuration</a>
</p>

<br>

<img src="docs/preview-en.png" alt="" width="780">

</div>

<br>

**Codex Render** is an unofficial local display adapter for Windows. Keep your native prompt, approvals, scrolling, and session history—it only enhances how assistant replies appear, without patching the official executable, opening a second window, or making extra model calls.

## How It Works

<p align="center">
  <img src="docs/pipeline.svg" alt="" width="840">
</p>

- **Inline Sixel Graphics** — Renders Mermaid flowcharts, sequence, class, ER, state, XY, and pie diagrams directly inside the terminal, adapting automatically to light/dark themes and window dimensions.
- **Clear Complex Flows** — Refines multi-branch and retry layouts using capsules, rounded rectangles, diamonds, and edge labels, with smooth tiled scrolling for tall charts.
- **Aligned Tables & Callouts** — Aligns CJK, Latin, and emoji columns by true terminal display width, falls back to stacked cards on narrow screens, and styles headings and GitHub-style alerts.
- **Local & Non-Invasive** — Processes assistant replies strictly in local memory without altering the official CLI binary or sending data externally. Switch back anytime with `--native`.

<br>

<p align="center">
  <a href="docs/login-flow.png"><img src="docs/login-flow.png" alt="" width="520"></a>
  <br>
  <sub>Sixel rendering of a multi-branch login flow with retry paths (click to enlarge)</sub>
</p>

<p align="center">
  <img src="docs/divider.svg" alt="" width="840">
</p>

## Quick Start

> [!NOTE]
> Requirements: Windows x64 · PowerShell · Node.js ≥ 22.12 · Official `@openai/codex` CLI (installed via npm) · Windows Terminal with Sixel support (Microsoft YaHei font recommended)

### Install & Run

```powershell
npm install -g codex-render
codex-render --check          # Verify environment and terminal graphics support
codex-render graphics-test    # Test inline Sixel rendering offline
codex-render                  # Start a Codex session
```

### Launch Directly with `codex` (Optional)

If you prefer running `codex` instead of `codex-render`, run `enable` once in your PowerShell:

```powershell
codex-render enable --profile-file $PROFILE.CurrentUserAllHosts
```

Open a new PowerShell window, then run `codex` or `codex resume --last` directly to start with rendering enabled. Your existing profile is backed up first, and the official binary is never modified.

To disable integration or uninstall later:

```powershell
codex-render disable --profile-file $PROFILE.CurrentUserAllHosts
npm uninstall -g codex-render
```

### Run from Source

```powershell
git clone https://github.com/luo0629/codex-render.git
cd codex-render
npm ci --ignore-scripts --no-audit --no-fund
node .\bin\codex-render.js
```

## Common Commands

| Task | Command |
| :--- | :--- |
| Re-render the last session | `codex-render resume --last` |
| Force dark theme and scale diagrams | `codex-render --theme dark --scale 0.9` |
| Preview a local Markdown file offline | `codex-render preview .\design.md` |
| Use text and table enhancements only | `codex-render --graphics off` |
| Inspect original messages in native CLI | `codex-render --native resume --last` |

## Configuration

Run `codex-render config init` to create `%USERPROFILE%\.codex-render\config.json` (or override via `CODEX_RENDER_CONFIG`), and `codex-render config` to inspect active settings:

```json
{
  "graphics": "auto",
  "theme": "auto",
  "scale": 0.95,
  "tables": "grid"
}
```

| Setting | Default | Options |
| :--- | :--- | :--- |
| `graphics` | `auto` | `auto` (negotiate Sixel), `sixel` (force), `off` |
| `theme` | `auto` | `auto` (match terminal background), `dark`, `light` |
| `scale` | `1` | `0.75`–`1.5` (scales diagrams without changing terminal font size) |
| `tables` | `auto` | `auto`, `grid` (aligned columns), `stack` (cards), `off` |
| `mermaid` | `auto` | `auto`, `compact` (ASCII/Unicode), `native`, `off` |
| `headings` / `alerts` | `true` | `false` to disable individually |

<br>

<p align="center">
  <img src="docs/divider.svg" alt="" width="840">
</p>

<p align="center">
  <sub>Licensed under the <a href="LICENSE">MIT License</a></sub>
</p>
