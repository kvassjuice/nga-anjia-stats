import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseWeightNumber,
  parseWeightAnnotations,
  extractWeightVoteLines,
  extractQuoteInfo,
  formatWeight,
  roundWeight,
} from '../../src/core/weights.js';
import { extractAnjiaFromText } from '../../src/core/triggers.js';
import { cleanUbbToText } from '../../src/core/text.js';

test('parseWeightNumber：阿拉伯/全角/小数/中文数字与非法值', () => {
  assert.equal(parseWeightNumber('2'), 2);
  assert.equal(parseWeightNumber('２'), 2);
  assert.equal(parseWeightNumber('1.5'), 1.5);
  assert.equal(parseWeightNumber('1．5'), 1.5);
  assert.equal(parseWeightNumber('二'), 2);
  assert.equal(parseWeightNumber('两'), 2);
  assert.equal(parseWeightNumber('十'), 10);
  assert.equal(parseWeightNumber('十二'), 12);
  assert.equal(parseWeightNumber('二十'), 20);
  assert.equal(parseWeightNumber('0'), null);
  assert.equal(parseWeightNumber('-1'), null);
  assert.equal(parseWeightNumber('101'), null);
  assert.equal(parseWeightNumber('abc'), null);
  assert.equal(parseWeightNumber(''), null);
  assert.equal(formatWeight(2), '2');
  assert.equal(formatWeight(1.5), '1.5');
  assert.equal(roundWeight(0.1 + 0.2), 0.3);
});

test('parseWeightAnnotations：括号/行尾/独立行的权重标注与内容清理', () => {
  const cases = [
    ['火焰魔法（权重2）', '火焰魔法', 2],
    ['火焰魔法(权重:2)', '火焰魔法', 2],
    ['火焰魔法【权重×2】', '火焰魔法', 2],
    ['火焰魔法（权重 1.5 倍）', '火焰魔法', 1.5],
    ['冰霜法杖 权重+1', '冰霜法杖', 2],
    ['冰霜法杖 权重+2', '冰霜法杖', 3],
    ['雷矛\n权重：3', '雷矛', 3],
    ['雷矛\n权重：3\n附带雷属性伤害。', '雷矛\n附带雷属性伤害。', 3],
    ['风刃（加权+2）', '风刃', 3],
    ['土墙 [权重1.5倍]', '土墙', 1.5],
    ['火球 权重×2', '火球', 2],
    ['火球，权重2', '火球', 2],
    ['角色 2倍权重', '角色', 2],
    ['光盾（加权）', '光盾', 2],
    ['光盾 加权', '光盾', 2],
    ['光盾（权重2）（加权+1）', '光盾', 3],
    ['光盾（权重2） 权重+1', '光盾', 3],
    ['光盾（权重二）', '光盾', 2],
    ['角色 加1点权重', '角色', 2],
    ['角色 +1权重', '角色', 2],
    ['光盾（权重2）\n附带说明', '光盾\n附带说明', 2],
  ];
  for (const [input, content, weight] of cases) {
    const r = parseWeightAnnotations(input);
    assert.equal(r.weight, weight, `weight for ${JSON.stringify(input)}`);
    assert.equal(r.content, content, `content for ${JSON.stringify(input)}`);
    assert.equal(r.changed, true);
  }
  // 不应误伤正文
  for (const untouched of ['角色（属性权重2）', '属性权重2', '攻击权重+1', '普通内容（无权重）', '这个角色的权重很高', '火焰 权重很高']) {
    const r = parseWeightAnnotations(untouched);
    assert.equal(r.changed, false, `should not change: ${untouched}`);
    assert.equal(r.content, untouched);
    assert.equal(r.weight, 1);
  }
  // 仅包含标注时内容为空
  const only = parseWeightAnnotations('权重2');
  assert.equal(only.content, '');
  assert.equal(only.weight, 2);
});

test('extractWeightVoteLines：识别各类加权票并保留其他行', () => {
  const cases = [
    ['加权', null, 1],
    ['加权+1', null, 1],
    ['加权 + 2', null, 2],
    ['加权×3', null, 3],
    ['安价1：加权', null, 1],
    ['安价 2：加权+1', null, 1],
    ['安价1加权', null, 1],
    ['安价：加权+2', null, 2],
    ['加权：忍者杀手', '忍者杀手', 1],
    ['加权：忍者杀手+2', '忍者杀手', 2],
    ['加权 忍者杀手 ×2', '忍者杀手', 2],
    ['加权：不存在的选项', '不存在的选项', 1],
    ['忍者杀手加权', '忍者杀手', 1],
    ['忍者杀手 加权 + 3', '忍者杀手', 3],
    ['给忍者杀手加权', '忍者杀手', 1],
    ['为《忍者杀手》加权+2', '忍者杀手', 2],
    ['我也给忍者杀手加权', '忍者杀手', 1],
    ['顺便为“不死鸟”加权', '不死鸟', 1],
  ];
  for (const [input, target, weight] of cases) {
    const r = extractWeightVoteLines(input);
    assert.equal(r.votes.length, 1, `votes for ${input}`);
    assert.equal(r.votes[0].targetText, target, `target for ${input}`);
    assert.equal(r.votes[0].weight, weight, `weight for ${input}`);
    assert.equal(r.remainingText, '');
  }
  // 非加权票：讨论句、规则说明、普通安价
  for (const ignored of ['我觉得这个不错，但是不打算加权', '加权规则说明', '这个选项也能加权', '每人仅可安价/加权1次', '安价：光盾']) {
    const r = extractWeightVoteLines(ignored);
    assert.equal(r.votes.length, 0, `should ignore: ${ignored}`);
    assert.equal(r.remainingText, ignored);
  }
  // 混合帖：加权票 + 新安价，只移除加权票行
  const mixed = extractWeightVoteLines('安价1：加权\n安价2：雷霆战锤（权重2）\n附带雷电伤害。\n安价3：冰霜法阵');
  assert.deepEqual(mixed.votes.map((v) => v.targetText), [null]);
  assert.match(mixed.remainingText, /安价2：雷霆战锤（权重2）/u);
  assert.equal(mixed.remainingText.includes('安价1：加权'), false);
});

test('extractQuoteInfo：解析 NGA 引用块（含嵌套引用与无 pid 引用）', () => {
  const raw = '[quote][pid=867273240,46073217,91]Reply[/pid] [b]Post by [uid=63761834]请求来源[/uid] (2026-05-07 23:09):[/b]<br/><br/>安价副本2：<br/><br/>明日方舟主线切尔诺伯格<br/><br/>也算是安科常客了[/quote]<br/><br/>安价1：加权';
  const info = extractQuoteInfo(raw);
  assert.equal(info.pid, 867273240);
  assert.equal(info.tid, 46073217);
  assert.equal(info.page, 91);
  assert.equal(info.uid, 63761834);
  assert.match(info.text, /安价副本2/u);
  assert.match(info.text, /明日方舟主线切尔诺伯格/u);
  assert.equal(info.text.includes('Reply'), false);
  assert.equal(info.text.includes('Post by'), false);

  // 嵌套引用（导游规则楼）：外层引用文本里不应混入内层结构错误
  const nested = '[quote][b]规则[/b]<br/>[quote]内层引用[/quote]<br/>外层结尾[/quote]<br/>加权';
  const nestedInfo = extractQuoteInfo(nested);
  assert.equal(nestedInfo.pid, null);
  assert.match(nestedInfo.text, /规则/u);
  assert.match(nestedInfo.text, /外层结尾/u);
  // 嵌套的内层引用按引用块规则移除，不混入外层正文
  assert.equal(nestedInfo.text.includes('内层引用'), false);

  assert.equal(extractQuoteInfo('没有引用的普通回复'), null);
  assert.equal(extractQuoteInfo('[quote]安价：无 pid 的引用[/quote]<br/>加权').text, '安价：无 pid 的引用');
});

test('加权触发：带标注的安价在 standard / strict / custom 模式下都解析基础权重', () => {
  const text = '安价：圣光护盾（权重2）<br/>可以在关键时刻挡下一次攻击。<br/>第二个安价：暗影匕首 权重+1';
  const cleaned = cleanUbbToText(text);
  for (const options of [
    { matchMode: 'standard' },
    { matchMode: 'strict' },
  ]) {
    const r = extractAnjiaFromText(cleaned, options);
    assert.equal(r.items.length, 2, JSON.stringify(options));
    assert.equal(r.items[0].label, '圣光护盾');
    assert.equal(r.items[0].weight, 2);
    assert.equal(r.items[0].content, '圣光护盾\n可以在关键时刻挡下一次攻击。');
    assert.equal(r.items[1].weight, 2);
  }
  // 自定义正则只截取正则匹配到的部分（不包含下一行说明），但权重标注同样会被解析
  const custom = extractAnjiaFromText(cleaned, { matchMode: 'custom', customPattern: '安价[：:]\\s*([^\\n]+)' });
  assert.equal(custom.items.length, 2);
  assert.equal(custom.items[0].label, '圣光护盾');
  assert.equal(custom.items[0].weight, 2);
  assert.equal(custom.items[0].content, '圣光护盾');
  assert.equal(custom.items[1].weight, 2);
  // 关闭加权时保留原样、不解析
  const off = extractAnjiaFromText('安价：圣光护盾（权重2）', { matchMode: 'standard', weighting: false });
  assert.equal(off.items[0].content, '圣光护盾（权重2）');
  assert.equal(off.items[0].weight, 1);
  // 仅包含权重标记的安价视为无效
  const only = extractAnjiaFromText('安价：权重2', { matchMode: 'standard' });
  assert.equal(only.items.length, 0);
  assert.equal(only.invalid.length, 1);
  assert.equal(only.invalid[0].reason, '仅包含权重标记');
  // 序号槽位写法“安价2：xxx”
  const slot = extractAnjiaFromText(cleanUbbToText('安价2：雷霆战锤（权重2）<br/>附带雷电伤害。'), { matchMode: 'standard' });
  assert.equal(slot.items.length, 1);
  assert.equal(slot.items[0].label, '雷霆战锤');
  assert.equal(slot.items[0].weight, 2);
  assert.equal(slot.items[0].trigger, 'slot');
  // 真实帖子常见的“安价副本 / 安价副本N”槽位写法
  const copies = extractAnjiaFromText(cleanUbbToText('安价副本1：JOJO的奇妙冒险2·战斗潮流<br/>我说柱男也是一种异形<br/>安价副本2：明日方舟主线切尔诺伯格'), { matchMode: 'standard' });
  assert.equal(copies.items.length, 2);
  assert.equal(copies.items[0].label, 'JOJO的奇妙冒险2·战斗潮流');
  assert.equal(copies.items[1].label, '明日方舟主线切尔诺伯格');
  assert.equal(copies.items[0].trigger, 'slot');
  const copyPlain = extractAnjiaFromText(cleanUbbToText('安价副本：<br/>胆大党(当哒当)'), { matchMode: 'standard' });
  assert.equal(copyPlain.items.length, 1);
  assert.equal(copyPlain.items[0].label, '胆大党(当哒当)');
  // “安价副本：”后接编号列表时保留为同一条安价，不拆成多条
  const copyList = extractAnjiaFromText(cleanUbbToText('安价副本：<br/>1：东京喰种第一季<br/>2：寄生兽'), { matchMode: 'standard' });
  assert.equal(copyList.items.length, 1);
  assert.equal(copyList.items[0].label, '东京喰种第一季');
});
