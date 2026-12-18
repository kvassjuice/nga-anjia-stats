# 发布与分发验证

本文档记录 **v1.1.0** 的发布位置、各分发渠道的实测结果、校验和，以及 Greasy Fork / OpenUserJS 两个脚本站点的发布状态。验证时间为 2026-12-18（北京时间），所有下载均从公网地址实测并比对 SHA-256。

## 1. 主仓库与版本

| 项目 | 地址 / 值 |
| --- | --- |
| GitHub 仓库 | <https://github.com/kvassjuice/nga-anjia-stats> |
| 默认分支 | `main` |
| 发布提交 | `472d286648b299cfab6fd4ac63742aa83ee59e99`（`feat: NGA 安价统计 v1.1.0（加权安价、编号列表、近期筛选与轻量界面）`） |
| 标签 | [`v1.1.0`](https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.1.0) |
| Release | <https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.1.0>（Release ID `488034579`） |
| GitHub Pages 安装页 | <https://kvassjuice.github.io/nga-anjia-stats/> |
| CI 工作流 | [CI #50318323363](https://github.com/kvassjuice/nga-anjia-stats/actions/runs/50318323363)：`success`（`npm ci` → `npm run build` → `npm test` → 产物元数据校验 `@version 1.1.0`） |
| Pages 部署 | [pages build and deployment #50318320518](https://github.com/kvassjuice/nga-anjia-stats/actions/runs/50318320518)：`success` |

> 发布后对 README、安装页与本文件的文档更新位于 `main` 的后续提交；`v1.1.0` 标签与 Release 附件对应上面的发布提交，构建产物 `dist/` 未再变动。

## 2. 分发渠道与实测结果

| 渠道 | 链接 | HTTP / Content-Type | 文件大小 | SHA-256 与本地构建一致 |
| --- | --- | --- | ---: | --- |
| GitHub Release（最新版跳转） | <https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js> | 200 · `application/octet-stream` | 255,024 B | 是 |
| 固定版本 Release 附件 | <https://github.com/kvassjuice/nga-anjia-stats/releases/download/v1.1.0/nga-anjia-stats.user.js> | 200 · `application/octet-stream` | 255,024 B | 是 |
| GitHub 原始文件（脚本 `@updateURL` / `@downloadURL` 同源） | <https://raw.githubusercontent.com/kvassjuice/nga-anjia-stats/main/dist/nga-anjia-stats.user.js> | 200 · `text/plain; charset=utf-8` | 255,024 B | 是 |
| **jsDelivr** | <https://cdn.jsdelivr.net/gh/kvassjuice/nga-anjia-stats@v1.1.0/dist/nga-anjia-stats.user.js> | 200 · `application/javascript; charset=utf-8` | 255,024 B | 是 |
| **RawGithack** | <https://raw.githack.com/kvassjuice/nga-anjia-stats/v1.1.0/dist/nga-anjia-stats.user.js> | 200 · `application/javascript; charset=utf-8` | 255,024 B | 是 |
| GitHub Pages 安装页 | <https://kvassjuice.github.io/nga-anjia-stats/> | 200 · `text/html; charset=utf-8` | — | 页面已更新至 v1.1.0 |

- 元数据文件：`https://raw.githubusercontent.com/kvassjuice/nga-anjia-stats/main/dist/nga-anjia-stats.meta.js` 返回 200，包含 `@version      1.1.0`。
- 以上脚本渠道下载均为完整用户脚本（以 `// ==UserScript==` 开头，包含 `@name NGA 安价统计` / `@name:en NGA Anjia Stats` / `@version 1.1.0`），字节数与本地构建产物完全一致。
- jsDelivr 实测已缓存 `@v1.1.0` 版本；RawGithack 首次访问缓存后返回完整文件并校验一致。

### Greasy Fork 与 OpenUserJS（用户指定的两个脚本站点）

| 站点 | 状态 | 说明 |
| --- | --- | --- |
| Greasy Fork | **等待用户登录后发布** | 站点未提供公开的脚本发布 API；创建/更新脚本必须登录账号，且注册表单启用了 reCAPTCHA Enterprise 人机验证（需邮箱确认），脚本发布页同样需要登录态。本次没有用户的 Greasy Fork 凭据，也没有绕过人机验证或擅自注册账号。 |
| OpenUserJS | **等待用户登录后发布** | 站点仅支持通过 GitHub / Google / Imgur / Reddit / Steam 等第三方 OAuth 登录（`/register` 会跳转到 `/auth/`），无本地账号密码或可直接提交脚本的公开令牌接口；本次可用的 GitHub 凭据只能调用 API，不能建立网页登录态。另外测试期间该站多次返回 `503 We are very busy right now`，需在可访问时段发布。 |

发布所需材料已就绪：最终脚本 `dist/nga-anjia-stats.user.js`（`@version 1.1.0`，含完整的名称、描述、命名空间、许可、主页、支持地址、更新地址与授权声明）、`nga-anjia-stats.meta.js`、界面截图与 README 描述。只要在隔离的浏览器会话中完成这两个站点的登录（不触碰用户日常浏览器配置），即可自动完成上传、填写简介与版本说明并验证脚本页面。

## 3. 附件与校验和

Release 附件：

- `nga-anjia-stats.user.js`（255,024 字节）：油猴脚本
- `nga-anjia-stats.meta.js`（1,524 字节）：更新元数据
- `nga-anjia-stats.cli.mjs`（160,384 字节）：命令行工具（Node.js 20+，单文件 ESM）
- `SHA256SUMS.txt`

SHA-256：

```text
eca167ce75b98d095dfe5aa3e5aacb763927f630c1efd1c2a202442c284918ef *nga-anjia-stats.user.js
943c9a8ede5201e067894a9fefbec53aaeb16b13076e6e9cacfe7a351426422c *nga-anjia-stats.meta.js
c97229156b559c69705c5775c9ce6ea41d1b04f037b31f21bb7e6d50bb57a83c *nga-anjia-stats.cli.mjs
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

1. 点击 [Release 直装链接](https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js)、jsDelivr 或 RawGithack 链接，浏览器应交给脚本管理器显示安装页，脚本名为“NGA 安价统计”，版本 `1.1.0`，授权为 `GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`、`GM_setClipboard`。
2. 脚本 `@downloadURL` 指向 `main/dist/nga-anjia-stats.user.js`，`@updateURL` 指向 `main/dist/nga-anjia-stats.meta.js`；脚本管理器支持自动更新时会从 GitHub 原始文件检查新版本。
3. 打开任意 NGA 帖子页（`read.php?tid=...`），右下角出现“安价统计”启动按钮即安装成功；统计完成后默认显示“列表”标签页与“复制列表”按钮。
4. 在真实帖子 `46073217` 的验证中，使用与 Release 附件同源的最终构建产物在隔离无头 Chrome 中统计第 1802–1860 楼，得到 22 条有效安价 / 16 位参与者 / 22 个项目 / 5 条加权票全部计入 / 总权重 27 / 编号列表 27 项，详情见 [testing.md](testing.md)。

## 5. 历史版本（v1.0.0）

- v1.0.0 标签：[`v1.0.0`](https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.0.0)，提交 `5c9174c3270a52c76ba507d49568a3f1bcf90c7f`。
- v1.0.0 的 207,280 字节脚本仍可通过 [固定版本 Release 链接](https://github.com/kvassjuice/nga-anjia-stats/releases/download/v1.0.0/nga-anjia-stats.user.js) 或 jsDelivr `@v1.0.0` 获取；`latest` 与 `main` 已指向 v1.1.0。
