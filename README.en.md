<h1 align="center">Codex Render</h1>

<p align="center"><strong>Read Mermaid diagrams, tables and callouts without leaving Codex CLI.</strong></p>

<p align="center">
  <img alt="Windows x64" src="https://img.shields.io/badge/Windows-x64-5078a1?style=flat-square">
  <img alt="Node.js 22.12 or newer" src="https://img.shields.io/badge/Node.js-%E2%89%A522.12-357c72?style=flat-square">
  <img alt="Sixel graphics" src="https://img.shields.io/badge/Graphics-Sixel-8b693b?style=flat-square">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-586579?style=flat-square"></a>
</p>

<p align="center"><a href="README.md">简体中文</a> · English &nbsp; / &nbsp; <a href="#quick-start">Quick start</a> · <a href="#before-and-after">Before and after</a> · <a href="#configuration">Configuration</a></p>

![Order fulfillment with a horizontal diagram, an exception table and a payment callout](docs/preview-en.png)

<sub>From the [order example](examples/showcase.en.md). The diagram is decoded from Sixel, the text is typeset from terminal output, and the window frame is illustrative.</sub>

Codex Render is an unofficial, local display adapter for Windows. Keep the native prompt, approvals and session history. It changes how assistant replies appear without modifying the official executable, opening a second window or making another model request.

## Quick start

You need Windows x64, PowerShell, Node.js 22.12 or newer and the official `@openai/codex` CLI installed through npm. For inline images, use Windows Terminal with Sixel support and Microsoft YaHei installed.

**Run from source** before the first npm release. This does not modify your PowerShell profile.

```powershell
git clone https://github.com/luo0629/codex-render.git
cd codex-render
npm ci --ignore-scripts --no-audit --no-fund
node .\bin\codex-render.js preview .\examples\showcase.en.md
node .\bin\codex-render.js
```

**Install from npm** once a version is available on the registry.

```powershell
npm install -g codex-render
codex-render --check          # Locate Codex and check terminal support
codex-render graphics-test    # Render the bundled login diagram offline
codex-render                  # Start a session
```

A colored login diagram means inline graphics are working. If you see character boxes instead, try the [graphics checklist](#why-do-i-see-text-instead-of-images).

<details>
<summary><strong>Keep using the codex command</strong> (optional)</summary>

After a global install, run this in your usual PowerShell:

```powershell
codex-render enable --profile-file $PROFILE.CurrentUserAllHosts
```

Open a new session of the same shell and run `codex` or `codex resume --last`. The adapter backs up an existing profile and appends a removable function. Skip this step if you prefer to launch `codex-render` explicitly.

If you previously installed `codex-render-local` globally, disable its integration and uninstall the old package first. Both packages expose the same command.

</details>

## Before and after

Follow the two retry paths in this login flow. The updated layout starts at the top. Rounded diamonds mark decisions, capsules mark endpoints, and branch labels keep the diagram readable without relying on color.

| Previous terminal capture | v0.4.4 Sixel output |
| :---: | :---: |
| [![Old login flow starting near the bottom left](docs/login-before.png)](docs/login-before.png) | [![Updated login flow with two retry paths](docs/login-flow.png)](docs/login-flow.png) |

Click either image to enlarge. The left image is cropped from an earlier terminal screenshot. The right image recreates the [same flow](examples/branches.md) with Chinese labels.

| Explore | Run from the project root |
| --- | --- |
| Decisions and retries | `node .\bin\codex-render.js preview .\examples\branches.md` |
| Horizontal steps that wrap on narrow screens | `node .\bin\codex-render.js preview .\examples\horizontal.md` |
| Tables, callouts, sequence and pie charts | `node .\bin\codex-render.js preview .\examples\demo.md` |
| Multiple screens of diagrams and prose | `node .\bin\codex-render.js preview .\examples\scroll.md` |

## Everyday commands

```powershell
codex-render resume --last                # Render the last session again
codex-render --theme dark --scale 0.9     # Shrink diagrams, not terminal text
codex-render preview .\design.md          # Preview local Markdown offline
codex-render --graphics off               # Text enhancements only
codex-render --native resume --last       # Inspect the original messages
```

## Configuration

Run `codex-render config init` to create a file, then `codex-render config` to see its location and effective settings. For example, force aligned grids for all tables while keeping terminal detection automatic:

```json
{
  "graphics": "auto",
  "theme": "auto",
  "scale": 0.95,
  "tables": "grid"
}
```

<details>
<summary>All settings and defaults</summary>

| Setting | Default | Alternatives |
| --- | --- | --- |
| `width` | `0` (automatic) | 24–500 columns |
| `margin` | `8` | 0–32 columns |
| `graphics` | `auto` | `sixel`, `off` |
| `theme` | `auto` | `light`, `dark` |
| `scale` | `1` | 0.75–1.5 |
| `mermaid` | `auto` | `compact`, `native`, `off` |
| `nodeWidth` | `28` | 6–80 columns in compact text mode |
| `tables` | `auto` | `grid`, `stack`, `off` |
| `headings`, `alerts`, `enabled` | `true` | Set individual switches to `false` |

The default path is `%USERPROFILE%\.codex-render\config.json`. Set `CODEX_RENDER_CONFIG` to use a different file. Restart the adapter to apply changes.

</details>

## Troubleshooting

### Why do I see text instead of images?

Check the `Graphics` line in `codex-render --check`. Use an interactive Windows Terminal, avoid output redirection, and set both `mermaid` and `graphics` to `auto`. Only try `codex-render --graphics sixel graphics-test` if you know the terminal supports Sixel. Forced mode assumes 10 × 20 pixels per cell and skips detection.

Common flowcharts, sequence, class, ER, state, XY and simple pie diagrams can render as images. Gantt charts, mind maps, tables and callouts use text. This is not a full Mermaid.js renderer. Some diagrams fall back to text or source code. Some built-in labels and diagnostics are in Chinese.

### What happens when I scroll or resize?

Inline graphics are experimental. Long diagrams are drawn in visible tiles and refreshed after scrolling stops. A resize cannot add rows to an existing image or rearrange pixels already in terminal history. Use `codex-render resume --last` to start with a fresh layout.

### Are my transcripts changed?

The adapter connects the official CLI to a local app server over a temporary loopback connection. It renders copies of assistant messages in memory without logging their contents or sending them to another service. Codex still contacts the model and saves sessions as usual. Copying graphics can capture placeholders. Run `codex.cmd resume --last` for the original text.

### How do I uninstall it?

```powershell
# Only if enabled. Use the profile you chose during setup.
codex-render disable --profile-file $PROFILE.CurrentUserAllHosts
# Open a new PowerShell session, then run:
npm uninstall -g codex-render
```

## Development

Run `npm test` after installing dependencies. `npm run test:e2e` also needs `pwsh` and the npm version of Codex. It uses an isolated profile and a local response fixture, not a live model. The tests emulate terminal capability replies and inspect captured Sixel data; they do not validate the physical display.

[MIT license](LICENSE) · [Report an issue](https://github.com/luo0629/codex-render/issues) · [Release checklist](docs/publishing.md)
