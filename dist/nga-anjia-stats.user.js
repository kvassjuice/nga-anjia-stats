// ==UserScript==
// @name         NGA 安价统计
// @name:en      NGA Anjia Stats
// @namespace    https://github.com/kvassjuice/nga-anjia-stats
// @version      1.0.0
// @description  统计 NGA 帖子内的“安价”回复：按楼层/时间筛选，汇总参与者、安价项目、次数与结果，处理重复、无效与缺失信息，支持 Markdown / CSV / JSON 导出。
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
(() => {
  // src/core/constants.js
  var VERSION = "1.0.0";
  var PRODUCT_NAME = "NGA 安价统计";
  var GENERATOR = `${PRODUCT_NAME} v${VERSION}`;
  var NGA_HOSTS = [
    "bbs.nga.cn",
    "ngabbs.com",
    "nga.178.com",
    "g.nga.cn",
    "nga.donews.com",
    "bbs.ngacn.cc",
    "nga.ngacn.cc",
    "ngacn.cc"
  ];
  var DEFAULT_BASE_URL = "https://bbs.nga.cn";
  var BEIJING_OFFSET_SECONDS = 8 * 3600;
  var DEFAULT_PAGE_SIZE = 20;
  var MAX_PAGES_LIMIT = 5e3;
  var MAX_CONTENT_CHARS = 2e4;
  var DEFAULT_CONFIG = Object.freeze({
    includeOp: true,
    hostUid: "",
    resultAuthors: "host",
    dedupe: true,
    matchMode: "standard",
    customPattern: "",
    maxPages: 800,
    requestDelayMs: 300,
    timeoutMs: 2e4,
    retries: 2
  });
  var RESULT_AUTHOR_MODES = Object.freeze(["host", "all", "none"]);
  var MATCH_MODES = Object.freeze(["standard", "strict", "custom"]);

  // src/core/errors.js
  var AnjiaError = class extends Error {
    constructor(code, message, details = {}) {
      super(message);
      this.name = "AnjiaError";
      this.code = code;
      this.details = details;
    }
  };
  var ERROR_TITLES = {
    INVALID_INPUT: "输入有误",
    INVALID_CONFIG: "配置有误",
    INVALID_THREAD: "无法识别帖子",
    NOT_FOUND: "帖子不存在",
    FORBIDDEN: "无法访问帖子",
    LOGIN_REQUIRED: "需要登录",
    RATE_LIMITED: "请求过于频繁",
    NETWORK: "网络请求失败",
    TIMEOUT: "请求超时",
    PARSE_ERROR: "响应解析失败",
    EMPTY_RESPONSE: "响应为空",
    OUT_OF_RANGE: "范围超出帖子",
    MAX_PAGES: "页数超过上限",
    ABORTED: "已取消",
    UNKNOWN: "发生未知错误"
  };
  function errorTitle(code) {
    return ERROR_TITLES[code] || ERROR_TITLES.UNKNOWN;
  }
  function toAnjiaError(error) {
    if (error instanceof AnjiaError) return error;
    if (error && error.name === "AbortError") {
      return new AnjiaError("ABORTED", "已取消本次统计。");
    }
    const message = error && error.message ? String(error.message) : String(error);
    return new AnjiaError("UNKNOWN", `发生未知错误：${message}`);
  }
  function describeError(error) {
    const err = toAnjiaError(error);
    if (err.code === "ABORTED") return err.message;
    return `${errorTitle(err.code)}：${err.message}`;
  }

  // src/core/time.js
  var LOCAL_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?)?$/i;
  function pad2(n) {
    return String(n).padStart(2, "0");
  }
  function daysInMonth(year, month) {
    return new Date(Date.UTC(year, month, 0)).getUTCDate();
  }
  function parseOffsetSeconds(raw) {
    if (!raw) return null;
    if (raw.toUpperCase() === "Z") return 0;
    const m = /^([+-])(\d{2}):?(\d{2})$/.exec(raw);
    if (!m) return null;
    const hours = Number(m[2]);
    const minutes = Number(m[3]);
    if (hours > 14 || minutes > 59) return null;
    return (m[1] === "-" ? -1 : 1) * (hours * 3600 + minutes * 60);
  }
  function parseTimeBound(value, bound = "start") {
    if (value === null || value === void 0) return null;
    if (typeof value === "number") {
      if (!Number.isFinite(value) || value < 0) {
        throw new AnjiaError("INVALID_INPUT", "时间戳必须是非负数字。");
      }
      return Math.floor(value);
    }
    let text = String(value).trim();
    if (!text) return null;
    text = text.replace(/：/g, ":").replace(/\u3000/g, " ").replace(/\s+/g, " ");
    if (!text) return null;
    const m = LOCAL_RE.exec(text);
    if (!m) {
      throw new AnjiaError(
        "INVALID_INPUT",
        `无法识别时间“${text}”。请使用 YYYY-MM-DD 或 YYYY-MM-DD HH:mm（北京时间），也可使用带时区的 ISO 8601。`
      );
    }
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const hasTime = m[4] !== void 0;
    const hour = hasTime ? Number(m[4]) : 0;
    const minute = hasTime ? Number(m[5]) : 0;
    const hasSeconds = m[6] !== void 0;
    const second = hasSeconds ? Number(m[6]) : 0;
    const offsetRaw = m[7];
    if (year < 2e3 || year > 2100) {
      throw new AnjiaError("INVALID_INPUT", `年份 ${year} 超出合理范围（2000–2100）。`);
    }
    if (month < 1 || month > 12) {
      throw new AnjiaError("INVALID_INPUT", `月份 ${month} 无效。`);
    }
    if (day < 1 || day > daysInMonth(year, month)) {
      throw new AnjiaError("INVALID_INPUT", `${year} 年 ${month} 月没有 ${day} 日。`);
    }
    if (hour > 23 || minute > 59 || second > 59) {
      throw new AnjiaError("INVALID_INPUT", `时间 ${pad2(hour)}:${pad2(minute)}:${pad2(second)} 无效。`);
    }
    let offset = BEIJING_OFFSET_SECONDS;
    if (offsetRaw) {
      if (!hasTime) {
        throw new AnjiaError("INVALID_INPUT", "带时区的时间必须包含时分。");
      }
      const parsed = parseOffsetSeconds(offsetRaw);
      if (parsed === null) {
        throw new AnjiaError("INVALID_INPUT", `时区偏移“${offsetRaw}”无效。`);
      }
      offset = parsed;
    }
    let seconds = Date.UTC(year, month - 1, day, hour, minute, second) / 1e3 - offset;
    if (bound === "end") {
      if (!hasTime) seconds += 86399;
      else if (!hasSeconds) seconds += 59;
    }
    return Math.floor(seconds);
  }
  function formatNgaTime(seconds, { withSeconds = false, fallback = "—" } = {}) {
    if (seconds === null || seconds === void 0 || !Number.isFinite(Number(seconds))) return fallback;
    const d = new Date((Number(seconds) + BEIJING_OFFSET_SECONDS) * 1e3);
    const date = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
    const time = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}${withSeconds ? `:${pad2(d.getUTCSeconds())}` : ""}`;
    return `${date} ${time}`;
  }
  function formatBeijingIso(date = /* @__PURE__ */ new Date()) {
    const ms = date instanceof Date ? date.getTime() : Number(date);
    const d = new Date(ms + BEIJING_OFFSET_SECONDS * 1e3);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}+08:00`;
  }

  // src/core/url.js
  var URL_CHARS = `[^\\s<>"'()（）【】\\[\\]，。；、！？]+`;
  var URL_IN_TEXT_RE = new RegExp(`(?:https?:\\/\\/|www\\.)${URL_CHARS}|(?:[a-z0-9-]+\\.)*(?:nga\\.cn|ngabbs\\.com|nga\\.178\\.com|ngacn\\.cc|nga\\.donews\\.com)\\/read\\.php\\?${URL_CHARS}`, "i");
  function isAllowedNgaHost(hostname) {
    const host = String(hostname || "").toLowerCase().replace(/^www\./, "");
    if (!host) return false;
    if (NGA_HOSTS.includes(host)) return true;
    return /(?:^|\.)nga\.cn$/.test(host) || /(?:^|\.)ngabbs\.com$/.test(host) || /(?:^|\.)ngacn\.cc$/.test(host) || /(?:^|\.)nga\.178\.com$/.test(host);
  }
  function badThread(message) {
    return new AnjiaError("INVALID_THREAD", message, { field: "thread" });
  }
  function parseThreadInput(rawInput) {
    if (rawInput === null || rawInput === void 0) {
      throw badThread("请输入帖子地址或帖子 ID。");
    }
    let text = String(rawInput).replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
    text = text.replace(/^[<《「『]+|[>》」』]+$/g, "").trim();
    if (!text) throw badThread("请输入帖子地址或帖子 ID。");
    const compact = text.normalize("NFKC");
    if (/^\d+$/.test(compact)) {
      const tid2 = Number(compact);
      if (!Number.isSafeInteger(tid2) || tid2 <= 0) {
        throw badThread("帖子 ID 必须是正整数。");
      }
      return { tid: tid2, host: null, page: null, pid: null, sourceUrl: null };
    }
    const bareTid = /^(?:\?|&)?tid\s*=\s*(\d+)\s*$/i.exec(compact);
    if (bareTid) {
      const tid2 = Number(bareTid[1]);
      if (!Number.isSafeInteger(tid2) || tid2 <= 0) throw badThread("帖子 ID 必须是正整数。");
      return { tid: tid2, host: null, page: null, pid: null, sourceUrl: null };
    }
    let candidate = null;
    if (/^\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?\//i.test(text)) {
      candidate = `https:${text}`;
    } else {
      const embedded = URL_IN_TEXT_RE.exec(text);
      if (embedded) {
        candidate = embedded[0].replace(/[，。；、！？!?,;.)]+$/g, "");
        if (!/^https?:\/\//i.test(candidate)) candidate = `https://${candidate}`;
      } else if (/^(?:(?:[a-z0-9-]+\.)*(?:nga\.cn|ngabbs\.com|178\.com|ngacn\.cc|donews\.com)|localhost)(?::\d+)?\//i.test(text)) {
        candidate = `https://${text}`;
      } else if (/^(?:\/|\.\/)?read\.php\?/i.test(text)) {
        candidate = `https://bbs.nga.cn/${text.replace(/^\.?\//, "")}`;
      }
    }
    if (!candidate) {
      throw badThread("无法识别帖子地址或 ID。请输入纯数字 TID，或 NGA 帖子的 read.php?tid=... 链接。");
    }
    let url;
    try {
      url = new URL(candidate);
    } catch {
      throw badThread("帖子地址格式不正确。");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      throw badThread("帖子地址必须使用 http 或 https。");
    }
    if (!isAllowedNgaHost(url.hostname)) {
      throw badThread(`不支持的站点“${url.hostname}”。请使用 NGA 帖子地址（如 bbs.nga.cn、ngabbs.com、nga.178.com）。`);
    }
    const params = /* @__PURE__ */ new Map();
    for (const [key, value] of url.searchParams.entries()) {
      params.set(key.toLowerCase(), value);
    }
    const tidRaw = params.get("tid");
    if (!tidRaw || !/^\d+$/.test(tidRaw)) {
      throw badThread("链接中缺少有效的 tid 参数。请使用帖子地址（read.php?tid=...）或直接输入帖子 ID。");
    }
    const tid = Number(tidRaw);
    if (!Number.isSafeInteger(tid) || tid <= 0) {
      throw badThread("帖子 ID 必须是正整数。");
    }
    const parsePositive = (value) => {
      if (value === void 0 || value === null || !/^\d+$/.test(value)) return null;
      const n = Number(value);
      return Number.isSafeInteger(n) && n > 0 ? n : null;
    };
    const pidFromHash = /pid=?(\d+)(?:anchor)?/i.exec(url.hash || "");
    return {
      tid,
      host: url.hostname.toLowerCase(),
      page: parsePositive(params.get("page")),
      pid: parsePositive(params.get("pid")) ?? parsePositive(pidFromHash ? pidFromHash[1] : null),
      sourceUrl: url.href
    };
  }
  function parseFloorValue(value, label, field) {
    if (value === null || value === void 0) return null;
    const text = String(value).normalize("NFKC").trim();
    if (!text) return null;
    if (!/^\d+$/.test(text)) {
      throw new AnjiaError("INVALID_INPUT", `${label}必须是非负整数。`, { field });
    }
    const num = Number(text);
    if (!Number.isSafeInteger(num) || num < 0) {
      throw new AnjiaError("INVALID_INPUT", `${label}超出可表示范围。`, { field });
    }
    return num;
  }
  function parseQueryInput({ thread, floorFrom, floorTo, timeFrom, timeTo } = {}) {
    const parsedThread = parseThreadInput(thread);
    const floorFromValue = parseFloorValue(floorFrom, "起始楼层", "floorFrom");
    const floorToValue = parseFloorValue(floorTo, "结束楼层", "floorTo");
    if (floorFromValue !== null && floorToValue !== null && floorFromValue > floorToValue) {
      throw new AnjiaError("INVALID_INPUT", `起始楼层（${floorFromValue}）不能大于结束楼层（${floorToValue}）。`, { field: "floorFrom" });
    }
    let timeFromValue;
    let timeToValue;
    try {
      timeFromValue = parseTimeBound(timeFrom, "start");
    } catch (error) {
      if (error instanceof AnjiaError) error.details = { ...error.details, field: "timeFrom" };
      throw error;
    }
    try {
      timeToValue = parseTimeBound(timeTo, "end");
    } catch (error) {
      if (error instanceof AnjiaError) error.details = { ...error.details, field: "timeTo" };
      throw error;
    }
    if (timeFromValue !== null && timeToValue !== null && timeFromValue > timeToValue) {
      throw new AnjiaError("INVALID_INPUT", "时间范围的开始不能晚于结束。", { field: "timeFrom" });
    }
    return {
      ...parsedThread,
      floorFrom: floorFromValue,
      floorTo: floorToValue,
      timeFrom: timeFromValue,
      timeTo: timeToValue
    };
  }
  function parseUidList(value, label = "UID") {
    if (value === null || value === void 0) return [];
    const parts = Array.isArray(value) ? value.map((v) => String(v)) : String(value).normalize("NFKC").split(/[\s,，;；、]+/).filter(Boolean);
    const result = [];
    for (const part of parts) {
      const text = String(part).trim();
      if (!text) continue;
      if (!/^\d+$/.test(text)) {
        throw new AnjiaError("INVALID_CONFIG", `${label}只能包含正整数，多个 UID 用逗号分隔。`, { field: "hostUid" });
      }
      const uid = Number(text);
      if (!Number.isSafeInteger(uid) || uid <= 0) {
        throw new AnjiaError("INVALID_CONFIG", `${label}必须是正整数。`, { field: "hostUid" });
      }
      if (!result.includes(uid)) result.push(uid);
    }
    return result;
  }
  function isFloorFilterActive(query) {
    return query.floorFrom !== null || query.floorTo !== null;
  }
  function isTimeFilterActive(query) {
    return query.timeFrom !== null || query.timeTo !== null;
  }
  function describeQueryScope(query) {
    let floorText = "全部楼层";
    if (query.floorFrom !== null && query.floorTo !== null) floorText = `第 ${query.floorFrom}–${query.floorTo} 楼`;
    else if (query.floorFrom !== null) floorText = `第 ${query.floorFrom} 楼起`;
    else if (query.floorTo !== null) floorText = `第 0–${query.floorTo} 楼`;
    let timeText = "不限时间";
    if (query.timeFrom !== null && query.timeTo !== null) {
      timeText = `${formatBound(query.timeFrom)} 至 ${formatBound(query.timeTo)}`;
    } else if (query.timeFrom !== null) {
      timeText = `${formatBound(query.timeFrom)} 起`;
    } else if (query.timeTo !== null) {
      timeText = `截至 ${formatBound(query.timeTo)}`;
    }
    return { floorText, timeText, timezone: "北京时间（UTC+8）" };
  }
  function formatBound(seconds) {
    const d = new Date((seconds + 8 * 3600) * 1e3);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
  }

  // src/core/text.js
  var NAMED_ENTITIES = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ensp: " ",
    emsp: " ",
    thinsp: " ",
    ldquo: "“",
    rdquo: "”",
    lsquo: "‘",
    rsquo: "’",
    hellip: "…",
    mdash: "—",
    ndash: "–",
    middot: "·",
    times: "×",
    divide: "÷",
    laquo: "«",
    raquo: "»",
    copy: "©",
    reg: "®",
    trade: "™",
    bull: "•",
    deg: "°",
    plusmn: "±",
    yen: "¥",
    euro: "€",
    pound: "£",
    cent: "¢",
    sect: "§",
    para: "¶",
    micro: "µ",
    sup2: "²",
    sup3: "³"
  };
  var HTML_TAGS = "br|p|div|span|b|i|u|del|s|em|strong|font|blockquote|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6]|hr|img|a|center|pre|code|sub|sup|small|big|strike";
  var HTML_BREAK_RE = new RegExp(`<(?:br\\s*/?|/p|/div|/tr|/li|/h[1-6]|hr\\s*/?)>`, "gi");
  var HTML_BLOCK_OPEN_RE = /<(?:p|div|tr|li|h[1-6])(?:\s[^>]*)?>/gi;
  var HTML_TAG_RE = new RegExp(`</?(?:${HTML_TAGS})(?:\\s[^>]*)?/?>`, "gi");
  var REPLY_HEADER_RE = /^[ \t]*\[b\]Reply to \[pid=[^\]]+\]Reply\[\/pid\]\s*Post by \[uid=[^\]]+\][^\n]*?\[\/uid\][^\n]*?\[\/b\][ \t]*/gim;
  var MEDIA_UBB_RE = /\[(img|attach|attachimg|flash|video|audio|music|sound|media)(?:=[^\]]*)?\][\s\S]*?\[\/\1\]/gi;
  var URL_WITH_ARG_RE = /\[url=[^\]]*\]([\s\S]*?)\[\/url\]/gi;
  var URL_PLAIN_RE = /\[url\]([\s\S]*?)\[\/url\]/gi;
  var UID_TAG_RE = /\[uid=[^\]]*\]([\s\S]*?)\[\/uid\]/gi;
  var COLLAPSE_OPEN_RE = /\[collapse(?:=[^\]]*)?\]/gi;
  var COLLAPSE_CLOSE_RE = /\[\/collapse\]/gi;
  var LIST_OPEN_CLOSE_RE = /\[\/?list\]/gi;
  var LIST_ITEM_RE = /\[\*\]/gi;
  var TABLE_BREAK_RE = /\[\/?(?:table|tr|h)\]|\[table(?:=[^\]]*)?\]/gi;
  var TABLE_CELL_OPEN_RE = /\[td(?:=[^\]]*)?\]/gi;
  var TABLE_CELL_CLOSE_RE = /\[\/td\]/gi;
  var SIMPLE_FORMAT_RE = /\[\/?(?:b|i|u|s|del|strike|sub|sup|center|left|right|indent|quote|code|preview|tid|pid|color|size|font|align|background|bgcolor|table|tr|td|th|h|list|\*)(?:=[^\]]*)?\]/gi;
  var EMOTICON_RE = /\[s:[^\]\s]{1,30}\]/gi;
  var LEADING_LIST_RE = /^\s*(?:[-*•·]\s+|\d{1,2}\s*[、.．)）]\s*)/;
  var SEPARATOR_ONLY_RE = /^[\s\-—=~*_·•.。、,，;；:：!！?？…]+$/;
  var SEPARATOR_WORD_RE = /^(?:[一二三四五六七八九十百]+|\d{1,3})[、.．)）]?$/;
  function decodeHtmlEntities(input) {
    return String(input ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (whole, body) => {
      if (body[0] === "#") {
        const isHex = body[1] === "x" || body[1] === "X";
        const code = Number.parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
        if (!Number.isFinite(code) || code <= 0 || code > 1114111 || code >= 55296 && code <= 57343) return whole;
        try {
          return String.fromCodePoint(code);
        } catch {
          return whole;
        }
      }
      const value = NAMED_ENTITIES[body.toLowerCase()];
      return value === void 0 ? whole : value;
    });
  }
  function removeNestedUbbBlocks(input, tagNames = ["quote", "code"]) {
    const text = String(input ?? "");
    if (!text) return "";
    const names = tagNames.join("|");
    const tokenRe = new RegExp(`\\[(\\/?)(${names})(?:=[^\\]]*)?\\]`, "gi");
    let depth = 0;
    let removeStart = -1;
    let lastIndex = 0;
    const out = [];
    let match;
    while (match = tokenRe.exec(text)) {
      const isClose = match[1] === "/";
      if (!isClose) {
        if (depth === 0) removeStart = match.index;
        depth += 1;
      } else if (depth > 0) {
        depth -= 1;
        if (depth === 0) {
          out.push(text.slice(lastIndex, removeStart));
          out.push("\n");
          lastIndex = tokenRe.lastIndex;
        }
      }
    }
    if (depth > 0) {
      out.push(text.slice(lastIndex, removeStart));
      out.push("\n");
    } else {
      out.push(text.slice(lastIndex));
    }
    return out.join("");
  }
  function cleanUbbToText(raw) {
    let text = String(raw ?? "");
    if (!text) return "";
    text = text.replace(/\r\n?/g, "\n");
    text = removeNestedUbbBlocks(text, ["quote", "code"]);
    text = text.replace(REPLY_HEADER_RE, "");
    let previous;
    do {
      previous = text;
      text = text.replace(MEDIA_UBB_RE, " ");
    } while (text !== previous);
    do {
      previous = text;
      text = text.replace(URL_WITH_ARG_RE, "$1").replace(URL_PLAIN_RE, "$1");
    } while (text !== previous);
    text = text.replace(UID_TAG_RE, "$1");
    text = text.replace(COLLAPSE_OPEN_RE, "\n").replace(COLLAPSE_CLOSE_RE, "\n");
    text = text.replace(LIST_OPEN_CLOSE_RE, "\n").replace(LIST_ITEM_RE, "\n- ");
    text = text.replace(TABLE_BREAK_RE, "\n").replace(TABLE_CELL_OPEN_RE, " ").replace(TABLE_CELL_CLOSE_RE, " ");
    text = text.replace(EMOTICON_RE, "");
    text = text.replace(HTML_BREAK_RE, "\n").replace(HTML_BLOCK_OPEN_RE, "\n").replace(HTML_TAG_RE, "");
    text = decodeHtmlEntities(text);
    text = text.replace(SIMPLE_FORMAT_RE, "");
    text = text.replace(/\[(?!\/?dice\])[a-z][a-z0-9]{0,15}(?:=[^\]]{0,80})?\]/g, "");
    text = normalizePlainText(text, { keepParagraphs: true });
    return text;
  }
  function normalizePlainText(input, { keepParagraphs = true } = {}) {
    let text = String(input ?? "").replace(/\r\n?/g, "\n");
    text = text.replace(/[\u200B-\u200D\u2060\uFEFF]/g, "");
    text = text.replace(/\u00a0|\u3000/g, " ");
    text = text.replace(/[ \t]+\n/g, "\n").replace(/\n[ \t]+/g, "\n").replace(/^[ \t]+/g, "");
    text = text.replace(/[ \t]{2,}/g, " ");
    text = text.replace(/\n{3,}/g, "\n\n");
    text = text.trim();
    if (!keepParagraphs) return text.replace(/\s+/g, " ").trim();
    return text;
  }
  function normalizeContentKey(input) {
    let text = String(input ?? "");
    text = text.replace(/\[dice\][\s\S]*?\[\/dice\]/gi, "");
    try {
      text = text.normalize("NFKC");
    } catch {
    }
    text = text.toLowerCase();
    text = text.replace(/\s+/g, "");
    text = text.replace(/^[：:]+/, "");
    text = text.replace(/[。．.!！?？~～…]+$/g, "");
    return text;
  }
  function stripLeadingListMarker(line) {
    return String(line ?? "").replace(LEADING_LIST_RE, "");
  }
  function stripLeadingAnjiaPrefix(line) {
    return String(line ?? "").replace(/^\s*(?:第[一二三四五六七八九十百零〇两\d]+个?\s*)?(?:安价)\s*[：:]\s*/u, "");
  }
  function isSeparatorOnlyLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return true;
    return SEPARATOR_ONLY_RE.test(trimmed) || SEPARATOR_WORD_RE.test(trimmed);
  }
  function extractOptionTitle(content) {
    const lines = String(content ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return "";
    for (let i = 0; i < Math.min(lines.length, 4); i += 1) {
      const m = /^(?:名|名称|名字)\s*[：:]\s*(.+)$/u.exec(stripLeadingListMarker(lines[i]));
      if (m && m[1].trim()) return m[1].trim();
    }
    let chosen = "";
    for (const line of lines) {
      if (isSeparatorOnlyLine(line)) continue;
      chosen = stripLeadingAnjiaPrefix(stripLeadingListMarker(line)).trim();
      if (chosen) break;
    }
    if (!chosen) chosen = stripLeadingListMarker(lines[0]).trim() || lines[0];
    return chosen.replace(/\s+/g, " ").trim();
  }
  function makeLabel(content, maxLength = 64) {
    const title = extractOptionTitle(content);
    return title ? truncateText(title, maxLength) : "（无内容）";
  }
  function makeProjectKey(content) {
    const titleKey = normalizeContentKey(extractOptionTitle(content));
    return titleKey || normalizeContentKey(content);
  }
  function truncateText(text, maxLength = 64) {
    const s = String(text ?? "");
    const chars = Array.from(s);
    if (chars.length <= maxLength) return s;
    return `${chars.slice(0, Math.max(1, maxLength - 1)).join("")}…`;
  }

  // src/core/triggers.js
  var QUALIFIER_TOKEN = "第[一二三四五六七八九十百零〇两\\d]+(?:个|次|轮|条|项)?|自己的?|我的?|再|补充|追加|更正|修改|替换|长期|角色|人物|武学|强化(?:兑换)?|兑换|血统|技能|武器|装备|道具|魔法|器官|物品|设计|候选";
  var QUALIFIER_TOKEN_RE = new RegExp(`^(?:${QUALIFIER_TOKEN})\\s*`, "u");
  var LIST_MARKER_START_RE = /^[-*•·]\s+/;
  var COLON_TRIGGER_RE = /安价[ \t]*[：:]/gu;
  var CATEGORY_WORDS = [
    "武器",
    "装备",
    "道具",
    "人物",
    "角色",
    "强化",
    "兑换",
    "魔法",
    "器官",
    "技能",
    "血统",
    "物品",
    "选项",
    "设计",
    "职业",
    "天赋",
    "队友",
    "同伴",
    "能力",
    "背景"
  ];
  var CATEGORY_ALT = CATEGORY_WORDS.join("|");
  var CATEGORY_LINE_RE = new RegExp(`^([ \\t]*(?:[-*•·]\\s+)?)安价((?:${CATEGORY_ALT})(?:[和与及、/]?(?:${CATEGORY_ALT}))*)([\\s\\S]*)$`, "u");
  var CALL_WORD_RE = /(?:统计|汇总|整理|抽取|开奖|结果|暂停|截止|说明|规则|开启|开始|收集|候选|奖池|角色池|统计楼|汇总楼|整理楼)/u;
  var PLACEHOLDER_WORDS = /^(?:待补充?|待定|占楼|占位|mark|mk|cy|插眼|施工中?|tbd|todo|无|略|空|删除|删|水|看看|只是看看|路过|测试|test|啊+|嗯+|哦+)$/i;
  var PUNCT_ONLY_RE = /^[\s。．.!！?？~～…\-—_,，、:：;；"'“”‘’()（）\[\]【】{}<>《》|/\\]+$/u;
  function unwrapCustomPattern(patternInput) {
    const raw = String(patternInput ?? "").trim();
    if (!raw) {
      throw new AnjiaError("INVALID_CONFIG", "自定义匹配模式下必须填写正则表达式。", { field: "customPattern" });
    }
    const literal = /^\/([\s\S]+)\/([a-z]*)$/i.exec(raw);
    let source = raw;
    let flags = "";
    if (literal) {
      source = literal[1];
      flags = literal[2].toLowerCase();
    }
    flags = Array.from(new Set(flags.replace(/[gy]/g, "").split(""))).filter((f) => "imsu".includes(f)).join("");
    return { source, flags: `${flags}gm`, display: raw };
  }
  function compileCustomPattern(patternInput) {
    if (patternInput instanceof RegExp) {
      const flags2 = Array.from(new Set(patternInput.flags.replace(/[gy]/g, "").split(""))).filter((f) => "imsu".includes(f)).join("");
      return { regex: new RegExp(patternInput.source, `${flags2}gm`), display: patternInput.toString() };
    }
    const { source, flags, display } = unwrapCustomPattern(patternInput);
    try {
      return { regex: new RegExp(source, flags), display };
    } catch (error) {
      throw new AnjiaError("INVALID_CONFIG", `自定义正则无法编译：${error.message}`, { field: "customPattern" });
    }
  }
  function isAllowedQualifierPrefix(prefixRaw) {
    let p = prefixRaw.trim();
    if (!p) return true;
    p = p.replace(LIST_MARKER_START_RE, "").trim();
    if (!p) return true;
    let previous;
    do {
      previous = p;
      p = p.replace(/^(?:\d{1,2}|[一二三四五六七八九十]{1,3})\s*[、.．)）]\s*/u, "").trim();
      p = p.replace(/^[（(]\s*(?:\d{1,2}|[一二三四五六七八九十]{1,3})\s*[)）]\s*/u, "").trim();
    } while (p !== previous);
    if (!p) return true;
    let guard = 0;
    while (p && guard < 6) {
      const m = QUALIFIER_TOKEN_RE.exec(p);
      if (!m) return false;
      p = p.slice(m[0].length).trim();
      guard += 1;
    }
    return p === "";
  }
  function parseCategoryTrigger(line) {
    const m = CATEGORY_LINE_RE.exec(line);
    if (!m) return null;
    const prefix = m[1];
    const core = `安价${m[2]}`;
    const tail = m[3];
    const colonMatch = /^[ \t]*[：:]\s*/.exec(tail);
    if (colonMatch) {
      if (CALL_WORD_RE.test(core)) return null;
      const contentCol = prefix.length + core.length + colonMatch[0].length;
      return { startCol: prefix.length, contentCol, kind: "category", inline: line.slice(contentCol) };
    }
    if (tail === "") {
      if (CALL_WORD_RE.test(core)) return null;
      return { startCol: prefix.length, contentCol: line.length, kind: "category", inline: "" };
    }
    const spaceMatch = /^[ \t]+(\S[\s\S]*)$/u.exec(tail);
    if (spaceMatch) {
      if (CALL_WORD_RE.test(core)) return null;
      const content = spaceMatch[1];
      const contentCol = line.length - content.length;
      return { startCol: prefix.length, contentCol, kind: "category", inline: content };
    }
    if (/^[\u4e00-\u9fa5A-Za-z0-9]{1,6}$/u.test(tail)) {
      if (CALL_WORD_RE.test(core + tail)) return null;
      return { startCol: prefix.length, contentCol: line.length, kind: "category", inline: "", modifier: tail };
    }
    return null;
  }
  function detectLineTriggers(line, allowCategory) {
    const triggers = [];
    COLON_TRIGGER_RE.lastIndex = 0;
    let m;
    while (m = COLON_TRIGGER_RE.exec(line)) {
      if (isAllowedQualifierPrefix(line.slice(0, m.index))) {
        triggers.push({
          startCol: m.index,
          contentCol: m.index + m[0].length,
          kind: "colon",
          inline: line.slice(m.index + m[0].length)
        });
      }
    }
    if (allowCategory) {
      const category = parseCategoryTrigger(line);
      if (category) triggers.push(category);
    }
    triggers.sort((a, b) => a.startCol - b.startCol || a.contentCol - b.contentCol);
    return triggers;
  }
  function cleanBlockContent(raw) {
    let text = normalizePlainText(raw, { keepParagraphs: true });
    text = text.replace(/^[ \t]*[：:]+[ \t]*/u, "");
    if (text.length > MAX_CONTENT_CHARS) text = text.slice(0, MAX_CONTENT_CHARS).trimEnd();
    return text.trim();
  }
  function classifyContent(content) {
    const cleaned = String(content ?? "").trim();
    if (!cleaned) return { valid: false, reason: "内容为空" };
    if (PUNCT_ONLY_RE.test(cleaned)) return { valid: false, reason: "仅包含标点或符号" };
    const compact = cleaned.replace(/\s+/g, "");
    if (PLACEHOLDER_WORDS.test(compact)) return { valid: false, reason: "占位或无效内容" };
    return { valid: true, reason: null, content: cleaned };
  }
  function buildItem(content, meta, mode) {
    const label = makeLabel(content);
    return {
      ...meta,
      content,
      label,
      key: makeProjectKey(content),
      labelKey: normalizeContentKey(label),
      mode
    };
  }
  function extractAnjiaFromText(text, options = {}) {
    const matchMode = options.matchMode || "standard";
    if (!MATCH_MODES.includes(matchMode)) {
      throw new AnjiaError("INVALID_CONFIG", `未知的匹配模式“${matchMode}”。`, { field: "matchMode" });
    }
    const source = String(text ?? "");
    const items = [];
    const invalid = [];
    if (matchMode === "custom") {
      const { regex, display } = compileCustomPattern(options.customPattern);
      let match;
      let guard = 0;
      while ((match = regex.exec(source)) !== null) {
        guard += 1;
        if (guard > 2e3) break;
        if (match[0] === "") {
          regex.lastIndex += 1;
          continue;
        }
        const rawContent = match.length > 1 && match[1] !== void 0 ? match[1] : match[0];
        const content = cleanBlockContent(rawContent);
        const meta = { trigger: "custom", line: null, rawLength: match[0].length };
        const verdict = classifyContent(content);
        if (verdict.valid) {
          items.push(buildItem(verdict.content, meta, matchMode));
        } else {
          invalid.push({ ...meta, content, reason: verdict.reason });
        }
      }
      return { items, invalid, matchedCount: items.length + invalid.length, pattern: display };
    }
    const lines = source.split("\n");
    const triggers = [];
    for (let i = 0; i < lines.length; i += 1) {
      const lineTriggers = detectLineTriggers(lines[i], matchMode === "standard");
      for (const trigger of lineTriggers) triggers.push({ ...trigger, line: i });
    }
    for (let t = 0; t < triggers.length; t += 1) {
      const trigger = triggers[t];
      const next = triggers[t + 1] || null;
      const currentLine = lines[trigger.line];
      let inline = trigger.inline;
      let followingEnd = next ? next.line - 1 : lines.length - 1;
      if (next && next.line === trigger.line) {
        inline = currentLine.slice(trigger.contentCol, next.startCol);
        followingEnd = trigger.line;
      }
      const following = [];
      for (let j = trigger.line + 1; j <= followingEnd; j += 1) following.push(lines[j]);
      const rawBlock = [inline, ...following].join("\n").replace(/^\n+/, "");
      const content = cleanBlockContent(rawBlock);
      const meta = { trigger: trigger.kind, line: trigger.line, rawLength: rawBlock.length };
      const verdict = classifyContent(content);
      if (verdict.valid) {
        items.push(buildItem(verdict.content, meta, matchMode));
      } else {
        invalid.push({ ...meta, content, reason: verdict.reason });
      }
    }
    return { items, invalid, matchedCount: items.length + invalid.length };
  }

  // src/core/results.js
  var MARKER_PREFIX = "^\\s*(?:(?:[-*•·]\\s+)|(?:\\d{1,2}\\s*[、.．)）]\\s*))?(?:【|\\[)?";
  var MARKER_SUFFIX = "(?:】|\\])?";
  var AFTER_LIST_STOP_RE = /^(?:[-*•·]\s+|(?:抽中|抽到了?|最终抽中|安价结果|结果|开奖|恭喜|备注|说明|以上|本轮|感谢|稍后|公布|roll|ps[.：:]?|注[：:]|={3,}|-{3,}))/iu;
  var RESULT_COLON_RE = new RegExp(
    `${MARKER_PREFIX}(?:(?:本次|最终|最终安价|安价|抽取|抽奖|开奖|骰点|骰子)\\s*)?(?:结果|开奖)(?:结果)?${MARKER_SUFFIX}\\s*[：:]\\s*(.*)$`,
    "u"
  );
  var RESULT_PREFIXED_COLON_RE = new RegExp(
    `${MARKER_PREFIX}(?:本次|最终|最终安价|安价|抽取|抽奖|开奖|骰点|骰子)\\s*(?:结算|结果)(?:结果)?${MARKER_SUFFIX}\\s*[：:]\\s*(.*)$`,
    "u"
  );
  var RESULT_PREFIXED_IS_RE = new RegExp(
    `${MARKER_PREFIX}(?:本次|最终|最终安价|安价|抽取|抽奖|开奖|骰点|骰子)\\s*(?:结果|结算|开奖)(?:结果)?${MARKER_SUFFIX}\\s*(?:为|是)\\s*[：:]?\\s*(.+)$`,
    "u"
  );
  var SELECTION_COLON_RE = new RegExp(
    `${MARKER_PREFIX}(?:最终)?(?:抽中了?|抽到了?|骰中了?|骰出了?|骰到了?|roll到了?|roll中了?|选中了?|投中了?|中选了?|中奖了?)${MARKER_SUFFIX}\\s*(?:为|是)?\\s*[：:]\\s*(.*)$`,
    "iu"
  );
  var NUMBERED_ITEM_RE = /^\s*(\d{1,2})\s*[、.．)）]\s*(.+)$/u;
  var BULLET_ITEM_RE = /^\s*[-*•·]\s+(.+)$/u;
  var DICE_RE = /\[dice\][\s\S]*?\[\/dice\]/iu;
  var SETTLEMENT_KEYWORD_RE = /(?:骰下|骰点|开奖|抽取|抽奖|候选池|候选名单|结算结果|安价结果|开始抽取|结果公布)/u;
  function cleanupWinnerText(value) {
    let text = String(value ?? "").trim();
    text = text.replace(/^\s*(?:[-*•·]\s+|\d{1,2}\s*[、.．)）]\s*)/u, "");
    text = text.replace(/^(?:第[一二三四五六七八九十百零〇两\d]+个?\s*)?安价\s*[：:]\s*/u, "");
    text = text.replace(/^[：:]\s*/, "");
    text = text.replace(/[。．.]+$/u, "");
    return text.trim();
  }
  function extractMarkerWinnersDetailed(rawText) {
    const text = normalizePlainText(rawText, { keepParagraphs: true });
    const lines = text.split("\n");
    const winners = [];
    const seen = /* @__PURE__ */ new Set();
    let hasSelection = false;
    let hasSummary = false;
    const addWinner = (raw) => {
      const cleaned = cleanupWinnerText(raw);
      if (!cleaned) return;
      const rawShort = truncateText(cleaned.replace(/\s+/g, " "), 240);
      const key = normalizeContentKey(rawShort);
      if (!key || seen.has(key)) return;
      seen.add(key);
      winners.push({ raw: rawShort, key });
    };
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const selectionMatch = SELECTION_COLON_RE.exec(line);
      let match = selectionMatch || RESULT_COLON_RE.exec(line) || RESULT_PREFIXED_COLON_RE.exec(line) || RESULT_PREFIXED_IS_RE.exec(line);
      if (!match) continue;
      if (selectionMatch) hasSelection = true;
      else hasSummary = true;
      const rest = (match[1] || "").trim();
      if (rest) {
        for (const piece of rest.split(/[；;]/u)) addWinner(piece);
        continue;
      }
      let j = i + 1;
      let collected = 0;
      while (j < lines.length && collected < 12) {
        const candidateLine = lines[j];
        if (!candidateLine.trim()) {
          if (collected === 0) {
            j += 1;
            continue;
          }
          break;
        }
        const numberedItem = NUMBERED_ITEM_RE.exec(candidateLine);
        const bulletItem = numberedItem ? null : BULLET_ITEM_RE.exec(candidateLine);
        if (!numberedItem && !bulletItem) break;
        addWinner(numberedItem ? numberedItem[2] : bulletItem[1]);
        collected += 1;
        j += 1;
      }
    }
    const markerType = hasSelection ? "selection" : hasSummary ? "summary" : null;
    return { winners, markerType };
  }
  function cleanCandidateText(value) {
    let text = String(value ?? "").replace(/\s+/g, " ").trim();
    text = text.replace(/^\s*(?:[-*•·]\s+)?(?:第[一二三四五六七八九十百零〇两\d]+个?\s*)?安价\s*[：:]\s*/u, "");
    text = text.replace(/^[：:]\s*/u, "");
    return truncateText(text, 260);
  }
  function parseNumberedCandidates(rawLines, fromIndex = 0) {
    const lines = Array.isArray(rawLines) ? rawLines : String(rawLines ?? "").split("\n");
    let current = null;
    let blankSinceCurrent = false;
    const rawItems = [];
    const pushCurrent = () => {
      if (!current) return;
      const text = cleanCandidateText(current.parts.filter(Boolean).join(" "));
      if (text) rawItems.push({ index: current.index, label: text });
      current = null;
      blankSinceCurrent = false;
    };
    for (let i = Math.max(0, fromIndex); i < lines.length; i += 1) {
      const line = lines[i];
      const numbered = NUMBERED_ITEM_RE.exec(line);
      if (numbered) {
        const index = Number(numbered[1]);
        const content = numbered[2].trim();
        if (!current) {
          if (index !== 1) continue;
        } else if (index !== current.index + 1) {
          pushCurrent();
          break;
        }
        if (current) pushCurrent();
        current = { index, parts: [content] };
        blankSinceCurrent = false;
        continue;
      }
      if (!current) continue;
      if (!line.trim()) {
        blankSinceCurrent = true;
        continue;
      }
      if (blankSinceCurrent) break;
      if (AFTER_LIST_STOP_RE.test(line.trim())) {
        pushCurrent();
        break;
      }
      current.parts.push(line.trim());
    }
    pushCurrent();
    if (rawItems.length < 2 || rawItems.length > 60) return [];
    for (let i = 0; i < rawItems.length; i += 1) {
      if (rawItems[i].index !== i + 1) return [];
    }
    return rawItems;
  }
  function normalizeEventWinners(winners) {
    const seen = /* @__PURE__ */ new Set();
    const result = [];
    for (const w of winners || []) {
      const key = w.key || normalizeContentKey(w.raw);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      result.push({ raw: w.raw, key, matches: [] });
    }
    return result;
  }
  function extractResultEvents(text, { floor = null } = {}) {
    const source = normalizePlainText(text, { keepParagraphs: true }).replace(DICE_RE, (m) => m.trim());
    const lines = source.split("\n");
    const markerInfo = extractMarkerWinnersDetailed(source);
    const winners = markerInfo.winners;
    const hasDice = DICE_RE.test(source);
    const firstSettlementLine = lines.findIndex((line) => SETTLEMENT_KEYWORD_RE.test(line));
    const hasAnjia = /安价/u.test(source);
    const hasPoolContext = hasDice || firstSettlementLine >= 0;
    const firstDiceLine = lines.findIndex((line) => DICE_RE.test(line));
    const anchors = [firstSettlementLine, firstDiceLine].filter((n) => n >= 0);
    const candidatesStart = anchors.length ? Math.min(...anchors) : 0;
    const candidates = hasPoolContext ? parseNumberedCandidates(lines, candidatesStart) : [];
    const events = [];
    const hints = [];
    if (candidates.length >= 2 && (hasAnjia || hasDice && firstSettlementLine >= 0)) {
      events.push({
        kind: "dice",
        floor,
        status: winners.length ? "resolved" : "unresolved",
        markerType: winners.length ? markerInfo.markerType : null,
        winners: normalizeEventWinners(winners),
        candidates,
        linkedFromFloor: null
      });
    } else if (winners.length) {
      events.push({
        kind: "result",
        floor,
        status: "resolved",
        markerType: markerInfo.markerType,
        winners: normalizeEventWinners(winners),
        candidates: [],
        linkedFromFloor: null
      });
    } else if (hasPoolContext && hasAnjia) {
      hints.push({
        floor,
        reason: hasDice ? "检测到骰点标记，但正文未列出编号候选或明确中选者，无法判断结果。" : "检测到结算/抽取相关表述，但正文未给出编号候选或明确中选者。"
      });
    }
    return { events, hints };
  }
  function textsMatch(aText, bText) {
    const a = normalizeContentKey(aText);
    const b = normalizeContentKey(bText);
    if (!a || !b) return false;
    if (a === b) return true;
    const shorter = a.length <= b.length ? a : b;
    const longer = shorter === a ? b : a;
    if (shorter.length < 2) return false;
    if (longer.startsWith(shorter)) {
      const next = longer[shorter.length];
      if (shorter.length >= 3) return true;
      if (/[(（\[【:：,，。.\-—·\s]/u.test(next)) return true;
      return false;
    }
    if (shorter.length >= 4 && longer.includes(shorter)) return true;
    return false;
  }

  // src/core/config.js
  function toBoolean(value, fallback, field, label) {
    if (value === void 0 || value === null || value === "") return fallback;
    if (typeof value === "boolean") return value;
    if (typeof value === "string") {
      const normalized = value.trim().toLowerCase();
      if (["true", "1", "yes", "on"].includes(normalized)) return true;
      if (["false", "0", "no", "off"].includes(normalized)) return false;
    }
    if (typeof value === "number" && (value === 0 || value === 1)) return Boolean(value);
    throw new AnjiaError("INVALID_CONFIG", `${label}必须是布尔值。`, { field });
  }
  function toInteger(value, fallback, { min, max, field, label }) {
    if (value === void 0 || value === null || value === "") return fallback;
    const text = String(value).normalize("NFKC").trim();
    if (!/^\d+$/.test(text)) {
      throw new AnjiaError("INVALID_CONFIG", `${label}必须是整数。`, { field });
    }
    const n = Number(text);
    if (!Number.isSafeInteger(n) || n < min || n > max) {
      throw new AnjiaError("INVALID_CONFIG", `${label}必须在 ${min}–${max} 之间。`, { field });
    }
    return n;
  }
  function normalizeRunConfig(raw = {}) {
    const includeOp = toBoolean(raw.includeOp, DEFAULT_CONFIG.includeOp, "includeOp", "包含主楼");
    const dedupe = toBoolean(raw.dedupe, DEFAULT_CONFIG.dedupe, "dedupe", "去重");
    const matchMode = raw.matchMode === void 0 || raw.matchMode === null || raw.matchMode === "" ? DEFAULT_CONFIG.matchMode : String(raw.matchMode);
    if (!MATCH_MODES.includes(matchMode)) {
      throw new AnjiaError("INVALID_CONFIG", `匹配模式只能是 ${MATCH_MODES.join(" / ")}。`, { field: "matchMode" });
    }
    const resultAuthors = raw.resultAuthors === void 0 || raw.resultAuthors === null || raw.resultAuthors === "" ? DEFAULT_CONFIG.resultAuthors : String(raw.resultAuthors);
    if (!RESULT_AUTHOR_MODES.includes(resultAuthors)) {
      throw new AnjiaError("INVALID_CONFIG", "结果识别范围只能是 host（仅楼主）/ all（所有回复）/ none（关闭）。", { field: "resultAuthors" });
    }
    const hostUids = raw.hostUids !== void 0 ? parseUidList(raw.hostUids, "楼主 UID") : parseUidList(raw.hostUid, "楼主 UID");
    const customPattern = raw.customPattern === void 0 || raw.customPattern === null ? "" : String(raw.customPattern).trim();
    if (matchMode === "custom") compileCustomPattern(customPattern);
    return {
      includeOp,
      hostUids,
      resultAuthors,
      dedupe,
      matchMode,
      customPattern,
      maxPages: toInteger(raw.maxPages, DEFAULT_CONFIG.maxPages, {
        min: 1,
        max: MAX_PAGES_LIMIT,
        field: "maxPages",
        label: "最大页数"
      }),
      requestDelayMs: toInteger(raw.requestDelayMs, DEFAULT_CONFIG.requestDelayMs, {
        min: 150,
        max: 5e3,
        field: "requestDelayMs",
        label: "请求间隔（毫秒）"
      }),
      timeoutMs: toInteger(raw.timeoutMs, DEFAULT_CONFIG.timeoutMs, {
        min: 1e3,
        max: 12e4,
        field: "timeoutMs",
        label: "请求超时（毫秒）"
      }),
      retries: toInteger(raw.retries, DEFAULT_CONFIG.retries, {
        min: 0,
        max: 5,
        field: "retries",
        label: "重试次数"
      })
    };
  }
  var FORM_DEFAULTS = Object.freeze({
    thread: "",
    floorFrom: "",
    floorTo: "",
    timeFrom: "",
    timeTo: "",
    includeOp: DEFAULT_CONFIG.includeOp,
    hostUid: "",
    resultAuthors: DEFAULT_CONFIG.resultAuthors,
    dedupe: DEFAULT_CONFIG.dedupe,
    matchMode: DEFAULT_CONFIG.matchMode,
    customPattern: "",
    maxPages: DEFAULT_CONFIG.maxPages,
    requestDelayMs: DEFAULT_CONFIG.requestDelayMs
  });

  // src/core/thread.js
  function toFiniteNumber(value) {
    if (value === null || value === void 0 || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  function toIntegerOrNull(value) {
    const n = toFiniteNumber(value);
    if (n === null || !Number.isInteger(n)) return null;
    return n;
  }
  function extractNgaError(json) {
    const message = json && json.data && Array.isArray(json.data.__MESSAGE) ? json.data.__MESSAGE : null;
    const err = json && Array.isArray(json.error) ? json.error : null;
    let code = message ? Number(message[0]) : null;
    let text = message && message[1] ? String(message[1]) : "";
    if (!text && err && err.length) {
      const raw = String(err[0] ?? "");
      const m = /^(\d+)\s*[:：]\s*(.*)$/u.exec(raw);
      if (m) {
        if (code === null) code = Number(m[1]);
        text = m[2];
      } else {
        text = raw;
      }
    }
    const status = message && message.length > 3 ? Number(message[message.length - 1]) : null;
    return { code: Number.isFinite(code) ? code : null, text, status: Number.isFinite(status) ? status : null };
  }
  function mapNgaError({ code, text, status }) {
    const plain = normalizePlainText(String(text || "").replace(/<[^>]+>/g, " "), { keepParagraphs: false });
    if (code === 15 || /游客不能直接访问|访客不能直接访问/u.test(plain)) {
      return new AnjiaError(
        "FORBIDDEN",
        "NGA 拒绝了本次读取（错误码 15：游客不能直接访问）。请确认当前浏览器已登录 NGA 并能正常打开该帖子，刷新页面后重试。",
        { ngaCode: 15 }
      );
    }
    if (code === 2048 || /找不到主题/u.test(plain)) {
      return new AnjiaError("NOT_FOUND", "帖子不存在或已被删除（错误码 2048）。请检查帖子 ID 是否正确。", { ngaCode: 2048 });
    }
    if (status === 403 || code === 403) {
      return new AnjiaError("FORBIDDEN", `没有权限读取该帖子${plain ? `：${plain}` : "（HTTP 403）"}。可能需要登录或更高权限。`, { ngaCode: code });
    }
    if (code !== null || status) {
      return new AnjiaError(
        "FORBIDDEN",
        `NGA 返回错误${code !== null ? `（错误码 ${code}）` : ""}：${plain || "未知错误"}`,
        { ngaCode: code }
      );
    }
    return new AnjiaError("FORBIDDEN", `NGA 拒绝了本次读取：${plain || "未知错误"}`, {});
  }
  function parseThreadResponse(rawText) {
    let text = String(rawText ?? "").replace(/^\uFEFF/, "").trim();
    if (!text) throw new AnjiaError("EMPTY_RESPONSE", "NGA 接口返回了空内容，请稍后重试。");
    const jsonp = /^(?:window\.[A-Za-z0-9_$]+|var\s+[A-Za-z0-9_$]+)\s*=\s*/.exec(text);
    if (jsonp) text = text.slice(jsonp[0].length);
    text = text.replace(/;+\s*$/u, "");
    let json;
    try {
      json = JSON.parse(text);
    } catch (error) {
      throw new AnjiaError(
        "PARSE_ERROR",
        "NGA 接口返回的内容不是合法 JSON（可能被截断或触发风控）。已自动重试仍失败，请稍后再试或缩小楼层范围。",
        { cause: error.message }
      );
    }
    if (!json || typeof json !== "object") {
      throw new AnjiaError("PARSE_ERROR", "NGA 接口返回结构异常。");
    }
    if (json.error || json.data && json.data.__MESSAGE) {
      throw mapNgaError(extractNgaError(json));
    }
    if (!json.data || typeof json.data !== "object") {
      throw new AnjiaError("PARSE_ERROR", "NGA 接口响应缺少 data 字段。");
    }
    return json.data;
  }
  function isPlaceholderName(name) {
    if (!name) return true;
    const s = String(name).trim();
    return !s || /^UID:\d+$/i.test(s);
  }
  function resolveAuthor(uidRaw, users, thread, hostUids = []) {
    const uid = toIntegerOrNull(uidRaw);
    const user = uid === null ? null : users?.[String(uid)] || users?.[uid] || null;
    const isHost = uid !== null && hostUids.includes(uid);
    let rawName = "";
    if (user) {
      const nickname = typeof user.nickname === "string" ? user.nickname.trim() : "";
      const username = typeof user.username === "string" ? user.username.trim() : "";
      rawName = !isPlaceholderName(nickname) ? nickname : !isPlaceholderName(username) ? username : "";
    }
    let name = "";
    if (uid !== null && uid === thread.authorId && thread.authorName) {
      name = rawName || thread.authorName;
    } else if (rawName) {
      name = rawName;
    } else if (uid === null || uid === 0) {
      name = "未知用户";
    } else if (uid < 0) {
      name = `匿名用户${uid}`;
    } else {
      name = `UID:${uid}`;
    }
    const nameUnresolved = /^UID:\d+$/i.test(name);
    const authorMissing = uid === null || uid === 0;
    return {
      uid,
      name,
      isHost,
      authorMissing,
      nameUnresolved,
      participantKey: uid !== null && uid !== 0 ? `uid:${uid}` : `name:${name}`
    };
  }
  function normalizeThreadPage(data, { tid, page, baseUrl = "https://bbs.nga.cn" } = {}) {
    const t = data.__T;
    const rows = data.__R;
    if (!t || typeof t !== "object" || !Array.isArray(rows)) {
      throw new AnjiaError("PARSE_ERROR", "NGA 接口响应缺少主题或楼层数据。");
    }
    const responseTid = toIntegerOrNull(t.tid);
    if (responseTid === null || responseTid <= 0) {
      throw new AnjiaError("PARSE_ERROR", "NGA 接口响应缺少有效的主题 ID。");
    }
    if (tid !== void 0 && responseTid !== Number(tid)) {
      throw new AnjiaError("PARSE_ERROR", `接口返回的帖子 ID（${responseTid}）与请求的帖子 ID（${tid}）不一致。`);
    }
    const pageSizeRaw = toIntegerOrNull(data.__R__ROWS_PAGE);
    const pageSize = pageSizeRaw && pageSizeRaw > 0 && pageSizeRaw <= 100 ? pageSizeRaw : DEFAULT_PAGE_SIZE;
    const replies = toIntegerOrNull(t.replies);
    const rowsMeta = toIntegerOrNull(data.__ROWS);
    const observedMaxFloor = rows.reduce((max, row) => {
      const lou = toIntegerOrNull(row?.lou);
      return lou !== null && lou > max ? lou : max;
    }, -1);
    let totalRows = 0;
    if (rowsMeta && rowsMeta > 0) totalRows = rowsMeta;
    if (replies !== null && replies >= 0) totalRows = Math.max(totalRows, replies + 1);
    if (!totalRows) totalRows = Math.max(rows.length, observedMaxFloor + 1);
    const maxFloor = Math.max(totalRows - 1, observedMaxFloor, 0);
    totalRows = Math.max(totalRows, maxFloor + 1);
    const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
    const authorId = toIntegerOrNull(t.authorid);
    const rawAuthor = typeof t.author === "string" ? t.author.trim() : "";
    const authorName = rawAuthor && !isPlaceholderName(rawAuthor) ? decodeHtmlEntities(rawAuthor) : "";
    const rawTitle = typeof t.subject === "string" ? t.subject : "";
    const title = normalizePlainText(decodeHtmlEntities(rawTitle), { keepParagraphs: false }) || `帖子 ${tid}`;
    return {
      requestedPage: Number(page),
      apiPage: toIntegerOrNull(data.__PAGE) ?? Number(page),
      baseUrl: String(baseUrl || "https://bbs.nga.cn").replace(/\/+$/u, ""),
      thread: {
        tid: responseTid ?? Number(tid),
        title,
        authorId,
        authorName,
        fid: toIntegerOrNull(t.fid ?? data.__F?.fid),
        replyCount: replies,
        totalRows,
        pageSize,
        totalPages,
        maxFloor,
        locked: Boolean(t.locked),
        url: `${String(baseUrl || "https://bbs.nga.cn").replace(/\/+$/u, "")}/read.php?tid=${responseTid ?? Number(tid)}`
      },
      rows,
      users: data.__U && typeof data.__U === "object" ? data.__U : {},
      generator: GENERATOR
    };
  }

  // src/core/analyze.js
  function throwIfAborted(signal) {
    if (signal && signal.aborted) {
      throw new AnjiaError("ABORTED", "已取消本次统计。");
    }
  }
  function safeNotify(onProgress, payload) {
    if (typeof onProgress !== "function") return;
    try {
      onProgress(payload);
    } catch {
    }
  }
  function range(start, end) {
    const out = [];
    for (let i = start; i <= end; i += 1) out.push(i);
    return out;
  }
  function formatPercent(count, total) {
    if (!total) return "0.0%";
    return `${(count / total * 100).toFixed(1)}%`;
  }
  function compressNumberRanges(numbers) {
    const sorted = Array.from(new Set(numbers.filter((n) => Number.isInteger(n)))).sort((a, b) => a - b);
    const ranges = [];
    let start = null;
    let prev = null;
    const flush = () => {
      if (start === null) return;
      if (start === prev) ranges.push(String(start));
      else ranges.push(`${start}–${prev}`);
      start = null;
      prev = null;
    };
    for (const n of sorted) {
      if (start === null) {
        start = n;
        prev = n;
      } else if (n === prev + 1) {
        prev = n;
      } else {
        flush();
        start = n;
        prev = n;
      }
    }
    flush();
    return ranges;
  }
  function extractPostTimestamp(raw) {
    const ts = Number(raw?.postdatetimestamp);
    if (Number.isFinite(ts) && ts > 0) return Math.floor(ts);
    if (typeof raw?.postdate === "string" && raw.postdate.trim()) {
      try {
        return parseTimeBound(raw.postdate, "start");
      } catch {
        return null;
      }
    }
    return null;
  }
  function pageMinTimestamp(page) {
    let min = null;
    for (const row of page.rows || []) {
      const ts = extractPostTimestamp(row);
      if (ts !== null && (min === null || ts < min)) min = ts;
    }
    return min;
  }
  function compareNullableNumber(a, b, nullLast = true) {
    if (a === b) return 0;
    if (a === null || a === void 0) return nullLast ? 1 : -1;
    if (b === null || b === void 0) return nullLast ? -1 : 1;
    return a - b;
  }
  function normalizeRecord(raw, pageNo, rowIndex) {
    const pidRaw = toIntegerOrNull(raw?.pid);
    const pid = pidRaw !== null && pidRaw > 0 ? pidRaw : null;
    const louRaw = toIntegerOrNull(raw?.lou);
    const lou = louRaw !== null && louRaw >= 0 ? louRaw : null;
    const postTs = extractPostTimestamp(raw);
    const rawPostdate = typeof raw?.postdate === "string" ? raw.postdate.trim() : "";
    const timeText = postTs !== null ? formatNgaTime(postTs) : rawPostdate || "时间缺失";
    return {
      pid,
      lou,
      page: pageNo,
      rowIndex,
      postTs,
      timeText,
      rawContent: typeof raw?.content === "string" ? raw.content : "",
      rawAuthorId: raw?.authorid,
      authorId: toIntegerOrNull(raw?.authorid)
    };
  }
  async function analyzeThread({
    client,
    query,
    config: rawConfig = {},
    onProgress,
    signal,
    now = /* @__PURE__ */ new Date()
  } = {}) {
    if (!client || typeof client.getPage !== "function") {
      throw new AnjiaError("INVALID_CONFIG", "缺少页面数据源（client.getPage）。");
    }
    if (!query || !Number.isSafeInteger(Number(query.tid)) || Number(query.tid) <= 0) {
      throw new AnjiaError("INVALID_INPUT", "缺少有效的帖子 ID。");
    }
    const tid = Number(query.tid);
    const floorFrom = query.floorFrom ?? null;
    const floorTo = query.floorTo ?? null;
    const timeFrom = query.timeFrom ?? null;
    const timeTo = query.timeTo ?? null;
    const normalizedQuery = { ...query, tid, floorFrom, floorTo, timeFrom, timeTo };
    if (floorFrom !== null && floorTo !== null && floorFrom > floorTo) {
      throw new AnjiaError("INVALID_INPUT", "起始楼层不能大于结束楼层。", { field: "floorFrom" });
    }
    if (timeFrom !== null && timeTo !== null && timeFrom > timeTo) {
      throw new AnjiaError("INVALID_INPUT", "时间范围的开始不能晚于结束。", { field: "timeFrom" });
    }
    const config = normalizeRunConfig(rawConfig);
    const startedAt = now instanceof Date ? now : new Date(now);
    const reportTime = Number.isNaN(startedAt.getTime()) ? /* @__PURE__ */ new Date() : startedAt;
    const baseUrl = String(client.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/u, "");
    const floorActive = isFloorFilterActive(normalizedQuery);
    const timeActive = isTimeFilterActive(normalizedQuery);
    const floorFilterFloor = floorActive ? floorFrom ?? 0 : 0;
    safeNotify(onProgress, { phase: "meta", current: 0, total: 0, message: "正在读取帖子信息…" });
    throwIfAborted(signal);
    const firstPage = await client.getPage(tid, 1, { signal });
    if (!firstPage || !firstPage.thread || !Array.isArray(firstPage.rows)) {
      throw new AnjiaError("PARSE_ERROR", "页面数据格式不正确（缺少 thread 或 rows）。");
    }
    const threadMeta = firstPage.thread;
    const pageSize = Number.isInteger(threadMeta.pageSize) && threadMeta.pageSize > 0 ? threadMeta.pageSize : 20;
    const totalPages = Math.max(1, Number(threadMeta.totalPages) || 1);
    const maxFloor = Math.max(0, Number.isInteger(threadMeta.maxFloor) ? threadMeta.maxFloor : Math.max(0, (threadMeta.totalRows || 1) - 1));
    const hostUids = config.hostUids.length > 0 ? config.hostUids : Number.isInteger(threadMeta.authorId) && threadMeta.authorId > 0 ? [threadMeta.authorId] : [];
    let pagesToScan = [];
    let effectiveFloorTo = floorTo === null ? maxFloor : Math.min(floorTo, maxFloor);
    let outOfRange = null;
    let floorClamped = null;
    if (floorActive && floorFrom !== null && floorFrom > maxFloor) {
      outOfRange = {
        floorFrom,
        floorTo,
        maxFloor,
        maxFloorCount: maxFloor + 1,
        message: `起始楼层 ${floorFrom} 超出帖子范围（本帖楼层为 0–${maxFloor}，共 ${maxFloor + 1} 层）。`
      };
    } else {
      if (floorActive) {
        if (floorTo !== null && floorTo > maxFloor) {
          floorClamped = { requestedTo: floorTo, appliedTo: maxFloor };
        }
        const startPage = Math.floor(floorFilterFloor / pageSize) + 1;
        const endPage = Math.floor(effectiveFloorTo / pageSize) + 1;
        pagesToScan = range(Math.max(1, startPage), Math.min(totalPages, endPage));
      } else {
        pagesToScan = range(1, totalPages);
      }
    }
    if (pagesToScan.length > config.maxPages) {
      throw new AnjiaError(
        "MAX_PAGES",
        `本次范围需要读取 ${pagesToScan.length} 页，超过最大页数上限 ${config.maxPages}。请缩小楼层/时间范围，或在高级设置中提高“最大页数”。`,
        { pages: pagesToScan.length, maxPages: config.maxPages }
      );
    }
    let pagesFetched = 1;
    const usedPages = [];
    let stoppedByTime = false;
    const earlyStopOnTime = timeTo !== null && !floorActive;
    const acceptPageForTime = (page) => {
      if (!earlyStopOnTime) return true;
      const minTs = pageMinTimestamp(page);
      return !(minTs !== null && minTs > timeTo);
    };
    if (!outOfRange && pagesToScan.length > 0) {
      const includesPage1 = pagesToScan.includes(1);
      if (includesPage1) {
        if (acceptPageForTime(firstPage)) usedPages.push({ ...firstPage, requestedPage: 1 });
        else stoppedByTime = true;
      }
      const queue = pagesToScan.filter((p) => p !== 1);
      const batchSize = 2;
      for (let i = 0; i < queue.length && !stoppedByTime; i += batchSize) {
        throwIfAborted(signal);
        const batch = queue.slice(i, i + batchSize);
        const shownEnd = batch[batch.length - 1];
        safeNotify(onProgress, {
          phase: "fetch",
          current: usedPages.length,
          total: pagesToScan.length,
          message: `正在获取第 ${batch[0]}${batch.length > 1 ? `–${shownEnd}` : ""} 页（已扫描 ${usedPages.length}/${pagesToScan.length} 页）…`
        });
        const child = new AbortController();
        const onAbort = () => child.abort();
        if (signal) signal.addEventListener("abort", onAbort, { once: true });
        let fetched;
        try {
          fetched = await Promise.all(batch.map((p) => Promise.resolve().then(() => client.getPage(tid, p, { signal: child.signal }))));
        } catch (error) {
          child.abort();
          if (signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
          throw error;
        } finally {
          if (signal) signal.removeEventListener("abort", onAbort);
        }
        pagesFetched += fetched.length;
        for (let k = 0; k < fetched.length; k += 1) {
          const page = fetched[k];
          if (!page || !page.thread || !Array.isArray(page.rows)) {
            throw new AnjiaError("PARSE_ERROR", `第 ${batch[k]} 页数据格式不正确。`, { page: batch[k] });
          }
          if (page.thread.tid !== void 0 && Number(page.thread.tid) !== tid) {
            throw new AnjiaError("PARSE_ERROR", `第 ${batch[k]} 页返回了其他帖子的数据。`, { page: batch[k] });
          }
          if (!acceptPageForTime(page)) {
            stoppedByTime = true;
            break;
          }
          usedPages.push({ ...page, requestedPage: batch[k] });
        }
        safeNotify(onProgress, {
          phase: "fetch",
          current: usedPages.length,
          total: pagesToScan.length,
          message: stoppedByTime ? `已获取 ${pagesFetched} 页，达到时间上限，提前停止。` : `已获取第 ${batch[0]}${batch.length > 1 ? `–${shownEnd}` : ""} 页（已扫描 ${usedPages.length}/${pagesToScan.length} 页）。`
        });
      }
      if (!usedPages.length && !stoppedByTime) {
      }
    }
    throwIfAborted(signal);
    const seenPid = /* @__PURE__ */ new Map();
    const seenLou = /* @__PURE__ */ new Map();
    const observedFloors = /* @__PURE__ */ new Set();
    const uniqueRecords = [];
    const duplicateRecords = [];
    let order = 0;
    for (const page of usedPages) {
      const pageNo = page.requestedPage;
      const rows = page.rows || [];
      for (let idx = 0; idx < rows.length; idx += 1) {
        const raw = rows[idx];
        const record = normalizeRecord(raw, pageNo, idx);
        if (record.lou !== null) observedFloors.add(record.lou);
        const transportKey = record.pid !== null ? `pid:${record.pid}` : record.lou !== null ? `lou:${record.lou}` : `slot:${pageNo}:${idx}`;
        if (seenPid.has(transportKey)) {
          const first = seenPid.get(transportKey);
          duplicateRecords.push({
            floor: record.lou,
            pid: record.pid,
            page: pageNo,
            duplicateOfFloor: first.lou,
            duplicateOfPage: first.page,
            reason: record.pid !== null ? "相同回复 ID（pid）在多页重复出现，已保留首次读取的记录" : "同一楼层记录重复出现，已保留首次读取的记录"
          });
          continue;
        }
        if (record.lou !== null && seenLou.has(record.lou)) {
          const first = seenLou.get(record.lou);
          duplicateRecords.push({
            floor: record.lou,
            pid: record.pid,
            page: pageNo,
            duplicateOfFloor: first.lou,
            duplicateOfPage: first.page,
            reason: "同一楼层号对应多条不同记录（可能为吞楼/线程变动），已保留首次读取的记录"
          });
          continue;
        }
        seenPid.set(transportKey, record);
        if (record.lou !== null) seenLou.set(record.lou, record);
        record.order = order;
        order += 1;
        uniqueRecords.push(record);
      }
    }
    const missingFloors = [];
    for (const page of usedPages) {
      const pageNo = page.requestedPage;
      const start = (pageNo - 1) * pageSize;
      const end = Math.min(start + pageSize - 1, maxFloor);
      for (let f = start; f <= end; f += 1) {
        if (floorActive && (f < floorFilterFloor || f > effectiveFloorTo)) continue;
        if (!observedFloors.has(f)) missingFloors.push(f);
      }
    }
    missingFloors.sort((a, b) => a - b);
    const skipped = { byFloor: 0, byTime: 0, opExcluded: 0, missingTime: 0, missingFloor: 0 };
    const inScope = [];
    const missingTimeCandidates = [];
    const missingFloorCandidates = [];
    for (const record of uniqueRecords) {
      if (floorActive) {
        if (record.lou === null) {
          missingFloorCandidates.push(record);
          continue;
        }
        if (record.lou < floorFilterFloor || record.lou > effectiveFloorTo) {
          skipped.byFloor += 1;
          continue;
        }
      }
      if (!config.includeOp && record.lou === 0) {
        skipped.opExcluded += 1;
        continue;
      }
      if (timeActive) {
        if (record.postTs === null) {
          missingTimeCandidates.push(record);
          continue;
        }
        if (timeFrom !== null && record.postTs < timeFrom || timeTo !== null && record.postTs > timeTo) {
          skipped.byTime += 1;
          continue;
        }
      }
      inScope.push(record);
    }
    const anomalies = {
      duplicateRecords,
      missingFloors,
      missingFloorRanges: compressNumberRanges(missingFloors),
      duplicateSubmissions: [],
      invalidSubmissions: [],
      missingTime: [],
      missingFloor: [],
      missingAuthor: [],
      resultHints: [],
      outOfRange,
      floorClamped,
      notes: []
    };
    const triggerOptions = { matchMode: config.matchMode, customPattern: config.customPattern };
    for (const record of missingFloorCandidates) {
      const cleaned = cleanUbbToText(record.rawContent);
      if (!cleaned) continue;
      const extracted = extractAnjiaFromText(cleaned, triggerOptions);
      if (!extracted.items.length && !extracted.invalid.length) continue;
      const author = resolveAuthor(record.rawAuthorId, void 0, threadMeta, hostUids);
      anomalies.missingFloor.push({
        floor: null,
        pid: record.pid,
        page: record.page,
        participantName: author.name,
        uid: author.uid,
        preview: extracted.items[0]?.label || extracted.invalid[0]?.content || "",
        skipped: true,
        reason: "楼层号缺失，无法判断是否落在所选楼层范围，已跳过"
      });
      skipped.missingFloor += 1;
    }
    for (const record of missingTimeCandidates) {
      const cleaned = cleanUbbToText(record.rawContent);
      if (!cleaned) continue;
      const extracted = extractAnjiaFromText(cleaned, triggerOptions);
      if (!extracted.items.length && !extracted.invalid.length) continue;
      const author = resolveAuthor(record.rawAuthorId, void 0, threadMeta, hostUids);
      anomalies.missingTime.push({
        floor: record.lou,
        pid: record.pid,
        page: record.page,
        participantName: author.name,
        uid: author.uid,
        preview: extracted.items[0]?.label || extracted.invalid[0]?.content || "",
        skipped: true,
        reason: "发帖时间缺失，无法判断是否落在所选时间范围，已跳过"
      });
      skipped.missingTime += 1;
    }
    const validSubmissions = [];
    const firstByDedupeKey = /* @__PURE__ */ new Map();
    const resultEvents = [];
    let processed = 0;
    function enrichEvent(event, record, author) {
      return {
        kind: event.kind,
        floor: record.lou,
        pid: record.pid,
        page: record.page,
        postTs: record.postTs,
        timeText: record.timeText,
        authorId: author.uid,
        authorName: author.name,
        isHost: author.isHost,
        status: event.status,
        markerType: event.markerType ?? null,
        winners: event.winners,
        candidates: event.candidates,
        linkedFromFloor: event.linkedFromFloor
      };
    }
    function addResultEvent(event) {
      if (event.kind === "result" && event.markerType === "selection" && event.candidates.length === 0 && event.winners.length > 0) {
        let latestOpen = null;
        for (let i = resultEvents.length - 1; i >= 0; i -= 1) {
          const candidate = resultEvents[i];
          if (candidate.status === "unresolved" && candidate.candidates.length > 0) {
            latestOpen = candidate;
            break;
          }
        }
        const remaining = [];
        for (const winner of event.winners) {
          if (latestOpen && latestOpen.candidates.some((c) => textsMatch(winner.raw, c.label))) {
            if (!latestOpen.winners.some((w) => w.key === winner.key)) latestOpen.winners.push(winner);
            latestOpen.status = "resolved";
            if (latestOpen.linkedFromFloor === null) latestOpen.linkedFromFloor = event.floor;
          } else {
            remaining.push(winner);
          }
        }
        if (remaining.length) {
          resultEvents.push({ ...event, winners: remaining });
        }
      } else {
        resultEvents.push(event);
      }
    }
    function recordMissingMeta(record, author, preview) {
      if (record.lou === null) {
        anomalies.missingFloor.push({
          floor: null,
          pid: record.pid,
          page: record.page,
          participantName: author.name,
          uid: author.uid,
          preview,
          skipped: false,
          reason: "楼层号缺失，未应用楼层筛选，已保留在统计中"
        });
      }
      if (record.postTs === null && !timeActive) {
        anomalies.missingTime.push({
          floor: record.lou,
          pid: record.pid,
          page: record.page,
          participantName: author.name,
          uid: author.uid,
          preview,
          skipped: false,
          reason: "发帖时间缺失，未应用时间筛选，已保留在统计中"
        });
      }
      if (author.authorMissing) {
        anomalies.missingAuthor.push({
          floor: record.lou,
          pid: record.pid,
          page: record.page,
          participantName: author.name,
          preview,
          reason: "发帖人 UID 缺失，已归入“未知用户”"
        });
      }
    }
    const usersByPage = new Map(usedPages.map((p) => [p.requestedPage, p.users || {}]));
    for (const record of inScope) {
      processed += 1;
      if (processed % 100 === 0) throwIfAborted(signal);
      const author = resolveAuthor(record.rawAuthorId, usersByPage.get(record.page), {
        authorId: threadMeta.authorId,
        authorName: threadMeta.authorName
      }, hostUids);
      const cleaned = cleanUbbToText(record.rawContent);
      let settlementPost = false;
      const isResultAuthor = config.resultAuthors === "all" || config.resultAuthors === "host" && author.uid !== null && hostUids.includes(author.uid);
      if (isResultAuthor && cleaned) {
        const parsedResults = extractResultEvents(cleaned, { floor: record.lou });
        if (parsedResults.events.length || parsedResults.hints.length) settlementPost = true;
        for (const hint of parsedResults.hints) {
          anomalies.resultHints.push({
            floor: record.lou,
            pid: record.pid,
            page: record.page,
            postTs: record.postTs,
            timeText: record.timeText,
            authorName: author.name,
            reason: hint.reason
          });
        }
        for (const event of parsedResults.events) {
          addResultEvent(enrichEvent(event, record, author));
        }
      }
      if (settlementPost || !cleaned) continue;
      let extracted;
      try {
        extracted = extractAnjiaFromText(cleaned, triggerOptions);
      } catch (error) {
        throw toAnjiaError(error);
      }
      if (!extracted.items.length && !extracted.invalid.length) continue;
      const preview = extracted.items[0]?.label || extracted.invalid[0]?.content || "";
      recordMissingMeta(record, author, preview);
      for (const invalid of extracted.invalid) {
        anomalies.invalidSubmissions.push({
          floor: record.lou,
          pid: record.pid,
          page: record.page,
          postTs: record.postTs,
          timeText: record.timeText,
          participantKey: author.participantKey,
          participantName: author.name,
          uid: author.uid,
          isHost: author.isHost,
          content: truncateText(invalid.content.replace(/\s+/g, " "), 160) || "（空）",
          reason: invalid.reason
        });
      }
      for (const item of extracted.items) {
        const base = {
          floor: record.lou,
          pid: record.pid,
          page: record.page,
          postTs: record.postTs,
          timeText: record.timeText,
          timeMissing: record.postTs === null,
          participantKey: author.participantKey,
          participantName: author.name,
          uid: author.uid,
          isHost: author.isHost,
          nameUnresolved: author.nameUnresolved,
          content: item.content,
          label: item.label,
          itemKey: item.key,
          order: record.order * 1e3 + validSubmissions.length
        };
        const dedupeKey = `${author.participantKey}\0${item.key}`;
        const first = firstByDedupeKey.get(dedupeKey);
        if (first) {
          anomalies.duplicateSubmissions.push({
            floor: record.lou,
            pid: record.pid,
            page: record.page,
            postTs: record.postTs,
            timeText: record.timeText,
            participantKey: author.participantKey,
            participantName: author.name,
            uid: author.uid,
            content: item.content,
            label: item.label,
            itemKey: item.key,
            duplicateOfFloor: first.floor,
            duplicateOfPid: first.pid,
            duplicateOfContent: first.content,
            dropped: config.dedupe
          });
          if (config.dedupe) continue;
          validSubmissions.push({ ...base, isDuplicate: true, duplicateOfFloor: first.floor });
        } else {
          firstByDedupeKey.set(dedupeKey, base);
          validSubmissions.push({ ...base, isDuplicate: false, duplicateOfFloor: null });
        }
      }
    }
    throwIfAborted(signal);
    safeNotify(onProgress, { phase: "analyze", current: pagesToScan.length, total: pagesToScan.length, message: "正在汇总参与者、项目与结果…" });
    const itemMap = /* @__PURE__ */ new Map();
    for (const entry of validSubmissions) {
      let item = itemMap.get(entry.itemKey);
      if (!item) {
        item = {
          key: entry.itemKey,
          label: entry.label,
          content: entry.content,
          count: 0,
          firstFloor: entry.floor,
          firstPostTs: entry.postTs,
          submissions: [],
          won: false,
          winnerFloors: []
        };
        itemMap.set(entry.itemKey, item);
      }
      item.count += 1;
      item.submissions.push({
        floor: entry.floor,
        pid: entry.pid,
        page: entry.page,
        postTs: entry.postTs,
        timeText: entry.timeText,
        participantKey: entry.participantKey,
        participantName: entry.participantName,
        uid: entry.uid,
        isHost: entry.isHost
      });
      if (compareNullableNumber(entry.floor, item.firstFloor, false) < 0 || item.firstFloor === null) {
        item.firstFloor = entry.floor;
        item.firstPostTs = entry.postTs;
      }
    }
    const items = Array.from(itemMap.values());
    items.sort((a, b) => b.count - a.count || compareNullableNumber(a.firstFloor, b.firstFloor) || a.label.localeCompare(b.label, "zh-Hans-CN"));
    items.forEach((item, idx) => {
      item.index = idx + 1;
    });
    const itemByKey = new Map(items.map((item) => [item.key, item]));
    for (const event of resultEvents) {
      for (const winner of event.winners) {
        const matches = items.filter((item) => textsMatch(winner.raw, item.content) || textsMatch(winner.raw, item.label));
        winner.matches = matches.map((item) => ({
          itemIndex: item.index,
          itemLabel: item.label,
          itemContent: item.content,
          count: item.count,
          submissions: item.submissions.map((s) => ({
            floor: s.floor,
            participantName: s.participantName,
            uid: s.uid
          }))
        }));
        winner.matched = matches.length > 0;
        if (matches.length) {
          for (const item of matches) {
            item.won = true;
            if (event.floor !== null && !item.winnerFloors.includes(event.floor)) item.winnerFloors.push(event.floor);
          }
        }
      }
    }
    resultEvents.sort((a, b) => compareNullableNumber(a.floor, b.floor) || a.page - b.page);
    const participantMap = /* @__PURE__ */ new Map();
    for (const entry of validSubmissions) {
      let p = participantMap.get(entry.participantKey);
      if (!p) {
        p = {
          key: entry.participantKey,
          uid: entry.uid,
          name: entry.participantName,
          isHost: entry.isHost,
          nameUnresolved: entry.nameUnresolved,
          count: 0,
          floors: [],
          firstFloor: entry.floor,
          lastFloor: entry.floor,
          firstTs: entry.postTs,
          lastTs: entry.postTs,
          items: [],
          duplicateCount: 0,
          duplicateDroppedCount: 0,
          invalidCount: 0
        };
        participantMap.set(entry.participantKey, p);
      }
      if (!entry.nameUnresolved && p.nameUnresolved) {
        p.name = entry.participantName;
        p.nameUnresolved = false;
      }
      p.count += 1;
      if (entry.floor !== null) p.floors.push(entry.floor);
      if (entry.postTs !== null) {
        if (p.firstTs === null || entry.postTs < p.firstTs) p.firstTs = entry.postTs;
        if (p.lastTs === null || entry.postTs > p.lastTs) p.lastTs = entry.postTs;
      }
      if (entry.floor !== null) {
        if (p.firstFloor === null || entry.floor < p.firstFloor) p.firstFloor = entry.floor;
        if (p.lastFloor === null || entry.floor > p.lastFloor) p.lastFloor = entry.floor;
      }
      const item = itemByKey.get(entry.itemKey);
      p.items.push({
        itemIndex: item ? item.index : null,
        itemKey: entry.itemKey,
        label: entry.label,
        content: entry.content,
        floor: entry.floor,
        pid: entry.pid,
        page: entry.page,
        postTs: entry.postTs,
        timeText: entry.timeText,
        won: Boolean(item && item.won)
      });
    }
    for (const dup of anomalies.duplicateSubmissions) {
      const p = participantMap.get(dup.participantKey);
      if (p) {
        p.duplicateCount += 1;
        if (dup.dropped) p.duplicateDroppedCount += 1;
      }
    }
    for (const inv of anomalies.invalidSubmissions) {
      const p = participantMap.get(inv.participantKey);
      if (p) p.invalidCount += 1;
    }
    const participants = Array.from(participantMap.values());
    participants.sort((a, b) => b.count - a.count || compareNullableNumber(a.firstFloor, b.firstFloor) || a.name.localeCompare(b.name, "zh-Hans-CN"));
    participants.forEach((p, idx) => {
      p.rank = idx + 1;
      p.share = validSubmissions.length ? p.count / validSubmissions.length : 0;
      p.shareText = formatPercent(p.count, validSubmissions.length);
      p.items.sort((a, b) => compareNullableNumber(a.floor, b.floor));
    });
    const submissions = validSubmissions.slice().sort((a, b) => compareNullableNumber(a.floor, b.floor) || a.page - b.page || a.order - b.order).map((entry) => {
      const item = itemByKey.get(entry.itemKey);
      return {
        floor: entry.floor,
        pid: entry.pid,
        page: entry.page,
        postTs: entry.postTs,
        timeText: entry.timeText,
        timeMissing: entry.timeMissing,
        participantKey: entry.participantKey,
        participantName: entry.participantName,
        uid: entry.uid,
        isHost: entry.isHost,
        content: entry.content,
        label: entry.label,
        itemIndex: item ? item.index : null,
        won: Boolean(item && item.won),
        isDuplicate: entry.isDuplicate,
        duplicateOfFloor: entry.duplicateOfFloor
      };
    });
    const unresolvedParticipantCount = participants.filter((p) => p.nameUnresolved).length;
    if (unresolvedParticipantCount > 0) {
      anomalies.notes.push(`接口未返回 ${unresolvedParticipantCount} 位参与者的用户名（访客模式或对方隐私设置），这些参与者以 UID 显示；登录 NGA 后重新统计通常可显示用户名。`);
    }
    if (!hostUids.length && config.resultAuthors === "host") {
      anomalies.notes.push("未能识别楼主 UID，本次没有识别结果楼。请在高级设置中填写楼主 UID，或将“结果识别范围”改为“所有回复”。");
    }
    if (stoppedByTime) {
      anomalies.notes.push(`触发时间上限提前停止：只扫描了前 ${usedPages.length} 页，后续页面未读取。`);
    } else if (!outOfRange && pagesToScan.length > 0 && usedPages.length === 0) {
      anomalies.notes.push("按时间范围过滤后没有需要扫描的页面。");
    }
    if (floorClamped) {
      anomalies.notes.push(`结束楼层 ${floorClamped.requestedTo} 超出帖子范围，已自动截断为 ${floorClamped.appliedTo}。`);
    }
    if (config.dedupe && anomalies.duplicateSubmissions.length) {
    }
    if (outOfRange) {
      anomalies.notes.push(outOfRange.message);
    }
    let actualFrom = null;
    let actualTo = null;
    for (const record of inScope) {
      if (record.postTs === null) continue;
      if (actualFrom === null || record.postTs < actualFrom) actualFrom = record.postTs;
      if (actualTo === null || record.postTs > actualTo) actualTo = record.postTs;
    }
    const resolvedResultCount = resultEvents.filter((e) => e.status === "resolved").length;
    const unresolvedResultCount = resultEvents.filter((e) => e.status === "unresolved").length;
    const allWinners = resultEvents.flatMap((e) => e.winners || []);
    const matchedWinnerCount = allWinners.filter((w) => w.matched).length;
    const stats = {
      pagesFetched,
      pagesScanned: usedPages.length,
      totalPages,
      totalFloors: maxFloor + 1,
      fetchedReplies: uniqueRecords.length,
      scannedReplies: inScope.length,
      validSubmissions: validSubmissions.length,
      participantCount: participants.length,
      itemCount: items.length,
      duplicateSubmissionCount: anomalies.duplicateSubmissions.length,
      duplicatesDropped: anomalies.duplicateSubmissions.filter((d) => d.dropped).length,
      invalidSubmissionCount: anomalies.invalidSubmissions.length,
      missingFloorCount: missingFloors.length,
      resultEventCount: resultEvents.length,
      resolvedResultCount,
      unresolvedResultCount,
      winnerCount: allWinners.length,
      matchedWinnerCount,
      skipped
    };
    const scope = describeQueryScope(normalizedQuery);
    const report = {
      meta: {
        generator: GENERATOR,
        version: VERSION,
        generatedAt: formatBeijingIso(reportTime),
        query: {
          tid,
          sourceUrl: normalizedQuery.sourceUrl || null,
          floorFrom,
          floorTo,
          timeFrom,
          timeTo,
          scope
        },
        thread: {
          tid,
          title: threadMeta.title,
          authorId: threadMeta.authorId,
          authorName: threadMeta.authorName || (threadMeta.authorId ? `UID:${threadMeta.authorId}` : "未知"),
          fid: threadMeta.fid ?? null,
          locked: Boolean(threadMeta.locked),
          totalRows: maxFloor + 1,
          maxFloor,
          pageSize,
          totalPages,
          url: `${baseUrl}/read.php?tid=${tid}`
        },
        config: {
          includeOp: config.includeOp,
          hostUid: config.hostUids.length ? config.hostUids.join(",") : "",
          hostUidsResolved: hostUids,
          resultAuthors: config.resultAuthors,
          dedupe: config.dedupe,
          matchMode: config.matchMode,
          customPattern: config.matchMode === "custom" ? config.customPattern : "",
          maxPages: config.maxPages,
          requestDelayMs: config.requestDelayMs
        },
        scan: {
          pagesFetched,
          pagesScanned: usedPages.length,
          pagesUsed: usedPages.map((p) => p.requestedPage),
          stoppedByTime,
          totalPages,
          maxPages: config.maxPages
        },
        timeRangeActual: {
          from: actualFrom,
          to: actualTo,
          fromText: formatNgaTime(actualFrom),
          toText: formatNgaTime(actualTo)
        }
      },
      stats,
      participants,
      items,
      results: resultEvents.map((event, idx) => ({
        id: `result-${idx + 1}`,
        ...event
      })),
      submissions,
      anomalies
    };
    safeNotify(onProgress, {
      phase: "done",
      current: pagesToScan.length,
      total: pagesToScan.length,
      message: `统计完成：有效安价 ${stats.validSubmissions} 条，参与者 ${stats.participantCount} 人。`
    });
    return report;
  }

  // src/core/report.js
  function escapeHtml(text) {
    return String(text ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function mdInline(text) {
    return escapeHtml(String(text ?? "").replace(/\s+/g, " ").trim()).replace(/\|/g, "\\|").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
  }
  function mdCell(text) {
    return escapeHtml(String(text ?? "").replace(/\r\n?/g, "\n").trim()).replace(/\|/g, "\\|").replace(/\n/g, "<br>");
  }
  function participantLabel(p) {
    const name = escapeHtml(p.name);
    if (p.uid !== null && p.uid !== void 0 && p.name !== `UID:${p.uid}`) return `${name}（UID:${p.uid}）`;
    return name;
  }
  function floorLabel(floor) {
    if (floor === null || floor === void 0) return "楼层未知";
    if (floor === 0) return "第 0 楼（主楼）";
    return `第 ${floor} 楼`;
  }
  function buildFloorUrl(report, { floor, pid, page }) {
    const base = report.meta.thread.url;
    const pageSize = report.meta.thread.pageSize || 20;
    let pageNo = Number(page);
    if (floor !== null && floor !== void 0) pageNo = Math.floor(floor / pageSize) + 1;
    if (!Number.isInteger(pageNo) || pageNo < 1) pageNo = 1;
    let url = `${base}&page=${pageNo}`;
    if (pid) url += `#pid${pid}Anchor`;
    else if (floor !== null && floor !== void 0) url += `#l${floor}`;
    return url;
  }
  function reportFileBase(report) {
    const d = String(report.meta.generatedAt || "");
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/u.exec(d);
    const stamp = m ? `${m[1]}${m[2]}${m[3]}-${m[4]}${m[5]}` : "report";
    return `NGA安价统计_${report.meta.thread.tid}_${stamp}`;
  }
  function scopedPagesText(report) {
    const pages = report.meta.scan.pagesUsed || [];
    if (!pages.length) return "未扫描任何页面";
    const text = compressNumberRanges(pages).join("、");
    return `第 ${text} 页`;
  }
  function countAnomalies(report) {
    const a = report.anomalies || {};
    return (a.duplicateRecords?.length || 0) + (a.missingFloors?.length || 0) + (a.duplicateSubmissions?.length || 0) + (a.invalidSubmissions?.length || 0) + (a.missingTime?.length || 0) + (a.missingFloor?.length || 0) + (a.missingAuthor?.length || 0) + (a.resultHints?.length || 0) + (a.outOfRange ? 1 : 0) + (a.floorClamped ? 1 : 0);
  }
  function renderMarkdown(report) {
    const { meta, stats, participants, items, results, submissions, anomalies } = report;
    const lines = [];
    const scope = meta.query.scope;
    const threadUrl = meta.thread.url;
    const title = mdInline(meta.thread.title);
    lines.push("# NGA 安价统计报告", "");
    lines.push(`> 帖子：[${title}](${threadUrl})（TID ${meta.thread.tid}）`, "");
    lines.push(`- **楼层范围**：${scope.floorText}`);
    lines.push(`- **时间范围**：${scope.timeText}${scope.timeText === "不限时间" ? "" : `（${scope.timezone}）`}`);
    const totalPagesText = `第 ${scopedPagesText(report).replace(/^第 /, "")}（已扫描 ${stats.pagesScanned} 页 / 帖子共 ${stats.totalPages} 页，共发出 ${stats.pagesFetched} 次页面请求）`;
    lines.push(`- **实际扫描**：${totalPagesText}`);
    lines.push(`- **实际回复时间**：${meta.timeRangeActual.fromText === "—" ? "无有效时间" : `${meta.timeRangeActual.fromText} 至 ${meta.timeRangeActual.toText}`}`);
    lines.push(`- **结果概览**：有效安价 **${stats.validSubmissions}** 条，参与者 **${stats.participantCount}** 人，安价项目 **${stats.itemCount}** 个；结果记录 **${stats.resultEventCount}** 条（已明确中选 ${stats.resolvedResultCount} 条，仅候选池 ${stats.unresolvedResultCount} 条；中选文本命中安价项目 ${stats.matchedWinnerCount}/${stats.winnerCount} 条）`);
    lines.push(`- **生成时间**：${formatNgaTime(Math.floor(Date.parse(meta.generatedAt) / 1e3), { withSeconds: true })}（${meta.generator}）`, "");
    if (anomalies.outOfRange) {
      lines.push(`> **范围提示**：${mdInline(anomalies.outOfRange.message)}`, "");
    }
    if (anomalies.floorClamped) {
      lines.push(`> **范围提示**：结束楼层 ${anomalies.floorClamped.requestedTo} 超出帖子最大楼层，已自动截断为 ${anomalies.floorClamped.appliedTo}。`, "");
    }
    if (stats.pagesScanned === 0) {
      lines.push("> **提示**：本次没有扫描任何回复。" + (anomalies.notes.length ? ` ${anomalies.notes.map(mdInline).join(" ")}` : ""), "");
    }
    lines.push("## 一、参与者汇总", "");
    if (participants.length) {
      lines.push("| 排名 | 参与者 | 安价次数 | 占比 | 安价项目（楼层） |");
      lines.push("| ---: | --- | ---: | ---: | --- |");
      for (const p of participants) {
        const tags = [];
        if (p.isHost) tags.push("楼主");
        if (p.nameUnresolved) tags.push("用户名未返回");
        const name = `${participantLabel(p)}${tags.length ? `（${tags.join("、")}）` : ""}`;
        const list = p.items.map((it) => `${mdCell(it.label)}（${floorLabel(it.floor)}${it.won ? "，中选" : ""}）`).join("；");
        lines.push(`| ${p.rank} | ${mdCell(name)} | ${p.count} | ${p.shareText} | ${list || "—"} |`);
      }
      lines.push("");
    } else {
      lines.push("未识别到有效安价，暂无参与者数据。", "");
    }
    lines.push("## 二、安价项目与次数", "");
    if (items.length) {
      lines.push("| 序号 | 安价项目 | 次数 | 参与者（楼层） | 结果 |");
      lines.push("| ---: | --- | ---: | --- | --- |");
      for (const item of items) {
        const who = item.submissions.map((s) => `${mdCell(s.participantName)}（${floorLabel(s.floor)}）`).join("；");
        const resultText = item.won ? `中选（${(item.winnerFloors || []).map((f) => floorLabel(f)).join("、")}）` : "—";
        lines.push(`| ${item.index} | ${mdCell(item.label)} | ${item.count} | ${who} | ${resultText} |`);
      }
      lines.push("");
      lines.push("> 项目名取每条安价的首行精要；完整原文见“五、安价明细”。不同参与者提交相同内容会合并为同一项目并累计次数。", "");
    } else {
      lines.push("未识别到有效安价项目。", "");
    }
    lines.push("## 三、结果记录", "");
    if (results.length) {
      results.forEach((event, idx) => {
        const typeLabel = event.kind === "dice" ? "骰点/抽取候选池" : "结果发布";
        const statusLabel = event.status === "resolved" ? "已识别中选" : "仅候选池（正文未明确标注中选者）";
        lines.push(`### 结果 ${idx + 1} · ${floorLabel(event.floor)} · ${event.timeText} · ${mdInline(event.authorName)}${event.isHost ? "（楼主）" : ""}`);
        lines.push("");
        lines.push(`- **类型**：${typeLabel}`);
        lines.push(`- **状态**：${statusLabel}`);
        if (event.linkedFromFloor !== null && event.linkedFromFloor !== void 0) {
          lines.push(`- **中选标记位置**：${floorLabel(event.linkedFromFloor)}`);
        }
        if (event.winners && event.winners.length) {
          for (const winner of event.winners) {
            if (winner.matches && winner.matches.length) {
              const matched = winner.matches.map((m) => `「${mdInline(m.itemLabel)}」（项目 #${m.itemIndex}，${m.count} 次；提交者：${m.submissions.map((s) => `${mdInline(s.participantName)} ${floorLabel(s.floor)}`).join("、")}）`).join("；");
              lines.push(`- **中选**：${mdInline(winner.raw)} → 对应安价项目：${matched}`);
            } else {
              lines.push(`- **中选**：${mdInline(winner.raw)} → 未在本次统计范围内匹配到对应安价项目`);
            }
          }
        } else {
          lines.push("- **中选**：未在正文中明确写出。NGA 骰点值不会随接口正文返回，脚本不做猜测；请以原帖为准。");
        }
        if (event.candidates && event.candidates.length) {
          const candidates = event.candidates.map((c) => `${c.index}. ${mdCell(c.label)}`).join("；");
          lines.push(`- **候选池（${event.candidates.length} 项）**：${candidates}`);
        }
        lines.push("");
      });
    } else {
      lines.push("没有识别到结果记录。脚本只识别正文中明确写出的结果（如“抽中：xxx”“安价结果：xxx”），以及包含编号候选列表的骰点/抽取楼；叙述性的“抽到了某人”不会被猜测为结果。", "");
    }
    if (anomalies.resultHints && anomalies.resultHints.length) {
      lines.push(`### 结果识别提示（${anomalies.resultHints.length} 条）`, "");
      for (const hint of anomalies.resultHints) {
        lines.push(`- ${floorLabel(hint.floor)}（${hint.timeText}）：${mdInline(hint.reason)}`);
      }
      lines.push("");
    }
    lines.push("## 四、异常与处理", "");
    let anomalyLines = 0;
    const missingFloorNote = "可能被抽楼、审核或权限隐藏，NGA 接口不会返回这些楼层的正文，无法统计其中的安价。";
    if (anomalies.duplicateSubmissions.length) {
      anomalyLines += 1;
      lines.push(`### 重复安价（${anomalies.duplicateSubmissions.length} 条，已去重 ${stats.duplicatesDropped} 条）`, "");
      for (const dup of anomalies.duplicateSubmissions) {
        lines.push(`- ${floorLabel(dup.floor)} · ${mdInline(dup.participantName)}：「${mdInline(dup.label)}」与 ${floorLabel(dup.duplicateOfFloor)} 属于同一安价项目（${dup.dropped ? "已去重，不重复计数" : "去重已关闭，保留并计数"}）。`);
      }
      lines.push("");
    }
    if (anomalies.invalidSubmissions.length) {
      anomalyLines += 1;
      lines.push(`### 无效或占位安价（${anomalies.invalidSubmissions.length} 条，不计入统计）`, "");
      for (const inv of anomalies.invalidSubmissions) {
        lines.push(`- ${floorLabel(inv.floor)} · ${mdInline(inv.participantName)}：${mdInline(inv.reason)}${inv.content ? `（内容：“${mdInline(inv.content)}”）` : ""}`);
      }
      lines.push("");
    }
    if (anomalies.missingFloors.length) {
      anomalyLines += 1;
      lines.push(`### 缺失楼层（${anomalies.missingFloors.length} 个）`, "");
      lines.push(`- 缺失楼层号：${anomalies.missingFloorRanges.join("、")}`);
      lines.push(`- 说明：${missingFloorNote}`, "");
    }
    if (anomalies.duplicateRecords.length) {
      anomalyLines += 1;
      lines.push(`### 重复读取记录（${anomalies.duplicateRecords.length} 条）`, "");
      for (const dup of anomalies.duplicateRecords) {
        lines.push(`- ${floorLabel(dup.floor)}（读取自第 ${dup.page} 页）：${mdInline(dup.reason)}（首次读取自第 ${dup.duplicateOfPage} 页）。`);
      }
      lines.push("");
    }
    if (anomalies.missingTime.length) {
      anomalyLines += 1;
      lines.push(`### 发帖时间缺失（${anomalies.missingTime.length} 条）`, "");
      for (const m of anomalies.missingTime) {
        lines.push(`- ${floorLabel(m.floor)} · ${mdInline(m.participantName)}：「${mdInline(m.preview)}」— ${mdInline(m.reason)}。`);
      }
      lines.push("");
    }
    if (anomalies.missingFloor.length) {
      anomalyLines += 1;
      lines.push(`### 楼层号缺失（${anomalies.missingFloor.length} 条）`, "");
      for (const m of anomalies.missingFloor) {
        lines.push(`- 第 ${m.page} 页记录 · ${mdInline(m.participantName)}：「${mdInline(m.preview)}」— ${mdInline(m.reason)}。`);
      }
      lines.push("");
    }
    if (anomalies.missingAuthor.length) {
      anomalyLines += 1;
      lines.push(`### 发帖人缺失（${anomalies.missingAuthor.length} 条）`, "");
      for (const m of anomalies.missingAuthor) {
        lines.push(`- ${floorLabel(m.floor)}：「${mdInline(m.preview)}」— ${mdInline(m.reason)}。`);
      }
      lines.push("");
    }
    if (anomalies.notes.length) {
      anomalyLines += 1;
      lines.push("### 说明", "");
      for (const note of anomalies.notes) lines.push(`- ${mdInline(note)}`);
      lines.push("");
    }
    if (!anomalyLines) {
      lines.push("未发现重复、无效、缺失楼层或其他异常。", "");
    } else {
      lines.push("> **统计口径**：同一参与者 + 同一安价项目记为重复（项目名取“名/名称/名字：xxx”行或首条有效行，默认去重）；不同参与者提交同一项目分别保留并在项目聚合中合并。", "");
    }
    lines.push("## 五、安价明细", "");
    if (submissions.length) {
      submissions.forEach((s, idx) => {
        const tags = [];
        if (s.isHost) tags.push("楼主");
        if (s.won) tags.push("中选");
        if (s.isDuplicate) tags.push(`重复保留，与 ${floorLabel(s.duplicateOfFloor)} 重复`);
        const link = buildFloorUrl(report, s);
        const floorText = s.floor === null ? "楼层未知" : `[${floorLabel(s.floor)}](${link})`;
        lines.push(`${idx + 1}. **${floorText}** · ${s.timeText} · ${mdInline(s.participantName)}${s.uid !== null && s.participantName !== `UID:${s.uid}` ? `（UID:${s.uid}）` : ""}${tags.length ? ` · [${tags.join("、")}]` : ""}`);
        const quote = escapeHtml(s.content).replace(/\|/g, "\\|").split("\n").map((line) => `   > ${line}`).join("\n");
        lines.push(quote, "");
      });
    } else {
      lines.push("没有可列出的安价明细。", "");
    }
    lines.push("---", "", `由 ${meta.generator} 生成 · 仅读取当前账号可见的帖子正文 · 所有时间均为北京时间（UTC+8）。`, "");
    return lines.join("\n");
  }
  function csvCell(value) {
    if (value === null || value === void 0) return "";
    let text = String(value);
    if (/^[=+\-@\t\r]/u.test(text)) text = `'${text}`;
    if (/[",\r\n]/u.test(text)) text = `"${text.replace(/"/g, '""')}"`;
    return text;
  }
  function renderCsv(report) {
    const { submissions, items } = report;
    const itemCount = new Map(items.map((item) => [item.index, item.count]));
    const header = ["楼层", "发帖时间", "参与者", "UID", "是否楼主", "安价项目", "安价内容", "项目出现次数", "是否中选", "是否重复保留", "备注", "PID", "页码", "链接"];
    const rows = submissions.map((s) => {
      const notes = [];
      if (s.timeMissing) notes.push("发帖时间缺失");
      if (s.isDuplicate) notes.push(`重复保留，与第 ${s.duplicateOfFloor} 楼重复`);
      return [
        s.floor ?? "",
        s.timeText,
        s.participantName,
        s.uid ?? "",
        s.isHost ? "是" : "否",
        s.label,
        s.content,
        s.itemIndex ? itemCount.get(s.itemIndex) ?? "" : "",
        s.won ? "是" : "否",
        s.isDuplicate ? "是" : "否",
        notes.join("；"),
        s.pid ?? "",
        s.page,
        buildFloorUrl(report, s)
      ];
    });
    const lines = [header, ...rows].map((row) => row.map(csvCell).join(","));
    return `\uFEFF${lines.join("\r\n")}\r
`;
  }
  function renderJson(report, { pretty = true } = {}) {
    return JSON.stringify(report, null, pretty ? 2 : 0);
  }

  // src/adapter/browser-client.js
  function buildApiUrl(baseUrl, tid, page) {
    const base = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/u, "");
    return `${base}/read.php?tid=${encodeURIComponent(tid)}&page=${encodeURIComponent(page)}&__output=11`;
  }
  function sleepAbortable(ms, signal) {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener("abort", onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(new AnjiaError("ABORTED", "已取消本次统计。"));
      };
      if (signal) {
        if (signal.aborted) onAbort();
        else signal.addEventListener("abort", onAbort, { once: true });
      }
    });
  }
  function isRetryable(error) {
    return ["NETWORK", "TIMEOUT", "RATE_LIMITED", "PARSE_ERROR", "EMPTY_RESPONSE"].includes(error?.code);
  }
  function createBrowserClient(options = {}) {
    const fetchImpl = options.fetchImpl || (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null);
    if (!fetchImpl) throw new AnjiaError("NETWORK", "当前环境不支持 fetch，无法请求 NGA 接口。");
    const baseUrl = String(options.baseUrl || globalThis.location?.origin || DEFAULT_BASE_URL).replace(/\/+$/u, "");
    const requestDelayMs = Math.max(0, Number(options.requestDelayMs) || 300);
    const timeoutMs = Math.max(1e3, Number(options.timeoutMs) || 2e4);
    const retries = Math.min(5, Math.max(0, Number.isFinite(Number(options.retries)) ? Number(options.retries) : 2));
    let nextSlot = 0;
    async function waitTurn(signal) {
      const now = Date.now();
      const slot = Math.max(now, nextSlot);
      nextSlot = slot + requestDelayMs;
      if (slot > now) await sleepAbortable(slot - now, signal);
    }
    async function fetchOnce(tid, pageNo, signal) {
      const url = buildApiUrl(baseUrl, tid, pageNo);
      const ctrl = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        ctrl.abort();
      }, timeoutMs);
      const onAbort = () => ctrl.abort();
      if (signal) {
        if (signal.aborted) {
          clearTimeout(timer);
          throw new AnjiaError("ABORTED", "已取消本次统计。");
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }
      try {
        let response;
        try {
          response = await fetchImpl(url, {
            method: "GET",
            credentials: "include",
            cache: "no-store",
            headers: {
              Accept: "application/json, text/javascript, */*; q=0.01",
              "X-Requested-With": "XMLHttpRequest"
            },
            signal: ctrl.signal
          });
        } catch (error) {
          if (signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
          if (timedOut) throw new AnjiaError("TIMEOUT", `读取第 ${pageNo} 页超时（${Math.round(timeoutMs / 1e3)} 秒）。`);
          throw new AnjiaError("NETWORK", `读取第 ${pageNo} 页失败：${error?.message || "网络错误"}。请检查网络或刷新页面后重试。`);
        }
        let text = "";
        try {
          text = await response.text();
        } catch (error) {
          if (signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
          if (timedOut) throw new AnjiaError("TIMEOUT", `读取第 ${pageNo} 页超时。`);
          throw new AnjiaError("NETWORK", `读取第 ${pageNo} 页响应失败：${error?.message || "未知错误"}。`);
        }
        if (!response.ok) {
          if (/访客不能直接访问|游客不能直接访问/u.test(text)) {
            throw new AnjiaError("FORBIDDEN", "NGA 拒绝了本次读取（游客不能直接访问）。请确认已登录 NGA 并能正常打开该帖子，刷新页面后重试。");
          }
          if (response.status === 429) {
            throw new AnjiaError("RATE_LIMITED", "NGA 提示请求过于频繁（HTTP 429），请稍后再试或调大请求间隔。");
          }
          if (response.status >= 500) {
            throw new AnjiaError("NETWORK", `NGA 服务暂时不可用（HTTP ${response.status}，第 ${pageNo} 页）。`);
          }
          try {
            const data2 = parseThreadResponse(text);
            return normalizeThreadPage(data2, { tid, page: pageNo, baseUrl });
          } catch (error) {
            if (error instanceof AnjiaError && ["FORBIDDEN", "NOT_FOUND"].includes(error.code)) throw error;
            if (response.status === 403) {
              throw new AnjiaError("FORBIDDEN", `没有权限读取第 ${pageNo} 页（HTTP 403）。请确认已登录并能正常打开该帖子。`);
            }
            throw new AnjiaError("NETWORK", `读取第 ${pageNo} 页失败（HTTP ${response.status}）。`);
          }
        }
        const data = parseThreadResponse(text);
        return normalizeThreadPage(data, { tid, page: pageNo, baseUrl });
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", onAbort);
      }
    }
    async function getPage(tid, pageNo, { signal } = {}) {
      let lastError = null;
      for (let attempt = 0; attempt <= retries; attempt += 1) {
        if (signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
        try {
          await waitTurn(signal);
          return await fetchOnce(tid, pageNo, signal);
        } catch (error) {
          const err = error instanceof AnjiaError ? error : new AnjiaError("NETWORK", String(error?.message || error));
          if (err.code === "ABORTED" || signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
          lastError = err;
          if (!isRetryable(err) || attempt === retries) break;
          await sleepAbortable(500 * (attempt + 1), signal);
        }
      }
      throw lastError;
    }
    return { baseUrl, getPage };
  }

  // src/userscript/styles.js
  var STYLES = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.aas-root {
  --paper: #f6efe3;
  --paper-deep: #eee4d3;
  --surface: #fffdf8;
  --surface-2: #fbf7ee;
  --ink: #2b211a;
  --ink-2: #4a3b30;
  --muted: #7c6c5d;
  --faint: #a39383;
  --line: #e4d8c6;
  --line-strong: #d2c2aa;
  --brand: #c1462c;
  --brand-deep: #9c311c;
  --brand-soft: #f8e6df;
  --jade: #2e6c5a;
  --jade-soft: #e2f0ea;
  --amber: #a26516;
  --amber-soft: #f9efd9;
  --danger: #a83227;
  --danger-soft: #fbe7e3;
  --shadow-lg: 0 28px 80px rgba(38, 25, 15, 0.28), 0 4px 18px rgba(38, 25, 15, 0.16);
  --shadow-sm: 0 2px 8px rgba(52, 36, 22, 0.07);
  --radius: 16px;
  font-family: "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 14px;
  line-height: 1.6;
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
  text-align: left;
  font-weight: 400;
}
.aas-root button, .aas-root input, .aas-root select, .aas-root textarea { font: inherit; color: inherit; margin: 0; letter-spacing: 0; text-transform: none; }
.aas-root button { cursor: pointer; }
.aas-root [hidden] { display: none !important; }
.aas-root :focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.aas-root a { color: var(--brand-deep); text-decoration: none; }
.aas-root a:hover { text-decoration: underline; }

/* 启动按钮 */
.aas-launcher {
  position: fixed; right: 22px; bottom: 26px; z-index: 2147483000;
  display: inline-flex; align-items: center; gap: 9px;
  padding: 8px 15px 8px 9px; border-radius: 999px;
  background: #2a1d15; color: #fff8ee;
  border: 1px solid rgba(255, 244, 225, 0.2);
  box-shadow: 0 8px 24px rgba(32, 20, 12, 0.32), 0 1px 0 rgba(255, 255, 255, 0.12) inset;
  font-size: 14px; font-weight: 600; line-height: 1;
  transition: transform .16s ease, box-shadow .16s ease, background .16s ease;
}
.aas-launcher:hover { transform: translateY(-2px); background: #34241a; box-shadow: 0 12px 28px rgba(32, 20, 12, 0.38); }
.aas-launcher:active { transform: translateY(0); }
.aas-launcher-dot { width: 8px; height: 8px; border-radius: 50%; background: #e0a253; box-shadow: 0 0 0 3px rgba(224, 162, 83, .22); display: none; }
.aas-launcher.is-busy .aas-launcher-dot { display: inline-block; animation: aas-pulse 1.2s ease-in-out infinite; }
.aas-seal {
  width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center;
  border-radius: 9px; background: var(--brand); color: #fff7ed;
  font-family: "STZhongsong", "Songti SC", "Noto Serif SC", "SimSun", serif;
  font-size: 18px; font-weight: 700; line-height: 1;
  box-shadow: inset 0 0 0 1.5px rgba(255, 247, 237, 0.45);
  flex: 0 0 auto;
}
.aas-seal-lg { width: 42px; height: 42px; font-size: 24px; border-radius: 12px; }

/* 遮罩与面板 */
.aas-overlay {
  position: fixed; inset: 0; z-index: 2147483100;
  display: flex; align-items: center; justify-content: center;
  padding: 14px; background: rgba(29, 20, 14, 0.52);
  backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
  animation: aas-fade .18s ease-out;
}
.aas-panel {
  width: min(1120px, calc(100vw - 28px));
  height: min(900px, calc(100vh - 28px));
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--paper); background-image:
    radial-gradient(circle at 12% 0%, rgba(255, 255, 255, .75), transparent 36%),
    radial-gradient(circle at 100% 100%, rgba(209, 182, 141, .22), transparent 42%);
  border: 1px solid rgba(255, 248, 236, 0.72);
  border-radius: 20px; box-shadow: var(--shadow-lg);
  animation: aas-rise .22s cubic-bezier(.2, .8, .2, 1);
  outline: none;
}
.aas-header {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 17px 24px 15px; background: rgba(255, 252, 246, 0.78);
  border-bottom: 1px solid var(--line); flex: 0 0 auto;
}
.aas-brand { display: flex; align-items: center; gap: 13px; min-width: 0; }
.aas-brand h1 {
  margin: 0; font-family: "STZhongsong", "Songti SC", "Noto Serif SC", "SimSun", serif;
  font-size: 23px; line-height: 1.25; letter-spacing: .04em; font-weight: 700; color: var(--ink);
}
.aas-brand p { margin: 3px 0 0; font-size: 12.5px; color: var(--muted); line-height: 1.4; }
.aas-header-actions { display: flex; align-items: center; gap: 9px; flex: 0 0 auto; }
.aas-version {
  font-size: 11.5px; color: var(--muted); background: var(--surface); border: 1px solid var(--line);
  border-radius: 999px; padding: 3px 9px; white-space: nowrap;
}
.aas-icon-btn {
  width: 34px; height: 34px; border-radius: 10px; border: 1px solid transparent; background: transparent;
  display: inline-flex; align-items: center; justify-content: center; font-size: 24px; line-height: 1; color: var(--muted);
  transition: background .15s ease, color .15s ease;
}
.aas-icon-btn:hover { background: var(--brand-soft); color: var(--brand-deep); }

.aas-body { flex: 1 1 auto; overflow-y: auto; overflow-x: hidden; padding: 22px 24px 26px; scroll-behavior: smooth; }
.aas-body::-webkit-scrollbar { width: 10px; }
.aas-body::-webkit-scrollbar-thumb { background: #d7c8b3; border-radius: 999px; border: 3px solid var(--paper); }
.aas-body::-webkit-scrollbar-track { background: transparent; }
.aas-footer {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 10px 24px; border-top: 1px solid var(--line); background: rgba(255, 252, 246, .8);
  font-size: 11.5px; color: var(--muted); flex: 0 0 auto;
}

/* 查询表单 */
.aas-query { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px 18px 16px; box-shadow: var(--shadow-sm); }
.aas-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.aas-field > label, .aas-fieldset > legend { font-size: 12.5px; font-weight: 700; color: var(--ink-2); letter-spacing: .02em; padding: 0; }
.aas-fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.aas-hint-inline { font-weight: 400; color: var(--muted); font-size: 11.5px; margin-left: 4px; }
.aas-input-row { display: flex; gap: 8px; align-items: stretch; }
.aas-root input[type="text"], .aas-root input[type="number"], .aas-root input[type="datetime-local"], .aas-root select {
  width: 100%; min-width: 0; height: 38px; padding: 7px 11px;
  background: #fffefb; border: 1px solid var(--line-strong); border-radius: 10px;
  color: var(--ink); font-size: 13.5px; line-height: 1.4;
  transition: border-color .15s ease, box-shadow .15s ease, background .15s ease;
  box-shadow: 0 1px 2px rgba(54, 37, 22, 0.04) inset;
}
.aas-root input::placeholder { color: var(--faint); opacity: 1; }
.aas-root input:hover, .aas-root select:hover { border-color: #bda98d; }
.aas-root input:focus, .aas-root select:focus { outline: none; border-color: var(--brand); box-shadow: 0 0 0 3px rgba(193, 70, 44, 0.13); background: #fff; }
.aas-root input:disabled, .aas-root select:disabled { background: #f4eee4; color: var(--muted); cursor: not-allowed; }
.aas-root input.aas-invalid { border-color: var(--danger); box-shadow: 0 0 0 3px rgba(168, 50, 39, .12); }
.aas-field-thread input { font-size: 14px; height: 42px; }
.aas-filter-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 18px; margin-top: 14px; }
.aas-range-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 8px; }
.aas-range-dash { color: var(--faint); font-size: 13px; user-select: none; }
.aas-error { margin: 0; color: var(--danger); font-size: 12px; line-height: 1.45; }
.aas-root input.aas-invalid + .aas-error { display: block; }
.aas-help { margin: 0; color: var(--muted); font-size: 11.5px; line-height: 1.5; }
.aas-btn-icon { display: inline-flex; width: 16px; height: 16px; flex: 0 0 auto; }
.aas-btn-icon svg { width: 16px; height: 16px; display: block; }
.aas-primary-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  min-height: 40px; padding: 8px 20px; border-radius: 11px; border: 1px solid var(--brand-deep);
  background: linear-gradient(180deg, #cf5237, var(--brand)); color: #fffaf3;
  font-weight: 700; font-size: 14px; letter-spacing: .03em;
  box-shadow: 0 4px 12px rgba(156, 49, 28, 0.26), 0 1px 0 rgba(255, 255, 255, 0.22) inset;
  transition: transform .14s ease, box-shadow .14s ease, filter .14s ease;
}
.aas-primary-btn:hover:not(:disabled) { filter: brightness(1.04); transform: translateY(-1px); box-shadow: 0 7px 16px rgba(156, 49, 28, .3); }
.aas-primary-btn:active:not(:disabled) { transform: translateY(0); }
.aas-primary-btn:disabled { opacity: .62; cursor: not-allowed; filter: saturate(.75); }
.aas-primary-btn.is-loading .aas-btn-icon { animation: aas-spin 1.2s linear infinite; }
.aas-ghost-btn {
  display: inline-flex; align-items: center; justify-content: center; white-space: nowrap;
  min-height: 38px; padding: 7px 13px; border-radius: 10px; border: 1px solid var(--line-strong);
  background: #fffdf8; color: var(--ink-2); font-size: 13px; font-weight: 600;
  transition: background .15s ease, border-color .15s ease, color .15s ease;
}
.aas-ghost-btn:hover:not(:disabled) { background: var(--brand-soft); border-color: #dcb3a5; color: var(--brand-deep); }
.aas-ghost-btn:disabled { opacity: .55; cursor: not-allowed; }
.aas-cancel-btn { border-color: #d9b0a7; color: var(--brand-deep); background: #fff9f5; }
.aas-link-btn { border: 0; background: transparent; padding: 2px 4px; color: var(--brand-deep); font-size: 12.5px; text-decoration: underline; text-underline-offset: 3px; }
.aas-link-btn:hover { color: var(--ink); }

.aas-advanced { margin-top: 14px; border-top: 1px dashed var(--line-strong); padding-top: 11px; }
.aas-advanced > summary {
  cursor: pointer; list-style: none; display: flex; align-items: center; gap: 6px;
  font-size: 12.5px; font-weight: 700; color: var(--ink-2); user-select: none; width: fit-content;
}
.aas-advanced > summary::-webkit-details-marker { display: none; }
.aas-advanced > summary::before { content: "+"; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: 5px; background: var(--paper-deep); color: var(--brand-deep); font-weight: 700; line-height: 1; }
.aas-advanced[open] > summary::before { content: "−"; }
.aas-summary-note { font-weight: 400; color: var(--muted); font-size: 11.5px; margin-left: 4px; }
.aas-advanced-body { margin-top: 13px; padding: 14px; border-radius: 12px; background: var(--surface-2); border: 1px solid var(--line); }
.aas-adv-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 14px; }
.aas-field-custom { grid-column: 1 / -1; }
.aas-check-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; margin-top: 12px; }
.aas-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-2); cursor: pointer; }
.aas-check input[type="checkbox"] { width: 15px; height: 15px; accent-color: var(--brand); cursor: pointer; }
.aas-check-row .aas-link-btn { margin-left: auto; }

.aas-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 9px 12px; margin-top: 15px; }
.aas-status { margin: 0; font-size: 12.5px; color: var(--muted); flex: 1 1 220px; min-width: 160px; line-height: 1.5; }
.aas-status.is-error { color: var(--danger); font-weight: 600; }
.aas-status.is-success { color: var(--jade); }
.aas-progress { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
.aas-progress-track { flex: 1 1 auto; height: 7px; border-radius: 999px; background: var(--paper-deep); overflow: hidden; }
.aas-progress-bar { height: 100%; width: 0%; border-radius: 999px; background: linear-gradient(90deg, #d98958, var(--brand)); transition: width .25s ease; }
.aas-progress-text { flex: 0 0 auto; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; }

/* 消息与空态 */
.aas-message { margin-top: 14px; padding: 11px 14px; border-radius: 12px; border: 1px solid #e7beb4; background: var(--danger-soft); color: #74251d; font-size: 13px; line-height: 1.55; }
.aas-empty { margin-top: 18px; display: grid; grid-template-columns: 1.05fr 0.95fr; gap: 16px; }
.aas-empty-card { background: rgba(255, 253, 248, .72); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px 18px 16px; }
.aas-empty-card h2 { margin: 0 0 10px; font-family: "STZhongsong", "Songti SC", "Noto Serif SC", "SimSun", serif; font-size: 17px; letter-spacing: .03em; }
.aas-empty-card p { margin: 0 0 8px; color: var(--ink-2); font-size: 13px; }
.aas-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 9px; counter-reset: aas-step; }
.aas-steps li { counter-increment: aas-step; display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 9px; align-items: start; color: var(--ink-2); font-size: 13px; }
.aas-steps li::before { content: counter(aas-step); width: 22px; height: 22px; border-radius: 50%; background: var(--paper-deep); color: var(--brand-deep); font-weight: 700; font-size: 12px; display: flex; align-items: center; justify-content: center; margin-top: 1px; }
.aas-rule-list { margin: 0; padding-left: 17px; color: var(--ink-2); font-size: 12.5px; }
.aas-rule-list li { margin-bottom: 5px; }
.aas-code { font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace; font-size: 12px; background: var(--paper-deep); padding: 1px 5px; border-radius: 5px; color: #6f3a24; white-space: nowrap; }

/* 结果头部 */
.aas-results { margin-top: 18px; }
.aas-result-head { display: flex; flex-direction: column; gap: 9px; }
.aas-thread-title { margin: 0; font-family: "STZhongsong", "Songti SC", "Noto Serif SC", "SimSun", serif; font-size: 20px; line-height: 1.4; letter-spacing: .02em; overflow-wrap: anywhere; }
.aas-thread-title a { color: var(--ink); }
.aas-thread-title a:hover { color: var(--brand-deep); }
.aas-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.aas-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 3px 9px; border-radius: 999px; background: rgba(255, 253, 248, .82); border: 1px solid var(--line); color: var(--ink-2); font-size: 11.5px; line-height: 1.45; white-space: nowrap; }
.aas-chip.is-brand { background: var(--brand-soft); border-color: #e8c3b7; color: var(--brand-deep); }
.aas-chip.is-jade { background: var(--jade-soft); border-color: #bcd9cc; color: #1f5345; }
.aas-chip.is-amber { background: var(--amber-soft); border-color: #e7cd9e; color: #7a4c10; }

.aas-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 13px; }
.aas-card { background: var(--surface); border: 1px solid var(--line); border-radius: 13px; padding: 12px 14px 11px; box-shadow: var(--shadow-sm); min-width: 0; }
.aas-card-label { display: block; color: var(--muted); font-size: 11.5px; letter-spacing: .04em; }
.aas-card-num { display: block; margin-top: 2px; font-family: "STZhongsong", "Songti SC", "Noto Serif SC", "SimSun", serif; font-size: 26px; line-height: 1.25; font-weight: 700; color: var(--ink); font-variant-numeric: tabular-nums; }
.aas-card.is-brand .aas-card-num { color: var(--brand-deep); }
.aas-card.is-jade .aas-card-num { color: var(--jade); }
.aas-card-sub { display: block; margin-top: 1px; font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.aas-warn-banner { margin-top: 11px; padding: 9px 12px; border-radius: 11px; background: var(--amber-soft); border: 1px solid #e3c895; color: #6e4410; font-size: 12.5px; line-height: 1.55; }

.aas-tabs-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 16px; border-bottom: 1px solid var(--line-strong); }
.aas-tabs { display: flex; align-items: center; gap: 2px; overflow-x: auto; max-width: 100%; scrollbar-width: none; flex: 1 1 420px; }
.aas-tabs::-webkit-scrollbar { display: none; }
.aas-tab {
  position: relative; display: inline-flex; align-items: center; gap: 5px; flex: 0 0 auto;
  border: 0; background: transparent; padding: 9px 11px 10px; color: var(--muted); font-size: 13px; font-weight: 600; white-space: nowrap;
  border-radius: 9px 9px 0 0; transition: color .15s ease, background .15s ease;
}
.aas-tab:hover { color: var(--ink); background: rgba(255, 253, 248, .55); }
.aas-tab[aria-selected="true"] { color: var(--brand-deep); }
.aas-tab[aria-selected="true"]::after { content: ""; position: absolute; left: 9px; right: 9px; bottom: -1px; height: 3px; border-radius: 3px 3px 0 0; background: var(--brand); }
.aas-tab-count { display: inline-flex; align-items: center; justify-content: center; min-width: 19px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--paper-deep); color: var(--ink-2); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }
.aas-tab[aria-selected="true"] .aas-tab-count { background: var(--brand-soft); color: var(--brand-deep); }
.aas-export-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-bottom: 7px; }
.aas-export-btn {
  display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--line-strong); background: var(--surface);
  color: var(--ink-2); border-radius: 8px; padding: 5px 9px; font-size: 12px; font-weight: 600; line-height: 1.4; white-space: nowrap;
  transition: background .15s ease, border-color .15s ease, color .15s ease;
}
.aas-export-btn:hover { background: var(--brand-soft); border-color: #dcb3a5; color: var(--brand-deep); }
.aas-tab-panel { padding-top: 15px; animation: aas-fade .16s ease-out; }

/* 总览 */
.aas-overview-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.aas-panel-card { background: var(--surface); border: 1px solid var(--line); border-radius: 13px; padding: 14px 15px; min-width: 0; box-shadow: var(--shadow-sm); }
.aas-panel-card.is-wide { grid-column: 1 / -1; }
.aas-panel-title { margin: 0 0 9px; font-size: 13.5px; font-weight: 700; color: var(--ink); display: flex; align-items: center; gap: 7px; }
.aas-panel-title::before { content: ""; width: 4px; height: 14px; border-radius: 2px; background: var(--brand); flex: 0 0 auto; }
.aas-kv { display: grid; grid-template-columns: 88px minmax(0, 1fr); gap: 6px 10px; margin: 0; font-size: 12.5px; }
.aas-kv dt { color: var(--muted); }
.aas-kv dd { margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
.aas-findings { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 7px; font-size: 12.5px; color: var(--ink-2); }
.aas-findings li { display: flex; gap: 7px; align-items: flex-start; }
.aas-findings li::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: var(--brand); margin-top: 7px; flex: 0 0 auto; }
.aas-bar-list { display: flex; flex-direction: column; gap: 8px; }
.aas-bar-row { display: grid; grid-template-columns: minmax(0, 150px) minmax(0, 1fr) auto; align-items: center; gap: 9px; font-size: 12.5px; }
.aas-bar-label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink-2); }
.aas-bar-track { height: 7px; border-radius: 999px; background: var(--paper-deep); overflow: hidden; }
.aas-bar-fill { display: block; height: 100%; min-width: 4px; border-radius: 999px; background: linear-gradient(90deg, #e0a36e, var(--brand)); }
.aas-bar-row.is-item .aas-bar-fill { background: linear-gradient(90deg, #8fc1b1, var(--jade)); }
.aas-bar-val { font-variant-numeric: tabular-nums; color: var(--muted); font-size: 12px; white-space: nowrap; }

/* 表格 */
.aas-table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); box-shadow: var(--shadow-sm); }
.aas-root table { width: 100%; border-collapse: collapse; font-size: 12.5px; min-width: 720px; }
.aas-root th { text-align: left; font-size: 11.5px; font-weight: 700; color: var(--muted); letter-spacing: .03em; background: var(--surface-2); padding: 9px 12px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.aas-root td { padding: 10px 12px; border-bottom: 1px solid var(--line); vertical-align: top; color: var(--ink-2); }
.aas-root tr:last-child td { border-bottom: 0; }
.aas-root tbody tr:hover td { background: rgba(250, 244, 234, .55); }
.aas-root th.is-num, .aas-root td.is-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.aas-rank { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 7px; background: var(--paper-deep); color: var(--ink-2); font-weight: 700; font-size: 12px; }
.aas-rank.is-top { background: var(--brand-soft); color: var(--brand-deep); }
.aas-person { display: flex; flex-direction: column; gap: 2px; min-width: 120px; }
.aas-person-name { font-weight: 700; color: var(--ink); overflow-wrap: anywhere; }
.aas-person-sub { color: var(--muted); font-size: 11.5px; }
.aas-badge { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 700; line-height: 1.5; white-space: nowrap; vertical-align: middle; margin-left: 4px; }
.aas-badge.is-host { background: var(--paper-deep); color: #704b22; }
.aas-badge.is-won { background: var(--jade-soft); color: #1f5345; }
.aas-badge.is-warn { background: var(--amber-soft); color: #7a4c10; }
.aas-badge.is-danger { background: var(--danger-soft); color: #7c271f; }
.aas-badge.is-brand { background: var(--brand-soft); color: var(--brand-deep); }
.aas-share { display: flex; align-items: center; gap: 7px; white-space: nowrap; }
.aas-share-track { width: 62px; height: 6px; border-radius: 999px; background: var(--paper-deep); overflow: hidden; flex: 0 0 auto; }
.aas-share-fill { display: block; height: 100%; border-radius: 999px; background: var(--brand); }
.aas-chiplist { display: flex; flex-wrap: wrap; gap: 5px; }
.aas-mini-chip { display: inline-flex; align-items: baseline; gap: 4px; max-width: 100%; padding: 2px 7px; border-radius: 7px; background: var(--surface-2); border: 1px solid var(--line); color: var(--ink-2); font-size: 12px; line-height: 1.5; }
.aas-mini-chip em { font-style: normal; color: var(--brand-deep); font-weight: 600; font-size: 11px; white-space: nowrap; }
.aas-mini-chip.is-won { background: var(--jade-soft); border-color: #bcd9cc; }
.aas-mini-chip span { overflow-wrap: anywhere; }

/* 工具栏/项目/结果 */
.aas-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; margin-bottom: 11px; }
.aas-toolbar .aas-search { flex: 1 1 230px; max-width: 360px; position: relative; }
.aas-search input { padding-left: 31px !important; height: 36px !important; }
.aas-search::before { content: ""; position: absolute; left: 11px; top: 50%; width: 12px; height: 12px; margin-top: -8px; border: 1.6px solid var(--faint); border-radius: 50%; pointer-events: none; }
.aas-search::after { content: ""; position: absolute; left: 21px; top: 50%; width: 6px; height: 1.6px; margin-top: 2px; background: var(--faint); transform: rotate(45deg); border-radius: 2px; pointer-events: none; }
.aas-toolbar-note { margin: 0; color: var(--muted); font-size: 12px; }
.aas-project-list, .aas-detail-list, .aas-event-list, .aas-anomaly-list { display: flex; flex-direction: column; gap: 9px; }
.aas-project { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; box-shadow: var(--shadow-sm); }
.aas-project.is-won { border-color: #b7d5c7; background: linear-gradient(180deg, #fbfefb, var(--surface)); }
.aas-project-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.aas-project-title { margin: 0; font-size: 13.5px; font-weight: 700; color: var(--ink); overflow-wrap: anywhere; line-height: 1.55; }
.aas-project-index { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; height: 21px; margin-right: 6px; padding: 0 5px; border-radius: 6px; background: var(--paper-deep); color: var(--ink-2); font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; vertical-align: 1px; }
.aas-project-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; flex: 0 0 auto; }
.aas-project-content { margin: 7px 0 0; padding: 8px 10px; border-radius: 8px; background: var(--surface-2); color: var(--ink-2); font-size: 12.5px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 160px; overflow-y: auto; line-height: 1.6; }
.aas-project-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-top: 8px; font-size: 12px; color: var(--muted); }
.aas-floor-link { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 6px; background: var(--paper-deep); color: var(--brand-deep) !important; font-size: 11.5px; font-weight: 600; white-space: nowrap; text-decoration: none !important; }
.aas-floor-link:hover { background: var(--brand-soft); }

.aas-event { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 13px 14px; box-shadow: var(--shadow-sm); }
.aas-event.is-resolved { border-left: 3px solid var(--jade); }
.aas-event.is-unresolved { border-left: 3px solid #cf9b4f; }
.aas-event-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-bottom: 8px; }
.aas-event-title { margin: 0; font-size: 13.5px; font-weight: 700; color: var(--ink); }
.aas-event-meta { color: var(--muted); font-size: 12px; }
.aas-event-row { display: grid; grid-template-columns: 58px minmax(0, 1fr); gap: 6px 8px; margin: 5px 0 0; font-size: 12.5px; }
.aas-event-row dt { color: var(--muted); }
.aas-event-row dd { margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
.aas-winner-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 5px; }
.aas-winner-raw { font-weight: 700; color: var(--ink); }
.aas-candidate-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 4px 12px; margin: 3px 0 0; padding: 0; list-style: none; }
.aas-candidate-grid li { display: flex; gap: 6px; font-size: 12px; color: var(--ink-2); line-height: 1.55; overflow-wrap: anywhere; }
.aas-candidate-num { flex: 0 0 auto; color: var(--muted); font-variant-numeric: tabular-nums; min-width: 15px; }
.aas-hint-box { margin-top: 10px; padding: 10px 12px; border-radius: 11px; background: var(--amber-soft); border: 1px solid #e3c895; color: #6e4410; font-size: 12.5px; }
.aas-hint-box strong { display: block; margin-bottom: 5px; }
.aas-hint-box ul { margin: 0; padding-left: 17px; }
.aas-hint-box li { margin: 3px 0; }

/* 异常 */
.aas-anomaly-group { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; }
.aas-anomaly-group h3 { margin: 0 0 7px; font-size: 13px; display: flex; align-items: center; gap: 7px; color: var(--ink); }
.aas-anomaly-items { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 5px; }
.aas-anomaly-items li { position: relative; padding-left: 13px; font-size: 12.5px; color: var(--ink-2); line-height: 1.6; overflow-wrap: anywhere; }
.aas-anomaly-items li::before { content: ""; position: absolute; left: 2px; top: 8px; width: 4px; height: 4px; border-radius: 50%; background: #cc9b55; }
.aas-anomaly-group.is-note { background: var(--surface-2); }
.aas-anomaly-group.is-note .aas-anomaly-items li::before { background: var(--faint); }
.aas-empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 28px 18px; background: rgba(255, 253, 248, .56); border: 1px dashed var(--line-strong); border-radius: 13px; color: var(--muted); gap: 5px; }
.aas-empty-state strong { color: var(--ink-2); font-size: 13.5px; }
.aas-empty-state span { font-size: 12.5px; max-width: 520px; line-height: 1.65; }

/* 明细 */
.aas-detail { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 11px 13px; box-shadow: var(--shadow-sm); }
.aas-detail.is-won { border-color: #b7d5c7; }
.aas-detail-head { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; font-size: 12px; color: var(--muted); }
.aas-detail-who { font-weight: 700; color: var(--ink); font-size: 12.5px; }
.aas-detail-content { margin: 6px 0 0; color: var(--ink-2); font-size: 13px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; }
.aas-pager { display: flex; align-items: center; justify-content: center; gap: 10px; margin-top: 12px; font-size: 12.5px; color: var(--muted); }
.aas-pager button { border: 1px solid var(--line-strong); background: var(--surface); border-radius: 8px; padding: 4px 10px; font-size: 12px; color: var(--ink-2); }
.aas-pager button:hover:not(:disabled) { background: var(--brand-soft); border-color: #dcb3a5; color: var(--brand-deep); }
.aas-pager button:disabled { opacity: .42; cursor: not-allowed; }

/* 通知 */
.aas-toast {
  position: fixed; left: 50%; bottom: 34px; transform: translate(-50%, 12px); z-index: 2147483200;
  max-width: min(92vw, 460px); padding: 9px 16px; border-radius: 999px;
  background: #2b1e16; color: #fff8ee; font-size: 13px; box-shadow: 0 10px 28px rgba(30, 20, 12, .3);
  opacity: 0; pointer-events: none; transition: opacity .2s ease, transform .2s ease; text-align: center;
}
.aas-toast.is-show { opacity: 1; transform: translate(-50%, 0); }
.aas-toast.is-error { background: #7c271f; }

@keyframes aas-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes aas-rise { from { opacity: 0; transform: translateY(10px) scale(.992); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes aas-spin { to { transform: rotate(360deg); } }
@keyframes aas-pulse { 0%, 100% { opacity: .45; } 50% { opacity: 1; } }

@media (max-width: 980px) {
  .aas-adv-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .aas-empty { grid-template-columns: 1fr; }
}
@media (max-width: 820px) {
  .aas-filter-grid { grid-template-columns: 1fr; }
  .aas-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .aas-overview-grid { grid-template-columns: 1fr; }
  .aas-bar-row { grid-template-columns: minmax(0, 120px) minmax(0, 1fr) auto; }
}
@media (max-width: 680px) {
  .aas-overlay { padding: 0; align-items: stretch; }
  .aas-panel { width: 100vw; height: 100dvh; max-width: 100vw; max-height: 100dvh; border-radius: 0; border: 0; }
  .aas-header { padding: 12px 14px 11px; gap: 8px; }
  .aas-seal-lg { width: 34px; height: 34px; font-size: 20px; border-radius: 10px; }
  .aas-brand { gap: 9px; }
  .aas-brand h1 { font-size: 19px; }
  .aas-brand p { display: none; }
  .aas-version { display: none; }
  .aas-body { padding: 14px 12px 22px; }
  .aas-footer { padding: 8px 14px; font-size: 11px; gap: 2px 10px; }
  .aas-query { padding: 14px 12px 13px; border-radius: 13px; }
  .aas-filter-grid { margin-top: 12px; gap: 11px; }
  .aas-adv-grid { grid-template-columns: 1fr; }
  .aas-actions { gap: 8px; }
  .aas-primary-btn { flex: 1 1 150px; padding-left: 14px; padding-right: 14px; }
  .aas-status { flex-basis: 100%; order: 3; font-size: 12px; }
  .aas-results { margin-top: 14px; }
  .aas-thread-title { font-size: 17px; }
  .aas-cards { gap: 8px; }
  .aas-card { padding: 10px 11px; }
  .aas-card-num { font-size: 23px; }
  .aas-tabs { flex-basis: 100%; margin: 0 -4px; padding: 0 4px; flex-wrap: wrap; overflow-x: visible; }
  .aas-tab { padding: 7px 7px 8px; font-size: 12px; }
  .aas-tabs-row { gap: 2px; }
  .aas-export-row { width: 100%; padding: 2px 0 8px; }
  .aas-project-head { flex-direction: column; gap: 6px; }
  .aas-project-meta { align-self: flex-start; }
  .aas-event-row { grid-template-columns: 44px minmax(0, 1fr); }
  .aas-candidate-grid { grid-template-columns: 1fr; }
  .aas-kv { grid-template-columns: 78px minmax(0, 1fr); }
  .aas-launcher { right: 12px; bottom: 16px; padding: 7px 12px 7px 8px; }
  .aas-empty { gap: 10px; }
  .aas-empty-card { padding: 14px; }
  .aas-empty-card h2 { font-size: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .aas-root *, .aas-root *::before, .aas-root *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; scroll-behavior: auto !important; }
}
`;

  // src/userscript/app.js
  var STORAGE_KEY = "nga-anjia-stats.form.v1";
  var LAUNCHER_ICON = '<span class="aas-seal">安</span>';
  var SEARCH_ICON = '<span class="aas-btn-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.6-3.6"></path></svg></span>';
  var TEMPLATE = `
<button class="aas-launcher" id="aas-launcher" type="button" aria-label="打开 NGA 安价统计" title="NGA 安价统计">
  ${LAUNCHER_ICON}<span class="aas-launcher-dot" aria-hidden="true"></span><span class="aas-launcher-text">安价统计</span>
</button>
<div class="aas-overlay" id="aas-overlay" hidden>
  <section class="aas-panel" id="aas-panel" role="dialog" aria-modal="true" aria-labelledby="aas-title" tabindex="-1">
    <header class="aas-header">
      <div class="aas-brand">
        <span class="aas-seal aas-seal-lg" aria-hidden="true">安</span>
        <div>
          <h1 id="aas-title">NGA 安价统计</h1>
          <p>把散落在楼层里的安价，收拢成一份可核对的报告</p>
        </div>
      </div>
      <div class="aas-header-actions">
        <span class="aas-version">v${VERSION}</span>
        <button class="aas-icon-btn" id="aas-close" type="button" aria-label="关闭面板" title="关闭（Esc）">×</button>
      </div>
    </header>
    <div class="aas-body" id="aas-body">
      <form class="aas-query" id="aas-form" novalidate autocomplete="off">
        <div class="aas-field aas-field-thread">
          <label for="aas-thread">帖子地址或 ID</label>
          <div class="aas-input-row">
            <input id="aas-thread" name="thread" type="text" spellcheck="false" placeholder="https://bbs.nga.cn/read.php?tid=… 或 43408629" aria-describedby="aas-thread-error" />
            <button type="button" class="aas-ghost-btn" id="aas-use-current" hidden>使用当前帖</button>
          </div>
          <p class="aas-error" id="aas-thread-error" hidden></p>
        </div>
        <div class="aas-filter-grid">
          <fieldset class="aas-fieldset">
            <legend>楼层范围</legend>
            <div class="aas-range-row">
              <input id="aas-floor-from" inputmode="numeric" type="text" placeholder="起始（0 为主楼）" aria-label="起始楼层" />
              <span class="aas-range-dash" aria-hidden="true">—</span>
              <input id="aas-floor-to" inputmode="numeric" type="text" placeholder="结束（留空到末楼）" aria-label="结束楼层" />
            </div>
            <p class="aas-error" id="aas-floor-error" hidden></p>
          </fieldset>
          <fieldset class="aas-fieldset">
            <legend>时间范围 <span class="aas-hint-inline">北京时间 UTC+8</span></legend>
            <div class="aas-range-row">
              <input id="aas-time-from" type="datetime-local" aria-label="起始时间（北京时间）" />
              <span class="aas-range-dash" aria-hidden="true">—</span>
              <input id="aas-time-to" type="datetime-local" aria-label="结束时间（北京时间）" />
            </div>
            <p class="aas-error" id="aas-time-error" hidden></p>
          </fieldset>
        </div>
        <details class="aas-advanced" id="aas-advanced">
          <summary>高级设置 <span class="aas-summary-note">结果识别、去重、匹配规则、网络限制</span></summary>
          <div class="aas-advanced-body">
            <div class="aas-adv-grid">
              <div class="aas-field">
                <label for="aas-host-uid">楼主 / 结果发布者 UID</label>
                <input id="aas-host-uid" type="text" inputmode="numeric" placeholder="留空自动识别帖子作者" />
                <p class="aas-help">多个 UID 用逗号分隔；填写后将替换自动识别结果。</p>
              </div>
              <div class="aas-field">
                <label for="aas-result-authors">结果识别范围</label>
                <select id="aas-result-authors">
                  <option value="host">仅识别楼主发布的结果（推荐）</option>
                  <option value="all">识别所有回复中的结果</option>
                  <option value="none">关闭结果识别</option>
                </select>
                <p class="aas-help">关闭后仅统计安价，不解析结果楼。</p>
              </div>
              <div class="aas-field">
                <label for="aas-match-mode">匹配模式</label>
                <select id="aas-match-mode">
                  <option value="standard">标准（“安价：”及“安价人物/装备”等类别写法）</option>
                  <option value="strict">严格（仅“安价：”式触发）</option>
                  <option value="custom">自定义正则</option>
                </select>
                <p class="aas-help">标准模式兼容角色、装备、道具等常见变体。</p>
              </div>
              <div class="aas-field aas-field-custom" id="aas-custom-pattern-field" hidden>
                <label for="aas-custom-pattern">自定义触发正则</label>
                <input id="aas-custom-pattern" type="text" spellcheck="false" placeholder="例如：安价[：:]\\s*(.+)$" />
                <p class="aas-help">第一个捕获组作为安价内容；无捕获组时取整个匹配。可写 /pattern/i 形式。</p>
              </div>
              <div class="aas-field">
                <label for="aas-max-pages">最大读取页数</label>
                <input id="aas-max-pages" type="number" min="1" max="5000" step="1" />
                <p class="aas-help">范围超过上限时会停止并提示，避免误扫超大帖子。</p>
              </div>
              <div class="aas-field">
                <label for="aas-request-delay">请求间隔（毫秒）</label>
                <input id="aas-request-delay" type="number" min="150" max="5000" step="50" />
                <p class="aas-help">默认 300ms；调小会加快读取但增加 NGA 限流风险。</p>
              </div>
            </div>
            <div class="aas-check-row">
              <label class="aas-check"><input id="aas-include-op" type="checkbox" /><span>统计主楼（第 0 楼）发布的安价</span></label>
              <label class="aas-check"><input id="aas-dedupe" type="checkbox" /><span>同一参与者重复提交同一安价项目时只计一次</span></label>
              <button type="button" class="aas-link-btn" id="aas-reset-advanced">恢复默认高级设置</button>
            </div>
          </div>
        </details>
        <div class="aas-actions">
          <button type="submit" class="aas-primary-btn" id="aas-start">${SEARCH_ICON}<span class="aas-btn-label">开始统计</span></button>
          <button type="button" class="aas-ghost-btn aas-cancel-btn" id="aas-cancel" hidden>取消本次统计</button>
          <p class="aas-status" id="aas-status" role="status" aria-live="polite">输入帖子后开始统计；只读取帖子正文，不会修改或回复帖子。</p>
        </div>
        <div class="aas-progress" id="aas-progress" hidden>
          <div class="aas-progress-track" id="aas-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="aas-progress-bar" id="aas-progress-bar"></div></div>
          <span class="aas-progress-text" id="aas-progress-text"></span>
        </div>
      </form>
      <div class="aas-message" id="aas-message" role="alert" hidden></div>
      <div class="aas-empty" id="aas-empty">
        <section class="aas-empty-card">
          <h2>三步得到一份可核对的报告</h2>
          <ol class="aas-steps">
            <li><div><strong>粘贴帖子地址或 TID</strong><br>当前页可点“使用当前帖”。支持 bbs.nga.cn、ngabbs.com、nga.178.com 等 NGA 域名。</div></li>
            <li><div><strong>按需筛选</strong><br>填写楼层范围或时间范围（按 NGA 显示的北京时间）；需要时展开“高级设置”调整结果识别范围、去重与匹配模式。</div></li>
            <li><div><strong>开始统计并导出</strong><br>查看参与者、安价项目、结果与异常清单，复制 Markdown 报告，或下载 Markdown / CSV / JSON。</div></li>
          </ol>
        </section>
        <section class="aas-empty-card">
          <h2>识别口径速览</h2>
          <ul class="aas-rule-list">
            <li><strong>会计入</strong>：<span class="aas-code">安价：内容</span>、<span class="aas-code">第一个安价：内容</span>、<span class="aas-code">强化安价：内容</span>、<span class="aas-code">安价人物/装备/道具</span> 等类别写法。</li>
            <li><strong>不会计入</strong>：引用块和代码块里的文字、讨论性句子（如“我觉得没必要安价”）、空内容或占位符（如“安价：？”）。</li>
            <li><strong>结果识别</strong>：<span class="aas-code">安价结果：xxx</span>、<span class="aas-code">抽中：xxx</span>、<span class="aas-code">最终抽中：xxx</span>；<span class="aas-code">[dice]</span> 加编号候选会记为候选池，不猜测骰点值。</li>
            <li><strong>重复与缺失</strong>：同一参与者重复提交同一安价项目只计 1 次并列出重复来源；缺失楼层、缺失时间/作者与无效占位都会单独提示。</li>
          </ul>
        </section>
      </div>
      <div class="aas-results" id="aas-results" hidden></div>
    </div>
    <footer class="aas-footer">
      <span id="aas-footer-info">只读统计 · 数据仅在本机处理 · 时间均为北京时间</span>
      <span>${PRODUCT_NAME} v${VERSION}</span>
    </footer>
  </section>
</div>`;
  function currentThreadUrl() {
    try {
      const loc = window.location;
      if (!/\/read\.php$/i.test(loc.pathname)) return "";
      const params = new URLSearchParams(loc.search);
      const tid = params.get("tid");
      if (!tid || !/^\d+$/u.test(tid) || Number(tid) <= 0) return "";
      return `${loc.origin}${loc.pathname}?tid=${tid}`;
    } catch {
      return "";
    }
  }
  function makeStorage() {
    const getRaw = (key) => {
      try {
        if (typeof GM_getValue === "function") {
          const val = GM_getValue(key, void 0);
          if (val !== void 0 && val !== null) return val;
        }
      } catch {
      }
      try {
        return window.localStorage.getItem(key);
      } catch {
        return null;
      }
    };
    const setRaw = (key, value) => {
      try {
        if (typeof GM_setValue === "function") GM_setValue(key, value);
      } catch {
      }
      try {
        window.localStorage.setItem(key, value);
      } catch {
      }
    };
    return {
      loadForm() {
        const raw = getRaw(STORAGE_KEY);
        if (!raw) return null;
        try {
          const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
          return parsed && typeof parsed === "object" ? parsed : null;
        } catch {
          return null;
        }
      },
      saveForm(values) {
        setRaw(STORAGE_KEY, JSON.stringify(values));
      }
    };
  }
  function sanitizeForm(raw) {
    const out = { ...FORM_DEFAULTS };
    if (!raw || typeof raw !== "object") return out;
    for (const key of Object.keys(FORM_DEFAULTS)) {
      if (raw[key] === void 0 || raw[key] === null) continue;
      if (typeof FORM_DEFAULTS[key] === "boolean") out[key] = Boolean(raw[key]);
      else out[key] = String(raw[key]);
    }
    if (!["standard", "strict", "custom"].includes(out.matchMode)) out.matchMode = "standard";
    if (!["host", "all", "none"].includes(out.resultAuthors)) out.resultAuthors = "host";
    if (out.timeFrom && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(out.timeFrom)) out.timeFrom = "";
    if (out.timeTo && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(out.timeTo)) out.timeTo = "";
    return out;
  }
  function h(tag, attrs = null, ...children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        if (value === void 0 || value === null || value === false) continue;
        if (key === "class") node.className = value;
        else if (key === "text") node.textContent = value;
        else if (key === "value") node.value = value;
        else if (key === "checked") node.checked = Boolean(value);
        else if (key === "open") node.open = Boolean(value);
        else if (key === "disabled") node.disabled = Boolean(value);
        else if (key === "selected") node.selected = Boolean(value);
        else if (key === "dataset") Object.assign(node.dataset, value);
        else if (key.startsWith("on") && typeof value === "function") node.addEventListener(key.slice(2).toLowerCase(), value);
        else if (value === true) node.setAttribute(key, "");
        else node.setAttribute(key, String(value));
      }
    }
    const append = (child) => {
      if (child === null || child === void 0 || child === false) return;
      if (Array.isArray(child)) child.forEach(append);
      else if (child instanceof Node) node.appendChild(child);
      else node.appendChild(document.createTextNode(String(child)));
    };
    for (const child of children) append(child);
    return node;
  }
  function clampPage(page, totalPages) {
    if (!Number.isFinite(page) || page < 1) return 1;
    return Math.min(page, Math.max(1, totalPages));
  }
  function modeLabel(report) {
    const mode = report.meta.config.matchMode;
    if (mode === "custom") return `自定义正则 ${report.meta.config.customPattern}`;
    return mode === "strict" ? "严格模式" : "标准模式";
  }
  function resultAuthorLabel(mode) {
    if (mode === "all") return "所有回复";
    if (mode === "none") return "已关闭";
    return "仅楼主";
  }
  function mountAnjiaStats(options = {}) {
    const host = document.getElementById("nga-anjia-stats-host");
    if (host && host.__aasMounted) return host.__aasMounted;
    const container = document.createElement("div");
    container.id = "nga-anjia-stats-host";
    const shadow = container.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = STYLES;
    shadow.appendChild(style);
    const root = document.createElement("div");
    root.className = "aas-root";
    root.innerHTML = TEMPLATE;
    shadow.appendChild(root);
    (document.body || document.documentElement).appendChild(container);
    const $ = (sel) => root.querySelector(sel);
    const launcher = $("#aas-launcher");
    const overlay = $("#aas-overlay");
    const panel = $("#aas-panel");
    const bodyEl = $("#aas-body");
    const closeBtn = $("#aas-close");
    const form = $("#aas-form");
    const threadInput = $("#aas-thread");
    const useCurrentBtn = $("#aas-use-current");
    const threadError = $("#aas-thread-error");
    const floorFromInput = $("#aas-floor-from");
    const floorToInput = $("#aas-floor-to");
    const floorError = $("#aas-floor-error");
    const timeFromInput = $("#aas-time-from");
    const timeToInput = $("#aas-time-to");
    const timeError = $("#aas-time-error");
    const advanced = $("#aas-advanced");
    const hostUidInput = $("#aas-host-uid");
    const resultAuthorsSelect = $("#aas-result-authors");
    const matchModeSelect = $("#aas-match-mode");
    const customField = $("#aas-custom-pattern-field");
    const customPatternInput = $("#aas-custom-pattern");
    const maxPagesInput = $("#aas-max-pages");
    const requestDelayInput = $("#aas-request-delay");
    const includeOpCheckbox = $("#aas-include-op");
    const dedupeCheckbox = $("#aas-dedupe");
    const resetAdvancedBtn = $("#aas-reset-advanced");
    const startBtn = $("#aas-start");
    const startLabel = startBtn.querySelector(".aas-btn-label");
    const cancelBtn = $("#aas-cancel");
    const statusEl = $("#aas-status");
    const progressEl = $("#aas-progress");
    const progressTrack = $("#aas-progress-track");
    const progressBar = $("#aas-progress-bar");
    const progressText = $("#aas-progress-text");
    const messageEl = $("#aas-message");
    const emptyEl = $("#aas-empty");
    const resultsEl = $("#aas-results");
    const toastEl = h("div", { class: "aas-toast", role: "status", "aria-live": "polite" });
    root.appendChild(toastEl);
    const storage = makeStorage();
    const currentUrl = currentThreadUrl();
    const initial = sanitizeForm(storage.loadForm());
    if (currentUrl) initial.thread = currentUrl;
    const state = {
      report: null,
      activeTab: "overview",
      running: false,
      abortController: null,
      runSeq: 0,
      projectSearch: "",
      projectPage: 1,
      detailSearch: "",
      detailPage: 1,
      detailWonOnly: false,
      toastTimer: null,
      panelOpen: false,
      focusSearch: false
    };
    function applyForm(values) {
      threadInput.value = values.thread || "";
      floorFromInput.value = values.floorFrom || "";
      floorToInput.value = values.floorTo || "";
      timeFromInput.value = values.timeFrom || "";
      timeToInput.value = values.timeTo || "";
      hostUidInput.value = values.hostUid || "";
      resultAuthorsSelect.value = values.resultAuthors || "host";
      matchModeSelect.value = values.matchMode || "standard";
      customPatternInput.value = values.customPattern || "";
      maxPagesInput.value = values.maxPages === "" ? "" : String(values.maxPages ?? DEFAULT_CONFIG.maxPages);
      requestDelayInput.value = values.requestDelayMs === "" ? "" : String(values.requestDelayMs ?? DEFAULT_CONFIG.requestDelayMs);
      includeOpCheckbox.checked = values.includeOp !== false;
      dedupeCheckbox.checked = values.dedupe !== false;
      syncCustomField();
    }
    function readForm() {
      return {
        thread: threadInput.value.trim(),
        floorFrom: floorFromInput.value.trim(),
        floorTo: floorToInput.value.trim(),
        timeFrom: timeFromInput.value,
        timeTo: timeToInput.value,
        includeOp: includeOpCheckbox.checked,
        hostUid: hostUidInput.value.trim(),
        resultAuthors: resultAuthorsSelect.value,
        dedupe: dedupeCheckbox.checked,
        matchMode: matchModeSelect.value,
        customPattern: customPatternInput.value.trim(),
        maxPages: maxPagesInput.value,
        requestDelayMs: requestDelayInput.value
      };
    }
    function persistForm() {
      storage.saveForm(readForm());
    }
    function syncCustomField() {
      customField.hidden = matchModeSelect.value !== "custom";
    }
    if (currentUrl) useCurrentBtn.hidden = false;
    applyForm(initial);
    function showToast(message, { error = false } = {}) {
      if (state.toastTimer) clearTimeout(state.toastTimer);
      toastEl.textContent = message;
      toastEl.className = `aas-toast is-show${error ? " is-error" : ""}`;
      state.toastTimer = setTimeout(() => {
        toastEl.className = "aas-toast";
        state.toastTimer = null;
      }, 2400);
    }
    function setStatus(message, tone = "") {
      statusEl.textContent = message;
      statusEl.className = `aas-status${tone === "error" ? " is-error" : tone === "success" ? " is-success" : ""}`;
    }
    function showMessage(message) {
      if (!message) {
        messageEl.hidden = true;
        messageEl.textContent = "";
        return;
      }
      messageEl.textContent = message;
      messageEl.hidden = false;
    }
    function clearErrors() {
      showMessage("");
      for (const [input, box] of [[threadInput, threadError], [floorFromInput, floorError], [floorToInput, floorError], [timeFromInput, timeError], [timeToInput, timeError], [hostUidInput, null], [customPatternInput, null], [maxPagesInput, null], [requestDelayInput, null]]) {
        input.classList.remove("aas-invalid");
        input.removeAttribute("aria-invalid");
        if (box) {
          box.hidden = true;
          box.textContent = "";
        }
      }
    }
    function fieldError(box, message, inputs) {
      box.textContent = message;
      box.hidden = false;
      for (const input of inputs) {
        input.classList.add("aas-invalid");
        input.setAttribute("aria-invalid", "true");
      }
    }
    function setFormDisabled(disabled) {
      for (const control of form.querySelectorAll("input, select, button")) {
        if (control === cancelBtn) continue;
        control.disabled = disabled;
      }
    }
    function updateRunningUi() {
      launcher.classList.toggle("is-busy", state.running);
      startBtn.disabled = state.running;
      startBtn.classList.toggle("is-loading", state.running);
      startLabel.textContent = state.running ? "统计中…" : "开始统计";
      cancelBtn.hidden = !state.running;
      cancelBtn.disabled = !state.running;
      setFormDisabled(state.running);
      if (state.running) launcher.title = "NGA 安价统计（正在统计…）";
      else launcher.title = "NGA 安价统计";
    }
    function setProgress(percent, text) {
      if (percent === null || percent === void 0) {
        progressBar.style.width = "8%";
        progressTrack.setAttribute("aria-valuenow", "0");
        progressBar.style.opacity = "0.55";
      } else {
        const clamped = Math.max(0, Math.min(100, Math.round(percent)));
        progressBar.style.width = `${clamped}%`;
        progressBar.style.opacity = "1";
        progressTrack.setAttribute("aria-valuenow", String(clamped));
      }
      progressText.textContent = text || "";
    }
    function openPanel() {
      overlay.hidden = false;
      state.panelOpen = true;
      bodyEl.scrollTop = 0;
      try {
        panel.focus({ preventScroll: true });
      } catch {
      }
    }
    function closePanel() {
      overlay.hidden = true;
      state.panelOpen = false;
      launcher.focus({ preventScroll: true });
    }
    function downloadFile(filename, content, mime) {
      const blob = new Blob([content], { type: mime });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.style.display = "none";
      (document.body || document.documentElement).appendChild(a);
      a.click();
      setTimeout(() => {
        try {
          a.remove();
        } catch {
        }
        URL.revokeObjectURL(url);
      }, 1500);
    }
    async function copyText(text) {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          await navigator.clipboard.writeText(text);
          return true;
        }
      } catch {
      }
      try {
        if (typeof GM_setClipboard === "function") {
          GM_setClipboard(text, "text");
          return true;
        }
      } catch {
      }
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
        (document.body || document.documentElement).appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
    async function onCopyReport() {
      if (!state.report) return;
      const ok = await copyText(renderMarkdown(state.report));
      showToast(ok ? "已复制 Markdown 报告" : "复制失败，请改用“Markdown”下载", { error: !ok });
    }
    function floorLink(report, item, label) {
      const href = buildFloorUrl(report, item);
      return h("a", { class: "aas-floor-link", href, target: "_blank", rel: "noopener noreferrer", title: "在原帖中打开" }, label);
    }
    function badge(text, kind) {
      return h("span", { class: `aas-badge is-${kind}` }, text);
    }
    function emptyState(title, detail) {
      return h("div", { class: "aas-empty-state" }, h("strong", { text: title }), detail ? h("span", { text: detail }) : null);
    }
    function renderPager(page, totalPages, onChange) {
      if (totalPages <= 1) return null;
      return h(
        "div",
        { class: "aas-pager" },
        h("button", { type: "button", disabled: page <= 1, onClick: () => onChange(page - 1) }, "上一页"),
        h("span", { text: `第 ${page} / ${totalPages} 页` }),
        h("button", { type: "button", disabled: page >= totalPages, onClick: () => onChange(page + 1) }, "下一页")
      );
    }
    function renderResultHeader(report) {
      const { meta, stats } = report;
      const threadUrl = meta.thread.url;
      const title = h(
        "h2",
        { class: "aas-thread-title" },
        h("a", { href: threadUrl, target: "_blank", rel: "noopener noreferrer", title: "打开原帖" }, meta.thread.title)
      );
      const pagesUsed = meta.scan.pagesUsed || [];
      const pagesChip = pagesUsed.length ? `扫描第 ${pagesUsed[0]}${pagesUsed.length > 1 ? `–${pagesUsed[pagesUsed.length - 1]}` : ""} 页 / 共 ${stats.totalPages} 页` : `未扫描页面 / 共 ${stats.totalPages} 页`;
      const chips = h(
        "div",
        { class: "aas-chips" },
        h("span", { class: "aas-chip is-brand" }, `TID ${meta.thread.tid}`),
        h("span", { class: "aas-chip" }, meta.query.scope.floorText),
        h("span", { class: "aas-chip" }, meta.query.scope.timeText === "不限时间" ? "不限时间" : `时间：${meta.query.scope.timeText}`),
        h("span", { class: "aas-chip" }, pagesChip),
        h("span", { class: "aas-chip" }, `识别：${modeLabel(report)}`),
        h("span", { class: "aas-chip" }, `结果来源：${resultAuthorLabel(meta.config.resultAuthors)}`)
      );
      const wrap = [title];
      if (meta.query.timeFrom !== null || meta.query.timeTo !== null) {
        wrap.push(h("div", { class: "aas-chips" }, h("span", { class: "aas-chip is-amber" }, "时间均按北京时间 UTC+8 解释与显示")));
      }
      wrap.push(chips);
      if (report.anomalies.outOfRange) {
        wrap.push(h("div", { class: "aas-warn-banner", text: report.anomalies.outOfRange.message }));
      } else if (stats.pagesScanned === 0 && report.anomalies.notes.length) {
        wrap.push(h("div", { class: "aas-warn-banner", text: report.anomalies.notes.join(" ") }));
      } else if (meta.scan.stoppedByTime) {
        wrap.push(h("div", { class: "aas-warn-banner", text: `已按时间上限提前停止：只扫描了前 ${stats.pagesScanned} 页，后续页面未读取。` }));
      }
      const topParticipant = report.participants[0];
      const topItem = report.items[0];
      const cards = h(
        "div",
        { class: "aas-cards" },
        h(
          "div",
          { class: "aas-card is-brand" },
          h("span", { class: "aas-card-label", text: "有效安价" }),
          h("span", { class: "aas-card-num", text: String(stats.validSubmissions) }),
          h("span", { class: "aas-card-sub", text: `去重 ${stats.duplicatesDropped} 条 · 无效 ${stats.invalidSubmissionCount} 条` })
        ),
        h(
          "div",
          { class: "aas-card" },
          h("span", { class: "aas-card-label", text: "参与者" }),
          h("span", { class: "aas-card-num", text: String(stats.participantCount) }),
          h("span", { class: "aas-card-sub", text: topParticipant ? `最多：${topParticipant.name}（${topParticipant.count} 次）` : "暂无有效提交" })
        ),
        h(
          "div",
          { class: "aas-card" },
          h("span", { class: "aas-card-label", text: "安价项目" }),
          h("span", { class: "aas-card-num", text: String(stats.itemCount) }),
          h("span", { class: "aas-card-sub", text: topItem ? `最高频：${topItem.label}（${topItem.count} 次）` : "暂无有效项目" })
        ),
        h(
          "div",
          { class: "aas-card is-jade" },
          h("span", { class: "aas-card-label", text: "结果记录" }),
          h("span", { class: "aas-card-num", text: String(stats.resultEventCount) }),
          h("span", { class: "aas-card-sub", text: stats.resultEventCount ? `明确中选 ${stats.resolvedResultCount} · 候选池 ${stats.unresolvedResultCount}` : "未识别到结果楼" })
        )
      );
      return h("div", { class: "aas-result-head" }, ...wrap, cards);
    }
    function renderOverview(report) {
      const { meta, stats, anomalies, participants, items, results } = report;
      const avg = stats.participantCount ? (stats.validSubmissions / stats.participantCount).toFixed(1) : "0.0";
      const topItem = items[0];
      const topItemContributors = topItem ? new Set(topItem.submissions.map((s) => s.participantKey)).size : 0;
      const findings = [
        `有效安价 ${stats.validSubmissions} 条，来自 ${stats.participantCount} 位参与者，归并为 ${stats.itemCount} 个项目。`,
        participants[0] ? `人均有效安价 ${avg} 条；提交最多的是 ${participants[0].name}（${participants[0].count} 次，占 ${participants[0].shareText}）。` : "当前范围内没有识别到有效安价提交。",
        topItem ? `最受青睐的项目是「${topItem.label}」，共 ${topItem.count} 次提交，来自 ${topItemContributors} 位参与者。` : "暂无可排序的安价项目。",
        stats.resultEventCount ? `结果记录 ${stats.resultEventCount} 条：已明确中选 ${stats.resolvedResultCount} 条，仅候选池 ${stats.unresolvedResultCount} 条；中选文本匹配到安价项目 ${stats.matchedWinnerCount}/${stats.winnerCount} 条。` : "未识别到结果记录；如楼主使用“抽中：xxx”“安价结果：xxx”等格式，可重新统计。",
        stats.duplicateSubmissionCount || stats.invalidSubmissionCount || stats.missingFloorCount ? `异常：重复安价 ${stats.duplicateSubmissionCount} 条（已去重 ${stats.duplicatesDropped} 条），无效/占位 ${stats.invalidSubmissionCount} 条，缺失楼层 ${stats.missingFloorCount} 个。` : "未发现重复、无效或缺失楼层。"
      ];
      for (const note of anomalies.notes) findings.push(`提示：${note}`);
      const scopeKv = h(
        "dl",
        { class: "aas-kv" },
        h("dt", { text: "楼层范围" }),
        h("dd", { text: meta.query.scope.floorText }),
        h("dt", { text: "时间范围" }),
        h("dd", { text: `${meta.query.scope.timeText}${meta.query.scope.timeText === "不限时间" ? "" : "（北京时间）"}` }),
        h("dt", { text: "实际扫描" }),
        h("dd", { text: `${stats.pagesScanned} 页 / 共 ${stats.totalPages} 页 · ${stats.scannedReplies} 条回复` }),
        h("dt", { text: "实际时间" }),
        h("dd", { text: meta.timeRangeActual.fromText === "—" ? "无有效时间" : `${meta.timeRangeActual.fromText} 至 ${meta.timeRangeActual.toText}` }),
        h("dt", { text: "匹配规则" }),
        h("dd", { text: modeLabel(report) }),
        h("dt", { text: "重复处理" }),
        h("dd", { text: meta.config.dedupe ? "同一参与者同一项目只计一次" : "关闭去重，重复项保留并计数" }),
        h("dt", { text: "主楼安价" }),
        h("dd", { text: meta.config.includeOp ? "计入第 0 楼发布的安价" : "不计入第 0 楼发布的安价" }),
        h("dt", { text: "结果来源" }),
        h("dd", { text: `${resultAuthorLabel(meta.config.resultAuthors)}${meta.config.resultAuthors === "host" && meta.config.hostUidsResolved.length ? `（UID ${meta.config.hostUidsResolved.join("、")}）` : ""}` })
      );
      const topParticipants = participants.slice(0, 5);
      const maxP = topParticipants[0]?.count || 1;
      const barsP = topParticipants.length ? h("div", { class: "aas-bar-list" }, topParticipants.map((p) => h(
        "div",
        { class: "aas-bar-row" },
        h("span", { class: "aas-bar-label", text: p.name, title: p.name }),
        h("span", { class: "aas-bar-track" }, h("span", { class: "aas-bar-fill", style: `width:${Math.max(4, Math.round(p.count / maxP * 100))}%` })),
        h("span", { class: "aas-bar-val", text: `${p.count} 次 · ${p.shareText}` })
      ))) : emptyState("暂无参与者", "识别到有效安价后，这里会显示提交次数最多的参与者。");
      const topItems = items.slice(0, 5);
      const maxI = topItems[0]?.count || 1;
      const barsI = topItems.length ? h("div", { class: "aas-bar-list" }, topItems.map((it) => h(
        "div",
        { class: "aas-bar-row is-item" },
        h("span", { class: "aas-bar-label", text: `#${it.index} ${it.label}`, title: it.label }),
        h("span", { class: "aas-bar-track" }, h("span", { class: "aas-bar-fill", style: `width:${Math.max(4, Math.round(it.count / maxI * 100))}%` })),
        h("span", { class: "aas-bar-val", text: `${it.count} 次${it.won ? " · 中选" : ""}` })
      ))) : emptyState("暂无安价项目", "识别到有效安价后，这里会显示出现次数最多的项目。");
      return h(
        "div",
        { class: "aas-overview-grid" },
        h("section", { class: "aas-panel-card" }, h("h3", { class: "aas-panel-title" }, "统计口径"), scopeKv),
        h("section", { class: "aas-panel-card" }, h("h3", { class: "aas-panel-title" }, "关键发现"), h("ul", { class: "aas-findings" }, findings.map((f) => h("li", { text: f })))),
        h("section", { class: "aas-panel-card" }, h("h3", { class: "aas-panel-title" }, "高频参与者 · 前 5"), barsP),
        h("section", { class: "aas-panel-card" }, h("h3", { class: "aas-panel-title" }, "高频安价项目 · 前 5"), barsI)
      );
    }
    function renderParticipants(report) {
      if (!report.participants.length) {
        return emptyState("暂无参与者数据", "当前范围内没有识别到有效安价提交。可以检查“匹配模式”，或到“异常”页查看无效与跳过原因。");
      }
      const rows = report.participants.map((p) => {
        const badges = [];
        if (p.isHost) badges.push(badge("楼主", "host"));
        if (p.nameUnresolved) badges.push(badge("用户名未返回", "warn"));
        const subParts = [];
        if (p.uid !== null && p.name !== `UID:${p.uid}`) subParts.push(`UID:${p.uid}`);
        if (p.duplicateCount) subParts.push(`重复 ${p.duplicateCount} 条${p.duplicateDroppedCount ? `（去重 ${p.duplicateDroppedCount}）` : ""}`);
        if (p.invalidCount) subParts.push(`无效 ${p.invalidCount} 条`);
        const chips = p.items.map((it) => h(
          "span",
          { class: `aas-mini-chip${it.won ? " is-won" : ""}` },
          floorLink(report, { floor: it.floor, pid: it.pid, page: it.page }, it.floor === 0 ? "#0 主楼" : `#${it.floor ?? "?"}`),
          h("span", { text: it.label, title: it.content }),
          it.won ? h("em", { text: "中选" }) : null
        ));
        return h(
          "tr",
          null,
          h("td", null, h("span", { class: `aas-rank${p.rank <= 3 ? " is-top" : ""}`, text: String(p.rank) })),
          h(
            "td",
            null,
            h(
              "div",
              { class: "aas-person" },
              h("span", { class: "aas-person-name" }, p.name, ...badges),
              subParts.length ? h("span", { class: "aas-person-sub", text: subParts.join(" · ") }) : null
            )
          ),
          h("td", { class: "is-num" }, String(p.count)),
          h("td", null, h(
            "div",
            { class: "aas-share" },
            h("span", { class: "aas-share-track" }, h("span", { class: "aas-share-fill", style: `width:${Math.max(2, Math.round(p.share * 100))}%` })),
            h("span", { text: p.shareText })
          )),
          h("td", null, h("div", { class: "aas-chiplist" }, chips))
        );
      });
      return h(
        "div",
        { class: "aas-table-wrap" },
        h(
          "table",
          null,
          h("thead", null, h(
            "tr",
            null,
            h("th", { class: "is-num" }, "排名"),
            h("th", null, "参与者"),
            h("th", { class: "is-num" }, "次数"),
            h("th", null, "占比"),
            h("th", null, "安价项目（楼层）")
          )),
          h("tbody", null, rows)
        )
      );
    }
    function renderItems(report, panel2) {
      if (!report.items.length) {
        return emptyState("暂无安价项目", "当前范围内没有识别到有效安价。可以检查匹配模式，或放宽楼层与时间范围后重试。");
      }
      const q = state.projectSearch.trim().toLowerCase();
      const filtered = report.items.filter((item) => {
        if (!q) return true;
        if (`${item.index} ${item.label} ${item.content}`.toLowerCase().includes(q)) return true;
        return item.submissions.some((s) => `${s.participantName} ${s.uid ?? ""}`.toLowerCase().includes(q));
      });
      const pageSize = 10;
      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
      state.projectPage = clampPage(state.projectPage, totalPages);
      const pageItems = filtered.slice((state.projectPage - 1) * pageSize, state.projectPage * pageSize);
      const searchInput = h("input", {
        type: "text",
        placeholder: "搜索项目内容、参与者或序号…",
        value: state.projectSearch,
        "aria-label": "搜索安价项目",
        onInput: (e) => {
          state.projectSearch = e.target.value;
          state.projectPage = 1;
          state.focusSearch = true;
          refreshActiveTab();
        }
      });
      const toolbar = h(
        "div",
        { class: "aas-toolbar" },
        h("div", { class: "aas-search" }, searchInput),
        h("p", { class: "aas-toolbar-note", text: q ? `找到 ${filtered.length} / ${report.items.length} 个项目，按出现次数排序` : `共 ${report.items.length} 个项目，按出现次数排序` })
      );
      const list = h("div", { class: "aas-project-list" }, pageItems.map((item) => {
        const contentText = item.content.replace(/\r\n?/g, "\n").trim();
        const showContent = contentText !== item.label;
        const subChips = item.submissions.map((s) => h(
          "span",
          { class: "aas-mini-chip" },
          floorLink(report, s, s.floor === 0 ? "#0 主楼" : `#${s.floor ?? "?"}`),
          h("span", { text: s.participantName + (s.isHost ? "（楼主）" : "") })
        ));
        return h(
          "article",
          { class: `aas-project${item.won ? " is-won" : ""}` },
          h(
            "div",
            { class: "aas-project-head" },
            h("h3", { class: "aas-project-title" }, h("span", { class: "aas-project-index", text: `#${item.index}` }), item.label),
            h(
              "div",
              { class: "aas-project-meta" },
              badge(`${item.count} 次`, "brand"),
              item.won ? badge("中选", "won") : null
            )
          ),
          showContent ? h("div", { class: "aas-project-content", text: contentText }) : null,
          h(
            "div",
            { class: "aas-project-foot" },
            h("span", { text: "提交者：" }),
            ...subChips,
            item.winnerFloors && item.winnerFloors.length ? h("span", { class: "aas-project-foot-won" }, "中选于 ", ...item.winnerFloors.map((f) => floorLink(report, { floor: f, page: Math.floor(f / report.meta.thread.pageSize) + 1 }, `#${f}`))) : null
          )
        );
      }));
      return h("div", null, toolbar, list, renderPager(state.projectPage, totalPages, (next) => {
        state.projectPage = next;
        refreshActiveTab();
      }));
    }
    function renderResultsTab(report) {
      const events = report.results;
      const hints = report.anomalies.resultHints || [];
      const nodes = [];
      if (!events.length) {
        nodes.push(emptyState(
          "没有识别到明确的结果记录",
          "只识别楼主（或所选范围）正文中明确写出的结果，例如“抽中：xxx”“安价结果：xxx”“最终抽中：xxx”；带 [dice] 与编号候选的结算楼会记录为候选池，但不猜测骰点值。叙述性的“抽到了某人”不会被自动认定为结果。"
        ));
      }
      events.forEach((event, idx) => {
        const resolved = event.status === "resolved";
        const typeLabel = event.kind === "dice" ? "骰点 / 抽取候选池" : "结果发布";
        const winnersNode = [];
        if (event.winners && event.winners.length) {
          for (const winner of event.winners) {
            const children = [h("span", { class: "aas-winner-raw", text: winner.raw })];
            if (winner.matches && winner.matches.length) {
              for (const m of winner.matches) {
                const contributors = [];
                m.submissions.forEach((s, i) => {
                  if (i > 0) contributors.push("、");
                  contributors.push(`${s.participantName} `, floorLink(report, { floor: s.floor, page: null }, s.floor === 0 ? "#0 主楼" : `#${s.floor ?? "?"}`));
                });
                children.push(h(
                  "div",
                  null,
                  "→ ",
                  h("strong", { text: `#${m.itemIndex} ${m.itemLabel}` }),
                  `（${m.count} 次；提交者：`,
                  ...contributors,
                  "）"
                ));
              }
            } else {
              children.push(h("div", { text: "→ 未在本次统计范围内匹配到对应的安价项目" }));
            }
            winnersNode.push(h("li", null, ...children));
          }
        } else {
          winnersNode.push(h("li", { text: "未在正文中明确写出中选者。NGA 骰点值不会随接口正文返回，脚本不做猜测；请以原帖为准。" }));
        }
        let candidatesNode = null;
        if (event.candidates && event.candidates.length) {
          const details = h(
            "details",
            { class: "aas-cand-details", open: event.candidates.length <= 8 },
            h("summary", { text: `候选池（${event.candidates.length} 项）` }),
            h("ol", { class: "aas-candidate-grid" }, event.candidates.map((c) => h(
              "li",
              null,
              h("span", { class: "aas-candidate-num", text: `${c.index}.` }),
              h("span", { text: c.label })
            )))
          );
          candidatesNode = details;
        }
        nodes.push(h(
          "article",
          { class: `aas-event ${resolved ? "is-resolved" : "is-unresolved"}` },
          h(
            "div",
            { class: "aas-event-head" },
            h("h3", { class: "aas-event-title", text: `结果 #${idx + 1} · ${typeLabel}` }),
            badge(resolved ? "已识别中选" : "仅候选池", resolved ? "won" : "warn"),
            floorLink(report, event, event.floor === 0 ? "#0 主楼" : `#${event.floor ?? "?"}`),
            h("span", { class: "aas-event-meta", text: `${event.timeText} · ${event.authorName}${event.isHost ? "（楼主）" : ""}` })
          ),
          h(
            "dl",
            { class: "aas-event-row" },
            h("dt", { text: "中选" }),
            h("dd", null, h("ul", { class: "aas-winner-list" }, winnersNode)),
            ...event.linkedFromFloor !== null && event.linkedFromFloor !== void 0 ? [
              h("dt", { text: "标记来源" }),
              h("dd", null, "中选标记见 ", floorLink(report, { floor: event.linkedFromFloor, page: null }, `#${event.linkedFromFloor}`))
            ] : [],
            ...candidatesNode ? [h("dt", { text: "候选" }), h("dd", null, candidatesNode)] : []
          )
        ));
      });
      const wrap = h("div", { class: "aas-event-list" }, ...nodes);
      const container2 = h("div", null, wrap);
      if (hints.length) {
        container2.appendChild(h(
          "div",
          { class: "aas-hint-box" },
          h("strong", { text: `结果识别提示（${hints.length} 条）` }),
          h("ul", null, hints.map((hint) => h(
            "li",
            null,
            floorLink(report, hint, hint.floor === 0 ? "#0 主楼" : `#${hint.floor ?? "?"}`),
            ` ${hint.timeText}：${hint.reason}`
          )))
        ));
      }
      return container2;
    }
    function anomalyGroup(title, badgeKind, items, extraClass = "") {
      if (!items || !items.length) return null;
      return h(
        "section",
        { class: `aas-anomaly-group ${extraClass}`.trim() },
        h("h3", null, title, badge(String(items.length), badgeKind)),
        h("ul", { class: "aas-anomaly-items" }, items)
      );
    }
    function renderAnomalies(report) {
      const a = report.anomalies;
      const groups = [];
      if (a.notes && a.notes.length) {
        groups.push(anomalyGroup("说明与提示", "host", a.notes.map((note) => h("li", { text: note })), "is-note"));
      }
      if (a.duplicateSubmissions.length) {
        groups.push(anomalyGroup(
          `重复安价（已去重 ${report.stats.duplicatesDropped} 条）`,
          "warn",
          a.duplicateSubmissions.map((dup) => h(
            "li",
            null,
            floorLink(report, dup, dup.floor === 0 ? "#0 主楼" : `#${dup.floor ?? "?"}`),
            ` ${dup.participantName}：「${dup.label}」与 `,
            floorLink(report, { floor: dup.duplicateOfFloor, pid: dup.duplicateOfPid, page: null }, `#${dup.duplicateOfFloor ?? "?"}`),
            ` 属于同一安价项目（${dup.dropped ? "已去重，不重复计数" : "去重已关闭，保留并计数"}）。`
          ))
        ));
      }
      if (a.invalidSubmissions.length) {
        groups.push(anomalyGroup(
          "无效或占位安价（不计入统计）",
          "danger",
          a.invalidSubmissions.map((inv) => h(
            "li",
            null,
            floorLink(report, inv, inv.floor === 0 ? "#0 主楼" : `#${inv.floor ?? "?"}`),
            ` ${inv.participantName}：${inv.reason}${inv.content ? `（内容：“${inv.content}”）` : ""}`
          ))
        ));
      }
      if (a.missingFloors.length) {
        groups.push(anomalyGroup(
          `缺失楼层（${a.missingFloors.length} 个）`,
          "warn",
          [
            h("li", { text: `缺失楼层号：${a.missingFloorRanges.join("、")}` }),
            h("li", { text: "可能被抽楼、审核或权限隐藏，NGA 接口不会返回这些楼层的正文，无法统计其中的安价。" })
          ]
        ));
      }
      if (a.duplicateRecords.length) {
        groups.push(anomalyGroup(
          "重复读取记录（已保留首次记录）",
          "warn",
          a.duplicateRecords.map((dup) => h("li", { text: `第 ${dup.page} 页 ${dup.floor === null ? "楼层未知" : `第 ${dup.floor} 楼`}：${dup.reason}（首次读取自第 ${dup.duplicateOfPage} 页）。` }))
        ));
      }
      if (a.missingTime.length) {
        groups.push(anomalyGroup(
          "发帖时间缺失",
          "warn",
          a.missingTime.map((m) => h(
            "li",
            null,
            m.floor === null ? null : floorLink(report, m, m.floor === 0 ? "#0 主楼" : `#${m.floor}`),
            ` ${m.participantName}：「${m.preview}」— ${m.reason}。`
          ))
        ));
      }
      if (a.missingFloor.length) {
        groups.push(anomalyGroup(
          "楼层号缺失",
          "warn",
          a.missingFloor.map((m) => h("li", { text: `第 ${m.page} 页 · ${m.participantName}：「${m.preview}」— ${m.reason}。` }))
        ));
      }
      if (a.missingAuthor.length) {
        groups.push(anomalyGroup(
          "发帖人缺失",
          "warn",
          a.missingAuthor.map((m) => h(
            "li",
            null,
            floorLink(report, m, `#${m.floor ?? "?"}`),
            ` 「${m.preview}」— ${m.reason}。`
          ))
        ));
      }
      if (a.resultHints.length) {
        groups.push(anomalyGroup(
          "结果识别提示",
          "warn",
          a.resultHints.map((hint) => h("li", { text: `第 ${hint.floor ?? "?"} 楼（${hint.timeText}）：${hint.reason}` }))
        ));
      }
      if (!groups.length) {
        return emptyState("未发现异常", "没有重复、无效、占位或缺失信息；结果识别也没有未解析的结算提示。");
      }
      return h("div", { class: "aas-anomaly-list" }, groups);
    }
    function renderDetails(report, panel2) {
      if (!report.submissions.length) {
        return emptyState("暂无安价明细", "当前范围内没有符合条件的有效安价提交。可调整筛选范围，或查看“异常”页了解跳过了哪些内容。");
      }
      const q = state.detailSearch.trim().toLowerCase();
      const queryFloor = q.replace(/^#/u, "");
      const hasWon = report.submissions.some((s) => s.won);
      const filtered = report.submissions.filter((s) => {
        if (state.detailWonOnly && !s.won) return false;
        if (!q) return true;
        const haystack = `${s.floor ?? ""} ${s.participantName} ${s.uid ?? ""} ${s.label} ${s.content} ${s.timeText}`.toLowerCase();
        if (haystack.includes(q)) return true;
        return /^\d+$/u.test(queryFloor) && String(s.floor ?? "") === queryFloor;
      });
      const pageSize = 20;
      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
      state.detailPage = clampPage(state.detailPage, totalPages);
      const pageItems = filtered.slice((state.detailPage - 1) * pageSize, state.detailPage * pageSize);
      const searchInput = h("input", {
        type: "text",
        placeholder: "搜索参与者、楼层、安价内容…",
        value: state.detailSearch,
        "aria-label": "搜索安价明细",
        onInput: (e) => {
          state.detailSearch = e.target.value;
          state.detailPage = 1;
          state.focusSearch = true;
          refreshActiveTab();
        }
      });
      const wonLabel = h(
        "label",
        { class: "aas-check" },
        h("input", {
          type: "checkbox",
          checked: state.detailWonOnly,
          disabled: !hasWon,
          onChange: (e) => {
            state.detailWonOnly = e.target.checked;
            state.detailPage = 1;
            refreshActiveTab();
          }
        }),
        h("span", { text: `只看已中选项目${hasWon ? "" : "（本次未识别到中选）"}` })
      );
      const toolbar = h(
        "div",
        { class: "aas-toolbar" },
        h("div", { class: "aas-search" }, searchInput),
        wonLabel,
        h("p", { class: "aas-toolbar-note", text: q || state.detailWonOnly ? `显示 ${filtered.length} / ${report.submissions.length} 条` : `共 ${report.submissions.length} 条，按楼层排序` })
      );
      const list = h("div", { class: "aas-detail-list" }, pageItems.map((s) => {
        const badges = [];
        if (s.isHost) badges.push(badge("楼主", "host"));
        if (s.won) badges.push(badge(`中选 · 项目 #${s.itemIndex}`, "won"));
        if (s.isDuplicate) badges.push(badge(`重复保留 · 同 #${s.duplicateOfFloor ?? "?"}`, "warn"));
        if (s.timeMissing) badges.push(badge("时间缺失", "warn"));
        return h(
          "article",
          { class: `aas-detail${s.won ? " is-won" : ""}` },
          h(
            "div",
            { class: "aas-detail-head" },
            floorLink(report, s, s.floor === 0 ? "#0 主楼" : `#${s.floor ?? "?"}`),
            h("span", { text: s.timeText }),
            h("span", { class: "aas-detail-who", text: s.participantName }),
            s.uid !== null && s.participantName !== `UID:${s.uid}` ? h("span", { text: `UID:${s.uid}` }) : null,
            ...badges
          ),
          h("p", { class: "aas-detail-content", text: s.content })
        );
      }));
      const container2 = h("div", null, toolbar, list, renderPager(state.detailPage, totalPages, (next) => {
        state.detailPage = next;
        refreshActiveTab();
      }));
      return container2;
    }
    let currentTabPanel = null;
    function tabsFor(report) {
      return [
        { key: "overview", label: "总览", count: null },
        { key: "participants", label: "参与者", count: report.stats.participantCount },
        { key: "items", label: "安价项目", count: report.stats.itemCount },
        { key: "results", label: "结果", count: report.stats.resultEventCount },
        { key: "anomalies", label: "异常", count: countAnomalies(report) },
        { key: "details", label: "明细", count: report.stats.validSubmissions }
      ];
    }
    function renderActiveTab() {
      const report = state.report;
      if (!report) return;
      if (currentTabPanel) currentTabPanel.remove();
      const panel2 = h("div", { class: "aas-tab-panel", id: `aas-panel-${state.activeTab}`, role: "tabpanel", "aria-labelledby": `aas-tab-${state.activeTab}` });
      if (state.activeTab === "overview") panel2.appendChild(renderOverview(report));
      else if (state.activeTab === "participants") panel2.appendChild(renderParticipants(report));
      else if (state.activeTab === "items") panel2.appendChild(renderItems(report, panel2));
      else if (state.activeTab === "results") panel2.appendChild(renderResultsTab(report));
      else if (state.activeTab === "anomalies") panel2.appendChild(renderAnomalies(report));
      else if (state.activeTab === "details") panel2.appendChild(renderDetails(report, panel2));
      state.tabPanelEl.appendChild(panel2);
      currentTabPanel = panel2;
      for (const tab of root.querySelectorAll(".aas-tab")) {
        const selected = tab.dataset.tab === state.activeTab;
        tab.setAttribute("aria-selected", selected ? "true" : "false");
        tab.setAttribute("tabindex", selected ? "0" : "-1");
      }
      if (state.focusSearch) {
        state.focusSearch = false;
        setTimeout(() => {
          const input = panel2.querySelector(".aas-search input");
          if (input) {
            input.focus({ preventScroll: true });
            const len = input.value.length;
            try {
              input.setSelectionRange(len, len);
            } catch {
            }
          }
        }, 0);
      }
    }
    function refreshActiveTab() {
      if (!state.report) return;
      renderActiveTab();
    }
    function renderResults() {
      const report = state.report;
      resultsEl.textContent = "";
      if (!report) {
        resultsEl.hidden = true;
        emptyEl.hidden = false;
        state.tabPanelEl = null;
        currentTabPanel = null;
        return;
      }
      emptyEl.hidden = true;
      resultsEl.hidden = false;
      resultsEl.appendChild(renderResultHeader(report));
      const tabsRow = h("div", { class: "aas-tabs-row" });
      const tablist = h("div", { class: "aas-tabs", role: "tablist", "aria-label": "统计结果分类" });
      const tabs = tabsFor(report);
      for (const tab of tabs) {
        tablist.appendChild(h("button", {
          type: "button",
          class: "aas-tab",
          role: "tab",
          id: `aas-tab-${tab.key}`,
          dataset: { tab: tab.key },
          "aria-selected": state.activeTab === tab.key ? "true" : "false",
          "aria-controls": `aas-panel-${tab.key}`,
          onClick: () => {
            state.activeTab = tab.key;
            renderActiveTab();
          },
          onKeydown: (e) => {
            if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
            e.preventDefault();
            const idx = tabs.findIndex((t) => t.key === state.activeTab);
            const next = (idx + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length;
            state.activeTab = tabs[next].key;
            renderActiveTab();
            const btn = root.querySelector(`#aas-tab-${state.activeTab}`);
            if (btn) btn.focus();
          }
        }, tab.label, tab.count === null ? null : h("span", { class: "aas-tab-count", text: String(tab.count) })));
      }
      const exportRow = h(
        "div",
        { class: "aas-export-row", role: "group", "aria-label": "导出报告" },
        h("button", { type: "button", class: "aas-export-btn", onClick: onCopyReport, title: "复制完整 Markdown 报告到剪贴板" }, "复制报告"),
        h("button", { type: "button", class: "aas-export-btn", onClick: () => {
          downloadFile(`${reportFileBase(report)}.md`, renderMarkdown(report), "text/markdown;charset=utf-8");
          showToast("已下载 Markdown 报告");
        } }, "Markdown"),
        h("button", { type: "button", class: "aas-export-btn", onClick: () => {
          downloadFile(`${reportFileBase(report)}.csv`, renderCsv(report), "text/csv;charset=utf-8");
          showToast("已下载 CSV 明细");
        } }, "CSV"),
        h("button", { type: "button", class: "aas-export-btn", onClick: () => {
          downloadFile(`${reportFileBase(report)}.json`, renderJson(report), "application/json;charset=utf-8");
          showToast("已下载 JSON 数据");
        } }, "JSON")
      );
      tabsRow.appendChild(tablist);
      tabsRow.appendChild(exportRow);
      const panelHost = h("div", { class: "aas-tab-host" });
      resultsEl.appendChild(tabsRow);
      resultsEl.appendChild(panelHost);
      state.tabPanelEl = panelHost;
      renderActiveTab();
    }
    function scrollToResults() {
      requestAnimationFrame(() => {
        try {
          const bodyRect = bodyEl.getBoundingClientRect();
          const resRect = resultsEl.getBoundingClientRect();
          const target = bodyEl.scrollTop + (resRect.top - bodyRect.top) - 8;
          bodyEl.scrollTo({ top: Math.max(0, target), behavior: "smooth" });
        } catch {
        }
      });
    }
    function handleValidationError(error) {
      if (!(error instanceof AnjiaError)) throw error;
      const field = error.details?.field;
      if (error.code === "INVALID_THREAD" || field === "thread") {
        fieldError(threadError, error.message, [threadInput]);
        threadInput.focus();
      } else if (field === "floorFrom" || field === "floorTo") {
        fieldError(floorError, error.message, field === "floorTo" ? [floorToInput] : [floorFromInput, floorToInput]);
        (field === "floorTo" ? floorToInput : floorFromInput).focus();
      } else if (field === "timeFrom" || field === "timeTo") {
        fieldError(timeError, error.message, field === "timeTo" ? [timeToInput] : [timeFromInput, timeToInput]);
        (field === "timeTo" ? timeToInput : timeFromInput).focus();
      } else {
        advanced.open = true;
        showMessage(error.message);
        const map = {
          hostUid: hostUidInput,
          resultAuthors: resultAuthorsSelect,
          matchMode: matchModeSelect,
          customPattern: customPatternInput,
          maxPages: maxPagesInput,
          requestDelayMs: requestDelayInput
        };
        const target = map[field];
        if (target) {
          target.classList.add("aas-invalid");
          target.setAttribute("aria-invalid", "true");
          target.scrollIntoView({ block: "center" });
          target.focus({ preventScroll: true });
        }
      }
    }
    async function handleSubmit(event) {
      if (event) event.preventDefault();
      if (state.running) return;
      clearErrors();
      let query;
      let config;
      try {
        const raw = readForm();
        query = parseQueryInput({
          thread: raw.thread,
          floorFrom: raw.floorFrom,
          floorTo: raw.floorTo,
          timeFrom: raw.timeFrom,
          timeTo: raw.timeTo
        });
        config = normalizeRunConfig({
          includeOp: raw.includeOp,
          hostUid: raw.hostUid,
          resultAuthors: raw.resultAuthors,
          dedupe: raw.dedupe,
          matchMode: raw.matchMode,
          customPattern: raw.customPattern,
          maxPages: raw.maxPages,
          requestDelayMs: raw.requestDelayMs
        });
      } catch (error) {
        if (error instanceof AnjiaError) {
          handleValidationError(error);
          return;
        }
        showMessage(describeError(error));
        return;
      }
      persistForm();
      const runId = ++state.runSeq;
      state.report = null;
      renderResults();
      state.running = true;
      state.abortController = new AbortController();
      updateRunningUi();
      setStatus("正在读取帖子信息…");
      progressEl.hidden = false;
      setProgress(null, "准备中");
      showMessage("");
      const client = createBrowserClient({
        baseUrl: window.location.origin,
        requestDelayMs: config.requestDelayMs,
        timeoutMs: config.timeoutMs,
        retries: config.retries,
        fetchImpl: options.fetchImpl
      });
      try {
        const report = await analyzeThread({
          client,
          query,
          config,
          signal: state.abortController.signal,
          now: /* @__PURE__ */ new Date(),
          onProgress: (p) => {
            if (runId !== state.runSeq) return;
            if (p.phase === "meta") {
              setStatus("正在读取帖子信息…");
              setProgress(null, "读取帖子信息");
            } else if (p.phase === "fetch") {
              setStatus(p.message);
              const total = Math.max(1, p.total || 1);
              const pct = p.phase === "fetch" && p.current >= total ? 98 : Math.min(97, p.current / total * 90);
              setProgress(p.current === 0 && !p.message.includes("提前停止") ? null : pct, `${Math.min(p.current, total)} / ${total} 页`);
            } else if (p.phase === "analyze") {
              setStatus(p.message);
              setProgress(99, "汇总中");
            }
          }
        });
        if (runId !== state.runSeq) return;
        state.report = report;
        state.activeTab = "overview";
        state.projectSearch = "";
        state.projectPage = 1;
        state.detailSearch = "";
        state.detailPage = 1;
        state.detailWonOnly = false;
        state.running = false;
        state.abortController = null;
        updateRunningUi();
        setProgress(100, "完成");
        progressEl.hidden = true;
        renderResults();
        setStatus(`统计完成：有效安价 ${report.stats.validSubmissions} 条，参与者 ${report.stats.participantCount} 人，项目 ${report.stats.itemCount} 个，结果记录 ${report.stats.resultEventCount} 条。`, "success");
        scrollToResults();
        if (!state.panelOpen) showToast("安价统计完成，点击“安价统计”查看报告");
      } catch (error) {
        if (runId !== state.runSeq) return;
        state.running = false;
        state.abortController = null;
        updateRunningUi();
        progressEl.hidden = true;
        if (error instanceof AnjiaError && error.code === "ABORTED") {
          setStatus("已取消本次统计。");
          if (!state.report) {
            resultsEl.hidden = true;
            emptyEl.hidden = false;
          }
        } else {
          const text = describeError(error);
          showMessage(text);
          setStatus("统计未完成，请查看上方错误提示后重试。", "error");
        }
      }
    }
    function onCancel() {
      if (!state.running || !state.abortController) return;
      cancelBtn.disabled = true;
      setStatus("正在取消…");
      state.abortController.abort();
    }
    launcher.addEventListener("click", () => {
      if (state.panelOpen) closePanel();
      else openPanel();
    });
    closeBtn.addEventListener("click", closePanel);
    overlay.addEventListener("mousedown", (e) => {
      if (e.target === overlay) closePanel();
    });
    form.addEventListener("submit", handleSubmit);
    cancelBtn.addEventListener("click", onCancel);
    useCurrentBtn.addEventListener("click", () => {
      if (!currentUrl) return;
      threadInput.value = currentUrl;
      threadInput.classList.remove("aas-invalid");
      threadError.hidden = true;
      threadInput.focus();
    });
    matchModeSelect.addEventListener("change", () => {
      syncCustomField();
      clearErrors();
      persistForm();
    });
    resetAdvancedBtn.addEventListener("click", () => {
      hostUidInput.value = FORM_DEFAULTS.hostUid;
      resultAuthorsSelect.value = FORM_DEFAULTS.resultAuthors;
      dedupeCheckbox.checked = FORM_DEFAULTS.dedupe;
      matchModeSelect.value = FORM_DEFAULTS.matchMode;
      customPatternInput.value = FORM_DEFAULTS.customPattern;
      maxPagesInput.value = String(FORM_DEFAULTS.maxPages);
      requestDelayInput.value = String(FORM_DEFAULTS.requestDelayMs);
      includeOpCheckbox.checked = FORM_DEFAULTS.includeOp;
      syncCustomField();
      clearErrors();
      persistForm();
      showToast("高级设置已恢复默认");
    });
    for (const input of [threadInput, floorFromInput, floorToInput, timeFromInput, timeToInput, hostUidInput, customPatternInput, maxPagesInput, requestDelayInput, resultAuthorsSelect, includeOpCheckbox, dedupeCheckbox]) {
      input.addEventListener("change", persistForm);
    }
    resultAuthorsSelect.addEventListener("change", persistForm);
    document.addEventListener("keydown", (e) => {
      if (!state.panelOpen) return;
      if (e.key === "Escape") {
        e.preventDefault();
        closePanel();
        return;
      }
      if (e.key === "Tab") {
        const focusable = Array.from(panel.querySelectorAll('button, input, select, textarea, a[href], summary, [tabindex]:not([tabindex="-1"])')).filter((el) => !el.disabled && el.offsetParent !== null && !el.closest("[hidden]"));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = shadow.activeElement;
        if (e.shiftKey && (active === first || active === panel || !panel.contains(active))) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
    const api = {
      open: openPanel,
      close: closePanel,
      getReport: () => state.report,
      submit: () => form.requestSubmit(),
      isRunning: () => state.running,
      root: container,
      shadow,
      elements: {
        launcher,
        overlay,
        panel,
        bodyEl,
        form,
        threadInput,
        floorFromInput,
        floorToInput,
        timeFromInput,
        timeToInput,
        hostUidInput,
        resultAuthorsSelect,
        matchModeSelect,
        customPatternInput,
        maxPagesInput,
        requestDelayInput,
        includeOpCheckbox,
        dedupeCheckbox,
        advanced,
        startBtn,
        cancelBtn,
        statusEl,
        messageEl,
        progressEl,
        resultsEl,
        emptyEl
      }
    };
    container.__aasMounted = api;
    return api;
  }

  // src/userscript/index.js
  function boot() {
    try {
      if (window.top !== window.self) return;
      if (document.getElementById("nga-anjia-stats-host")) return;
      const api = mountAnjiaStats();
      window.__NGA_ANJIA_STATS__ = api;
      if (typeof GM_registerMenuCommand === "function") {
        try {
          GM_registerMenuCommand("打开 NGA 安价统计面板", () => api.open());
        } catch {
        }
      }
    } catch (error) {
      console.error("[NGA 安价统计] 初始化失败：", error);
    }
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();
