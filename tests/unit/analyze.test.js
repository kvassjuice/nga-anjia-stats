import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeThread } from '../../src/core/analyze.js';
import { parseQueryInput } from '../../src/core/url.js';
import { AnjiaError } from '../../src/core/errors.js';
import { VERSION } from '../../src/core/constants.js';
import {
  analyzeSample,
  bj,
  makeApiData,
  makeMockClient,
  makeRow,
  SAMPLE_NOW,
} from '../helpers.js';
import { getSamplePages, SAMPLE_TID } from '../fixtures/sample-thread.js';

test('样本帖全量统计：参与者、项目、结果与异常口径一致', async () => {
  const { report, client } = await analyzeSample();
  assert.deepEqual(client.calls, [1, 2, 3, 4]);
  assert.equal(report.meta.generator, `NGA 安价统计 v${VERSION}`);
  assert.equal(report.meta.generatedAt, '2026-12-18T21:30:00+08:00');
  assert.equal(report.meta.thread.tid, SAMPLE_TID);
  assert.equal(report.meta.thread.authorName, '导游阿青');

  assert.equal(report.stats.pagesFetched, 4);
  assert.equal(report.stats.pagesScanned, 4);
  assert.equal(report.stats.totalPages, 4);
  assert.equal(report.stats.fetchedReplies, 61);
  assert.equal(report.stats.scannedReplies, 61);
  assert.equal(report.stats.validSubmissions, 43);
  assert.equal(report.stats.participantCount, 17);
  assert.equal(report.stats.itemCount, 36);
  assert.equal(report.stats.duplicateSubmissionCount, 2);
  assert.equal(report.stats.duplicatesDropped, 2);
  assert.equal(report.stats.invalidSubmissionCount, 6);
  assert.equal(report.stats.missingFloorCount, 3);
  assert.equal(report.stats.resultEventCount, 4);
  assert.equal(report.stats.resolvedResultCount, 3);
  assert.equal(report.stats.unresolvedResultCount, 1);
  assert.equal(report.stats.winnerCount, 4);
  assert.equal(report.stats.matchedWinnerCount, 4);

  // 项目归并：按项目名合并不同参与者/不同描述的同一选项
  assert.equal(report.items[0].label, '抹茶芭菲');
  assert.equal(report.items[0].count, 3);
  assert.deepEqual(report.items[0].submissions.map((s) => s.floor), [3, 6, 53]);
  assert.equal(report.items[0].won, true);
  const guitar = report.items.find((i) => i.label === '吉他拨片护身符');
  assert.equal(guitar.count, 2);
  assert.deepEqual(guitar.submissions.map((s) => s.floor), [2, 4]);
  assert.equal(report.items.find((i) => i.label === '猫猫吉祥物').count, 3);
  assert.equal(report.items.filter((i) => i.won).length, 4);
  assert.deepEqual(report.items.filter((i) => i.won).map((i) => i.label).sort(), ['写完了的新歌', '即兴演奏券', '抹茶芭菲', '星光舞台通行证'].sort());

  // 参与者
  assert.equal(report.participants[0].name, '高松灯');
  assert.equal(report.participants[0].count, 4);
  assert.equal(report.participants.reduce((sum, p) => sum + p.count, 0), 43);
  assert.equal(report.participants.reduce((sum, p) => sum + p.share, 0).toFixed(6), '1.000000');
  const host = report.participants.find((p) => p.name === '导游阿青');
  assert.equal(host, undefined, '楼主的征集/结算楼不应被当作安价提交');

  // 结果：骰点候选池 + 显式中选关联
  assert.equal(report.results.length, 4);
  const r20 = report.results.find((r) => r.floor === 20);
  assert.equal(r20.kind, 'dice');
  assert.equal(r20.status, 'resolved');
  assert.equal(r20.linkedFromFloor, 21);
  assert.equal(r20.candidates.length, 6);
  assert.deepEqual(r20.winners.map((w) => w.raw), ['抹茶芭菲']);
  assert.equal(r20.winners[0].matches[0].itemIndex, 1);
  const r28 = report.results.find((r) => r.floor === 28);
  assert.deepEqual(r28.winners.map((w) => w.raw), ['星光舞台通行证', '即兴演奏券']);
  assert.equal(r28.winners.every((w) => w.matched), true);
  const r40 = report.results.find((r) => r.floor === 40);
  assert.equal(r40.status, 'unresolved');
  assert.equal(r40.winners.length, 0);
  assert.equal(r40.candidates.length, 3);
  const r63 = report.results.find((r) => r.floor === 63);
  assert.equal(r63.kind, 'result');
  assert.equal(r63.winners[0].matched, true);

  // 异常
  assert.deepEqual(report.anomalies.missingFloors, [33, 47, 58]);
  assert.deepEqual(report.anomalies.missingFloorRanges, ['33', '47', '58']);
  assert.deepEqual(report.anomalies.duplicateSubmissions.map((d) => [d.floor, d.duplicateOfFloor, d.participantName, d.label, d.dropped]), [
    [22, 8, '高松灯', '创可贴', true],
    [23, 2, '千早爱音', '吉他拨片护身符', true],
  ]);
  assert.deepEqual(report.anomalies.invalidSubmissions.map((d) => [d.floor, d.reason]), [
    [7, '仅包含标点或符号'], [13, '内容为空'], [30, '内容为空'], [31, '占位或无效内容'], [38, '内容为空'], [39, '仅包含标点或符号'],
  ]);
  assert.equal(report.anomalies.duplicateRecords.length, 0);
  assert.equal(report.anomalies.resultHints.length, 0);
  assert.equal(report.anomalies.notes.length, 0);

  // 明细与引用隔离
  assert.equal(report.submissions.length, 43);
  assert.deepEqual(report.submissions.map((s) => s.floor), report.submissions.map((s) => s.floor).slice().sort((a, b) => a - b));
  assert.equal(report.submissions.some((s) => s.content.includes('引用里的内容')), false);
  assert.equal(report.submissions.some((s) => s.content.includes('mon_202503')), false);
  assert.equal(report.submissions.some((s) => s.floor === 12 || s.floor === 27 || s.floor === 54), false);
  assert.ok(report.submissions.some((s) => s.floor === 37 && s.content.includes('这里的内容也会保留')));
});

test('楼层范围筛选只读取相关页并正确处理边界、越界与自动截断', async () => {
  const range = await analyzeSample({ query: { floorFrom: '21', floorTo: '39' } });
  assert.deepEqual(range.client.calls, [1, 2]);
  assert.equal(range.report.stats.pagesFetched, 2);
  assert.equal(range.report.stats.pagesScanned, 1);
  assert.deepEqual(range.report.meta.scan.pagesUsed, [2]);
  assert.equal(range.report.stats.scannedReplies, 18);
  // 只扫描 21–39 楼时，22/23 楼的“重复”在范围内是首次出现，因此计为有效
  assert.equal(range.report.stats.validSubmissions, 10);
  assert.equal(range.report.stats.duplicateSubmissionCount, 0);
  assert.equal(range.report.stats.invalidSubmissionCount, 4);
  assert.deepEqual(range.report.anomalies.missingFloors, [33]);
  // 第 21 楼“抽中：抹茶芭菲”因候选池（20 楼）不在范围内，作为独立结果保留且无法匹配项目；
  // 第 28 楼“安价结果”自带两项中选，其中“即兴演奏券”来自范围外的第 18 楼，仅 1 项命中
  assert.equal(range.report.results.length, 2);
  const summary28 = range.report.results.find((r) => r.floor === 28);
  assert.equal(summary28.markerType, 'summary');
  assert.deepEqual(summary28.winners.map((w) => w.raw), ['星光舞台通行证', '即兴演奏券']);
  assert.deepEqual(summary28.winners.map((w) => w.matched), [true, false]);
  const lone21 = range.report.results.find((r) => r.floor === 21);
  assert.equal(lone21.kind, 'result');
  assert.equal(lone21.winners[0].matched, false);
  assert.equal(range.report.stats.matchedWinnerCount, 1);
  assert.equal(range.report.stats.winnerCount, 3);
  assert.deepEqual(range.report.meta.query.scope.floorText, '第 21–39 楼');

  const onlyOp = await analyzeSample({ query: { floorFrom: '0', floorTo: '0' } });
  assert.deepEqual(onlyOp.client.calls, [1]);
  assert.equal(onlyOp.report.stats.scannedReplies, 1);
  assert.equal(onlyOp.report.stats.validSubmissions, 0);
  assert.equal(onlyOp.report.stats.pagesScanned, 1);
  assert.equal(onlyOp.report.results.length, 0);

  const out = await analyzeSample({ query: { floorFrom: '64', floorTo: '99' } });
  assert.deepEqual(out.client.calls, [1]);
  assert.equal(out.report.stats.pagesScanned, 0);
  assert.equal(out.report.stats.validSubmissions, 0);
  assert.equal(out.report.anomalies.outOfRange.floorFrom, 64);
  assert.equal(out.report.anomalies.outOfRange.maxFloor, 63);
  assert.match(out.report.anomalies.outOfRange.message, /0–63/u);
  assert.match(out.report.anomalies.notes.join('\n'), /超出帖子范围/u);

  const clamped = await analyzeSample({ query: { floorFrom: '60', floorTo: '100' } });
  assert.deepEqual(clamped.client.calls, [1, 4]);
  assert.equal(clamped.report.stats.pagesScanned, 1);
  assert.equal(clamped.report.stats.scannedReplies, 4);
  assert.equal(clamped.report.stats.validSubmissions, 3);
  assert.equal(clamped.report.anomalies.floorClamped.requestedTo, 100);
  assert.equal(clamped.report.anomalies.floorClamped.appliedTo, 63);
  assert.equal(clamped.report.results.length, 1);
  assert.equal(clamped.report.results[0].winners[0].matched, true);
  assert.deepEqual(clamped.report.anomalies.missingFloors, []);

  const single = await analyzeSample({ query: { floorFrom: '48', floorTo: '48' } });
  assert.deepEqual(single.client.calls, [1, 3]);
  assert.equal(single.report.stats.scannedReplies, 1);
  assert.deepEqual(single.report.submissions.map((s) => s.label), ['写满歌词的笔记本']);

  const fromOnly = await analyzeSample({ query: { floorFrom: '1' } });
  assert.equal(fromOnly.report.stats.scannedReplies, 60);
  assert.equal(fromOnly.report.stats.validSubmissions, 43);
});

test('时间范围筛选按北京时间闭区间过滤，并对结束时间提前停止', async () => {
  const windowed = await analyzeSample({ query: { timeFrom: '2025-03-01 10:00', timeTo: '2025-03-01 11:40' } });
  // 第 3 页最早时间为 2025-03-02 08:00，晚于结束时间，读取后提前停止
  assert.deepEqual(windowed.client.calls, [1, 2, 3]);
  assert.equal(windowed.report.meta.scan.stoppedByTime, true);
  assert.deepEqual(windowed.report.meta.scan.pagesUsed, [1, 2]);
  assert.equal(windowed.report.stats.pagesFetched, 3);
  assert.equal(windowed.report.stats.pagesScanned, 2);
  // 第 1 页 20 条 + 第 2 页 20/21/22 楼 3 条（11:40 这一分钟包含到 11:40:59）
  assert.equal(windowed.report.stats.scannedReplies, 23);
  assert.equal(windowed.report.stats.validSubmissions, 16);
  assert.equal(windowed.report.stats.duplicateSubmissionCount, 1);
  assert.equal(windowed.report.stats.invalidSubmissionCount, 2);
  assert.equal(windowed.report.anomalies.duplicateSubmissions[0].floor, 22);
  // 20 楼候选池 + 21 楼抽中标记链接为同一条已解决结果
  assert.equal(windowed.report.results.length, 1);
  assert.equal(windowed.report.results[0].floor, 20);
  assert.equal(windowed.report.results[0].status, 'resolved');
  assert.equal(windowed.report.results[0].linkedFromFloor, 21);
  assert.match(windowed.report.anomalies.notes.join('\n'), /提前停止/u);
  // 已扫描到第 2 页，因此第 2 页内的缺失楼层 33 仍会被报告
  assert.deepEqual(windowed.report.anomalies.missingFloors, [33]);

  const beforeAll = await analyzeSample({ query: { timeTo: '2025-03-01 09:59' } });
  assert.deepEqual(beforeAll.client.calls, [1]);
  assert.equal(beforeAll.report.stats.pagesScanned, 0);
  assert.equal(beforeAll.report.stats.scannedReplies, 0);
  assert.equal(beforeAll.report.meta.scan.stoppedByTime, true);
  assert.match(beforeAll.report.anomalies.notes.join('\n'), /只扫描了前 0 页/u);

  const fromOnly = await analyzeSample({ query: { timeFrom: '2025-03-02 08:00' } });
  assert.deepEqual(fromOnly.client.calls, [1, 2, 3, 4]);
  assert.equal(fromOnly.report.stats.scannedReplies, 22);
  assert.equal(fromOnly.report.stats.validSubmissions, 19);
  assert.equal(fromOnly.report.results.length, 2);
  // 仅限制起始时间会扫描全部 4 页，第 2、3 页中的三个缺口仍被报告
  assert.deepEqual(fromOnly.report.anomalies.missingFloors, [33, 47, 58]);

  const exact = await analyzeSample({ query: { timeFrom: '2025-03-01 11:40', timeTo: '2025-03-01 11:40' } });
  assert.deepEqual(exact.report.submissions.map((s) => s.floor), [22]);
  assert.equal(exact.report.results.length, 0);

  const combined = await analyzeSample({ query: { floorFrom: '40', floorTo: '50', timeFrom: '2025-03-02 08:20', timeTo: '2025-03-02 09:00' } });
  assert.deepEqual(combined.client.calls, [1, 3]);
  assert.deepEqual(combined.report.submissions.map((s) => s.floor), [43, 44, 45, 46, 48, 49, 50]);
  assert.equal(combined.report.stats.validSubmissions, 7);
  assert.equal(combined.report.stats.duplicateSubmissionCount, 0);
  assert.equal(combined.report.results.length, 0);
});

test('配置项：关闭去重、关闭/扩大结果识别、严格模式与自定义正则', async () => {
  const noDedupe = await analyzeSample({ config: { dedupe: false } });
  assert.equal(noDedupe.report.stats.validSubmissions, 45);
  assert.equal(noDedupe.report.stats.duplicateSubmissionCount, 2);
  assert.equal(noDedupe.report.stats.duplicatesDropped, 0);
  assert.deepEqual(noDedupe.report.anomalies.duplicateSubmissions.map((d) => d.dropped), [false, false]);
  assert.equal(noDedupe.report.items.find((i) => i.label === '创可贴').count, 2);
  assert.equal(noDedupe.report.items.find((i) => i.label === '吉他拨片护身符').count, 3);
  assert.equal(noDedupe.report.participants.find((p) => p.name === '高松灯').count, 5);
  assert.equal(noDedupe.report.participants.find((p) => p.name === '高松灯').duplicateCount, 1);
  assert.equal(noDedupe.report.submissions.filter((s) => s.isDuplicate).length, 2);
  assert.equal(noDedupe.report.stats.winnerCount, 4);

  const noResults = await analyzeSample({ config: { resultAuthors: 'none' } });
  assert.equal(noResults.report.results.length, 0);
  assert.equal(noResults.report.stats.resolvedResultCount, 0);
  assert.equal(noResults.report.stats.validSubmissions, 43);
  assert.equal(noResults.report.anomalies.resultHints.length, 0);

  const strict = await analyzeSample({ config: { matchMode: 'strict' } });
  // 严格模式不识别“安价人物：”“安价装备：”等类别写法（15、16、26 楼）
  assert.equal(strict.report.submissions.some((s) => s.floor === 15 || s.floor === 16 || s.floor === 26), false);
  assert.equal(strict.report.stats.validSubmissions, 40);

  const custom = await analyzeSample({ config: { matchMode: 'custom', customPattern: '【候选】(.+)' } });
  assert.deepEqual(custom.report.submissions.map((s) => [s.floor, s.label]), [[27, '猫猫吉祥物']]);
  assert.equal(custom.report.stats.validSubmissions, 1);
  assert.equal(custom.report.meta.config.matchMode, 'custom');
  assert.equal(custom.report.meta.config.customPattern, '【候选】(.+)');
  assert.equal(custom.report.stats.duplicateSubmissionCount, 0);

  await assert.rejects(() => analyzeSample({ config: { matchMode: 'custom', customPattern: '[' } }), (error) => error.code === 'INVALID_CONFIG' && error.details.field === 'customPattern');
  await assert.rejects(() => analyzeSample({ config: { maxPages: 3 } }), (error) => error.code === 'MAX_PAGES' && error.details.pages === 4);
  const maxOk = await analyzeSample({ query: { floorFrom: '40', floorTo: '59' }, config: { maxPages: 1 } });
  assert.deepEqual(maxOk.client.calls, [1, 3]);
});

test('主楼开关、楼主 UID 覆盖、结果发布者范围与跨页结果关联', async () => {
  const data = {
    1: makeApiData({
      tid: 555, page: 1, pageSize: 10, totalRows: 30, replies: 29, authorId: 9000, authorName: '原楼主',
      users: { 9000: { uid: 9000, username: '原楼主' }, 8000: { uid: 8000, username: '代班导游' }, 7001: { uid: 7001, username: '甲' } },
      rows: [
        makeRow({ lou: 0, uid: 9000, time: '2025-03-01 10:00', content: '安价：主楼自己的选项<br/>说明' }),
        makeRow({ lou: 1, uid: 7001, time: '2025-03-01 10:01', content: '安价：普通选项' }),
        makeRow({ lou: 2, uid: 7001, time: '2025-03-01 10:02', content: '安价：普通选项' }),
        makeRow({ lou: 3, uid: 7001, time: '2025-03-01 10:03', content: '安价：另一个选项' }),
      ],
    }),
    2: makeApiData({
      tid: 555, page: 2, pageSize: 10, totalRows: 30, replies: 29, authorId: 9000, authorName: '原楼主',
      users: { 9000: { uid: 9000, username: '原楼主' }, 8000: { uid: 8000, username: '代班导游' }, 7001: { uid: 7001, username: '甲' } },
      rows: [
        makeRow({ lou: 10, uid: 8000, time: '2025-03-01 11:00', content: '那么安价骰下<br/>[dice]d2[/dice]<br/>1、普通选项<br/>2、另一个选项' }),
        makeRow({ lou: 11, uid: 7001, time: '2025-03-01 11:01', content: '抽中：普通选项' }),
      ],
    }),
    3: makeApiData({
      tid: 555, page: 3, pageSize: 10, totalRows: 30, replies: 29, authorId: 9000, authorName: '原楼主',
      users: { 9000: { uid: 9000, username: '原楼主' }, 8000: { uid: 8000, username: '代班导游' }, 7001: { uid: 7001, username: '甲' } },
      rows: [
        makeRow({ lou: 20, uid: 8000, time: '2025-03-01 12:00', content: '安价结果：另一个选项' }),
      ],
    }),
  };
  const run = async (config, query = {}) => {
    const client = makeMockClient(data, { tid: 555 });
    const report = await analyzeThread({ client, query: parseQueryInput({ thread: '555', ...query }), config, now: SAMPLE_NOW });
    return { report, client };
  };

  const normal = await run({});
  // 主楼安价默认计入；同参与者重复被去重
  assert.equal(normal.report.stats.validSubmissions, 3);
  assert.equal(normal.report.submissions[0].floor, 0);
  assert.equal(normal.report.stats.duplicateSubmissionCount, 1);
  assert.equal(normal.report.anomalies.duplicateSubmissions[0].floor, 2);
  // 默认楼主 9000：不解析 8000 发布的候选与结果，但 7001 的显式结果（非楼主）在 host 模式下也不解析
  assert.equal(normal.report.results.length, 0);

  const excludeOp = await run({ includeOp: false });
  assert.equal(excludeOp.report.stats.validSubmissions, 2);
  assert.equal(excludeOp.report.submissions.some((s) => s.floor === 0), false);
  assert.equal(excludeOp.report.stats.skipped.opExcluded, 1);

  const hostOverride = await run({ hostUid: '8000,9000' });
  assert.equal(hostOverride.report.results.length, 2);
  // 10 楼候选池尚未有结果楼（11 楼由 7001 发布，不在结果发布者名单内）
  const poolPending = hostOverride.report.results.find((r) => r.floor === 10);
  assert.equal(poolPending.status, 'unresolved');
  assert.equal(poolPending.winners.length, 0);
  // “安价结果”属于总结型标记，作为独立结果保留，不强行回填此前的候选池
  const standalone = hostOverride.report.results.find((r) => r.floor === 20);
  assert.equal(standalone.kind, 'result');
  assert.equal(standalone.markerType, 'summary');
  assert.deepEqual(standalone.winners.map((w) => w.raw), ['另一个选项']);
  assert.equal(standalone.winners[0].matched, true);
  assert.equal(hostOverride.report.meta.config.hostUidsResolved.join(','), '8000,9000');

  const hostWithCoHost = await run({ hostUid: '8000,7001,9000' });
  const poolLinked = hostWithCoHost.report.results.find((r) => r.floor === 10);
  assert.equal(poolLinked.status, 'resolved');
  assert.equal(poolLinked.linkedFromFloor, 11);
  assert.deepEqual(poolLinked.winners.map((w) => w.raw), ['普通选项']);
  assert.equal(poolLinked.winners[0].matched, true);
  // 20 楼的总结型结果不因候选巧合而回填到 10 楼候选池
  const separate = hostWithCoHost.report.results.find((r) => r.floor === 20);
  assert.equal(separate.kind, 'result');
  assert.equal(hostWithCoHost.report.results.length, 2);

  const allAuthors = await run({ resultAuthors: 'all' });
  assert.equal(allAuthors.report.results.length, 2);
  const poolFromAll = allAuthors.report.results.find((r) => r.floor === 10);
  assert.equal(poolFromAll.status, 'resolved');
  assert.equal(poolFromAll.linkedFromFloor, 11);
  const late = allAuthors.report.results.find((r) => r.floor === 20);
  assert.equal(late.markerType, 'summary');
  assert.equal(late.winners[0].matched, true);

  // 只扫描第 3 页时，无法关联第 2 页的候选池，但显式结果仍成立
  const page3Only = await run({ hostUid: '8000' }, { floorFrom: '20', floorTo: '20' });
  assert.deepEqual(page3Only.report.results.map((r) => r.kind), ['result']);
  assert.equal(page3Only.report.results[0].winners[0].matched, false);
});

test('选择型标记只关联最近一个未解决候选池，避免跨轮误关联', async () => {
  const tid = 561;
  const data = new Map([[1, makeApiData({
    tid, page: 1, pageSize: 20, totalRows: 8, replies: 7, authorId: 9000, authorName: '楼主',
    users: { 9000: { uid: 9000, username: '楼主' }, 1001: { uid: 1001, username: '甲' } },
    rows: [
      makeRow({ lou: 0, uid: 9000, content: '开启安价' }),
      makeRow({ lou: 1, uid: 1001, time: '2025-03-01 10:01', content: '安价：选项A' }),
      makeRow({ lou: 2, uid: 1001, time: '2025-03-01 10:02', content: '安价：选项B' }),
      makeRow({ lou: 3, uid: 1001, time: '2025-03-01 10:03', content: '安价：选项C' }),
      makeRow({ lou: 4, uid: 1001, time: '2025-03-01 10:04', content: '安价：选项D' }),
      makeRow({ lou: 5, uid: 9000, time: '2025-03-01 10:05', content: '第一轮安价骰下\n[dice]d2\n1、选项A\n2、选项B' }),
      makeRow({ lou: 6, uid: 9000, time: '2025-03-01 10:06', content: '第二轮安价骰下\n[dice]d2\n1、选项C\n2、选项D' }),
      makeRow({ lou: 7, uid: 9000, time: '2025-03-01 10:07', content: '抽中：选项A' }),
    ],
  })]]);
  const report = await analyzeThread({ client: makeMockClient(data, { tid }), query: parseQueryInput({ thread: String(tid) }), now: SAMPLE_NOW });
  assert.equal(report.results.length, 3);
  // 最近未解决的候选池是第 6 楼（选项C/D），第 7 楼的“抽中：选项A”不匹配，不能跳过它去关联第 5 楼
  const pool1 = report.results.find((r) => r.floor === 5);
  const pool2 = report.results.find((r) => r.floor === 6);
  const lone = report.results.find((r) => r.floor === 7);
  assert.equal(pool1.status, 'unresolved');
  assert.equal(pool2.status, 'unresolved');
  assert.equal(lone.kind, 'result');
  assert.equal(lone.winners[0].matched, true);
});

test('默认排除非楼主发布的“抽中”标记，避免把读者讨论当成结果', async () => {
  const data = new Map([[1, makeApiData({
    tid: 556, page: 1, totalRows: 4, replies: 3, authorId: 9000, authorName: '楼主',
    users: { 9000: { uid: 9000, username: '楼主' }, 1001: { uid: 1001, username: '读者' } },
    rows: [
      makeRow({ lou: 0, uid: 9000, content: '开启安价' }),
      makeRow({ lou: 1, uid: 1001, content: '安价：选项A' }),
      makeRow({ lou: 2, uid: 1001, content: '抽中：选项A（读者自己猜的）' }),
      makeRow({ lou: 3, uid: 9000, content: '安价结果：选项A' }),
    ],
  })]]);
  const client = makeMockClient(data, { tid: 556 });
  const report = await analyzeThread({ client, query: parseQueryInput({ thread: '556' }), config: {}, now: SAMPLE_NOW });
  assert.equal(report.results.length, 1);
  assert.equal(report.results[0].floor, 3);
  assert.equal(report.results[0].winners[0].matched, true);
  assert.equal(report.anomalies.resultHints.length, 0);
});

test('进度回调、页数上限与取消/错误处理', async () => {
  const phases = [];
  const client = makeMockClient(getSamplePages(), { tid: SAMPLE_TID });
  const report = await analyzeThread({
    client,
    query: parseQueryInput({ thread: String(SAMPLE_TID) }),
    config: {},
    now: SAMPLE_NOW,
    onProgress: (p) => phases.push(p.phase),
  });
  assert.equal(report.stats.validSubmissions, 43);
  assert.equal(phases[0], 'meta');
  assert.ok(phases.includes('fetch'));
  assert.ok(phases.includes('analyze'));
  assert.equal(phases.at(-1), 'done');

  const tooManyClient = makeMockClient(getSamplePages(), { tid: SAMPLE_TID });
  await assert.rejects(
    () => analyzeThread({ client: tooManyClient, query: parseQueryInput({ thread: String(SAMPLE_TID) }), config: { maxPages: 2 } }),
    (error) => error.code === 'MAX_PAGES' && error.details.pages === 4 && error.details.maxPages === 2,
  );
  assert.deepEqual(tooManyClient.calls, [1]);

  // 开始前已取消
  const preAborted = new AbortController();
  preAborted.abort();
  await assert.rejects(
    () => analyzeThread({ client: makeMockClient(getSamplePages(), { tid: SAMPLE_TID }), query: parseQueryInput({ thread: String(SAMPLE_TID) }), signal: preAborted.signal }),
    (error) => error.code === 'ABORTED',
  );

  // 读取中途取消
  const ctrl = new AbortController();
  const abortingClient = makeMockClient(getSamplePages(), {
    tid: SAMPLE_TID,
    onGet: async ({ page }) => {
      if (page === 2) ctrl.abort();
    },
  });
  await assert.rejects(
    () => analyzeThread({ client: abortingClient, query: parseQueryInput({ thread: String(SAMPLE_TID) }), signal: ctrl.signal }),
    (error) => error.code === 'ABORTED',
  );

  // 读取页面失败时向上传递原始错误，不返回半成品
  const failingData = getSamplePages();
  failingData.set(2, new AnjiaError('NETWORK', '模拟网络失败'));
  await assert.rejects(
    () => analyzeThread({ client: makeMockClient(failingData, { tid: SAMPLE_TID }), query: parseQueryInput({ thread: String(SAMPLE_TID) }) }),
    (error) => error.code === 'NETWORK' && /模拟网络失败/u.test(error.message),
  );
});

test('空回复帖、非 20 条分页与仅主楼边界', async () => {
  const emptyThread = new Map([[1, makeApiData({
    tid: 557, page: 1, totalRows: 1, replies: 0, authorId: 9000, authorName: '楼主', rows: [makeRow({ lou: 0, uid: 9000, content: '只是一个没有安价的帖子。' })],
  })]]);
  const emptyReport = await analyzeThread({ client: makeMockClient(emptyThread, { tid: 557 }), query: parseQueryInput({ thread: '557' }), now: SAMPLE_NOW });
  assert.equal(emptyReport.stats.validSubmissions, 0);
  assert.equal(emptyReport.stats.participantCount, 0);
  assert.equal(emptyReport.stats.itemCount, 0);
  assert.equal(emptyReport.stats.totalPages, 1);
  assert.equal(emptyReport.stats.maxFloorCheck, undefined);
  assert.equal(emptyReport.meta.thread.maxFloor, 0);
  assert.equal(emptyReport.anomalies.missingFloors.length, 0);

  // 10 条/页：21 层 → 3 页，按 pageSize=10 规划
  const rows1 = Array.from({ length: 10 }, (_, i) => makeRow({ lou: i, uid: 9000, content: i === 3 ? '安价：每页十层' : `第 ${i} 楼` }));
  const rows2 = Array.from({ length: 10 }, (_, i) => makeRow({ lou: 10 + i, uid: 9001, content: i === 0 ? '安价：每页十层' : `第 ${10 + i} 楼` }));
  const rows3 = [makeRow({ lou: 20, uid: 9000, content: '结尾' })];
  const paged = new Map([
    [1, makeApiData({ tid: 558, page: 1, pageSize: 10, totalRows: 21, replies: 20, authorId: 9000, rows: rows1, users: {} })],
    [2, makeApiData({ tid: 558, page: 2, pageSize: 10, totalRows: 21, replies: 20, authorId: 9000, rows: rows2, users: {} })],
    [3, makeApiData({ tid: 558, page: 3, pageSize: 10, totalRows: 21, replies: 20, authorId: 9000, rows: rows3, users: {} })],
  ]);
  const client = makeMockClient(paged, { tid: 558 });
  const report = await analyzeThread({
    client, query: parseQueryInput({ thread: '558', floorFrom: '10', floorTo: '19' }), config: {}, now: SAMPLE_NOW,
  });
  assert.deepEqual(client.calls, [1, 2]);
  assert.equal(report.meta.thread.pageSize, 10);
  assert.equal(report.meta.thread.totalPages, 3);
  assert.equal(report.stats.scannedReplies, 10);
  assert.equal(report.stats.validSubmissions, 1);
  assert.equal(report.participants[0].name, 'UID:9001');
  assert.match(report.anomalies.notes.join('\n'), /未返回 1 位参与者的用户名/u);
});
