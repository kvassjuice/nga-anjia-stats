import { AnjiaError } from './errors.js';
import {
  DEFAULT_CONFIG,
  MATCH_MODES,
  MAX_PAGES_LIMIT,
  RESULT_AUTHOR_MODES,
} from './constants.js';
import { parseUidList } from './url.js';
import { compileCustomPattern } from './triggers.js';

function toBoolean(value, fallback, field, label) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  }
  if (typeof value === 'number' && (value === 0 || value === 1)) return Boolean(value);
  throw new AnjiaError('INVALID_CONFIG', `${label}必须是布尔值。`, { field });
}

function toInteger(value, fallback, { min, max, field, label }) {
  if (value === undefined || value === null || value === '') return fallback;
  const text = String(value).normalize('NFKC').trim();
  if (!/^\d+$/.test(text)) {
    throw new AnjiaError('INVALID_CONFIG', `${label}必须是整数。`, { field });
  }
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new AnjiaError('INVALID_CONFIG', `${label}必须在 ${min}–${max} 之间。`, { field });
  }
  return n;
}

/**
 * 校验并补全统计配置。
 */
export function normalizeRunConfig(raw = {}) {
  const includeOp = toBoolean(raw.includeOp, DEFAULT_CONFIG.includeOp, 'includeOp', '包含主楼');
  const dedupe = toBoolean(raw.dedupe, DEFAULT_CONFIG.dedupe, 'dedupe', '去重');
  const weighting = toBoolean(raw.weighting, DEFAULT_CONFIG.weighting, 'weighting', '加权解析');
  const matchMode = raw.matchMode === undefined || raw.matchMode === null || raw.matchMode === ''
    ? DEFAULT_CONFIG.matchMode
    : String(raw.matchMode);
  if (!MATCH_MODES.includes(matchMode)) {
    throw new AnjiaError('INVALID_CONFIG', `匹配模式只能是 ${MATCH_MODES.join(' / ')}。`, { field: 'matchMode' });
  }
  const resultAuthors = raw.resultAuthors === undefined || raw.resultAuthors === null || raw.resultAuthors === ''
    ? DEFAULT_CONFIG.resultAuthors
    : String(raw.resultAuthors);
  if (!RESULT_AUTHOR_MODES.includes(resultAuthors)) {
    throw new AnjiaError('INVALID_CONFIG', '结果识别范围只能是 host（仅楼主）/ all（所有回复）/ none（关闭）。', { field: 'resultAuthors' });
  }

  const hostUids = raw.hostUids !== undefined
    ? parseUidList(raw.hostUids, '楼主 UID')
    : parseUidList(raw.hostUid, '楼主 UID');

  const customPattern = raw.customPattern === undefined || raw.customPattern === null ? '' : String(raw.customPattern).trim();
  if (matchMode === 'custom') compileCustomPattern(customPattern);

  return {
    includeOp,
    hostUids,
    resultAuthors,
    dedupe,
    weighting,
    matchMode,
    customPattern,
    maxPages: toInteger(raw.maxPages, DEFAULT_CONFIG.maxPages, {
      min: 1, max: MAX_PAGES_LIMIT, field: 'maxPages', label: '最大页数',
    }),
    requestDelayMs: toInteger(raw.requestDelayMs, DEFAULT_CONFIG.requestDelayMs, {
      min: 150, max: 5000, field: 'requestDelayMs', label: '请求间隔（毫秒）',
    }),
    timeoutMs: toInteger(raw.timeoutMs, DEFAULT_CONFIG.timeoutMs, {
      min: 1000, max: 120000, field: 'timeoutMs', label: '请求超时（毫秒）',
    }),
    retries: toInteger(raw.retries, DEFAULT_CONFIG.retries, {
      min: 0, max: 5, field: 'retries', label: '重试次数',
    }),
  };
}

/** 与运行统计无关、只影响表单持久化的字段默认值。 */
export const FORM_DEFAULTS = Object.freeze({
  thread: '',
  floorFrom: '',
  floorTo: '',
  timeFrom: '',
  timeTo: '',
  recentValue: '',
  recentUnit: 'day',
  includeOp: DEFAULT_CONFIG.includeOp,
  hostUid: '',
  resultAuthors: DEFAULT_CONFIG.resultAuthors,
  dedupe: DEFAULT_CONFIG.dedupe,
  weighting: DEFAULT_CONFIG.weighting,
  matchMode: DEFAULT_CONFIG.matchMode,
  customPattern: '',
  maxPages: DEFAULT_CONFIG.maxPages,
  requestDelayMs: DEFAULT_CONFIG.requestDelayMs,
});
