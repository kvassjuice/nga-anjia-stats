import {
  AnjiaError,
  DEFAULT_CONFIG,
  FORM_DEFAULTS,
  PRODUCT_NAME,
  VERSION,
  analyzeThread,
  buildFloorUrl,
  countAnomalies,
  describeError,
  normalizeRunConfig,
  parseQueryInput,
  renderCsv,
  renderJson,
  renderMarkdown,
  reportFileBase,
} from '../core/index.js';
import { createBrowserClient } from '../adapter/browser-client.js';
import { STYLES } from './styles.js';

const STORAGE_KEY = 'nga-anjia-stats.form.v1';
const LAUNCHER_ICON = '<span class="aas-seal">安</span>';
const SEARCH_ICON = '<span class="aas-btn-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"></circle><path d="M20 20l-3.6-3.6"></path></svg></span>';

const TEMPLATE = `
<button class="aas-launcher" id="aas-launcher" type="button" aria-label="打开 NGA 安价统计" title="NGA 安价统计">
  ${LAUNCHER_ICON}<span class="aas-launcher-dot" aria-hidden="true"></span><span class="aas-launcher-text">安价统计</span>
</button>
<div class="aas-overlay" id="aas-overlay" hidden>
  <section class="aas-panel" id="aas-panel" role="dialog" aria-modal="true" aria-labelledby="aas-title" tabindex="-1">
    <header class="aas-header">
      <div class="aas-brand">
        <span class="aas-seal aas-seal-lg" aria-hidden="true">安</span>
        <div>
          <h1 id="aas-title">NGA 安价统计</h1>
          <p>把散落在楼层里的安价，收拢成一份可核对的报告</p>
        </div>
      </div>
      <div class="aas-header-actions">
        <span class="aas-version">v${VERSION}</span>
        <button class="aas-icon-btn" id="aas-close" type="button" aria-label="关闭面板" title="关闭（Esc）">×</button>
      </div>
    </header>
    <div class="aas-body" id="aas-body">
      <form class="aas-query" id="aas-form" novalidate autocomplete="off">
        <div class="aas-field aas-field-thread">
          <label for="aas-thread">帖子地址或 ID</label>
          <div class="aas-input-row">
            <input id="aas-thread" name="thread" type="text" spellcheck="false" placeholder="https://bbs.nga.cn/read.php?tid=… 或 43408629" aria-describedby="aas-thread-error" />
            <button type="button" class="aas-ghost-btn" id="aas-use-current" hidden>使用当前帖</button>
          </div>
          <p class="aas-error" id="aas-thread-error" hidden></p>
        </div>
        <div class="aas-filter-grid">
          <fieldset class="aas-fieldset">
            <legend>楼层范围</legend>
            <div class="aas-range-row">
              <input id="aas-floor-from" inputmode="numeric" type="text" placeholder="起始（0 为主楼）" aria-label="起始楼层" />
              <span class="aas-range-dash" aria-hidden="true">—</span>
              <input id="aas-floor-to" inputmode="numeric" type="text" placeholder="结束（留空到末楼）" aria-label="结束楼层" />
            </div>
            <p class="aas-error" id="aas-floor-error" hidden></p>
          </fieldset>
          <fieldset class="aas-fieldset">
            <legend>时间范围 <span class="aas-hint-inline">北京时间 UTC+8</span></legend>
            <div class="aas-range-row">
              <input id="aas-time-from" type="datetime-local" aria-label="起始时间（北京时间）" />
              <span class="aas-range-dash" aria-hidden="true">—</span>
              <input id="aas-time-to" type="datetime-local" aria-label="结束时间（北京时间）" />
            </div>
            <p class="aas-error" id="aas-time-error" hidden></p>
          </fieldset>
        </div>
        <details class="aas-advanced" id="aas-advanced">
          <summary>高级设置 <span class="aas-summary-note">结果识别、去重、匹配规则、网络限制</span></summary>
          <div class="aas-advanced-body">
            <div class="aas-adv-grid">
              <div class="aas-field">
                <label for="aas-host-uid">楼主 / 结果发布者 UID</label>
                <input id="aas-host-uid" type="text" inputmode="numeric" placeholder="留空自动识别帖子作者" />
                <p class="aas-help">多个 UID 用逗号分隔；填写后将替换自动识别结果。</p>
              </div>
              <div class="aas-field">
                <label for="aas-result-authors">结果识别范围</label>
                <select id="aas-result-authors">
                  <option value="host">仅识别楼主发布的结果（推荐）</option>
                  <option value="all">识别所有回复中的结果</option>
                  <option value="none">关闭结果识别</option>
                </select>
                <p class="aas-help">关闭后仅统计安价，不解析结果楼。</p>
              </div>
              <div class="aas-field">
                <label for="aas-match-mode">匹配模式</label>
                <select id="aas-match-mode">
                  <option value="standard">标准（“安价：”及“安价人物/装备”等类别写法）</option>
                  <option value="strict">严格（仅“安价：”式触发）</option>
                  <option value="custom">自定义正则</option>
                </select>
                <p class="aas-help">标准模式兼容角色、装备、道具等常见变体。</p>
              </div>
              <div class="aas-field aas-field-custom" id="aas-custom-pattern-field" hidden>
                <label for="aas-custom-pattern">自定义触发正则</label>
                <input id="aas-custom-pattern" type="text" spellcheck="false" placeholder="例如：安价[：:]\\s*(.+)$" />
                <p class="aas-help">第一个捕获组作为安价内容；无捕获组时取整个匹配。可写 /pattern/i 形式。</p>
              </div>
              <div class="aas-field">
                <label for="aas-max-pages">最大读取页数</label>
                <input id="aas-max-pages" type="number" min="1" max="5000" step="1" />
                <p class="aas-help">范围超过上限时会停止并提示，避免误扫超大帖子。</p>
              </div>
              <div class="aas-field">
                <label for="aas-request-delay">请求间隔（毫秒）</label>
                <input id="aas-request-delay" type="number" min="150" max="5000" step="50" />
                <p class="aas-help">默认 300ms；调小会加快读取但增加 NGA 限流风险。</p>
              </div>
            </div>
            <div class="aas-check-row">
              <label class="aas-check"><input id="aas-include-op" type="checkbox" /><span>统计主楼（第 0 楼）发布的安价</span></label>
              <label class="aas-check"><input id="aas-dedupe" type="checkbox" /><span>同一参与者重复提交同一安价项目时只计一次</span></label>
              <button type="button" class="aas-link-btn" id="aas-reset-advanced">恢复默认高级设置</button>
            </div>
          </div>
        </details>
        <div class="aas-actions">
          <button type="submit" class="aas-primary-btn" id="aas-start">${SEARCH_ICON}<span class="aas-btn-label">开始统计</span></button>
          <button type="button" class="aas-ghost-btn aas-cancel-btn" id="aas-cancel" hidden>取消本次统计</button>
          <p class="aas-status" id="aas-status" role="status" aria-live="polite">输入帖子后开始统计；只读取帖子正文，不会修改或回复帖子。</p>
        </div>
        <div class="aas-progress" id="aas-progress" hidden>
          <div class="aas-progress-track" id="aas-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><div class="aas-progress-bar" id="aas-progress-bar"></div></div>
          <span class="aas-progress-text" id="aas-progress-text"></span>
        </div>
      </form>
      <div class="aas-message" id="aas-message" role="alert" hidden></div>
      <div class="aas-empty" id="aas-empty">
        <section class="aas-empty-card">
          <h2>三步得到一份可核对的报告</h2>
          <ol class="aas-steps">
            <li><div><strong>粘贴帖子地址或 TID</strong><br>当前页可点“使用当前帖”。支持 bbs.nga.cn、ngabbs.com、nga.178.com 等 NGA 域名。</div></li>
            <li><div><strong>按需筛选</strong><br>填写楼层范围或时间范围（按 NGA 显示的北京时间）；需要时展开“高级设置”调整结果识别范围、去重与匹配模式。</div></li>
            <li><div><strong>开始统计并导出</strong><br>查看参与者、安价项目、结果与异常清单，复制 Markdown 报告，或下载 Markdown / CSV / JSON。</div></li>
          </ol>
        </section>
        <section class="aas-empty-card">
          <h2>识别口径速览</h2>
          <ul class="aas-rule-list">
            <li><strong>会计入</strong>：<span class="aas-code">安价：内容</span>、<span class="aas-code">第一个安价：内容</span>、<span class="aas-code">强化安价：内容</span>、<span class="aas-code">安价人物/装备/道具</span> 等类别写法。</li>
            <li><strong>不会计入</strong>：引用块和代码块里的文字、讨论性句子（如“我觉得没必要安价”）、空内容或占位符（如“安价：？”）。</li>
            <li><strong>结果识别</strong>：<span class="aas-code">安价结果：xxx</span>、<span class="aas-code">抽中：xxx</span>、<span class="aas-code">最终抽中：xxx</span>；<span class="aas-code">[dice]</span> 加编号候选会记为候选池，不猜测骰点值。</li>
            <li><strong>重复与缺失</strong>：同一参与者重复提交同一安价项目只计 1 次并列出重复来源；缺失楼层、缺失时间/作者与无效占位都会单独提示。</li>
          </ul>
        </section>
      </div>
      <div class="aas-results" id="aas-results" hidden></div>
    </div>
    <footer class="aas-footer">
      <span id="aas-footer-info">只读统计 · 数据仅在本机处理 · 时间均为北京时间</span>
      <span>${PRODUCT_NAME} v${VERSION}</span>
    </footer>
  </section>
</div>`;

function currentThreadUrl() {
  try {
    const loc = window.location;
    if (!/\/read\.php$/i.test(loc.pathname)) return '';
    const params = new URLSearchParams(loc.search);
    const tid = params.get('tid');
    if (!tid || !/^\d+$/u.test(tid) || Number(tid) <= 0) return '';
    return `${loc.origin}${loc.pathname}?tid=${tid}`;
  } catch {
    return '';
  }
}

function makeStorage() {
  const getRaw = (key) => {
    try {
      if (typeof GM_getValue === 'function') {
        const val = GM_getValue(key, undefined);
        if (val !== undefined && val !== null) return val;
      }
    } catch { /* 忽略存储异常 */ }
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const setRaw = (key, value) => {
    try {
      if (typeof GM_setValue === 'function') GM_setValue(key, value);
    } catch { /* 忽略存储异常 */ }
    try {
      window.localStorage.setItem(key, value);
    } catch { /* 忽略存储异常 */ }
  };
  return {
    loadForm() {
      const raw = getRaw(STORAGE_KEY);
      if (!raw) return null;
      try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return parsed && typeof parsed === 'object' ? parsed : null;
      } catch {
        return null;
      }
    },
    saveForm(values) {
      setRaw(STORAGE_KEY, JSON.stringify(values));
    },
  };
}

function sanitizeForm(raw) {
  const out = { ...FORM_DEFAULTS };
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(FORM_DEFAULTS)) {
    if (raw[key] === undefined || raw[key] === null) continue;
    if (typeof FORM_DEFAULTS[key] === 'boolean') out[key] = Boolean(raw[key]);
    else out[key] = String(raw[key]);
  }
  if (!['standard', 'strict', 'custom'].includes(out.matchMode)) out.matchMode = 'standard';
  if (!['host', 'all', 'none'].includes(out.resultAuthors)) out.resultAuthors = 'host';
  if (out.timeFrom && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(out.timeFrom)) out.timeFrom = '';
  if (out.timeTo && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/u.test(out.timeTo)) out.timeTo = '';
  return out;
}

/** 轻量 DOM 构造器；所有论坛内容通过 textContent 写入，避免 XSS。 */
function h(tag, attrs = null, ...children) {
  const node = document.createElement(tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'value') node.value = value;
      else if (key === 'checked') node.checked = Boolean(value);
      else if (key === 'open') node.open = Boolean(value);
      else if (key === 'disabled') node.disabled = Boolean(value);
      else if (key === 'selected') node.selected = Boolean(value);
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
      else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, String(value));
    }
  }
  const append = (child) => {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) child.forEach(append);
    else if (child instanceof Node) node.appendChild(child);
    else node.appendChild(document.createTextNode(String(child)));
  };
  for (const child of children) append(child);
  return node;
}

function clampPage(page, totalPages) {
  if (!Number.isFinite(page) || page < 1) return 1;
  return Math.min(page, Math.max(1, totalPages));
}

function modeLabel(report) {
  const mode = report.meta.config.matchMode;
  if (mode === 'custom') return `自定义正则 ${report.meta.config.customPattern}`;
  return mode === 'strict' ? '严格模式' : '标准模式';
}

function resultAuthorLabel(mode) {
  if (mode === 'all') return '所有回复';
  if (mode === 'none') return '已关闭';
  return '仅楼主';
}

/**
 * 挂载油猴脚本界面。
 */
export function mountAnjiaStats(options = {}) {
  const host = document.getElementById('nga-anjia-stats-host');
  if (host && host.__aasMounted) return host.__aasMounted;
  const container = document.createElement('div');
  container.id = 'nga-anjia-stats-host';
  const shadow = container.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = STYLES;
  shadow.appendChild(style);
  const root = document.createElement('div');
  root.className = 'aas-root';
  root.innerHTML = TEMPLATE;
  shadow.appendChild(root);
  (document.body || document.documentElement).appendChild(container);

  const $ = (sel) => root.querySelector(sel);
  const launcher = $('#aas-launcher');
  const overlay = $('#aas-overlay');
  const panel = $('#aas-panel');
  const bodyEl = $('#aas-body');
  const closeBtn = $('#aas-close');
  const form = $('#aas-form');
  const threadInput = $('#aas-thread');
  const useCurrentBtn = $('#aas-use-current');
  const threadError = $('#aas-thread-error');
  const floorFromInput = $('#aas-floor-from');
  const floorToInput = $('#aas-floor-to');
  const floorError = $('#aas-floor-error');
  const timeFromInput = $('#aas-time-from');
  const timeToInput = $('#aas-time-to');
  const timeError = $('#aas-time-error');
  const advanced = $('#aas-advanced');
  const hostUidInput = $('#aas-host-uid');
  const resultAuthorsSelect = $('#aas-result-authors');
  const matchModeSelect = $('#aas-match-mode');
  const customField = $('#aas-custom-pattern-field');
  const customPatternInput = $('#aas-custom-pattern');
  const maxPagesInput = $('#aas-max-pages');
  const requestDelayInput = $('#aas-request-delay');
  const includeOpCheckbox = $('#aas-include-op');
  const dedupeCheckbox = $('#aas-dedupe');
  const resetAdvancedBtn = $('#aas-reset-advanced');
  const startBtn = $('#aas-start');
  const startLabel = startBtn.querySelector('.aas-btn-label');
  const cancelBtn = $('#aas-cancel');
  const statusEl = $('#aas-status');
  const progressEl = $('#aas-progress');
  const progressTrack = $('#aas-progress-track');
  const progressBar = $('#aas-progress-bar');
  const progressText = $('#aas-progress-text');
  const messageEl = $('#aas-message');
  const emptyEl = $('#aas-empty');
  const resultsEl = $('#aas-results');
  const toastEl = h('div', { class: 'aas-toast', role: 'status', 'aria-live': 'polite' });
  root.appendChild(toastEl);

  const storage = makeStorage();
  const currentUrl = currentThreadUrl();
  const initial = sanitizeForm(storage.loadForm());
  if (currentUrl) initial.thread = currentUrl;
  const state = {
    report: null,
    activeTab: 'overview',
    running: false,
    abortController: null,
    runSeq: 0,
    projectSearch: '',
    projectPage: 1,
    detailSearch: '',
    detailPage: 1,
    detailWonOnly: false,
    toastTimer: null,
    panelOpen: false,
    focusSearch: false,
  };

  function applyForm(values) {
    threadInput.value = values.thread || '';
    floorFromInput.value = values.floorFrom || '';
    floorToInput.value = values.floorTo || '';
    timeFromInput.value = values.timeFrom || '';
    timeToInput.value = values.timeTo || '';
    hostUidInput.value = values.hostUid || '';
    resultAuthorsSelect.value = values.resultAuthors || 'host';
    matchModeSelect.value = values.matchMode || 'standard';
    customPatternInput.value = values.customPattern || '';
    maxPagesInput.value = values.maxPages === '' ? '' : String(values.maxPages ?? DEFAULT_CONFIG.maxPages);
    requestDelayInput.value = values.requestDelayMs === '' ? '' : String(values.requestDelayMs ?? DEFAULT_CONFIG.requestDelayMs);
    includeOpCheckbox.checked = values.includeOp !== false;
    dedupeCheckbox.checked = values.dedupe !== false;
    syncCustomField();
  }

  function readForm() {
    return {
      thread: threadInput.value.trim(),
      floorFrom: floorFromInput.value.trim(),
      floorTo: floorToInput.value.trim(),
      timeFrom: timeFromInput.value,
      timeTo: timeToInput.value,
      includeOp: includeOpCheckbox.checked,
      hostUid: hostUidInput.value.trim(),
      resultAuthors: resultAuthorsSelect.value,
      dedupe: dedupeCheckbox.checked,
      matchMode: matchModeSelect.value,
      customPattern: customPatternInput.value.trim(),
      maxPages: maxPagesInput.value,
      requestDelayMs: requestDelayInput.value,
    };
  }

  function persistForm() {
    storage.saveForm(readForm());
  }

  function syncCustomField() {
    customField.hidden = matchModeSelect.value !== 'custom';
  }

  if (currentUrl) useCurrentBtn.hidden = false;
  applyForm(initial);

  function showToast(message, { error = false } = {}) {
    if (state.toastTimer) clearTimeout(state.toastTimer);
    toastEl.textContent = message;
    toastEl.className = `aas-toast is-show${error ? ' is-error' : ''}`;
    state.toastTimer = setTimeout(() => {
      toastEl.className = 'aas-toast';
      state.toastTimer = null;
    }, 2400);
  }

  function setStatus(message, tone = '') {
    statusEl.textContent = message;
    statusEl.className = `aas-status${tone === 'error' ? ' is-error' : tone === 'success' ? ' is-success' : ''}`;
  }

  function showMessage(message) {
    if (!message) {
      messageEl.hidden = true;
      messageEl.textContent = '';
      return;
    }
    messageEl.textContent = message;
    messageEl.hidden = false;
  }

  function clearErrors() {
    showMessage('');
    for (const [input, box] of [[threadInput, threadError], [floorFromInput, floorError], [floorToInput, floorError], [timeFromInput, timeError], [timeToInput, timeError], [hostUidInput, null], [customPatternInput, null], [maxPagesInput, null], [requestDelayInput, null]]) {
      input.classList.remove('aas-invalid');
      input.removeAttribute('aria-invalid');
      if (box) {
        box.hidden = true;
        box.textContent = '';
      }
    }
  }

  function fieldError(box, message, inputs) {
    box.textContent = message;
    box.hidden = false;
    for (const input of inputs) {
      input.classList.add('aas-invalid');
      input.setAttribute('aria-invalid', 'true');
    }
  }

  function setFormDisabled(disabled) {
    for (const control of form.querySelectorAll('input, select, button')) {
      if (control === cancelBtn) continue;
      control.disabled = disabled;
    }
  }

  function updateRunningUi() {
    launcher.classList.toggle('is-busy', state.running);
    startBtn.disabled = state.running;
    startBtn.classList.toggle('is-loading', state.running);
    startLabel.textContent = state.running ? '统计中…' : '开始统计';
    cancelBtn.hidden = !state.running;
    cancelBtn.disabled = !state.running;
    setFormDisabled(state.running);
    if (state.running) launcher.title = 'NGA 安价统计（正在统计…）';
    else launcher.title = 'NGA 安价统计';
  }

  function setProgress(percent, text) {
    if (percent === null || percent === undefined) {
      progressBar.style.width = '8%';
      progressTrack.setAttribute('aria-valuenow', '0');
      progressBar.style.opacity = '0.55';
    } else {
      const clamped = Math.max(0, Math.min(100, Math.round(percent)));
      progressBar.style.width = `${clamped}%`;
      progressBar.style.opacity = '1';
      progressTrack.setAttribute('aria-valuenow', String(clamped));
    }
    progressText.textContent = text || '';
  }

  function openPanel() {
    overlay.hidden = false;
    state.panelOpen = true;
    bodyEl.scrollTop = 0;
    // 同步聚焦面板，避免延迟定时器在用户快速输入时抢走焦点
    try { panel.focus({ preventScroll: true }); } catch { /* ignore */ }
  }

  function closePanel() {
    overlay.hidden = true;
    state.panelOpen = false;
    launcher.focus({ preventScroll: true });
  }

  // ---------- 导出与剪贴板 ----------
  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    (document.body || document.documentElement).appendChild(a);
    a.click();
    setTimeout(() => {
      try { a.remove(); } catch { /* ignore */ }
      URL.revokeObjectURL(url);
    }, 1500);
  }

  async function copyText(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* 尝试下一种方式 */ }
    try {
      if (typeof GM_setClipboard === 'function') {
        GM_setClipboard(text, 'text');
        return true;
      }
    } catch { /* 尝试下一种方式 */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      (document.body || document.documentElement).appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  async function onCopyReport() {
    if (!state.report) return;
    const ok = await copyText(renderMarkdown(state.report));
    showToast(ok ? '已复制 Markdown 报告' : '复制失败，请改用“Markdown”下载', { error: !ok });
  }

  // ---------- 结果渲染 ----------
  function floorLink(report, item, label) {
    const href = buildFloorUrl(report, item);
    return h('a', { class: 'aas-floor-link', href, target: '_blank', rel: 'noopener noreferrer', title: '在原帖中打开' }, label);
  }

  function badge(text, kind) {
    return h('span', { class: `aas-badge is-${kind}` }, text);
  }

  function emptyState(title, detail) {
    return h('div', { class: 'aas-empty-state' }, h('strong', { text: title }), detail ? h('span', { text: detail }) : null);
  }

  function renderPager(page, totalPages, onChange) {
    if (totalPages <= 1) return null;
    return h('div', { class: 'aas-pager' },
      h('button', { type: 'button', disabled: page <= 1, onClick: () => onChange(page - 1) }, '上一页'),
      h('span', { text: `第 ${page} / ${totalPages} 页` }),
      h('button', { type: 'button', disabled: page >= totalPages, onClick: () => onChange(page + 1) }, '下一页'),
    );
  }

  function renderResultHeader(report) {
    const { meta, stats } = report;
    const threadUrl = meta.thread.url;
    const title = h('h2', { class: 'aas-thread-title' },
      h('a', { href: threadUrl, target: '_blank', rel: 'noopener noreferrer', title: '打开原帖' }, meta.thread.title),
    );
    const pagesUsed = meta.scan.pagesUsed || [];
    const pagesChip = pagesUsed.length ? `扫描第 ${pagesUsed[0]}${pagesUsed.length > 1 ? `–${pagesUsed[pagesUsed.length - 1]}` : ''} 页 / 共 ${stats.totalPages} 页` : `未扫描页面 / 共 ${stats.totalPages} 页`;
    const chips = h('div', { class: 'aas-chips' },
      h('span', { class: 'aas-chip is-brand' }, `TID ${meta.thread.tid}`),
      h('span', { class: 'aas-chip' }, meta.query.scope.floorText),
      h('span', { class: 'aas-chip' }, meta.query.scope.timeText === '不限时间' ? '不限时间' : `时间：${meta.query.scope.timeText}`),
      h('span', { class: 'aas-chip' }, pagesChip),
      h('span', { class: 'aas-chip' }, `识别：${modeLabel(report)}`),
      h('span', { class: 'aas-chip' }, `结果来源：${resultAuthorLabel(meta.config.resultAuthors)}`),
    );
    const wrap = [title];
    if (meta.query.timeFrom !== null || meta.query.timeTo !== null) {
      wrap.push(h('div', { class: 'aas-chips' }, h('span', { class: 'aas-chip is-amber' }, '时间均按北京时间 UTC+8 解释与显示')));
    }
    wrap.push(chips);

    if (report.anomalies.outOfRange) {
      wrap.push(h('div', { class: 'aas-warn-banner', text: report.anomalies.outOfRange.message }));
    } else if (stats.pagesScanned === 0 && report.anomalies.notes.length) {
      wrap.push(h('div', { class: 'aas-warn-banner', text: report.anomalies.notes.join(' ') }));
    } else if (meta.scan.stoppedByTime) {
      wrap.push(h('div', { class: 'aas-warn-banner', text: `已按时间上限提前停止：只扫描了前 ${stats.pagesScanned} 页，后续页面未读取。` }));
    }

    const topParticipant = report.participants[0];
    const topItem = report.items[0];
    const cards = h('div', { class: 'aas-cards' },
      h('div', { class: 'aas-card is-brand' },
        h('span', { class: 'aas-card-label', text: '有效安价' }),
        h('span', { class: 'aas-card-num', text: String(stats.validSubmissions) }),
        h('span', { class: 'aas-card-sub', text: `去重 ${stats.duplicatesDropped} 条 · 无效 ${stats.invalidSubmissionCount} 条` }),
      ),
      h('div', { class: 'aas-card' },
        h('span', { class: 'aas-card-label', text: '参与者' }),
        h('span', { class: 'aas-card-num', text: String(stats.participantCount) }),
        h('span', { class: 'aas-card-sub', text: topParticipant ? `最多：${topParticipant.name}（${topParticipant.count} 次）` : '暂无有效提交' }),
      ),
      h('div', { class: 'aas-card' },
        h('span', { class: 'aas-card-label', text: '安价项目' }),
        h('span', { class: 'aas-card-num', text: String(stats.itemCount) }),
        h('span', { class: 'aas-card-sub', text: topItem ? `最高频：${topItem.label}（${topItem.count} 次）` : '暂无有效项目' }),
      ),
      h('div', { class: 'aas-card is-jade' },
        h('span', { class: 'aas-card-label', text: '结果记录' }),
        h('span', { class: 'aas-card-num', text: String(stats.resultEventCount) }),
        h('span', { class: 'aas-card-sub', text: stats.resultEventCount ? `明确中选 ${stats.resolvedResultCount} · 候选池 ${stats.unresolvedResultCount}` : '未识别到结果楼' }),
      ),
    );
    return h('div', { class: 'aas-result-head' }, ...wrap, cards);
  }

  function renderOverview(report) {
    const { meta, stats, anomalies, participants, items, results } = report;
    const avg = stats.participantCount ? (stats.validSubmissions / stats.participantCount).toFixed(1) : '0.0';
    const topItem = items[0];
    const topItemContributors = topItem ? new Set(topItem.submissions.map((s) => s.participantKey)).size : 0;
    const findings = [
      `有效安价 ${stats.validSubmissions} 条，来自 ${stats.participantCount} 位参与者，归并为 ${stats.itemCount} 个项目。`,
      participants[0]
        ? `人均有效安价 ${avg} 条；提交最多的是 ${participants[0].name}（${participants[0].count} 次，占 ${participants[0].shareText}）。`
        : '当前范围内没有识别到有效安价提交。',
      topItem
        ? `最受青睐的项目是「${topItem.label}」，共 ${topItem.count} 次提交，来自 ${topItemContributors} 位参与者。`
        : '暂无可排序的安价项目。',
      stats.resultEventCount
        ? `结果记录 ${stats.resultEventCount} 条：已明确中选 ${stats.resolvedResultCount} 条，仅候选池 ${stats.unresolvedResultCount} 条；中选文本匹配到安价项目 ${stats.matchedWinnerCount}/${stats.winnerCount} 条。`
        : '未识别到结果记录；如楼主使用“抽中：xxx”“安价结果：xxx”等格式，可重新统计。',
      stats.duplicateSubmissionCount || stats.invalidSubmissionCount || stats.missingFloorCount
        ? `异常：重复安价 ${stats.duplicateSubmissionCount} 条（已去重 ${stats.duplicatesDropped} 条），无效/占位 ${stats.invalidSubmissionCount} 条，缺失楼层 ${stats.missingFloorCount} 个。`
        : '未发现重复、无效或缺失楼层。',
    ];
    for (const note of anomalies.notes) findings.push(`提示：${note}`);

    const scopeKv = h('dl', { class: 'aas-kv' },
      h('dt', { text: '楼层范围' }), h('dd', { text: meta.query.scope.floorText }),
      h('dt', { text: '时间范围' }), h('dd', { text: `${meta.query.scope.timeText}${meta.query.scope.timeText === '不限时间' ? '' : '（北京时间）'}` }),
      h('dt', { text: '实际扫描' }), h('dd', { text: `${stats.pagesScanned} 页 / 共 ${stats.totalPages} 页 · ${stats.scannedReplies} 条回复` }),
      h('dt', { text: '实际时间' }), h('dd', { text: meta.timeRangeActual.fromText === '—' ? '无有效时间' : `${meta.timeRangeActual.fromText} 至 ${meta.timeRangeActual.toText}` }),
      h('dt', { text: '匹配规则' }), h('dd', { text: modeLabel(report) }),
      h('dt', { text: '重复处理' }), h('dd', { text: meta.config.dedupe ? '同一参与者同一项目只计一次' : '关闭去重，重复项保留并计数' }),
      h('dt', { text: '主楼安价' }), h('dd', { text: meta.config.includeOp ? '计入第 0 楼发布的安价' : '不计入第 0 楼发布的安价' }),
      h('dt', { text: '结果来源' }), h('dd', { text: `${resultAuthorLabel(meta.config.resultAuthors)}${meta.config.resultAuthors === 'host' && meta.config.hostUidsResolved.length ? `（UID ${meta.config.hostUidsResolved.join('、')}）` : ''}` }),
    );

    const topParticipants = participants.slice(0, 5);
    const maxP = topParticipants[0]?.count || 1;
    const barsP = topParticipants.length
      ? h('div', { class: 'aas-bar-list' }, topParticipants.map((p) => h('div', { class: 'aas-bar-row' },
        h('span', { class: 'aas-bar-label', text: p.name, title: p.name }),
        h('span', { class: 'aas-bar-track' }, h('span', { class: 'aas-bar-fill', style: `width:${Math.max(4, Math.round((p.count / maxP) * 100))}%` })),
        h('span', { class: 'aas-bar-val', text: `${p.count} 次 · ${p.shareText}` }),
      )))
      : emptyState('暂无参与者', '识别到有效安价后，这里会显示提交次数最多的参与者。');

    const topItems = items.slice(0, 5);
    const maxI = topItems[0]?.count || 1;
    const barsI = topItems.length
      ? h('div', { class: 'aas-bar-list' }, topItems.map((it) => h('div', { class: 'aas-bar-row is-item' },
        h('span', { class: 'aas-bar-label', text: `#${it.index} ${it.label}`, title: it.label }),
        h('span', { class: 'aas-bar-track' }, h('span', { class: 'aas-bar-fill', style: `width:${Math.max(4, Math.round((it.count / maxI) * 100))}%` })),
        h('span', { class: 'aas-bar-val', text: `${it.count} 次${it.won ? ' · 中选' : ''}` }),
      )))
      : emptyState('暂无安价项目', '识别到有效安价后，这里会显示出现次数最多的项目。');

    return h('div', { class: 'aas-overview-grid' },
      h('section', { class: 'aas-panel-card' }, h('h3', { class: 'aas-panel-title' }, '统计口径'), scopeKv),
      h('section', { class: 'aas-panel-card' }, h('h3', { class: 'aas-panel-title' }, '关键发现'), h('ul', { class: 'aas-findings' }, findings.map((f) => h('li', { text: f })))),
      h('section', { class: 'aas-panel-card' }, h('h3', { class: 'aas-panel-title' }, '高频参与者 · 前 5'), barsP),
      h('section', { class: 'aas-panel-card' }, h('h3', { class: 'aas-panel-title' }, '高频安价项目 · 前 5'), barsI),
    );
  }

  function renderParticipants(report) {
    if (!report.participants.length) {
      return emptyState('暂无参与者数据', '当前范围内没有识别到有效安价提交。可以检查“匹配模式”，或到“异常”页查看无效与跳过原因。');
    }
    const rows = report.participants.map((p) => {
      const badges = [];
      if (p.isHost) badges.push(badge('楼主', 'host'));
      if (p.nameUnresolved) badges.push(badge('用户名未返回', 'warn'));
      const subParts = [];
      if (p.uid !== null && p.name !== `UID:${p.uid}`) subParts.push(`UID:${p.uid}`);
      if (p.duplicateCount) subParts.push(`重复 ${p.duplicateCount} 条${p.duplicateDroppedCount ? `（去重 ${p.duplicateDroppedCount}）` : ''}`);
      if (p.invalidCount) subParts.push(`无效 ${p.invalidCount} 条`);
      const chips = p.items.map((it) => h('span', { class: `aas-mini-chip${it.won ? ' is-won' : ''}` },
        floorLink(report, { floor: it.floor, pid: it.pid, page: it.page }, it.floor === 0 ? '#0 主楼' : `#${it.floor ?? '?'}`),
        h('span', { text: it.label, title: it.content }),
        it.won ? h('em', { text: '中选' }) : null,
      ));
      return h('tr', null,
        h('td', null, h('span', { class: `aas-rank${p.rank <= 3 ? ' is-top' : ''}`, text: String(p.rank) })),
        h('td', null,
          h('div', { class: 'aas-person' },
            h('span', { class: 'aas-person-name' }, p.name, ...badges),
            subParts.length ? h('span', { class: 'aas-person-sub', text: subParts.join(' · ') }) : null,
          ),
        ),
        h('td', { class: 'is-num' }, String(p.count)),
        h('td', null, h('div', { class: 'aas-share' },
          h('span', { class: 'aas-share-track' }, h('span', { class: 'aas-share-fill', style: `width:${Math.max(2, Math.round(p.share * 100))}%` })),
          h('span', { text: p.shareText }),
        )),
        h('td', null, h('div', { class: 'aas-chiplist' }, chips)),
      );
    });
    return h('div', { class: 'aas-table-wrap' },
      h('table', null,
        h('thead', null, h('tr', null,
          h('th', { class: 'is-num' }, '排名'), h('th', null, '参与者'), h('th', { class: 'is-num' }, '次数'), h('th', null, '占比'), h('th', null, '安价项目（楼层）'),
        )),
        h('tbody', null, rows),
      ),
    );
  }

  function renderItems(report, panel) {
    if (!report.items.length) {
      return emptyState('暂无安价项目', '当前范围内没有识别到有效安价。可以检查匹配模式，或放宽楼层与时间范围后重试。');
    }
    const q = state.projectSearch.trim().toLowerCase();
    const filtered = report.items.filter((item) => {
      if (!q) return true;
      if (`${item.index} ${item.label} ${item.content}`.toLowerCase().includes(q)) return true;
      return item.submissions.some((s) => `${s.participantName} ${s.uid ?? ''}`.toLowerCase().includes(q));
    });
    const pageSize = 10;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    state.projectPage = clampPage(state.projectPage, totalPages);
    const pageItems = filtered.slice((state.projectPage - 1) * pageSize, state.projectPage * pageSize);

    const searchInput = h('input', {
      type: 'text', placeholder: '搜索项目内容、参与者或序号…', value: state.projectSearch, 'aria-label': '搜索安价项目',
      onInput: (e) => {
        state.projectSearch = e.target.value;
        state.projectPage = 1;
        state.focusSearch = true;
        refreshActiveTab();
      },
    });
    const toolbar = h('div', { class: 'aas-toolbar' },
      h('div', { class: 'aas-search' }, searchInput),
      h('p', { class: 'aas-toolbar-note', text: q ? `找到 ${filtered.length} / ${report.items.length} 个项目，按出现次数排序` : `共 ${report.items.length} 个项目，按出现次数排序` }),
    );

    const list = h('div', { class: 'aas-project-list' }, pageItems.map((item) => {
      const contentText = item.content.replace(/\r\n?/g, '\n').trim();
      const showContent = contentText !== item.label;
      const subChips = item.submissions.map((s) => h('span', { class: 'aas-mini-chip' },
        floorLink(report, s, s.floor === 0 ? '#0 主楼' : `#${s.floor ?? '?'}`),
        h('span', { text: s.participantName + (s.isHost ? '（楼主）' : '') }),
      ));
      return h('article', { class: `aas-project${item.won ? ' is-won' : ''}` },
        h('div', { class: 'aas-project-head' },
          h('h3', { class: 'aas-project-title' }, h('span', { class: 'aas-project-index', text: `#${item.index}` }), item.label),
          h('div', { class: 'aas-project-meta' },
            badge(`${item.count} 次`, 'brand'),
            item.won ? badge('中选', 'won') : null,
          ),
        ),
        showContent ? h('div', { class: 'aas-project-content', text: contentText }) : null,
        h('div', { class: 'aas-project-foot' },
          h('span', { text: '提交者：' }), ...subChips,
          item.winnerFloors && item.winnerFloors.length
            ? h('span', { class: 'aas-project-foot-won' }, '中选于 ', ...item.winnerFloors.map((f) => floorLink(report, { floor: f, page: Math.floor(f / report.meta.thread.pageSize) + 1 }, `#${f}`)))
            : null,
        ),
      );
    }));

    return h('div', null, toolbar, list, renderPager(state.projectPage, totalPages, (next) => {
      state.projectPage = next;
      refreshActiveTab();
    }));
  }

  function renderResultsTab(report) {
    const events = report.results;
    const hints = report.anomalies.resultHints || [];
    const nodes = [];
    if (!events.length) {
      nodes.push(emptyState(
        '没有识别到明确的结果记录',
        '只识别楼主（或所选范围）正文中明确写出的结果，例如“抽中：xxx”“安价结果：xxx”“最终抽中：xxx”；带 [dice] 与编号候选的结算楼会记录为候选池，但不猜测骰点值。叙述性的“抽到了某人”不会被自动认定为结果。',
      ));
    }
    events.forEach((event, idx) => {
      const resolved = event.status === 'resolved';
      const typeLabel = event.kind === 'dice' ? '骰点 / 抽取候选池' : '结果发布';
      const winnersNode = [];
      if (event.winners && event.winners.length) {
        for (const winner of event.winners) {
          const children = [h('span', { class: 'aas-winner-raw', text: winner.raw })];
          if (winner.matches && winner.matches.length) {
            for (const m of winner.matches) {
              const contributors = [];
              m.submissions.forEach((s, i) => {
                if (i > 0) contributors.push('、');
                contributors.push(`${s.participantName} `, floorLink(report, { floor: s.floor, page: null }, s.floor === 0 ? '#0 主楼' : `#${s.floor ?? '?'}`));
              });
              children.push(h('div', null,
                '→ ',
                h('strong', { text: `#${m.itemIndex} ${m.itemLabel}` }),
                `（${m.count} 次；提交者：`,
                ...contributors,
                '）',
              ));
            }
          } else {
            children.push(h('div', { text: '→ 未在本次统计范围内匹配到对应的安价项目' }));
          }
          winnersNode.push(h('li', null, ...children));
        }
      } else {
        winnersNode.push(h('li', { text: '未在正文中明确写出中选者。NGA 骰点值不会随接口正文返回，脚本不做猜测；请以原帖为准。' }));
      }

      let candidatesNode = null;
      if (event.candidates && event.candidates.length) {
        const details = h('details', { class: 'aas-cand-details', open: event.candidates.length <= 8 },
          h('summary', { text: `候选池（${event.candidates.length} 项）` }),
          h('ol', { class: 'aas-candidate-grid' }, event.candidates.map((c) => h('li', null,
            h('span', { class: 'aas-candidate-num', text: `${c.index}.` }),
            h('span', { text: c.label }),
          ))),
        );
        candidatesNode = details;
      }

      nodes.push(h('article', { class: `aas-event ${resolved ? 'is-resolved' : 'is-unresolved'}` },
        h('div', { class: 'aas-event-head' },
          h('h3', { class: 'aas-event-title', text: `结果 #${idx + 1} · ${typeLabel}` }),
          badge(resolved ? '已识别中选' : '仅候选池', resolved ? 'won' : 'warn'),
          floorLink(report, event, event.floor === 0 ? '#0 主楼' : `#${event.floor ?? '?'}`),
          h('span', { class: 'aas-event-meta', text: `${event.timeText} · ${event.authorName}${event.isHost ? '（楼主）' : ''}` }),
        ),
        h('dl', { class: 'aas-event-row' },
          h('dt', { text: '中选' }), h('dd', null, h('ul', { class: 'aas-winner-list' }, winnersNode)),
          ...(event.linkedFromFloor !== null && event.linkedFromFloor !== undefined ? [
            h('dt', { text: '标记来源' }), h('dd', null, '中选标记见 ', floorLink(report, { floor: event.linkedFromFloor, page: null }, `#${event.linkedFromFloor}`)),
          ] : []),
          ...(candidatesNode ? [h('dt', { text: '候选' }), h('dd', null, candidatesNode)] : []),
        ),
      ));
    });
    const wrap = h('div', { class: 'aas-event-list' }, ...nodes);
    const container = h('div', null, wrap);
    if (hints.length) {
      container.appendChild(h('div', { class: 'aas-hint-box' },
        h('strong', { text: `结果识别提示（${hints.length} 条）` }),
        h('ul', null, hints.map((hint) => h('li', null,
          floorLink(report, hint, hint.floor === 0 ? '#0 主楼' : `#${hint.floor ?? '?'}`),
          ` ${hint.timeText}：${hint.reason}`,
        ))),
      ));
    }
    return container;
  }

  function anomalyGroup(title, badgeKind, items, extraClass = '') {
    if (!items || !items.length) return null;
    return h('section', { class: `aas-anomaly-group ${extraClass}`.trim() },
      h('h3', null, title, badge(String(items.length), badgeKind)),
      h('ul', { class: 'aas-anomaly-items' }, items),
    );
  }

  function renderAnomalies(report) {
    const a = report.anomalies;
    const groups = [];
    if (a.notes && a.notes.length) {
      groups.push(anomalyGroup('说明与提示', 'host', a.notes.map((note) => h('li', { text: note })), 'is-note'));
    }
    if (a.duplicateSubmissions.length) {
      groups.push(anomalyGroup(
        `重复安价（已去重 ${report.stats.duplicatesDropped} 条）`, 'warn',
        a.duplicateSubmissions.map((dup) => h('li', null,
          floorLink(report, dup, dup.floor === 0 ? '#0 主楼' : `#${dup.floor ?? '?'}`),
          ` ${dup.participantName}：「${dup.label}」与 `,
          floorLink(report, { floor: dup.duplicateOfFloor, pid: dup.duplicateOfPid, page: null }, `#${dup.duplicateOfFloor ?? '?'}`),
          ` 属于同一安价项目（${dup.dropped ? '已去重，不重复计数' : '去重已关闭，保留并计数'}）。`,
        )),
      ));
    }
    if (a.invalidSubmissions.length) {
      groups.push(anomalyGroup(
        '无效或占位安价（不计入统计）', 'danger',
        a.invalidSubmissions.map((inv) => h('li', null,
          floorLink(report, inv, inv.floor === 0 ? '#0 主楼' : `#${inv.floor ?? '?'}`),
          ` ${inv.participantName}：${inv.reason}${inv.content ? `（内容：“${inv.content}”）` : ''}`,
        )),
      ));
    }
    if (a.missingFloors.length) {
      groups.push(anomalyGroup(
        `缺失楼层（${a.missingFloors.length} 个）`, 'warn',
        [
          h('li', { text: `缺失楼层号：${a.missingFloorRanges.join('、')}` }),
          h('li', { text: '可能被抽楼、审核或权限隐藏，NGA 接口不会返回这些楼层的正文，无法统计其中的安价。' }),
        ],
      ));
    }
    if (a.duplicateRecords.length) {
      groups.push(anomalyGroup(
        '重复读取记录（已保留首次记录）', 'warn',
        a.duplicateRecords.map((dup) => h('li', { text: `第 ${dup.page} 页 ${dup.floor === null ? '楼层未知' : `第 ${dup.floor} 楼`}：${dup.reason}（首次读取自第 ${dup.duplicateOfPage} 页）。` })),
      ));
    }
    if (a.missingTime.length) {
      groups.push(anomalyGroup(
        '发帖时间缺失', 'warn',
        a.missingTime.map((m) => h('li', null,
          m.floor === null ? null : floorLink(report, m, m.floor === 0 ? '#0 主楼' : `#${m.floor}`),
          ` ${m.participantName}：「${m.preview}」— ${m.reason}。`,
        )),
      ));
    }
    if (a.missingFloor.length) {
      groups.push(anomalyGroup(
        '楼层号缺失', 'warn',
        a.missingFloor.map((m) => h('li', { text: `第 ${m.page} 页 · ${m.participantName}：「${m.preview}」— ${m.reason}。` })),
      ));
    }
    if (a.missingAuthor.length) {
      groups.push(anomalyGroup(
        '发帖人缺失', 'warn',
        a.missingAuthor.map((m) => h('li', null,
          floorLink(report, m, `#${m.floor ?? '?'}`),
          ` 「${m.preview}」— ${m.reason}。`,
        )),
      ));
    }
    if (a.resultHints.length) {
      groups.push(anomalyGroup(
        '结果识别提示', 'warn',
        a.resultHints.map((hint) => h('li', { text: `第 ${hint.floor ?? '?'} 楼（${hint.timeText}）：${hint.reason}` })),
      ));
    }
    if (!groups.length) {
      return emptyState('未发现异常', '没有重复、无效、占位或缺失信息；结果识别也没有未解析的结算提示。');
    }
    return h('div', { class: 'aas-anomaly-list' }, groups);
  }

  function renderDetails(report, panel) {
    if (!report.submissions.length) {
      return emptyState('暂无安价明细', '当前范围内没有符合条件的有效安价提交。可调整筛选范围，或查看“异常”页了解跳过了哪些内容。');
    }
    const q = state.detailSearch.trim().toLowerCase();
    const queryFloor = q.replace(/^#/u, '');
    const hasWon = report.submissions.some((s) => s.won);
    const filtered = report.submissions.filter((s) => {
      if (state.detailWonOnly && !s.won) return false;
      if (!q) return true;
      const haystack = `${s.floor ?? ''} ${s.participantName} ${s.uid ?? ''} ${s.label} ${s.content} ${s.timeText}`.toLowerCase();
      if (haystack.includes(q)) return true;
      return /^\d+$/u.test(queryFloor) && String(s.floor ?? '') === queryFloor;
    });
    const pageSize = 20;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    state.detailPage = clampPage(state.detailPage, totalPages);
    const pageItems = filtered.slice((state.detailPage - 1) * pageSize, state.detailPage * pageSize);

    const searchInput = h('input', {
      type: 'text', placeholder: '搜索参与者、楼层、安价内容…', value: state.detailSearch, 'aria-label': '搜索安价明细',
      onInput: (e) => {
        state.detailSearch = e.target.value;
        state.detailPage = 1;
        state.focusSearch = true;
        refreshActiveTab();
      },
    });
    const wonLabel = h('label', { class: 'aas-check' },
      h('input', {
        type: 'checkbox', checked: state.detailWonOnly, disabled: !hasWon,
        onChange: (e) => {
          state.detailWonOnly = e.target.checked;
          state.detailPage = 1;
          refreshActiveTab();
        },
      }),
      h('span', { text: `只看已中选项目${hasWon ? '' : '（本次未识别到中选）'}` }),
    );
    const toolbar = h('div', { class: 'aas-toolbar' },
      h('div', { class: 'aas-search' }, searchInput),
      wonLabel,
      h('p', { class: 'aas-toolbar-note', text: q || state.detailWonOnly ? `显示 ${filtered.length} / ${report.submissions.length} 条` : `共 ${report.submissions.length} 条，按楼层排序` }),
    );

    const list = h('div', { class: 'aas-detail-list' }, pageItems.map((s) => {
      const badges = [];
      if (s.isHost) badges.push(badge('楼主', 'host'));
      if (s.won) badges.push(badge(`中选 · 项目 #${s.itemIndex}`, 'won'));
      if (s.isDuplicate) badges.push(badge(`重复保留 · 同 #${s.duplicateOfFloor ?? '?'}`, 'warn'));
      if (s.timeMissing) badges.push(badge('时间缺失', 'warn'));
      return h('article', { class: `aas-detail${s.won ? ' is-won' : ''}` },
        h('div', { class: 'aas-detail-head' },
          floorLink(report, s, s.floor === 0 ? '#0 主楼' : `#${s.floor ?? '?'}`),
          h('span', { text: s.timeText }),
          h('span', { class: 'aas-detail-who', text: s.participantName }),
          s.uid !== null && s.participantName !== `UID:${s.uid}` ? h('span', { text: `UID:${s.uid}` }) : null,
          ...badges,
        ),
        h('p', { class: 'aas-detail-content', text: s.content }),
      );
    }));

    const container = h('div', null, toolbar, list, renderPager(state.detailPage, totalPages, (next) => {
      state.detailPage = next;
      refreshActiveTab();
    }));
    return container;
  }

  let currentTabPanel = null;

  function tabsFor(report) {
    return [
      { key: 'overview', label: '总览', count: null },
      { key: 'participants', label: '参与者', count: report.stats.participantCount },
      { key: 'items', label: '安价项目', count: report.stats.itemCount },
      { key: 'results', label: '结果', count: report.stats.resultEventCount },
      { key: 'anomalies', label: '异常', count: countAnomalies(report) },
      { key: 'details', label: '明细', count: report.stats.validSubmissions },
    ];
  }

  function renderActiveTab() {
    const report = state.report;
    if (!report) return;
    if (currentTabPanel) currentTabPanel.remove();
    const panel = h('div', { class: 'aas-tab-panel', id: `aas-panel-${state.activeTab}`, role: 'tabpanel', 'aria-labelledby': `aas-tab-${state.activeTab}` });
    if (state.activeTab === 'overview') panel.appendChild(renderOverview(report));
    else if (state.activeTab === 'participants') panel.appendChild(renderParticipants(report));
    else if (state.activeTab === 'items') panel.appendChild(renderItems(report, panel));
    else if (state.activeTab === 'results') panel.appendChild(renderResultsTab(report));
    else if (state.activeTab === 'anomalies') panel.appendChild(renderAnomalies(report));
    else if (state.activeTab === 'details') panel.appendChild(renderDetails(report, panel));
    state.tabPanelEl.appendChild(panel);
    currentTabPanel = panel;
    for (const tab of root.querySelectorAll('.aas-tab')) {
      const selected = tab.dataset.tab === state.activeTab;
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.setAttribute('tabindex', selected ? '0' : '-1');
    }
    if (state.focusSearch) {
      state.focusSearch = false;
      setTimeout(() => {
        const input = panel.querySelector('.aas-search input');
        if (input) {
          input.focus({ preventScroll: true });
          const len = input.value.length;
          try { input.setSelectionRange(len, len); } catch { /* ignore */ }
        }
      }, 0);
    }
  }

  function refreshActiveTab() {
    if (!state.report) return;
    renderActiveTab();
  }

  function renderResults() {
    const report = state.report;
    resultsEl.textContent = '';
    if (!report) {
      resultsEl.hidden = true;
      emptyEl.hidden = false;
      state.tabPanelEl = null;
      currentTabPanel = null;
      return;
    }
    emptyEl.hidden = true;
    resultsEl.hidden = false;
    resultsEl.appendChild(renderResultHeader(report));

    const tabsRow = h('div', { class: 'aas-tabs-row' });
    const tablist = h('div', { class: 'aas-tabs', role: 'tablist', 'aria-label': '统计结果分类' });
    const tabs = tabsFor(report);
    for (const tab of tabs) {
      tablist.appendChild(h('button', {
        type: 'button', class: 'aas-tab', role: 'tab', id: `aas-tab-${tab.key}`, dataset: { tab: tab.key },
        'aria-selected': state.activeTab === tab.key ? 'true' : 'false',
        'aria-controls': `aas-panel-${tab.key}`,
        onClick: () => {
          state.activeTab = tab.key;
          renderActiveTab();
        },
        onKeydown: (e) => {
          if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
          e.preventDefault();
          const idx = tabs.findIndex((t) => t.key === state.activeTab);
          const next = (idx + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
          state.activeTab = tabs[next].key;
          renderActiveTab();
          const btn = root.querySelector(`#aas-tab-${state.activeTab}`);
          if (btn) btn.focus();
        },
      }, tab.label, tab.count === null ? null : h('span', { class: 'aas-tab-count', text: String(tab.count) })));
    }
    const exportRow = h('div', { class: 'aas-export-row', role: 'group', 'aria-label': '导出报告' },
      h('button', { type: 'button', class: 'aas-export-btn', onClick: onCopyReport, title: '复制完整 Markdown 报告到剪贴板' }, '复制报告'),
      h('button', { type: 'button', class: 'aas-export-btn', onClick: () => { downloadFile(`${reportFileBase(report)}.md`, renderMarkdown(report), 'text/markdown;charset=utf-8'); showToast('已下载 Markdown 报告'); } }, 'Markdown'),
      h('button', { type: 'button', class: 'aas-export-btn', onClick: () => { downloadFile(`${reportFileBase(report)}.csv`, renderCsv(report), 'text/csv;charset=utf-8'); showToast('已下载 CSV 明细'); } }, 'CSV'),
      h('button', { type: 'button', class: 'aas-export-btn', onClick: () => { downloadFile(`${reportFileBase(report)}.json`, renderJson(report), 'application/json;charset=utf-8'); showToast('已下载 JSON 数据'); } }, 'JSON'),
    );
    tabsRow.appendChild(tablist);
    tabsRow.appendChild(exportRow);
    const panelHost = h('div', { class: 'aas-tab-host' });
    resultsEl.appendChild(tabsRow);
    resultsEl.appendChild(panelHost);
    state.tabPanelEl = panelHost;
    renderActiveTab();
  }

  function scrollToResults() {
    requestAnimationFrame(() => {
      try {
        const bodyRect = bodyEl.getBoundingClientRect();
        const resRect = resultsEl.getBoundingClientRect();
        const target = bodyEl.scrollTop + (resRect.top - bodyRect.top) - 8;
        bodyEl.scrollTo({ top: Math.max(0, target), behavior: 'smooth' });
      } catch { /* ignore */ }
    });
  }

  // ---------- 提交流程 ----------
  function handleValidationError(error) {
    if (!(error instanceof AnjiaError)) throw error;
    const field = error.details?.field;
    if (error.code === 'INVALID_THREAD' || field === 'thread') {
      fieldError(threadError, error.message, [threadInput]);
      threadInput.focus();
    } else if (field === 'floorFrom' || field === 'floorTo') {
      fieldError(floorError, error.message, field === 'floorTo' ? [floorToInput] : [floorFromInput, floorToInput]);
      (field === 'floorTo' ? floorToInput : floorFromInput).focus();
    } else if (field === 'timeFrom' || field === 'timeTo') {
      fieldError(timeError, error.message, field === 'timeTo' ? [timeToInput] : [timeFromInput, timeToInput]);
      (field === 'timeTo' ? timeToInput : timeFromInput).focus();
    } else {
      advanced.open = true;
      showMessage(error.message);
      const map = {
        hostUid: hostUidInput, resultAuthors: resultAuthorsSelect, matchMode: matchModeSelect,
        customPattern: customPatternInput, maxPages: maxPagesInput, requestDelayMs: requestDelayInput,
      };
      const target = map[field];
      if (target) {
        target.classList.add('aas-invalid');
        target.setAttribute('aria-invalid', 'true');
        target.scrollIntoView({ block: 'center' });
        target.focus({ preventScroll: true });
      }
    }
  }

  async function handleSubmit(event) {
    if (event) event.preventDefault();
    if (state.running) return;
    clearErrors();
    let query;
    let config;
    try {
      const raw = readForm();
      query = parseQueryInput({
        thread: raw.thread, floorFrom: raw.floorFrom, floorTo: raw.floorTo, timeFrom: raw.timeFrom, timeTo: raw.timeTo,
      });
      config = normalizeRunConfig({
        includeOp: raw.includeOp, hostUid: raw.hostUid, resultAuthors: raw.resultAuthors, dedupe: raw.dedupe,
        matchMode: raw.matchMode, customPattern: raw.customPattern, maxPages: raw.maxPages, requestDelayMs: raw.requestDelayMs,
      });
    } catch (error) {
      if (error instanceof AnjiaError) {
        handleValidationError(error);
        return;
      }
      showMessage(describeError(error));
      return;
    }

    persistForm();
    const runId = ++state.runSeq;
    state.report = null;
    renderResults();
    state.running = true;
    state.abortController = new AbortController();
    updateRunningUi();
    setStatus('正在读取帖子信息…');
    progressEl.hidden = false;
    setProgress(null, '准备中');
    showMessage('');

    const client = createBrowserClient({
      baseUrl: window.location.origin,
      requestDelayMs: config.requestDelayMs,
      timeoutMs: config.timeoutMs,
      retries: config.retries,
      fetchImpl: options.fetchImpl,
    });

    try {
      const report = await analyzeThread({
        client,
        query,
        config,
        signal: state.abortController.signal,
        now: new Date(),
        onProgress: (p) => {
          if (runId !== state.runSeq) return;
          if (p.phase === 'meta') {
            setStatus('正在读取帖子信息…');
            setProgress(null, '读取帖子信息');
          } else if (p.phase === 'fetch') {
            setStatus(p.message);
            const total = Math.max(1, p.total || 1);
            const pct = p.phase === 'fetch' && p.current >= total ? 98 : Math.min(97, (p.current / total) * 90);
            setProgress(p.current === 0 && !p.message.includes('提前停止') ? null : pct, `${Math.min(p.current, total)} / ${total} 页`);
          } else if (p.phase === 'analyze') {
            setStatus(p.message);
            setProgress(99, '汇总中');
          }
        },
      });
      if (runId !== state.runSeq) return;
      state.report = report;
      state.activeTab = 'overview';
      state.projectSearch = '';
      state.projectPage = 1;
      state.detailSearch = '';
      state.detailPage = 1;
      state.detailWonOnly = false;
      state.running = false;
      state.abortController = null;
      updateRunningUi();
      setProgress(100, '完成');
      progressEl.hidden = true;
      renderResults();
      setStatus(`统计完成：有效安价 ${report.stats.validSubmissions} 条，参与者 ${report.stats.participantCount} 人，项目 ${report.stats.itemCount} 个，结果记录 ${report.stats.resultEventCount} 条。`, 'success');
      scrollToResults();
      if (!state.panelOpen) showToast('安价统计完成，点击“安价统计”查看报告');
    } catch (error) {
      if (runId !== state.runSeq) return;
      state.running = false;
      state.abortController = null;
      updateRunningUi();
      progressEl.hidden = true;
      if (error instanceof AnjiaError && error.code === 'ABORTED') {
        setStatus('已取消本次统计。');
        if (!state.report) {
          resultsEl.hidden = true;
          emptyEl.hidden = false;
        }
      } else {
        const text = describeError(error);
        showMessage(text);
        setStatus('统计未完成，请查看上方错误提示后重试。', 'error');
      }
    }
  }

  function onCancel() {
    if (!state.running || !state.abortController) return;
    cancelBtn.disabled = true;
    setStatus('正在取消…');
    state.abortController.abort();
  }

  // ---------- 事件绑定 ----------
  launcher.addEventListener('click', () => {
    if (state.panelOpen) closePanel();
    else openPanel();
  });
  closeBtn.addEventListener('click', closePanel);
  overlay.addEventListener('mousedown', (e) => {
    if (e.target === overlay) closePanel();
  });
  form.addEventListener('submit', handleSubmit);
  cancelBtn.addEventListener('click', onCancel);
  useCurrentBtn.addEventListener('click', () => {
    if (!currentUrl) return;
    threadInput.value = currentUrl;
    threadInput.classList.remove('aas-invalid');
    threadError.hidden = true;
    threadInput.focus();
  });
  matchModeSelect.addEventListener('change', () => {
    syncCustomField();
    clearErrors();
    persistForm();
  });
  resetAdvancedBtn.addEventListener('click', () => {
    hostUidInput.value = FORM_DEFAULTS.hostUid;
    resultAuthorsSelect.value = FORM_DEFAULTS.resultAuthors;
    dedupeCheckbox.checked = FORM_DEFAULTS.dedupe;
    matchModeSelect.value = FORM_DEFAULTS.matchMode;
    customPatternInput.value = FORM_DEFAULTS.customPattern;
    maxPagesInput.value = String(FORM_DEFAULTS.maxPages);
    requestDelayInput.value = String(FORM_DEFAULTS.requestDelayMs);
    includeOpCheckbox.checked = FORM_DEFAULTS.includeOp;
    syncCustomField();
    clearErrors();
    persistForm();
    showToast('高级设置已恢复默认');
  });
  for (const input of [threadInput, floorFromInput, floorToInput, timeFromInput, timeToInput, hostUidInput, customPatternInput, maxPagesInput, requestDelayInput, resultAuthorsSelect, includeOpCheckbox, dedupeCheckbox]) {
    input.addEventListener('change', persistForm);
  }
  resultAuthorsSelect.addEventListener('change', persistForm);

  document.addEventListener('keydown', (e) => {
    if (!state.panelOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closePanel();
      return;
    }
    if (e.key === 'Tab') {
      const focusable = Array.from(panel.querySelectorAll('button, input, select, textarea, a[href], summary, [tabindex]:not([tabindex="-1"])'))
        .filter((el) => !el.disabled && el.offsetParent !== null && !el.closest('[hidden]'));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = shadow.activeElement;
      if (e.shiftKey && (active === first || active === panel || !panel.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });

  // 测试与菜单入口
  const api = {
    open: openPanel,
    close: closePanel,
    getReport: () => state.report,
    submit: () => form.requestSubmit(),
    isRunning: () => state.running,
    root: container,
    shadow,
    elements: {
      launcher, overlay, panel, bodyEl, form, threadInput, floorFromInput, floorToInput, timeFromInput, timeToInput,
      hostUidInput, resultAuthorsSelect, matchModeSelect, customPatternInput, maxPagesInput, requestDelayInput,
      includeOpCheckbox, dedupeCheckbox, advanced, startBtn, cancelBtn, statusEl, messageEl, progressEl, resultsEl, emptyEl,
    },
  };
  container.__aasMounted = api;
  return api;
}
