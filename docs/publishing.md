# Release checklist · 发布清单

[简体中文](../README.md) · [English](../README.en.md) · [Workflow](../.github/workflows/publish.yml)

## 首次发布 / First release

1. 在 Windows x64 上安装微软雅黑、Node.js 24 和官方 CLI。运行 `npm ci --ignore-scripts`、`npm test`、`npm run test:e2e`。检查中英文预览和真实终端滚动。托管 runner 缺少微软雅黑时，工作流只运行不依赖字体的单元测试和打包验证，不能替代本地完整验收。
2. 确认版本、锁文件、帮助信息、双语文档和 Release 说明一致。提交并推送后，手动运行 **Actions → Verify and publish npm package → Run workflow**。手动执行只做验证，不发布。
3. 审查经过验证的 `.tgz` 文件及 SHA-256。首次发布保留 `NPM_PUBLISH_ENABLED` 未设置。经维护者确认后，使用有权限且开启双因素认证的 npm 账户，手动发布已验证的同一个包，再公开对应的 GitHub Release。不要从未审核的分支重新打包。

```powershell
# Example: from the directory containing the verified archive
npm whoami --registry=https://registry.npmjs.org/
npm publish .\codex-render-0.4.4.tgz --dry-run --access public
# Only after explicit approval:
npm publish .\codex-render-0.4.4.tgz --access public --ignore-scripts
npm view codex-render@0.4.4 version dist.integrity
```

## 后续版本 / Subsequent versions

首次发布后，在 npm 包设置的 **Trusted Publisher** 中选择 GitHub Actions：

| Field | Value |
| --- | --- |
| Organization or user | `luo0629` |
| Repository | `codex-render` |
| Workflow filename | `publish.yml` |
| Environment | 留空 / leave blank |

再到 GitHub 仓库 **Settings → Secrets and variables → Actions → Variables**，新增仓库变量 `NPM_PUBLISH_ENABLED`，值为 `true`。不要把 npm 登录令牌、验证码或 `.npmrc` 放进仓库。

- 常规更新代码提交到 `main` 且未提升 `package.json` 版本号时，工作流仅运行测试与打包校验，不会重复发布。
- 需要发新版本时，更新 `package.json`（及 `package-lock.json`）中的正式版本号（`X.Y.Z`）并推送到 `main`（或推送匹配版本的 `vX.Y.Z` 标签）。工作流检测到该版本尚未在 npm 发布且 `NPM_PUBLISH_ENABLED=true` 时，会自动在 Windows 上打包验证，通过 OIDC 发布到 npm，并自动创建带 `.tgz` 和 `.sha256` 附件的 GitHub Release（若存在 `.github/releases/vX.Y.Z.md` 会优先采用，否则自动生成 Release Notes）。
- 关闭 `NPM_PUBLISH_ENABLED` 可暂停自动上传。

**English:** Test the complete suite on Windows with Microsoft YaHei before release. Run the workflow manually for a validation-only build. Publish the first reviewed archive manually with the switch **off**, then configure the npm trusted publisher above and set the GitHub repository variable `NPM_PUBLISH_ENABLED=true`. Only a published stable release with a matching `vX.Y.Z` tag can upload the tested archive. No long-lived npm token is needed.

[Trusted publishing](https://docs.npmjs.com/trusted-publishers/) · [GitHub release events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#release)
