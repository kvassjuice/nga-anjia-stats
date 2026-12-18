import { AnjiaError, toAnjiaError } from './errors.js';
import {
  DEFAULT_BASE_URL,
  GENERATOR,
  VERSION,
} from './constants.js';
import { normalizeRunConfig } from './config.js';
import {
  describeQueryScope,
  isFloorFilterActive,
  isTimeFilterActive,
} from './url.js';
import { formatBeijingIso, formatNgaTime, parseTimeBound } from './time.js';
import {
  cleanUbbToText,
  normalizeContentKey,
  normalizePlainText,
  truncateText,
} from './text.js';
import { extractAnjiaFromText } from './triggers.js';
import { extractResultEvents, textsMatch } from './results.js';
import { resolveAuthor, toIntegerOrNull } from './thread.js';

function throwIfAborted(signal) {
  if (signal && signal.aborted) {
    throw new AnjiaError('ABORTED', '已取消本次统计。');
  }
}

function safeNotify(onProgress, payload) {
  if (typeof onProgress !== 'function') return;
  try {
    onProgress(payload);
  } catch {
    // 进度回调不应影响统计流程
  }
}

function range(start, end) {
  const out = [];
  for (let i = start; i <= end; i += 1) out.push(i);
  return out;
}

function formatPercent(count, total) {
  if (!total) return '0.0%';
  return `${((count / total) * 100).toFixed(1)}%`;
}

/** 将缺失楼层号压缩成紧凑区间，例如 [288, 300, 301, 302] → ["288", "300–302"]。 */
export function compressNumberRanges(numbers) {
  const sorted = Array.from(new Set(numbers.filter((n) => Number.isInteger(n)))).sort((a, b) => a - b);
  const ranges = [];
  let start = null;
  let prev = null;
  const flush = () => {
    if (start === null) return;
    if (start === prev) ranges.push(String(start));
    else ranges.push(`${start}–${prev}`);
    start = null;
    prev = null;
  };
  for (const n of sorted) {
    if (start === null) {
      start = n;
      prev = n;
    } else if (n === prev + 1) {
      prev = n;
    } else {
      flush();
      start = n;
      prev = n;
    }
  }
  flush();
  return ranges;
}

function extractPostTimestamp(raw) {
  const ts = Number(raw?.postdatetimestamp);
  if (Number.isFinite(ts) && ts > 0) return Math.floor(ts);
  if (typeof raw?.postdate === 'string' && raw.postdate.trim()) {
    try {
      return parseTimeBound(raw.postdate, 'start');
    } catch {
      return null;
    }
  }
  return null;
}

function pageMinTimestamp(page) {
  let min = null;
  for (const row of page.rows || []) {
    const ts = extractPostTimestamp(row);
    if (ts !== null && (min === null || ts < min)) min = ts;
  }
  return min;
}

function compareNullableNumber(a, b, nullLast = true) {
  if (a === b) return 0;
  if (a === null || a === undefined) return nullLast ? 1 : -1;
  if (b === null || b === undefined) return nullLast ? -1 : 1;
  return a - b;
}

function normalizeRecord(raw, pageNo, rowIndex) {
  const pidRaw = toIntegerOrNull(raw?.pid);
  const pid = pidRaw !== null && pidRaw > 0 ? pidRaw : null;
  const louRaw = toIntegerOrNull(raw?.lou);
  const lou = louRaw !== null && louRaw >= 0 ? louRaw : null;
  const postTs = extractPostTimestamp(raw);
  const rawPostdate = typeof raw?.postdate === 'string' ? raw.postdate.trim() : '';
  const timeText = postTs !== null ? formatNgaTime(postTs) : (rawPostdate || '时间缺失');
  return {
    pid,
    lou,
    page: pageNo,
    rowIndex,
    postTs,
    timeText,
    rawContent: typeof raw?.content === 'string' ? raw.content : '',
    rawAuthorId: raw?.authorid,
    authorId: toIntegerOrNull(raw?.authorid),
  };
}

/**
 * 统计一个 NGA 帖子中的安价信息（只读）。
 *
 * @param {object} params
 * @param {{getPage:Function, baseUrl?:string}} params.client 页面数据源（浏览器同源适配器或 Node 适配器/测试桩）
 * @param {object} params.query parseQueryInput 的返回值
 * @param {object} [params.config] 统计配置（见 normalizeRunConfig）
 * @param {Function} [params.onProgress]
 * @param {AbortSignal} [params.signal]
 * @param {Date|number} [params.now]
 * @returns {Promise<object>} 结构化统计报告
 */
export async function analyzeThread({
  client,
  query,
  config: rawConfig = {},
  onProgress,
  signal,
  now = new Date(),
} = {}) {
  if (!client || typeof client.getPage !== 'function') {
    throw new AnjiaError('INVALID_CONFIG', '缺少页面数据源（client.getPage）。');
  }
  if (!query || !Number.isSafeInteger(Number(query.tid)) || Number(query.tid) <= 0) {
    throw new AnjiaError('INVALID_INPUT', '缺少有效的帖子 ID。');
  }
  const tid = Number(query.tid);
  const floorFrom = query.floorFrom ?? null;
  const floorTo = query.floorTo ?? null;
  const timeFrom = query.timeFrom ?? null;
  const timeTo = query.timeTo ?? null;
  const normalizedQuery = { ...query, tid, floorFrom, floorTo, timeFrom, timeTo };
  if (floorFrom !== null && floorTo !== null && floorFrom > floorTo) {
    throw new AnjiaError('INVALID_INPUT', '起始楼层不能大于结束楼层。', { field: 'floorFrom' });
  }
  if (timeFrom !== null && timeTo !== null && timeFrom > timeTo) {
    throw new AnjiaError('INVALID_INPUT', '时间范围的开始不能晚于结束。', { field: 'timeFrom' });
  }

  const config = normalizeRunConfig(rawConfig);
  const startedAt = now instanceof Date ? now : new Date(now);
  const reportTime = Number.isNaN(startedAt.getTime()) ? new Date() : startedAt;
  const baseUrl = String(client.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/u, '');
  const floorActive = isFloorFilterActive(normalizedQuery);
  const timeActive = isTimeFilterActive(normalizedQuery);
  const floorFilterFloor = floorActive ? (floorFrom ?? 0) : 0;

  safeNotify(onProgress, { phase: 'meta', current: 0, total: 0, message: '正在读取帖子信息…' });
  throwIfAborted(signal);
  const firstPage = await client.getPage(tid, 1, { signal });
  if (!firstPage || !firstPage.thread || !Array.isArray(firstPage.rows)) {
    throw new AnjiaError('PARSE_ERROR', '页面数据格式不正确（缺少 thread 或 rows）。');
  }
  const threadMeta = firstPage.thread;
  const pageSize = Number.isInteger(threadMeta.pageSize) && threadMeta.pageSize > 0 ? threadMeta.pageSize : 20;
  const totalPages = Math.max(1, Number(threadMeta.totalPages) || 1);
  const maxFloor = Math.max(0, Number.isInteger(threadMeta.maxFloor) ? threadMeta.maxFloor : Math.max(0, (threadMeta.totalRows || 1) - 1));
  const hostUids = config.hostUids.length > 0
    ? config.hostUids
    : (Number.isInteger(threadMeta.authorId) && threadMeta.authorId > 0 ? [threadMeta.authorId] : []);

  // 1. 规划要读取的页
  let pagesToScan = [];
  let effectiveFloorTo = floorTo === null ? maxFloor : Math.min(floorTo, maxFloor);
  let outOfRange = null;
  let floorClamped = null;
  if (floorActive && floorFrom !== null && floorFrom > maxFloor) {
    outOfRange = {
      floorFrom,
      floorTo,
      maxFloor,
      maxFloorCount: maxFloor + 1,
      message: `起始楼层 ${floorFrom} 超出帖子范围（本帖楼层为 0–${maxFloor}，共 ${maxFloor + 1} 层）。`,
    };
  } else {
    if (floorActive) {
      if (floorTo !== null && floorTo > maxFloor) {
        floorClamped = { requestedTo: floorTo, appliedTo: maxFloor };
      }
      const startPage = Math.floor(floorFilterFloor / pageSize) + 1;
      const endPage = Math.floor(effectiveFloorTo / pageSize) + 1;
      pagesToScan = range(Math.max(1, startPage), Math.min(totalPages, endPage));
    } else {
      pagesToScan = range(1, totalPages);
    }
  }

  if (pagesToScan.length > config.maxPages) {
    throw new AnjiaError(
      'MAX_PAGES',
      `本次范围需要读取 ${pagesToScan.length} 页，超过最大页数上限 ${config.maxPages}。请缩小楼层/时间范围，或在高级设置中提高“最大页数”。`,
      { pages: pagesToScan.length, maxPages: config.maxPages },
    );
  }

  // 2. 读取页面（每批 2 页，客户端内置请求间隔；时间上限可提前停止）
  let pagesFetched = 1;
  const usedPages = [];
  let stoppedByTime = false;
  const earlyStopOnTime = timeTo !== null && !floorActive;

  const acceptPageForTime = (page) => {
    if (!earlyStopOnTime) return true;
    const minTs = pageMinTimestamp(page);
    return !(minTs !== null && minTs > timeTo);
  };

  if (!outOfRange && pagesToScan.length > 0) {
    const includesPage1 = pagesToScan.includes(1);
    if (includesPage1) {
      if (acceptPageForTime(firstPage)) usedPages.push({ ...firstPage, requestedPage: 1 });
      else stoppedByTime = true;
    }
    const queue = pagesToScan.filter((p) => p !== 1);
    const batchSize = 2;
    for (let i = 0; i < queue.length && !stoppedByTime; i += batchSize) {
      throwIfAborted(signal);
      const batch = queue.slice(i, i + batchSize);
      const shownEnd = batch[batch.length - 1];
      safeNotify(onProgress, {
        phase: 'fetch',
        current: usedPages.length,
        total: pagesToScan.length,
        message: `正在获取第 ${batch[0]}${batch.length > 1 ? `–${shownEnd}` : ''} 页（已扫描 ${usedPages.length}/${pagesToScan.length} 页）…`,
      });
      const child = new AbortController();
      const onAbort = () => child.abort();
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      let fetched;
      try {
        fetched = await Promise.all(batch.map((p) => Promise.resolve().then(() => client.getPage(tid, p, { signal: child.signal }))));
      } catch (error) {
        child.abort();
        if (signal && signal.aborted) throw new AnjiaError('ABORTED', '已取消本次统计。');
        throw error;
      } finally {
        if (signal) signal.removeEventListener('abort', onAbort);
      }
      pagesFetched += fetched.length;
      for (let k = 0; k < fetched.length; k += 1) {
        const page = fetched[k];
        if (!page || !page.thread || !Array.isArray(page.rows)) {
          throw new AnjiaError('PARSE_ERROR', `第 ${batch[k]} 页数据格式不正确。`, { page: batch[k] });
        }
        if (page.thread.tid !== undefined && Number(page.thread.tid) !== tid) {
          throw new AnjiaError('PARSE_ERROR', `第 ${batch[k]} 页返回了其他帖子的数据。`, { page: batch[k] });
        }
        if (!acceptPageForTime(page)) {
          stoppedByTime = true;
          break;
        }
        usedPages.push({ ...page, requestedPage: batch[k] });
      }
      safeNotify(onProgress, {
        phase: 'fetch',
        current: usedPages.length,
        total: pagesToScan.length,
        message: stoppedByTime
          ? `已获取 ${pagesFetched} 页，达到时间上限，提前停止。`
          : `已获取第 ${batch[0]}${batch.length > 1 ? `–${shownEnd}` : ''} 页（已扫描 ${usedPages.length}/${pagesToScan.length} 页）。`,
      });
    }
    if (!usedPages.length && !stoppedByTime) {
      // 仅当地址页被楼层范围排除时会出现；属于正常情况
    }
  }

  throwIfAborted(signal);

  // 3. 去重传输层重复记录、识别缺失楼层
  const seenPid = new Map();
  const seenLou = new Map();
  const observedFloors = new Set();
  const uniqueRecords = [];
  const duplicateRecords = [];
  let order = 0;
  for (const page of usedPages) {
    const pageNo = page.requestedPage;
    const rows = page.rows || [];
    for (let idx = 0; idx < rows.length; idx += 1) {
      const raw = rows[idx];
      const record = normalizeRecord(raw, pageNo, idx);
      if (record.lou !== null) observedFloors.add(record.lou);
      const transportKey = record.pid !== null
        ? `pid:${record.pid}`
        : (record.lou !== null ? `lou:${record.lou}` : `slot:${pageNo}:${idx}`);
      if (seenPid.has(transportKey)) {
        const first = seenPid.get(transportKey);
        duplicateRecords.push({
          floor: record.lou,
          pid: record.pid,
          page: pageNo,
          duplicateOfFloor: first.lou,
          duplicateOfPage: first.page,
          reason: record.pid !== null ? '相同回复 ID（pid）在多页重复出现，已保留首次读取的记录' : '同一楼层记录重复出现，已保留首次读取的记录',
        });
        continue;
      }
      if (record.lou !== null && seenLou.has(record.lou)) {
        const first = seenLou.get(record.lou);
        duplicateRecords.push({
          floor: record.lou,
          pid: record.pid,
          page: pageNo,
          duplicateOfFloor: first.lou,
          duplicateOfPage: first.page,
          reason: '同一楼层号对应多条不同记录（可能为吞楼/线程变动），已保留首次读取的记录',
        });
        continue;
      }
      seenPid.set(transportKey, record);
      if (record.lou !== null) seenLou.set(record.lou, record);
      record.order = order;
      order += 1;
      uniqueRecords.push(record);
    }
  }

  // 缺失楼层：在已扫描页的完整槽位中寻找缺口
  const missingFloors = [];
  for (const page of usedPages) {
    const pageNo = page.requestedPage;
    const start = (pageNo - 1) * pageSize;
    const end = Math.min(start + pageSize - 1, maxFloor);
    for (let f = start; f <= end; f += 1) {
      if (floorActive && (f < floorFilterFloor || f > effectiveFloorTo)) continue;
      if (!observedFloors.has(f)) missingFloors.push(f);
    }
  }
  missingFloors.sort((a, b) => a - b);

  // 4. 应用筛选并统计
  const skipped = { byFloor: 0, byTime: 0, opExcluded: 0, missingTime: 0, missingFloor: 0 };
  const inScope = [];
  const missingTimeCandidates = [];
  const missingFloorCandidates = [];
  for (const record of uniqueRecords) {
    if (floorActive) {
      if (record.lou === null) {
        missingFloorCandidates.push(record);
        continue;
      }
      if (record.lou < floorFilterFloor || record.lou > effectiveFloorTo) {
        skipped.byFloor += 1;
        continue;
      }
    }
    if (!config.includeOp && record.lou === 0) {
      skipped.opExcluded += 1;
      continue;
    }
    if (timeActive) {
      if (record.postTs === null) {
        missingTimeCandidates.push(record);
        continue;
      }
      if ((timeFrom !== null && record.postTs < timeFrom) || (timeTo !== null && record.postTs > timeTo)) {
        skipped.byTime += 1;
        continue;
      }
    }
    inScope.push(record);
  }

  const anomalies = {
    duplicateRecords,
    missingFloors,
    missingFloorRanges: compressNumberRanges(missingFloors),
    duplicateSubmissions: [],
    invalidSubmissions: [],
    missingTime: [],
    missingFloor: [],
    missingAuthor: [],
    resultHints: [],
    outOfRange,
    floorClamped,
    notes: [],
  };

  const triggerOptions = { matchMode: config.matchMode, customPattern: config.customPattern };

  // 被筛选条件跳过、但确实含有安价痕迹的“缺失信息”记录
  for (const record of missingFloorCandidates) {
    const cleaned = cleanUbbToText(record.rawContent);
    if (!cleaned) continue;
    const extracted = extractAnjiaFromText(cleaned, triggerOptions);
    if (!extracted.items.length && !extracted.invalid.length) continue;
    const author = resolveAuthor(record.rawAuthorId, undefined, threadMeta, hostUids);
    anomalies.missingFloor.push({
      floor: null,
      pid: record.pid,
      page: record.page,
      participantName: author.name,
      uid: author.uid,
      preview: extracted.items[0]?.label || extracted.invalid[0]?.content || '',
      skipped: true,
      reason: '楼层号缺失，无法判断是否落在所选楼层范围，已跳过',
    });
    skipped.missingFloor += 1;
  }
  for (const record of missingTimeCandidates) {
    const cleaned = cleanUbbToText(record.rawContent);
    if (!cleaned) continue;
    const extracted = extractAnjiaFromText(cleaned, triggerOptions);
    if (!extracted.items.length && !extracted.invalid.length) continue;
    const author = resolveAuthor(record.rawAuthorId, undefined, threadMeta, hostUids);
    anomalies.missingTime.push({
      floor: record.lou,
      pid: record.pid,
      page: record.page,
      participantName: author.name,
      uid: author.uid,
      preview: extracted.items[0]?.label || extracted.invalid[0]?.content || '',
      skipped: true,
      reason: '发帖时间缺失，无法判断是否落在所选时间范围，已跳过',
    });
    skipped.missingTime += 1;
  }

  const validSubmissions = [];
  const firstByDedupeKey = new Map();
  const resultEvents = [];
  let processed = 0;

  function enrichEvent(event, record, author) {
    return {
      kind: event.kind,
      floor: record.lou,
      pid: record.pid,
      page: record.page,
      postTs: record.postTs,
      timeText: record.timeText,
      authorId: author.uid,
      authorName: author.name,
      isHost: author.isHost,
      status: event.status,
      markerType: event.markerType ?? null,
      winners: event.winners,
      candidates: event.candidates,
      linkedFromFloor: event.linkedFromFloor,
    };
  }

  function addResultEvent(event) {
    // 只有“抽中/选中”等选择型标记才会关联到最近仍未解决的候选池；
    // “安价结果/结果”等总结型标记作为独立结果保留，避免跨轮次误关联。
    if (event.kind === 'result' && event.markerType === 'selection' && event.candidates.length === 0 && event.winners.length > 0) {
      // 只考虑最近一个仍未解决的候选池，避免跳过新一轮候选去关联到更早的轮次
      let latestOpen = null;
      for (let i = resultEvents.length - 1; i >= 0; i -= 1) {
        const candidate = resultEvents[i];
        if (candidate.status === 'unresolved' && candidate.candidates.length > 0) {
          latestOpen = candidate;
          break;
        }
      }
      const remaining = [];
      for (const winner of event.winners) {
        if (latestOpen && latestOpen.candidates.some((c) => textsMatch(winner.raw, c.label))) {
          if (!latestOpen.winners.some((w) => w.key === winner.key)) latestOpen.winners.push(winner);
          latestOpen.status = 'resolved';
          if (latestOpen.linkedFromFloor === null) latestOpen.linkedFromFloor = event.floor;
        } else {
          remaining.push(winner);
        }
      }
      if (remaining.length) {
        resultEvents.push({ ...event, winners: remaining });
      }
    } else {
      resultEvents.push(event);
    }
  }

  function recordMissingMeta(record, author, preview) {
    if (record.lou === null) {
      anomalies.missingFloor.push({
        floor: null,
        pid: record.pid,
        page: record.page,
        participantName: author.name,
        uid: author.uid,
        preview,
        skipped: false,
        reason: '楼层号缺失，未应用楼层筛选，已保留在统计中',
      });
    }
    if (record.postTs === null && !timeActive) {
      anomalies.missingTime.push({
        floor: record.lou,
        pid: record.pid,
        page: record.page,
        participantName: author.name,
        uid: author.uid,
        preview,
        skipped: false,
        reason: '发帖时间缺失，未应用时间筛选，已保留在统计中',
      });
    }
    if (author.authorMissing) {
      anomalies.missingAuthor.push({
        floor: record.lou,
        pid: record.pid,
        page: record.page,
        participantName: author.name,
        preview,
        reason: '发帖人 UID 缺失，已归入“未知用户”',
      });
    }
  }

  const usersByPage = new Map(usedPages.map((p) => [p.requestedPage, p.users || {}]));
  for (const record of inScope) {
    processed += 1;
    if (processed % 100 === 0) throwIfAborted(signal);
    const author = resolveAuthor(record.rawAuthorId, usersByPage.get(record.page), {
      authorId: threadMeta.authorId,
      authorName: threadMeta.authorName,
    }, hostUids);
    const cleaned = cleanUbbToText(record.rawContent);

    let settlementPost = false;
    const isResultAuthor = config.resultAuthors === 'all'
      || (config.resultAuthors === 'host' && author.uid !== null && hostUids.includes(author.uid));
    if (isResultAuthor && cleaned) {
      const parsedResults = extractResultEvents(cleaned, { floor: record.lou });
      if (parsedResults.events.length || parsedResults.hints.length) settlementPost = true;
      for (const hint of parsedResults.hints) {
        anomalies.resultHints.push({
          floor: record.lou,
          pid: record.pid,
          page: record.page,
          postTs: record.postTs,
          timeText: record.timeText,
          authorName: author.name,
          reason: hint.reason,
        });
      }
      for (const event of parsedResults.events) {
        addResultEvent(enrichEvent(event, record, author));
      }
    }

    if (settlementPost || !cleaned) continue;

    let extracted;
    try {
      extracted = extractAnjiaFromText(cleaned, triggerOptions);
    } catch (error) {
      throw toAnjiaError(error);
    }
    if (!extracted.items.length && !extracted.invalid.length) continue;

    const preview = extracted.items[0]?.label || extracted.invalid[0]?.content || '';
    recordMissingMeta(record, author, preview);

    for (const invalid of extracted.invalid) {
      anomalies.invalidSubmissions.push({
        floor: record.lou,
        pid: record.pid,
        page: record.page,
        postTs: record.postTs,
        timeText: record.timeText,
        participantKey: author.participantKey,
        participantName: author.name,
        uid: author.uid,
        isHost: author.isHost,
        content: truncateText(invalid.content.replace(/\s+/g, ' '), 160) || '（空）',
        reason: invalid.reason,
      });
    }

    for (const item of extracted.items) {
      const base = {
        floor: record.lou,
        pid: record.pid,
        page: record.page,
        postTs: record.postTs,
        timeText: record.timeText,
        timeMissing: record.postTs === null,
        participantKey: author.participantKey,
        participantName: author.name,
        uid: author.uid,
        isHost: author.isHost,
        nameUnresolved: author.nameUnresolved,
        content: item.content,
        label: item.label,
        itemKey: item.key,
        order: record.order * 1000 + validSubmissions.length,
      };
      const dedupeKey = `${author.participantKey}\u0000${item.key}`;
      const first = firstByDedupeKey.get(dedupeKey);
      if (first) {
        anomalies.duplicateSubmissions.push({
          floor: record.lou,
          pid: record.pid,
          page: record.page,
          postTs: record.postTs,
          timeText: record.timeText,
          participantKey: author.participantKey,
          participantName: author.name,
          uid: author.uid,
          content: item.content,
          label: item.label,
          itemKey: item.key,
          duplicateOfFloor: first.floor,
          duplicateOfPid: first.pid,
          duplicateOfContent: first.content,
          dropped: config.dedupe,
        });
        if (config.dedupe) continue;
        validSubmissions.push({ ...base, isDuplicate: true, duplicateOfFloor: first.floor });
      } else {
        firstByDedupeKey.set(dedupeKey, base);
        validSubmissions.push({ ...base, isDuplicate: false, duplicateOfFloor: null });
      }
    }
  }

  throwIfAborted(signal);
  safeNotify(onProgress, { phase: 'analyze', current: pagesToScan.length, total: pagesToScan.length, message: '正在汇总参与者、项目与结果…' });

  // 5. 聚合项目
  const itemMap = new Map();
  for (const entry of validSubmissions) {
    let item = itemMap.get(entry.itemKey);
    if (!item) {
      item = {
        key: entry.itemKey,
        label: entry.label,
        content: entry.content,
        count: 0,
        firstFloor: entry.floor,
        firstPostTs: entry.postTs,
        submissions: [],
        won: false,
        winnerFloors: [],
      };
      itemMap.set(entry.itemKey, item);
    }
    item.count += 1;
    item.submissions.push({
      floor: entry.floor,
      pid: entry.pid,
      page: entry.page,
      postTs: entry.postTs,
      timeText: entry.timeText,
      participantKey: entry.participantKey,
      participantName: entry.participantName,
      uid: entry.uid,
      isHost: entry.isHost,
    });
    if (compareNullableNumber(entry.floor, item.firstFloor, false) < 0 || item.firstFloor === null) {
      item.firstFloor = entry.floor;
      item.firstPostTs = entry.postTs;
    }
  }
  const items = Array.from(itemMap.values());
  items.sort((a, b) => b.count - a.count
    || compareNullableNumber(a.firstFloor, b.firstFloor)
    || a.label.localeCompare(b.label, 'zh-Hans-CN'));
  items.forEach((item, idx) => {
    item.index = idx + 1;
  });
  const itemByKey = new Map(items.map((item) => [item.key, item]));

  // 6. 识别结果中的中选者，并反向标记安价项目
  for (const event of resultEvents) {
    for (const winner of event.winners) {
      const matches = items.filter((item) => textsMatch(winner.raw, item.content) || textsMatch(winner.raw, item.label));
      winner.matches = matches.map((item) => ({
        itemIndex: item.index,
        itemLabel: item.label,
        itemContent: item.content,
        count: item.count,
        submissions: item.submissions.map((s) => ({
          floor: s.floor,
          participantName: s.participantName,
          uid: s.uid,
        })),
      }));
      winner.matched = matches.length > 0;
      if (matches.length) {
        for (const item of matches) {
          item.won = true;
          if (event.floor !== null && !item.winnerFloors.includes(event.floor)) item.winnerFloors.push(event.floor);
        }
      }
    }
  }
  resultEvents.sort((a, b) => compareNullableNumber(a.floor, b.floor) || (a.page - b.page));

  // 7. 聚合参与者
  const participantMap = new Map();
  for (const entry of validSubmissions) {
    let p = participantMap.get(entry.participantKey);
    if (!p) {
      p = {
        key: entry.participantKey,
        uid: entry.uid,
        name: entry.participantName,
        isHost: entry.isHost,
        nameUnresolved: entry.nameUnresolved,
        count: 0,
        floors: [],
        firstFloor: entry.floor,
        lastFloor: entry.floor,
        firstTs: entry.postTs,
        lastTs: entry.postTs,
        items: [],
        duplicateCount: 0,
        duplicateDroppedCount: 0,
        invalidCount: 0,
      };
      participantMap.set(entry.participantKey, p);
    }
    if (!entry.nameUnresolved && p.nameUnresolved) {
      p.name = entry.participantName;
      p.nameUnresolved = false;
    }
    p.count += 1;
    if (entry.floor !== null) p.floors.push(entry.floor);
    if (entry.postTs !== null) {
      if (p.firstTs === null || entry.postTs < p.firstTs) p.firstTs = entry.postTs;
      if (p.lastTs === null || entry.postTs > p.lastTs) p.lastTs = entry.postTs;
    }
    if (entry.floor !== null) {
      if (p.firstFloor === null || entry.floor < p.firstFloor) p.firstFloor = entry.floor;
      if (p.lastFloor === null || entry.floor > p.lastFloor) p.lastFloor = entry.floor;
    }
    const item = itemByKey.get(entry.itemKey);
    p.items.push({
      itemIndex: item ? item.index : null,
      itemKey: entry.itemKey,
      label: entry.label,
      content: entry.content,
      floor: entry.floor,
      pid: entry.pid,
      page: entry.page,
      postTs: entry.postTs,
      timeText: entry.timeText,
      won: Boolean(item && item.won),
    });
  }
  for (const dup of anomalies.duplicateSubmissions) {
    const p = participantMap.get(dup.participantKey);
    if (p) {
      p.duplicateCount += 1;
      if (dup.dropped) p.duplicateDroppedCount += 1;
    }
  }
  for (const inv of anomalies.invalidSubmissions) {
    const p = participantMap.get(inv.participantKey);
    if (p) p.invalidCount += 1;
  }
  const participants = Array.from(participantMap.values());
  participants.sort((a, b) => b.count - a.count
    || compareNullableNumber(a.firstFloor, b.firstFloor)
    || a.name.localeCompare(b.name, 'zh-Hans-CN'));
  participants.forEach((p, idx) => {
    p.rank = idx + 1;
    p.share = validSubmissions.length ? p.count / validSubmissions.length : 0;
    p.shareText = formatPercent(p.count, validSubmissions.length);
    p.items.sort((a, b) => compareNullableNumber(a.floor, b.floor));
  });

  // 8. 明细输出
  const submissions = validSubmissions
    .slice()
    .sort((a, b) => compareNullableNumber(a.floor, b.floor) || a.page - b.page || a.order - b.order)
    .map((entry) => {
      const item = itemByKey.get(entry.itemKey);
      return {
        floor: entry.floor,
        pid: entry.pid,
        page: entry.page,
        postTs: entry.postTs,
        timeText: entry.timeText,
        timeMissing: entry.timeMissing,
        participantKey: entry.participantKey,
        participantName: entry.participantName,
        uid: entry.uid,
        isHost: entry.isHost,
        content: entry.content,
        label: entry.label,
        itemIndex: item ? item.index : null,
        won: Boolean(item && item.won),
        isDuplicate: entry.isDuplicate,
        duplicateOfFloor: entry.duplicateOfFloor,
      };
    });

  // 9. 元信息、统计与说明
  const unresolvedParticipantCount = participants.filter((p) => p.nameUnresolved).length;
  if (unresolvedParticipantCount > 0) {
    anomalies.notes.push(`接口未返回 ${unresolvedParticipantCount} 位参与者的用户名（访客模式或对方隐私设置），这些参与者以 UID 显示；登录 NGA 后重新统计通常可显示用户名。`);
  }
  if (!hostUids.length && config.resultAuthors === 'host') {
    anomalies.notes.push('未能识别楼主 UID，本次没有识别结果楼。请在高级设置中填写楼主 UID，或将“结果识别范围”改为“所有回复”。');
  }
  if (stoppedByTime) {
    anomalies.notes.push(`触发时间上限提前停止：只扫描了前 ${usedPages.length} 页，后续页面未读取。`);
  } else if (!outOfRange && pagesToScan.length > 0 && usedPages.length === 0) {
    anomalies.notes.push('按时间范围过滤后没有需要扫描的页面。');
  }
  if (floorClamped) {
    anomalies.notes.push(`结束楼层 ${floorClamped.requestedTo} 超出帖子范围，已自动截断为 ${floorClamped.appliedTo}。`);
  }
  if (config.dedupe && anomalies.duplicateSubmissions.length) {
    // 数量信息已体现在统计与异常条目中，不重复写入 notes
  }
  if (outOfRange) {
    anomalies.notes.push(outOfRange.message);
  }

  let actualFrom = null;
  let actualTo = null;
  for (const record of inScope) {
    if (record.postTs === null) continue;
    if (actualFrom === null || record.postTs < actualFrom) actualFrom = record.postTs;
    if (actualTo === null || record.postTs > actualTo) actualTo = record.postTs;
  }

  const resolvedResultCount = resultEvents.filter((e) => e.status === 'resolved').length;
  const unresolvedResultCount = resultEvents.filter((e) => e.status === 'unresolved').length;
  const allWinners = resultEvents.flatMap((e) => e.winners || []);
  const matchedWinnerCount = allWinners.filter((w) => w.matched).length;

  const stats = {
    pagesFetched,
    pagesScanned: usedPages.length,
    totalPages,
    totalFloors: maxFloor + 1,
    fetchedReplies: uniqueRecords.length,
    scannedReplies: inScope.length,
    validSubmissions: validSubmissions.length,
    participantCount: participants.length,
    itemCount: items.length,
    duplicateSubmissionCount: anomalies.duplicateSubmissions.length,
    duplicatesDropped: anomalies.duplicateSubmissions.filter((d) => d.dropped).length,
    invalidSubmissionCount: anomalies.invalidSubmissions.length,
    missingFloorCount: missingFloors.length,
    resultEventCount: resultEvents.length,
    resolvedResultCount,
    unresolvedResultCount,
    winnerCount: allWinners.length,
    matchedWinnerCount,
    skipped,
  };

  const scope = describeQueryScope(normalizedQuery);
  const report = {
    meta: {
      generator: GENERATOR,
      version: VERSION,
      generatedAt: formatBeijingIso(reportTime),
      query: {
        tid,
        sourceUrl: normalizedQuery.sourceUrl || null,
        floorFrom,
        floorTo,
        timeFrom,
        timeTo,
        scope,
      },
      thread: {
        tid,
        title: threadMeta.title,
        authorId: threadMeta.authorId,
        authorName: threadMeta.authorName || (threadMeta.authorId ? `UID:${threadMeta.authorId}` : '未知'),
        fid: threadMeta.fid ?? null,
        locked: Boolean(threadMeta.locked),
        totalRows: maxFloor + 1,
        maxFloor,
        pageSize,
        totalPages,
        url: `${baseUrl}/read.php?tid=${tid}`,
      },
      config: {
        includeOp: config.includeOp,
        hostUid: config.hostUids.length ? config.hostUids.join(',') : '',
        hostUidsResolved: hostUids,
        resultAuthors: config.resultAuthors,
        dedupe: config.dedupe,
        matchMode: config.matchMode,
        customPattern: config.matchMode === 'custom' ? config.customPattern : '',
        maxPages: config.maxPages,
        requestDelayMs: config.requestDelayMs,
      },
      scan: {
        pagesFetched,
        pagesScanned: usedPages.length,
        pagesUsed: usedPages.map((p) => p.requestedPage),
        stoppedByTime,
        totalPages,
        maxPages: config.maxPages,
      },
      timeRangeActual: {
        from: actualFrom,
        to: actualTo,
        fromText: formatNgaTime(actualFrom),
        toText: formatNgaTime(actualTo),
      },
    },
    stats,
    participants,
    items,
    results: resultEvents.map((event, idx) => ({
      id: `result-${idx + 1}`,
      ...event,
    })),
    submissions,
    anomalies,
  };
  safeNotify(onProgress, {
    phase: 'done',
    current: pagesToScan.length,
    total: pagesToScan.length,
    message: `统计完成：有效安价 ${stats.validSubmissions} 条，参与者 ${stats.participantCount} 人。`,
  });
  return report;
}
