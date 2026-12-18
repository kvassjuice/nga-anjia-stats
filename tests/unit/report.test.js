import test from 'node:test';
import assert from 'node:assert/strict';
import {
  renderMarkdown,
  renderCsv,
  renderJson,
  buildFloorUrl,
  reportFileBase,
  countAnomalies,
} from '../../src/core/report.js';
import { analyzeSample } from '../helpers.js';

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/u, '');
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      // 忽略，交由 \n 处理
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

test('Markdown 报告包含完整章节、汇总与明细', async () => {
  const { report } = await analyzeSample();
  const md = renderMarkdown(report);
  for (const heading of ['# NGA 安价统计报告', '## 一、参与者汇总', '## 二、安价项目与次数', '## 三、结果记录', '## 四、异常与处理', '## 五、安价明细']) {
    assert.ok(md.includes(heading), `缺少章节：${heading}`);
  }
  assert.match(md, /乐队少女的兑换清单与愿望清单/u);
  assert.match(md, /TID 990001/u);
  assert.match(md, /有效安价 \*\*43\*\* 条，参与者 \*\*17\*\* 人，安价项目 \*\*36\*\* 个/u);
  assert.match(md, /结果记录 \*\*4\*\* 条（已明确中选 3 条，仅候选池 1 条/u);
  assert.match(md, /\| 1 \| 高松灯（UID:1004） \| 4 \| 9\.3% \|/u);
  assert.match(md, /抹茶芭菲/u);
  assert.match(md, /中选（第 20 楼）/u);
  assert.match(md, /结果 1 · 第 20 楼/u);
  assert.match(md, /中选标记位置\*\*：第 21 楼/u);
  assert.match(md, /缺失楼层号：33、47、58/u);
  assert.match(md, /重复安价（2 条，已去重 2 条）/u);
  assert.match(md, /无效或占位安价（6 条，不计入统计）/u);
  assert.match(md, /1\. \*\*\[第 2 楼\]\(https:\/\/bbs\.nga\.cn\/read\.php\?tid=990001&page=1#pid7000002Anchor\)\*\*/u);
  assert.match(md, /被折叠的隐藏选项/u);
  assert.ok(md.endsWith('\n'));
  assert.equal(md.includes('undefined'), false);
  assert.equal(md.includes('NaN'), false);
});

test('Markdown 报告对论坛内容做 HTML 转义与表格管道符转义', async () => {
  const { report } = await analyzeSample();
  const evil = JSON.parse(JSON.stringify(report));
  evil.meta.thread.title = '<img src=x onerror=alert(1)> | 标题';
  evil.participants[0].name = '<script>alert(2)</script> | 坏名字';
  evil.items[0].label = '<b>加粗</b> | 管道';
  evil.submissions[0].content = '<script>alert(3)</script>\n第二行 | 管道';
  evil.submissions[0].participantName = '<svg onload=alert(4)>';
  const md = renderMarkdown(evil);
  assert.equal(md.includes('<script>'), false);
  assert.equal(md.includes('<img src=x'), false);
  assert.equal(md.includes('<svg onload'), false);
  assert.equal(md.includes('<b>加粗</b>'), false);
  assert.ok(md.includes('&lt;img src=x onerror=alert(1)&gt; \\| 标题'));
  assert.ok(md.includes('&lt;script&gt;alert(3)&lt;/script&gt;'));
  assert.ok(md.includes('第二行 \\| 管道'));
});

test('Markdown 空结果与越界范围有清晰说明', async () => {
  const out = await analyzeSample({ query: { floorFrom: '64', floorTo: '99' } });
  const md = renderMarkdown(out.report);
  assert.match(md, /范围提示/u);
  assert.match(md, /起始楼层 64 超出帖子范围/u);
  assert.match(md, /未识别到有效安价/u);
  assert.match(md, /没有识别到结果记录/u);
  assert.equal(countAnomalies(out.report), 1);
});

test('CSV 导出带 BOM、表头、全部明细，并防止公式注入', async () => {
  const { report } = await analyzeSample();
  const csv = renderCsv(report);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.ok(csv.endsWith('\r\n'));
  const rows = parseCsv(csv);
  assert.equal(rows.length, report.submissions.length + 1);
  assert.deepEqual(rows[0], ['楼层', '发帖时间', '参与者', 'UID', '是否楼主', '安价项目', '安价内容', '项目出现次数', '是否中选', '是否重复保留', '备注', 'PID', '页码', '链接']);
  assert.equal(rows.every((r) => r.length === 14), true);
  const wonRow = rows.find((r) => r[0] === '3');
  assert.equal(wonRow[2], '千早爱音');
  assert.equal(wonRow[5], '抹茶芭菲');
  assert.equal(wonRow[7], '3');
  assert.equal(wonRow[8], '是');
  assert.equal(wonRow[13], 'https://bbs.nga.cn/read.php?tid=990001&page=1#pid7000003Anchor');
  // 明细按楼层排序
  const floors = rows.slice(1).map((r) => Number(r[0]));
  assert.deepEqual(floors, floors.slice().sort((a, b) => a - b));

  // 公式注入与引号/换行转义
  const evil = JSON.parse(JSON.stringify(report));
  evil.submissions = [
    { ...evil.submissions[0], floor: 1, content: '=cmd|\' /C calc\'!A0', participantName: '+恶意用户', label: '-选项', timeText: '@时间' },
    { ...evil.submissions[0], floor: 2, content: '正常,带"引号"\n和换行', participantName: '正常用户', label: '正常选项', timeText: '2025-03-01 10:00' },
  ];
  const evilCsv = renderCsv(evil);
  const evilRows = parseCsv(evilCsv);
  assert.equal(evilRows.length, 3);
  assert.equal(evilRows[1][2], "'+恶意用户");
  assert.equal(evilRows[1][1], "'@时间");
  assert.equal(evilRows[1][5], "'-选项");
  assert.equal(evilRows[1][6], "'=cmd|' /C calc'!A0");
  assert.equal(evilRows[2][6], '正常,带"引号"\n和换行');
});

test('JSON 导出可往返解析，链接与文件名辅助函数正确', async () => {
  const { report } = await analyzeSample();
  const json = renderJson(report);
  assert.deepEqual(JSON.parse(json), report);
  assert.equal(renderJson(report, { pretty: false }).includes('\n'), false);
  assert.equal(reportFileBase(report), 'NGA安价统计_990001_20261218-2130');
  assert.equal(
    buildFloorUrl(report, { floor: 20, pid: 7000020, page: 2 }),
    'https://bbs.nga.cn/read.php?tid=990001&page=2#pid7000020Anchor',
  );
  assert.equal(
    buildFloorUrl(report, { floor: 0, pid: null, page: null }),
    'https://bbs.nga.cn/read.php?tid=990001&page=1#l0',
  );
  assert.equal(
    buildFloorUrl(report, { floor: null, pid: null, page: 2 }),
    'https://bbs.nga.cn/read.php?tid=990001&page=2',
  );
  assert.equal(countAnomalies(report), 11);
});
