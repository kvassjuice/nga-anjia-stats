import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseThreadInput,
  parseQueryInput,
  parseUidList,
  describeQueryScope,
} from '../../src/core/url.js';
import {
  parseTimeBound,
  formatNgaTime,
  toDatetimeLocalValue,
  formatBeijingIso,
} from '../../src/core/time.js';
import { AnjiaError } from '../../src/core/errors.js';
import { bj } from '../helpers.js';

test('parseThreadInput 接受纯数字、tid= 与各种 NGA 链接', () => {
  assert.equal(parseThreadInput('43408629').tid, 43408629);
  assert.equal(parseThreadInput('  43408629  ').tid, 43408629);
  assert.equal(parseThreadInput('４３４０８６２９').tid, 43408629);
  assert.equal(parseThreadInput('tid=43408629').tid, 43408629);
  assert.equal(parseThreadInput('?tid=43408629').tid, 43408629);

  const a = parseThreadInput('https://bbs.nga.cn/read.php?tid=43408629&page=94#pid815572375Anchor');
  assert.equal(a.tid, 43408629);
  assert.equal(a.page, 94);
  assert.equal(a.pid, 815572375);
  assert.equal(a.host, 'bbs.nga.cn');

  assert.equal(parseThreadInput('https://ngabbs.com/read.php?tid=43684556').tid, 43684556);
  assert.equal(parseThreadInput('http://nga.178.com/read.php?tid=1&rand=123').tid, 1);
  assert.equal(parseThreadInput('https://g.nga.cn/read.php?tid=123').tid, 123);
  assert.equal(parseThreadInput('https://nga.donews.com/read.php?tid=456').tid, 456);
  assert.equal(parseThreadInput('https://bbs.ngacn.cc/read.php?tid=789').tid, 789);
  assert.equal(parseThreadInput('https://m.nga.cn/read.php?tid=790').tid, 790);
  assert.equal(parseThreadInput('//bbs.nga.cn/read.php?tid=791').tid, 791);
  assert.equal(parseThreadInput('bbs.nga.cn/read.php?tid=792').tid, 792);
  assert.equal(parseThreadInput('read.php?tid=793&page=2').tid, 793);
  assert.equal(parseThreadInput('<https://bbs.nga.cn/read.php?tid=794>').tid, 794);
  assert.equal(parseThreadInput('【安科】快来看 https://bbs.nga.cn/read.php?tid=795，超好看').tid, 795);
  assert.equal(parseThreadInput('分享 https://ngabbs.com/read.php?tid=796&page=2 给你').page, 2);
  assert.equal(parseThreadInput('https://bbs.nga.cn/read.php?TID=797&Page=3').page, 3);
});

test('parseThreadInput 拒绝空值、非 NGA 域名与缺少 tid 的地址', () => {
  for (const bad of ['', '   ', null, undefined, 'abc', '0', '-5', '12.3', 'https://example.com/read.php?tid=1', 'https://bbs.nga.cn.evil.com/read.php?tid=1', 'https://bbs.nga.cn/read.php?pid=123', 'https://bbs.nga.cn/thread.php?fid=784', 'https://bbs.nga.cn/read.php?tid=abc', 'https://bbs.nga.cn/read.php?tid=0', '99999999999999999999999999']) {
    assert.throws(() => parseThreadInput(bad), (error) => {
      assert.ok(error instanceof AnjiaError, `${String(bad)} 应抛出 AnjiaError`);
      assert.equal(error.code, 'INVALID_THREAD');
      return true;
    }, `应拒绝：${String(bad)}`);
  }
});

test('parseTimeBound 按北京时间解释并正确校验日期', () => {
  assert.equal(parseTimeBound(''), null);
  assert.equal(parseTimeBound(null), null);
  assert.equal(parseTimeBound('2025-03-01', 'start'), bj('2025-03-01 00:00:00'));
  assert.equal(parseTimeBound('2025-03-01', 'end'), bj('2025-03-01 23:59:59'));
  assert.equal(parseTimeBound('2025-03-01 18:14', 'start'), bj('2025-03-01 18:14:00'));
  assert.equal(parseTimeBound('2025-03-01T18:14', 'end'), bj('2025-03-01 18:14:59'));
  assert.equal(parseTimeBound('2025-03-01T18:14:30', 'end'), bj('2025-03-01 18:14:30'));
  assert.equal(parseTimeBound('2025-03-01 18:14：30', 'start'), bj('2025-03-01 18:14:30'));
  // 带时区偏移：等价于北京时间 2025-03-01 18:14:00
  assert.equal(parseTimeBound('2025-03-01T10:14:00Z', 'start'), bj('2025-03-01 18:14:00'));
  assert.equal(parseTimeBound('2025-03-01T18:14:00+08:00', 'start'), bj('2025-03-01 18:14:00'));
  assert.equal(parseTimeBound('2025-03-01T05:14:00-05:00', 'start'), bj('2025-03-01 18:14:00'));
  assert.equal(parseTimeBound(1740754800, 'end'), 1740754800);
});

test('parseTimeBound 拒绝非法日期、时间与格式', () => {
  for (const bad of ['2025-02-30', '2025-13-01', '2025-00-10', '2025-04-31', '2025-03-01 24:00', '2025-03-01 12:60', '2025-03-01 12:00:60', '2025-3-1 25:00', '20250301', '2025-03-01T10:00+25:00', '1999-01-01', '2025-03-01 12:00 后缀', 'tomorrow']) {
    assert.throws(() => parseTimeBound(bad), (error) => {
      assert.equal(error.code, 'INVALID_INPUT');
      return true;
    }, `应拒绝时间：${bad}`);
  }
  assert.throws(() => parseTimeBound(-1), AnjiaError);
  assert.throws(() => parseTimeBound('2025-03-01Z'), AnjiaError);
});

test('parseQueryInput 校验楼层/时间范围并标记错误字段', () => {
  const q = parseQueryInput({ thread: '43408629', floorFrom: '0', floorTo: '59', timeFrom: '2025-03-01 00:00', timeTo: '2025-03-02 00:00' });
  assert.equal(q.tid, 43408629);
  assert.equal(q.floorFrom, 0);
  assert.equal(q.floorTo, 59);
  assert.equal(q.timeFrom, bj('2025-03-01 00:00:00'));
  assert.equal(q.timeTo, bj('2025-03-02 00:00:59'));

  const empty = parseQueryInput({ thread: '43408629' });
  assert.equal(empty.floorFrom, null);
  assert.equal(empty.floorTo, null);
  assert.equal(empty.timeFrom, null);
  assert.equal(empty.timeTo, null);

  const cases = [
    [{ floorFrom: '-1' }, 'floorFrom'],
    [{ floorFrom: '1.5' }, 'floorFrom'],
    [{ floorTo: 'abc' }, 'floorTo'],
    [{ floorFrom: '10', floorTo: '9' }, 'floorFrom'],
    [{ timeFrom: '2025-03-02 00:00', timeTo: '2025-03-01 00:00' }, 'timeFrom'],
    [{ timeFrom: '2025-02-30' }, 'timeFrom'],
    [{ timeTo: '2025-03-01 25:00' }, 'timeTo'],
  ];
  for (const [patch, field] of cases) {
    assert.throws(() => parseQueryInput({ thread: '43408629', ...patch }), (error) => {
      assert.equal(error.code, 'INVALID_INPUT', JSON.stringify(patch));
      assert.equal(error.details.field, field, JSON.stringify(patch));
      return true;
    });
  }
});

test('parseUidList 解析多个 UID 并拒绝非法输入', () => {
  assert.deepEqual(parseUidList(''), []);
  assert.deepEqual(parseUidList('62969070'), [62969070]);
  assert.deepEqual(parseUidList('62969070, 123456，62969070；789'), [62969070, 123456, 789]);
  assert.deepEqual(parseUidList([1001, '1002']), [1001, 1002]);
  assert.throws(() => parseUidList('abc'), AnjiaError);
  assert.throws(() => parseUidList('0'), AnjiaError);
  assert.throws(() => parseUidList('-5'), AnjiaError);
});

test('格式化函数始终输出北京时间', () => {
  const ts = bj('2025-03-01 18:14:05');
  assert.equal(formatNgaTime(ts), '2025-03-01 18:14');
  assert.equal(formatNgaTime(ts, { withSeconds: true }), '2025-03-01 18:14:05');
  assert.equal(formatNgaTime(null), '—');
  assert.equal(toDatetimeLocalValue(ts), '2025-03-01T18:14');
  assert.equal(formatBeijingIso(new Date('2026-12-18T13:30:05Z')), '2026-12-18T21:30:05+08:00');
  // 跨日边界：UTC 16:00 = 北京时间次日 00:00
  assert.equal(formatNgaTime(Date.UTC(2025, 2, 1, 16, 0, 0) / 1000), '2025-03-02 00:00');
});

test('describeQueryScope 生成可读的中文范围说明', () => {
  const q = parseQueryInput({ thread: '1', floorFrom: '21', floorTo: '59', timeFrom: '2025-03-01 00:00', timeTo: '2025-03-02 00:00' });
  const s = describeQueryScope(q);
  assert.equal(s.floorText, '第 21–59 楼');
  assert.equal(s.timezone, '北京时间（UTC+8）');
  assert.match(s.timeText, /^2025-03-01 00:00:00 至 2025-03-02 00:00:59$/u);
  assert.equal(describeQueryScope(parseQueryInput({ thread: '1' })).floorText, '全部楼层');
  assert.equal(describeQueryScope(parseQueryInput({ thread: '1', floorTo: '9' })).floorText, '第 0–9 楼');
  assert.equal(describeQueryScope(parseQueryInput({ thread: '1', floorFrom: '5' })).floorText, '第 5 楼起');
});
