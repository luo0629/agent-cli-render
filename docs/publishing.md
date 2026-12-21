# Release checklist · 发布清单

[简体中文](../README.md) · [English](../README.en.md) · [Workflow](../.github/workflows/publish.yml)

## 验证

1. 在目标平台上运行 `npm ci --ignore-scripts`、`npm test`。安装 npm 版官方 Codex 后，运行 `npm run test:e2e`。安装 Claude Code 2.1.348 后运行 `npm run test:claude`。安装 OpenCode 1.14.33 后运行 `npm run test:opencode`。在支持 Sixel 或 Kitty 图形协议的真实终端检查中英文标签、滚动、侧栏和窗口缩放。
2. `npm pack` 只生成一个通用 npm 包，安装时由 npm 选择对应的原生依赖。`npm run pack:platform` 从当前平台已安装的锁定依赖生成 `dist/agent-cli-render-版本-平台-架构.tgz` 与 `.sha256`。离线包包含运行依赖，含 Noto Emoji 及其许可，不包含官方 Codex、Node.js 或系统字体。
3. 通过 **Actions → Verify and publish npm package → Run workflow** 选择待测分支，或提交 PR。这两种方式都只验证，不发布。Windows、Linux（glibc）、macOS 各有 x64 和 ARM64 两个原生任务。每个任务都跑完整单元测试、安装同一份通用包、用空缓存离线安装本机包，并运行 Codex 查找、PTY 和 Sixel 测试。每个平台另选一个架构跑本地模拟服务的交互测试，Linux x64 同时验证固定版本和 npm 当前最新版 Codex。

## 发布

> 发布 `agent-cli-render` 前确认包名归属及 Trusted Publisher 配置。新工作流只认 `AGENT_CLI_RENDER_NPM_PUBLISH_ENABLED`。请勿沿用旧包的发布开关。

- 保持 npm Trusted Publisher 指向 `luo0629/agent-cli-render` 的 `publish.yml`，Environment 留空。不在仓库中保存 npm 登录令牌、验证码或 `.npmrc`。
- 同步 `package.json`、`package-lock.json` 和双语文档，在 `.github/releases/vX.Y.Z.md` 手写公告，包括用户可见的变化、安装或升级步骤、附件选择和已知限制。缺少公告或正文过短时，发布前检查会失败。
- 仅当仓库变量 `AGENT_CLI_RENDER_NPM_PUBLISH_ENABLED=true`、正式版本 `X.Y.Z` 未发布且推送到 `main` 或匹配的 `vX.Y.Z` 标签时才会发布。不要为同一版本同时推送分支和标签。关闭该变量可暂停自动发布。
- 六个任务通过并核验所有 SHA-256 后，工作流通过 OIDC 发布已验证的通用 npm 包，再从同一提交创建带公告、六个离线包的 GitHub Release。`.sha256` 文件仅用于构建和 CI 校验，不上传到 Release；用户可对照 GitHub 在每个安装包旁显示的摘要。不要将离线包发布到 npm。若 npm 已成功而 GitHub 创建失败，从该次 Actions 下载已验证的附件，使用同一提交和公告补建 Release，只附加六个 `.tgz` 文件，切勿重复发布 npm 版本。

**English:** Pull requests and manual runs of `publish.yml` only verify. Each native runner tests the universal npm artifact and its own offline bundle. To release, update both version files and write `.github/releases/vX.Y.Z.md`. With trusted publishing enabled, a push to `main` or the matching tag publishes the tested universal archive once and attaches only the six platform bundles to the GitHub Release. CI verifies the `.sha256` files internally; GitHub displays each archive’s SHA-256 digest.

[Trusted publishing](https://docs.npmjs.com/trusted-publishers/) · [GitHub release events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#release)

## GitHub Packages

- npm 和 GitHub Release 成功后，`github-packages.yml` 自动同步到 `@luo0629/agent-cli-render`。只有此任务拥有 `packages: write`，使用运行时的 `GITHUB_TOKEN`，无需配置个人令牌。首次发布后在包的 **Package settings → Change visibility** 确认是否公开。
- 自动同步直接使用本次 CI 已验证并发布至 npm 的通用包（`npm-package`），不等待 npm 的 `latest` 刷新。手动补发时，只有 npm 的 `latest` 与 GitHub 最新正式 Release 版本一致才从 npm 下载。两种方式都会校验包名、版本和仓库地址，在临时目录改包名与发布地址，重新打包后逐文件核对。
- 如果同步失败，原有 npm 和 Release 不受影响。在 **Actions → Mirror latest release to GitHub Packages → Run workflow** 选择 `main` 单独补发。已存在的版本会跳过，不需要推送标签或升级版本。
