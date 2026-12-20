import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanUbbToText } from '../../src/core/text.js';
import { extractAnjiaFromText } from '../../src/core/triggers.js';

/** 真实帖 48092885“魔药教授安价”相关写法：冒号前插入主题词/连接符，或主题词前置于“安价”。 */
const MISSED_WRITINGS = [
  ['安价—预言：预言内容甲', '预言内容甲'],
  ['安价—神秘人：纯田真奈', '纯田真奈'],
  ['安价魔法史教授：弦卷心', '弦卷心'],
  ['安价校长：都筑诗船', '都筑诗船'],
  ['魔药教授安价：都筑诗船(感觉老资历挺合适的)', '都筑诗船(感觉老资历挺合适的)'],
  ['安价——魔药学教授：山吹沙绫', '山吹沙绫'],
  // 连接符与空格变体
  ['安价–魔药学教授：山吹沙绫', '山吹沙绫'],
  ['安价 - 魔药学教授 : 山吹沙绫', '山吹沙绫'],
  ['魔药学教授 安价：山吹沙绫', '山吹沙绫'],
  // 原有写法仍兼容
  ['安价：仓田真白', '仓田真白'],
  ['安价:矢仓蓬咲', '矢仓蓬咲'],
  ['安价1：丰川清告', '丰川清告'],
  ['安价副本1：JOJO的奇妙冒险', 'JOJO的奇妙冒险'],
  ['安价特典：超级草药学亲和', '超级草药学亲和'],
  ['安价道具：共振音叉', '共振音叉'],
];

test('安价…冒号：主题词/连接符变体与原有写法都能识别', () => {
  for (const [line, expected] of MISSED_WRITINGS) {
    const r = extractAnjiaFromText(cleanUbbToText(line), {});
    assert.deepEqual(r.items.map((i) => i.content), [expected], `应识别：${line}`);
  }
});

test('安价…冒号：征集/结算/叙述写法不被误统计', () => {
  const noise = [
    '安价要求：可以是hp原生的神奇生物',
    '安价截止时间：12月20日16点',
    '安价范例：薇欧拉要求七深到霍格沃茨检查',
    '安价结果可能视情况作不同程度的修改。',
    '安价内容最好符合hp的世界观',
    '本次安价主题：接下来要兑换什么？',
    '开启安价：大家来投稿吧',
    '我只能安价血统+步枪了。',
    '我觉得都没必要安价，直接给吉他手买效果器就行了。',
    '魔药学教授的安价截止 统计中',
    'OK 统计安价中',
    '本轮安价可加权：引用原安价楼回复“加权”即可',
    '我在想安价：这个写法算不算？',
    '前面有文字 安价：行中前缀不是允许的修饰语',
  ].join('\n');
  const r = extractAnjiaFromText(cleanUbbToText(noise), {});
  assert.equal(r.items.length, 0, JSON.stringify(r.items));
});

test('真实帖 48092885 魔药教授安价楼：逐楼原文识别与排除', () => {
  const cases = [
    [101, '安价—预言：由愿望而被遮掩的秘密终有揭开的时刻。', 1],
    [180, '安价—神秘人：纯田真奈', 1],
    [245, '安价魔法史教授：弦卷心', 1],
    [292, '安价校长：都筑诗船', 1],
    [381, '魔药教授安价：都筑诗船(感觉老资历挺合适的)', 1],
    [384, '安价——魔药学教授：山吹沙绫', 1],
    // 楼主发起安价的征集楼与“截止统计中”不是提交
    [337, '之前骰到了美颜魔药的事。那么也算是预定登场了，给魔药学教授开个安价。', 0],
    [386, '魔药学教授的安价截止 统计中', 0],
  ];
  for (const [lou, raw, expected] of cases) {
    const r = extractAnjiaFromText(cleanUbbToText(raw), {});
    assert.equal(r.items.length, expected, `L${lou} ${raw}`);
  }
});
