# NGA 安价统计

> 把散落在楼层里的安价，收拢成一份可核对的报告。

一个为 NGA 安科 / 安价帖设计的只读统计脚本：输入帖子地址或 TID，按楼层范围或时间范围筛选，自动识别安价提交，汇总参与者、安价项目、次数与结果，并把重复、无效、占位、缺失楼层等情况单独列出。提供**油猴脚本界面**与**命令行工具**两种形态。

[![CI](https://github.com/kvassjuice/nga-anjia-stats/actions/workflows/ci.yml/badge.svg)](https://github.com/kvassjuice/nga-anjia-stats/actions/workflows/ci.yml)
[![Release](https://img.shields.io/badge/release-v1.0.0-c1462c)](https://github.com/kvassjuice/nga-anjia-stats/releases/tag/v1.0.0)
[![License](https://img.shields.io/badge/license-MIT-2e6c5a)](LICENSE)

![NGA 安价统计：桌面端总览](docs/assets/screenshots/desktop-overview-full.png)

## 功能特性

- **帖子输入**：支持纯数字 TID、`tid=...`、NGA 各镜像域名链接、带 `page` / `pid` 锚点的链接，以及夹杂在分享文案里的 NGA 链接。
- **范围筛选**：楼层范围（`0` 表示主楼）、时间范围（按 NGA 页面显示的北京时间 UTC+8 解释与展示）；只读取相关页面，设置结束时间时会按时间上限提前停止。
- **安价识别**：标准模式兼容 `安价：`、`安价:`、`第一个安价：`、`强化安价：`、`强化兑换安价：`、`安价人物：`、`安价道具：`、`安价装备：`、`安价武器和道具` 等常见写法；支持严格模式与自定义正则。
- **降低误报**：自动剔除引用块、代码块与图片，行内讨论句（如“我觉得没必要安价”）、征集/统计/开奖通知（如“安价角色池抽取”“安价强化统计楼”）不会被当作提交。
- **参与者与项目**：按项目名（`名/名称/名字：xxx` 行或首条有效行）归并同一选项，统计每个项目的提交次数、提交者与楼层；同时给出参与者的次数、占比与中选标记。
- **结果记录**：识别 `安价结果：xxx`、`抽中：xxx`、`最终抽中：xxx` 等显式结果；`[dice]` 加编号候选列表会记录为候选池，后续“抽中：xxx”可自动关联到最近的未解决候选池。**不猜测 NGA 骰点值**。
- **异常处理**：重复读取记录（同 `pid` / 同楼层）、同一参与者重复提交同一项目、空内容与占位符、缺失楼层（抽楼/审核隐藏）、缺失发帖时间/楼层号/发帖人、未能解析的结果楼提示，全部在“异常”页和报告中说明。
- **可视化与导出**：总览、参与者、安价项目、结果、异常、明细六个标签页；支持搜索、分页、只看中选；一键复制 Markdown 报告，下载 Markdown / CSV / JSON。
- **易用与兼容**：Shadow DOM 隔离样式，不污染 NGA 页面；响应式布局（桌面与 390px 手机视口均已验证）；支持 Esc 关闭、取消统计、配置记忆；不依赖 `GM_xmlhttpRequest`，兼容 Tampermonkey、Violentmonkey、ScriptCat 等脚本管理器。
- **只读与隐私**：只对 NGA 发起同源只读 GET 请求；不上传任何数据到第三方服务器；默认 300ms 请求间隔，不自动回复或修改帖子。

## 安装

### 油猴脚本（推荐）

先安装脚本管理器（Tampermonkey、Violentmonkey、ScriptCat 或兼容的 Greasemonkey），再选择任一渠道安装：

| 渠道 | 安装链接 | 说明 |
| --- | --- | --- |
| GitHub Release | [nga-anjia-stats.user.js](https://github.com/kvassjuice/nga-anjia-stats/releases/latest/download/nga-anjia-stats.user.js) | 始终指向最新正式版 |
| jsDelivr（固定版本） | [v1.0.0 / nga-anjia-stats.user.js](https://cdn.jsdelivr.net/gh/kvassjuice/nga-anjia-stats@v1.0.0/dist/nga-anjia-stats.user.js) | 全球 CDN 加速 |
| RawGithack（固定版本） | [v1.0.0 / nga-anjia-stats.user.js](https://raw.githack.com/kvassjuice/nga-anjia-stats/v1.0.0/dist/nga-anjia-stats.user.js) | 第二个独立 CDN 分发站点 |
| GitHub Pages 安装页 | [kvassjuice.github.io/nga-anjia-stats](https://kvassjuice.github.io/nga-anjia-stats/) | 图文介绍与一键安装入口 |

> jsDelivr 的 Fastly / Gcore / jsdmirror 线路同样可以分发同一文件，例如 `https://fastly.jsdelivr.net/gh/kvassjuice/nga-anjia-stats@v1.0.0/dist/nga-anjia-stats.user.js`。各渠道完整性与校验结果见 [docs/publishing.md](docs/publishing.md)。

> 安装后脚本会在 `bbs.nga.cn`、`ngabbs.com`、`nga.178.com`、`g.nga.cn`、`nga.donews.com` 等 NGA 帖子页（`read.php*`）生效。首次安装后请刷新已打开的帖子页。

### 命令行（可选）

需要 Node.js 20 及以上：

```bash
# 在仓库根目录
node dist/nga-anjia-stats.cli.mjs --thread 43408629 --floor-from 21 --floor-to 59 --format md --output report.md
```

也可以克隆仓库后使用 `node bin/nga-anjia-stats.mjs`，或 `npm link` 后直接运行 `nga-anjia-stats`。

## 使用方法

1. 打开任意 NGA 帖子页，页面右下角会出现“安价统计”按钮。
2. 点击打开面板。当前帖地址会自动预填，也可以粘贴其他 NGA 帖子的地址或纯数字 TID。
3. 按需填写楼层范围、时间范围（北京时间），或展开“高级设置”。
4. 点击 **开始统计**。完成后可在标签页中查看参与者、项目、结果、异常与明细，并导出报告。

| 桌面端：楼层筛选结果 | 移动端：总览 |
| --- | --- |
| ![桌面端结果](docs/assets/screenshots/desktop-overview.png) | ![移动端总览](docs/assets/screenshots/mobile-overview.png) |

更多界面截图见 [docs/assets/screenshots](docs/assets/screenshots)。

## 识别口径

### 什么会被计为安价

| 写法 | 示例 | 标准模式 |
| --- | --- | --- |
| 直接冒号 | `安价：抹茶芭菲`、`安价: 抹茶芭菲` | 计入 |
| 带常见修饰语 | `第一个安价：xxx`、`自己的安价：xxx`、`强化安价：xxx`、`强化兑换安价: xxx` | 计入 |
| 编号选项行 | `1、安价：选项A`、`2、安价：选项B` | 各计一条 |
| 类别写法 | `安价人物：长崎素世`、`安价装备：`、`安价道具：xxx`、`安价武器和道具` | 计入 |
| 自定义正则 | 如 `【候选】(.+)`，第一个捕获组为内容 | 仅自定义模式 |

同一楼出现多个触发词时按触发词拆分，例如“第一个安价：A …… 第二个安价：B”会得到两条记录。

### 什么不会计入

- 引用块 `[quote]…[/quote]`、代码块 `[code]…[/code]` 内的内容。
- 图片 `[img]…[/img]` 与表情代码 `[s:ac:…]`。
- 讨论性句子，如“我觉得没必要安价……”“只能安价血统+步枪了”。只有行首/列表符号后、且前缀是允许的安价修饰语时，`安价：` 才会触发。
- 征集、统计、抽取类通知，如“安价角色池抽取”“安价强化统计楼”“安价角色池”。
- 空内容、纯标点（`安价：？`、`安价：...`）、占位词（`待补充`、`占楼`、`TBD`、`mark` 等）。

### 项目归并、重复与缺失

- **项目名**：优先取正文中的 `名：` / `名称：` / `名字：` 行，否则取第一条有意义的行；用于展示时截断到 64 字。
- **项目归并**：不同参与者提交同一项目会合并为一个项目并累计次数（例如 3 人提交“抹茶芭菲”显示 3 次）；同一参与者写“吉他拨片护身符”及附带说明的同一项目只算一次。
- **重复提交**：按“同一参与者 + 同一项目”判定。默认只计首次提交，后续记入“异常 → 重复安价”并标明来源楼层；关闭去重后重复项保留并计数，同时在明细中标记 `重复保留`。去重只在本次扫描范围内生效。
- **缺失楼层**：按分页槽位比对已扫描页，发现编号缺口的会列出缺失楼层号；NGA 接口不会返回被抽/被隐藏楼层的正文，因此无法统计其中的安价。
- **缺失信息**：发帖时间缺失的回复在无时间筛选时保留并标记“时间缺失”，在时间筛选下跳过并说明；楼层号或发帖人缺失时同理，不会静默丢弃。

### 结果识别

支持以下**正文明确写出**的结果（建议楼主每行写一条）：

```text
安价结果：抹茶芭菲
结果：选项A；选项B
抽中：星光舞台通行证
最终抽中：写完了的新歌
抽到了：选项C
安价结果：
- 选项A
- 选项B
```

- `抽中：`、`抽到了：`、`选中：` 等选择型标记会尝试关联到**最近一个尚未解决的候选池**（必须匹配其候选），并把对应安价项目标为“中选”。
- `安价结果：`、`结果：`、`开奖：` 等总结型标记作为独立结果记录保留，不会跨轮次回填到旧候选池。
- 带有 `[dice]…[/dice]` 与连续编号列表（`1、`、`2、`…）的楼主结算楼会记录为“候选池”。NGA 骰点值不会随接口正文返回，因此这类记录在正文未明确写出中选者时会显示“仅候选池”；叙述性的“抽到了某人”不会被猜测为结果。
- 默认只解析楼主发布的结果；可在高级设置中改为“所有回复”或关闭，也可以填写其他 UID 作为楼主/结果发布者。

更完整的格式建议与边界说明见 [docs/format-guide.md](docs/format-guide.md)。

## 配置说明

常用选项（完整说明见 [docs/configuration.md](docs/configuration.md)）：

| 界面项 | 配置键 | 默认值 | 说明 |
| --- | --- | --- | --- |
| 帖子地址或 ID | `thread` | 当前帖地址 | NGA 链接、分享文案或纯数字 TID |
| 起始/结束楼层 | `floorFrom` / `floorTo` | 留空 | 非负整数；`0` 为主楼；开始不能大于结束 |
| 起始/结束时间 | `timeFrom` / `timeTo` | 留空 | 北京时间；结束分钟包含到 `:59` |
| 统计主楼安价 | `includeOp` | 开 | 是否统计第 0 楼发布的安价 |
| 楼主 / 结果发布者 UID | `hostUid` | 留空（自动） | 多个 UID 用逗号分隔；填写后替换自动识别 |
| 结果识别范围 | `resultAuthors` | `host` | `host` 仅楼主 / `all` 所有回复 / `none` 关闭 |
| 去重 | `dedupe` | 开 | 同一参与者重复提交同一项目只计一次 |
| 匹配模式 | `matchMode` | `standard` | `standard` 标准 / `strict` 严格 / `custom` 自定义正则 |
| 自定义正则 | `customPattern` | 空 | `custom` 模式必填；第一个捕获组为安价内容 |
| 最大读取页数 | `maxPages` | `800` | 1–5000；超过上限会停止并提示 |
| 请求间隔 | `requestDelayMs` | `300` | 150–5000 毫秒；调小会增加 NGA 限流风险 |

配置会自动保存在脚本管理器的存储中（无 `GM_setValue` 时退回 `localStorage`），“恢复默认高级设置”只重置高级项。

## 导出

- **复制报告**：复制完整 Markdown 到剪贴板（支持 `navigator.clipboard`、`GM_setClipboard` 与 `execCommand` 回退）。
- **Markdown**：包含帖子信息、范围、结果概览、参与者汇总、项目与次数、结果记录、异常与处理、完整安价明细；论坛内容会做 HTML 转义与表格转义。
- **CSV**：一行一条有效安价，UTF-8 带 BOM，CRLF 换行，含 14 列：楼层、发帖时间、参与者、UID、是否楼主、安价项目、安价内容、项目出现次数、是否中选、是否重复保留、备注、PID、页码、链接；以 `= + - @` 开头的文本会加单引号防止公式注入。
- **JSON**：完整结构化报告（`meta`、`stats`、`participants`、`items`、`results`、`submissions`、`anomalies`），适合二次处理。

## 命令行工具

```text
用法：nga-anjia-stats --thread <帖子地址或TID> [选项]

  -t, --thread <值>           帖子地址或 TID（必填）
      --floor-from <N>        起始楼层（0 为主楼）
      --floor-to <N>          结束楼层
      --from <时间>           起始时间（北京时间，YYYY-MM-DD 或 "YYYY-MM-DD HH:mm"）
      --to <时间>             结束时间
      --host-uid <UID,...>    楼主/结果发布者 UID
      --result-authors <值>   host | all | none
      --match-mode <值>       standard | strict | custom
      --custom-regex <正则>   custom 模式使用的正则
      --exclude-op            不统计主楼发布的安价
      --no-dedupe             关闭去重（重复项仍列在异常中）
      --max-pages <N>         最大读取页数（默认 800）
      --delay <毫秒>          请求间隔（默认 300，最小 150）
      --timeout <毫秒>        单次请求超时（默认 20000）
      --retries <N>           失败重试次数（默认 2）
      --base-url <URL>        使用的 NGA 域名（默认 https://bbs.nga.cn）
  -f, --format <值>           md（默认）| csv | json
  -o, --output <文件>         写入文件；省略则输出到标准输出
  -h, --help                  帮助
  -V, --version               版本号
```

示例：

```bash
# 统计第 21–59 楼并生成 Markdown 报告
node dist/nga-anjia-stats.cli.mjs -t 43408629 --floor-from 21 --floor-to 59 -f md -o report.md

# 按北京时间筛选并导出 CSV
node dist/nga-anjia-stats.cli.mjs -t "https://bbs.nga.cn/read.php?tid=43408629" \
  --from "2025-03-01 00:00" --to "2025-03-02 00:00" -f csv -o anjia.csv

# 自定义正则 + JSON
node dist/nga-anjia-stats.cli.mjs -t 990001 --match-mode custom --custom-regex "【候选】(.+)" -f json

# 本地演示服务器（合成帖 990001 的模拟页面，不访问真实 NGA；供开发、E2E 与手动预览使用）
npm run demo:serve
# 打开 http://127.0.0.1:4173/read.php?tid=990001
```

命令行以访客身份通过 NGA 的访客握手读取帖子；NGA 在访客模式下通常不返回用户名，CLI 报告会以 `UID:xxx` 显示参与者（帖子作者名仍可用），这是 NGA 的隐私行为，不是脚本缺陷。浏览器油猴脚本使用当前登录态，登录后重新统计即可显示用户名。

## 兼容性

- **浏览器**：在隔离无头 Chrome 159（Windows）中完成全流程端到端验证，包括 390×844 移动视口；真实 NGA 帖子页也在隔离无头 Chrome 中验证通过。本机 Edge 在隔离无头模式下无法以临时配置启动，因此该项冒烟被跳过（未动用户正在使用的浏览器）；脚本仅使用标准 DOM / Fetch / Shadow DOM API，不依赖 Chrome 专有接口，但 Edge 未获得本机直接验证证据。
- **脚本管理器**：使用 `GM_getValue`、`GM_setValue`、`GM_registerMenuCommand`、`GM_setClipboard` 四个标准授权，且全部有降级路径；不调用 `GM_xmlhttpRequest`。
- **站点**：`bbs.nga.cn`、`ngabbs.com`、`nga.178.com`、`g.nga.cn`、`nga.donews.com`、`*.nga.cn`、`*.ngabbs.com`、`*.ngacn.cc` 的 `read.php*` 页面。
- **Node.js**：CLI 与测试需要 Node.js 20+；开发使用 Node.js 22。
- **已知边界**：仅支持单帖，不支持合集/版面列表；单帖默认最多读取 800 页（可调至 5000）；只解析正文中明确写出的结果，不识别图片中的文字与骰点渲染值。

## 隐私与使用边界

- 脚本只发出同源只读 GET 请求；不会登录、发帖、回复、点赞或修改任何 NGA 数据，也不会把帖子内容发送到作者或第三方服务器。
- 默认 300ms 请求间隔、每批最多 2 页，并支持随时取消。请合理使用，遵守 NGA 版规与 robots 约定；不要通过调低间隔对论坛造成压力。
- 仅能读取当前账号有权访问的帖子；权限不足、帖子不存在、被锁定或访客被拒绝时会给出中文错误提示。
- 统计结果依赖帖子正文与识别规则，可能存在漏计/误计（例如把“安价：主题”误当提交，或未使用标准标记的结果）。请在采纳前结合“异常”页与原帖核对。

## 开发与测试

```bash
npm install
npm run build        # 生成 dist/nga-anjia-stats.user.js / .meta.js / .cli.mjs
npm test             # 单元测试（含 CLI、边界与异常用例）
npm run test:e2e     # 隔离无头 Chrome 端到端 + 移动端 + 截图
NGA_LIVE=1 npm run test:live   # 真实 NGA 帖子只读集成测试（访问网络）
npm run test:all     # build + 单元 + E2E
```

完整测试环境、用例矩阵与实测结果见 [docs/testing.md](docs/testing.md)。

项目结构：

```text
src/core/       解析、识别、聚合、报告（无 DOM / 无 Node 依赖，可在浏览器与 Node 中复用）
src/adapter/    浏览器同源客户端与 Node 访客握手客户端
src/userscript/ 油猴脚本界面（Shadow DOM + 样式）
src/cli.js      CLI 入口逻辑
scripts/        构建脚本与本地演示服务器
tests/          单元、E2E、真实帖子只读测试与合成夹具
docs/           配置说明、格式指南、测试记录、安装页与截图
dist/           构建产物（已提交，可直接安装）
```

## 文档

- [配置说明](docs/configuration.md)
- [安价格式与识别规则](docs/format-guide.md)
- [测试与验收记录](docs/testing.md)
- [发布与分发验证](docs/publishing.md)
- [版本更新日志](CHANGELOG.md)

## 版本说明

当前版本 **v1.0.0**（2026-12-18）。首个稳定版包含油猴脚本界面、CLI、单元/E2E/真实帖子测试与文档；详见 [CHANGELOG.md](CHANGELOG.md)。

## 致谢与许可

- 感谢 NGA 安科/安价社区长期形成的写作习惯，为识别规则提供了真实语料参考。
- 本项目与 NGA 官方无关，NGA 是其权利人的商标；请遵守论坛规则使用。
- 以 [MIT License](LICENSE) 开源。
