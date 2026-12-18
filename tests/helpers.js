import { AnjiaError } from '../src/core/errors.js';
import { normalizeThreadPage } from '../src/core/thread.js';
import { analyzeThread, parseQueryInput } from '../src/core/index.js';
import { getSamplePages, SAMPLE_TID } from './fixtures/sample-thread.js';
import { getWeightedPages, WEIGHTED_TID } from './fixtures/weighted-thread.js';

/** 北京时间字符串 → Unix 秒 */
export function bj(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/u.exec(text);
  if (!m) throw new Error(`bad time: ${text}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0) - 8, Number(m[5] || 0), Number(m[6] || 0)) / 1000;
}

export function makeRow({
  lou, uid = 1001, content = '', time = '2025-03-01 10:00', ts, pid, postdate, authorid, ...rest
} = {}) {
  const row = {
    pid: pid !== undefined ? pid : (lou && lou > 0 ? 8000000 + lou : 0),
    fid: 784,
    tid: 12345,
    authorid: authorid !== undefined ? authorid : uid,
    type: 0,
    score: 0,
    postdate: postdate !== undefined ? postdate : time,
    subject: '',
    content,
    lou,
    ...rest,
  };
  if (ts !== undefined) row.postdatetimestamp = ts;
  else if (time) row.postdatetimestamp = bj(time);
  return row;
}

export function makeApiData({
  tid = 12345, page = 1, rows = [], totalRows, replies, authorId = 9000, authorName = '测试楼主',
  users = {}, pageSize = 20, title = '测试帖子标题', locked = 0,
} = {}) {
  const maxLou = rows.reduce((m, r) => (Number.isInteger(r.lou) && r.lou > m ? r.lou : m), -1);
  const computedTotal = Math.max(totalRows ?? 0, (replies ?? 0) + 1, maxLou + 1, 1);
  return {
    __GLOBAL: {},
    __U: users,
    __R: rows,
    __T: {
      fid: 784, tid, subject: title, locked, replies: replies ?? (computedTotal - 1),
      authorid: authorId, author: authorName, postdate: bj('2025-03-01 00:00'),
    },
    __F: { 784: { fid: 784, name: '测试版' } },
    __R__ROWS: rows.length,
    __R__ROWS_PAGE: pageSize,
    __ROWS: computedTotal,
    __PAGE: page,
  };
}

/**
 * 构造测试用数据源。dataByPage: Map/数组/对象，值为 API data、Error 或函数。
 */
export function makeMockClient(dataByPage, { baseUrl = 'https://bbs.nga.cn', tid = 12345, delayMs = 0, onGet } = {}) {
  const calls = [];
  const lookup = (page) => {
    if (dataByPage instanceof Map) return dataByPage.get(Number(page));
    if (Array.isArray(dataByPage)) return dataByPage[Number(page) - 1];
    return dataByPage?.[page] ?? dataByPage?.[Number(page)];
  };
  const client = {
    baseUrl,
    calls,
    async getPage(requestedTid, page, { signal } = {}) {
      calls.push(Number(page));
      if (onGet) await onGet({ tid: requestedTid, page: Number(page), signal });
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      if (signal?.aborted) throw new AnjiaError('ABORTED', '已取消本次统计。');
      const entry = lookup(page);
      if (entry instanceof Error) throw entry;
      const data = typeof entry === 'function' ? await entry({ tid: requestedTid, page: Number(page), signal }) : entry;
      if (!data) throw new AnjiaError('NOT_FOUND', `第 ${page} 页不存在`, { page });
      return normalizeThreadPage(data, { tid: requestedTid, page: Number(page), baseUrl });
    },
  };
  return client;
}

export const SAMPLE_NOW = new Date('2026-12-18T21:30:00+08:00');

export async function analyzeSample({ query = {}, config = {}, client, now = SAMPLE_NOW } = {}) {
  const mock = client || makeMockClient(getSamplePages(), { tid: SAMPLE_TID });
  const report = await analyzeThread({
    client: mock,
    query: parseQueryInput({ thread: String(SAMPLE_TID), ...query }),
    config,
    now,
  });
  return { report, client: mock };
}

export async function analyzeWeightedSample({ query = {}, config = {}, client, now = SAMPLE_NOW } = {}) {
  const mock = client || makeMockClient(getWeightedPages(), { tid: WEIGHTED_TID });
  const report = await analyzeThread({
    client: mock,
    query: parseQueryInput({ thread: String(WEIGHTED_TID), ...query }),
    config,
    now,
  });
  return { report, client: mock };
}
