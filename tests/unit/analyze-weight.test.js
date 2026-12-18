import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeWeightedSample, makeApiData, makeMockClient, makeRow, SAMPLE_NOW } from '../helpers.js';
import { analyzeThread } from '../../src/core/analyze.js';
import { parseQueryInput } from '../../src/core/url.js';
import { renderMarkdown, renderCsv, countAnomalies } from '../../src/core/report.js';

test('加权样本帖：基础权重、加权票、排序、参与者与异常统计一致', async () => {
  const { report, client } = await analyzeWeightedSample();
  assert.deepEqual(client.calls, [1, 2]);
  const s = report.stats;
  assert.equal(s.validSubmissions, 9);
  assert.equal(s.participantCount, 8);
  assert.equal(s.itemCount, 5);
  assert.equal(s.invalidSubmissionCount, 1);
  assert.equal(s.weightingEnabled, true);
  assert.equal(s.weightingActive, true);
  assert.equal(s.weightedSubmissionCount, 5);
  assert.equal(s.baseWeightExtra, 4.5);
  assert.equal(s.weightVotePostCount, 12);
  assert.equal(s.weightVoteCount, 12);
  assert.equal(s.weightVotesApplied, 7);
  assert.equal(s.weightVotesDropped, 1);
  assert.equal(s.weightVotesUnresolved, 4);
  assert.equal(s.weightBonusTotal, 7);
  assert.equal(s.weightTotal, 20.5);
  assert.equal(s.weightVoterCount, 7);
  assert.equal(s.selfWeightVoteCount, 1);
  assert.equal(s.skippedWeightVoteCount, 0);

  // 项目按总权重排序；权重 = 基础权重 + 加权票
  assert.deepEqual(
    report.items.map((it) => [it.index, it.label, it.count, it.baseWeight, it.weightBonus, it.weight]),
    [
      [1, '圣光护盾', 4, 6, 5, 11],
      [2, '暗影匕首', 2, 3, 1, 4],
      [3, '雷霆战锤', 1, 2, 1, 3],
      [4, '雷鸣长枪', 1, 1.5, 0, 1.5],
      [5, '冰霜法阵', 1, 1, 0, 1],
    ],
  );
  assert.deepEqual(report.items.map((it) => it.weightShareText), ['53.7%', '19.5%', '14.6%', '7.3%', '4.9%']);
  // 项目合并基于去掉权重标注后的内容：圣光护盾（权重2）与普通“圣光护盾”归为同一项目
  const shield = report.items[0];
  assert.deepEqual(shield.submissions.map((x) => [x.floor, x.weight]), [[1, 2], [2, 1], [9, 1], [13, 2]]);
  assert.equal(shield.weightVotes.length, 5);
  assert.deepEqual(shield.weightVotes.map((v) => [v.floor, v.participantName, v.weight, v.selfWeight]), [
    [4, '高松灯', 1, false],
    [5, '椎名立希', 1, false],
    [8, '八幡海铃', 1, false],
    [14, '牛込里美', 1, false],
    [15, '千早爱音', 1, true],
  ]);

  // 提交者明细：内容已去掉权重标注，基础权重保留
  assert.deepEqual(
    report.submissions.map((x) => [x.floor, x.label, x.weight, x.itemWeight, x.weightSource]),
    [
      [1, '圣光护盾', 2, 11, '（权重2）'],
      [2, '圣光护盾', 1, 11, ''],
      [3, '暗影匕首', 2, 4, '权重+1'],
      [6, '雷霆战锤', 2, 3, '（权重2）'],
      [6, '冰霜法阵', 1, 1, ''],
      [9, '圣光护盾', 1, 11, ''],
      [10, '暗影匕首', 1, 4, ''],
      [13, '圣光护盾', 2, 11, '（权重+1）'],
      [18, '雷鸣长枪', 1.5, 1.5, '权重：1.5'],
    ],
  );
  assert.equal(report.submissions.some((x) => /权重|加权/u.test(x.content)), false);

  // 参与者仍按安价次数排名，同时记录其加权票
  assert.equal(report.participants[0].name, '丰川祥子');
  assert.equal(report.participants[0].count, 2);
  assert.equal(report.participants[0].weightGivenCount, 1);
  assert.equal(report.participants[0].weightGivenTotal, 1);
  const anon = report.participants.find((p) => p.name === '千早爱音');
  assert.equal(anon.weightGivenCount, 1);
  const takamatsu = report.participants.find((p) => p.name === '高松灯');
  assert.equal(takamatsu, undefined, '只加权未提交安价者不进入安价参与者表');

  // 加权投票者（含只投票未提交者）
  assert.deepEqual(
    report.weightVoters.map((v) => v.name).sort(),
    ['三角初华', '丰川祥子', '八幡海铃', '千早爱音', '牛込里美', '椎名立希', '高松灯'].sort(),
  );
  const voterNames = new Map(report.weightVoters.map((v) => [v.name, v]));
  assert.equal(voterNames.get('高松灯').isSubmitter, false);
  assert.equal(voterNames.get('高松灯').count, 1);
  assert.equal(voterNames.get('高松灯').votes[0].itemIndex, 1);
  assert.equal(voterNames.get('千早爱音').votes[0].selfWeight, true);
  assert.equal(voterNames.get('丰川祥子').isSubmitter, true);

  // 异常：无效占位、重复加权票、未解析加权票、自加权
  assert.equal(report.anomalies.invalidSubmissions.length, 1);
  assert.equal(report.anomalies.invalidSubmissions[0].floor, 19);
  assert.equal(report.anomalies.invalidSubmissions[0].reason, '仅包含权重标记');
  assert.equal(report.anomalies.invalidSubmissions[0].content, '权重2');
  assert.equal(report.anomalies.duplicateWeightVotes.length, 1);
  assert.deepEqual(
    (({ floor, participantName, itemLabel, weight, duplicateOfFloor, dropped }) => ({ floor, participantName, itemLabel, weight, duplicateOfFloor, dropped }))(report.anomalies.duplicateWeightVotes[0]),
    { floor: 16, participantName: '高松灯', itemLabel: '圣光护盾', weight: 1, duplicateOfFloor: 4, dropped: true },
  );
  assert.deepEqual(
    report.anomalies.unresolvedWeightVotes.map((v) => [v.floor, v.targetText, v.weight]),
    [
      [11, '雷霆战锤', 2],
      [12, '', 1],
      [17, '不存在的选项', 1],
      [20, '', 1],
    ],
  );
  assert.match(report.anomalies.unresolvedWeightVotes[0].reason, /引用回复中没有找到/u);
  assert.match(report.anomalies.unresolvedWeightVotes[1].reason, /匹配到多个安价项目/u);
  assert.match(report.anomalies.unresolvedWeightVotes[2].reason, /未找到/u);
  assert.match(report.anomalies.unresolvedWeightVotes[3].reason, /未指明加权对象/u);
  assert.equal(report.anomalies.selfWeightVotes.length, 1);
  assert.equal(report.anomalies.selfWeightVotes[0].floor, 15);
  assert.equal(report.anomalies.selfWeightVotes[0].participantName, '千早爱音');
  assert.equal(report.anomalies.selfWeightVotes[0].itemLabel, '圣光护盾');
  assert.ok(report.anomalies.notes.some((n) => /自加权/u.test(n)));
  assert.equal(countAnomalies(report), 7);
});

test('加权：关闭去重时重复加权票保留并计权', async () => {
  const { report } = await analyzeWeightedSample({ config: { dedupe: false } });
  const s = report.stats;
  assert.equal(s.weightVoteCount, 12);
  assert.equal(s.weightVotesApplied, 8);
  assert.equal(s.weightVotesDropped, 0);
  assert.equal(s.weightBonusTotal, 8);
  assert.equal(s.weightTotal, 21.5);
  const shield = report.items[0];
  assert.equal(shield.label, '圣光护盾');
  assert.equal(shield.weight, 12);
  assert.equal(shield.weightVotes.length, 6);
  const dupVote = shield.weightVotes.find((v) => v.floor === 16);
  assert.equal(dupVote.isDuplicate, true);
  assert.equal(dupVote.duplicateOfFloor, 4);
  assert.equal(report.anomalies.duplicateWeightVotes.length, 1);
  assert.equal(report.anomalies.duplicateWeightVotes[0].dropped, false);
});

test('加权：关闭加权解析时忽略加权票与权重标注，并给出说明', async () => {
  const { report } = await analyzeWeightedSample({ config: { weighting: false } });
  const s = report.stats;
  assert.equal(s.weightingEnabled, false);
  assert.equal(s.weightingActive, false);
  assert.equal(s.weightVoteCount, 0);
  assert.equal(s.weightVotesApplied, 0);
  assert.equal(s.weightTotal, s.validSubmissions);
  assert.equal(s.skippedWeightVoteCount, 12);
  assert.equal(report.weightVoters.length, 0);
  assert.equal(report.anomalies.unresolvedWeightVotes.length, 0);
  assert.equal(report.anomalies.duplicateWeightVotes.length, 0);
  assert.ok(report.anomalies.notes.some((n) => /已关闭加权解析/u.test(n)));
  // 标注不再剥离：带标注与不带标注的内容不再自动合并
  assert.equal(report.submissions.some((x) => x.weight !== 1), false);
  assert.ok(report.submissions.some((x) => x.label === '圣光护盾（权重2）'));
});

test('加权：按楼层筛选时，只统计范围内的加权票；引用范围外楼层的加权票记为未解析', async () => {
  const partial = await analyzeWeightedSample({ query: { floorFrom: '1', floorTo: '10' } });
  assert.equal(partial.report.stats.validSubmissions, 7);
  assert.equal(partial.report.stats.participantCount, 6);
  assert.equal(partial.report.stats.weightVoteCount, 5);
  assert.equal(partial.report.stats.weightVotesApplied, 5);
  assert.equal(partial.report.stats.weightVotesUnresolved, 0);
  assert.equal(partial.report.stats.weightTotal, 15);
  assert.deepEqual(partial.report.items.map((it) => [it.label, it.count, it.weight]), [
    ['圣光护盾', 3, 7],
    ['暗影匕首', 2, 4],
    ['雷霆战锤', 1, 3],
    ['冰霜法阵', 1, 1],
  ]);

  const outside = await analyzeWeightedSample({ query: { floorFrom: '11', floorTo: '20' } });
  const os = outside.report.stats;
  assert.equal(os.validSubmissions, 2);
  assert.equal(os.weightVoteCount, 7);
  assert.equal(os.weightVotesApplied, 1);
  assert.equal(os.weightVotesUnresolved, 6);
  assert.equal(os.weightTotal, 4.5);
  assert.deepEqual(outside.report.items.map((it) => [it.label, it.weight, it.weightVotes.length]), [
    ['圣光护盾', 3, 1],
    ['雷鸣长枪', 1.5, 0],
  ]);
  assert.ok(outside.report.anomalies.unresolvedWeightVotes.some((v) => v.floor === 15 && /不在本次统计范围内/u.test(v.reason)));
});

test('加权：结果匹配携带总权重，Markdown / CSV 在有加权时输出加权列与说明', async () => {
  const rows = [
    makeRow({ lou: 0, uid: 9000, time: '2025-03-01 10:00', content: '本轮安价开始。', subject: '加权结果测试帖' }),
    makeRow({ lou: 1, uid: 1001, time: '2025-03-01 10:05', content: '安价：星辉法杖（权重2）' }),
    makeRow({ lou: 2, uid: 1002, time: '2025-03-01 10:06', content: '安价：星辉法杖' }),
    makeRow({ lou: 3, uid: 1003, time: '2025-03-01 10:07', content: '[quote][pid=8000001,12345,1]Reply[/pid] [b]Post by [uid=1001]千早爱音[/uid] (2025-03-01 10:05):[/b]<br/>安价：星辉法杖（权重2）[/quote]<br/>加权+1' }),
    makeRow({ lou: 4, uid: 1004, time: '2025-03-01 10:08', content: '安价：月影披风 权重+1' }),
    makeRow({ lou: 5, uid: 9000, time: '2025-03-01 10:09', content: '抽中：星辉法杖' }),
  ];
  const users = { 1001: { uid: 1001, username: '千早爱音' }, 1002: { uid: 1002, username: '长崎素世' }, 1003: { uid: 1003, username: '要乐奈' }, 1004: { uid: 1004, username: '高松灯' }, 9000: { uid: 9000, username: '导游阿青' } };
  const data = makeApiData({ tid: 12345, page: 1, rows, users, authorId: 9000, authorName: '导游阿青', title: '加权结果测试帖' });
  const client = makeMockClient([data], { tid: 12345 });
  const report = await analyzeThread({
    client,
    query: parseQueryInput({ thread: '12345' }),
    config: {},
    now: SAMPLE_NOW,
  });
  assert.equal(report.stats.validSubmissions, 3);
  assert.equal(report.stats.weightVoteCount, 1);
  assert.equal(report.stats.weightVotesApplied, 1);
  assert.equal(report.stats.weightBonusTotal, 1);
  assert.equal(report.stats.weightTotal, 6);
  assert.equal(report.stats.resultEventCount, 1);
  assert.equal(report.stats.matchedWinnerCount, 1);
  const staff = report.items[0];
  assert.equal(staff.label, '星辉法杖');
  assert.equal(staff.won, true);
  assert.equal(staff.weight, 4);
  assert.equal(report.results[0].winners[0].matches[0].weight, 4);
  assert.equal(report.results[0].winners[0].matches[0].submissions[0].weight, 2);

  const md = renderMarkdown(report);
  assert.match(md, /加权统计/u);
  assert.match(md, /\*\*加权统计\*\*：带权重标注的安价 \*\*2\*\* 条/u);
  assert.match(md, /加权票 \*\*1\*\* 条（来自 1 楼，已计入 1 条，增加权重 \+1/u);
  assert.match(md, /全部项目总权重 \*\*6\*\*/u);
  assert.match(md, /\| 序号 \| 安价项目 \| 次数 \| 总权重 \| 权重构成 \| 参与者（楼层） \| 结果 \|/u);
  assert.match(md, /\| 1 \| 星辉法杖 \| 2 \| 4（66\.7%） \| 基础 3 \+ 加权 \+1（1 票） \|/u);
  assert.match(md, /总权重 4；提交者/u);
  assert.match(md, /加权口径：总权重 = 各条安价的基础权重之和/u);
  assert.match(md, /### 加权投票者（1 人）/u);
  assert.match(md, /### 加权记录（按项目）/u);
  assert.equal(md.includes('undefined'), false);
  assert.equal(md.includes('NaN'), false);

  const csv = renderCsv(report);
  const lines = csv.replace(/^\uFEFF/u, '').split('\r\n');
  assert.deepEqual(lines[0].split(','), ['楼层', '发帖时间', '参与者', 'UID', '是否楼主', '安价项目', '安价内容', '项目出现次数', '是否中选', '是否重复保留', '备注', 'PID', '页码', '链接', '基础权重', '项目总权重', '加权说明']);
  const row1 = lines[1].split(',');
  assert.equal(row1[14], '2');
  assert.equal(row1[15], '4');
  assert.match(lines[0] + lines[1], /要乐奈（第3楼）\+1/u);
});
