// ==UserScript==
// @name         NGA 安价统计
// @name:en      NGA Anjia Stats
// @namespace    https://github.com/kvassjuice/nga-anjia-stats
// @version      1.2.3
// @description  统计 NGA 帖子内的安价：按楼层/时间/近 N 天小时筛选，生成可直接复制的编号列表，识别加权安价与结果，汇总参与者、项目/次数/权重，处理重复、无效与缺失信息，支持 Markdown / CSV / JSON 导出。
// @description:en  Read-only statistics for "anjia" posts in NGA threads: filter by floor, Beijing time, or recent N days/hours; build a time-ordered numbered list ready to copy; parse weighted entries and results; aggregate participants, items, counts and weights; handle duplicates, invalid and missing data; export Markdown / CSV / JSON.
// @author       kvassjuice
// @license      MIT
// @homepageURL  https://github.com/kvassjuice/nga-anjia-stats
// @supportURL   https://github.com/kvassjuice/nga-anjia-stats/issues
// @downloadURL  https://raw.githubusercontent.com/kvassjuice/nga-anjia-stats/main/dist/nga-anjia-stats.user.js
// @updateURL    https://raw.githubusercontent.com/kvassjuice/nga-anjia-stats/main/dist/nga-anjia-stats.meta.js
// @icon         https://raw.githubusercontent.com/kvassjuice/nga-anjia-stats/main/docs/assets/icon.svg
// @match        https://bbs.nga.cn/read.php*
// @match        https://ngabbs.com/read.php*
// @match        https://nga.178.com/read.php*
// @match        https://g.nga.cn/read.php*
// @match        https://nga.donews.com/read.php*
// @match        https://*.nga.cn/read.php*
// @match        https://*.ngabbs.com/read.php*
// @match        https://*.ngacn.cc/read.php*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @run-at       document-idle
// @noframes
// ==/UserScript==
