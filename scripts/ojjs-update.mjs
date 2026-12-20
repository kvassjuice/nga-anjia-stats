#!/usr/bin/env node
/**
 * 独立 Chrome 实例（独立 profile/窗口），不碰用户正在使用的浏览器。
 * 阶段 1：打开 OJJS 登录页并等待用户手动登录（含 hCaptcha）。
 * 阶段 2：检测到登录后，在本脚本内把 v1.2.2 代码粘贴到编辑页并提交。
 */
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist/nga-anjia-stats.user.js');
const profile = resolve(root, 'tests/.artifacts/ojjs-chrome-profile');
mkdirSync(profile, { recursive: true });

const CHROME = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
].find((p) => existsSync(p));

const LOGIN_URL = 'https://openuserjs.org/login';
const EDIT_URL = 'https://openuserjs.org/scripts/kvassjuice/NGA_%E5%AE%89%E4%BB%B7%E7%BB%9F%E8%AE%A1/source';
const TARGET_VERSION = '1.2.2';

function log(...args) { console.log('[ojjs]', ...args); }

async function main() {
  const code = readFileSync(dist, 'utf8');
  log(`code bytes=${Buffer.byteLength(code)} version=${(code.match(/@version\s+([\d.]+)/) || [])[1]}`);

  const context = await chromium.launchPersistentContext(profile, {
    executablePath: CHROME,
    headless: false,
    args: ['--no-first-run', '--no-default-browser-check', '--disable-blink-features=AutomationControlled'],
    viewport: { width: 1280, height: 900 },
  });
  log('独立 Chrome 窗口已启动（独立 profile）');

  const page = context.pages()[0] || await context.newPage();
  await page.goto(LOGIN_URL, { waitUntil: 'domcontentloaded' });
  log('已打开 OJJS 登录页，请在窗口里完成登录（用户名 kvassjuice + OAuth + hCaptcha）。');
  log('等待登录完成…（最长 5 分钟）');

  const deadline = Date.now() + 8 * 60 * 1000;
  let loggedIn = false;
  while (Date.now() < deadline) {
    await page.waitForTimeout(3000);
    // 严格检测：导航栏出现 Sign Out 链接（或“退出登录”）才算登录成功
    const signOut = await page.locator('a[href="/logout"], a:has-text("Sign Out"), a:has-text("退出登录")').count().catch(() => 0);
    if (signOut > 0) {
      loggedIn = true;
      break;
    }
    // 也检查其它已打开的 OJJS 页面（登录可能跳转到首页）
    for (const p of context.pages()) {
      if (!p.url().includes('openuserjs.org')) continue;
      const so = await p.locator('a[href="/logout"], a:has-text("Sign Out"), a:has-text("退出登录")').count().catch(() => 0);
      if (so > 0) { loggedIn = true; page = p; break; }
    }
    if (loggedIn) break;
  }
  if (!loggedIn) {
    log('等待登录超时。请重新运行并先在窗口里登录。');
    await context.close();
    process.exit(2);
  }
  log('检测到登录完成，继续更新脚本…');

  let editor = context.pages().find((p) => p.url().includes('/source')) || await context.newPage();
  await editor.goto(EDIT_URL, { waitUntil: 'domcontentloaded' });
  await editor.waitForTimeout(1500);

  // 找真正的编辑入口：源码页若有 Edit 链接则点之；否则试 /edit
  const editLink = editor.locator('a:has-text("Edit"), a:has-text("编辑")').first();
  if (await editLink.count()) {
    const href = await editLink.getAttribute('href');
    log('edit link:', href);
    await editLink.click();
    await editor.waitForTimeout(1200);
  } else if (!await editor.locator('.ace_text-input').count()) {
    const editUrl = EDIT_URL.replace(/\/source$/, '/edit');
    log('try edit url:', editUrl);
    await editor.goto(editUrl, { waitUntil: 'domcontentloaded' });
    await editor.waitForTimeout(1200);
  }

  // 编辑器是 Ace：点击编辑区 → Ctrl+A → 输入新代码
  const ace = editor.locator('.ace_text-input').first();
  await ace.waitFor({ timeout: 15000 });
  await ace.click({ force: true });
  await editor.keyboard.press('ControlOrMeta+A');
  await editor.keyboard.insertText(code);
  await editor.waitForTimeout(1000);
  log('代码已粘贴');

  // 找到 Submit/Save Changes 按钮
  const submit = editor.locator('button[type="submit"], input[type="submit"]').filter({ hasText: /Save|保存|Submit|提交/i }).first();
  const candidates = await editor.locator('button[type="submit"], input[type="submit"]').all();
  log('submit candidates:', await Promise.all(candidates.map(async (c) => (await c.innerText().catch(() => '')) || (await c.getAttribute('value')))));
  await (await submit.count() ? submit : candidates[candidates.length - 1]).click();
  await editor.waitForTimeout(4000);
  log('提交完成，当前 URL:', editor.url());

  // 验证安装地址版本
  const verify = await context.newPage();
  await verify.goto('https://openuserjs.org/install/kvassjuice/NGA_%E5%AE%89%E4%BB%B7%E7%BB%9F%E8%AE%A1.user.js', { waitUntil: 'domcontentloaded' });
  const text = await verify.locator('body').innerText();
  const version = (text.match(/@version\s+([\d.]+)/) || text.match(/([\d.]+)/) || [])[1];
  log('验证版本:', version || '(未解析)');
  if (version === TARGET_VERSION) log('SUCCESS: OJJS 已更新到 ' + TARGET_VERSION);
  else log('WARNING: 版本不符，请手动检查');

  await context.close();
}

main().catch((e) => { console.error('[ojjs] ERROR:', e); process.exit(1); });
