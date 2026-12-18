// Run history screen (QA & testing → Run history). Plain JavaScript, no build step.
// app.js hands in its helpers, so this file adds the screen without changing the rest of the page.
// Data is fetched once per visit (and after a change); tabs, filters and search redraw in the browser.

const COLOR = { Pass: 'var(--ok)', Fail: 'var(--bad)', Flaky: 'var(--warn)', Skipped: 'var(--faint)' };
const STATUSES = ['Pass', 'Fail', 'Flaky', 'Skipped'];
const TABS = [
  ['overview', 'Overview'],
  ['grid', 'TC grid'],
  ['attention', 'Needs attention'],
  ['runtime', 'Run time'],
  ['sheet', 'Sheet view'],
  ['reports', 'Reports'],
  ['clean', 'Clean up']
];
// inLatest: the TCs with that final result in the latest run (what a number in the strip counts), not each TC's newest.
const FILTERS = {
  q: '',
  submodule: '',
  priority: '',
  latest: '',
  inLatest: '',
  branch: '',
  runner: '',
  cat: '',
  sort: 'id',
  sheetQ: '',
  sheetDiff: false,
  sheetBy: null,
  rtQ: '',
  rtSort: 'time',
  rtSt: ''
};
// repAll: the Reports tab lists every module's reports, not only this module's.
// partial: "Show partial runs" in the grid and the Overview (off: full runs only, as before).
const ui = { repo: '', module: '', tab: 'overview', repAll: false, partial: false, ...FILTERS };
try {
  Object.assign(ui, JSON.parse(localStorage.getItem('aikit.runHistory') || '{}'));
} catch {
  /* no storage: defaults */
}
const keep = () => {
  try {
    localStorage.setItem('aikit.runHistory', JSON.stringify(ui));
  } catch {
    /* no storage */
  }
};
const resetFilters = () => Object.assign(ui, FILTERS);
const filtersOn = () =>
  ['q', 'submodule', 'priority', 'latest', 'inLatest', 'branch', 'runner', 'cat'].some((k) => ui[k]);
const CLEAR = { q: '', latest: '', inLatest: '', cat: '', submodule: '', priority: '', branch: '', runner: '' };

const STYLE = `
.rh-root{--rh-r:16px;--rh-sh:0 1px 2px rgba(16,24,40,.04),0 8px 24px rgba(16,24,40,.06)}
.rh-root .card{border-radius:16px;box-shadow:var(--rh-sh)}
.rh-root .card-head{padding:14px 20px}
.rh-root h2{letter-spacing:-.01em}
.rh-root th{font-size:11.5px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--faint)}
.rh-top{padding:20px 22px 16px;margin-bottom:16px}
.rh-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.rh-go{margin-left:auto;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.rh-go>.btn{margin:0}
.rh-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}
.rh-root .empty .btn svg{width:14px;height:14px;margin:0}
.rh-lay-bad{display:flex;gap:6px;align-items:flex-start;margin-top:8px;padding:7px 9px;border-radius:8px;background:var(--bad-soft);color:var(--bad);font-size:12px;line-height:1.45}
.rh-lay-bad svg{width:14px;height:14px;flex:none;margin-top:2px;color:var(--bad)}
.rh-lay-bad b{color:var(--bad)}
.rh-ctx{display:flex;align-items:stretch;gap:8px}
.rh-ctx label{--t:var(--brand);display:flex;flex-direction:column;justify-content:center;padding:8px 12px 8px 14px;cursor:pointer;min-width:0;border-radius:12px;border:1px solid color-mix(in srgb,var(--t) 28%,var(--line));background:color-mix(in srgb,var(--t) 9%,var(--panel));transition:background .15s,border-color .15s}
.rh-ctx label.mod{--t:#0d9488}
.rh-ctx label:hover{background:color-mix(in srgb,var(--t) 14%,var(--panel))}
.rh-ctx label:focus-within{border-color:color-mix(in srgb,var(--t) 60%,var(--line));box-shadow:0 0 0 3px color-mix(in srgb,var(--t) 16%,transparent)}
.rh-ctx small{font-size:10.5px;text-transform:uppercase;letter-spacing:.07em;color:color-mix(in srgb,var(--t) 75%,var(--text));font-weight:650;line-height:1.3}
.rh-ctx select{border:0;background-color:transparent;padding:0 4px 0 0;font-weight:650;font-size:14.5px;max-width:260px;box-shadow:none;cursor:pointer;color:var(--text)}
.rh-ctx select:focus{box-shadow:none}
.rh-when{font-size:12.5px;color:var(--muted);display:flex;align-items:center;flex-wrap:wrap;gap:6px 16px;line-height:1.5;margin-top:14px}
.rh-when>span{display:inline-flex;align-items:center;gap:4px}
.rh-when b{color:var(--text);font-weight:600}
.rh-when svg{width:13px;height:13px;color:var(--faint)}
.rh-dotsep{color:var(--faint);margin:0 8px}
.rh-k{margin-right:10px}
.rh-k:last-child{margin-right:0}
.rh-k i{width:8px;height:8px;border-radius:50%;background:var(--c);display:inline-block}
.rh-split{display:inline-flex;align-items:stretch}
.rh-split>.btn{border-top-right-radius:0;border-bottom-right-radius:0;margin:0}
.rh-split>.rh-menu{display:flex}
.rh-split>.rh-menu>summary{display:flex;align-items:center;height:100%;box-sizing:border-box;margin:0;border-top-left-radius:0;border-bottom-left-radius:0;border-left:1px solid color-mix(in srgb,#fff 35%,transparent);padding-left:8px;padding-right:8px}
.rh-menu-list.r{left:auto;right:0}
.rh-menu-list hr{border:0;border-top:1px solid var(--line);margin:5px 4px}
.rh-menu-list .hd{padding:6px 10px 8px;font-size:12px;color:var(--muted);line-height:1.45}
.rh-menu-list .hd b{color:var(--text)}
.rh-menu-list button svg{width:14px;height:14px;vertical-align:-2px;margin-right:6px;color:var(--muted)}
.rh-menu-list button:disabled,.rh-menu-list button:disabled:hover{opacity:.45;cursor:default;background:none}
.rh-ai{display:inline-block;font-size:10px;font-weight:650;letter-spacing:.03em;padding:0 5px;border-radius:5px;color:var(--brand);background:color-mix(in srgb,var(--brand) 12%,transparent);vertical-align:1px}
.rh-seen{display:block;margin-top:3px;font-size:11.5px;color:var(--muted)}
.rh-slow{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:18px}
.rh-slow>div{min-width:0}
.rh-tbar{display:inline-block;vertical-align:middle;height:6px;width:calc(var(--w) * .6);max-width:60px;margin-right:8px;border-radius:3px;background:color-mix(in srgb,var(--brand) 55%,transparent)}
.rh-slow table{width:100%;table-layout:fixed}
.rh-slow .tbl-wrap>table{min-width:0}
.rh-slow td{padding:5px 8px;border-top:1px solid var(--line);white-space:nowrap}
.rh-slow tr:first-child td{border-top:0}
.rh-slow tr.click{cursor:pointer}
.rh-slow tr.click:hover td{background:var(--panel-2)}
.rh-slow td.t div{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rh-slow td.num{text-align:right}
.rh-cmpsel{display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:end;margin-bottom:14px}
.rh-cmpsel label{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--muted)}
.rh-cmpsel select{width:100%}
@media (max-width:640px){.rh-cmpsel{grid-template-columns:1fr}}
.rh-dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:var(--c,var(--faint))}
.rh-live{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:11px 14px;margin-bottom:14px;border:1px solid color-mix(in srgb,var(--c) 40%,var(--line));background:color-mix(in srgb,var(--c) 7%,var(--panel))}
.rh-live .t{flex:1;min-width:220px;font-size:13px}
.rh-live.rh-prog{display:block;padding:12px 16px 14px}
.rh-cl{margin-bottom:16px}
.rh-cl h2{margin:0;font-size:15px}
.rh-cl-opts{display:flex;flex-wrap:wrap;gap:14px 18px;align-items:flex-start;margin-top:14px;padding-top:14px;border-top:1px solid var(--line)}
.rh-cl-opts .field{flex:1 1 240px;max-width:420px;display:flex;flex-direction:column;gap:5px;font-size:12.5px;font-weight:600;color:var(--text)}
.rh-cl-opts .field span{font-weight:400;line-height:1.4}
.rh-cl-opts input,.rh-cl-opts select{max-width:240px}
.rh-cl-go{flex:0 0 auto;align-self:flex-end;margin-left:auto;padding-bottom:2px;display:flex;gap:10px;flex-wrap:wrap}
.rh-cl-go>.btn{margin:0}
.rh-cl-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px;padding-top:12px;border-top:1px solid var(--line)}
.rh-cl-nbtn{white-space:nowrap}
.rh-cl-nm .rh-scroll{max-height:min(56vh,520px)}
.rh-cl-nm td.mono{white-space:nowrap}
.rh-cl-nm td.wrap{white-space:normal;word-break:break-word}
.rh-cl-ask dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 14px;margin:12px 0;font-size:13px}
.rh-cl-ask dt{color:var(--muted)}
.rh-cl-ask dd{margin:0;font-weight:600}
.rh-cl-hist{margin-bottom:16px}
.rh-cl-hist .rh-table th:first-child,.rh-cl-hist .rh-table td:first-child{padding-left:20px}
.rh-prog-head{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.rh-prog-sum{display:flex;align-items:baseline;gap:6px 16px;flex-wrap:wrap;margin-top:12px;font-size:12.5px;color:var(--muted)}
.rh-prog-sum .big{font-size:20px;font-weight:650;color:var(--text);font-variant-numeric:tabular-nums}
.rh-prog-sum .pct{margin-left:auto;font-weight:600;color:var(--text);font-variant-numeric:tabular-nums}
.rh-k{display:inline-flex;align-items:center;gap:5px;font-variant-numeric:tabular-nums}
.rh-k i{width:9px;height:9px;border-radius:2px;background:var(--k);flex:none}
.rh-k b{color:var(--text);font-weight:600}
.rh-pbar{display:flex;gap:2px;height:8px;border-radius:4px;overflow:hidden;background:var(--panel-2);margin-top:8px}
.rh-pbar i{display:block;height:100%;background:var(--k);flex:none;transition:width .4s}
.rh-pbar.sm{height:6px;margin:0;border-radius:3px}
.rh-shards{display:grid;grid-template-columns:auto auto minmax(70px,150px) minmax(0,1fr);gap:7px 14px;align-items:center;margin-top:14px;padding-top:12px;border-top:1px solid var(--line);font-size:12.5px}
.rh-shards .nm{font-weight:600;white-space:nowrap}
.rh-shards .nm small{font-weight:400;color:var(--faint)}
.rh-phs{display:flex;gap:6px;flex-wrap:wrap}
.rh-ph{display:inline-flex;gap:5px;align-items:center;padding:1px 8px;border-radius:999px;border:1px solid var(--line);background:var(--panel);font-variant-numeric:tabular-nums;white-space:nowrap}
.rh-ph.run{border-color:color-mix(in srgb,var(--brand) 55%,var(--line))}
.rh-ph.wait{color:var(--faint)}
.rh-ph .f{color:var(--bad);font-weight:600}
.rh-now{color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.rh-prog-note{margin-top:10px;font-size:12.5px;color:var(--muted)}
@media (max-width:760px){.rh-shards{grid-template-columns:auto 1fr}.rh-shards .rh-pbar,.rh-shards .rh-now{grid-column:1/-1}}
.rh-pulse{width:10px;height:10px;border-radius:50%;background:var(--c);box-shadow:0 0 0 0 color-mix(in srgb,var(--c) 60%,transparent);animation:rh-pulse 1.6s infinite;flex:none}
@keyframes rh-pulse{70%{box-shadow:0 0 0 9px transparent}100%{box-shadow:0 0 0 0 transparent}}
.rh-runs{margin-bottom:16px}
.rh-runs>summary{list-style:none;display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 20px;cursor:pointer;border-radius:var(--radius)}
.rh-runs>summary::-webkit-details-marker{display:none}
.rh-runs>summary:hover{background:var(--panel-2)}
.rh-runs>summary .chev{transition:transform .18s;color:var(--muted);display:inline-grid}
.rh-runs[open]>summary .chev{transform:rotate(90deg)}
.rh-runs[open]>summary{border-bottom:1px solid var(--line);border-radius:var(--radius) var(--radius) 0 0}
.rh-runs>summary h2{margin:0;font-size:15px}
.rh-runs .hint{padding:8px 16px;font-size:12.5px;color:var(--muted)}
.rh-spark{display:inline-flex;align-items:flex-end;gap:2px;height:22px}
.rh-spark i{width:5px;border-radius:2px 2px 0 0;background:var(--c);opacity:.85}
.rh-rr{opacity:.55}
tr:hover .rh-rr,.rh-rr:focus{opacity:1}
.rh-rr svg{width:15px;height:15px}
.rh-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(138px,1fr));gap:12px;margin-bottom:16px}
.rh-kpi{position:relative;overflow:hidden;display:flex;flex-direction:column;gap:2px;padding:14px 16px 13px;text-align:left;font:inherit;color:inherit;cursor:pointer;transition:transform .14s,box-shadow .14s,border-color .14s}
.rh-kpi::before{content:'';position:absolute;inset:0 auto 0 0;width:3px;background:var(--c)}
.rh-kpi:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--c) 45%,var(--line));box-shadow:0 6px 18px rgba(16,24,40,.10)}
.rh-kpi .l{font-size:12.5px;color:var(--muted);font-weight:540}
.rh-kpi .v{font-size:26px;font-weight:700;letter-spacing:-.01em;display:flex;align-items:baseline;gap:8px}
.rh-kpi .s{font-size:12px;color:var(--faint)}
.rh-delta{font-size:11.5px;font-weight:650;padding:1px 6px;border-radius:999px;letter-spacing:0}
.rh-root .rh-strip{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:14px;margin-bottom:16px;background:none;border:0;box-shadow:none;border-radius:0}
.rh-sc{position:relative;display:flex;flex-direction:column;gap:2px;padding:15px 18px 14px;border:1px solid var(--line);border-radius:var(--rh-r);background:var(--panel);box-shadow:var(--rh-sh);font:inherit;color:inherit;text-align:left;cursor:pointer;min-width:0;transition:transform .14s,box-shadow .14s,border-color .14s}
.rh-sc:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--c,var(--brand)) 45%,var(--line));box-shadow:0 6px 18px rgba(16,24,40,.10)}
div.rh-sc:hover{transform:none;border-color:var(--line);box-shadow:var(--rh-sh)}
.rh-sc:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
.rh-sc .l{font-size:12.5px;font-weight:550;color:var(--muted);display:flex;align-items:center;gap:7px}
.rh-sc .l i{width:8px;height:8px;border-radius:2px;background:var(--c)}
.rh-sc .v{font-size:28px;font-weight:700;letter-spacing:-.02em;display:flex;align-items:center;gap:8px;line-height:1.25;font-variant-numeric:tabular-nums}
.rh-sc .s{font-size:12px;color:var(--faint);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rh-spk{position:absolute;right:14px;top:14px;width:64px;height:22px}
@media (max-width:1180px){.rh-root .rh-strip{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:640px){.rh-root .rh-strip{grid-template-columns:repeat(2,minmax(0,1fr))}}
.rh-tabs{display:inline-flex;gap:4px;padding:4px;border:1px solid var(--line);border-radius:12px;background:var(--panel);box-shadow:var(--rh-sh);margin-bottom:16px;max-width:100%;overflow-x:auto;flex-wrap:nowrap}
.rh-tabs button{margin:0;border:0;padding:7px 14px;border-radius:9px;display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.rh-tabs button.on{background:var(--brand-soft);color:var(--brand);font-weight:600}
.rh-tabs button:not(.on):hover{background:var(--panel-2)}
.rh-ov{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(300px,1fr);gap:16px;margin-bottom:16px;align-items:start}
.rh-side{display:grid;gap:16px}
.rh-rt-v{font-size:22px;font-weight:700;letter-spacing:-.02em;margin:10px 0 2px}
@media (max-width:960px){.rh-ov{grid-template-columns:1fr}}
.rh-delta.good{color:var(--ok);background:color-mix(in srgb,var(--ok) 13%,transparent)}
.rh-delta.bad{color:var(--bad);background:color-mix(in srgb,var(--bad) 13%,transparent)}
.rh-st{display:inline-flex;align-items:center;gap:5px;padding:1px 9px 1px 7px;border-radius:999px;font-size:12px;font-weight:620;color:var(--c);background:color-mix(in srgb,var(--c) 14%,transparent);white-space:nowrap}
.rh-st::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}
.rh-tag{display:inline-block;padding:0 7px;border-radius:999px;font-size:11.5px;font-weight:600;color:var(--brand);background:var(--brand-soft);white-space:nowrap}
.rh-cells{display:flex;gap:3px;flex-wrap:nowrap}
.rh-c{width:14px;height:14px;border-radius:4px;display:inline-block;flex:none;background:var(--line);cursor:pointer;transition:transform .12s}
.rh-c:hover{transform:scale(1.35)}
.rh-c.rr{box-shadow:0 0 0 2px var(--panel) inset,0 0 0 1px var(--brand)}
.rh-c.none{background:transparent;border:1px dashed var(--line);cursor:default}
.rh-c.none:hover{transform:none}
.rh-c.part{border-radius:50%}
.rh-c.none.part{border-style:dotted}
.rh-trend .pt.part .col{opacity:.5}
.rh-tc{cursor:pointer;color:var(--brand);font-weight:560;white-space:nowrap}
.rh-tc:hover{text-decoration:underline}
.rh-scroll{overflow:auto;max-height:72vh}
.rh-table td,.rh-table th{white-space:nowrap}
.rh-runs .rh-table td,.rh-runs .rh-table th{padding-left:9px;padding-right:9px}
.rh-runs .rh-table .rh-bar{min-width:80px}
/* The Runs table's action column stays in view on the right while the table scrolls sideways. */
.rh-runs .rh-table .rh-act{position:sticky;right:0;z-index:1;background:var(--panel);box-shadow:inset 1px 0 0 var(--line);white-space:nowrap}
.rh-runs .rh-table thead .rh-act{z-index:3}
.rh-runs .rh-table tbody tr.click:hover>.rh-act{background:var(--panel-2)}
.rh-table thead th{position:sticky;top:0;z-index:2;background:var(--panel)}
.rh-table td.wrap{white-space:normal;max-width:380px}
.rh-table tbody tr{transition:background .12s}
.rh-sticky{position:sticky;left:0;z-index:1;background:var(--panel);box-shadow:inset -1px 0 0 var(--line)}
/* Pinned first column(s) while a table scrolls sideways: rh-pin = the first column, rh-pin2 = a narrow checkbox column and the next one. */
.rh-pin>*>tr>:first-child,.rh-pin2>*>tr>:nth-child(-n+2){position:sticky;z-index:1;background:var(--panel)}
.rh-pin>*>tr>:first-child,.rh-pin2>*>tr>:first-child{left:0}
table.mods.rh-table.rh-pin2>*>tr>:first-child{width:36px;min-width:36px;max-width:36px;box-sizing:border-box;padding-left:0;padding-right:0;text-align:center}
table.mods.rh-table.rh-pin2>*>tr>:first-child input{margin:0;vertical-align:middle}
.rh-pin2>*>tr>:nth-child(2){left:36px}
.rh-pin>*>tr>:first-child:not([colspan]),.rh-pin2>*>tr>:nth-child(2):not([colspan]){box-shadow:inset -1px 0 0 var(--line)}
.rh-table.rh-pin>thead>tr>:first-child,.rh-table.rh-pin2>thead>tr>:nth-child(-n+2){z-index:3}
.rh-pin>tbody>tr.click:hover>:first-child,.rh-pin2>tbody>tr.click:hover>:nth-child(-n+2){background:var(--panel-2)}
.rh-pin2>tbody>tr.rh-off>td:nth-child(2){opacity:1;color:var(--faint)}
.rh-pin2>tbody>tr.rh-off>td:nth-child(2) *{color:inherit}
.rh-table thead th.rh-sticky{z-index:3}
tr.click:hover .rh-sticky{background:var(--panel-2)}
.rh-off td{opacity:.5}
.rh-off td:first-child{opacity:1}
.rh-bar{display:flex;height:8px;border-radius:999px;overflow:hidden;background:var(--line);min-width:110px}
.rh-bar i{display:block;height:100%}
.rh-sug{font-style:italic;color:var(--muted)}
.rh-cat{max-width:220px;font-size:12px;padding:3px 6px}
.rh-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.rh-tools select{width:auto;max-width:260px}
.rh-tools>.rh-fchip{align-self:stretch;padding:0 12px}
.rh-search{position:relative;display:inline-flex;align-items:center}
.rh-search svg{position:absolute;left:9px;width:14px;color:var(--faint);pointer-events:none}
.rh-search input{padding-left:28px;width:230px}
.rh-search kbd{position:absolute;right:7px;font:11px var(--mono);color:var(--faint);border:1px solid var(--line);border-radius:4px;padding:0 4px}
.rh-fchips{display:inline-flex;gap:6px;flex-wrap:wrap}
.rh-fchip{display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);background:var(--panel);color:var(--muted);border-radius:999px;padding:3px 10px;font-size:12.5px;cursor:pointer;transition:background .14s,border-color .14s,color .14s}
.rh-fchip b{font-weight:650;color:var(--text)}
.rh-fchip:hover{background:var(--panel-2)}
.rh-fchip.on{border-color:var(--c,var(--brand));color:var(--c,var(--brand));background:color-mix(in srgb,var(--c,var(--brand)) 10%,var(--panel))}
.rh-fchip.on b{color:inherit}
.rh-trend{position:relative}
.rh-trend .pt{cursor:pointer}
.rh-trend .pt .col{transition:opacity .12s}
.rh-trend .pt:hover .col{opacity:.82}
.rh-trend .pt:hover .hit{fill:color-mix(in srgb,var(--brand) 7%,transparent)}
.rh-tip{position:absolute;pointer-events:none;background:var(--text);color:var(--bg);padding:7px 10px;border-radius:8px;font-size:12px;line-height:1.45;white-space:nowrap;transform:translate(-50%,calc(-100% - 12px));box-shadow:0 6px 18px rgba(0,0,0,.18);z-index:4}
.rh-hrow{display:grid;grid-template-columns:minmax(120px,210px) 1fr 44px;align-items:center;gap:10px;width:100%;padding:5px 6px;border:0;background:none;font:inherit;color:inherit;text-align:left;border-radius:8px;cursor:pointer}
.rh-hrow:hover{background:var(--panel-2)}
.rh-hbar{height:10px;border-radius:999px;background:var(--panel-2);overflow:hidden}
.rh-hbar i{display:block;height:100%;border-radius:999px;background:var(--brand);transition:width .4s}
.rh-hrow b{text-align:right}
.rh-meta{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12.5px;color:var(--muted)}
.rh-meta span b{color:var(--text);font-weight:600}
.rh-menu{position:relative;display:inline-block}
.rh-menu>summary{list-style:none}
.rh-menu>summary::-webkit-details-marker{display:none}
.rh-menu-list{position:absolute;z-index:20;top:calc(100% + 6px);left:0;min-width:270px;background:var(--panel);border:1px solid var(--line);border-radius:12px;box-shadow:0 10px 30px rgba(16,24,40,.16);padding:6px;animation:fade .12s}
.rh-menu-list button{display:block;width:100%;text-align:left;border:0;background:none;font:inherit;color:inherit;padding:8px 10px;border-radius:7px;cursor:pointer}
.rh-menu-list button:hover{background:var(--panel-2)}
.rh-menu-list small{display:block;color:var(--faint);font-size:11.5px}
.rh-att{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:16px;margin-bottom:16px}
.rh-att .card-pad{display:flex;flex-direction:column;gap:8px}
.rh-att h2{margin:0;font-size:15px;display:flex;align-items:center;gap:8px}
.rh-count{display:inline-block;min-width:22px;text-align:center;padding:0 7px;border-radius:999px;font-size:12px;font-weight:650;background:var(--panel-2);color:var(--muted)}
.rh-count.hot{background:var(--bad-soft);color:var(--bad)}
.rh-pills{display:flex;flex-wrap:wrap;gap:6px}
.rh-pill{display:inline-flex;align-items:center;gap:5px;padding:2px 9px 2px 7px;border-radius:999px;font-size:12px;font-weight:600;cursor:pointer;color:var(--text);background:var(--panel-2);border:1px solid transparent;transition:border-color .12s}
.rh-pill:hover{border-color:var(--c,var(--line))}
.rh-pill::before{content:'';width:7px;height:7px;border-radius:50%;background:var(--c,var(--faint))}
.rh-cmp{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
.rh-cmp details{border:1px solid var(--line);border-radius:12px;padding:10px 12px}
.rh-cmp summary{cursor:pointer;list-style:none;display:flex;flex-direction:column}
.rh-cmp summary::-webkit-details-marker{display:none}
.rh-cmp summary b{font-size:22px;color:var(--c,var(--text))}
.rh-cmp summary span{font-size:12px;color:var(--muted)}
.rh-cmp details[open]{grid-column:1/-1}
.rh-cmp details .rh-pills{margin-top:8px}
.rh-skel{border-radius:var(--radius);background:linear-gradient(90deg,var(--panel-2) 25%,var(--panel) 50%,var(--panel-2) 75%);background-size:200% 100%;animation:rh-sh 1.2s infinite}
@keyframes rh-sh{to{background-position:-200% 0}}
.rh-dl{display:grid;grid-template-columns:minmax(120px,190px) 1fr;gap:6px 14px;font-size:12.5px}
.rh-dl dt{color:var(--muted);font-weight:600}
.rh-dl dd{margin:0;white-space:pre-wrap}
.rh-rm{display:flex;flex-direction:column;gap:14px}
.rh-rm-top{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:12px 18px;padding:12px 16px;border-radius:14px;border:1px solid color-mix(in srgb,var(--brand) 24%,var(--line));background:linear-gradient(120deg,color-mix(in srgb,var(--brand) 12%,var(--panel)),color-mix(in srgb,var(--brand) 2%,var(--panel)) 70%)}
.rh-rm-lead{display:flex;gap:11px;align-items:flex-start;margin:0;font-size:12.5px;color:var(--muted);line-height:1.45;min-width:0}
.rh-rm-lead .ic{flex:none;width:32px;height:32px;border-radius:10px;display:grid;place-items:center;background:var(--brand);color:#fff;box-shadow:0 4px 12px color-mix(in srgb,var(--brand) 35%,transparent)}
.rh-rm-lead .ic svg{width:15px;height:15px}
.rh-rm-lead b{display:block;color:var(--text);font-size:13.5px;margin-bottom:1px}
.rh-rm-presets{display:flex;flex-direction:column;gap:4px;width:230px;padding:7px 8px 8px 10px;border-radius:11px;background:var(--panel);border:1px solid var(--line);box-shadow:0 1px 2px rgba(0,0,0,.04)}
.rh-rm-presets .lb{font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--faint)}
.rh-rm-presets .row{display:flex;align-items:center;gap:4px}
.rh-rm-presets select{flex:1;min-width:0;width:auto;padding:4px 8px;font-size:12.5px}
.rh-rm-presets .icon-btn{flex:none;width:28px;height:28px}
.rh-rm-presets .icon-btn svg{width:14px;height:14px}
.rh-rm-sec{border:1px solid var(--line);border-radius:14px;padding:14px 16px;display:flex;flex-direction:column;gap:12px;background:var(--panel);min-width:0}
.rh-rm-h{display:flex;align-items:center;gap:10px;min-width:0}
.rh-rm-h .n{flex:none;width:26px;height:26px;border-radius:8px;display:grid;place-items:center;background:var(--brand-soft);color:var(--brand)}
.rh-rm-h .n svg{width:14px;height:14px}
.rh-rm-h b{font-size:13.5px}
.rh-rm-h small{display:block;color:var(--faint);font-size:11.5px;font-weight:400;line-height:1.35}
.rh-rm-h .aside{margin-left:auto;flex:none}
.rh-rm-sub{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--faint);margin:2px 0 -4px}
.rh-rm-mods{display:grid;grid-template-columns:repeat(auto-fill,minmax(176px,1fr));gap:8px}
.rh-rm-mod{all:unset;box-sizing:border-box;cursor:pointer;border:1px solid var(--line);border-radius:12px;padding:10px 12px;display:flex;flex-direction:column;gap:5px;background:var(--panel);transition:border-color .15s,box-shadow .15s,transform .15s;min-width:0}
.rh-rm-mod:hover{border-color:color-mix(in srgb,var(--brand) 45%,var(--line));transform:translateY(-1px)}
.rh-rm-mod:focus-visible,.rh-rm-mode:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
.rh-rm-mod.on{border-color:var(--brand);background:color-mix(in srgb,var(--brand) 8%,var(--panel));box-shadow:0 0 0 3px color-mix(in srgb,var(--brand) 16%,transparent)}
.rh-rm-mod .t{font-weight:650;font-size:13px;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rh-rm-mod .m{font-size:11.5px;color:var(--faint);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rh-rm-mod .c{display:flex;gap:5px;flex-wrap:wrap}
.rh-rm-mod .c span{font-size:11px;padding:1px 7px;border-radius:999px;background:var(--panel-2);color:var(--muted)}
.rh-rm-mod.on .c span{background:var(--brand-soft);color:var(--brand)}
.rh-rm-run{display:flex;flex-direction:column;gap:12px}
.rh-rm-modes{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px}
.rh-rm-mode{all:unset;box-sizing:border-box;cursor:pointer;display:flex;gap:10px;align-items:center;border:1px solid var(--line);border-radius:12px;padding:10px 12px;transition:border-color .15s,background .15s;min-width:0}
.rh-rm-mode .tx{flex:1;min-width:0}
.rh-rm-mode .rd{flex:none;width:16px;height:16px;border-radius:50%;border:2px solid color-mix(in srgb,var(--faint) 60%,var(--line));box-sizing:border-box;transition:border-color .15s,box-shadow .15s}
.rh-rm-mode.on .rd{border-color:var(--brand);box-shadow:inset 0 0 0 3px var(--panel),inset 0 0 0 8px var(--brand)}
.rh-rm-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:10px 14px;align-items:start}
.rh-rm-fields .field{min-width:0}
.rh-rm-ex{display:flex;flex-direction:column;gap:4px;margin-top:-4px;font-size:11.5px;color:var(--faint)}
.rh-rm-ex button{all:unset;box-sizing:border-box;cursor:pointer;display:grid;grid-template-columns:68px minmax(0,1fr);align-items:baseline;gap:8px;padding:4px 9px;border-radius:7px;border:1px dashed color-mix(in srgb,var(--brand) 35%,var(--line));background:color-mix(in srgb,var(--brand) 4%,var(--panel));color:var(--muted);width:100%}
.rh-rm-ex button:hover{border-style:solid;border-color:var(--brand);color:var(--text)}
.rh-rm-ex button:focus-visible{outline:2px solid var(--brand);outline-offset:1px}
.rh-rm-ex button code{font:600 11px var(--mono);color:var(--brand);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rh-rm-mode:hover{border-color:color-mix(in srgb,var(--brand) 45%,var(--line))}
.rh-rm-mode .ic{flex:none;width:30px;height:30px;border-radius:9px;display:grid;place-items:center;background:var(--panel-2);color:var(--muted)}
.rh-rm-mode .ic svg{width:15px;height:15px}
.rh-rm-mode b{display:block;font-size:13px;color:var(--text)}
.rh-rm-mode small{display:block;font-size:11.5px;color:var(--faint);line-height:1.35;margin-top:1px}
.rh-rm-mode small.rh-rm-nohook{color:var(--warn);display:flex;gap:4px;align-items:center;margin-top:3px}.rh-rm-nohook svg{width:12px;height:12px;flex:none}
.rh-rm-mode.on{border-color:var(--brand);background:color-mix(in srgb,var(--brand) 8%,var(--panel))}
.rh-rm-mode.on .ic{background:var(--brand);color:#fff}
.rh-rm-tgs{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
.rh-tg{display:flex;gap:10px;align-items:flex-start;padding:9px 11px;border:1px solid var(--line);border-radius:11px;cursor:pointer;font-size:13px;position:relative;transition:border-color .15s,background .15s;min-width:0}
.rh-tg:hover{border-color:color-mix(in srgb,var(--brand) 35%,var(--line))}
.rh-tg input{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}
.rh-tg .sw{flex:none;width:32px;height:18px;border-radius:999px;background:color-mix(in srgb,var(--faint) 45%,var(--line));position:relative;margin-top:1px;transition:background .15s}
.rh-tg .sw::after{content:'';position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:transform .15s}
.rh-tg input:checked+.sw{background:var(--brand)}
.rh-tg input:checked+.sw::after{transform:translateX(14px)}
.rh-tg input:focus-visible+.sw{outline:2px solid var(--brand);outline-offset:2px}
.rh-tg:has(input:checked){border-color:color-mix(in srgb,var(--brand) 50%,var(--line));background:color-mix(in srgb,var(--brand) 6%,var(--panel))}
.rh-tg .tx{min-width:0}
.rh-tg small{display:block;color:var(--faint);font-size:11.5px;line-height:1.35;margin-top:2px}
.rh-tg .tag{display:table;margin-top:6px;font:600 10.5px var(--mono);padding:2px 7px;border-radius:6px;background:var(--panel-2);color:var(--muted)}
.rh-tg input:checked~.tx .tag{background:var(--brand-soft);color:var(--brand)}
.rh-tg.key{border-color:color-mix(in srgb,var(--brand) 30%,var(--line))}
.rh-rm-cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:14px}
.rh-rm label.field{margin:0}
.rh-rm .rh-hint{font-size:12px;color:var(--faint);line-height:1.4}
.rh-rm-env{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr) auto;gap:6px;align-items:center}
.rh-rm-env select,.rh-rm-env input{font-size:12.5px;padding:5px 8px}
.rh-rm-term{border-radius:12px;overflow:hidden;border:1px solid #1e293b;background:#0b1220}
.rh-rm-term .bar{display:flex;align-items:center;gap:6px;padding:7px 10px 7px 12px;background:#121b2f;color:#94a3b8;font-size:11.5px;font-weight:600}
.rh-rm-term .bar i{width:9px;height:9px;border-radius:50%;background:#f87171}
.rh-rm-term .bar i+i{background:#fbbf24}
.rh-rm-term .bar i+i+i{background:#34d399}
.rh-rm-term .bar span{margin-left:8px}
.rh-rm-term .bar button{margin-left:auto;display:inline-flex;align-items:center;gap:5px;border:1px solid #334155;background:transparent;color:#cbd5e1;border-radius:7px;padding:3px 8px;font:inherit;cursor:pointer}
.rh-rm-term .bar button:hover{background:#1e293b}
.rh-rm-term .bar button svg{width:12px;height:12px}
.rh-rm-cmd{font:12px/1.6 var(--mono);white-space:pre-wrap;word-break:break-all;padding:12px 14px;margin:0;color:#e2e8f0;background:transparent;max-height:220px;overflow:auto}
.rh-rm-foot{position:sticky;bottom:0;z-index:2;margin:0 -22px -22px;padding:12px 22px 14px;display:flex;align-items:center;gap:8px 10px;flex-wrap:wrap;border-top:1px solid var(--line);background:color-mix(in srgb,var(--panel) 94%,transparent);backdrop-filter:blur(8px)}
.rh-rm-sum{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-right:auto;min-width:0}
.rh-rm-sum span{font-size:11.5px;padding:2px 9px;border-radius:999px;background:var(--panel-2);color:var(--muted);white-space:nowrap}
.rh-rm-sum span.b{background:var(--brand-soft);color:var(--brand);font-weight:600}
.rh-rm-sum span.w{background:var(--warn-soft);color:var(--warn)}
.rh-rm-foot #rm-note{flex-basis:100%;order:3;font-size:12px}
.rh-rm-foot .note{color:var(--muted)}
.rh-rm-foot .err{color:var(--bad)}
@media (max-width:900px){.rh-rm-cols{grid-template-columns:1fr}.rh-rm-top{grid-template-columns:1fr}}
.rh-rep-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.rh-rep-head h2{margin:0}
.rh-rep-keep{display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--muted)}
.rh-rep-keep select{width:auto;padding:4px 8px}
.rh-rep-use{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:12px 0 4px;font-size:12.5px;color:var(--muted)}
.rh-rep-use b{color:var(--text);font-weight:650}
.rh-rep .rh-table td{vertical-align:middle}
.rh-rep-acts{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.rh-rep-acts .btn.sm{padding:4px 10px}
.rh-rep-acts .icon-btn.on{color:var(--brand);background:var(--brand-soft)}
.rh-rep-acts .rh-del:hover{color:var(--bad)}
.rh-rep-lbl{margin-top:3px}
.rh-rep .rh-table td:first-child{white-space:normal;min-width:220px}
.rh-rep .rh-table td.rh-rep-num{font-variant-numeric:tabular-nums;font-weight:650;width:64px}
.rh-rep .rh-table td.rh-rep-num.zero{color:var(--faint);font-weight:400}
.rh-rep-nh{white-space:nowrap;width:64px}
.rh-rep-nh i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:5px;vertical-align:1px}
.rh-rep-src{font:11.5px var(--mono);color:var(--faint)}
.rh-rr-rep{color:var(--brand)}
@media (max-width:720px){.rh-ctx{width:100%}.rh-ctx label{flex:1}.rh-go{margin-left:0}}
@media (prefers-reduced-motion:reduce){.rh-kpi,.rh-sc,.rh-c,.rh-hbar i,.rh-skel,.rh-pulse,.rh-runs>summary .chev{transition:none;animation:none}.rh-kpi:hover,.rh-sc:hover,.rh-c:hover{transform:none}}
`;

// Helpers from app.js, set on each render.
let esc;
let icon;
let api;
let toast;
let copy;
let modal;
let emptyState;
// rep: the Reports tab's list ({ repo, at, d } once loaded; busy while it loads, error when it failed).
const S = {
  view: null,
  h: null,
  repo: '',
  v: null,
  at: 0,
  groups: {},
  runsOpen: false,
  poll: null,
  seen: '',
  rep: null
};

const pill = (s) =>
  s ? `<span class="rh-st" style="--c:${COLOR[s] || 'var(--muted)'}">${esc(s)}</span>` : '<span class="faint">—</span>';
const CAT_HELP = {
  set: 'Set by a person',
  suggested: 'Suggested from the error text',
  carried: 'Carried from the previous failure with the same error',
  ai: 'Suggested by AI for this error; not checked by a person'
};
/** A fail category as text; a suggestion or carried value is shown in italics with a question mark (AI ones tagged). */
const catText = (c) =>
  c && c.value
    ? `<span class="${c.source === 'set' ? '' : 'rh-sug'}" title="${esc(`${CAT_HELP[c.source] || ''}${c.why ? `: ${c.why}` : ''}`)}">${esc(c.value)}${c.source === 'set' ? '' : ' ?'}</span>${c.source === 'ai' ? ' <span class="rh-ai">AI</span>' : ''}`
    : '<span class="faint">not set</span>';
/** A drop-down of the fail categories; data attributes say what it sets. */
const catSelect = (list, current, attrs, first = 'not set') =>
  `<select class="rh-cat" ${attrs}><option value="">${esc(first)}</option>${list.map((c) => `<option ${c === current ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>`;
/** Local date and time, e.g. 2026-12-10 20:40. */
const when = (iso) => {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return iso ? String(iso).slice(0, 16) : '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
/** How long ago, e.g. 5 min ago, 3 h ago, 2 days ago. */
const ago = (iso) => {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const m = Math.round(ms / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
};
const dur = (s) => {
  if (s === null || s === undefined || !Number.isFinite(Number(s))) return '';
  const n = Number(s);
  if (n < 60) return `${n.toFixed(n < 10 ? 1 : 0)}s`;
  const m = Math.floor(n / 60);
  if (m < 60) return `${m}m ${String(Math.round(n % 60)).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};
const rate = (r) => (r === null || r === undefined ? '—' : `${r}%`);
const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Fill a rerun command template from the repo's config. */
const fillCmd = (tpl, o) => String(tpl || '').replace(/\{(run|module|tcs)\}/g, (_, k) => o[k] ?? '');
// With a list (the TCs still failing on this screen) the `some` template, as the dashboard's own Re-run uses.
const rerunCmd = (v, run, tcs) =>
  tcs?.length && v.commands?.rerunSome
    ? fillCmd(v.commands.rerunSome, { run, module: v.module, tcs: tcs.map(reEsc).join('|') })
    : fillCmd(v.commands?.rerunAll, { run, module: v.module });

// ---------------------------------------------------------------------------------------------------------------
// Rerun from the dashboard: the repo's rerunCommand runs as a dashboard job (live output, Stop), one at a time.
// ---------------------------------------------------------------------------------------------------------------

// A dashboard test run of this repo (a rerun or a module run) is running or about to start its next step.
const runBusy = () => !!S.v?.runJob && (S.v.runJob.status === 'running' || S.v.runJob.continuing);
const rerunBusy = () => S.v?.rerunJob?.status === 'running' || S.v?.cleanJob?.status === 'running' || runBusy();
const canRerun = (some) => !!(some ? S.v?.commands?.rerunSome : S.v?.commands?.rerunSome || S.v?.commands?.rerunAll);
/** A Re-run button; disabled while a rerun runs. `attrs` say what it re-runs (data-rerun, data-rerun-tcs). */
const rerunBtn = (attrs, text, cls = 'btn') =>
  `<button class="${cls}" ${rerunBusy() ? 'disabled title="A test run is running"' : ''} ${attrs}>${icon('play')}${text ? ` ${esc(text)}` : ''}</button>`;

function startRerun(runId, tcs, after) {
  const { v } = S;
  const run = v.runs.find((r) => r.id === runId);
  const n = tcs ? tcs.length : run?.failed || 0;
  // "All" sends the screen's list of what still fails, so the command shown is the one that runs.
  const cmd = rerunCmd(v, runId, tcs || run?.open);
  const m = modal(
    `Re-run ${n} TC(s)?`,
    `<p style="margin:0 0 10px">${tcs && tcs.length <= 6 ? `<b>${tcs.map(esc).join(', ')}</b>` : `The ${n} TC(s) still failing`} of the run from <b>${esc(when(run?.startedAt))}</b>${run?.label ? ` <span class="rh-tag">${esc(run.label)}</span>` : ''} run again in <b>${esc(S.repo)}</b>, on the environment set in that repo${run?.env ? ` (last time ${esc(run.env)})` : ''}. The result is recorded as a rerun of that run and shows here when it ends.</p>
    <div class="notice warn mb">${icon('warn')}<div class="small">One test run at a time: do not start other tests of this repo while it runs, a new login ends the other run's sessions.</div></div>
    <div class="small muted" style="margin-bottom:4px">Command</div><code class="mono small" style="display:block;white-space:pre-wrap;word-break:break-all;padding:8px 10px;border-radius:8px;background:var(--panel-2)">${esc(cmd)}</code>`,
    {
      okLabel: `Re-run ${n} TC(s)`,
      onOk: async () => {
        const job = await api('run-history/rerun', {
          body: { repo: S.repo, module: v.module, runId, tcs: tcs || undefined, confirmed: true }
        });
        S.h.showJob?.(job, true);
        after?.();
        toast('Rerun started');
        await reload();
      }
    }
  );
  return m;
}

/** While a rerun runs: check it every few seconds; when it ends, load the new results. */
function follow() {
  clearTimeout(S.poll);
  const j = S.v?.rerunJob;
  if (!j || j.status !== 'running') return;
  S.poll = setTimeout(async () => {
    if (!S.view?.isConnected || !S.view.querySelector('.rh-root') || S.v?.rerunJob?.id !== j.id) return;
    let now;
    try {
      now = (await api('jobs')).find((x) => x.id === j.id);
    } catch {
      return follow();
    }
    if (now?.status === 'running') {
      const el = S.view.querySelector('#rh-live-time');
      if (el) el.textContent = since(j.startedAt);
      return follow();
    }
    // The dock already says it ended; the banner says what was recorded.
    reload();
  }, 5000);
}

const since = (iso) => dur(Math.max(0, (Date.now() - Date.parse(iso)) / 1000)) || '0s';

/** The banner for the dashboard's rerun of this module: running, or just ended (until closed). */
function liveHtml(v) {
  const j = v.rerunJob;
  if (!j) return '';
  const run = v.runs.find((r) => r.id === j.runId);
  const what = `${j.count} TC(s) of the run from ${run ? when(run.startedAt) : j.runId}`;
  if (j.status === 'running')
    return `<div class="card rh-live" style="--c:var(--brand)"><span class="rh-pulse"></span><div class="t"><b>Re-running ${esc(what)}</b><br><span class="muted small">Running for <span id="rh-live-time">${esc(since(j.startedAt))}</span> · the page loads the results when it ends</span></div><button class="btn" data-job-open="${esc(j.id)}">${icon('terminal')} Show output</button><button class="btn danger" data-job-stop="${esc(j.id)}">${icon('stop')} Stop</button></div>`;
  const ended = Date.parse(j.endedAt || '');
  if (S.seen === j.id || !Number.isFinite(ended) || Date.now() - ended > 30 * 60_000) return '';
  // The recorded rerun (a rerun of that run that started after the job did), if the recorder wrote one.
  const rec = v.runs.find(
    (r) => r.type === 'rerun' && r.parent === j.runId && Date.parse(r.startedAt) >= Date.parse(j.startedAt) - 60_000
  );
  const c = rec
    ? rec.counts.Fail
      ? 'var(--warn)'
      : 'var(--ok)'
    : j.status === 'stopped'
      ? 'var(--faint)'
      : 'var(--bad)';
  const text = rec
    ? `Rerun ${rec.rerunNo} recorded: ${rec.counts.Pass} pass, ${rec.counts.Fail} fail${rec.counts.Flaky ? `, ${rec.counts.Flaky} flaky` : ''}`
    : j.status === 'stopped'
      ? 'Rerun stopped: nothing recorded'
      : 'Rerun ended without a recorded result: see the output';
  return `<div class="card rh-live" style="--c:${c}"><span class="rh-dot" style="--c:${c};width:10px;height:10px"></span><div class="t"><b>${esc(text)}</b> <span class="muted small">· ${esc(what)} · ended ${esc(ago(j.endedAt))}</span></div>${rec ? `<button class="btn ghost" data-open-run="${esc(rec.id)}">Details</button>` : ''}<button class="btn ghost" data-job-open="${esc(j.id)}">${icon('terminal')} Output</button><button class="icon-btn" data-live-x="${esc(j.id)}" title="Hide">${icon('x')}</button></div>`;
}

function bar(c) {
  const t = c.total || 1;
  return `<div class="rh-bar" title="${c.Pass} pass · ${c.Fail} fail · ${c.Flaky} flaky · ${c.Skipped} skipped">${['Pass', 'Flaky', 'Fail', 'Skipped'].map((s) => `<i style="width:${(c[s] / t) * 100}%;background:${COLOR[s]}"></i>`).join('')}</div>`;
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
    fr.onerror = () => reject(new Error('could not read the file'));
    fr.readAsDataURL(file);
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Pieces
// ---------------------------------------------------------------------------------------------------------------

/**
 * Pass rate per run as columns: each column splits the TCs that ran into pass, flaky and fail (Skipped left out,
 * as in the rate). The number on top is the final rate (after reruns), the dashed tick the first-run rate.
 */
function trendSvg(trend) {
  const W = 660;
  const H = 200;
  if (!trend.length) return '<div class="muted small">No runs yet.</div>';
  const L = 38;
  const R = W - 16;
  const slot = (R - L) / Math.max(trend.length, 6);
  const bw = Math.max(8, Math.min(46, slot * 0.62));
  const cx = (i) => L + slot * (i + 0.5);
  const y = (val) => H - 30 - (val / 100) * (H - 52);
  const grid = [0, 25, 50, 75, 100]
    .map(
      (g) =>
        `<line x1="${L}" x2="${R}" y1="${y(g)}" y2="${y(g)}" stroke="var(--line)" ${g % 50 ? 'stroke-dasharray="2 4"' : ''}/><text x="${L - 8}" y="${y(g) + 4}" font-size="10" text-anchor="end" fill="var(--faint)">${g}%</text>`
    )
    .join('');
  // Date under every column while they fit, otherwise under the first and the last.
  const every = slot >= 62;
  const xl = trend
    .map((t, i) =>
      every || i === 0 || i === trend.length - 1
        ? `<text x="${cx(i)}" y="${H - 10}" font-size="10" text-anchor="middle" fill="var(--faint)">${esc(when(t.at).slice(5, 11))}</text>`
        : ''
    )
    .join('');
  const cols = trend
    .map((t, i) => {
      const c = t.counts || {};
      const ran = (c.Pass || 0) + (c.Flaky || 0) + (c.Fail || 0);
      const x0 = cx(i) - bw / 2;
      let top = 100;
      const segs = ran
        ? ['Fail', 'Flaky', 'Pass']
            .map((s) => {
              const h = ((c[s] || 0) / ran) * 100;
              if (!h) return '';
              const r = `<rect x="${x0}" y="${y(top) + 1}" width="${bw}" height="${Math.max(0, y(top - h) - y(top) - 2)}" fill="${COLOR[s]}"/>`;
              top -= h;
              return r;
            })
            .join('')
        : `<rect x="${x0}" y="${y(100)}" width="${bw}" height="${y(0) - y(100)}" fill="var(--line)"/>`;
      const rate = t.finalRate ?? t.firstRate;
      const first =
        t.firstRate !== null && t.firstRate !== undefined && t.firstRate !== t.finalRate
          ? `<line x1="${x0 - 4}" x2="${x0 + bw + 4}" y1="${y(t.firstRate)}" y2="${y(t.firstRate)}" stroke="var(--text)" stroke-width="1.6" stroke-dasharray="3 2"/>`
          : '';
      // The newest run's rate always; the others while the columns are wide (the hover tip has every run's numbers).
      const newest = i === trend.length - 1;
      const val =
        rate === null || rate === undefined || !(every || newest)
          ? ''
          : `<text x="${cx(i)}" y="${y(100) - 6}" font-size="11" font-weight="${newest ? 700 : 600}" text-anchor="middle" fill="var(--text)">${esc(String(Math.round(rate * 10) / 10))}%</text>`;
      return `<g class="pt ${t.scope === 'partial' ? 'part' : ''}" data-pt="${i}"><rect class="hit" x="${cx(i) - slot / 2}" y="${y(100) - 20}" width="${slot}" height="${y(0) - y(100) + 20}" rx="6" fill="transparent"/><clipPath id="rh-c${i}"><rect x="${x0}" y="${y(100)}" width="${bw}" height="${y(0) - y(100) + 6}" rx="4"/></clipPath><g class="col" clip-path="url(#rh-c${i})">${segs}</g>${first}<rect class="rh-anchor" x="${cx(i)}" y="${y(100) - 18}" width="0" height="0"/>${val}</g>`;
    })
    .join('');
  return `<div class="rh-trend"><svg viewBox="0 0 ${W} ${H}" style="width:100%;display:block">${grid}${xl}${cols}</svg></div>
    <div class="legend" style="margin-top:6px"><span><i style="background:${COLOR.Pass}"></i>pass</span><span><i style="background:${COLOR.Flaky}"></i>flaky</span><span><i style="background:${COLOR.Fail}"></i>fail</span><span><i style="background:none;border-top:2px dashed var(--text);height:0;border-radius:0;width:12px"></i>first-run rate</span>${trend.some((t) => t.scope === 'partial') ? `<span><i style="background:${COLOR.Pass};opacity:.5"></i>partial run (its TCs only)</span>` : ''}<span class="faint">% = final pass rate after reruns${every ? '' : ' (newest run; hover a column for the others)'} · click a column for the run</span></div>`;
}

/** TC IDs as small status pills (the latest result's colour); long lists fold. */
function pills(ids, byId, max = 40) {
  if (!ids.length) return '<span class="faint small">None</span>';
  const one = (id) =>
    `<span class="rh-pill" data-tc="${esc(id)}" style="--c:${COLOR[byId.get(id)?.latest] || 'var(--faint)'}" title="${esc(byId.get(id)?.title || '')}">${esc(id)}</span>`;
  const more = ids.length - max;
  return `<div class="rh-pills">${ids.slice(0, max).map(one).join('')}${more > 0 ? `<button class="rh-fchip" data-more="${esc(ids.slice(max).join(','))}">+${more} more</button>` : ''}</div>`;
}

/** Errors grouped by message, with the fail category per group and a rerun command. */
function errorTable(v, groups, key) {
  S.groups[key] = groups;
  const cats = v.failCategories.length > 0;
  const cmd = !!v.commands?.rerunSome;
  if (!groups.length) return '<div class="muted small" style="padding:14px 20px">No failures.</div>';
  const seen = (s) =>
    s
      ? `<span class="rh-seen" title="Same error (numbers ignored) in the shown runs">since ${esc(when(s.firstAt).slice(0, 10))} · in ${s.runs} of ${s.since} run(s)</span>`
      : '';
  return `<div class="rh-scroll" style="max-height:none"><table class="mods rh-table"><thead><tr><th class="num">TCs</th><th>Error</th>${cats ? '<th>Fail category</th>' : ''}<th>TC</th><th></th></tr></thead><tbody>${groups
    .map((g, gi) => {
      const vals = [...new Set(g.cats)];
      const current = vals.length === 1 ? vals[0] : '';
      const sel = cats
        ? `<td>${catSelect(v.failCategories, current, `data-catgroup="${key}:${gi}"`, vals.length > 1 ? 'mixed: set all to…' : 'not set')}</td>`
        : '';
      const more = g.tcs.length - 12;
      return `<tr style="vertical-align:top"><td class="num"><b>${g.tcs.length}</b></td><td class="wrap small">${esc(g.error)}${seen(g.seen)}</td>${sel}<td class="wrap">${g.tcs
        .slice(0, 12)
        .map((id) => `<a class="rh-tc" data-tc="${esc(id)}">${esc(id)}</a>`)
        .join(
          ', '
        )}${more > 0 ? ` <span class="faint" title="${esc(g.tcs.slice(12).join(', '))}">+${more} more</span>` : ''}</td><td style="white-space:nowrap">${
        cmd
          ? `${rerunBtn(`data-rerun-group="${key}:${gi}" title="Re-run these ${g.tcs.length} TC(s)"`, '', 'btn sm')}<button class="icon-btn" data-cmd="${key}:${gi}" title="Copy the command, to run it in a terminal">${icon('terminal')}</button>`
          : ''
      }<button class="icon-btn" data-ai-group="${key}:${gi}" title="Triage with AI: reads the specs and says the likely cause (asks first, uses tokens)">${icon('bot')}</button></td></tr>`;
    })
    .join('')}</tbody></table></div>`;
}

/** Wire the category drop-downs and command buttons of error tables inside `root`. */
function bindErrors(root, after) {
  root.querySelectorAll('[data-catgroup]').forEach((s) => {
    s.onchange = () => {
      const [k, i] = s.dataset.catgroup.split(':');
      const g = S.groups[k]?.[Number(i)];
      if (g) saveCategory(g.runId, g.tcs, s.value, after);
    };
  });
  root.querySelectorAll('[data-cmd]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const [k, i] = b.dataset.cmd.split(':');
      const g = S.groups[k]?.[Number(i)];
      if (g) copy(rerunCmd(S.v, g.runId, g.tcs));
    };
  });
  root.querySelectorAll('[data-rerun-group]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const [k, i] = b.dataset.rerunGroup.split(':');
      const g = S.groups[k]?.[Number(i)];
      if (g) startRerun(g.runId, g.tcs, after);
    };
  });
  root.querySelectorAll('[data-ai-group]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const [k, i] = b.dataset.aiGroup.split(':');
      const g = S.groups[k]?.[Number(i)];
      if (g) startAi('triage', { runId: g.runId, key: g.key }, `${g.tcs.length} TC(s) failing with: ${g.error}`, after);
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// AI help (opt-in): a dashboard AI job, read-only in the repo. Asked first; one AI task at a time.
// ---------------------------------------------------------------------------------------------------------------

function startAi(kind, ask, what, after) {
  const { v } = S;
  const triage = kind === 'triage';
  modal(
    triage ? 'Triage with AI?' : 'Suggest fail categories with AI?',
    `<p style="margin:0 0 10px">${
      triage
        ? `Claude Code reads the specs, page objects and helpers of this error group in <b>${esc(S.repo)}</b> and says the likely cause, the evidence and a fail category.`
        : `Claude Code suggests a fail category for each error group of the latest run that has none yet (no pattern and no earlier choice), reading the specs in <b>${esc(S.repo)}</b> where needed.`
    } Read-only: no file is changed and no test runs.</p>
    <div class="small muted mb" style="word-break:break-word">${esc(what.length > 300 ? `${what.slice(0, 300)}…` : what)}</div>
    <div class="notice warn">${icon('warn')}<div class="small">Uses tokens and takes a few minutes. ${triage ? 'The answer shows in the task output; nothing is saved here.' : 'The suggestions are kept on this machine, marked <span class="rh-ai">AI</span>, until a person sets the category; a person\'s choice and the config\'s patterns always come first.'}</div></div>`,
    {
      okLabel: triage ? 'Triage with AI' : 'Suggest categories',
      onOk: async () => {
        const job = await api(`run-history/ai-${triage ? 'triage' : 'categories'}`, {
          body: { repo: S.repo, module: v.module, ...ask, confirmed: true }
        });
        S.h.showJob?.(job, true);
        after?.();
        toast(triage ? 'AI triage started' : 'AI category suggestions started');
        if (!triage) await reload();
      }
    }
  );
}

/** While the AI category job of this module runs: check it now and then; when it ends, load the suggestions. */
function followAi() {
  clearTimeout(S.aiPoll);
  const j = S.v?.aiJob;
  if (!j || j.status !== 'running') return;
  S.aiPoll = setTimeout(async () => {
    if (!S.view?.isConnected || !S.view.querySelector('.rh-root') || S.v?.aiJob?.id !== j.id) return;
    let now;
    try {
      now = (await api('jobs')).find((x) => x.id === j.id);
    } catch {
      return followAi();
    }
    if (now?.status === 'running') return followAi();
    reload();
  }, 6000);
}

function aiLiveHtml(v) {
  const j = v.aiJob;
  if (!j || j.status !== 'running') return '';
  return `<div class="card rh-live" style="--c:var(--brand)"><span class="rh-pulse"></span><div class="t"><b>AI is suggesting fail categories</b><br><span class="muted small">Running for ${esc(since(j.startedAt))} · the page loads the suggestions when it ends</span></div><button class="btn" data-ai-open>${icon('terminal')} Show output</button></div>`;
}

async function saveCategory(runId, tcs, value, after) {
  try {
    await api('run-history/category', { body: { repo: S.repo, module: S.v.module, runId, tcs, value } });
    toast(value ? `Fail category set for ${tcs.length} TC(s)` : `Fail category removed for ${tcs.length} TC(s)`);
    after?.();
    await reload();
  } catch (e) {
    toast(e.message);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------------------------------------------

function overviewHtml(v) {
  const l = v.latestRun;
  let out = '';
  if (!l) {
    out += `<div class="notice warn mb">${icon('warn')}<div>Every run is left out. Open <b>Runs</b> above and tick <b>In</b> on a run to show it again.</div></div>`;
  } else {
    // The latest run's numbers are in the strip above the tabs and its details in the top card.
    const cats =
      v.failCategories.length && l.final.Fail
        ? (() => {
            const top = Math.max(...l.categories.map(([, n]) => n), 1);
            return `<div class="card card-pad"><div class="row" style="justify-content:space-between;gap:8px"><h2 style="margin:0">Fail categories <span class="faint small" style="font-weight:400">${l.final.Fail} failure(s)</span></h2><a href="#" class="small" data-goto="attention">Set by error →</a></div>
        <div style="margin-top:10px">${l.categories
          .map(
            ([c, n]) =>
              `<button class="rh-hrow" data-catgo="${esc(c === '(not set)' ? 'none' : c)}" title="Show these TCs in the grid"><span class="small ${c === '(not set)' ? 'faint' : ''}">${esc(c)}</span><span class="rh-hbar"><i style="width:${(n / top) * 100}%;${c === '(not set)' ? 'background:var(--faint)' : ''}"></i></span><b>${n}</b></button>`
          )
          .join('')}</div></div>`;
          })()
        : '';
    const rt = v.slow?.runTime;
    const time =
      rt?.latest != null
        ? `<div class="card card-pad rh-rt"><div class="row" style="justify-content:space-between;gap:8px"><h2 style="margin:0">${icon('clock', 'style="width:15px;vertical-align:-2px"')} Run time</h2><a href="#" class="small" data-goto="runtime">Run time tab →</a></div>
        <div class="rh-rt-v">${esc(dur(rt.latest))}${rt.usual ? ` <span class="muted small">usual ${esc(dur(rt.usual))}</span>` : ''}</div>${v.slow.slower.length ? `<div class="small" style="color:var(--bad);font-weight:600">${v.slow.slower.length} TC(s) got slower</div>` : '<div class="faint small">No TC got slower against its usual time</div>'}</div>`
        : '';
    out += `<div class="rh-ov">
      <div class="card card-pad"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><h2 style="margin:0">Pass rate per run</h2><span class="row" style="gap:8px">${partialToggle(v)}<span class="faint small">last ${trendOf(v).length} run(s)</span></span></div><div style="margin-top:10px">${trendSvg(trendOf(v))}</div></div>
      <div class="rh-side">${cats}${time}</div>
    </div>`;
  }
  return out;
}

/** Run time tab: the full run time of the latest run, every run's time, the slowest and slower TCs, each TC's time. */
function runtimeHtml(v) {
  const l = v.latestRun;
  if (!l)
    return `<div class="notice warn">${icon('warn')}<div>Every run is left out. Open <b>Runs</b> above and tick <b>In</b> on a run to show it again.</div></div>`;
  const parents = v.runs.filter((r) => r.type === 'run');
  const rerunsOf = (id) => v.runs.filter((r) => r.type === 'rerun' && r.parent === id && r.include);
  const rerunTime = (id) => rerunsOf(id).reduce((n, r) => n + (r.durationS || 0), 0);
  const run = parents.find((r) => r.id === l.id);
  const rr = rerunsOf(l.id);
  const rrS = rerunTime(l.id);
  const ran = run.counts.total - run.counts.Skipped;
  const par = run.durationS && run.tcTimeS > run.durationS * 1.2 ? run.tcTimeS / run.durationS : null;
  const usual = v.slow?.runTime;
  const box = (label, value, sub) =>
    `<div class="rh-sc" style="cursor:default"><span class="l">${esc(label)}</span><span class="v">${esc(value || '—')}</span><span class="s" title="${sub.replace(/<[^>]+>/g, '')}">${sub}</span></div>`;
  const kpis = `<div class="card rh-strip">
    ${box('Run took', dur(run.durationS), `${esc(when(run.startedAt))} → ${esc(when(run.finishedAt).slice(11))}`)}
    ${box('Reruns', rr.length ? dur(rrS) : '0', `${rr.length} rerun(s)`)}
    ${box('With reruns', dur((run.durationS || 0) + rrS), 'run + reruns, no gaps')}
    ${box('Usual', usual?.usual ? dur(usual.usual) : '', usual?.usual ? `median of ${usual.runs} run(s) before` : 'needs earlier runs')}
    ${box('TC time (sum)', dur(run.tcTimeS), par ? `ran in parallel: about ${par.toFixed(1)} TCs at once` : 'TCs one after another')}
    ${box('Per TC', ran ? dur(run.tcTimeS / ran) : '', `average over ${ran} TC(s) that ran`)}
  </div>`;

  const runRows = [...parents]
    .reverse()
    .map((r) => {
      const n = r.counts.total - r.counts.Skipped;
      const rs = rerunTime(r.id);
      return `<tr class="${r.include ? '' : 'rh-off'}"><td><a href="#" data-open-run="${esc(r.id)}">${esc(when(r.startedAt))}</a>${r.id === l.id ? ' <span class="rh-tag">latest</span>' : ''}${r.scope === 'partial' ? ' <span class="rh-tag" style="color:var(--muted);background:var(--panel-2)">partial</span>' : ''}</td><td>${r.label ? `<span class="rh-tag">${esc(r.label)}</span>` : ''}</td><td>${esc(r.branch)}</td><td class="num"><b>${esc(dur(r.durationS))}</b></td><td class="num">${rerunsOf(r.id).length ? `${esc(dur(rs))} <span class="faint">(${rerunsOf(r.id).length})</span>` : ''}</td><td class="num">${esc(dur((r.durationS || 0) + rs))}</td><td class="num">${n}</td><td class="num">${esc(dur(r.tcTimeS))}</td><td class="num">${n ? esc(dur(r.tcTimeS / n)) : ''}</td></tr>`;
    })
    .join('');
  const runsTable = `<div class="card mb"><div class="card-head"><h2>Run times</h2><span class="muted small">Took = start to end of the run itself (wall time). TC time = the TCs' own times added up, all tries.</span></div>
    <div class="rh-scroll" style="max-height:320px"><table class="mods rh-table rh-pin"><thead><tr><th>Started</th><th>Label</th><th>Branch</th><th class="num">Took</th><th class="num">Reruns</th><th class="num">With reruns</th><th class="num">TCs ran</th><th class="num">TC time</th><th class="num">Per TC</th></tr></thead><tbody>${runRows}</tbody></table></div></div>`;

  const n = (st) => v.tcs.filter((t) => t.times.some((x) => x !== null) && (!st || lastFirst(t) === st)).length;
  return `${kpis}${runsTable}${slowHtml(v, true)}
    <div class="card"><div class="card-head"><h2>TC times</h2><span class="muted small">Each TC's time in the shown runs (first run, all tries; reruns not included), newest on the right. Usual = median of the earlier runs it passed in.</span></div>
      <div class="rh-tools" style="padding:12px 16px 0">
        <label class="rh-search">${icon('search')}<input id="rh-tq" placeholder="Search TC or title" value="${esc(ui.rtQ)}" autocomplete="off"></label>
        <span class="rh-fchips">${['', 'Pass', 'Fail', 'Flaky'].map((s) => `<button class="rh-fchip ${ui.rtSt === s ? 'on' : ''}" data-rtst="${s}" style="--c:${COLOR[s] || 'var(--brand)'}">${s || 'All'} <b>${n(s)}</b></button>`).join('')}</span>
        <select data-rts><option value="time" ${ui.rtSort === 'time' ? 'selected' : ''}>Slowest first</option><option value="change" ${ui.rtSort === 'change' ? 'selected' : ''}>Most slower than usual</option><option value="id" ${ui.rtSort === 'id' ? 'selected' : ''}>By TC</option></select>
      </div>
      <div id="rh-tresults">${tcTimesTable(v)}</div></div>`;
}

// "Show partial runs": the grid's columns and the Overview's trend with every included run, partial ones too. The
// server sends gridAll / trendAll / timelineAll only when there is a partial run to add; the TC numbers (passed,
// streak, flips), the latest run and Re-run stay on full runs either way.
const showPartial = (v) => !!(ui.partial && v.gridAll && v.trendAll);
const gridCols = (v) => (showPartial(v) ? v.gridAll : v.grid);
const cellsOf = (v, t) => (showPartial(v) ? t.timelineAll || [] : t.timeline);
const trendOf = (v) => (showPartial(v) ? v.trendAll : v.trend);
const partialToggle = (v) => {
  if (!v.gridAll) return '';
  const n = v.gridAll.length - v.grid.length;
  return `<button class="rh-fchip ${ui.partial ? 'on' : ''}" data-partial aria-pressed="${ui.partial}" title="Also show the ${n} partial run(s) (a few TCs or files, or stopped) as columns in the grid and the Overview. Passed, streak, flips, the latest run and Re-run still count full runs only.">Show partial runs <b>${n}</b></button>`;
};

/** First-run result of a TC in the latest shown run ('' when it was not in it). */
const lastFirst = (t) => t.timeline[t.timeline.length - 1]?.first || '';

function tcTimesTable(v) {
  const q = ui.rtQ.trim().toLowerCase();
  const now = (t) => t.times[t.times.length - 1];
  let rows = v.tcs.filter(
    (t) =>
      t.times.some((x) => x !== null) &&
      (!ui.rtSt || lastFirst(t) === ui.rtSt) &&
      (!q || `${t.id} ${t.title}`.toLowerCase().includes(q))
  );
  const change = (t) => (now(t) != null && t.usualTime ? now(t) - t.usualTime : -Infinity);
  if (ui.rtSort === 'time') rows = [...rows].sort((a, b) => (now(b) ?? -1) - (now(a) ?? -1));
  else if (ui.rtSort === 'change') rows = [...rows].sort((a, b) => change(b) - change(a));
  const max = Math.max(1, ...rows.map((t) => now(t) || 0));
  const cols = v.grid.map((g, i) => ({ ...g, i })).slice(-8);
  const total = rows.reduce((s, t) => s + (now(t) || 0), 0);
  const bare = (t) => t.title.replace(new RegExp(`^${reEsc(t.id)}\\s*[:\\-–]?\\s*`), '');
  const body = rows
    .map((t) => {
      const d = now(t);
      const ch = d != null && t.usualTime ? Math.round(((d - t.usualTime) / t.usualTime) * 100) : null;
      return `<tr class="click" data-tc="${esc(t.id)}"><td class="rh-sticky"><span class="rh-tc">${esc(t.id)}</span></td><td class="wrap small" title="${esc(t.title)}">${esc(bare(t).length > 80 ? `${bare(t).slice(0, 80)}…` : bare(t))}</td><td>${pill(lastFirst(t))}</td>
        <td class="num" style="min-width:120px"><span class="rh-tbar" style="--w:${d ? Math.max(2, (d / max) * 100) : 0}%"></span><b>${esc(dur(d))}</b></td>
        <td class="num small muted">${esc(dur(t.usualTime))}</td><td class="num small" style="color:${ch === null ? 'inherit' : ch >= 50 ? 'var(--bad)' : ch <= -30 ? 'var(--ok)' : 'var(--muted)'}">${ch === null ? '' : `${ch > 0 ? '+' : ''}${ch}%`}</td>
        ${cols.length > 1 ? cols.map((c) => `<td class="num small ${c.i === v.grid.length - 1 ? '' : 'muted'}">${esc(dur(t.times[c.i]))}</td>`).join('') : ''}</tr>`;
    })
    .join('');
  return `<div class="faint small" style="padding:8px 16px">${rows.length} TC(s) · ${esc(dur(total))} in the latest run together</div>
    <div class="rh-scroll" style="max-height:560px"><table class="mods rh-table"><thead><tr><th class="rh-sticky">TC</th><th>Title</th><th>Result</th><th class="num">Time</th><th class="num">Usual</th><th class="num" title="Time against the usual">Change</th>${cols.length > 1 ? cols.map((c) => `<th class="num" title="${esc(when(c.at))}${c.label ? ` · ${esc(c.label)}` : ''}">${esc(when(c.at).slice(5, 10))}</th>`).join('') : ''}</tr></thead><tbody>${body || '<tr><td colspan="6" class="muted">No TC matches.</td></tr>'}</tbody></table></div>`;
}

/** Run time of the latest run against the usual, its slowest TCs, and the TCs that got slower (first-run times). */
function slowHtml(v, inTab) {
  const s = v.slow;
  if (!s || (!s.slowest.length && s.runTime?.latest == null)) return '';
  const rt = s.runTime || {};
  const vs = rt.latest != null && rt.usual ? Math.round(((rt.latest - rt.usual) / rt.usual) * 100) : null;
  const head =
    rt.latest != null
      ? `<b>${esc(dur(rt.latest))}</b>${rt.usual ? ` <span class="muted">· usual ${esc(dur(rt.usual))} (median of ${rt.runs} run(s) before)${vs !== null && Math.abs(vs) >= 5 ? ` · <b style="color:${vs > 0 ? 'var(--bad)' : 'var(--ok)'}">${vs > 0 ? '+' : ''}${vs}%</b>` : ''}</span>` : ''}`
      : '<span class="faint">no end time recorded</span>';
  // Titles usually start with the TC ID: shown once.
  const bare = (t) => t.title.replace(new RegExp(`^${reEsc(t.id)}\\s*[:\\-–]?\\s*`), '');
  const row = (t, extra) =>
    `<tr class="click" data-tc="${esc(t.id)}"><td class="tc"><span class="rh-tc">${esc(t.id)}</span></td><td class="t small" title="${esc(t.title)}"><div>${esc(bare(t))}</div></td>${extra}</tr>`;
  const slowest = s.slowest.length
    ? `<table><colgroup><col style="width:112px"><col><col style="width:90px"><col style="width:76px"></colgroup><tbody>${s.slowest.map((t) => row(t, `<td class="st">${pill(t.status)}</td><td class="num"><b>${esc(dur(t.duration))}</b></td>`)).join('')}</tbody></table>`
    : '<div class="faint small">No TC times recorded.</div>';
  const slower = s.slower.length
    ? `<table><colgroup><col style="width:112px"><col><col style="width:70px"><col style="width:96px"><col style="width:60px"></colgroup><tbody>${s.slower.map((t) => row(t, `<td class="num"><b>${esc(dur(t.duration))}</b></td><td class="num small muted" title="Median of ${t.runs} earlier passing run(s)">usual ${esc(dur(t.usual))}</td><td class="num pct small" style="color:var(--bad)">+${Math.round(((t.duration - t.usual) / t.usual) * 100)}%</td>`)).join('')}</tbody></table>`
    : `<div class="faint small">None: no passing TC took ${s.rules.ratio}× its usual time and ${s.rules.minS}s more.</div>`;
  return `<div class="card card-pad mb"><div class="row" style="justify-content:space-between;flex-wrap:wrap;gap:8px">${inTab ? '<h2 style="margin:0">Slowest TCs</h2>' : `<h2 style="margin:0">${icon('clock', 'style="width:16px;vertical-align:-2px"')} Run time</h2><span class="small">Latest run ${head}</span>`}</div>
    <div class="rh-slow" style="margin-top:12px">
      <div><h3 style="margin:0 0 6px">Slowest 10 <span class="faint small" style="font-weight:400">latest run, all tries of each TC</span></h3>${slowest}</div>
      <div><h3 style="margin:0 0 6px">Got slower <span class="faint small" style="font-weight:400" title="Passed in ${s.rules.ratio}× its usual time (median of up to 10 earlier passing runs) and at least ${s.rules.minS}s more">against its usual time</span></h3>${slower}</div>
    </div></div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Compare any two runs, and the RCA sheet of a run
// ---------------------------------------------------------------------------------------------------------------

function openCompare() {
  const { v } = S;
  const parents = v.runs.filter((r) => r.type === 'run');
  if (parents.length < 2) return toast('Compare needs two runs');
  const byId = new Map(v.tcs.map((t) => [t.id, t]));
  const latest = v.latestRun?.id || parents[0].id;
  const before = v.trend.length > 1 ? v.trend[v.trend.length - 2].id : parents.find((r) => r.id !== latest)?.id;
  const optText = (r) =>
    [when(r.startedAt), r.label, r.scope === 'partial' ? 'partial' : '', r.include ? '' : 'left out']
      .filter(Boolean)
      .join(' · ');
  // Runs grouped by branch, newest first, so two branches or two labels are easy to pick.
  const branches = [...new Set(parents.map((r) => r.branch || '(no branch)'))];
  const options = (sel) =>
    branches
      .map(
        (b) =>
          `<optgroup label="${esc(b)}">${parents
            .filter((r) => (r.branch || '(no branch)') === b)
            .map((r) => `<option value="${esc(r.id)}" ${r.id === sel ? 'selected' : ''}>${esc(optText(r))}</option>`)
            .join('')}</optgroup>`
      )
      .join('');
  const m = modal(
    'Compare two runs',
    `<div class="rh-cmpsel"><label>Before<select id="rh-ca">${options(before)}</select></label><button class="icon-btn" id="rh-cswap" title="Swap">⇄</button><label>After<select id="rh-cb">${options(latest)}</select></label></div><div id="rh-cout"><div class="rh-skel" style="height:120px"></div></div>`,
    { wide: true, foot: false }
  );
  const out = m.el.querySelector('#rh-cout');
  const box = (label, ids, col) =>
    `<details ${ids.length ? '' : 'class="rh-off"'} style="--c:${col}"><summary><b>${ids.length}</b><span>${label}</span></summary>${ids.length ? pills(ids, byId, 200) : ''}</details>`;
  const side = (x, name) =>
    `<div class="card card-pad" style="box-shadow:none"><div class="faint small">${name}</div><b>${esc(when(x.at))}</b>${x.label ? ` <span class="rh-tag">${esc(x.label)}</span>` : ''}<div class="small muted">${x.branch ? `${esc(x.branch)}${x.commit ? ` @ ${esc(x.commit)}` : ''} · ` : ''}${x.counts.Pass} pass · ${x.counts.Fail} fail · ${x.counts.Flaky} flaky · <b>${esc(rate(x.finalRate))}</b></div></div>`;
  const load = async () => {
    const a = m.el.querySelector('#rh-ca').value;
    const b = m.el.querySelector('#rh-cb').value;
    if (a === b) return (out.innerHTML = '<div class="muted small">Pick two different runs.</div>');
    out.innerHTML = '<div class="rh-skel" style="height:120px"></div>';
    try {
      const d = await api(
        `run-history/compare?repo=${encodeURIComponent(S.repo)}&module=${encodeURIComponent(v.module)}&a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`
      );
      const delta =
        d.a.finalRate != null && d.b.finalRate != null ? Math.round((d.b.finalRate - d.a.finalRate) * 10) / 10 : null;
      out.innerHTML = `<div class="grid mb" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px">${side(d.a, 'Before (older)')}${side(d.b, 'After (newer)')}</div>
        ${delta !== null ? `<div class="small mb">Final pass rate <b style="color:${delta > 0 ? 'var(--ok)' : delta < 0 ? 'var(--bad)' : 'inherit'}">${delta > 0 ? '+' : ''}${delta} pts</b></div>` : ''}
        <div class="rh-cmp">${box('fixed', d.fixed, 'var(--ok)')}${box('new failures', d.broke, 'var(--bad)')}${box('still failing', d.still, 'var(--warn)')}${box('new TCs', d.added, 'var(--brand)')}${box('not in the newer run', d.gone, 'var(--faint)')}</div>`;
    } catch (e) {
      out.innerHTML = `<div class="notice bad">${icon('warn')}<div>${esc(e.message)}</div></div>`;
    }
  };
  m.el.querySelector('#rh-ca').onchange = load;
  m.el.querySelector('#rh-cb').onchange = load;
  m.el.querySelector('#rh-cswap').onclick = () => {
    const a = m.el.querySelector('#rh-ca');
    const b = m.el.querySelector('#rh-cb');
    [a.value, b.value] = [b.value, a.value];
    load();
  };
  out.onclick = (e) => {
    const tc = e.target.closest('[data-tc]');
    if (tc) return showTc(byId.get(tc.dataset.tc));
    const more = e.target.closest('[data-more]');
    if (more) more.replaceWith(...pillNodes(more.dataset.more.split(','), byId));
  };
  load();
}

/** Download the team's RCA sheet (CSV) of one run. */
async function downloadRca(runId) {
  try {
    const d = await api(
      `run-history/rca?repo=${encodeURIComponent(S.repo)}&module=${encodeURIComponent(S.v.module)}&run=${encodeURIComponent(runId)}`
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([d.csv], { type: 'text/csv' }));
    a.download = d.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(
      `${d.name}: ${d.failed} failed TC(s)${d.notSet ? `, ${d.notSet} without a category (listed as Not categorised)` : ''}`
    );
  } catch (e) {
    toast(e.message);
  }
}

/** The runs, folded by default: the summary line shows the count, what is left out and the last results. */
function runsHtml(v) {
  const parents = v.runs.filter((r) => r.type === 'run');
  const off = v.runs.filter((r) => !r.include).length;
  const last = v.runs.find((r) => r.include) || v.runs[0];
  const spark = (v.trend.length < 3 ? [] : v.trend)
    .slice(-14)
    .map((t) => {
      const val = t.finalRate ?? 0;
      return `<i style="height:${Math.max(3, Math.round((val / 100) * 22))}px;--c:${val >= 90 ? 'var(--ok)' : val >= 60 ? 'var(--warn)' : 'var(--bad)'}" title="${esc(when(t.at))} · ${esc(rate(t.finalRate))}"></i>`;
    })
    .join('');
  const rr = canRerun();
  return `<details class="card rh-runs" id="rh-runs" ${S.runsOpen ? 'open' : ''}><summary>
    <span class="chev">${icon('chev', 'style="width:16px;height:16px"')}</span><h2>Runs</h2>
    <span class="rh-count">${parents.length} run(s)${v.runs.length > parents.length ? ` · ${v.runs.length - parents.length} rerun(s)` : ''}</span>
    ${off ? `<span class="rh-count" style="background:var(--warn-soft);color:var(--warn)" title="Left out of the trend, grid and copy">${off} left out</span>` : ''}
    ${last ? `<span class="muted small">newest ${esc(when(last.startedAt))} · ${esc(ago(last.startedAt))}</span>` : ''}
    <span class="spacer"></span>${spark ? `<span class="rh-spark" title="Final pass rate of the last ${Math.min(14, v.trend.length)} run(s)">${spark}</span>` : ''}
    <span class="faint small">${S.runsOpen ? 'Hide' : 'Show'}</span></summary>
    <div class="hint">Click a run for its details. Untick a run's box to leave it out of the trend, grid and copy (its file stays); the box in the header does every run.${rr ? ` ${icon('play', 'style="width:11px;vertical-align:-1px"')} re-runs what still fails in that run.` : ''}</div>
    <div class="rh-scroll" style="max-height:420px"><table class="mods rh-table rh-pin2"><thead><tr><th><input type="checkbox" id="rh-inc-all" aria-label="Include every run" title="In: include every run of this module, or leave them all out" ${v.runs.length && v.runs.every((r) => r.include) ? 'checked' : ''}></th><th>Started</th><th>Label</th><th>Branch</th><th>Runner</th><th style="width:90px">Result</th><th class="num" title="TCs run in this run (a rerun: the TCs it re-ran)">TCs</th><th class="num">Pass</th><th class="num">Fail</th><th class="num">Flaky</th><th class="num">First</th><th class="num">Final</th><th class="num" title="Failed TCs with a fail category">Cat.</th><th class="num" title="Wall time of the run (start to end)">Took</th>${rr || v.rcaSheet || v.reportIds?.length ? '<th class="rh-act"></th>' : ''}</tr></thead><tbody>
    ${v.runs
      .map(
        (r) => `<tr class="click ${r.include ? '' : 'rh-off'}" data-run="${esc(r.id)}">
        <td><input type="checkbox" data-inc="${esc(r.id)}" ${r.include ? 'checked' : ''} ${r.excludedByParent ? 'disabled title="Its original run is left out"' : 'title="Include this run"'}></td>
        <td title="${esc(r.id)} · ${esc(ago(r.startedAt))}">${r.type === 'rerun' ? `<span class="muted" style="padding-left:14px">↳ rerun ${r.rerunNo}${r.parentFound ? '' : ' (original run not found)'}</span> <span class="faint small">${esc(when(r.startedAt).slice(5))}</span>` : `<b style="font-weight:600">${esc(when(r.startedAt))}</b>`}${r.runStatus !== 'complete' ? ` <span class="rh-tag" style="color:var(--warn);background:var(--warn-soft)">${esc(r.runStatus)}</span>` : ''}${r.type === 'run' && r.scope === 'partial' ? ' <span class="rh-tag" style="color:var(--muted);background:var(--panel-2)" title="Part of the module (a few TCs or files, or stopped): not the latest run or a trend point; its results still count as the newest result of its TCs">partial</span>' : ''}</td>
        <td>${r.label ? `<span class="rh-tag">${esc(r.label)}</span>` : ''} <a href="#" data-label="${esc(r.id)}" title="Edit the label">${icon('edit', 'style="width:12px;vertical-align:-1px"')}</a></td>
        <td>${esc(r.branch)}</td><td>${esc(r.runner)}</td><td>${bar(r.counts)}</td>
        <td class="num" title="${r.counts.Skipped ? `${r.counts.Skipped} skipped` : ''}"><b style="font-weight:600">${r.counts.total}</b></td><td class="num">${r.counts.Pass}</td><td class="num">${r.counts.Fail}</td><td class="num">${r.counts.Flaky}</td>
        <td class="num">${r.type === 'run' ? rate(r.firstRate) : ''}</td><td class="num"><b>${r.type === 'run' ? rate(r.finalRate) : ''}</b></td>
        <td class="num">${r.type === 'run' && r.failed ? `${r.categorised}/${r.failed}` : ''}</td><td class="num small">${esc(dur(r.durationS))}</td>${
          rr || v.rcaSheet || v.reportIds?.length
            ? `<td class="rh-act">${rr && r.type === 'run' && r.include && r.failed ? rerunBtn(`data-rerun="${esc(r.id)}" title="Re-run the ${r.failed} TC(s) still failing in this run"`, '', 'icon-btn rh-rr') : ''}${v.rcaSheet && r.type === 'run' ? `<button class="icon-btn" data-rca="${esc(r.id)}" title="Download the RCA sheet of this run (CSV, the team layout)">${icon('download')}</button>` : ''}${hasReport(r.id) ? reportLink(r.id) : ''}</td>`
            : ''
        }</tr>`
      )
      .join('')}</tbody></table></div></details>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Run module: a recorded run of a module started here (run-module.mjs builds and checks it from the repo's config).

const RUN_FORM = {
  module: '',
  mode: '',
  label: '',
  grep: '',
  grepInvert: '',
  project: '',
  headed: false,
  accounts: 0,
  sweep: true,
  env: [],
  switches: null,
  before: null,
  retries: '',
  reruns: 0,
  allure: false
};

/** A parallel run whose branch's scripts/run-parallel.mts lacks a run-history hook ('stop' or 'progress'). */
const runnerLacks = (j, hook) => j.mode === 'parallel' && !!j.hooks && !j.hooks[hook];

/** Why a parallel run has no live counts or no gentle stop: its runner predates the hooks (other branches have them). */
function noHooksNote(j) {
  const miss = [
    runnerLacks(j, 'progress') && 'live counts',
    runnerLacks(j, 'stop') && '“Stop after current tests”'
  ].filter(Boolean);
  if (!miss.length) return '';
  return `<div class="notice warn no-x" style="margin-top:8px">${icon('warn')}<div class="small">No ${miss.join(' and no ')} for this run: this branch’s <code>scripts/run-parallel.mts</code> has no run-history hooks (the branches with them have <code>KCT_EXTRA_REPORTERS</code> and <code>KCT_STOP_FILE</code> in it). The run goes to the end and is recorded then; Stop now ends it at once and records nothing. A single-runner run has both.</div></div>`;
}

/** The banner of the module run: running (step, time, usual time, stops) or just ended (until closed). */
function runLiveHtml(v) {
  const j = v.runJob;
  if (!j) return '';
  const going = j.status === 'running' || j.continuing;
  if (!going && S.seenRun === j.id) return '';
  if (!going && Date.now() - Date.parse(j.endedAt || j.startedAt) > 6 * 3600_000) return '';
  const what = `${esc(j.module)}${j.mode === 'parallel' ? ' · parallel' : ''}${j.runLabel ? ` · <span class="rh-tag">${esc(j.runLabel)}</span>` : ''}`;
  const out = `<button class="btn ghost" data-run-out>${icon('terminal')} Output</button>`;
  if (going) {
    const usual = j.lastFull?.durationS;
    const step = j.keeping
      ? 'keeping the report…'
      : j.continuing
        ? 'starting the next step…'
        : j.step
          ? esc(j.step.label)
          : '';
    // Stop after current tests needs the repo's stop command while the recorded run goes; before it, not starting it is enough.
    // A parallel run whose runner has no stop hook goes to the end once it runs: then only Stop now is left.
    const noSoft = runnerLacks(j, 'stop') && j.step?.kind !== 'before' && !j.continuing;
    const soft =
      !j.stopAsked && !j.stopNow && !noSoft && (v.commands?.stop || j.step?.kind === 'before' || j.continuing);
    return `<div class="card rh-live rh-prog" style="--c:var(--brand)"><div class="rh-prog-head"><span class="rh-dot rh-pulse" style="--c:var(--brand);width:10px;height:10px"></span><div class="t"><b>Running ${what}</b> <span class="muted small">· ${step} · <span id="rh-run-time">${esc(since(j.startedAt))}</span>${usual ? ` · the last full run took ${esc(dur(usual))}` : ''}${j.stopNow ? ' · <b>stopping now</b>: the processes are ending, nothing is recorded' : j.stopAsked && j.continuing ? ' · <b>stop asked</b>: no further step starts' : j.stopAsked ? ' · <b>stop asked</b>: the running tests finish, nothing new starts' : ''}</span></div>
      ${out}${!soft ? '' : `<button class="btn" data-run-soft title="The TCs running now finish and are recorded; a TC that starts while they finish is interrupted (its clean-up runs), and no later step runs. Recorded as a partial run.">${icon('pause')} Stop after current tests</button>`}${j.stopNow ? '' : `<button class="btn ghost" data-run-stop="${esc(j.id)}" title="Ends the processes at once: not recorded, and the tests' own clean-up does not run">${icon('stop')} Stop now</button>`}</div><div id="rh-prog-body">${progressHtml(j)}</div></div>`;
  }
  const rec = j.runId ? v.runs?.find((r) => r.id === j.runId) : null;
  const ok = j.status === 'done' || j.status === 'issues';
  const c = ok && rec ? 'var(--ok)' : 'var(--warn)';
  const text = rec
    ? `Run recorded: ${rec.counts.Pass} pass, ${rec.counts.Fail} fail${rec.counts.Flaky ? `, ${rec.counts.Flaky} flaky` : ''}${j.rerunNo ? ` · ${j.rerunNo} automatic rerun(s)` : ''}`
    : j.runId
      ? 'Run recorded (another module is shown)'
      : j.stopped
        ? 'Run stopped: not recorded'
        : 'Run ended: nothing recorded (see the output)';
  return `<div class="card rh-live" style="--c:${c}"><span class="rh-dot" style="--c:${c};width:10px;height:10px"></span><div class="t"><b>${esc(text)}</b> <span class="muted small">· ${what} · ended ${esc(ago(j.endedAt))}</span></div>${rec ? `<button class="btn ghost" data-open-run="${esc(rec.id)}">Details</button>` : ''}${rec && hasReport(rec.id) ? reportLink(rec.id, 'Report', 'btn ghost') : ''}${out}<button class="icon-btn" data-run-x="${esc(j.id)}" title="Hide">${icon('x')}</button></div>`;
}

const PROG_KINDS = [
  ['passed', 'passed', 'var(--ok)'],
  ['flaky', 'flaky', 'var(--warn)'],
  ['failed', 'failed', 'var(--bad)'],
  ['skipped', 'skipped', 'var(--faint)'],
  ['interrupted', 'interrupted', 'color-mix(in srgb,var(--faint) 55%,transparent)']
];
const PHASE_NAMES = { admin: 'admin', web: 'website', mixed: 'admin + website' };

/** A bar of finished TCs by result (2px apart), on a track for what is still to run. */
function progBar(c, total, small) {
  const seg = PROG_KINDS.filter(([k]) => c[k])
    .map(([k, , col]) => `<i style="--k:${col};width:${Math.min(100, (c[k] / total) * 100).toFixed(2)}%"></i>`)
    .join('');
  return `<div class="rh-pbar${small ? ' sm' : ''}" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${c.done}" aria-label="${c.done} of ${total} TCs finished">${seg}</div>`;
}

/**
 * The live counts of the module run: TCs finished of all, by result, and (parallel) each shard's phases. From the
 * files the recorder writes while it runs (progress.cjs, plan.json), polled every few seconds; the output (terminal)
 * stays in the drawer.
 */
function progressHtml(j) {
  const p = j.progress;
  // Before the run starts (a step before it) the counts are not due yet either way.
  const warn = j.step?.kind === 'before' ? '' : noHooksNote(j);
  if (!p && warn) return warn;
  if (!p) {
    const msg =
      j.step?.kind === 'before'
        ? 'The counts show once the run starts.'
        : j.continuing
          ? 'Starting the next step…'
          : `Starting: the counts show when the first TCs start${j.mode === 'parallel' ? ' (the parallel runner checks the accounts first)' : ''}.`;
    return `<div class="rh-prog-note">${esc(msg)}</div>`;
  }
  const by = Object.fromEntries(p.procs.map((x) => [x.name, x]));
  const phases = p.plan
    ? [
        ...p.plan.shards.flatMap((s) => s.phases.map((ph) => ({ ...ph, shard: s.idx }))),
        ...(p.plan.mixed?.tests ? [{ ...p.plan.mixed, shard: p.plan.mixed.idx }] : [])
      ]
    : [];
  const sizeOf = (ph) => (by[ph.name] ? by[ph.name].total : ph.tests);
  const c = { done: 0 };
  for (const [k] of PROG_KINDS) c[k] = p.procs.reduce((n, x) => n + x[k], 0);
  c.done = p.procs.reduce((n, x) => n + x.done, 0);
  const total = Math.max(
    c.done,
    p.plan ? phases.reduce((n, ph) => n + sizeOf(ph), 0) : p.procs.reduce((n, x) => n + x.total, 0),
    1
  );
  const pct = Math.floor((c.done / total) * 100);
  const keys = PROG_KINDS.filter(([k]) => c[k] || k === 'passed' || k === 'failed')
    .map(([k, label, col]) => `<span class="rh-k" style="--k:${col}"><i></i><b>${c[k]}</b> ${label}</span>`)
    .join('');
  let html = `<div class="rh-prog-sum"><span><span class="big">${c.done}</span> of ${total} TCs finished</span>${keys}<span class="pct">${pct}%</span></div>${progBar(c, total)}`;
  const nowOf = (list) => list.flatMap((x) => (x && !x.ended ? x.running : []));
  if (p.plan) {
    const rows = [
      ...p.plan.shards.map((s) => ({
        label: `Shard ${s.idx}`,
        sub: s.account ? `account ${s.account}` : '',
        phases: s.phases
      })),
      ...(p.plan.mixed
        ? [
            {
              label: 'Mixed',
              sub: 'runs last',
              phases: p.plan.mixed.tests ? [{ ...p.plan.mixed }] : [],
              cannotRun: p.plan.mixed.cannotRun
            }
          ]
        : [])
    ];
    html += `<div class="rh-shards">${rows
      .map((r) => {
        const procs = r.phases.map((ph) => by[ph.name]);
        const rc = { done: 0 };
        for (const [k] of PROG_KINDS) rc[k] = procs.reduce((n, x) => n + (x?.[k] || 0), 0);
        rc.done = procs.reduce((n, x) => n + (x?.done || 0), 0);
        const rt = Math.max(
          rc.done,
          r.phases.reduce((n, ph) => n + sizeOf(ph), 0),
          1
        );
        const chips = r.phases
          .map((ph) => {
            const x = by[ph.name];
            const state = !x ? 'wait' : x.ended ? 'end' : 'run';
            const mark =
              state === 'wait'
                ? 'waiting'
                : state === 'run'
                  ? '▶'
                  : x.interrupted || x.status === 'interrupted'
                    ? 'stopped'
                    : '✓';
            return `<span class="rh-ph ${state}" title="${esc(PHASE_NAMES[ph.phase] || ph.phase)} files of this shard, one Playwright process">${esc(PHASE_NAMES[ph.phase] || ph.phase)} ${x ? x.done : 0}/${sizeOf(ph)}${x?.failed ? ` <span class="f">${x.failed} ✗</span>` : ''} <span class="faint">${mark}</span></span>`;
          })
          .join('');
        const now = nowOf(procs);
        const extra = r.cannotRun ? `<span class="faint">${r.cannotRun} cannot run (need two accounts)</span>` : '';
        return `<div class="nm">${esc(r.label)}${r.sub ? ` <small>· ${esc(r.sub)}</small>` : ''}</div><div class="rh-phs">${chips || '<span class="faint">no TCs</span>'}${extra}</div>${r.phases.length ? progBar(rc, rt, true) : '<span></span>'}<div class="rh-now" title="${esc(now.join('\n'))}">${now.length ? `Now: ${esc(now.join(' · '))}` : ''}</div>`;
      })
      .join('')}</div>`;
    if (!p.procs.length)
      html += `<div class="rh-prog-note">${p.plan.sweep ? 'Sweeping leftovers of earlier runs, then the shards start.' : 'The shards are starting.'}</div>`;
  } else {
    const now = nowOf(p.procs);
    if (now.length)
      html += `<div class="rh-prog-note rh-now" title="${esc(now.join('\n'))}">Now: ${esc(now.join(' · '))}</div>`;
  }
  return html + warn;
}

/**
 * While the module run runs: tick its time; when a step ends, load the screen again (new results, next step). Between
 * steps (continuing) only the small progress answer is polled: the whole screen loads again once the next step starts.
 */
function followRun() {
  clearTimeout(S.runPoll);
  const j = S.v?.runJob;
  if (!j || !(j.status === 'running' || j.continuing)) return;
  S.runPoll = setTimeout(
    async () => {
      if (!S.view?.isConnected || !S.view.querySelector('.rh-root') || S.v?.runJob?.id !== j.id) return;
      let now;
      try {
        now = (await api(`run-history/run/progress?repo=${encodeURIComponent(S.repo)}`)).runJob;
      } catch {
        return followRun();
      }
      if (now?.id === j.id && now.status === 'running' && !now.continuing && (now.turns || 0) === (j.turns || 0)) {
        const el = S.view.querySelector('#rh-run-time');
        if (el) el.textContent = since(j.startedAt);
        const body = S.view.querySelector('#rh-prog-body');
        if (body) body.innerHTML = progressHtml(now);
        S.v.runJob = { ...j, progress: now.progress, stopAsked: now.stopAsked, stopNow: now.stopNow };
        return followRun();
      }
      // Still between the same steps (keeping the report, or about to start the next one): nothing new to show yet.
      if (
        now?.id === j.id &&
        j.continuing &&
        now.continuing &&
        !!now.keeping === !!j.keeping &&
        !!now.stopAsked === !!j.stopAsked &&
        (now.turns || 0) === (j.turns || 0)
      ) {
        const el = S.view.querySelector('#rh-run-time');
        if (el) el.textContent = since(j.startedAt);
        return followRun();
      }
      reload();
    },
    j.continuing ? 2000 : 3000
  );
}

async function stopAfterCurrent(btn) {
  if (
    !confirm(
      'Stop after the current tests? The TCs running now finish and are recorded. A TC that starts while they finish is interrupted (its clean-up still runs), and no later step (automatic rerun) runs. The run is recorded as partial.'
    )
  )
    return;
  btn.disabled = true;
  try {
    const r = await api('run-history/run/stop-after', { body: { repo: S.repo } });
    toast(r.message || 'Stop asked');
  } catch (e) {
    toast(e.message);
  }
  reload();
}

/** The Run module dialog: options from the repo, a preview of what runs, presets; Start runs it as a dashboard job. */
async function openRunModule() {
  const m = modal('Run a module, recorded', '<div class="rh-skel" style="height:420px"></div>', {
    wide: true,
    foot: false
  });
  let o;
  try {
    o = await api(`run-history/run-options?repo=${encodeURIComponent(S.repo)}`);
  } catch (e) {
    o = { error: e.message };
  }
  const body = m.el.querySelector('.modal-body');
  if (o.error) {
    body.innerHTML = `<div class="notice bad">${icon('warn')}<div>${esc(o.error)}</div></div>`;
    return;
  }
  o.switches = Array.isArray(o.switches) ? o.switches : [];
  const modes = Object.keys(o.modes).filter((k) => !o.modes[k].error);
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem('aikit.runModule') || '{}')[S.repo] || {};
  } catch {
    /* no storage */
  }
  const f = {
    ...RUN_FORM,
    ...saved,
    module: S.v.module && o.modules.some((x) => x.id === S.v.module) ? S.v.module : o.modules[0]?.id || ''
  };
  if (!modes.includes(f.mode)) f.mode = modes.includes('parallel') ? 'parallel' : modes[0];
  if (!Array.isArray(f.before)) f.before = o.before.filter((b) => b.on).map((b) => b.id);
  // Only steps the repo still has (a kept choice or preset can name one it no longer has; the server refuses those).
  const knownBefore = () =>
    (f.before = (Array.isArray(f.before) ? f.before : []).filter((id) => o.before.some((b) => b.id === id)));
  knownBefore();
  // Checkboxes (runCommand.switches): the ticked ids. A kept choice or preset from before the checkbox has no list but
  // may set its name as a variable (QA_POST_MODERNIZATION=true): that value ticks it or not, and the variable goes.
  const knownSwitches = (list) => {
    const env = Array.isArray(f.env) ? f.env : [];
    let on = Array.isArray(list) ? list.map(String) : o.switches.filter((s) => s.on).map((s) => s.id);
    if (!Array.isArray(list))
      for (const s of o.switches) {
        const kept = env.find(([n]) => n === s.env);
        if (kept)
          on =
            String(kept[1]).trim().toLowerCase() === String(s.onValue).trim().toLowerCase()
              ? [...on, s.id]
              : on.filter((x) => x !== s.id);
      }
    f.switches = [...new Set(on)].filter((id) => o.switches.some((s) => s.id === id));
    f.env = env.filter(([n]) => o.envNames.includes(n));
  };
  if (!Array.isArray(f.env)) f.env = [];
  knownSwitches(f.switches);
  const can = (k) => o.modes[f.mode]?.options?.includes(k);
  const mod = () => o.modules.find((x) => x.id === f.module);
  const usedNames = () => new Set(f.env.map(([n]) => n));
  const optionList = (list, cur, first = '') =>
    `${first ? `<option value="">${esc(first)}</option>` : ''}${list.map((x) => `<option ${String(x) === String(cur) ? 'selected' : ''}>${esc(x)}</option>`).join('')}`;
  // A checkbox drawn as a switch; `attrs` say what it sets (an id or data attributes the change handler reads).
  const toggle = (attrs, on, label, help = '', tag = '', cls = '') =>
    `<label class="rh-tg ${cls}"><input type="checkbox" ${attrs} ${on ? 'checked' : ''}><span class="sw"></span><span class="tx">${label}${help ? `<small>${help}</small>` : ''}${tag ? `<span class="tag">${esc(tag)}</span>` : ''}</span></label>`;
  const head = (ic, title, sub = '', aside = '') =>
    `<div class="rh-rm-h"><span class="n">${icon(ic)}</span><div><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</div>${aside ? `<div class="aside">${aside}</div>` : ''}</div>`;

  // TCs: the count in the code on the branch checked out (the last full run's count when the server has none).
  // Meta: the last full run, else the last run of any scope (a filtered run is partial), else none yet.
  const modTile = (x) => {
    const lf = x.lastFull;
    const lr = x.lastRun && (!lf || Date.parse(x.lastRun.at) > Date.parse(lf.at)) ? x.lastRun : null;
    const meta = lf
      ? `Last full run ${esc(ago(lf.at) || when(lf.at))}${lf.durationS ? ` · took ${esc(dur(lf.durationS))}` : ''}`
      : lr
        ? `Last run ${esc(ago(lr.at) || when(lr.at))} · ${lr.scope === 'full' ? 'full' : 'partial'}`
        : 'No run recorded yet';
    const tcs = Number.isInteger(x.tcs) ? x.tcs : lf?.total || 0;
    const chips = [
      tcs
        ? [`${tcs} TCs`, `TC IDs in tests/${x.id} on the branch checked out`]
        : Number.isInteger(x.tcs)
          ? ['No TCs on this branch', `No TC IDs in tests/${x.id} on the branch checked out`]
          : null,
      lr && lr.scope !== 'full' && lr.total
        ? [`${lr.total} in last run`, `The last run was partial (filtered): ${lr.total} TCs, ${when(lr.at)}`]
        : null,
      (lf || lr)?.env ? [(lf || lr).env, 'Environment of that run'] : null
    ].filter(Boolean);
    const tip = [
      x.id,
      lf ? `last full run ${when(lf.at)}${lf.total ? ` (${lf.total} TCs)` : ''}` : '',
      lr ? `last run ${when(lr.at)} (${lr.scope}${lr.total ? `, ${lr.total} TCs` : ''})` : ''
    ]
      .filter(Boolean)
      .join(' · ');
    return `<button type="button" class="rh-rm-mod ${x.id === f.module ? 'on' : ''}" data-mod="${esc(x.id)}" aria-pressed="${x.id === f.module}" title="${esc(tip)}"><span class="t">${esc(x.title)}</span><span class="m">${meta}</span>${chips.length ? `<span class="c">${chips.map(([c, t]) => `<span title="${esc(t)}">${esc(c)}</span>`).join('')}</span>` : ''}</button>`;
  };
  // Filter examples from the picked module's own TC IDs (a range, a few, one); a click puts one in the field.
  const rangeRe = (lo, hi, w) => {
    const pad = (n) => String(n).padStart(w, '0');
    const part = (head, a, b) => `${head}${a === b ? a : `[${a}-${b}]`}`;
    const out = [];
    for (let n = lo; n <= hi;) {
      const dec = Math.floor(n / 10);
      const end = Math.min(hi, dec * 10 + 9);
      if (n % 10 === 0 && end === dec * 10 + 9 && w >= 2) {
        let last = dec;
        while ((last + 1) * 10 + 9 <= hi && Math.floor((last + 1) / 10) === Math.floor(dec / 10)) last++;
        out.push(`${part(pad(dec * 10).slice(0, -2), dec % 10, last % 10)}\\d`);
        n = last * 10 + 10;
      } else {
        out.push(part(pad(n).slice(0, -1), n % 10, end % 10));
        n = end + 1;
      }
    }
    return out.length === 1 ? out[0] : `(${out.join('|')})`;
  };
  const esc4re = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const examples = () => {
    const t = mod()?.tcSample;
    if (!t || !t.prefix || !(t.max >= t.min)) return [];
    const p = esc4re(t.prefix);
    const pad = (n) => String(n).padStart(t.width, '0');
    const lo = t.min;
    const hi = Math.min(t.max, lo + 19);
    const out = [];
    if (hi > lo) out.push([`Range ${t.prefix}${pad(lo)} to ${pad(hi)}`, `${p}${rangeRe(lo, hi, t.width)}\\b`]);
    if (t.some.length > 1) out.push([`Some TCs: ${t.some.join(', ')}`, `\\b(${t.some.map(esc4re).join('|')})\\b`]);
    out.push([`One TC: ${t.some[0]}`, `${esc4re(t.some[0])}\\b`]);
    return out;
  };
  // This branch's parallel runner predates the run-history hooks: said on the Parallel card before the run starts.
  const noHooksTag = () => {
    const h = o.modes.parallel?.hooks;
    const miss = h ? [!h.progress && 'live counts', !h.stop && 'stop after current tests'].filter(Boolean) : [];
    return miss.length
      ? `<small class="rh-rm-nohook" title="This branch’s scripts/run-parallel.mts has no run-history hooks (KCT_EXTRA_REPORTERS, KCT_STOP_FILE; other branches have them): the run goes to the end and is recorded then, and Stop now records nothing.">${icon('warn')} No ${miss.join(' or ')} on this branch</small>`
      : '';
  };
  const modeCard = (k) =>
    `<button type="button" class="rh-rm-mode ${f.mode === k ? 'on' : ''}" data-mode="${k}" role="radio" aria-checked="${f.mode === k}"><span class="ic">${icon(k === 'parallel' ? 'users' : 'play')}</span><span class="tx"><b>${k === 'parallel' ? 'Parallel' : 'Single runner'}</b><small>${k === 'parallel' ? 'One account per shard; the repo’s parallel runner splits the tests.' : 'One Playwright process with the repo’s own workers.'}</small>${k === 'parallel' ? noHooksTag() : ''}</span><span class="rd" aria-hidden="true"></span></button>`;
  const envRows = () =>
    f.env
      .map(
        ([n, val], i) =>
          `<div class="rh-rm-env"><select data-envname="${i}">${o.envNames
            .filter((x) => x === n || !usedNames().has(x))
            .map((x) => `<option ${x === n ? 'selected' : ''}>${esc(x)}</option>`)
            .join(
              ''
            )}</select><input data-envval="${i}" value="${esc(val)}" placeholder="value for this run" autocomplete="off" spellcheck="false"><button class="icon-btn" data-envdel="${i}" title="Remove">${icon('x')}</button></div>`
      )
      .join('');
  // The chips in the footer: what this run is, at a glance (kept up to date without redrawing the form).
  const summary = () => {
    const chips = [
      [mod()?.title || f.module, 'b'],
      [f.mode === 'parallel' ? 'Parallel' : 'Single runner', '']
    ];
    for (const s of o.switches) if (f.switches.includes(s.id)) chips.push([s.label, 'b']);
    if (
      (can('grep') && String(f.grep || '').trim()) ||
      (can('grepInvert') && String(f.grepInvert || '').trim()) ||
      (can('project') && f.project)
    )
      chips.push(['Partial (filtered)', 'w']);
    if (can('headed') && f.headed) chips.push(['Headed', '']);
    if (can('accounts') && Number(f.accounts) > 0) chips.push([`${f.accounts} account(s)`, '']);
    if (f.retries !== '' && f.retries != null)
      chips.push([Number(f.retries) ? `${f.retries} retr${Number(f.retries) === 1 ? 'y' : 'ies'}` : 'No retries', '']);
    if (f.env.some(([n]) => n)) chips.push([`${f.env.filter(([n]) => n).length} variable(s)`, '']);
    if (Number(f.reruns) > 0) chips.push([`Up to ${f.reruns} rerun(s)`, '']);
    if (f.allure) chips.push(['Allure', '']);
    return chips.map(([t, c]) => `<span class="${c}">${esc(t)}</span>`).join('');
  };
  const draw = () => {
    const runToggles = [
      ...o.switches.map((s) =>
        toggle(
          `data-switch="${esc(s.id)}"`,
          f.switches.includes(s.id),
          esc(s.label),
          esc(s.help),
          `${s.env}=${f.switches.includes(s.id) ? s.onValue : (s.offValue ?? '(.env)')}`,
          'key'
        )
      ),
      can('noSweep')
        ? toggle(
            'id="rm-sweep"',
            f.sweep,
            'Clean up leftover test data first',
            'The module’s sweep spec, when it has one (runtime records older than QA_SWEEP_MIN_AGE_HOURS)'
          )
        : '',
      can('headed') ? toggle('id="rm-headed"', f.headed, 'Headed', 'Show the browsers on this machine') : ''
    ].filter(Boolean);
    body.innerHTML = `<div class="rh-rm">
      <div class="rh-rm-top">
        <p class="rh-rm-lead"><span class="ic">${icon('play')}</span><span><b>Recorded run, live in the dashboard</b>The repo’s recorder runs it as a dashboard job: live output, one test run at a time, recorded in Run history with its report under Reports. It checks the base URL host first and refuses one that does not look like a test environment.</span></p>
        <div class="rh-rm-presets"><span class="lb">Preset</span><div class="row"><select id="rm-preset" aria-label="Preset" title="Fill the form from a saved set of choices">${optionList(Object.keys(o.presets), '', Object.keys(o.presets).length ? '— pick one —' : '— none saved —')}</select><button class="icon-btn" id="rm-psave" title="Save these choices as a preset…" aria-label="Save as preset">${icon('save')}</button><button class="icon-btn" id="rm-pdel" title="Delete the picked preset" aria-label="Delete preset">${icon('trash')}</button></div></div>
      </div>
      <section class="rh-rm-sec">
        ${head('folder', 'Module', `${o.modules.length} in this repo · a new tests/&lt;folder&gt; with TCs shows up by itself`)}
        <div class="rh-rm-mods">${o.modules.map(modTile).join('')}</div>
      </section>
      <section class="rh-rm-sec">
        ${head('settings', 'How it runs', 'Runner, label and the checkboxes this repo offers')}
        <div class="rh-rm-run">
          <div class="rh-rm-modes" role="radiogroup" aria-label="Runner">${modes.map(modeCard).join('')}</div>
          <div class="rh-rm-fields">
            <label class="field">Label<input id="rm-label" maxlength="120" value="${esc(f.label)}" placeholder="e.g. nightly, after FE drop 42"><span class="rh-hint">Shown with the run in Run history</span></label>
            ${o.retries ? `<label class="field">Retries per failed TC<select id="rm-retries"><option value="" ${f.retries === '' || f.retries == null ? 'selected' : ''}>Default (${o.retries.default}, run-history .env)</option>${Array.from({ length: o.retries.max + 1 }, (_, n) => `<option value="${n}" ${String(f.retries) === String(n) ? 'selected' : ''}>${n}${n ? '' : ': a failure is final'}</option>`).join('')}</select><span class="rh-hint" title="This run and its automatic reruns. A TC that passes only on a retry is recorded as Flaky; with 0 a failure is final and nothing is Flaky.">Passes only on a retry = Flaky</span></label>` : ''}
            ${can('accounts') ? `<label class="field">Accounts (shards)<select id="rm-accounts">${[0, 1, 2, 3, 4].map((n) => `<option value="${n}" ${Number(f.accounts) === n ? 'selected' : ''}>${n ? n : 'Auto: every ready account'}</option>`).join('')}</select><span class="rh-hint">One shard per account</span></label>` : ''}
          </div>
        </div>
        ${runToggles.length ? `<div class="rh-rm-tgs">${runToggles.join('')}</div>` : ''}
      </section>
      <div class="rh-rm-cols">
        <section class="rh-rm-sec">
          ${head('search', 'Which TCs', 'Leave empty for the whole module')}
          ${can('project') && o.projects.length ? `<label class="field">Project<select id="rm-project">${optionList(o.projects, f.project, 'Every project')}</select></label>` : ''}
          ${
            can('grep')
              ? `<label class="field">Only TCs matching (regular expression)<input id="rm-grep" value="${esc(f.grep)}" placeholder="${esc(examples()[0]?.[1] || 'e.g. TC-SET-0(4|5)\\d')}" spellcheck="false"></label>${
                  examples().length
                    ? `<div class="rh-rm-ex"><span>Examples from this module’s TC IDs (click one to use it):</span>${examples()
                        .map(
                          ([l, re]) =>
                            `<button type="button" data-ex="${esc(re)}" title="${esc(l)}">${esc(l.split(':')[0].replace(/ \S+ to .*$/, ''))}<code>${esc(re)}</code></button>`
                        )
                        .join('')}</div>`
                    : ''
                }`
              : ''
          }
          ${can('grepInvert') ? `<label class="field">Leave out TCs matching<input id="rm-grepinv" value="${esc(f.grepInvert)}" placeholder="${esc(examples().at(-1)?.[1] ? `e.g. ${examples().at(-1)[1]}` : 'e.g. @slow')}" spellcheck="false"></label>` : ''}
          <span class="rh-hint">A filter or a project makes the run <b>partial</b>: its results count as the newest result of its TCs, but it does not become the module’s latest full run.</span>
        </section>
        <section class="rh-rm-sec">
          ${head('check', 'Before and after', 'Checks first, reruns and extras when it ends')}
          ${o.before.length ? `<div class="rh-rm-sub">Before the run</div>${o.before.map((b) => toggle(`data-before="${esc(b.id)}"`, f.before.includes(b.id), esc(b.label), esc(b.help))).join('')}` : ''}
          ${o.reruns || o.allure ? '<div class="rh-rm-sub">After the run</div>' : ''}
          ${o.reruns ? `<label class="field">Re-run what still fails<select id="rm-reruns">${[0, 1, 2, 3].map((n) => `<option value="${n}" ${Number(f.reruns) === n ? 'selected' : ''}>${n ? `up to ${n} time(s)` : 'No'}</option>`).join('')}</select><span class="rh-hint">Each one is recorded as a rerun of this run, like Re-run on this screen; it stops when nothing fails.</span></label>` : ''}
          ${o.allure ? toggle('id="rm-allure"', f.allure, 'Keep the Allure results too', 'Raw results as a zip with the report (no screenshots, videos or traces); view with npx allure serve (Java 17+)') : ''}
        </section>
      </div>
      <section class="rh-rm-sec">
        ${head(
          'lock',
          'Environment for this run',
          `This run only; <b>.env is not changed</b>. Only names from ${esc('.env.example')} that are not secrets: passwords, tokens, MFA answers, emails, logins and links always come from .env and are never shown.`,
          f.env.length < 30
            ? `<select id="rm-envadd" style="width:auto">${optionList(
                o.envNames.filter((x) => !usedNames().has(x)),
                '',
                '+ Add variable…'
              )}</select>`
            : ''
        )}
        ${f.env.length ? `<div id="rm-env" style="display:flex;flex-direction:column;gap:6px">${envRows()}</div>` : '<span class="rh-hint">No variables: the run uses the repo’s .env as it is.</span>'}
      </section>
      <div class="rh-rm-term"><div class="bar"><i></i><i></i><i></i><span>What runs</span><button type="button" id="rm-copy" title="Copy the commands">${icon('copy')} Copy</button></div><pre class="rh-rm-cmd" id="rm-cmd">…</pre></div>
      <div class="rh-rm-foot"><div class="rh-rm-sum" id="rm-sum">${summary()}</div><span class="note" id="rm-note"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="rm-go" disabled>${icon('play')} Start recorded run</button></div>
    </div>`;
    preview();
  };
  // Only what the picked runner takes (a choice kept from the other runner is not sent).
  const bodyOf = () => {
    const b = {
      repo: S.repo,
      module: f.module,
      mode: f.mode,
      label: f.label,
      env: Object.fromEntries(f.env.filter(([n]) => n)),
      before: f.before,
      reruns: f.reruns,
      allure: f.allure
    };
    if (o.retries && f.retries !== '' && f.retries != null) b.retries = Number(f.retries);
    if (o.switches.length) b.switches = f.switches;
    if (can('grep')) b.grep = f.grep;
    if (can('grepInvert')) b.grepInvert = f.grepInvert;
    if (can('project')) b.project = f.project;
    if (can('headed')) b.headed = f.headed;
    if (can('accounts')) b.accounts = f.accounts;
    if (can('noSweep')) b.sweep = f.sweep;
    return b;
  };
  let seq = 0;
  let timer;
  const preview = () => {
    const sum = body.querySelector('#rm-sum');
    if (sum) sum.innerHTML = summary();
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const my = ++seq;
      const cmd = body.querySelector('#rm-cmd');
      const go = body.querySelector('#rm-go');
      const note = body.querySelector('#rm-note');
      try {
        const r = await api('run-history/run', { body: { ...bodyOf(), preview: true } });
        if (my !== seq || !cmd) return;
        cmd.textContent = [
          ...r.steps.map((x, i) => `${i + 1}. ${x.label}\n   ${x.shown}`),
          r.reruns ? `then up to ${r.reruns} automatic rerun(s) of what still fails` : '',
          r.shownEnv ? `env for this run: ${r.shownEnv}` : ''
        ]
          .filter(Boolean)
          .join('\n');
        note.className = 'note';
        note.textContent = `${r.filtered ? 'Partial run (filtered). ' : ''}One test run at a time: Re-run and other runs wait until it ends.`;
        go.disabled = rerunBusy();
        if (rerunBusy()) note.textContent = 'A test run is running in this repo: wait for it or stop it.';
      } catch (e) {
        if (my !== seq || !cmd) return;
        cmd.textContent = '—';
        note.className = 'err';
        note.textContent = e.message;
        go.disabled = true;
      }
    }, 250);
  };
  const remember = () => {
    try {
      const all = JSON.parse(localStorage.getItem('aikit.runModule') || '{}');
      all[S.repo] = { ...f, module: undefined };
      localStorage.setItem('aikit.runModule', JSON.stringify(all));
    } catch {
      /* no storage */
    }
  };
  body.onclick = async (e) => {
    const t = e.target;
    let el;
    if ((el = t.closest('[data-mod]'))) return ((f.module = el.dataset.mod), draw());
    if ((el = t.closest('[data-mode]'))) return ((f.mode = el.dataset.mode), draw());
    if ((el = t.closest('[data-envdel]'))) return (f.env.splice(Number(el.dataset.envdel), 1), draw());
    if (t.closest('[data-close]')) return m.close();
    if (t.closest('#rm-copy')) return copy(body.querySelector('#rm-cmd')?.textContent || '');
    if ((el = t.closest('[data-ex]'))) {
      f.grep = el.dataset.ex;
      const input = body.querySelector('#rm-grep');
      if (input) ((input.value = f.grep), input.focus());
      return preview();
    }
    if (t.closest('#rm-psave')) {
      const name = prompt(
        'Name of the preset (e.g. Full parallel nightly):',
        body.querySelector('#rm-preset').value || ''
      );
      if (!name) return;
      try {
        const r = await api('run-history/presets/save', { body: { repo: S.repo, name, options: bodyOf() } });
        o.presets = r.presets;
        toast(`Preset "${name}" saved`);
        draw();
        body.querySelector('#rm-preset').value = name;
      } catch (err) {
        toast(err.message);
      }
      return;
    }
    if (t.closest('#rm-pdel')) {
      const name = body.querySelector('#rm-preset').value;
      if (!name || !confirm(`Delete the preset "${name}"?`)) return;
      try {
        o.presets = (await api('run-history/presets/delete', { body: { repo: S.repo, name } })).presets;
        draw();
      } catch (err) {
        toast(err.message);
      }
      return;
    }
    if ((el = t.closest('#rm-go'))) {
      el.disabled = true;
      try {
        const job = await api('run-history/run', { body: { ...bodyOf(), confirmed: true } });
        remember();
        m.close();
        S.seenRun = '';
        // The live counts are on the page (the card above the tabs); the output stays one click away (Output), so the
        // drawer does not cover the card.
        toast(`Run of ${job.module} started: live counts on the page, Output shows the terminal`);
        await reload();
      } catch (err) {
        const note = body.querySelector('#rm-note');
        note.className = 'err';
        note.textContent = err.message;
        el.disabled = false;
      }
    }
  };
  body.onchange = (e) => {
    const t = e.target;
    if (t.id === 'rm-preset') {
      const pr = o.presets[t.value];
      if (!pr) return;
      Object.assign(f, RUN_FORM, { before: o.before.filter((b) => b.on).map((b) => b.id) }, pr, {
        env: Object.entries(pr.env || {})
      });
      knownBefore();
      knownSwitches(pr.switches);
      if (!o.modules.some((x) => x.id === f.module)) f.module = o.modules[0]?.id || '';
      if (!modes.includes(f.mode)) f.mode = modes[0];
      draw();
      body.querySelector('#rm-preset').value = t.value;
      return;
    }
    if (t.id === 'rm-envadd')
      return (
        t.value && f.env.push([t.value, '']),
        draw(),
        body.querySelector(`[data-envval="${f.env.length - 1}"]`)?.focus()
      );
    if (t.dataset.envname) return ((f.env[Number(t.dataset.envname)][0] = t.value), draw());
    // A checkbox's tag shows the value it sets, so it is redrawn.
    if (t.dataset.switch)
      return (
        (f.switches = t.checked
          ? [...new Set([...f.switches, t.dataset.switch])]
          : f.switches.filter((x) => x !== t.dataset.switch)),
        draw()
      );
    if (t.dataset.before)
      f.before = t.checked
        ? [...new Set([...f.before, t.dataset.before])]
        : f.before.filter((x) => x !== t.dataset.before);
    if (t.id === 'rm-accounts') f.accounts = Number(t.value);
    if (t.id === 'rm-reruns') f.reruns = Number(t.value);
    if (t.id === 'rm-retries') f.retries = t.value === '' ? '' : Number(t.value);
    if (t.id === 'rm-project') f.project = t.value;
    if (t.id === 'rm-sweep') f.sweep = t.checked;
    if (t.id === 'rm-headed') f.headed = t.checked;
    if (t.id === 'rm-allure') f.allure = t.checked;
    preview();
  };
  body.oninput = (e) => {
    const t = e.target;
    if (t.id === 'rm-label') f.label = t.value;
    else if (t.id === 'rm-grep') f.grep = t.value;
    else if (t.id === 'rm-grepinv') f.grepInvert = t.value;
    else if (t.dataset.envval) f.env[Number(t.dataset.envval)][1] = t.value;
    else return;
    preview();
  };
  draw();
}

// ---------------------------------------------------------------------------------------------------------------
// Reports: HTML-only copies of the Playwright reports of recorded runs, kept by the dashboard (see run-reports.mjs).

const size = (b) =>
  !b
    ? '—'
    : b >= 1e9
      ? `${(b / 1e9).toFixed(1)} GB`
      : b >= 1e6
        ? `${(b / 1e6).toFixed(1)} MB`
        : `${Math.max(1, Math.round(b / 1e3))} KB`;
const reportUrl = (id) => `/rh-report/${encodeURIComponent(S.repo)}/${encodeURIComponent(id)}/`;
const zipUrl = (id) => `/api/run-history/reports/zip?repo=${encodeURIComponent(S.repo)}&id=${encodeURIComponent(id)}`;
const hasReport = (id) => !!S.v?.reportIds?.includes(id);
/** An Open link to a kept report (a new tab). */
const reportLink = (id, text = '', cls = 'icon-btn rh-rr-rep') =>
  `<a class="${cls}" href="${reportUrl(id)}" target="_blank" rel="noopener" data-rep-open title="Open the HTML report of this run (no screenshots, videos or traces)">${icon('file')}${text ? ` ${esc(text)}` : ''}</a>`;

/**
 * Load the Reports list. The first time per minute it also takes the reports of new recorded runs from the repo's
 * report folders (a run from a terminal leaves its report there only until the next run overwrites it).
 */
async function loadReports(force = false) {
  const { repo } = S;
  const old = S.rep?.repo === repo ? S.rep : null;
  if (old?.busy || (!force && old?.d && Date.now() - old.at < 60_000)) return;
  S.rep = { ...(old || {}), repo, busy: true, error: '' };
  if (ui.tab === 'reports') paintBody();
  let d;
  try {
    d = await api('run-history/reports/sync', { body: { repo } });
  } catch (e) {
    // busy off for that repo's list even when another repo is shown now (else its next visit never loads).
    if (S.rep?.repo === repo) S.rep = { ...S.rep, busy: false, at: Date.now(), error: e.message };
    if (S.repo === repo && ui.tab === 'reports') paintBody();
    return;
  }
  // Another repo now: this answer is not shown (the next visit loads that repo again). Screen left: keep the list.
  if (S.repo !== repo) {
    if (S.rep?.repo === repo) S.rep = { ...S.rep, busy: false };
    return;
  }
  S.rep = { repo, at: Date.now(), d, busy: false };
  if (!S.view?.querySelector('.rh-root')) return;
  gotReports(d);
  if (d.added?.length) toast(`Kept the HTML report of ${d.added.length} run(s)`);
}

/** A new list from the server: remember it and redraw what shows it (the tab, its count, the Runs links). */
function gotReports(d) {
  const before = (S.v.reportIds || []).join();
  S.rep = { ...S.rep, d, busy: false };
  S.v.reportIds = d.reports.map((r) => r.id);
  if (before !== S.v.reportIds.join() && S.v.runs?.length) return draw();
  if (ui.tab === 'reports') paintBody();
}

async function reportAction(path, body, done) {
  const { repo } = S;
  try {
    const d = await api(path, { body: { repo, ...body } });
    // Another repo is shown now: its list stays as it is (this one loads again on its next visit).
    if (S.repo !== repo || S.rep?.repo !== repo) {
      if (S.rep?.repo === repo) S.rep = { ...S.rep, at: 0 };
      return;
    }
    gotReports(d);
    if (d.pruned?.length) toast(`Removed ${d.pruned.length} older report(s) past the keep limit`);
    else if (done) toast(done);
  } catch (e) {
    toast(e.message);
  }
}

function reportsHtml(v) {
  const R = S.rep?.repo === S.repo ? S.rep : null;
  if (!R?.d) {
    if (R?.error) return `<div class="notice bad">${icon('warn')}<div>${esc(R.error)}</div></div>`;
    return '<div class="card card-pad"><div class="muted small" style="margin-bottom:10px">Looking for the reports of recorded runs…</div><div class="rh-skel" style="height:160px"></div></div>';
  }
  const { d } = R;
  // A later Check for new that failed: say so above the list it kept.
  const failed = R.error
    ? `<div class="notice bad mb">${icon('warn')}<div>Could not check for new reports: ${esc(R.error)}</div></div>`
    : '';
  const mine = d.reports.filter((r) => r.module === v.module);
  const list = ui.repAll ? d.reports : mine;
  const unpinned = mine.filter((r) => !r.pinned).length;
  const pinned = mine.length - unpinned;
  const runTag = (r) =>
    [
      r.type === 'rerun'
        ? `<span class="rh-tag" style="color:var(--muted);background:var(--panel-2)">rerun ${r.rerunNo || ''}</span>`
        : '',
      r.runStatus && r.runStatus !== 'complete'
        ? `<span class="rh-tag" style="color:var(--warn);background:var(--warn-soft)">${esc(r.runStatus)}</span>`
        : '',
      r.type !== 'rerun' && r.scope === 'partial'
        ? '<span class="rh-tag" style="color:var(--muted);background:var(--panel-2)">partial</span>'
        : '',
      r.include
        ? ''
        : '<span class="rh-tag" style="color:var(--faint);background:var(--panel-2)" title="Left out in Run history">left out</span>',
      r.runFound
        ? ''
        : '<span class="rh-tag" style="color:var(--faint);background:var(--panel-2)" title="Its run file is no longer in the repo; the report stays until removed">run gone</span>',
      r.pinned ? '<span class="rh-tag" title="Kept on top of the newest reports">pinned</span>' : ''
    ].join(' ');
  const anySkipped = list.some((r) => r.report?.stats?.skipped);
  // One column per result, numbers right-aligned under their heading; a fail or flaky count stands out, a zero is faint.
  const repCount = (n, k) =>
    `<td class="num rh-rep-num${n ? '' : ' zero'}"${n && (k === 'Fail' || k === 'Flaky') ? ` style="color:${COLOR[k]}"` : ''}>${n}</td>`;
  const repHead = (k) =>
    `<th class="num rh-rep-nh" title="${k} TCs, as the report counts them"><i style="background:${COLOR[k]}"></i>${k}</th>`;
  const rows = list
    .map((r) => {
      const st = r.report?.stats || {};
      const c = {
        Pass: st.expected || 0,
        Fail: st.unexpected || 0,
        Flaky: st.flaky || 0,
        Skipped: st.skipped || 0,
        total: st.total || 0
      };
      const from = r.bytesBefore ? ` title="The report in the repo was ${esc(size(r.bytesBefore))}"` : '';
      return `<tr class="${r.include ? '' : 'rh-off'}">
        <td title="${esc(r.id)}${r.branch ? ` · ${esc(r.branch)}` : ''}"><a href="${reportUrl(r.id)}" target="_blank" rel="noopener" data-rep-open><b style="font-weight:600">${esc(when(r.startedAt))}</b></a> <span class="faint small">${esc(ago(r.startedAt))}</span> ${runTag(r)}${r.label ? `<div class="rh-rep-lbl"><span class="rh-tag">${esc(r.label)}</span></div>` : ''}</td>
        ${ui.repAll ? `<td>${esc(r.moduleTitle || r.module)}</td>` : ''}
        <td>${bar(c)}</td>
        ${repCount(c.Pass, 'Pass')}${repCount(c.Fail, 'Fail')}${repCount(c.Flaky, 'Flaky')}${anySkipped ? repCount(c.Skipped, 'Skipped') : ''}
        <td class="num small">${esc(dur((r.report?.duration || 0) / 1000))}</td>
        <td class="num small"${from}>${esc(size(r.bytes))}</td>
        <td><span class="rh-rep-acts">
          <a class="btn sm" href="${reportUrl(r.id)}" target="_blank" rel="noopener" data-rep-open>${icon('ext')} Open</a>
          <a class="icon-btn" href="${zipUrl(r.id)}" download title="Download the report as a zip (open index.html from it)">${icon('download')}</a>${
            r.allure
              ? `<a class="btn ghost sm" href="/api/run-history/reports/allure?repo=${encodeURIComponent(S.repo)}&id=${encodeURIComponent(r.id)}" download title="The run's raw Allure results (${r.allure.files} file(s), no screenshots, videos or traces). View: npx allure serve <unzipped folder> (Java 17+)">Allure</a>`
              : ''
          }
          <button class="icon-btn ${r.pinned ? 'on' : ''}" data-rep-pin="${esc(r.id)}" data-on="${r.pinned ? '1' : ''}" title="${r.pinned ? 'Pinned: kept on top of the newest reports. Click to unpin' : 'Pin: keep it on top of the newest reports'}">${icon('lock')}</button>
          <button class="icon-btn rh-del" data-rep-del="${esc(r.id)}" title="Remove this report">${icon('trash')}</button>
        </span></td></tr>`;
    })
    .join('');
  const skipped = (d.skipped || []).length
    ? `<details class="small muted" style="margin-top:10px"><summary>${d.skipped.length} report folder(s) could not be read</summary><ul style="margin:6px 0 0;padding-left:18px">${d.skipped.map((x) => `<li><span class="rh-rep-src">${esc(x.folder)}</span>: ${esc(x.why)}</li>`).join('')}</ul></details>`
    : '';
  const empty = `<div class="muted small" style="padding:18px 4px">${
    d.reports.length && !ui.repAll
      ? `No report kept for ${esc(v.module)} yet; ${d.reports.length} for other modules (<a href="#" data-rep-all="1">show all modules</a>).`
      : 'No report kept yet.'
  } A run's report is kept when the dashboard finds it in the repo's report folders (<span class="rh-rep-src">${d.folders.map(esc).join(', ')}</span>) and it started during a recorded run. A report that is only in playwright-report is replaced by the next run, so open this tab after such a run to keep it.</div>`;
  return `${failed}<div class="card card-pad rh-rep">
    <div class="rh-rep-head"><div><h2>Run reports</h2><div class="muted small" style="margin-top:4px;max-width:720px">The Playwright HTML report of each recorded run: every test, step, error and log, without screenshots, videos or traces, so a report is a few MB. Open shows it here; the zip opens anywhere (index.html).</div></div>
      <div class="rh-rep-keep"><label for="rh-rep-keep">Keep the newest</label><select id="rh-rep-keep">${d.keepChoices.map((n) => `<option ${n === d.keep ? 'selected' : ''}>${n}</option>`).join('')}</select><span>reports per module</span>
      <button class="btn ghost sm" id="rh-rep-check" ${R.busy ? 'disabled' : ''} title="Look for the reports of new recorded runs in the repo">${icon('refresh')} ${R.busy ? 'Looking…' : 'Check for new'}</button></div></div>
    <div class="rh-rep-use"><span><b>${d.reports.length}</b> report(s) · <b>${esc(size(d.totalBytes))}</b></span><span>${esc(v.module)}: ${unpinned} of ${d.keep} kept${pinned ? ` + ${pinned} pinned` : ''}; older ones are removed as new runs of the module come in.</span><span class="spacer"></span>
      <span class="rh-fchips"><button class="rh-fchip ${ui.repAll ? '' : 'on'}" data-rep-all="">${esc(v.module)} <b>${mine.length}</b></button><button class="rh-fchip ${ui.repAll ? 'on' : ''}" data-rep-all="1">All modules <b>${d.reports.length}</b></button></span></div>
    ${list.length ? `<div class="rh-scroll" style="max-height:none"><table class="mods rh-table rh-pin"><thead><tr><th>Run started</th>${ui.repAll ? '<th>Module</th>' : ''}<th style="width:90px">Result</th>${repHead('Pass')}${repHead('Fail')}${repHead('Flaky')}${anySkipped ? repHead('Skipped') : ''}<th class="num" title="Test time in the report">Took</th><th class="num">Size</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : empty}
    ${skipped}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Clean up: the repo's own sweepers remove leftover test data (run-clean.mjs). Always a dry run first; removing needs
// a second click, on a preview of the same choices from the last half hour.

/** The form: modules ticked, age limit, account; kept per repo. */
function cleanForm() {
  let all = {};
  try {
    all = JSON.parse(localStorage.getItem('aikit.cleanUp') || '{}');
  } catch {}
  return { modules: null, minAge: 6, account: 1, ...(all[S.repo] || {}) };
}
function keepCleanForm(f) {
  try {
    const all = JSON.parse(localStorage.getItem('aikit.cleanUp') || '{}');
    all[S.repo] = f;
    localStorage.setItem('aikit.cleanUp', JSON.stringify(all));
  } catch {}
}

/**
 * The accounts the form offers (with an account option: the complete ones the repo lists, lowest first; without: the
 * default account only) and the one picked: the kept choice when it is offered, else the first. The form shows it and
 * Preview / Remove send it, so they are always the same.
 */
function cleanAccounts(d, f) {
  const accounts = d?.options?.account ? [...(d.accounts || [])].sort((a, b) => a - b) : [1];
  return { accounts, account: accounts.includes(Number(f.account)) ? Number(f.account) : accounts[0] };
}

/** Load the tab's data (modules, accounts, last clean-up, the clean-up running). */
async function loadClean(force = false) {
  const { repo } = S;
  const old = S.cl?.repo === repo ? S.cl : null;
  if (old?.busy) return;
  if (!force && old?.d && Date.now() - old.at < 15_000) {
    // Loaded while the screen was away: a clean-up running then is followed again.
    followClean();
    return;
  }
  S.cl = { ...(old || {}), repo, busy: true, error: '' };
  let d;
  try {
    d = await api(`run-history/clean?repo=${encodeURIComponent(repo)}${force ? '&force=1' : ''}`);
  } catch (e) {
    if (S.cl?.repo === repo) S.cl = { repo, busy: false, at: Date.now(), error: e.message };
    if (S.repo === repo && ui.tab === 'clean') paintBody();
    return;
  }
  if (S.repo !== repo) {
    if (S.cl?.repo === repo) S.cl = { ...S.cl, busy: false };
    return;
  }
  S.cl = { repo, at: Date.now(), d, busy: false };
  if (!S.view?.querySelector('.rh-root')) return;
  if (ui.tab === 'clean') paintBody();
  followClean();
}

/** While a clean-up runs: tick its time; when it ends, load the tab again (its result) and the screen (locks). */
function followClean() {
  clearTimeout(S.clPoll);
  const j = S.cl?.d?.job;
  if (!j || j.status !== 'running') return;
  S.clPoll = setTimeout(async () => {
    if (!S.view?.isConnected || !S.view.querySelector('.rh-root') || S.cl?.repo !== S.repo) return;
    const el = S.view.querySelector('#rh-cl-time');
    if (el) el.textContent = since(j.startedAt);
    let now;
    try {
      now = await api(`run-history/clean?repo=${encodeURIComponent(S.repo)}`);
    } catch {
      return followClean();
    }
    if (now.job?.id === j.id && now.job.status === 'running') return followClean();
    S.cl = { repo: S.repo, at: Date.now(), d: now, busy: false };
    toast(now.job?.dryRun ? 'Preview ready: see what would be removed' : 'Clean-up ended');
    reload();
  }, 3000);
}

const cleanRunning = () => S.cl?.repo === S.repo && S.cl?.d?.job?.status === 'running';
const sameMods = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

function cleanHtml(v) {
  const C = S.cl?.repo === S.repo ? S.cl : null;
  if (!C?.d) {
    if (C?.error) return `<div class="notice bad">${icon('warn')}<div>${esc(C.error)}</div></div>`;
    return '<div class="card card-pad"><div class="muted small" style="margin-bottom:10px">Looking for the repo\'s sweepers…</div><div class="rh-skel" style="height:200px"></div></div>';
  }
  const { d } = C;
  if (d.error) return `<div class="notice warn">${icon('warn')}<div>${esc(d.error)}</div></div>`;
  const f = cleanForm();
  const ready = d.modules.filter((m) => m.sweeper);
  const picked = (f.modules || ready.map((m) => m.id)).filter((id) => ready.some((m) => m.id === id));
  const { job } = d;
  const running = job?.status === 'running';
  const blocked = d.busy || running || rerunBusy();
  const pill = running
    ? `<span class="rh-tag" style="color:var(--brand);background:var(--brand-soft)">${job.dryRun ? 'Preview running' : 'Clean-up running'}</span>`
    : d.busy || rerunBusy()
      ? `<span class="rh-tag" style="color:var(--warn);background:var(--warn-soft)" title="${esc(d.busy?.target || 'a test run')}">A test run is going on: locked</span>`
      : '<span class="rh-tag" style="color:var(--ok);background:var(--ok-soft)">No test run is going on</span>';
  const last = (m) => {
    const h = m.lastClean;
    if (!h) return '<span class="faint">never from here</span>';
    return `<span title="${esc(when(h.at))} · account ${h.account} · older than ${h.minAgeHours} h">${esc(ago(h.at))} · <b>${h.removed}</b> removed${h.failed ? ` · <span style="color:var(--bad)">${h.failed} failed</span>` : ''}</span>`;
  };
  const rows = d.modules
    .map((m) =>
      m.sweeper
        ? `<tr><td><input type="checkbox" data-cl-mod="${esc(m.id)}" ${picked.includes(m.id) ? 'checked' : ''} ${blocked ? 'disabled' : ''} aria-label="Clean up ${esc(m.title)}"></td><td><b style="font-weight:600">${esc(m.title)}</b>${m.title !== m.id ? ` <span class="faint small">${esc(m.id)}</span>` : ''}</td><td><span class="rh-tag" style="color:var(--ok);background:var(--ok-soft)">ready</span></td><td class="small">${m.kinds.length ? esc(m.kinds.join(' · ')) : '<span class="faint">—</span>'}</td><td class="small">${last(m)}</td></tr>`
        : `<tr class="rh-off"><td><input type="checkbox" disabled aria-label="No sweeper"></td><td>${esc(m.title)}</td><td><span class="rh-tag" style="color:var(--muted);background:var(--panel-2)">no sweeper yet</span></td><td colspan="2" class="faint small">The repo has no sweeper for this module yet, so it cannot be cleaned from here.</td></tr>`
    )
    .join('');
  const { accounts, account: acc } = cleanAccounts(d, f);
  const opts = `<div class="rh-cl-opts">
      <label class="field">Only records older than (hours)<input type="number" id="rh-cl-age" min="1" max="720" step="1" value="${esc(String(f.minAge))}" ${blocked || !d.options.minAge ? 'disabled' : ''}><span class="faint small">Default 6, minimum 1. Records of a run going on now are newer than that.</span></label>
      <label class="field">Account it signs in with<select id="rh-cl-acc" ${blocked || !d.options.account || !accounts.length ? 'disabled' : ''}>${accounts.length ? '' : '<option value="">No complete account in the repo</option>'}${accounts.map((n) => `<option value="${n}" ${n === acc ? 'selected' : ''}>Account ${n}${n === 1 ? ' (default)' : ''}</option>`).join('')}</select><span class="faint small">It cleans what runs with that account left behind (its company). Signing in ends that account's other sessions, so Clean up is locked while a test run is going on.</span></label>
      <div class="rh-cl-go"><button class="btn primary" id="rh-cl-preview" ${blocked || !picked.length || !accounts.length ? 'disabled' : ''} title="Lists what would be removed; touches nothing">${icon('search')} Preview (dry run)</button><button class="btn danger" id="rh-cl-direct" ${blocked || !picked.length || !accounts.length ? 'disabled' : ''} title="Removes at once, without listing first: every record of the ticked modules with the runtime tag and older than the age limit">${icon('trash')} Remove without preview</button></div></div>`;
  const live = running
    ? `<div class="card rh-live" style="--c:var(--brand)"><span class="rh-pulse"></span><div class="t"><b>${job.dryRun ? 'Previewing' : 'Removing'} leftover records of ${esc(job.modules.join(', '))}</b><br><span class="muted small">Account ${job.account} · running for <span id="rh-cl-time">${esc(since(job.startedAt))}</span> · the tab shows the result when it ends</span></div><button class="btn" data-cl-out>${icon('terminal')} Output</button><button class="btn danger" data-cl-stop="${esc(job.id)}">${icon('stop')} Stop</button></div>`
    : job &&
        job.status !== 'running' &&
        job.status !== 'done' &&
        Date.now() - Date.parse(job.endedAt || job.startedAt) < 3600_000
      ? `<div class="notice warn mb">${icon('warn')}<div>The last ${job.dryRun ? 'preview' : 'clean-up'} ended with problems (${esc(job.status)}). <a href="#" data-cl-out>Show its output</a>.</div></div>`
      : '';
  return `${live}<div class="card card-pad rh-cl">
    <div class="rh-rep-head"><div><h2>Clean up leftover test data</h2><div class="muted small" style="margin-top:4px;max-width:760px">Runs the repo's own sweepers. They only touch records named with the runtime tag (<span class="mono">Automation_&lt;time&gt;</span>) and older than the age limit; a record with no readable time is never touched, and the log carries ids and names only. Preview first to see the list, then remove; or remove at once without a preview.</div></div><div>${pill}</div></div>
    <div class="rh-scroll" style="max-height:none;margin-top:12px"><table class="mods rh-table rh-pin2"><thead><tr><th style="width:30px"></th><th>Module</th><th>Sweeper</th><th>Kinds it cleans</th><th>Last clean-up</th></tr></thead><tbody>${rows || '<tr><td colspan="5" class="muted">No modules.</td></tr>'}</tbody></table></div>
    ${ready.length ? opts : '<div class="muted small" style="margin-top:12px">No module of this repo has a sweeper yet.</div>'}</div>
    ${cleanResultHtml(d, { picked, minAge: d.options.minAge ? Number(f.minAge) : null, account: acc, blocked })}
    ${cleanHistoryHtml(d)}`;
}

/** The last preview (what would be removed, and the Remove button) or the last clean-up (what was removed). */
function cleanResultHtml(d, form) {
  const r = d.last;
  if (!r || !Object.keys(r.modules).length || S.clHide === r.finishedAt) return '';
  const title = (id) => d.modules.find((m) => m.id === id)?.title || id;
  const verb = r.dryRun ? 'would' : 'done';
  let total = 0;
  let kindsWith = 0;
  let named = 0;
  const lines = [];
  for (const [id, m] of Object.entries(r.modules)) {
    if (!m.kinds.length && !m.notRun.length)
      lines.push(
        `<tr><td>${esc(title(id))}</td><td colspan="6" style="color:var(--bad)">The sweep did not run (exit ${m.exit ?? '?'}): see its output.</td></tr>`
      );
    for (const k of m.kinds) {
      const names = m.rows.filter((x) => x.kind === k.kind && (x.action === verb || x.action === 'failed'));
      // The sweeper's own count: the name rows stop at the first 500 of a module.
      const n = k.touched;
      total += n;
      if (n) kindsWith++;
      const failed = names.filter((x) => x.action === 'failed');
      const failedN = Math.max(k.failed || 0, failed.length);
      named += names.length;
      lines.push(`<tr><td>${esc(title(id))}</td><td>${esc(k.kind)}</td><td class="num">${k.listed}</td><td class="num">${k.matched}</td><td class="num">${k.tooNew}</td><td class="num">${n ? `<b>${n}</b>` : '<span class="faint">0</span>'}${failedN ? ` <span style="color:var(--bad)" title="${esc(failed.map((x) => x.error || '').join('\n'))}">· ${failedN} failed</span>` : ''}</td>
        <td>${names.length ? `<button class="btn ghost sm rh-cl-nbtn" data-cl-names="${esc(id)}" data-cl-kind="${esc(k.kind)}">${icon('file')} ${names.length} name(s)</button>` : ''}</td></tr>`);
    }
    for (const x of m.notRun)
      lines.push(
        `<tr><td>${esc(title(id))}</td><td>${esc(x.kind)}</td><td colspan="5" style="color:var(--bad)">did not run: ${esc(x.error)}</td></tr>`
      );
    if (m.rowsCut)
      lines.push(
        `<tr><td colspan="7" class="faint small">Only the first names of ${esc(title(id))} are listed.</td></tr>`
      );
  }
  const head = `<thead><tr><th>Module</th><th>Kind</th><th class="num" title="Rows the keyword search returned">Listed by keyword</th><th class="num" title="With the runtime tag and a readable time">Match the tag</th><th class="num" title="Newer than the age limit: kept">Too new (kept)</th><th class="num">${r.dryRun ? 'Would remove' : 'Removed'}</th><th></th></tr></thead>`;
  const allBtn = named > 1 ? `<button class="btn" data-cl-names="">${icon('file')} All ${named} name(s)</button>` : '';
  const where = `${r.host ? `<b>${esc(r.host)}</b>` : 'the base URL'}, signed in with account ${r.account}, older than ${r.minAgeHours} h`;
  if (!r.dryRun)
    return `<div class="card card-pad rh-cl"><div class="rh-rep-head"><h2>Last clean-up <span class="faint small" style="font-weight:400">${esc(ago(r.finishedAt))}</span></h2></div>
      <div class="rh-scroll" style="max-height:none;margin-top:10px"><table class="mods rh-table rh-pin">${head}<tbody>${lines.join('')}</tbody></table></div>
      <div class="rh-cl-foot"><div class="muted small">${total} record(s) removed from ${where}.</div><span class="spacer"></span>${allBtn}</div></div>`;
  const ageMs = Date.now() - Date.parse(r.finishedAt);
  const fresh = ageMs < d.previewForMin * 60_000;
  const same =
    sameMods(Object.keys(r.modules), form.picked) &&
    (form.minAge === null || r.minAgeHours === form.minAge) &&
    r.account === form.account;
  const why = !total
    ? 'Nothing to remove.'
    : !fresh
      ? `This preview is older than ${d.previewForMin} minutes: preview again to remove.`
      : !same
        ? 'The modules, age or account changed since this preview: preview again to remove.'
        : form.blocked
          ? 'A test run or clean-up is going on.'
          : '';
  return `<div class="card card-pad rh-cl"><div class="rh-rep-head"><h2>Preview: what would be removed <span class="faint small" style="font-weight:400">${esc(ago(r.finishedAt))}</span></h2></div>
    <div class="rh-scroll" style="max-height:none;margin-top:10px"><table class="mods rh-table rh-pin">${head}<tbody>${lines.join('')}</tbody></table></div>
    <div class="faint small" style="margin-top:6px">Names only: the log never shows email addresses.</div>
    <div class="rh-cl-foot"><div class="muted small">${total ? `<b>${total}</b> record(s) in ${kindsWith} kind(s) would be removed from ${where}.` : `Nothing would be removed from ${where}.`}${why && total ? ` <span style="color:var(--warn)">${esc(why)}</span>` : ''}</div>
      <span class="spacer"></span>${allBtn}<button class="btn ghost" data-cl-hide="${esc(r.finishedAt)}">Close</button><button class="btn danger" id="rh-cl-remove" data-n="${total}" data-where="${esc(r.host || 'the base URL')}" ${why ? 'disabled' : ''}>${icon('trash')} Remove… (preview: ${total})</button></div></div>`;
}

function cleanHistoryHtml(d) {
  if (!d.history.length) return '';
  const title = (id) => d.modules.find((m) => m.id === id)?.title || id;
  return `<details class="card rh-runs rh-cl-hist"><summary><span class="chev">${icon('chev', 'style="width:16px;height:16px"')}</span><h2>Clean-ups so far</h2><span class="rh-count">${d.history.length}</span></summary>
    <div class="rh-scroll" style="max-height:none"><table class="mods rh-table rh-pin"><thead><tr><th>When</th><th>Module</th><th class="num">Removed</th><th class="num">Failed</th><th>Account</th><th>Older than</th></tr></thead><tbody>${d.history
      .map(
        (h) =>
          `<tr><td>${esc(when(h.at))} <span class="faint small">${esc(ago(h.at))}</span></td><td>${esc(title(h.module))}</td><td class="num">${h.removed}</td><td class="num">${h.failed ? `<b style="color:var(--bad)">${h.failed}</b>` : '0'}</td><td>${h.account}</td><td>${h.minAgeHours} h</td></tr>`
      )
      .join('')}</tbody></table></div></details>`;
}

/** The names of the last preview or clean-up in a modal: one module and kind, or (no module) all of them. */
function showCleanNames(moduleId, kind) {
  const r = S.cl?.d?.last;
  if (!r) return;
  const verb = r.dryRun ? 'would' : 'done';
  const title = (id) => S.cl.d.modules.find((m) => m.id === id)?.title || id;
  const all = !moduleId;
  const rows = [];
  for (const [id, m] of Object.entries(r.modules)) {
    if (!all && id !== moduleId) continue;
    for (const x of m.rows)
      if ((all || x.kind === kind) && (x.action === verb || x.action === 'failed')) rows.push({ ...x, module: id });
  }
  const failed = rows.filter((x) => x.action === 'failed').length;
  const cols = all ? 5 : 3;
  const line = (x) =>
    `<tr data-q="${esc(`${x.id} ${x.name} ${all ? `${title(x.module)} ${x.kind}` : ''}`.toLowerCase())}">${all ? `<td class="small">${esc(title(x.module))}</td><td class="small">${esc(x.kind)}</td>` : ''}<td class="mono small">${esc(String(x.id))}</td><td class="wrap">${esc(x.name)}</td><td class="small">${x.action === 'failed' ? `<span style="color:var(--bad)" title="${esc(x.error || '')}">failed</span>${x.error ? `<div class="faint">${esc(x.error)}</div>` : ''}` : `<span class="faint">${r.dryRun ? 'would be removed' : 'removed'}</span>`}</td></tr>`;
  const cut = Object.entries(r.modules).some(([id, m]) => m.rowsCut && (all || id === moduleId));
  const m = modal(
    all ? `${r.dryRun ? 'Would be removed' : 'Removed'}: all names` : `${title(moduleId)} · ${kind}`,
    `<div class="rh-cl-nm">
      <div class="muted small" style="margin-bottom:10px">${rows.length} record(s) ${r.dryRun ? 'the preview would remove' : 'in the clean-up'}${failed ? ` · <span style="color:var(--bad)">${failed} failed</span>` : ''} · ${r.host ? esc(r.host) : 'the base URL'}, account ${r.account}, older than ${r.minAgeHours} h · ${esc(ago(r.finishedAt))}</div>
      ${rows.length > 10 ? '<input type="search" id="rh-cl-nq" placeholder="Filter by id or name" style="width:100%;margin-bottom:10px">' : ''}
      <div class="card"><div class="rh-scroll"><table class="mods rh-table rh-pin"><thead><tr>${all ? '<th>Module</th><th>Kind</th>' : ''}<th>Id</th><th>Name</th><th>Result</th></tr></thead><tbody>${rows.map(line).join('') || `<tr><td colspan="${cols}" class="muted">No names.</td></tr>`}<tr class="rh-cl-none" hidden><td colspan="${cols}" class="muted">No name matches.</td></tr></tbody></table></div></div>
      <div class="faint small" style="margin-top:8px">Names only: the log never shows email addresses.${cut ? ' Only the first names are listed.' : ''}</div></div>`,
    { wide: all, foot: false }
  );
  const q = m.el.querySelector('#rh-cl-nq');
  if (q)
    q.oninput = () => {
      const s = q.value.trim().toLowerCase();
      let n = 0;
      m.el.querySelectorAll('tr[data-q]').forEach((tr) => {
        tr.hidden = !!s && !tr.dataset.q.includes(s);
        if (!tr.hidden) n++;
      });
      m.el.querySelector('.rh-cl-none').hidden = n > 0;
    };
}

/** Ask in the dashboard's modal (not the browser's confirm); onOk runs on the red button. */
function askClean(title, html, okLabel, onOk) {
  const m = modal(title, `<div class="rh-cl-ask">${html}</div>`, { okLabel, onOk });
  const ok = m.el.querySelector('#m-ok');
  if (ok) ok.className = 'btn danger';
  return m;
}

/** Start a preview (dry run), the removal after one, or (direct) a removal without a preview. */
async function startClean(dryRun, btn, direct = false) {
  const f = cleanForm();
  const ready = (S.cl?.d?.modules || []).filter((m) => m.sweeper).map((m) => m.id);
  const modules = (f.modules || ready).filter((id) => ready.includes(id));
  const d = S.cl?.d || { options: {}, accounts: [] };
  const { account } = cleanAccounts(d, f);
  // The age limit only when the repo's clean-up takes one (the server refuses it otherwise).
  const minAge = d.options.minAge ? Number(f.minAge) : undefined;
  const go = async (inModal) => {
    if (btn) btn.disabled = true;
    try {
      await api('run-history/clean', {
        body: { repo: S.repo, modules, minAge, account, dryRun, skipPreview: direct, confirmed: !dryRun }
      });
      toast(dryRun ? 'Preview started: nothing is removed' : 'Clean-up started');
      S.clHide = '';
    } catch (e) {
      if (btn) btn.disabled = false;
      if (inModal) throw e; // shown in the modal, which stays open
      toast(e.message);
    }
    await loadClean(true);
    reload();
  };
  if (dryRun) return go(false);
  const names = modules.map((id) => S.cl.d.modules.find((m) => m.id === id)?.title || id).join(', ');
  // Where: the host the preview ran against (Remove after a preview); without a preview the repo's base URL decides,
  // and the last clean-up's host may no longer be it, so none is named.
  const where = direct ? "the base URL set in the repo's environment" : btn?.dataset.where || 'the base URL';
  const facts = (n) =>
    `<dl><dt>Modules</dt><dd>${esc(names)}</dd>${n ? `<dt>Records</dt><dd>${esc(n)}</dd>` : ''}<dt>Where</dt><dd>${esc(where)}</dd><dt>Account</dt><dd>${account}</dd><dt>Older than</dt><dd>${minAge === undefined ? "the sweepers' own limit" : `${esc(String(minAge))} h`}</dd></dl>`;
  if (direct)
    return askClean(
      'Remove without a preview?',
      `<div class="notice warn">${icon('warn')}<div>You do not see the list first. The sweepers delete, archive or deactivate <b>every</b> record of these modules that carries the runtime tag and is older than the age limit; the result shows what was removed.</div></div>${facts('')}<div class="muted small">This cannot be undone from here.</div>`,
      'Remove now',
      () => go(true)
    );
  // The sweepers decide again when they run: what matches the rules then, not a list of the previewed records.
  const previewAt = S.cl?.d?.last?.finishedAt;
  return askClean(
    'Remove what the sweepers match now?',
    `<div class="notice warn">${icon('warn')}<div>The sweepers run again with the same rules and delete, archive or deactivate what matches <b>now</b>: the ${esc(btn?.dataset.n)} record(s) the preview listed${previewAt ? ` ${esc(ago(previewAt))}` : ''}, and any other record with the runtime tag that has crossed the age limit since (for example from another run with the same account). The result shows what was removed.</div></div>${facts(btn?.dataset.n)}<div class="muted small">This cannot be undone from here.</div>`,
    'Remove now',
    () => go(true)
  );
}

function gridRows(v) {
  const q = ui.q.trim().toLowerCase();
  // The TC's entry in the latest shown run (its final result there and that failure's category).
  const last = (t) => t.timeline[t.timeline.length - 1];
  const catOk = (t) =>
    ui.inLatest
      ? ui.cat === 'none'
        ? !last(t)?.cat?.value
        : last(t)?.cat?.value === ui.cat
      : ui.cat === 'none'
        ? t.latest === 'Fail' && !t.category?.value
        : t.category?.value === ui.cat;
  let rows = v.tcs.filter(
    (t) =>
      (!q || `${t.id} ${t.title}`.toLowerCase().includes(q)) &&
      (!ui.submodule || t.submodule === ui.submodule) &&
      (!ui.priority || t.priority === ui.priority) &&
      (!ui.latest || t.latest === ui.latest || (ui.latest === 'none' && !t.latest)) &&
      (!ui.inLatest || last(t)?.s === ui.inLatest) &&
      (!ui.cat || catOk(t))
  );
  const fails = (t) => t.timeline.filter((x) => x?.s === 'Fail').length;
  if (ui.sort === 'fails') rows = [...rows].sort((a, b) => b.streak - a.streak || fails(b) - fails(a));
  if (ui.sort === 'flips') rows = [...rows].sort((a, b) => b.flips + b.flakyRuns - (a.flips + a.flakyRuns));
  if (ui.sort === 'rate')
    rows = [...rows].sort(
      (a, b) => (a.ranCount ? a.passCount / a.ranCount : 2) - (b.ranCount ? b.passCount / b.ranCount : 2)
    );
  return rows;
}

function gridResults(v) {
  const cols = gridCols(v)
    .map((g, i) => ({ ...g, i }))
    .filter((g) => (!ui.branch || g.branch === ui.branch) && (!ui.runner || g.runner === ui.runner));
  const rows = gridRows(v);
  const cats = v.failCategories.length > 0;
  const parts = cols.filter((g) => g.scope === 'partial').length;
  return `<div class="faint small" style="margin-bottom:8px">${rows.length} of ${v.tcs.length} TC(s) · ${cols.length} run(s)${parts ? ` (${parts} partial, round cells)` : ''}, oldest → newest${ui.inLatest ? ` · <span class="rh-tag" title="Final result in the latest run (after its reruns), as the number above counts it; a TC's newest result can differ">${esc(ui.inLatest)} in the latest run${ui.cat ? `, ${esc(ui.cat === 'none' ? 'no category' : ui.cat)}` : ''}</span>` : ''}${filtersOn() ? ' · <a href="#" id="rh-clear">clear filters</a>' : ''}</div>
    <div class="card"><div class="rh-scroll"><table class="mods rh-table"><thead><tr><th class="rh-sticky">TC</th><th>Title</th><th>Latest</th>${cats ? '<th>Fail category</th>' : ''}<th>History</th><th class="num" title="Pass in how many of the runs it ran in">Passed</th><th class="num" title="Fail in the last runs in a row">Streak</th><th class="num" title="Changes between Pass and Fail">Flips</th></tr></thead><tbody>
    ${
      rows
        .map(
          (
            t
          ) => `<tr class="click" data-tc="${esc(t.id)}"><td class="rh-sticky"><span class="rh-tc">${esc(t.id)}</span></td><td class="wrap small" title="${esc(t.title)}">${esc(t.title.length > 90 ? `${t.title.slice(0, 90)}…` : t.title)}</td><td>${pill(t.latest)}${t.passedOnRerun ? ' <span class="rh-tag" title="Failed, then passed when re-run">rerun</span>' : ''}</td>
        ${cats ? `<td class="small">${t.latest === 'Fail' ? catText(t.category) : ''}</td>` : ''}
        <td><div class="rh-cells">${cols
          .map((g) => {
            const c = cellsOf(v, t)[g.i];
            const part = g.scope === 'partial';
            return c
              ? `<i class="rh-c ${c.rr ? 'rr' : ''} ${part ? 'part' : ''}" style="background:${COLOR[c.s]}" title="${esc(when(g.at))}${part ? ' · partial run' : ''}${g.label ? ` · ${esc(g.label)}` : ''} · ${esc(c.rr ? `${c.first} → ${c.s} after rerun` : c.s)}${c.cat?.value ? ` · ${esc(c.cat.value)}` : ''}"></i>`
              : `<i class="rh-c none ${part ? 'part' : ''}" title="${esc(when(g.at))} · not in this ${part ? 'partial ' : ''}run"></i>`;
          })
          .join(
            ''
          )}</div></td><td class="num small">${t.ranCount ? `${t.passCount}/${t.ranCount}` : ''}</td><td class="num">${t.streak ? `<b style="color:${t.streak >= 3 ? 'var(--bad)' : 'inherit'}">${t.streak}</b>` : ''}</td><td class="num">${t.flips || ''}</td></tr>`
        )
        .join('') || '<tr><td colspan="8" class="muted">No TC matches the filters.</td></tr>'
    }</tbody></table></div></div>
    <div class="legend small" style="margin-top:8px">${STATUSES.map((s) => `<span><i style="background:${COLOR[s]}"></i>${s}</span>`).join('')}<span><i class="rh-c rr" style="width:12px;height:12px;background:var(--ok)"></i>result changed by a rerun</span><span><i class="rh-c none" style="width:12px;height:12px"></i>not in that run</span>${parts ? '<span><i class="rh-c part" style="width:12px;height:12px;background:var(--faint)"></i>partial run</span>' : ''}</div>`;
}

function gridHtml(v) {
  const n = (s) =>
    s === 'none'
      ? v.tcs.filter((t) => !t.latest).length
      : s
        ? v.tcs.filter((t) => t.latest === s).length
        : v.tcs.length;
  const chip = (val, label, c = 'var(--brand)') =>
    `<button class="rh-fchip ${ui.latest === val ? 'on' : ''}" data-fst="${val}" style="--c:${c}">${label} <b>${n(val)}</b></button>`;
  const opt = (key, label, list) =>
    list.length
      ? `<select data-f="${key}"><option value="">${label}</option>${list.map((x) => `<option ${x === ui[key] ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>`
      : '';
  const many = (list) => (list.length > 1 ? list : []);
  return `<div class="rh-tools">
      <label class="rh-search">${icon('search')}<input id="rh-q" placeholder="Search TC or title" value="${esc(ui.q)}" autocomplete="off"><kbd>/</kbd></label>
      <span class="rh-fchips">${chip('', 'All')}${STATUSES.map((s) => chip(s, s, COLOR[s])).join('')}${n('none') ? chip('none', 'Not run', 'var(--faint)') : ''}</span>
    </div>
    <div class="rh-tools">
      ${opt('submodule', 'All submodules', v.filters.submodules)}${opt('priority', 'All priorities', v.filters.priorities)}
      ${v.failCategories.length ? `<select data-f="cat"><option value="">Any fail category</option>${v.failCategories.map((c) => `<option ${ui.cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}<option value="none" ${ui.cat === 'none' ? 'selected' : ''}>Failed, not set</option></select>` : ''}
      ${opt('branch', 'All branches', many(v.filters.branches))}${opt('runner', 'All runners', many(v.filters.runners))}
      <select data-f="sort"><option value="id">Sort by TC</option><option value="fails" ${ui.sort === 'fails' ? 'selected' : ''}>Most failing</option><option value="flips" ${ui.sort === 'flips' ? 'selected' : ''}>Most unstable</option><option value="rate" ${ui.sort === 'rate' ? 'selected' : ''}>Lowest pass share</option></select>
      ${partialToggle(v)}
    </div>
    <div id="rh-results">${gridResults(v)}</div>`;
}

function attentionHtml(v, byId) {
  // Error groups of the latest run with no category at all (none set, no pattern, no earlier suggestion).
  const uncategorised = v.failCategories.length ? v.attention.errors.filter((g) => g.cats.every((c) => !c)).length : 0;
  const box = (title, help, ids, hot) =>
    `<div class="card card-pad"><h2>${esc(title)} <span class="rh-count ${hot && ids.length ? 'hot' : ''}">${ids.length}</span>${ids.length ? `<button class="icon-btn" style="margin-left:auto" data-copyids="${esc(ids.join(','))}" title="Copy the TC IDs">${icon('copy')}</button>` : ''}</h2><div class="muted small">${esc(help)}</div>${pills(ids, byId)}</div>`;
  return `<div class="rh-att">
      ${box('New failures', 'Failed in the latest run they were in, passed in the run before.', v.attention.newFailures, true)}
      ${box('Failing 3 or more runs in a row', 'Final result Fail in each of their last three runs or more.', v.attention.failingStreak, true)}
      ${box('Flaky', 'Flaky in at least one run (passed only on the retry), or switching between Pass and Fail twice or more.', v.attention.flaky)}
      ${box('Passed on rerun (latest run)', 'Failed in the latest run, passed when re-run: often unstable tests or environment problems.', v.attention.passedOnRerun)}
    </div>
    <div class="card" id="rh-errors"><div class="card-head"><h2 style="white-space:nowrap">Errors in the latest run</h2><span class="muted small">Grouped by message (numbers ignored).${v.failCategories.length ? ' A category set here applies to every TC of the group.' : ''}${v.commands?.rerunSome ? ` ${icon('play', 'style="width:11px;vertical-align:-1px"')} re-runs the group, ${icon('terminal', 'style="width:12px;vertical-align:-1px"')} copies its command.` : ''} ${icon('bot', 'style="width:12px;vertical-align:-1px"')} triages it with AI.</span>${
      uncategorised
        ? `<button class="btn sm" id="rh-ai-cats" data-n="${uncategorised}" style="margin-left:auto" ${v.aiJob?.status === 'running' ? 'disabled title="AI is already suggesting categories"' : `title="${uncategorised} error group(s) have no category: ask AI to suggest one (asks first, uses tokens)"`}>${icon('bot')} Suggest categories</button>`
        : ''
    }</div>
    ${errorTable(v, v.attention.errors, 'a')}</div>
    ${errorHistoryHtml(v)}`;
}

/** Each error across the shown runs: since when, in how many runs, and whether the latest run still has it. */
function errorHistoryHtml(v) {
  const list = v.errorHistory || [];
  if (!list.length) return '';
  const cats = v.failCategories.length > 0;
  const closed = list.filter((h) => !h.open).length;
  return `<div class="card" style="margin-top:16px"><div class="card-head"><h2>Error history</h2><span class="muted small">Each error (numbers ignored) across the shown runs: open = still failing in the latest run. ${closed ? `${closed} no longer seen.` : ''}</span></div>
    <div class="rh-scroll" style="max-height:460px"><table class="mods rh-table"><thead><tr><th>Status</th><th>Error</th>${cats ? '<th>Category</th>' : ''}<th>First seen</th><th>Last seen</th><th class="num" title="Runs with this error, of the runs since it was first seen">Runs</th><th>TCs (last seen)</th></tr></thead><tbody>${list
      .map(
        (h) =>
          `<tr style="vertical-align:top"><td>${h.open ? `<span class="rh-st" style="--c:${COLOR.Fail}">Open</span>` : '<span class="rh-st" style="--c:var(--ok)">Not seen</span>'}</td><td class="wrap small">${esc(h.error)}</td>${cats ? `<td class="small">${h.category ? esc(h.category) : '<span class="faint">not set</span>'}</td>` : ''}<td class="small"><a href="#" data-open-run="${esc(h.firstRun)}">${esc(when(h.firstAt).slice(0, 10))}</a></td><td class="small">${h.open ? '<span class="faint">latest run</span>' : `<a href="#" data-open-run="${esc(h.lastRun)}">${esc(when(h.lastAt).slice(0, 10))}</a>`}</td><td class="num">${h.runs} <span class="faint">/ ${h.since}</span></td><td class="wrap small">${h.tcs
            .slice(0, 8)
            .map((id) => `<a class="rh-tc" data-tc="${esc(id)}">${esc(id)}</a>`)
            .join(', ')}${h.tcs.length > 8 ? ` <span class="faint">+${h.tcs.length - 8}</span>` : ''}</td></tr>`
      )
      .join('')}</tbody></table></div></div>`;
}

function sheetRows(v) {
  const q = ui.sheetQ.trim().toLowerCase();
  const by = ui.sheetBy;
  return v.tcs.filter((t) => {
    if (!t.inSheet) return false;
    if (ui.sheetDiff && !t.abDiffers) return false;
    if (by) {
      const val = by.name === 'Computed status' ? t.computedAb : t.sheet.fields[by.name];
      if ((val || '(empty)') !== by.value) return false;
    }
    return !q || `${t.id} ${t.title} ${Object.values(t.sheet.fields).join(' ')}`.toLowerCase().includes(q);
  });
}

function sheetResults(v) {
  const L = v.sheet.letters;
  const shown = v.sheet.columns.filter((c) => c.letter !== L.ab);
  const rows = sheetRows(v);
  return `<div class="faint small" style="margin-bottom:8px">${rows.length} row(s)${ui.sheetBy ? ` · <span class="rh-tag">${esc(ui.sheetBy.name)}: ${esc(ui.sheetBy.value)}</span> <a href="#" id="rh-sheetby-x">show all</a>` : ''}</div>
    <div class="card"><div class="rh-scroll"><table class="mods rh-table"><thead><tr><th class="rh-sticky">TC</th><th>Recorded</th>${L.gl ? `<th>Sheet ${esc(L.gl)}</th>` : ''}${L.kc ? `<th>${esc(L.kc)}</th>` : ''}<th>Computed status</th>${L.ab ? `<th>Sheet ${esc(L.ab)}</th>` : ''}${shown.map((c) => `<th title="Column ${esc(c.letter)}">${esc(c.name)}</th>`).join('')}</tr></thead><tbody>
    ${
      rows
        .map(
          (
            t
          ) => `<tr class="click" data-tc="${esc(t.id)}"><td class="rh-sticky"><span class="rh-tc">${esc(t.id)}</span></td><td>${pill(t.latest)}</td>${L.gl ? `<td>${esc(t.sheet.gl)}</td>` : ''}${L.kc ? `<td>${esc(t.sheet.kc)}</td>` : ''}
        <td><b>${esc(t.computedAb)}</b></td>${L.ab ? `<td style="${t.abDiffers ? 'color:var(--bad);font-weight:600' : ''}" ${t.abDiffers ? 'title="Differs from the computed status"' : ''}>${esc(t.sheet.ab)}</td>` : ''}
        ${shown
          .map((c) => {
            const val = t.sheet.fields[c.name] || '';
            return `<td class="wrap small" title="${esc(val)}">${esc(val.length > 80 ? `${val.slice(0, 80)}…` : val)}</td>`;
          })
          .join('')}</tr>`
        )
        .join('') || `<tr><td colspan="${6 + shown.length}" class="muted">No row matches.</td></tr>`
    }</tbody></table></div></div>`;
}

function sheetHtml(v) {
  if (!v.sheet && !v.sheetSetup)
    return `<div class="card">${emptyState('docs', 'No sheet layout in the config', `Add a default <span class="mono">sheet</span> (or <span class="mono">modules.${esc(v.module)}.sheet</span> for this module) to run-history.config.json in the repo: the header row and the column letters (TC ID is required; title, sub-module, priority, results, fail category and status are optional). ${v.sheetPending ? `${esc(v.sheetPending.file)} is already imported and shows here then.` : 'A sheet imported before that is kept.'}`)}</div>`;
  if (!v.sheet)
    return `<div class="card">${emptyState('docs', 'No sheet imported', 'Import the module’s test-case sheet (Excel or CSV) to see its columns next to the recorded results, with the computed status column.')}</div>`;
  const diff = v.tcs.filter((t) => t.abDiffers).length;
  return `<div class="grid mb" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))">${v.breakdown
    .map(
      (b) =>
        `<div class="card card-pad"><h2 style="margin:0 0 6px;font-size:14px">${esc(b.name)}</h2>${b.values
          .map(
            ([k, n]) =>
              `<button class="rh-hrow" style="grid-template-columns:1fr auto" data-bf="${esc(b.name)}" data-bv="${esc(k)}" title="Show only these rows"><span class="small ellipsis">${esc(k)}</span><b>${n}</b></button>`
          )
          .join('')}</div>`
    )
    .join('')}</div>
    <div class="rh-tools"><label class="rh-search">${icon('search')}<input id="rh-sq" placeholder="Search the sheet" value="${esc(ui.sheetQ)}" autocomplete="off"><kbd>/</kbd></label>
      ${diff ? `<button class="rh-fchip ${ui.sheetDiff ? 'on' : ''}" id="rh-sheetdiff" style="--c:var(--bad)">Sheet ${esc(v.sheet.letters.ab || 'status')} differs <b>${diff}</b></button>` : ''}
      <span class="muted small">Computed status uses the latest <b>recorded</b> result with the repo’s rules: what the sheet shows once the result column is updated.</span></div>
    <div id="rh-sresults">${sheetResults(v)}</div>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Modals
// ---------------------------------------------------------------------------------------------------------------

function showTc(t) {
  const { v } = S;
  if (!t) return;
  const withCats = v.failCategories.length > 0;
  const tl = cellsOf(v, t);
  const rows = gridCols(v)
    .map((g, i) => ({ g, c: tl[i] }))
    .filter((x) => x.c)
    .reverse()
    .map(
      ({ g, c }) =>
        `<tr><td>${esc(when(g.at))}${g.scope === 'partial' ? ' <span class="rh-tag" style="color:var(--muted);background:var(--panel-2)">partial</span>' : ''}</td><td>${g.label ? `<span class="rh-tag">${esc(g.label)}</span>` : ''}</td><td>${esc(g.branch)}</td><td>${pill(c.first)}</td><td>${c.rr ? pill(c.s) : ''}</td>${
          withCats
            ? `<td>${c.s === 'Fail' ? catSelect(v.failCategories, c.cat?.source === 'set' ? c.cat.value : '', `data-catrun="${esc(g.id)}"`, c.cat?.value && c.cat.source !== 'set' ? `${c.cat.value} ?` : 'not set') : ''}</td>`
            : ''
        }</tr>`
    )
    .join('');
  const strip = `<div class="rh-cells" style="flex-wrap:wrap">${gridCols(v)
    .map((g, i) => {
      const c = tl[i];
      const part = g.scope === 'partial' ? 'part' : '';
      return c
        ? `<i class="rh-c ${c.rr ? 'rr' : ''} ${part}" style="background:${COLOR[c.s]};cursor:default" title="${esc(when(g.at))}${part ? ' · partial run' : ''} · ${esc(c.rr ? `${c.first} → ${c.s}` : c.s)}"></i>`
        : `<i class="rh-c none ${part}" title="${esc(when(g.at))} · not in this run"></i>`;
    })
    .join('')}</div>`;
  const fields = t.sheet ? Object.entries(t.sheet.fields).filter(([, val]) => val) : [];
  const cmd =
    t.latest === 'Fail' && t.category?.run && v.commands?.rerunSome ? rerunCmd(v, t.category.run, [t.id]) : '';
  const m = modal(
    t.id,
    `<div style="font-weight:600;margin-bottom:10px">${esc(t.title)}</div>
    <div class="rh-meta mb"><span>Latest ${pill(t.latest)}${t.passedOnRerun ? ' <span class="rh-tag">passed on rerun</span>' : ''}</span>${t.computedAb ? `<span>Computed status <b>${esc(t.computedAb)}</b></span>` : ''}${t.latest === 'Fail' && withCats ? `<span>Fail category ${catText(t.category)}</span>` : ''}${t.spec ? `<span>${esc(t.spec)}</span>` : ''}${t.attempts > 1 ? `<span>${t.attempts} attempts</span>` : ''}${t.duration ? `<span>${esc(dur(t.duration))}</span>` : ''}</div>
    <div class="card card-pad mb" style="box-shadow:none"><div class="row" style="justify-content:space-between;margin-bottom:8px"><b>History</b><span class="muted small">${t.ranCount ? `passed ${t.passCount} of ${t.ranCount} run(s)` : 'not run yet'}${t.streak ? ` · failing ${t.streak} in a row` : ''}${t.flips ? ` · ${t.flips} flip(s)` : ''}</span></div>${strip}</div>
    ${t.lastError ? `<div class="notice ${t.latest === 'Pass' ? 'warn' : 'bad'} mb">${icon('warn')}<div><b>${t.latest === 'Pass' ? 'Last error, before it passed' : 'Last error'}</b> <span class="faint">${esc(when(t.lastError.at))}</span><br><span class="small">${esc(t.lastError.error)}</span></div></div>` : ''}
    <h3 style="margin:8px 0">Runs, newest first</h3><div class="rh-scroll" style="max-height:300px"><table class="mods rh-table rh-pin"><thead><tr><th>Started</th><th>Label</th><th>Branch</th><th>Result</th><th>After rerun</th>${withCats ? '<th>Fail category</th>' : ''}</tr></thead><tbody>${rows || '<tr><td colspan="6" class="muted">Not in a recorded run yet.</td></tr>'}</tbody></table></div>
    ${withCats && rows ? '<div class="faint small" style="margin-top:6px">A value with ? is suggested from the error or carried from the previous failure: pick a category to confirm or change it.</div>' : ''}
    ${fields.length ? `<h3 style="margin:16px 0 8px">Sheet</h3><dl class="rh-dl">${fields.map(([k, val]) => `<dt>${esc(k)}</dt><dd>${esc(val)}</dd>`).join('')}</dl>` : ''}
    <div class="row" style="margin-top:16px;justify-content:flex-end"><button class="btn ghost" data-m-copyid>${icon('copy')} Copy TC ID</button>${cmd ? `<button class="btn ghost" data-m-cmd title="Copy the command, to run it in a terminal">${icon('terminal')} Copy command</button>${rerunBtn('data-m-rerun', 'Re-run this TC', 'btn primary')}` : ''}</div>`,
    { wide: true, foot: false }
  );
  m.el.querySelectorAll('[data-catrun]').forEach((s) => {
    s.onchange = () => saveCategory(s.dataset.catrun, [t.id], s.value, m.close);
  });
  m.el.querySelector('[data-m-copyid]').onclick = () => copy(t.id);
  if (cmd) m.el.querySelector('[data-m-cmd]').onclick = () => copy(cmd);
  if (cmd) m.el.querySelector('[data-m-rerun]').onclick = () => startRerun(t.category.run, [t.id], m.close);
}

async function openRun(runId) {
  const { v } = S;
  const m = modal(
    'Run',
    '<div class="rh-skel" style="height:90px;margin-bottom:12px"></div><div class="rh-skel" style="height:220px"></div>',
    { wide: true, foot: false }
  );
  let d;
  try {
    d = await api(
      `run-history/run?repo=${encodeURIComponent(S.repo)}&module=${encodeURIComponent(v.module)}&run=${encodeURIComponent(runId)}`
    );
  } catch (e) {
    m.el.querySelector('.modal-body').innerHTML =
      `<div class="notice bad">${icon('warn')}<div>${esc(e.message)}</div></div>`;
    return;
  }
  const r = d.run;
  const byId = new Map(v.tcs.map((t) => [t.id, t]));
  m.el.querySelector('.modal-head h2').textContent =
    r.type === 'rerun' ? `Rerun ${r.rerunNo} · ${when(r.startedAt)}` : `Run · ${when(r.startedAt)}`;
  const view = { st: '', q: '' };
  const isParent = r.type === 'run';
  const tcRows = () => {
    const q = view.q.trim().toLowerCase();
    return d.rows.filter(
      (x) =>
        (!view.st || (x.final || x.status) === view.st) &&
        (!q || `${x.tc} ${x.title} ${x.error}`.toLowerCase().includes(q))
    );
  };
  const n = (s) => (s ? d.rows.filter((x) => (x.final || x.status) === s).length : d.rows.length);
  const table = () =>
    `<table class="mods rh-table rh-pin"><thead><tr><th>TC</th><th>Title</th><th>Result</th>${isParent ? '<th>Final</th>' : ''}<th class="num">Tries</th><th class="num">Time</th>${d.failCategories.length ? '<th>Category</th>' : ''}<th>Error</th></tr></thead><tbody>${
      tcRows()
        .map(
          (x) =>
            `<tr><td><a class="rh-tc" data-tc="${esc(x.tc)}">${esc(x.tc)}</a></td><td class="wrap small" title="${esc(x.title)}">${esc(x.title.length > 70 ? `${x.title.slice(0, 70)}…` : x.title)}</td><td>${pill(x.status)}</td>${isParent ? `<td>${x.final !== x.status ? pill(x.final) : ''}</td>` : ''}<td class="num">${x.attempts > 1 ? x.attempts : ''}</td><td class="num small">${esc(dur(x.duration))}</td>${d.failCategories.length ? `<td class="small">${x.category ? catText(x.category) : ''}</td>` : ''}<td class="wrap small faint" title="${esc(x.error)}">${esc(x.error.length > 110 ? `${x.error.slice(0, 110)}…` : x.error)}</td></tr>`
        )
        .join('') || '<tr><td colspan="8" class="muted">No TC matches.</td></tr>'
    }</tbody></table>`;
  const c = d.compare;
  const cmpBox = (label, ids, col) =>
    `<details ${ids.length ? '' : 'class="rh-off"'} style="--c:${col}"><summary><b>${ids.length}</b><span>${label}</span></summary>${ids.length ? pills(ids, byId, 200) : ''}</details>`;
  r.failedOpen = d.rows.filter((x) => x.final === 'Fail').length;
  const cmdAll =
    isParent && r.include && (d.commands?.rerunSome || d.commands?.rerunAll) && r.failedOpen
      ? rerunCmd(v, r.id, r.open)
      : '';
  m.el.querySelector('.modal-body').innerHTML = `
    <div class="rh-meta mb">${r.label ? `<span class="rh-tag">${esc(r.label)}</span>` : ''}<span>${esc(when(r.startedAt))} <span class="faint">· ${esc(ago(r.startedAt))}</span></span>${r.durationS !== null ? `<span>took <b>${esc(dur(r.durationS))}</b></span>` : ''}${r.branch ? `<span><b>${esc(r.branch)}</b>${r.commit ? ` @ ${esc(r.commit)}` : ''}</span>` : ''}${r.runner ? `<span>by ${esc(r.runner)}</span>` : ''}${r.env ? `<span>${esc(r.env)}</span>` : ''}${r.runStatus !== 'complete' ? `<span class="rh-tag" style="color:var(--warn);background:var(--warn-soft)">${esc(r.runStatus)}</span>` : ''}${r.include ? '' : '<span class="rh-tag" style="color:var(--faint);background:var(--panel-2)">left out</span>'}</div>
    <div class="rh-kpis" style="margin-bottom:14px">${STATUSES.map((s) => `<div class="card rh-kpi" style="--c:${COLOR[s]};cursor:default"><span class="l">${s}</span><span class="v">${r.counts[s]}</span></div>`).join('')}${isParent ? `<div class="card rh-kpi" style="cursor:default"><span class="l">Pass rate</span><span class="v">${esc(rate(r.finalRate))}</span><span class="s">first run ${esc(rate(r.firstRate))}</span></div>` : ''}</div>
    ${d.reruns.length ? `<div class="small muted mb">Reruns: ${d.reruns.map((x) => `<a href="#" data-sub-run="${esc(x.id)}">rerun ${x.rerunNo}</a> <span class="faint">(${x.counts.Pass} pass, ${x.counts.Fail} fail${x.include ? '' : ', left out'})</span>`).join(' · ')}</div>` : ''}
    ${d.partials?.length ? `<div class="small muted mb" title="Runs of a few TCs or files after this run and before the next full run: their results count for this run's final result, like a rerun's">Later partial runs: ${d.partials.map((x) => `<a href="#" data-sub-run="${esc(x.id)}">${esc(when(x.startedAt))}</a> <span class="faint">(${x.counts.Pass} pass, ${x.counts.Fail} fail)</span>`).join(' · ')}</div>` : ''}
    ${
      c
        ? `<h3 style="margin:6px 0 8px" title="${r.scope === 'partial' ? 'The full run this partial run counts for, as it stood when this run started' : 'The full run before this one, after its reruns and partial runs'}">Against the ${r.scope === 'partial' && c.with.scope === 'full' ? 'full ' : ''}run before <span class="faint small" style="font-weight:400">${esc(when(c.with.at))}${c.with.label ? ` · ${esc(c.with.label)}` : ''}</span></h3>
      <div class="rh-cmp mb">${cmpBox('fixed', c.fixed, 'var(--ok)')}${cmpBox('new failures', c.broke, 'var(--bad)')}${cmpBox('still failing', c.still, 'var(--warn)')}${cmpBox('new TCs', c.added, 'var(--brand)')}${cmpBox('not in this run', c.gone, 'var(--faint)')}</div>`
        : ''
    }
    ${d.errors.length ? `<h3 style="margin:6px 0 8px">Errors</h3><div class="card mb" style="box-shadow:none">${errorTable({ ...v, failCategories: d.failCategories, commands: d.commands }, d.errors, 'm')}</div>` : ''}
    <div class="row" style="margin:6px 0 8px;justify-content:space-between"><h3 style="margin:0">TCs</h3>
      <div class="row"><span class="rh-fchips">${['', ...STATUSES]
        .filter((s) => !s || n(s))
        .map(
          (s) =>
            `<button class="rh-fchip ${view.st === s ? 'on' : ''}" data-rst="${s}" style="--c:${COLOR[s] || 'var(--brand)'}">${s || 'All'} <b>${n(s)}</b></button>`
        )
        .join('')}</span>
      <label class="rh-search">${icon('search')}<input id="rh-rq" placeholder="TC, title or error" autocomplete="off"></label></div></div>
    <div class="rh-scroll" style="max-height:420px" id="rh-rtable">${table()}</div>
    ${cmdAll || (d.rcaSheet && isParent) || hasReport(r.id) ? `<div class="row" style="margin-top:14px;justify-content:flex-end">${hasReport(r.id) ? reportLink(r.id, 'Report', 'btn ghost') : ''}${d.rcaSheet && isParent ? `<button class="btn ghost" data-m-rca title="Download the RCA sheet of this run (CSV, the team layout)">${icon('download')} RCA sheet</button>` : ''}${cmdAll ? `<button class="btn ghost" data-m-cmdall title="Copy the command, to run it in a terminal">${icon('terminal')} Copy command</button>${rerunBtn('data-m-rerunall', `Re-run the ${r.failedOpen} failure(s)`, 'btn primary')}` : ''}</div>` : ''}`;
  const body = m.el.querySelector('.modal-body');
  const paint = () => {
    body.querySelector('#rh-rtable').innerHTML = table();
    body.querySelectorAll('[data-rst]').forEach((b) => b.classList.toggle('on', b.dataset.rst === view.st));
  };
  body.onclick = (e) => {
    const st = e.target.closest('[data-rst]');
    if (st) return ((view.st = st.dataset.rst), paint());
    const tc = e.target.closest('[data-tc]');
    if (tc) return showTc(byId.get(tc.dataset.tc));
    const sub = e.target.closest('[data-sub-run]');
    if (sub) return (e.preventDefault(), m.close(), openRun(sub.dataset.subRun));
    const more = e.target.closest('[data-more]');
    if (more) return more.replaceWith(...pillNodes(more.dataset.more.split(','), byId));
    if (e.target.closest('[data-m-cmdall]')) copy(cmdAll);
    if (e.target.closest('[data-m-rca]')) downloadRca(r.id);
    if (e.target.closest('[data-m-rerunall]')) startRerun(r.id, null, m.close);
  };
  let t;
  body.querySelector('#rh-rq').oninput = (e) => {
    clearTimeout(t);
    t = setTimeout(() => ((view.q = e.target.value), paint()), 120);
  };
  bindErrors(body, m.close);
}

function pillNodes(ids, byId) {
  const box = document.createElement('div');
  box.innerHTML = pills(ids, byId, ids.length);
  return [...box.firstElementChild.childNodes];
}

function editLabel(r) {
  const m = modal(
    'Run label',
    `<label class="field">Label for ${esc(r.id)}<input id="rh-l" value="${esc(r.label)}" maxlength="120"><span class="help">Empty = the label it was recorded with${r.recordedLabel ? ` (${esc(r.recordedLabel)})` : ''}.</span></label>`,
    {
      okLabel: 'Save',
      onOk: async () => {
        await api('run-history/label', {
          body: { repo: S.repo, runId: r.id, label: m.el.querySelector('#rh-l').value }
        });
        await reload();
      }
    }
  );
}

function editFolder(v) {
  const m = modal(
    'Run history folder',
    `<label class="field">Folder with run-history.config.json for ${esc(S.repo)}<input id="rh-f" value="${esc(v.folderSetting)}" placeholder="(default)"><span class="help">Empty = the default: the kit recorder’s folder for this repo (~/.ai-kit/run-history/repos/${esc(S.repo)}, made by <span class="mono">record.mjs --setup</span>), else tools/run-history in the repo. KCT_HISTORY_HOME, when set for the recorder and the dashboard, moves the default. Relative to the repo, or a full path.</span></label>`,
    {
      okLabel: 'Save',
      onOk: async () => {
        await api('run-history/folder', { body: { repo: S.repo, folder: m.el.querySelector('#rh-f').value } });
        await reload();
      }
    }
  );
}

function importSheet(v) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.csv,.xlsx,.tsv,.txt';
  inp.onchange = async () => {
    const f = inp.files?.[0];
    if (!f) return;
    try {
      const data = await readFile(f);
      const send = async (sheetName) => {
        const r = await api('run-history/sheet', {
          body: { repo: S.repo, module: v.module, name: f.name, data, sheetName }
        });
        if (r.choose) {
          const m = modal(
            'Which tab?',
            `<label class="field">Tab of ${esc(f.name)}<select id="rh-tab">${r.choose.map((n) => `<option>${esc(n)}</option>`).join('')}</select></label>`,
            {
              okLabel: 'Import',
              onOk: async () => send(m.el.querySelector('#rh-tab').value)
            }
          );
          return;
        }
        await reload();
        const bad = S.v?.sheetIssues || [];
        toast(
          bad.length
            ? `Imported ${r.rows} rows, but the sheet does not fit the layout: see the warning on top`
            : `Imported ${r.rows} rows`
        );
      };
      await send('');
    } catch (e) {
      toast(e.message);
    }
  };
  inp.click();
}

function exportCsv(v) {
  // A cell a spreadsheet would run as a formula (=, +, -, @, tab or CR first) gets a leading ' so it shows as text;
  // plain numbers stay numbers. Same rule as the RCA sheet (noFormula in run-history.mjs).
  const q = (v) => {
    const s = String(v ?? '');
    return `"${(/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d+(?:\.\d+)?%?$/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  const head = [
    'TC',
    'Title',
    'Latest',
    'Fail category',
    'Category source',
    'Previous',
    'Streak',
    'Flips',
    'Passed',
    'Ran',
    'Passed on rerun',
    'Computed status',
    ...v.grid.map((g) => when(g.at))
  ];
  const cell = (c) => (c ? `${c.rr ? `${c.first}>${c.s}` : c.s}${c.cat?.value ? ` (${c.cat.value})` : ''}` : '');
  const lines = [head.map(q).join(',')].concat(
    v.tcs.map((t) =>
      [
        t.id,
        t.title,
        t.latest,
        t.category?.value || '',
        t.category?.source || '',
        t.previous,
        t.streak,
        t.flips,
        t.passCount,
        t.ranCount,
        t.passedOnRerun ? 'yes' : '',
        t.computedAb,
        ...t.timeline.map(cell)
      ]
        .map(q)
        .join(',')
    )
  );
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff) + lines.join('\r\n')], { type: 'text/csv' }));
  a.download = `run-history-${v.module}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------------------------------------------------------------------------------------------------------------
// The screen
// ---------------------------------------------------------------------------------------------------------------

async function reload() {
  // Only while Run history is on screen: a delayed reload (after Stop, when a job ends) must not replace another screen.
  if (!S.view?.isConnected || !S.view.querySelector('.rh-root')) return;
  const y = window.scrollY;
  await renderRunHistory(S.view, S.h);
  window.scrollTo(0, y);
}

// One set of page-wide listeners: "/" focuses the search, a click outside closes the copy menu.
if (!globalThis.__rhKeys) {
  globalThis.__rhKeys = true;
  document.addEventListener('keydown', (e) => {
    if (
      e.key !== '/' ||
      e.ctrlKey ||
      e.metaKey ||
      ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) ||
      document.querySelector('.overlay')
    )
      return;
    const q = document.getElementById('rh-q') || document.getElementById('rh-sq');
    if (q) (e.preventDefault(), q.focus(), q.select());
  });
  document.addEventListener('click', (e) => {
    document.querySelectorAll('.rh-menu[open]').forEach((d) => !d.contains(e.target) && d.removeAttribute('open'));
  });
}

export async function renderRunHistory(view, h) {
  ({ esc, icon, api, toast, copy, modal, emptyState } = h);
  S.view = view;
  S.h = h;
  if (!document.getElementById('rh-style')) {
    const s = document.createElement('style');
    s.id = 'rh-style';
    s.textContent = STYLE;
    document.head.append(s);
  }
  h.setTitle(
    'Run history',
    'Recorded test runs: trends, TC history, reruns and the test-case sheet. Script only; AI only when you ask for it (triage, category suggestions).'
  );
  const repos = h.repos();
  if (!repos.length) {
    view.innerHTML = `<div class="card">${emptyState('test', 'No repos found', 'Set the folder with your repos in <a href="#/settings">Settings</a>.')}</div>`;
    return;
  }
  // The repo picked on this screen is remembered; otherwise the dashboard's repo, moved to one that has run history.
  const chosen = repos.some((r) => r.name === ui.repo);
  const repo = chosen ? ui.repo : h.repo();
  if (!view.querySelector('.rh-root'))
    view.innerHTML = `<div class="rh-root"><div class="rh-skel" style="height:38px;width:420px;margin-bottom:16px"></div><div class="rh-kpis">${'<div class="rh-skel" style="height:86px"></div>'.repeat(6)}</div><div class="rh-skel" style="height:260px"></div></div>`;
  let v;
  try {
    v = await api(`run-history?repo=${encodeURIComponent(repo)}&module=${encodeURIComponent(ui.module || '')}`);
  } catch (e) {
    // Kept inside .rh-root: the screen is still Run history, so a later automatic reload can replace the error.
    view.innerHTML = `<div class="rh-root"><div class="notice bad">${icon('warn')}<div>${esc(e.message)}</div></div></div>`;
    return;
  }
  if (!chosen && !v.configFound && v.withHistory?.length) {
    ui.repo = v.withHistory[0];
    ui.module = '';
    keep();
    return renderRunHistory(view, h);
  }
  if (v.module) ui.module = v.module;
  S.repo = repo;
  S.v = v;
  S.at = Date.now();
  draw();
}

const chev = () => icon('chev', 'style="width:12px;height:12px;transform:rotate(90deg);margin-left:2px"');

/** Two sections on top: repo, module and Re-run with the latest run under them; then Sheet, Export, reload and settings. */
function topHtml(v, full) {
  const repoSel = `<select id="rh-repo">${S.h
    .repos()
    .map((r) => `<option value="${esc(r.name)}" ${r.name === S.repo ? 'selected' : ''}>${esc(r.name)}</option>`)
    .join('')}</select>`;
  const modSel = v.modules?.length
    ? `<label class="mod"><small>Module</small><select id="rh-mod">${v.modules.map((m) => `<option value="${esc(m.id)}" ${m.id === v.module ? 'selected' : ''}>${esc(m.title)}</option>`).join('')}</select></label>`
    : '';
  const l = v.latestRun;
  // Second line of the first section: what the latest run was (its numbers are in the strip under this card).
  let whenBox = '';
  if (full && l) {
    const bits = [
      `<span>Latest run <b title="${esc(when(l.at))}">${esc(ago(l.at))}</b></span>`,
      l.label ? `<span class="rh-tag">${esc(l.label)}</span>` : '',
      l.branch
        ? `<span title="Branch and commit">${icon('pr')}<b>${esc(l.branch)}</b>${l.commit ? ` <span class="mono faint">@ ${esc(l.commit)}</span>` : ''}</span>`
        : '',
      l.runner ? `<span>by <b>${esc(l.runner)}</b></span>` : '',
      l.env ? `<span title="Environment">${esc(l.env)}</span>` : '',
      `<span>${v.tcs.length} TCs · ${v.runs.filter((r) => r.type === 'run').length} run(s)${l.reruns ? ` · ${l.reruns} rerun(s)` : ''}</span>`,
      `<a href="#" data-open-run="${esc(l.id)}">Details →</a>`
    ].filter(Boolean);
    whenBox = `<div class="rh-when">${bits.join('')}</div>`;
  }

  // Re-run what still fails in the latest run, with the command to copy in its menu.
  let rerun = '';
  if (full && l?.final.Fail && canRerun()) {
    rerun = `<span class="rh-split">${rerunBtn(`data-rerun="${esc(l.id)}" title="Re-run the ${l.final.Fail} TC(s) still failing in the latest run"`, `Re-run ${l.final.Fail} failure(s)`, 'btn primary')}<details class="rh-menu"><summary class="btn primary" title="More">${chev()}</summary><div class="rh-menu-list r">
      <button data-copy-rerun="${esc(l.id)}">${icon('terminal')}Copy the command<small>To run it in a terminal yourself</small></button>
      <button data-goto="attention">${icon('warn')}Re-run by error group…<small>Needs attention → Errors in the latest run</small></button></div></details></span>`;
  }

  const L = v.sheet?.letters || {};
  const sh = v.sheet;
  const pend = v.sheetPending;
  const issues = v.sheetIssues || [];
  const layoutLine =
    v.sheetLayout === 'module'
      ? 'Own layout for this module'
      : v.sheetLayout === 'default'
        ? 'Default layout (same for every module)'
        : '';
  const sheetHd = sh
    ? `<b>${esc(sh.file)}</b>${sh.tab && sh.tab !== 'CSV' ? ` · ${esc(sh.tab)}` : ''}<br>${sh.rows} TCs · imported ${esc(ago(sh.at) || when(sh.at))}${layoutLine ? `<br>${esc(layoutLine)}` : ''}${
        issues.length
          ? `<div class="rh-lay-bad">${icon('warn')}<span><b>Does not fit this layout:</b> ${issues.map(esc).join('; ')}</span></div>`
          : ''
      }`
    : !v.sheetSetup
      ? `<b>No sheet layout in the config.</b><br>${pend ? `${esc(pend.file)} is imported and kept; it` : 'An imported sheet is kept and'} shows once a default <span class="mono">sheet</span> (or <span class="mono">modules.${esc(v.module)}.sheet</span>) is in run-history.config.json.`
      : `No test-case sheet yet. Import it to see the sheet columns, a computed status and the copy for the result column.${layoutLine ? `<br>${esc(layoutLine)}.` : ''}`;
  const dot = sh ? (issues.length ? 'var(--bad)' : 'var(--ok)') : pend ? 'var(--warn)' : 'var(--faint)';
  const dotTitle = sh
    ? issues.length
      ? 'Imported, does not fit the layout'
      : 'Imported'
    : pend
      ? 'Imported, waiting for a layout'
      : 'Not imported';
  const sheet = full
    ? `<details class="rh-menu"><summary class="btn">${icon('file')} Sheet <span class="rh-dot" style="--c:${dot}" title="${dotTitle}"></span>${chev()}</summary><div class="rh-menu-list" style="min-width:320px">
      <div class="hd">${sheetHd}</div>
      <button id="rh-import">${icon('upload')}${sh || pend ? 'Import again' : 'Import test-case sheet'}<small>.xlsx or .csv, exported from the sheet</small></button>
      ${
        sh
          ? `<hr>${
              // Only with a result column in the layout: without one there is no cell to name for the paste.
              L.gl
                ? `<button data-copy="col"${issues.length ? ' disabled' : ''}>${icon('copy')}Copy result column (${esc(L.gl)})<small>${issues.length ? 'Off: the sheet does not fit the layout, so the rows and column may be wrong' : `Latest result per sheet row, paste at ${esc(L.gl)}${sh.headerRow + 1}`}</small></button>`
                : ''
            }
      ${v.failCategories.length ? `<button data-copy="cat"${issues.length ? ' disabled' : ''}>${icon('copy')}Copy fail category<small>${issues.length ? 'Off until the sheet fits the layout' : 'Per sheet row, blank when not failing'}</small></button>` : ''}
      <button data-copy="pairs">${icon('copy')}Copy TC + result + category<small>Tab-separated, to check by eye</small></button>`
          : ''
      }</div></details>`
    : '';
  const exp = full
    ? `<details class="rh-menu"><summary class="btn">${icon('download')} Export${chev()}</summary><div class="rh-menu-list">
      <button id="rh-csv">${icon('download')}CSV<small>TC × run table with categories and status</small></button>
      <button id="rh-report">${icon('docs')}Report<small>One page to print or save as PDF</small></button></div></details>`
    : '';
  const more = `<details class="rh-menu"><summary class="icon-btn" title="Settings">${icon('settings')}</summary><div class="rh-menu-list r" style="min-width:320px">
      <div class="hd">Run history folder${v.folderSetting ? '' : ' <span class="faint">(default)</span>'}<br><b style="word-break:break-all">${esc(v.folder || v.folderSetting || '')}</b>${v.runsDir ? `<br>Run files: <span class="mono" style="word-break:break-all">${esc(v.runsDir)}</span>` : ''}</div>
      <button id="rh-folder">${icon('folder')}Change folder…<small>Where run-history.config.json is</small></button>
      ${v.runsDir ? `<button data-rh-copy="${esc(v.runsDir)}">${icon('copy')}Copy the run files path</button>` : ''}</div></details>`;
  // One card: repo and module with Re-run on the same line, the latest run under them, then (below a divider) the
  // sheet, export, compare, reload and settings.
  const runMod =
    v.configFound && v.commands?.run
      ? `<button class="btn primary" id="rh-runmod" ${rerunBusy() ? 'disabled title="A test run is running"' : 'title="Run a module from here, recorded: options, environment for this run, steps before and after"'}>${icon('play')} Run module</button>`
      : '';
  return `<div class="card rh-top"><div class="rh-row"><div class="rh-ctx"><label class="repo"><small>Repo</small>${repoSel}</label>${modSel}</div>${rerun || runMod ? `<div class="rh-go">${rerun}${runMod}</div>` : ''}</div>${whenBox}
    <div class="rh-toolbar">${sheet}${exp}${full && v.runs.filter((r) => r.type === 'run').length > 1 ? `<button class="btn" id="rh-compare" title="Compare any two runs: by date, label or branch">${icon('chart')} Compare</button>` : ''}${v.commands?.clean ? `<button class="btn" id="rh-cleanbtn" title="Remove leftover test data with the repo's sweepers: a dry run first">${icon('trash')} Clean up test data</button>` : ''}<span class="spacer"></span>
    <button class="icon-btn" id="rh-refresh" title="Reload the runs (loaded ${esc(new Date(S.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))})">${icon('refresh')}</button>${more}</div></div>`;
}

/** The latest run's numbers in one joined strip (click one to open those TCs in the grid, a rate for the run). */
function stripHtml(v) {
  const l = v.latestRun;
  if (!l) return '';
  const prev = v.trend.length > 1 ? v.trend[v.trend.length - 2] : null;
  const delta = (d, good) => {
    if (d === null || d === undefined || !Number.isFinite(d) || Math.abs(d) < 0.05) return '';
    const up = d > 0;
    return `<span class="rh-delta ${(up && good === 'up') || (!up && good === 'down') ? 'good' : 'bad'}" title="Against the run before">${up ? '▲' : '▼'}${Math.round(Math.abs(d) * 10) / 10}</span>`;
  };
  const dl = (s) => (prev?.counts ? l.final[s] - prev.counts[s] : null);
  // Small trend line of a rate over the last runs (no axis: the number next to it is the value).
  const spark = (key, col) => {
    const pts = v.trend
      .slice(-12)
      .map((t) => t[key])
      .filter((x) => x !== null && x !== undefined);
    if (pts.length < 2) return '';
    const lo = Math.min(...pts);
    const hi = Math.max(...pts);
    const span = hi - lo || 1;
    const xy = pts
      .map((p, i) => `${((i / (pts.length - 1)) * 68 + 1).toFixed(1)},${(20 - ((p - lo) / span) * 17).toFixed(1)}`)
      .join(' ');
    return `<svg class="rh-spk" viewBox="0 0 70 22" aria-hidden="true"><polyline points="${xy}" fill="none" stroke="${col}" stroke-width="${col === 'var(--brand)' ? 2 : 1.5}" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  };
  const cell = (go, label, value, sub, c, extra = '') =>
    `<button class="rh-sc" data-kpi="${go}" ${c ? `style="--c:${c}"` : ''} title="${go === 'run' ? 'Open the latest run' : `Show the ${esc(label)} TCs in the grid`}"><span class="l">${c ? '<i></i>' : ''}${esc(label)}</span><span class="v">${esc(value)}${extra}</span><span class="s">${esc(sub)}</span></button>`;
  const dr = (a, b) => (a !== null && a !== undefined && b !== null && b !== undefined ? a - b : null);
  return `<div class="card rh-strip">
    ${cell('Pass', 'Pass', l.final.Pass, `first run ${l.first.Pass}`, COLOR.Pass, delta(dl('Pass'), 'up'))}
    ${cell('Fail', 'Fail', l.final.Fail, `first run ${l.first.Fail}`, COLOR.Fail, delta(dl('Fail'), 'down'))}
    ${cell('Flaky', 'Flaky', l.final.Flaky, 'passed only on a retry', COLOR.Flaky, delta(dl('Flaky'), 'down'))}
    ${cell('Skipped', 'Skipped', l.final.Skipped, 'not run', COLOR.Skipped)}
    ${cell('run', 'First run', rate(l.firstRate), 'pass rate', '', `${delta(dr(l.firstRate, prev?.firstRate), 'up')}${spark('firstRate', 'var(--faint)')}`)}
    ${cell('run', 'Final', rate(l.finalRate), `after ${l.reruns} rerun(s)`, '', `${delta(dr(l.finalRate, prev?.finalRate), 'up')}${spark('finalRate', 'var(--brand)')}`)}
  </div>`;
}

function draw() {
  const { view, v } = S;
  const head = topHtml(v, !!(v.configFound && v.runs?.length));

  if (!v.configFound || !v.runs?.length) {
    // No runs yet: Clean up test data (the toolbar button) still opens, under the empty state.
    const cleanAlone = !!(v.configFound && v.commands?.clean && ui.tab === 'clean');
    view.innerHTML = `<div class="rh-root">${head}${runLiveHtml(v)}<div class="card">${emptyState(
      'test',
      v.configFound ? 'No recorded runs yet' : 'Run history is not set up in this repo',
      v.configFound
        ? `Record a run with the recorder, from the repo’s root${v.recordCmd ? ' (the command below; see the README next to the recorder)' : ''}. Runs show here when they finish.${
            v.module
              ? '<br>The module must be in <code>KCT_HISTORY_MODULES</code> of the recorder’s <code>.env</code> (or set to <code>all</code>).'
              : ''
          }`
        : `${esc(v.note || '')}. The repo needs a recorder that writes run files and a <code>run-history.config.json</code>.`,
      v.configFound && v.recordCmd
        ? `<div class="row" style="justify-content:center;gap:8px;margin-top:4px"><code class="mono small" style="word-break:break-all">${esc(v.recordCmd)}</code><button class="btn sm" data-rh-copy="${esc(v.recordCmd)}">${icon('copy')} Copy</button></div>`
        : ''
    )}</div>${cleanAlone ? '<div id="rh-body" class="mt"></div>' : ''}</div>`;
    bindRoot();
    if (cleanAlone) paintBody();
    followRun();
    return;
  }

  const att = new Set([...v.attention.newFailures, ...v.attention.failingStreak]).size;
  const tabs = `<div class="tabs rh-tabs">${TABS.filter(([k]) => k !== 'clean' || v.commands?.clean)
    .map(
      ([k, label]) =>
        `<button class="${ui.tab === k ? 'on' : ''}" data-tab="${k}">${label}${k === 'attention' && att ? ` <span class="rh-count hot">${att}</span>` : ''}${k === 'grid' ? ` <span class="rh-count">${v.tcs.length}</span>` : ''}${k === 'reports' && v.reportIds?.length ? ` <span class="rh-count">${v.reportIds.length}</span>` : ''}</button>`
    )
    .join('')}</div>`;
  const warnings = v.warnings.length
    ? `<div class="notice warn mb">${icon('warn')}<div>${v.warnings.length === 1 ? esc(v.warnings[0]) : `<ul style="margin:0;padding-left:18px">${v.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`}</div></div>`
    : '';
  // Reports and Clean up are not about the latest full run: they stay open without one.
  if (!v.latestRun && !['reports', 'clean'].includes(ui.tab)) ui.tab = 'overview';
  if (ui.tab === 'clean' && !v.commands?.clean) ui.tab = 'overview';
  view.innerHTML = `<div class="rh-root">${head}${stripHtml(v)}${runLiveHtml(v)}${liveHtml(v)}${aiLiveHtml(v)}${warnings}${runsHtml(v)}${tabs}<div id="rh-body"></div>
    <div class="faint small mt">Recorded runs use one retry: a TC that passes only on the retry is <b>Flaky</b>, never Pass.</div></div>`;
  paintBody();
  bindRoot();
  // Select-all box: half ticked while some runs are in and some are left out.
  const all = view.querySelector('#rh-inc-all');
  if (all) all.indeterminate = v.runs.some((r) => r.include) && !v.runs.every((r) => r.include);
  const det = view.querySelector('#rh-runs');
  if (det)
    det.ontoggle = () => {
      S.runsOpen = det.open;
      const s = det.querySelector('summary > .faint.small:last-child');
      if (s) s.textContent = det.open ? 'Hide' : 'Show';
    };
  follow();
  followRun();
  followAi();
}

function paintBody() {
  const { v } = S;
  const byId = new Map((v.tcs || []).map((t) => [t.id, t]));
  const body = S.view.querySelector('#rh-body');
  if (!body) return;
  body.innerHTML =
    ui.tab === 'grid'
      ? gridHtml(v)
      : ui.tab === 'attention'
        ? attentionHtml(v, byId)
        : ui.tab === 'sheet'
          ? sheetHtml(v)
          : ui.tab === 'runtime'
            ? runtimeHtml(v)
            : ui.tab === 'reports'
              ? reportsHtml(v)
              : ui.tab === 'clean'
                ? cleanHtml(v)
                : overviewHtml(v);
  S.view.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === ui.tab));
  bindErrors(body);
  if (ui.tab === 'reports') loadReports();
  if (ui.tab === 'clean') loadClean();
}

function goGrid(change) {
  Object.assign(ui, CLEAR, change, { tab: 'grid' });
  keep();
  paintBody();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function bindRoot() {
  const root = S.view.querySelector('.rh-root');
  const { v } = S;
  const byId = new Map((v.tcs || []).map((t) => [t.id, t]));
  const paintResults = () => {
    const box = root.querySelector('#rh-results');
    if (box) box.innerHTML = gridResults(v);
    root.querySelectorAll('[data-fst]').forEach((b) => b.classList.toggle('on', b.dataset.fst === ui.latest));
    keep();
  };
  const paintTimes = () => {
    const box = root.querySelector('#rh-tresults');
    if (box) box.innerHTML = tcTimesTable(v);
    root.querySelectorAll('[data-rtst]').forEach((b) => b.classList.toggle('on', b.dataset.rtst === ui.rtSt));
    keep();
  };
  const paintSheet = () => {
    const box = root.querySelector('#rh-sresults');
    if (box) box.innerHTML = sheetResults(v);
    root.querySelector('#rh-sheetdiff')?.classList.toggle('on', !!ui.sheetDiff);
    keep();
  };
  let tip = null;

  root.onclick = async (e) => {
    const t = e.target;
    const at = (sel) => t.closest(sel);
    let el;
    if (at('.rh-menu-list button')) at('.rh-menu')?.removeAttribute('open');
    if ((el = at('[data-rtst]'))) return ((ui.rtSt = el.dataset.rtst), paintTimes());
    if (at('#rh-runmod')) return openRunModule();
    if ((el = at('[data-run-out]'))) return S.h.showJob?.(v.runJob, true);
    if ((el = at('[data-run-x]'))) return ((S.seenRun = el.dataset.runX), at('.rh-live')?.remove());
    if ((el = at('[data-run-soft]'))) return stopAfterCurrent(el);
    if ((el = at('[data-run-stop]'))) {
      if (
        !confirm(
          'Stop the run now? It ends at once: the run is not recorded, and the tests’ own clean-up does not run, so records they created may stay on stage. "Stop after current tests" lets the running tests finish and records what ran.'
        )
      )
        return;
      el.disabled = true;
      try {
        await api(`jobs/${encodeURIComponent(el.dataset.runStop)}/stop`, { body: {} });
        toast('Stopping the run…');
      } catch (err) {
        toast(err.message);
      }
      return setTimeout(reload, 1500);
    }
    // A report link opens in a new tab by itself; it must not also open the run row it sits in.
    if (at('[data-rep-open]') || at('a[download]')) return;
    if ((el = at('[data-rep-all]')))
      return (e.preventDefault(), (ui.repAll = !!el.dataset.repAll), keep(), paintBody());
    if (at('#rh-rep-check')) return loadReports(true);
    if ((el = at('[data-rep-pin]')))
      return reportAction(
        'run-history/reports/pin',
        { id: el.dataset.repPin, pinned: !el.dataset.on },
        el.dataset.on ? 'Unpinned' : 'Pinned: kept on top of the newest reports'
      );
    if ((el = at('[data-rep-del]'))) {
      if (
        !confirm(
          'Remove this report? It is not taken from the repo again. The run and its results stay in Run history.'
        )
      )
        return;
      return reportAction('run-history/reports/delete', { id: el.dataset.repDel, confirmed: true }, 'Report removed');
    }
    if ((el = at('[data-tab]'))) return ((ui.tab = el.dataset.tab), keep(), paintBody());
    if (at('#rh-cl-preview')) return startClean(true, at('#rh-cl-preview'));
    if (at('#rh-cl-remove')) return startClean(false, at('#rh-cl-remove'));
    if (at('#rh-cl-direct')) return startClean(false, at('#rh-cl-direct'), true);
    if ((el = at('[data-cl-hide]'))) return ((S.clHide = el.dataset.clHide), paintBody());
    if ((el = at('[data-cl-names]'))) return showCleanNames(el.dataset.clNames, el.dataset.clKind || '');
    if (at('[data-cl-out]')) return (e.preventDefault(), S.h.showJob?.(S.cl?.d?.job, true));
    if ((el = at('[data-cl-stop]'))) {
      const id = el.dataset.clStop;
      return askClean(
        'Stop the clean-up?',
        '<div class="muted">What it removed so far stays removed; the rest is left for the next one.</div>',
        'Stop it',
        async () => {
          await api(`jobs/${encodeURIComponent(id)}/stop`, { body: {} });
          setTimeout(() => loadClean(true), 1000);
        }
      );
    }
    if (at('#rh-cleanbtn')) {
      ui.tab = 'clean';
      keep();
      if (S.view.querySelector('#rh-body')) paintBody();
      else draw();
      return (S.view.querySelector('.rh-tabs') || S.view.querySelector('#rh-body'))?.scrollIntoView({
        behavior: 'smooth',
        block: 'start'
      });
    }
    if ((el = at('[data-rh-copy]'))) return copy(el.dataset.rhCopy);
    if ((el = at('[data-rerun]'))) return (e.preventDefault(), startRerun(el.dataset.rerun, null));
    if ((el = at('[data-job-open]'))) return S.h.showJob?.(v.rerunJob, true);
    if ((el = at('[data-ai-open]'))) return S.h.showJob?.(v.aiJob, true);
    if ((el = at('#rh-ai-cats')))
      return (
        v.latestRun &&
        startAi(
          'categories',
          { runId: v.latestRun.id },
          `${el.dataset.n} error group(s) of the latest run have no fail category`
        )
      );
    if ((el = at('#rh-compare'))) return openCompare();
    if ((el = at('[data-rca]'))) return (e.stopPropagation(), downloadRca(el.dataset.rca));
    if ((el = at('[data-job-stop]'))) {
      if (
        !confirm(
          'Stop the rerun now? It ends at once: nothing is recorded, and the tests’ own clean-up does not run, so records they created may stay on stage (the module’s sweep spec in tests/maintenance removes runtime records).'
        )
      )
        return;
      el.disabled = true;
      try {
        await api(`jobs/${encodeURIComponent(el.dataset.jobStop)}/stop`, { body: {} });
        toast('Stopping the rerun…');
      } catch (err) {
        toast(err.message);
      }
      return setTimeout(reload, 1500);
    }
    if ((el = at('[data-live-x]'))) return ((S.seen = el.dataset.liveX), at('.rh-live')?.remove());
    if ((el = at('[data-copy]'))) {
      if (el.disabled) return;
      at('.rh-menu')?.removeAttribute('open');
      const k = el.dataset.copy;
      const L = v.sheet.letters;
      if (k === 'col' && L.gl)
        (copy(v.columnCopy.map((r) => r.status).join('\n')),
          toast(
            `Paste at ${L.gl}${v.sheet.headerRow + 1}: one line per sheet row, in the order of the imported sheet`
          ));
      if (k === 'cat')
        (copy(v.columnCopy.map((r) => (r.status === 'Fail' ? r.category : '')).join('\n')),
          toast(`Paste in row ${v.sheet.headerRow + 1} of the column you keep it in`));
      if (k === 'pairs')
        copy(v.columnCopy.map((r) => [r.id, r.status, r.status === 'Fail' ? r.category : ''].join('\t')).join('\n'));
      return;
    }
    if (at('input[type=checkbox], select')) return;
    if ((el = at('[data-label]')))
      return (e.preventDefault(), editLabel(v.runs.find((r) => r.id === el.dataset.label)));
    if ((el = at('[data-copy-rerun]')))
      return copy(rerunCmd(v, el.dataset.copyRerun, v.runs.find((r) => r.id === el.dataset.copyRerun)?.open));
    if ((el = at('[data-open-run]'))) return (e.preventDefault(), openRun(el.dataset.openRun));
    if ((el = at('[data-cmd]'))) return; // handled by bindErrors
    if ((el = at('[data-tc]'))) return showTc(byId.get(el.dataset.tc));
    if ((el = at('[data-run]'))) return openRun(el.dataset.run);
    if ((el = at('[data-pt]'))) return openRun(trendOf(v)[Number(el.dataset.pt)]?.id);
    if (at('[data-partial]')) {
      ui.partial = !ui.partial;
      keep();
      return paintBody();
    }
    // The strip and the category bars count the latest run's final results: open exactly those TCs.
    if ((el = at('[data-kpi]')))
      return el.dataset.kpi === 'run' ? openRun(v.latestRun.id) : goGrid({ inLatest: el.dataset.kpi });
    if ((el = at('[data-catgo]'))) return goGrid({ inLatest: 'Fail', cat: el.dataset.catgo });
    if ((el = at('[data-goto]'))) {
      e.preventDefault();
      ui.tab = el.dataset.goto;
      keep();
      paintBody();
      return root.querySelector('#rh-errors')?.scrollIntoView({ behavior: 'smooth' });
    }
    if ((el = at('[data-fst]'))) return ((ui.latest = el.dataset.fst), (ui.inLatest = ''), paintResults());
    if ((el = at('[data-copyids]'))) return copy(el.dataset.copyids.split(',').join('\n'));
    if ((el = at('[data-more]'))) return el.replaceWith(...pillNodes(el.dataset.more.split(','), byId));
    if ((el = at('[data-bf]'))) return ((ui.sheetBy = { name: el.dataset.bf, value: el.dataset.bv }), paintSheet());
    if (at('#rh-sheetby-x')) return (e.preventDefault(), (ui.sheetBy = null), paintSheet());
    if (at('#rh-sheetdiff')) return ((ui.sheetDiff = !ui.sheetDiff), paintSheet());
    if (at('#rh-clear')) {
      e.preventDefault();
      Object.assign(ui, CLEAR);
      keep();
      return paintBody();
    }
    if (at('#rh-refresh')) return reload().then(() => toast('Run history reloaded'));
    if (at('#rh-folder')) return (e.preventDefault(), editFolder(v));
    if (at('#rh-import')) return importSheet(v);
    if (at('#rh-csv')) return exportCsv(v);
    if (at('#rh-report'))
      return window.open(
        `/api/run-history/report?repo=${encodeURIComponent(S.repo)}&module=${encodeURIComponent(v.module)}`,
        '_blank'
      );
  };

  root.onchange = async (e) => {
    const t = e.target;
    if (t.id === 'rh-repo') return ((ui.repo = t.value), (ui.module = ''), resetFilters(), keep(), reload());
    if (t.id === 'rh-mod') return ((ui.module = t.value), resetFilters(), keep(), reload());
    if (t.id === 'rh-inc-all') {
      const ids = v.runs.map((r) => r.id);
      if (
        !t.checked &&
        !confirm(
          `Leave all ${ids.length} run(s) of this module out? The trend, grid and copy show nothing until you tick runs again (the files stay).`
        )
      ) {
        t.checked = true;
        return;
      }
      try {
        await api('run-history/include-many', { body: { repo: S.repo, runIds: ids, include: t.checked } });
        toast(t.checked ? `All ${ids.length} run(s) included` : `All ${ids.length} run(s) left out`);
        await reload();
      } catch (err) {
        t.checked = !t.checked;
        toast(err.message);
      }
      return;
    }
    if (t.dataset.inc) {
      try {
        await api('run-history/include', { body: { repo: S.repo, runId: t.dataset.inc, include: t.checked } });
        toast(t.checked ? 'Run included' : 'Run left out');
        await reload();
      } catch (err) {
        t.checked = !t.checked;
        toast(err.message);
      }
      return;
    }
    if (t.dataset.f) return ((ui[t.dataset.f] = t.value), paintResults());
    if (t.matches('[data-rts]')) return ((ui.rtSort = t.value), paintTimes());
    if (t.dataset.clMod !== undefined || t.id === 'rh-cl-age' || t.id === 'rh-cl-acc') {
      const f = cleanForm();
      if (t.dataset.clMod !== undefined) {
        const ready = (S.cl?.d?.modules || []).filter((m) => m.sweeper).map((m) => m.id);
        const set = new Set((f.modules || ready).filter((id) => ready.includes(id)));
        if (t.checked) set.add(t.dataset.clMod);
        else set.delete(t.dataset.clMod);
        f.modules = [...set];
      }
      if (t.id === 'rh-cl-age') f.minAge = Math.min(720, Math.max(1, Math.round(Number(t.value)) || 6));
      if (t.id === 'rh-cl-acc') f.account = Number(t.value) || 1;
      keepCleanForm(f);
      return paintBody();
    }
    if (t.id === 'rh-rep-keep') {
      const n = Number(t.value);
      // Reports past the newest n of their own module.
      const per = {};
      for (const r of S.rep?.d?.reports || []) if (!r.pinned) per[r.module] = (per[r.module] || 0) + 1;
      const over = Object.values(per).reduce((s, c) => s + Math.max(0, c - n), 0);
      if (
        over > 0 &&
        !confirm(`Keep the newest ${n} per module? The ${over} older unpinned report(s) are removed now.`)
      )
        return (t.value = String(S.rep.d.keep));
      return reportAction('run-history/reports/keep', { keep: n }, `Keeping the newest ${n} reports per module`);
    }
  };

  let timer;
  root.oninput = (e) => {
    const t = e.target;
    if (t.id !== 'rh-q' && t.id !== 'rh-sq' && t.id !== 'rh-tq') return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (t.id === 'rh-q') ((ui.q = t.value), paintResults());
      else if (t.id === 'rh-tq') ((ui.rtQ = t.value), paintTimes());
      else ((ui.sheetQ = t.value), paintSheet());
    }, 120);
  };
  root.onkeydown = (e) => {
    if (
      e.key === 'Escape' &&
      (e.target.id === 'rh-q' || e.target.id === 'rh-sq' || e.target.id === 'rh-tq') &&
      e.target.value
    ) {
      e.target.value = '';
      e.target.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };

  // Trend tooltip.
  root.onmouseover = (e) => {
    const g = e.target.closest?.('[data-pt]');
    const box = g?.closest('.rh-trend');
    if (!g || !box) return;
    const p = trendOf(v)[Number(g.dataset.pt)];
    const dot = g.querySelector('.rh-anchor').getBoundingClientRect();
    const b = box.getBoundingClientRect();
    tip?.remove();
    tip = document.createElement('div');
    tip.className = 'rh-tip';
    tip.innerHTML = `<b>${esc(when(p.at))}</b>${p.scope === 'partial' ? ' · partial run' : ''}${p.label ? ` · ${esc(p.label)}` : ''}<br>Final <b>${esc(rate(p.finalRate))}</b> · first run ${esc(rate(p.firstRate))}<br>${p.counts ? `${p.counts.Pass} pass · ${p.counts.Fail} fail · ${p.counts.Flaky} flaky` : ''}${p.durationS != null ? `<br>Took ${esc(dur(p.durationS))}${p.rerunS ? ` + ${esc(dur(p.rerunS))} reruns` : ''}` : ''}${p.branch ? `<br><span style="opacity:.75">${esc(p.branch)}</span>` : ''}`;
    tip.style.left = `${dot.left - b.left + dot.width / 2}px`;
    tip.style.top = `${dot.top - b.top}px`;
    box.append(tip);
  };
  root.onmouseout = (e) => {
    if (e.target.closest?.('[data-pt]') && !e.relatedTarget?.closest?.('[data-pt]')) tip?.remove();
  };
}
