import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  AnjiaError,
  DEFAULT_CONFIG,
  VERSION,
  analyzeThread,
  describeError,
  parseQueryInput,
  renderCsv,
  renderJson,
  renderMarkdown,
  renderSlotList,
} from './core/index.js';
import { createNodeClient } from './adapter/node-client.js';

export const HELP_TEXT = `NGA 安价统计 v${VERSION} — 按楼层/时间筛选并汇总帖子内的安价信息

用法：
  nga-anjia-stats --thread <帖子地址或TID> [选项]

必填：
  -t, --thread <值>           NGA 帖子地址（read.php?tid=...）或纯数字 TID

筛选：
      --floor-from <N>        起始楼层（0 表示主楼）
      --floor-to <N>          结束楼层（含）
      --from <时间>           起始时间（北京时间，YYYY-MM-DD 或 "YYYY-MM-DD HH:mm"）
      --to <时间>             结束时间（北京时间；只精确到分钟时包含该分钟最后一秒）
      --recent-days <N>       统计近 N 天（自运行时刻向前滚动计算；与手动时间范围二选一）
      --recent-hours <N>      统计近 N 小时（自运行时刻向前滚动计算；与手动时间范围二选一）

识别与统计：
      --host-uid <UID,...>    楼主/结果发布者 UID，多个用逗号分隔（默认自动取帖子作者）
      --result-authors <值>   结果识别范围：host（仅楼主，默认）| all | none
      --match-mode <值>       安价匹配模式：standard（默认）| strict | custom
      --custom-regex <正则>   custom 模式使用的正则（第一个捕获组为内容）
      --exclude-op            不统计主楼（第 0 楼）发布的安价
      --no-dedupe             关闭“同一参与者相同内容”去重（重复项仍会列在异常中）
      --no-weighting          关闭加权解析（不解析“权重2/权重+1”标注，也不计入“加权”票）

网络与限制：
      --max-pages <N>         最大读取页数（默认 ${DEFAULT_CONFIG.maxPages}，上限 5000）
      --delay <毫秒>          请求间隔（默认 ${DEFAULT_CONFIG.requestDelayMs}，最小 150）
      --timeout <毫秒>        单次请求超时（默认 ${DEFAULT_CONFIG.timeoutMs}）
      --retries <N>           失败重试次数（默认 ${DEFAULT_CONFIG.retries}）
      --base-url <URL>        使用的 NGA 域名（默认 https://bbs.nga.cn）

输出：
  -f, --format <值>           输出格式：md（默认）| csv | json | list（每行“序号+项目名”的纯文本编号列表）
  -o, --output <文件>         写入文件；不指定则输出到标准输出
  -h, --help                  显示本帮助
  -V, --version               显示版本号

示例：
  nga-anjia-stats -t 43408629 --floor-from 21 --floor-to 59 -f md -o report.md
  nga-anjia-stats -t "https://bbs.nga.cn/read.php?tid=43408629" --from "2025-03-01 00:00" --to "2025-03-02 00:00" -f csv -o anjia.csv
  nga-anjia-stats -t 43408629 --floor-from 21 --floor-to 59 --host-uid 62969070 --format json
  nga-anjia-stats -t 46073217 --recent-days 3 --format list -o 安价列表.txt
  nga-anjia-stats -t 46073217 --recent-hours 12 --format list

说明：
  · 仅做只读 GET 请求，遵守请求间隔；时间均为北京时间（UTC+8）。
  · 命令行以访客身份读取，NGA 可能不返回用户名（以 UID 显示）；在浏览器油猴脚本中登录后统计可显示用户名。
  · 结果只识别正文中明确写出的“抽中：xxx”“安价结果：xxx”等标记，以及带编号候选列表的骰点楼；不猜测骰点值。
  · “（权重2）/权重+1”等标注计入基础权重；引用原安价楼回复“加权”或写“加权：选项名”会为对应项目增加权重票（默认 +1）。
`;

function parseCliArgs(argv) {
  const options = {
    thread: '',
    floorFrom: '',
    floorTo: '',
    timeFrom: '',
    timeTo: '',
    hostUid: '',
    resultAuthors: '',
    matchMode: '',
    customRegex: '',
    recentDays: '',
    recentHours: '',
    includeOp: true,
    dedupe: true,
    weighting: true,
    maxPages: '',
    requestDelayMs: '',
    timeoutMs: '',
    retries: '',
    baseUrl: '',
    format: 'md',
    output: '',
    help: false,
    version: false,
  };
  const valueFlags = new Map([
    ['-t', 'thread'], ['--thread', 'thread'],
    ['--floor-from', 'floorFrom'], ['--floor-to', 'floorTo'],
    ['--from', 'timeFrom'], ['--to', 'timeTo'],
    ['--recent-days', 'recentDays'], ['--recent-hours', 'recentHours'],
    ['--host-uid', 'hostUid'], ['--result-authors', 'resultAuthors'],
    ['--match-mode', 'matchMode'], ['--custom-regex', 'customRegex'],
    ['--max-pages', 'maxPages'], ['--delay', 'requestDelayMs'],
    ['--timeout', 'timeoutMs'], ['--retries', 'retries'],
    ['--base-url', 'baseUrl'],
    ['-f', 'format'], ['--format', 'format'],
    ['-o', 'output'], ['--output', 'output'],
  ]);
  const boolFlags = new Map([
    ['-h', ['help', true]], ['--help', ['help', true]],
    ['-V', ['version', true]], ['--version', ['version', true]],
    ['--no-dedupe', ['dedupe', false]], ['--exclude-op', ['includeOp', false]],
    ['--no-weighting', ['weighting', false]],
  ]);

  for (let i = 0; i < argv.length; i += 1) {
    let arg = argv[i];
    let inlineValue = null;
    if (arg.startsWith('--') && arg.includes('=')) {
      const eq = arg.indexOf('=');
      inlineValue = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    if (boolFlags.has(arg)) {
      if (inlineValue !== null) throw new AnjiaError('INVALID_INPUT', `选项 ${arg} 不接受参数值。`);
      const [key, val] = boolFlags.get(arg);
      options[key] = val;
      continue;
    }
    if (valueFlags.has(arg)) {
      let value = inlineValue;
      if (value === null) {
        i += 1;
        if (i >= argv.length) throw new AnjiaError('INVALID_INPUT', `选项 ${arg} 缺少参数值。`);
        value = argv[i];
      }
      options[valueFlags.get(arg)] = value;
      continue;
    }
    if (arg.startsWith('-')) throw new AnjiaError('INVALID_INPUT', `未知选项：${arg}。使用 --help 查看用法。`);
    throw new AnjiaError('INVALID_INPUT', `无法识别的参数：${arg}。使用 --help 查看用法。`);
  }
  return options;
}

export async function runCli(argv = process.argv.slice(2), io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  let options;
  try {
    options = parseCliArgs(argv);
  } catch (error) {
    stderr.write(`错误：${describeError(error)}\n`);
    return 2;
  }
  if (options.help) {
    stdout.write(HELP_TEXT);
    return 0;
  }
  if (options.version) {
    stdout.write(`${VERSION}\n`);
    return 0;
  }

  const controller = new AbortController();
  const onSigint = () => controller.abort();
  if (!io.noSignals) process.once('SIGINT', onSigint);

  try {
    const format = String(options.format || 'md').toLowerCase();
    if (!['md', 'markdown', 'csv', 'json', 'list', 'txt'].includes(format)) {
      throw new AnjiaError('INVALID_INPUT', '--format 只能是 md、csv、json 或 list（txt）。');
    }
    if (options.recentDays !== '' && options.recentHours !== '') {
      throw new AnjiaError('INVALID_INPUT', '--recent-days 与 --recent-hours 只能二选一。');
    }
    if (!options.thread) {
      throw new AnjiaError('INVALID_INPUT', '缺少 --thread（帖子地址或 TID）。使用 --help 查看用法。');
    }
    let baseUrl = options.baseUrl || 'https://bbs.nga.cn';
    try {
      const u = new URL(baseUrl);
      if (!['http:', 'https:'].includes(u.protocol)) throw new Error('protocol');
      baseUrl = u.origin + u.pathname.replace(/\/+$/u, '');
    } catch {
      throw new AnjiaError('INVALID_INPUT', '--base-url 必须是有效的 http/https 地址。');
    }
    const query = parseQueryInput({
      thread: options.thread,
      floorFrom: options.floorFrom,
      floorTo: options.floorTo,
      timeFrom: options.timeFrom,
      timeTo: options.timeTo,
      recentValue: options.recentDays !== '' ? options.recentDays : options.recentHours,
      recentUnit: options.recentHours !== '' ? 'hour' : 'day',
    });
    const rawConfig = {
      includeOp: options.includeOp,
      hostUid: options.hostUid,
      resultAuthors: options.resultAuthors || undefined,
      dedupe: options.dedupe,
      weighting: options.weighting,
      matchMode: options.matchMode || undefined,
      customPattern: options.customRegex || undefined,
      maxPages: options.maxPages || undefined,
      requestDelayMs: options.requestDelayMs || undefined,
      timeoutMs: options.timeoutMs || undefined,
      retries: options.retries || undefined,
    };
    // 先规范化一次配置，让输入错误在发起网络请求前暴露
    const { normalizeRunConfig } = await import('./core/config.js');
    const config = normalizeRunConfig(rawConfig);
    const client = createNodeClient({
      baseUrl,
      requestDelayMs: config.requestDelayMs,
      timeoutMs: config.timeoutMs,
      retries: config.retries,
    });

    let lastLine = '';
    const report = await analyzeThread({
      client,
      query,
      config,
      signal: controller.signal,
      onProgress: (p) => {
        let line = `[${p.phase}] ${p.message}`;
        const shouldPrint = p.phase !== 'fetch' || p.current === 0 || p.current >= p.total || p.current % 4 === 0;
        if (line !== lastLine && shouldPrint) {
          lastLine = line;
          stderr.write(`${line}\n`);
        }
      },
    });

    let content;
    if (format === 'csv') content = renderCsv(report);
    else if (format === 'json') content = `${renderJson(report)}\n`;
    else if (format === 'list' || format === 'txt') content = `${renderSlotList(report.slotList)}\n`;
    else content = renderMarkdown(report);

    if (options.output) {
      const outPath = resolve(options.output);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, content, 'utf8');
      stderr.write(`已写入 ${outPath}\n`);
    } else if (format === 'csv' || format === 'list' || format === 'txt') {
      stdout.write(content);
    } else {
      stdout.write(content.endsWith('\n') ? content : `${content}\n`);
    }
    return 0;
  } catch (error) {
    if (error instanceof AnjiaError && error.code === 'ABORTED') {
      stderr.write('已取消。\n');
      return 130;
    }
    stderr.write(`错误：${describeError(error)}\n`);
    return error instanceof AnjiaError && ['INVALID_INPUT', 'INVALID_CONFIG', 'INVALID_THREAD'].includes(error.code) ? 2 : 3;
  } finally {
    if (!io.noSignals) process.removeListener('SIGINT', onSigint);
  }
}
