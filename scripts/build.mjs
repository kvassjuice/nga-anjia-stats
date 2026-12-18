import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const constantsSource = readFileSync(resolve(root, 'src/core/constants.js'), 'utf8');
const versionMatch = /export const VERSION = '([^']+)'/.exec(constantsSource);
if (!versionMatch || versionMatch[1] !== pkg.version) {
  throw new Error(`版本号不一致：package.json=${pkg.version}，constants.js=${versionMatch ? versionMatch[1] : '未找到'}`);
}
const version = pkg.version;
const repo = 'https://github.com/kvassjuice/nga-anjia-stats';
const rawBase = `https://raw.githubusercontent.com/kvassjuice/nga-anjia-stats/main/dist`;

export const USERSCRIPT_HEADER = `// ==UserScript==
// @name         NGA 安价统计
// @name:en      NGA Anjia Stats
// @namespace    ${repo}
// @version      ${version}
// @description  统计 NGA 帖子内的安价：按楼层/时间/近 N 天小时筛选，生成可直接复制的编号列表，识别加权安价与结果，汇总参与者、项目/次数/权重，处理重复、无效与缺失信息，支持 Markdown / CSV / JSON 导出。
// @description:en  Read-only statistics for "anjia" posts in NGA threads: filter by floor, Beijing time, or recent N days/hours; build a time-ordered numbered list ready to copy; parse weighted entries and results; aggregate participants, items, counts and weights; handle duplicates, invalid and missing data; export Markdown / CSV / JSON.
// @author       kvassjuice
// @license      MIT
// @homepageURL  ${repo}
// @supportURL   ${repo}/issues
// @downloadURL  ${rawBase}/nga-anjia-stats.user.js
// @updateURL    ${rawBase}/nga-anjia-stats.meta.js
// @icon         https://raw.githubusercontent.com/kvassjuice/nga-anjia-stats/main/docs/assets/icon.svg
// @match        https://bbs.nga.cn/read.php*
// @match        https://ngabbs.com/read.php*
// @match        https://nga.178.com/read.php*
// @match        https://g.nga.cn/read.php*
// @match        https://nga.donews.com/read.php*
// @match        https://*.nga.cn/read.php*
// @match        https://*.ngabbs.com/read.php*
// @match        https://*.ngacn.cc/read.php*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// @run-at       document-idle
// @noframes
// ==/UserScript==`;

mkdirSync(resolve(root, 'dist'), { recursive: true });

const common = {
  bundle: true,
  charset: 'utf8',
  legalComments: 'none',
  logLevel: 'silent',
  absWorkingDir: root,
};

await build({
  ...common,
  entryPoints: ['src/userscript/index.js'],
  format: 'iife',
  target: ['es2020'],
  banner: { js: USERSCRIPT_HEADER },
  outfile: 'dist/nga-anjia-stats.user.js',
});
writeFileSync(resolve(root, 'dist/nga-anjia-stats.meta.js'), `${USERSCRIPT_HEADER}\n`, 'utf8');

await build({
  ...common,
  entryPoints: ['src/cli-entry.js'],
  format: 'esm',
  platform: 'node',
  target: ['node20'],
  banner: { js: '#!/usr/bin/env node\n// NGA 安价统计 CLI（由 src/cli-entry.js 打包生成）' },
  outfile: 'dist/nga-anjia-stats.cli.mjs',
});

for (const file of ['dist/nga-anjia-stats.user.js', 'dist/nga-anjia-stats.meta.js', 'dist/nga-anjia-stats.cli.mjs']) {
  const full = resolve(root, file);
  const size = statSync(full).size;
  console.log(`built ${file} (${(size / 1024).toFixed(1)} KiB)`);
}
