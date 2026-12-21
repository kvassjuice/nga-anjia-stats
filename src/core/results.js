import { normalizeContentKey, normalizePlainText, truncateText } from './text.js';
import { makeLabel } from './text.js';
import { matchSlice, normalizeDetection } from './variants.js';

const MARKER_PREFIX = '^\\s*(?:(?:[-*•·]\\s+)|(?:\\d{1,2}\\s*[、.．)）]\\s*))?(?:【|\\[)?';
const MARKER_SUFFIX = '(?:】|\\])?';
// 编号候选列表后若紧跟结果标记或说明段落，应停止解析，避免并入最后一项
const AFTER_LIST_STOP_RE = /^(?:[-*•·]\s+|(?:抽中|抽到了?|最终抽中|安价结果|结果|开奖|恭喜|备注|说明|以上|本轮|感谢|稍后|公布|roll|ps[.：:]?|注[：:]|={3,}|-{3,}))/iu;

const RESULT_COLON_RE = new RegExp(
  `${MARKER_PREFIX}(?:(?:本次|最终|最终安价|安价|抽取|抽奖|开奖|骰点|骰子)\\s*)?(?:结果|开奖)(?:结果)?${MARKER_SUFFIX}\\s*[：:]\\s*(.*)$`,
  'du',
);
const RESULT_PREFIXED_COLON_RE = new RegExp(
  `${MARKER_PREFIX}(?:本次|最终|最终安价|安价|抽取|抽奖|开奖|骰点|骰子)\\s*(?:结算|结果)(?:结果)?${MARKER_SUFFIX}\\s*[：:]\\s*(.*)$`,
  'du',
);
const RESULT_PREFIXED_IS_RE = new RegExp(
  `${MARKER_PREFIX}(?:本次|最终|最终安价|安价|抽取|抽奖|开奖|骰点|骰子)\\s*(?:结果|结算|开奖)(?:结果)?${MARKER_SUFFIX}\\s*(?:为|是)\\s*[：:]?\\s*(.+)$`,
  'du',
);
const SELECTION_COLON_RE = new RegExp(
  `${MARKER_PREFIX}(?:最终)?(?:抽中了?|抽到了?|骰中了?|骰出了?|骰到了?|roll到了?|roll中了?|选中了?|投中了?|中选了?|中奖了?)${MARKER_SUFFIX}\\s*(?:为|是)?\\s*[：:]\\s*(.*)$`,
  'diu',
);
const NUMBERED_ITEM_RE = /^\s*(\d{1,2})\s*[、.．)）]\s*(.+)$/du;
const BULLET_ITEM_RE = /^\s*[-*•·]\s+(.+)$/du;
const DICE_RE = /\[dice\][\s\S]*?\[\/dice\]/iu;
const SETTLEMENT_KEYWORD_RE = /(?:骰下|骰点|开奖|抽取|抽奖|候选池|候选名单|结算结果|安价结果|开始抽取|结果公布)/u;

function cleanupWinnerText(value) {
  let s = String(value ?? '').trim();
  const stripLeading = (re) => {
    const m = re.exec(normalizeDetection(s));
    if (m && m[0].length) s = s.slice(m[0].length);
  };
  stripLeading(/^\s*(?:[-*•·]\s+|\d{1,2}\s*[、.．)）]\s*)/u);
  stripLeading(/^(?:第[一二三四五六七八九十百零〇两\d]+个?\s*)?安价\s*[：:]\s*/u);
  stripLeading(/^[：:]\s*/u);
  const n = normalizeDetection(s);
  const m = /[。．.]+$/u.exec(n);
  if (m) s = s.slice(0, m.index);
  return s.trim();
}

/**
 * 提取帖子正文中“明确写出”的中选结果。
 * 支持的写法（建议每行一条）：
 *   - 安价结果：xxx / 结果：xxx / 开奖：xxx / 安价结算：xxx / 安价结果是 xxx
 *   - 抽中：xxx / 抽到了：xxx / Roll到：xxx / 最终抽中：xxx
 *   - 标记后接编号或圆点列表
 * 叙述性句子（如“抽到导游的了”）不会被识别，避免猜测。
 */
export function extractMarkerWinnersDetailed(rawText) {
  const text = normalizePlainText(rawText, { keepParagraphs: true });
  const lines = text.split('\n');
  const winners = [];
  const seen = new Set();
  let hasSelection = false;
  let hasSummary = false;

  const addWinner = (raw) => {
    const cleaned = cleanupWinnerText(raw);
    if (!cleaned) return;
    const rawShort = truncateText(cleaned.replace(/\s+/g, ' '), 240);
    const key = normalizeContentKey(rawShort);
    if (!key || seen.has(key)) return;
    seen.add(key);
    winners.push({ raw: rawShort, key });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const normLine = normalizeDetection(line);
    const selectionMatch = SELECTION_COLON_RE.exec(normLine);
    let match = selectionMatch
      || RESULT_COLON_RE.exec(normLine)
      || RESULT_PREFIXED_COLON_RE.exec(normLine)
      || RESULT_PREFIXED_IS_RE.exec(normLine);
    if (!match) continue;
    if (selectionMatch) hasSelection = true;
    else hasSummary = true;

    const rest = (match[1] ? matchSlice(line, match, 1) : '').trim();
    if (rest) {
      for (const piece of rest.split(/[；;]/u)) addWinner(piece);
      continue;
    }

    // 标记后没有直接跟内容：解析紧随其后的列表项
    let j = i + 1;
    let collected = 0;
    while (j < lines.length && collected < 12) {
      const candidateLine = lines[j];
      if (!candidateLine.trim()) {
        if (collected === 0) {
          j += 1;
          continue;
        }
        break;
      }
      const candidateNorm = normalizeDetection(candidateLine);
      const numberedItem = NUMBERED_ITEM_RE.exec(candidateNorm);
      const bulletItem = numberedItem ? null : BULLET_ITEM_RE.exec(candidateNorm);
      if (!numberedItem && !bulletItem) break;
      addWinner(numberedItem
        ? matchSlice(candidateLine, numberedItem, 2)
        : matchSlice(candidateLine, bulletItem, 1));
      collected += 1;
      j += 1;
    }
  }
  // “抽中/选中”等选择动词用于关联最近的候选池；“安价结果/结果”等总结性标记作为独立结果保留
  const markerType = hasSelection ? 'selection' : (hasSummary ? 'summary' : null);
  return { winners, markerType };
}

export function extractMarkerWinners(rawText) {
  return extractMarkerWinnersDetailed(rawText).winners;
}

function cleanCandidateText(value) {
  let text = String(value ?? '').replace(/\s+/g, ' ').trim();
  let m = /^\s*(?:[-*•·]\s+)?(?:第[一二三四五六七八九十百零〇两\d]+个?\s*)?安价\s*[：:]\s*/u.exec(normalizeDetection(text));
  if (m && m[0].length) text = text.slice(m[0].length);
  m = /^[：:]\s*/u.exec(normalizeDetection(text));
  if (m && m[0].length) text = text.slice(m[0].length);
  return truncateText(text, 260);
}

/**
 * 解析正文里的编号候选列表，要求从 1 开始连续编号，至少 2 项。
 * 空行会分隔候选；出现空行后的非编号行时结束解析，避免把结算后的感言并入最后一项。
 */
export function parseNumberedCandidates(rawLines, fromIndex = 0) {
  const lines = Array.isArray(rawLines) ? rawLines : String(rawLines ?? '').split('\n');
  let current = null;
  let blankSinceCurrent = false;
  const rawItems = [];
  const pushCurrent = () => {
    if (!current) return;
    const text = cleanCandidateText(current.parts.filter(Boolean).join(' '));
    if (text) rawItems.push({ index: current.index, label: text });
    current = null;
    blankSinceCurrent = false;
  };

  for (let i = Math.max(0, fromIndex); i < lines.length; i += 1) {
    const line = lines[i];
    const normLine = normalizeDetection(line);
    const numbered = NUMBERED_ITEM_RE.exec(normLine);
    if (numbered) {
      const index = Number(numbered[1]);
      const content = matchSlice(line, numbered, 2).trim();
      if (!current) {
        if (index !== 1) continue;
      } else if (index !== current.index + 1) {
        pushCurrent();
        break;
      }
      if (current) pushCurrent();
      current = { index, parts: [content] };
      blankSinceCurrent = false;
      continue;
    }
    if (!current) continue;
    if (!line.trim()) {
      blankSinceCurrent = true;
      continue;
    }
    if (blankSinceCurrent) break;
    if (AFTER_LIST_STOP_RE.test(normLine.trim())) {
      pushCurrent();
      break;
    }
    // 紧邻的非编号行视为上一项的续行
    current.parts.push(line.trim());
  }
  pushCurrent();

  if (rawItems.length < 2 || rawItems.length > 60) return [];
  for (let i = 0; i < rawItems.length; i += 1) {
    if (rawItems[i].index !== i + 1) return [];
  }
  return rawItems;
}

function normalizeEventWinners(winners) {
  const seen = new Set();
  const result = [];
  for (const w of winners || []) {
    const key = w.key || normalizeContentKey(w.raw);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push({ raw: w.raw, key, matches: [] });
  }
  return result;
}

/**
 * 从一条已清理的帖子正文中提取结果事件：
 *  - 显式中选标记（resolved）
 *  - `[dice]`/抽取/开奖语境下的编号候选池（无明确中选者时为 unresolved）
 * 返回的 hint 用于提示“可能存在结算/开奖，但正文没有可解析的候选或中选者”。
 */
export function extractResultEvents(text, { floor = null } = {}) {
  const source = normalizePlainText(text, { keepParagraphs: true }).replace(DICE_RE, (m) => m.trim());
  const lines = source.split('\n');
  const detLines = lines.map((line) => normalizeDetection(line));
  const detSource = detLines.join('\n');
  const markerInfo = extractMarkerWinnersDetailed(source);
  const winners = markerInfo.winners;
  const hasDice = DICE_RE.test(detSource);
  // “安价结果可能视情况修改”“开奖之后再说”等是对未来结果的说明，并非已经开奖/结算，不能算作结算语境
  const FUTURE_RESULT_RE = /(?:安价结果|结果|中选|开奖|抽取|开奖结果)[^。！？\n]{0,12}(?:可能|也许|或许|视情况|视|将会|将|会|待定|另行|后续|之后再|再说)/u;
  const firstSettlementLine = detLines.findIndex((line) => SETTLEMENT_KEYWORD_RE.test(line) && !FUTURE_RESULT_RE.test(line));
  const hasAnjia = /安价/u.test(detSource);
  const hasPoolContext = hasDice || firstSettlementLine >= 0;
  const firstDiceLine = detLines.findIndex((line) => DICE_RE.test(line));
  const anchors = [firstSettlementLine, firstDiceLine].filter((n) => n >= 0);
  const candidatesStart = anchors.length ? Math.min(...anchors) : 0;
  const candidates = hasPoolContext ? parseNumberedCandidates(lines, candidatesStart) : [];
  const events = [];
  const hints = [];

  if (candidates.length >= 2 && (hasAnjia || (hasDice && firstSettlementLine >= 0))) {
    events.push({
      kind: 'dice',
      floor,
      status: winners.length ? 'resolved' : 'unresolved',
      markerType: winners.length ? markerInfo.markerType : null,
      winners: normalizeEventWinners(winners),
      candidates,
      linkedFromFloor: null,
    });
  } else if (winners.length) {
    events.push({
      kind: 'result',
      floor,
      status: 'resolved',
      markerType: markerInfo.markerType,
      winners: normalizeEventWinners(winners),
      candidates: [],
      linkedFromFloor: null,
    });
  } else if (hasPoolContext && hasAnjia) {
    hints.push({
      floor,
      reason: hasDice
        ? '检测到骰点标记，但正文未列出编号候选或明确中选者，无法判断结果。'
        : '检测到结算/抽取相关表述，但正文未给出编号候选或明确中选者。',
    });
  }
  return { events, hints };
}

/**
 * 判断中选文本与候选/安价项目文本是否匹配。
 * 规则保守：完全一致；或短文本是长文本的前缀且后接分隔符/括号；
 * 或短文本至少 4 个字符且被长文本包含。避免“爱音”之类两字词过度匹配。
 */
export function textsMatch(aText, bText) {
  const a = normalizeContentKey(aText);
  const b = normalizeContentKey(bText);
  if (!a || !b) return false;
  if (a === b) return true;
  const shorter = a.length <= b.length ? a : b;
  const longer = shorter === a ? b : a;
  if (shorter.length < 2) return false;
  if (longer.startsWith(shorter)) {
    const next = longer[shorter.length];
    if (shorter.length >= 3) return true;
    if (/[(（\[【:：,，。.\-—·\s]/u.test(next)) return true;
    return false;
  }
  if (shorter.length >= 4 && longer.includes(shorter)) return true;
  return false;
}

/** 从候选/长文本中提取去掉触发词后的候选显示名，用于报告。 */
export function candidateDisplayLabel(candidate) {
  if (!candidate) return '';
  return makeLabel(candidate.label || '', 80);
}
