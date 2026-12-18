/**
 * 合成“加权”测试帖：TID 990002（虚构内容，仅用于加权解析测试与界面端到端测试）。
 * 覆盖：
 *  - 行内权重标注：（权重2）（权重+1） 权重+1 权重：1.5
 *  - 引用加权楼、加权+1、安价1：加权、目标文本加权、加权：选项名
 *  - 同帖混合“加权票 + 新安价”（安价1：加权 / 安价2：xxx / 安价3：xxx）
 *  - 自加权、同一投票者重复加权、未指明对象、引用回复中没有目标、引用楼含多个项目导致歧义
 *  - 仅包含权重标记的无效安价
 */
import { SAMPLE_USERS } from './sample-thread.js';

function bj(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/u.exec(text);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]) - 8, Number(m[5])) / 1000;
}

export const WEIGHTED_TID = 990002;
export const WEIGHTED_TITLE = '[安科/安价][测试] 加权规则与加权票演示帖';
export const WEIGHTED_USERS = SAMPLE_USERS;
const pidOf = (lou) => 7100000 + lou;

function quote(lou, uid, name, time, innerHtml) {
  return `[quote][pid=${pidOf(lou)},${WEIGHTED_TID},${Math.floor(lou / 20) + 1}]Reply[/pid] [b]Post by [uid=${uid}]${name}[/uid] (${time}):[/b]<br/>${innerHtml}[/quote]`;
}

const ROWS = [];
function add(lou, uid, time, content, extra = {}) {
  const raw = {
    pid: pidOf(lou),
    fid: 784,
    tid: WEIGHTED_TID,
    authorid: uid,
    type: 0,
    score: 1,
    score_2: 0,
    recommend: 0,
    postdate: time,
    subject: '',
    alterinfo: '',
    content,
    lou,
    content_length: content.length,
    from_client: '0 /',
    postdatetimestamp: bj(time),
    ...extra,
  };
  ROWS.push(raw);
}
// 第 1 页（0–19 楼）
add(0, 9000, '2025-04-01 10:00',
  '[b]加权规则与加权票演示帖[/b]<br/>本轮安价可加权：引用原安价楼回复“加权”即可；也可以写“加权：选项名”或“选项名加权”。<br/>示例（引用里的不算）：[quote]安价：引用里的示例不计入[/quote]', { subject: WEIGHTED_TITLE });
add(1, 1001, '2025-04-01 10:05', '安价：圣光护盾（权重2）<br/>可以在关键时刻挡下一次攻击。');
add(2, 1002, '2025-04-01 10:07', '安价：圣光护盾<br/>我也来一个同样的。');
add(3, 1003, '2025-04-01 10:09', '安价：暗影匕首 权重+1');
add(4, 1004, '2025-04-01 10:11', `${quote(1, 1001, '千早爱音', '2025-04-01 10:05', '安价：圣光护盾（权重2）<br/>可以在关键时刻挡下一次攻击。')}<br/>加权`);
add(5, 1005, '2025-04-01 10:12', `${quote(2, 1002, '长崎素世', '2025-04-01 10:07', '安价：圣光护盾<br/>我也来一个同样的。')}<br/>加权+1`);
add(6, 1006, '2025-04-01 10:15', `${quote(3, 1003, '要乐奈', '2025-04-01 10:09', '安价：暗影匕首 权重+1')}<br/>安价1：加权<br/>安价2：雷霆战锤（权重2）<br/>附带雷电伤害。<br/>安价3：冰霜法阵`);
add(7, 1007, '2025-04-01 10:18', `${quote(6, 1006, '丰川祥子', '2025-04-01 10:15', '安价1：加权<br/>安价2：雷霆战锤（权重2）<br/>附带雷电伤害。<br/>安价3：冰霜法阵')}<br/>雷霆战锤加权`);
add(8, 1008, '2025-04-01 10:20', '加权：圣光护盾');
add(9, 1009, '2025-04-01 10:22', '安价：圣光护盾');
add(10, 1010, '2025-04-01 10:24', '安价：暗影匕首');
add(11, 1011, '2025-04-01 10:26', `${quote(3, 1003, '要乐奈', '2025-04-01 10:09', '安价：暗影匕首 权重+1')}<br/>给雷霆战锤加权+2`);
add(12, 1012, '2025-04-01 10:28', `${quote(6, 1006, '丰川祥子', '2025-04-01 10:15', '安价1：加权<br/>安价2：雷霆战锤（权重2）<br/>附带雷电伤害。<br/>安价3：冰霜法阵')}<br/>加权`);
add(13, 1013, '2025-04-01 10:30', '安价：圣光护盾（权重+1）');
add(14, 1014, '2025-04-01 10:32', `${quote(13, 1013, '花园多惠', '2025-04-01 10:30', '安价：圣光护盾（权重+1）')}<br/>加权`);
add(15, 1001, '2025-04-01 10:35', `${quote(9, 1009, '祐天寺若麦', '2025-04-01 10:22', '安价：圣光护盾')}<br/>加权`);
add(16, 1004, '2025-04-01 10:37', `${quote(1, 1001, '千早爱音', '2025-04-01 10:05', '安价：圣光护盾（权重2）')}<br/>加权`);
add(17, 1005, '2025-04-01 10:39', '加权：不存在的选项');
add(18, 1016, '2025-04-01 10:41', '安价：雷鸣长枪<br/>权重：1.5');
add(19, 1017, '2025-04-01 10:43', '安价：权重2');

// 第 2 页（20 楼）
add(20, 1016, '2025-04-01 10:45', '加权');

export const WEIGHTED_ROWS = ROWS;
export const WEIGHTED_PAGE_SIZE = 20;
export const WEIGHTED_MAX_FLOOR = 20;
export const WEIGHTED_TOTAL_PAGES = 2;

export function getWeightedPageData(page) {
  const p = Number(page);
  if (!Number.isInteger(p) || p < 1 || p > WEIGHTED_TOTAL_PAGES) {
    return {
      error: ['2048:找不到主题', null, null],
      data: { __MESSAGE: [2048, '找不到主题', null, 404] },
    };
  }
  const start = (p - 1) * WEIGHTED_PAGE_SIZE;
  const end = p * WEIGHTED_PAGE_SIZE - 1;
  const rows = ROWS.filter((r) => r.lou >= start && r.lou <= end);
  return {
    __GLOBAL: {},
    __U: WEIGHTED_USERS,
    __R: rows,
    __T: {
      fid: 784,
      tid: WEIGHTED_TID,
      subject: WEIGHTED_TITLE,
      locked: 0,
      recommend: 0,
      replies: WEIGHTED_MAX_FLOOR,
      authorid: 9000,
      postdate: bj('2025-04-01 10:00'),
      lastpost: bj('2025-04-01 10:45'),
      author: '导游阿青',
      lastposter: '导游阿青',
      digest: 0,
      lastmodify: 0,
      type: 8192,
    },
    __F: { 784: { fid: 784, name: '二次元跑团综合' } },
    __R__ROWS: rows.length,
    __R__ROWS_PAGE: WEIGHTED_PAGE_SIZE,
    __ROWS: WEIGHTED_MAX_FLOOR + 1,
    __PAGE: p,
  };
}

export function getWeightedPages() {
  const pages = new Map();
  for (let p = 1; p <= WEIGHTED_TOTAL_PAGES; p += 1) pages.set(p, getWeightedPageData(p));
  return pages;
}
