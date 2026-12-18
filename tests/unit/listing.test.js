import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSample, analyzeWeightedSample } from '../helpers.js';
import { buildSlotList, renderSlotList, MAX_SLOT_ENTRIES } from '../../src/core/listing.js';
import { renderMarkdown } from '../../src/core/report.js';

test('编号列表（未加权样本帖）：每条有效安价一行，按楼层/时间顺序编号，可直接复制', async () => {
  const { report } = await analyzeSample();
  const list = report.slotList;
  assert.equal(list.total, 43);
  assert.equal(list.totalBeforeTruncation, 43);
  assert.equal(list.truncated, false);
  assert.equal(list.roundedFractionalWeights, false);
  assert.equal(list.entries.length, 43);
  const text = renderSlotList(list);
  const lines = text.split('\n');
  assert.equal(lines.length, 43);
  lines.forEach((line, idx) => {
    assert.ok(line.startsWith(`${idx + 1}`), `第 ${idx + 1} 行应以序号开头：${line}`);
    assert.ok(line.length > String(idx + 1).length, '序号后应紧跟项目名');
  });
  assert.deepEqual(lines.slice(0, 6), ['1吉他拨片护身符', '2抹茶芭菲', '3吉他拨片护身符', '4贝斯手特调红茶', '5抹茶芭菲', '6创可贴']);
  // 不同参与者提交同一项目（吉他拨片护身符 第 2、4 楼）各自保留一行，按时间顺序排列
  assert.equal(lines.filter((l) => l.endsWith('吉他拨片护身符')).length, 2);
  // 与明细列表楼层顺序一致
  const floors = list.entries.map((e) => e.floor);
  assert.deepEqual(floors, floors.slice().sort((a, b) => a - b));
  assert.equal(list.entries[0].source, 'submission');
  assert.equal(list.entries[0].itemIndex, report.submissions[0].itemIndex);
  assert.equal(list.entries[0].label, report.submissions[0].label);

  // Markdown 报告内嵌可直接复制的列表代码块
  const md = renderMarkdown(report);
  assert.ok(md.includes('## 安价列表（按时间顺序，可直接复制）'));
  assert.ok(md.includes('```text\n1吉他拨片护身符\n2抹茶芭菲\n'));
});

test('编号列表（加权样本帖）：基础权重与加权票按时间位置展开为名额', async () => {
  const { report } = await analyzeWeightedSample();
  const list = report.slotList;
  assert.equal(list.total, 21); // 基础权重 14 个名额 + 7 条已计入加权票
  assert.equal(list.roundedFractionalWeights, true); // 雷鸣长枪 权重 1.5 四舍五入为 2
  assert.equal(list.truncated, false);
  const lines = renderSlotList(list).split('\n');
  assert.equal(lines.length, 21);
  assert.deepEqual(lines.slice(0, 5), ['1圣光护盾', '2圣光护盾', '3圣光护盾', '4暗影匕首', '5暗影匕首']);
  assert.equal(lines[9], '10冰霜法阵');
  assert.equal(lines[10], '11暗影匕首'); // 第 6 楼“安价1：加权”→ 暗影匕首 +1（同楼新安价之后）
  assert.equal(lines[11], '12雷霆战锤'); // 第 7 楼“雷霆战锤加权”
  assert.equal(lines[12], '13圣光护盾'); // 第 8 楼“加权：圣光护盾”
  assert.deepEqual(lines.slice(19), ['20雷鸣长枪', '21雷鸣长枪']);
  const submissionSlots = list.entries.filter((e) => e.source === 'submission').length;
  const voteSlots = list.entries.filter((e) => e.source === 'vote').length;
  assert.equal(submissionSlots, 14);
  assert.equal(voteSlots, 7);
  // 第 6 楼权重 2 的安价占两个名额（slotNo 1、2）
  const thunder = list.entries.filter((e) => e.label === '雷霆战锤' && e.source === 'submission');
  assert.deepEqual(thunder.map((e) => [e.index, e.slotNo, e.weight]), [[8, 1, 2], [9, 2, 2]]);
  // 第 15 楼自加权票也计入名额并带标记
  const selfVote = list.entries.find((e) => e.source === 'vote' && e.floor === 15);
  assert.equal(selfVote.label, '圣光护盾');
  assert.equal(selfVote.selfWeight, true);

  const md = renderMarkdown(report);
  assert.ok(md.includes('已按权重展开'));
  assert.ok(md.includes('小数权重按四舍五入展开为整数名额'));
  assert.ok(md.includes('21雷鸣长枪'));
});

test('编号列表：重复加权票在关闭去重后也占名额；超长列表安全截断', async () => {
  const dedupeOff = await analyzeWeightedSample({ config: { dedupe: false } });
  assert.equal(dedupeOff.report.slotList.total, 22); // 重复的第 16 楼加权票保留并计 1 个名额
  const dupSlot = dedupeOff.report.slotList.entries.find((e) => e.source === 'vote' && e.floor === 16);
  assert.equal(dupSlot.label, '圣光护盾');
  assert.equal(dupSlot.isDuplicateVote, true);

  const items = [{
    key: 'k', index: 1, label: '超长选项',
    weightVotes: [{ floor: 2, pid: 2, page: 1, postTs: 1, timeText: '', participantName: '投票者', weight: 6000, selfWeight: false }],
  }];
  const submissions = [{ label: '超长选项', itemIndex: 1, floor: 1, pid: 1, page: 1, postTs: 1, timeText: '', participantName: '提交者', weight: 1 }];
  const big = buildSlotList({ items, submissions });
  assert.equal(big.truncated, true);
  assert.equal(big.total, MAX_SLOT_ENTRIES);
  assert.equal(big.totalBeforeTruncation, 6001);
  assert.equal(big.entries.length, MAX_SLOT_ENTRIES);
  assert.equal(big.entries[MAX_SLOT_ENTRIES - 1].index, MAX_SLOT_ENTRIES);
  const md = renderMarkdown({
    meta: {
      generator: 'test', generatedAt: '2026-12-18T21:30:00+08:00',
      query: { scope: { floorText: '全部楼层', timeText: '不限时间', timezone: '北京时间（UTC+8）' } },
      thread: { tid: 1, title: 't', url: 'https://bbs.nga.cn/read.php?tid=1' },
      timeRangeActual: { fromText: '—', toText: '—' },
      scan: { pagesUsed: [1], stoppedByTime: false, pageLimitReached: false, pagesScanned: 1, totalPages: 1, pagesFetched: 1, maxPages: 800 },
      config: { dedupe: true, includeOp: true, weighting: true, matchMode: 'standard', resultAuthors: 'host', hostUidsResolved: [] },
    },
    stats: {
      validSubmissions: 1, participantCount: 1, itemCount: 1, resultEventCount: 0, resolvedResultCount: 0,
      unresolvedResultCount: 0, matchedWinnerCount: 0, winnerCount: 0, duplicateSubmissionCount: 0, duplicatesDropped: 0,
      invalidSubmissionCount: 0, missingFloorCount: 0, pagesScanned: 1, totalPages: 1, pagesFetched: 1, scannedReplies: 1,
      weightingActive: true, weightedSubmissionCount: 0, baseWeightExtra: 0, weightVoteCount: 1, weightVotePostCount: 1,
      weightVotesApplied: 1, weightBonusTotal: 6000, weightVotesDropped: 0, weightVotesUnresolved: 0, weightTotal: 6001,
    },
    participants: [], items: [], results: [], submissions: [], slotList: big,
    anomalies: { duplicateSubmissions: [], invalidSubmissions: [], missingFloors: [], missingFloorRanges: [], duplicateRecords: [], missingTime: [], missingFloor: [], missingAuthor: [], resultHints: [], notes: [] },
  });
  assert.ok(md.includes('列表过长'));
  assert.equal(md.includes('undefined'), false);
});
