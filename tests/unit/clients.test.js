import test from 'node:test';
import assert from 'node:assert/strict';
import { AnjiaError } from '../../src/core/errors.js';
import {
  parseThreadResponse,
  normalizeThreadPage,
  resolveAuthor,
} from '../../src/core/thread.js';
import { createBrowserClient, buildApiUrl } from '../../src/adapter/browser-client.js';
import { createNodeClient } from '../../src/adapter/node-client.js';
import { getSamplePageData, SAMPLE_TID } from '../fixtures/sample-thread.js';

const API_BASE = 'https://bbs.nga.cn';

function okPage(page = 1, tid = SAMPLE_TID) {
  return JSON.stringify({ data: getSamplePageData(page), time: 1797000000 });
}

test('parseThreadResponse 解析正常 JSON/JSONP，并把 NGA 错误映射为中文错误', () => {
  assert.equal(parseThreadResponse(okPage(1)).__T.tid, SAMPLE_TID);
  assert.equal(parseThreadResponse(`\uFEFFwindow.script_muti_get_var_store=${okPage(2)};`).__PAGE, 2);

  assert.throws(() => parseThreadResponse(''), (e) => e.code === 'EMPTY_RESPONSE');
  assert.throws(() => parseThreadResponse('{bad json'), (e) => e.code === 'PARSE_ERROR');

  // 截断响应：PARSE_ERROR 且带 truncated 标记，供客户端做专项重试
  assert.throws(() => parseThreadResponse('{"data": {"__R": [{"lou": 0, "content": "abc'), (e) => {
    assert.equal(e.code, 'PARSE_ERROR');
    assert.equal(e.details.truncated, true);
    assert.match(e.message, /截断/u);
    return true;
  });

  // 返回 HTML 网页（风控/验证页面）：PARSE_ERROR 且带 htmlResponse 标记
  assert.throws(() => parseThreadResponse('<!DOCTYPE html><html><body>verify</body></html>'), (e) => {
    assert.equal(e.code, 'PARSE_ERROR');
    assert.equal(e.details.htmlResponse, true);
    return true;
  });

  const visitor = JSON.stringify({ error: ['15:游客不能直接访问'], data: { __MESSAGE: [15, '游客不能直接访问', null, 403] } });
  assert.throws(() => parseThreadResponse(visitor), (e) => {
    assert.equal(e.code, 'FORBIDDEN');
    assert.equal(e.details.ngaCode, 15);
    assert.match(e.message, /游客不能直接访问/u);
    return true;
  });

  const notFound = JSON.stringify({ error: ['2048:找不到主题', null, null], data: { __MESSAGE: [2048, '找不到主题', null, 404] } });
  assert.throws(() => parseThreadResponse(notFound), (e) => e.code === 'NOT_FOUND' && e.details.ngaCode === 2048);

  const other = JSON.stringify({ error: ['99:帖子已锁定或需要更高权限'], data: {} });
  assert.throws(() => parseThreadResponse(other), (e) => e.code === 'FORBIDDEN' && e.details.ngaCode === 99 && /99/u.test(e.message));
});

test('normalizeThreadPage 计算页数、最大楼层并校验 tid', () => {
  const page = normalizeThreadPage(getSamplePageData(1), { tid: SAMPLE_TID, page: 1, baseUrl: API_BASE });
  assert.equal(page.thread.totalPages, 4);
  assert.equal(page.thread.totalRows, 64);
  assert.equal(page.thread.maxFloor, 63);
  assert.equal(page.thread.authorName, '导游阿青');
  assert.equal(page.thread.url, `${API_BASE}/read.php?tid=${SAMPLE_TID}`);
  assert.equal(page.rows.length, 20);

  const mismatch = getSamplePageData(1);
  assert.throws(() => normalizeThreadPage(mismatch, { tid: 123, page: 1, baseUrl: API_BASE }), (e) => e.code === 'PARSE_ERROR' && /不一致/u.test(e.message));
  assert.throws(() => normalizeThreadPage({ __T: {}, __R: [] }, { tid: 1, page: 1 }), (e) => e.code === 'PARSE_ERROR');

  const minimal = normalizeThreadPage({ __T: { tid: 9, subject: 'A &amp; B', authorid: 5, replies: 0 }, __R: [{ lou: 0, pid: 0 }] }, { tid: 9, page: 1, baseUrl: 'https://ngabbs.com/' });
  assert.equal(minimal.thread.title, 'A & B');
  assert.equal(minimal.thread.pageSize, 20);
  assert.equal(minimal.thread.totalPages, 1);
  assert.equal(minimal.thread.maxFloor, 0);
  assert.equal(minimal.thread.url, 'https://ngabbs.com/read.php?tid=9');
});

test('resolveAuthor 处理用户名、楼主回退、占位与匿名/缺失 UID', () => {
  const thread = { authorId: 9000, authorName: '实际楼主名' };
  const users = {
    1001: { uid: 1001, username: '账号名', nickname: '昵称' },
    1002: { uid: 1002, username: '只有账号名', nickname: '' },
    1003: { uid: 1003, username: 'UID:1003', nickname: null },
    9000: { uid: 9000, username: 'UID:9000', nickname: null },
    '-5': { uid: -5, username: '匿名甲' },
  };
  assert.deepEqual(
    (({ uid, name, isHost, authorMissing, nameUnresolved }) => ({ uid, name, isHost, authorMissing, nameUnresolved }))(resolveAuthor(1001, users, thread, [9000])),
    { uid: 1001, name: '昵称', isHost: false, authorMissing: false, nameUnresolved: false },
  );
  assert.equal(resolveAuthor(1002, users, thread, [9000]).name, '只有账号名');
  const placeholder = resolveAuthor(1003, users, thread, [9000]);
  assert.equal(placeholder.name, 'UID:1003');
  assert.equal(placeholder.nameUnresolved, true);
  assert.equal(resolveAuthor(9000, users, thread, [9000]).name, '实际楼主名');
  assert.equal(resolveAuthor(9000, users, thread, [9000]).isHost, true);
  assert.equal(resolveAuthor(-5, users, thread, [9000]).name, '匿名甲');
  assert.equal(resolveAuthor(-6, users, thread, [9000]).name, '匿名用户-6');
  const missing = resolveAuthor(null, users, thread, [9000]);
  assert.equal(missing.name, '未知用户');
  assert.equal(missing.authorMissing, true);
  assert.equal(missing.participantKey, 'name:未知用户');
});

test('createBrowserClient 使用同源凭据、失败重试并在成功后返回规范化页面', async () => {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url, init });
    if (requests.length < 3) {
      return { ok: false, status: 503, text: async () => 'service unavailable' };
    }
    return { ok: true, status: 200, text: async () => okPage(1) };
  };
  const client = createBrowserClient({ baseUrl: API_BASE, fetchImpl, requestDelayMs: 0, timeoutMs: 1000, retries: 2 });
  const page = await client.getPage(SAMPLE_TID, 1);
  assert.equal(page.thread.tid, SAMPLE_TID);
  assert.equal(requests.length, 3);
  assert.equal(requests[0].url, buildApiUrl(API_BASE, SAMPLE_TID, 1));
  assert.equal(requests[0].url, `${API_BASE}/read.php?tid=990001&page=1&__output=11`);
  assert.equal(requests[0].init.credentials, 'include');
  assert.equal(requests[0].init.cache, 'no-store');
  assert.equal(requests[0].init.headers['X-Requested-With'], 'XMLHttpRequest');
});

test('createBrowserClient 对权限错误不重试，对 JSON 截断错误重试', async () => {
  let calls = 0;
  const forbidden = createBrowserClient({
    baseUrl: API_BASE,
    requestDelayMs: 0,
    retries: 3,
    fetchImpl: async () => {
      calls += 1;
      return { ok: false, status: 403, text: async () => '<html>访客不能直接访问</html>' };
    },
  });
  await assert.rejects(() => forbidden.getPage(1, 1), (e) => e.code === 'FORBIDDEN' && /游客不能直接访问/u.test(e.message));
  assert.equal(calls, 1);

  calls = 0;
  const truncated = createBrowserClient({
    baseUrl: API_BASE,
    requestDelayMs: 0,
    retries: 2,
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, status: 200, text: async () => (calls === 1 ? '{"data": {' : okPage(1)) };
    },
  });
  const page = await truncated.getPage(SAMPLE_TID, 1);
  assert.equal(page.thread.tid, SAMPLE_TID);
  assert.equal(calls, 2);

  // 持久截断：即使 retries 很小，PARSE_ERROR 也按截断专属策略重试（parseRetries 次），全部失败后抛错
  calls = 0;
  const alwaysTruncated = createBrowserClient({
    baseUrl: API_BASE,
    requestDelayMs: 0,
    retries: 0,
    parseRetries: 3,
    parseCooldownMs: 1,
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, status: 200, text: async () => '{"data": {' };
    },
  });
  await assert.rejects(() => alwaysTruncated.getPage(SAMPLE_TID, 1), (e) => {
    assert.equal(e.code, 'PARSE_ERROR');
    assert.equal(e.details.truncated, true);
    return true;
  });
  assert.equal(calls, 4); // 首次 + 3 次截断重试

  calls = 0;
  const notFound = createBrowserClient({
    baseUrl: API_BASE,
    requestDelayMs: 0,
    retries: 2,
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, status: 200, text: async () => JSON.stringify(getSamplePageData(99)) };
    },
  });
  await assert.rejects(() => notFound.getPage(123, 1), (e) => e.code === 'NOT_FOUND');
  assert.equal(calls, 1);
});

test('createBrowserClient 支持取消、网络错误与恢复', async () => {
  const ctrl = new AbortController();
  ctrl.abort();
  let calls = 0;
  const client = createBrowserClient({
    baseUrl: API_BASE,
    requestDelayMs: 0,
    retries: 0,
    fetchImpl: async () => {
      calls += 1;
      return { ok: true, status: 200, text: async () => okPage(1) };
    },
  });
  await assert.rejects(() => client.getPage(SAMPLE_TID, 1, { signal: ctrl.signal }), (e) => e.code === 'ABORTED');
  assert.equal(calls, 0);

  const network = createBrowserClient({
    baseUrl: API_BASE,
    requestDelayMs: 0,
    retries: 1,
    fetchImpl: async () => { throw new TypeError('fetch failed'); },
  });
  await assert.rejects(() => network.getPage(SAMPLE_TID, 1), (e) => e.code === 'NETWORK' && /fetch failed/u.test(e.message));

  // 请求间隔限速：并发两次请求的发起时间应至少间隔约 requestDelayMs
  const starts = [];
  const spaced = createBrowserClient({
    baseUrl: API_BASE,
    requestDelayMs: 70,
    retries: 0,
    fetchImpl: async () => {
      starts.push(Date.now());
      return { ok: true, status: 200, text: async () => okPage(1) };
    },
  });
  await Promise.all([spaced.getPage(SAMPLE_TID, 1), spaced.getPage(SAMPLE_TID, 2)]);
  assert.equal(starts.length, 2);
  assert.ok(starts[1] - starts[0] >= 55, `请求间隔过短：${starts[1] - starts[0]}ms`);
});

test('createNodeClient 完成 NGA 访客握手后请求 JSON，并在会话过期时刷新', async () => {
  const calls = [];
  let guestVersion = 1;
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const cookie = init.headers.Cookie || '';
    if (!url.includes('__output=11')) {
      // 握手页：返回 403 与 guestJs，同时下发 ngaPassportUid Cookie
      return {
        ok: false, status: 403,
        headers: { getSetCookie: () => ['ngaPassportUid=guest123; Path=/', 'lastvisit=1740754800; Path=/'] },
        text: async () => `<script>document.cookie='guestJs=token${guestVersion}_abc;domain=.nga.cn;path=/'</script>访客不能直接访问`,
      };
    }
    if (url.includes('tid=555') && !cookie.includes(`guestJs=token${guestVersion}_abc`)) {
      // 模拟 guestJs 失效：返回错误码 15
      return {
        ok: false, status: 403,
        headers: { getSetCookie: () => [] },
        text: async () => JSON.stringify({ error: ['15:游客不能直接访问'], data: { __MESSAGE: [15, '游客不能直接访问', null, 403] } }),
      };
    }
    return {
      ok: true, status: 200,
      headers: { getSetCookie: () => [] },
      text: async () => okPage(1, 990001),
    };
  };
  const client = createNodeClient({ baseUrl: API_BASE, fetchImpl, requestDelayMs: 0, retries: 2 });
  const page = await client.getPage(SAMPLE_TID, 1);
  assert.equal(page.thread.tid, SAMPLE_TID);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.endsWith(`/read.php?tid=${SAMPLE_TID}`));
  assert.ok(calls[1].url.includes('__output=11'));
  assert.ok(calls[1].init.headers.Cookie.includes('guestJs=token1_abc'));
  assert.ok(calls[1].init.headers.Cookie.includes('ngaPassportUid=guest123'));
  assert.ok(calls[1].init.headers.Referer.includes(`tid=${SAMPLE_TID}`));

  // 会话失效场景：首次拿到的 guestJs 被拒绝，客户端重新握手并使用新 token
  const refreshCalls = [];
  let handshakes = 0;
  let apiWithNewToken = 0;
  const refreshFetch = async (url, init) => {
    refreshCalls.push(url);
    const cookie = init.headers.Cookie || '';
    if (!url.includes('__output=11')) {
      handshakes += 1;
      return {
        ok: false, status: 403,
        headers: { getSetCookie: () => ['ngaPassportUid=guest456; Path=/'] },
        text: async () => `guestJs=token${handshakes}_xyz;`,
      };
    }
    if (cookie.includes('guestJs=token2_xyz')) {
      apiWithNewToken += 1;
      return { ok: true, status: 200, headers: { getSetCookie: () => [] }, text: async () => okPage(1) };
    }
    return {
      ok: false, status: 403,
      headers: { getSetCookie: () => [] },
      text: async () => JSON.stringify({ data: { __MESSAGE: [15, '游客不能直接访问', null, 403] } }),
    };
  };
  const refreshClient = createNodeClient({ baseUrl: API_BASE, fetchImpl: refreshFetch, requestDelayMs: 0, retries: 2 });
  const refreshed = await refreshClient.getPage(SAMPLE_TID, 2);
  assert.equal(refreshed.thread.tid, SAMPLE_TID);
  assert.equal(handshakes, 2);
  assert.equal(apiWithNewToken, 1);
  assert.equal(refreshCalls.length, 4); // 握手 → 旧会话失败 → 重新握手 → 成功
});

test('createNodeClient 对不存在帖子不重试，并在网络失败时给出中文错误', async () => {
  let calls = 0;
  const notFound = createNodeClient({
    baseUrl: API_BASE,
    requestDelayMs: 0,
    retries: 3,
    fetchImpl: async (url) => {
      calls += 1;
      if (!url.includes('__output=11')) {
        return { ok: false, status: 403, headers: { getSetCookie: () => [] }, text: async () => 'guestJs=x_1;' };
      }
      return { ok: true, status: 200, headers: { getSetCookie: () => [] }, text: async () => JSON.stringify(getSamplePageData(99)) };
    },
  });
  await assert.rejects(() => notFound.getPage(12345, 1), (e) => e.code === 'NOT_FOUND');
  assert.equal(calls, 2);

  const offline = createNodeClient({
    baseUrl: API_BASE,
    requestDelayMs: 0,
    retries: 0,
    fetchImpl: async () => { throw new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } }); },
  });
  await assert.rejects(() => offline.getPage(1, 1), (e) => e instanceof AnjiaError && e.code === 'NETWORK' && /ENOTFOUND/u.test(e.message));
});

test('createNodeClient 对截断响应做专项重试并刷新访客会话', async () => {
  let apiCalls = 0;
  let handshakes = 0;
  const fetchImpl = async (url) => {
    if (!url.includes('__output=11')) {
      handshakes += 1;
      return {
        ok: false, status: 403,
        headers: { getSetCookie: () => [`guestJs=token${handshakes}_t; Path=/`] },
        text: async () => `guestJs=token${handshakes}_t;`,
      };
    }
    apiCalls += 1;
    return { ok: true, status: 200, headers: { getSetCookie: () => [] }, text: async () => '{"data": {' };
  };
  const client = createNodeClient({
    baseUrl: API_BASE,
    fetchImpl,
    requestDelayMs: 0,
    retries: 0,
    parseRetries: 2,
    parseCooldownMs: 1,
  });
  await assert.rejects(() => client.getPage(SAMPLE_TID, 1), (e) => e.code === 'PARSE_ERROR' && e.details.truncated === true);
  // 首次 + 2 次截断重试 = 3 次 API；第 2 次失败后刷新会话 → 重新握手 1 次
  assert.equal(apiCalls, 3);
  assert.equal(handshakes, 2);
});
