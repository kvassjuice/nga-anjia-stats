#!/usr/bin/env node
// NGA 安价统计 CLI（由 src/cli-entry.js 打包生成）
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/core/constants.js
var VERSION, PRODUCT_NAME, GENERATOR, NGA_HOSTS, DEFAULT_BASE_URL, BEIJING_OFFSET_SECONDS, DEFAULT_PAGE_SIZE, MAX_PAGES_LIMIT, MAX_CONTENT_CHARS, DEFAULT_CONFIG, RESULT_AUTHOR_MODES, MATCH_MODES;
var init_constants = __esm({
  "src/core/constants.js"() {
    VERSION = "1.0.0";
    PRODUCT_NAME = "NGA 安价统计";
    GENERATOR = `${PRODUCT_NAME} v${VERSION}`;
    NGA_HOSTS = [
      "bbs.nga.cn",
      "ngabbs.com",
      "nga.178.com",
      "g.nga.cn",
      "nga.donews.com",
      "bbs.ngacn.cc",
      "nga.ngacn.cc",
      "ngacn.cc"
    ];
    DEFAULT_BASE_URL = "https://bbs.nga.cn";
    BEIJING_OFFSET_SECONDS = 8 * 3600;
    DEFAULT_PAGE_SIZE = 20;
    MAX_PAGES_LIMIT = 5e3;
    MAX_CONTENT_CHARS = 2e4;
    DEFAULT_CONFIG = Object.freeze({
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
    RESULT_AUTHOR_MODES = Object.freeze(["host", "all", "none"]);
    MATCH_MODES = Object.freeze(["standard", "strict", "custom"]);
  }
});

// src/core/errors.js
function errorTitle(code2) {
  return ERROR_TITLES[code2] || ERROR_TITLES.UNKNOWN;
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
var AnjiaError, ERROR_TITLES;
var init_errors = __esm({
  "src/core/errors.js"() {
    AnjiaError = class extends Error {
      constructor(code2, message, details = {}) {
        super(message);
        this.name = "AnjiaError";
        this.code = code2;
        this.details = details;
      }
    };
    ERROR_TITLES = {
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
  }
});

// src/core/time.js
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
var LOCAL_RE;
var init_time = __esm({
  "src/core/time.js"() {
    init_errors();
    init_constants();
    LOCAL_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?)?$/i;
  }
});

// src/core/url.js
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
var URL_CHARS, URL_IN_TEXT_RE;
var init_url = __esm({
  "src/core/url.js"() {
    init_errors();
    init_constants();
    init_time();
    URL_CHARS = `[^\\s<>"'()（）【】\\[\\]，。；、！？]+`;
    URL_IN_TEXT_RE = new RegExp(`(?:https?:\\/\\/|www\\.)${URL_CHARS}|(?:[a-z0-9-]+\\.)*(?:nga\\.cn|ngabbs\\.com|nga\\.178\\.com|ngacn\\.cc|nga\\.donews\\.com)\\/read\\.php\\?${URL_CHARS}`, "i");
  }
});

// src/core/text.js
function decodeHtmlEntities(input) {
  return String(input ?? "").replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (whole, body) => {
    if (body[0] === "#") {
      const isHex = body[1] === "x" || body[1] === "X";
      const code2 = Number.parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(code2) || code2 <= 0 || code2 > 1114111 || code2 >= 55296 && code2 <= 57343) return whole;
      try {
        return String.fromCodePoint(code2);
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
var NAMED_ENTITIES, HTML_TAGS, HTML_BREAK_RE, HTML_BLOCK_OPEN_RE, HTML_TAG_RE, REPLY_HEADER_RE, MEDIA_UBB_RE, URL_WITH_ARG_RE, URL_PLAIN_RE, UID_TAG_RE, COLLAPSE_OPEN_RE, COLLAPSE_CLOSE_RE, LIST_OPEN_CLOSE_RE, LIST_ITEM_RE, TABLE_BREAK_RE, TABLE_CELL_OPEN_RE, TABLE_CELL_CLOSE_RE, SIMPLE_FORMAT_RE, EMOTICON_RE, LEADING_LIST_RE, SEPARATOR_ONLY_RE, SEPARATOR_WORD_RE;
var init_text = __esm({
  "src/core/text.js"() {
    NAMED_ENTITIES = {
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
    HTML_TAGS = "br|p|div|span|b|i|u|del|s|em|strong|font|blockquote|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6]|hr|img|a|center|pre|code|sub|sup|small|big|strike";
    HTML_BREAK_RE = new RegExp(`<(?:br\\s*/?|/p|/div|/tr|/li|/h[1-6]|hr\\s*/?)>`, "gi");
    HTML_BLOCK_OPEN_RE = /<(?:p|div|tr|li|h[1-6])(?:\s[^>]*)?>/gi;
    HTML_TAG_RE = new RegExp(`</?(?:${HTML_TAGS})(?:\\s[^>]*)?/?>`, "gi");
    REPLY_HEADER_RE = /^[ \t]*\[b\]Reply to \[pid=[^\]]+\]Reply\[\/pid\]\s*Post by \[uid=[^\]]+\][^\n]*?\[\/uid\][^\n]*?\[\/b\][ \t]*/gim;
    MEDIA_UBB_RE = /\[(img|attach|attachimg|flash|video|audio|music|sound|media)(?:=[^\]]*)?\][\s\S]*?\[\/\1\]/gi;
    URL_WITH_ARG_RE = /\[url=[^\]]*\]([\s\S]*?)\[\/url\]/gi;
    URL_PLAIN_RE = /\[url\]([\s\S]*?)\[\/url\]/gi;
    UID_TAG_RE = /\[uid=[^\]]*\]([\s\S]*?)\[\/uid\]/gi;
    COLLAPSE_OPEN_RE = /\[collapse(?:=[^\]]*)?\]/gi;
    COLLAPSE_CLOSE_RE = /\[\/collapse\]/gi;
    LIST_OPEN_CLOSE_RE = /\[\/?list\]/gi;
    LIST_ITEM_RE = /\[\*\]/gi;
    TABLE_BREAK_RE = /\[\/?(?:table|tr|h)\]|\[table(?:=[^\]]*)?\]/gi;
    TABLE_CELL_OPEN_RE = /\[td(?:=[^\]]*)?\]/gi;
    TABLE_CELL_CLOSE_RE = /\[\/td\]/gi;
    SIMPLE_FORMAT_RE = /\[\/?(?:b|i|u|s|del|strike|sub|sup|center|left|right|indent|quote|code|preview|tid|pid|color|size|font|align|background|bgcolor|table|tr|td|th|h|list|\*)(?:=[^\]]*)?\]/gi;
    EMOTICON_RE = /\[s:[^\]\s]{1,30}\]/gi;
    LEADING_LIST_RE = /^\s*(?:[-*•·]\s+|\d{1,2}\s*[、.．)）]\s*)/;
    SEPARATOR_ONLY_RE = /^[\s\-—=~*_·•.。、,，;；:：!！?？…]+$/;
    SEPARATOR_WORD_RE = /^(?:[一二三四五六七八九十百]+|\d{1,3})[、.．)）]?$/;
  }
});

// src/core/triggers.js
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
var QUALIFIER_TOKEN, QUALIFIER_TOKEN_RE, LIST_MARKER_START_RE, COLON_TRIGGER_RE, CATEGORY_WORDS, CATEGORY_ALT, CATEGORY_LINE_RE, CALL_WORD_RE, PLACEHOLDER_WORDS, PUNCT_ONLY_RE;
var init_triggers = __esm({
  "src/core/triggers.js"() {
    init_errors();
    init_constants();
    init_text();
    QUALIFIER_TOKEN = "第[一二三四五六七八九十百零〇两\\d]+(?:个|次|轮|条|项)?|自己的?|我的?|再|补充|追加|更正|修改|替换|长期|角色|人物|武学|强化(?:兑换)?|兑换|血统|技能|武器|装备|道具|魔法|器官|物品|设计|候选";
    QUALIFIER_TOKEN_RE = new RegExp(`^(?:${QUALIFIER_TOKEN})\\s*`, "u");
    LIST_MARKER_START_RE = /^[-*•·]\s+/;
    COLON_TRIGGER_RE = /安价[ \t]*[：:]/gu;
    CATEGORY_WORDS = [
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
    CATEGORY_ALT = CATEGORY_WORDS.join("|");
    CATEGORY_LINE_RE = new RegExp(`^([ \\t]*(?:[-*•·]\\s+)?)安价((?:${CATEGORY_ALT})(?:[和与及、/]?(?:${CATEGORY_ALT}))*)([\\s\\S]*)$`, "u");
    CALL_WORD_RE = /(?:统计|汇总|整理|抽取|开奖|结果|暂停|截止|说明|规则|开启|开始|收集|候选|奖池|角色池|统计楼|汇总楼|整理楼)/u;
    PLACEHOLDER_WORDS = /^(?:待补充?|待定|占楼|占位|mark|mk|cy|插眼|施工中?|tbd|todo|无|略|空|删除|删|水|看看|只是看看|路过|测试|test|啊+|嗯+|哦+)$/i;
    PUNCT_ONLY_RE = /^[\s。．.!！?？~～…\-—_,，、:：;；"'“”‘’()（）\[\]【】{}<>《》|/\\]+$/u;
  }
});

// src/core/config.js
var config_exports = {};
__export(config_exports, {
  FORM_DEFAULTS: () => FORM_DEFAULTS,
  normalizeRunConfig: () => normalizeRunConfig
});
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
var FORM_DEFAULTS;
var init_config = __esm({
  "src/core/config.js"() {
    init_errors();
    init_constants();
    init_url();
    init_triggers();
    FORM_DEFAULTS = Object.freeze({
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
  }
});

// src/cli.js
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

// src/core/index.js
init_constants();
init_errors();
init_time();
init_url();
init_text();
init_triggers();

// src/core/results.js
init_text();
init_text();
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

// src/core/index.js
init_config();

// src/core/thread.js
init_errors();
init_constants();
init_text();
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
  let code2 = message ? Number(message[0]) : null;
  let text = message && message[1] ? String(message[1]) : "";
  if (!text && err && err.length) {
    const raw = String(err[0] ?? "");
    const m = /^(\d+)\s*[:：]\s*(.*)$/u.exec(raw);
    if (m) {
      if (code2 === null) code2 = Number(m[1]);
      text = m[2];
    } else {
      text = raw;
    }
  }
  const status = message && message.length > 3 ? Number(message[message.length - 1]) : null;
  return { code: Number.isFinite(code2) ? code2 : null, text, status: Number.isFinite(status) ? status : null };
}
function mapNgaError({ code: code2, text, status }) {
  const plain = normalizePlainText(String(text || "").replace(/<[^>]+>/g, " "), { keepParagraphs: false });
  if (code2 === 15 || /游客不能直接访问|访客不能直接访问/u.test(plain)) {
    return new AnjiaError(
      "FORBIDDEN",
      "NGA 拒绝了本次读取（错误码 15：游客不能直接访问）。请确认当前浏览器已登录 NGA 并能正常打开该帖子，刷新页面后重试。",
      { ngaCode: 15 }
    );
  }
  if (code2 === 2048 || /找不到主题/u.test(plain)) {
    return new AnjiaError("NOT_FOUND", "帖子不存在或已被删除（错误码 2048）。请检查帖子 ID 是否正确。", { ngaCode: 2048 });
  }
  if (status === 403 || code2 === 403) {
    return new AnjiaError("FORBIDDEN", `没有权限读取该帖子${plain ? `：${plain}` : "（HTTP 403）"}。可能需要登录或更高权限。`, { ngaCode: code2 });
  }
  if (code2 !== null || status) {
    return new AnjiaError(
      "FORBIDDEN",
      `NGA 返回错误${code2 !== null ? `（错误码 ${code2}）` : ""}：${plain || "未知错误"}`,
      { ngaCode: code2 }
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
init_errors();
init_constants();
init_config();
init_url();
init_time();
init_text();
init_triggers();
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
init_time();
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
function scopedPagesText(report) {
  const pages = report.meta.scan.pagesUsed || [];
  if (!pages.length) return "未扫描任何页面";
  const text = compressNumberRanges(pages).join("、");
  return `第 ${text} 页`;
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

// src/adapter/node-client.js
init_errors();
init_constants();
var BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
function sleepAbortable(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve2, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve2();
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
function storeResponseCookies(jar, headers) {
  const list = typeof headers.getSetCookie === "function" ? headers.getSetCookie() : [];
  for (const raw of list) {
    const first = String(raw).split(";")[0];
    const eq = first.indexOf("=");
    if (eq > 0) jar.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
  }
}
function cookieHeader(jar) {
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join("; ");
}
function createNodeClient(options = {}) {
  const fetchImpl = options.fetchImpl || (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null);
  if (!fetchImpl) throw new AnjiaError("NETWORK", "当前 Node 环境不支持 fetch（需要 Node 20 及以上）。");
  const baseUrl = String(options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/u, "");
  const requestDelayMs = Math.max(0, Number(options.requestDelayMs) || 300);
  const timeoutMs = Math.max(1e3, Number(options.timeoutMs) || 2e4);
  const retries = Math.min(5, Math.max(0, Number.isFinite(Number(options.retries)) ? Number(options.retries) : 2));
  const jar = /* @__PURE__ */ new Map();
  let nextSlot = 0;
  let handshakePromise = null;
  let sessionReady = false;
  async function waitTurn(signal) {
    const now = Date.now();
    const slot = Math.max(now, nextSlot);
    nextSlot = slot + requestDelayMs;
    if (slot > now) await sleepAbortable(slot - now, signal);
  }
  async function rawFetch(url, { headers = {}, signal, timeoutMessage } = {}) {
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
          redirect: "follow",
          headers: {
            "User-Agent": BROWSER_UA,
            "Accept-Language": "zh-CN,zh;q=0.9",
            Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
            ...headers
          },
          signal: ctrl.signal
        });
      } catch (error) {
        if (signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
        if (timedOut) throw new AnjiaError("TIMEOUT", timeoutMessage || `请求超时（${Math.round(timeoutMs / 1e3)} 秒）。`);
        const cause = error?.cause?.code || error?.cause?.message || error?.message || "网络错误";
        throw new AnjiaError("NETWORK", `无法连接 NGA：${cause}。请检查网络后重试。`);
      }
      storeResponseCookies(jar, response.headers);
      let text = "";
      try {
        text = await response.text();
      } catch (error) {
        if (signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
        if (timedOut) throw new AnjiaError("TIMEOUT", timeoutMessage || "读取响应超时。");
        throw new AnjiaError("NETWORK", `读取响应失败：${error?.message || "未知错误"}。`);
      }
      return { response, text };
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
    }
  }
  async function handshake(tid, signal) {
    const url = `${baseUrl}/read.php?tid=${encodeURIComponent(tid)}`;
    const { response, text } = await rawFetch(url, {
      headers: { Referer: `${baseUrl}/` },
      signal,
      timeoutMessage: "连接 NGA 获取访客会话超时。"
    });
    const m = /guestJs=([^;'"\s]+)/u.exec(text);
    if (m) jar.set("guestJs", m[1]);
    if (response.status === 403 && !m) {
      throw new AnjiaError("FORBIDDEN", "NGA 拒绝了访客访问，且未能取得访客会话。请稍后重试。");
    }
    sessionReady = true;
  }
  async function ensureHandshake(tid, signal) {
    if (sessionReady) return;
    if (!handshakePromise) {
      handshakePromise = handshake(tid, signal).finally(() => {
        handshakePromise = null;
      });
    }
    await handshakePromise;
  }
  async function fetchApiOnce(tid, pageNo, signal) {
    const url = `${baseUrl}/read.php?tid=${encodeURIComponent(tid)}&page=${encodeURIComponent(pageNo)}&__output=11`;
    const { response, text } = await rawFetch(url, {
      headers: {
        Accept: "application/json, text/javascript, */*; q=0.01",
        "X-Requested-With": "XMLHttpRequest",
        Referer: `${baseUrl}/read.php?tid=${encodeURIComponent(tid)}`,
        ...jar.size ? { Cookie: cookieHeader(jar) } : {}
      },
      signal,
      timeoutMessage: `读取第 ${pageNo} 页超时（${Math.round(timeoutMs / 1e3)} 秒）。`
    });
    if (!response.ok) {
      if (/访客不能直接访问|游客不能直接访问/u.test(text)) {
        throw new AnjiaError("FORBIDDEN", "NGA 拒绝访问（游客不能直接访问）。", { needsGuestRefresh: true });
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
        if (error instanceof AnjiaError && error.code === "FORBIDDEN" && error.details?.ngaCode === 15) {
          throw new AnjiaError("FORBIDDEN", error.message, { ...error.details, needsGuestRefresh: true });
        }
        if (error instanceof AnjiaError && ["FORBIDDEN", "NOT_FOUND"].includes(error.code)) throw error;
        if (response.status === 403) {
          throw new AnjiaError("FORBIDDEN", `没有权限读取第 ${pageNo} 页（HTTP 403）。该帖子可能需要登录或更高权限。`);
        }
        throw new AnjiaError("NETWORK", `读取第 ${pageNo} 页失败（HTTP ${response.status}）。`);
      }
    }
    const data = parseThreadResponse(text);
    return normalizeThreadPage(data, { tid, page: pageNo, baseUrl });
  }
  async function getPage(tid, pageNo, { signal } = {}) {
    let lastError = null;
    let refreshedGuest = false;
    await ensureHandshake(tid, signal);
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      if (signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
      try {
        await waitTurn(signal);
        return await fetchApiOnce(tid, pageNo, signal);
      } catch (error) {
        let err = error instanceof AnjiaError ? error : new AnjiaError("NETWORK", String(error?.message || error));
        if (err.details?.needsGuestRefresh && !refreshedGuest) {
          refreshedGuest = true;
          sessionReady = false;
          try {
            await handshake(tid, signal);
          } catch (refreshError) {
            if (refreshError instanceof AnjiaError) throw refreshError;
            throw err;
          }
          continue;
        }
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

// src/cli.js
var HELP_TEXT = `NGA 安价统计 v${VERSION} — 按楼层/时间筛选并汇总帖子内的安价信息

用法：
  nga-anjia-stats --thread <帖子地址或TID> [选项]

必填：
  -t, --thread <值>           NGA 帖子地址（read.php?tid=...）或纯数字 TID

筛选：
      --floor-from <N>        起始楼层（0 表示主楼）
      --floor-to <N>          结束楼层（含）
      --from <时间>           起始时间（北京时间，YYYY-MM-DD 或 "YYYY-MM-DD HH:mm"）
      --to <时间>             结束时间（北京时间；只精确到分钟时包含该分钟最后一秒）

识别与统计：
      --host-uid <UID,...>    楼主/结果发布者 UID，多个用逗号分隔（默认自动取帖子作者）
      --result-authors <值>   结果识别范围：host（仅楼主，默认）| all | none
      --match-mode <值>       安价匹配模式：standard（默认）| strict | custom
      --custom-regex <正则>   custom 模式使用的正则（第一个捕获组为内容）
      --exclude-op            不统计主楼（第 0 楼）发布的安价
      --no-dedupe             关闭“同一参与者相同内容”去重（重复项仍会列在异常中）

网络与限制：
      --max-pages <N>         最大读取页数（默认 ${DEFAULT_CONFIG.maxPages}，上限 5000）
      --delay <毫秒>          请求间隔（默认 ${DEFAULT_CONFIG.requestDelayMs}，最小 150）
      --timeout <毫秒>        单次请求超时（默认 ${DEFAULT_CONFIG.timeoutMs}）
      --retries <N>           失败重试次数（默认 ${DEFAULT_CONFIG.retries}）
      --base-url <URL>        使用的 NGA 域名（默认 https://bbs.nga.cn）

输出：
  -f, --format <值>           输出格式：md（默认）| csv | json
  -o, --output <文件>         写入文件；不指定则输出到标准输出
  -h, --help                  显示本帮助
  -V, --version               显示版本号

示例：
  nga-anjia-stats -t 43408629 --floor-from 21 --floor-to 59 -f md -o report.md
  nga-anjia-stats -t "https://bbs.nga.cn/read.php?tid=43408629" --from "2025-03-01 00:00" --to "2025-03-02 00:00" -f csv -o anjia.csv
  nga-anjia-stats -t 43408629 --floor-from 21 --floor-to 59 --host-uid 62969070 --format json

说明：
  · 仅做只读 GET 请求，遵守请求间隔；时间均为北京时间（UTC+8）。
  · 命令行以访客身份读取，NGA 可能不返回用户名（以 UID 显示）；在浏览器油猴脚本中登录后统计可显示用户名。
  · 结果只识别正文中明确写出的“抽中：xxx”“安价结果：xxx”等标记，以及带编号候选列表的骰点楼；不猜测骰点值。
`;
function parseCliArgs(argv) {
  const options = {
    thread: "",
    floorFrom: "",
    floorTo: "",
    timeFrom: "",
    timeTo: "",
    hostUid: "",
    resultAuthors: "",
    matchMode: "",
    customRegex: "",
    includeOp: true,
    dedupe: true,
    maxPages: "",
    requestDelayMs: "",
    timeoutMs: "",
    retries: "",
    baseUrl: "",
    format: "md",
    output: "",
    help: false,
    version: false
  };
  const valueFlags = /* @__PURE__ */ new Map([
    ["-t", "thread"],
    ["--thread", "thread"],
    ["--floor-from", "floorFrom"],
    ["--floor-to", "floorTo"],
    ["--from", "timeFrom"],
    ["--to", "timeTo"],
    ["--host-uid", "hostUid"],
    ["--result-authors", "resultAuthors"],
    ["--match-mode", "matchMode"],
    ["--custom-regex", "customRegex"],
    ["--max-pages", "maxPages"],
    ["--delay", "requestDelayMs"],
    ["--timeout", "timeoutMs"],
    ["--retries", "retries"],
    ["--base-url", "baseUrl"],
    ["-f", "format"],
    ["--format", "format"],
    ["-o", "output"],
    ["--output", "output"]
  ]);
  const boolFlags = /* @__PURE__ */ new Map([
    ["-h", ["help", true]],
    ["--help", ["help", true]],
    ["-V", ["version", true]],
    ["--version", ["version", true]],
    ["--no-dedupe", ["dedupe", false]],
    ["--exclude-op", ["includeOp", false]]
  ]);
  for (let i = 0; i < argv.length; i += 1) {
    let arg = argv[i];
    let inlineValue = null;
    if (arg.startsWith("--") && arg.includes("=")) {
      const eq = arg.indexOf("=");
      inlineValue = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    if (boolFlags.has(arg)) {
      if (inlineValue !== null) throw new AnjiaError("INVALID_INPUT", `选项 ${arg} 不接受参数值。`);
      const [key, val] = boolFlags.get(arg);
      options[key] = val;
      continue;
    }
    if (valueFlags.has(arg)) {
      let value = inlineValue;
      if (value === null) {
        i += 1;
        if (i >= argv.length) throw new AnjiaError("INVALID_INPUT", `选项 ${arg} 缺少参数值。`);
        value = argv[i];
      }
      options[valueFlags.get(arg)] = value;
      continue;
    }
    if (arg.startsWith("-")) throw new AnjiaError("INVALID_INPUT", `未知选项：${arg}。使用 --help 查看用法。`);
    throw new AnjiaError("INVALID_INPUT", `无法识别的参数：${arg}。使用 --help 查看用法。`);
  }
  return options;
}
async function runCli(argv = process.argv.slice(2), io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    stderr.write(`错误：${describeError(error)}
`);
    return 2;
  }
  if (options.help) {
    stdout.write(HELP_TEXT);
    return 0;
  }
  if (options.version) {
    stdout.write(`${VERSION}
`);
    return 0;
  }
  const controller = new AbortController();
  const onSigint = () => controller.abort();
  if (!io.noSignals) process.once("SIGINT", onSigint);
  try {
    const format = String(options.format || "md").toLowerCase();
    if (!["md", "markdown", "csv", "json"].includes(format)) {
      throw new AnjiaError("INVALID_INPUT", "--format 只能是 md、csv 或 json。");
    }
    if (!options.thread) {
      throw new AnjiaError("INVALID_INPUT", "缺少 --thread（帖子地址或 TID）。使用 --help 查看用法。");
    }
    let baseUrl = options.baseUrl || "https://bbs.nga.cn";
    try {
      const u = new URL(baseUrl);
      if (!["http:", "https:"].includes(u.protocol)) throw new Error("protocol");
      baseUrl = u.origin + u.pathname.replace(/\/+$/u, "");
    } catch {
      throw new AnjiaError("INVALID_INPUT", "--base-url 必须是有效的 http/https 地址。");
    }
    const query = parseQueryInput({
      thread: options.thread,
      floorFrom: options.floorFrom,
      floorTo: options.floorTo,
      timeFrom: options.timeFrom,
      timeTo: options.timeTo
    });
    const rawConfig = {
      includeOp: options.includeOp,
      hostUid: options.hostUid,
      resultAuthors: options.resultAuthors || void 0,
      dedupe: options.dedupe,
      matchMode: options.matchMode || void 0,
      customPattern: options.customRegex || void 0,
      maxPages: options.maxPages || void 0,
      requestDelayMs: options.requestDelayMs || void 0,
      timeoutMs: options.timeoutMs || void 0,
      retries: options.retries || void 0
    };
    const { normalizeRunConfig: normalizeRunConfig2 } = await Promise.resolve().then(() => (init_config(), config_exports));
    const config = normalizeRunConfig2(rawConfig);
    const client = createNodeClient({
      baseUrl,
      requestDelayMs: config.requestDelayMs,
      timeoutMs: config.timeoutMs,
      retries: config.retries
    });
    let lastLine = "";
    const report = await analyzeThread({
      client,
      query,
      config,
      signal: controller.signal,
      onProgress: (p) => {
        let line = `[${p.phase}] ${p.message}`;
        const shouldPrint = p.phase !== "fetch" || p.current === 0 || p.current >= p.total || p.current % 4 === 0;
        if (line !== lastLine && shouldPrint) {
          lastLine = line;
          stderr.write(`${line}
`);
        }
      }
    });
    let content;
    if (format === "csv") content = renderCsv(report);
    else if (format === "json") content = `${renderJson(report)}
`;
    else content = renderMarkdown(report);
    if (options.output) {
      const outPath = resolve(options.output);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, content, "utf8");
      stderr.write(`已写入 ${outPath}
`);
    } else if (format === "csv") {
      stdout.write(content);
    } else {
      stdout.write(content.endsWith("\n") ? content : `${content}
`);
    }
    return 0;
  } catch (error) {
    if (error instanceof AnjiaError && error.code === "ABORTED") {
      stderr.write("已取消。\n");
      return 130;
    }
    stderr.write(`错误：${describeError(error)}
`);
    return error instanceof AnjiaError && ["INVALID_INPUT", "INVALID_CONFIG", "INVALID_THREAD"].includes(error.code) ? 2 : 3;
  } finally {
    if (!io.noSignals) process.removeListener("SIGINT", onSigint);
  }
}

// src/cli-entry.js
var code = await runCli(process.argv.slice(2));
process.exitCode = code;
