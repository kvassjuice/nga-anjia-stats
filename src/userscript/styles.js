export const STYLES = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
.aas-root {
  --bg: #f7f5f1;
  --surface: #ffffff;
  --surface-2: #faf9f6;
  --ink: #24211e;
  --ink-2: #4c4742;
  --muted: #7f786f;
  --faint: #a9a196;
  --line: #e6e1d9;
  --line-strong: #d4cdc2;
  --accent: #b4472f;
  --accent-deep: #92331f;
  --accent-soft: #f9ece6;
  --green: #2c6a55;
  --green-soft: #e9f3ee;
  --amber: #855611;
  --amber-soft: #fbf2e2;
  --danger: #a33127;
  --danger-soft: #fbebe8;
  font-family: "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", system-ui, -apple-system, "Segoe UI", sans-serif;
  font-size: 14px;
  line-height: 1.6;
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
  text-align: left;
  font-weight: 400;
}
.aas-root button, .aas-root input, .aas-root select, .aas-root textarea { margin: 0; letter-spacing: 0; text-transform: none; }
.aas-root input, .aas-root select, .aas-root textarea { font: inherit; color: inherit; }
.aas-root button { font-family: inherit; cursor: pointer; }
.aas-root [hidden] { display: none !important; }
.aas-root :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.aas-root a { color: var(--accent-deep); text-decoration: none; }
.aas-root a:hover { text-decoration: underline; }

/* 启动按钮 */
.aas-launcher {
  position: fixed; right: 18px; bottom: 20px; z-index: 2147483000;
  display: inline-flex; align-items: center; gap: 7px;
  padding: 9px 14px; border-radius: 9px;
  background: var(--accent); color: #fff; border: 1px solid rgba(255, 255, 255, .28);
  box-shadow: 0 3px 12px rgba(24, 17, 12, .28);
  font-size: 13.5px; font-weight: 600; line-height: 1;
  transition: background .15s ease, transform .15s ease;
}
.aas-launcher:hover { background: var(--accent-deep); }
.aas-launcher:active { transform: translateY(1px); }
.aas-launcher-dot { width: 7px; height: 7px; border-radius: 50%; background: #ffe4cf; display: none; }
.aas-launcher.is-busy .aas-launcher-dot { display: inline-block; animation: aas-pulse 1.2s ease-in-out infinite; }

/* 非模态浮动窗口：容器不拦截网页点击，仅窗口本身接收交互 */
.aas-overlay {
  position: fixed; inset: 0; z-index: 2147483100;
  display: block; padding: 0; background: transparent; pointer-events: none;
}
.aas-panel {
  position: absolute; left: 16px; top: 16px;
  width: min(760px, calc(100vw - 32px));
  height: min(760px, calc(100dvh - 32px));
  display: flex; flex-direction: column; overflow: hidden;
  background: #fbfaf8; border: 1px solid rgba(0, 0, 0, .12);
  border-radius: 14px; box-shadow: 0 12px 36px rgba(25, 22, 18, .24);
  outline: none; pointer-events: auto;
}
.aas-panel.is-minimized { height: 48px !important; min-height: 48px; }
.aas-panel.is-minimized .aas-body, .aas-panel.is-minimized .aas-resize-handle { display: none; }
.aas-header {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 9px 12px 9px 16px; background: var(--surface); border-bottom: 1px solid var(--line); flex: 0 0 auto;
  cursor: grab; user-select: none; touch-action: none;
}
.aas-header:active { cursor: grabbing; }
.aas-header-actions { display: flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.aas-header-btn {
  height: 28px; padding: 0 9px; border-radius: 6px; border: 1px solid var(--line-strong);
  background: #fff; color: var(--ink-2); font-size: 12px; font-weight: 500; white-space: nowrap;
}
.aas-header-btn:hover { background: var(--surface-2); color: var(--ink); }
.aas-resize-handle {
  position: absolute; right: 0; bottom: 0; width: 18px; height: 18px;
  cursor: nwse-resize; touch-action: none;
  background: linear-gradient(135deg, transparent 48%, var(--line-strong) 48%, var(--line-strong) 58%, transparent 58%, transparent 72%, var(--line-strong) 72%, var(--line-strong) 82%, transparent 82%);
  border-bottom-right-radius: 13px; opacity: .8;
}
.aas-resize-handle:hover { opacity: 1; }

.aas-header-title { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.aas-header-title h1 { margin: 0; font-size: 16px; line-height: 1.3; font-weight: 700; letter-spacing: .01em; color: var(--ink); }
.aas-version { font-size: 11.5px; color: var(--faint); white-space: nowrap; }
.aas-icon-btn {
  width: 30px; height: 30px; border-radius: 7px; border: 0; background: transparent;
  display: inline-flex; align-items: center; justify-content: center; font-size: 21px; line-height: 1; color: var(--muted);
}
.aas-icon-btn:hover { background: var(--surface-2); color: var(--ink); }
.aas-body { flex: 1 1 auto; overflow-y: auto; overflow-x: hidden; padding: 14px 16px 18px; }
.aas-body::-webkit-scrollbar { width: 8px; }
.aas-body::-webkit-scrollbar-thumb { background: #d8d2c8; border-radius: 999px; }

/* 查询表单 */
.aas-query { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 13px 14px 12px; }
.aas-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.aas-field > label, .aas-fieldset > legend { font-size: 12.5px; font-weight: 600; color: var(--ink-2); padding: 0; }
.aas-fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.aas-hint-inline { font-weight: 400; color: var(--muted); font-size: 11.5px; margin-left: 4px; }
.aas-input-row { display: flex; gap: 6px; align-items: stretch; }
.aas-root input[type="text"], .aas-root input[type="number"], .aas-root input[type="datetime-local"], .aas-root select {
  width: 100%; min-width: 0; height: 36px; padding: 6px 10px;
  background: #fff; border: 1px solid var(--line-strong); border-radius: 7px;
  color: var(--ink); font-size: 13px; line-height: 1.4;
}
.aas-root input::placeholder { color: var(--faint); opacity: 1; }
.aas-root input:hover, .aas-root select:hover { border-color: #b9b0a3; }
.aas-root input:focus, .aas-root select:focus { outline: none; border-color: var(--accent); box-shadow: 0 0 0 2px rgba(180, 71, 47, .13); }
.aas-root input:disabled, .aas-root select:disabled { background: #f4f2ee; color: var(--muted); cursor: not-allowed; }
.aas-root input.aas-invalid { border-color: var(--danger); box-shadow: 0 0 0 2px rgba(163, 49, 39, .12); }
.aas-filter-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; margin-top: 10px; }
.aas-range-row { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 6px; }
.aas-range-dash { color: var(--faint); font-size: 12px; user-select: none; }
.aas-recent-row { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; font-size: 12px; color: var(--muted); margin-top: 1px; }
.aas-recent-row input[type="text"] { width: 54px; flex: 0 0 auto; height: 28px; padding: 2px 6px; text-align: center; font-size: 12.5px; }
.aas-recent-row select { width: auto; flex: 0 0 auto; height: 28px; padding: 1px 4px; font-size: 12.5px; }
.aas-error { margin: 0; color: var(--danger); font-size: 12px; line-height: 1.45; }
.aas-help { margin: 0; color: var(--muted); font-size: 11.5px; line-height: 1.5; }
.aas-btn-icon { display: inline-flex; width: 15px; height: 15px; flex: 0 0 auto; }
.aas-btn-icon svg { width: 15px; height: 15px; display: block; }
.aas-primary-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 36px; padding: 7px 16px; border-radius: 8px; border: 0;
  background: var(--accent); color: #fff; font-weight: 600; font-size: 13.5px; white-space: nowrap;
}
.aas-primary-btn:hover:not(:disabled) { background: var(--accent-deep); }
.aas-primary-btn:disabled { opacity: .55; cursor: not-allowed; }
.aas-primary-btn.is-loading .aas-btn-icon { animation: aas-spin 1.2s linear infinite; }
.aas-ghost-btn {
  display: inline-flex; align-items: center; justify-content: center; white-space: nowrap;
  min-height: 36px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--line-strong);
  background: #fff; color: var(--ink-2); font-size: 13px; font-weight: 500;
}
.aas-ghost-btn:hover:not(:disabled) { background: var(--surface-2); border-color: #b9b0a3; }
.aas-ghost-btn:disabled { opacity: .55; cursor: not-allowed; }
.aas-cancel-btn { color: var(--accent-deep); border-color: #dcb9ae; }
.aas-link-btn { border: 0; background: transparent; padding: 2px 2px; color: var(--accent-deep); font-size: 12px; text-decoration: underline; text-underline-offset: 2px; }
.aas-link-btn:hover { color: var(--ink); }

.aas-advanced { margin-top: 11px; border-top: 1px solid var(--line); padding-top: 9px; }
.aas-advanced > summary {
  cursor: pointer; list-style: none; display: flex; align-items: center; gap: 5px;
  font-size: 12.5px; font-weight: 600; color: var(--ink-2); user-select: none; width: fit-content;
}
.aas-advanced > summary::-webkit-details-marker { display: none; }
.aas-advanced > summary::before { content: "+"; display: inline-block; width: 12px; color: var(--muted); font-weight: 600; }
.aas-advanced[open] > summary::before { content: "−"; }
.aas-summary-note { font-weight: 400; color: var(--faint); font-size: 11.5px; margin-left: 2px; }
.aas-advanced-body { margin-top: 10px; padding: 11px 12px; border-radius: 8px; background: var(--surface-2); border: 1px solid var(--line); }
.aas-adv-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 12px; }
.aas-field-custom { grid-column: 1 / -1; }
.aas-check-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; margin-top: 10px; }
.aas-check { display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px; color: var(--ink-2); cursor: pointer; }
.aas-check input[type="checkbox"] { width: 14px; height: 14px; accent-color: var(--accent); cursor: pointer; }
.aas-check-row .aas-link-btn { margin-left: auto; }

.aas-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 10px; margin-top: 12px; }
.aas-status { margin: 0; font-size: 12px; color: var(--muted); flex: 1 1 200px; min-width: 140px; line-height: 1.5; }
.aas-status.is-error { color: var(--danger); font-weight: 600; }
.aas-status.is-success { color: var(--green); }
.aas-progress { display: flex; align-items: center; gap: 8px; margin-top: 8px; }
.aas-progress-track { flex: 1 1 auto; height: 4px; border-radius: 999px; background: #eae6df; overflow: hidden; }
.aas-progress-bar { height: 100%; width: 0%; border-radius: 999px; background: var(--accent); transition: width .2s ease; }
.aas-progress-text { flex: 0 0 auto; font-size: 11.5px; color: var(--muted); font-variant-numeric: tabular-nums; }

/* 消息与空态 */
.aas-message { margin-top: 10px; padding: 9px 11px; border-radius: 8px; border: 1px solid #ecc5bc; background: var(--danger-soft); color: #74251d; font-size: 12.5px; line-height: 1.55; }
.aas-empty { padding: 12px 2px 2px; max-width: 760px; }
.aas-empty-lead { margin: 0 0 4px; color: var(--ink-2); font-size: 13px; font-weight: 500; }
.aas-empty-sub { margin: 0; color: var(--muted); font-size: 12px; line-height: 1.7; }
.aas-code { font-family: ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace; font-size: 11.5px; background: #efebe5; padding: 1px 4px; border-radius: 4px; color: #7a3a25; white-space: nowrap; }

/* 结果头部 */
.aas-results { margin-top: 14px; }
.aas-result-head { display: flex; flex-direction: column; gap: 7px; }
.aas-thread-title { margin: 0; font-size: 15.5px; line-height: 1.45; font-weight: 650; overflow-wrap: anywhere; }
.aas-thread-title a { color: var(--ink); }
.aas-thread-title a:hover { color: var(--accent-deep); }
.aas-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 0; font-size: 12px; color: var(--muted); }
.aas-chip { display: inline-flex; align-items: center; max-width: 100%; color: var(--muted); white-space: nowrap; }
.aas-chip + .aas-chip::before { content: "·"; margin: 0 6px; color: var(--faint); }
.aas-chip.is-brand { color: var(--accent-deep); font-weight: 600; }
.aas-chip.is-jade { color: var(--green); font-weight: 600; }
.aas-chip.is-amber { color: var(--amber); font-weight: 600; }
.aas-chip.is-note { color: var(--amber); white-space: normal; }

.aas-cards { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); margin-top: 3px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
.aas-card { padding: 8px 12px 7px; min-width: 0; background: transparent; }
.aas-card + .aas-card { border-left: 1px solid var(--line); }
.aas-card-label { display: block; color: var(--muted); font-size: 11.5px; }
.aas-card-num { display: block; margin-top: 1px; font-size: 21px; line-height: 1.3; font-weight: 700; color: var(--ink); font-variant-numeric: tabular-nums; }
.aas-card.is-brand .aas-card-num { color: var(--accent-deep); }
.aas-card-sub { display: block; margin-top: 1px; font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.aas-warn-banner { margin-top: 4px; padding: 7px 10px; border-radius: 8px; background: var(--amber-soft); border: 1px solid #ead4ae; color: #6d4a12; font-size: 12px; line-height: 1.55; }

/* 标签页与导出 */
.aas-tabs-row { display: flex; align-items: center; justify-content: space-between; gap: 6px 12px; flex-wrap: wrap; margin-top: 12px; border-bottom: 1px solid var(--line); }
.aas-tabs { display: flex; align-items: center; gap: 1px; overflow-x: auto; max-width: 100%; scrollbar-width: none; flex: 1 1 380px; }
.aas-tabs::-webkit-scrollbar { display: none; }
.aas-tab {
  display: inline-flex; align-items: center; gap: 3px; flex: 0 0 auto; margin-bottom: -1px;
  border: 0; border-bottom: 2px solid transparent; background: transparent; padding: 8px 9px 7px;
  color: var(--muted); font-size: 13px; font-weight: 500; white-space: nowrap;
}
.aas-tab:hover { color: var(--ink); }
.aas-tab[aria-selected="true"] { color: var(--ink); font-weight: 600; border-bottom-color: var(--accent); }
.aas-tab-count { display: inline; padding: 0; background: none; color: var(--faint); font-size: 11.5px; font-weight: 500; font-variant-numeric: tabular-nums; }
.aas-tab[aria-selected="true"] .aas-tab-count { color: var(--accent-deep); }
.aas-export-row { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; padding-bottom: 5px; }
.aas-export-btn {
  display: inline-flex; align-items: center; border: 0; background: transparent;
  color: var(--ink-2); border-radius: 6px; padding: 4px 7px; font-size: 12px; font-weight: 500; line-height: 1.4; white-space: nowrap;
}
.aas-export-btn:hover { background: #efebe5; color: var(--ink); }
.aas-export-btn.is-primary { background: var(--accent); color: #fff; font-weight: 600; padding: 5px 11px; margin-right: 3px; }
.aas-export-btn.is-primary:hover { background: var(--accent-deep); color: #fff; }
.aas-tab-panel { padding-top: 12px; }

/* 编号列表（主视图） */
.aas-list-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; margin-bottom: 8px; }
.aas-list-desc { margin: 0; font-size: 12.5px; color: var(--muted); }
.aas-list-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.aas-list-actions .aas-primary-btn, .aas-list-actions .aas-ghost-btn { min-height: 32px; height: 32px; padding: 4px 12px; font-size: 12.5px; }
.aas-list-notes { margin: 0 0 8px; padding-left: 17px; color: var(--amber); font-size: 12px; line-height: 1.6; }
.aas-slot-list {
  margin: 0; padding: 11px 14px; background: var(--surface); border: 1px solid var(--line); border-radius: 10px;
  font-family: "Noto Sans SC", "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", system-ui, sans-serif;
  font-size: 14px; line-height: 1.85; color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere;
  max-height: min(52vh, 470px); overflow: auto; user-select: text;
}

/* 总览 */
.aas-overview-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; align-items: start; }
.aas-panel-card { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 11px 13px; min-width: 0; }
.aas-panel-title { margin: 0 0 8px; font-size: 13px; font-weight: 650; color: var(--ink); }
.aas-kv { display: grid; grid-template-columns: 78px minmax(0, 1fr); gap: 5px 8px; margin: 0; font-size: 12.5px; }
.aas-kv dt { color: var(--muted); }
.aas-kv dd { margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
.aas-findings { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 5px; font-size: 12.5px; color: var(--ink-2); }
.aas-findings li { display: flex; gap: 7px; align-items: flex-start; }
.aas-findings li::before { content: ""; width: 4px; height: 4px; border-radius: 50%; background: var(--faint); margin-top: 7px; flex: 0 0 auto; }

/* 表格 */
.aas-table-wrap { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--surface); }
.aas-root table { width: 100%; border-collapse: collapse; font-size: 12.5px; min-width: 680px; }
.aas-root th { text-align: left; font-size: 11.5px; font-weight: 600; color: var(--muted); background: var(--surface-2); padding: 8px 10px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.aas-root td { padding: 8px 10px; border-bottom: 1px solid var(--line); vertical-align: top; color: var(--ink-2); }
.aas-root tr:last-child td { border-bottom: 0; }
.aas-root tbody tr:hover td { background: var(--surface-2); }
.aas-root th.is-num, .aas-root td.is-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.aas-rank { display: inline-block; color: var(--muted); font-weight: 600; font-size: 12px; }
.aas-rank.is-top { color: var(--accent-deep); }
.aas-person { display: flex; flex-direction: column; gap: 1px; min-width: 110px; }
.aas-person-name { font-weight: 600; color: var(--ink); overflow-wrap: anywhere; }
.aas-person-sub { color: var(--muted); font-size: 11.5px; }
.aas-badge { display: inline-flex; align-items: center; padding: 0 5px; border-radius: 4px; font-size: 10.5px; font-weight: 600; line-height: 1.65; white-space: nowrap; vertical-align: middle; margin-left: 4px; }
.aas-badge.is-host { background: #efebe5; color: #62462f; }
.aas-badge.is-won { background: var(--green-soft); color: #1f5345; }
.aas-badge.is-warn { background: var(--amber-soft); color: #7a4c10; }
.aas-badge.is-danger { background: var(--danger-soft); color: #7c271f; }
.aas-badge.is-brand { background: var(--accent-soft); color: var(--accent-deep); }
.aas-share { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.aas-share-track { width: 54px; height: 4px; border-radius: 999px; background: #ebe7e0; overflow: hidden; flex: 0 0 auto; }
.aas-share-fill { display: block; height: 100%; border-radius: 999px; background: var(--accent); }
.aas-chiplist { display: flex; flex-wrap: wrap; gap: 4px; }
.aas-mini-chip { display: inline-flex; align-items: baseline; gap: 4px; max-width: 100%; padding: 1px 6px; border-radius: 6px; background: var(--surface-2); border: 1px solid var(--line); color: var(--ink-2); font-size: 12px; line-height: 1.55; }
.aas-mini-chip em { font-style: normal; color: var(--accent-deep); font-weight: 600; font-size: 11px; white-space: nowrap; }
.aas-mini-chip.is-won { background: var(--green-soft); border-color: #bcd9cc; }
.aas-mini-chip span { overflow-wrap: anywhere; }

/* 工具栏 / 项目 / 结果 */
.aas-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin-bottom: 9px; }
.aas-toolbar .aas-search { flex: 1 1 220px; max-width: 340px; position: relative; }
.aas-search input { padding-left: 29px !important; height: 34px !important; }
.aas-search::before { content: ""; position: absolute; left: 10px; top: 50%; width: 11px; height: 11px; margin-top: -8px; border: 1.5px solid var(--faint); border-radius: 50%; pointer-events: none; }
.aas-search::after { content: ""; position: absolute; left: 19px; top: 50%; width: 5px; height: 1.5px; margin-top: 1px; background: var(--faint); transform: rotate(45deg); border-radius: 2px; pointer-events: none; }
.aas-toolbar-note { margin: 0; color: var(--muted); font-size: 12px; }
.aas-project-list, .aas-detail-list, .aas-event-list, .aas-anomaly-list { display: flex; flex-direction: column; gap: 7px; }
.aas-project { background: var(--surface); border: 1px solid var(--line); border-radius: 9px; padding: 9px 11px; }
.aas-project.is-won { border-color: #bfdacd; }
.aas-project-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.aas-project-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); overflow-wrap: anywhere; line-height: 1.55; }
.aas-project-index { display: inline-block; margin-right: 5px; color: var(--muted); font-size: 12px; font-weight: 500; font-variant-numeric: tabular-nums; }
.aas-project-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 3px 4px; flex: 0 0 auto; }
.aas-project-meta .aas-badge { margin-left: 0; }
.aas-project-content { margin: 6px 0 0; padding: 6px 8px; border-radius: 6px; background: var(--surface-2); color: var(--ink-2); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 150px; overflow-y: auto; line-height: 1.6; }
.aas-project-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 6px; margin-top: 7px; font-size: 12px; color: var(--muted); }
.aas-project-foot-won { color: var(--green); }
.aas-floor-link { display: inline-flex; align-items: center; padding: 0 5px; border-radius: 5px; background: var(--surface-2); border: 1px solid var(--line); color: var(--accent-deep) !important; font-size: 11.5px; font-weight: 500; white-space: nowrap; text-decoration: none !important; }
.aas-floor-link:hover { background: var(--accent-soft); border-color: #e4c5ba; }
.aas-weight-line { color: var(--muted); }
.aas-weight-line .aas-mini-chip em { color: var(--accent-deep); }

.aas-event { background: var(--surface); border: 1px solid var(--line); border-radius: 9px; padding: 10px 11px; }
.aas-event.is-resolved { border-left: 3px solid var(--green); }
.aas-event.is-unresolved { border-left: 3px solid #cf9b4f; }
.aas-event-head { display: flex; flex-wrap: wrap; align-items: center; gap: 5px 7px; margin-bottom: 6px; }
.aas-event-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); }
.aas-event-meta { color: var(--muted); font-size: 12px; }
.aas-event-row { display: grid; grid-template-columns: 54px minmax(0, 1fr); gap: 5px 7px; margin: 4px 0 0; font-size: 12.5px; }
.aas-event-row dt { color: var(--muted); }
.aas-event-row dd { margin: 0; color: var(--ink-2); overflow-wrap: anywhere; }
.aas-winner-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.aas-winner-raw { font-weight: 600; color: var(--ink); }
.aas-candidate-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 3px 10px; margin: 3px 0 0; padding: 0; list-style: none; }
.aas-candidate-grid li { display: flex; gap: 5px; font-size: 12px; color: var(--ink-2); line-height: 1.55; overflow-wrap: anywhere; }
.aas-candidate-num { flex: 0 0 auto; color: var(--muted); font-variant-numeric: tabular-nums; min-width: 14px; }
.aas-hint-box { margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: var(--amber-soft); border: 1px solid #ead4ae; color: #6d4a12; font-size: 12px; }
.aas-hint-box strong { display: block; margin-bottom: 4px; }
.aas-hint-box ul { margin: 0; padding-left: 16px; }
.aas-hint-box li { margin: 2px 0; }

/* 异常 */
.aas-anomaly-group { background: var(--surface); border: 1px solid var(--line); border-radius: 9px; padding: 10px 11px; }
.aas-anomaly-group h3 { margin: 0 0 6px; font-size: 12.5px; font-weight: 600; display: flex; align-items: center; gap: 5px; color: var(--ink); }
.aas-anomaly-items { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.aas-anomaly-items li { position: relative; padding-left: 12px; font-size: 12.5px; color: var(--ink-2); line-height: 1.6; overflow-wrap: anywhere; }
.aas-anomaly-items li::before { content: ""; position: absolute; left: 2px; top: 8px; width: 3px; height: 3px; border-radius: 50%; background: #c5b9a6; }
.aas-anomaly-group.is-note { background: var(--surface-2); }

/* 空态 / 明细 / 分页 */
.aas-empty-state { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 22px 14px; border: 1px dashed var(--line-strong); border-radius: 9px; color: var(--muted); gap: 4px; font-size: 12.5px; }
.aas-empty-state strong { color: var(--ink-2); font-size: 13px; font-weight: 600; }
.aas-detail { background: var(--surface); border: 1px solid var(--line); border-radius: 9px; padding: 9px 11px; }
.aas-detail.is-won { border-color: #bfdacd; }
.aas-detail-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 7px; font-size: 12px; color: var(--muted); }
.aas-detail-head .aas-badge { margin-left: 0; }
.aas-detail-who { font-weight: 600; color: var(--ink); font-size: 12.5px; }
.aas-detail-content { margin: 6px 0 0; font-size: 12.5px; color: var(--ink-2); white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; }
.aas-pager { display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 10px; font-size: 12px; color: var(--muted); }
.aas-pager button { border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink-2); border-radius: 6px; padding: 3px 9px; font-size: 12px; }
.aas-pager button:hover:not(:disabled) { background: var(--surface-2); }
.aas-pager button:disabled { opacity: .45; cursor: not-allowed; }
.aas-weight-voters { margin-top: 11px; padding: 10px 12px; background: var(--surface); border: 1px solid var(--line); border-radius: 9px; }

.aas-toast {
  position: fixed; left: 50%; bottom: 26px; transform: translate(-50%, 12px); z-index: 2147483200;
  max-width: calc(100vw - 32px); padding: 8px 14px; border-radius: 8px;
  background: #2b2723; color: #fff; font-size: 12.5px; line-height: 1.5; text-align: center;
  opacity: 0; pointer-events: none; transition: opacity .16s ease, transform .16s ease;
}
.aas-toast.is-show { opacity: 1; transform: translate(-50%, 0); }
.aas-toast.is-error { background: #7c2a21; }

@keyframes aas-pulse { 0%, 100% { opacity: 1; } 50% { opacity: .35; } }
@keyframes aas-spin { to { transform: rotate(360deg); } }

@media (max-width: 760px) {
  .aas-overlay { padding: 6px; }
  .aas-panel { width: calc(100vw - 12px); height: calc(100dvh - 12px); border-radius: 12px; }
  .aas-header { padding: 9px 12px; }
  .aas-body { padding: 10px 10px 14px; }
  .aas-query { padding: 11px 11px 10px; }
  .aas-filter-grid { grid-template-columns: 1fr; gap: 9px; }
  .aas-adv-grid { grid-template-columns: 1fr; }
  .aas-check-row .aas-link-btn { margin-left: 0; }
  .aas-overview-grid { grid-template-columns: 1fr; }
  .aas-cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .aas-card:nth-child(3) { border-left: 0; }
  .aas-card:nth-child(n+3) { border-top: 1px solid var(--line); }
  .aas-tabs { flex: 1 1 100%; }
  .aas-tab { padding: 8px 7px 7px; font-size: 12.5px; }
  .aas-export-row { padding-bottom: 6px; }
  .aas-toolbar .aas-search { max-width: none; flex-basis: 100%; }
  .aas-slot-list { font-size: 13.5px; padding: 10px 11px; max-height: 46vh; }
  .aas-thread-title { font-size: 14.5px; }
  .aas-launcher { right: 12px; bottom: 14px; }
  .aas-header { padding-left: 12px; padding-right: 8px; }
  .aas-header-btn { padding: 0 6px; font-size: 11.5px; }
  .aas-copy-list-btn { width: 100%; }
}
`;
