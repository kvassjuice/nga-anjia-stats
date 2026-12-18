import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanUbbToText,
  removeNestedUbbBlocks,
  decodeHtmlEntities,
  normalizeContentKey,
  extractOptionTitle,
  makeLabel,
  makeProjectKey,
  truncateText,
} from '../../src/core/text.js';
import {
  extractAnjiaFromText,
  classifyContent,
  compileCustomPattern,
  previewTrigger,
} from '../../src/core/triggers.js';
import { AnjiaError } from '../../src/core/errors.js';

test('removeNestedUbbBlocks 处理嵌套引用与未闭合引用', () => {
  assert.equal(removeNestedUbbBlocks('[quote]外[quote]内[/quote]尾[/quote]正文'), '\n正文');
  assert.equal(removeNestedUbbBlocks('前[quote]引用[/quote]后[code]code[/code]尾'), '前\n后\n尾');
  assert.equal(removeNestedUbbBlocks('前[quote]未闭合引用 安价：不应计入'), '前\n');
  assert.equal(removeNestedUbbBlocks('没有引用'), '没有引用');
  assert.equal(removeNestedUbbBlocks('[quote=某人]带参数[/quote]后'), '\n后');
});

test('cleanUbbToText 清理引用、代码、图片、表情、HTML 与 UBB 标签', () => {
  const raw = '[b]Reply to [pid=1,2,3]Reply[/pid] Post by [uid=5]某人[/uid] (2025-03-01 10:00)[/b]<br/>自己的正文<br/>[quote][pid=9,2,1]Reply[/pid] [b]Post by [uid=7]甲[/uid][/b]<br/>安价：引用里的不算[/quote]<br/>[img]./mon_test.jpg[/img][s:ac:哭笑]继续';
  assert.equal(cleanUbbToText(raw), '自己的正文\n\n继续');

  const ubb = '[url=https://example.com]链接文字[/url] [url]https://plain.example[/url] [uid=1001]爱音[/uid] [del]删除线内容[/del] [color=red][size=120%]变色[/size][/color]';
  assert.equal(cleanUbbToText(ubb), '链接文字 https://plain.example 爱音 删除线内容 变色');

  assert.equal(cleanUbbToText('前[collapse=标题]折叠内容[/collapse]后'), '前\n折叠内容\n后');
  assert.equal(cleanUbbToText('[list][*]第一项[*]第二项[/list]'), '- 第一项\n- 第二项');
  assert.equal(cleanUbbToText('A &amp; B &lt;tag&gt; &#92; &nbsp; &hellip;'), 'A & B <tag> \\ …');
  // 普通尖括号与方括号文本不应被误删
  assert.equal(cleanUbbToText('招式有<摇篮曲>催眠 [SSR] 法杖 [A] 方案'), '招式有<摇篮曲>催眠 [SSR] 法杖 [A] 方案');
  // 骰点标签保留给结果识别
  assert.equal(cleanUbbToText('那么骰下<br/>[dice]d5[/dice]'), '那么骰下\n[dice]d5[/dice]');
  // 代码块里的示例不计入
  assert.equal(cleanUbbToText('示例：[code]安价：代码里的不算[/code]'), '示例：');
  assert.equal(cleanUbbToText('[attach]abc[/attach][flash]x[/flash]正文'), '正文');
  assert.equal(cleanUbbToText('a\r\n\r\n\r\n\r\nb'), 'a\n\nb');
  assert.equal(cleanUbbToText(null), '');
});

test('decodeHtmlEntities 单次解码且不二次展开', () => {
  assert.equal(decodeHtmlEntities('&amp;lt;'), '&lt;');
  assert.equal(decodeHtmlEntities('&#x4E2D;&#25991;'), '中文');
  assert.equal(decodeHtmlEntities('&unknown;'), '&unknown;');
  assert.equal(decodeHtmlEntities('&#0;&#x110000;'), '&#0;&#x110000;');
});

test('makeLabel / extractOptionTitle / makeProjectKey 按项目名归并', () => {
  assert.equal(extractOptionTitle('名：new type\n介绍：加强空间感知'), 'new type');
  assert.equal(makeLabel('名：new type\n介绍：加强空间感知'), 'new type');
  assert.equal(makeLabel('名称：X-01动力甲（D级）\n介绍：...'), 'X-01动力甲（D级）');
  assert.equal(makeLabel('安价：抹茶芭菲'), '抹茶芭菲');
  assert.equal(makeLabel('1、安价：星光护腕\n说明'), '星光护腕');
  assert.equal(makeLabel('一\n点数和等级不知道\n一\n爆炸结晶手雷'), '点数和等级不知道');
  assert.equal(makeLabel('   '), '（无内容）');
  assert.equal(makeProjectKey('吉他拨片护身符\n能提高成功率'), makeProjectKey('吉他拨片护身符'));
  assert.equal(makeProjectKey('名：new type\n介绍A'), makeProjectKey('new type'));
  assert.notEqual(makeProjectKey('抹茶芭菲'), makeProjectKey('抹茶大福'));
  assert.notEqual(makeProjectKey('[SSR] 法杖'), makeProjectKey('[R] 法杖'));
  assert.equal(makeLabel('长'.repeat(100), 20).length, 20);
  assert.equal(truncateText('一二三四五', 4), '一二三…');
});

test('normalizeContentKey 统一全半角、空白与末尾标点', () => {
  assert.equal(normalizeContentKey('ＡＢＣ（测试）  ！'), normalizeContentKey('abc(测试)'));
  assert.equal(normalizeContentKey('选项。'), normalizeContentKey('选项'));
  assert.notEqual(normalizeContentKey('[SSR] 法杖'), normalizeContentKey('[R] 法杖'));
});

test('extractAnjiaFromText 标准模式识别冒号、序号、类别写法并隔离多个触发', () => {
  const text = [
    '安价：选项A',
    '描述A',
    '',
    '安价: 选项B',
    '第一个安价：选项C',
    '描述C',
    '第二个安价：选项D',
    '强化兑换安价:选项E',
    '自己的安价：选项F',
    '1、安价：序号选项一',
    '2、安价：序号选项二',
  ].join('\n');
  const result = extractAnjiaFromText(text, { matchMode: 'standard' });
  assert.deepEqual(result.items.map((i) => i.label), ['选项A', '选项B', '选项C', '选项D', '选项E', '选项F', '序号选项一', '序号选项二']);
  assert.equal(result.items[0].content, '选项A\n描述A');
  assert.equal(result.items[2].content, '选项C\n描述C');
  assert.equal(result.invalid.length, 0);
  const strict = extractAnjiaFromText(text, { matchMode: 'strict' });
  assert.equal(strict.items.length, 8);
});

test('extractAnjiaFromText 类别写法与征集/统计楼排除', () => {
  const valid = [
    '安价武器和道具\n一\n爆炸结晶手雷\n效果：爆炸',
    '安价道具：共振音叉。一次性道具',
    '安价装备：\n雷云重型战斗装甲',
    '安价人物\n名字：斯佩',
    '安价魔法回路相关\n魔拳道',
    '安价强化：\n名：new type\n介绍：空间感知',
    '安价武器 单行武器选项',
  ].join('\n\n');
  const r = extractAnjiaFromText(valid, { matchMode: 'standard' });
  assert.deepEqual(r.items.map((i) => i.label), ['爆炸结晶手雷', '共振音叉。一次性道具', '雷云重型战斗装甲', '斯佩', '魔拳道', 'new type', '单行武器选项']);
  assert.equal(r.items.length, 7);
  assert.equal(r.items[0].content, '一\n爆炸结晶手雷\n效果：爆炸');

  const calls = [
    '安价角色池抽取\n[dice]d30[/dice]',
    '安价强化统计楼。\n这里统计所有强化。',
    '那么安价暂停\n这次没抽到的也不用担心。',
    '安价角色池',
    '本次安价主题：接下来要兑换什么？',
    '开启安价：大家来投稿吧',
    '我只能安价血统+步枪了。',
    '我觉得都没必要安价，直接给吉他手买效果器就行了。',
  ].join('\n');
  const none = extractAnjiaFromText(calls, { matchMode: 'standard' });
  assert.equal(none.items.length, 0, JSON.stringify(none.items));
  assert.equal(none.invalid.length, 0);

  const strict = extractAnjiaFromText(valid, { matchMode: 'strict' });
  assert.equal(strict.items.length, 0);
});

test('extractAnjiaFromText 不把引用、代码块与行内讨论句误判为安价', () => {
  const raw = [
    '[quote]安价：引用中的内容不算[/quote]',
    '他说：“安价：引号对话里的不算”。',
    '我在想安价：这个写法算不算？',
    '[code]安价：示例代码[/code]',
    '前面有文字 安价：行中前缀不是允许的修饰语',
    '真正有效的一行：',
    '安价：有效选项',
  ].join('<br/>');
  const cleaned = cleanUbbToText(raw);
  const r = extractAnjiaFromText(cleaned, { matchMode: 'standard' });
  assert.deepEqual(r.items.map((i) => i.label), ['有效选项']);
});

test('extractAnjiaFromText 识别空内容、纯符号与占位符为无效', () => {
  const text = ['安价：', '安价：？', '安价：？？？', '安价：待补充', '安价：...', '安价：占楼', '安价：TBD', '安价：有效内容', '安价：[img]./a.jpg[/img]'].join('\n');
  const r = extractAnjiaFromText(cleanUbbToText(text), { matchMode: 'standard' });
  assert.deepEqual(r.items.map((i) => i.label), ['有效内容']);
  assert.equal(r.invalid.length, 8);
  assert.deepEqual(r.invalid.map((i) => i.reason), [
    '内容为空', '仅包含标点或符号', '仅包含标点或符号', '占位或无效内容', '仅包含标点或符号', '占位或无效内容', '占位或无效内容', '内容为空',
  ]);
  assert.equal(classifyContent('').valid, false);
  assert.equal(classifyContent('  ').valid, false);
  assert.equal(classifyContent('123').valid, true);
  assert.equal(classifyContent('？').valid, false);
});

test('自定义正则模式：支持捕获组、整段匹配、/pattern/i 与非法正则报错', () => {
  const text = '【候选】猫猫吉祥物\n【候选】时间旅行的怀表\n普通行';
  const r = extractAnjiaFromText(text, { matchMode: 'custom', customPattern: '【候选】(.+)' });
  assert.deepEqual(r.items.map((i) => i.label), ['猫猫吉祥物', '时间旅行的怀表']);

  const whole = extractAnjiaFromText(text, { matchMode: 'custom', customPattern: '【候选】[^\\n]+' });
  assert.deepEqual(whole.items.map((i) => i.label), ['【候选】猫猫吉祥物', '【候选】时间旅行的怀表']);

  const literal = extractAnjiaFromText('CANDIDATE: Alpha\ncandidate: Beta', { matchMode: 'custom', customPattern: '/^candidate:\\s*(.+)$/i' });
  assert.deepEqual(literal.items.map((i) => i.label), ['Alpha', 'Beta']);

  const zero = extractAnjiaFromText('abc', { matchMode: 'custom', customPattern: '(?=.)' });
  assert.equal(zero.items.length, 0);

  assert.throws(() => compileCustomPattern('['), (error) => error.code === 'INVALID_CONFIG' && error.details.field === 'customPattern');
  assert.throws(() => extractAnjiaFromText('abc', { matchMode: 'custom', customPattern: '' }), AnjiaError);
  assert.throws(() => extractAnjiaFromText('abc', { matchMode: 'unknown' }), AnjiaError);
  assert.ok(previewTrigger('a'.repeat(200), 20).endsWith('…'));
});
