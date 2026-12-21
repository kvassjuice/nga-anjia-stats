/**
 * 加权安价解析：
 *  1. 行内权重标注（parseWeightAnnotations）：如“（权重2）”“权重+1”“权重×1.5”“（加权）”。
 *  2. 加权票（extractWeightVoteLines）：仅表达“给某个已有安价加权”的回复行，如
 *     “加权”“加权+1”“安价1：加权”“加权：xxx”“忍者杀手加权”“给xxx加权”。
 *     通常配合引用原安价楼使用，目标由引用信息 + 文本共同定位。
 *  3. 引用信息（extractQuoteInfo）：从 NGA 原始 UBB 中取出被引用回复的 pid / tid / page / uid / 文本。
 *
 * 本模块只做解析，不做“加权票 → 项目”的关联；关联在 analyze.js 中完成。
 */
import {
  cleanUbbToText,
  normalizePlainText,
  truncateText,
} from './text.js';
import { matchSlice, normalizeDetection } from './variants.js';

export const MAX_WEIGHT_PER_MARKER = 100;
export const MAX_SUBMISSION_WEIGHT = 1000;
const NUM_PATTERN = '(?:[0-9０-９]+(?:[.．][0-9０-９]+)?|[零〇一二两三四五六七八九十]{1,3})';
const NUM_RE = new RegExp(`^(${NUM_PATTERN})$`, 'u');
const CN_DIGITS = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };

export function roundWeight(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function formatWeight(value) {
  const n = roundWeight(value);
  return String(n);
}

/** 解析权重数字：支持阿拉伯数字（含全角、小数）与一至九十九的中文数字。无效或超范围返回 null。 */
export function parseWeightNumber(raw) {
  const text = String(raw ?? '').normalize('NFKC').trim();
  if (!text) return null;
  let value = NaN;
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    value = Number(text);
  } else if (/^[零〇一二两三四五六七八九十]{1,3}$/.test(text)) {
    if (text.length === 1) value = CN_DIGITS[text] ?? NaN;
    else if (text[0] === '十') value = 10 + (CN_DIGITS[text[1]] ?? 0) * (text.length === 2 ? 1 : 0);
    else if (text[1] === '十') value = (CN_DIGITS[text[0]] ?? 0) * 10 + (text[2] ? (CN_DIGITS[text[2]] ?? 0) : 0);
    else value = NaN;
  }
  if (!Number.isFinite(value) || value <= 0 || value > MAX_WEIGHT_PER_MARKER) return null;
  return roundWeight(value);
}

/** 括号内权重标注（先做繁简/全半角归一化再匹配）。返回 { type: 'set'|'add', value } 或 null。 */
function matchBracketMarker(innerRaw) {
  const inner = normalizeDetection(innerRaw).normalize('NFKC').trim().replace(/\s+/g, ' ');
  if (!inner) return null;
  const num = '([0-9]+(?:\\.[0-9]+)?|[零〇一二两三四五六七八九十]{1,3})';
  let m;
  // 权重×2 / 权重*2 / 权重x2 / 权重2 / 权重：2 / 权重=2 / 权重为2 / 权重2倍
  m = new RegExp(`^(?:权重|weight)\\s*(?:[×x*]\\s*|[:=]\\s*|为\\s*|是\\s*)?${num}\\s*(?:倍)?(?:\\s*(?:的)?(?:权重|加权))?$`, 'i').exec(inner);
  if (m) {
    const value = parseWeightNumber(m[1]);
    return value === null ? null : { type: 'set', value };
  }
  // 权重+1 / 权重 + 二
  m = new RegExp(`^(?:权重|weight)\\s*\\+\\s*${num}\\s*(?:倍|点|份|票)?$`, 'i').exec(inner);
  if (m) {
    const value = parseWeightNumber(m[1]);
    return value === null ? null : { type: 'add', value };
  }
  // 2倍权重
  m = new RegExp(`^${num}\\s*倍(?:的)?(?:权重|加权)$`, 'i').exec(inner);
  if (m) {
    const value = parseWeightNumber(m[1]);
    return value === null ? null : { type: 'set', value };
  }
  // 加权 / 加权+1 / 加权2 / 加权：2 / 加2点权重 / 增加1份权重
  m = new RegExp(`^(?:加权|增加?|追加)\\s*(?:[:=]\\s*)?(?:\\+\\s*)?${num}?\\s*(?:倍|点|份|票)?\\s*(?:权重|加权)?$`, 'i').exec(inner);
  if (m && /^(?:加权|增加?|追加)/.test(inner)) {
    const value = parseWeightNumber(m[1] ?? '1');
    return value === null ? null : { type: 'add', value };
  }
  // “权重”（无数字）视为 +1
  if (/^权重$/.test(inner)) return { type: 'add', value: 1 };
  return null;
}

const BRACKET_MARKER_RE = /[（(【\[{｛]\s*([^（）()【】\[\]{}｛｝]{1,24}?)\s*[）)】\]}｝]/gu;

function stripBracketMarkers(line, sets, adds, markers) {
  let out = line;
  let changed = true;
  let guard = 0;
  while (changed && guard < 6) {
    changed = false;
    guard += 1;
    out = out.replace(BRACKET_MARKER_RE, (whole, inner, offset, str) => {
      // 若括号紧跟在“属性/效果/…权重”之类词后（如“（属性权重2）”），整体不匹配会返回 null
      const parsed = matchBracketMarker(inner);
      if (!parsed) return whole;
      if (parsed.type === 'set') sets.push(parsed.value);
      else adds.push(parsed.value);
      markers.push({ type: parsed.type, value: parsed.value, raw: whole });
      changed = true;
      void offset;
      void str;
      return '';
    });
  }
  return out;
}

function applyUnbracketedMarker(rawLine, sets, adds, markers) {
  const original = String(rawLine ?? '');
  // 识别在等长的归一化文本上进行；匹配下标同样适用于原文，展示与保留内容仍取原文
  const normFull = normalizeDetection(original);
  const lead = normFull.length - normFull.trimStart().length;
  const trimmedNorm = normFull.trim();
  if (!trimmedNorm) return rawLine;
  const origTrimmed = original.slice(lead, lead + trimmedNorm.length);
  const trailing = '(?:[。.!！~～]+)?\\s*$';
  let m;

  // 整行只有权重标注
  const wholePatterns = [
    { re: new RegExp(`^(?:权重|weight)\\s*(?:[：:=×xX*]\\s*|为\\s*|是\\s*)?(${NUM_PATTERN})\\s*倍?${trailing}`, 'diu'), type: 'set' },
    { re: new RegExp(`^(?:权重|weight)\\s*[+＋]\\s*(${NUM_PATTERN})\\s*(?:倍|点|份|票)?${trailing}`, 'diu'), type: 'add' },
    { re: new RegExp(`^(${NUM_PATTERN})\\s*倍(?:的)?(?:权重|加权)${trailing}`, 'diu'), type: 'set' },
    { re: new RegExp(`^(?:加权)\\s*(?:[：:=]\\s*)?(?:[+＋]\\s*)?(${NUM_PATTERN})?\\s*(?:倍|点|份|票)?${trailing}`, 'diu'), type: 'add' },
    { re: new RegExp(`^[+＋]?\\s*(${NUM_PATTERN})\\s*(?:点|份|票)?\\s*(?:权重|加权)${trailing}`, 'diu'), type: 'add' },
    { re: new RegExp(`^(?:加|增加|追加)\\s*(${NUM_PATTERN})\\s*(?:点|份|票)?\\s*(?:权重|加权)${trailing}`, 'diu'), type: 'add' },
  ];
  for (const { re, type } of wholePatterns) {
    m = re.exec(trimmedNorm);
    if (!m) continue;
    // “加权”整行没有数字时默认 +1
    const isWeightedWord = /^加权/.test(trimmedNorm);
    const rawNum = m[1];
    if (rawNum === undefined && !isWeightedWord) continue;
    const value = parseWeightNumber(rawNum === undefined ? '1' : rawNum);
    if (value === null) continue;
    if (type === 'set') sets.push(value);
    else adds.push(value);
    markers.push({ type, value, raw: origTrimmed });
    return '';
  }

  // 行尾标注（前面必须有空白或常见分隔符，避免把“属性权重2”之类正文误当标注）
  const endPatterns = [
    { re: new RegExp(`(?:[\\s,，;；、]+)((?:权重|weight)\\s*(?:[：:=×xX*]\\s*|为\\s*|是\\s*)?(${NUM_PATTERN})\\s*倍?)\\s*${trailing}`, 'diu'), type: 'set' },
    { re: new RegExp(`(?:[\\s,，;；、]+)((?:权重|weight)\\s*[+＋]\\s*(${NUM_PATTERN})\\s*(?:倍|点|份|票)?)\\s*${trailing}`, 'diu'), type: 'add' },
    { re: new RegExp(`(?:[\\s,，;；、]+)((${NUM_PATTERN})\\s*倍(?:的)?(?:权重|加权))\\s*${trailing}`, 'diu'), type: 'set' },
    { re: new RegExp(`(?:[\\s,，;；、]+)(加权(?:\\s*[+＋]\\s*(${NUM_PATTERN}))?)\\s*${trailing}`, 'du'), type: 'add' },
    { re: new RegExp(`(?:[\\s,，;；、]+)((?:加|增加|追加)\\s*(${NUM_PATTERN})\\s*(?:点|份|票)?\\s*(?:权重|加权))\\s*${trailing}`, 'du'), type: 'add' },
    { re: new RegExp(`(?:[\\s,，;；、]+)((?:[+＋]\\s*)?(${NUM_PATTERN})\\s*(?:点|份|票)?\\s*(?:权重|加权))\\s*${trailing}`, 'du'), type: 'add' },
  ];
  for (const { re, type } of endPatterns) {
    m = re.exec(trimmedNorm);
    if (!m) continue;
    const rawNum = m[2];
    let value = null;
    if (rawNum === undefined) {
      // 仅当匹配片段确实是“加权”（无数字）时按 +1 处理
      if (!/加权/.test(m[1])) continue;
      value = 1;
    } else {
      value = parseWeightNumber(rawNum);
    }
    if (value === null) continue;
    if (type === 'set') sets.push(value);
    else adds.push(value);
    markers.push({ type, value, raw: matchSlice(origTrimmed, m, 1).trim() });
    return origTrimmed.slice(0, m.index).replace(/[\s,，;；、]+$/u, '').trimEnd();
  }
  return rawLine;
}

/**
 * 解析一段安价内容中的权重标注，并返回去掉标注后的内容。
 * - “权重N / 权重×N / 权重：N / N倍权重” → 基础权重设为 N（多个取最大值）
 * - “权重+N / 加权 / 加权+N / +N权重” → 在基础权重上追加 N（默认 1）
 * 示例：`火焰魔法（权重2）` → content `火焰魔法`, weight 2；
 *       `冰霜法杖 权重+1` → content `冰霜法杖`, weight 2。
 */
export function parseWeightAnnotations(rawContent) {
  const original = String(rawContent ?? '');
  if (!original) {
    return { content: '', weight: 1, baseSet: 1, addSum: 0, changed: false, markers: [] };
  }
  if (!/权重|加权|weight/i.test(normalizeDetection(original))) {
    return { content: original, weight: 1, baseSet: 1, addSum: 0, changed: false, markers: [] };
  }
  const sets = [];
  const adds = [];
  const markers = [];
  const lines = original.split('\n');
  const outLines = [];
  for (const line of lines) {
    let current = stripBracketMarkers(line, sets, adds, markers);
    // 同一行可能连续出现多个行尾标注（极少见），最多处理 3 次
    for (let i = 0; i < 3 && current.trim(); i += 1) {
      const before = current;
      current = applyUnbracketedMarker(current, sets, adds, markers);
      if (current === before) break;
    }
    // 整行只有权重标注时，去掉该行（避免留下多余空行）；原本就是空行的保留
    if (line.trim() && !current.trim()) continue;
    outLines.push(current);
  }
  if (!markers.length) {
    return { content: original, weight: 1, baseSet: 1, addSum: 0, changed: false, markers: [] };
  }
  let content = outLines.join('\n');
  content = content
    .split('\n')
    .map((line) => line.replace(/^[ \t]+|[ \t]+$/g, '').replace(/[ \t]{2,}/g, ' '))
    .join('\n');
  content = normalizePlainText(content, { keepParagraphs: true });
  content = content.replace(/[ \t]*[，,；;、]+[ \t]*$/u, '').trim();

  const baseSet = sets.length ? Math.max(...sets) : 1;
  const addSum = roundWeight(adds.reduce((sum, n) => sum + n, 0));
  const weight = Math.min(MAX_SUBMISSION_WEIGHT, roundWeight(baseSet + addSum));
  return { content, weight, baseSet, addSum, changed: true, markers };
}

function stripWrappingMarks(text) {
  let s = String(text ?? '').trim();
  s = s.replace(/^[《「『【\[（(]+/u, '').replace(/[》」』】\]）)]+$/u, '').trim();
  s = s.replace(/^[“”"'‘’]+|[“”"'‘’]+$/gu, '').trim();
  return s;
}

function cleanVoteTargetText(raw) {
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  // 匹配用归一化文本（繁体/全角同样生效），截取仍作用于原文字符串（归一化等长）
  const norm = () => normalizeDetection(s);
  let m = /^:\s*/u.exec(norm());
  if (m) s = s.slice(m[0].length);
  m = /[。.!！~～]+$/u.exec(norm());
  if (m) s = s.slice(0, m.index);
  s = stripWrappingMarks(s);
  // 反复去掉“我也 / 给 / 为 / 顺便”等引导词，支持“我也给xxx”“顺便为xxx”等写法
  for (let i = 0; i < 4; i += 1) {
    const next = /^(?:我也|我要|我想|我选择|我选|我投|我|再|也|顺便|这边|这里|支持|附议|投给|给|为|帮|替)\s*/u.exec(norm());
    if (!next || !next[0]) break;
    s = s.slice(next[0].length);
    const trimmed = s.trimStart();
    s = trimmed;
  }
  s = stripWrappingMarks(s);
  if (!s) return null;
  const n = norm();
  if (Array.from(n).length > 30) return null;
  if (/[，,。；;！!？?:\n]/u.test(n)) return null;
  if (/^(?:这个|那个|这|那|它|他|她|大家|所有人|每人|有人|没人|可以|不能|不可以|不要|别|禁止|无法|不行|没用|没有|不打算|不想|不需要|不用|不值得|不准备|规则|权重|还能|也能|怎么|如何|什么|为什么|为啥|是否|能否|吗|呢|吧)/u.test(n)) return null;
  if (/(?:规则|机制|算法|概率|方法|方式|说明|计算|是什么|怎么算|怎么用|有用|没用|行不行|可以不|能不能|还能|也能|不要|不能|无法|禁止)$/u.test(n)) return null;
  return s;
}

const WEIGHT_WORD_RE = /加权/u;

/**
 * 从已清理的帖子正文中提取“加权票”行。
 * 命中行会从 remainingText 中移除（保留行数），供后续提取同帖新安价。
 * 返回：{ votes: [{ targetText, weight, raw }], remainingText }
 */
export function extractWeightVoteLines(cleanedText) {
  const source = String(cleanedText ?? '');
  if (!source || !WEIGHT_WORD_RE.test(normalizeDetection(source))) {
    return { votes: [], remainingText: source };
  }
  const lines = source.split('\n');
  const votes = [];
  const out = [];
  for (const line of lines) {
    const normFull = normalizeDetection(line);
    const lead = normFull.length - normFull.trimStart().length;
    const trimmedNorm = normFull.trim();
    let vote = null;
    if (trimmedNorm && WEIGHT_WORD_RE.test(trimmedNorm)) {
      const trimmedOrig = line.slice(lead, lead + trimmedNorm.length);
      const m = parseVoteLine(trimmedNorm, trimmedOrig);
      if (m) vote = m;
    }
    if (vote) {
      votes.push(vote);
      out.push('');
    } else {
      out.push(line);
    }
  }
  return { votes, remainingText: normalizePlainText(out.join('\n'), { keepParagraphs: true }) };
}

function parseVoteLine(normalizedLine, originalLine = normalizedLine) {
  const trailing = '(?:[。.!！~～]+)?';
  const orig = String(originalLine);
  const charLength = (text) => Array.from(normalizeDetection(text)).length;
  let m;

  // 1) 无明确文字对象：加权 / 加权+1 / 安价1：加权 / 安价2加权 / 安价：加权+1
  m = new RegExp(`^(?:安价\\s*(?:\\d{1,2}|[一二三四五六七八九十]{1,3})?\\s*:?\\s*)?加权(?:\\s*([+*x×])\\s*(\\d{1,2}))?\\s*${trailing}$`, 'du').exec(normalizedLine);
  if (m) {
    const weight = m[1] ? parseVoteWeight(m[2]) : 1;
    return { targetText: null, weight, raw: orig, kind: 'bare' };
  }

  // 2) 给/为/帮/替/投给 X 加权[+N]
  m = new RegExp(`^(?:给|为|帮|替|投给)\\s*(.+?)\\s*加权(?:\\s*([+*x×])\\s*(\\d{1,2}))?\\s*${trailing}$`, 'du').exec(normalizedLine);
  if (m) {
    const targetText = cleanVoteTargetText(matchSlice(orig, m, 1));
    if (targetText) return { targetText, weight: m[2] ? parseVoteWeight(m[3]) : 1, raw: orig, kind: 'prefix' };
  }

  // 3) 加权：X / 加权 X[+N]
  // 先把行尾的 +N / ×N 单独拆出，避免被非贪婪的“目标文本”吞掉
  const trailingWeight = /^(.*?\S)\s*([+*x×])\s*(\d{1,2})\s*(?:[。.!！~～]+)?$/du.exec(normalizedLine);
  const bodyEnd = trailingWeight
    ? trailingWeight.indices[1][1]
    : normalizedLine.replace(/[。.!！~～]+$/u, '').length;
  const lineBodyNorm = normalizedLine.slice(0, bodyEnd);
  const lineBodyOrig = orig.slice(0, bodyEnd);
  const tailWeight = trailingWeight ? parseVoteWeight(trailingWeight[3]) : 1;
  m = /^加权\s*:\s*(.+?)\s*$/du.exec(lineBodyNorm);
  if (m) {
    const targetText = cleanVoteTargetText(matchSlice(lineBodyOrig, m, 1));
    if (targetText) return { targetText, weight: tailWeight, raw: orig, kind: 'colon' };
  }
  m = /^加权\s+(.+?)\s*$/du.exec(lineBodyNorm);
  if (m) {
    const rawTargetNorm = m[1].trim();
    if (!/^(?:规则|机制|算法|概率|方法|方式|说明|是什么|怎么|如何|什么)/u.test(rawTargetNorm)) {
      const targetText = cleanVoteTargetText(matchSlice(lineBodyOrig, m, 1));
      if (targetText && charLength(targetText) <= 24) {
        return { targetText, weight: tailWeight, raw: orig, kind: 'space' };
      }
    }
  }

  // 4) X加权[+N] / X 加权
  m = new RegExp(`^(.+?)\\s*加权(?:\\s*([+*x×])\\s*(\\d{1,2}))?\\s*${trailing}$`, 'du').exec(normalizedLine);
  if (m) {
    const targetText = cleanVoteTargetText(matchSlice(orig, m, 1));
    if (targetText && charLength(targetText) <= 24) {
      return { targetText, weight: m[2] ? parseVoteWeight(m[3]) : 1, raw: orig, kind: 'suffix' };
    }
  }
  return null;
}

function parseVoteWeight(raw) {
  const n = Number(String(raw).normalize('NFKC'));
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.min(MAX_WEIGHT_PER_MARKER, roundWeight(n));
}

/**
 * 从 NGA 原始回复正文（UBB）中提取第一个顶层引用块的信息。
 * 返回 null 或 { pid, tid, page, uid, text }。
 */
export function extractQuoteInfo(rawContent) {
  const text = String(rawContent ?? '');
  let inner = null;
  let inlineReply = false;

  if (/\[quote(?:=[^\]]*)?\]/i.test(text)) {
    const tokenRe = /\[(\/?)quote(?:=[^\]]*)?\]/gi;
    let depth = 0;
    let start = -1;
    let end = -1;
    let m;
    while ((m = tokenRe.exec(text))) {
      if (m[1] !== '/') {
        if (depth === 0) start = tokenRe.lastIndex;
        depth += 1;
      } else if (depth > 0) {
        depth -= 1;
        if (depth === 0) {
          end = m.index;
          break;
        }
      }
    }
    if (start < 0) return null;
    inner = text.slice(start, end >= 0 ? end : text.length);
  } else {
    // NGA 的“Reply to [pid=...]Reply[/pid] Post by ...”不是 [quote] 块，
    // 但同样是明确的楼层引用，加权票必须能据此定位被引用的安价楼。
    const head = text.slice(0, 400);
    if (!/Reply\s*to\s*\[pid=/i.test(head)) return null;
    inner = head;
    inlineReply = true;
  }

  // 引用头可能前有“Reply to ”等文字，因此不要求 [pid=...] 位于开头；但只在引用头范围内查找，避免误取正文里的 pid
  const pidMatch = /\[pid=(\d+)(?:,(\d+),(\d+))?\]/i.exec(inner.slice(0, 400));
  const pid = pidMatch ? Number(pidMatch[1]) : null;
  const tid = pidMatch && pidMatch[2] ? Number(pidMatch[2]) : null;
  const page = pidMatch && pidMatch[3] ? Number(pidMatch[3]) : null;
  const uidMatch = /Post by \[uid=(\d+)\]/i.exec(inner.slice(0, 400));
  const uid = uidMatch ? Number(uidMatch[1]) : null;

  let body = inner;
  if (inlineReply) {
    // 内联回复头之后的正文属于当前楼（如“加权”），不是被引用内容，不作为引用文本返回
    body = '';
  } else {
    // 去掉引用头：[pid=...]Reply[/pid] [b]Post by [uid=...]name[/uid] (time):[/b]
    const header = /^\s*\[pid=[^\]]+\]\s*(?:Reply)?\s*\[\/pid\]\s*(?:\[b\])?[\s\S]*?Post by \[uid=\d+\][\s\S]*?\[\/b\]\s*/i.exec(body);
    if (header) body = body.slice(header[0].length);
    else body = body.replace(/^\s*\[pid=[^\]]+\]\s*(?:Reply)?\s*\[\/pid\]\s*/i, '');
  }
  let cleaned = '';
  try {
    cleaned = cleanUbbToText(body);
  } catch {
    cleaned = '';
  }
  return {
    pid: Number.isFinite(pid) && pid > 0 ? pid : null,
    tid: Number.isFinite(tid) && tid > 0 ? tid : null,
    page: Number.isFinite(page) && page > 0 ? page : null,
    uid: Number.isFinite(uid) && uid > 0 ? uid : null,
    text: truncateText(cleaned.replace(/\s+/g, ' ').trim(), 500),
  };
}

/** 供测试/报告使用：生成权重标注的简短说明。 */
export function describeWeightMarkers(markers) {
  if (!Array.isArray(markers) || !markers.length) return '';
  return markers.map((m) => m.raw || `${m.type === 'set' ? '权重' : '加权+'}${formatWeight(m.value)}`).join(' ');
}

/** 粗略判断文本是否像“权重标注”而非正文，用于异常提示（内容只剩标注时）。 */
export function isWeightOnlyText(content) {
  const parsed = parseWeightAnnotations(content);
  return parsed.changed && !parsed.content.trim();
}

