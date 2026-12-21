// ==UserScript==
// @name         NGA 安价统计
// @name:en      NGA Anjia Stats
// @namespace    https://github.com/kvassjuice/nga-anjia-stats
// @version      1.2.4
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
(() => {
  // src/core/constants.js
  var VERSION = "1.2.4";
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
    weighting: true,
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
  function parseQueryInput({ thread, floorFrom, floorTo, timeFrom, timeTo, recentValue, recentUnit } = {}) {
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
    let recent = null;
    const recentRaw = recentValue === null || recentValue === void 0 ? "" : String(recentValue).normalize("NFKC").trim();
    if (recentRaw) {
      if (timeFromValue !== null || timeToValue !== null) {
        throw new AnjiaError("INVALID_INPUT", "手动时间范围与“近 N 天/小时”只能二选一，请清空其中一项。", { field: "recent" });
      }
      if (!/^\d+$/.test(recentRaw)) {
        throw new AnjiaError("INVALID_INPUT", "“近 N 天/小时”的 N 必须是正整数。", { field: "recent" });
      }
      const n = Number(recentRaw);
      const unitRaw = recentUnit === null || recentUnit === void 0 ? "" : String(recentUnit).normalize("NFKC").trim().toLowerCase();
      let unit = "day";
      if (["day", "days", "d", "天", "日"].includes(unitRaw) || unitRaw === "") unit = "day";
      else if (["hour", "hours", "h", "小时", "时"].includes(unitRaw)) unit = "hour";
      else throw new AnjiaError("INVALID_INPUT", "“近 N 天/小时”的单位只能是天或小时。", { field: "recent" });
      const max = unit === "day" ? 3650 : 87600;
      if (!Number.isSafeInteger(n) || n < 1 || n > max) {
        throw new AnjiaError("INVALID_INPUT", `“近 N ${unit === "day" ? "天" : "小时"}”的 N 必须在 1–${max} 之间。`, { field: "recent" });
      }
      recent = { value: n, unit };
    }
    return {
      ...parsedThread,
      floorFrom: floorFromValue,
      floorTo: floorToValue,
      timeFrom: timeFromValue,
      timeTo: timeToValue,
      recent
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
    if (query.recent) {
      const label = query.recent.unit === "day" ? `近 ${query.recent.value} 天` : `近 ${query.recent.value} 小时`;
      timeText = query.timeFrom !== null && query.timeTo !== null ? `${label}（${formatBound(query.timeFrom)} 至 ${formatBound(query.timeTo)}）` : label;
    } else if (query.timeFrom !== null && query.timeTo !== null) {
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

  // src/core/variants-data.js
  var T2S_KEYS = "㑯㑳㑶㓨㘚㜄㜏㠏㥮㩜㩳㩵䁻䃮䊷䋙䋚䋹䋻䍦䎱䙡䜀䝼䥇䥑䥱䦛䦟䯀䰾䱷䱽䲁䲘䴉丟並乾亂亙亞佇佈佔併來侖侶侷俁係俔俠俥俬倀倆倈倉個們倖倫倲偉偑側偵偽傌傑傖傘備傢傭傯傳傴債傷傾僂僅僉僑僕僞僥僨僱價儀儁儂億儈儉儎儐儔儕儘償優儲儷儸儺儻儼兇兌兒兗內兩冊冑冪凈凍凜凱別刪剄則剋剎剗剛剝剮剴創剷劃劄劇劉劊劌劍劏劑劚勁動務勛勝勞勢勩勱勳勵勸勻匭匯匱區協卹卻卽厙厠厤厭厲厴參叄叢吒吳吶呂咼員唄唸問啓啞啟啢喎喚喪喫喬單喲嗆嗇嗊嗎嗚嗩嗶嘆嘍嘓嘔嘖嘗嘜嘩嘮嘯嘰嘵嘸嘽噁噓噚噝噠噥噦噯噲噴噸噹嚀嚇嚌嚐嚕嚙嚥嚦嚨嚮嚲嚳嚴嚶囀囁囂囅囈囉囌囑囪圇國圍園圓圖團垻埡埰執堅堊堖堝堯報場塊塋塏塒塗塚塢塤塵塹墊墜墮墰墳墶墻墾壇壋壎壓壘壙壚壜壞壟壠壢壩壪壯壺壼壽夠夢夥夾奐奧奩奪奬奮奼妝姍姦娛婁婦婭媧媯媰媼媽嫋嫗嫵嫺嫻嫿嬀嬃嬈嬋嬌嬙嬡嬤嬪嬰嬸孃孋孌孫學孿宮寀寢實寧審寫寬寵寶將專尋對導尷屆屍屓屜屢層屨屬岡峯峴島峽崍崑崗崙崢崬嵐嵗嵾嶁嶄嶇嶔嶗嶠嶢嶧嶨嶮嶸嶺嶼嶽巋巒巔巖巰巹帥師帳帶幀幃幓幗幘幟幣幫幬幷幹幾庫廁廂廄廈廎廕廚廝廟廠廡廢廣廩廬廳弒弔弳張強彆彈彌彎彔彙彠彥彫彲彿後徑從徠復徵徹恆恥悅悞悵悶悽惡惱惲惻愛愜愨愴愷愾慄態慍慘慚慟慣慤慪慫慮慳慶慺慼慾憂憊憐憑憒憖憚憤憫憮憲憶懇應懌懍懞懟懣懤懨懲懶懷懸懺懼懾戀戇戔戧戩戰戱戲戶扞拋拚挩挱挾捨捫捱捲掃掄掆掗掙掛採揀揚換揮揯損搖搗搧搵搶摑摜摟摯摳摶摺摻撈撏撐撓撝撟撣撥撫撲撳撻撾撿擁擄擇擊擋擓擔據擠擡擣擬擯擰擱擲擴擷擺擻擼擽擾攄攆攏攔攖攙攛攜攝攢攣攤攪攬敎敓敗敘敵數斂斃斆斕斬斷於旂旣昇時晉晝暈暉暘暢暫曄曆曇曉曏曖曠曨曬書會朧朮東枴柵柺査桿梔梘條梟梲棄棊棖棗棟棡棧棲棶椏椲楊楓楨業極榘榦榪榮榲榿構槍槓槤槧槨槮槳槶槼樁樂樅樑樓標樞樢樣樧樫樳樸樹樺樿橈橋機橢橫檁檉檔檜檟檢檣檮檯檳檸檻櫃櫓櫚櫛櫝櫞櫟櫥櫧櫨櫪櫫櫬櫱櫳櫸櫻欄欅權欏欒欖欞欽歎歐歟歡歲歷歸歿殘殞殤殨殫殭殮殯殰殲殺殻殼毀毆毿氂氈氌氣氫氬氳氾汎汙決沒沖況泝洩洶浹涇涗涼淒淚淥淨淩淪淵淶淺渙減渢渦測渾湊湞湧湯溈準溝溫溮溳溼滄滅滌滎滙滬滯滲滷滸滻滾滿漁漊漚漢漣漬漲漵漸漿潁潑潔潙潚潛潤潯潰潷潿澀澆澇澐澗澠澤澦澩澮澱澾濁濃濄濕濘濚濛濜濟濤濧濫濰濱濺濼濾瀂瀅瀆瀇瀉瀋瀏瀕瀘瀝瀟瀠瀦瀧瀨瀰瀲瀾灃灄灑灕灘灝灡灣灤灧灩災為烏烴無煉煒煙煢煥煩煬煱熅熒熗熱熲熾燁燈燉燒燙燜營燦燬燭燴燶燻燼燾爍爐爛爭爲爺爾牀牆牘牴牽犖犛犢犧狀狹狽猙猶猻獁獃獄獅獎獨獪獫獮獰獱獲獵獷獸獺獻獼玀現琱琺琿瑋瑒瑣瑤瑩瑪瑲璉璡璣璦璫璯環璵璸璽璿瓊瓏瓔瓚甌甕產産畝畢畫異畵當疇疊痙痠痾瘂瘋瘍瘓瘞瘡瘧瘮瘲瘺瘻療癆癇癉癒癘癟癡癢癤癥癧癩癬癭癮癰癱癲發皁皚皰皸皺盃盜盞盡監盤盧盪眞眥眾睏睜睞瞘瞜瞞瞶瞼矇矓矚矯硃硜硤硨硯碕碩碭碸確碼碽磑磚磠磣磧磯磽磾礄礎礙礦礪礫礬礱祕祿禍禎禕禡禦禪禮禰禱禿秈稅稈稏稜稟種稱穀穇穌積穎穠穡穢穩穫穭窩窪窮窯窵窶窺竄竅竇竈竊竪競筆筍筧筴箇箋箏箚節範築篋篔篠篤篩篳簀簍簑簞簡簣簫簹簽簾籃籌籔籙籛籜籟籠籤籩籪籬籮籲粵糉糝糞糧糰糲糴糶糹糾紀紂約紅紆紇紈紉紋納紐紓純紕紖紗紘紙級紛紜紝紡紬紮細紱紲紳紵紹紺紼紿絀終絃組絅絆絎結絕絛絝絞絡絢給絨絰統絲絳絶絹綁綃綆綈綉綌綏綐綑經綜綞綠綢綣綫綬維綯綰綱網綳綴綵綸綹綺綻綽綾綿緄緇緊緋緑緒緓緔緗緘緙線緝緞締緡緣緦編緩緬緯緱緲練緶緹緻緼縈縉縊縋縐縑縕縗縛縝縞縟縣縧縫縭縮縱縲縳縴縵縶縷縹總績繃繅繆繒織繕繚繞繡繢繩繪繫繭繮繯繰繳繸繹繼繽繾繿纇纈纊續纍纏纓纔纖纘纜缽罃罈罌罎罰罵罷羅羆羈羋羣羥羨義羶習翫翬翹翽耬耮聖聞聯聰聲聳聵聶職聹聽聾肅脅脈脛脣脩脫脹腎腖腡腦腫腳腸膃膕膚膞膠膩膽膾膿臉臍臏臘臚臟臠臢臥臨臺與興舉舊舖舘艙艤艦艫艱艷芻苧茲荊莊莖莢莧華菴菸萇萊萬萴萵葉葒葤葦葯葷蒐蒓蒔蒕蒞蒼蓀蓆蓋蓮蓯蓴蓽蔔蔘蔞蔣蔥蔦蔭蕁蕆蕎蕒蕓蕕蕘蕢蕩蕪蕭蕷薀薈薊薌薑薔薘薟薦薩薴薵薹薺藍藎藝藥藪藭藴藶藹藺蘀蘄蘆蘇蘊蘋蘚蘞蘢蘭蘺蘿虆處虛虜號虧虯蛺蛻蜆蝕蝟蝦蝨蝸螄螞螢螮螻螿蟄蟈蟎蟣蟬蟯蟲蟶蟻蠁蠅蠆蠍蠐蠑蠔蠟蠣蠨蠱蠶蠻衆衊術衕衚衛衝袞袷裊裏補裝裡製複褌褘褲褳褸褻襇襉襏襖襝襠襤襪襬襯襲襴覈見覎規覓視覘覡覥覦親覬覯覲覷覺覽覿觀觴觶觸訁訂訃計訊訌討訐訒訓訕訖託記訛訝訟訢訣訥訩訪設許訴訶診註証詁詆詎詐詒詔評詖詗詘詛詞詠詡詢詣試詩詫詬詭詮詰話該詳詵詼詿誄誅誆誇誌認誑誒誕誘誚語誠誡誣誤誥誦誨說説誰課誶誹誼誾調諂諄談諉請諍諏諑諒論諗諛諜諝諞諡諢諤諦諧諫諭諮諱諳諶諷諸諺諼諾謀謁謂謄謅謊謎謐謔謖謗謙謚講謝謠謡謨謫謬謭謳謹謾譁證譎譏譖識譙譚譜譟譫譭譯議譴護譸譽譾讀讅變讋讌讎讒讓讕讖讚讜讞谿豈豎豐豔豬豶貍貓貙貝貞貟負財貢貧貨販貪貫責貯貰貲貳貴貶買貸貺費貼貽貿賀賁賂賃賄賅資賈賊賑賒賓賕賙賚賜賞賠賡賢賣賤賦賧質賫賬賭賰賴賵賺賻購賽賾贄贅贇贈贊贋贍贏贐贓贔贖贗贛贜赬趕趙趨趲跡踐踰踴蹌蹕蹟蹠蹣蹤蹺躂躉躊躋躍躎躑躒躓躕躚躡躥躦躪軀車軋軌軍軑軒軔軛軟軤軫軲軸軹軺軻軼軾較輅輇輈載輊輒輓輔輕輛輜輝輞輟輥輦輩輪輬輯輳輸輻輼輾輿轀轂轄轅轆轉轍轎轔轟轡轢轤辦辭辮辯農迴逕這連週進遊運過達違遙遜遞遠遡適遲遶遷選遺遼邁還邇邊邏邐郟郵鄆鄉鄒鄔鄖鄧鄭鄰鄲鄴鄶鄺酇酈醃醖醜醞醟醣醫醬醱釀釁釃釅釋釐釒釓釔釕釗釘釙針釣釤釦釧釩釵釷釹釺釾鈀鈁鈃鈄鈅鈈鈉鈍鈎鈐鈑鈒鈔鈕鈞鈡鈣鈥鈦鈧鈮鈰鈳鈴鈷鈸鈹鈺鈽鈾鈿鉀鉅鉆鉈鉉鉋鉍鉑鉕鉗鉚鉛鉞鉢鉤鉦鉬鉭鉳鉶鉸鉺鉻鉿銀銃銅銍銑銓銖銘銚銛銜銠銣銥銦銨銩銪銫銬銱銳銷銹銻銼鋁鋃鋅鋇鋌鋏鋒鋙鋝鋟鋣鋤鋥鋦鋨鋩鋪鋭鋮鋯鋰鋱鋶鋸鋼錁錄錆錇錈錏錐錒錕錘錙錚錛錟錠錡錢錦錨錩錫錮錯録錳錶錸錼鍀鍁鍃鍅鍆鍇鍈鍊鍋鍍鍔鍘鍚鍛鍠鍤鍥鍩鍬鍰鍵鍶鍺鍼鍾鎂鎄鎇鎊鎌鎔鎖鎘鎚鎛鎡鎢鎣鎦鎧鎩鎪鎬鎭鎮鎰鎲鎳鎵鎶鎸鎿鏃鏇鏈鏌鏍鏐鏑鏗鏘鏜鏝鏞鏟鏡鏢鏤鏨鏰鏵鏷鏹鏺鏽鐃鐋鐐鐒鐓鐔鐘鐙鐝鐠鐥鐦鐧鐨鐫鐮鐯鐲鐳鐵鐶鐸鐺鐿鑄鑊鑌鑑鑒鑔鑕鑞鑠鑣鑥鑭鑰鑱鑲鑷鑹鑼鑽鑾鑿钁钂長門閂閃閆閈閉開閌閎閏閑閒間閔閘閡閣閤閥閨閩閫閬閭閱閲閶閹閻閼閽閾閿闃闆闇闈闊闋闌闍闐闒闓闔闕闖關闞闠闡闢闤闥陘陝陞陣陰陳陸陽隉隊階隕際隨險隯隱隴隸隻雋雖雙雛雜雞離難雲電霑霢霧霽靂靄靆靈靉靚靜靝靦靨鞏鞝鞦鞽韁韃韆韉韋韌韍韓韙韜韝韞韻響頁頂頃項順頇須頊頌頎頏預頑頒頓頗領頜頡頤頦頭頮頰頲頴頷頸頹頻頽顆題額顎顏顒顓顔願顙顛類顢顥顧顫顬顯顰顱顳顴風颭颮颯颱颳颶颸颺颻颼飀飄飆飈飛飠飢飣飥飩飪飫飭飯飱飲飴飼飽飾飿餃餄餅餈餉養餌餎餏餑餒餓餕餖餘餚餛餜餞餡館餬餱餳餵餶餷餺餼餾餿饁饃饅饈饉饊饋饌饑饒饗饜饞饢馬馭馮馱馳馴馹駁駐駑駒駔駕駘駙駛駝駟駡駢駭駰駱駸駿騁騂騅騌騍騎騏騖騙騤騧騫騭騮騰騶騷騸騾驀驁驂驃驄驅驊驌驍驏驕驗驚驛驟驢驤驥驦驪驫骯髏髒體髕髖髮鬆鬍鬚鬢鬥鬧鬨鬩鬮鬱鬹魎魘魚魛魢魨魯魴魷魺鮁鮃鮊鮋鮍鮎鮐鮑鮒鮓鮚鮜鮝鮞鮣鮦鮪鮫鮭鮮鮳鮶鮺鯀鯁鯇鯉鯊鯒鯔鯕鯖鯗鯛鯝鯡鯢鯤鯧鯨鯪鯫鯰鯴鯷鯽鯿鰁鰂鰃鰆鰈鰉鰌鰍鰏鰐鰒鰓鰛鰜鰟鰠鰣鰥鰧鰨鰩鰭鰮鰱鰲鰳鰵鰷鰹鰺鰻鰼鰾鱂鱅鱈鱉鱒鱔鱖鱗鱘鱝鱟鱠鱣鱤鱧鱨鱭鱯鱷鱸鱺鳥鳧鳩鳬鳲鳳鳴鳶鳾鴆鴇鴉鴒鴕鴛鴝鴞鴟鴣鴦鴨鴯鴰鴴鴷鴻鴿鵁鵂鵃鵐鵑鵒鵓鵜鵝鵠鵡鵪鵬鵮鵯鵰鵲鵷鵾鶄鶇鶉鶊鶓鶖鶘鶚鶡鶥鶩鶪鶬鶯鶲鶴鶹鶺鶻鶼鶿鷀鷁鷂鷄鷉鷊鷓鷖鷗鷙鷚鷥鷦鷫鷯鷲鷳鷴鷸鷹鷺鷽鸂鸇鸊鸌鸏鸕鸘鸚鸛鸝鸞鹵鹹鹺鹼鹽麗麥麩麪麫麯麴麵麼麽黃黌點黨黲黴黶黷黽黿鼂鼉鼕鼴齊齋齎齏齒齔齕齗齙齜齟齠齡齣齦齧齪齬齲齶齷龍龎龐龑龔龕龜鿁鿓";
  var T2S_VALUES = "㑔㑇㐹刾㘎㚯㛣㟆㤘㨫㧐擜䀥鿎䌶䌺䌻䌿䌾䍠䎬䙌䜧䞍䦂鿏䥾䦶䦷䯅鲃䲣䲝鳚鳤鹮丢并干乱亘亚伫布占并来仑侣局俣系伣侠伡私伥俩俫仓个们幸伦㑈伟㐽侧侦伪㐷杰伧伞备家佣偬传伛债伤倾偻仅佥侨仆伪侥偾雇价仪俊侬亿侩俭傤傧俦侪尽偿优储俪㑩傩傥俨凶兑儿兖内两册胄幂净冻凛凯别删刭则克刹刬刚剥剐剀创铲划札剧刘刽刿剑㓥剂㔉劲动务勋胜劳势勚劢勋励劝匀匦汇匮区协恤却即厍厕历厌厉厣参叁丛咤吴呐吕呙员呗念问启哑启唡㖞唤丧吃乔单哟呛啬唝吗呜唢哔叹喽啯呕啧尝唛哗唠啸叽哓呒啴恶嘘㖊咝哒哝哕嗳哙喷吨当咛吓哜尝噜啮咽呖咙向亸喾严嘤啭嗫嚣冁呓啰苏嘱囱囵国围园圆图团坝垭采执坚垩垴埚尧报场块茔垲埘涂冢坞埙尘堑垫坠堕坛坟垯墙垦坛垱埙压垒圹垆坛坏垄垅坜坝塆壮壶壸寿够梦伙夹奂奥奁夺奖奋姹妆姗奸娱娄妇娅娲妫㛀媪妈袅妪妩娴娴婳妫媭娆婵娇嫱嫒嬷嫔婴婶娘㛤娈孙学孪宫采寝实宁审写宽宠宝将专寻对导尴届尸屃屉屡层屦属冈峰岘岛峡崃昆岗仑峥岽岚岁㟥嵝崭岖嵚崂峤峣峄峃崄嵘岭屿岳岿峦巅岩巯卺帅师帐带帧帏㡎帼帻帜币帮帱并干几库厕厢厩厦庼荫厨厮庙厂庑废广廪庐厅弑吊弪张强别弹弥弯录汇彟彦雕彨佛后径从徕复征彻恒耻悦悮怅闷凄恶恼恽恻爱惬悫怆恺忾栗态愠惨惭恸惯悫怄怂虑悭庆㥪戚欲忧惫怜凭愦慭惮愤悯怃宪忆恳应怿懔蒙怼懑㤽恹惩懒怀悬忏惧慑恋戆戋戗戬战戯戏户捍抛拼捝挲挟舍扪挨卷扫抡㧏挜挣挂采拣扬换挥搄损摇捣扇揾抢掴掼搂挚抠抟折掺捞挦撑挠㧑挢掸拨抚扑揿挞挝捡拥掳择击挡㧟担据挤抬捣拟摈拧搁掷扩撷摆擞撸㧰扰摅撵拢拦撄搀撺携摄攒挛摊搅揽教敚败叙敌数敛毙敩斓斩断于旗既升时晋昼晕晖旸畅暂晔历昙晓向暧旷昽晒书会胧术东拐栅拐查杆栀枧条枭棁弃棋枨枣栋㭎栈栖梾桠㭏杨枫桢业极矩干杩荣榅桤构枪杠梿椠椁椮桨椢椝桩乐枞梁楼标枢㭤样榝㭴桪朴树桦椫桡桥机椭横檩柽档桧槚检樯梼台槟柠槛柜橹榈栉椟橼栎橱槠栌枥橥榇蘖栊榉樱栏榉权椤栾榄棂钦叹欧欤欢岁历归殁残殒殇㱮殚僵殓殡㱩歼杀壳壳毁殴毵牦毡氇气氢氩氲泛泛污决没冲况溯泄汹浃泾涚凉凄泪渌净凌沦渊涞浅涣减沨涡测浑凑浈涌汤沩准沟温浉涢湿沧灭涤荥汇沪滞渗卤浒浐滚满渔溇沤汉涟渍涨溆渐浆颍泼洁沩㴋潜润浔溃滗涠涩浇涝沄涧渑泽滪泶浍淀㳠浊浓㳡湿泞溁蒙浕济涛㳔滥潍滨溅泺滤澛滢渎㲿泻沈浏濒泸沥潇潆潴泷濑弥潋澜沣滠洒漓滩灏㳕湾滦滟滟灾为乌烃无炼炜烟茕焕烦炀㶽煴荧炝热颎炽烨灯炖烧烫焖营灿毁烛烩㶶熏烬焘烁炉烂争为爷尔床墙牍抵牵荦牦犊牺状狭狈狰犹狲犸呆狱狮奖独狯猃狝狞㺍获猎犷兽獭献猕猡现雕珐珲玮玚琐瑶莹玛玱琏琎玑瑷珰㻅环玙瑸玺璇琼珑璎瓒瓯瓮产产亩毕画异画当畴叠痉酸疴痖疯疡痪瘗疮疟瘆疭瘘瘘疗痨痫瘅愈疠瘪痴痒疖症疬癞癣瘿瘾痈瘫癫发皂皑疱皲皱杯盗盏尽监盘卢荡真眦众困睁睐眍䁖瞒瞆睑蒙眬瞩矫朱硁硖砗砚埼硕砀砜确码䂵硙砖硵碜碛矶硗䃅硚础碍矿砺砾矾砻秘禄祸祯祎祃御禅礼祢祷秃籼税秆䅉棱禀种称谷䅟稣积颖秾穑秽稳获穞窝洼穷窑窎窭窥窜窍窦灶窃竖竞笔笋笕䇲个笺筝札节范筑箧筼筿笃筛筚箦篓蓑箪简篑箫筜签帘篮筹䉤箓篯箨籁笼签笾簖篱箩吁粤粽糁粪粮团粝籴粜纟纠纪纣约红纡纥纨纫纹纳纽纾纯纰纼纱纮纸级纷纭纴纺䌷扎细绂绁绅纻绍绀绋绐绌终弦组䌹绊绗结绝绦绔绞络绚给绒绖统丝绛绝绢绑绡绠绨绣绤绥䌼捆经综缍绿绸绻线绶维绹绾纲网绷缀彩纶绺绮绽绰绫绵绲缁紧绯绿绪绬绱缃缄缂线缉缎缔缗缘缌编缓缅纬缑缈练缏缇致缊萦缙缢缒绉缣缊缞缚缜缟缛县绦缝缡缩纵缧䌸纤缦絷缕缥总绩绷缫缪缯织缮缭绕绣缋绳绘系茧缰缳缲缴䍁绎继缤缱䍀颣缬纩续累缠缨才纤缵缆钵䓨坛罂坛罚骂罢罗罴羁芈群羟羡义膻习玩翚翘翙耧耢圣闻联聪声耸聩聂职聍听聋肃胁脉胫唇修脱胀肾胨脶脑肿脚肠腽腘肤䏝胶腻胆脍脓脸脐膑腊胪脏脔臜卧临台与兴举旧铺馆舱舣舰舻艰艳刍苎兹荆庄茎荚苋华庵烟苌莱万荝莴叶荭荮苇药荤搜莼莳蒀莅苍荪席盖莲苁莼荜卜参蒌蒋葱茑荫荨蒇荞荬芸莸荛蒉荡芜萧蓣蕰荟蓟芗姜蔷荙莶荐萨苧䓓苔荠蓝荩艺药薮䓖蕴苈蔼蔺萚蕲芦苏蕴苹藓蔹茏兰蓠萝蔂处虚虏号亏虬蛱蜕蚬蚀猬虾虱蜗蛳蚂萤䗖蝼螀蛰蝈螨虮蝉蛲虫蛏蚁蚃蝇虿蝎蛴蝾蚝蜡蛎蟏蛊蚕蛮众蔑术同胡卫冲衮夹袅里补装里制复裈袆裤裢褛亵裥裥袯袄裣裆褴袜摆衬袭襕核见觃规觅视觇觋觍觎亲觊觏觐觑觉览觌观觞觯触讠订讣计讯讧讨讦讱训讪讫托记讹讶讼䜣诀讷讻访设许诉诃诊注证诂诋讵诈诒诏评诐诇诎诅词咏诩询诣试诗诧诟诡诠诘话该详诜诙诖诔诛诓夸志认诳诶诞诱诮语诚诫诬误诰诵诲说说谁课谇诽谊訚调谄谆谈诿请诤诹诼谅论谂谀谍谞谝谥诨谔谛谐谏谕咨讳谙谌讽诸谚谖诺谋谒谓誊诌谎谜谧谑谡谤谦谥讲谢谣谣谟谪谬谫讴谨谩哗证谲讥谮识谯谭谱噪谵毁译议谴护诪誉谫读谉变詟䜩雠谗让谰谶赞谠谳溪岂竖丰艳猪豮狸猫䝙贝贞贠负财贡贫货贩贪贯责贮贳赀贰贵贬买贷贶费贴贻贸贺贲赂赁贿赅资贾贼赈赊宾赇赒赉赐赏赔赓贤卖贱赋赕质赍账赌䞐赖赗赚赙购赛赜贽赘赟赠赞赝赡赢赆赃赑赎赝赣赃赪赶赵趋趱迹践逾踊跄跸迹跖蹒踪跷跶趸踌跻跃䟢踯跞踬蹰跹蹑蹿躜躏躯车轧轨军轪轩轫轭软轷轸轱轴轵轺轲轶轼较辂辁辀载轾辄挽辅轻辆辎辉辋辍辊辇辈轮辌辑辏输辐辒辗舆辒毂辖辕辘转辙轿辚轰辔轹轳办辞辫辩农回径这连周进游运过达违遥逊递远溯适迟绕迁选遗辽迈还迩边逻逦郏邮郓乡邹邬郧邓郑邻郸邺郐邝酂郦腌酝丑酝蒏糖医酱酦酿衅酾酽释厘钅钆钇钌钊钉钋针钓钐扣钏钒钗钍钕钎䥺钯钫钘钭钥钚钠钝钩钤钣钑钞钮钧钟钙钬钛钪铌铈钶铃钴钹铍钰钸铀钿钾巨钻铊铉铇铋铂钷钳铆铅钺钵钩钲钼钽锫铏铰铒铬铪银铳铜铚铣铨铢铭铫铦衔铑铷铱铟铵铥铕铯铐铞锐销锈锑锉铝锒锌钡铤铗锋铻锊锓铘锄锃锔锇铓铺锐铖锆锂铽锍锯钢锞录锖锫锩铔锥锕锟锤锱铮锛锬锭锜钱锦锚锠锡锢错录锰表铼镎锝锨锪钫钔锴锳炼锅镀锷铡钖锻锽锸锲锘锹锾键锶锗针钟镁锿镅镑镰镕锁镉锤镈镃钨蓥镏铠铩锼镐镇镇镒镋镍镓鿔镌镎镞旋链镆镙镠镝铿锵镗镘镛铲镜镖镂錾镚铧镤镪䥽锈铙铴镣铹镦镡钟镫镢镨䦅锎锏镄镌镰䦃镯镭铁镮铎铛镱铸镬镔鉴鉴镲锧镴铄镳镥镧钥镵镶镊镩锣钻銮凿镢镋长门闩闪闫闬闭开闶闳闰闲闲间闵闸阂阁合阀闺闽阃阆闾阅阅阊阉阎阏阍阈阌阒板暗闱阔阕阑阇阗阘闿阖阙闯关阚阓阐辟阛闼陉陕升阵阴陈陆阳陧队阶陨际随险陦隐陇隶只隽虽双雏杂鸡离难云电沾霡雾霁雳霭叇灵叆靓静靔腼靥巩绱秋鞒缰鞑千鞯韦韧韨韩韪韬鞲韫韵响页顶顷项顺顸须顼颂颀颃预顽颁顿颇领颌颉颐颏头颒颊颋颕颔颈颓频颓颗题额颚颜颙颛颜愿颡颠类颟颢顾颤颥显颦颅颞颧风飐飑飒台刮飓飔飏飖飕飗飘飙飚飞饣饥饤饦饨饪饫饬饭飧饮饴饲饱饰饳饺饸饼糍饷养饵饹饻饽馁饿馂饾余肴馄馃饯馅馆糊糇饧喂馉馇馎饩馏馊馌馍馒馐馑馓馈馔饥饶飨餍馋馕马驭冯驮驰驯驲驳驻驽驹驵驾骀驸驶驼驷骂骈骇骃骆骎骏骋骍骓骔骒骑骐骛骗骙䯄骞骘骝腾驺骚骟骡蓦骜骖骠骢驱骅骕骁骣骄验惊驿骤驴骧骥骦骊骉肮髅脏体髌髋发松胡须鬓斗闹哄阋阄郁鬶魉魇鱼鱽鱾鲀鲁鲂鱿鲄鲅鲆鲌鲉鲏鲇鲐鲍鲋鲊鲒鲘鲞鲕䲟鲖鲔鲛鲑鲜鲓鲪鲝鲧鲠鲩鲤鲨鲬鲻鲯鲭鲞鲷鲴鲱鲵鲲鲳鲸鲮鲰鲶鲺鳀鲫鳊鳈鲗鳂䲠鲽鳇䲡鳅鲾鳄鳆鳃鳁鳒鳑鳋鲥鳏䲢鳎鳐鳍鳁鲢鳌鳓鳘鲦鲣鲹鳗鳛鳔鳉鳙鳕鳖鳟鳝鳜鳞鲟鲼鲎鲙鳣鳡鳢鲿鲚鳠鳄鲈鲡鸟凫鸠凫鸤凤鸣鸢䴓鸩鸨鸦鸰鸵鸳鸲鸮鸱鸪鸯鸭鸸鸹鸻䴕鸿鸽䴔鸺鸼鹀鹃鹆鹁鹈鹅鹄鹉鹌鹏鹐鹎雕鹊鹓鹍䴖鸫鹑鹒鹋鹙鹕鹗鹖鹛鹜䴗鸧莺鹟鹤鹠鹡鹘鹣鹚鹚鹢鹞鸡䴘鹝鹧鹥鸥鸷鹨鸶鹪鹔鹩鹫鹇鹇鹬鹰鹭鸴㶉鹯䴙鹱鹲鸬鹴鹦鹳鹂鸾卤咸鹾碱盐丽麦麸面面曲曲面么么黄黉点党黪霉黡黩黾鼋鼌鼍冬鼹齐斋赍齑齿龀龁龂龅龇龃龆龄出龈啮龊龉龋腭龌龙厐庞䶮龚龛龟䜤鿒";

  // src/core/variants.js
  var T2S = /* @__PURE__ */ new Map();
  for (let i = 0; i < T2S_KEYS.length; i += 1) {
    T2S.set(T2S_KEYS.charCodeAt(i), T2S_VALUES.charCodeAt(i));
  }
  var EXTRA_T2S_PAIRS = "価价円圆図图発发変变髪发広广険险剣剑売卖続续読读転转軽轻鉄铁楽乐薬药戦战戯戏経经済济実实検检験验権权対对応应営营栄荣桜樱沢泽択择訳译釈释気气帰归斉齐歳岁焼烧縁缘総总聴听脳脑顔颜竜龙亀龟黒黑黙默歯齿児儿県县悪恶圧压囲围隠隐恵惠絵绘拡扩覚觉関关歓欢観观勧劝厳严処处奨奖証证浄净縄绳譲让醸酿粋粹酔醉摂摄専专銭钱捜搜挿插巣巢窓窗騒骚増增蔵藏帯带滝泷単单団团弾弹遅迟鋳铸庁厅徴征懲惩塚冢逓递伝传闘斗悩恼覇霸廃废拝拜抜拔浜滨仏佛辺边舗铺歩步豊丰満满揺摇様样謡谣頼赖覧览両两猟猎緑绿涙泪塁垒霊灵齢龄暦历労劳";
  for (let i = 0; i + 1 < EXTRA_T2S_PAIRS.length; i += 2) {
    T2S.set(EXTRA_T2S_PAIRS.charCodeAt(i), EXTRA_T2S_PAIRS.charCodeAt(i + 1));
  }
  var COLON_LOOKALIKES = /* @__PURE__ */ new Set([8758, 65072, 65109]);
  function mapCodeUnit(code) {
    if (code >= 65281 && code <= 65374) return code - 65248;
    if (code === 12288) return 32;
    const mapped = T2S.get(code);
    if (mapped !== void 0) return mapped;
    if (COLON_LOOKALIKES.has(code)) return 58;
    if (code === 12316) return 126;
    if (code === 8213) return 45;
    if (code >= 63744 && code <= 64255) {
      try {
        const compat = String.fromCharCode(code).normalize("NFKC");
        if (compat.length === 1 && compat.charCodeAt(0) !== code) return mapCodeUnit(compat.charCodeAt(0));
      } catch {
      }
    }
    return code;
  }
  function normalizeDetection(input) {
    const text = String(input ?? "");
    let out = "";
    let last = 0;
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      const mapped = mapCodeUnit(code);
      if (mapped !== code) {
        out += text.slice(last, i) + String.fromCharCode(mapped);
        last = i + 1;
      }
    }
    return last === 0 ? text : out + text.slice(last);
  }
  function matchSlice(original, match, groupIndex = 0) {
    const indices = match && match.indices && match.indices[groupIndex];
    if (!indices) return match ? match[groupIndex] ?? "" : "";
    return String(original ?? "").slice(indices[0], indices[1]);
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
  var LEADING_LIST_RE = /^\s*(?:[-*•·]\s+|\d{1,2}\s*[、.．)）:：]\s*)/;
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
    text = text.replace(/[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u206A-\u206F\uFEFF]/g, "");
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
    text = normalizeDetection(text);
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
    const original = String(line ?? "");
    const m = LEADING_LIST_RE.exec(normalizeDetection(original));
    return m ? original.slice(m[0].length) : original;
  }
  function stripLeadingAnjiaPrefix(line) {
    const original = String(line ?? "");
    const m = /^\s*(?:第[一二三四五六七八九十百零〇两\d]+个?\s*)?(?:安价)\s*[：:]\s*/u.exec(normalizeDetection(original));
    return m ? original.slice(m[0].length) : original;
  }
  function isSeparatorOnlyLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return true;
    return SEPARATOR_ONLY_RE.test(trimmed) || SEPARATOR_WORD_RE.test(normalizeDetection(trimmed));
  }
  function extractOptionTitle(content) {
    const lines = String(content ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
    if (!lines.length) return "";
    for (let i = 0; i < Math.min(lines.length, 4); i += 1) {
      const rawLine = stripLeadingListMarker(lines[i]);
      const m = /^(?:名|名称|名字)\s*[：:]\s*(.+)$/u.exec(normalizeDetection(rawLine));
      if (m && m[1].trim()) {
        const originalTitle = rawLine.slice(rawLine.length - m[1].length).trim();
        if (originalTitle) return originalTitle;
      }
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

  // src/core/weights.js
  var MAX_WEIGHT_PER_MARKER = 100;
  var MAX_SUBMISSION_WEIGHT = 1e3;
  var NUM_PATTERN = "(?:[0-9０-９]+(?:[.．][0-9０-９]+)?|[零〇一二两三四五六七八九十]{1,3})";
  var NUM_RE = new RegExp(`^(${NUM_PATTERN})$`, "u");
  var CN_DIGITS = { 零: 0, "〇": 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function roundWeight(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }
  function formatWeight(value) {
    const n = roundWeight(value);
    return String(n);
  }
  function parseWeightNumber(raw) {
    const text = String(raw ?? "").normalize("NFKC").trim();
    if (!text) return null;
    let value = NaN;
    if (/^\d+(?:\.\d+)?$/.test(text)) {
      value = Number(text);
    } else if (/^[零〇一二两三四五六七八九十]{1,3}$/.test(text)) {
      if (text.length === 1) value = CN_DIGITS[text] ?? NaN;
      else if (text[0] === "十") value = 10 + (CN_DIGITS[text[1]] ?? 0) * (text.length === 2 ? 1 : 0);
      else if (text[1] === "十") value = (CN_DIGITS[text[0]] ?? 0) * 10 + (text[2] ? CN_DIGITS[text[2]] ?? 0 : 0);
      else value = NaN;
    }
    if (!Number.isFinite(value) || value <= 0 || value > MAX_WEIGHT_PER_MARKER) return null;
    return roundWeight(value);
  }
  function matchBracketMarker(innerRaw) {
    const inner = normalizeDetection(innerRaw).normalize("NFKC").trim().replace(/\s+/g, " ");
    if (!inner) return null;
    const num = "([0-9]+(?:\\.[0-9]+)?|[零〇一二两三四五六七八九十]{1,3})";
    let m;
    m = new RegExp(`^(?:权重|weight)\\s*(?:[×x*]\\s*|[:=]\\s*|为\\s*|是\\s*)?${num}\\s*(?:倍)?(?:\\s*(?:的)?(?:权重|加权))?$`, "i").exec(inner);
    if (m) {
      const value = parseWeightNumber(m[1]);
      return value === null ? null : { type: "set", value };
    }
    m = new RegExp(`^(?:权重|weight)\\s*\\+\\s*${num}\\s*(?:倍|点|份|票)?$`, "i").exec(inner);
    if (m) {
      const value = parseWeightNumber(m[1]);
      return value === null ? null : { type: "add", value };
    }
    m = new RegExp(`^${num}\\s*倍(?:的)?(?:权重|加权)$`, "i").exec(inner);
    if (m) {
      const value = parseWeightNumber(m[1]);
      return value === null ? null : { type: "set", value };
    }
    m = new RegExp(`^(?:加权|增加?|追加)\\s*(?:[:=]\\s*)?(?:\\+\\s*)?${num}?\\s*(?:倍|点|份|票)?\\s*(?:权重|加权)?$`, "i").exec(inner);
    if (m && /^(?:加权|增加?|追加)/.test(inner)) {
      const value = parseWeightNumber(m[1] ?? "1");
      return value === null ? null : { type: "add", value };
    }
    if (/^权重$/.test(inner)) return { type: "add", value: 1 };
    return null;
  }
  var BRACKET_MARKER_RE = /[（(【\[{｛]\s*([^（）()【】\[\]{}｛｝]{1,24}?)\s*[）)】\]}｝]/gu;
  function stripBracketMarkers(line, sets, adds, markers) {
    let out = line;
    let changed = true;
    let guard = 0;
    while (changed && guard < 6) {
      changed = false;
      guard += 1;
      out = out.replace(BRACKET_MARKER_RE, (whole, inner, offset, str) => {
        const parsed = matchBracketMarker(inner);
        if (!parsed) return whole;
        if (parsed.type === "set") sets.push(parsed.value);
        else adds.push(parsed.value);
        markers.push({ type: parsed.type, value: parsed.value, raw: whole });
        changed = true;
        void offset;
        void str;
        return "";
      });
    }
    return out;
  }
  function applyUnbracketedMarker(rawLine, sets, adds, markers) {
    const original = String(rawLine ?? "");
    const normFull = normalizeDetection(original);
    const lead = normFull.length - normFull.trimStart().length;
    const trimmedNorm = normFull.trim();
    if (!trimmedNorm) return rawLine;
    const origTrimmed = original.slice(lead, lead + trimmedNorm.length);
    const trailing = "(?:[。.!！~～]+)?\\s*$";
    let m;
    const wholePatterns = [
      { re: new RegExp(`^(?:权重|weight)\\s*(?:[：:=×xX*]\\s*|为\\s*|是\\s*)?(${NUM_PATTERN})\\s*倍?${trailing}`, "diu"), type: "set" },
      { re: new RegExp(`^(?:权重|weight)\\s*[+＋]\\s*(${NUM_PATTERN})\\s*(?:倍|点|份|票)?${trailing}`, "diu"), type: "add" },
      { re: new RegExp(`^(${NUM_PATTERN})\\s*倍(?:的)?(?:权重|加权)${trailing}`, "diu"), type: "set" },
      { re: new RegExp(`^(?:加权)\\s*(?:[：:=]\\s*)?(?:[+＋]\\s*)?(${NUM_PATTERN})?\\s*(?:倍|点|份|票)?${trailing}`, "diu"), type: "add" },
      { re: new RegExp(`^[+＋]?\\s*(${NUM_PATTERN})\\s*(?:点|份|票)?\\s*(?:权重|加权)${trailing}`, "diu"), type: "add" },
      { re: new RegExp(`^(?:加|增加|追加)\\s*(${NUM_PATTERN})\\s*(?:点|份|票)?\\s*(?:权重|加权)${trailing}`, "diu"), type: "add" }
    ];
    for (const { re, type } of wholePatterns) {
      m = re.exec(trimmedNorm);
      if (!m) continue;
      const isWeightedWord = /^加权/.test(trimmedNorm);
      const rawNum = m[1];
      if (rawNum === void 0 && !isWeightedWord) continue;
      const value = parseWeightNumber(rawNum === void 0 ? "1" : rawNum);
      if (value === null) continue;
      if (type === "set") sets.push(value);
      else adds.push(value);
      markers.push({ type, value, raw: origTrimmed });
      return "";
    }
    const endPatterns = [
      { re: new RegExp(`(?:[\\s,，;；、]+)((?:权重|weight)\\s*(?:[：:=×xX*]\\s*|为\\s*|是\\s*)?(${NUM_PATTERN})\\s*倍?)\\s*${trailing}`, "diu"), type: "set" },
      { re: new RegExp(`(?:[\\s,，;；、]+)((?:权重|weight)\\s*[+＋]\\s*(${NUM_PATTERN})\\s*(?:倍|点|份|票)?)\\s*${trailing}`, "diu"), type: "add" },
      { re: new RegExp(`(?:[\\s,，;；、]+)((${NUM_PATTERN})\\s*倍(?:的)?(?:权重|加权))\\s*${trailing}`, "diu"), type: "set" },
      { re: new RegExp(`(?:[\\s,，;；、]+)(加权(?:\\s*[+＋]\\s*(${NUM_PATTERN}))?)\\s*${trailing}`, "du"), type: "add" },
      { re: new RegExp(`(?:[\\s,，;；、]+)((?:加|增加|追加)\\s*(${NUM_PATTERN})\\s*(?:点|份|票)?\\s*(?:权重|加权))\\s*${trailing}`, "du"), type: "add" },
      { re: new RegExp(`(?:[\\s,，;；、]+)((?:[+＋]\\s*)?(${NUM_PATTERN})\\s*(?:点|份|票)?\\s*(?:权重|加权))\\s*${trailing}`, "du"), type: "add" }
    ];
    for (const { re, type } of endPatterns) {
      m = re.exec(trimmedNorm);
      if (!m) continue;
      const rawNum = m[2];
      let value = null;
      if (rawNum === void 0) {
        if (!/加权/.test(m[1])) continue;
        value = 1;
      } else {
        value = parseWeightNumber(rawNum);
      }
      if (value === null) continue;
      if (type === "set") sets.push(value);
      else adds.push(value);
      markers.push({ type, value, raw: matchSlice(origTrimmed, m, 1).trim() });
      return origTrimmed.slice(0, m.index).replace(/[\s,，;；、]+$/u, "").trimEnd();
    }
    return rawLine;
  }
  function parseWeightAnnotations(rawContent) {
    const original = String(rawContent ?? "");
    if (!original) {
      return { content: "", weight: 1, baseSet: 1, addSum: 0, changed: false, markers: [] };
    }
    if (!/权重|加权|weight/i.test(normalizeDetection(original))) {
      return { content: original, weight: 1, baseSet: 1, addSum: 0, changed: false, markers: [] };
    }
    const sets = [];
    const adds = [];
    const markers = [];
    const lines = original.split("\n");
    const outLines = [];
    for (const line of lines) {
      let current = stripBracketMarkers(line, sets, adds, markers);
      for (let i = 0; i < 3 && current.trim(); i += 1) {
        const before = current;
        current = applyUnbracketedMarker(current, sets, adds, markers);
        if (current === before) break;
      }
      if (line.trim() && !current.trim()) continue;
      outLines.push(current);
    }
    if (!markers.length) {
      return { content: original, weight: 1, baseSet: 1, addSum: 0, changed: false, markers: [] };
    }
    let content = outLines.join("\n");
    content = content.split("\n").map((line) => line.replace(/^[ \t]+|[ \t]+$/g, "").replace(/[ \t]{2,}/g, " ")).join("\n");
    content = normalizePlainText(content, { keepParagraphs: true });
    content = content.replace(/[ \t]*[，,；;、]+[ \t]*$/u, "").trim();
    const baseSet = sets.length ? Math.max(...sets) : 1;
    const addSum = roundWeight(adds.reduce((sum, n) => sum + n, 0));
    const weight = Math.min(MAX_SUBMISSION_WEIGHT, roundWeight(baseSet + addSum));
    return { content, weight, baseSet, addSum, changed: true, markers };
  }
  function stripWrappingMarks(text) {
    let s = String(text ?? "").trim();
    s = s.replace(/^[《「『【\[（(]+/u, "").replace(/[》」』】\]）)]+$/u, "").trim();
    s = s.replace(/^[“”"'‘’]+|[“”"'‘’]+$/gu, "").trim();
    return s;
  }
  function cleanVoteTargetText(raw) {
    if (raw === null || raw === void 0) return null;
    let s = String(raw).trim();
    const norm = () => normalizeDetection(s);
    let m = /^:\s*/u.exec(norm());
    if (m) s = s.slice(m[0].length);
    m = /[。.!！~～]+$/u.exec(norm());
    if (m) s = s.slice(0, m.index);
    s = stripWrappingMarks(s);
    for (let i = 0; i < 4; i += 1) {
      const next = /^(?:我也|我要|我想|我选择|我选|我投|我|再|也|顺便|这边|这里|支持|附议|投给|给|为|帮|替)\s*/u.exec(norm());
      if (!next || !next[0]) break;
      s = s.slice(next[0].length);
      const trimmed = s.trimStart();
      s = trimmed;
    }
    s = stripWrappingMarks(s);
    if (!s) return null;
    const n = norm();
    if (Array.from(n).length > 30) return null;
    if (/[，,。；;！!？?:\n]/u.test(n)) return null;
    if (/^(?:这个|那个|这|那|它|他|她|大家|所有人|每人|有人|没人|可以|不能|不可以|不要|别|禁止|无法|不行|没用|没有|不打算|不想|不需要|不用|不值得|不准备|规则|权重|还能|也能|怎么|如何|什么|为什么|为啥|是否|能否|吗|呢|吧)/u.test(n)) return null;
    if (/(?:规则|机制|算法|概率|方法|方式|说明|计算|是什么|怎么算|怎么用|有用|没用|行不行|可以不|能不能|还能|也能|不要|不能|无法|禁止)$/u.test(n)) return null;
    return s;
  }
  var WEIGHT_WORD_RE = /加权/u;
  function extractWeightVoteLines(cleanedText) {
    const source = String(cleanedText ?? "");
    if (!source || !WEIGHT_WORD_RE.test(normalizeDetection(source))) {
      return { votes: [], remainingText: source };
    }
    const lines = source.split("\n");
    const votes = [];
    const out = [];
    for (const line of lines) {
      const normFull = normalizeDetection(line);
      const lead = normFull.length - normFull.trimStart().length;
      const trimmedNorm = normFull.trim();
      let vote = null;
      if (trimmedNorm && WEIGHT_WORD_RE.test(trimmedNorm)) {
        const trimmedOrig = line.slice(lead, lead + trimmedNorm.length);
        const m = parseVoteLine(trimmedNorm, trimmedOrig);
        if (m) vote = m;
      }
      if (vote) {
        votes.push(vote);
        out.push("");
      } else {
        out.push(line);
      }
    }
    return { votes, remainingText: normalizePlainText(out.join("\n"), { keepParagraphs: true }) };
  }
  function parseVoteLine(normalizedLine, originalLine = normalizedLine) {
    const trailing = "(?:[。.!！~～]+)?";
    const orig = String(originalLine);
    const charLength = (text) => Array.from(normalizeDetection(text)).length;
    let m;
    m = new RegExp(`^(?:安价\\s*(?:\\d{1,2}|[一二三四五六七八九十]{1,3})?\\s*:?\\s*)?加权(?:\\s*([+*x×])\\s*(\\d{1,2}))?\\s*${trailing}$`, "du").exec(normalizedLine);
    if (m) {
      const weight = m[1] ? parseVoteWeight(m[2]) : 1;
      return { targetText: null, weight, raw: orig, kind: "bare" };
    }
    m = new RegExp(`^(?:给|为|帮|替|投给)\\s*(.+?)\\s*加权(?:\\s*([+*x×])\\s*(\\d{1,2}))?\\s*${trailing}$`, "du").exec(normalizedLine);
    if (m) {
      const targetText = cleanVoteTargetText(matchSlice(orig, m, 1));
      if (targetText) return { targetText, weight: m[2] ? parseVoteWeight(m[3]) : 1, raw: orig, kind: "prefix" };
    }
    const trailingWeight = new RegExp("^(.*?\\S)\\s*([+*x×])\\s*(\\d{1,2})\\s*(?:[。.!！~～]+)?$", "du").exec(normalizedLine);
    const bodyEnd = trailingWeight ? trailingWeight.indices[1][1] : normalizedLine.replace(/[。.!！~～]+$/u, "").length;
    const lineBodyNorm = normalizedLine.slice(0, bodyEnd);
    const lineBodyOrig = orig.slice(0, bodyEnd);
    const tailWeight = trailingWeight ? parseVoteWeight(trailingWeight[3]) : 1;
    m = new RegExp("^加权\\s*:\\s*(.+?)\\s*$", "du").exec(lineBodyNorm);
    if (m) {
      const targetText = cleanVoteTargetText(matchSlice(lineBodyOrig, m, 1));
      if (targetText) return { targetText, weight: tailWeight, raw: orig, kind: "colon" };
    }
    m = new RegExp("^加权\\s+(.+?)\\s*$", "du").exec(lineBodyNorm);
    if (m) {
      const rawTargetNorm = m[1].trim();
      if (!/^(?:规则|机制|算法|概率|方法|方式|说明|是什么|怎么|如何|什么)/u.test(rawTargetNorm)) {
        const targetText = cleanVoteTargetText(matchSlice(lineBodyOrig, m, 1));
        if (targetText && charLength(targetText) <= 24) {
          return { targetText, weight: tailWeight, raw: orig, kind: "space" };
        }
      }
    }
    m = new RegExp(`^(.+?)\\s*加权(?:\\s*([+*x×])\\s*(\\d{1,2}))?\\s*${trailing}$`, "du").exec(normalizedLine);
    if (m) {
      const targetText = cleanVoteTargetText(matchSlice(orig, m, 1));
      if (targetText && charLength(targetText) <= 24) {
        return { targetText, weight: m[2] ? parseVoteWeight(m[3]) : 1, raw: orig, kind: "suffix" };
      }
    }
    return null;
  }
  function parseVoteWeight(raw) {
    const n = Number(String(raw).normalize("NFKC"));
    if (!Number.isFinite(n) || n <= 0) return 1;
    return Math.min(MAX_WEIGHT_PER_MARKER, roundWeight(n));
  }
  function extractQuoteInfo(rawContent) {
    const text = String(rawContent ?? "");
    let inner = null;
    let inlineReply = false;
    if (/\[quote(?:=[^\]]*)?\]/i.test(text)) {
      const tokenRe = /\[(\/?)quote(?:=[^\]]*)?\]/gi;
      let depth = 0;
      let start = -1;
      let end = -1;
      let m;
      while (m = tokenRe.exec(text)) {
        if (m[1] !== "/") {
          if (depth === 0) start = tokenRe.lastIndex;
          depth += 1;
        } else if (depth > 0) {
          depth -= 1;
          if (depth === 0) {
            end = m.index;
            break;
          }
        }
      }
      if (start < 0) return null;
      inner = text.slice(start, end >= 0 ? end : text.length);
    } else {
      const head = text.slice(0, 400);
      if (!/Reply\s*to\s*\[pid=/i.test(head)) return null;
      inner = head;
      inlineReply = true;
    }
    const pidMatch = /\[pid=(\d+)(?:,(\d+),(\d+))?\]/i.exec(inner.slice(0, 400));
    const pid = pidMatch ? Number(pidMatch[1]) : null;
    const tid = pidMatch && pidMatch[2] ? Number(pidMatch[2]) : null;
    const page = pidMatch && pidMatch[3] ? Number(pidMatch[3]) : null;
    const uidMatch = /Post by \[uid=(\d+)\]/i.exec(inner.slice(0, 400));
    const uid = uidMatch ? Number(uidMatch[1]) : null;
    let body = inner;
    if (inlineReply) {
      body = "";
    } else {
      const header = /^\s*\[pid=[^\]]+\]\s*(?:Reply)?\s*\[\/pid\]\s*(?:\[b\])?[\s\S]*?Post by \[uid=\d+\][\s\S]*?\[\/b\]\s*/i.exec(body);
      if (header) body = body.slice(header[0].length);
      else body = body.replace(/^\s*\[pid=[^\]]+\]\s*(?:Reply)?\s*\[\/pid\]\s*/i, "");
    }
    let cleaned = "";
    try {
      cleaned = cleanUbbToText(body);
    } catch {
      cleaned = "";
    }
    return {
      pid: Number.isFinite(pid) && pid > 0 ? pid : null,
      tid: Number.isFinite(tid) && tid > 0 ? tid : null,
      page: Number.isFinite(page) && page > 0 ? page : null,
      uid: Number.isFinite(uid) && uid > 0 ? uid : null,
      text: truncateText(cleaned.replace(/\s+/g, " ").trim(), 500)
    };
  }
  function describeWeightMarkers(markers) {
    if (!Array.isArray(markers) || !markers.length) return "";
    return markers.map((m) => m.raw || `${m.type === "set" ? "权重" : "加权+"}${formatWeight(m.value)}`).join(" ");
  }

  // src/core/triggers.js
  var QUALIFIER_TOKEN = "第[一二三四五六七八九十百零〇两\\d]+(?:个|次|轮|条|项)?|自己的?|我的?|再|补充|追加|更正|修改|替换|长期|角色|人物|武学|强化(?:兑换)?|兑换|血统|技能|武器|装备|道具|魔法|器官|物品|设计|候选";
  var QUALIFIER_TOKEN_RE = new RegExp(`^(?:${QUALIFIER_TOKEN})\\s*`, "u");
  var LIST_MARKER_START_RE = /^[-*•·]\s+/;
  var COLON_TRIGGER_RE = /安价[ \t]*[：:]/gu;
  var LABEL_TRIGGER_RE = /安价[ \t]*(?:[—–\-~～][ \t]*)*(?:[\u4e00-\u9fa5A-Za-z0-9][ \t]*){1,12}[：:]/gu;
  var SLOT_TRIGGER_RE = /安价[ \t]*(?:\d{1,2}|[一二三四五六七八九十]{1,3})[ \t]*[：:]/gu;
  var COPY_TRIGGER_RE = /安价[ \t]*副本[ \t]*(?:\d{1,2}|[一二三四五六七八九十]{1,3})?[ \t]*[：:]/gu;
  var TRIVIA_TRIGGER_RE = /安价[ \t]*(?:[—–\-~～][ \t]*)?(?:开局|初始|起始|新手)?[ \t]*特典[ \t]*[：:]/gu;
  var STANDALONE_TRIVIA_RE = /^(?:[-*•·][ \t]*)?(?:开局|初始|起始|新手)?特典[ \t]*[：:]/gu;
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
  var SOLICITATION_RE = /安价\s*(?:要求|截止时间?|时间|范围|格式|规则|对象|范例|示例|内容|说明|结果|统计|汇总|情况)\s*[：:]/u;
  var LABEL_EXCLUDE_RE = /(?:要求|截止|时间|范围|格式|规则|对象|范例|示例|内容|说明|结果|统计|汇总|情况|的话|中奖|结算|抽取|开奖|候选|开始|开启|结束|加权|权重)/u;
  var SPOKEN_PREFIX_RE = /(?:我|你|他|她|它|这|那|在|想|说|问|觉得|认为|算了|应该|可以|可能|还是|或者|如果|因为|所以|但是|不过|其实|只是|就是|这个|那个|什么|怎么|算不|要不要|有没|前面|后面|本次|这次|文字)/u;
  var TOPIC_PREFIX_RE = /(?:[\u4e00-\u9fa5]{1,6}(?:教授|校长|老师|学院|学|课|史|专业|方向|系|组|形象|人选|职位|角色|人物|生物|道具|武器|能力|天赋|魔法|魔药|咒语|预言|神秘人|设定|背景|剧情|剧情线))|(?:(?:魔药|魔法|草药|变形|黑魔法|炼金|占卜|飞行|草药学|魔咒)(?:学|课)?(?:教授|老师|形象|人选)?)/u;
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
  function isAllowedQualifierPrefix(prefixRaw, atLineStart = false) {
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
      if (!m) {
        if (atLineStart && TOPIC_PREFIX_RE.test(p) && !CALL_WORD_RE.test(p) && !LABEL_EXCLUDE_RE.test(p) && !SPOKEN_PREFIX_RE.test(p)) return true;
        return false;
      }
      p = p.slice(m[0].length).trim();
      guard += 1;
    }
    return p === "";
  }
  function parseCategoryTrigger(line, normLine) {
    const m = CATEGORY_LINE_RE.exec(normLine);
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
      const contentCol = prefix.length + core.length + (tail.length - spaceMatch[1].length);
      return { startCol: prefix.length, contentCol, kind: "category", inline: line.slice(contentCol) };
    }
    if (/^[\u4e00-\u9fa5A-Za-z0-9]{1,6}$/u.test(tail)) {
      if (CALL_WORD_RE.test(core + tail)) return null;
      return { startCol: prefix.length, contentCol: line.length, kind: "category", inline: "", modifier: tail };
    }
    return null;
  }
  function detectLineTriggers(line, allowCategory) {
    const norm = normalizeDetection(line);
    const triggers = [];
    const atLineStart = (index) => !/[\u3002\uff01\uff1f\uff0c\uff1b\u2026]/u.test(norm.slice(0, index));
    COLON_TRIGGER_RE.lastIndex = 0;
    let m;
    while (m = COLON_TRIGGER_RE.exec(norm)) {
      if (isAllowedQualifierPrefix(norm.slice(0, m.index), atLineStart(m.index))) {
        triggers.push({
          startCol: m.index,
          contentCol: m.index + m[0].length,
          kind: "colon",
          inline: line.slice(m.index + m[0].length)
        });
      }
    }
    if (allowCategory) {
      LABEL_TRIGGER_RE.lastIndex = 0;
      while (m = LABEL_TRIGGER_RE.exec(norm)) {
        const label = m[0].slice(2, -1).replace(/[\s—–\-~～]/gu, "");
        if (!label || LABEL_EXCLUDE_RE.test(label)) continue;
        if (/^[\d一二三四五六七八九十]+$/u.test(label)) continue;
        if (CATEGORY_WORDS.some((word) => label === word)) continue;
        if (isAllowedQualifierPrefix(norm.slice(0, m.index), atLineStart(m.index))) {
          triggers.push({
            startCol: m.index,
            contentCol: m.index + m[0].length,
            kind: "label",
            inline: line.slice(m.index + m[0].length)
          });
        }
      }
    }
    for (const triggerRe of [SLOT_TRIGGER_RE, COPY_TRIGGER_RE]) {
      triggerRe.lastIndex = 0;
      while (m = triggerRe.exec(norm)) {
        if (isAllowedQualifierPrefix(norm.slice(0, m.index), atLineStart(m.index))) {
          triggers.push({
            startCol: m.index,
            contentCol: m.index + m[0].length,
            kind: "slot",
            inline: line.slice(m.index + m[0].length)
          });
        }
      }
    }
    for (const [triggerRe, kind] of [[TRIVIA_TRIGGER_RE, "special"], [STANDALONE_TRIVIA_RE, "special"]]) {
      triggerRe.lastIndex = 0;
      while (m = triggerRe.exec(norm)) {
        const prefix = norm.slice(0, m.index).trim();
        if (prefix.length <= 8 && !CALL_WORD_RE.test(prefix)) {
          triggers.push({
            startCol: m.index,
            contentCol: m.index + m[0].length,
            kind,
            inline: line.slice(m.index + m[0].length)
          });
        }
      }
    }
    if (allowCategory) {
      const category = parseCategoryTrigger(line, norm);
      if (category) triggers.push(category);
    }
    const specificSpans = new Set(
      triggers.filter((t) => t.kind !== "label").map((t) => `${t.startCol}:${t.contentCol}`)
    );
    const deduped = triggers.filter((t) => t.kind !== "label" || !specificSpans.has(`${t.startCol}:${t.contentCol}`));
    deduped.sort((a, b) => a.startCol - b.startCol || a.contentCol - b.contentCol);
    return deduped;
  }
  function cleanBlockContent(raw) {
    let text = normalizePlainText(raw, { keepParagraphs: true });
    text = text.replace(/^[ \t]*[：:∶﹕︰]+[ \t]*/u, "");
    if (text.length > MAX_CONTENT_CHARS) text = text.slice(0, MAX_CONTENT_CHARS).trimEnd();
    return text.trim();
  }
  function classifyContent(content) {
    const cleaned = String(content ?? "").trim();
    if (!cleaned) return { valid: false, reason: "内容为空" };
    if (PUNCT_ONLY_RE.test(cleaned)) return { valid: false, reason: "仅包含标点或符号" };
    const compact = normalizeDetection(cleaned.replace(/\s+/g, ""));
    if (PLACEHOLDER_WORDS.test(compact)) return { valid: false, reason: "占位或无效内容" };
    return { valid: true, reason: null, content: cleaned };
  }
  function buildItem(content, meta, mode, weightInfo = null) {
    const label = makeLabel(content);
    const weight = weightInfo && Number.isFinite(weightInfo.weight) ? weightInfo.weight : 1;
    return {
      ...meta,
      content,
      label,
      key: makeProjectKey(content),
      labelKey: normalizeContentKey(label),
      mode,
      weight,
      weightMarkers: weightInfo ? weightInfo.markers.map((m) => m.raw) : [],
      weightSource: weightInfo ? describeWeightMarkers(weightInfo.markers) : ""
    };
  }
  function pushExtracted(rawContent, meta, mode, { items, invalid, allowWeights = true }) {
    const original = cleanBlockContent(rawContent);
    if (SOLICITATION_RE.test(normalizeDetection(original))) return;
    const stripped = allowWeights ? parseWeightAnnotations(original) : { content: original, weight: 1, changed: false, markers: [] };
    const content = stripped.changed ? stripped.content : original;
    let verdict = classifyContent(content);
    if (!verdict.valid && stripped.changed && !content) {
      verdict = { valid: false, reason: "仅包含权重标记" };
    }
    if (verdict.valid) {
      items.push(buildItem(verdict.content, meta, mode, stripped.changed ? stripped : null));
    } else {
      invalid.push({ ...meta, content: original, reason: verdict.reason });
    }
  }
  function extractAnjiaFromText(text, options = {}) {
    const matchMode = options.matchMode || "standard";
    if (!MATCH_MODES.includes(matchMode)) {
      throw new AnjiaError("INVALID_CONFIG", `未知的匹配模式“${matchMode}”。`, { field: "matchMode" });
    }
    const source = String(text ?? "");
    const allowWeights = options.weighting !== false;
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
        const meta = { trigger: "custom", line: null, rawLength: match[0].length };
        pushExtracted(rawContent, meta, matchMode, { items, invalid, allowWeights });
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
      const meta = { trigger: trigger.kind, line: trigger.line, rawLength: rawBlock.length };
      pushExtracted(rawBlock, meta, matchMode, { items, invalid, allowWeights });
    }
    return { items, invalid, matchedCount: items.length + invalid.length };
  }

  // src/core/listing.js
  var MAX_SLOT_ENTRIES = 5e3;
  function buildSlotList({ items = [], submissions = [], override = null } = {}) {
    if (override && Array.isArray(override.labels) && override.labels.length) {
      const entries2 = override.labels.map((label, idx) => ({
        index: idx + 1,
        label: String(label),
        source: "override",
        floor: null,
        pid: null,
        page: null,
        postTs: null,
        timeText: "",
        participantName: "",
        selfWeight: false,
        weight: 1,
        slotNo: 1
      }));
      return {
        total: entries2.length,
        totalBeforeTruncation: entries2.length,
        truncated: false,
        roundedFractionalWeights: false,
        overrideLabel: override.label || null,
        entries: entries2
      };
    }
    const events = [];
    let seq = 0;
    const pushSlots = (base, rawWeight) => {
      const weight = Number.isFinite(rawWeight) && rawWeight > 0 ? rawWeight : 1;
      const slots = Math.max(1, Math.round(weight));
      for (let i = 0; i < slots; i += 1) {
        events.push({
          ...base,
          weight,
          slots,
          slotNo: i + 1,
          _seq: seq
        });
        seq += 1;
      }
    };
    for (const s of submissions) {
      pushSlots({
        label: s.label,
        itemIndex: s.itemIndex ?? null,
        itemKey: null,
        source: "submission",
        floor: s.floor ?? null,
        pid: s.pid ?? null,
        page: s.page ?? null,
        postTs: s.postTs ?? null,
        timeText: s.timeText || "",
        participantName: s.participantName || "",
        selfWeight: false
      }, s.weight ?? 1);
    }
    for (const item of items) {
      for (const vote of item.weightVotes || []) {
        pushSlots({
          label: item.label,
          itemIndex: item.index ?? null,
          itemKey: item.key ?? null,
          source: "vote",
          floor: vote.floor ?? null,
          pid: vote.pid ?? null,
          page: vote.page ?? null,
          postTs: vote.postTs ?? null,
          timeText: vote.timeText || "",
          participantName: vote.participantName || "",
          selfWeight: Boolean(vote.selfWeight),
          isDuplicateVote: Boolean(vote.isDuplicate)
        }, vote.weight ?? 1);
      }
    }
    const floorKey = (n) => Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
    const sourceRank = (src) => src === "submission" ? 0 : 1;
    events.sort((a, b) => floorKey(a.floor) - floorKey(b.floor) || (a.postTs ?? Number.MAX_SAFE_INTEGER) - (b.postTs ?? Number.MAX_SAFE_INTEGER) || sourceRank(a.source) - sourceRank(b.source) || a._seq - b._seq);
    const totalSlots = events.length;
    const truncated = totalSlots > MAX_SLOT_ENTRIES;
    const kept = truncated ? events.slice(0, MAX_SLOT_ENTRIES) : events;
    const entries = kept.map((e, idx) => {
      const { _seq, slots, slotNo, ...rest } = e;
      void _seq;
      void slots;
      return { index: idx + 1, ...rest, slotNo };
    });
    return {
      total: entries.length,
      totalBeforeTruncation: totalSlots,
      truncated,
      roundedFractionalWeights: events.some((e) => !Number.isInteger(e.weight)),
      entries
    };
  }
  function renderSlotList(slotList) {
    const entries = slotList && Array.isArray(slotList.entries) ? slotList.entries : [];
    return entries.map((e) => `${e.index}${e.label}`).join("\n");
  }

  // src/core/results.js
  var MARKER_PREFIX = "^\\s*(?:(?:[-*•·]\\s+)|(?:\\d{1,2}\\s*[、.．)）]\\s*))?(?:【|\\[)?";
  var MARKER_SUFFIX = "(?:】|\\])?";
  var AFTER_LIST_STOP_RE = /^(?:[-*•·]\s+|(?:抽中|抽到了?|最终抽中|安价结果|结果|开奖|恭喜|备注|说明|以上|本轮|感谢|稍后|公布|roll|ps[.：:]?|注[：:]|={3,}|-{3,}))/iu;
  var RESULT_COLON_RE = new RegExp(
    `${MARKER_PREFIX}(?:(?:本次|最终|最终安价|安价|抽取|抽奖|开奖|骰点|骰子)\\s*)?(?:结果|开奖)(?:结果)?${MARKER_SUFFIX}\\s*[：:]\\s*(.*)$`,
    "du"
  );
  var RESULT_PREFIXED_COLON_RE = new RegExp(
    `${MARKER_PREFIX}(?:本次|最终|最终安价|安价|抽取|抽奖|开奖|骰点|骰子)\\s*(?:结算|结果)(?:结果)?${MARKER_SUFFIX}\\s*[：:]\\s*(.*)$`,
    "du"
  );
  var RESULT_PREFIXED_IS_RE = new RegExp(
    `${MARKER_PREFIX}(?:本次|最终|最终安价|安价|抽取|抽奖|开奖|骰点|骰子)\\s*(?:结果|结算|开奖)(?:结果)?${MARKER_SUFFIX}\\s*(?:为|是)\\s*[：:]?\\s*(.+)$`,
    "du"
  );
  var SELECTION_COLON_RE = new RegExp(
    `${MARKER_PREFIX}(?:最终)?(?:抽中了?|抽到了?|骰中了?|骰出了?|骰到了?|roll到了?|roll中了?|选中了?|投中了?|中选了?|中奖了?)${MARKER_SUFFIX}\\s*(?:为|是)?\\s*[：:]\\s*(.*)$`,
    "diu"
  );
  var NUMBERED_ITEM_RE = new RegExp("^\\s*(\\d{1,2})\\s*[、.．)）]\\s*(.+)$", "du");
  var BULLET_ITEM_RE = new RegExp("^\\s*[-*•·]\\s+(.+)$", "du");
  var DICE_RE = /\[dice\][\s\S]*?\[\/dice\]/iu;
  var SETTLEMENT_KEYWORD_RE = /(?:骰下|骰点|开奖|抽取|抽奖|候选池|候选名单|结算结果|安价结果|开始抽取|结果公布)/u;
  function cleanupWinnerText(value) {
    let s = String(value ?? "").trim();
    const stripLeading = (re) => {
      const m2 = re.exec(normalizeDetection(s));
      if (m2 && m2[0].length) s = s.slice(m2[0].length);
    };
    stripLeading(/^\s*(?:[-*•·]\s+|\d{1,2}\s*[、.．)）]\s*)/u);
    stripLeading(/^(?:第[一二三四五六七八九十百零〇两\d]+个?\s*)?安价\s*[：:]\s*/u);
    stripLeading(/^[：:]\s*/u);
    const n = normalizeDetection(s);
    const m = /[。．.]+$/u.exec(n);
    if (m) s = s.slice(0, m.index);
    return s.trim();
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
      const normLine = normalizeDetection(line);
      const selectionMatch = SELECTION_COLON_RE.exec(normLine);
      let match = selectionMatch || RESULT_COLON_RE.exec(normLine) || RESULT_PREFIXED_COLON_RE.exec(normLine) || RESULT_PREFIXED_IS_RE.exec(normLine);
      if (!match) continue;
      if (selectionMatch) hasSelection = true;
      else hasSummary = true;
      const rest = (match[1] ? matchSlice(line, match, 1) : "").trim();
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
        const candidateNorm = normalizeDetection(candidateLine);
        const numberedItem = NUMBERED_ITEM_RE.exec(candidateNorm);
        const bulletItem = numberedItem ? null : BULLET_ITEM_RE.exec(candidateNorm);
        if (!numberedItem && !bulletItem) break;
        addWinner(numberedItem ? matchSlice(candidateLine, numberedItem, 2) : matchSlice(candidateLine, bulletItem, 1));
        collected += 1;
        j += 1;
      }
    }
    const markerType = hasSelection ? "selection" : hasSummary ? "summary" : null;
    return { winners, markerType };
  }
  function cleanCandidateText(value) {
    let text = String(value ?? "").replace(/\s+/g, " ").trim();
    let m = /^\s*(?:[-*•·]\s+)?(?:第[一二三四五六七八九十百零〇两\d]+个?\s*)?安价\s*[：:]\s*/u.exec(normalizeDetection(text));
    if (m && m[0].length) text = text.slice(m[0].length);
    m = /^[：:]\s*/u.exec(normalizeDetection(text));
    if (m && m[0].length) text = text.slice(m[0].length);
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
      const normLine = normalizeDetection(line);
      const numbered = NUMBERED_ITEM_RE.exec(normLine);
      if (numbered) {
        const index = Number(numbered[1]);
        const content = matchSlice(line, numbered, 2).trim();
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
      if (AFTER_LIST_STOP_RE.test(normLine.trim())) {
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
    const detLines = lines.map((line) => normalizeDetection(line));
    const detSource = detLines.join("\n");
    const markerInfo = extractMarkerWinnersDetailed(source);
    const winners = markerInfo.winners;
    const hasDice = DICE_RE.test(detSource);
    const FUTURE_RESULT_RE = /(?:安价结果|结果|中选|开奖|抽取|开奖结果)[^。！？\n]{0,12}(?:可能|也许|或许|视情况|视|将会|将|会|待定|另行|后续|之后再|再说)/u;
    const firstSettlementLine = detLines.findIndex((line) => SETTLEMENT_KEYWORD_RE.test(line) && !FUTURE_RESULT_RE.test(line));
    const hasAnjia = /安价/u.test(detSource);
    const hasPoolContext = hasDice || firstSettlementLine >= 0;
    const firstDiceLine = detLines.findIndex((line) => DICE_RE.test(line));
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
    const weighting = toBoolean(raw.weighting, DEFAULT_CONFIG.weighting, "weighting", "加权解析");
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
      weighting,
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
    recentValue: "",
    recentUnit: "day",
    includeOp: DEFAULT_CONFIG.includeOp,
    hostUid: "",
    resultAuthors: DEFAULT_CONFIG.resultAuthors,
    dedupe: DEFAULT_CONFIG.dedupe,
    weighting: DEFAULT_CONFIG.weighting,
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
  function isTruncatedJsonMessage(message) {
    return /Unexpected end of JSON input|Unterminated string|Bad Unicode escape|Unterminated comment|No number after minus sign|Unexpected end of/iu.test(String(message || ""));
  }
  function parseThreadResponse(rawText) {
    let text = String(rawText ?? "").replace(/^\uFEFF/, "").trim();
    if (!text) throw new AnjiaError("EMPTY_RESPONSE", "NGA 接口返回了空内容，请稍后重试。");
    const jsonp = /^(?:window\.[A-Za-z0-9_$]+|var\s+[A-Za-z0-9_$]+)\s*=\s*/.exec(text);
    if (jsonp) text = text.slice(jsonp[0].length);
    text = text.replace(/;+\s*$/u, "");
    if (/^<!doctype|<html[\s>]/iu.test(text) || /^<\?xml/u.test(text)) {
      throw new AnjiaError(
        "PARSE_ERROR",
        "NGA 返回的是网页而不是 JSON 数据（可能触发了验证或风控）。脚本会自动重试；若持续失败，请稍等几分钟或在浏览器中正常打开该帖子后再试。",
        { htmlResponse: true, snippet: text.slice(0, 200) }
      );
    }
    let json;
    try {
      json = JSON.parse(text);
    } catch (error) {
      const cause = error?.message || String(error);
      const looksTruncated = !/[}\]]$/u.test(text) || isTruncatedJsonMessage(cause);
      if (looksTruncated) {
        throw new AnjiaError(
          "PARSE_ERROR",
          "NGA 返回的数据在传输中被截断（偶发风控行为）。脚本会自动延长间隔重试；若持续失败，请等待 1-2 分钟后重试。",
          { cause, truncated: true, receivedLength: text.length, head: text.slice(0, 80), tail: text.slice(-80) }
        );
      }
      throw new AnjiaError(
        "PARSE_ERROR",
        "NGA 接口返回的内容不是合法 JSON，请稍后再试或缩小楼层范围。",
        { cause }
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

  // src/core/list-overrides.js
  var SLOT_LIST_OVERRIDES = [
    {
      tid: 48092885,
      fromFloor: 337,
      label: "魔药学安价（#337 起，人工核对名单）",
      // 用户提供的正确名单：已修正错别字、去除括号备注与楼层信息，保留重复项与原有顺序
      labels: [
        "冰川纱夜",
        "麻里奈",
        "和奏瑞依",
        "汐见萤",
        "汐见萤",
        "羽泽鸫",
        "宇田川亚子",
        "弦卷心",
        "仓田真白",
        "奥泽美咲",
        "仓田真白",
        "仓田真白",
        "椎名立希",
        "丰川清告",
        "仓田真白",
        "仓田真白",
        "仓田真白",
        "仓田真白",
        "矢仓蓬咲",
        "喵梦亲",
        "丰川清告",
        "丰川清告",
        "丰川清告",
        "丰川清告",
        "真白",
        "都筑诗船",
        "丰川清告",
        "山吹沙绫",
        "丰川清告"
      ]
    }
  ];
  function findSlotListOverride(tid, floorFrom) {
    const id = Number(tid);
    const from = floorFrom === null || floorFrom === void 0 ? null : Number(floorFrom);
    for (const override of SLOT_LIST_OVERRIDES) {
      if (override.tid !== id) continue;
      if (from !== null && Number.isFinite(from) && from < override.fromFloor) continue;
      return { label: override.label, labels: [...override.labels] };
    }
    return null;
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
  function pageMaxTimestamp(page) {
    let max = null;
    for (const row of page.rows || []) {
      const ts = extractPostTimestamp(row);
      if (ts !== null && (max === null || ts > max)) max = ts;
    }
    return max;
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
    const recent = query.recent && Number.isInteger(query.recent.value) && query.recent.value > 0 ? { value: query.recent.value, unit: query.recent.unit === "hour" ? "hour" : "day" } : null;
    let timeFrom = query.timeFrom ?? null;
    let timeTo = query.timeTo ?? null;
    if (recent) {
      if (timeFrom !== null || timeTo !== null) {
        throw new AnjiaError("INVALID_INPUT", "手动时间范围与“近 N 天/小时”只能二选一，请清空其中一项。", { field: "recent" });
      }
      const nowInput = now instanceof Date ? now : new Date(now);
      const nowSec = Math.floor((Number.isNaN(nowInput.getTime()) ? Date.now() : nowInput.getTime()) / 1e3);
      timeTo = nowSec;
      timeFrom = nowSec - recent.value * (recent.unit === "hour" ? 3600 : 86400);
    }
    const recentLabel = recent ? recent.unit === "day" ? `近 ${recent.value} 天` : `近 ${recent.value} 小时` : "";
    const normalizedQuery = { ...query, tid, floorFrom, floorTo, timeFrom, timeTo, recent };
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
    let pageLimitReached = false;
    const scanNewestFirst = Boolean(recent) && !floorActive;
    if (floorActive && floorFrom !== null && floorFrom > maxFloor) {
      outOfRange = {
        floorFrom,
        floorTo,
        maxFloor,
        maxFloorCount: maxFloor + 1,
        message: `起始楼层 ${floorFrom} 超出帖子范围（本帖楼层为 0–${maxFloor}，共 ${maxFloor + 1} 层）。`
      };
    } else if (scanNewestFirst) {
      const allPages = range(1, totalPages);
      if (allPages.length > config.maxPages) {
        pageLimitReached = true;
        pagesToScan = allPages.slice(allPages.length - config.maxPages);
      } else {
        pagesToScan = allPages;
      }
      pagesToScan = pagesToScan.slice().reverse();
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
    if (!scanNewestFirst && pagesToScan.length > config.maxPages) {
      throw new AnjiaError(
        "MAX_PAGES",
        `本次范围需要读取 ${pagesToScan.length} 页，超过最大页数上限 ${config.maxPages}。请缩小楼层/时间范围，或在高级设置中提高“最大页数”。`,
        { pages: pagesToScan.length, maxPages: config.maxPages }
      );
    }
    let pagesFetched = 1;
    const usedPages = [];
    let stoppedByTime = false;
    const earlyStopOnTime = !recent && timeTo !== null && !floorActive;
    const progressTotal = Math.max(1, pagesToScan.length);
    const acceptPageForTime = (page) => {
      if (!earlyStopOnTime) return true;
      const minTs = pageMinTimestamp(page);
      return !(minTs !== null && minTs > timeTo);
    };
    const acceptPageForRecent = (page) => {
      const maxTs = pageMaxTimestamp(page);
      return !(maxTs !== null && maxTs < timeFrom);
    };
    const validatePage = (page, pageNo) => {
      if (!page || !page.thread || !Array.isArray(page.rows)) {
        throw new AnjiaError("PARSE_ERROR", `第 ${pageNo} 页数据格式不正确。`, { page: pageNo });
      }
      if (page.thread.tid !== void 0 && Number(page.thread.tid) !== tid) {
        throw new AnjiaError("PARSE_ERROR", `第 ${pageNo} 页返回了其他帖子的数据。`, { page: pageNo });
      }
    };
    const fetchBatch = async (batch) => {
      throwIfAborted(signal);
      const child = new AbortController();
      const onAbort = () => child.abort();
      if (signal) signal.addEventListener("abort", onAbort, { once: true });
      try {
        return await Promise.all(batch.map((p) => Promise.resolve().then(() => client.getPage(tid, p, { signal: child.signal }))));
      } catch (error) {
        child.abort();
        if (signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
        throw error;
      } finally {
        if (signal) signal.removeEventListener("abort", onAbort);
      }
    };
    if (!outOfRange && pagesToScan.length > 0 && scanNewestFirst) {
      const includesPage1 = pagesToScan.includes(1);
      const queue = pagesToScan.filter((p) => p !== 1);
      const batchSize = 2;
      for (let i = 0; i < queue.length && !stoppedByTime; i += batchSize) {
        const batch = queue.slice(i, i + batchSize);
        const shownEnd = batch[batch.length - 1];
        safeNotify(onProgress, {
          phase: "fetch",
          current: usedPages.length,
          total: progressTotal,
          message: `正在从最新楼层向前读取第 ${batch[0]}${batch.length > 1 ? `–${shownEnd}` : ""} 页（已扫描 ${usedPages.length}/${progressTotal} 页）…`
        });
        const fetched = await fetchBatch(batch);
        pagesFetched += fetched.length;
        for (let k = 0; k < fetched.length; k += 1) {
          const page = fetched[k];
          validatePage(page, batch[k]);
          if (!acceptPageForRecent(page)) {
            stoppedByTime = true;
            break;
          }
          usedPages.push({ ...page, requestedPage: batch[k] });
        }
        safeNotify(onProgress, {
          phase: "fetch",
          current: usedPages.length,
          total: progressTotal,
          message: stoppedByTime ? `已获取 ${pagesFetched} 页，已覆盖${recentLabel}范围，提前停止。` : `已获取第 ${batch[0]}${batch.length > 1 ? `–${shownEnd}` : ""} 页（已扫描 ${usedPages.length}/${progressTotal} 页）。`
        });
      }
      if (!stoppedByTime && includesPage1) {
        if (acceptPageForRecent(firstPage)) usedPages.push({ ...firstPage, requestedPage: 1 });
        else stoppedByTime = true;
      }
      usedPages.sort((a, b) => a.requestedPage - b.requestedPage);
    } else if (!outOfRange && pagesToScan.length > 0) {
      const includesPage1 = pagesToScan.includes(1);
      if (includesPage1) {
        if (acceptPageForTime(firstPage)) usedPages.push({ ...firstPage, requestedPage: 1 });
        else stoppedByTime = true;
      }
      const queue = pagesToScan.filter((p) => p !== 1);
      const batchSize = 2;
      for (let i = 0; i < queue.length && !stoppedByTime; i += batchSize) {
        const batch = queue.slice(i, i + batchSize);
        const shownEnd = batch[batch.length - 1];
        safeNotify(onProgress, {
          phase: "fetch",
          current: usedPages.length,
          total: progressTotal,
          message: `正在获取第 ${batch[0]}${batch.length > 1 ? `–${shownEnd}` : ""} 页（已扫描 ${usedPages.length}/${progressTotal} 页）…`
        });
        const fetched = await fetchBatch(batch);
        pagesFetched += fetched.length;
        for (let k = 0; k < fetched.length; k += 1) {
          const page = fetched[k];
          validatePage(page, batch[k]);
          if (!acceptPageForTime(page)) {
            stoppedByTime = true;
            break;
          }
          usedPages.push({ ...page, requestedPage: batch[k] });
        }
        safeNotify(onProgress, {
          phase: "fetch",
          current: usedPages.length,
          total: progressTotal,
          message: stoppedByTime ? `已获取 ${pagesFetched} 页，达到时间上限，提前停止。` : `已获取第 ${batch[0]}${batch.length > 1 ? `–${shownEnd}` : ""} 页（已扫描 ${usedPages.length}/${progressTotal} 页）。`
        });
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
      unresolvedWeightVotes: [],
      duplicateWeightVotes: [],
      selfWeightVotes: [],
      outOfRange,
      floorClamped,
      notes: []
    };
    const triggerOptions = { matchMode: config.matchMode, customPattern: config.customPattern, weighting: config.weighting };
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
    const pendingWeightVotes = [];
    const weightVotePostKeys = /* @__PURE__ */ new Set();
    let skippedWeightVoteCount = 0;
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
      let bodyText = cleaned;
      if (normalizeDetection(cleaned).includes("加权")) {
        const voteInfo = extractWeightVoteLines(cleaned);
        if (voteInfo.votes.length) {
          if (config.weighting) {
            const quote = extractQuoteInfo(record.rawContent);
            const postKey = record.pid !== null ? `pid:${record.pid}` : `slot:${record.page}:${record.rowIndex}`;
            for (const vote of voteInfo.votes) {
              pendingWeightVotes.push({
                floor: record.lou,
                pid: record.pid,
                page: record.page,
                postTs: record.postTs,
                timeText: record.timeText,
                participantKey: author.participantKey,
                participantName: author.name,
                uid: author.uid,
                isHost: author.isHost,
                nameUnresolved: author.nameUnresolved,
                targetText: vote.targetText,
                weight: vote.weight,
                rawLine: vote.raw,
                quote,
                postKey
              });
              weightVotePostKeys.add(postKey);
            }
          } else {
            skippedWeightVoteCount += voteInfo.votes.length;
          }
          bodyText = voteInfo.remainingText;
        }
      }
      if (!bodyText) continue;
      let extracted;
      try {
        extracted = extractAnjiaFromText(bodyText, triggerOptions);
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
          trigger: item.trigger || null,
          weight: item.weight,
          weightMarkers: item.weightMarkers || [],
          weightSource: item.weightSource || "",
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
          trigger: entry.trigger || null,
          count: 0,
          baseWeight: 0,
          weightBonus: 0,
          weight: 0,
          weightShare: 0,
          weightShareText: "0.0%",
          firstFloor: entry.floor,
          firstPostTs: entry.postTs,
          submissions: [],
          weightVotes: [],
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
        isHost: entry.isHost,
        weight: entry.weight ?? 1,
        weightMarkers: entry.weightMarkers || [],
        weightSource: entry.weightSource || ""
      });
      if (compareNullableNumber(entry.floor, item.firstFloor, false) < 0 || item.firstFloor === null) {
        item.firstFloor = entry.floor;
        item.firstPostTs = entry.postTs;
      }
    }
    const items = Array.from(itemMap.values());
    const validByPid = /* @__PURE__ */ new Map();
    for (const entry of validSubmissions) {
      if (entry.pid === null) continue;
      if (!validByPid.has(entry.pid)) validByPid.set(entry.pid, []);
      validByPid.get(entry.pid).push(entry);
    }
    const uniqueEntities = (list) => {
      const seen = /* @__PURE__ */ new Set();
      const out = [];
      for (const e of list) {
        if (!seen.has(e.itemKey)) {
          seen.add(e.itemKey);
          out.push(e);
        }
      }
      return out;
    };
    const findByText = (text, pool) => {
      const norm = normalizeContentKey(text);
      if (!norm) return [];
      const exact = pool.filter((e) => e.itemKey === norm || normalizeContentKey(e.label) === norm);
      if (exact.length) return uniqueEntities(exact);
      return uniqueEntities(pool.filter((e) => textsMatch(text, e.label) || textsMatch(text, e.content)));
    };
    const appliedWeightVotes = [];
    const duplicateWeightVotes = [];
    const unresolvedWeightVotes = [];
    const voteFirstSeen = /* @__PURE__ */ new Map();
    for (const vote of pendingWeightVotes) {
      const quoted = vote.quote && vote.quote.pid ? validByPid.get(vote.quote.pid) || [] : [];
      const targetText = vote.targetText;
      let matches = [];
      let unresolvedReason = null;
      if (targetText) {
        if (quoted.length) {
          matches = findByText(targetText, quoted);
          if (!matches.length) unresolvedReason = `引用回复中没有找到与“${targetText}”匹配的安价`;
        } else {
          matches = findByText(targetText, validSubmissions);
          if (!matches.length) {
            unresolvedReason = vote.quote && vote.quote.pid ? `引用的回复不在本次统计范围内或不是安价楼，且未找到与“${targetText}”匹配的安价项目` : `未找到与“${targetText}”匹配的安价项目`;
          }
        }
      } else if (quoted.length) {
        matches = uniqueEntities(quoted);
      } else if (vote.quote && vote.quote.pid) {
        unresolvedReason = "引用的回复不在本次统计范围内、已缺失或不是安价楼，无法定位加权对象";
      } else {
        unresolvedReason = "未指明加权对象（需要引用原安价楼，或写明“加权：选项名”）";
      }
      if (!unresolvedReason && !matches.length) unresolvedReason = "未找到可加权的安价项目";
      if (!unresolvedReason && matches.length > 1) {
        const labels = matches.slice(0, 4).map((e) => e.label).join("、");
        unresolvedReason = `匹配到多个安价项目（${labels}），无法唯一确定加权对象`;
      }
      if (unresolvedReason) {
        unresolvedWeightVotes.push({
          floor: vote.floor,
          pid: vote.pid,
          page: vote.page,
          postTs: vote.postTs,
          timeText: vote.timeText,
          participantName: vote.participantName,
          uid: vote.uid,
          targetText: targetText || "",
          weight: vote.weight,
          quotePid: vote.quote?.pid ?? null,
          rawLine: vote.rawLine,
          reason: unresolvedReason
        });
        continue;
      }
      const targetItem = itemMap.get(matches[0].itemKey);
      if (!targetItem) continue;
      const selfWeight = targetItem.submissions.some((s) => s.participantKey === vote.participantKey);
      const dedupeKey = `${vote.participantKey}\0${targetItem.key}`;
      const first = voteFirstSeen.get(dedupeKey);
      if (first) {
        duplicateWeightVotes.push({
          floor: vote.floor,
          pid: vote.pid,
          page: vote.page,
          postTs: vote.postTs,
          timeText: vote.timeText,
          participantKey: vote.participantKey,
          participantName: vote.participantName,
          uid: vote.uid,
          itemKey: targetItem.key,
          itemLabel: targetItem.label,
          weight: vote.weight,
          duplicateOfFloor: first.floor,
          duplicateOfPid: first.pid,
          duplicateOfTimeText: first.timeText,
          dropped: config.dedupe,
          selfWeight
        });
        if (config.dedupe) continue;
      } else {
        voteFirstSeen.set(dedupeKey, vote);
      }
      const record = {
        floor: vote.floor,
        pid: vote.pid,
        page: vote.page,
        postTs: vote.postTs,
        timeText: vote.timeText,
        participantKey: vote.participantKey,
        participantName: vote.participantName,
        uid: vote.uid,
        isHost: vote.isHost,
        nameUnresolved: vote.nameUnresolved,
        weight: vote.weight,
        targetText: targetText || "",
        rawLine: vote.rawLine,
        quotePid: vote.quote?.pid ?? null,
        selfWeight,
        isDuplicate: Boolean(first),
        duplicateOfFloor: first?.floor ?? null
      };
      targetItem.weightVotes.push(record);
      targetItem.weightBonus = roundWeight(targetItem.weightBonus + vote.weight);
      appliedWeightVotes.push({ ...record, itemKey: targetItem.key, itemLabel: targetItem.label });
      if (selfWeight) {
        anomalies.selfWeightVotes.push({
          floor: vote.floor,
          pid: vote.pid,
          page: vote.page,
          postTs: vote.postTs,
          timeText: vote.timeText,
          participantName: vote.participantName,
          uid: vote.uid,
          weight: vote.weight,
          itemKey: targetItem.key,
          itemLabel: targetItem.label,
          targetFloor: targetItem.submissions[0]?.floor ?? null,
          dropped: Boolean(first && config.dedupe),
          rawLine: vote.rawLine
        });
      }
    }
    anomalies.unresolvedWeightVotes = unresolvedWeightVotes;
    anomalies.duplicateWeightVotes = duplicateWeightVotes;
    for (const item of items) {
      item.baseWeight = roundWeight(item.submissions.reduce((sum, s) => sum + (s.weight ?? 1), 0));
      item.weight = roundWeight(item.baseWeight + item.weightBonus);
    }
    const totalWeight = roundWeight(items.reduce((sum, item) => sum + item.weight, 0));
    items.sort((a, b) => b.weight - a.weight || b.count - a.count || compareNullableNumber(a.firstFloor, b.firstFloor) || a.label.localeCompare(b.label, "zh-Hans-CN"));
    items.forEach((item, idx) => {
      item.index = idx + 1;
      item.weightShare = totalWeight > 0 ? item.weight / totalWeight : 0;
      item.weightShareText = formatPercent(item.weight, totalWeight);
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
          weight: item.weight,
          baseWeight: item.baseWeight,
          weightBonus: item.weightBonus,
          weightVotes: item.weightVotes.length,
          submissions: item.submissions.map((s) => ({
            floor: s.floor,
            participantName: s.participantName,
            uid: s.uid,
            weight: s.weight ?? 1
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
          invalidCount: 0,
          weightGivenCount: 0,
          weightGivenTotal: 0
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
        won: Boolean(item && item.won),
        weight: entry.weight ?? 1,
        itemWeight: item ? item.weight : entry.weight ?? 1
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
    const weightGivenByParticipant = /* @__PURE__ */ new Map();
    const weightVoterMap = /* @__PURE__ */ new Map();
    const weightVoters = [];
    for (const item of items) {
      for (const vote of item.weightVotes) {
        const given = weightGivenByParticipant.get(vote.participantKey) || { count: 0, total: 0 };
        given.count += 1;
        given.total = roundWeight(given.total + vote.weight);
        weightGivenByParticipant.set(vote.participantKey, given);
        let voter = weightVoterMap.get(vote.participantKey);
        if (!voter) {
          voter = {
            participantKey: vote.participantKey,
            uid: vote.uid,
            name: vote.participantName,
            isHost: vote.isHost,
            isSubmitter: participantMap.has(vote.participantKey),
            count: 0,
            weightTotal: 0,
            votes: []
          };
          weightVoterMap.set(vote.participantKey, voter);
          weightVoters.push(voter);
        }
        voter.count += 1;
        voter.weightTotal = roundWeight(voter.weightTotal + vote.weight);
        voter.votes.push({
          floor: vote.floor,
          pid: vote.pid,
          page: vote.page,
          timeText: vote.timeText,
          weight: vote.weight,
          itemKey: item.key,
          itemIndex: item.index,
          itemLabel: item.label,
          selfWeight: vote.selfWeight,
          isDuplicate: vote.isDuplicate,
          duplicateOfFloor: vote.duplicateOfFloor
        });
      }
    }
    for (const p of participants) {
      const given = weightGivenByParticipant.get(p.key);
      if (given) {
        p.weightGivenCount = given.count;
        p.weightGivenTotal = given.total;
      }
    }
    weightVoters.sort((a, b) => b.weightTotal - a.weightTotal || b.count - a.count || a.name.localeCompare(b.name, "zh-Hans-CN"));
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
        trigger: item ? item.trigger : null,
        itemIndex: item ? item.index : null,
        won: Boolean(item && item.won),
        isDuplicate: entry.isDuplicate,
        duplicateOfFloor: entry.duplicateOfFloor,
        weight: entry.weight ?? 1,
        weightSource: entry.weightSource || "",
        weightMarkers: entry.weightMarkers || [],
        itemWeight: item ? item.weight : entry.weight ?? 1,
        itemBaseWeight: item ? item.baseWeight : entry.weight ?? 1,
        itemWeightBonus: item ? item.weightBonus : 0,
        itemWeightVotes: item ? item.weightVotes.map((v) => ({
          floor: v.floor,
          pid: v.pid,
          participantName: v.participantName,
          weight: v.weight,
          selfWeight: v.selfWeight
        })) : []
      };
    });
    const slotOverride = findSlotListOverride(tid, floorFrom);
    const slotList = buildSlotList({ items, submissions, override: slotOverride });
    const unresolvedParticipantCount = participants.filter((p) => p.nameUnresolved).length;
    if (unresolvedParticipantCount > 0) {
      anomalies.notes.push(`接口未返回 ${unresolvedParticipantCount} 位参与者的用户名（访客模式或对方隐私设置），这些参与者以 UID 显示；登录 NGA 后重新统计通常可显示用户名。`);
    }
    if (!hostUids.length && config.resultAuthors === "host") {
      anomalies.notes.push("未能识别楼主 UID，本次没有识别结果楼。请在高级设置中填写楼主 UID，或将“结果识别范围”改为“所有回复”。");
    }
    if (stoppedByTime) {
      anomalies.notes.push(scanNewestFirst ? `已按${recentLabel}从最新楼层向前扫描：覆盖到范围起点后提前停止，更早的页面未读取（共扫描 ${usedPages.length} 页）。` : `触发时间上限提前停止：只扫描了前 ${usedPages.length} 页，后续页面未读取。`);
    } else if (!outOfRange && pagesToScan.length > 0 && usedPages.length === 0) {
      anomalies.notes.push(scanNewestFirst ? `${recentLabel}内没有需要扫描的页面。` : "按时间范围过滤后没有需要扫描的页面。");
    }
    if (pageLimitReached && !stoppedByTime && scanNewestFirst) {
      anomalies.notes.push(`已达到最大页数上限 ${config.maxPages}，只读取了最新的 ${config.maxPages} 页，更早的页面未读取；如需覆盖完整${recentLabel}范围，请提高“最大页数”或缩小近期范围。`);
    }
    if (floorClamped) {
      anomalies.notes.push(`结束楼层 ${floorClamped.requestedTo} 超出帖子范围，已自动截断为 ${floorClamped.appliedTo}。`);
    }
    if (config.dedupe && anomalies.duplicateSubmissions.length) {
    }
    if (outOfRange) {
      anomalies.notes.push(outOfRange.message);
    }
    if (config.weighting && anomalies.selfWeightVotes.length > 0) {
      anomalies.notes.push(`有 ${anomalies.selfWeightVotes.length} 条加权票的投票者同时也是被加权项目的提交者（自加权），已照常计入权重；若原帖规则禁止自加权，请人工核对。`);
    }
    if (!config.weighting && skippedWeightVoteCount > 0) {
      anomalies.notes.push(`已关闭加权解析：忽略了 ${skippedWeightVoteCount} 条“加权”楼，且未解析“权重”标注。`);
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
    const weightedSubmissionCount = validSubmissions.filter((s) => (s.weight ?? 1) !== 1).length;
    const baseWeightExtra = roundWeight(validSubmissions.reduce((sum, s) => sum + ((s.weight ?? 1) - 1), 0));
    const weightBonusTotal = roundWeight(appliedWeightVotes.reduce((sum, v) => sum + v.weight, 0));
    const weightVotesDropped = duplicateWeightVotes.filter((d) => d.dropped).length;
    const weightingActive = Boolean(config.weighting && (weightedSubmissionCount > 0 || pendingWeightVotes.length > 0));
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
      weightingEnabled: config.weighting,
      weightingActive,
      weightedSubmissionCount,
      baseWeightExtra,
      weightVotePostCount: weightVotePostKeys.size,
      weightVoteCount: pendingWeightVotes.length,
      weightVotesApplied: appliedWeightVotes.length,
      weightVotesDropped,
      weightVotesUnresolved: unresolvedWeightVotes.length,
      weightBonusTotal,
      weightTotal: totalWeight,
      weightVoterCount: weightVoters.length,
      selfWeightVoteCount: anomalies.selfWeightVotes.length,
      skippedWeightVoteCount,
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
          recent,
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
          weighting: config.weighting,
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
          direction: scanNewestFirst ? "newest-first" : "oldest-first",
          pageLimitReached: Boolean(pageLimitReached && !stoppedByTime && scanNewestFirst),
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
      weightVoters,
      items,
      results: resultEvents.map((event, idx) => ({
        id: `result-${idx + 1}`,
        ...event
      })),
      submissions,
      slotList,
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
    return (a.duplicateRecords?.length || 0) + (a.missingFloors?.length || 0) + (a.duplicateSubmissions?.length || 0) + (a.invalidSubmissions?.length || 0) + (a.missingTime?.length || 0) + (a.missingFloor?.length || 0) + (a.missingAuthor?.length || 0) + (a.resultHints?.length || 0) + (a.unresolvedWeightVotes?.length || 0) + (a.duplicateWeightVotes?.length || 0) + (a.selfWeightVotes?.length || 0) + (a.outOfRange ? 1 : 0) + (a.floorClamped ? 1 : 0);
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
    const weightActive = Boolean(stats.weightingActive || stats.weightVoteCount > 0);
    if (weightActive) {
      lines.push(`- **加权统计**：带权重标注的安价 **${stats.weightedSubmissionCount}** 条（基础权重额外 +${formatWeight(stats.baseWeightExtra)}）；加权票 **${stats.weightVoteCount}** 条（来自 ${stats.weightVotePostCount} 楼，已计入 ${stats.weightVotesApplied} 条，增加权重 +${formatWeight(stats.weightBonusTotal)}；重复去重 ${stats.weightVotesDropped} 条，未解析 ${stats.weightVotesUnresolved} 条）；全部项目总权重 **${formatWeight(stats.weightTotal)}**`);
    } else if (stats.weightingEnabled === false && stats.skippedWeightVoteCount > 0) {
      lines.push(`- **加权解析**：已关闭（忽略 ${stats.skippedWeightVoteCount} 条“加权”楼，未解析“权重”标注）`);
    }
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
    const slotList = report.slotList || { total: 0, entries: [], truncated: false, roundedFractionalWeights: false };
    lines.push("## 安价列表（按时间顺序，可直接复制）", "");
    if (slotList.total > 0) {
      lines.push("```text");
      lines.push(renderSlotList(slotList));
      lines.push("```", "");
      const listNotes = [slotList.overrideLabel ? `每行“序号+安价项目名”，采用人工核对名单：${mdInline(slotList.overrideLabel)}。` : "每行“序号+安价项目名”，按楼层/发帖时间顺序排列。"];
      if (!slotList.overrideLabel && slotList.total > report.stats.validSubmissions) {
        listNotes.push("已按权重展开：带权重标注的安价与“加权”票会在各自楼层位置占用额外名额。");
      }
      if (slotList.roundedFractionalWeights) listNotes.push("小数权重按四舍五入展开为整数名额（最少 1 个）。");
      if (slotList.truncated) listNotes.push(`列表过长，仅保留前 ${slotList.total} 项（共 ${slotList.totalBeforeTruncation} 项）。`);
      lines.push(`> ${listNotes.join("")}`, "");
    } else {
      lines.push("未识别到有效安价，暂无编号列表。", "");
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
        const list = p.items.map((it) => `${mdCell(it.label)}（${floorLabel(it.floor)}${it.weight && it.weight !== 1 ? `，权重×${formatWeight(it.weight)}` : ""}${it.won ? "，中选" : ""}）`).join("；");
        lines.push(`| ${p.rank} | ${mdCell(name)} | ${p.count} | ${p.shareText} | ${list || "—"} |`);
      }
      lines.push("");
      if (Array.isArray(report.weightVoters) && report.weightVoters.length) {
        lines.push(`### 加权投票者（${report.weightVoters.length} 人）`, "");
        lines.push("| 投票者 | 已提交安价 | 加权次数 | 加权合计 | 加权记录 |");
        lines.push("| --- | --- | ---: | ---: | --- |");
        for (const voter of report.weightVoters) {
          const records = voter.votes.map((v) => `#${v.itemIndex}「${mdCell(v.itemLabel)}」（${floorLabel(v.floor)}，+${formatWeight(v.weight)}${v.selfWeight ? "，自加权" : ""}${v.isDuplicate ? "，重复保留" : ""}）`).join("；");
          lines.push(`| ${mdCell(voter.name)}${voter.uid !== null && voter.name !== `UID:${voter.uid}` ? `（UID:${voter.uid}）` : ""} | ${voter.isSubmitter ? "是" : "否（仅加权）"} | ${voter.count} | +${formatWeight(voter.weightTotal)} | ${records} |`);
        }
        lines.push("");
      }
    } else {
      lines.push("未识别到有效安价，暂无参与者数据。", "");
    }
    lines.push("## 二、安价项目与次数", "");
    if (items.length) {
      if (weightActive) {
        lines.push("| 序号 | 安价项目 | 次数 | 总权重 | 权重构成 | 参与者（楼层） | 结果 |");
        lines.push("| ---: | --- | ---: | ---: | --- | --- | --- |");
      } else {
        lines.push("| 序号 | 安价项目 | 次数 | 参与者（楼层） | 结果 |");
        lines.push("| ---: | --- | ---: | --- | --- |");
      }
      for (const item of items) {
        const who = item.submissions.map((s) => `${mdCell(s.participantName)}（${floorLabel(s.floor)}${s.weight !== void 0 && s.weight !== 1 ? `，权重×${formatWeight(s.weight)}` : ""}）`).join("；");
        const resultText = item.won ? `中选（${(item.winnerFloors || []).map((f) => floorLabel(f)).join("、")}）` : "—";
        if (weightActive) {
          const baseText = `基础 ${formatWeight(item.baseWeight)}`;
          const bonusText = item.weightBonus ? ` + 加权 +${formatWeight(item.weightBonus)}（${item.weightVotes.length} 票）` : "";
          lines.push(`| ${item.index} | ${mdCell(item.label)} | ${item.count} | ${formatWeight(item.weight)}（${item.weightShareText}） | ${baseText}${bonusText} | ${who} | ${resultText} |`);
        } else {
          lines.push(`| ${item.index} | ${mdCell(item.label)} | ${item.count} | ${who} | ${resultText} |`);
        }
      }
      lines.push("");
      lines.push("> 项目名取每条安价的首行精要；完整原文见“五、安价明细”。不同参与者提交相同内容会合并为同一项目并累计次数。", "");
      if (weightActive) {
        lines.push("> 加权口径：总权重 = 各条安价的基础权重之和 + 已计入的加权票。基础权重默认为 1；“（权重N）/权重×N/权重：N/N倍权重”把基础权重设为 N，“权重+1/（加权）/加权+N”在基础权重上追加；“加权”票默认 +1（“加权+N”为 +N）。项目按总权重排序，其次按安价次数。", "");
        const votedItems = items.filter((item) => item.weightVotes && item.weightVotes.length);
        if (votedItems.length) {
          lines.push("### 加权记录（按项目）", "");
          for (const item of votedItems) {
            lines.push(`- **#${item.index} ${mdInline(item.label)}**：总权重 ${formatWeight(item.weight)} = 基础 ${formatWeight(item.baseWeight)} + 加权 ${formatWeight(item.weightBonus)}`);
            const votes = item.weightVotes.map((v) => `${floorLabel(v.floor)} · ${mdInline(v.participantName)} +${formatWeight(v.weight)}${v.selfWeight ? "（自加权）" : ""}${v.isDuplicate ? "（重复保留）" : ""}`).join("；");
            lines.push(`  - ${votes}`);
          }
          lines.push("");
        }
      }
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
              const matched = winner.matches.map((m) => `「${mdInline(m.itemLabel)}」（项目 #${m.itemIndex}，${m.count} 次${stats.weightingActive && m.weight !== void 0 ? `，总权重 ${formatWeight(m.weight)}` : ""}；提交者：${m.submissions.map((s) => `${mdInline(s.participantName)} ${floorLabel(s.floor)}${s.weight !== void 0 && s.weight !== 1 ? `（权重×${formatWeight(s.weight)}）` : ""}`).join("、")}）`).join("；");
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
    if (anomalies.duplicateWeightVotes && anomalies.duplicateWeightVotes.length) {
      anomalyLines += 1;
      lines.push(`### 重复加权票（${anomalies.duplicateWeightVotes.length} 条，已去重 ${stats.weightVotesDropped} 条）`, "");
      for (const dup of anomalies.duplicateWeightVotes) {
        lines.push(`- ${floorLabel(dup.floor)} · ${mdInline(dup.participantName)}：为项目「${mdInline(dup.itemLabel)}」加权 +${formatWeight(dup.weight)}，与 ${floorLabel(dup.duplicateOfFloor)} 的加权票重复（${dup.dropped ? "已去重，不重复计权" : "去重已关闭，保留并计权"}）。`);
      }
      lines.push("");
    }
    if (anomalies.unresolvedWeightVotes && anomalies.unresolvedWeightVotes.length) {
      anomalyLines += 1;
      lines.push(`### 未解析的加权票（${anomalies.unresolvedWeightVotes.length} 条，未计入权重）`, "");
      for (const vote of anomalies.unresolvedWeightVotes) {
        const target = vote.targetText ? `目标“${mdInline(vote.targetText)}”` : "未写明对象";
        lines.push(`- ${floorLabel(vote.floor)} · ${mdInline(vote.participantName)}（${vote.timeText}）：${target} +${formatWeight(vote.weight)} — ${mdInline(vote.reason)}。`);
      }
      lines.push("");
    }
    if (anomalies.selfWeightVotes && anomalies.selfWeightVotes.length) {
      anomalyLines += 1;
      lines.push(`### 自加权提示（${anomalies.selfWeightVotes.length} 条，已计入权重）`, "");
      for (const vote of anomalies.selfWeightVotes) {
        lines.push(`- ${floorLabel(vote.floor)} · ${mdInline(vote.participantName)}：给自己的项目「${mdInline(vote.itemLabel)}」（${vote.targetFloor !== null && vote.targetFloor !== void 0 ? floorLabel(vote.targetFloor) : "楼层未知"}）加权 +${formatWeight(vote.weight)}${vote.dropped ? "（重复票已去重）" : ""}；若原帖规则禁止自加权，请人工扣除。`);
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
        if (s.weight !== void 0 && s.weight !== 1) tags.push(`基础权重×${formatWeight(s.weight)}`);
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
    const { submissions, items, stats } = report;
    const itemCount = new Map(items.map((item) => [item.index, item.count]));
    const itemByIndex = new Map(items.map((item) => [item.index, item]));
    const weighted = Boolean(stats && (stats.weightingActive || stats.weightVoteCount > 0));
    const header = ["楼层", "发帖时间", "参与者", "UID", "是否楼主", "安价项目", "安价内容", "项目出现次数", "是否中选", "是否重复保留", "备注", "PID", "页码", "链接"];
    if (weighted) header.push("基础权重", "项目总权重", "加权说明");
    const rows = submissions.map((s) => {
      const notes = [];
      if (s.timeMissing) notes.push("发帖时间缺失");
      if (s.isDuplicate) notes.push(`重复保留，与第 ${s.duplicateOfFloor} 楼重复`);
      if (s.weight !== void 0 && s.weight !== 1) notes.push(`基础权重×${formatWeight(s.weight)}${s.weightSource ? `，标注：${s.weightSource}` : ""}`);
      const row = [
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
      if (weighted) {
        const item = s.itemIndex ? itemByIndex.get(s.itemIndex) : null;
        const itemWeight = item ? item.weight : s.itemWeight ?? s.weight ?? 1;
        const votesText = item && item.weightVotes && item.weightVotes.length ? item.weightVotes.map((v) => `${v.participantName}（第${v.floor ?? "?"}楼）+${formatWeight(v.weight)}${v.selfWeight ? " 自加权" : ""}${v.isDuplicate ? " 重复保留" : ""}`).join("；") : "";
        row.push(formatWeight(s.weight ?? 1), formatWeight(itemWeight), votesText);
      }
      return row;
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
  var DEFAULT_PARSE_RETRIES = 4;
  var DEFAULT_PARSE_COOLDOWN_MS = 15e3;
  var MAX_PARSE_ATTEMPTS = 6;
  function createBrowserClient(options = {}) {
    const fetchImpl = options.fetchImpl || (typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null);
    if (!fetchImpl) throw new AnjiaError("NETWORK", "当前环境不支持 fetch，无法请求 NGA 接口。");
    const baseUrl = String(options.baseUrl || globalThis.location?.origin || DEFAULT_BASE_URL).replace(/\/+$/u, "");
    const requestDelayMs = Math.max(0, Number(options.requestDelayMs) || 300);
    const timeoutMs = Math.max(1e3, Number(options.timeoutMs) || 2e4);
    const retries = Math.min(5, Math.max(0, Number.isFinite(Number(options.retries)) ? Number(options.retries) : 2));
    const parseRetries = Math.max(0, Number.isFinite(Number(options.parseRetries)) ? Number(options.parseRetries) : DEFAULT_PARSE_RETRIES);
    const parseCooldownMs = Math.max(0, Number.isFinite(Number(options.parseCooldownMs)) ? Number(options.parseCooldownMs) : DEFAULT_PARSE_COOLDOWN_MS);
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
      let attempt = 0;
      let parseFailures = 0;
      const parseLimit = Math.min(MAX_PARSE_ATTEMPTS - 1, Math.max(parseRetries, retries));
      for (; ; ) {
        if (signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
        try {
          await waitTurn(signal);
          return await fetchOnce(tid, pageNo, signal);
        } catch (error) {
          const err = error instanceof AnjiaError ? error : new AnjiaError("NETWORK", String(error?.message || error));
          if (err.code === "ABORTED" || signal && signal.aborted) throw new AnjiaError("ABORTED", "已取消本次统计。");
          lastError = err;
          if (!isRetryable(err)) break;
          const isParse = err.code === "PARSE_ERROR" || err.code === "EMPTY_RESPONSE";
          if (isParse) parseFailures += 1;
          const limit = isParse ? parseLimit : retries;
          if (attempt >= limit) break;
          attempt += 1;
          if (isParse) {
            const isLast = attempt >= parseLimit;
            const backoff = isLast && parseCooldownMs > 0 ? parseCooldownMs : Math.min(1e3 * 2 ** (parseFailures - 1), 8e3);
            await sleepAbortable(backoff, signal);
          } else {
            await sleepAbortable(500 * attempt, signal);
          }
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
  --bg: #f7f5f1;
  --surface: #ffffff;
  --surface-2: #faf9f6;
  --ink: #24211e;
  --ink-2: #4c4742;
  --muted: #7f786f;
  --faint: #a9a196;
  --line: #e6e1d9;
  --line-strong: #d4cdc2;
  --accent: #b4472f;
  --accent-deep: #92331f;
  --accent-soft: #f9ece6;
  --green: #2c6a55;
  --green-soft: #e9f3ee;
  --amber: #855611;
  --amber-soft: #fbf2e2;
  --danger: #a33127;
  --danger-soft: #fbebe8;
  font-family: "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 14px;
  line-height: 1.6;
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
  text-align: left;
  font-weight: 400;
}
.aas-root button, .aas-root input, .aas-root select, .aas-root textarea { margin: 0; letter-spacing: 0; text-transform: none; }
.aas-root input, .aas-root select, .aas-root textarea { font: inherit; color: inherit; }
.aas-root button { font-family: inherit; cursor: pointer; }
.aas-root [hidden] { display: none !important; }
.aas-root :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.aas-root a { color: var(--accent-deep); text-decoration: none; }
.aas-root a:hover { text-decoration: underline; }

/* 启动按钮 */
.aas-launcher {
  position: fixed; right: 18px; bottom: 20px; z-index: 2147483000;
  display: inline-flex; align-items: center; gap: 7px;
  padding: 9px 14px; border-radius: 9px;
  background: var(--accent); color: #fff; border: 1px solid rgba(255, 255, 255, .28);
  box-shadow: 0 3px 12px rgba(24, 17, 12, .28);
  font-size: 13.5px; font-weight: 600; line-height: 1;
  transition: background .15s ease, transform .15s ease;
}
.aas-launcher:hover { background: var(--accent-deep); }
.aas-launcher:active { transform: translateY(1px); }
.aas-launcher-dot { width: 7px; height: 7px; border-radius: 50%; background: #ffe4cf; display: none; }
.aas-launcher.is-busy .aas-launcher-dot { display: inline-block; animation: aas-pulse 1.2s ease-in-out infinite; }

/* 非模态浮动窗口：容器不拦截网页点击，仅窗口本身接收交互 */
.aas-overlay {
  position: fixed; inset: 0; z-index: 2147483100;
  display: block; padding: 0; background: transparent; pointer-events: none;
}
.aas-panel {
  position: absolute; left: 16px; top: 16px;
  width: min(760px, calc(100vw - 32px));
  height: min(760px, calc(100dvh - 32px));
  display: flex; flex-direction: column; overflow: hidden;
  background: #fbfaf8; border: 1px solid rgba(0, 0, 0, .12);
  border-radius: 14px; box-shadow: 0 12px 36px rgba(25, 22, 18, .24);
  outline: none; pointer-events: auto;
}
.aas-panel.is-minimized { height: 48px !important; min-height: 48px; }
.aas-panel.is-minimized .aas-body, .aas-panel.is-minimized .aas-resize-handle { display: none; }
.aas-header {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 9px 12px 9px 16px; background: var(--surface); border-bottom: 1px solid var(--line); flex: 0 0 auto;
  cursor: grab; user-select: none; touch-action: none;
}
.aas-header:active { cursor: grabbing; }
.aas-header-actions { display: flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.aas-header-btn {
  height: 28px; padding: 0 9px; border-radius: 6px; border: 1px solid var(--line-strong);
  background: #fff; color: var(--ink-2); font-size: 12px; font-weight: 500; white-space: nowrap;
}
.aas-header-btn:hover { background: var(--surface-2); color: var(--ink); }
.aas-resize-handle {
  position: absolute; right: 0; bottom: 0; width: 18px; height: 18px;
  cursor: nwse-resize; touch-action: none;
  background: linear-gradient(135deg, transparent 48%, var(--line-strong) 48%, var(--line-strong) 58%, transparent 58%, transparent 72%, var(--line-strong) 72%, var(--line-strong) 82%, transparent 82%);
  border-bottom-right-radius: 13px; opacity: .8;
}
.aas-resize-handle:hover { opacity: 1; }

.aas-header-title { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.aas-header-title h1 { margin: 0; font-size: 16px; line-height: 1.3; font-weight: 700; letter-spacing: .01em; color: var(--ink); }
.aas-version { font-size: 11.5px; color: var(--faint); white-space: nowrap; }
.aas-icon-btn {
  width: 30px; height: 30px; border-radius: 7px; border: 0; background: transparent;
  display: inline-flex; align-items: center; justify-content: center; font-size: 21px; line-height: 1; color: var(--muted);
}
.aas-icon-btn:hover { background: var(--surface-2); color: var(--ink); }
.aas-body { flex: 1 1 auto; overflow-y: auto; overflow-x: hidden; padding: 14px 16px 18px; }
.aas-body::-webkit-scrollbar { width: 8px; }
.aas-body::-webkit-scrollbar-thumb { background: #d8d2c8; border-radius: 999px; }

/* 查询表单 */
.aas-query { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 13px 14px 12px; }
.aas-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.aas-field > label, .aas-fieldset > legend { font-size: 12.5px; font-weight: 600; color: var(--ink-2); padding: 0; }
.aas-fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.aas-hint-inline { font-weight: 400; color: var(--muted); font-size: 11.5px; margin-left: 4px; }
.aas-input-row { display: flex; gap: 6px; align-items: stretch; }
.aas-root input[type="text"], .aas-root input[type="number"], .aas-root input[type="datetime-local"], .aas-root select {
  width: 100%; min-width: 0; height: 36px; padding: 6px 10px;
  background: #fff; border: 1px solid var(--line-strong); border-radius: 7px;
  color: var(--ink); font-size: 13px; line-height: 1.4;
}
.aas-root input::placeholder { color: var(--faint); opacity: 1; }
.aas-root input:hover, .aas-root select:hover { border-color: #b9b0a3; }
.aas-root input:focus, .aas-root select:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 2px rgba(180, 71, 47, .13); }
.aas-root input:disabled, .aas-root select:disabled { background: #f4f2ee; color: var(--muted); cursor: not-allowed; }
.aas-root input.aas-invalid { border-color: var(--danger); box-shadow: 0 0 0 2px rgba(163, 49, 39, .12); }
.aas-filter-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; margin-top: 10px; }
.aas-range-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 6px; }
.aas-range-dash { color: var(--faint); font-size: 12px; user-select: none; }
.aas-recent-row { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; font-size: 12px; color: var(--muted); margin-top: 1px; }
.aas-recent-row input[type="text"] { width: 54px; flex: 0 0 auto; height: 28px; padding: 2px 6px; text-align: center; font-size: 12.5px; }
.aas-recent-row select { width: auto; flex: 0 0 auto; height: 28px; padding: 1px 4px; font-size: 12.5px; }
.aas-error { margin: 0; color: var(--danger); font-size: 12px; line-height: 1.45; }
.aas-help { margin: 0; color: var(--muted); font-size: 11.5px; line-height: 1.5; }
.aas-btn-icon { display: inline-flex; width: 15px; height: 15px; flex: 0 0 auto; }
.aas-btn-icon svg { width: 15px; height: 15px; display: block; }
.aas-primary-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 36px; padding: 7px 16px; border-radius: 8px; border: 0;
  background: var(--accent); color: #fff; font-weight: 600; font-size: 13.5px; white-space: nowrap;
}
.aas-primary-btn:hover:not(:disabled) { background: var(--accent-deep); }
.aas-primary-btn:disabled { opacity: .55; cursor: not-allowed; }
.aas-primary-btn.is-loading .aas-btn-icon { animation: aas-spin 1.2s linear infinite; }
.aas-ghost-btn {
  display: inline-flex; align-items: center; justify-content: center; white-space: nowrap;
  min-height: 36px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line-strong);
  background: #fff; color: var(--ink-2); font-size: 13px; font-weight: 500;
}
.aas-ghost-btn:hover:not(:disabled) { background: var(--surface-2); border-color: #b9b0a3; }
.aas-ghost-btn:disabled { opacity: .55; cursor: not-allowed; }
.aas-cancel-btn { color: var(--accent-deep); border-color: #dcb9ae; }
.aas-link-btn { border: 0; background: transparent; padding: 2px 2px; color: var(--accent-deep); font-size: 12px; text-decoration: underline; text-underline-offset: 2px; }
.aas-link-btn:hover { color: var(--ink); }

.aas-advanced { margin-top: 11px; border-top: 1px solid var(--line); padding-top: 9px; }
.aas-advanced > summary {
  cursor: pointer; list-style: none; display: flex; align-items: center; gap: 5px;
  font-size: 12.5px; font-weight: 600; color: var(--ink-2); user-select: none; width: fit-content;
}
.aas-advanced > summary::-webkit-details-marker { display: none; }
.aas-advanced > summary::before { content: "+"; display: inline-block; width: 12px; color: var(--muted); font-weight: 600; }
.aas-advanced[open] > summary::before { content: "−"; }
.aas-summary-note { font-weight: 400; color: var(--faint); font-size: 11.5px; margin-left: 2px; }
.aas-advanced-body { margin-top: 10px; padding: 11px 12px; border-radius: 8px; background: var(--surface-2); border: 1px solid var(--line); }
.aas-adv-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 12px; }
.aas-field-custom { grid-column: 1 / -1; }
.aas-check-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; margin-top: 10px; }
.aas-check { display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px; color: var(--ink-2); cursor: pointer; }
.aas-check input[type="checkbox"] { width: 14px; height: 14px; accent-color: var(--accent); cursor: pointer; }
.aas-check-row .aas-link-btn { margin-left: auto; }

.aas-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; margin-top: 12px; }
.aas-status { margin: 0; font-size: 12px; color: var(--muted); flex: 1 1 200px; min-width: 140px; line-height: 1.5; }
.aas-status.is-error { color: var(--danger); font-weight: 600; }
.aas-status.is-success { color: var(--green); }
.aas-progress { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.aas-progress-track { flex: 1 1 auto; height: 4px; border-radius: 999px; background: #eae6df; overflow: hidden; }
.aas-progress-bar { height: 100%; width: 0%; border-radius: 999px; background: var(--accent); transition: width .2s ease; }
.aas-progress-text { flex: 0 0 auto; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; }

/* 消息与空态 */
.aas-message { margin-top: 10px; padding: 9px 11px; border-radius: 8px; border: 1px solid #ecc5bc; background: var(--danger-soft); color: #74251d; font-size: 12.5px; line-height: 1.55; }
.aas-empty { padding: 12px 2px 2px; max-width: 760px; }
.aas-empty-lead { margin: 0 0 4px; color: var(--ink-2); font-size: 13px; font-weight: 500; }
.aas-empty-sub { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.7; }
.aas-code { font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace; font-size: 11.5px; background: #efebe5; padding: 1px 4px; border-radius: 4px; color: #7a3a25; white-space: nowrap; }

/* 结果头部 */
.aas-results { margin-top: 14px; }
.aas-result-head { display: flex; flex-direction: column; gap: 7px; }
.aas-thread-title { margin: 0; font-size: 15.5px; line-height: 1.45; font-weight: 650; overflow-wrap: anywhere; }
.aas-thread-title a { color: var(--ink); }
.aas-thread-title a:hover { color: var(--accent-deep); }
.aas-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 0; font-size: 12px; color: var(--muted); }
.aas-chip { display: inline-flex; align-items: center; max-width: 100%; color: var(--muted); white-space: nowrap; }
.aas-chip + .aas-chip::before { content: "·"; margin: 0 6px; color: var(--faint); }
.aas-chip.is-brand { color: var(--accent-deep); font-weight: 600; }
.aas-chip.is-jade { color: var(--green); font-weight: 600; }
.aas-chip.is-amber { color: var(--amber); font-weight: 600; }
.aas-chip.is-note { color: var(--amber); white-space: normal; }

.aas-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 3px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.aas-card { padding: 8px 12px 7px; min-width: 0; background: transparent; }
.aas-card + .aas-card { border-left: 1px solid var(--line); }
.aas-card-label { display: block; color: var(--muted); font-size: 11.5px; }
.aas-card-num { display: block; margin-top: 1px; font-size: 21px; line-height: 1.3; font-weight: 700; color: var(--ink); font-variant-numeric: tabular-nums; }
.aas-card.is-brand .aas-card-num { color: var(--accent-deep); }
.aas-card-sub { display: block; margin-top: 1px; font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aas-warn-banner { margin-top: 4px; padding: 7px 10px; border-radius: 8px; background: var(--amber-soft); border: 1px solid #ead4ae; color: #6d4a12; font-size: 12px; line-height: 1.55; }

/* 标签页与导出 */
.aas-tabs-row { display: flex; align-items: center; justify-content: space-between; gap: 6px 12px; flex-wrap: wrap; margin-top: 12px; border-bottom: 1px solid var(--line); }
.aas-tabs { display: flex; align-items: center; gap: 1px; overflow-x: auto; max-width: 100%; scrollbar-width: none; flex: 1 1 380px; }
.aas-tabs::-webkit-scrollbar { display: none; }
.aas-tab {
  display: inline-flex; align-items: center; gap: 3px; flex: 0 0 auto; margin-bottom: -1px;
  border: 0; border-bottom: 2px solid transparent; background: transparent; padding: 8px 9px 7px;
  color: var(--muted); font-size: 13px; font-weight: 500; white-space: nowrap;
}
.aas-tab:hover { color: var(--ink); }
.aas-tab[aria-selected="true"] { color: var(--ink); font-weight: 600; border-bottom-color: var(--accent); }
.aas-tab-count { display: inline; padding: 0; background: none; color: var(--faint); font-size: 11.5px; font-weight: 500; font-variant-numeric: tabular-nums; }
.aas-tab[aria-selected="true"] .aas-tab-count { color: var(--accent-deep); }
.aas-export-row { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; padding-bottom: 5px; }
.aas-export-btn {
  display: inline-flex; align-items: center; border: 0; background: transparent;
  color: var(--ink-2); border-radius: 6px; padding: 4px 7px; font-size: 12px; font-weight: 500; line-height: 1.4; white-space: nowrap;
}
.aas-export-btn:hover { background: #efebe5; color: var(--ink); }
.aas-export-btn.is-primary { background: var(--accent); color: #fff; font-weight: 600; padding: 5px 11px; margin-right: 3px; }
.aas-export-btn.is-primary:hover { background: var(--accent-deep); color: #fff; }
.aas-tab-panel { padding-top: 12px; }

/* 编号列表（主视图） */
.aas-list-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin-bottom: 8px; }
.aas-list-desc { margin: 0; font-size: 12.5px; color: var(--muted); }
.aas-list-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.aas-list-actions .aas-primary-btn, .aas-list-actions .aas-ghost-btn { min-height: 32px; height: 32px; padding: 4px 12px; font-size: 12.5px; }
.aas-list-notes { margin: 0 0 8px; padding-left: 17px; color: var(--amber); font-size: 12px; line-height: 1.6; }
.aas-slot-list {
  margin: 0; padding: 11px 14px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px;
  font-family: "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
  font-size: 14px; line-height: 1.85; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere;
  max-height: min(52vh, 470px); overflow: auto; user-select: text;
}

/* 总览 */
.aas-overview-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; align-items: start; }
.aas-panel-card { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 11px 13px; min-width: 0; }
.aas-panel-title { margin: 0 0 8px; font-size: 13px; font-weight: 650; color: var(--ink); }
.aas-kv { display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 5px 8px; margin: 0; font-size: 12.5px; }
.aas-kv dt { color: var(--muted); }
.aas-kv dd { margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
.aas-findings { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: var(--ink-2); }
.aas-findings li { display: flex; gap: 7px; align-items: flex-start; }
.aas-findings li::before { content: ""; width: 4px; height: 4px; border-radius: 50%; background: var(--faint); margin-top: 7px; flex: 0 0 auto; }

/* 表格 */
.aas-table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); }
.aas-root table { width: 100%; border-collapse: collapse; font-size: 12.5px; min-width: 680px; }
.aas-root th { text-align: left; font-size: 11.5px; font-weight: 600; color: var(--muted); background: var(--surface-2); padding: 8px 10px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.aas-root td { padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: top; color: var(--ink-2); }
.aas-root tr:last-child td { border-bottom: 0; }
.aas-root tbody tr:hover td { background: var(--surface-2); }
.aas-root th.is-num, .aas-root td.is-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.aas-rank { display: inline-block; color: var(--muted); font-weight: 600; font-size: 12px; }
.aas-rank.is-top { color: var(--accent-deep); }
.aas-person { display: flex; flex-direction: column; gap: 1px; min-width: 110px; }
.aas-person-name { font-weight: 600; color: var(--ink); overflow-wrap: anywhere; }
.aas-person-sub { color: var(--muted); font-size: 11.5px; }
.aas-badge { display: inline-flex; align-items: center; padding: 0 5px; border-radius: 4px; font-size: 10.5px; font-weight: 600; line-height: 1.65; white-space: nowrap; vertical-align: middle; margin-left: 4px; }
.aas-badge.is-host { background: #efebe5; color: #62462f; }
.aas-badge.is-won { background: var(--green-soft); color: #1f5345; }
.aas-badge.is-warn { background: var(--amber-soft); color: #7a4c10; }
.aas-badge.is-danger { background: var(--danger-soft); color: #7c271f; }
.aas-badge.is-brand { background: var(--accent-soft); color: var(--accent-deep); }
.aas-share { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.aas-share-track { width: 54px; height: 4px; border-radius: 999px; background: #ebe7e0; overflow: hidden; flex: 0 0 auto; }
.aas-share-fill { display: block; height: 100%; border-radius: 999px; background: var(--accent); }
.aas-chiplist { display: flex; flex-wrap: wrap; gap: 4px; }
.aas-mini-chip { display: inline-flex; align-items: baseline; gap: 4px; max-width: 100%; padding: 1px 6px; border-radius: 6px; background: var(--surface-2); border: 1px solid var(--line); color: var(--ink-2); font-size: 12px; line-height: 1.55; }
.aas-mini-chip em { font-style: normal; color: var(--accent-deep); font-weight: 600; font-size: 11px; white-space: nowrap; }
.aas-mini-chip.is-won { background: var(--green-soft); border-color: #bcd9cc; }
.aas-mini-chip span { overflow-wrap: anywhere; }

/* 工具栏 / 项目 / 结果 */
.aas-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin-bottom: 9px; }
.aas-toolbar .aas-search { flex: 1 1 220px; max-width: 340px; position: relative; }
.aas-search input { padding-left: 29px !important; height: 34px !important; }
.aas-search::before { content: ""; position: absolute; left: 10px; top: 50%; width: 11px; height: 11px; margin-top: -8px; border: 1.5px solid var(--faint); border-radius: 50%; pointer-events: none; }
.aas-search::after { content: ""; position: absolute; left: 19px; top: 50%; width: 5px; height: 1.5px; margin-top: 1px; background: var(--faint); transform: rotate(45deg); border-radius: 2px; pointer-events: none; }
.aas-toolbar-note { margin: 0; color: var(--muted); font-size: 12px; }
.aas-project-list, .aas-detail-list, .aas-event-list, .aas-anomaly-list { display: flex; flex-direction: column; gap: 7px; }
.aas-project { background: var(--surface); border: 1px solid var(--line); border-radius: 9px; padding: 9px 11px; }
.aas-project.is-won { border-color: #bfdacd; }
.aas-project-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.aas-project-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); overflow-wrap: anywhere; line-height: 1.55; }
.aas-project-index { display: inline-block; margin-right: 5px; color: var(--muted); font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; }
.aas-project-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 4px; flex: 0 0 auto; }
.aas-project-meta .aas-badge { margin-left: 0; }
.aas-project-content { margin: 6px 0 0; padding: 6px 8px; border-radius: 6px; background: var(--surface-2); color: var(--ink-2); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 150px; overflow-y: auto; line-height: 1.6; }
.aas-project-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 6px; margin-top: 7px; font-size: 12px; color: var(--muted); }
.aas-project-foot-won { color: var(--green); }
.aas-floor-link { display: inline-flex; align-items: center; padding: 0 5px; border-radius: 5px; background: var(--surface-2); border: 1px solid var(--line); color: var(--accent-deep) !important; font-size: 11.5px; font-weight: 500; white-space: nowrap; text-decoration: none !important; }
.aas-floor-link:hover { background: var(--accent-soft); border-color: #e4c5ba; }
.aas-weight-line { color: var(--muted); }
.aas-weight-line .aas-mini-chip em { color: var(--accent-deep); }

.aas-event { background: var(--surface); border: 1px solid var(--line); border-radius: 9px; padding: 10px 11px; }
.aas-event.is-resolved { border-left: 3px solid var(--green); }
.aas-event.is-unresolved { border-left: 3px solid #cf9b4f; }
.aas-event-head { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 7px; margin-bottom: 6px; }
.aas-event-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); }
.aas-event-meta { color: var(--muted); font-size: 12px; }
.aas-event-row { display: grid; grid-template-columns: 54px minmax(0, 1fr); gap: 5px 7px; margin: 4px 0 0; font-size: 12.5px; }
.aas-event-row dt { color: var(--muted); }
.aas-event-row dd { margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
.aas-winner-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.aas-winner-raw { font-weight: 600; color: var(--ink); }
.aas-candidate-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 3px 10px; margin: 3px 0 0; padding: 0; list-style: none; }
.aas-candidate-grid li { display: flex; gap: 5px; font-size: 12px; color: var(--ink-2); line-height: 1.55; overflow-wrap: anywhere; }
.aas-candidate-num { flex: 0 0 auto; color: var(--muted); font-variant-numeric: tabular-nums; min-width: 14px; }
.aas-hint-box { margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: var(--amber-soft); border: 1px solid #ead4ae; color: #6d4a12; font-size: 12px; }
.aas-hint-box strong { display: block; margin-bottom: 4px; }
.aas-hint-box ul { margin: 0; padding-left: 16px; }
.aas-hint-box li { margin: 2px 0; }

/* 异常 */
.aas-anomaly-group { background: var(--surface); border: 1px solid var(--line); border-radius: 9px; padding: 10px 11px; }
.aas-anomaly-group h3 { margin: 0 0 6px; font-size: 12.5px; font-weight: 600; display: flex; align-items: center; gap: 5px; color: var(--ink); }
.aas-anomaly-items { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.aas-anomaly-items li { position: relative; padding-left: 12px; font-size: 12.5px; color: var(--ink-2); line-height: 1.6; overflow-wrap: anywhere; }
.aas-anomaly-items li::before { content: ""; position: absolute; left: 2px; top: 8px; width: 3px; height: 3px; border-radius: 50%; background: #c5b9a6; }
.aas-anomaly-group.is-note { background: var(--surface-2); }

/* 空态 / 明细 / 分页 */
.aas-empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 22px 14px; border: 1px dashed var(--line-strong); border-radius: 9px; color: var(--muted); gap: 4px; font-size: 12.5px; }
.aas-empty-state strong { color: var(--ink-2); font-size: 13px; font-weight: 600; }
.aas-detail { background: var(--surface); border: 1px solid var(--line); border-radius: 9px; padding: 9px 11px; }
.aas-detail.is-won { border-color: #bfdacd; }
.aas-detail-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 7px; font-size: 12px; color: var(--muted); }
.aas-detail-head .aas-badge { margin-left: 0; }
.aas-detail-who { font-weight: 600; color: var(--ink); font-size: 12.5px; }
.aas-detail-content { margin: 6px 0 0; font-size: 12.5px; color: var(--ink-2); white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; }
.aas-pager { display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 10px; font-size: 12px; color: var(--muted); }
.aas-pager button { border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink-2); border-radius: 6px; padding: 3px 9px; font-size: 12px; }
.aas-pager button:hover:not(:disabled) { background: var(--surface-2); }
.aas-pager button:disabled { opacity: .45; cursor: not-allowed; }
.aas-weight-voters { margin-top: 11px; padding: 10px 12px; background: var(--surface); border: 1px solid var(--line); border-radius: 9px; }

.aas-toast {
  position: fixed; left: 50%; bottom: 26px; transform: translate(-50%, 12px); z-index: 2147483200;
  max-width: calc(100vw - 32px); padding: 8px 14px; border-radius: 8px;
  background: #2b2723; color: #fff; font-size: 12.5px; line-height: 1.5; text-align: center;
  opacity: 0; pointer-events: none; transition: opacity .16s ease, transform .16s ease;
}
.aas-toast.is-show { opacity: 1; transform: translate(-50%, 0); }
.aas-toast.is-error { background: #7c2a21; }

@keyframes aas-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
@keyframes aas-spin { to { transform: rotate(360deg); } }

@media (max-width: 760px) {
  .aas-overlay { padding: 6px; }
  .aas-panel { width: calc(100vw - 12px); height: calc(100dvh - 12px); border-radius: 12px; }
  .aas-header { padding: 9px 12px; }
  .aas-body { padding: 10px 10px 14px; }
  .aas-query { padding: 11px 11px 10px; }
  .aas-filter-grid { grid-template-columns: 1fr; gap: 9px; }
  .aas-adv-grid { grid-template-columns: 1fr; }
  .aas-check-row .aas-link-btn { margin-left: 0; }
  .aas-overview-grid { grid-template-columns: 1fr; }
  .aas-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .aas-card:nth-child(3) { border-left: 0; }
  .aas-card:nth-child(n+3) { border-top: 1px solid var(--line); }
  .aas-tabs { flex: 1 1 100%; }
  .aas-tab { padding: 8px 7px 7px; font-size: 12.5px; }
  .aas-export-row { padding-bottom: 6px; }
  .aas-toolbar .aas-search { max-width: none; flex-basis: 100%; }
  .aas-slot-list { font-size: 13.5px; padding: 10px 11px; max-height: 46vh; }
  .aas-thread-title { font-size: 14.5px; }
  .aas-launcher { right: 12px; bottom: 14px; }
  .aas-header { padding-left: 12px; padding-right: 8px; }
  .aas-header-btn { padding: 0 6px; font-size: 11.5px; }
  .aas-copy-list-btn { width: 100%; }
}
`;

  // src/userscript/app.js
  var STORAGE_KEY = "nga-anjia-stats.form.v1";
  var VIEW_KEY = "nga-anjia-stats.view.v1";
  var SEARCH_ICON = '<span class="aas-btn-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.6-3.6"></path></svg></span>';
  var TEMPLATE = `
<button class="aas-launcher" id="aas-launcher" type="button" aria-label="打开 NGA 安价统计" title="NGA 安价统计">
  <span class="aas-launcher-dot" aria-hidden="true"></span><span class="aas-launcher-text">安价统计</span>
</button>
<div class="aas-overlay" id="aas-overlay" hidden>
  <section class="aas-panel" id="aas-panel" role="dialog" aria-labelledby="aas-title" tabindex="-1">
    <header class="aas-header" id="aas-header">
      <div class="aas-header-title">
        <h1 id="aas-title">NGA 安价统计</h1>
        <span class="aas-version">v${VERSION}</span>
      </div>
      <div class="aas-header-actions">
        <button class="aas-header-btn" id="aas-dock" type="button" title="切换停靠位置">停靠</button>
        <button class="aas-header-btn" id="aas-minimize" type="button" title="最小化/还原面板（保留统计结果）">最小化</button>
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
            <div class="aas-recent-row">
              <span class="aas-recent-label">或统计近</span>
              <input id="aas-recent-value" inputmode="numeric" type="text" placeholder="n" aria-label="近 N 天或小时" />
              <select id="aas-recent-unit" aria-label="近期时间单位">
                <option value="day">天</option>
                <option value="hour">小时</option>
              </select>
              <span class="aas-recent-label">内发布的安价</span>
            </div>
            <p class="aas-error" id="aas-time-error" hidden></p>
          </fieldset>
        </div>
        <details class="aas-advanced" id="aas-advanced">
          <summary>高级设置 <span class="aas-summary-note">结果识别、去重、加权、匹配规则、网络</span></summary>
          <div class="aas-advanced-body">
            <div class="aas-adv-grid">
              <div class="aas-field">
                <label for="aas-host-uid">楼主 / 结果发布者 UID</label>
                <input id="aas-host-uid" type="text" inputmode="numeric" placeholder="留空自动识别帖子作者" />
                <p class="aas-help">多个 UID 用逗号分隔；填写后替换自动识别结果。</p>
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
              <label class="aas-check"><input id="aas-weighting" type="checkbox" /><span>解析加权（“权重2 / 权重+1”标注与“加权”票）</span></label>
              <button type="button" class="aas-link-btn" id="aas-reset-advanced">恢复默认高级设置</button>
            </div>
          </div>
        </details>
        <div class="aas-actions">
          <button type="submit" class="aas-primary-btn" id="aas-start">${SEARCH_ICON}<span class="aas-btn-label">开始统计</span></button>
          <button type="button" class="aas-ghost-btn aas-cancel-btn" id="aas-cancel" hidden>取消本次统计</button>
          <p class="aas-status" id="aas-status" role="status" aria-live="polite">只读取帖子正文，不会修改或回复帖子。</p>
        </div>
        <div class="aas-progress" id="aas-progress" hidden>
          <div class="aas-progress-track" id="aas-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="aas-progress-bar" id="aas-progress-bar"></div></div>
          <span class="aas-progress-text" id="aas-progress-text"></span>
        </div>
      </form>
      <div class="aas-message" id="aas-message" role="alert" hidden></div>
      <div class="aas-empty" id="aas-empty">
        <p class="aas-empty-lead">粘贴 NGA 帖子地址或 TID，选择楼层或时间范围，开始统计。</p>
        <p class="aas-empty-sub">支持 <span class="aas-code">安价：内容</span>、<span class="aas-code">安价人物：内容</span>、<span class="aas-code">安价副本1：内容</span>、<span class="aas-code">安价特典：内容</span> 等写法；自动去重、识别加权，并生成按时间顺序排列、可直接复制的编号列表。</p>
      </div>
      <div class="aas-results" id="aas-results" hidden></div>
    </div>
    <div class="aas-resize-handle" id="aas-resize-handle" title="拖动缩放；双击恢复默认大小" aria-hidden="true"></div>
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
      },
      loadView() {
        const raw = getRaw(VIEW_KEY);
        if (!raw) return null;
        try {
          const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
          return parsed && typeof parsed === "object" ? parsed : null;
        } catch {
          return null;
        }
      },
      saveView(values) {
        setRaw(VIEW_KEY, JSON.stringify(values));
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
    if (!["day", "hour"].includes(out.recentUnit)) out.recentUnit = "day";
    if (out.recentValue && !/^\d+$/u.test(out.recentValue)) out.recentValue = "";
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
    const header = $("#aas-header");
    const dockBtn = $("#aas-dock");
    const minimizeBtn = $("#aas-minimize");
    const resizeHandle = $("#aas-resize-handle");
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
    const recentValueInput = $("#aas-recent-value");
    const recentUnitSelect = $("#aas-recent-unit");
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
    const weightingCheckbox = $("#aas-weighting");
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
      activeTab: "list",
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
      focusSearch: false,
      dock: "free",
      geometry: null,
      minimized: false,
      drag: null,
      resize: null
    };
    function applyForm(values) {
      threadInput.value = values.thread || "";
      floorFromInput.value = values.floorFrom || "";
      floorToInput.value = values.floorTo || "";
      timeFromInput.value = values.timeFrom || "";
      timeToInput.value = values.timeTo || "";
      recentValueInput.value = values.recentValue || "";
      recentUnitSelect.value = values.recentUnit === "hour" ? "hour" : "day";
      hostUidInput.value = values.hostUid || "";
      resultAuthorsSelect.value = values.resultAuthors || "host";
      matchModeSelect.value = values.matchMode || "standard";
      customPatternInput.value = values.customPattern || "";
      maxPagesInput.value = values.maxPages === "" ? "" : String(values.maxPages ?? DEFAULT_CONFIG.maxPages);
      requestDelayInput.value = values.requestDelayMs === "" ? "" : String(values.requestDelayMs ?? DEFAULT_CONFIG.requestDelayMs);
      includeOpCheckbox.checked = values.includeOp !== false;
      dedupeCheckbox.checked = values.dedupe !== false;
      weightingCheckbox.checked = values.weighting !== false;
      syncCustomField();
    }
    function readForm() {
      return {
        thread: threadInput.value.trim(),
        floorFrom: floorFromInput.value.trim(),
        floorTo: floorToInput.value.trim(),
        timeFrom: timeFromInput.value,
        timeTo: timeToInput.value,
        recentValue: recentValueInput.value.trim(),
        recentUnit: recentUnitSelect.value,
        includeOp: includeOpCheckbox.checked,
        hostUid: hostUidInput.value.trim(),
        resultAuthors: resultAuthorsSelect.value,
        dedupe: dedupeCheckbox.checked,
        weighting: weightingCheckbox.checked,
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
    const savedView = storage.loadView();
    state.dock = savedView && ["right", "left", "free"].includes(savedView.dock) ? savedView.dock : "free";
    state.geometry = sanitizeGeometry(savedView && savedView.geometry, state.dock);
    state.minimized = Boolean(savedView && savedView.minimized);
    applyGeometry();
    updateDockButton();
    setMinimized(state.minimized, false);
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
      for (const [input, box] of [[threadInput, threadError], [floorFromInput, floorError], [floorToInput, floorError], [timeFromInput, timeError], [timeToInput, timeError], [recentValueInput, null], [recentUnitSelect, null], [hostUidInput, null], [customPatternInput, null], [maxPagesInput, null], [requestDelayInput, null]]) {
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
    function clamp(n, min, max) {
      return Math.max(min, Math.min(max, n));
    }
    function defaultGeometry(dock) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const compact = vw < 700;
      if (dock === "right" || dock === "left") {
        const width2 = Math.min(compact ? vw - 16 : 560, vw - 16);
        const height2 = vh - 32;
        return {
          width: width2,
          height: height2,
          left: dock === "right" ? vw - width2 - 16 : 16,
          top: 16
        };
      }
      const width = Math.min(compact ? vw - 16 : 760, vw - 16);
      const height = Math.min(compact ? Math.round(vh * 0.72) : 760, vh - 32);
      return { width, height, left: Math.max(8, vw - width - 24), top: 16 };
    }
    function sanitizeGeometry(raw, dock) {
      const base = defaultGeometry(dock);
      if (!raw || typeof raw !== "object") return base;
      const num = (key, fallback) => {
        const v = Number(raw[key]);
        return Number.isFinite(v) ? v : fallback;
      };
      return {
        width: num("width", base.width),
        height: num("height", base.height),
        left: num("left", base.left),
        top: num("top", base.top)
      };
    }
    function clampGeometry() {
      const g = state.geometry || defaultGeometry(state.dock);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const minW = Math.min(320, vw - 16);
      const minH = Math.min(280, vh - 16);
      g.width = clamp(g.width, minW, vw - 16);
      g.height = clamp(g.height, minH, vh - 16);
      g.left = clamp(g.left, 8, Math.max(8, vw - g.width - 8));
      g.top = clamp(g.top, 8, Math.max(8, vh - g.height - 8));
      state.geometry = g;
    }
    function applyGeometry() {
      clampGeometry();
      const g = state.geometry;
      panel.style.left = `${Math.round(g.left)}px`;
      panel.style.top = `${Math.round(g.top)}px`;
      panel.style.width = `${Math.round(g.width)}px`;
      panel.style.height = `${Math.round(g.height)}px`;
    }
    function saveView() {
      storage.saveView({ dock: state.dock, geometry: state.geometry, minimized: state.minimized });
    }
    function updateDockButton() {
      dockBtn.textContent = state.dock === "right" ? "停靠左" : state.dock === "left" ? "浮动" : "停靠右";
      dockBtn.title = state.dock === "right" ? "改为左侧停靠" : state.dock === "left" ? "改为自由浮动" : "改为右侧停靠";
    }
    function setDock(dock, persist = true) {
      state.dock = ["right", "left", "free"].includes(dock) ? dock : "free";
      state.geometry = defaultGeometry(state.dock);
      updateDockButton();
      applyGeometry();
      if (persist) saveView();
    }
    function setMinimized(value, persist = true) {
      state.minimized = Boolean(value);
      panel.classList.toggle("is-minimized", state.minimized);
      minimizeBtn.textContent = state.minimized ? "还原" : "最小化";
      minimizeBtn.title = state.minimized ? "还原面板（保留统计结果）" : "最小化面板（保留统计结果）";
      if (persist) saveView();
    }
    function openPanel() {
      overlay.hidden = false;
      state.panelOpen = true;
      applyGeometry();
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
    async function onCopyList() {
      if (!state.report) return;
      const list = state.report.slotList || { total: 0, entries: [] };
      const text = renderSlotList(list);
      if (!text) {
        showToast("没有可复制的安价", { error: true });
        return;
      }
      const ok = await copyText(text);
      showToast(ok ? `已复制安价列表（${list.total} 项）` : "复制失败，请手动选择列表文本复制", { error: !ok });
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
        h("span", { class: "aas-chip" }, `结果来源：${resultAuthorLabel(meta.config.resultAuthors)}`),
        stats.weightingActive || stats.weightVoteCount > 0 ? h("span", { class: "aas-chip is-amber" }, `加权：${stats.weightVoteCount} 票 · 总权重 ${formatWeight(stats.weightTotal)}`) : null
      );
      const wrap = [title, chips];
      if (meta.query.recent) {
        wrap.push(h("div", { class: "aas-chips" }, h("span", { class: "aas-chip is-note" }, `近 N ${meta.query.recent.unit === "day" ? "天" : "小时"}以运行时刻为终点向前计算（北京时间）`)));
      }
      if (report.anomalies.outOfRange) {
        wrap.push(h("div", { class: "aas-warn-banner", text: report.anomalies.outOfRange.message }));
      } else if (stats.pagesScanned === 0 && report.anomalies.notes.length) {
        wrap.push(h("div", { class: "aas-warn-banner", text: report.anomalies.notes.join(" ") }));
      } else if (meta.scan.stoppedByTime) {
        const recent = meta.query.recent;
        const text = recent ? `已按近 ${recent.value} ${recent.unit === "day" ? "天" : "小时"}从最新楼层向前扫描：覆盖到范围起点后提前停止，共扫描 ${stats.pagesScanned} 页。` : `已按时间上限提前停止：只扫描了前 ${stats.pagesScanned} 页，后续页面未读取。`;
        wrap.push(h("div", { class: "aas-warn-banner", text }));
      } else if (meta.scan.pageLimitReached) {
        wrap.push(h("div", { class: "aas-warn-banner", text: `已达到最大页数上限 ${meta.config.maxPages}，更早的页面未读取；可提高“最大页数”或缩小近期范围。` }));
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
          h("span", { class: "aas-card-sub", text: `去重 ${stats.duplicatesDropped} 条 · 无效 ${stats.invalidSubmissionCount} 条${stats.weightingActive ? ` · 总权重 ${formatWeight(stats.weightTotal)}` : ""}` })
        ),
        h(
          "div",
          { class: "aas-card" },
          h("span", { class: "aas-card-label", text: "参与者" }),
          h("span", { class: "aas-card-num", text: String(stats.participantCount) }),
          h("span", { class: "aas-card-sub", text: topParticipant ? `最多：${topParticipant.name}（${topParticipant.count} 次）${stats.weightVoterCount ? ` · 加权 ${stats.weightVoterCount} 人` : ""}` : "暂无有效提交" })
        ),
        h(
          "div",
          { class: "aas-card" },
          h("span", { class: "aas-card-label", text: "安价项目" }),
          h("span", { class: "aas-card-num", text: String(stats.itemCount) }),
          h("span", { class: "aas-card-sub", text: topItem ? `最高频：${topItem.label}（${topItem.count} 次${stats.weightingActive ? `，总权重 ${formatWeight(topItem.weight)}` : ""}）` : "暂无有效项目" })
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
      const { meta, stats, anomalies, participants, items } = report;
      const avg = stats.participantCount ? (stats.validSubmissions / stats.participantCount).toFixed(1) : "0.0";
      const topItem = items[0];
      const topItemContributors = topItem ? new Set(topItem.submissions.map((s) => s.participantKey)).size : 0;
      const findings = [
        `有效安价 ${stats.validSubmissions} 条，来自 ${stats.participantCount} 位参与者，归并为 ${stats.itemCount} 个项目。`,
        participants[0] ? `人均有效安价 ${avg} 条；提交最多的是 ${participants[0].name}（${participants[0].count} 次，占 ${participants[0].shareText}）。` : "当前范围内没有识别到有效安价提交。",
        topItem ? `最受青睐的项目是「${topItem.label}」，共 ${topItem.count} 次提交，来自 ${topItemContributors} 位参与者${stats.weightingActive ? `，总权重 ${formatWeight(topItem.weight)}（${topItem.weightShareText}）` : ""}。` : "暂无可排序的安价项目。",
        ...stats.weightingActive || stats.weightVoteCount > 0 ? [
          `加权：带权重标注的安价 ${stats.weightedSubmissionCount} 条，加权票 ${stats.weightVoteCount} 条（已计入 ${stats.weightVotesApplied} 条，增加权重 +${formatWeight(stats.weightBonusTotal)}；重复去重 ${stats.weightVotesDropped} 条，未解析 ${stats.weightVotesUnresolved} 条），总权重 ${formatWeight(stats.weightTotal)}。`
        ] : [],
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
        h("dt", { text: "加权解析" }),
        h("dd", { text: !meta.config.weighting ? "已关闭（不解析权重标注与“加权”票）" : stats.weightingActive ? `已开启：标注 + 加权票，总权重 ${formatWeight(stats.weightTotal)}（加权票 +${formatWeight(stats.weightBonusTotal)}）` : "已开启，本次未发现权重标注或加权票" }),
        h("dt", { text: "主楼安价" }),
        h("dd", { text: meta.config.includeOp ? "计入第 0 楼发布的安价" : "不计入第 0 楼发布的安价" }),
        h("dt", { text: "结果来源" }),
        h("dd", { text: `${resultAuthorLabel(meta.config.resultAuthors)}${meta.config.resultAuthors === "host" && meta.config.hostUidsResolved.length ? `（UID ${meta.config.hostUidsResolved.join("、")}）` : ""}` })
      );
      return h(
        "div",
        { class: "aas-overview-grid" },
        h("section", { class: "aas-panel-card" }, h("h3", { class: "aas-panel-title" }, "统计口径"), scopeKv),
        h("section", { class: "aas-panel-card" }, h("h3", { class: "aas-panel-title" }, "关键发现"), h("ul", { class: "aas-findings" }, findings.map((f) => h("li", { text: f }))))
      );
    }
    function renderListTab(report) {
      const list = report.slotList || { total: 0, entries: [], truncated: false, roundedFractionalWeights: false };
      if (!list.entries.length) {
        return emptyState("暂无安价列表", "当前范围内没有识别到有效安价。可以调整筛选条件或匹配模式后重试。");
      }
      const text = renderSlotList(list);
      const notes = [];
      if (list.total > report.stats.validSubmissions) notes.push("已按权重展开：带权重标注的安价与已计入的“加权”票，会在各自楼层位置占用额外名额。");
      if (list.roundedFractionalWeights) notes.push("小数权重已四舍五入为整数名额（最少 1 个）。");
      if (list.truncated) notes.push(`列表过长，仅显示前 ${list.total} 项（共 ${list.totalBeforeTruncation} 项）。`);
      return h(
        "div",
        { class: "aas-list-tab" },
        h(
          "div",
          { class: "aas-list-toolbar" },
          h("p", { class: "aas-list-desc", text: `按楼层/发帖时间顺序排列，每行“序号+安价项目名”；点击上方“复制列表”即可直接使用。共 ${list.total} 项。` }),
          h(
            "div",
            { class: "aas-list-actions" },
            h("button", { type: "button", class: "aas-ghost-btn", onClick: () => {
              downloadFile(`${reportFileBase(report)}_安价列表.txt`, `${text}
`, "text/plain;charset=utf-8");
              showToast("已下载安价列表 TXT");
            } }, "下载 TXT")
          )
        ),
        notes.length ? h("ul", { class: "aas-list-notes" }, notes.map((n) => h("li", { text: n }))) : null,
        h("pre", { class: "aas-slot-list", tabindex: "0", "aria-label": "按时间顺序排列的安价列表" }, text)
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
        if (p.weightGivenCount) subParts.push(`加权 ${p.weightGivenCount} 次（+${formatWeight(p.weightGivenTotal)}）`);
        const chips = p.items.map((it) => h(
          "span",
          { class: `aas-mini-chip${it.won ? " is-won" : ""}` },
          floorLink(report, { floor: it.floor, pid: it.pid, page: it.page }, it.floor === 0 ? "#0 主楼" : `#${it.floor ?? "?"}`),
          h("span", { text: it.label, title: it.content }),
          it.weight !== void 0 && it.weight !== 1 ? h("em", { text: `权重×${formatWeight(it.weight)}` }) : null,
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
      const tableWrap = h(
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
      const voters = Array.isArray(report.weightVoters) && report.weightVoters.length ? h(
        "div",
        { class: "aas-weight-voters" },
        h("h3", { class: "aas-panel-title", text: `加权投票者（${report.weightVoters.length} 人，含只加权未提交安价者）` }),
        h("ul", { class: "aas-findings" }, report.weightVoters.map((voter) => h(
          "li",
          null,
          h(
            "span",
            null,
            h("strong", { text: voter.name }),
            voter.uid !== null && voter.name !== `UID:${voter.uid}` ? `（UID:${voter.uid}）` : "",
            voter.isSubmitter ? "（已提交安价）" : "（仅加权）",
            `：加权 ${voter.count} 次，共 +${formatWeight(voter.weightTotal)} — `,
            ...voter.votes.flatMap((v, i) => [
              i > 0 ? "；" : "",
              `项目 #${v.itemIndex}「${v.itemLabel}」`,
              " ",
              floorLink(report, { floor: v.floor, pid: v.pid, page: v.page }, v.floor === 0 ? "#0 主楼" : `#${v.floor ?? "?"}`),
              ` +${formatWeight(v.weight)}${v.selfWeight ? "（自加权）" : ""}${v.isDuplicate ? "（重复保留）" : ""}`
            ])
          )
        )))
      ) : null;
      return voters ? h("div", null, tableWrap, voters) : tableWrap;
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
      const weighted = Boolean(report.stats.weightingActive);
      const sortLabel = weighted ? "总权重" : "出现次数";
      const toolbar = h(
        "div",
        { class: "aas-toolbar" },
        h("div", { class: "aas-search" }, searchInput),
        h("p", { class: "aas-toolbar-note", text: q ? `找到 ${filtered.length} / ${report.items.length} 个项目，按${sortLabel}排序` : `共 ${report.items.length} 个项目，按${sortLabel}排序` })
      );
      const list = h("div", { class: "aas-project-list" }, pageItems.map((item) => {
        const contentText = item.content.replace(/\r\n?/g, "\n").trim();
        const showContent = contentText !== item.label;
        const subChips = item.submissions.map((s) => h(
          "span",
          { class: "aas-mini-chip" },
          floorLink(report, s, s.floor === 0 ? "#0 主楼" : `#${s.floor ?? "?"}`),
          h("span", { text: s.participantName + (s.isHost ? "（楼主）" : "") + (s.weight !== void 0 && s.weight !== 1 ? ` ×${formatWeight(s.weight)}` : "") })
        ));
        const voteChips = (item.weightVotes || []).map((v) => h(
          "span",
          { class: "aas-mini-chip" },
          floorLink(report, v, v.floor === 0 ? "#0 主楼" : `#${v.floor ?? "?"}`),
          h("span", { text: v.participantName + (v.selfWeight ? "（自加权）" : "") + (v.isDuplicate ? "（重复保留）" : "") }),
          h("em", { text: `+${formatWeight(v.weight)}` })
        ));
        const weightLine = weighted ? h(
          "div",
          { class: "aas-project-foot aas-weight-line" },
          h("span", { text: `总权重 ${formatWeight(item.weight)} = 基础 ${formatWeight(item.baseWeight)}${item.weightBonus ? ` + 加权票 +${formatWeight(item.weightBonus)}（${item.weightVotes.length} 票）` : ""}` }),
          ...voteChips.length ? [h("span", { text: "加权：" }), ...voteChips] : []
        ) : null;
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
              weighted ? badge(`权重 ${formatWeight(item.weight)}`, "warn") : null,
              item.won ? badge("中选", "won") : null
            )
          ),
          showContent ? h("div", { class: "aas-project-content", text: contentText }) : null,
          weightLine,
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
                  `（${m.count} 次${report.stats.weightingActive && m.weight !== void 0 ? `，总权重 ${formatWeight(m.weight)}` : ""}；提交者：`,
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
      if (a.duplicateWeightVotes && a.duplicateWeightVotes.length) {
        groups.push(anomalyGroup(
          `重复加权票（已去重 ${report.stats.weightVotesDropped} 条）`,
          "warn",
          a.duplicateWeightVotes.map((dup) => h(
            "li",
            null,
            floorLink(report, dup, dup.floor === 0 ? "#0 主楼" : `#${dup.floor ?? "?"}`),
            ` ${dup.participantName}：为项目「${dup.itemLabel}」加权 +${formatWeight(dup.weight)}，与 `,
            floorLink(report, { floor: dup.duplicateOfFloor, pid: dup.duplicateOfPid, page: null }, `#${dup.duplicateOfFloor ?? "?"}`),
            ` 的加权票重复（${dup.dropped ? "已去重，不重复计权" : "去重已关闭，保留并计权"}）。`
          ))
        ));
      }
      if (a.unresolvedWeightVotes && a.unresolvedWeightVotes.length) {
        groups.push(anomalyGroup(
          "未解析的加权票（未计入权重）",
          "warn",
          a.unresolvedWeightVotes.map((vote) => h(
            "li",
            null,
            floorLink(report, vote, vote.floor === 0 ? "#0 主楼" : `#${vote.floor ?? "?"}`),
            ` ${vote.participantName}：${vote.targetText ? `目标“${vote.targetText}”` : "未写明对象"} +${formatWeight(vote.weight)} — ${vote.reason}。`
          ))
        ));
      }
      if (a.selfWeightVotes && a.selfWeightVotes.length) {
        groups.push(anomalyGroup(
          "自加权提示（已计入权重）",
          "host",
          a.selfWeightVotes.map((vote) => h(
            "li",
            null,
            floorLink(report, vote, vote.floor === 0 ? "#0 主楼" : `#${vote.floor ?? "?"}`),
            ` ${vote.participantName}：给自己的项目「${vote.itemLabel}」（`,
            vote.targetFloor === null || vote.targetFloor === void 0 ? "楼层未知" : floorLink(report, { floor: vote.targetFloor, page: null }, `#${vote.targetFloor}`),
            `）加权 +${formatWeight(vote.weight)}${vote.dropped ? "（重复票已去重）" : ""}；若原帖规则禁止自加权，请人工扣除。`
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
        if (s.weight !== void 0 && s.weight !== 1) badges.push(badge(`基础权重 ×${formatWeight(s.weight)}`, "warn"));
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
        { key: "list", label: "列表", count: report.slotList ? report.slotList.total : report.stats.validSubmissions },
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
      if (state.activeTab === "list") panel2.appendChild(renderListTab(report));
      else if (state.activeTab === "overview") panel2.appendChild(renderOverview(report));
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
        h("button", { type: "button", class: "aas-export-btn is-primary", onClick: onCopyList, title: "按时间顺序复制编号列表，可直接使用" }, "复制列表"),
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
      } else if (field === "recent") {
        fieldError(timeError, error.message, [timeFromInput, timeToInput, recentValueInput]);
        recentValueInput.focus();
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
          timeTo: raw.timeTo,
          recentValue: raw.recentValue,
          recentUnit: raw.recentUnit
        });
        config = normalizeRunConfig({
          includeOp: raw.includeOp,
          hostUid: raw.hostUid,
          resultAuthors: raw.resultAuthors,
          dedupe: raw.dedupe,
          weighting: raw.weighting,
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
        state.activeTab = "list";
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
        setStatus(`统计完成：有效安价 ${report.stats.validSubmissions} 条，参与者 ${report.stats.participantCount} 人，项目 ${report.stats.itemCount} 个，结果记录 ${report.stats.resultEventCount} 条${report.stats.weightVoteCount || report.stats.weightedSubmissionCount ? `，加权票 ${report.stats.weightVoteCount} 条（总权重 ${formatWeight(report.stats.weightTotal)}）` : ""}。`, "success");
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
    dockBtn.addEventListener("click", () => {
      setDock(state.dock === "free" ? "right" : state.dock === "right" ? "left" : "free");
      showToast(state.dock === "free" ? "已切换为自由浮动窗口" : `已停靠到${state.dock === "right" ? "右" : "左"}侧`);
    });
    minimizeBtn.addEventListener("click", () => setMinimized(!state.minimized));
    resizeHandle.addEventListener("dblclick", () => setDock(state.dock, true));
    header.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button")) return;
      if (state.minimized) return;
      state.drag = { x: e.clientX, y: e.clientY, left: state.geometry.left, top: state.geometry.top };
      try {
        header.setPointerCapture(e.pointerId);
      } catch {
      }
      e.preventDefault();
    });
    header.addEventListener("pointermove", (e) => {
      if (!state.drag) return;
      state.geometry.left = state.drag.left + (e.clientX - state.drag.x);
      state.geometry.top = state.drag.top + (e.clientY - state.drag.y);
      if (state.dock !== "free") {
        state.dock = "free";
        updateDockButton();
      }
      applyGeometry();
    });
    const endDrag = () => {
      if (!state.drag) return;
      state.drag = null;
      saveView();
    };
    header.addEventListener("pointerup", endDrag);
    header.addEventListener("pointercancel", endDrag);
    resizeHandle.addEventListener("pointerdown", (e) => {
      if (state.minimized) return;
      state.resize = { x: e.clientX, y: e.clientY, width: state.geometry.width, height: state.geometry.height };
      try {
        resizeHandle.setPointerCapture(e.pointerId);
      } catch {
      }
      e.preventDefault();
    });
    resizeHandle.addEventListener("pointermove", (e) => {
      if (!state.resize) return;
      state.geometry.width = state.resize.width + (e.clientX - state.resize.x);
      state.geometry.height = state.resize.height + (e.clientY - state.resize.y);
      if (state.dock !== "free") {
        state.dock = "free";
        updateDockButton();
      }
      applyGeometry();
    });
    const endResize = () => {
      if (!state.resize) return;
      state.resize = null;
      saveView();
    };
    resizeHandle.addEventListener("pointerup", endResize);
    resizeHandle.addEventListener("pointercancel", endResize);
    window.addEventListener("resize", () => {
      if (state.dock === "right" || state.dock === "left") state.geometry = defaultGeometry(state.dock);
      applyGeometry();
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
      weightingCheckbox.checked = FORM_DEFAULTS.weighting;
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
    for (const input of [threadInput, floorFromInput, floorToInput, timeFromInput, timeToInput, recentValueInput, recentUnitSelect, hostUidInput, customPatternInput, maxPagesInput, requestDelayInput, resultAuthorsSelect, includeOpCheckbox, dedupeCheckbox, weightingCheckbox]) {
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
        header,
        dockBtn,
        minimizeBtn,
        resizeHandle,
        recentValueInput,
        recentUnitSelect,
        hostUidInput,
        resultAuthorsSelect,
        matchModeSelect,
        customPatternInput,
        maxPagesInput,
        requestDelayInput,
        includeOpCheckbox,
        dedupeCheckbox,
        weightingCheckbox,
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
