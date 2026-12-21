import { AnjiaError } from './errors.js';
import { MATCH_MODES, MAX_CONTENT_CHARS } from './constants.js';
import { makeLabel, makeProjectKey, normalizeContentKey, normalizePlainText, stripLeadingListMarker, truncateText } from './text.js';
import { normalizeDetection } from './variants.js';
import { describeWeightMarkers, parseWeightAnnotations } from './weights.js';

const QUALIFIER_TOKEN = '第[一二三四五六七八九十百零〇两\\d]+(?:个|次|轮|条|项)?|自己的?|我的?|再|补充|追加|更正|修改|替换|长期|角色|人物|武学|强化(?:兑换)?|兑换|血统|技能|武器|装备|道具|魔法|器官|物品|设计|候选';
const QUALIFIER_TOKEN_RE = new RegExp(`^(?:${QUALIFIER_TOKEN})\\s*`, 'u');
const LIST_MARKER_START_RE = /^[-*•·]\s+/;
const COLON_TRIGGER_RE = /安价[ \t]*[：:]/gu;
// 带主题词/连接符的写法：“安价—预言：xxx”“安价——魔药学教授：xxx”“安价魔法史教授：xxx”“安价校长：xxx”。
// 主题词限定在 1–12 个中文字/字母/数字（可含连接符与空格），避免把“安价内容最好符合……”“安价结果可能修改”等叙述误当成提交。
const LABEL_TRIGGER_RE = /安价[ \t]*(?:[—–\-~～][ \t]*)*(?:[\u4e00-\u9fa5A-Za-z0-9][ \t]*){1,12}[：:]/gu;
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
const SOLICITATION_RE = /安价\s*(?:要求|截止时间?|时间|范围|格式|规则|对象|范例|示例|内容|说明|结果|统计|汇总|情况)\s*[：:]/u;
// 主题词触发器的排除词：这些词出现在“安价…：”中间时是征集/结算/叙述，不是安价提交
const LABEL_EXCLUDE_RE = /(?:要求|截止|时间|范围|格式|规则|对象|范例|示例|内容|说明|结果|统计|汇总|情况|的话|中奖|结算|抽取|开奖|候选|开始|开启|结束|加权|权重)/u;
// 句中口语前缀（如“我在想安价：”“前面有文字 安价：”）不是标签性主题词，不得放宽
const SPOKEN_PREFIX_RE = /(?:我|你|他|她|它|这|那|在|想|说|问|觉得|认为|算了|应该|可以|可能|还是|或者|如果|因为|所以|但是|不过|其实|只是|就是|这个|那个|什么|怎么|算不|要不要|有没|前面|后面|本次|这次|文字)/u;
// 主题词前缀白名单：名词性身份/学科/主题词（“魔药教授安价：”“魔法史教授安价：”），
// 明确列出而非任意短词，避免把“开启安价：”“我在想安价：”等口语/征集句误判为提交。
const TOPIC_PREFIX_RE = /(?:[\u4e00-\u9fa5]{1,6}(?:教授|校长|老师|学院|学|课|史|专业|方向|系|组|形象|人选|职位|角色|人物|生物|道具|武器|能力|天赋|魔法|魔药|咒语|预言|神秘人|设定|背景|剧情|剧情线))|(?:(?:魔药|魔法|草药|变形|黑魔法|炼金|占卜|飞行|草药学|魔咒)(?:学|课)?(?:教授|老师|形象|人选)?)/u;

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

function isAllowedQualifierPrefix(prefixRaw, atLineStart = false) {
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
    if (!m) {
      // 主题词前缀（如“魔药教授安价：”“魔法史教授安价：”）：行首位置、短、纯中英数、名词性，
      // 不含叙述/征集/口语词，避免把“统计安价：”“我在想安价：”“前面有文字 安价：”误判为提交。
      if (atLineStart && TOPIC_PREFIX_RE.test(p)
        && !CALL_WORD_RE.test(p) && !LABEL_EXCLUDE_RE.test(p) && !SPOKEN_PREFIX_RE.test(p)) return true;
      return false;
    }
    p = p.slice(m[0].length).trim();
    guard += 1;
  }
  return p === '';
}

/**
 * 解析类别触发（“安价道具：xxx”“安价武器 xxx”等）。
 * line 为原文，normLine 为等长的归一化文本（繁→简/全角→半角），匹配用归一化文本、返回内容切回原文。
 */
function parseCategoryTrigger(line, normLine) {
  const m = CATEGORY_LINE_RE.exec(normLine);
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
    const contentCol = prefix.length + core.length + (tail.length - spaceMatch[1].length);
    return { startCol: prefix.length, contentCol, kind: 'category', inline: line.slice(contentCol) };
  }

  // 形如“安价魔法回路相关”：允许类别词后紧跟 1–6 个字的修饰语，但排除征集/结算类通知
  if (/^[\u4e00-\u9fa5A-Za-z0-9]{1,6}$/u.test(tail)) {
    if (CALL_WORD_RE.test(core + tail)) return null;
    return { startCol: prefix.length, contentCol: line.length, kind: 'category', inline: '', modifier: tail };
  }
  return null;
}

function detectLineTriggers(line, allowCategory) {
  // 归一化文本与原文等长：触发词匹配用归一化文本，行切片仍取原文，保留用户写法
  const norm = normalizeDetection(line);
  const triggers = [];
  // 主题词前缀（如“魔药教授安价：”）只允许在行首位置生效，句中小心别放宽
  const atLineStart = (index) => !/[\u3002\uff01\uff1f\uff0c\uff1b\u2026]/u.test(norm.slice(0, index));
  COLON_TRIGGER_RE.lastIndex = 0;
  let m;
  while ((m = COLON_TRIGGER_RE.exec(norm))) {
    if (isAllowedQualifierPrefix(norm.slice(0, m.index), atLineStart(m.index))) {
      triggers.push({
        startCol: m.index,
        contentCol: m.index + m[0].length,
        kind: 'colon',
        inline: line.slice(m.index + m[0].length),
      });
    }
  }
  if (allowCategory) {
    // 主题词标签写法只在 standard 模式生效：严格模式只认冒号/槽位/特典，类别词由 category 规则负责。
    LABEL_TRIGGER_RE.lastIndex = 0;
    while ((m = LABEL_TRIGGER_RE.exec(norm))) {
      const label = m[0].slice(2, -1).replace(/[\s—–\-~～]/gu, '');
      if (!label || LABEL_EXCLUDE_RE.test(label)) continue;
      // 纯数字/中文数字归 SLOT 规则（“安价2：”）；类别词归 category 规则。避免重复计数。
      if (/^[\d一二三四五六七八九十]+$/u.test(label)) continue;
      if (CATEGORY_WORDS.some((word) => label === word)) continue;
      if (isAllowedQualifierPrefix(norm.slice(0, m.index), atLineStart(m.index))) {
        triggers.push({
          startCol: m.index,
          contentCol: m.index + m[0].length,
          kind: 'label',
          inline: line.slice(m.index + m[0].length),
        });
      }
    }
  }
  for (const triggerRe of [SLOT_TRIGGER_RE, COPY_TRIGGER_RE]) {
    triggerRe.lastIndex = 0;
    while ((m = triggerRe.exec(norm))) {
      if (isAllowedQualifierPrefix(norm.slice(0, m.index), atLineStart(m.index))) {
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
    while ((m = triggerRe.exec(norm))) {
      const prefix = norm.slice(0, m.index).trim();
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
    const category = parseCategoryTrigger(line, norm);
    if (category) triggers.push(category);
  }
  // 主题词标签与更具体的规则（特典/副本/槽位/类别组合）可能落在同一段文字上；
  // 保留具体规则，去掉重复的 label 触发，避免同一条安价多出一条“内容为空”的无效记录。
  const specificSpans = new Set(
    triggers.filter((t) => t.kind !== 'label').map((t) => `${t.startCol}:${t.contentCol}`),
  );
  const deduped = triggers.filter((t) => t.kind !== 'label' || !specificSpans.has(`${t.startCol}:${t.contentCol}`));
  deduped.sort((a, b) => a.startCol - b.startCol || a.contentCol - b.contentCol);
  return deduped;
}

function cleanBlockContent(raw) {
  let text = normalizePlainText(raw, { keepParagraphs: true });
  text = text.replace(/^[ \t]*[：:∶﹕︰]+[ \t]*/u, '');
  if (text.length > MAX_CONTENT_CHARS) text = text.slice(0, MAX_CONTENT_CHARS).trimEnd();
  return text.trim();
}

/** 判断提取出的安价内容是否为空/占位/纯符号。 */
export function classifyContent(content) {
  const cleaned = String(content ?? '').trim();
  if (!cleaned) return { valid: false, reason: '内容为空' };
  if (PUNCT_ONLY_RE.test(cleaned)) return { valid: false, reason: '仅包含标点或符号' };
  const compact = normalizeDetection(cleaned.replace(/\s+/g, ''));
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
  // 用归一化文本匹配（繁体“安價要求”、全角符号同样排除）；展示内容仍保留原文
  if (SOLICITATION_RE.test(normalizeDetection(original))) return;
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
