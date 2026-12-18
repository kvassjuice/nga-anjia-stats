/**
 * 统一的错误类型。code 用于程序判断，message 面向用户（中文、可操作）。
 */
export class AnjiaError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'AnjiaError';
    this.code = code;
    this.details = details;
  }
}

const ERROR_TITLES = {
  INVALID_INPUT: '输入有误',
  INVALID_CONFIG: '配置有误',
  INVALID_THREAD: '无法识别帖子',
  NOT_FOUND: '帖子不存在',
  FORBIDDEN: '无法访问帖子',
  LOGIN_REQUIRED: '需要登录',
  RATE_LIMITED: '请求过于频繁',
  NETWORK: '网络请求失败',
  TIMEOUT: '请求超时',
  PARSE_ERROR: '响应解析失败',
  EMPTY_RESPONSE: '响应为空',
  OUT_OF_RANGE: '范围超出帖子',
  MAX_PAGES: '页数超过上限',
  ABORTED: '已取消',
  UNKNOWN: '发生未知错误',
};

export function errorTitle(code) {
  return ERROR_TITLES[code] || ERROR_TITLES.UNKNOWN;
}

export function toAnjiaError(error) {
  if (error instanceof AnjiaError) return error;
  if (error && error.name === 'AbortError') {
    return new AnjiaError('ABORTED', '已取消本次统计。');
  }
  const message = error && error.message ? String(error.message) : String(error);
  return new AnjiaError('UNKNOWN', `发生未知错误：${message}`);
}

/** 将任意错误转为适合在界面/CLI 中展示的文本。 */
export function describeError(error) {
  const err = toAnjiaError(error);
  if (err.code === 'ABORTED') return err.message;
  return `${errorTitle(err.code)}：${err.message}`;
}
