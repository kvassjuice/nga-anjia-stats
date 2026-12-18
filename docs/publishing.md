# 发布与分发验证

本文档记录 **v1.0.0** 的发布位置、各分发渠道的实测结果、校验和，以及未采用的渠道与原因。验证时间为 2026-12-18（北京时间），所有下载均从公网地址实测并比对 SHA-256。

## 1. 主仓库与版本

| 项目 | 地址 / 值 |
| --- | --- |
| GitHub 仓库 | <https://github.com/kvassjuice/nga-anjia-stats> |
| 默认分支 | `main` |
| 发布提交 | `5c9174c3270a52c76ba507d49568a3f1bcf90c7f`（`feat: NGA 安价统计 v1.0.0（油猴脚本 + CLI + 测试与文档）`） |
| 标签 | [`v1.0.0`](https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.0.0) |
| Release | <https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.0.0> |
| GitHub Pages 安装页 | <https://kvassjuice.github.io/nga-anjia-stats/> |
| CI 工作流 | [CI #50308858208](https://github.com/kvassjuice/nga-anjia-stats/actions/runs/50308858208)：`success`（`npm ci` → `npm run build` → `npm test` → 产物元数据校验） |
| Pages 部署 | [pages build and deployment #50308936549](https://github.com/kvassjuice/nga-anjia-stats/actions/runs/50308936549)：`success` |

> 发布后对 README、安装页与本文件的分发链接做了勘误（将实测不完整的 Statically 替换为 RawGithack，并补充本验证记录），这些文档改动位于 `main` 的后续提交；`v1.0.0` 标签与 Release 附件对应上面的发布提交，构建产物 `dist/` 未再变动。

## 2. 分发渠道与实测结果

| 渠道 | 链接 | HTTP / Content-Type | 文件大小 | SHA-256 与本地构建一致 |
| --- | --- | --- | ---: | --- |
| GitHub Release（最新版跳转） | <https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js> | 200 · `application/octet-stream` | 207280 B | 是 |
| 固定版本 Release 附件 | <https://github.com/kvassjuice/nga-anjia-stats/releases/download/v1.0.0/nga-anjia-stats.user.js> | 200 | 207280 B | 是 |
| GitHub 原始文件（脚本 `@updateURL` / `@downloadURL` 所用） | <https://raw.githubusercontent.com/kvassjuice/nga-anjia-stats/main/dist/nga-anjia-stats.user.js> | 200 · `text/plain; charset=utf-8` | 207280 B | 是 |
| **jsDelivr**（分发站点 1） | <https://cdn.jsdelivr.net/gh/kvassjuice/nga-anjia-stats@v1.0.0/dist/nga-anjia-stats.user.js> | 200 · `application/javascript; charset=utf-8` | 207280 B | 是 |
| jsDelivr Fastly 线路 | <https://fastly.jsdelivr.net/gh/kvassjuice/nga-anjia-stats@v1.0.0/dist/nga-anjia-stats.user.js> | 200 · `application/javascript; charset=utf-8` | 207280 B | 是 |
| jsDelivr Gcore 线路 | <https://gcore.jsdelivr.net/gh/kvassjuice/nga-anjia-stats@v1.0.0/dist/nga-anjia-stats.user.js> | 200 · `application/javascript; charset=utf-8` | 207280 B | 是 |
| jsDelivr 国内可访问镜像 | <https://cdn.jsdmirror.com/gh/kvassjuice/nga-anjia-stats@v1.0.0/dist/nga-anjia-stats.user.js> | 200 · `application/javascript; charset=utf-8` | 207280 B | 是 |
| **RawGithack**（分发站点 2） | <https://raw.githack.com/kvassjuice/nga-anjia-stats/v1.0.0/dist/nga-anjia-stats.user.js> | 200 · `application/javascript; charset=utf-8` | 207280 B | 是 |
| GitHub Pages 安装页 | <https://kvassjuice.github.io/nga-anjia-stats/> | 200 · `text/html; charset=utf-8` | — | 页面标题与资源正常 |

以上外部渠道均返回完整的用户脚本元数据头（`// ==UserScript==`、`@name NGA 安价统计`、`@version 1.0.0`）与完整内容，下载字节数与本地构建产物一致。

### 未采用 / 未发布的渠道

- **Statically**：实测 `https://cdn.statically.io/gh/kvassjuice/nga-anjia-stats/v1.0.0/dist/nga-anjia-stats.user.js` 返回 `200` 与 `application/javascript`，但 45 秒仅传输 16,384 字节后超时；追加查询参数重试在 60 秒仅传输 65,536 字节后超时，`@v1.0.0` 路径变体 40 秒无数据。文件被截断或无法在合理时间内下载，**不列为可用分发渠道**，安装页、README 与 Release 说明中均未保留其链接。
- **Greasy Fork**：站点没有公开的发布 API（发布需驱动网页表单），登录方式为 Google / GitLab / GitHub OAuth，并可能触发 Cloudflare 人机验证。本次未在用户日常浏览器中进行交互式登录，也未注册新账号，因此未发布。
- **OpenUserJS**：登录/注册仅提供 GitHub 等第三方 OAuth，无可用令牌直接提交脚本的公开接口；本次未在用户日常浏览器中进行 OAuth 授权，因此未发布。
- **npm**：本机未登录 npm（`npm whoami` 返回 `ENEEDAUTH`），未发布。

如果之后希望补充 Greasy Fork / OpenUserJS 收录，可在已登录对应账号的浏览器中打开站点，使用“新建脚本”粘贴/上传 `dist/nga-anjia-stats.user.js`，简介可直接使用 [README](../README.md) 的功能说明与 `@description`。脚本元数据已按通用用户脚本规范编写，无需修改。

## 3. 附件与校验和

Release 附件：

- `nga-anjia-stats.user.js`（207,280 字节）：油猴脚本
- `nga-anjia-stats.meta.js`（1,461 字节）：更新元数据
- `nga-anjia-stats.cli.mjs`（114,629 字节）：命令行工具（Node.js 20+，单文件 ESM）
- `SHA256SUMS.txt`

SHA-256：

```text
b3000b693aa5de4de0943f767d9337d2d4d34359e29ba1d7e15f8a1a601b6175 *nga-anjia-stats.user.js
2e7847bce028d3991f25a8045133ed4ae4ffe809fcceb6d0ea5f39a05e01ebe9 *nga-anjia-stats.meta.js
ac537c5b49ed4657ffe7dec19851410f677a8584102ec62c8df0ca3fc49acfcf *nga-anjia-stats.cli.mjs
```

本地复现校验：

```bash
sha256sum -c SHA256SUMS.txt
```

PowerShell：

```powershell
Get-FileHash .\nga-anjia-stats.user.js -Algorithm SHA256
```

## 4. 安装链路自检

1. 点击 [Release 直装链接](https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js) 或任一 CDN 链接，浏览器应交给脚本管理器显示安装页，脚本名为“NGA 安价统计”，版本 `1.0.0`，授权为 `GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`、`GM_setClipboard`。
2. 脚本 `@downloadURL` 指向 `main/dist/nga-anjia-stats.user.js`，`@updateURL` 指向 `main/dist/nga-anjia-stats.meta.js`；脚本管理器支持自动更新时会从 GitHub 原始文件检查新版本。
3. 打开任意 NGA 帖子页（`read.php?tid=...`），右下角出现“安价统计”启动按钮即安装成功。
4. 在真实帖子 `43408629` 的验证中，使用与发布提交同源的构建产物在隔离无头 Chrome 中统计第 21–59 楼，得到 15 条有效安价 / 10 位参与者 / 15 个项目 / 2 条候选池，详情见 [testing.md](testing.md)。

## 5. 维护者发布清单（后续版本）

```bash
# 1. 更新版本号（package.json、src/core/constants.js、scripts/build.mjs 的 CI 校验行）与 CHANGELOG
npm ci
npm run build
npm test
npm run test:e2e
NGA_LIVE=1 npm run test:live

# 2. 提交并打标签
git add -A && git commit -m "release: vX.Y.Z"
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin main --follow-tags

# 3. 创建 Release 并上传 dist 三个文件与 SHA256SUMS.txt
# 4. 确认 GitHub Actions 的 CI 与 Pages 部署均为 success
# 5. 重新校验 docs/index.html 中固定版本 CDN 链接（版本号需替换）与 README 表格
```

发布前需同步更新：`README.md`、`docs/index.html`、`docs/publishing.md`、`CHANGELOG.md`、`.github/workflows/ci.yml` 中的版本断言，以及 Release 说明里的固定版本 CDN 链接。
