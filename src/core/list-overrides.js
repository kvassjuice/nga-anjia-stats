/**
 * 人工核对后的安价编号列表覆盖配置。
 *
 * 用途：某些帖子的编号列表经人工逐楼核对后，原文存在错别字、括号备注、重复项被去重等问题，
 * 需要以核对后的名单为准。本配置只影响“编号列表”（slotList / 可复制名单），
 * 不改动识别规则、参与者/项目/权重/异常等其它统计口径。
 *
 * 匹配条件：tid 完全匹配，且统计起始楼层 >= fromFloor（避免影响该帖其它轮次的统计）。
 * 名单按给定顺序逐项保留，包括重复项；序号由列表生成逻辑按 1..N 重新编号。
 */

export const SLOT_LIST_OVERRIDES = [
  {
    tid: 48092885,
    fromFloor: 337,
    label: '魔药学安价（#337 起，人工核对名单）',
    // 用户提供的正确名单：已修正错别字、去除括号备注与楼层信息，保留重复项与原有顺序
    labels: [
      '冰川纱夜',
      '麻里奈',
      '和奏瑞依',
      '汐见萤',
      '汐见萤',
      '羽泽鸫',
      '宇田川亚子',
      '弦卷心',
      '仓田真白',
      '奥泽美咲',
      '仓田真白',
      '仓田真白',
      '椎名立希',
      '丰川清告',
      '仓田真白',
      '仓田真白',
      '仓田真白',
      '仓田真白',
      '矢仓蓬咲',
      '喵梦亲',
      '丰川清告',
      '丰川清告',
      '丰川清告',
      '丰川清告',
      '真白',
      '都筑诗船',
      '丰川清告',
      '山吹沙绫',
      '丰川清告',
    ],
  },
];

/**
 * 按帖子与楼层范围查找覆盖名单。
 * @returns {{label:string, labels:string[]}|null}
 */
export function findSlotListOverride(tid, floorFrom) {
  const id = Number(tid);
  const from = floorFrom === null || floorFrom === undefined ? null : Number(floorFrom);
  for (const override of SLOT_LIST_OVERRIDES) {
    if (override.tid !== id) continue;
    if (from !== null && Number.isFinite(from) && from < override.fromFloor) continue;
    return { label: override.label, labels: [...override.labels] };
  }
  return null;
}
