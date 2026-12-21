import { normalizeDetection } from './variants.js';

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  middot: '·',
  times: '×',
  divide: '÷',
  laquo: '«',
  raquo: '»',
  copy: '©',
  reg: '®',
  trade: '™',
  bull: '•',
  deg: '°',
  plusmn: '±',
  yen: '¥',
  euro: '€',
  pound: '£',
  cent: '¢',
  sect: '§',
  para: '¶',
  micro: 'µ',
  sup2: '²',
  sup3: '³',
};

const HTML_TAGS = 'br|p|div|span|b|i|u|del|s|em|strong|font|blockquote|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6]|hr|img|a|center|pre|code|sub|sup|small|big|strike';
const HTML_BREAK_RE = new RegExp(`<(?:br\\s*/?|/p|/div|/tr|/li|/h[1-6]|hr\\s*/?)>`, 'gi');
const HTML_BLOCK_OPEN_RE = /<(?:p|div|tr|li|h[1-6])(?:\s[^>]*)?>/gi;
const HTML_TAG_RE = new RegExp(`</?(?:${HTML_TAGS})(?:\\s[^>]*)?/?>`, 'gi');

const REPLY_HEADER_RE = /^[ \t]*\[b\]Reply to \[pid=[^\]]+\]Reply\[\/pid\]\s*Post by \[uid=[^\]]+\][^\n]*?\[\/uid\][^\n]*?\[\/b\][ \t]*/gim;

const MEDIA_UBB_RE = /\[(img|attach|attachimg|flash|video|audio|music|sound|media)(?:=[^\]]*)?\][\s\S]*?\[\/\1\]/gi;
const URL_WITH_ARG_RE = /\[url=[^\]]*\]([\s\S]*?)\[\/url\]/gi;
const URL_PLAIN_RE = /\[url\]([\s\S]*?)\[\/url\]/gi;
const UID_TAG_RE = /\[uid=[^\]]*\]([\s\S]*?)\[\/uid\]/gi;
const COLLAPSE_OPEN_RE = /\[collapse(?:=[^\]]*)?\]/gi;
const COLLAPSE_CLOSE_RE = /\[\/collapse\]/gi;
const LIST_OPEN_CLOSE_RE = /\[\/?list\]/gi;
const LIST_ITEM_RE = /\[\*\]/gi;
const TABLE_BREAK_RE = /\[\/?(?:table|tr|h)\]|\[table(?:=[^\]]*)?\]/gi;
const TABLE_CELL_OPEN_RE = /\[td(?:=[^\]]*)?\]/gi;
const TABLE_CELL_CLOSE_RE = /\[\/td\]/gi;
const SIMPLE_FORMAT_RE = /\[\/?(?:b|i|u|s|del|strike|sub|sup|center|left|right|indent|quote|code|preview|tid|pid|color|size|font|align|background|bgcolor|table|tr|td|th|h|list|\*)(?:=[^\]]*)?\]/gi;
const EMOTICON_RE = /\[s:[^\]\s]{1,30}\]/gi;
const LEADING_LIST_RE = /^\s*(?:[-*•·]\s+|\d{1,2}\s*[、.．)）:：]\s*)/;
const SEPARATOR_ONLY_RE = /^[\s\-—=~*_·•.。、,，;；:：!！?？…]+$/;
const SEPARATOR_WORD_RE = /^(?:[一二三四五六七八九十百]+|\d{1,3})[、.．)）]?$/;

/** 解码常见 HTML 实体（单次遍历，避免 &amp;lt; 被二次解码为 <）。 */
export function decodeHtmlEntities(input) {
  return String(input ?? '').replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (whole, body) => {
    if (body[0] === '#') {
      const isHex = body[1] === 'x' || body[1] === 'X';
      const code = Number.parseInt(body.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return whole;
      try {
        return String.fromCodePoint(code);
      } catch {
        return whole;
      }
    }
    const value = NAMED_ENTITIES[body.toLowerCase()];
    return value === undefined ? whole : value;
  });
}

/**
 * 移除嵌套的 UBB 块（如 [quote]…[/quote]、[code]…[/code]）。
 * 使用栈匹配最外层块，避免非贪婪正则遇到嵌套 quote 时把内层尾部残留在正文里。
 */
export function removeNestedUbbBlocks(input, tagNames = ['quote', 'code']) {
  const text = String(input ?? '');
  if (!text) return '';
  const names = tagNames.join('|');
  const tokenRe = new RegExp(`\\[(\\/?)(${names})(?:=[^\\]]*)?\\]`, 'gi');
  let depth = 0;
  let removeStart = -1;
  let lastIndex = 0;
  const out = [];
  let match;
  while ((match = tokenRe.exec(text))) {
    const isClose = match[1] === '/';
    if (!isClose) {
      if (depth === 0) removeStart = match.index;
      depth += 1;
    } else if (depth > 0) {
      depth -= 1;
      if (depth === 0) {
        out.push(text.slice(lastIndex, removeStart));
        out.push('\n');
        lastIndex = tokenRe.lastIndex;
      }
    }
  }
  if (depth > 0) {
    // 有未闭合的引用/代码块：丢弃剩余部分，避免把引用内容误判为回复
    out.push(text.slice(lastIndex, removeStart));
    out.push('\n');
  } else {
    out.push(text.slice(lastIndex));
  }
  return out.join('');
}

/**
 * 将 NGA 回复正文（UBB + 少量 HTML）清理为纯文本。
 * 保留 [dice]…[/dice] 供结果识别使用，保留折叠块里的内容，去掉图片/引用/表情代码。
 */
export function cleanUbbToText(raw) {
  let text = String(raw ?? '');
  if (!text) return '';
  text = text.replace(/\r\n?/g, '\n');

  // 引用和代码块整体移除（回复里的引用不应被当作自己的安价）
  text = removeNestedUbbBlocks(text, ['quote', 'code']);
  text = text.replace(REPLY_HEADER_RE, '');

  // 先处理媒体与链接，再统一清理格式标签
  let previous;
  do {
    previous = text;
    text = text.replace(MEDIA_UBB_RE, ' ');
  } while (text !== previous);

  do {
    previous = text;
    text = text.replace(URL_WITH_ARG_RE, '$1').replace(URL_PLAIN_RE, '$1');
  } while (text !== previous);

  text = text.replace(UID_TAG_RE, '$1');
  text = text.replace(COLLAPSE_OPEN_RE, '\n').replace(COLLAPSE_CLOSE_RE, '\n');
  text = text.replace(LIST_OPEN_CLOSE_RE, '\n').replace(LIST_ITEM_RE, '\n- ');
  text = text.replace(TABLE_BREAK_RE, '\n').replace(TABLE_CELL_OPEN_RE, ' ').replace(TABLE_CELL_CLOSE_RE, ' ');
  text = text.replace(EMOTICON_RE, '');

  // HTML 换行与常见标签（只移除已知标签，保留“<摇篮曲>”这类普通文本）
  text = text.replace(HTML_BREAK_RE, '\n').replace(HTML_BLOCK_OPEN_RE, '\n').replace(HTML_TAG_RE, '');
  text = decodeHtmlEntities(text);

  // 剩余的 UBB 格式标签
  text = text.replace(SIMPLE_FORMAT_RE, '');
  // 未知的小写 UBB 标签（保留 [dice]…[/dice] 与用户自己写的 [SSR] 等普通文本）
  text = text.replace(/\[(?!\/?dice\])[a-z][a-z0-9]{0,15}(?:=[^\]]{0,80})?\]/g, '');

  text = normalizePlainText(text, { keepParagraphs: true });
  return text;
}

/** 统一的空白规范化；keepParagraphs=true 时保留至多一个空行。 */
export function normalizePlainText(input, { keepParagraphs = true } = {}) {
  let text = String(input ?? '').replace(/\r\n?/g, '\n');
  text = text.replace(/[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u206A-\u206F\uFEFF]/g, '');
  text = text.replace(/\u00a0|\u3000/g, ' ');
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n').replace(/^[ \t]+/g, '');
  text = text.replace(/[ \t]{2,}/g, ' ');
  text = text.replace(/\n{3,}/g, '\n\n');
  text = text.trim();
  if (!keepParagraphs) return text.replace(/\s+/g, ' ').trim();
  return text;
}

/** 将多行文本压成单行，便于做表格单元格或标签。 */
export function collapseWhitespace(input) {
  return normalizePlainText(input, { keepParagraphs: false });
}

/**
 * 规范化安价内容，用于去重、项目聚合与结果匹配。
 * 使用繁简/异体归一化与 NFKC 统一全半角，去掉空白和末尾标点，英文转小写。
 */
export function normalizeContentKey(input) {
  let text = String(input ?? '');
  text = text.replace(/\[dice\][\s\S]*?\[\/dice\]/gi, '');
  text = normalizeDetection(text);
  try {
    text = text.normalize('NFKC');
  } catch {
    // 某些旧环境不支持 normalize，保持原字符串
  }
  text = text.toLowerCase();
  text = text.replace(/\s+/g, '');
  text = text.replace(/^[：:]+/, '');
  text = text.replace(/[。．.!！?？~～…]+$/g, '');
  return text;
}

export function stripLeadingListMarker(line) {
  const original = String(line ?? '');
  const m = LEADING_LIST_RE.exec(normalizeDetection(original));
  return m ? original.slice(m[0].length) : original;
}

export function stripLeadingAnjiaPrefix(line) {
  const original = String(line ?? '');
  const m = /^\s*(?:第[一二三四五六七八九十百零〇两\d]+个?\s*)?(?:安价)\s*[：:]\s*/u.exec(normalizeDetection(original));
  return m ? original.slice(m[0].length) : original;
}

function isSeparatorOnlyLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return true;
  return SEPARATOR_ONLY_RE.test(trimmed) || SEPARATOR_WORD_RE.test(normalizeDetection(trimmed));
}

/**
 * 提取一条安价的“项目名”（不截断）。
 * 优先取正文里的“名/名称/名字：xxx”行，否则取第一条有意义的行。
 */
export function extractOptionTitle(content) {
  const lines = String(content ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return '';

  for (let i = 0; i < Math.min(lines.length, 4); i += 1) {
    const rawLine = stripLeadingListMarker(lines[i]);
    const m = /^(?:名|名称|名字)\s*[：:]\s*(.+)$/u.exec(normalizeDetection(rawLine));
    if (m && m[1].trim()) {
      // 归一化与原文等长：从原文同位置截取，保留用户原写法
      const originalTitle = rawLine.slice(rawLine.length - m[1].length).trim();
      if (originalTitle) return originalTitle;
    }
  }

  let chosen = '';
  for (const line of lines) {
    if (isSeparatorOnlyLine(line)) continue;
    chosen = stripLeadingAnjiaPrefix(stripLeadingListMarker(line)).trim();
    if (chosen) break;
  }
  if (!chosen) chosen = stripLeadingListMarker(lines[0]).trim() || lines[0];
  return chosen.replace(/\s+/g, ' ').trim();
}

/** 为一条安价内容生成简短展示名。 */
export function makeLabel(content, maxLength = 64) {
  const title = extractOptionTitle(content);
  return title ? truncateText(title, maxLength) : '（无内容）';
}

/**
 * 安价项目键：按项目名归并同一选项，用于“项目/次数”聚合及去重判定。
 * 同一参与者重复提交同一项目只计一次；不同参与者提交同一项目会合并计数。
 * 若项目名规范化后为空，则退回完整内容键。
 */
export function makeProjectKey(content) {
  const titleKey = normalizeContentKey(extractOptionTitle(content));
  return titleKey || normalizeContentKey(content);
}

export function truncateText(text, maxLength = 64) {
  const s = String(text ?? '');
  const chars = Array.from(s);
  if (chars.length <= maxLength) return s;
  return `${chars.slice(0, Math.max(1, maxLength - 1)).join('')}…`;
}

export function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
