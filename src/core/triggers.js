import { AnjiaError } from './errors.js';
import { MATCH_MODES, MAX_CONTENT_CHARS } from './constants.js';
import { makeLabel, makeProjectKey, normalizeContentKey, normalizePlainText, stripLeadingListMarker, truncateText } from './text.js';
import { describeWeightMarkers, parseWeightAnnotations } from './weights.js';

const QUALIFIER_TOKEN = '第[一二三四五六七八九十百零〇两\\d]+(?:个|次|轮|条|项)?|自己的?|我的?|再|补充|追加|更正|修改|替换|长期|角色|人物|武学|强化(?:兑换)?|兑换|血统|技能|武器|装备|道具|魔法|器官|物品|设计|候选';
const QUALIFIER_TOKEN_RE = new RegExp(`^(?:${QUALIFIER_TOKEN})\\s*`, 'u');
const LIST_MARKER_START_RE = /^[-*•·]\s+/;
const COLON_TRIGGER_RE = /安价[ \t]*[：:]/gu;
// 带序号的槽位写法：“安价1：xxx”“安价 2：xxx”。单独出现的“安价1：加权”属加权票，在 weights.js 中先行剔除。
const SLOT_TRIGGER_RE = /安价[ \t]*(?:\d{1,2}|[一二三四五六七八九十]{1,3})[ \t]*[：:]/gu;
// 带“副本/池”等槽位名的写法（真实帖子常见）：“安价副本：xxx”“安价副本1：xxx”“安价副本2：xxx”。
const COPY_TRIGGER_RE = /安价[ \t]*副本[ \t]*(?:\d{1,2}|[一二三四五六七八九十]{1,3})?[ \t]*[：:]/gu;
// 特典类写法：“安价特典：xxx”“安价特典:xxx”“安价—开局特典：xxx”“安价 特典 ： xxx”等。
// 允许“开局/初始/新手”等短修饰语与连接符，允许中英文冒号及冒号前后空格。
const TRIVIA_TRIGGER_RE = /安价[ \t]*(?:[—–\-~～][ \t]*)?(?:开局|初始|起始|新手)?[ \t]*特典[ \t]*[：:]/gu;
// 行首（或列表符后）的独立“特典：xxx”“开局特典：xxx”也算安价标签；句中叙述不算。
const STANDALONE_TRIVIA_RE = /^(?:[-*•·][ \t]*)?(?:开局|初始|起始|新手)?特典[ \t]*[：:]/gu;

const CATEGORY_WORDS = [
  '武器', '装备', '道具', '人物', '角色', '强化', '兑换', '魔法', '器官', '技能',
  '血统', '物品', '选项', '设计', '职业', '天赋', '队友', '同伴', '能力', '背景',
];
const CATEGORY_ALT = CATEGORY_WORDS.join('|');
const CATEGORY_LINE_RE = new RegExp(`^([ \\t]*(?:[-*•·]\\s+)?)安价((?:${CATEGORY_ALT})(?:[和与及、/]?(?:${CATEGORY_ALT}))*)([\\s\\S]*)$`, 'u');
const CALL_WORD_RE = /(?:统计|汇总|整理|抽取|开奖|结果|暂停|截止|说明|规则|开启|开始|收集|候选|奖池|角色池|统计楼|汇总楼|整理楼)/u;
// 征集规则行（如“安价要求：”“安价截止时间：”）表示楼主在发起安价，不是一条安价提交
const SOLICITATION_RE = /安价\s*(?:要求|截止时间?|时间|范围|格式|规则|对象)\s*[：:]/u;

const PLACEHOLDER_WORDS = /^(?:待补充?|待定|占楼|占位|mark|mk|cy|插眼|施工中?|tbd|todo|无|略|空|删除|删|水|看看|只是看看|路过|测试|test|啊+|嗯+|哦+)$/i;
const PUNCT_ONLY_RE = /^[\s。．.!！?？~～…\-—_,，、:：;；"'“”‘’()（）\[\]【】{}<>《》|/\\]+$/u;

function unwrapCustomPattern(patternInput) {
  const raw = String(patternInput ?? '').trim();
  if (!raw) {
    throw new AnjiaError('INVALID_CONFIG', '自定义匹配模式下必须填写正则表达式。', { field: 'customPattern' });
  }
  // 支持 /pattern/flags 写法
  const literal = /^\/([\s\S]+)\/([a-z]*)$/i.exec(raw);
  let source = raw;
  let flags = '';
  if (literal) {
    source = literal[1];
    flags = literal[2].toLowerCase();
  }
  flags = Array.from(new Set(flags.replace(/[gy]/g, '').split(''))).filter((f) => 'imsu'.includes(f)).join('');
  return { source, flags: `${flags}gm`, display: raw };
}

/** 编译自定义正则；第一个捕获组作为安价内容，没有捕获组时取整个匹配。 */
export function compileCustomPattern(patternInput) {
  if (patternInput instanceof RegExp) {
    const flags = Array.from(new Set(patternInput.flags.replace(/[gy]/g, '').split(''))).filter((f) => 'imsu'.includes(f)).join('');
    return { regex: new RegExp(patternInput.source, `${flags}gm`), display: patternInput.toString() };
  }
  const { source, flags, display } = unwrapCustomPattern(patternInput);
  try {
    return { regex: new RegExp(source, flags), display };
  } catch (error) {
    throw new AnjiaError('INVALID_CONFIG', `自定义正则无法编译：${error.message}`, { field: 'customPattern' });
  }
}

function isAllowedQualifierPrefix(prefixRaw) {
  let p = prefixRaw.trim();
  if (!p) return true;
  p = p.replace(LIST_MARKER_START_RE, '').trim();
  if (!p) return true;
  let previous;
  do {
    previous = p;
    p = p.replace(/^(?:\d{1,2}|[一二三四五六七八九十]{1,3})\s*[、.．)）]\s*/u, '').trim();
    p = p.replace(/^[（(]\s*(?:\d{1,2}|[一二三四五六七八九十]{1,3})\s*[)）]\s*/u, '').trim();
  } while (p !== previous);
  if (!p) return true;
  let guard = 0;
  while (p && guard < 6) {
    const m = QUALIFIER_TOKEN_RE.exec(p);
    if (!m) return false;
    p = p.slice(m[0].length).trim();
    guard += 1;
  }
  return p === '';
}

function parseCategoryTrigger(line) {
  const m = CATEGORY_LINE_RE.exec(line);
  if (!m) return null;
  const prefix = m[1];
  const core = `安价${m[2]}`;
  const tail = m[3];

  // 形如“安价道具：xxx”
  const colonMatch = /^[ \t]*[：:]\s*/.exec(tail);
  if (colonMatch) {
    if (CALL_WORD_RE.test(core)) return null;
    const contentCol = prefix.length + core.length + colonMatch[0].length;
    return { startCol: prefix.length, contentCol, kind: 'category', inline: line.slice(contentCol) };
  }

  // 形如“安价武器”“安价魔法回路相关”
  if (tail === '') {
    if (CALL_WORD_RE.test(core)) return null;
    return { startCol: prefix.length, contentCol: line.length, kind: 'category', inline: '' };
  }

  // 形如“安价武器 爆炸结晶手雷”
  const spaceMatch = /^[ \t]+(\S[\s\S]*)$/u.exec(tail);
  if (spaceMatch) {
    if (CALL_WORD_RE.test(core)) return null;
    const content = spaceMatch[1];
    const contentCol = line.length - content.length;
    return { startCol: prefix.length, contentCol, kind: 'category', inline: content };
  }

  // 形如“安价魔法回路相关”：允许类别词后紧跟 1–6 个字的修饰语，但排除征集/结算类通知
  if (/^[\u4e00-\u9fa5A-Za-z0-9]{1,6}$/u.test(tail)) {
    if (CALL_WORD_RE.test(core + tail)) return null;
    return { startCol: prefix.length, contentCol: line.length, kind: 'category', inline: '', modifier: tail };
  }
  return null;
}

function detectLineTriggers(line, allowCategory) {
  const triggers = [];
  COLON_TRIGGER_RE.lastIndex = 0;
  let m;
  while ((m = COLON_TRIGGER_RE.exec(line))) {
    if (isAllowedQualifierPrefix(line.slice(0, m.index))) {
      triggers.push({
        startCol: m.index,
        contentCol: m.index + m[0].length,
        kind: 'colon',
        inline: line.slice(m.index + m[0].length),
      });
    }
  }
  for (const triggerRe of [SLOT_TRIGGER_RE, COPY_TRIGGER_RE]) {
    triggerRe.lastIndex = 0;
    while ((m = triggerRe.exec(line))) {
      if (isAllowedQualifierPrefix(line.slice(0, m.index))) {
        triggers.push({
          startCol: m.index,
          contentCol: m.index + m[0].length,
          kind: 'slot',
          inline: line.slice(m.index + m[0].length),
        });
      }
    }
  }
  for (const [triggerRe, kind] of [[TRIVIA_TRIGGER_RE, 'special'], [STANDALONE_TRIVIA_RE, 'special']]) {
    triggerRe.lastIndex = 0;
    while ((m = triggerRe.exec(line))) {
      const prefix = line.slice(0, m.index).trim();
      // “那么先安价特典：”这类口语前缀允许；含征集/结算词的前缀仍排除
      if (prefix.length <= 8 && !CALL_WORD_RE.test(prefix)) {
        triggers.push({
          startCol: m.index,
          contentCol: m.index + m[0].length,
          kind,
          inline: line.slice(m.index + m[0].length),
        });
      }
    }
  }
  if (allowCategory) {
    const category = parseCategoryTrigger(line);
    if (category) triggers.push(category);
  }
  triggers.sort((a, b) => a.startCol - b.startCol || a.contentCol - b.contentCol);
  return triggers;
}

function cleanBlockContent(raw) {
  let text = normalizePlainText(raw, { keepParagraphs: true });
  text = text.replace(/^[ \t]*[：:]+[ \t]*/u, '');
  if (text.length > MAX_CONTENT_CHARS) text = text.slice(0, MAX_CONTENT_CHARS).trimEnd();
  return text.trim();
}

/** 判断提取出的安价内容是否为空/占位/纯符号。 */
export function classifyContent(content) {
  const cleaned = String(content ?? '').trim();
  if (!cleaned) return { valid: false, reason: '内容为空' };
  if (PUNCT_ONLY_RE.test(cleaned)) return { valid: false, reason: '仅包含标点或符号' };
  const compact = cleaned.replace(/\s+/g, '');
  if (PLACEHOLDER_WORDS.test(compact)) return { valid: false, reason: '占位或无效内容' };
  return { valid: true, reason: null, content: cleaned };
}

function buildItem(content, meta, mode, weightInfo = null) {
  const label = makeLabel(content);
  const weight = weightInfo && Number.isFinite(weightInfo.weight) ? weightInfo.weight : 1;
  return {
    ...meta,
    content,
    label,
    key: makeProjectKey(content),
    labelKey: normalizeContentKey(label),
    mode,
    weight,
    weightMarkers: weightInfo ? weightInfo.markers.map((m) => m.raw) : [],
    weightSource: weightInfo ? describeWeightMarkers(weightInfo.markers) : '',
  };
}

/** 清洗触发内容 → 拆出权重标注 → 校验并生成项目 / 无效占位记录。 */
function pushExtracted(rawContent, meta, mode, { items, invalid, allowWeights = true }) {
  const original = cleanBlockContent(rawContent);
  // 楼主发起新一轮安价时写的“安价要求/安价截止时间/安价时间”是征集规则，不是参与者提交的安价项目
  if (SOLICITATION_RE.test(original)) return;
  const stripped = allowWeights
    ? parseWeightAnnotations(original)
    : { content: original, weight: 1, changed: false, markers: [] };
  const content = stripped.changed ? stripped.content : original;
  let verdict = classifyContent(content);
  if (!verdict.valid && stripped.changed && !content) {
    verdict = { valid: false, reason: '仅包含权重标记' };
  }
  if (verdict.valid) {
    items.push(buildItem(verdict.content, meta, mode, stripped.changed ? stripped : null));
  } else {
    invalid.push({ ...meta, content: original, reason: verdict.reason });
  }
}

/**
 * 从已清理的纯文本中提取安价。
 *
 * @param {string} text 已由 cleanUbbToText 清理的正文
 * @param {{matchMode?: string, customPattern?: string|RegExp}} [options]
 * @param {{needRawBlock?: boolean}} [internal]
 * @returns {{items:Array, invalid:Array, invalidTriggers:Array, compiledPattern?:string}}
 */
export function extractAnjiaFromText(text, options = {}) {
  const matchMode = options.matchMode || 'standard';
  if (!MATCH_MODES.includes(matchMode)) {
    throw new AnjiaError('INVALID_CONFIG', `未知的匹配模式“${matchMode}”。`, { field: 'matchMode' });
  }
  const source = String(text ?? '');
  const allowWeights = options.weighting !== false;
  const items = [];
  const invalid = [];

  if (matchMode === 'custom') {
    const { regex, display } = compileCustomPattern(options.customPattern);
    let match;
    let guard = 0;
    while ((match = regex.exec(source)) !== null) {
      guard += 1;
      if (guard > 2000) break;
      if (match[0] === '') {
        regex.lastIndex += 1;
        continue;
      }
      const rawContent = match.length > 1 && match[1] !== undefined ? match[1] : match[0];
      const meta = { trigger: 'custom', line: null, rawLength: match[0].length };
      pushExtracted(rawContent, meta, matchMode, { items, invalid, allowWeights });
    }
    return { items, invalid, matchedCount: items.length + invalid.length, pattern: display };
  }

  const lines = source.split('\n');
  const triggers = [];
  for (let i = 0; i < lines.length; i += 1) {
    const lineTriggers = detectLineTriggers(lines[i], matchMode === 'standard');
    for (const trigger of lineTriggers) triggers.push({ ...trigger, line: i });
  }

  for (let t = 0; t < triggers.length; t += 1) {
    const trigger = triggers[t];
    const next = triggers[t + 1] || null;
    const currentLine = lines[trigger.line];
    let inline = trigger.inline;
    let followingEnd = next ? next.line - 1 : lines.length - 1;

    if (next && next.line === trigger.line) {
      inline = currentLine.slice(trigger.contentCol, next.startCol);
      followingEnd = trigger.line;
    }
    const following = [];
    for (let j = trigger.line + 1; j <= followingEnd; j += 1) following.push(lines[j]);
    const rawBlock = [inline, ...following].join('\n').replace(/^\n+/, '');
    const meta = { trigger: trigger.kind, line: trigger.line, rawLength: rawBlock.length };
    pushExtracted(rawBlock, meta, matchMode, { items, invalid, allowWeights });
  }

  return { items, invalid, matchedCount: items.length + invalid.length };
}

/** 生成简短的触发片段，供异常清单展示。 */
export function previewTrigger(text, maxLength = 80) {
  return truncateText(String(text ?? '').replace(/\s+/g, ' ').trim(), maxLength);
}

export { stripLeadingListMarker };
