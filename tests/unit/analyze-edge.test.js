import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeThread } from '../../src/core/analyze.js';
import { parseQueryInput } from '../../src/core/url.js';
import {
  SAMPLE_NOW,
  bj,
  makeApiData,
  makeMockClient,
  makeRow,
} from '../helpers.js';

const EDGE_USERS = {
  1001: { uid: 1001, username: '甲' },
  1002: { uid: 1002, username: 'UID:1002' },
  1003: { uid: 1003, username: '丙' },
  1004: { uid: 1004, username: '丁' },
  1005: { uid: 1005, username: '戊' },
  1006: { uid: 1006, username: '己' },
  1007: { uid: 1007, username: '庚' },
  1008: { uid: 1008, username: '辛' },
  1009: { uid: 1009, username: '壬' },
  1010: { uid: 1010, username: '癸' },
  1011: { uid: 1011, username: '子' },
  1012: { uid: 1012, username: '丑' },
  1013: { uid: 1013, username: '寅' },
  1014: { uid: 1014, username: '卯' },
  9000: { uid: 9000, username: 'UID:9000' },
};

function edgePages() {
  const page1Rows = [
    makeRow({ lou: 0, uid: 9000, time: '2025-03-01 10:00', content: '征集楼：本次安价主题待定。' }),
    makeRow({ lou: 1, uid: 1001, time: '2025-03-01 10:01', content: '安价：正常选项' }),
    makeRow({ lou: 2, uid: 1002, time: null, postdate: null, content: '安价：缺时间的选项' }),
    makeRow({ lou: undefined, pid: 8033, uid: 1003, time: '2025-03-01 10:03', content: '安价：缺楼层的选项' }),
    makeRow({ lou: 4, authorid: null, time: '2025-03-01 10:04', content: '安价：匿名作者选项' }),
    makeRow({ lou: 5, uid: -5, time: '2025-03-01 10:05', content: '安价：负 UID 用户选项' }),
    makeRow({ lou: 6, uid: 1001, time: '2025-03-01 10:06', content: '安价：缺时间的选项' }),
    makeRow({ lou: 7, uid: 1004, time: '2025-03-01 10:07', content: '安价：缺楼层的选项' }),
    makeRow({ lou: 8, uid: 9000, time: '2025-03-01 10:08', content: '说明楼，没有安价。' }),
    makeRow({ lou: 9, uid: 1005, time: '2025-03-01 10:09', content: '安价：正常选项' }),
  ];
  const page2Rows = [
    makeRow({ lou: 10, uid: 1001, time: '2025-03-01 10:10', pid: 8010, content: '安价：正常选项' }),
    // 与 10 楼完全相同的 pid：按传输层重复丢弃
    makeRow({ lou: 10, uid: 1006, time: '2025-03-01 10:10', pid: 8010, content: '安价：重复 pid 的记录不应计入' }),
    makeRow({ lou: 11, uid: 1006, time: '2025-03-01 10:11', content: '普通回复一，没有安价。' }),
    makeRow({ lou: 12, uid: 1007, time: '2025-03-01 10:12', content: '普通回复二，没有安价。' }),
    makeRow({ lou: 13, uid: 1008, time: '2025-03-01 10:13', content: '普通回复三，没有安价。' }),
    // 不同 pid 但楼层号与 10 楼冲突：保留首次读取的 10 楼记录并报告重复
    makeRow({ lou: 10, uid: 1007, time: '2025-03-01 10:13', pid: 8013, content: '安价：重复楼层的记录不应计入' }),
    makeRow({ lou: 14, uid: 1008, time: '2025-03-01 10:14', content: '安价：正常选项' }),
    makeRow({ lou: 15, uid: 1009, time: '2025-03-01 10:15', content: '安价：正常选项' }),
    makeRow({ lou: 16, uid: 1010, time: '2025-03-01 10:16', content: '安价：缺楼层的选项' }),
    makeRow({ lou: 17, uid: 1011, time: '2025-03-01 10:17', content: '安价：选项？<br/>[quote]安价：引用里的不算[/quote]' }),
    makeRow({ lou: 18, uid: 1012, time: '2025-03-01 10:18', content: '安价：<br/>[img]./x.jpg[/img]<br/>安价：图片之后的有效选项' }),
    makeRow({ lou: 19, uid: 1013, time: '2025-03-01 10:19', content: '安价：正常选项' }),
  ];
  const page3Rows = [
    makeRow({ lou: 20, uid: 1014, time: '2025-03-01 10:20', content: '安价：正常选项' }),
  ];
  const common = { tid: 559, pageSize: 10, totalRows: 21, replies: 20, authorId: 9000, authorName: '原楼主', users: EDGE_USERS };
  return new Map([
    [1, makeApiData({ ...common, page: 1, rows: page1Rows })],
    [2, makeApiData({ ...common, page: 2, rows: page2Rows })],
    [3, makeApiData({ ...common, page: 3, rows: page3Rows })],
  ]);
}

async function runEdge(query = {}, config = {}) {
  const client = makeMockClient(edgePages(), { tid: 559 });
  const report = await analyzeThread({
    client,
    query: parseQueryInput({ thread: '559', ...query }),
    config,
    now: SAMPLE_NOW,
  });
  return { report, client };
}

test('异常综合帖：重复读取、缺失作者/时间/楼层、占位与未名用户', async () => {
  const { report, client } = await runEdge();
  assert.deepEqual(client.calls, [1, 2, 3]);

  assert.equal(report.stats.fetchedReplies, 21);
  assert.equal(report.stats.scannedReplies, 21);
  assert.equal(report.stats.validSubmissions, 15);
  assert.equal(report.stats.participantCount, 14);
  assert.equal(report.stats.itemCount, 7);
  assert.equal(report.stats.duplicateSubmissionCount, 1);
  assert.equal(report.stats.duplicatesDropped, 1);
  assert.equal(report.stats.invalidSubmissionCount, 1);
  assert.equal(report.stats.missingFloorCount, 1);
  assert.deepEqual(report.anomalies.missingFloors, [3]);

  // 传输层重复记录被丢弃并说明原因
  // 观察楼层：0,1,2,4..20（3 楼缺失）；10 楼冲突记录与重复 pid 被丢弃且不产生新缺口
  assert.equal(report.anomalies.duplicateRecords.length, 2);
  assert.match(report.anomalies.duplicateRecords[0].reason, /回复 ID/u);
  assert.match(report.anomalies.duplicateRecords[1].reason, /楼层号/u);
  assert.equal(report.submissions.some((s) => s.content.includes('不应计入')), false);

  // 内容重复按“同一参与者 + 同一项目”判定
  assert.equal(report.anomalies.duplicateSubmissions.length, 1);
  assert.equal(report.anomalies.duplicateSubmissions[0].floor, 10);
  assert.equal(report.anomalies.duplicateSubmissions[0].duplicateOfFloor, 1);
  assert.equal(report.anomalies.duplicateSubmissions[0].dropped, true);

  // 无效/占位与同楼多触发（一个无效、一个有效）
  assert.deepEqual(report.anomalies.invalidSubmissions.map((i) => [i.floor, i.reason, i.participantName]), [[18, '内容为空', '丑']]);
  assert.ok(report.submissions.some((s) => s.floor === 18 && s.label === '图片之后的有效选项'));
  assert.ok(report.submissions.some((s) => s.floor === 17 && s.label === '选项？' && !s.content.includes('引用里')));

  // 缺失信息：保留并标注，而不是静默丢失
  assert.equal(report.anomalies.missingTime.length, 1);
  assert.equal(report.anomalies.missingTime[0].floor, 2);
  assert.equal(report.anomalies.missingTime[0].skipped, false);
  assert.match(report.anomalies.missingTime[0].reason, /已保留/u);
  const timeMissing = report.submissions.find((s) => s.floor === 2);
  assert.equal(timeMissing.timeText, '时间缺失');
  assert.equal(timeMissing.timeMissing, true);

  assert.equal(report.anomalies.missingFloor.length, 1);
  assert.equal(report.anomalies.missingFloor[0].floor, null);
  assert.equal(report.anomalies.missingFloor[0].skipped, false);
  assert.equal(report.anomalies.missingFloor[0].participantName, '丙');
  assert.ok(report.submissions.some((s) => s.floor === null && s.label === '缺楼层的选项'));

  assert.equal(report.anomalies.missingAuthor.length, 1);
  assert.equal(report.anomalies.missingAuthor[0].floor, 4);
  assert.equal(report.participants.find((p) => p.name === '未知用户').count, 1);
  assert.equal(report.participants.find((p) => p.name === '匿名用户-5').count, 1);

  // 占位用户名：以 UID 显示并给出提示
  const uidP = report.participants.find((p) => p.name === 'UID:1002');
  assert.equal(uidP.count, 1);
  assert.equal(uidP.nameUnresolved, true);
  assert.match(report.anomalies.notes.join('\n'), /未返回 1 位参与者的用户名/u);
  // 楼主回帖会回退使用帖子作者名，而不是 UID:9000
  const hostAnomalyNames = report.anomalies.missingTime.concat(report.anomalies.missingAuthor).map((x) => x.participantName);
  assert.equal(hostAnomalyNames.includes('原楼主'), false);

  // 项目聚合
  const normal = report.items.find((i) => i.label === '正常选项');
  assert.equal(normal.count, 6);
  assert.equal(report.items.find((i) => i.label === '缺楼层的选项').count, 3);
  assert.equal(report.items.find((i) => i.label === '缺时间的选项').count, 2);
  assert.equal(report.participants.find((p) => p.name === '甲').count, 2);
  assert.equal(report.participants.find((p) => p.name === '甲').duplicateCount, 1);
});

test('楼层筛选：跳过缺楼层记录并记录原因；范围外极短边界', async () => {
  const { report, client } = await runEdge({ floorFrom: '1', floorTo: '20' });
  assert.equal(report.stats.scannedReplies, 19);
  assert.equal(report.stats.validSubmissions, 14);
  // 缺失楼层筛选：缺楼层的记录被跳过（skipped=true），与无楼层筛选时保留不同
  assert.equal(report.anomalies.missingFloor.length, 1);
  assert.equal(report.anomalies.missingFloor[0].skipped, true);
  assert.match(report.anomalies.missingFloor[0].reason, /已跳过/u);
  assert.equal(report.stats.skipped.missingFloor, 1);
  assert.equal(report.submissions.some((s) => s.floor === null), false);
  assert.equal(report.submissions.some((s) => s.floor === 0), false);
  assert.equal(report.stats.fetchedReplies, 21);
  assert.deepEqual(client.calls, [1, 2, 3]);

  const opOnly = await runEdge({ floorFrom: '0', floorTo: '0' });
  assert.equal(opOnly.report.stats.scannedReplies, 1);
  assert.equal(opOnly.report.results.length, 0);
  // 只扫描第 1 页（0–9 楼）；10 楼及后续不参与
  assert.deepEqual(opOnly.client.calls, [1]);
});

test('时间筛选：缺失时间的安价被跳过并单独提示，闭区间包含结束分钟', async () => {
  const { report, client } = await runEdge({ timeFrom: '2025-03-01 10:02', timeTo: '2025-03-01 10:05' });
  assert.deepEqual(client.calls, [1, 2, 3]);
  assert.equal(report.stats.scannedReplies, 3);
  assert.equal(report.stats.validSubmissions, 3);
  assert.deepEqual(report.submissions.map((s) => s.floor).sort(), [4, 5, null].sort());
  assert.equal(report.anomalies.missingTime.length, 1);
  assert.equal(report.anomalies.missingTime[0].skipped, true);
  assert.equal(report.anomalies.missingTime[0].floor, 2);
  assert.equal(report.stats.skipped.missingTime, 1);
  assert.equal(report.submissions.some((s) => s.floor === 2), false);

  // 若范围不含 10:03 的缺楼层记录，则不会计入
  const narrow = await runEdge({ timeFrom: '2025-03-01 10:04', timeTo: '2025-03-01 10:05' });
  assert.deepEqual(narrow.report.submissions.map((s) => s.floor).sort(), [4, 5]);
  assert.equal(narrow.report.anomalies.missingFloor.length, 0);
});

test('跨页结果关联：后一页的“抽中”标记可回填前一页的候选池', async () => {
  const tid = 560;
  const users = { 9000: { uid: 9000, username: '楼主' } };
  const data = new Map([
    [1, makeApiData({
      tid, page: 1, pageSize: 10, totalRows: 12, replies: 11, authorId: 9000, authorName: '楼主', users,
      rows: [
        makeRow({ lou: 0, uid: 9000, time: '2025-03-01 09:00', content: '征集楼' }),
        makeRow({ lou: 1, uid: 1001, time: '2025-03-01 09:01', content: '安价：选项A' }),
        makeRow({ lou: 2, uid: 1002, time: '2025-03-01 09:02', content: '安价：选项B' }),
        makeRow({ lou: 9, uid: 9000, time: '2025-03-01 09:30', content: '安价骰下\n[dice]d2[/dice]\n1、选项A\n2、选项B' }),
      ],
    })],
    [2, makeApiData({
      tid, page: 2, pageSize: 10, totalRows: 12, replies: 11, authorId: 9000, authorName: '楼主', users,
      rows: maxRows(tid, users),
    })],
  ]);
  function maxRows(t, u) {
    return [makeRow({ lou: 10, uid: 9000, time: '2025-03-01 09:35', content: '抽中：选项B' })].map((r) => ({ ...r, tid: t }));
  }
  const client = makeMockClient(data, { tid });
  const report = await analyzeThread({ client, query: parseQueryInput({ thread: String(tid) }), config: {}, now: SAMPLE_NOW });
  assert.deepEqual(client.calls, [1, 2]);
  assert.equal(report.results.length, 1);
  assert.equal(report.results[0].floor, 9);
  assert.equal(report.results[0].status, 'resolved');
  assert.equal(report.results[0].linkedFromFloor, 10);
  assert.equal(report.results[0].winners[0].raw, '选项B');
  assert.equal(report.results[0].winners[0].matched, true);
  assert.equal(report.items.find((i) => i.label === '选项B').won, true);
  assert.equal(report.items.find((i) => i.label === '选项A').won, false);
  void bj;
});
