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

- 先更新版本，审查并合并代码。为目标提交准备 `vX.Y.Z` Release，标签必须匹配包版本。先用手动验证，再公开稳定版 Release。
- PR 和手动运行只能验证。草稿不会发布；预发布版不上传 npm。仅当开关已开启并公开正式 Release，发布任务才会用 OIDC 上传 Windows 验证过的安装包。关闭开关可暂停后续上传。
- 如果某个版本已手动上传，不要再次触发该版本的自动发布。查看 Actions 日志，并使用 `npm view codex-render@版本号 dist.integrity` 核对。

**English:** Test the complete suite on Windows with Microsoft YaHei before release. Run the workflow manually for a validation-only build. Publish the first reviewed archive manually with the switch **off**, then configure the npm trusted publisher above and set the GitHub repository variable `NPM_PUBLISH_ENABLED=true`. Only a published stable release with a matching `vX.Y.Z` tag can upload the tested archive. No long-lived npm token is needed.

[Trusted publishing](https://docs.npmjs.com/trusted-publishers/) · [GitHub release events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#release)
