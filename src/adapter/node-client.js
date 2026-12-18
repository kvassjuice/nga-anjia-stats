import { AnjiaError } from '../core/errors.js';
import { DEFAULT_BASE_URL } from '../core/constants.js';
import { normalizeThreadPage, parseThreadResponse } from '../core/thread.js';

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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

// 与 browser-client 一致：NGA 偶发截断响应（风控），用更长指数退避 + 冷却重试，
// 并在首次截断后重新握手换一个访客会话。
const DEFAULT_PARSE_RETRIES = 4;
const DEFAULT_PARSE_COOLDOWN_MS = 15000;
const MAX_PARSE_ATTEMPTS = 6;

function storeResponseCookies(jar, headers) {
  const list = typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];
  for (const raw of list) {
    const first = String(raw).split(';')[0];
    const eq = first.indexOf('=');
    if (eq > 0) jar.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
  }
}

function cookieHeader(jar) {
  return Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
}

/**
 * Node 只读客户端：先用 NGA 的访客握手取得 guestJs Cookie，再请求 JSON 接口。
 * 用于 CLI 与真实帖子集成测试；只做只读 GET，不提交任何登录凭据。
 */
export function createNodeClient(options = {}) {
  const fetchImpl = options.fetchImpl
    || (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null);
  if (!fetchImpl) throw new AnjiaError('NETWORK', '当前 Node 环境不支持 fetch（需要 Node 20 及以上）。');
  const baseUrl = String(options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/u, '');
  const requestDelayMs = Math.max(0, Number(options.requestDelayMs) || 300);
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || 20000);
  const retries = Math.min(5, Math.max(0, Number.isFinite(Number(options.retries)) ? Number(options.retries) : 2));
  const parseRetries = Math.max(0, Number.isFinite(Number(options.parseRetries)) ? Number(options.parseRetries) : DEFAULT_PARSE_RETRIES);
  const parseCooldownMs = Math.max(0, Number.isFinite(Number(options.parseCooldownMs)) ? Number(options.parseCooldownMs) : DEFAULT_PARSE_COOLDOWN_MS);
  const jar = new Map();
  let nextSlot = 0;
  let handshakePromise = null;
  let sessionReady = false;

  async function waitTurn(signal) {
    const now = Date.now();
    const slot = Math.max(now, nextSlot);
    nextSlot = slot + requestDelayMs;
    if (slot > now) await sleepAbortable(slot - now, signal);
  }

  async function rawFetch(url, { headers = {}, signal, timeoutMessage } = {}) {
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
          redirect: 'follow',
          headers: {
            'User-Agent': BROWSER_UA,
            'Accept-Language': 'zh-CN,zh;q=0.9',
            Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
            ...headers,
          },
          signal: ctrl.signal,
        });
      } catch (error) {
        if (signal && signal.aborted) throw new AnjiaError('ABORTED', '已取消本次统计。');
        if (timedOut) throw new AnjiaError('TIMEOUT', timeoutMessage || `请求超时（${Math.round(timeoutMs / 1000)} 秒）。`);
        const cause = error?.cause?.code || error?.cause?.message || error?.message || '网络错误';
        throw new AnjiaError('NETWORK', `无法连接 NGA：${cause}。请检查网络后重试。`);
      }
      storeResponseCookies(jar, response.headers);
      let text = '';
      try {
        text = await response.text();
      } catch (error) {
        if (signal && signal.aborted) throw new AnjiaError('ABORTED', '已取消本次统计。');
        if (timedOut) throw new AnjiaError('TIMEOUT', timeoutMessage || '读取响应超时。');
        throw new AnjiaError('NETWORK', `读取响应失败：${error?.message || '未知错误'}。`);
      }
      return { response, text };
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  async function handshake(tid, signal) {
    const url = `${baseUrl}/read.php?tid=${encodeURIComponent(tid)}`;
    const { response, text } = await rawFetch(url, {
      headers: { Referer: `${baseUrl}/` },
      signal,
      timeoutMessage: '连接 NGA 获取访客会话超时。',
    });
    const m = /guestJs=([^;'"\s]+)/u.exec(text);
    if (m) jar.set('guestJs', m[1]);
    if (response.status === 403 && !m) {
      throw new AnjiaError('FORBIDDEN', 'NGA 拒绝了访客访问，且未能取得访客会话。请稍后重试。');
    }
    sessionReady = true;
  }

  async function ensureHandshake(tid, signal) {
    if (sessionReady) return;
    if (!handshakePromise) {
      handshakePromise = handshake(tid, signal).finally(() => {
        handshakePromise = null;
      });
    }
    await handshakePromise;
  }

  async function fetchApiOnce(tid, pageNo, signal) {
    const url = `${baseUrl}/read.php?tid=${encodeURIComponent(tid)}&page=${encodeURIComponent(pageNo)}&__output=11`;
    const { response, text } = await rawFetch(url, {
      headers: {
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `${baseUrl}/read.php?tid=${encodeURIComponent(tid)}`,
        ...(jar.size ? { Cookie: cookieHeader(jar) } : {}),
      },
      signal,
      timeoutMessage: `读取第 ${pageNo} 页超时（${Math.round(timeoutMs / 1000)} 秒）。`,
    });

    if (!response.ok) {
      if (/访客不能直接访问|游客不能直接访问/u.test(text)) {
        throw new AnjiaError('FORBIDDEN', 'NGA 拒绝访问（游客不能直接访问）。', { needsGuestRefresh: true });
      }
      if (response.status === 429) {
        throw new AnjiaError('RATE_LIMITED', 'NGA 提示请求过于频繁（HTTP 429），请稍后再试或调大请求间隔。');
      }
      if (response.status >= 500) {
        throw new AnjiaError('NETWORK', `NGA 服务暂时不可用（HTTP ${response.status}，第 ${pageNo} 页）。`);
      }
      try {
        const data = parseThreadResponse(text);
        return normalizeThreadPage(data, { tid, page: pageNo, baseUrl });
      } catch (error) {
        if (error instanceof AnjiaError && error.code === 'FORBIDDEN' && error.details?.ngaCode === 15) {
          throw new AnjiaError('FORBIDDEN', error.message, { ...error.details, needsGuestRefresh: true });
        }
        if (error instanceof AnjiaError && ['FORBIDDEN', 'NOT_FOUND'].includes(error.code)) throw error;
        if (response.status === 403) {
          throw new AnjiaError('FORBIDDEN', `没有权限读取第 ${pageNo} 页（HTTP 403）。该帖子可能需要登录或更高权限。`);
        }
        throw new AnjiaError('NETWORK', `读取第 ${pageNo} 页失败（HTTP ${response.status}）。`);
      }
    }

    const data = parseThreadResponse(text);
    return normalizeThreadPage(data, { tid, page: pageNo, baseUrl });
  }

  async function getPage(tid, pageNo, { signal } = {}) {
    let lastError = null;
    let refreshedGuest = false;
    let attempt = 0;
    let parseFailures = 0;
    let parseSessionRefreshed = false;
    const parseLimit = Math.min(MAX_PARSE_ATTEMPTS - 1, Math.max(parseRetries, retries));
    await ensureHandshake(tid, signal);
    for (;;) {
      if (signal && signal.aborted) throw new AnjiaError('ABORTED', '已取消本次统计。');
      try {
        await waitTurn(signal);
        return await fetchApiOnce(tid, pageNo, signal);
      } catch (error) {
        let err = error instanceof AnjiaError ? error : new AnjiaError('NETWORK', String(error?.message || error));
        if (err.details?.needsGuestRefresh && !refreshedGuest) {
          refreshedGuest = true;
          sessionReady = false;
          try {
            await handshake(tid, signal);
          } catch (refreshError) {
            if (refreshError instanceof AnjiaError) throw refreshError;
            throw err;
          }
          continue;
        }
        if (err.code === 'ABORTED' || (signal && signal.aborted)) throw new AnjiaError('ABORTED', '已取消本次统计。');
        lastError = err;
        if (!isRetryable(err)) break;
        const isParse = err.code === 'PARSE_ERROR' || err.code === 'EMPTY_RESPONSE';
        if (isParse) parseFailures += 1;
        // 截断可能与当前访客会话相关：首次截断后换一个新会话再试
        if (isParse && !parseSessionRefreshed && parseFailures >= 2) {
          parseSessionRefreshed = true;
          sessionReady = false;
          try {
            await ensureHandshake(tid, signal);
          } catch {
            // 握手失败不影响后续重试
          }
        }
        const limit = isParse ? parseLimit : retries;
        if (attempt >= limit) break;
        attempt += 1;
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
