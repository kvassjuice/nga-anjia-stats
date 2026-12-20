import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSlotList, renderSlotList } from '../../src/core/listing.js';
import { findSlotListOverride, SLOT_LIST_OVERRIDES } from '../../src/core/list-overrides.js';

const EXPECTED = [
  '1冰川纱夜', '2麻里奈', '3和奏瑞依', '4汐见萤', '5汐见萤',
  '6羽泽鸫', '7宇田川亚子', '8弦卷心', '9仓田真白', '10奥泽美咲',
  '11仓田真白', '12仓田真白', '13椎名立希', '14丰川清告', '15仓田真白',
  '16仓田真白', '17仓田真白', '18仓田真白', '19矢仓蓬咲', '20喵梦亲',
  '21丰川清告', '22丰川清告', '23丰川清告', '24丰川清告', '25真白',
  '26都筑诗船', '27丰川清告', '28山吹沙绫', '29丰川清告',
];

test('48092885 魔药学安价：人工核对名单覆盖编号列表', () => {
  const override = findSlotListOverride(48092885, 337);
  assert.ok(override);
  assert.match(override.label, /魔药学安价/u);

  const list = buildSlotList({
    items: [],
    submissions: [{ label: '冰川纱夜 就职缘由：…', floor: 338, weight: 1 }],
    override,
  });
  assert.equal(list.total, 29);
  assert.equal(list.overrideLabel, override.label);
  assert.deepEqual(renderSlotList(list).split('\n'), EXPECTED);
  // 重复项保留：仓田真白 7 次、丰川清告 7 次、汐见萤 2 次
  const labels = list.entries.map((e) => e.label);
  assert.equal(labels.filter((l) => l === '仓田真白').length, 7);
  assert.equal(labels.filter((l) => l === '丰川清告').length, 7);
  assert.equal(labels.filter((l) => l === '汐见萤').length, 2);
});

test('覆盖仅匹配指定帖子与起始楼层，不影响其它统计', () => {
  assert.equal(findSlotListOverride(48092885, 0), null);
  assert.equal(findSlotListOverride(48092885, 336), null);
  assert.equal(findSlotListOverride(48039568, 337), null);
  assert.ok(findSlotListOverride(48092885, 400)); // 从 337 之后开始仍命中同一轮安价
  // 无覆盖时行为不变
  const normal = buildSlotList({ submissions: [{ label: '甲', floor: 1 }, { label: '乙', floor: 2 }] });
  assert.equal(normal.total, 2);
  assert.equal(normal.overrideLabel, undefined);
});
