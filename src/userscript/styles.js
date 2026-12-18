export const STYLES = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.aas-root {
  --paper: #f6efe3;
  --paper-deep: #eee4d3;
  --surface: #fffdf8;
  --surface-2: #fbf7ee;
  --ink: #2b211a;
  --ink-2: #4a3b30;
  --muted: #7c6c5d;
  --faint: #a39383;
  --line: #e4d8c6;
  --line-strong: #d2c2aa;
  --brand: #c1462c;
  --brand-deep: #9c311c;
  --brand-soft: #f8e6df;
  --jade: #2e6c5a;
  --jade-soft: #e2f0ea;
  --amber: #a26516;
  --amber-soft: #f9efd9;
  --danger: #a83227;
  --danger-soft: #fbe7e3;
  --shadow-lg: 0 28px 80px rgba(38, 25, 15, 0.28), 0 4px 18px rgba(38, 25, 15, 0.16);
  --shadow-sm: 0 2px 8px rgba(52, 36, 22, 0.07);
  --radius: 16px;
  font-family: "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 14px;
  line-height: 1.6;
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
  text-align: left;
  font-weight: 400;
}
.aas-root button, .aas-root input, .aas-root select, .aas-root textarea { font: inherit; color: inherit; margin: 0; letter-spacing: 0; text-transform: none; }
.aas-root button { cursor: pointer; }
.aas-root [hidden] { display: none !important; }
.aas-root :focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.aas-root a { color: var(--brand-deep); text-decoration: none; }
.aas-root a:hover { text-decoration: underline; }

/* 启动按钮 */
.aas-launcher {
  position: fixed; right: 22px; bottom: 26px; z-index: 2147483000;
  display: inline-flex; align-items: center; gap: 9px;
  padding: 8px 15px 8px 9px; border-radius: 999px;
  background: #2a1d15; color: #fff8ee;
  border: 1px solid rgba(255, 244, 225, 0.2);
  box-shadow: 0 8px 24px rgba(32, 20, 12, 0.32), 0 1px 0 rgba(255, 255, 255, 0.12) inset;
  font-size: 14px; font-weight: 600; line-height: 1;
  transition: transform .16s ease, box-shadow .16s ease, background .16s ease;
}
.aas-launcher:hover { transform: translateY(-2px); background: #34241a; box-shadow: 0 12px 28px rgba(32, 20, 12, 0.38); }
.aas-launcher:active { transform: translateY(0); }
.aas-launcher-dot { width: 8px; height: 8px; border-radius: 50%; background: #e0a253; box-shadow: 0 0 0 3px rgba(224, 162, 83, .22); display: none; }
.aas-launcher.is-busy .aas-launcher-dot { display: inline-block; animation: aas-pulse 1.2s ease-in-out infinite; }
.aas-seal {
  width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center;
  border-radius: 9px; background: var(--brand); color: #fff7ed;
  font-family: "STZhongsong", "Songti SC", "Noto Serif SC", "SimSun", serif;
  font-size: 18px; font-weight: 700; line-height: 1;
  box-shadow: inset 0 0 0 1.5px rgba(255, 247, 237, 0.45);
  flex: 0 0 auto;
}
.aas-seal-lg { width: 42px; height: 42px; font-size: 24px; border-radius: 12px; }

/* 遮罩与面板 */
.aas-overlay {
  position: fixed; inset: 0; z-index: 2147483100;
  display: flex; align-items: center; justify-content: center;
  padding: 14px; background: rgba(29, 20, 14, 0.52);
  backdrop-filter: blur(3px); -webkit-backdrop-filter: blur(3px);
  animation: aas-fade .18s ease-out;
}
.aas-panel {
  width: min(1120px, calc(100vw - 28px));
  height: min(900px, calc(100vh - 28px));
  display: flex; flex-direction: column; overflow: hidden;
  background: var(--paper); background-image:
    radial-gradient(circle at 12% 0%, rgba(255, 255, 255, .75), transparent 36%),
    radial-gradient(circle at 100% 100%, rgba(209, 182, 141, .22), transparent 42%);
  border: 1px solid rgba(255, 248, 236, 0.72);
  border-radius: 20px; box-shadow: var(--shadow-lg);
  animation: aas-rise .22s cubic-bezier(.2, .8, .2, 1);
  outline: none;
}
.aas-header {
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 17px 24px 15px; background: rgba(255, 252, 246, 0.78);
  border-bottom: 1px solid var(--line); flex: 0 0 auto;
}
.aas-brand { display: flex; align-items: center; gap: 13px; min-width: 0; }
.aas-brand h1 {
  margin: 0; font-family: "STZhongsong", "Songti SC", "Noto Serif SC", "SimSun", serif;
  font-size: 23px; line-height: 1.25; letter-spacing: .04em; font-weight: 700; color: var(--ink);
}
.aas-brand p { margin: 3px 0 0; font-size: 12.5px; color: var(--muted); line-height: 1.4; }
.aas-header-actions { display: flex; align-items: center; gap: 9px; flex: 0 0 auto; }
.aas-version {
  font-size: 11.5px; color: var(--muted); background: var(--surface); border: 1px solid var(--line);
  border-radius: 999px; padding: 3px 9px; white-space: nowrap;
}
.aas-icon-btn {
  width: 34px; height: 34px; border-radius: 10px; border: 1px solid transparent; background: transparent;
  display: inline-flex; align-items: center; justify-content: center; font-size: 24px; line-height: 1; color: var(--muted);
  transition: background .15s ease, color .15s ease;
}
.aas-icon-btn:hover { background: var(--brand-soft); color: var(--brand-deep); }

.aas-body { flex: 1 1 auto; overflow-y: auto; overflow-x: hidden; padding: 22px 24px 26px; scroll-behavior: smooth; }
.aas-body::-webkit-scrollbar { width: 10px; }
.aas-body::-webkit-scrollbar-thumb { background: #d7c8b3; border-radius: 999px; border: 3px solid var(--paper); }
.aas-body::-webkit-scrollbar-track { background: transparent; }
.aas-footer {
  display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
  padding: 10px 24px; border-top: 1px solid var(--line); background: rgba(255, 252, 246, .8);
  font-size: 11.5px; color: var(--muted); flex: 0 0 auto;
}

/* 查询表单 */
.aas-query { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px 18px 16px; box-shadow: var(--shadow-sm); }
.aas-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.aas-field > label, .aas-fieldset > legend { font-size: 12.5px; font-weight: 700; color: var(--ink-2); letter-spacing: .02em; padding: 0; }
.aas-fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.aas-hint-inline { font-weight: 400; color: var(--muted); font-size: 11.5px; margin-left: 4px; }
.aas-input-row { display: flex; gap: 8px; align-items: stretch; }
.aas-root input[type="text"], .aas-root input[type="number"], .aas-root input[type="datetime-local"], .aas-root select {
  width: 100%; min-width: 0; height: 38px; padding: 7px 11px;
  background: #fffefb; border: 1px solid var(--line-strong); border-radius: 10px;
  color: var(--ink); font-size: 13.5px; line-height: 1.4;
  transition: border-color .15s ease, box-shadow .15s ease, background .15s ease;
  box-shadow: 0 1px 2px rgba(54, 37, 22, 0.04) inset;
}
.aas-root input::placeholder { color: var(--faint); opacity: 1; }
.aas-root input:hover, .aas-root select:hover { border-color: #bda98d; }
.aas-root input:focus, .aas-root select:focus { outline: none; border-color: var(--brand); box-shadow: 0 0 0 3px rgba(193, 70, 44, 0.13); background: #fff; }
.aas-root input:disabled, .aas-root select:disabled { background: #f4eee4; color: var(--muted); cursor: not-allowed; }
.aas-root input.aas-invalid { border-color: var(--danger); box-shadow: 0 0 0 3px rgba(168, 50, 39, .12); }
.aas-field-thread input { font-size: 14px; height: 42px; }
.aas-filter-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px 18px; margin-top: 14px; }
.aas-range-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 8px; }
.aas-range-dash { color: var(--faint); font-size: 13px; user-select: none; }
.aas-error { margin: 0; color: var(--danger); font-size: 12px; line-height: 1.45; }
.aas-root input.aas-invalid + .aas-error { display: block; }
.aas-help { margin: 0; color: var(--muted); font-size: 11.5px; line-height: 1.5; }
.aas-btn-icon { display: inline-flex; width: 16px; height: 16px; flex: 0 0 auto; }
.aas-btn-icon svg { width: 16px; height: 16px; display: block; }
.aas-primary-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  min-height: 40px; padding: 8px 20px; border-radius: 11px; border: 1px solid var(--brand-deep);
  background: linear-gradient(180deg, #cf5237, var(--brand)); color: #fffaf3;
  font-weight: 700; font-size: 14px; letter-spacing: .03em;
  box-shadow: 0 4px 12px rgba(156, 49, 28, 0.26), 0 1px 0 rgba(255, 255, 255, 0.22) inset;
  transition: transform .14s ease, box-shadow .14s ease, filter .14s ease;
}
.aas-primary-btn:hover:not(:disabled) { filter: brightness(1.04); transform: translateY(-1px); box-shadow: 0 7px 16px rgba(156, 49, 28, .3); }
.aas-primary-btn:active:not(:disabled) { transform: translateY(0); }
.aas-primary-btn:disabled { opacity: .62; cursor: not-allowed; filter: saturate(.75); }
.aas-primary-btn.is-loading .aas-btn-icon { animation: aas-spin 1.2s linear infinite; }
.aas-ghost-btn {
  display: inline-flex; align-items: center; justify-content: center; white-space: nowrap;
  min-height: 38px; padding: 7px 13px; border-radius: 10px; border: 1px solid var(--line-strong);
  background: #fffdf8; color: var(--ink-2); font-size: 13px; font-weight: 600;
  transition: background .15s ease, border-color .15s ease, color .15s ease;
}
.aas-ghost-btn:hover:not(:disabled) { background: var(--brand-soft); border-color: #dcb3a5; color: var(--brand-deep); }
.aas-ghost-btn:disabled { opacity: .55; cursor: not-allowed; }
.aas-cancel-btn { border-color: #d9b0a7; color: var(--brand-deep); background: #fff9f5; }
.aas-link-btn { border: 0; background: transparent; padding: 2px 4px; color: var(--brand-deep); font-size: 12.5px; text-decoration: underline; text-underline-offset: 3px; }
.aas-link-btn:hover { color: var(--ink); }

.aas-advanced { margin-top: 14px; border-top: 1px dashed var(--line-strong); padding-top: 11px; }
.aas-advanced > summary {
  cursor: pointer; list-style: none; display: flex; align-items: center; gap: 6px;
  font-size: 12.5px; font-weight: 700; color: var(--ink-2); user-select: none; width: fit-content;
}
.aas-advanced > summary::-webkit-details-marker { display: none; }
.aas-advanced > summary::before { content: "+"; display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: 5px; background: var(--paper-deep); color: var(--brand-deep); font-weight: 700; line-height: 1; }
.aas-advanced[open] > summary::before { content: "−"; }
.aas-summary-note { font-weight: 400; color: var(--muted); font-size: 11.5px; margin-left: 4px; }
.aas-advanced-body { margin-top: 13px; padding: 14px; border-radius: 12px; background: var(--surface-2); border: 1px solid var(--line); }
.aas-adv-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px 14px; }
.aas-field-custom { grid-column: 1 / -1; }
.aas-check-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 18px; margin-top: 12px; }
.aas-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-2); cursor: pointer; }
.aas-check input[type="checkbox"] { width: 15px; height: 15px; accent-color: var(--brand); cursor: pointer; }
.aas-check-row .aas-link-btn { margin-left: auto; }

.aas-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 9px 12px; margin-top: 15px; }
.aas-status { margin: 0; font-size: 12.5px; color: var(--muted); flex: 1 1 220px; min-width: 160px; line-height: 1.5; }
.aas-status.is-error { color: var(--danger); font-weight: 600; }
.aas-status.is-success { color: var(--jade); }
.aas-progress { display: flex; align-items: center; gap: 10px; margin-top: 10px; }
.aas-progress-track { flex: 1 1 auto; height: 7px; border-radius: 999px; background: var(--paper-deep); overflow: hidden; }
.aas-progress-bar { height: 100%; width: 0%; border-radius: 999px; background: linear-gradient(90deg, #d98958, var(--brand)); transition: width .25s ease; }
.aas-progress-text { flex: 0 0 auto; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; }

/* 消息与空态 */
.aas-message { margin-top: 14px; padding: 11px 14px; border-radius: 12px; border: 1px solid #e7beb4; background: var(--danger-soft); color: #74251d; font-size: 13px; line-height: 1.55; }
.aas-empty { margin-top: 18px; display: grid; grid-template-columns: 1.05fr 0.95fr; gap: 16px; }
.aas-empty-card { background: rgba(255, 253, 248, .72); border: 1px solid var(--line); border-radius: var(--radius); padding: 18px 18px 16px; }
.aas-empty-card h2 { margin: 0 0 10px; font-family: "STZhongsong", "Songti SC", "Noto Serif SC", "SimSun", serif; font-size: 17px; letter-spacing: .03em; }
.aas-empty-card p { margin: 0 0 8px; color: var(--ink-2); font-size: 13px; }
.aas-steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 9px; counter-reset: aas-step; }
.aas-steps li { counter-increment: aas-step; display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 9px; align-items: start; color: var(--ink-2); font-size: 13px; }
.aas-steps li::before { content: counter(aas-step); width: 22px; height: 22px; border-radius: 50%; background: var(--paper-deep); color: var(--brand-deep); font-weight: 700; font-size: 12px; display: flex; align-items: center; justify-content: center; margin-top: 1px; }
.aas-rule-list { margin: 0; padding-left: 17px; color: var(--ink-2); font-size: 12.5px; }
.aas-rule-list li { margin-bottom: 5px; }
.aas-code { font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace; font-size: 12px; background: var(--paper-deep); padding: 1px 5px; border-radius: 5px; color: #6f3a24; white-space: nowrap; }

/* 结果头部 */
.aas-results { margin-top: 18px; }
.aas-result-head { display: flex; flex-direction: column; gap: 9px; }
.aas-thread-title { margin: 0; font-family: "STZhongsong", "Songti SC", "Noto Serif SC", "SimSun", serif; font-size: 20px; line-height: 1.4; letter-spacing: .02em; overflow-wrap: anywhere; }
.aas-thread-title a { color: var(--ink); }
.aas-thread-title a:hover { color: var(--brand-deep); }
.aas-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.aas-chip { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; padding: 3px 9px; border-radius: 999px; background: rgba(255, 253, 248, .82); border: 1px solid var(--line); color: var(--ink-2); font-size: 11.5px; line-height: 1.45; white-space: nowrap; }
.aas-chip.is-brand { background: var(--brand-soft); border-color: #e8c3b7; color: var(--brand-deep); }
.aas-chip.is-jade { background: var(--jade-soft); border-color: #bcd9cc; color: #1f5345; }
.aas-chip.is-amber { background: var(--amber-soft); border-color: #e7cd9e; color: #7a4c10; }

.aas-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 13px; }
.aas-card { background: var(--surface); border: 1px solid var(--line); border-radius: 13px; padding: 12px 14px 11px; box-shadow: var(--shadow-sm); min-width: 0; }
.aas-card-label { display: block; color: var(--muted); font-size: 11.5px; letter-spacing: .04em; }
.aas-card-num { display: block; margin-top: 2px; font-family: "STZhongsong", "Songti SC", "Noto Serif SC", "SimSun", serif; font-size: 26px; line-height: 1.25; font-weight: 700; color: var(--ink); font-variant-numeric: tabular-nums; }
.aas-card.is-brand .aas-card-num { color: var(--brand-deep); }
.aas-card.is-jade .aas-card-num { color: var(--jade); }
.aas-card-sub { display: block; margin-top: 1px; font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.aas-warn-banner { margin-top: 11px; padding: 9px 12px; border-radius: 11px; background: var(--amber-soft); border: 1px solid #e3c895; color: #6e4410; font-size: 12.5px; line-height: 1.55; }

.aas-tabs-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; margin-top: 16px; border-bottom: 1px solid var(--line-strong); }
.aas-tabs { display: flex; align-items: center; gap: 2px; overflow-x: auto; max-width: 100%; scrollbar-width: none; flex: 1 1 420px; }
.aas-tabs::-webkit-scrollbar { display: none; }
.aas-tab {
  position: relative; display: inline-flex; align-items: center; gap: 5px; flex: 0 0 auto;
  border: 0; background: transparent; padding: 9px 11px 10px; color: var(--muted); font-size: 13px; font-weight: 600; white-space: nowrap;
  border-radius: 9px 9px 0 0; transition: color .15s ease, background .15s ease;
}
.aas-tab:hover { color: var(--ink); background: rgba(255, 253, 248, .55); }
.aas-tab[aria-selected="true"] { color: var(--brand-deep); }
.aas-tab[aria-selected="true"]::after { content: ""; position: absolute; left: 9px; right: 9px; bottom: -1px; height: 3px; border-radius: 3px 3px 0 0; background: var(--brand); }
.aas-tab-count { display: inline-flex; align-items: center; justify-content: center; min-width: 19px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--paper-deep); color: var(--ink-2); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; }
.aas-tab[aria-selected="true"] .aas-tab-count { background: var(--brand-soft); color: var(--brand-deep); }
.aas-export-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-bottom: 7px; }
.aas-export-btn {
  display: inline-flex; align-items: center; gap: 5px; border: 1px solid var(--line-strong); background: var(--surface);
  color: var(--ink-2); border-radius: 8px; padding: 5px 9px; font-size: 12px; font-weight: 600; line-height: 1.4; white-space: nowrap;
  transition: background .15s ease, border-color .15s ease, color .15s ease;
}
.aas-export-btn:hover { background: var(--brand-soft); border-color: #dcb3a5; color: var(--brand-deep); }
.aas-tab-panel { padding-top: 15px; animation: aas-fade .16s ease-out; }

/* 总览 */
.aas-overview-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.aas-panel-card { background: var(--surface); border: 1px solid var(--line); border-radius: 13px; padding: 14px 15px; min-width: 0; box-shadow: var(--shadow-sm); }
.aas-panel-card.is-wide { grid-column: 1 / -1; }
.aas-panel-title { margin: 0 0 9px; font-size: 13.5px; font-weight: 700; color: var(--ink); display: flex; align-items: center; gap: 7px; }
.aas-panel-title::before { content: ""; width: 4px; height: 14px; border-radius: 2px; background: var(--brand); flex: 0 0 auto; }
.aas-kv { display: grid; grid-template-columns: 88px minmax(0, 1fr); gap: 6px 10px; margin: 0; font-size: 12.5px; }
.aas-kv dt { color: var(--muted); }
.aas-kv dd { margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
.aas-findings { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 7px; font-size: 12.5px; color: var(--ink-2); }
.aas-findings li { display: flex; gap: 7px; align-items: flex-start; }
.aas-findings li::before { content: ""; width: 5px; height: 5px; border-radius: 50%; background: var(--brand); margin-top: 7px; flex: 0 0 auto; }
.aas-bar-list { display: flex; flex-direction: column; gap: 8px; }
.aas-bar-row { display: grid; grid-template-columns: minmax(0, 150px) minmax(0, 1fr) auto; align-items: center; gap: 9px; font-size: 12.5px; }
.aas-bar-label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink-2); }
.aas-bar-track { height: 7px; border-radius: 999px; background: var(--paper-deep); overflow: hidden; }
.aas-bar-fill { display: block; height: 100%; min-width: 4px; border-radius: 999px; background: linear-gradient(90deg, #e0a36e, var(--brand)); }
.aas-bar-row.is-item .aas-bar-fill { background: linear-gradient(90deg, #8fc1b1, var(--jade)); }
.aas-bar-val { font-variant-numeric: tabular-nums; color: var(--muted); font-size: 12px; white-space: nowrap; }

/* 表格 */
.aas-table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 12px; background: var(--surface); box-shadow: var(--shadow-sm); }
.aas-root table { width: 100%; border-collapse: collapse; font-size: 12.5px; min-width: 720px; }
.aas-root th { text-align: left; font-size: 11.5px; font-weight: 700; color: var(--muted); letter-spacing: .03em; background: var(--surface-2); padding: 9px 12px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.aas-root td { padding: 10px 12px; border-bottom: 1px solid var(--line); vertical-align: top; color: var(--ink-2); }
.aas-root tr:last-child td { border-bottom: 0; }
.aas-root tbody tr:hover td { background: rgba(250, 244, 234, .55); }
.aas-root th.is-num, .aas-root td.is-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.aas-rank { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; border-radius: 7px; background: var(--paper-deep); color: var(--ink-2); font-weight: 700; font-size: 12px; }
.aas-rank.is-top { background: var(--brand-soft); color: var(--brand-deep); }
.aas-person { display: flex; flex-direction: column; gap: 2px; min-width: 120px; }
.aas-person-name { font-weight: 700; color: var(--ink); overflow-wrap: anywhere; }
.aas-person-sub { color: var(--muted); font-size: 11.5px; }
.aas-badge { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 700; line-height: 1.5; white-space: nowrap; vertical-align: middle; margin-left: 4px; }
.aas-badge.is-host { background: var(--paper-deep); color: #704b22; }
.aas-badge.is-won { background: var(--jade-soft); color: #1f5345; }
.aas-badge.is-warn { background: var(--amber-soft); color: #7a4c10; }
.aas-badge.is-danger { background: var(--danger-soft); color: #7c271f; }
.aas-badge.is-brand { background: var(--brand-soft); color: var(--brand-deep); }
.aas-share { display: flex; align-items: center; gap: 7px; white-space: nowrap; }
.aas-share-track { width: 62px; height: 6px; border-radius: 999px; background: var(--paper-deep); overflow: hidden; flex: 0 0 auto; }
.aas-share-fill { display: block; height: 100%; border-radius: 999px; background: var(--brand); }
.aas-chiplist { display: flex; flex-wrap: wrap; gap: 5px; }
.aas-mini-chip { display: inline-flex; align-items: baseline; gap: 4px; max-width: 100%; padding: 2px 7px; border-radius: 7px; background: var(--surface-2); border: 1px solid var(--line); color: var(--ink-2); font-size: 12px; line-height: 1.5; }
.aas-mini-chip em { font-style: normal; color: var(--brand-deep); font-weight: 600; font-size: 11px; white-space: nowrap; }
.aas-mini-chip.is-won { background: var(--jade-soft); border-color: #bcd9cc; }
.aas-mini-chip span { overflow-wrap: anywhere; }

/* 工具栏/项目/结果 */
.aas-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; margin-bottom: 11px; }
.aas-toolbar .aas-search { flex: 1 1 230px; max-width: 360px; position: relative; }
.aas-search input { padding-left: 31px !important; height: 36px !important; }
.aas-search::before { content: ""; position: absolute; left: 11px; top: 50%; width: 12px; height: 12px; margin-top: -8px; border: 1.6px solid var(--faint); border-radius: 50%; pointer-events: none; }
.aas-search::after { content: ""; position: absolute; left: 21px; top: 50%; width: 6px; height: 1.6px; margin-top: 2px; background: var(--faint); transform: rotate(45deg); border-radius: 2px; pointer-events: none; }
.aas-toolbar-note { margin: 0; color: var(--muted); font-size: 12px; }
.aas-project-list, .aas-detail-list, .aas-event-list, .aas-anomaly-list { display: flex; flex-direction: column; gap: 9px; }
.aas-project { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; box-shadow: var(--shadow-sm); }
.aas-project.is-won { border-color: #b7d5c7; background: linear-gradient(180deg, #fbfefb, var(--surface)); }
.aas-project-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.aas-project-title { margin: 0; font-size: 13.5px; font-weight: 700; color: var(--ink); overflow-wrap: anywhere; line-height: 1.55; }
.aas-project-index { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; height: 21px; margin-right: 6px; padding: 0 5px; border-radius: 6px; background: var(--paper-deep); color: var(--ink-2); font-size: 11px; font-weight: 700; font-variant-numeric: tabular-nums; vertical-align: 1px; }
.aas-project-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; flex: 0 0 auto; }
.aas-project-content { margin: 7px 0 0; padding: 8px 10px; border-radius: 8px; background: var(--surface-2); color: var(--ink-2); font-size: 12.5px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 160px; overflow-y: auto; line-height: 1.6; }
.aas-project-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-top: 8px; font-size: 12px; color: var(--muted); }
.aas-floor-link { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: 6px; background: var(--paper-deep); color: var(--brand-deep) !important; font-size: 11.5px; font-weight: 600; white-space: nowrap; text-decoration: none !important; }
.aas-floor-link:hover { background: var(--brand-soft); }

.aas-event { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 13px 14px; box-shadow: var(--shadow-sm); }
.aas-event.is-resolved { border-left: 3px solid var(--jade); }
.aas-event.is-unresolved { border-left: 3px solid #cf9b4f; }
.aas-event-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin-bottom: 8px; }
.aas-event-title { margin: 0; font-size: 13.5px; font-weight: 700; color: var(--ink); }
.aas-event-meta { color: var(--muted); font-size: 12px; }
.aas-event-row { display: grid; grid-template-columns: 58px minmax(0, 1fr); gap: 6px 8px; margin: 5px 0 0; font-size: 12.5px; }
.aas-event-row dt { color: var(--muted); }
.aas-event-row dd { margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
.aas-winner-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 5px; }
.aas-winner-raw { font-weight: 700; color: var(--ink); }
.aas-candidate-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 4px 12px; margin: 3px 0 0; padding: 0; list-style: none; }
.aas-candidate-grid li { display: flex; gap: 6px; font-size: 12px; color: var(--ink-2); line-height: 1.55; overflow-wrap: anywhere; }
.aas-candidate-num { flex: 0 0 auto; color: var(--muted); font-variant-numeric: tabular-nums; min-width: 15px; }
.aas-hint-box { margin-top: 10px; padding: 10px 12px; border-radius: 11px; background: var(--amber-soft); border: 1px solid #e3c895; color: #6e4410; font-size: 12.5px; }
.aas-hint-box strong { display: block; margin-bottom: 5px; }
.aas-hint-box ul { margin: 0; padding-left: 17px; }
.aas-hint-box li { margin: 3px 0; }

/* 异常 */
.aas-anomaly-group { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 12px 14px; }
.aas-anomaly-group h3 { margin: 0 0 7px; font-size: 13px; display: flex; align-items: center; gap: 7px; color: var(--ink); }
.aas-anomaly-items { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 5px; }
.aas-anomaly-items li { position: relative; padding-left: 13px; font-size: 12.5px; color: var(--ink-2); line-height: 1.6; overflow-wrap: anywhere; }
.aas-anomaly-items li::before { content: ""; position: absolute; left: 2px; top: 8px; width: 4px; height: 4px; border-radius: 50%; background: #cc9b55; }
.aas-anomaly-group.is-note { background: var(--surface-2); }
.aas-anomaly-group.is-note .aas-anomaly-items li::before { background: var(--faint); }
.aas-empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 28px 18px; background: rgba(255, 253, 248, .56); border: 1px dashed var(--line-strong); border-radius: 13px; color: var(--muted); gap: 5px; }
.aas-empty-state strong { color: var(--ink-2); font-size: 13.5px; }
.aas-empty-state span { font-size: 12.5px; max-width: 520px; line-height: 1.65; }

/* 明细 */
.aas-detail { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 11px 13px; box-shadow: var(--shadow-sm); }
.aas-detail.is-won { border-color: #b7d5c7; }
.aas-detail-head { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 8px; font-size: 12px; color: var(--muted); }
.aas-detail-who { font-weight: 700; color: var(--ink); font-size: 12.5px; }
.aas-detail-content { margin: 6px 0 0; color: var(--ink-2); font-size: 13px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; }
.aas-pager { display: flex; align-items: center; justify-content: center; gap: 10px; margin-top: 12px; font-size: 12.5px; color: var(--muted); }
.aas-pager button { border: 1px solid var(--line-strong); background: var(--surface); border-radius: 8px; padding: 4px 10px; font-size: 12px; color: var(--ink-2); }
.aas-pager button:hover:not(:disabled) { background: var(--brand-soft); border-color: #dcb3a5; color: var(--brand-deep); }
.aas-pager button:disabled { opacity: .42; cursor: not-allowed; }

/* 通知 */
.aas-toast {
  position: fixed; left: 50%; bottom: 34px; transform: translate(-50%, 12px); z-index: 2147483200;
  max-width: min(92vw, 460px); padding: 9px 16px; border-radius: 999px;
  background: #2b1e16; color: #fff8ee; font-size: 13px; box-shadow: 0 10px 28px rgba(30, 20, 12, .3);
  opacity: 0; pointer-events: none; transition: opacity .2s ease, transform .2s ease; text-align: center;
}
.aas-toast.is-show { opacity: 1; transform: translate(-50%, 0); }
.aas-toast.is-error { background: #7c271f; }

@keyframes aas-fade { from { opacity: 0; } to { opacity: 1; } }
@keyframes aas-rise { from { opacity: 0; transform: translateY(10px) scale(.992); } to { opacity: 1; transform: translateY(0) scale(1); } }
@keyframes aas-spin { to { transform: rotate(360deg); } }
@keyframes aas-pulse { 0%, 100% { opacity: .45; } 50% { opacity: 1; } }

@media (max-width: 980px) {
  .aas-adv-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .aas-empty { grid-template-columns: 1fr; }
}
@media (max-width: 820px) {
  .aas-filter-grid { grid-template-columns: 1fr; }
  .aas-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .aas-overview-grid { grid-template-columns: 1fr; }
  .aas-bar-row { grid-template-columns: minmax(0, 120px) minmax(0, 1fr) auto; }
}
@media (max-width: 680px) {
  .aas-overlay { padding: 0; align-items: stretch; }
  .aas-panel { width: 100vw; height: 100dvh; max-width: 100vw; max-height: 100dvh; border-radius: 0; border: 0; }
  .aas-header { padding: 12px 14px 11px; gap: 8px; }
  .aas-seal-lg { width: 34px; height: 34px; font-size: 20px; border-radius: 10px; }
  .aas-brand { gap: 9px; }
  .aas-brand h1 { font-size: 19px; }
  .aas-brand p { display: none; }
  .aas-version { display: none; }
  .aas-body { padding: 14px 12px 22px; }
  .aas-footer { padding: 8px 14px; font-size: 11px; gap: 2px 10px; }
  .aas-query { padding: 14px 12px 13px; border-radius: 13px; }
  .aas-filter-grid { margin-top: 12px; gap: 11px; }
  .aas-adv-grid { grid-template-columns: 1fr; }
  .aas-actions { gap: 8px; }
  .aas-primary-btn { flex: 1 1 150px; padding-left: 14px; padding-right: 14px; }
  .aas-status { flex-basis: 100%; order: 3; font-size: 12px; }
  .aas-results { margin-top: 14px; }
  .aas-thread-title { font-size: 17px; }
  .aas-cards { gap: 8px; }
  .aas-card { padding: 10px 11px; }
  .aas-card-num { font-size: 23px; }
  .aas-tabs { flex-basis: 100%; margin: 0 -4px; padding: 0 4px; flex-wrap: wrap; overflow-x: visible; }
  .aas-tab { padding: 7px 7px 8px; font-size: 12px; }
  .aas-tabs-row { gap: 2px; }
  .aas-export-row { width: 100%; padding: 2px 0 8px; }
  .aas-project-head { flex-direction: column; gap: 6px; }
  .aas-project-meta { align-self: flex-start; }
  .aas-event-row { grid-template-columns: 44px minmax(0, 1fr); }
  .aas-candidate-grid { grid-template-columns: 1fr; }
  .aas-kv { grid-template-columns: 78px minmax(0, 1fr); }
  .aas-launcher { right: 12px; bottom: 16px; padding: 7px 12px 7px 8px; }
  .aas-empty { gap: 10px; }
  .aas-empty-card { padding: 14px; }
  .aas-empty-card h2 { font-size: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  .aas-root *, .aas-root *::before, .aas-root *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important; transition-duration: .01ms !important; scroll-behavior: auto !important; }
}
`;
