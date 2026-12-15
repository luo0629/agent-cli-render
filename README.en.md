<div align="center">

<h1>Codex Render</h1>

<p><strong>Render Mermaid diagrams, aligned tables, and callouts inline in Codex CLI</strong></p>

<p>
  <img alt="Windows x64" src="https://img.shields.io/badge/Platform-Windows%20x64-2f5d8a?style=flat-square">
  <img alt="Node.js 22.12+" src="https://img.shields.io/badge/Node.js-%E2%89%A522.12-2d7a68?style=flat-square">
  <img alt="Sixel Graphics" src="https://img.shields.io/badge/Graphics-Sixel-8a6b38?style=flat-square">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-4f5b6b?style=flat-square"></a>
</p>

<p>
  <a href="README.md">简体中文</a> · <strong>English</strong>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="#features">Features</a> · <a href="#quick-start">Quick Start</a> · <a href="#common-commands">Common Commands</a> · <a href="#configuration">Configuration</a>
</p>

<br>

<img src="docs/preview-en.png" alt="Codex Render preview" width="760">

</div>

<br>

**Codex Render** is an unofficial local display adapter for Windows. Keep your native prompt, approvals, scrolling, and session history—it only enhances how assistant replies render, without modifying the official executable, opening a separate window, or making extra model calls.

## Features

| Feature | Description |
| :--- | :--- |
| **Inline Sixel Graphics** | Renders Mermaid flowcharts, sequence, class, ER, state, XY, and pie diagrams directly in the terminal, adapting automatically to light/dark themes and window size. |
| **Clear Complex Flows** | Optimizes multi-branch and retry layouts using rounded rectangles, diamonds, capsules, and edge labels, with tiled scrolling for tall diagrams. |
| **Tables & Callouts** | Aligns CJK, Latin, and emoji columns by true terminal width, falls back to stacked cards on narrow screens, and styles headings and GitHub-style alerts. |
| **Non-Invasive & Local** | Processes assistant output locally in memory without patching the official CLI binary or sending data externally. Switch back anytime with `--native`. |

<details>
<summary>View complex flowchart rendering example</summary>

<p align="center">
  <img src="docs/login-flow.png" alt="Complex flowchart rendered with Sixel" width="560">
</p>

</details>

## Quick Start

> **Requirements**: Windows x64 · PowerShell · Node.js ≥ 22.12 · Official `@openai/codex` CLI (installed via npm) · Windows Terminal with Sixel support (Microsoft YaHei font recommended)

```powershell
# Install globally
npm install -g codex-render

# Verify environment and terminal graphics support
codex-render --check
codex-render graphics-test

# Start a session
codex-render
```

<details>
<summary><strong>Keep using the <code>codex</code> command</strong> (optional)</summary>

After installing globally, run this in your usual PowerShell:

```powershell
codex-render enable --profile-file $PROFILE.CurrentUserAllHosts
```

Open a new session of the same shell and run `codex` or `codex resume --last`. `enable` backs up your existing profile before appending a removable wrapper function and never modifies the official binary.

To disable or uninstall:

```powershell
# Disable integration (use the same profile file used during setup)
codex-render disable --profile-file $PROFILE.CurrentUserAllHosts

# Open a new PowerShell session, then uninstall
npm uninstall -g codex-render
```

</details>

<details>
<summary><strong>Run from source</strong> (no PowerShell profile changes)</summary>

```powershell
git clone https://github.com/luo0629/codex-render.git
cd codex-render
npm ci --ignore-scripts --no-audit --no-fund
node .\bin\codex-render.js
```

</details>

## Common Commands

```powershell
codex-render resume --last              # Re-render the last session
codex-render --theme dark --scale 0.9   # Force dark theme and scale diagrams
codex-render preview .\design.md        # Preview a local Markdown file offline
codex-render --graphics off             # Use text and table enhancements only
codex-render --native resume --last     # Inspect original messages in native CLI
```

## Configuration

Run `codex-render config init` to generate a config file, and `codex-render config` to check its path and effective values:

```json
{
  "graphics": "auto",
  "theme": "auto",
  "scale": 0.95,
  "tables": "grid"
}
```

<details>
<summary>All configuration options and defaults</summary>

| Setting | Default | Options |
| :--- | :--- | :--- |
| `width` | `0` (auto) | `24`–`500` columns |
| `margin` | `8` | `0`–`32` columns |
| `graphics` | `auto` | `sixel`, `off` |
| `theme` | `auto` | `light`, `dark` |
| `scale` | `1` | `0.75`–`1.5` |
| `mermaid` | `auto` | `compact`, `native`, `off` |
| `nodeWidth` | `28` | `6`–`80` columns (compact text mode) |
| `tables` | `auto` | `grid`, `stack`, `off` |
| `headings`, `alerts`, `enabled` | `true` | `false` to disable individually |

Default location: `%USERPROFILE%\.codex-render\config.json` (override with `CODEX_RENDER_CONFIG`). Restart to apply changes.

</details>

## License

Licensed under the [MIT License](LICENSE).
