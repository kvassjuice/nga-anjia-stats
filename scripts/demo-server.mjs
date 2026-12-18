import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import {
  SAMPLE_TID,
  SAMPLE_TITLE,
  SAMPLE_USERS,
  SAMPLE_TOTAL_PAGES,
  getSamplePageData,
} from '../tests/fixtures/sample-thread.js';
import {
  WEIGHTED_TID,
  WEIGHTED_TITLE,
  WEIGHTED_TOTAL_PAGES,
  getWeightedPageData,
} from '../tests/fixtures/weighted-thread.js';

const FIXTURES = new Map([
  [SAMPLE_TID, { tid: SAMPLE_TID, title: SAMPLE_TITLE, totalPages: SAMPLE_TOTAL_PAGES, getPageData: getSamplePageData }],
  [WEIGHTED_TID, { tid: WEIGHTED_TID, title: WEIGHTED_TITLE, totalPages: WEIGHTED_TOTAL_PAGES, getPageData: getWeightedPageData }],
]);

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderPostHtml(row) {
  const author = row.lou === 0 ? '导游阿青' : (SAMPLE_USERS[row.authorid]?.username || `UID:${row.authorid}`);
  const content = escapeHtml(String(row.content || ''))
    .replace(/\[quote(?:=[^\]]*)?\][\s\S]*?\[\/quote\]/giu, '<span class="demo-quote">[引用内容已折叠]</span>')
    .replace(/\[img\][\s\S]*?\[\/img\]/giu, '<span class="demo-quote">[图片]</span>')
    .replace(/\[collapse(?:=[^\]]*)?\][\s\S]*?\[\/collapse\]/giu, '<span class="demo-quote">[折叠内容]</span>')
    .replace(/<br\s*\/?>/giu, '<br>')
    .replace(/\[dice\]([\s\S]*?)\[\/dice\]/giu, '<span class="demo-dice">[骰点 $1]</span>');
  return `<article class="demo-post" id="l${row.lou}">
    <div class="demo-post-meta"><strong>#${row.lou}</strong><span>${escapeHtml(author)}</span><span>${escapeHtml(row.postdate || '')}</span></div>
    <div class="demo-post-content">${content}</div>
  </article>`;
}

function renderDemoPage(page, rows, fixture) {
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(fixture.title)} NGA玩家社区（本地演示）</title>
<style>
  :root { color-scheme: light; }
  body { margin: 0; background: #f3eadb; color: #3b2c20; font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif; line-height: 1.7; }
  a { color: #9c311c; }
  .demo-bar { background: #5b1f10; color: #ffe9cf; padding: 10px 20px; display: flex; flex-wrap: wrap; align-items: center; gap: 14px; font-size: 14px; }
  .demo-bar strong { font-size: 17px; letter-spacing: .06em; }
  .demo-badge { margin-left: auto; background: rgba(255,255,255,.12); border: 1px solid rgba(255,255,255,.22); border-radius: 999px; padding: 2px 10px; font-size: 12px; }
  .demo-wrap { max-width: 920px; margin: 18px auto 110px; padding: 0 14px; }
  .demo-title { font-size: 22px; margin: 10px 0 6px; color: #3b1d12; }
  .demo-crumb { font-size: 13px; margin-bottom: 10px; }
  .demo-actions { display: flex; gap: 8px; flex-wrap: wrap; margin: 10px 0 16px; }
  .demo-actions a, .demo-actions button { background: #fffaf0; border: 1px solid #cdb99e; color: #5a3a27; border-radius: 8px; padding: 6px 12px; font-size: 13px; text-decoration: none; cursor: default; }
  .demo-note { background: #fff8e8; border: 1px solid #e3ca9b; color: #6d4614; border-radius: 10px; padding: 9px 12px; font-size: 13px; margin-bottom: 14px; }
  .demo-pager { display: flex; gap: 8px; flex-wrap: wrap; margin: 12px 0; font-size: 13px; }
  .demo-pager a { padding: 2px 8px; border: 1px solid #d3c2aa; border-radius: 6px; background: #fffaf0; text-decoration: none; }
  .demo-pager a.is-current { background: #7e2d18; color: #fff7ea; border-color: #7e2d18; }
  .demo-post { background: #fffdf8; border: 1px solid #e1d3be; border-radius: 10px; margin-bottom: 10px; overflow: hidden; }
  .demo-post-meta { display: flex; flex-wrap: wrap; gap: 12px; padding: 7px 14px; background: #f8f1e4; border-bottom: 1px solid #eadfce; font-size: 12px; color: #7b6a58; }
  .demo-post-meta strong { color: #8d321c; }
  .demo-post-content { padding: 11px 14px; font-size: 14px; white-space: normal; overflow-wrap: anywhere; }
  .demo-quote { color: #9b8a77; font-style: italic; }
  .demo-dice { background: #f3e3cb; color: #7e4411; border-radius: 5px; padding: 1px 6px; font-size: 12px; }
  .demo-footer { text-align: center; color: #948270; font-size: 12px; padding: 10px 0 30px; }
</style></head>
<body>
  <div class="demo-bar"><strong>N G A</strong><span>玩家社区 · 二次元跑团综合</span><span class="demo-badge">本地演示页 · 合成数据</span></div>
  <main class="demo-wrap">
    <div class="demo-crumb"><a href="/read.php?tid=${fixture.tid}">二次元跑团综合</a> › 正文</div>
    <h1 class="demo-title">${escapeHtml(fixture.title)}</h1>
    <div class="demo-actions"><a href="#">收藏主题</a><a href="#">发表回复</a><span>第 ${page} / ${fixture.totalPages} 页</span></div>
    <div class="demo-note">这是用于调试与验收的本地模拟页面（TID ${fixture.tid}），内容为虚构测试数据，不是真实 NGA 帖子。点击页面右下角的“安价统计”即可体验脚本。</div>
    <nav class="demo-pager">${Array.from({ length: fixture.totalPages }, (_, i) => i + 1).map((p) => `<a class="${p === page ? 'is-current' : ''}" href="/read.php?tid=${fixture.tid}&page=${p}">第 ${p} 页</a>`).join('')}</nav>
    <section id="m_posts">${rows.map(renderPostHtml).join('\n')}</section>
    <nav class="demo-pager">${Array.from({ length: fixture.totalPages }, (_, i) => i + 1).map((p) => `<a class="${p === page ? 'is-current' : ''}" href="/read.php?tid=${fixture.tid}&page=${p}">第 ${p} 页</a>`).join('')}</nav>
  </main>
  <div class="demo-footer">NGA 安价统计本地演示服务器 · 仅用于测试</div>
</body></html>`;
}

function notFoundJson() {
  return JSON.stringify({ error: ['2048:找不到主题', null, null], data: { __MESSAGE: [2048, '找不到主题', null, 404] } });
}

/**
 * 启动本地模拟 NGA 服务器（独立端口，仅监听 127.0.0.1）。
 * 支持场景切换：ok（正常）、slow（慢响应，用于取消测试）、forbid（权限错误）、fail（服务异常）。
 */
export function startDemoServer({ port = 0, host = '127.0.0.1' } = {}) {
  const state = { scenario: 'ok', slowMs: 1500 };
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
      if (url.pathname === '/favicon.ico') {
        res.writeHead(204);
        res.end();
        return;
      }
      if (url.pathname === '/__health') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true, scenario: state.scenario }));
        return;
      }
      if (url.pathname !== '/read.php' && url.pathname !== '/') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const tid = Number(url.searchParams.get('tid'));
      const wantsJson = url.searchParams.has('__output');
      const fixture = FIXTURES.get(tid) || null;
      const isFixture = Boolean(fixture);
      if (wantsJson) {
        if (state.scenario === 'slow') await new Promise((resolveDelay) => setTimeout(resolveDelay, state.slowMs));
        if (state.scenario === 'forbid') {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(JSON.stringify({ error: ['15:游客不能直接访问'], data: { __MESSAGE: [15, '游客不能直接访问', null, 403] } }));
          return;
        }
        if (state.scenario === 'fail') {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('service unavailable');
          return;
        }
        if (!isFixture) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(notFoundJson());
          return;
        }
        const page = Number(url.searchParams.get('page') || 1);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ data: fixture.getPageData(page), time: Math.floor(Date.now() / 1000) }));
        return;
      }
      // 普通 HTML 页面
      if (!isFixture) {
        res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><meta charset="utf-8"><title>找不到主题</title><h1>找不到主题</h1>');
        return;
      }
      const page = Math.max(1, Math.min(fixture.totalPages, Number(url.searchParams.get('page') || 1)));
      const data = fixture.getPageData(page);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(renderDemoPage(page, data.__R, fixture));
    } catch (error) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(`demo server error: ${error.message}`);
    }
  });

  return new Promise((resolveStart, rejectStart) => {
    server.once('error', rejectStart);
    server.listen(port, host, () => {
      const address = server.address();
      const baseUrl = `http://${host}:${address.port}`;
      resolveStart({
        server,
        port: address.port,
        baseUrl,
        entryUrl: `${baseUrl}/read.php?tid=${SAMPLE_TID}`,
        weightedEntryUrl: `${baseUrl}/read.php?tid=${WEIGHTED_TID}`,
        setScenario(scenario, { slowMs } = {}) {
          if (!['ok', 'slow', 'forbid', 'fail'].includes(scenario)) throw new Error(`未知场景：${scenario}`);
          state.scenario = scenario;
          if (slowMs) state.slowMs = slowMs;
        },
        close() {
          return new Promise((resolveClose) => server.close(() => resolveClose()));
        },
      });
    });
  });
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT || 4173);
  const demo = await startDemoServer({ port });
  console.log(`NGA 安价统计演示服务器已启动：`);
  console.log(`  ${demo.entryUrl}`);
  console.log(`  ${demo.weightedEntryUrl}`);
  console.log('按 Ctrl+C 结束。');
}
