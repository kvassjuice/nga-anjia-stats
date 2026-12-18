// 诊断脚本 v2：完整复刻 node-client 的握手 + cookie 流程，抓取失败时的原始响应。
import { createNodeClient } from '../src/adapter/node-client.js';

const tid = process.argv[2] || '48039568';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const jar = new Map();

// 1) 握手
const hsRes = await fetch(`https://bbs.nga.cn/read.php?tid=${tid}`, {
  headers: { 'User-Agent': UA, Referer: 'https://bbs.nga.cn/' },
});
const hsText = await hsRes.text();
const m = /guestJs=([^;'"\s]+)/u.exec(hsText);
if (m) jar.set('guestJs', m[1]);
console.log(`handshake: status=${hsRes.status} guestJs=${m ? m[1].slice(0, 20) + '...' : 'NONE'} setCookie=${hsRes.headers.getSetCookie?.().length ?? 0}`);
for (const c of hsRes.headers.getSetCookie?.() ?? []) {
  const first = String(c).split(';')[0];
  const eq = first.indexOf('=');
  if (eq > 0) jar.set(first.slice(0, eq).trim(), first.slice(eq + 1).trim());
}
const cookie = Array.from(jar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
console.log(`cookies: ${Array.from(jar.keys()).join(', ')}`);

// 2) 带 cookie 请求 API
for (let page = 1; page <= 3; page += 1) {
  const res = await fetch(`https://bbs.nga.cn/read.php?tid=${tid}&page=${page}&__output=11`, {
    headers: {
      'User-Agent': UA,
      Accept: 'application/json, text/javascript, */*; q=0.01',
      'X-Requested-With': 'XMLHttpRequest',
      Referer: `https://bbs.nga.cn/read.php?tid=${tid}`,
      Cookie: cookie,
    },
  });
  const text = await res.text();
  const ct = res.headers.get('content-type');
  const cl = res.headers.get('content-length');
  const te = res.headers.get('transfer-encoding');
  const ce = res.headers.get('content-encoding');
  let status = 'VALID_JSON';
  try { JSON.parse(text.replace(/^(?:window\.[A-Za-z0-9_$]+|var\s+[A-Za-z0-9_$]+)\s*=/, '').replace(/;+\s*$/u, '').trim()); } catch (e) { status = `INVALID_JSON (${e.message})`; }
  console.log(`page ${page}: status=${res.status} ct=${ct} content-length=${cl} te=${te} ce=${ce} bytes=${text.length} parse=${status}`);
  if (status !== 'VALID_JSON') {
    console.log(`  head=${JSON.stringify(text.slice(0, 400))}`);
    console.log(`  tail=${JSON.stringify(text.slice(-400))}`);
    const ffd = (text.match(/\uFFFD/g) || []).length;
    if (ffd) console.log(`  replacementChars=${ffd}`);
  }
  await new Promise(r => setTimeout(r, 600));
}
