import { AnjiaError } from './errors.js';
import { NGA_HOSTS } from './constants.js';
import { parseTimeBound } from './time.js';

// 允许 URL 内部的 ? & = # 等 ASCII 字符；遇到中文标点、括号、空白即截断
const URL_CHARS = '[^\\s<>"\'()（）【】\\[\\]，。；、！？]+';
const URL_IN_TEXT_RE = new RegExp(`(?:https?:\\/\\/|www\\.)${URL_CHARS}|(?:[a-z0-9-]+\\.)*(?:nga\\.cn|ngabbs\\.com|nga\\.178\\.com|ngacn\\.cc|nga\\.donews\\.com)\\/read\\.php\\?${URL_CHARS}`, 'i');

function isAllowedNgaHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^www\./, '');
  if (!host) return false;
  if (NGA_HOSTS.includes(host)) return true;
  return /(?:^|\.)nga\.cn$/.test(host)
    || /(?:^|\.)ngabbs\.com$/.test(host)
    || /(?:^|\.)ngacn\.cc$/.test(host)
    || /(?:^|\.)nga\.178\.com$/.test(host);
}

function badThread(message) {
  return new AnjiaError('INVALID_THREAD', message, { field: 'thread' });
}

/**
 * 解析用户输入的帖子地址或帖子 ID。
 * 支持纯数字 TID、tid=123、NGA 各镜像域名链接、相对 read.php 链接，
 * 以及夹杂在分享文案中的第一条 NGA 链接。
 *
 * @param {string|number} rawInput
 * @returns {{tid:number, host:string|null, page:number|null, pid:number|null, sourceUrl:string|null}}
 */
export function parseThreadInput(rawInput) {
  if (rawInput === null || rawInput === undefined) {
    throw badThread('请输入帖子地址或帖子 ID。');
  }
  let text = String(rawInput).replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  text = text.replace(/^[<《「『]+|[>》」』]+$/g, '').trim();
  if (!text) throw badThread('请输入帖子地址或帖子 ID。');

  // 纯数字 TID（兼容全角数字，允许前后空白）
  const compact = text.normalize('NFKC');
  if (/^\d+$/.test(compact)) {
    const tid = Number(compact);
    if (!Number.isSafeInteger(tid) || tid <= 0) {
      throw badThread('帖子 ID 必须是正整数。');
    }
    return { tid, host: null, page: null, pid: null, sourceUrl: null };
  }

  // tid=123 / ?tid=123
  const bareTid = /^(?:\?|&)?tid\s*=\s*(\d+)\s*$/i.exec(compact);
  if (bareTid) {
    const tid = Number(bareTid[1]);
    if (!Number.isSafeInteger(tid) || tid <= 0) throw badThread('帖子 ID 必须是正整数。');
    return { tid, host: null, page: null, pid: null, sourceUrl: null };
  }

  let candidate = null;
  if (/^\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?\//i.test(text)) {
    candidate = `https:${text}`;
  } else {
    // 从分享文案中截取链接
    const embedded = URL_IN_TEXT_RE.exec(text);
    if (embedded) {
      candidate = embedded[0].replace(/[，。；、！？!?,;.)]+$/g, '');
      if (!/^https?:\/\//i.test(candidate)) candidate = `https://${candidate}`;
    } else if (/^(?:(?:[a-z0-9-]+\.)*(?:nga\.cn|ngabbs\.com|178\.com|ngacn\.cc|donews\.com)|localhost)(?::\d+)?\//i.test(text)) {
      candidate = `https://${text}`;
    } else if (/^(?:\/|\.\/)?read\.php\?/i.test(text)) {
      candidate = `https://bbs.nga.cn/${text.replace(/^\.?\//, '')}`;
    }
  }

  if (!candidate) {
    throw badThread('无法识别帖子地址或 ID。请输入纯数字 TID，或 NGA 帖子的 read.php?tid=... 链接。');
  }

  let url;
  try {
    url = new URL(candidate);
  } catch {
    throw badThread('帖子地址格式不正确。');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw badThread('帖子地址必须使用 http 或 https。');
  }
  if (!isAllowedNgaHost(url.hostname)) {
    throw badThread(`不支持的站点“${url.hostname}”。请使用 NGA 帖子地址（如 bbs.nga.cn、ngabbs.com、nga.178.com）。`);
  }

  const params = new Map();
  for (const [key, value] of url.searchParams.entries()) {
    params.set(key.toLowerCase(), value);
  }
  const tidRaw = params.get('tid');
  if (!tidRaw || !/^\d+$/.test(tidRaw)) {
    throw badThread('链接中缺少有效的 tid 参数。请使用帖子地址（read.php?tid=...）或直接输入帖子 ID。');
  }
  const tid = Number(tidRaw);
  if (!Number.isSafeInteger(tid) || tid <= 0) {
    throw badThread('帖子 ID 必须是正整数。');
  }
  const parsePositive = (value) => {
    if (value === undefined || value === null || !/^\d+$/.test(value)) return null;
    const n = Number(value);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  };

  const pidFromHash = /pid=?(\d+)(?:anchor)?/i.exec(url.hash || '');
  return {
    tid,
    host: url.hostname.toLowerCase(),
    page: parsePositive(params.get('page')),
    pid: parsePositive(params.get('pid')) ?? parsePositive(pidFromHash ? pidFromHash[1] : null),
    sourceUrl: url.href,
  };
}

function parseFloorValue(value, label, field) {
  if (value === null || value === undefined) return null;
  const text = String(value).normalize('NFKC').trim();
  if (!text) return null;
  if (!/^\d+$/.test(text)) {
    throw new AnjiaError('INVALID_INPUT', `${label}必须是非负整数。`, { field });
  }
  const num = Number(text);
  if (!Number.isSafeInteger(num) || num < 0) {
    throw new AnjiaError('INVALID_INPUT', `${label}超出可表示范围。`, { field });
  }
  return num;
}

/**
 * 解析并校验完整的查询条件。
 *
 * @param {object} raw
 * @param {string|number} raw.thread 帖子地址或 ID
 * @param {string|number|null} [raw.floorFrom]
 * @param {string|number|null} [raw.floorTo]
 * @param {string|number|null} [raw.timeFrom]
 * @param {string|number|null} [raw.timeTo]
 * @param {string|number|null} [raw.recentValue] 近 N 天/小时（与手动时间范围二选一）
 * @param {'day'|'hour'|string} [raw.recentUnit]
 */
export function parseQueryInput({ thread, floorFrom, floorTo, timeFrom, timeTo, recentValue, recentUnit } = {}) {
  const parsedThread = parseThreadInput(thread);
  const floorFromValue = parseFloorValue(floorFrom, '起始楼层', 'floorFrom');
  const floorToValue = parseFloorValue(floorTo, '结束楼层', 'floorTo');
  if (floorFromValue !== null && floorToValue !== null && floorFromValue > floorToValue) {
    throw new AnjiaError('INVALID_INPUT', `起始楼层（${floorFromValue}）不能大于结束楼层（${floorToValue}）。`, { field: 'floorFrom' });
  }

  let timeFromValue;
  let timeToValue;
  try {
    timeFromValue = parseTimeBound(timeFrom, 'start');
  } catch (error) {
    if (error instanceof AnjiaError) error.details = { ...error.details, field: 'timeFrom' };
    throw error;
  }
  try {
    timeToValue = parseTimeBound(timeTo, 'end');
  } catch (error) {
    if (error instanceof AnjiaError) error.details = { ...error.details, field: 'timeTo' };
    throw error;
  }
  if (timeFromValue !== null && timeToValue !== null && timeFromValue > timeToValue) {
    throw new AnjiaError('INVALID_INPUT', '时间范围的开始不能晚于结束。', { field: 'timeFrom' });
  }

  // 近期范围：“近 N 天 / 近 N 小时”（自统计时刻向前滚动计算，与手动时间范围二选一）
  let recent = null;
  const recentRaw = recentValue === null || recentValue === undefined ? '' : String(recentValue).normalize('NFKC').trim();
  if (recentRaw) {
    if (timeFromValue !== null || timeToValue !== null) {
      throw new AnjiaError('INVALID_INPUT', '手动时间范围与“近 N 天/小时”只能二选一，请清空其中一项。', { field: 'recent' });
    }
    if (!/^\d+$/.test(recentRaw)) {
      throw new AnjiaError('INVALID_INPUT', '“近 N 天/小时”的 N 必须是正整数。', { field: 'recent' });
    }
    const n = Number(recentRaw);
    const unitRaw = recentUnit === null || recentUnit === undefined ? '' : String(recentUnit).normalize('NFKC').trim().toLowerCase();
    let unit = 'day';
    if (['day', 'days', 'd', '天', '日'].includes(unitRaw) || unitRaw === '') unit = 'day';
    else if (['hour', 'hours', 'h', '小时', '时'].includes(unitRaw)) unit = 'hour';
    else throw new AnjiaError('INVALID_INPUT', '“近 N 天/小时”的单位只能是天或小时。', { field: 'recent' });
    const max = unit === 'day' ? 3650 : 87600;
    if (!Number.isSafeInteger(n) || n < 1 || n > max) {
      throw new AnjiaError('INVALID_INPUT', `“近 N ${unit === 'day' ? '天' : '小时'}”的 N 必须在 1–${max} 之间。`, { field: 'recent' });
    }
    recent = { value: n, unit };
  }

  return {
    ...parsedThread,
    floorFrom: floorFromValue,
    floorTo: floorToValue,
    timeFrom: timeFromValue,
    timeTo: timeToValue,
    recent,
  };
}

/** 解析楼主/结果发布者 UID 列表，空值返回空数组。 */
export function parseUidList(value, label = 'UID') {
  if (value === null || value === undefined) return [];
  const parts = Array.isArray(value)
    ? value.map((v) => String(v))
    : String(value).normalize('NFKC').split(/[\s,，;；、]+/).filter(Boolean);
  const result = [];
  for (const part of parts) {
    const text = String(part).trim();
    if (!text) continue;
    if (!/^\d+$/.test(text)) {
      throw new AnjiaError('INVALID_CONFIG', `${label}只能包含正整数，多个 UID 用逗号分隔。`, { field: 'hostUid' });
    }
    const uid = Number(text);
    if (!Number.isSafeInteger(uid) || uid <= 0) {
      throw new AnjiaError('INVALID_CONFIG', `${label}必须是正整数。`, { field: 'hostUid' });
    }
    if (!result.includes(uid)) result.push(uid);
  }
  return result;
}

export function isFloorFilterActive(query) {
  return query.floorFrom !== null || query.floorTo !== null;
}

export function isTimeFilterActive(query) {
  return query.timeFrom !== null || query.timeTo !== null;
}

/**
 * 把用户输入的筛选条件转为适合写入报告的文字说明。
 */
export function describeQueryScope(query) {
  let floorText = '全部楼层';
  if (query.floorFrom !== null && query.floorTo !== null) floorText = `第 ${query.floorFrom}–${query.floorTo} 楼`;
  else if (query.floorFrom !== null) floorText = `第 ${query.floorFrom} 楼起`;
  else if (query.floorTo !== null) floorText = `第 0–${query.floorTo} 楼`;

  let timeText = '不限时间';
  if (query.recent) {
    const label = query.recent.unit === 'day' ? `近 ${query.recent.value} 天` : `近 ${query.recent.value} 小时`;
    timeText = query.timeFrom !== null && query.timeTo !== null
      ? `${label}（${formatBound(query.timeFrom)} 至 ${formatBound(query.timeTo)}）`
      : label;
  } else if (query.timeFrom !== null && query.timeTo !== null) {
    timeText = `${formatBound(query.timeFrom)} 至 ${formatBound(query.timeTo)}`;
  } else if (query.timeFrom !== null) {
    timeText = `${formatBound(query.timeFrom)} 起`;
  } else if (query.timeTo !== null) {
    timeText = `截至 ${formatBound(query.timeTo)}`;
  }
  return { floorText, timeText, timezone: '北京时间（UTC+8）' };
}

function formatBound(seconds) {
  // 延迟导入避免循环依赖
  const d = new Date((seconds + 8 * 3600) * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}
