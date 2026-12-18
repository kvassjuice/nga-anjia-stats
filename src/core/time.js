import { AnjiaError } from './errors.js';
import { BEIJING_OFFSET_SECONDS } from './constants.js';

const LOCAL_RE = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:\s*(Z|[+-]\d{2}:?\d{2}))?)?$/i;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseOffsetSeconds(raw) {
  if (!raw) return null;
  if (raw.toUpperCase() === 'Z') return 0;
  const m = /^([+-])(\d{2}):?(\d{2})$/.exec(raw);
  if (!m) return null;
  const hours = Number(m[2]);
  const minutes = Number(m[3]);
  if (hours > 14 || minutes > 59) return null;
  return (m[1] === '-' ? -1 : 1) * (hours * 3600 + minutes * 60);
}

/**
 * 解析时间筛选边界。
 *
 * - 不带时区的日期时间一律按 NGA 页面显示的北京时间（UTC+8）解释。
 * - 支持 `YYYY-MM-DD`、`YYYY-MM-DD HH:mm`、`YYYY-MM-DDTHH:mm`、
 *   `YYYY-MM-DDTHH:mm:ss`，以及带 `Z` / `+08:00` 的 ISO 8601 写法。
 * - 结束边界若只精确到分钟/日期，分别包含该分钟/当天的最后一秒。
 *
 * @param {string|number|null|undefined} value
 * @param {'start'|'end'} [bound]
 * @returns {number|null} Unix 秒；留空返回 null
 */
export function parseTimeBound(value, bound = 'start') {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) {
      throw new AnjiaError('INVALID_INPUT', '时间戳必须是非负数字。');
    }
    return Math.floor(value);
  }
  let text = String(value).trim();
  if (!text) return null;
  text = text.replace(/：/g, ':').replace(/\u3000/g, ' ').replace(/\s+/g, ' ');
  if (!text) return null;

  const m = LOCAL_RE.exec(text);
  if (!m) {
    throw new AnjiaError(
      'INVALID_INPUT',
      `无法识别时间“${text}”。请使用 YYYY-MM-DD 或 YYYY-MM-DD HH:mm（北京时间），也可使用带时区的 ISO 8601。`,
    );
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const hasTime = m[4] !== undefined;
  const hour = hasTime ? Number(m[4]) : 0;
  const minute = hasTime ? Number(m[5]) : 0;
  const hasSeconds = m[6] !== undefined;
  const second = hasSeconds ? Number(m[6]) : 0;
  const offsetRaw = m[7];

  if (year < 2000 || year > 2100) {
    throw new AnjiaError('INVALID_INPUT', `年份 ${year} 超出合理范围（2000–2100）。`);
  }
  if (month < 1 || month > 12) {
    throw new AnjiaError('INVALID_INPUT', `月份 ${month} 无效。`);
  }
  if (day < 1 || day > daysInMonth(year, month)) {
    throw new AnjiaError('INVALID_INPUT', `${year} 年 ${month} 月没有 ${day} 日。`);
  }
  if (hour > 23 || minute > 59 || second > 59) {
    throw new AnjiaError('INVALID_INPUT', `时间 ${pad2(hour)}:${pad2(minute)}:${pad2(second)} 无效。`);
  }

  let offset = BEIJING_OFFSET_SECONDS;
  if (offsetRaw) {
    if (!hasTime) {
      throw new AnjiaError('INVALID_INPUT', '带时区的时间必须包含时分。');
    }
    const parsed = parseOffsetSeconds(offsetRaw);
    if (parsed === null) {
      throw new AnjiaError('INVALID_INPUT', `时区偏移“${offsetRaw}”无效。`);
    }
    offset = parsed;
  }

  let seconds = Date.UTC(year, month - 1, day, hour, minute, second) / 1000 - offset;
  if (bound === 'end') {
    if (!hasTime) seconds += 86399;
    else if (!hasSeconds) seconds += 59;
  }
  return Math.floor(seconds);
}

/** 将 Unix 秒格式化为 NGA 页面使用的北京时间。 */
export function formatNgaTime(seconds, { withSeconds = false, fallback = '—' } = {}) {
  if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds))) return fallback;
  const d = new Date((Number(seconds) + BEIJING_OFFSET_SECONDS) * 1000);
  const date = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  const time = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}${withSeconds ? `:${pad2(d.getUTCSeconds())}` : ''}`;
  return `${date} ${time}`;
}

/** 输出可用于 `<input type="datetime-local">` 的北京时间字符串。 */
export function toDatetimeLocalValue(seconds) {
  if (seconds === null || seconds === undefined) return '';
  const d = new Date((Number(seconds) + BEIJING_OFFSET_SECONDS) * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

/** 生成 ISO 8601 格式的北京时间字符串（带 +08:00），用于报告生成时间。 */
export function formatBeijingIso(date = new Date()) {
  const ms = date instanceof Date ? date.getTime() : Number(date);
  const d = new Date(ms + BEIJING_OFFSET_SECONDS * 1000);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}+08:00`;
}
