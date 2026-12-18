import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractMarkerWinners,
  parseNumberedCandidates,
  extractResultEvents,
  textsMatch,
  candidateDisplayLabel,
} from '../../src/core/results.js';

test('extractMarkerWinners 识别常见显式结果写法', () => {
  const text = [
    '安价结果：选项A',
    '结果：选项B',
    '开奖：选项C',
    '安价结算：选项D',
    '抽取结果: 选项E',
    '安价结果是 选项F',
    '最终结果为：选项G',
    '抽中：选项H',
    '抽到了：选项I',
    '抽中了：选项I2',
    '最终抽中：选项J',
    'Roll到：选项K',
    '选中：选项L',
    '中选：选项M',
    '1、抽中：1、安价：选项N',
    '抽中：选项O；选项P',
    '抽中：选项Q（3楼）',
  ].join('\n');
  assert.deepEqual(extractMarkerWinners(text).map((w) => w.raw), [
    '选项A', '选项B', '选项C', '选项D', '选项E', '选项F', '选项G', '选项H', '选项I', '选项I2', '选项J',
    '选项K', '选项L', '选项M', '选项N', '选项O', '选项P', '选项Q（3楼）',
  ]);
});

test('extractMarkerWinners 解析标记后的圆点/编号列表并去重', () => {
  const text = [
    '安价结果：',
    '- 选项A',
    '- 选项B',
    '',
    '抽中：',
    '',
    '1、选项C',
    '2、选项D',
    '抽中：选项A',
  ].join('\n');
  assert.deepEqual(extractMarkerWinners(text).map((w) => w.raw), ['选项A', '选项B', '选项C', '选项D']);
});

test('extractMarkerWinners 不把叙述性句子或无关结算当作结果', () => {
  const text = [
    '抽到导游的了说是...不过这只是凑数的。',
    '结果-1，如果投中1的话爱音就要继续单刷了。',
    '这个结果：其实还不错。',
    '结算：本次战斗造成 12 点伤害。',
    '运气不好没有抽到我的轮椅安价导致的。',
    '骰出了 3 点，继续推进剧情。',
    '抽中了某个幸运观众，但这里没有冒号。',
  ].join('\n');
  assert.deepEqual(extractMarkerWinners(text), []);
});

test('parseNumberedCandidates 解析连续编号候选并处理续行/空行/截断', () => {
  const lines = [
    '那么安价骰下。',
    '[dice]d5[/dice]',
    '1、焚决(bangdream版)',
    '2、幽冥音波功',
    '3、内功《璇女心诀》——《太阴一明珏》',
    '乐器扩展:七情曲——素女天音',
    '4、《连三岁小孩都会练的内功，吉他版v1.3》',
    '',
    '5、音魂功',
    '',
    '结算后的感想不应该并入第 5 项。',
  ];
  const got = parseNumberedCandidates(lines, 0);
  assert.equal(got.length, 5);
  assert.deepEqual(got.map((c) => c.index), [1, 2, 3, 4, 5]);
  assert.match(got[2].label, /内功《璇女心诀》.* 乐器扩展:七情曲/u);
  assert.equal(got[4].label, '音魂功');

  // 去掉安价前缀
  const stripped = parseNumberedCandidates(['1. 安价：选项A', '2. 安价: 选项B']);
  assert.deepEqual(stripped.map((c) => c.label), ['选项A', '选项B']);
  // 编号不连续 / 不足两项：不足两项返回空，出现跳号时保留此前连续解析出的前缀
  assert.deepEqual(parseNumberedCandidates(['1、A', '3、B']), []);
  assert.deepEqual(parseNumberedCandidates(['1、A', '后续文字']), []);
  assert.deepEqual(parseNumberedCandidates(['1、A', '2、B', '4、D']).map((c) => c.label), ['A', 'B']);
  // 忽略前面的无关编号，从第一个“1、”开始
  const withLead = parseNumberedCandidates(['2、无关', '说明', '1、A', '2、B']);
  assert.deepEqual(withLead.map((c) => c.label), ['A', 'B']);
});

test('extractResultEvents：骰点候选池、显式结果与未解析提示', () => {
  const pool = extractResultEvents('那么安价骰下。\n[dice]d3[/dice]\n1、选项A\n2、选项B\n3、选项C', { floor: 20 });
  assert.equal(pool.events.length, 1);
  assert.equal(pool.events[0].kind, 'dice');
  assert.equal(pool.events[0].status, 'unresolved');
  assert.equal(pool.events[0].candidates.length, 3);
  assert.equal(pool.events[0].winners.length, 0);
  assert.equal(pool.hints.length, 0);

  const resolved = extractResultEvents('安价骰下\n[dice]d2\n1、选项A\n2、选项B\n抽中：选项B', { floor: 21 });
  assert.equal(resolved.events.length, 1);
  assert.equal(resolved.events[0].status, 'resolved');
  assert.deepEqual(resolved.events[0].winners.map((w) => w.raw), ['选项B']);

  const standalone = extractResultEvents('安价结果：星光舞台通行证；即兴演奏券', { floor: 28 });
  assert.equal(standalone.events.length, 1);
  assert.equal(standalone.events[0].kind, 'result');
  assert.deepEqual(standalone.events[0].winners.map((w) => w.raw), ['星光舞台通行证', '即兴演奏券']);

  const hint = extractResultEvents('安价角色池抽取\n[dice]d30[/dice]\n稍后公布。', { floor: 282 });
  assert.equal(hint.events.length, 0);
  assert.equal(hint.hints.length, 1);
  assert.match(hint.hints[0].reason, /骰点/u);

  const hint2 = extractResultEvents('安价结果如下，稍后更新：\n敬请期待。', { floor: 300 });
  assert.equal(hint2.events.length, 0);
  assert.equal(hint2.hints.length, 1);

  // 与安价无关的普通骰点表不应被当作安价结果
  const unrelated = extractResultEvents('爱音进入高塔的时间段\n[dice]d9[/dice]\n1、早上\n2、中午\n3、晚上', { floor: 1 });
  assert.equal(unrelated.events.length, 0);
  assert.equal(unrelated.hints.length, 0);
});

test('extractResultEvents 支持带编号前缀的标记与空标记后的列表', () => {
  const listed = extractResultEvents('安价结果：\n- 选项A\n- 选项B', { floor: 10 });
  assert.equal(listed.events.length, 1);
  assert.deepEqual(listed.events[0].winners.map((w) => w.raw), ['选项A', '选项B']);
  const prefixed = extractResultEvents('- 最终抽中：选项C', { floor: 11 });
  assert.deepEqual(prefixed.events[0].winners.map((w) => w.raw), ['选项C']);
});

test('textsMatch 保守匹配中选文本与项目', () => {
  assert.equal(textsMatch('抹茶芭菲', '抹茶芭菲'), true);
  assert.equal(textsMatch('抹茶芭菲', '抹茶芭菲\n补充体力的甜点。'), true);
  assert.equal(textsMatch('焚决', '焚决(bangdream版)'), true);
  assert.equal(textsMatch('焚决', '焚决（bangdream版）'), true);
  assert.equal(textsMatch('斗气狼人', '斗气狼人，但狼人变身实际上是粉毛大狗。'), true);
  assert.equal(textsMatch('光之种', '光之种(残缺版)'), true);
  assert.equal(textsMatch('音魂功', '音魂功'), true);
  assert.equal(textsMatch('音魂功X', '音魂功'), true);
  assert.equal(textsMatch('星光舞台通行证', '奖励：星光舞台通行证'), true);
  assert.equal(textsMatch('焚决（3楼）', '焚决'), true);
  // 短词不做宽松包含，避免“爱音”匹配到一切带爱音的选项
  assert.equal(textsMatch('爱音', '爱音兑换了一个成长上限极高的能力'), false);
  assert.equal(textsMatch('抹茶', '特制抹茶拿铁'), false);
  assert.equal(textsMatch('抹茶', '抹茶芭菲'), false);
  assert.equal(textsMatch('', '抹茶芭菲'), false);
  assert.equal(textsMatch('抹茶大福', '抹茶芭菲'), false);
});

test('candidateDisplayLabel 生成简短候选名', () => {
  assert.equal(candidateDisplayLabel({ label: '安价：内功《璇女心诀》\n乐器扩展' }), '内功《璇女心诀》');
  assert.equal(candidateDisplayLabel(null), '');
});
