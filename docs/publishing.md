# 发布与分发验证

本文档记录各版本发布位置、各分发渠道的实测结果、校验和，以及 Greasy Fork / OpenUserJS 两个脚本站点的发布状态。验证时间以各节标注为准（北京时间），所有下载均从公网地址实测并比对 SHA-256。

## 当前版本 v1.2.4（2026-12-21）

新增文本变体归一化层：繁体/异体/全角/冒号变体/零宽字符与常见日文新字体都能识别；识别归一化不改写展示，项目归并、去重、加权票与结果匹配繁简互通；顺带修复特典/副本标签重复触发产生空无效记录的问题。

| 项目 | 地址 / 值 |
| --- | --- |
| Release | <https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.2.4>（Release ID `491155527`） |
| 标签 / 发布提交 | `v1.2.4` / `6f24518`（`feat: v1.2.4 繁简/异体/全角归一化，修复繁体识别与繁简互通匹配`） |
| 一键直装 | <https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js> |
| raw / jsDelivr / RawGithack | `@version 1.2.4`，295,254 字节（288.3 KiB） |
| 本地构建 SHA-256 | `59fa93046c03a19dbb5b1cf785bb001f999e04e741c88521cf26c1ffda0718fc` |
| Greasy Fork | 自动同步已配置（代码源 raw main dist）；发布后多次检查仍为 1.2.3，自动同步有延迟，待其下次轮询同步 |
| GitHub Pages | <https://kvassjuice.github.io/nga-anjia-stats/> 已更新至 v1.2.4 |
| OpenUserJS | 仍为 1.2.1：OJJS 登录会话过期且独立 Chrome profile 未能完成登录，待用户登录后更新 |

验证：单元/集成 94/94（新增 `tests/unit/traditional.test.js` 7 项）；E2E 隔离无头 Chrome 全流程 33 项通过；Release 最新版 / 固定版 / raw main / jsDelivr / RawGithack 五个渠道均返回 HTTP 200 且 SHA-256 与本地构建一致；自定义正则模式保持按原文匹配。

## v1.2.3（2026-12-20）

修正 48092885 帖「魔药学安价」（#337 起）的编号列表：改用人工核对后的正确名单，其余统计规则不变。

| 项目 | 地址 / 值 |
| --- | --- |
| Release | <https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.2.3>（Release ID `489942436`） |
| 标签 / 发布提交 | `v1.2.3` / `b0ece60` |
| 一键直装 | <https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js> |
| raw / jsDelivr / RawGithack | `@version 1.2.3`，272,179 字节 |
| 本地构建 SHA-256 | `0f4e519fdba63e057ccbe707d5176f55e34509f242382001edfc5daf65ff8c50` |
| Greasy Fork | ✅ 已同步至 1.2.3（管理页手动触发同步） |
| OpenUserJS | 仍为 1.2.1：OJJS 登录会话过期且独立 Chrome profile 未能完成登录，待用户登录后更新 |

验证：单元 87/87；E2E Chrome 全流程；真实帖 CLI `--floor-from 337` 输出 1–29 完整核对名单，其他统计字段保持原样。

## v1.2.2（2026-12-20）

修复版：「安价」与冒号之间插入主题词/连接符时被漏检（真实帖 48092885「魔药教授安价」系列）。新增主题词标签触发器（standard 模式）与行首名词性主题词前缀；征集/结算词、类别词、纯数字、加权语境均排除；严格/自定义模式不受影响。

| 项目 | 地址 / 值 |
| --- | --- |
| Release | <https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.2.2>（Release ID `489827146`） |
| 标签 / 发布提交 | `v1.2.2` / `90fbaf7`（`fix: v1.2.2 识别安价与冒号间插入主题词的写法`） |
| 一键直装 | <https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js> |
| raw / jsDelivr / RawGithack | `@version 1.2.2`，269,776 字节 |
| 本地构建 SHA-256 | `3e2f7ba3ff55c0165583e61ea427ef7ba80cbee6d3746c1235ef3185447e03f2` |
| Greasy Fork | ✅ 已同步至 1.2.2（2026-12-20 在管理页点「更新设置并立即同步」立即生效；自动同步已配置，代码源 raw main dist；此前轮询显示 9 小时前成功同步） |
| OpenUserJS | 仍为 1.2.1：内置浏览器与 Chrome 的 OJJS 登录会话均已过期（显示 Sign In / Sign Up），需重新登录后在编辑页粘贴新版代码（无自动同步） |

验证：真实帖 48092885 全 20 页逐楼对比 102 → 108 条（恰好补回 #101/#180/#245/#292/#381/#384 六条，无额外误增）；单元 85/85；E2E Chrome 全流程；CLI 全帖统计 106 条 / 54 人。

## v1.2.1（2026-12-19）

修复版：NGA 偶发截断 JSON 响应（HTTP 200、结尾断在字段中间）导致「响应解析失败」。解析器现在区分 JSON 截断 / HTML 风控页 / 普通非法 JSON；截断错误按 1s/2s/4s/8s 指数退避重试 4 次 + 15 秒冷却（`parseRetries` / `parseCooldownMs` 可调），CLI 侧复发时重新握手更换访客会话。统计口径与结果与 v1.2.0 一致（48039568：45 条 / 44 人 / 45 项目）。

| 项目 | 地址 / 值 |
| --- | --- |
| Release | <https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.2.1>（Release ID `488527702`） |
| 标签 / 发布提交 | `v1.2.1` / `164c69d`（`fix: v1.2.1 截断响应识别与更长退避的专项重试`） |
| 一键直装 | <https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js> |
| jsDelivr（固定版本） | <https://cdn.jsdelivr.net/gh/kvassjuice/nga-anjia-stats@v1.2.1/dist/nga-anjia-stats.user.js> |
| RawGithack（固定版本） | <https://raw.githack.com/kvassjuice/nga-anjia-stats/v1.2.1/dist/nga-anjia-stats.user.js> |
| 本地构建 SHA-256 | `feda433fa34aafd29c08534a0d867b256f7cb13cf60fd4d17f863b530c46a219`（267,691 字节） |
| Greasy Fork | <https://greasyfork.org/zh-CN/scripts/611620>（已更新至 1.2.1；已配置源代码自动同步：代码源为 `raw.githubusercontent.com/kvassjuice/nga-anjia-stats/main/dist/nga-anjia-stats.user.js`，附加说明源为 `docs/greasyfork-additional-info.md`，Markdown 渲染，后续推送到 main 即自动同步） |
| OpenUserJS | <https://openuserjs.org/scripts/kvassjuice/NGA_%E5%AE%89%E4%BB%B7%E7%BB%9F%E8%AE%A1>（2026-12-19 首次发布，安装地址实测 `@version 1.2.1`；中文说明已填入。注意：OJJS 无自动同步，后续版本需在其编辑页手动粘贴 dist 代码更新） |

验证：单元/集成 82/82；E2E Chrome 全流程通过；真实 NGA 只读 4/4；48039568 全帖 32 页端到端 CLI 通过。Greasy Fork 实测：安装地址返回 `@version 1.2.1`（265,616 字节，GF 改写元数据后），脚本页含「v1.2.1 更新」说明（同步自 `docs/greasyfork-additional-info.md`）。

## v1.2.0（2026-12-19）

修复版：启动按钮对比度；NGA 内联 `Reply to [pid=...]` 引用加权；楼主发起安价的征集规则与“安价结果可能修改”误判。

| 项目 | 地址 / 值 |
| --- | --- |
| Release | <https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.1.1>（Release ID `488150302`） |
| 标签 / 发布提交 | `v1.1.1` / `ce2ecb4`（`fix: v1.1.1 按钮对比度与真实帖引用加权/征集规则识别`） |
| 一键直装 | <https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js> |
| jsDelivr（固定版本） | <https://cdn.jsdelivr.net/gh/kvassjuice/nga-anjia-stats@v1.1.1/dist/nga-anjia-stats.user.js> |
| RawGithack（固定版本） | <https://raw.githack.com/kvassjuice/nga-anjia-stats/v1.1.1/dist/nga-anjia-stats.user.js> |
| **Greasy Fork** | <https://greasyfork.org/zh-CN/scripts/611620>（脚本 611620，已更新至 1.1.1；安装地址 <https://update.greasyfork.org/scripts/611620/NGA%20%E5%AE%89%E4%BB%B7%E7%BB%9F%E8%AE%A1.user.js>） |
| 图文安装页 | <https://kvassjuice.github.io/nga-anjia-stats/>（已更新至 v1.1.1） |
| OpenUserJS | 仍待补发：登录接口按 IP 限流（每 24 小时 1 次），见第 2 节说明 |

- 以上 5 个脚本下载渠道（Release 最新版 / Release 固定版 / raw main / jsDelivr / RawGithack）实测 HTTP 200，文件大小 256,268 字节，SHA-256 与本地构建一致：`15a0ce80b6b988dcff3b049d81a949741e72abbc7e450960389fd3fffbec73eb`。
- Greasy Fork 安装地址 HTTP 200、256,266 字节，已核对包含 `@version 1.1.1`、`var VERSION = "1.1.1"` 与三处修复代码（内联引用、征集规则、未来结果过滤）；GF 版本去掉了外部 `@downloadURL`/`@updateURL`，由站点自动改写更新地址。
- 验证：单元/集成 78/78；隔离无头 Chrome 端到端 32/32；真实 NGA 只读 4/4；真实帖 48092885 第 200–315 楼 33 条有效 / 25 人 / 25 项目，262 楼加权已计入、未解析 0、结果提示 0。`getComputedStyle` 实测按钮白字 `rgb(255,255,255)`、赭红底 `rgb(180,71,47)`、字重 600。

## 0. 当前版本 v1.2.0（2026-12-19）

新增“安价特典/特典”标签识别与非模态可拖动浮动窗口；完整统计样例见 [48039568 安价统计修正报告](reports/48039568-安价统计修正.md)。

| 项目 | 地址 / 值 |
| --- | --- |
| Release | <https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.2.0>（Release ID `488280194`） |
| 标签 / 发布提交 | `v1.2.0` / `084b798`（`feat: v1.2.0 特典标签识别与非模态可拖动浮动窗口`） |
| 一键直装 | <https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js> |
| jsDelivr（固定版本） | <https://cdn.jsdelivr.net/gh/kvassjuice/nga-anjia-stats@v1.2.0/dist/nga-anjia-stats.user.js> |
| RawGithack（固定版本） | <https://raw.githack.com/kvassjuice/nga-anjia-stats/v1.2.0/dist/nga-anjia-stats.user.js> |
| **Greasy Fork** | <https://greasyfork.org/zh-CN/scripts/611620>（脚本 611620，已更新至 1.2.0；安装地址 <https://update.greasyfork.org/scripts/611620/NGA%20%E5%AE%89%E4%BB%B7%E7%BB%9F%E8%AE%A1.user.js>） |
| 图文安装页 | <https://kvassjuice.github.io/nga-anjia-stats/>（已更新至 v1.2.0） |
| OpenUserJS | 仍待补发：登录接口按 IP 限流（每 24 小时 1 次），见第 2 节说明 |

- 5 个脚本下载渠道（Release 最新版 / 固定版 / raw main / jsDelivr / RawGithack）实测 HTTP 200，文件大小 265,618 字节，SHA-256 与本地构建一致：`880e09052036862cca38d79922e792cc630c406d355335aab7338edfd165160c`。
- Greasy Fork 安装地址 HTTP 200、265,616 字节，已核对包含 `@version 1.2.0`、`TRIVIA_TRIGGER_RE`、`aas-dock`、`aas-resize-handle`；GF 版本去掉了外部 `@downloadURL`/`@updateURL`，由站点自动改写更新地址。
- 验证：单元/集成 81/81；隔离无头 Chrome 端到端 33/33（新增窗口拖动/缩放/停靠/最小化/点击穿透检查）；真实 NGA 只读 4/4。
- 48039568 全 32 页逐项核对：修正前 40 条 / 39 人，修正后 **45 条 / 44 人 / 45 项目**；新增 5 项（#11/#12/#16/#18/#69）及关键词/原文位置见统计报告。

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
| **Greasy Fork** | **已发布（1.1.0）** | 脚本页：<https://greasyfork.org/zh-CN/scripts/611620>；安装地址：<https://update.greasyfork.org/scripts/611620/NGA%20%E5%AE%89%E4%BB%B7%E7%BB%9F%E8%AE%A1.user.js>（实测 HTTP 200，`text/javascript; charset=utf-8`，255,364 字节，含 `@version 1.1.0` 与全部 v1.1.0 代码）。发布时做了两处元数据适配：① 去掉指向 GitHub 的 `@downloadURL` / `@updateURL`，由 Greasy Fork 自动改写为站点自己的更新地址；② 补充 `@description:en`（只有 `@name:en` 缺少英文描述时，Greasy Fork 校验会报“@description:en 不能为空字符”）。功能代码与 `dist/nga-anjia-stats.user.js` 完全一致。 |
| OpenUserJS | **待补发（登录限流）** | 已确认 `kvassjuice` 账号存在并进入登录页，完成 hCaptcha 后站点返回 `429 Too many requests. Please retry after approximately 86460 seconds.`。核对 OpenUserJS 源码：`POST /auth/` 挂有 `authCapLimiter`（`max: 1`，`waitAuthCapMin.pro = 1440` 分钟，另有 1 分钟余量，按 IP 计数，`resetExpireDateOnChange: true` 滚动重置），即同一 IP 每 24 小时只允许 1 次登录尝试；**在窗口重置前反复点击登录会顺延窗口**。按 429 提示推算，重置时间约为 **2026-12-19 23:14（北京时间）**，届时再登录并上传。 |

- Greasy Fork 版本与 GitHub `dist` 的差异仅限上述两处元数据，SHA-256 自然不同（GF 版本 255,364 字节）；GF 页面显示版本 1.1.0、MIT、249.2 KB、作者 kvassjuice，简介与功能列表已按中文 Markdown 渲染。
- `scripts/build.mjs` 已补上 `@description:en`，后续版本重新构建即可直接上传 Greasy Fork（GitHub 附件仍保留 `@downloadURL` / `@updateURL`）。
- OpenUserJS 补发时直接使用 Greasy Fork 同源的适配版脚本（去除外部更新地址、保留 `@description:en`）；发布成功后在此补充脚本页与安装地址。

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
