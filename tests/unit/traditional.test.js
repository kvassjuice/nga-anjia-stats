import assert from 'node:assert/strict';
import test from 'node:test';

import { analyzeThread, parseQueryInput } from '../../src/core/index.js';
import { cleanUbbToText, extractOptionTitle, makeLabel, normalizeContentKey } from '../../src/core/text.js';
import { extractAnjiaFromText } from '../../src/core/triggers.js';
import { extractResultEvents, textsMatch } from '../../src/core/results.js';
import { extractWeightVoteLines, parseWeightAnnotations } from '../../src/core/weights.js';
import { normalizeDetection } from '../../src/core/variants.js';
import { makeApiData, makeMockClient, makeRow } from '../helpers.js';

test('normalizeDetection：繁体→简体、全角→半角、冒号变体，且保持长度不变', () => {
  assert.equal(normalizeDetection('安價：聖光護盾（權重２）'), '安价:圣光护盾(权重2)');
  assert.equal(normalizeDetection('安價﹕Ａ１'), '安价:A1');
  assert.equal(normalizeDetection('安價∶聖光'), '安价:圣光');
  assert.equal(normalizeDetection('安價︰聖光'), '安价:圣光');
  assert.equal(normalizeDetection('安価：お得'), '安价:お得');
  const samples = ['安價：聖光護盾（權重２）', '測試\u3000全形', '簡体与繁體混用'];
  for (const s of samples) assert.equal(normalizeDetection(s).length, s.length, s);
});

test('繁简/全半角/零宽字符的安价触发都能识别，且展示保留原文', () => {
  const cases = [
    ['安價：聖光護盾', '聖光護盾', 'colon'],
    ['安價:聖光護盾', '聖光護盾', 'colon'],
    ['安價﹕聖光護盾', '聖光護盾', 'colon'],
    ['安價１：豐川清告', '豐川清告', 'slot'],
    ['安價—預言：預言內容甲', '預言內容甲', 'label'],
    ['魔藥學教授安價：山吹沙綾', '山吹沙綾', 'colon'],
    ['安價武器：共鳴音叉', '共鳴音叉', 'category'],
    ['安價武器和道具：爆炸結晶手雷', '爆炸結晶手雷', 'category'],
    ['安價副本1：JOJO的奇妙冒險', 'JOJO的奇妙冒險', 'slot'],
    ['安價特典：超級草藥學親和', '超級草藥學親和', 'special'],
    ['第一個安價：豐川清告', '豐川清告', 'colon'],
    ['強化兌換安價:共鳴音叉', '共鳴音叉', 'colon'],
    ['1、安價：聖光護盾', '聖光護盾', 'colon'],
    ['安價：\n１、聖光護盾', '聖光護盾', 'colon'],
  ];
  for (const [input, expectedLabel, expectedTrigger] of cases) {
    const result = extractAnjiaFromText(cleanUbbToText(input), { matchMode: 'standard' });
    assert.equal(result.items.length, 1, input);
    assert.equal(result.items[0].label, expectedLabel, input);
    assert.equal(result.items[0].trigger, expectedTrigger, input);
    assert.equal(result.invalid.length, 0, `${input} 不应产生重复/无效记录`);
  }

  // 零宽字符、软连字符、BOM 夹在触发词中间也能识别
  for (const raw of ['安\u200b價：聖光護盾', '安\u00ad價：聖光護盾', '安\u2060價：聖光護盾', '安\ufeff價：聖光護盾']) {
    const result = extractAnjiaFromText(cleanUbbToText(raw), {});
    assert.deepEqual(result.items.map((i) => i.content), ['聖光護盾'], JSON.stringify(raw));
  }
  // 日文新字体“安価”混用
  assert.deepEqual(extractAnjiaFromText('安価：聖光護盾', {}).items.map((i) => i.content), ['聖光護盾']);
});

test('繁体征集/结算/占位文案不会被误判为安价', () => {
  for (const noise of [
    '安價要求：可以是hp原生的神奇生物',
    '安價截止時間：12月20日16點',
    '安價結果可能視情況作不同程度的修改。',
    '這次安價主題：接下來要兌換什麼？',
    '我在想安價：這個寫法算不算？',
  ]) {
    const r = extractAnjiaFromText(cleanUbbToText(noise), {});
    assert.equal(r.items.length, 0, noise);
  }
  for (const placeholder of ['安價：待補充', '安價：佔樓', '安價：？', '安價：無']) {
    const r = extractAnjiaFromText(cleanUbbToText(placeholder), {});
    assert.equal(r.items.length, 0, placeholder);
    assert.equal(r.invalid.length, 1, placeholder);
  }
});

test('繁体标题行“名稱：”与简繁项目键归并', () => {
  assert.equal(extractOptionTitle('名稱：聖光護盾\n介紹：抵擋一次攻擊'), '聖光護盾');
  assert.equal(makeLabel('名字：火焰魔法'), '火焰魔法');
  assert.equal(normalizeContentKey('聖光護盾！'), normalizeContentKey('圣光护盾'));
  assert.equal(textsMatch('聖光護盾', '圣光护盾'), true);
  assert.equal(textsMatch('圣光护盾', '聖光護盾'), true);
});

test('繁体权重标注与加权票', () => {
  assert.deepEqual(
    (({ content, weight, markers }) => ({ content, weight, raw: markers[0]?.raw }))(parseWeightAnnotations('聖光護盾（權重２）')),
    { content: '聖光護盾', weight: 2, raw: '（權重２）' },
  );
  assert.equal(parseWeightAnnotations('鋼魔杖 權重+1').weight, 2);
  assert.equal(parseWeightAnnotations('火焰魔法\n權重×2').weight, 2);
  const double = parseWeightAnnotations('火焰魔法 ２倍權重');
  assert.equal(double.weight, 2);
  assert.equal(double.content, '火焰魔法');

  const bare = extractWeightVoteLines('加權');
  assert.equal(bare.votes[0].weight, 1);
  assert.equal(bare.votes[0].targetText, null);
  assert.equal(bare.remainingText, '');

  const colon = extractWeightVoteLines('加權：聖光護盾');
  assert.equal(colon.votes[0].targetText, '聖光護盾');
  assert.equal(colon.votes[0].raw, '加權：聖光護盾');

  const prefix = extractWeightVoteLines('給聖光護盾加權+2');
  assert.equal(prefix.votes[0].targetText, '聖光護盾');
  assert.equal(prefix.votes[0].weight, 2);

  const suffix = extractWeightVoteLines('聖光護盾 加權 +2');
  assert.equal(suffix.votes[0].targetText, '聖光護盾');
  assert.equal(suffix.votes[0].weight, 2);
});

test('繁体结果标记与中选文本匹配', () => {
  const summary = extractResultEvents(cleanUbbToText('安價結果：聖光護盾'), { floor: 10 });
  assert.equal(summary.events.length, 1);
  assert.equal(summary.events[0].winners[0].raw, '聖光護盾');

  const listed = extractResultEvents(cleanUbbToText('安價結果：\n１. 聖光護盾\n２. 火焰魔法'), { floor: 11 });
  assert.equal(listed.events.length, 1);
  assert.deepEqual(listed.events[0].winners.map((w) => w.raw), ['聖光護盾', '火焰魔法']);

  const selected = extractResultEvents(cleanUbbToText('抽中：聖光護盾'), { floor: 12 });
  assert.equal(selected.events[0].markerType, 'selection');
  assert.equal(selected.events[0].winners[0].raw, '聖光護盾');

  // “安價結果可能視情況修改”不是结算
  const future = extractResultEvents(cleanUbbToText('安價結果可能視情況修改。'), { floor: 13 });
  assert.equal(future.events.length, 0);
  assert.equal(future.hints.length, 0);
});

test('集成：繁体/简体混用的提交、重复去重、加权票与结果命中', async () => {
  const HOST_UID = 9000;
  const rows = [
    makeRow({ lou: 1, pid: 8000001, uid: HOST_UID, time: '2026-12-20 10:00', content: '[b]抽中：圣光护盾[/b]' }),
    makeRow({ lou: 2, pid: 8000002, uid: 1001, time: '2026-12-20 10:01', content: '安價：聖光護盾' }),
    makeRow({ lou: 3, pid: 8000003, uid: 1002, time: '2026-12-20 10:02', content: '安价：圣光护盾' }),
    makeRow({ lou: 4, pid: 8000004, uid: 1001, time: '2026-12-20 10:03', content: '安价：圣光护盾' }),
    makeRow({ lou: 5, pid: 8000005, uid: 1003, time: '2026-12-20 10:04', content: '安價：火焰魔法（權重2）' }),
    makeRow({ lou: 6, pid: 8000006, uid: 1004, time: '2026-12-20 10:05', content: '加權：聖光護盾' }),
    makeRow({ lou: 7, pid: 8000007, uid: 1005, time: '2026-12-20 10:06', content: '安價：鋼魔杖 權重+1' }),
  ];
  const users = Object.fromEntries(rows.map((r) => [r.authorid, { uid: r.authorid, username: `U${r.authorid}` }]));
  const page = makeApiData({
    tid: 48000001, page: 1, rows, users, authorId: HOST_UID, authorName: '樓主',
    pageSize: 100, title: '繁體安價回歸帖', replies: 7,
  });
  const client = makeMockClient([page], { tid: 48000001 });
  const report = await analyzeThread({
    client,
    query: parseQueryInput({ thread: '48000001' }),
    config: {},
  });

  assert.equal(report.stats.validSubmissions, 4);
  assert.deepEqual(report.submissions.map((s) => s.floor), [2, 3, 5, 7]);
  assert.equal(report.submissions[0].label, '聖光護盾', '展示保留繁体原文');
  assert.equal(report.stats.duplicateSubmissionCount, 1);
  assert.equal(report.anomalies.duplicateSubmissions[0].floor, 4);
  assert.equal(report.anomalies.duplicateSubmissions[0].duplicateOfFloor, 2);
  assert.deepEqual(report.anomalies.invalidSubmissions, []);

  assert.equal(report.stats.itemCount, 3);
  assert.equal(report.items[0].label, '聖光護盾');
  assert.equal(report.items[0].count, 2, '繁简写法视为同一项目');
  assert.equal(report.items[0].baseWeight, 2);
  assert.equal(report.items[0].weightBonus, 1);
  assert.equal(report.items[0].weight, 3);
  assert.equal(report.items[0].won, true);
  assert.equal(report.items[0].weightVotes[0].targetText, '聖光護盾');

  const fire = report.items.find((i) => i.key === '火焰魔法');
  assert.equal(fire.weight, 2);
  const staff = report.items.find((i) => i.key === '钢魔杖');
  assert.equal(staff.label, '鋼魔杖');
  assert.equal(staff.weight, 2);

  assert.equal(report.stats.weightVoteCount, 1);
  assert.equal(report.stats.weightVotesApplied, 1);
  assert.equal(report.stats.weightVotesUnresolved, 0);
  assert.equal(report.stats.resultEventCount, 1);
  assert.equal(report.results[0].winners[0].raw, '圣光护盾');
  assert.equal(report.results[0].winners[0].matched, true);
  assert.equal(report.results[0].winners[0].matches[0].itemLabel, '聖光護盾');
});
