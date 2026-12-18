import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runCli } from '../../src/cli.js';
import { startDemoServer } from '../../scripts/demo-server.mjs';
import { VERSION } from '../../src/core/constants.js';

function capture() {
  let text = '';
  return {
    stream: { write(chunk) { text += String(chunk); return true; } },
    text: () => text,
  };
}

async function run(argv) {
  const out = capture();
  const err = capture();
  const code = await runCli(argv, { stdout: out.stream, stderr: err.stream, noSignals: true });
  return { code, stdout: out.text(), stderr: err.text() };
}

test('CLI：帮助、版本与参数错误', async () => {
  const version = await run(['--version']);
  assert.equal(version.code, 0);
  assert.equal(version.stdout.trim(), VERSION);

  const help = await run(['--help']);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /NGA 安价统计/u);
  assert.match(help.stdout, /--floor-from/u);
  assert.match(help.stdout, /--no-weighting/u);
  assert.match(help.stdout, /--recent-days/u);
  assert.match(help.stdout, /--recent-hours/u);
  assert.match(help.stdout, /list（每行“序号\+项目名”/u);
  assert.match(help.stdout, /示例：/u);

  const missing = await run([]);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /缺少 --thread/u);

  const unknown = await run(['--nope']);
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /未知选项/u);

  const badFormat = await run(['-t', '1', '--format', 'xml']);
  assert.equal(badFormat.code, 2);
  assert.match(badFormat.stderr, /--format 只能是/u);

  const badFloor = await run(['-t', '1', '--floor-from', '9', '--floor-to', '3']);
  assert.equal(badFloor.code, 2);
  assert.match(badFloor.stderr, /起始楼层/u);

  const missingValue = await run(['-t']);
  assert.equal(missingValue.code, 2);
  assert.match(missingValue.stderr, /缺少参数值/u);

  const bothRecent = await run(['-t', '1', '--recent-days', '3', '--recent-hours', '12']);
  assert.equal(bothRecent.code, 2);
  assert.match(bothRecent.stderr, /只能二选一/u);
  const badRecent = await run(['-t', '1', '--recent-days', '0']);
  assert.equal(badRecent.code, 2);
  assert.match(badRecent.stderr, /近 N 天/u);
  const conflictTime = await run(['-t', '1', '--recent-hours', '6', '--from', '2025-03-01 10:00']);
  assert.equal(conflictTime.code, 2);
  assert.match(conflictTime.stderr, /只能二选一/u);
});

test('CLI：对本地模拟服务器完成一次真实的 JSON 输出与文件写入', async () => {
  const demo = await startDemoServer();
  const dir = mkdtempSync(join(tmpdir(), 'nga-anjia-cli-'));
  try {
    const outFile = join(dir, 'nested', 'report.json');
    const result = await run([
      '--thread', '990001', '--base-url', demo.baseUrl,
      '--floor-from', '20', '--floor-to', '39', '--format', 'json',
      '--delay', '150', '--output', outFile,
    ]);
    assert.equal(result.code, 0, result.stderr);
    assert.match(result.stderr, /统计完成：有效安价 10 条/u);
    assert.match(result.stderr, /已写入/u);
    const report = JSON.parse(readFileSync(outFile, 'utf8'));
    assert.equal(report.stats.validSubmissions, 10);
    assert.equal(report.stats.resultEventCount, 2);
    assert.equal(report.meta.query.tid, 990001);
    assert.equal(report.meta.thread.title, '[安科/安价][测试] 乐队少女的兑换清单与愿望清单');

    // CSV 输出到 stdout 时带 BOM
    const csv = await run(['-t', '990001', '--base-url', demo.baseUrl, '--floor-from', '20', '--floor-to', '39', '--format', 'csv', '--delay', '150']);
    assert.equal(csv.code, 0, csv.stderr);
    assert.equal(csv.stdout.charCodeAt(0), 0xfeff);
    assert.match(csv.stdout, /楼层,发帖时间,参与者/u);

    // 编号列表输出（--format list）：每行“序号+项目名”，按时间顺序，可直接复制使用
    const list = await run(['-t', '990001', '--base-url', demo.baseUrl, '--floor-from', '20', '--floor-to', '39', '--format', 'list', '--delay', '150']);
    assert.equal(list.code, 0, list.stderr);
    assert.equal(list.stdout.endsWith('\n'), true);
    const listLines = list.stdout.trim().split('\n');
    assert.equal(listLines.length, 10);
    assert.equal(listLines[0], '1创可贴');
    assert.equal(listLines[9], '10被折叠的隐藏选项');
    listLines.forEach((line, i) => assert.ok(line.startsWith(`${i + 1}`)));

    // 服务端权限错误：退出码 3，中文错误信息
    demo.setScenario('forbid');
    const forbidden = await run(['-t', '990001', '--base-url', demo.baseUrl, '--delay', '150']);
    assert.equal(forbidden.code, 3);
    assert.match(forbidden.stderr, /错误：.*游客不能直接访问/u);
    demo.setScenario('ok');
  } finally {
    await demo.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
