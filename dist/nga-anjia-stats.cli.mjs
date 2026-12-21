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
    VERSION = "1.2.4";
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
      weighting: true,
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

// src/core/variants-data.js
var T2S_KEYS, T2S_VALUES;
var init_variants_data = __esm({
  "src/core/variants-data.js"() {
    T2S_KEYS = "㑯㑳㑶㓨㘚㜄㜏㠏㥮㩜㩳㩵䁻䃮䊷䋙䋚䋹䋻䍦䎱䙡䜀䝼䥇䥑䥱䦛䦟䯀䰾䱷䱽䲁䲘䴉丟並乾亂亙亞佇佈佔併來侖侶侷俁係俔俠俥俬倀倆倈倉個們倖倫倲偉偑側偵偽傌傑傖傘備傢傭傯傳傴債傷傾僂僅僉僑僕僞僥僨僱價儀儁儂億儈儉儎儐儔儕儘償優儲儷儸儺儻儼兇兌兒兗內兩冊冑冪凈凍凜凱別刪剄則剋剎剗剛剝剮剴創剷劃劄劇劉劊劌劍劏劑劚勁動務勛勝勞勢勩勱勳勵勸勻匭匯匱區協卹卻卽厙厠厤厭厲厴參叄叢吒吳吶呂咼員唄唸問啓啞啟啢喎喚喪喫喬單喲嗆嗇嗊嗎嗚嗩嗶嘆嘍嘓嘔嘖嘗嘜嘩嘮嘯嘰嘵嘸嘽噁噓噚噝噠噥噦噯噲噴噸噹嚀嚇嚌嚐嚕嚙嚥嚦嚨嚮嚲嚳嚴嚶囀囁囂囅囈囉囌囑囪圇國圍園圓圖團垻埡埰執堅堊堖堝堯報場塊塋塏塒塗塚塢塤塵塹墊墜墮墰墳墶墻墾壇壋壎壓壘壙壚壜壞壟壠壢壩壪壯壺壼壽夠夢夥夾奐奧奩奪奬奮奼妝姍姦娛婁婦婭媧媯媰媼媽嫋嫗嫵嫺嫻嫿嬀嬃嬈嬋嬌嬙嬡嬤嬪嬰嬸孃孋孌孫學孿宮寀寢實寧審寫寬寵寶將專尋對導尷屆屍屓屜屢層屨屬岡峯峴島峽崍崑崗崙崢崬嵐嵗嵾嶁嶄嶇嶔嶗嶠嶢嶧嶨嶮嶸嶺嶼嶽巋巒巔巖巰巹帥師帳帶幀幃幓幗幘幟幣幫幬幷幹幾庫廁廂廄廈廎廕廚廝廟廠廡廢廣廩廬廳弒弔弳張強彆彈彌彎彔彙彠彥彫彲彿後徑從徠復徵徹恆恥悅悞悵悶悽惡惱惲惻愛愜愨愴愷愾慄態慍慘慚慟慣慤慪慫慮慳慶慺慼慾憂憊憐憑憒憖憚憤憫憮憲憶懇應懌懍懞懟懣懤懨懲懶懷懸懺懼懾戀戇戔戧戩戰戱戲戶扞拋拚挩挱挾捨捫捱捲掃掄掆掗掙掛採揀揚換揮揯損搖搗搧搵搶摑摜摟摯摳摶摺摻撈撏撐撓撝撟撣撥撫撲撳撻撾撿擁擄擇擊擋擓擔據擠擡擣擬擯擰擱擲擴擷擺擻擼擽擾攄攆攏攔攖攙攛攜攝攢攣攤攪攬敎敓敗敘敵數斂斃斆斕斬斷於旂旣昇時晉晝暈暉暘暢暫曄曆曇曉曏曖曠曨曬書會朧朮東枴柵柺査桿梔梘條梟梲棄棊棖棗棟棡棧棲棶椏椲楊楓楨業極榘榦榪榮榲榿構槍槓槤槧槨槮槳槶槼樁樂樅樑樓標樞樢樣樧樫樳樸樹樺樿橈橋機橢橫檁檉檔檜檟檢檣檮檯檳檸檻櫃櫓櫚櫛櫝櫞櫟櫥櫧櫨櫪櫫櫬櫱櫳櫸櫻欄欅權欏欒欖欞欽歎歐歟歡歲歷歸歿殘殞殤殨殫殭殮殯殰殲殺殻殼毀毆毿氂氈氌氣氫氬氳氾汎汙決沒沖況泝洩洶浹涇涗涼淒淚淥淨淩淪淵淶淺渙減渢渦測渾湊湞湧湯溈準溝溫溮溳溼滄滅滌滎滙滬滯滲滷滸滻滾滿漁漊漚漢漣漬漲漵漸漿潁潑潔潙潚潛潤潯潰潷潿澀澆澇澐澗澠澤澦澩澮澱澾濁濃濄濕濘濚濛濜濟濤濧濫濰濱濺濼濾瀂瀅瀆瀇瀉瀋瀏瀕瀘瀝瀟瀠瀦瀧瀨瀰瀲瀾灃灄灑灕灘灝灡灣灤灧灩災為烏烴無煉煒煙煢煥煩煬煱熅熒熗熱熲熾燁燈燉燒燙燜營燦燬燭燴燶燻燼燾爍爐爛爭爲爺爾牀牆牘牴牽犖犛犢犧狀狹狽猙猶猻獁獃獄獅獎獨獪獫獮獰獱獲獵獷獸獺獻獼玀現琱琺琿瑋瑒瑣瑤瑩瑪瑲璉璡璣璦璫璯環璵璸璽璿瓊瓏瓔瓚甌甕產産畝畢畫異畵當疇疊痙痠痾瘂瘋瘍瘓瘞瘡瘧瘮瘲瘺瘻療癆癇癉癒癘癟癡癢癤癥癧癩癬癭癮癰癱癲發皁皚皰皸皺盃盜盞盡監盤盧盪眞眥眾睏睜睞瞘瞜瞞瞶瞼矇矓矚矯硃硜硤硨硯碕碩碭碸確碼碽磑磚磠磣磧磯磽磾礄礎礙礦礪礫礬礱祕祿禍禎禕禡禦禪禮禰禱禿秈稅稈稏稜稟種稱穀穇穌積穎穠穡穢穩穫穭窩窪窮窯窵窶窺竄竅竇竈竊竪競筆筍筧筴箇箋箏箚節範築篋篔篠篤篩篳簀簍簑簞簡簣簫簹簽簾籃籌籔籙籛籜籟籠籤籩籪籬籮籲粵糉糝糞糧糰糲糴糶糹糾紀紂約紅紆紇紈紉紋納紐紓純紕紖紗紘紙級紛紜紝紡紬紮細紱紲紳紵紹紺紼紿絀終絃組絅絆絎結絕絛絝絞絡絢給絨絰統絲絳絶絹綁綃綆綈綉綌綏綐綑經綜綞綠綢綣綫綬維綯綰綱網綳綴綵綸綹綺綻綽綾綿緄緇緊緋緑緒緓緔緗緘緙線緝緞締緡緣緦編緩緬緯緱緲練緶緹緻緼縈縉縊縋縐縑縕縗縛縝縞縟縣縧縫縭縮縱縲縳縴縵縶縷縹總績繃繅繆繒織繕繚繞繡繢繩繪繫繭繮繯繰繳繸繹繼繽繾繿纇纈纊續纍纏纓纔纖纘纜缽罃罈罌罎罰罵罷羅羆羈羋羣羥羨義羶習翫翬翹翽耬耮聖聞聯聰聲聳聵聶職聹聽聾肅脅脈脛脣脩脫脹腎腖腡腦腫腳腸膃膕膚膞膠膩膽膾膿臉臍臏臘臚臟臠臢臥臨臺與興舉舊舖舘艙艤艦艫艱艷芻苧茲荊莊莖莢莧華菴菸萇萊萬萴萵葉葒葤葦葯葷蒐蒓蒔蒕蒞蒼蓀蓆蓋蓮蓯蓴蓽蔔蔘蔞蔣蔥蔦蔭蕁蕆蕎蕒蕓蕕蕘蕢蕩蕪蕭蕷薀薈薊薌薑薔薘薟薦薩薴薵薹薺藍藎藝藥藪藭藴藶藹藺蘀蘄蘆蘇蘊蘋蘚蘞蘢蘭蘺蘿虆處虛虜號虧虯蛺蛻蜆蝕蝟蝦蝨蝸螄螞螢螮螻螿蟄蟈蟎蟣蟬蟯蟲蟶蟻蠁蠅蠆蠍蠐蠑蠔蠟蠣蠨蠱蠶蠻衆衊術衕衚衛衝袞袷裊裏補裝裡製複褌褘褲褳褸褻襇襉襏襖襝襠襤襪襬襯襲襴覈見覎規覓視覘覡覥覦親覬覯覲覷覺覽覿觀觴觶觸訁訂訃計訊訌討訐訒訓訕訖託記訛訝訟訢訣訥訩訪設許訴訶診註証詁詆詎詐詒詔評詖詗詘詛詞詠詡詢詣試詩詫詬詭詮詰話該詳詵詼詿誄誅誆誇誌認誑誒誕誘誚語誠誡誣誤誥誦誨說説誰課誶誹誼誾調諂諄談諉請諍諏諑諒論諗諛諜諝諞諡諢諤諦諧諫諭諮諱諳諶諷諸諺諼諾謀謁謂謄謅謊謎謐謔謖謗謙謚講謝謠謡謨謫謬謭謳謹謾譁證譎譏譖識譙譚譜譟譫譭譯議譴護譸譽譾讀讅變讋讌讎讒讓讕讖讚讜讞谿豈豎豐豔豬豶貍貓貙貝貞貟負財貢貧貨販貪貫責貯貰貲貳貴貶買貸貺費貼貽貿賀賁賂賃賄賅資賈賊賑賒賓賕賙賚賜賞賠賡賢賣賤賦賧質賫賬賭賰賴賵賺賻購賽賾贄贅贇贈贊贋贍贏贐贓贔贖贗贛贜赬趕趙趨趲跡踐踰踴蹌蹕蹟蹠蹣蹤蹺躂躉躊躋躍躎躑躒躓躕躚躡躥躦躪軀車軋軌軍軑軒軔軛軟軤軫軲軸軹軺軻軼軾較輅輇輈載輊輒輓輔輕輛輜輝輞輟輥輦輩輪輬輯輳輸輻輼輾輿轀轂轄轅轆轉轍轎轔轟轡轢轤辦辭辮辯農迴逕這連週進遊運過達違遙遜遞遠遡適遲遶遷選遺遼邁還邇邊邏邐郟郵鄆鄉鄒鄔鄖鄧鄭鄰鄲鄴鄶鄺酇酈醃醖醜醞醟醣醫醬醱釀釁釃釅釋釐釒釓釔釕釗釘釙針釣釤釦釧釩釵釷釹釺釾鈀鈁鈃鈄鈅鈈鈉鈍鈎鈐鈑鈒鈔鈕鈞鈡鈣鈥鈦鈧鈮鈰鈳鈴鈷鈸鈹鈺鈽鈾鈿鉀鉅鉆鉈鉉鉋鉍鉑鉕鉗鉚鉛鉞鉢鉤鉦鉬鉭鉳鉶鉸鉺鉻鉿銀銃銅銍銑銓銖銘銚銛銜銠銣銥銦銨銩銪銫銬銱銳銷銹銻銼鋁鋃鋅鋇鋌鋏鋒鋙鋝鋟鋣鋤鋥鋦鋨鋩鋪鋭鋮鋯鋰鋱鋶鋸鋼錁錄錆錇錈錏錐錒錕錘錙錚錛錟錠錡錢錦錨錩錫錮錯録錳錶錸錼鍀鍁鍃鍅鍆鍇鍈鍊鍋鍍鍔鍘鍚鍛鍠鍤鍥鍩鍬鍰鍵鍶鍺鍼鍾鎂鎄鎇鎊鎌鎔鎖鎘鎚鎛鎡鎢鎣鎦鎧鎩鎪鎬鎭鎮鎰鎲鎳鎵鎶鎸鎿鏃鏇鏈鏌鏍鏐鏑鏗鏘鏜鏝鏞鏟鏡鏢鏤鏨鏰鏵鏷鏹鏺鏽鐃鐋鐐鐒鐓鐔鐘鐙鐝鐠鐥鐦鐧鐨鐫鐮鐯鐲鐳鐵鐶鐸鐺鐿鑄鑊鑌鑑鑒鑔鑕鑞鑠鑣鑥鑭鑰鑱鑲鑷鑹鑼鑽鑾鑿钁钂長門閂閃閆閈閉開閌閎閏閑閒間閔閘閡閣閤閥閨閩閫閬閭閱閲閶閹閻閼閽閾閿闃闆闇闈闊闋闌闍闐闒闓闔闕闖關闞闠闡闢闤闥陘陝陞陣陰陳陸陽隉隊階隕際隨險隯隱隴隸隻雋雖雙雛雜雞離難雲電霑霢霧霽靂靄靆靈靉靚靜靝靦靨鞏鞝鞦鞽韁韃韆韉韋韌韍韓韙韜韝韞韻響頁頂頃項順頇須頊頌頎頏預頑頒頓頗領頜頡頤頦頭頮頰頲頴頷頸頹頻頽顆題額顎顏顒顓顔願顙顛類顢顥顧顫顬顯顰顱顳顴風颭颮颯颱颳颶颸颺颻颼飀飄飆飈飛飠飢飣飥飩飪飫飭飯飱飲飴飼飽飾飿餃餄餅餈餉養餌餎餏餑餒餓餕餖餘餚餛餜餞餡館餬餱餳餵餶餷餺餼餾餿饁饃饅饈饉饊饋饌饑饒饗饜饞饢馬馭馮馱馳馴馹駁駐駑駒駔駕駘駙駛駝駟駡駢駭駰駱駸駿騁騂騅騌騍騎騏騖騙騤騧騫騭騮騰騶騷騸騾驀驁驂驃驄驅驊驌驍驏驕驗驚驛驟驢驤驥驦驪驫骯髏髒體髕髖髮鬆鬍鬚鬢鬥鬧鬨鬩鬮鬱鬹魎魘魚魛魢魨魯魴魷魺鮁鮃鮊鮋鮍鮎鮐鮑鮒鮓鮚鮜鮝鮞鮣鮦鮪鮫鮭鮮鮳鮶鮺鯀鯁鯇鯉鯊鯒鯔鯕鯖鯗鯛鯝鯡鯢鯤鯧鯨鯪鯫鯰鯴鯷鯽鯿鰁鰂鰃鰆鰈鰉鰌鰍鰏鰐鰒鰓鰛鰜鰟鰠鰣鰥鰧鰨鰩鰭鰮鰱鰲鰳鰵鰷鰹鰺鰻鰼鰾鱂鱅鱈鱉鱒鱔鱖鱗鱘鱝鱟鱠鱣鱤鱧鱨鱭鱯鱷鱸鱺鳥鳧鳩鳬鳲鳳鳴鳶鳾鴆鴇鴉鴒鴕鴛鴝鴞鴟鴣鴦鴨鴯鴰鴴鴷鴻鴿鵁鵂鵃鵐鵑鵒鵓鵜鵝鵠鵡鵪鵬鵮鵯鵰鵲鵷鵾鶄鶇鶉鶊鶓鶖鶘鶚鶡鶥鶩鶪鶬鶯鶲鶴鶹鶺鶻鶼鶿鷀鷁鷂鷄鷉鷊鷓鷖鷗鷙鷚鷥鷦鷫鷯鷲鷳鷴鷸鷹鷺鷽鸂鸇鸊鸌鸏鸕鸘鸚鸛鸝鸞鹵鹹鹺鹼鹽麗麥麩麪麫麯麴麵麼麽黃黌點黨黲黴黶黷黽黿鼂鼉鼕鼴齊齋齎齏齒齔齕齗齙齜齟齠齡齣齦齧齪齬齲齶齷龍龎龐龑龔龕龜鿁鿓";
    T2S_VALUES = "㑔㑇㐹刾㘎㚯㛣㟆㤘㨫㧐擜䀥鿎䌶䌺䌻䌿䌾䍠䎬䙌䜧䞍䦂鿏䥾䦶䦷䯅鲃䲣䲝鳚鳤鹮丢并干乱亘亚伫布占并来仑侣局俣系伣侠伡私伥俩俫仓个们幸伦㑈伟㐽侧侦伪㐷杰伧伞备家佣偬传伛债伤倾偻仅佥侨仆伪侥偾雇价仪俊侬亿侩俭傤傧俦侪尽偿优储俪㑩傩傥俨凶兑儿兖内两册胄幂净冻凛凯别删刭则克刹刬刚剥剐剀创铲划札剧刘刽刿剑㓥剂㔉劲动务勋胜劳势勚劢勋励劝匀匦汇匮区协恤却即厍厕历厌厉厣参叁丛咤吴呐吕呙员呗念问启哑启唡㖞唤丧吃乔单哟呛啬唝吗呜唢哔叹喽啯呕啧尝唛哗唠啸叽哓呒啴恶嘘㖊咝哒哝哕嗳哙喷吨当咛吓哜尝噜啮咽呖咙向亸喾严嘤啭嗫嚣冁呓啰苏嘱囱囵国围园圆图团坝垭采执坚垩垴埚尧报场块茔垲埘涂冢坞埙尘堑垫坠堕坛坟垯墙垦坛垱埙压垒圹垆坛坏垄垅坜坝塆壮壶壸寿够梦伙夹奂奥奁夺奖奋姹妆姗奸娱娄妇娅娲妫㛀媪妈袅妪妩娴娴婳妫媭娆婵娇嫱嫒嬷嫔婴婶娘㛤娈孙学孪宫采寝实宁审写宽宠宝将专寻对导尴届尸屃屉屡层屦属冈峰岘岛峡崃昆岗仑峥岽岚岁㟥嵝崭岖嵚崂峤峣峄峃崄嵘岭屿岳岿峦巅岩巯卺帅师帐带帧帏㡎帼帻帜币帮帱并干几库厕厢厩厦庼荫厨厮庙厂庑废广廪庐厅弑吊弪张强别弹弥弯录汇彟彦雕彨佛后径从徕复征彻恒耻悦悮怅闷凄恶恼恽恻爱惬悫怆恺忾栗态愠惨惭恸惯悫怄怂虑悭庆㥪戚欲忧惫怜凭愦慭惮愤悯怃宪忆恳应怿懔蒙怼懑㤽恹惩懒怀悬忏惧慑恋戆戋戗戬战戯戏户捍抛拼捝挲挟舍扪挨卷扫抡㧏挜挣挂采拣扬换挥搄损摇捣扇揾抢掴掼搂挚抠抟折掺捞挦撑挠㧑挢掸拨抚扑揿挞挝捡拥掳择击挡㧟担据挤抬捣拟摈拧搁掷扩撷摆擞撸㧰扰摅撵拢拦撄搀撺携摄攒挛摊搅揽教敚败叙敌数敛毙敩斓斩断于旗既升时晋昼晕晖旸畅暂晔历昙晓向暧旷昽晒书会胧术东拐栅拐查杆栀枧条枭棁弃棋枨枣栋㭎栈栖梾桠㭏杨枫桢业极矩干杩荣榅桤构枪杠梿椠椁椮桨椢椝桩乐枞梁楼标枢㭤样榝㭴桪朴树桦椫桡桥机椭横檩柽档桧槚检樯梼台槟柠槛柜橹榈栉椟橼栎橱槠栌枥橥榇蘖栊榉樱栏榉权椤栾榄棂钦叹欧欤欢岁历归殁残殒殇㱮殚僵殓殡㱩歼杀壳壳毁殴毵牦毡氇气氢氩氲泛泛污决没冲况溯泄汹浃泾涚凉凄泪渌净凌沦渊涞浅涣减沨涡测浑凑浈涌汤沩准沟温浉涢湿沧灭涤荥汇沪滞渗卤浒浐滚满渔溇沤汉涟渍涨溆渐浆颍泼洁沩㴋潜润浔溃滗涠涩浇涝沄涧渑泽滪泶浍淀㳠浊浓㳡湿泞溁蒙浕济涛㳔滥潍滨溅泺滤澛滢渎㲿泻沈浏濒泸沥潇潆潴泷濑弥潋澜沣滠洒漓滩灏㳕湾滦滟滟灾为乌烃无炼炜烟茕焕烦炀㶽煴荧炝热颎炽烨灯炖烧烫焖营灿毁烛烩㶶熏烬焘烁炉烂争为爷尔床墙牍抵牵荦牦犊牺状狭狈狰犹狲犸呆狱狮奖独狯猃狝狞㺍获猎犷兽獭献猕猡现雕珐珲玮玚琐瑶莹玛玱琏琎玑瑷珰㻅环玙瑸玺璇琼珑璎瓒瓯瓮产产亩毕画异画当畴叠痉酸疴痖疯疡痪瘗疮疟瘆疭瘘瘘疗痨痫瘅愈疠瘪痴痒疖症疬癞癣瘿瘾痈瘫癫发皂皑疱皲皱杯盗盏尽监盘卢荡真眦众困睁睐眍䁖瞒瞆睑蒙眬瞩矫朱硁硖砗砚埼硕砀砜确码䂵硙砖硵碜碛矶硗䃅硚础碍矿砺砾矾砻秘禄祸祯祎祃御禅礼祢祷秃籼税秆䅉棱禀种称谷䅟稣积颖秾穑秽稳获穞窝洼穷窑窎窭窥窜窍窦灶窃竖竞笔笋笕䇲个笺筝札节范筑箧筼筿笃筛筚箦篓蓑箪简篑箫筜签帘篮筹䉤箓篯箨籁笼签笾簖篱箩吁粤粽糁粪粮团粝籴粜纟纠纪纣约红纡纥纨纫纹纳纽纾纯纰纼纱纮纸级纷纭纴纺䌷扎细绂绁绅纻绍绀绋绐绌终弦组䌹绊绗结绝绦绔绞络绚给绒绖统丝绛绝绢绑绡绠绨绣绤绥䌼捆经综缍绿绸绻线绶维绹绾纲网绷缀彩纶绺绮绽绰绫绵绲缁紧绯绿绪绬绱缃缄缂线缉缎缔缗缘缌编缓缅纬缑缈练缏缇致缊萦缙缢缒绉缣缊缞缚缜缟缛县绦缝缡缩纵缧䌸纤缦絷缕缥总绩绷缫缪缯织缮缭绕绣缋绳绘系茧缰缳缲缴䍁绎继缤缱䍀颣缬纩续累缠缨才纤缵缆钵䓨坛罂坛罚骂罢罗罴羁芈群羟羡义膻习玩翚翘翙耧耢圣闻联聪声耸聩聂职聍听聋肃胁脉胫唇修脱胀肾胨脶脑肿脚肠腽腘肤䏝胶腻胆脍脓脸脐膑腊胪脏脔臜卧临台与兴举旧铺馆舱舣舰舻艰艳刍苎兹荆庄茎荚苋华庵烟苌莱万荝莴叶荭荮苇药荤搜莼莳蒀莅苍荪席盖莲苁莼荜卜参蒌蒋葱茑荫荨蒇荞荬芸莸荛蒉荡芜萧蓣蕰荟蓟芗姜蔷荙莶荐萨苧䓓苔荠蓝荩艺药薮䓖蕴苈蔼蔺萚蕲芦苏蕴苹藓蔹茏兰蓠萝蔂处虚虏号亏虬蛱蜕蚬蚀猬虾虱蜗蛳蚂萤䗖蝼螀蛰蝈螨虮蝉蛲虫蛏蚁蚃蝇虿蝎蛴蝾蚝蜡蛎蟏蛊蚕蛮众蔑术同胡卫冲衮夹袅里补装里制复裈袆裤裢褛亵裥裥袯袄裣裆褴袜摆衬袭襕核见觃规觅视觇觋觍觎亲觊觏觐觑觉览觌观觞觯触讠订讣计讯讧讨讦讱训讪讫托记讹讶讼䜣诀讷讻访设许诉诃诊注证诂诋讵诈诒诏评诐诇诎诅词咏诩询诣试诗诧诟诡诠诘话该详诜诙诖诔诛诓夸志认诳诶诞诱诮语诚诫诬误诰诵诲说说谁课谇诽谊訚调谄谆谈诿请诤诹诼谅论谂谀谍谞谝谥诨谔谛谐谏谕咨讳谙谌讽诸谚谖诺谋谒谓誊诌谎谜谧谑谡谤谦谥讲谢谣谣谟谪谬谫讴谨谩哗证谲讥谮识谯谭谱噪谵毁译议谴护诪誉谫读谉变詟䜩雠谗让谰谶赞谠谳溪岂竖丰艳猪豮狸猫䝙贝贞贠负财贡贫货贩贪贯责贮贳赀贰贵贬买贷贶费贴贻贸贺贲赂赁贿赅资贾贼赈赊宾赇赒赉赐赏赔赓贤卖贱赋赕质赍账赌䞐赖赗赚赙购赛赜贽赘赟赠赞赝赡赢赆赃赑赎赝赣赃赪赶赵趋趱迹践逾踊跄跸迹跖蹒踪跷跶趸踌跻跃䟢踯跞踬蹰跹蹑蹿躜躏躯车轧轨军轪轩轫轭软轷轸轱轴轵轺轲轶轼较辂辁辀载轾辄挽辅轻辆辎辉辋辍辊辇辈轮辌辑辏输辐辒辗舆辒毂辖辕辘转辙轿辚轰辔轹轳办辞辫辩农回径这连周进游运过达违遥逊递远溯适迟绕迁选遗辽迈还迩边逻逦郏邮郓乡邹邬郧邓郑邻郸邺郐邝酂郦腌酝丑酝蒏糖医酱酦酿衅酾酽释厘钅钆钇钌钊钉钋针钓钐扣钏钒钗钍钕钎䥺钯钫钘钭钥钚钠钝钩钤钣钑钞钮钧钟钙钬钛钪铌铈钶铃钴钹铍钰钸铀钿钾巨钻铊铉铇铋铂钷钳铆铅钺钵钩钲钼钽锫铏铰铒铬铪银铳铜铚铣铨铢铭铫铦衔铑铷铱铟铵铥铕铯铐铞锐销锈锑锉铝锒锌钡铤铗锋铻锊锓铘锄锃锔锇铓铺锐铖锆锂铽锍锯钢锞录锖锫锩铔锥锕锟锤锱铮锛锬锭锜钱锦锚锠锡锢错录锰表铼镎锝锨锪钫钔锴锳炼锅镀锷铡钖锻锽锸锲锘锹锾键锶锗针钟镁锿镅镑镰镕锁镉锤镈镃钨蓥镏铠铩锼镐镇镇镒镋镍镓鿔镌镎镞旋链镆镙镠镝铿锵镗镘镛铲镜镖镂錾镚铧镤镪䥽锈铙铴镣铹镦镡钟镫镢镨䦅锎锏镄镌镰䦃镯镭铁镮铎铛镱铸镬镔鉴鉴镲锧镴铄镳镥镧钥镵镶镊镩锣钻銮凿镢镋长门闩闪闫闬闭开闶闳闰闲闲间闵闸阂阁合阀闺闽阃阆闾阅阅阊阉阎阏阍阈阌阒板暗闱阔阕阑阇阗阘闿阖阙闯关阚阓阐辟阛闼陉陕升阵阴陈陆阳陧队阶陨际随险陦隐陇隶只隽虽双雏杂鸡离难云电沾霡雾霁雳霭叇灵叆靓静靔腼靥巩绱秋鞒缰鞑千鞯韦韧韨韩韪韬鞲韫韵响页顶顷项顺顸须顼颂颀颃预顽颁顿颇领颌颉颐颏头颒颊颋颕颔颈颓频颓颗题额颚颜颙颛颜愿颡颠类颟颢顾颤颥显颦颅颞颧风飐飑飒台刮飓飔飏飖飕飗飘飙飚飞饣饥饤饦饨饪饫饬饭飧饮饴饲饱饰饳饺饸饼糍饷养饵饹饻饽馁饿馂饾余肴馄馃饯馅馆糊糇饧喂馉馇馎饩馏馊馌馍馒馐馑馓馈馔饥饶飨餍馋馕马驭冯驮驰驯驲驳驻驽驹驵驾骀驸驶驼驷骂骈骇骃骆骎骏骋骍骓骔骒骑骐骛骗骙䯄骞骘骝腾驺骚骟骡蓦骜骖骠骢驱骅骕骁骣骄验惊驿骤驴骧骥骦骊骉肮髅脏体髌髋发松胡须鬓斗闹哄阋阄郁鬶魉魇鱼鱽鱾鲀鲁鲂鱿鲄鲅鲆鲌鲉鲏鲇鲐鲍鲋鲊鲒鲘鲞鲕䲟鲖鲔鲛鲑鲜鲓鲪鲝鲧鲠鲩鲤鲨鲬鲻鲯鲭鲞鲷鲴鲱鲵鲲鲳鲸鲮鲰鲶鲺鳀鲫鳊鳈鲗鳂䲠鲽鳇䲡鳅鲾鳄鳆鳃鳁鳒鳑鳋鲥鳏䲢鳎鳐鳍鳁鲢鳌鳓鳘鲦鲣鲹鳗鳛鳔鳉鳙鳕鳖鳟鳝鳜鳞鲟鲼鲎鲙鳣鳡鳢鲿鲚鳠鳄鲈鲡鸟凫鸠凫鸤凤鸣鸢䴓鸩鸨鸦鸰鸵鸳鸲鸮鸱鸪鸯鸭鸸鸹鸻䴕鸿鸽䴔鸺鸼鹀鹃鹆鹁鹈鹅鹄鹉鹌鹏鹐鹎雕鹊鹓鹍䴖鸫鹑鹒鹋鹙鹕鹗鹖鹛鹜䴗鸧莺鹟鹤鹠鹡鹘鹣鹚鹚鹢鹞鸡䴘鹝鹧鹥鸥鸷鹨鸶鹪鹔鹩鹫鹇鹇鹬鹰鹭鸴㶉鹯䴙鹱鹲鸬鹴鹦鹳鹂鸾卤咸鹾碱盐丽麦麸面面曲曲面么么黄黉点党黪霉黡黩黾鼋鼌鼍冬鼹齐斋赍齑齿龀龁龂龅龇龃龆龄出龈啮龊龉龋腭龌龙厐庞䶮龚龛龟䜤鿒";
  }
});

// src/core/variants.js
function mapCodeUnit(code2) {
  if (code2 >= 65281 && code2 <= 65374) return code2 - 65248;
  if (code2 === 12288) return 32;
  const mapped = T2S.get(code2);
  if (mapped !== void 0) return mapped;
  if (COLON_LOOKALIKES.has(code2)) return 58;
  if (code2 === 12316) return 126;
  if (code2 === 8213) return 45;
  if (code2 >= 63744 && code2 <= 64255) {
    try {
      const compat = String.fromCharCode(code2).normalize("NFKC");
      if (compat.length === 1 && compat.charCodeAt(0) !== code2) return mapCodeUnit(compat.charCodeAt(0));
    } catch {
    }
  }
  return code2;
}
function normalizeDetection(input) {
  const text = String(input ?? "");
  let out = "";
  let last = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code2 = text.charCodeAt(i);
    const mapped = mapCodeUnit(code2);
    if (mapped !== code2) {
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
var T2S, EXTRA_T2S_PAIRS, COLON_LOOKALIKES;
var init_variants = __esm({
  "src/core/variants.js"() {
    init_variants_data();
    T2S = /* @__PURE__ */ new Map();
    for (let i = 0; i < T2S_KEYS.length; i += 1) {
      T2S.set(T2S_KEYS.charCodeAt(i), T2S_VALUES.charCodeAt(i));
    }
    EXTRA_T2S_PAIRS = "価价円圆図图発发変变髪发広广険险剣剑売卖続续読读転转軽轻鉄铁楽乐薬药戦战戯戏経经済济実实検检験验権权対对応应営营栄荣桜樱沢泽択择訳译釈释気气帰归斉齐歳岁焼烧縁缘総总聴听脳脑顔颜竜龙亀龟黒黑黙默歯齿児儿県县悪恶圧压囲围隠隐恵惠絵绘拡扩覚觉関关歓欢観观勧劝厳严処处奨奖証证浄净縄绳譲让醸酿粋粹酔醉摂摄専专銭钱捜搜挿插巣巢窓窗騒骚増增蔵藏帯带滝泷単单団团弾弹遅迟鋳铸庁厅徴征懲惩塚冢逓递伝传闘斗悩恼覇霸廃废拝拜抜拔浜滨仏佛辺边舗铺歩步豊丰満满揺摇様样謡谣頼赖覧览両两猟猎緑绿涙泪塁垒霊灵齢龄暦历労劳";
    for (let i = 0; i + 1 < EXTRA_T2S_PAIRS.length; i += 2) {
      T2S.set(EXTRA_T2S_PAIRS.charCodeAt(i), EXTRA_T2S_PAIRS.charCodeAt(i + 1));
    }
    COLON_LOOKALIKES = /* @__PURE__ */ new Set([8758, 65072, 65109]);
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
var NAMED_ENTITIES, HTML_TAGS, HTML_BREAK_RE, HTML_BLOCK_OPEN_RE, HTML_TAG_RE, REPLY_HEADER_RE, MEDIA_UBB_RE, URL_WITH_ARG_RE, URL_PLAIN_RE, UID_TAG_RE, COLLAPSE_OPEN_RE, COLLAPSE_CLOSE_RE, LIST_OPEN_CLOSE_RE, LIST_ITEM_RE, TABLE_BREAK_RE, TABLE_CELL_OPEN_RE, TABLE_CELL_CLOSE_RE, SIMPLE_FORMAT_RE, EMOTICON_RE, LEADING_LIST_RE, SEPARATOR_ONLY_RE, SEPARATOR_WORD_RE;
var init_text = __esm({
  "src/core/text.js"() {
    init_variants();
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
    LEADING_LIST_RE = /^\s*(?:[-*•·]\s+|\d{1,2}\s*[、.．)）:：]\s*)/;
    SEPARATOR_ONLY_RE = /^[\s\-—=~*_·•.。、,，;；:：!！?？…]+$/;
    SEPARATOR_WORD_RE = /^(?:[一二三四五六七八九十百]+|\d{1,3})[、.．)）]?$/;
  }
});

// src/core/weights.js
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
  const trailingWeight = /^(.*?\S)\s*([+*x×])\s*(\d{1,2})\s*(?:[。.!！~～]+)?$/du.exec(normalizedLine);
  const bodyEnd = trailingWeight ? trailingWeight.indices[1][1] : normalizedLine.replace(/[。.!！~～]+$/u, "").length;
  const lineBodyNorm = normalizedLine.slice(0, bodyEnd);
  const lineBodyOrig = orig.slice(0, bodyEnd);
  const tailWeight = trailingWeight ? parseVoteWeight(trailingWeight[3]) : 1;
  m = /^加权\s*:\s*(.+?)\s*$/du.exec(lineBodyNorm);
  if (m) {
    const targetText = cleanVoteTargetText(matchSlice(lineBodyOrig, m, 1));
    if (targetText) return { targetText, weight: tailWeight, raw: orig, kind: "colon" };
  }
  m = /^加权\s+(.+?)\s*$/du.exec(lineBodyNorm);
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
var MAX_WEIGHT_PER_MARKER, MAX_SUBMISSION_WEIGHT, NUM_PATTERN, NUM_RE, CN_DIGITS, BRACKET_MARKER_RE, WEIGHT_WORD_RE;
var init_weights = __esm({
  "src/core/weights.js"() {
    init_text();
    init_variants();
    MAX_WEIGHT_PER_MARKER = 100;
    MAX_SUBMISSION_WEIGHT = 1e3;
    NUM_PATTERN = "(?:[0-9０-９]+(?:[.．][0-9０-９]+)?|[零〇一二两三四五六七八九十]{1,3})";
    NUM_RE = new RegExp(`^(${NUM_PATTERN})$`, "u");
    CN_DIGITS = { 零: 0, "〇": 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
    BRACKET_MARKER_RE = /[（(【\[{｛]\s*([^（）()【】\[\]{}｛｝]{1,24}?)\s*[）)】\]}｝]/gu;
    WEIGHT_WORD_RE = /加权/u;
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
var QUALIFIER_TOKEN, QUALIFIER_TOKEN_RE, LIST_MARKER_START_RE, COLON_TRIGGER_RE, LABEL_TRIGGER_RE, SLOT_TRIGGER_RE, COPY_TRIGGER_RE, TRIVIA_TRIGGER_RE, STANDALONE_TRIVIA_RE, CATEGORY_WORDS, CATEGORY_ALT, CATEGORY_LINE_RE, CALL_WORD_RE, SOLICITATION_RE, LABEL_EXCLUDE_RE, SPOKEN_PREFIX_RE, TOPIC_PREFIX_RE, PLACEHOLDER_WORDS, PUNCT_ONLY_RE;
var init_triggers = __esm({
  "src/core/triggers.js"() {
    init_errors();
    init_constants();
    init_text();
    init_variants();
    init_weights();
    QUALIFIER_TOKEN = "第[一二三四五六七八九十百零〇两\\d]+(?:个|次|轮|条|项)?|自己的?|我的?|再|补充|追加|更正|修改|替换|长期|角色|人物|武学|强化(?:兑换)?|兑换|血统|技能|武器|装备|道具|魔法|器官|物品|设计|候选";
    QUALIFIER_TOKEN_RE = new RegExp(`^(?:${QUALIFIER_TOKEN})\\s*`, "u");
    LIST_MARKER_START_RE = /^[-*•·]\s+/;
    COLON_TRIGGER_RE = /安价[ \t]*[：:]/gu;
    LABEL_TRIGGER_RE = /安价[ \t]*(?:[—–\-~～][ \t]*)*(?:[\u4e00-\u9fa5A-Za-z0-9][ \t]*){1,12}[：:]/gu;
    SLOT_TRIGGER_RE = /安价[ \t]*(?:\d{1,2}|[一二三四五六七八九十]{1,3})[ \t]*[：:]/gu;
    COPY_TRIGGER_RE = /安价[ \t]*副本[ \t]*(?:\d{1,2}|[一二三四五六七八九十]{1,3})?[ \t]*[：:]/gu;
    TRIVIA_TRIGGER_RE = /安价[ \t]*(?:[—–\-~～][ \t]*)?(?:开局|初始|起始|新手)?[ \t]*特典[ \t]*[：:]/gu;
    STANDALONE_TRIVIA_RE = /^(?:[-*•·][ \t]*)?(?:开局|初始|起始|新手)?特典[ \t]*[：:]/gu;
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
    SOLICITATION_RE = /安价\s*(?:要求|截止时间?|时间|范围|格式|规则|对象|范例|示例|内容|说明|结果|统计|汇总|情况)\s*[：:]/u;
    LABEL_EXCLUDE_RE = /(?:要求|截止|时间|范围|格式|规则|对象|范例|示例|内容|说明|结果|统计|汇总|情况|的话|中奖|结算|抽取|开奖|候选|开始|开启|结束|加权|权重)/u;
    SPOKEN_PREFIX_RE = /(?:我|你|他|她|它|这|那|在|想|说|问|觉得|认为|算了|应该|可以|可能|还是|或者|如果|因为|所以|但是|不过|其实|只是|就是|这个|那个|什么|怎么|算不|要不要|有没|前面|后面|本次|这次|文字)/u;
    TOPIC_PREFIX_RE = /(?:[\u4e00-\u9fa5]{1,6}(?:教授|校长|老师|学院|学|课|史|专业|方向|系|组|形象|人选|职位|角色|人物|生物|道具|武器|能力|天赋|魔法|魔药|咒语|预言|神秘人|设定|背景|剧情|剧情线))|(?:(?:魔药|魔法|草药|变形|黑魔法|炼金|占卜|飞行|草药学|魔咒)(?:学|课)?(?:教授|老师|形象|人选)?)/u;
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
init_weights();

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
init_text();
init_text();
init_variants();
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
var NUMBERED_ITEM_RE = /^\s*(\d{1,2})\s*[、.．)）]\s*(.+)$/du;
var BULLET_ITEM_RE = /^\s*[-*•·]\s+(.+)$/du;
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

// src/core/analyze.js
init_errors();
init_constants();
init_config();
init_url();
init_time();
init_text();
init_triggers();
init_variants();
init_weights();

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
init_time();
init_weights();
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
var DEFAULT_PARSE_RETRIES = 4;
var DEFAULT_PARSE_COOLDOWN_MS = 15e3;
var MAX_PARSE_ATTEMPTS = 6;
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
  const parseRetries = Math.max(0, Number.isFinite(Number(options.parseRetries)) ? Number(options.parseRetries) : DEFAULT_PARSE_RETRIES);
  const parseCooldownMs = Math.max(0, Number.isFinite(Number(options.parseCooldownMs)) ? Number(options.parseCooldownMs) : DEFAULT_PARSE_COOLDOWN_MS);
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
    let attempt = 0;
    let parseFailures = 0;
    let parseSessionRefreshed = false;
    const parseLimit = Math.min(MAX_PARSE_ATTEMPTS - 1, Math.max(parseRetries, retries));
    await ensureHandshake(tid, signal);
    for (; ; ) {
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
        if (!isRetryable(err)) break;
        const isParse = err.code === "PARSE_ERROR" || err.code === "EMPTY_RESPONSE";
        if (isParse) parseFailures += 1;
        if (isParse && !parseSessionRefreshed && parseFailures >= 2) {
          parseSessionRefreshed = true;
          sessionReady = false;
          try {
            await ensureHandshake(tid, signal);
          } catch {
          }
        }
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
      --recent-days <N>       统计近 N 天（自运行时刻向前滚动计算；与手动时间范围二选一）
      --recent-hours <N>      统计近 N 小时（自运行时刻向前滚动计算；与手动时间范围二选一）

识别与统计：
      --host-uid <UID,...>    楼主/结果发布者 UID，多个用逗号分隔（默认自动取帖子作者）
      --result-authors <值>   结果识别范围：host（仅楼主，默认）| all | none
      --match-mode <值>       安价匹配模式：standard（默认）| strict | custom
      --custom-regex <正则>   custom 模式使用的正则（第一个捕获组为内容）
      --exclude-op            不统计主楼（第 0 楼）发布的安价
      --no-dedupe             关闭“同一参与者相同内容”去重（重复项仍会列在异常中）
      --no-weighting          关闭加权解析（不解析“权重2/权重+1”标注，也不计入“加权”票）

网络与限制：
      --max-pages <N>         最大读取页数（默认 ${DEFAULT_CONFIG.maxPages}，上限 5000）
      --delay <毫秒>          请求间隔（默认 ${DEFAULT_CONFIG.requestDelayMs}，最小 150）
      --timeout <毫秒>        单次请求超时（默认 ${DEFAULT_CONFIG.timeoutMs}）
      --retries <N>           失败重试次数（默认 ${DEFAULT_CONFIG.retries}）
      --base-url <URL>        使用的 NGA 域名（默认 https://bbs.nga.cn）

输出：
  -f, --format <值>           输出格式：md（默认）| csv | json | list（每行“序号+项目名”的纯文本编号列表）
  -o, --output <文件>         写入文件；不指定则输出到标准输出
  -h, --help                  显示本帮助
  -V, --version               显示版本号

示例：
  nga-anjia-stats -t 43408629 --floor-from 21 --floor-to 59 -f md -o report.md
  nga-anjia-stats -t "https://bbs.nga.cn/read.php?tid=43408629" --from "2025-03-01 00:00" --to "2025-03-02 00:00" -f csv -o anjia.csv
  nga-anjia-stats -t 43408629 --floor-from 21 --floor-to 59 --host-uid 62969070 --format json
  nga-anjia-stats -t 46073217 --recent-days 3 --format list -o 安价列表.txt
  nga-anjia-stats -t 46073217 --recent-hours 12 --format list

说明：
  · 仅做只读 GET 请求，遵守请求间隔；时间均为北京时间（UTC+8）。
  · 命令行以访客身份读取，NGA 可能不返回用户名（以 UID 显示）；在浏览器油猴脚本中登录后统计可显示用户名。
  · 结果只识别正文中明确写出的“抽中：xxx”“安价结果：xxx”等标记，以及带编号候选列表的骰点楼；不猜测骰点值。
  · “（权重2）/权重+1”等标注计入基础权重；引用原安价楼回复“加权”或写“加权：选项名”会为对应项目增加权重票（默认 +1）。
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
    recentDays: "",
    recentHours: "",
    includeOp: true,
    dedupe: true,
    weighting: true,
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
    ["--recent-days", "recentDays"],
    ["--recent-hours", "recentHours"],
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
    ["--exclude-op", ["includeOp", false]],
    ["--no-weighting", ["weighting", false]]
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
    if (!["md", "markdown", "csv", "json", "list", "txt"].includes(format)) {
      throw new AnjiaError("INVALID_INPUT", "--format 只能是 md、csv、json 或 list（txt）。");
    }
    if (options.recentDays !== "" && options.recentHours !== "") {
      throw new AnjiaError("INVALID_INPUT", "--recent-days 与 --recent-hours 只能二选一。");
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
      timeTo: options.timeTo,
      recentValue: options.recentDays !== "" ? options.recentDays : options.recentHours,
      recentUnit: options.recentHours !== "" ? "hour" : "day"
    });
    const rawConfig = {
      includeOp: options.includeOp,
      hostUid: options.hostUid,
      resultAuthors: options.resultAuthors || void 0,
      dedupe: options.dedupe,
      weighting: options.weighting,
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
    else if (format === "list" || format === "txt") content = `${renderSlotList(report.slotList)}
`;
    else content = renderMarkdown(report);
    if (options.output) {
      const outPath = resolve(options.output);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, content, "utf8");
      stderr.write(`已写入 ${outPath}
`);
    } else if (format === "csv" || format === "list" || format === "txt") {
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
