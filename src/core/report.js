import { compressNumberRanges } from './analyze.js';
import { formatNgaTime } from './time.js';
import { formatWeight } from './weights.js';
import { renderSlotList } from './listing.js';

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function mdInline(text) {
  return escapeHtml(String(text ?? '').replace(/\s+/g, ' ').trim())
    .replace(/\|/g, '\\|')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]');
}

function mdCell(text) {
  return escapeHtml(String(text ?? '').replace(/\r\n?/g, '\n').trim())
    .replace(/\|/g, '\\|')
    .replace(/\n/g, '<br>');
}

function participantLabel(p) {
  const name = escapeHtml(p.name);
  if (p.uid !== null && p.uid !== undefined && p.name !== `UID:${p.uid}`) return `${name}（UID:${p.uid}）`;
  return name;
}

function floorLabel(floor) {
  if (floor === null || floor === undefined) return '楼层未知';
  if (floor === 0) return '第 0 楼（主楼）';
  return `第 ${floor} 楼`;
}

/** 生成某条回复在原帖中的链接（带页码与锚点）。 */
export function buildFloorUrl(report, { floor, pid, page }) {
  const base = report.meta.thread.url;
  const pageSize = report.meta.thread.pageSize || 20;
  let pageNo = Number(page);
  if (floor !== null && floor !== undefined) pageNo = Math.floor(floor / pageSize) + 1;
  if (!Number.isInteger(pageNo) || pageNo < 1) pageNo = 1;
  let url = `${base}&page=${pageNo}`;
  if (pid) url += `#pid${pid}Anchor`;
  else if (floor !== null && floor !== undefined) url += `#l${floor}`;
  return url;
}

export function reportFileBase(report) {
  const d = String(report.meta.generatedAt || '');
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/u.exec(d);
  const stamp = m ? `${m[1]}${m[2]}${m[3]}-${m[4]}${m[5]}` : 'report';
  return `NGA安价统计_${report.meta.thread.tid}_${stamp}`;
}

function scopedPagesText(report) {
  const pages = report.meta.scan.pagesUsed || [];
  if (!pages.length) return '未扫描任何页面';
  const text = compressNumberRanges(pages).join('、');
  return `第 ${text} 页`;
}

/** 统计异常条目总数（用于界面角标与报告摘要）。 */
export function countAnomalies(report) {
  const a = report.anomalies || {};
  return (a.duplicateRecords?.length || 0)
    + (a.missingFloors?.length || 0)
    + (a.duplicateSubmissions?.length || 0)
    + (a.invalidSubmissions?.length || 0)
    + (a.missingTime?.length || 0)
    + (a.missingFloor?.length || 0)
    + (a.missingAuthor?.length || 0)
    + (a.resultHints?.length || 0)
    + (a.unresolvedWeightVotes?.length || 0)
    + (a.duplicateWeightVotes?.length || 0)
    + (a.selfWeightVotes?.length || 0)
    + (a.outOfRange ? 1 : 0)
    + (a.floorClamped ? 1 : 0);
}

/**
 * 渲染完整的 Markdown 统计报告。
 */
export function renderMarkdown(report) {
  const { meta, stats, participants, items, results, submissions, anomalies } = report;
  const lines = [];
  const scope = meta.query.scope;
  const threadUrl = meta.thread.url;
  const title = mdInline(meta.thread.title);

  lines.push('# NGA 安价统计报告', '');
  lines.push(`> 帖子：[${title}](${threadUrl})（TID ${meta.thread.tid}）`, '');

  lines.push(`- **楼层范围**：${scope.floorText}`);
  lines.push(`- **时间范围**：${scope.timeText}${scope.timeText === '不限时间' ? '' : `（${scope.timezone}）`}`);
  const totalPagesText = `第 ${scopedPagesText(report).replace(/^第 /, '')}（已扫描 ${stats.pagesScanned} 页 / 帖子共 ${stats.totalPages} 页，共发出 ${stats.pagesFetched} 次页面请求）`;
  lines.push(`- **实际扫描**：${totalPagesText}`);
  lines.push(`- **实际回复时间**：${meta.timeRangeActual.fromText === '—' ? '无有效时间' : `${meta.timeRangeActual.fromText} 至 ${meta.timeRangeActual.toText}`}`);
  lines.push(`- **结果概览**：有效安价 **${stats.validSubmissions}** 条，参与者 **${stats.participantCount}** 人，安价项目 **${stats.itemCount}** 个；结果记录 **${stats.resultEventCount}** 条（已明确中选 ${stats.resolvedResultCount} 条，仅候选池 ${stats.unresolvedResultCount} 条；中选文本命中安价项目 ${stats.matchedWinnerCount}/${stats.winnerCount} 条）`);
  const weightActive = Boolean(stats.weightingActive || stats.weightVoteCount > 0);
  if (weightActive) {
    lines.push(`- **加权统计**：带权重标注的安价 **${stats.weightedSubmissionCount}** 条（基础权重额外 +${formatWeight(stats.baseWeightExtra)}）；加权票 **${stats.weightVoteCount}** 条（来自 ${stats.weightVotePostCount} 楼，已计入 ${stats.weightVotesApplied} 条，增加权重 +${formatWeight(stats.weightBonusTotal)}；重复去重 ${stats.weightVotesDropped} 条，未解析 ${stats.weightVotesUnresolved} 条）；全部项目总权重 **${formatWeight(stats.weightTotal)}**`);
  } else if (stats.weightingEnabled === false && stats.skippedWeightVoteCount > 0) {
    lines.push(`- **加权解析**：已关闭（忽略 ${stats.skippedWeightVoteCount} 条“加权”楼，未解析“权重”标注）`);
  }
  lines.push(`- **生成时间**：${formatNgaTime(Math.floor(Date.parse(meta.generatedAt) / 1000), { withSeconds: true })}（${meta.generator}）`, '');

  if (anomalies.outOfRange) {
    lines.push(`> **范围提示**：${mdInline(anomalies.outOfRange.message)}`, '');
  }
  if (anomalies.floorClamped) {
    lines.push(`> **范围提示**：结束楼层 ${anomalies.floorClamped.requestedTo} 超出帖子最大楼层，已自动截断为 ${anomalies.floorClamped.appliedTo}。`, '');
  }
  if (stats.pagesScanned === 0) {
    lines.push('> **提示**：本次没有扫描任何回复。' + (anomalies.notes.length ? ` ${anomalies.notes.map(mdInline).join(' ')}` : ''), '');
  }

  // 安价列表（按时间顺序，可直接复制用于掷骰/开奖）
  const slotList = report.slotList || { total: 0, entries: [], truncated: false, roundedFractionalWeights: false };
  lines.push('## 安价列表（按时间顺序，可直接复制）', '');
  if (slotList.total > 0) {
    lines.push('```text');
    lines.push(renderSlotList(slotList));
    lines.push('```', '');
    const listNotes = [slotList.overrideLabel
      ? `每行“序号+安价项目名”，采用人工核对名单：${mdInline(slotList.overrideLabel)}。`
      : '每行“序号+安价项目名”，按楼层/发帖时间顺序排列。'];
    if (!slotList.overrideLabel && slotList.total > report.stats.validSubmissions) {
      listNotes.push('已按权重展开：带权重标注的安价与“加权”票会在各自楼层位置占用额外名额。');
    }
    if (slotList.roundedFractionalWeights) listNotes.push('小数权重按四舍五入展开为整数名额（最少 1 个）。');
    if (slotList.truncated) listNotes.push(`列表过长，仅保留前 ${slotList.total} 项（共 ${slotList.totalBeforeTruncation} 项）。`);
    lines.push(`> ${listNotes.join('')}`, '');
  } else {
    lines.push('未识别到有效安价，暂无编号列表。', '');
  }

  // 一、参与者
  lines.push('## 一、参与者汇总', '');
  if (participants.length) {
    lines.push('| 排名 | 参与者 | 安价次数 | 占比 | 安价项目（楼层） |');
    lines.push('| ---: | --- | ---: | ---: | --- |');
    for (const p of participants) {
      const tags = [];
      if (p.isHost) tags.push('楼主');
      if (p.nameUnresolved) tags.push('用户名未返回');
      const name = `${participantLabel(p)}${tags.length ? `（${tags.join('、')}）` : ''}`;
      const list = p.items.map((it) => `${mdCell(it.label)}（${floorLabel(it.floor)}${it.weight && it.weight !== 1 ? `，权重×${formatWeight(it.weight)}` : ''}${it.won ? '，中选' : ''}）`).join('；');
      lines.push(`| ${p.rank} | ${mdCell(name)} | ${p.count} | ${p.shareText} | ${list || '—'} |`);
    }
    lines.push('');
    if (Array.isArray(report.weightVoters) && report.weightVoters.length) {
      lines.push(`### 加权投票者（${report.weightVoters.length} 人）`, '');
      lines.push('| 投票者 | 已提交安价 | 加权次数 | 加权合计 | 加权记录 |');
      lines.push('| --- | --- | ---: | ---: | --- |');
      for (const voter of report.weightVoters) {
        const records = voter.votes
          .map((v) => `#${v.itemIndex}「${mdCell(v.itemLabel)}」（${floorLabel(v.floor)}，+${formatWeight(v.weight)}${v.selfWeight ? '，自加权' : ''}${v.isDuplicate ? '，重复保留' : ''}）`)
          .join('；');
        lines.push(`| ${mdCell(voter.name)}${voter.uid !== null && voter.name !== `UID:${voter.uid}` ? `（UID:${voter.uid}）` : ''} | ${voter.isSubmitter ? '是' : '否（仅加权）'} | ${voter.count} | +${formatWeight(voter.weightTotal)} | ${records} |`);
      }
      lines.push('');
    }
  } else {
    lines.push('未识别到有效安价，暂无参与者数据。', '');
  }

  // 二、项目
  lines.push('## 二、安价项目与次数', '');
  if (items.length) {
    if (weightActive) {
      lines.push('| 序号 | 安价项目 | 次数 | 总权重 | 权重构成 | 参与者（楼层） | 结果 |');
      lines.push('| ---: | --- | ---: | ---: | --- | --- | --- |');
    } else {
      lines.push('| 序号 | 安价项目 | 次数 | 参与者（楼层） | 结果 |');
      lines.push('| ---: | --- | ---: | --- | --- |');
    }
    for (const item of items) {
      const who = item.submissions
        .map((s) => `${mdCell(s.participantName)}（${floorLabel(s.floor)}${s.weight !== undefined && s.weight !== 1 ? `，权重×${formatWeight(s.weight)}` : ''}）`)
        .join('；');
      const resultText = item.won ? `中选（${(item.winnerFloors || []).map((f) => floorLabel(f)).join('、')}）` : '—';
      if (weightActive) {
        const baseText = `基础 ${formatWeight(item.baseWeight)}`;
        const bonusText = item.weightBonus ? ` + 加权 +${formatWeight(item.weightBonus)}（${item.weightVotes.length} 票）` : '';
        lines.push(`| ${item.index} | ${mdCell(item.label)} | ${item.count} | ${formatWeight(item.weight)}（${item.weightShareText}） | ${baseText}${bonusText} | ${who} | ${resultText} |`);
      } else {
        lines.push(`| ${item.index} | ${mdCell(item.label)} | ${item.count} | ${who} | ${resultText} |`);
      }
    }
    lines.push('');
    lines.push('> 项目名取每条安价的首行精要；完整原文见“五、安价明细”。不同参与者提交相同内容会合并为同一项目并累计次数。', '');
    if (weightActive) {
      lines.push('> 加权口径：总权重 = 各条安价的基础权重之和 + 已计入的加权票。基础权重默认为 1；“（权重N）/权重×N/权重：N/N倍权重”把基础权重设为 N，“权重+1/（加权）/加权+N”在基础权重上追加；“加权”票默认 +1（“加权+N”为 +N）。项目按总权重排序，其次按安价次数。', '');
      const votedItems = items.filter((item) => item.weightVotes && item.weightVotes.length);
      if (votedItems.length) {
        lines.push('### 加权记录（按项目）', '');
        for (const item of votedItems) {
          lines.push(`- **#${item.index} ${mdInline(item.label)}**：总权重 ${formatWeight(item.weight)} = 基础 ${formatWeight(item.baseWeight)} + 加权 ${formatWeight(item.weightBonus)}`);
          const votes = item.weightVotes
            .map((v) => `${floorLabel(v.floor)} · ${mdInline(v.participantName)} +${formatWeight(v.weight)}${v.selfWeight ? '（自加权）' : ''}${v.isDuplicate ? '（重复保留）' : ''}`)
            .join('；');
          lines.push(`  - ${votes}`);
        }
        lines.push('');
      }
    }
  } else {
    lines.push('未识别到有效安价项目。', '');
  }

  // 三、结果
  lines.push('## 三、结果记录', '');
  if (results.length) {
    results.forEach((event, idx) => {
      const typeLabel = event.kind === 'dice' ? '骰点/抽取候选池' : '结果发布';
      const statusLabel = event.status === 'resolved' ? '已识别中选' : '仅候选池（正文未明确标注中选者）';
      lines.push(`### 结果 ${idx + 1} · ${floorLabel(event.floor)} · ${event.timeText} · ${mdInline(event.authorName)}${event.isHost ? '（楼主）' : ''}`);
      lines.push('');
      lines.push(`- **类型**：${typeLabel}`);
      lines.push(`- **状态**：${statusLabel}`);
      if (event.linkedFromFloor !== null && event.linkedFromFloor !== undefined) {
        lines.push(`- **中选标记位置**：${floorLabel(event.linkedFromFloor)}`);
      }
      if (event.winners && event.winners.length) {
        for (const winner of event.winners) {
          if (winner.matches && winner.matches.length) {
            const matched = winner.matches.map((m) => `「${mdInline(m.itemLabel)}」（项目 #${m.itemIndex}，${m.count} 次${stats.weightingActive && m.weight !== undefined ? `，总权重 ${formatWeight(m.weight)}` : ''}；提交者：${m.submissions.map((s) => `${mdInline(s.participantName)} ${floorLabel(s.floor)}${s.weight !== undefined && s.weight !== 1 ? `（权重×${formatWeight(s.weight)}）` : ''}`).join('、')}）`).join('；');
            lines.push(`- **中选**：${mdInline(winner.raw)} → 对应安价项目：${matched}`);
          } else {
            lines.push(`- **中选**：${mdInline(winner.raw)} → 未在本次统计范围内匹配到对应安价项目`);
          }
        }
      } else {
        lines.push('- **中选**：未在正文中明确写出。NGA 骰点值不会随接口正文返回，脚本不做猜测；请以原帖为准。');
      }
      if (event.candidates && event.candidates.length) {
        const candidates = event.candidates.map((c) => `${c.index}. ${mdCell(c.label)}`).join('；');
        lines.push(`- **候选池（${event.candidates.length} 项）**：${candidates}`);
      }
      lines.push('');
    });
  } else {
    lines.push('没有识别到结果记录。脚本只识别正文中明确写出的结果（如“抽中：xxx”“安价结果：xxx”），以及包含编号候选列表的骰点/抽取楼；叙述性的“抽到了某人”不会被猜测为结果。', '');
  }
  if (anomalies.resultHints && anomalies.resultHints.length) {
    lines.push(`### 结果识别提示（${anomalies.resultHints.length} 条）`, '');
    for (const hint of anomalies.resultHints) {
      lines.push(`- ${floorLabel(hint.floor)}（${hint.timeText}）：${mdInline(hint.reason)}`);
    }
    lines.push('');
  }

  // 四、异常
  lines.push('## 四、异常与处理', '');
  let anomalyLines = 0;
  const missingFloorNote = '可能被抽楼、审核或权限隐藏，NGA 接口不会返回这些楼层的正文，无法统计其中的安价。';
  if (anomalies.duplicateSubmissions.length) {
    anomalyLines += 1;
    lines.push(`### 重复安价（${anomalies.duplicateSubmissions.length} 条，已去重 ${stats.duplicatesDropped} 条）`, '');
    for (const dup of anomalies.duplicateSubmissions) {
      lines.push(`- ${floorLabel(dup.floor)} · ${mdInline(dup.participantName)}：「${mdInline(dup.label)}」与 ${floorLabel(dup.duplicateOfFloor)} 属于同一安价项目（${dup.dropped ? '已去重，不重复计数' : '去重已关闭，保留并计数'}）。`);
    }
    lines.push('');
  }
  if (anomalies.invalidSubmissions.length) {
    anomalyLines += 1;
    lines.push(`### 无效或占位安价（${anomalies.invalidSubmissions.length} 条，不计入统计）`, '');
    for (const inv of anomalies.invalidSubmissions) {
      lines.push(`- ${floorLabel(inv.floor)} · ${mdInline(inv.participantName)}：${mdInline(inv.reason)}${inv.content ? `（内容：“${mdInline(inv.content)}”）` : ''}`);
    }
    lines.push('');
  }
  if (anomalies.duplicateWeightVotes && anomalies.duplicateWeightVotes.length) {
    anomalyLines += 1;
    lines.push(`### 重复加权票（${anomalies.duplicateWeightVotes.length} 条，已去重 ${stats.weightVotesDropped} 条）`, '');
    for (const dup of anomalies.duplicateWeightVotes) {
      lines.push(`- ${floorLabel(dup.floor)} · ${mdInline(dup.participantName)}：为项目「${mdInline(dup.itemLabel)}」加权 +${formatWeight(dup.weight)}，与 ${floorLabel(dup.duplicateOfFloor)} 的加权票重复（${dup.dropped ? '已去重，不重复计权' : '去重已关闭，保留并计权'}）。`);
    }
    lines.push('');
  }
  if (anomalies.unresolvedWeightVotes && anomalies.unresolvedWeightVotes.length) {
    anomalyLines += 1;
    lines.push(`### 未解析的加权票（${anomalies.unresolvedWeightVotes.length} 条，未计入权重）`, '');
    for (const vote of anomalies.unresolvedWeightVotes) {
      const target = vote.targetText ? `目标“${mdInline(vote.targetText)}”` : '未写明对象';
      lines.push(`- ${floorLabel(vote.floor)} · ${mdInline(vote.participantName)}（${vote.timeText}）：${target} +${formatWeight(vote.weight)} — ${mdInline(vote.reason)}。`);
    }
    lines.push('');
  }
  if (anomalies.selfWeightVotes && anomalies.selfWeightVotes.length) {
    anomalyLines += 1;
    lines.push(`### 自加权提示（${anomalies.selfWeightVotes.length} 条，已计入权重）`, '');
    for (const vote of anomalies.selfWeightVotes) {
      lines.push(`- ${floorLabel(vote.floor)} · ${mdInline(vote.participantName)}：给自己的项目「${mdInline(vote.itemLabel)}」（${vote.targetFloor !== null && vote.targetFloor !== undefined ? floorLabel(vote.targetFloor) : '楼层未知'}）加权 +${formatWeight(vote.weight)}${vote.dropped ? '（重复票已去重）' : ''}；若原帖规则禁止自加权，请人工扣除。`);
    }
    lines.push('');
  }
  if (anomalies.missingFloors.length) {
    anomalyLines += 1;
    lines.push(`### 缺失楼层（${anomalies.missingFloors.length} 个）`, '');
    lines.push(`- 缺失楼层号：${anomalies.missingFloorRanges.join('、')}`);
    lines.push(`- 说明：${missingFloorNote}`, '');
  }
  if (anomalies.duplicateRecords.length) {
    anomalyLines += 1;
    lines.push(`### 重复读取记录（${anomalies.duplicateRecords.length} 条）`, '');
    for (const dup of anomalies.duplicateRecords) {
      lines.push(`- ${floorLabel(dup.floor)}（读取自第 ${dup.page} 页）：${mdInline(dup.reason)}（首次读取自第 ${dup.duplicateOfPage} 页）。`);
    }
    lines.push('');
  }
  if (anomalies.missingTime.length) {
    anomalyLines += 1;
    lines.push(`### 发帖时间缺失（${anomalies.missingTime.length} 条）`, '');
    for (const m of anomalies.missingTime) {
      lines.push(`- ${floorLabel(m.floor)} · ${mdInline(m.participantName)}：「${mdInline(m.preview)}」— ${mdInline(m.reason)}。`);
    }
    lines.push('');
  }
  if (anomalies.missingFloor.length) {
    anomalyLines += 1;
    lines.push(`### 楼层号缺失（${anomalies.missingFloor.length} 条）`, '');
    for (const m of anomalies.missingFloor) {
      lines.push(`- 第 ${m.page} 页记录 · ${mdInline(m.participantName)}：「${mdInline(m.preview)}」— ${mdInline(m.reason)}。`);
    }
    lines.push('');
  }
  if (anomalies.missingAuthor.length) {
    anomalyLines += 1;
    lines.push(`### 发帖人缺失（${anomalies.missingAuthor.length} 条）`, '');
    for (const m of anomalies.missingAuthor) {
      lines.push(`- ${floorLabel(m.floor)}：「${mdInline(m.preview)}」— ${mdInline(m.reason)}。`);
    }
    lines.push('');
  }
  if (anomalies.notes.length) {
    anomalyLines += 1;
    lines.push('### 说明', '');
    for (const note of anomalies.notes) lines.push(`- ${mdInline(note)}`);
    lines.push('');
  }
  if (!anomalyLines) {
    lines.push('未发现重复、无效、缺失楼层或其他异常。', '');
  } else {
    lines.push('> **统计口径**：同一参与者 + 同一安价项目记为重复（项目名取“名/名称/名字：xxx”行或首条有效行，默认去重）；不同参与者提交同一项目分别保留并在项目聚合中合并。', '');
  }

  // 五、明细
  lines.push('## 五、安价明细', '');
  if (submissions.length) {
    submissions.forEach((s, idx) => {
      const tags = [];
      if (s.isHost) tags.push('楼主');
      if (s.won) tags.push('中选');
      if (s.weight !== undefined && s.weight !== 1) tags.push(`基础权重×${formatWeight(s.weight)}`);
      if (s.isDuplicate) tags.push(`重复保留，与 ${floorLabel(s.duplicateOfFloor)} 重复`);
      const link = buildFloorUrl(report, s);
      const floorText = s.floor === null ? '楼层未知' : `[${floorLabel(s.floor)}](${link})`;
      lines.push(`${idx + 1}. **${floorText}** · ${s.timeText} · ${mdInline(s.participantName)}${s.uid !== null && s.participantName !== `UID:${s.uid}` ? `（UID:${s.uid}）` : ''}${tags.length ? ` · [${tags.join('、')}]` : ''}`);
      const quote = escapeHtml(s.content).replace(/\|/g, '\\|').split('\n').map((line) => `   > ${line}`).join('\n');
      lines.push(quote, '');
    });
  } else {
    lines.push('没有可列出的安价明细。', '');
  }

  lines.push('---', '', `由 ${meta.generator} 生成 · 仅读取当前账号可见的帖子正文 · 所有时间均为北京时间（UTC+8）。`, '');
  return lines.join('\n');
}

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // 防止 Excel/WPS 公式注入：以 = + - @ 或制表符/回车开头的文本前加单引号
  if (/^[=+\-@\t\r]/u.test(text)) text = `'${text}`;
  if (/[",\r\n]/u.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

/**
 * 导出安价明细 CSV（UTF-8 带 BOM，字段防公式注入，换行为 CRLF）。
 */
export function renderCsv(report) {
  const { submissions, items, stats } = report;
  const itemCount = new Map(items.map((item) => [item.index, item.count]));
  const itemByIndex = new Map(items.map((item) => [item.index, item]));
  const weighted = Boolean(stats && (stats.weightingActive || stats.weightVoteCount > 0));
  const header = ['楼层', '发帖时间', '参与者', 'UID', '是否楼主', '安价项目', '安价内容', '项目出现次数', '是否中选', '是否重复保留', '备注', 'PID', '页码', '链接'];
  if (weighted) header.push('基础权重', '项目总权重', '加权说明');
  const rows = submissions.map((s) => {
    const notes = [];
    if (s.timeMissing) notes.push('发帖时间缺失');
    if (s.isDuplicate) notes.push(`重复保留，与第 ${s.duplicateOfFloor} 楼重复`);
    if (s.weight !== undefined && s.weight !== 1) notes.push(`基础权重×${formatWeight(s.weight)}${s.weightSource ? `，标注：${s.weightSource}` : ''}`);
    const row = [
      s.floor ?? '',
      s.timeText,
      s.participantName,
      s.uid ?? '',
      s.isHost ? '是' : '否',
      s.label,
      s.content,
      s.itemIndex ? (itemCount.get(s.itemIndex) ?? '') : '',
      s.won ? '是' : '否',
      s.isDuplicate ? '是' : '否',
      notes.join('；'),
      s.pid ?? '',
      s.page,
      buildFloorUrl(report, s),
    ];
    if (weighted) {
      const item = s.itemIndex ? itemByIndex.get(s.itemIndex) : null;
      const itemWeight = item ? item.weight : (s.itemWeight ?? s.weight ?? 1);
      const votesText = item && item.weightVotes && item.weightVotes.length
        ? item.weightVotes.map((v) => `${v.participantName}（第${v.floor ?? '?'}楼）+${formatWeight(v.weight)}${v.selfWeight ? ' 自加权' : ''}${v.isDuplicate ? ' 重复保留' : ''}`).join('；')
        : '';
      row.push(formatWeight(s.weight ?? 1), formatWeight(itemWeight), votesText);
    }
    return row;
  });
  const lines = [header, ...rows].map((row) => row.map(csvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** 导出结构化 JSON。 */
export function renderJson(report, { pretty = true } = {}) {
  return JSON.stringify(report, null, pretty ? 2 : 0);
}
