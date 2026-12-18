import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeThread } from '../../src/core/analyze.js';
import { parseQueryInput, describeQueryScope } from '../../src/core/url.js';
import { AnjiaError } from '../../src/core/errors.js';
import { makeRow, makeApiData, makeMockClient, SAMPLE_NOW } from '../helpers.js';

const NOW_MS = SAMPLE_NOW.getTime(); // 2026-12-18 21:30:00 +08:00
const NOW_SEC = Math.floor(NOW_MS / 1000);
const MIN = 60 * 1000;
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

function fmt(ms) {
  const d = new Date(ms + 8 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** 构造 3 页（0–55 楼）的近期测试帖：旧楼层 + 30 小时前 + 5 小时前 + 1 小时内。 */
function buildRecentFixture() {
  const rows = [];
  for (let lou = 0; lou <= 55; lou += 1) {
    let t;
    if (lou >= 50) t = NOW_MS - 40 * MIN + (lou - 50) * MIN; // 近 1 小时内（-40..-15 分钟）
    else if (lou >= 40) t = NOW_MS - 5 * HOUR + (lou - 40) * MIN; // 近 24 小时内（-5 小时）
    else if (lou >= 35) t = NOW_MS - 30 * HOUR + (lou - 35) * MIN; // 30 小时前（24h 外、2 天内）
    else if (lou >= 20) t = NOW_MS - 3 * DAY + lou * MIN; // 约 3 天前（2 天外、3 天内）
    else t = NOW_MS - 10 * DAY + lou * MIN; // 10 天前
    const isAnjia = lou > 0 && lou % 5 === 0;
    rows.push(makeRow({
      lou,
      uid: lou === 0 ? 9000 : 1000 + (lou % 7),
      time: fmt(t),
      content: lou === 0 ? '主楼：本轮安价规则说明' : (isAnjia ? `安价：选项${lou}` : `普通讨论 ${lou}`),
    }));
  }
  const users = Object.fromEntries(rows.map((r) => [r.authorid, { uid: r.authorid, username: r.authorid === 9000 ? '导游' : `用户${r.authorid}` }]));
  const pages = [];
  for (let p = 1; p <= 3; p += 1) {
    pages.push(makeApiData({
      tid: 12345, page: p, pageSize: 20, rows: rows.slice((p - 1) * 20, p * 20),
      users, authorId: 9000, authorName: '导游', title: '近期筛选测试帖', replies: 55,
    }));
  }
  return pages;
}

async function runRecent(opts, config = {}) {
  const pages = buildRecentFixture();
  const client = makeMockClient(pages, { tid: 12345 });
  const query = parseQueryInput({ thread: '12345', ...opts });
  const report = await analyzeThread({ client, query, config, now: SAMPLE_NOW });
  return { report, client };
}

test('parseQueryInput / describeQueryScope：近 N 天与近 N 小时的解析、校验与说明', () => {
  const days = parseQueryInput({ thread: '12345', recentValue: '3', recentUnit: 'day' });
  assert.deepEqual(days.recent, { value: 3, unit: 'day' });
  assert.equal(days.timeFrom, null);
  assert.equal(days.timeTo, null);
  const hours = parseQueryInput({ thread: '12345', recentValue: '12', recentUnit: 'hour' });
  assert.deepEqual(hours.recent, { value: 12, unit: 'hour' });
  assert.deepEqual(parseQueryInput({ thread: '12345', recentValue: ' 7 ', recentUnit: '小时' }).recent, { value: 7, unit: 'hour' });
  assert.deepEqual(parseQueryInput({ thread: '12345', recentValue: '１２', recentUnit: 'HOUR' }).recent, { value: 12, unit: 'hour' });
  assert.equal(parseQueryInput({ thread: '12345' }).recent, null);
  assert.equal(parseQueryInput({ thread: '12345', recentValue: '  ', recentUnit: 'hour' }).recent, null);

  const bad = (input, pattern) => assert.throws(
    () => parseQueryInput({ thread: '12345', ...input }),
    (error) => error instanceof AnjiaError && error.code === 'INVALID_INPUT' && error.details.field === 'recent' && pattern.test(error.message),
  );
  bad({ recentValue: '0', recentUnit: 'day' }, /1–3650/u);
  bad({ recentValue: '3651', recentUnit: 'day' }, /1–3650/u);
  bad({ recentValue: '87601', recentUnit: 'hour' }, /1–87600/u);
  bad({ recentValue: 'abc', recentUnit: 'day' }, /正整数/u);
  bad({ recentValue: '-3', recentUnit: 'hour' }, /正整数/u);
  bad({ recentValue: '3', recentUnit: 'week' }, /只能是天或小时/u);
  bad({ recentValue: '3', recentUnit: 'day', timeFrom: '2025-03-01 10:00' }, /只能二选一/u);
  bad({ recentValue: '3', recentUnit: 'hour', timeTo: '2025-03-01 10:00' }, /只能二选一/u);

  const scope = describeQueryScope({ recent: { value: 2, unit: 'hour' }, timeFrom: 1797590000, timeTo: 1797597200, floorFrom: null, floorTo: null });
  assert.match(scope.timeText, /^近 2 小时（\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} 至 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}）$/u);
  assert.match(scope.timezone, /北京时间/u);
});

test('近 1 小时：只统计最新一页内的帖子，更早页面不读取', async () => {
  const { report, client } = await runRecent({ recentValue: '1', recentUnit: 'hour' });
  assert.deepEqual(report.meta.query.recent, { value: 1, unit: 'hour' });
  assert.equal(report.meta.query.timeTo, NOW_SEC);
  assert.equal(report.meta.query.timeFrom, NOW_SEC - 3600);
  assert.equal(report.meta.scan.direction, 'newest-first');
  assert.equal(report.meta.scan.stoppedByTime, true);
  assert.deepEqual(report.meta.scan.pagesUsed, [3]);
  assert.deepEqual(client.calls, [1, 3, 2]); // 第 1 页仅用于元信息；第 3 页命中范围，第 2 页整页过旧后停止
  assert.equal(report.stats.pagesFetched, 3);
  assert.equal(report.stats.pagesScanned, 1);
  assert.equal(report.stats.scannedReplies, 6); // 第 3 页 40–55 楼中位于近 1 小时内的 50–55 楼
  assert.equal(report.stats.validSubmissions, 2);
  assert.deepEqual(report.submissions.map((s) => s.floor), [50, 55]);
  assert.equal(report.stats.skipped.byTime, 10);
  assert.match(report.meta.query.scope.timeText, /^近 1 小时（/u);
  assert.ok(report.anomalies.notes.some((n) => /近 1 小时.*提前停止/u.test(n)));
  // 编号列表只包含窗口内的安价
  assert.deepEqual(report.slotList.entries.map((e) => e.label), ['选项50', '选项55']);
});

test('近 24 小时 / 近 2 天 / 近 3 天：滚动窗口、跨页合并与按页提前停止', async () => {
  const day = await runRecent({ recentValue: '1', recentUnit: 'day' });
  assert.equal(day.report.meta.query.timeFrom, NOW_SEC - 86400);
  assert.equal(day.report.meta.scan.stoppedByTime, true);
  assert.deepEqual(day.report.meta.scan.pagesUsed, [3]);
  assert.equal(day.report.stats.scannedReplies, 16);
  assert.equal(day.report.stats.validSubmissions, 4);
  assert.deepEqual(day.report.submissions.map((s) => s.floor), [40, 45, 50, 55]);
  assert.equal(day.report.stats.skipped.byTime, 0);

  const twoDays = await runRecent({ recentValue: '2', recentUnit: 'day' });
  assert.equal(twoDays.report.meta.query.timeFrom, NOW_SEC - 2 * 86400);
  assert.equal(twoDays.report.meta.scan.stoppedByTime, true);
  assert.deepEqual(twoDays.report.meta.scan.pagesUsed, [2, 3]); // 升序存储，便于报告展示
  assert.deepEqual(twoDays.client.calls, [1, 3, 2]);
  assert.equal(twoDays.report.stats.pagesScanned, 2);
  assert.equal(twoDays.report.stats.pagesFetched, 3);
  assert.equal(twoDays.report.stats.scannedReplies, 21); // 35–39 楼 + 40–55 楼
  assert.equal(twoDays.report.stats.skipped.byTime, 15); // 20–34 楼在 2 天之外
  assert.equal(twoDays.report.stats.validSubmissions, 5);
  assert.deepEqual(twoDays.report.submissions.map((s) => s.floor), [35, 40, 45, 50, 55]);
  assert.equal(twoDays.report.stats.missingFloorCount, 0);

  const threeDays = await runRecent({ recentValue: '3', recentUnit: 'day' });
  assert.deepEqual(threeDays.report.meta.scan.pagesUsed, [2, 3]);
  assert.equal(threeDays.report.stats.scannedReplies, 36);
  assert.equal(threeDays.report.stats.validSubmissions, 8);
  assert.deepEqual(threeDays.report.submissions.map((s) => s.floor), [20, 25, 30, 35, 40, 45, 50, 55]);
  // 最新页在前扫描时，存储与报告的 pagesUsed 仍保持升序
  assert.ok(threeDays.report.meta.scan.pagesUsed.every((p, i, a) => i === 0 || a[i - 1] < p));
});

test('近 N 小时与楼层范围同时使用：按楼层规划页面并继续应用时间过滤', async () => {
  const { report, client } = await runRecent({ recentValue: '1', recentUnit: 'day', floorFrom: '40', floorTo: '49' });
  assert.equal(report.meta.scan.direction, 'oldest-first');
  assert.deepEqual(client.calls, [1, 3]);
  assert.deepEqual(report.meta.scan.pagesUsed, [3]);
  assert.equal(report.stats.scannedReplies, 10);
  assert.equal(report.stats.validSubmissions, 2);
  assert.deepEqual(report.submissions.map((s) => s.floor), [40, 45]);
  // 时间范围仍按“近 1 天”生效：只看最近 24 小时
  assert.equal(report.meta.query.timeFrom, NOW_SEC - 86400);
});

test('近 N 天超过最大页数上限：只读取最新 maxPages 页并给出提示，不直接报错', async () => {
  const { report, client } = await runRecent({ recentValue: '3', recentUnit: 'day' }, { maxPages: 1 });
  assert.deepEqual(client.calls, [1, 3]);
  assert.deepEqual(report.meta.scan.pagesUsed, [3]);
  assert.equal(report.meta.scan.pageLimitReached, true);
  assert.equal(report.meta.scan.stoppedByTime, false);
  assert.equal(report.stats.pagesScanned, 1);
  assert.equal(report.stats.validSubmissions, 4); // 仅第 3 页的 40/45/50/55
  assert.ok(report.anomalies.notes.some((n) => /已达到最大页数上限 1/u.test(n)));
});

test('近期筛选边界：恰好位于起点/终点时刻的帖子计入，超出 1 秒的不计入', async () => {
  const rows = [
    makeRow({ lou: 0, uid: 9000, ts: NOW_SEC - 7200, time: fmt(NOW_MS - 7200 * 1000), content: '主楼' }),
    makeRow({ lou: 1, uid: 1001, ts: NOW_SEC - 3600, time: '2026-12-18 20:30', content: '安价：恰好一小时前' }),
    makeRow({ lou: 2, uid: 1002, ts: NOW_SEC - 3601, time: '2026-12-18 20:29', content: '安价：一小时零一秒前' }),
    makeRow({ lou: 3, uid: 1003, ts: NOW_SEC, time: '2026-12-18 21:30', content: '安价：恰好此刻' }),
    makeRow({ lou: 4, uid: 1004, ts: NOW_SEC + 60, time: '2026-12-18 21:31', content: '安价：未来时刻' }),
  ];
  const data = makeApiData({ tid: 12345, page: 1, rows, users: {}, authorId: 9000, authorName: '导游', title: '边界帖', replies: 4 });
  const client = makeMockClient([data], { tid: 12345 });
  const report = await analyzeThread({
    client, query: parseQueryInput({ thread: '12345', recentValue: '1', recentUnit: 'hour' }), config: {}, now: SAMPLE_NOW,
  });
  assert.equal(report.meta.query.timeFrom, NOW_SEC - 3600);
  assert.equal(report.meta.query.timeTo, NOW_SEC);
  assert.equal(report.stats.scannedReplies, 2);
  assert.deepEqual(report.submissions.map((s) => s.floor), [1, 3]);
  assert.equal(report.stats.skipped.byTime, 3); // 主楼（2 小时前）、1 小时零 1 秒前、未来时刻
  assert.deepEqual(client.calls, [1]);
  assert.equal(report.meta.scan.stoppedByTime, false);
  assert.equal(report.meta.scan.direction, 'newest-first');
});
