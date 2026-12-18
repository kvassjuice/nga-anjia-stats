import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeThread, parseQueryInput, renderMarkdown } from '../../src/core/index.js';
import { createNodeClient } from '../../src/adapter/node-client.js';

const LIVE = process.env.NGA_LIVE === '1';
const skip = LIVE ? false : '只读真实帖子测试默认跳过；设置 NGA_LIVE=1 运行（npm run test:live）';

function liveClient() {
  return createNodeClient({ requestDelayMs: 350, timeoutMs: 25000, retries: 2 });
}

test('真实帖 43408629：第 21–59 楼识别提交、过滤噪声并收集两个骰点候选池', { skip }, async () => {
  const client = liveClient();
  const report = await analyzeThread({
    client,
    query: parseQueryInput({ thread: 'https://bbs.nga.cn/read.php?tid=43408629&page=94', floorFrom: '21', floorTo: '59' }),
    config: { requestDelayMs: 350 },
  });
  assert.equal(report.meta.thread.tid, 43408629);
  assert.match(report.meta.thread.title, /千早爱音和伙伴们似乎在挑战高塔/u);
  assert.ok(report.stats.totalPages >= 543);
  assert.equal(report.stats.pagesScanned, 2);
  assert.equal(report.stats.scannedReplies, 39);
  assert.equal(report.stats.validSubmissions, 15);
  assert.equal(report.stats.participantCount, 10);
  assert.equal(report.stats.itemCount, 15);
  assert.equal(report.stats.duplicateSubmissionCount, 0);
  assert.equal(report.stats.invalidSubmissionCount, 0);
  assert.equal(report.stats.missingFloorCount, 0);

  // 15 条有效提交所在的楼层：#46 楼有两个“第 N 个安价”
  const floors = report.submissions.map((s) => s.floor).sort((a, b) => a - b);
  assert.deepEqual(floors, [21, 22, 23, 24, 25, 26, 27, 28, 29, 42, 43, 44, 46, 46, 56]);
  const labels = report.submissions.map((s) => s.label);
  assert.ok(labels.some((l) => l.includes('斗气狼人')));
  assert.ok(labels.some((l) => l.includes('黑光病毒')));
  assert.ok(labels.some((l) => l.includes('焚决')));
  assert.ok(labels.some((l) => l.includes('连三岁小孩都会练的内功')));
  assert.ok(labels.some((l) => l.startsWith('音魂功')));
  assert.ok(labels.some((l) => l.includes('光之种')));

  // 讨论句、征集楼、引用、结算楼都不会被误计为安价提交
  for (const floor of [32, 33, 41, 45, 47, 48, 49, 50, 51]) {
    assert.equal(report.submissions.some((s) => s.floor === floor), false, `第 ${floor} 楼不应计为安价`);
  }
  // 楼主第 21 楼“自己的安价：”会被计入（可用“不统计主楼”关闭）
  assert.equal(report.submissions.some((s) => s.floor === 21 && s.participantName === '路过的宁海'), true);

  // 两个骰点候选池：正文没有明确中选者，脚本不猜测
  assert.equal(report.stats.resultEventCount, 2);
  assert.equal(report.stats.resolvedResultCount, 0);
  assert.equal(report.stats.unresolvedResultCount, 2);
  const pool33 = report.results.find((r) => r.floor === 33);
  const pool48 = report.results.find((r) => r.floor === 48);
  assert.equal(pool33.kind, 'dice');
  assert.equal(pool33.status, 'unresolved');
  assert.equal(pool33.candidates.length, 8);
  assert.equal(pool48.status, 'unresolved');
  assert.equal(pool48.candidates.length, 5);
  assert.ok(pool48.candidates.some((c) => c.label.includes('焚决')));
  assert.ok(pool48.candidates.some((c) => c.label.includes('幽冥音波功')));
  assert.ok(pool48.candidates.some((c) => c.label.includes('音魂功')));

  // 访客模式下 NGA 不返回用户名，应以 UID 显示并提示
  assert.ok(report.participants.some((p) => p.name.startsWith('UID:')));
  assert.match(report.anomalies.notes.join('\n'), /未返回 \d+ 位参与者的用户名/u);
  const md = renderMarkdown(report);
  assert.match(md, /千早爱音和伙伴们似乎在挑战高塔/u);
  assert.match(md, /候选池（8 项）/u);
  assert.match(md, /候选池（5 项）/u);
});

test('真实帖 43684556：示例文本与讨论中的“安价”不被误识别', { skip }, async () => {
  const client = liveClient();
  const report = await analyzeThread({
    client,
    query: parseQueryInput({ thread: '43684556' }),
    config: {},
  });
  assert.equal(report.meta.thread.tid, 43684556);
  assert.match(report.meta.thread.title, /关于安价收集的脚本化/u);
  assert.ok(report.stats.scannedReplies >= 16);
  assert.equal(report.stats.validSubmissions, 0);
  assert.equal(report.stats.invalidSubmissionCount, 0);
  assert.equal(report.stats.resultEventCount, 0);
  assert.equal(report.participants.length, 0);
});

test('真实帖 43408629：第 280–300 楼检测缺失楼层 288 并报告边界', { skip }, async () => {
  const client = liveClient();
  const report = await analyzeThread({
    client,
    query: parseQueryInput({ thread: '43408629', floorFrom: '280', floorTo: '300' }),
    config: {},
  });
  assert.equal(report.stats.pagesScanned, 2);
  assert.equal(report.stats.scannedReplies, 20);
  assert.deepEqual(report.anomalies.missingFloors, [288]);
  assert.equal(report.meta.scan.pagesUsed.join(','), '15,16');
  assert.ok(report.stats.scannedReplies + report.stats.missingFloorCount === 21);
});

test('真实帖 46073217：第 1802–1860 楼识别“安价副本N”槽位与引用/文本加权票', { skip }, async () => {
  const client = createNodeClient({ requestDelayMs: 500, timeoutMs: 25000, retries: 2 });
  const report = await analyzeThread({
    client,
    query: parseQueryInput({ thread: '46073217', floorFrom: '1802', floorTo: '1860' }),
    config: { requestDelayMs: 500 },
  });
  assert.equal(report.meta.thread.tid, 46073217);
  assert.equal(report.stats.pagesScanned, 4);
  assert.ok(report.stats.validSubmissions >= 22);
  assert.equal(report.stats.weightingActive, true);
  assert.ok(report.stats.weightVoteCount >= 5);
  assert.ok(report.stats.weightVotesApplied >= 5);
  assert.equal(report.stats.weightVotesUnresolved, 0);
  assert.ok(report.stats.weightBonusTotal >= 5);
  assert.equal(report.stats.weightTotal, report.stats.validSubmissions + report.stats.baseWeightExtra + report.stats.weightBonusTotal);

  // “安价副本1/2：” 槽位写法与普通“安价：”同样计入
  const labels = report.submissions.map((s) => s.label);
  assert.ok(labels.some((l) => l.includes('JOJO的奇妙冒险2')));
  assert.ok(labels.some((l) => l.includes('明日方舟主线切尔诺伯格')));
  assert.ok(labels.some((l) => l.includes('胆大党')));

  // 5 条加权票：3 条纯加权楼（1826/1836/1837/1839 中的引用加权）+ 1 条文本加权（1859），全部落到对应项目
  const byLabel = new Map(report.items.map((it) => [it.label, it]));
  const find = (needle) => report.items.find((it) => it.label.includes(needle));
  for (const needle of ['咒术回战', 'JOJO的奇妙冒险2', '明日方舟主线切尔诺伯格', '异形1', '忍者杀手》.新琦玉炎上']) {
    const item = find(needle);
    assert.ok(item, `未找到项目：${needle}`);
    assert.ok(item.weight >= 2, `${needle} 应获得至少 +1 加权，实际权重 ${item.weight}`);
    assert.ok(item.weightVotes.length >= 1, `${needle} 应有加权票记录`);
    assert.equal(item.weight, item.baseWeight + item.weightBonus);
  }
  // 同帖“安价1：加权 + 安价2：新安价”混合写法：加权票命中引用楼，新安价另计
  const jojo = find('JOJO的奇妙冒险2');
  assert.equal(jojo.weightVotes.some((v) => v.floor === 1837), true);
  const ninja = find('忍者杀手》.新琦玉炎上');
  assert.equal(ninja.weightVotes.some((v) => v.floor === 1859), true);
  assert.equal(report.anomalies.unresolvedWeightVotes.length, 0);
  void byLabel;
});
