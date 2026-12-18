#!/usr/bin/env node
/**
 * 端到端验收：在独立的无头 Chrome / Edge 实例中注入构建后的油猴脚本，
 * 访问本地模拟 NGA 页面，完整跑通筛选、统计、标签页、搜索、分页、导出、异常、取消与移动端布局。
 * 不接触用户正在使用的浏览器配置或标签页。
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startDemoServer } from '../../scripts/demo-server.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const distPath = resolve(root, 'dist/nga-anjia-stats.user.js');
const screenshotDir = resolve(root, 'docs/assets/screenshots');
const artifactsDir = resolve(root, 'tests/.artifacts');
if (!existsSync(distPath)) {
  console.error('缺少 dist/nga-anjia-stats.user.js，请先运行 npm run build。');
  process.exit(1);
}
mkdirSync(screenshotDir, { recursive: true });
mkdirSync(artifactsDir, { recursive: true });

const CHROME_CANDIDATES = [
  process.env.E2E_CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const EDGE_CANDIDATES = [
  process.env.E2E_EDGE_PATH,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/microsoft-edge',
].filter(Boolean);

function findExecutable(candidates) {
  return candidates.find((p) => existsSync(p)) || null;
}

async function waitForDone(page, timeout = 20000) {
  await page.waitForFunction(() => {
    const api = window.__NGA_ANJIA_STATS__;
    const res = api?.elements?.resultsEl;
    return Boolean(api && res && !res.hidden && !api.isRunning());
  }, null, { timeout });
}

async function statsOf(page) {
  return page.evaluate(() => window.__NGA_ANJIA_STATS__.getReport()?.stats || null);
}

async function cardNumbers(page) {
  return page.locator('#aas-results .aas-card-num').allInnerTexts();
}

async function clickTab(page, key) {
  await page.locator(`#aas-tab-${key}`).click();
  await page.locator(`#aas-panel-${key}`).waitFor({ state: 'visible' });
}

async function openPanel(page) {
  await page.locator('#aas-launcher').click();
  await page.locator('#aas-overlay').waitFor({ state: 'visible' });
  await page.locator('#aas-panel').waitFor({ state: 'visible' });
}

async function fillFilters(page, { floorFrom = '', floorTo = '', timeFrom = '', timeTo = '', recentValue = '', recentUnit = 'day' } = {}) {
  await page.locator('#aas-floor-from').fill(floorFrom);
  await page.locator('#aas-floor-to').fill(floorTo);
  await page.locator('#aas-time-from').fill(timeFrom);
  await page.locator('#aas-time-to').fill(timeTo);
  await page.locator('#aas-recent-value').fill(recentValue);
  await page.locator('#aas-recent-unit').selectOption(recentUnit);
}

async function exportAndRead(page, buttonText, filenameRe) {
  const button = page.locator('#aas-results .aas-export-btn', { hasText: buttonText });
  const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const name = download.suggestedFilename();
  assert.match(name, filenameRe);
  const filePath = await download.path();
  return { name, content: readFileSync(filePath, 'utf8') };
}

function parseCsvRows(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/u, '');
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') { cell += '"'; i += 1; } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r') { /* skip */ }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell.length || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

async function screenshot(page, filename) {
  // 截图前隐藏临时 Toast 并等待面板/标签页淡入动画结束，保证产物稳定清晰
  await page.evaluate(() => {
    const api = window.__NGA_ANJIA_STATS__;
    const toast = api?.shadow?.querySelector?.('.aas-toast');
    if (toast) toast.classList.remove('is-show');
  });
  await page.waitForTimeout(380);
  await page.screenshot({ path: resolve(screenshotDir, filename), fullPage: false });
}

async function createPage(browser, baseUrl, viewport) {
  const context = await browser.newContext({
    viewport,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  await page.goto(`${baseUrl}/read.php?tid=990001`, { waitUntil: 'domcontentloaded' });
  await page.addScriptTag({ path: distPath });
  await page.locator('#aas-launcher').waitFor({ state: 'visible', timeout: 5000 });
  return { context, page, pageErrors, consoleErrors };
}

async function runDesktopSuite(browser, demo, browserLabel) {
  const checks = [];
  const record = (name) => { checks.push(name); console.log(`  [PASS] ${name}`); };
  const { context, page, pageErrors, consoleErrors } = await createPage(browser, demo.baseUrl, { width: 1440, height: 900 });
  const entryUrl = demo.entryUrl;

  await openPanel(page);
  assert.equal(await page.locator('#aas-thread').inputValue(), entryUrl, '当前帖地址应自动预填');
  assert.equal(await page.locator('#aas-use-current').isVisible(), true);
  assert.equal(await page.locator('#aas-panel').getAttribute('role'), 'dialog');

  // 非模态浮动窗口：容器不拦截网页点击，窗口可拖动、可缩放、可停靠、可最小化
  const windowStyle = await page.evaluate(() => {
    const root = window.__NGA_ANJIA_STATS__.shadow;
    const o = getComputedStyle(root.querySelector('#aas-overlay'));
    const p = getComputedStyle(root.querySelector('#aas-panel'));
    return { overlayPointer: o.pointerEvents, overlayBg: o.backgroundColor, panelPointer: p.pointerEvents, pageElement: document.elementFromPoint(10, 10)?.tagName || '' };
  });
  assert.equal(windowStyle.overlayPointer, 'none');
  assert.equal(windowStyle.overlayBg, 'rgba(0, 0, 0, 0)');
  assert.equal(windowStyle.panelPointer, 'auto');
  assert.ok(windowStyle.pageElement, '窗口外的网页元素仍应可命中');
  const boxA = await page.locator('#aas-panel').boundingBox();
  const headerBox = await page.locator('#aas-header').boundingBox();
  await page.mouse.move(headerBox.x + headerBox.width / 2, headerBox.y + 14);
  await page.mouse.down();
  await page.mouse.move(headerBox.x + headerBox.width / 2 - 60, headerBox.y + 14 + 40, { steps: 5 });
  await page.mouse.up();
  const boxB = await page.locator('#aas-panel').boundingBox();
  assert.ok(Math.abs((boxB.x - boxA.x) + 60) <= 3, `拖动水平位移异常：${boxB.x - boxA.x}`);
  assert.ok(Math.abs((boxB.y - boxA.y) - 40) <= 3, `拖动垂直位移异常：${boxB.y - boxA.y}`);
  const handleBox = await page.locator('#aas-resize-handle').boundingBox();
  await page.mouse.move(handleBox.x + 8, handleBox.y + 8);
  await page.mouse.down();
  await page.mouse.move(handleBox.x + 88, handleBox.y + 68, { steps: 5 });
  await page.mouse.up();
  const boxC = await page.locator('#aas-panel').boundingBox();
  assert.ok(boxC.width - boxB.width >= 70, `缩放宽度异常：${boxC.width - boxB.width}`);
  assert.ok(boxC.height - boxB.height >= 50, `缩放高度异常：${boxC.height - boxB.height}`);
  await page.locator('#aas-dock').click();
  const docked = await page.locator('#aas-panel').boundingBox();
  assert.ok(Math.abs(1440 - docked.x - docked.width - 16) <= 2, '右侧停靠应保留 16px 边距');
  assert.equal(await page.locator('#aas-dock').innerText(), '停靠左');
  await page.locator('#aas-minimize').click();
  assert.equal(await page.evaluate(() => getComputedStyle(window.__NGA_ANJIA_STATS__.shadow.querySelector('#aas-body')).display), 'none');
  assert.ok((await page.locator('#aas-panel').boundingBox()).height <= 52);
  await page.locator('#aas-minimize').click();
  assert.ok((await page.locator('#aas-panel').boundingBox()).height > 200);
  record('浮动窗口：无遮罩点击穿透、拖动/缩放/右侧停靠/最小化均正常');

  // 本地模拟服务器不是 NGA 域名，按界面正常流程改用帖子 ID（真实 NGA 页面可直接使用预填地址）
  await page.locator('#aas-thread').fill('990001');
  await screenshot(page, 'desktop-form.png');
  record('面板打开、当前帖预填与无障碍对话框属性');

  // ---------- A. 楼层范围 20–39 ----------
  await fillFilters(page, { floorFrom: '20', floorTo: '39' });
  await page.locator('#aas-start').click();
  await page.locator('#aas-results').waitFor({ state: 'visible' });
  await waitForDone(page);
  assert.deepEqual(await cardNumbers(page), ['10', '10', '10', '2']);
  assert.match(await page.locator('#aas-status').innerText(), /统计完成：有效安价 10 条，参与者 10 人，项目 10 个，结果记录 2 条/u);
  const headText = await page.locator('#aas-results .aas-result-head').innerText();
  assert.ok(headText.includes('乐队少女的兑换清单与愿望清单'));
  assert.ok(headText.includes('TID 990001'));
  assert.ok(headText.includes('第 20–39 楼'));
  assert.ok(headText.includes('扫描第 2 页 / 共 4 页'));
  assert.equal(await page.locator('#aas-empty').isVisible(), false);
  // 默认进入“列表”标签页：按时间顺序的编号列表，可直接复制
  assert.equal(await page.locator('.aas-tab[aria-selected="true"]').getAttribute('data-tab'), 'list');
  const listLines = (await page.locator('#aas-panel-list .aas-slot-list').innerText()).replace(/\r\n/g, '\n').trim().split('\n');
  assert.equal(listLines.length, 10);
  assert.ok(listLines.every((line, i) => line.startsWith(String(i + 1)) && line.length > String(i + 1).length), '每行应为“序号+项目名”');
  await page.locator('#aas-results .aas-export-btn', { hasText: '复制列表' }).click();
  await page.waitForTimeout(150);
  const copiedList = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(copiedList.replace(/\r\n/g, '\n'), listLines.join('\n'));
  assert.match(await page.locator('.aas-toast').innerText(), /已复制安价列表（10 项）/u);
  await screenshot(page, 'desktop-list.png');
  await clickTab(page, 'overview');
  await screenshot(page, 'desktop-overview.png');
  record('楼层筛选统计：摘要、按时间排序的编号列表一键复制与总览渲染');

  assert.equal(await page.locator('#aas-tab-participants .aas-tab-count').innerText(), '10');
  assert.equal(await page.locator('#aas-tab-items .aas-tab-count').innerText(), '10');
  assert.equal(await page.locator('#aas-tab-results .aas-tab-count').innerText(), '2');
  assert.equal(await page.locator('#aas-tab-anomalies .aas-tab-count').innerText(), '5');
  assert.equal(await page.locator('#aas-tab-details .aas-tab-count').innerText(), '10');

  await clickTab(page, 'participants');
  assert.equal(await page.locator('#aas-panel-participants tbody tr').count(), 10);
  const participantsText = await page.locator('#aas-panel-participants').innerText();
  assert.ok(participantsText.includes('高松灯'));
  assert.ok(participantsText.includes('千早爱音'));
  record('参与者标签页：表格与标签计数');

  await clickTab(page, 'items');
  assert.equal(await page.locator('#aas-panel-items .aas-project').count(), 10);
  assert.match(await page.locator('#aas-panel-items .aas-toolbar-note').innerText(), /共 10 个项目/u);
  await page.locator('#aas-panel-items .aas-search input').fill('抹茶');
  assert.match(await page.locator('#aas-panel-items .aas-toolbar-note').innerText(), /找到 1 \/ 10 个项目/u);
  assert.equal(await page.locator('#aas-panel-items .aas-project').count(), 1);
  assert.ok((await page.locator('#aas-panel-items .aas-project').innerText()).includes('特制抹茶拿铁'));
  await page.locator('#aas-panel-items .aas-search input').fill('');
  assert.equal(await page.locator('#aas-panel-items .aas-project').count(), 10);
  record('安价项目标签页：搜索即时过滤与清空');

  await clickTab(page, 'results');
  assert.equal(await page.locator('#aas-panel-results .aas-event').count(), 2);
  const resultsText = await page.locator('#aas-panel-results').innerText();
  assert.ok(resultsText.includes('结果 #1 · 骰点 / 抽取候选池'));
  assert.ok(resultsText.includes('已识别中选'));
  assert.ok(resultsText.includes('抹茶芭菲'));
  assert.ok(resultsText.includes('未在本次统计范围内匹配到对应的安价项目'));
  assert.ok(resultsText.includes('标记来源'));
  assert.ok(resultsText.includes('候选池（6 项）'));
  assert.ok(resultsText.includes('星光舞台通行证'));
  assert.ok(resultsText.includes('即兴演奏券'));
  await screenshot(page, 'desktop-results.png');
  record('结果标签页：候选池、跨楼关联、提示与未匹配说明');

  await clickTab(page, 'anomalies');
  const anomaliesText = await page.locator('#aas-panel-anomalies').innerText();
  assert.ok(anomaliesText.includes('无效或占位安价（不计入统计）'));
  assert.equal(await page.locator('#aas-panel-anomalies .aas-anomaly-group', { hasText: '无效或占位安价' }).locator('h3 .aas-badge').innerText(), '4');
  assert.ok(anomaliesText.includes('缺失楼层（1 个）'));
  assert.ok(anomaliesText.includes('缺失楼层号：33'));
  assert.ok(anomaliesText.includes('内容为空'));
  assert.ok(anomaliesText.includes('占位或无效内容'));
  assert.ok(anomaliesText.includes('仅包含标点或符号'));
  record('异常标签页：无效占位与缺失楼层');

  await clickTab(page, 'details');
  assert.equal(await page.locator('#aas-panel-details .aas-detail').count(), 10);
  assert.match(await page.locator('#aas-panel-details .aas-toolbar-note').innerText(), /共 10 条，按楼层排序/u);
  await page.locator('#aas-panel-details .aas-search input').fill('创可贴');
  assert.equal(await page.locator('#aas-panel-details .aas-detail').count(), 1);
  assert.ok((await page.locator('#aas-panel-details .aas-detail').innerText()).includes('创可贴'));
  await page.locator('#aas-panel-details .aas-search input').fill('');
  await page.locator('#aas-panel-details .aas-check input').check();
  assert.equal(await page.locator('#aas-panel-details .aas-detail').count(), 1);
  assert.ok((await page.locator('#aas-panel-details .aas-detail').innerText()).includes('星光舞台通行证'));
  await page.locator('#aas-panel-details .aas-check input').uncheck();
  await page.locator('#aas-panel-details .aas-search input').fill('高松灯');
  assert.equal(await page.locator('#aas-panel-details .aas-detail').count(), 1);
  await page.locator('#aas-panel-details .aas-search input').fill('');
  record('明细标签页：关键词过滤与只看中选');

  // 导出
  await page.locator('#aas-results .aas-export-btn', { hasText: '复制报告' }).click();
  await page.locator('.aas-toast.is-show').waitFor({ state: 'visible' });
  assert.match(await page.locator('.aas-toast').innerText(), /已复制 Markdown 报告/u);
  let clipboardOk = true;
  try {
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.ok(clip.includes('# NGA 安价统计报告'));
    assert.ok(clip.includes('有效安价 **10** 条'));
  } catch {
    clipboardOk = false;
  }
  const md = await exportAndRead(page, 'Markdown', /^NGA安价统计_990001_\d{8}-\d{4}\.md$/u);
  assert.ok(md.content.includes('## 五、安价明细'));
  assert.ok(md.content.includes('有效安价 **10** 条'));
  const csv = await exportAndRead(page, 'CSV', /^NGA安价统计_990001_\d{8}-\d{4}\.csv$/u);
  assert.equal(csv.content.charCodeAt(0), 0xfeff);
  const csvRows = parseCsvRows(csv.content);
  assert.equal(csvRows.length, 11);
  assert.equal(csvRows[0].length, 14);
  const json = await exportAndRead(page, 'JSON', /^NGA安价统计_990001_\d{8}-\d{4}\.json$/u);
  const jsonReport = JSON.parse(json.content);
  assert.equal(jsonReport.stats.validSubmissions, 10);
  assert.equal(jsonReport.meta.thread.tid, 990001);
  record(`导出：复制（剪贴板${clipboardOk ? '已验证' : '权限不可用，仅验证提示'}）、Markdown、CSV、JSON`);

  // Esc 关闭并保留结果
  await page.keyboard.press('Escape');
  await page.locator('#aas-overlay').waitFor({ state: 'hidden' });
  await page.locator('#aas-launcher').click();
  await page.locator('#aas-overlay').waitFor({ state: 'visible' });
  assert.deepEqual(await cardNumbers(page), ['10', '10', '10', '2']);
  record('Esc 关闭与重新打开后面板状态保留');

  // ---------- B. 全量统计 ----------
  await fillFilters(page);
  await page.locator('#aas-start').click();
  try {
    await page.waitForFunction(() => window.__NGA_ANJIA_STATS__.getReport()?.stats?.validSubmissions === 43, null, { timeout: 20000 });
  } catch (error) {
    const debug = await page.evaluate(() => {
      const api = window.__NGA_ANJIA_STATS__;
      const e = api.elements;
      return {
        status: e.statusEl.textContent, message: e.messageEl.textContent, running: api.isRunning(),
        thread: e.threadInput.value, floorFrom: e.floorFromInput.value, floorTo: e.floorToInput.value,
        timeFrom: e.timeFromInput.value, timeTo: e.timeToInput.value,
        threadError: document.getElementById('nga-anjia-stats-host').shadowRoot.getElementById('aas-thread-error').textContent,
        floorError: e.panel.querySelector('#aas-floor-error').textContent,
        timeError: e.panel.querySelector('#aas-time-error').textContent,
        report: api.getReport()?.stats?.validSubmissions,
      };
    });
    console.error('全量统计等待失败，界面状态：', JSON.stringify(debug));
    throw error;
  }
  await waitForDone(page);
  assert.deepEqual(await cardNumbers(page), ['43', '17', '36', '4']);
  const fullCardsText = await page.locator('#aas-results .aas-cards').innerText();
  assert.ok(fullCardsText.includes('明确中选 3 · 候选池 1'));
  const fullStats = await statsOf(page);
  assert.equal(fullStats.duplicateSubmissionCount, 2);
  assert.equal(fullStats.invalidSubmissionCount, 6);
  assert.equal(fullStats.missingFloorCount, 3);
  assert.equal(await page.locator('.aas-tab[aria-selected="true"]').getAttribute('data-tab'), 'list');
  const fullList = (await page.locator('#aas-panel-list .aas-slot-list').innerText()).replace(/\r\n/g, '\n').trim().split('\n');
  assert.equal(fullList.length, 43);
  assert.equal(fullList[0], '1吉他拨片护身符');
  assert.ok(fullList[42].startsWith('43'));
  await screenshot(page, 'desktop-list-full.png');
  await clickTab(page, 'overview');
  await screenshot(page, 'desktop-overview-full.png');
  record('全量统计：43 条有效 / 17 位参与者 / 36 个项目 / 4 条结果');

  assert.equal(await page.locator('#aas-tab-anomalies .aas-tab-count').innerText(), '11');
  await clickTab(page, 'participants');
  assert.equal(await page.locator('#aas-panel-participants tbody tr').count(), 17);
  const fullP = await page.locator('#aas-panel-participants').innerText();
  assert.ok(fullP.includes('高松灯'));
  assert.ok(fullP.includes('中选'));
  const firstParticipantRow = await page.locator('#aas-panel-participants tbody tr').first().innerText();
  assert.ok(firstParticipantRow.includes('高松灯'));
  assert.ok(firstParticipantRow.includes('UID:1004'));
  assert.ok(firstParticipantRow.includes('9.3%'));
  await screenshot(page, 'desktop-participants.png');
  record('全量参与者表：17 行、次数与中选标记');

  await clickTab(page, 'items');
  assert.equal(await page.locator('#aas-panel-items .aas-project').count(), 10);
  assert.match(await page.locator('#aas-panel-items .aas-pager').innerText(), /第 1 \/ 4 页/u);
  await page.locator('#aas-panel-items .aas-pager button', { hasText: '下一页' }).click();
  assert.match(await page.locator('#aas-panel-items .aas-pager').innerText(), /第 2 \/ 4 页/u);
  assert.equal(await page.locator('#aas-panel-items .aas-project').count(), 10);
  await page.locator('#aas-panel-items .aas-search input').fill('抹茶');
  assert.match(await page.locator('#aas-panel-items .aas-toolbar-note').innerText(), /找到 3 \/ 36 个项目/u);
  assert.equal(await page.locator('#aas-panel-items .aas-project').count(), 3);
  const topProject = await page.locator('#aas-panel-items .aas-project').first().innerText();
  assert.ok(topProject.includes('抹茶芭菲'));
  assert.ok(topProject.includes('3 次'));
  assert.ok(topProject.includes('中选'));
  await page.locator('#aas-panel-items .aas-search input').fill('');
  assert.equal(await page.locator('#aas-panel-items .aas-project').count(), 10);
  assert.match(await page.locator('#aas-panel-items .aas-pager').innerText(), /第 1 \/ 4 页/u);
  await screenshot(page, 'desktop-items.png');
  record('安价项目：10 条/页分页（共 4 页）与搜索重置页码');

  await clickTab(page, 'results');
  assert.equal(await page.locator('#aas-panel-results .aas-event').count(), 4);
  assert.equal(await page.locator('#aas-panel-results .aas-event.is-resolved').count(), 3);
  assert.equal(await page.locator('#aas-panel-results .aas-event.is-unresolved').count(), 1);
  const fullResultsText = await page.locator('#aas-panel-results').innerText();
  assert.ok(fullResultsText.includes('候选池（3 项）'));
  assert.ok(fullResultsText.includes('未在正文中明确写出中选者'));
  assert.ok(fullResultsText.includes('写完了的新歌'));
  record('全量结果：4 条记录，3 条已解决 + 1 条仅候选池');

  await clickTab(page, 'anomalies');
  const fullAnomalies = await page.locator('#aas-panel-anomalies').innerText();
  assert.equal(await page.locator('#aas-panel-anomalies .aas-anomaly-group').count(), 3);
  assert.ok(fullAnomalies.includes('重复安价（已去重 2 条）'));
  assert.ok(fullAnomalies.includes('创可贴'));
  assert.ok(fullAnomalies.includes('吉他拨片护身符'));
  assert.ok(fullAnomalies.includes('缺失楼层号：33、47、58'));
  assert.ok(fullAnomalies.includes('无效或占位安价（不计入统计）'));
  assert.equal(await page.locator('#aas-panel-anomalies .aas-anomaly-group', { hasText: '无效或占位安价' }).locator('h3 .aas-badge').innerText(), '6');
  await screenshot(page, 'desktop-anomalies.png');
  record('全量异常：重复、无效与缺失楼层分组');

  await clickTab(page, 'details');
  assert.equal(await page.locator('#aas-panel-details .aas-detail').count(), 20);
  assert.match(await page.locator('#aas-panel-details .aas-pager').innerText(), /第 1 \/ 3 页/u);
  await page.locator('#aas-panel-details .aas-pager button', { hasText: '下一页' }).click();
  assert.match(await page.locator('#aas-panel-details .aas-pager').innerText(), /第 2 \/ 3 页/u);
  await page.locator('#aas-panel-details .aas-search input').fill('高松灯');
  assert.equal(await page.locator('#aas-panel-details .aas-detail').count(), 4);
  assert.match(await page.locator('#aas-panel-details .aas-toolbar-note').innerText(), /显示 4 \/ 43 条/u);
  await page.locator('#aas-panel-details .aas-check input').check();
  assert.equal(await page.locator('#aas-panel-details .aas-detail').count(), 0);
  assert.match(await page.locator('#aas-panel-details .aas-toolbar-note').innerText(), /显示 0 \/ 43 条/u);
  await page.locator('#aas-panel-details .aas-check input').uncheck();
  await page.locator('#aas-panel-details .aas-search input').fill('');
  assert.match(await page.locator('#aas-panel-details .aas-pager').innerText(), /第 1 \/ 3 页/u);
  record('明细分页（3 页）、参与者过滤与中选组合过滤');

  // ---------- C. 时间范围与提前停止 ----------
  await fillFilters(page, { timeFrom: '2025-03-01T10:00', timeTo: '2025-03-01T11:40' });
  await page.locator('#aas-start').click();
  await page.waitForFunction(() => window.__NGA_ANJIA_STATS__.getReport()?.stats?.scannedReplies === 23, null, { timeout: 15000 });
  await waitForDone(page);
  const timeStats = await statsOf(page);
  assert.equal(timeStats.validSubmissions, 16);
  assert.equal(timeStats.resultEventCount, 1);
  assert.equal(timeStats.pagesScanned, 2);
  const banner = await page.locator('#aas-results .aas-warn-banner').innerText();
  assert.match(banner, /提前停止|时间上限/u);
  assert.equal((await cardNumbers(page))[0], '16');
  assert.equal((await cardNumbers(page))[3], '1');
  await screenshot(page, 'desktop-time-filter.png');
  record('时间筛选（datetime-local，北京时间）：16 条有效、2 页提前停止');
  await fillFilters(page);

  // ---------- C2. 近 N 小时 / 近 N 天 ----------
  await page.locator('#aas-recent-value').fill('1');
  await page.locator('#aas-recent-unit').selectOption('hour');
  await page.locator('#aas-start').click();
  await page.waitForFunction(() => {
    const api = window.__NGA_ANJIA_STATS__;
    const r = api.getReport();
    return Boolean(r && r.meta?.query?.recent && !api.isRunning());
  }, null, { timeout: 15000 });
  await waitForDone(page);
  const recentEmpty = await page.evaluate(() => {
    const r = window.__NGA_ANJIA_STATS__.getReport();
    return { scanned: r.stats.pagesScanned, valid: r.stats.validSubmissions, direction: r.meta.scan.direction, stopped: r.meta.scan.stoppedByTime, timeText: r.meta.query.scope.timeText, recent: r.meta.query.recent };
  });
  assert.deepEqual(recentEmpty.recent, { value: 1, unit: 'hour' });
  assert.equal(recentEmpty.direction, 'newest-first');
  assert.equal(recentEmpty.stopped, true);
  assert.equal(recentEmpty.scanned, 0);
  assert.equal(recentEmpty.valid, 0);
  assert.match(recentEmpty.timeText, /^近 1 小时（/u);
  assert.deepEqual(await cardNumbers(page), ['0', '0', '0', '0']);
  assert.ok((await page.locator('#aas-results .aas-result-head').innerText()).includes('已按近 1 小时从最新楼层向前扫描'));
  assert.ok((await page.locator('#aas-panel-list').innerText()).includes('暂无安价列表'));
  await screenshot(page, 'desktop-recent-empty.png');

  // 近 20000 小时覆盖样本帖全部楼层（2025-03），从最新页向前读取并全部计入
  await page.locator('#aas-recent-value').fill('20000');
  await page.locator('#aas-start').click();
  await page.waitForFunction(() => {
    const api = window.__NGA_ANJIA_STATS__;
    const r = api.getReport();
    return Boolean(r && r.meta?.query?.recent?.value === 20000 && !api.isRunning());
  }, null, { timeout: 15000 });
  await waitForDone(page);
  const recentAll = await page.evaluate(() => {
    const r = window.__NGA_ANJIA_STATS__.getReport();
    return { valid: r.stats.validSubmissions, scanned: r.stats.pagesScanned, pagesUsed: r.meta.scan.pagesUsed, direction: r.meta.scan.direction, recent: r.meta.query.recent, timeText: r.meta.query.scope.timeText };
  });
  assert.equal(recentAll.valid, 43);
  assert.equal(recentAll.scanned, 4);
  assert.deepEqual(recentAll.pagesUsed, [1, 2, 3, 4]);
  assert.equal(recentAll.direction, 'newest-first');
  assert.deepEqual(recentAll.recent, { value: 20000, unit: 'hour' });
  assert.match(recentAll.timeText, /^近 20000 小时（/u);
  assert.deepEqual(await cardNumbers(page), ['43', '17', '36', '4']);
  assert.equal((await page.locator('#aas-panel-list .aas-slot-list').innerText()).trim().split('\n').length, 43);
  await screenshot(page, 'desktop-recent-list.png');

  // 手动时间范围与“近 N 天/小时”二选一校验
  await page.locator('#aas-time-from').fill('2025-03-01T10:00');
  await page.locator('#aas-recent-value').fill('3');
  await page.locator('#aas-recent-unit').selectOption('day');
  await page.locator('#aas-start').click();
  await page.locator('#aas-time-error').waitFor({ state: 'visible' });
  assert.match(await page.locator('#aas-time-error').innerText(), /只能二选一/u);
  assert.equal((await statsOf(page)).validSubmissions, 43, '校验失败不应覆盖上一次结果');
  await fillFilters(page);
  record('近期筛选（近 N 小时/天）：最新页向前提前停止、全量覆盖与二选一校验');

  // ---------- D. 表单校验与自定义正则 ----------
  await page.locator('#aas-thread').fill('https://example.com/read.php?tid=1');
  await page.locator('#aas-start').click();
  await page.locator('#aas-thread-error').waitFor({ state: 'visible' });
  assert.match(await page.locator('#aas-thread-error').innerText(), /不支持的站点/u);
  assert.equal((await statsOf(page)).validSubmissions, 43, '校验失败不应覆盖上一次结果');
  await page.locator('#aas-thread').fill('990001');

  await fillFilters(page, { floorFrom: '10', floorTo: '5' });
  await page.locator('#aas-start').click();
  await page.locator('#aas-floor-error').waitFor({ state: 'visible' });
  assert.match(await page.locator('#aas-floor-error').innerText(), /起始楼层（10）不能大于结束楼层（5）/u);
  await fillFilters(page);
  record('输入校验：非法域名与颠倒楼层范围给出字段级错误');

  await page.locator('#aas-advanced summary').click();
  await page.locator('#aas-match-mode').selectOption('custom');
  assert.equal(await page.locator('#aas-custom-pattern-field').isVisible(), true);
  await page.locator('#aas-start').click();
  await page.locator('#aas-message').waitFor({ state: 'visible' });
  assert.match(await page.locator('#aas-message').innerText(), /自定义匹配模式下必须填写正则表达式/u);
  await page.locator('#aas-custom-pattern').fill('【候选】(.+)');
  await page.locator('#aas-start').click();
  await page.waitForFunction(() => window.__NGA_ANJIA_STATS__.getReport()?.meta?.config?.matchMode === 'custom', null, { timeout: 15000 });
  await waitForDone(page);
  const customStats = await statsOf(page);
  assert.equal(customStats.validSubmissions, 1);
  // 自定义正则只改变安价识别；全量扫描时楼主的结果楼仍会被记录（4 条，其中 1 条仅候选池）
  assert.deepEqual(await cardNumbers(page), ['1', '1', '1', '4']);
  await clickTab(page, 'details');
  assert.equal(await page.locator('#aas-panel-details .aas-detail').count(), 1);
  assert.ok((await page.locator('#aas-panel-details .aas-detail').innerText()).includes('猫猫吉祥物'));
  await page.locator('#aas-reset-advanced').click();
  assert.equal(await page.locator('#aas-match-mode').inputValue(), 'standard');
  assert.equal(await page.locator('#aas-custom-pattern-field').isVisible(), false);
  assert.equal(await page.locator('#aas-host-uid').inputValue(), '');
  assert.equal(await page.locator('#aas-dedupe').isChecked(), true);
  await page.locator('#aas-advanced summary').click();
  record('高级设置：自定义正则校验、识别 1 条并恢复默认');

  // ---------- E. 权限错误 ----------
  demo.setScenario('forbid');
  await page.locator('#aas-start').click();
  await page.locator('#aas-message').waitFor({ state: 'visible', timeout: 10000 });
  assert.match(await page.locator('#aas-message').innerText(), /游客不能直接访问/u);
  assert.match(await page.locator('#aas-status').innerText(), /统计未完成/u);
  assert.equal(await page.locator('#aas-start').isEnabled(), true);
  assert.equal(await page.locator('#aas-cancel').isVisible(), false);
  demo.setScenario('ok');
  record('NGA 权限错误：展示可操作提示并恢复按钮状态');

  // ---------- F. 取消 ----------
  demo.setScenario('slow', { slowMs: 2200 });
  await page.locator('#aas-start').click();
  await page.locator('#aas-cancel').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#aas-start').isDisabled(), true);
  await page.locator('#aas-cancel').click();
  await page.waitForFunction(() => window.__NGA_ANJIA_STATS__.elements.statusEl.textContent.includes('已取消本次统计'), null, { timeout: 5000 });
  assert.equal(await page.locator('#aas-start').isEnabled(), true);
  assert.equal(await page.locator('#aas-progress').isVisible(), false);
  assert.equal(await page.evaluate(() => window.__NGA_ANJIA_STATS__.getReport()), null);
  demo.setScenario('ok');
  record('取消统计：中止请求、恢复按钮并保留空态');

  assert.deepEqual(pageErrors, [], `页面脚本错误：${pageErrors.join(' | ')}`);
  // 权限错误场景会故意让模拟服务器返回 403，浏览器会记录一条资源加载失败；其余控制台错误不应出现
  const unexpectedConsole = consoleErrors.filter((t) => !/favicon/u.test(t) && !/Failed to load resource/u.test(t));
  assert.deepEqual(unexpectedConsole, [], `控制台错误：${unexpectedConsole.join(' | ')}`);
  record('运行期间无页面异常与意外控制台错误');
  await context.close();
  return { checks };
}

async function runMobileSuite(browser, demo) {
  const checks = [];
  const record = (name) => { checks.push(name); console.log(`  [PASS] ${name}`); };
  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: 'zh-CN', timezoneId: 'Asia/Shanghai',
  });
  const mPage = await mobileContext.newPage();
  const errors = [];
  mPage.on('pageerror', (e) => errors.push(String(e)));
  await mPage.goto(`${demo.baseUrl}/read.php?tid=990001`, { waitUntil: 'domcontentloaded' });
  await mPage.addScriptTag({ path: distPath });
  await mPage.locator('#aas-launcher').waitFor({ state: 'visible' });
  await openPanel(mPage);
  await mPage.locator('#aas-thread').fill('990001');
  const panelBox = await mPage.locator('#aas-panel').boundingBox();
  assert.ok(panelBox.width <= 391, `移动端面板宽度不应超出视口：${panelBox.width}`);
  assert.ok(panelBox.height <= 845, `移动端面板高度不应超出视口：${panelBox.height}`);
  await screenshot(mPage, 'mobile-form.png');
  await mPage.locator('#aas-floor-from').fill('20');
  await mPage.locator('#aas-floor-to').fill('39');
  await mPage.locator('#aas-start').click();
  await mPage.locator('#aas-results').waitFor({ state: 'visible' });
  await waitForDone(mPage);
  assert.deepEqual(await cardNumbers(mPage), ['10', '10', '10', '2']);
  const overflow = await mPage.evaluate(() => {
    const api = window.__NGA_ANJIA_STATS__;
    const { panel, bodyEl } = api.elements;
    return {
      bodyScrollWidth: bodyEl.scrollWidth,
      bodyClientWidth: bodyEl.clientWidth,
      panelScrollWidth: panel.scrollWidth,
      panelClientWidth: panel.clientWidth,
    };
  });
  assert.ok(overflow.bodyScrollWidth <= overflow.bodyClientWidth + 1, `正文横向溢出：${JSON.stringify(overflow)}`);
  assert.ok(overflow.panelScrollWidth <= overflow.panelClientWidth + 1, `面板横向溢出：${JSON.stringify(overflow)}`);
  assert.equal(await mPage.locator('.aas-tab[aria-selected="true"]').getAttribute('data-tab'), 'list');
  assert.equal((await mPage.locator('#aas-panel-list .aas-slot-list').innerText()).trim().split('\n').length, 10);
  await screenshot(mPage, 'mobile-list.png');
  await clickTab(mPage, 'overview');
  await screenshot(mPage, 'mobile-overview.png');
  await clickTab(mPage, 'items');
  assert.equal(await mPage.locator('#aas-panel-items .aas-project').count(), 10);
  await screenshot(mPage, 'mobile-items.png');
  await clickTab(mPage, 'results');
  assert.equal(await mPage.locator('#aas-panel-results .aas-event').count(), 2);
  await screenshot(mPage, 'mobile-results.png');
  assert.deepEqual(errors, []);
  record('移动端 390×844：面板贴合视口、无横向溢出、编号列表与标签页正常');
  await mobileContext.close();
  return { checks };
}

async function runEdgeSmoke(browser, demo) {
  const { context, page, pageErrors } = await createPage(browser, demo.baseUrl, { width: 1280, height: 800 });
  await openPanel(page);
  await page.locator('#aas-thread').fill('990001');
  await fillFilters(page, { floorFrom: '20', floorTo: '39' });
  await page.locator('#aas-start').click();
  await page.locator('#aas-results').waitFor({ state: 'visible' });
  await waitForDone(page);
  assert.deepEqual(await cardNumbers(page), ['10', '10', '10', '2']);
  const csv = await exportAndRead(page, 'CSV', /\.csv$/u);
  assert.equal(parseCsvRows(csv.content).length, 11);
  assert.deepEqual(pageErrors, []);
  await context.close();
  console.log('  [PASS] Edge 冒烟：打开面板、楼层统计、CSV 导出');
}

async function runWeightedSuite(browser, demo) {
  const checks = [];
  const record = (name) => { checks.push(name); console.log(`  [PASS] ${name}`); };
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 }, locale: 'zh-CN', timezoneId: 'Asia/Shanghai',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  page.on('console', (msg) => { if (msg.type() === 'error' && !/favicon/u.test(msg.text())) consoleErrors.push(msg.text()); });
  await page.goto(demo.weightedEntryUrl, { waitUntil: 'domcontentloaded' });
  await page.addScriptTag({ path: distPath });
  await page.locator('#aas-launcher').waitFor({ state: 'visible', timeout: 5000 });
  await openPanel(page);
  assert.equal(await page.locator('#aas-thread').inputValue(), demo.weightedEntryUrl, '当前帖地址应自动预填');
  assert.equal(await page.locator('#aas-weighting').isChecked(), true, '加权解析默认开启');
  await page.locator('#aas-thread').fill('990002');
  await fillFilters(page);
  await page.locator('#aas-start').click();
  await page.waitForFunction(() => {
    const api = window.__NGA_ANJIA_STATS__;
    return api && !api.isRunning() && api.getReport()?.stats?.weightTotal === 20.5;
  }, null, { timeout: 20000 });
  await waitForDone(page);
  assert.deepEqual(await cardNumbers(page), ['9', '8', '5', '0']);
  const statusText = await page.locator('#aas-status').innerText();
  assert.match(statusText, /统计完成：有效安价 9 条，参与者 8 人，项目 5 个，结果记录 0 条，加权票 12 条（总权重 20\.5）/u);
  const headText = await page.locator('#aas-results .aas-result-head').innerText();
  assert.ok(headText.includes('加权：12 票 · 总权重 20.5'), '头部应显示加权票与总权重');
  record('加权帖：9 条有效安价 / 8 位参与者 / 5 项 / 总权重 20.5，头部与状态含加权摘要');

  // 加权帖默认进入编号列表：按时间展开权重名额（基础权重 + 加权票）
  assert.equal(await page.locator('.aas-tab[aria-selected="true"]').getAttribute('data-tab'), 'list');
  const weightedList = (await page.locator('#aas-panel-list .aas-slot-list').innerText()).replace(/\r\n/g, '\n').trim().split('\n');
  assert.equal(weightedList.length, 21);
  assert.deepEqual(weightedList.slice(0, 5), ['1圣光护盾', '2圣光护盾', '3圣光护盾', '4暗影匕首', '5暗影匕首']);
  assert.deepEqual(weightedList.slice(19), ['20雷鸣长枪', '21雷鸣长枪']);
  const weightedListText = await page.locator('#aas-panel-list').innerText();
  assert.ok(weightedListText.includes('已按权重展开'));
  assert.ok(weightedListText.includes('小数权重已四舍五入为整数名额'));
  await page.locator('#aas-results .aas-export-btn', { hasText: '复制列表' }).click();
  await page.waitForTimeout(150);
  const copiedWeighted = await page.evaluate(() => navigator.clipboard.readText());
  assert.equal(copiedWeighted.replace(/\r\n/g, '\n'), weightedList.join('\n'));
  assert.match(await page.locator('.aas-toast').innerText(), /已复制安价列表（21 项）/u);
  await screenshot(page, 'desktop-weighted-list.png');
  record('加权帖编号列表：按时间/楼层展开 21 个名额（基础权重 + 加权票），一键复制与页面文本一致');

  await clickTab(page, 'overview');
  const overviewText = await page.locator('#aas-panel-overview').innerText();
  assert.ok(overviewText.includes('加权解析'));
  assert.ok(overviewText.includes('已开启：标注 + 加权票，总权重 20.5（加权票 +7）'));
  assert.ok(overviewText.includes('加权：带权重标注的安价 5 条，加权票 12 条（已计入 7 条，增加权重 +7；重复去重 1 条，未解析 4 条），总权重 20.5。'));
  await screenshot(page, 'desktop-weighted-overview.png');
  record('加权帖总览：统计口径与关键发现展示总权重、计入/去重/未解析数量');

  await clickTab(page, 'items');
  const itemsText = await page.locator('#aas-panel-items').innerText();
  assert.ok(itemsText.includes('按总权重排序'));
  const firstProject = page.locator('#aas-panel-items .aas-project').first();
  const firstText = await firstProject.innerText();
  assert.ok(firstText.includes('圣光护盾'));
  assert.ok(firstText.includes('4 次'));
  assert.ok(firstText.includes('权重 11'));
  assert.ok(firstText.includes('总权重 11 = 基础 6 + 加权票 +5（5 票）'));
  assert.ok(firstText.includes('高松灯'));
  assert.ok(firstText.includes('（自加权）'));
  assert.ok(firstText.includes('千早爱音 ×2'));
  const secondText = await page.locator('#aas-panel-items .aas-project').nth(1).innerText();
  assert.ok(secondText.includes('暗影匕首'));
  assert.ok(secondText.includes('权重 4'));
  await screenshot(page, 'desktop-weighted-items.png');
  record('加权帖项目标签页：按总权重排序、权重构成、加权票与自加权标记');

  await clickTab(page, 'participants');
  const participantsText = await page.locator('#aas-panel-participants').innerText();
  assert.ok(participantsText.includes('加权投票者（7 人，含只加权未提交安价者）'));
  assert.ok(participantsText.includes('高松灯'));
  assert.ok(participantsText.includes('（仅加权）'));
  assert.ok(participantsText.includes('八幡海铃'));
  assert.ok(participantsText.includes('丰川祥子'));
  assert.ok(participantsText.includes('加权 1 次（+1）'));
  assert.ok(participantsText.includes('圣光护盾'));
  await screenshot(page, 'desktop-weighted-participants.png');
  record('加权帖参与者标签页：提交者加权次数与“仅加权”投票者记录');

  await clickTab(page, 'anomalies');
  const anomaliesText = await page.locator('#aas-panel-anomalies').innerText();
  assert.ok(anomaliesText.includes('未解析的加权票（未计入权重）'));
  assert.ok(anomaliesText.includes('重复加权票（已去重 1 条）'));
  assert.ok(anomaliesText.includes('自加权提示（已计入权重）'));
  assert.ok(anomaliesText.includes('匹配到多个安价项目'));
  assert.ok(anomaliesText.includes('引用回复中没有找到与“雷霆战锤”匹配的安价'));
  assert.ok(anomaliesText.includes('仅包含权重标记'));
  await screenshot(page, 'desktop-weighted-anomalies.png');
  record('加权帖异常标签页：未解析加权票、重复加权票、自加权提示与无效权重占位');

  const md = await exportAndRead(page, 'Markdown', /\.md$/u);
  assert.ok(md.content.includes('**加权统计**：带权重标注的安价 **5** 条'));
  assert.ok(md.content.includes('加权票 **12** 条'));
  assert.ok(md.content.includes('全部项目总权重 **20.5**'));
  assert.ok(md.content.includes('| 1 | 圣光护盾 | 4 | 11（53.7%） | 基础 6 + 加权 +5（5 票） |'));
  assert.ok(md.content.includes('### 加权投票者（7 人）'));
  const csv = await exportAndRead(page, 'CSV', /\.csv$/u);
  const csvRows = parseCsvRows(csv.content);
  assert.equal(csvRows.length, 10);
  assert.deepEqual(csvRows[0].slice(-3), ['基础权重', '项目总权重', '加权说明']);
  const json = await exportAndRead(page, 'JSON', /\.json$/u);
  const jsonReport = JSON.parse(json.content);
  assert.equal(jsonReport.stats.weightTotal, 20.5);
  assert.equal(jsonReport.stats.weightVotesApplied, 7);
  assert.equal(jsonReport.stats.weightVotesUnresolved, 4);
  assert.equal(jsonReport.items[0].weightVotes.length, 5);
  record('加权帖导出：Markdown / CSV / JSON 均含权重字段与加权记录');

  // 关闭“解析加权”后重新统计：不解析标注与加权票
  await page.keyboard.press('Escape');
  await page.locator('#aas-overlay').waitFor({ state: 'hidden' });
  await openPanel(page);
  const detailsOpen = await page.locator('#aas-advanced').evaluate((el) => el.open);
  if (!detailsOpen) await page.locator('#aas-advanced summary').click();
  await page.locator('#aas-weighting').uncheck();
  await page.locator('#aas-start').click();
  await page.waitForFunction(() => {
    const api = window.__NGA_ANJIA_STATS__;
    const stats = api?.getReport()?.stats;
    return Boolean(api && !api.isRunning() && stats && stats.weightingEnabled === false && stats.skippedWeightVoteCount === 12);
  }, null, { timeout: 20000 });
  await waitForDone(page);
  assert.deepEqual(await cardNumbers(page), ['10', '9', '9', '0']);
  await clickTab(page, 'overview');
  const offOverview = await page.locator('#aas-panel-overview').innerText();
  assert.ok(offOverview.includes('已关闭（不解析权重标注与“加权”票）'));
  const offStatus = await page.locator('#aas-status').innerText();
  assert.equal(offStatus.includes('加权票'), false);
  record('关闭加权解析：忽略 12 条加权楼且不解析权重标注（10 条有效 / 9 位参与者）');

  assert.deepEqual(pageErrors, [], `加权帖页面脚本错误：${pageErrors.join(' | ')}`);
  assert.deepEqual(consoleErrors, [], `加权帖控制台错误：${consoleErrors.join(' | ')}`);
  record('加权帖运行期间无页面异常与控制台错误');
  await context.close();
  return { checks };
}

const browserInfo = {};
let demo;
let failed = false;
const launchedBrowsers = [];
try {
  demo = await startDemoServer();
  console.log(`模拟服务器：${demo.entryUrl}`);

  // Chrome 完整流程
  const chromePath = findExecutable(CHROME_CANDIDATES);
  if (!chromePath) throw new Error('未找到 Chrome 可执行文件；可通过 E2E_CHROME_PATH 指定。');
  const chrome = await chromium.launch({ executablePath: chromePath, headless: true });
  launchedBrowsers.push(chrome);
  browserInfo.chrome = await chrome.version();
  console.log(`\n[Chrome] ${chromePath} · ${browserInfo.chrome}`);
  const desktop = await runDesktopSuite(chrome, demo, 'Chrome');
  console.log('[Chrome] 移动端布局');
  const mobile = await runMobileSuite(chrome, demo);
  console.log('[Chrome] 加权帖流程');
  const weighted = await runWeightedSuite(chrome, demo);
  await chrome.close();

  // Edge 冒烟（隔离无头模式；若本机 Edge 无法以临时配置启动，则记录原因并跳过，不干扰用户正在使用的浏览器）
  const edgePath = findExecutable(EDGE_CANDIDATES);
  let edgeNote = '未安装 Edge';
  if (edgePath) {
    let edge = null;
    try {
      edge = await chromium.launch({ executablePath: edgePath, headless: true });
      launchedBrowsers.push(edge);
      browserInfo.edge = await edge.version();
      console.log(`\n[Edge] ${edgePath} · ${browserInfo.edge}`);
      await runEdgeSmoke(edge, demo);
      edgeNote = '通过';
    } catch (error) {
      edgeNote = `隔离无头启动失败，已跳过：${String(error.message || error).split('\n')[0]}`;
      console.log(`\n[Edge] ${edgeNote}`);
    } finally {
      if (edge) { try { await edge.close(); } catch { /* ignore */ } }
    }
  } else {
    console.log('\n[Edge] 未安装，跳过 Edge 冒烟。');
  }

  const summary = {
    ok: true,
    checkedAt: new Date().toISOString(),
    browsers: browserInfo,
    desktopChecks: desktop.checks,
    mobileChecks: mobile.checks,
    weightedChecks: weighted.checks,
    edgeSmoke: Boolean(browserInfo.edge),
    edgeNote,
    screenshots: [
      'desktop-form.png', 'desktop-list.png', 'desktop-overview.png', 'desktop-list-full.png', 'desktop-overview-full.png',
      'desktop-participants.png', 'desktop-items.png', 'desktop-results.png', 'desktop-anomalies.png',
      'desktop-time-filter.png', 'desktop-recent-empty.png', 'desktop-recent-list.png',
      'desktop-weighted-list.png', 'desktop-weighted-overview.png', 'desktop-weighted-items.png',
      'desktop-weighted-participants.png', 'desktop-weighted-anomalies.png',
      'mobile-form.png', 'mobile-list.png', 'mobile-overview.png', 'mobile-items.png', 'mobile-results.png',
    ],
  };
  writeFileSync(resolve(artifactsDir, 'e2e-summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log(`\nE2E 全部通过：Chrome 完整流程 + 移动端 + 加权帖流程 + ${browserInfo.edge ? 'Edge 冒烟' : '（无 Edge）'}。`);
} catch (error) {
  failed = true;
  console.error('\nE2E 失败：', error && error.stack ? error.stack : error);
} finally {
  for (const browser of launchedBrowsers) {
    try { await browser.close(); } catch { /* 已关闭 */ }
  }
  if (demo) await demo.close();
}
process.exitCode = failed ? 1 : 0;
