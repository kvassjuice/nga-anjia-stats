import assert from 'node:assert/strict';
import test from 'node:test';

import { analyzeThread, extractAnjiaFromText, parseQueryInput } from '../../src/core/index.js';
import { makeApiData, makeMockClient, makeRow } from '../helpers.js';

test('安价特典/特典 标签支持中英文冒号、空格与连接符变体', () => {
  const cases = [
    ['安价特典：超级草药学亲和', '超级草药学亲和'],
    ['安价特典:钢魔杖', '钢魔杖'],
    ['安价 特典 ： 带空格的选项', '带空格的选项'],
    ['安价—开局特典：魔法少女天赋树', '魔法少女天赋树'],
    ['那么先安价特典：能够在集中注视时感应到他人思想的摄神取念能力', '能够在集中注视时感应到他人思想的摄神取念能力'],
    ['特典：独立标签', '独立标签'],
    ['· 特典: 列表项', '列表项'],
    ['开局特典：初始标签', '初始标签'],
  ];
  for (const [input, label] of cases) {
    const result = extractAnjiaFromText(input, { matchMode: 'standard' });
    assert.equal(result.items.length, 1, input);
    assert.equal(result.items[0].label, label, input);
    assert.equal(result.items[0].trigger, 'special', input);
  }
});

test('叙述中的“特典”和征集/结果写法不触发', () => {
  for (const input of [
    '好了，安价截止时间到，先容我收集一下安价选项再抽出幸运观众',
    '安价开启：',
    '恭喜命中安价选项，那么第二项开局特典为：noita的法术编程能力',
    '超级读心术：不能自动开关的真是特典吗？',
    '那么这里就再骰一次特典。',
    '一堆好东西里面骰中了差不多算是最弱的特典吗',
  ]) {
    const result = extractAnjiaFromText(input, { matchMode: 'standard' });
    assert.equal(result.items.length, 0, input);
  }
});

test('真实帖写法集成：48039568 的 5 条特典安价全部计入', async () => {
  const rows = [
    makeRow({ lou: 11, pid: 889903805, uid: 60794132, time: '2026-12-04 19:32', content: '[b]Reply to Reply Post by 世纪末养鸡场主 (2026-12-04 19:25)[/b]<br/>那么先安价特典：能够在集中注视时感应到他人思想的摄神取念能力' }),
    makeRow({ lou: 12, pid: 889903821, uid: 60526711, time: '2026-12-04 19:32', content: '安价特典:超级草药学亲和<br/>几乎不会被任何神奇植物主动攻击' }),
    makeRow({ lou: 16, pid: 889904423, uid: 65157089, time: '2026-12-04 19:39', content: '安价特典:钢魔杖<br/>有着漂亮繁杂花纹的金属外观魔杖' }),
    makeRow({ lou: 18, pid: 889904785, uid: 60237144, time: '2026-12-04 19:43', content: '安价特典：超级创新头脑，因为有着两世为人的经验' }),
    makeRow({ lou: 69, pid: 889940663, uid: 63958498, time: '2026-12-05 09:39', content: '安价—开局特典：魔法少女天赋树<br/>带有记忆转生本身就是转生之前的愿望被许愿系统所实现后的结果之一' }),
  ];
  const users = Object.fromEntries(rows.map((r) => [r.authorid, { uid: r.authorid, username: `U${r.authorid}` }]));
  const page = makeApiData({ tid: 48039568, page: 1, rows, users, authorId: 34489819, authorName: '楼主', pageSize: 100, title: '特典回归帖', replies: 69 });
  const client = makeMockClient([page], { tid: 48039568 });
  const report = await analyzeThread({ client, query: parseQueryInput({ thread: '48039568' }), config: {} });

  assert.equal(report.stats.validSubmissions, 5);
  assert.deepEqual(report.submissions.map((s) => s.floor), [11, 12, 16, 18, 69]);
  assert.deepEqual(report.submissions.map((s) => s.label), [
    '能够在集中注视时感应到他人思想的摄神取念能力',
    '超级草药学亲和',
    '钢魔杖',
    '超级创新头脑，因为有着两世为人的经验',
    '魔法少女天赋树',
  ]);
});
