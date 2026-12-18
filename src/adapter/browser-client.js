import { AnjiaError } from '../core/errors.js';
import { DEFAULT_BASE_URL } from '../core/constants.js';
import { normalizeThreadPage, parseThreadResponse } from '../core/thread.js';

export function buildApiUrl(baseUrl, tid, page) {
  const base = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/u, '');
  return `${base}/read.php?tid=${encodeURIComponent(tid)}&page=${encodeURIComponent(page)}&__output=11`;
}

function sleepAbortable(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AnjiaError('ABORTED', '已取消本次统计。'));
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function isRetryable(error) {
  return ['NETWORK', 'TIMEOUT', 'RATE_LIMITED', 'PARSE_ERROR', 'EMPTY_RESPONSE'].includes(error?.code);
}

// NGA 偶发把响应中途截断（风控行为，稍候自愈），对这类错误用更长的指数退避
// 加一次冷却重试；其余可重试错误沿用原有策略。
const DEFAULT_PARSE_RETRIES = 4; // 指数退避重试 4 次（1s/2s/4s/8s）
const DEFAULT_PARSE_COOLDOWN_MS = 15000; // 之后冷却一次再试最后一把
const MAX_PARSE_ATTEMPTS = 6;

/**
 * 浏览器同源客户端：直接使用页面所在域名的登录态请求 NGA 的只读 JSON 接口。
 * 不依赖 GM_xmlhttpRequest，因此兼容 Tampermonkey / Violentmonkey / Greasemonkey / ScriptCat。
 */
export function createBrowserClient(options = {}) {
  const fetchImpl = options.fetchImpl
    || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  if (!fetchImpl) throw new AnjiaError('NETWORK', '当前环境不支持 fetch，无法请求 NGA 接口。');
  const baseUrl = String(options.baseUrl || globalThis.location?.origin || DEFAULT_BASE_URL).replace(/\/+$/u, '');
  const requestDelayMs = Math.max(0, Number(options.requestDelayMs) || 300);
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 20000);
  const retries = Math.min(5, Math.max(0, Number.isFinite(Number(options.retries)) ? Number(options.retries) : 2));
  const parseRetries = Math.max(0, Number.isFinite(Number(options.parseRetries)) ? Number(options.parseRetries) : DEFAULT_PARSE_RETRIES);
  const parseCooldownMs = Math.max(0, Number.isFinite(Number(options.parseCooldownMs)) ? Number(options.parseCooldownMs) : DEFAULT_PARSE_COOLDOWN_MS);
  let nextSlot = 0;

  async function waitTurn(signal) {
    const now = Date.now();
    const slot = Math.max(now, nextSlot);
    nextSlot = slot + requestDelayMs;
    if (slot > now) await sleepAbortable(slot - now, signal);
  }

  async function fetchOnce(tid, pageNo, signal) {
    const url = buildApiUrl(baseUrl, tid, pageNo);
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      ctrl.abort();
    }, timeoutMs);
    const onAbort = () => ctrl.abort();
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        throw new AnjiaError('ABORTED', '已取消本次统计。');
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    try {
      let response;
      try {
        response = await fetchImpl(url, {
          method: 'GET',
          credentials: 'include',
          cache: 'no-store',
          headers: {
            Accept: 'application/json, text/javascript, */*; q=0.01',
            'X-Requested-With': 'XMLHttpRequest',
          },
          signal: ctrl.signal,
        });
      } catch (error) {
        if (signal && signal.aborted) throw new AnjiaError('ABORTED', '已取消本次统计。');
        if (timedOut) throw new AnjiaError('TIMEOUT', `读取第 ${pageNo} 页超时（${Math.round(timeoutMs / 1000)} 秒）。`);
        throw new AnjiaError('NETWORK', `读取第 ${pageNo} 页失败：${error?.message || '网络错误'}。请检查网络或刷新页面后重试。`);
      }

      let text = '';
      try {
        text = await response.text();
      } catch (error) {
        if (signal && signal.aborted) throw new AnjiaError('ABORTED', '已取消本次统计。');
        if (timedOut) throw new AnjiaError('TIMEOUT', `读取第 ${pageNo} 页超时。`);
        throw new AnjiaError('NETWORK', `读取第 ${pageNo} 页响应失败：${error?.message || '未知错误'}。`);
      }

      if (!response.ok) {
        if (/访客不能直接访问|游客不能直接访问/u.test(text)) {
          throw new AnjiaError('FORBIDDEN', 'NGA 拒绝了本次读取（游客不能直接访问）。请确认已登录 NGA 并能正常打开该帖子，刷新页面后重试。');
        }
        if (response.status === 429) {
          throw new AnjiaError('RATE_LIMITED', 'NGA 提示请求过于频繁（HTTP 429），请稍后再试或调大请求间隔。');
        }
        if (response.status >= 500) {
          throw new AnjiaError('NETWORK', `NGA 服务暂时不可用（HTTP ${response.status}，第 ${pageNo} 页）。`);
        }
        // 尝试解析 NGA 的业务错误 JSON
        try {
          const data = parseThreadResponse(text);
          return normalizeThreadPage(data, { tid, page: pageNo, baseUrl });
        } catch (error) {
          if (error instanceof AnjiaError && ['FORBIDDEN', 'NOT_FOUND'].includes(error.code)) throw error;
          if (response.status === 403) {
            throw new AnjiaError('FORBIDDEN', `没有权限读取第 ${pageNo} 页（HTTP 403）。请确认已登录并能正常打开该帖子。`);
          }
          throw new AnjiaError('NETWORK', `读取第 ${pageNo} 页失败（HTTP ${response.status}）。`);
        }
      }

      const data = parseThreadResponse(text);
      return normalizeThreadPage(data, { tid, page: pageNo, baseUrl });
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  async function getPage(tid, pageNo, { signal } = {}) {
    let lastError = null;
    let attempt = 0;
    let parseFailures = 0;
    const parseLimit = Math.min(MAX_PARSE_ATTEMPTS - 1, Math.max(parseRetries, retries));
    for (;;) {
      if (signal && signal.aborted) throw new AnjiaError('ABORTED', '已取消本次统计。');
      try {
        await waitTurn(signal);
        return await fetchOnce(tid, pageNo, signal);
      } catch (error) {
        const err = error instanceof AnjiaError ? error : new AnjiaError('NETWORK', String(error?.message || error));
        if (err.code === 'ABORTED' || (signal && signal.aborted)) throw new AnjiaError('ABORTED', '已取消本次统计。');
        lastError = err;
        if (!isRetryable(err)) break;
        const isParse = err.code === 'PARSE_ERROR' || err.code === 'EMPTY_RESPONSE';
        if (isParse) parseFailures += 1;
        const limit = isParse ? parseLimit : retries;
        if (attempt >= limit) break;
        attempt += 1;
        // 截断错误：指数退避，最后一次前额外冷却
        if (isParse) {
          const isLast = attempt >= parseLimit;
          const backoff = isLast && parseCooldownMs > 0
            ? parseCooldownMs
            : Math.min(1000 * 2 ** (parseFailures - 1), 8000);
          await sleepAbortable(backoff, signal);
        } else {
          await sleepAbortable(500 * attempt, signal);
        }
      }
    }
    throw lastError;
  }

  return { baseUrl, getPage };
}
