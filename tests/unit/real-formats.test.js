import assert from 'node:assert/strict';
import test from 'node:test';

import { analyzeThread, extractAnjiaFromText, extractQuoteInfo, extractResultEvents, parseQueryInput } from '../../src/core/index.js';
import { makeApiData, makeMockClient, makeRow } from '../helpers.js';

const HOST_UID = 63292146;
const QUOTED_UID = 67376478;
const VOTER_UID = 67116019;

const HOST_SOLICITATION_234 = [
  '开个魔法史教授形象的安价。',
  '',
  '[b][size=120%]安价：霍格沃茨的魔法史教授是谁',
  '安价要求：',
  '1.邦邦角色，新老邦皆可。',
  '2.可以只安价角色，也可以添加身份背景和成为魔法史教授的缘由。',
  '安价截止时间：12月17日23点[/size][/b]',
  '',
  '安价结果可能视情况作不同程度的修改。',
].join('<br/>');

const HOST_SOLICITATION_283 = [
  '既然要叫上所有教授那么校长肯定要登场。开个新安价。',
  '',
  '[b][size=120%]安价：霍格沃茨的校长形象',
  '安价要求：',
  '1.邦邦角色，新老邦皆可。',
  '2.可以只安价角色，也可以添加身份背景和成为校长的缘由。',
  '安价截止时间：12月18日23点[/size][/b]',
  '',
  '安价结果可能视情况作不同程度的修改。',
].join('<br/>');

const INLINE_REPLY_VOTE_262 = '[b]Reply to [pid=891207056,48092885,13]Reply[/pid] Post by [uid=67376478]奇數的凪[/uid] (2026-12-17 19:50)[/b]<br/><br/>加权';

test('NGA 内联“Reply to [pid=...]”引用能被识别为加权票的引用对象', () => {
  const info = extractQuoteInfo(INLINE_REPLY_VOTE_262);
  assert.equal(info.pid, 891207056);
  assert.equal(info.tid, 48092885);
  assert.equal(info.page, 13);
  assert.equal(info.uid, QUOTED_UID);
  assert.equal(info.text, '', '内联回复头后面的“加权”是当前楼正文，不是引用内容');
});

test('传统 [quote] 引用解析保持不变', () => {
  const info = extractQuoteInfo('[quote][pid=123,456,7]Reply[/pid] [b]Post by [uid=42]某人[/uid] (2026-01-01 00:00):[/b]<br/>安价：圣光护盾[/quote]<br/>加权');
  assert.equal(info.pid, 123);
  assert.equal(info.tid, 456);
  assert.equal(info.uid, 42);
  assert.match(info.text, /圣光护盾/u);
});

test('楼主发起安价的征集规则不会被当成安价提交', () => {
  const result = extractAnjiaFromText(HOST_SOLICITATION_234.replace(/<br\/>/g, '\n'), { matchMode: 'standard' });
  assert.equal(result.items.length, 0);
});

test('“安价结果可能视情况修改”不是结算提示', () => {
  const result = extractResultEvents(HOST_SOLICITATION_234.replace(/<br\/>/g, '\n'), { floor: 234 });
  assert.deepEqual(result.hints, []);
  assert.equal(result.events.length, 0);
  const real = extractResultEvents('安价结果：凑友希那', { floor: 251 });
  assert.equal(real.events[0].status, 'resolved');
});

test('真实写法集成：262 楼的内联引用加权计入 250 楼项目，234/283 楼不计入也不误报', async () => {
  const rows = [
    makeRow({ lou: 234, pid: 891199985, uid: HOST_UID, time: '2026-12-17 18:23', content: HOST_SOLICITATION_234 }),
    makeRow({ lou: 250, pid: 891207056, uid: QUOTED_UID, time: '2026-12-17 19:50', content: '安价：凑友希那' }),
    makeRow({ lou: 262, pid: 891217790, uid: VOTER_UID, time: '2026-12-17 22:26', content: INLINE_REPLY_VOTE_262 }),
    makeRow({ lou: 283, pid: 891295327, uid: HOST_UID, time: '2026-12-18 16:55', content: HOST_SOLICITATION_283 }),
  ];
  const data = makeApiData({
    tid: 48092885,
    page: 3,
    rows,
    users: Object.fromEntries(rows.map((r) => [r.authorid, { uid: r.authorid, username: `U${r.authorid}` }])),
    authorId: HOST_UID,
    authorName: '楼主',
    pageSize: 100,
    title: '真实写法回归帖',
    replies: 283,
  });
  const firstPage = makeApiData({
    tid: 48092885, page: 1, rows: [], users: {}, authorId: HOST_UID, authorName: '楼主',
    pageSize: 100, title: '真实写法回归帖', replies: 283,
  });
  const client = makeMockClient([firstPage, null, data], { tid: 48092885 });
  const report = await analyzeThread({
    client,
    query: parseQueryInput({ thread: '48092885', floorFrom: '200' }),
    config: {},
  });

  assert.deepEqual(report.submissions.map((s) => s.floor), [250]);
  assert.deepEqual(report.submissions.map((s) => s.label), ['凑友希那']);
  assert.equal(report.stats.validSubmissions, 1);
  assert.equal(report.stats.weightVoteCount, 1);
  assert.equal(report.stats.weightVotesApplied, 1);
  assert.equal(report.stats.weightVotesUnresolved, 0);
  assert.equal(report.items[0].weight, 2);
  assert.equal(report.items[0].weightBonus, 1);
  assert.equal(report.items[0].weightVotes[0].floor, 262);
  assert.equal(report.items[0].weightVotes[0].quotePid, 891207056);
  assert.deepEqual(report.anomalies.unresolvedWeightVotes, []);
  assert.deepEqual(report.anomalies.resultHints, []);
});
