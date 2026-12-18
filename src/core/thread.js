import { AnjiaError } from './errors.js';
import { DEFAULT_PAGE_SIZE, GENERATOR } from './constants.js';
import { decodeHtmlEntities, normalizePlainText } from './text.js';

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toIntegerOrNull(value) {
  const n = toFiniteNumber(value);
  if (n === null || !Number.isInteger(n)) return null;
  return n;
}

function extractNgaError(json) {
  const message = json && json.data && Array.isArray(json.data.__MESSAGE) ? json.data.__MESSAGE : null;
  const err = json && Array.isArray(json.error) ? json.error : null;
  let code = message ? Number(message[0]) : null;
  let text = message && message[1] ? String(message[1]) : '';
  if (!text && err && err.length) {
    const raw = String(err[0] ?? '');
    const m = /^(\d+)\s*[:：]\s*(.*)$/u.exec(raw);
    if (m) {
      if (code === null) code = Number(m[1]);
      text = m[2];
    } else {
      text = raw;
    }
  }
  const status = message && message.length > 3 ? Number(message[message.length - 1]) : null;
  return { code: Number.isFinite(code) ? code : null, text, status: Number.isFinite(status) ? status : null };
}

function mapNgaError({ code, text, status }) {
  const plain = normalizePlainText(String(text || '').replace(/<[^>]+>/g, ' '), { keepParagraphs: false });
  if (code === 15 || /游客不能直接访问|访客不能直接访问/u.test(plain)) {
    return new AnjiaError(
      'FORBIDDEN',
      'NGA 拒绝了本次读取（错误码 15：游客不能直接访问）。请确认当前浏览器已登录 NGA 并能正常打开该帖子，刷新页面后重试。',
      { ngaCode: 15 },
    );
  }
  if (code === 2048 || /找不到主题/u.test(plain)) {
    return new AnjiaError('NOT_FOUND', '帖子不存在或已被删除（错误码 2048）。请检查帖子 ID 是否正确。', { ngaCode: 2048 });
  }
  if (status === 403 || code === 403) {
    return new AnjiaError('FORBIDDEN', `没有权限读取该帖子${plain ? `：${plain}` : '（HTTP 403）'}。可能需要登录或更高权限。`, { ngaCode: code });
  }
  if (code !== null || status) {
    return new AnjiaError(
      'FORBIDDEN',
      `NGA 返回错误${code !== null ? `（错误码 ${code}）` : ''}：${plain || '未知错误'}`,
      { ngaCode: code },
    );
  }
  return new AnjiaError('FORBIDDEN', `NGA 拒绝了本次读取：${plain || '未知错误'}`, {});
}

/** 判断 JSON.parse 的报错是否属于「响应被中途截断」的典型特征。 */
function isTruncatedJsonMessage(message) {
  return /Unexpected end of JSON input|Unterminated string|Bad Unicode escape|Unterminated comment|No number after minus sign|Unexpected end of/iu.test(String(message || ''));
}

/**
 * 解析 NGA `read.php?...&__output=11` 返回的 JSON 文本（也容忍 JSONP 包装）。
 * 负责把 NGA 的业务错误转成带中文说明的 AnjiaError。
 */
export function parseThreadResponse(rawText) {
  let text = String(rawText ?? '').replace(/^\uFEFF/, '').trim();
  if (!text) throw new AnjiaError('EMPTY_RESPONSE', 'NGA 接口返回了空内容，请稍后重试。');
  // 兼容 window.script_muti_get_var_store={...}; 这类 JSONP 包装
  const jsonp = /^(?:window\.[A-Za-z0-9_$]+|var\s+[A-Za-z0-9_$]+)\s*=\s*/.exec(text);
  if (jsonp) text = text.slice(jsonp[0].length);
  text = text.replace(/;+\s*$/u, '');

  if (/^<!doctype|<html[\s>]/iu.test(text) || /^<\?xml/u.test(text)) {
    throw new AnjiaError(
      'PARSE_ERROR',
      'NGA 返回的是网页而不是 JSON 数据（可能触发了验证或风控）。脚本会自动重试；若持续失败，请稍等几分钟或在浏览器中正常打开该帖子后再试。',
      { htmlResponse: true, snippet: text.slice(0, 200) },
    );
  }

  let json;
  try {
    json = JSON.parse(text);
  } catch (error) {
    const cause = error?.message || String(error);
    // 截断响应的可靠特征：JSON 在结构中途断开（不以 } 或 ] 结尾），
    // 或报错为典型的“输入突然结束/字符串未闭合/Unicode 转义截断”。
    const looksTruncated = !/[}\]]$/u.test(text) || isTruncatedJsonMessage(cause);
    if (looksTruncated) {
      // 截断是 NGA 偶发的风控行为（同一响应短时间内字节数固定，稍候自愈），
      // 客户端会对该类错误做更长间隔的指数退避重试。
      throw new AnjiaError(
        'PARSE_ERROR',
        'NGA 返回的数据在传输中被截断（偶发风控行为）。脚本会自动延长间隔重试；若持续失败，请等待 1-2 分钟后重试。',
        { cause, truncated: true, receivedLength: text.length, head: text.slice(0, 80), tail: text.slice(-80) },
      );
    }
    throw new AnjiaError(
      'PARSE_ERROR',
      'NGA 接口返回的内容不是合法 JSON，请稍后再试或缩小楼层范围。',
      { cause },
    );
  }
  if (!json || typeof json !== 'object') {
    throw new AnjiaError('PARSE_ERROR', 'NGA 接口返回结构异常。');
  }
  if (json.error || (json.data && json.data.__MESSAGE)) {
    throw mapNgaError(extractNgaError(json));
  }
  if (!json.data || typeof json.data !== 'object') {
    throw new AnjiaError('PARSE_ERROR', 'NGA 接口响应缺少 data 字段。');
  }
  return json.data;
}

function isPlaceholderName(name) {
  if (!name) return true;
  const s = String(name).trim();
  return !s || /^UID:\d+$/i.test(s);
}

/** 解析用户展示名；接口不返回用户名时以 UID 或帖子作者名兜底。 */
export function resolveAuthor(uidRaw, users, thread, hostUids = []) {
  const uid = toIntegerOrNull(uidRaw);
  const user = uid === null ? null : (users?.[String(uid)] || users?.[uid] || null);
  const isHost = uid !== null && hostUids.includes(uid);
  let rawName = '';
  if (user) {
    const nickname = typeof user.nickname === 'string' ? user.nickname.trim() : '';
    const username = typeof user.username === 'string' ? user.username.trim() : '';
    rawName = !isPlaceholderName(nickname) ? nickname : (!isPlaceholderName(username) ? username : '');
  }
  let name = '';
  if (uid !== null && uid === thread.authorId && thread.authorName) {
    name = rawName || thread.authorName;
  } else if (rawName) {
    name = rawName;
  } else if (uid === null || uid === 0) {
    name = '未知用户';
  } else if (uid < 0) {
    name = `匿名用户${uid}`;
  } else {
    name = `UID:${uid}`;
  }
  // 仅把“接口未返回用户名、以 UID 占位”的参与者计为用户名未解析；
  // 已明确归类的“未知用户”和“匿名用户”不计入该提示。
  const nameUnresolved = /^UID:\d+$/i.test(name);
  const authorMissing = uid === null || uid === 0;
  return {
    uid,
    name,
    isHost,
    authorMissing,
    nameUnresolved,
    participantKey: uid !== null && uid !== 0 ? `uid:${uid}` : `name:${name}`,
  };
}

/**
 * 将 parseThreadResponse 的 data 规范化为页面对象。
 */
export function normalizeThreadPage(data, { tid, page, baseUrl = 'https://bbs.nga.cn' } = {}) {
  const t = data.__T;
  const rows = data.__R;
  if (!t || typeof t !== 'object' || !Array.isArray(rows)) {
    throw new AnjiaError('PARSE_ERROR', 'NGA 接口响应缺少主题或楼层数据。');
  }
  const responseTid = toIntegerOrNull(t.tid);
  if (responseTid === null || responseTid <= 0) {
    throw new AnjiaError('PARSE_ERROR', 'NGA 接口响应缺少有效的主题 ID。');
  }
  if (tid !== undefined && responseTid !== Number(tid)) {
    throw new AnjiaError('PARSE_ERROR', `接口返回的帖子 ID（${responseTid}）与请求的帖子 ID（${tid}）不一致。`);
  }

  const pageSizeRaw = toIntegerOrNull(data.__R__ROWS_PAGE);
  const pageSize = pageSizeRaw && pageSizeRaw > 0 && pageSizeRaw <= 100 ? pageSizeRaw : DEFAULT_PAGE_SIZE;
  const replies = toIntegerOrNull(t.replies);
  const rowsMeta = toIntegerOrNull(data.__ROWS);
  const observedMaxFloor = rows.reduce((max, row) => {
    const lou = toIntegerOrNull(row?.lou);
    return lou !== null && lou > max ? lou : max;
  }, -1);

  let totalRows = 0;
  if (rowsMeta && rowsMeta > 0) totalRows = rowsMeta;
  if (replies !== null && replies >= 0) totalRows = Math.max(totalRows, replies + 1);
  if (!totalRows) totalRows = Math.max(rows.length, observedMaxFloor + 1);
  const maxFloor = Math.max(totalRows - 1, observedMaxFloor, 0);
  totalRows = Math.max(totalRows, maxFloor + 1);
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));

  const authorId = toIntegerOrNull(t.authorid);
  const rawAuthor = typeof t.author === 'string' ? t.author.trim() : '';
  const authorName = rawAuthor && !isPlaceholderName(rawAuthor) ? decodeHtmlEntities(rawAuthor) : '';
  const rawTitle = typeof t.subject === 'string' ? t.subject : '';
  const title = normalizePlainText(decodeHtmlEntities(rawTitle), { keepParagraphs: false }) || `帖子 ${tid}`;

  return {
    requestedPage: Number(page),
    apiPage: toIntegerOrNull(data.__PAGE) ?? Number(page),
    baseUrl: String(baseUrl || 'https://bbs.nga.cn').replace(/\/+$/u, ''),
    thread: {
      tid: responseTid ?? Number(tid),
      title,
      authorId,
      authorName,
      fid: toIntegerOrNull(t.fid ?? data.__F?.fid),
      replyCount: replies,
      totalRows,
      pageSize,
      totalPages,
      maxFloor,
      locked: Boolean(t.locked),
      url: `${String(baseUrl || 'https://bbs.nga.cn').replace(/\/+$/u, '')}/read.php?tid=${responseTid ?? Number(tid)}`,
    },
    rows,
    users: data.__U && typeof data.__U === 'object' ? data.__U : {},
    generator: GENERATOR,
  };
}

export { isPlaceholderName, toIntegerOrNull };
