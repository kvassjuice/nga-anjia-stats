/**
 * 安价编号列表（可直接复制用于掷骰/开奖）：
 *  - 按楼层（发帖时间）顺序排列，每行格式为 `${序号}${安价项目名}`，与用户习惯的“1藤都子”一致。
 *  - 每条安价按基础权重展开为对应数量；每条已计入的加权票按其权重在“加权楼”所在位置追加名额。
 *  - 未加权时，就是“每条有效安价一行，按时间顺序编号”。
 *  - 小数权重按四舍五入展开为整数名额（最少 1 个），并在结果中标记 roundedFractionalWeights。
 */
export const MAX_SLOT_ENTRIES = 5000;

export function buildSlotList({ items = [], submissions = [], override = null } = {}) {
  // 人工核对名单覆盖：只替换编号列表来源，保留重复项与给定顺序，其余统计不受影响
  if (override && Array.isArray(override.labels) && override.labels.length) {
    const entries = override.labels.map((label, idx) => ({
      index: idx + 1,
      label: String(label),
      source: 'override',
      floor: null,
      pid: null,
      page: null,
      postTs: null,
      timeText: '',
      participantName: '',
      selfWeight: false,
      weight: 1,
      slotNo: 1,
    }));
    return {
      total: entries.length,
      totalBeforeTruncation: entries.length,
      truncated: false,
      roundedFractionalWeights: false,
      overrideLabel: override.label || null,
      entries,
    };
  }

  const events = [];
  let seq = 0;
  const pushSlots = (base, rawWeight) => {
    const weight = Number.isFinite(rawWeight) && rawWeight > 0 ? rawWeight : 1;
    const slots = Math.max(1, Math.round(weight));
    for (let i = 0; i < slots; i += 1) {
      events.push({
        ...base,
        weight,
        slots,
        slotNo: i + 1,
        _seq: seq,
      });
      seq += 1;
    }
  };

  for (const s of submissions) {
    pushSlots({
      label: s.label,
      itemIndex: s.itemIndex ?? null,
      itemKey: null,
      source: 'submission',
      floor: s.floor ?? null,
      pid: s.pid ?? null,
      page: s.page ?? null,
      postTs: s.postTs ?? null,
      timeText: s.timeText || '',
      participantName: s.participantName || '',
      selfWeight: false,
    }, s.weight ?? 1);
  }
  for (const item of items) {
    for (const vote of item.weightVotes || []) {
      pushSlots({
        label: item.label,
        itemIndex: item.index ?? null,
        itemKey: item.key ?? null,
        source: 'vote',
        floor: vote.floor ?? null,
        pid: vote.pid ?? null,
        page: vote.page ?? null,
        postTs: vote.postTs ?? null,
        timeText: vote.timeText || '',
        participantName: vote.participantName || '',
        selfWeight: Boolean(vote.selfWeight),
        isDuplicateVote: Boolean(vote.isDuplicate),
      }, vote.weight ?? 1);
    }
  }

  const floorKey = (n) => (Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER);
  const sourceRank = (src) => (src === 'submission' ? 0 : 1);
  events.sort((a, b) => floorKey(a.floor) - floorKey(b.floor)
    || (a.postTs ?? Number.MAX_SAFE_INTEGER) - (b.postTs ?? Number.MAX_SAFE_INTEGER)
    || sourceRank(a.source) - sourceRank(b.source)
    || a._seq - b._seq);

  const totalSlots = events.length;
  const truncated = totalSlots > MAX_SLOT_ENTRIES;
  const kept = truncated ? events.slice(0, MAX_SLOT_ENTRIES) : events;
  const entries = kept.map((e, idx) => {
    const { _seq, slots, slotNo, ...rest } = e;
    void _seq;
    void slots;
    return { index: idx + 1, ...rest, slotNo };
  });
  return {
    total: entries.length,
    totalBeforeTruncation: totalSlots,
    truncated,
    roundedFractionalWeights: events.some((e) => !Number.isInteger(e.weight)),
    entries,
  };
}

/** 渲染为每行“序号+项目名”的纯文本列表（无空格、无标点，可直接复制使用）。 */
export function renderSlotList(slotList) {
  const entries = slotList && Array.isArray(slotList.entries) ? slotList.entries : [];
  return entries.map((e) => `${e.index}${e.label}`).join('\n');
}
