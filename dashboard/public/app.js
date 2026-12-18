// Spidy AI Kit dashboard — the page. Plain JavaScript, no build step. Everything shown comes from the local server.
import { renderRunHistory } from './run-history.js';

// ---------------------------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------------------------

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
const SEV = ['Critical', 'High', 'Medium', 'Low'];

const ICON = {
  gitrepo:
    '<circle cx="6" cy="6" r="2"/><circle cx="6" cy="18" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 8v8M18 10c0 4-6 3-12 6"/>',
  queue: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12z"/><path d="M8 11h8M8 14h5"/>',
  book: '<path d="M4 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H4z"/><path d="M20 4h-4a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h5z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  docs: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h6"/>',
  palette:
    '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.6 0-.5-.3-.9-.3-1.4 0-.8.7-1.5 1.5-1.5H17a4 4 0 0 0 4-4c0-5-4-9.5-9-9.5z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7.5" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  review:
    '<path d="M9 12l2 2 4-4"/><path d="M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/>',
  idea: '<path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>',
  test: '<path d="M9 3h6M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3"/><path d="M7 15h10"/>',
  health: '<path d="M22 12h-4l-3 8L9 4l-3 8H2"/>',
  usage: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  activity: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  play: '<path d="M6 4l14 8-14 8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  ext: '<path d="M14 3h7v7M10 14 21 3M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/>',
  file: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>',
  warn: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
  plug: '<path d="M9 2v6M15 2v6"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v5"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  paperclip: '<path d="m21 12-8.5 8.5a5 5 0 0 1-7-7L14 5a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 8"/>',
  pr: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M6 8.5v7M18 15.5V9a3 3 0 0 0-3-3h-4M13 3l-2 3 2 3"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  users:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  max: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  restore: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  minus: '<path d="M5 12h14"/>',
  terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M13 15h4"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M8 14h.01M16 14h.01M9 18h6"/>',
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z"/>'
};
const icon = (name, extra = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${ICON[name] || ''}</svg>`;

async function api(path, opts = {}) {
  const init = { headers: {} };
  if (opts.body !== undefined) {
    init.method = 'POST';
    init.headers['Content-Type'] = 'application/json';
    init.headers['x-aikit'] = '1';
    init.body = JSON.stringify(opts.body);
  }
  const res = await fetch(`/api/${path}`, init);
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.error || `request failed (${res.status})`);
    err.data = data;
    throw err;
  }
  return data;
}

function ago(iso) {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString();
}
const dateStr = (iso) => (iso ? new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '');
const fmtK = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n ?? 0));
const plural = (n, w, many = null) => `${n} ${n === 1 ? w : many || `${w}s`}`;

// Notifications: every toast also lands in the bell (top right) so nothing is lost.
const NOTES = [];
let unread = 0;
function addNote(text, action) {
  NOTES.unshift({ text, action, at: new Date().toISOString() });
  NOTES.length = Math.min(NOTES.length, 60);
  unread++;
  drawBell();
}
function drawBell() {
  const b = $('#bell');
  if (b) b.innerHTML = `${icon('bell')}${unread ? `<span class="badge">${unread > 9 ? '9+' : unread}</span>` : ''}`;
}
function openBell() {
  let p = $('#bell-panel');
  if (p) return p.remove();
  unread = 0;
  drawBell();
  p = document.createElement('div');
  p.id = 'bell-panel';
  p.className = 'bell-panel';
  p.innerHTML = `<div class="row" style="padding:10px 14px;border-bottom:1px solid var(--line)"><b>Notifications</b><span class="spacer"></span><button class="btn sm ghost" id="bell-tour">Take the tour</button><button class="btn sm ghost" id="bell-tips" title="Show the tips you closed with X again">Show closed tips</button><button class="btn sm ghost" id="bell-clear">Clear</button></div>
    <div class="bell-list">${
      NOTES.length
        ? NOTES.map(
            (n, i) =>
              `<div class="bell-item"><div>${esc(n.text)}</div><div class="row small faint" style="margin-top:2px"><span>${ago(n.at)}</span>${n.action ? `<a href="#" data-na="${i}">${esc(n.action.label)}</a>` : ''}</div></div>`
          ).join('')
        : '<div class="muted small" style="padding:16px">Nothing yet. Finished tasks, saved settings and new review results show here.</div>'
    }</div>`;
  document.body.append(p);
  $$('[data-na]', p).forEach(
    (a) => (a.onclick = (e) => (e.preventDefault(), NOTES[a.dataset.na].action.run(), p.remove()))
  );
  $('#bell-clear', p).onclick = () => ((NOTES.length = 0), p.remove());
  $('#bell-tour', p).onclick = () => (p.remove(), startTour(0));
  $('#bell-tips', p).onclick = () => {
    DISMISSED.clear();
    saveDismissed();
    p.remove();
    route();
  };
}

// Tips and warnings on the pages get an X; a closed one stays closed (until "Show closed tips").
const DISMISSED = new Set(
  (() => {
    try {
      return JSON.parse(localStorage.getItem('aikit-dismissed') || '[]');
    } catch {
      return [];
    }
  })()
);
function saveDismissed() {
  try {
    localStorage.setItem('aikit-dismissed', JSON.stringify([...DISMISSED].slice(-200)));
  } catch {
    /* private mode */
  }
}
function noticeKey(el) {
  const t = el.textContent.replace(/\s+/g, ' ').trim().slice(0, 200);
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
  return `n${h}`;
}
function decorateNotices(root) {
  $$('.notice', root).forEach((n) => {
    if (
      n.dataset.x ||
      n.tagName === 'LABEL' ||
      n.classList.contains('no-x') ||
      n.closest('.modal, .drawer, .spidy, .run-embed, .bell-panel')
    )
      return;
    n.dataset.x = '1';
    const k = noticeKey(n);
    if (DISMISSED.has(k)) return n.remove();
    const b = document.createElement('button');
    b.className = 'notice-x';
    b.title = 'Close this tip';
    b.innerHTML = icon('x');
    b.onclick = () => {
      DISMISSED.add(k);
      saveDismissed();
      n.remove();
    };
    n.append(b);
  });
}

function toast(text, action) {
  addNote(text, action);
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<a>${esc(action.label)}</a>` : ''}`;
  if (action) $('a', el).onclick = () => (action.run(), el.remove());
  $('#toasts').append(el);
  setTimeout(() => el.remove(), action ? 9000 : 4500);
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied');
  } catch {
    toast('Could not copy');
  }
}

// Small, safe markdown: escapes everything first, then adds headings, lists, tables, code, bold, links.
function md(src) {
  const lines = String(src || '')
    .replace(/\r\n/g, '\n')
    .split('\n');
  const out = [];
  const inline = (s) =>
    esc(s)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|\W)\*([^*\s][^*]*)\*(?=\W|$)/g, '$1<i>$2</i>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const buf = [];
      while (++i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i]);
      out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`);
    } else if (/^#{1,4}\s/.test(l)) {
      const n = l.match(/^#+/)[0].length;
      out.push(`<h${n}>${inline(l.replace(/^#+\s*/, ''))}</h${n}>`);
    } else if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      i--;
      const cells = (r) =>
        r
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim());
      const body = rows.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r));
      const [head, ...rest] = body;
      out.push(
        `<table><thead><tr>${cells(head)
          .map((c) => `<th>${inline(c)}</th>`)
          .join('')}</tr></thead><tbody>${rest
          .map(
            (r) =>
              `<tr>${cells(r)
                .map((c) => `<td>${inline(c)}</td>`)
                .join('')}</tr>`
          )
          .join('')}</tbody></table>`
      );
    } else if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const ordered = /^\s*\d+\./.test(l);
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i]))
        items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      i--;
      out.push(
        `<${ordered ? 'ol' : 'ul'}>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`
      );
    } else if (l.trim()) {
      out.push(`<p>${inline(l)}</p>`);
    }
  }
  return `<div class="md">${out.join('')}</div>`;
}

const scoreClass = (s) => (s == null ? '' : s >= 85 ? 'good' : s >= 60 ? 'mid' : 'poor');
const scoreBadge = (s, big = false) =>
  s == null
    ? `<div class="score ${big ? 'big' : ''}" style="--p:0" title="No score"><span>–</span></div>`
    : `<div class="score ${big ? 'big' : ''} ${scoreClass(s)}" style="--p:${Math.max(0, Math.min(100, s))}" title="Score ${s}/100"><span>${s}</span></div>`;

function mergeChip(m) {
  if (!m) return '<span class="chip">Scan only</span>';
  const u = String(m).toUpperCase();
  const cls = u.includes('DO NOT') ? 'bad' : u.includes('WAIVER') ? 'warn' : 'ok';
  const text = u.includes('DO NOT')
    ? 'Do not merge'
    : u.includes('WAIVER')
      ? 'Merge with waivers'
      : u.includes('OK') || u === 'MERGE'
        ? 'OK to merge'
        : m;
  return `<span class="chip ${cls}">${esc(text)}</span>`;
}

const countChips = (c = {}) =>
  `<span class="counts">${SEV.map(
    (s) => `<span class="chip sev-chip sev-${s} ${c[s] ? '' : 'zero'}" title="${s}">${s[0]} ${c[s] || 0}</span>`
  ).join('')}</span>`;

const emptyState = (ic, title, text, extra = '') =>
  `<div class="empty">${icon(ic)}<h3>${esc(title)}</h3><p>${text}</p>${extra}</div>`;

const prLabel = (r) => (r.pr ? `PR #${r.pr}` : r.tag);

// ---------------------------------------------------------------------------------------------------------------
// State, navigation
// ---------------------------------------------------------------------------------------------------------------

const S = { data: null, loading: false };

// The left menu: a few single pages, and groups that open and close (more pages fit in later without a long list).
const NAV = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'projects', label: 'Projects', icon: 'folder' },
  { id: 'queue', label: 'My queue', icon: 'queue' },
  { id: 'activity', label: 'Activity', icon: 'activity' },
  {
    group: 'review',
    label: 'Review',
    icon: 'review',
    items: [
      ['prs', 'Pull requests', 'pr'],
      ['points', 'Feedback points', 'chat'],
      ['reviews', 'Reviews', 'review'],
      ['rules', 'Rules & ideas', 'book'],
      ['trends', 'Trends & people', 'trend']
    ]
  },
  {
    group: 'qa',
    label: 'QA & testing',
    icon: 'test',
    items: [
      ['progress', 'Module progress', 'chart'],
      ['runhistory', 'Run history', 'trend'],
      ['tests', 'Tests', 'test'],
      ['agents', 'Agents & commands', 'bot']
    ]
  },
  {
    group: 'kit',
    label: 'Kit',
    icon: 'spark',
    items: [
      ['docs', 'Docs & reports', 'docs'],
      ['health', 'Health', 'health'],
      ['usage', 'Tokens & saver', 'usage'],
      ['connections', 'Connections', 'plug'],
      ['guide', 'Setup guide', 'info']
    ]
  },
  { id: 'terminal', label: 'Terminal', icon: 'terminal' },
  { id: 'settings', label: 'Settings', icon: 'settings' }
];
const navOpen = (() => {
  try {
    return new Set(JSON.parse(localStorage.getItem('aikit-nav') || '["review","qa"]'));
  } catch {
    return new Set(['review', 'qa']);
  }
})();

function renderNav(active) {
  if (active === 'ideas') active = 'rules';
  const running = (S.data?.jobs || []).filter((j) => j.status === 'running').length;
  const badge = (id) =>
    id === 'activity' && running
      ? `<span class="count">${running}</span>`
      : id === 'rules' && S.data?.ideas
        ? `<span class="count" title="rule ideas waiting">${S.data.ideas}</span>`
        : id === 'queue' && S.data?.queueDue
          ? `<span class="count warn">${S.data.queueDue}</span>`
          : '';
  const link = (id, label, ic, sub = false) =>
    id === 'terminal'
      ? `<a href="#" data-spidy-terminal>${icon(ic)}<span>${label}</span><span class="faint small" style="margin-left:auto">pop-up</span></a>`
      : `<a href="#/${id}" class="${active === id ? 'active' : ''}${sub ? ' sub' : ''}">${icon(ic)}<span>${label}</span>${badge(id)}</a>`;
  $('#nav').innerHTML = NAV.map((n) => {
    if (!n.group) return link(n.id, n.label, n.icon);
    const has = n.items.some(([id]) => id === active);
    const open = navOpen.has(n.group) || has;
    return `<div class="nav-group ${open ? 'open' : ''}"><button class="nav-head" data-ng="${n.group}" aria-expanded="${open}">${icon(n.icon)}<span>${n.label}</span>${!open && n.items.some(([id]) => badge(id)) ? '<span class="dot-badge"></span>' : ''}${icon('chev', 'class="nav-chev"')}</button>
      <div class="nav-items">${n.items.map(([id, label, ic]) => link(id, label, ic, true)).join('')}</div></div>`;
  }).join('');
  const t = $('[data-spidy-terminal]');
  if (t) t.onclick = (e) => (e.preventDefault(), openSpidy({ terminal: true }));
  $$('[data-ng]').forEach(
    (b) =>
      (b.onclick = () => {
        const g = b.dataset.ng;
        if (navOpen.has(g)) navOpen.delete(g);
        else navOpen.add(g);
        try {
          localStorage.setItem('aikit-nav', JSON.stringify([...navOpen]));
        } catch {
          /* fine */
        }
        renderNav(active);
      })
  );
}

function setTitle(title, sub = '') {
  $('#page-title').textContent = title;
  $('#page-sub').innerHTML = sub;
  document.title = `${title} · Spidy AI Kit`;
}

// The page files are read fresh on every load, the server code only when the dashboard starts: after an update the
// page can be newer than the server. Then some buttons (Browse, Pull requests …) call endpoints the server lacks.
const PAGE_API_VERSION = 18;
function drawBanner() {
  const b = $('#banner');
  if (!b) return;
  const old = S.data && S.data.apiVersion !== PAGE_API_VERSION;
  b.innerHTML =
    old || S.data?.stale
      ? `<div class="banner">${icon('warn')}<div><b>The dashboard was updated after it started.</b> Restart it to use the new version: close its window (or press Ctrl+C there) and run <code>npm run dashboard</code> again (or <code>/dashboard</code> in Claude Code). Until then some screens may show old behaviour.</div></div>`
      : '';
}

async function load(force = false) {
  if (S.data && !force) return S.data;
  S.data = await api('overview');
  drawBanner();
  $('#project-name').textContent = `${S.data.project.name} project`;
  $('#kit-version').textContent = S.data.kitVersion ? `v${S.data.kitVersion}` : '';
  return S.data;
}

const ROUTES = {};
async function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const name = parts[0] || 'home';
  const view = $('#view');
  renderNav(name === 'review' ? 'reviews' : name);
  try {
    await load();
    renderNav(name === 'review' ? 'reviews' : name);
    view.innerHTML = '';
    // The page slides in once when you open it, not on every live refresh.
    view.classList.add('enter');
    clearTimeout(route.t);
    route.t = setTimeout(() => view.classList.remove('enter'), 700);
    await (ROUTES[name] || ROUTES.home)(view, parts.slice(1));
  } catch (e) {
    setTitle('Something went wrong');
    view.innerHTML = `<div class="notice bad">${icon('warn')}<div>${esc(e.message)}</div></div>`;
  }
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------------------------------------------------------
// Home
// ---------------------------------------------------------------------------------------------------------------

function latestReviews(d) {
  return d.reviews.filter((r) => r.latest?.hasFindings);
}

const stat = (label, value, hint) =>
  `<div class="card stat"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="hint">${esc(hint)}</div></div>`;
const quickTask = (id, title, text) =>
  `<button class="task" data-task="${id}"><b>${esc(title)}</b><small>${esc(text)}</small></button>`;

function reviewListItem(r) {
  const l = r.latest || {};
  return `<div class="list-item" data-review="${esc(r.repo)}/${esc(r.tag)}">
    ${scoreBadge(l.score)}
    <div class="grow">
      <div class="ellipsis"><b>${esc(prLabel(r))}</b> <span class="muted">· ${esc(r.repo)}</span></div>
      <div class="ellipsis muted small">${esc(r.title)}</div>
    </div>
    <div class="row" style="justify-content:flex-end">${mergeChip(l.merge)}<span class="faint small">${ago(r.updated)}</span></div>
  </div>`;
}

function bindReviewLinks(root) {
  $$('[data-review]', root).forEach((el) => (el.onclick = () => (location.hash = `#/review/${el.dataset.review}`)));
}

// ---------------------------------------------------------------------------------------------------------------
// Reviews list
// ---------------------------------------------------------------------------------------------------------------

const filters = { q: '', repo: '', merge: '' };

ROUTES.reviews = async (view) => {
  const d = S.data;
  setTitle('Reviews', `Every PR the kit has reviewed · from <code>${esc(d.settings.reportsDir || 'no folder')}</code>`);
  const repos = [...new Set(d.reviews.map((r) => r.repo))];
  view.innerHTML = `
    <div class="row mb">
      <div class="search">${icon('search')}<input type="text" id="q" placeholder="Search PR, title or repo" value="${esc(filters.q)}"></div>
      <select id="repo"><option value="">All repos</option>${repos.map((r) => `<option ${filters.repo === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}</select>
      <select id="merge">
        <option value="">Any result</option>
        <option value="ok" ${filters.merge === 'ok' ? 'selected' : ''}>OK to merge</option>
        <option value="waiver" ${filters.merge === 'waiver' ? 'selected' : ''}>Merge with waivers</option>
        <option value="no" ${filters.merge === 'no' ? 'selected' : ''}>Do not merge</option>
        <option value="scan" ${filters.merge === 'scan' ? 'selected' : ''}>Scan only</option>
      </select>
      <span class="spacer"></span>
      <button class="btn primary" data-task="ai-review">${icon('spark')} Review a PR</button>
    </div>
    <div class="card" id="list"></div>`;
  const draw = () => {
    const q = filters.q.toLowerCase();
    const rows = d.reviews.filter((r) => {
      const m = String(r.latest?.merge || '').toUpperCase();
      if (filters.repo && r.repo !== filters.repo) return false;
      if (filters.merge === 'ok' && !(m && !m.includes('WAIVER') && !m.includes('DO NOT'))) return false;
      if (filters.merge === 'waiver' && !m.includes('WAIVER')) return false;
      if (filters.merge === 'no' && !m.includes('DO NOT')) return false;
      if (filters.merge === 'scan' && m) return false;
      return !q || `${prLabel(r)} ${r.title} ${r.repo}`.toLowerCase().includes(q);
    });
    $('#list').innerHTML = rows.length
      ? `<table><thead><tr><th style="width:60px">Score</th><th>PR</th><th>Result</th><th>Findings</th><th class="num">Runs</th><th class="num">Updated</th></tr></thead><tbody>
        ${rows
          .map(
            (r) => `<tr class="click" data-review="${esc(r.repo)}/${esc(r.tag)}">
          <td>${scoreBadge(r.latest?.score)}</td>
          <td><div><b>${esc(prLabel(r))}</b> <span class="muted">· ${esc(r.repo)}</span></div><div class="muted small ellipsis" style="max-width:420px">${esc(r.title)}</div></td>
          <td>${mergeChip(r.latest?.merge)}</td>
          <td>${r.latest?.hasFindings ? countChips(r.latest.counts) : '<span class="faint small">–</span>'}</td>
          <td class="num">${r.runs.length}</td>
          <td class="num muted small" title="${esc(dateStr(r.updated))}">${ago(r.updated)}</td></tr>`
          )
          .join('')}</tbody></table>`
      : d.reviews.length
        ? emptyState('search', 'Nothing matches', 'Try another search or clear the filters.')
        : emptyState(
            'inbox',
            'No reviews yet',
            'Start one with <b>Review a PR</b>. Reports from <code>/pr-code-review</code> in Claude Code show up here too.'
          );
    bindReviewLinks($('#list'));
  };
  $('#q').oninput = (e) => ((filters.q = e.target.value), draw());
  $('#repo').onchange = (e) => ((filters.repo = e.target.value), draw());
  $('#merge').onchange = (e) => ((filters.merge = e.target.value), draw());
  $$('[data-task]', view).forEach((b) => (b.onclick = () => openTask(b.dataset.task)));
  draw();
};

// ---------------------------------------------------------------------------------------------------------------
// Pull requests from GitHub, with the kit's actions on each
// ---------------------------------------------------------------------------------------------------------------

const prFilter = { state: 'open', repo: '', q: '', all: false };
const PR_ACTIONS = [
  ['pr-code-review', 'Review (/pr-code-review)', 'First full review: findings, score, PDF'],
  ['re-review', 'Re-review (/re-review)', 'After fixes: what is fixed, what is left'],
  [
    'address-review',
    'Address comments (/address-review)',
    'Check every review comment: valid or not, fixes after your yes'
  ],
  [
    'verify-functional',
    'Functional check (/verify-functional)',
    'UI automation: helpers, data clean-up, hard-coded data'
  ],
  ['review-report', 'Final report (/review-report)', 'Attachable report with the checklist']
];
const stateChip = (p) =>
  p.state === 'merged'
    ? '<span class="chip brand">merged</span>'
    : p.state === 'closed'
      ? '<span class="chip">closed</span>'
      : p.draft
        ? '<span class="chip outline">draft</span>'
        : '<span class="chip ok">open</span>';

ROUTES.prs = async (view) => {
  setTitle('Pull requests', 'From GitHub, for the repos in your repos folder. Pick a PR to review it with the kit.');
  view.innerHTML = `
    <div class="row mb">
      <div class="seg" id="pr-state">${['open', 'closed', 'all'].map((x) => `<button data-s="${x}" class="${prFilter.state === x ? 'on' : ''}">${x[0].toUpperCase() + x.slice(1)}</button>`).join('')}</div>
      <select id="pr-repo"><option value="">All repos</option>${S.data.repos.map((r) => `<option ${prFilter.repo === r.name ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
      <div class="search">${icon('search')}<input type="text" id="pr-q" placeholder="Search title, number, author, branch" value="${esc(prFilter.q)}"></div>
      <label class="row small muted" style="gap:6px"><input type="checkbox" id="pr-all" ${prFilter.all ? 'checked' : ''}> all repos, not only ${esc(S.data.project.name)}'s</label>
      <span class="spacer"></span><button class="btn" id="pr-access">${icon('plug')} GitHub access</button><button class="btn" id="pr-fresh">${icon('refresh')} Reload from GitHub</button>
    </div>
    <div id="pr-body"><div class="card card-pad"><div class="skeleton"></div><div class="skeleton mt"></div><div class="skeleton mt"></div></div></div>`;
  let data = null;
  const fetchList = async (fresh = false) => {
    $('#pr-body').innerHTML =
      '<div class="card card-pad"><div class="skeleton"></div><div class="skeleton mt"></div></div>';
    data = await api(
      `prs?state=${prFilter.state}${prFilter.repo ? `&repo=${encodeURIComponent(prFilter.repo)}` : ''}${prFilter.all ? '&all=1' : ''}${fresh ? '&fresh=1' : ''}`
    ).catch((e) => ({ error: e.message, items: [], repos: [] }));
    draw();
  };
  const draw = () => {
    if (data.error && !data.items.length) {
      $('#pr-body').innerHTML =
        `<div class="card">${emptyState('pr', 'Cannot load pull requests', esc(data.error), '<button class="btn primary" data-ga="account">Fix GitHub access</button> <button class="btn" id="pr-retry">Try again</button>')}</div>`;
      return;
    }
    const q = prFilter.q.toLowerCase();
    const items = data.items
      .filter((p) => !q || `#${p.number} ${p.title} ${p.author} ${p.head} ${p.repo}`.toLowerCase().includes(q))
      .sort((a, b) => a.repo.localeCompare(b.repo) || String(b.updated).localeCompare(String(a.updated)));
    const warn = data.repos.filter((r) => r.error);
    const skipped = data.repos.filter((r) => r.skipped);
    // The same error for every repo is one problem, said once.
    const sameErr = warn.length > 1 && warn.every((w) => w.error === warn[0].error);
    $('#pr-body').innerHTML = `
      ${
        sameErr
          ? `<div class="notice bad mb no-x">${icon('warn')}<div><b>GitHub: ${esc(warn[0].error)}</b> (all ${warn.length} repos). <a href="#" data-ga="${/cannot see|SSO|approved|permission/.test(warn[0].error) ? 'repos' : 'account'}">Fix GitHub access</a> · <a href="#" id="pr-retry">Try again</a></div></div>`
          : warn.length
            ? `<div class="notice warn mb">${icon('warn')}<div>${warn.map((w) => `<b>${esc(w.repo)}</b>: ${esc(w.error)}`).join('<br>')}<div style="margin-top:4px"><a href="#" data-ga="repos">Check repo access</a></div></div></div>`
            : ''
      }
      ${data.hidden?.length ? `<div class="notice mb">${icon('info')}<div>Showing ${S.data.settings.prRepos?.length ? 'the repos you picked' : `${esc(S.data.project.name)}'s repos`}. ${plural(data.hidden.length, 'other repo')} hidden (${esc(data.hidden.join(', '))}). Tick <b>all repos</b>, or <a href="#" data-ga="repos">pick the repos</a>.</div></div>` : ''}
      ${data.problems?.length && data.items.length ? `<div class="notice warn mb">${icon('warn')}<div>Using ${esc(data.source)}${data.login ? ` (${esc(data.login)})` : ''}. Skipped: ${data.problems.map((p) => `${esc(p.label)} (expired or wrong)`).join(', ')}. <a href="#/connections">Details</a></div></div>` : ''}
      ${skipped.length ? `<div class="notice mb">${icon('info')}<div>Not on GitHub (no GitHub <code>origin</code> remote), so not listed: ${esc(skipped.map((x) => x.repo).join(', '))}.</div></div>` : ''}
      <div class="card">${
        items.length
          ? `<table><thead><tr><th>PR</th><th>Author</th><th>State</th><th>Reviewers</th><th>Kit review</th><th class="num">Updated</th><th></th></tr></thead><tbody>${items
              .map(
                (
                  p,
                  i
                ) => `${i === 0 || items[i - 1].repo !== p.repo ? `<tr class="repo-row"><td colspan="7">${icon('folder', 'style="width:15px;vertical-align:-3px"')} <b>${esc(p.repo)}</b> <span class="faint small">${esc(p.owner)}/${esc(p.ghRepo)} · ${plural(items.filter((x) => x.repo === p.repo).length, 'PR')}</span></td></tr>` : ''}<tr class="click" data-pr="${esc(p.repo)}|${p.number}">
              <td><div><b>#${p.number}</b></div><div class="small ellipsis" style="max-width:460px" title="${esc(p.title)}">${esc(p.title)}</div><div class="faint small mono">${esc(p.head || '')} → ${esc(p.base || '')}</div></td>
              <td class="small">${esc(p.author)}${p.bot ? ' <span class="chip">bot</span>' : ''}</td>
              <td>${stateChip(p)}</td>
              <td class="small">${p.reviewers.length ? esc(p.reviewers.join(', ')) : '<span class="faint">–</span>'}</td>
              <td>${prJobChip(p)}${p.review ? `<div class="row" style="flex-wrap:nowrap">${scoreBadge(p.review.score)}<div class="small">${mergeChip(p.review.merge)}<div class="faint">${plural(p.review.runs, 'run')}</div></div></div>` : '<span class="faint small">not reviewed</span>'}</td>
              <td class="num muted small" title="${esc(dateStr(p.updated))}">${ago(p.updated)}</td>
              <td class="num"><div class="menu-wrap"><button class="btn sm primary" data-act="${esc(p.repo)}|${p.number}">${icon('spark')} Actions</button><div class="menu" hidden></div></div></td></tr>
              <tr class="pr-detail" id="pd-${esc(p.repo)}-${p.number}" hidden><td colspan="7"></td></tr>`
              )
              .join('')}</tbody></table>`
          : emptyState(
              'pr',
              prFilter.state === 'open' ? 'No open pull requests' : 'No pull requests',
              prFilter.state === 'open' ? 'Switch to Closed or All to see older ones.' : 'Nothing matches.'
            )
      }</div>
      <div class="faint small mt">${plural(items.length, 'pull request')} · GitHub access: ${esc(data.source || '–')}${data.login ? ` (${esc(data.login)})` : ''} · cached for 3 minutes</div>`;
    $$('[data-openjob]', $('#pr-body')).forEach(
      (b) => (b.onclick = (e) => (e.stopPropagation(), openDrawer(b.dataset.openjob)))
    );
    api('jobs')
      .then((jobs) => {
        S.data.jobs = jobs;
        updatePrChips();
        if (jobs.some((j) => j.status === 'running')) pollJobs();
      })
      .catch(() => {});
    $$('[data-act]', $('#pr-body')).forEach((b) => {
      b.onclick = (e) => {
        e.stopPropagation();
        const [repo, n] = b.dataset.act.split('|');
        const pr = data.items.find((x) => x.repo === repo && String(x.number) === n);
        const menu = b.nextElementSibling;
        // Same options as before, laid out as a small card: icon, name and what it does.
        const ACT_ICON = {
          'pr-code-review': 'spark',
          're-review': 'refresh',
          'address-review': 'chat',
          'verify-functional': 'test',
          'review-report': 'docs'
        };
        const item = (run, ic, label, help, tone = '') =>
          `<button class="mi ${tone}" data-run="${run}"><span class="mi-ic">${icon(ic)}</span><span class="mi-t"><b>${esc(label)}</b>${help ? `<small>${esc(help)}</small>` : ''}</span></button>`;
        menu.classList.add('fancy');
        menu.innerHTML = `<div class="mi-head"><span class="chip outline">${esc(pr.repo)}</span><b class="ellipsis">#${pr.number} ${esc(pr.title || '')}</b></div>
          <div class="mi-label">Claude</div>
          ${PR_ACTIONS.map(([c, label, help], i) => item(c, ACT_ICON[c] || 'spark', label, help, i === 0 ? 'lead' : '')).join('')}
          ${item('explain', 'info', 'Explain this PR (Ask Claude)', '')}${item('points', 'chat', 'Feedback points (reviewer comments)', '')}
          <div class="mi-label">Open</div>
          <div class="mi-row">${pr.review ? `<a class="mi-chip" href="#/review/${encodeURIComponent(pr.repo)}/${encodeURIComponent(pr.review.tag)}">${icon('review')} Open the kit review</a>` : ''}<a class="mi-chip" href="${esc(pr.url)}" target="_blank" rel="noopener">${icon('ext')} Open on GitHub</a><button class="mi-chip" data-run="terminal">${icon('terminal')} Open a terminal in the repo</button></div>`;
        $$('.menu').forEach((x) => x !== menu && (x.hidden = true));
        menu.hidden = !menu.hidden;
        placeMenu(menu, b);
        $$('[data-run]', menu).forEach(
          (x) =>
            (x.onclick = () => {
              menu.hidden = true;
              const cmd = x.dataset.run;
              if (cmd === 'terminal') return openTerminalFor(pr.repo);
              if (cmd === 'points') return openPrPoints(pr);
              if (cmd === 'explain')
                return openAsk(
                  pr.repo,
                  `Explain pull request ${pr.url} in simple words: what it changes, why, the risky parts, and what a reviewer should look at first. Use gh pr view / gh pr diff --name-only and the kit scripts; do not post anything.`
                );
              const c = S.data.catalog.commands.find((k) => k.name === cmd);
              if (c)
                runCommandModal(c, {
                  repo: pr.repo,
                  args: pr.url,
                  prContext: { number: pr.number, head: pr.head, base: pr.base, sha: pr.sha }
                });
            })
        );
      };
    });
    $$('[data-pr]', $('#pr-body')).forEach(
      (row) =>
        (row.onclick = async (e) => {
          if (e.target.closest('.menu-wrap, a')) return;
          const [repo, n] = row.dataset.pr.split('|');
          const det = $(`#pd-${CSS.escape(repo)}-${n}`);
          det.hidden = !det.hidden;
          if (det.hidden || det.dataset.loaded) return;
          det.firstElementChild.innerHTML = '<div class="skeleton" style="margin:6px 0"></div>';
          try {
            const x = await api(`pr?repo=${encodeURIComponent(repo)}&n=${n}`);
            det.dataset.loaded = '1';
            const rv = x.reviews.length
              ? x.reviews
                  .map(
                    (r) =>
                      `<span class="chip ${r.state === 'APPROVED' ? 'ok' : r.state === 'CHANGES_REQUESTED' ? 'bad' : 'outline'}" title="${esc(dateStr(r.at))}">${esc(r.user)} · ${esc(r.state.toLowerCase().replace('_', ' '))}</span>`
                  )
                  .join(' ')
              : '<span class="faint">no reviews yet</span>';
            det.firstElementChild.innerHTML = `<div class="pr-facts">
              <div><span class="faint small">Created by</span><b>${esc(x.author)}</b> <span class="faint small">${ago(x.created)}</span></div>
              <div><span class="faint small">Commits</span><b>${x.commits}</b> <span class="faint small">${esc(x.committers.join(', '))}</span></div>
              <div><span class="faint small">Latest commit</span><b>${esc(x.lastCommit?.author || '–')}</b> <span class="faint small">${ago(x.lastCommit?.date)} · <span class="mono">${esc(x.lastCommit?.sha || '')}</span> ${esc(x.lastCommit?.message || '')}</span></div>
              <div><span class="faint small">Size</span><b>${x.changedFiles} files</b> <span class="faint small"><span style="color:var(--ok)">+${x.additions}</span> <span style="color:var(--bad)">−${x.deletions}</span></span></div>
              <div><span class="faint small">Reviews</span>${rv}</div>
              <div><span class="faint small">Approved by</span>${x.approvedBy.length ? `<b>${esc(x.approvedBy.join(', '))}</b>` : '<span class="faint">nobody yet</span>'}${x.mergedBy ? ` · merged by <b>${esc(x.mergedBy)}</b>` : ''}</div>
            </div>`;
          } catch (err) {
            det.firstElementChild.innerHTML = `<span style="color:var(--bad)">${esc(err.message)}</span>`;
          }
        })
    );
  };
  $$('#pr-state button', view).forEach(
    (b) =>
      (b.onclick = () => (
        (prFilter.state = b.dataset.s),
        $$('#pr-state button', view).forEach((x) => x.classList.toggle('on', x === b)),
        fetchList()
      ))
  );
  $('#pr-repo').onchange = (e) => ((prFilter.repo = e.target.value), fetchList());
  $('#pr-q').oninput = (e) => ((prFilter.q = e.target.value), data && draw());
  $('#pr-fresh').onclick = () => fetchList(true);
  $('#pr-access').onclick = () => openGithubAccess({ onDone: () => fetchList(true) });
  $('#pr-body').addEventListener(
    'click',
    (e) =>
      e.target.closest('[data-ga]') &&
      (e.preventDefault(),
      openGithubAccess({ tab: e.target.closest('[data-ga]').dataset.ga, onDone: () => fetchList(true) }))
  );
  $('#pr-all').onchange = (e) => ((prFilter.all = e.target.checked), fetchList());
  $('#pr-body').addEventListener('click', (e) => e.target.id === 'pr-retry' && (e.preventDefault(), fetchList(true)));
  fetchList();
};

/** GitHub access in one place: which account, gh account switch, paste a token, repo access, which repos to list. */
async function openGithubAccess({ tab = 'account', onDone = null } = {}) {
  let d;
  try {
    d = await api('github/access?fresh=1');
  } catch (e) {
    return toast(
      /not found/i.test(e.message) ? 'Restart the dashboard first: the server is older than this page.' : e.message
    );
  }
  const m = modal('GitHub access', '<div id="ga"></div>', { foot: false });
  let current = tab;
  let rerun = null; // a check to run again after the page redraws (account changed, token saved)
  const draw = () => {
    const a = d.auth || { ok: false, label: 'no working GitHub access', problems: [] };
    const opts = [
      ['auto', 'Automatic', 'The first that works: saved token, GH_TOKEN, GITHUB_TOKEN, your active gh account'],
      [
        'saved',
        `Saved token ${d.saved.token ? `(${d.saved.token})` : '— none saved'}`,
        d.saved.connected ? 'The token pasted on this page' : 'Paste one below first'
      ],
      ...d.gh.accounts.map((g) => [
        `gh:${g.user}`,
        `gh account ${g.user}`,
        `${g.host}${g.active ? ' · active in gh' : ''}`
      ])
    ];
    const repoRows = d.repos.filter((r) => r.github);
    const chosen = d.prRepos.length ? d.prRepos : repoRows.filter((r) => r.project).map((r) => r.name);
    $('#ga', m.el).innerHTML = `
      <div class="notice ${a.ok && !a.problems.length ? 'brand' : a.ok ? 'warn' : 'bad'} no-x">${icon(a.ok ? 'check' : 'warn')}<div><b>Kit commands and this page use ${esc(a.ok ? a.label : 'no working GitHub access')}${a.login ? ` (${esc(a.login)})` : ''}.</b>${
        a.problems.length
          ? `<div class="small" style="margin-top:4px">${a.problems.map((p) => `${esc(p.label)}: rejected (${esc(p.status)}). ${esc(p.hint)}`).join('<br>')}</div>`
          : ''
      }<div class="small" style="margin-top:4px">Pull requests use GitHub's REST API with this access. No MCP server is needed.</div></div></div>
      <div class="tabs" style="margin-top:12px">${[
        ['account', 'Account'],
        ['token', 'Paste a token'],
        ['repos', 'Repos']
      ]
        .map(([k, l]) => `<button class="${current === k ? 'on' : ''}" data-gt="${k}">${l}</button>`)
        .join('')}</div>
      <div id="ga-body"></div>`;
    const body = $('#ga-body', m.el);
    if (current === 'account') {
      body.innerHTML = `<div class="stack">
        <div class="field"><span>Which GitHub account should the kit use?</span>${opts
          .map(
            ([v, l, h]) =>
              `<label class="check-row" style="padding:6px 0"><input type="radio" name="ga-pref" value="${esc(v)}" ${d.preference === v ? 'checked' : ''}><span><b>${esc(l)}</b><div class="muted small">${esc(h)}</div></span></label>`
          )
          .join('')}</div>
        <div class="row"><span class="spacer"></span><button class="btn primary" id="ga-save">Use this account</button></div>
        <div class="section-label">GitHub CLI (gh) accounts</div>
        ${
          !d.gh.installed
            ? '<p class="muted small">GitHub CLI is not installed. <a href="https://cli.github.com" target="_blank" rel="noopener">cli.github.com</a></p>'
            : d.gh.accounts.length
              ? `<table><tbody>${d.gh.accounts
                  .map(
                    (g) =>
                      `<tr><td><b>${esc(g.user)}</b> <span class="faint small">${esc(g.host)}</span><div class="small" data-test-out="${esc(g.user)}"></div></td><td>${g.active ? '<span class="chip ok">active</span>' : ''}</td><td class="num"><div class="row" style="gap:6px;justify-content:flex-end"><button class="btn sm" data-test-gh="${esc(g.user)}">Test</button>${g.active ? '' : `<button class="btn sm primary" data-switch="${esc(g.user)}">Switch to ${esc(g.user)}</button>`}</div></td></tr>`
                  )
                  .join(
                    ''
                  )}</tbody></table><p class="faint small">"Test" checks that account's token with GitHub (nothing changes). "Switch" runs <code>gh auth switch</code>, which also changes the account gh uses in your terminal.${d.gh.accounts.length < 2 ? ' Only one account is logged in: add another below to switch.' : ''}</p>`
              : '<p class="muted small">gh is installed but not logged in yet: add an account below (or run <code>gh auth login</code> in a terminal).</p>'
        }
        ${
          d.gh.installed
            ? `<div class="section-label">Add another gh account</div>
        <div class="row" style="gap:6px"><input id="ga-new-token" type="password" autocomplete="off" placeholder="Paste a token of the other account (ghp_… or github_pat_…)" style="flex:1"><button class="btn sm" id="ga-new-test">Test</button><button class="btn sm primary" id="ga-new-add">Add and switch</button></div>
        <div class="small mt" id="ga-new-out"></div>
        <p class="faint small">The token is tested first, then given to <code>gh auth login --with-token</code> privately (never on a command line). gh keeps both accounts, so you can switch back above. Create the token on github.com → Settings → Developer settings while signed in as the other account.</p>`
            : ''
        }
      </div>`;
      $('#ga-save', body).onclick = async () => {
        const v = $('input[name="ga-pref"]:checked', body)?.value || 'auto';
        try {
          const r = await api('github/prefer', { body: { source: v } });
          d.preference = v;
          d.auth = r.auth;
          draw();
          toast(
            r.auth?.ok
              ? `GitHub: using ${r.auth.label}${r.auth.login ? ` (${r.auth.login})` : ''}`
              : 'That account does not work; see the message at the top'
          );
          onDone?.();
        } catch (e) {
          toast(e.message);
        }
      };
      const testOut = (el, r) =>
        (el.innerHTML = r.ok
          ? `<span class="chip ok">works</span> ${esc(r.login || '')}${r.name ? ` · ${esc(r.name)}` : ''} · ${esc(r.tokenKind || '')}${r.scopes?.length ? ` · ${esc(r.scopes.join(', '))}` : ''}`
          : `<span class="chip bad">not working</span> ${esc(r.message || r.error || '')}`);
      $$('[data-test-gh]', body).forEach(
        (b) =>
          (b.onclick = async () => {
            const out = $(`[data-test-out="${b.dataset.testGh}"]`, body);
            out.textContent = 'Testing…';
            try {
              testOut(out, await api('github/test-account', { body: { user: b.dataset.testGh } }));
            } catch (e) {
              testOut(out, { ok: false, message: e.message });
            }
          })
      );
      if ($('#ga-new-test', body)) {
        const tokenOf = () => $('#ga-new-token', body).value.trim();
        $('#ga-new-test', body).onclick = async () => {
          const out = $('#ga-new-out', body);
          out.textContent = 'Testing…';
          try {
            const r = await api('integrations/test', { body: { service: 'github', token: tokenOf() } });
            testOut(out, { ok: r.ok, login: r.account, tokenKind: r.tokenKind, message: r.message });
          } catch (e) {
            testOut(out, { ok: false, message: e.message });
          }
        };
        $('#ga-new-add', body).onclick = async () => {
          const out = $('#ga-new-out', body);
          if (!tokenOf()) return (out.textContent = "Paste the other account's token first.");
          if (
            !confirm(
              'Add this account to the GitHub CLI and make it the active one? Your current account stays logged in; switch back here any time.'
            )
          )
            return;
          out.textContent = 'Adding…';
          try {
            const r = await api('github/add-account', { body: { token: tokenOf(), confirmed: true } });
            $('#ga-new-token', body).value = '';
            d = await api('github/access?fresh=1');
            draw();
            toast(`gh: ${r.login} added and active`);
            onDone?.();
          } catch (e) {
            testOut(out, { ok: false, message: e.message });
          }
        };
      }
      $$('[data-switch]', body).forEach(
        (b) =>
          (b.onclick = async () => {
            if (!confirm(`Make ${b.dataset.switch} the active gh account? This also changes gh in your terminal.`))
              return;
            try {
              const r = await api('github/switch', { body: { user: b.dataset.switch, confirmed: true } });
              d.gh = r.gh;
              d = await api('github/access?fresh=1');
              draw();
              toast(`gh: ${b.dataset.switch} is active`);
              onDone?.();
            } catch (e) {
              toast(e.message);
            }
          })
      );
    } else if (current === 'token') {
      body.innerHTML = `<div class="stack">
        <ol class="steps"><li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Create a fine-grained token</a>.</li>
          <li><b>Resource owner: the organisation</b> that owns the repos (not your own account), <b>Repository access</b>: the repos you review.</li>
          <li>Permissions → Repository: <b>Contents</b> and <b>Pull requests</b> read-only (Pull requests read and write only to post comments).</li>
          <li>If the organisation asks for approval or uses SSO, an owner approves it / you authorize it for SSO on GitHub.</li></ol>
        <label class="field">Token <span class="req">required</span><input type="password" id="ga-token" autocomplete="off" spellcheck="false" placeholder="${d.saved.token ? `saved ${esc(d.saved.token)} · paste to replace` : 'github_pat_…'}"></label>
        <label class="field">GitHub address <span class="faint small">optional</span><input type="text" id="ga-host" placeholder="leave empty for github.com"></label>
        <div id="ga-res" class="small"></div>
        <div class="row"><span class="spacer"></span><button class="btn" id="ga-test">Test only</button><button class="btn primary" id="ga-tsave">Test, save and use it</button></div>
      </div>`;
      const payload = () => ({ service: 'github', token: $('#ga-token', body).value, host: $('#ga-host', body).value });
      $('#ga-test', body).onclick = async () => {
        $('#ga-res', body).textContent = 'Testing…';
        try {
          const r = await api('integrations/test', { body: payload() });
          $('#ga-res', body).innerHTML =
            `<span style="color:var(--ok)">${esc(r.message)}</span> <button class="btn sm" id="ga-test-repos">Test it on the repos (not saved)</button>`;
          $('#ga-test-repos', body).onclick = () => (
            (rerun = { opts: { token: payload().token }, scope: 'project' }),
            (current = 'repos'),
            draw()
          );
        } catch (e) {
          $('#ga-res', body).innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`;
        }
      };
      $('#ga-tsave', body).onclick = async () => {
        $('#ga-res', body).textContent = 'Testing…';
        try {
          await api('integrations/save', { body: payload() });
          const r = await api('github/prefer', { body: { source: 'saved' } });
          d = await api('github/access?fresh=1');
          d.auth = r.auth;
          current = 'repos';
          draw();
          toast('Token saved and used. Check repo access now.');
          onDone?.();
        } catch (e) {
          $('#ga-res', body).innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`;
        }
      };
    } else {
      const st = S.data?.settings || {};
      const bn = (f) => String(f).split(/[\\/]/).filter(Boolean).pop() || f;
      const folders = [st.root, ...(st.folders || [])].filter(Boolean);
      const projN = d.repos.filter((r) => r.project).length;
      const scopes = [
        ['project', `Project repos${projN ? ` (${projN})` : ''}`],
        ['view', st.activeFolder ? `Folder in use: ${bn(st.activeFolder)}` : 'Every repo in view'],
        ['all', 'All folders'],
        ...folders.map((f) => [`folder:${f}`, `Folder: ${bn(f)}`]),
        ...d.repos.map((r) => [`repo:${r.name}`, `Repo: ${r.name}`])
      ];
      body.innerHTML = `<div class="stack">
        <div class="row" style="gap:8px;flex-wrap:wrap"><b>Can the kit see</b><select id="ga-scope" style="max-width:280px">${scopes.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select><span class="spacer"></span><button class="btn sm" id="ga-check">${icon('refresh')} Check the access in use</button><button class="btn primary sm" id="ga-every">Try every access</button></div>
        <div class="row" style="gap:8px"><input type="password" id="ga-try" autocomplete="off" spellcheck="false" placeholder="Or paste a token to test on these repos (nothing is saved until you press Save)" style="flex:1"><button class="btn sm" id="ga-try-btn">Test this token</button></div>
        <div id="ga-check-res" class="muted small">Pick a project, folder or repo. <b>Check the access in use</b> reads each repo once with the access the kit uses now. <b>Try every access</b> tries the saved token, GH_TOKEN, GITHUB_TOKEN and every gh account side by side, so you can switch to the one that works.</div>
        <div class="section-label">Repos on the Pull requests screen</div>
        <div class="repo-pick">${
          repoRows.length
            ? repoRows
                .map(
                  (r) =>
                    `<label class="check-row"><input type="checkbox" value="${esc(r.name)}" ${chosen.includes(r.name) ? 'checked' : ''}><span><b>${esc(r.name)}</b> <span class="faint small">${esc(r.github)}${r.project ? ' · project' : ''}</span></span></label>`
                )
                .join('')
            : '<p class="muted small">No local repo has a GitHub origin remote. Load a folder on Projects or set the repos folder in Settings.</p>'
        }</div>
        ${
          d.repos.some((r) => !r.github)
            ? `<p class="faint small">Not on GitHub (no origin remote): ${esc(
                d.repos
                  .filter((r) => !r.github)
                  .map((r) => r.name)
                  .join(', ')
              )}.</p>`
            : ''
        }
        <div class="row"><button class="btn sm ghost" id="ga-reset">Back to the project's repos</button><span class="spacer"></span><button class="btn primary" id="ga-repos">Save repos</button></div>
      </div>`;
      let last = null;
      let lastOpts = {};
      const cell = (x) =>
        !x
          ? '<span class="faint">–</span>'
          : x.ok
            ? `<span class="chip ok" title="${x.private ? 'private' : 'public'} repo${x.canPush ? ' · can push' : ''}">can see it</span>`
            : x.skipped
              ? `<span class="chip" title="${esc(x.reason)}">skipped</span>`
              : `<span class="chip bad" title="${esc(x.reason)}">refused</span>`;
      const seeN = (acc) => last.repos.filter((r) => acc.repos[r.name]?.ok).length;
      const render = () => {
        const out = $('#ga-check-res', body);
        const c = last;
        if (!c.accesses.length)
          return (out.innerHTML =
            '<span style="color:var(--bad)">No GitHub access found on this machine. Paste a token above, or log in with gh on the Account tab.</span>');
        const one = c.accesses.length === 1;
        const head = c.accesses
          .map((x) => {
            const btn = x.id
              ? d.preference === x.id
                ? '<span class="chip ok">in use</span>'
                : `<button class="btn sm" data-ga-use="${esc(x.id)}">Use this</button>`
              : x.source === 'pasted' && seeN(x)
                ? '<button class="btn sm primary" id="ga-try-save">Save and use</button>'
                : x.source === 'GH_TOKEN' || x.source === 'GITHUB_TOKEN'
                  ? '<span class="faint small">env variable</span>'
                  : '';
            return `<th style="text-align:left;vertical-align:top">${esc(x.label)}${x.login ? `<div class="faint small">${esc(x.login)}</div>` : ''}${x.works ? '' : '<div><span class="chip bad">token rejected</span></div>'}<div class="small">${seeN(x)} / ${c.repos.length}</div><div>${btn}</div></th>`;
          })
          .join('');
        const rows = c.repos
          .map(
            (r) =>
              `<tr><td><b>${esc(r.name)}</b><div class="faint small">${esc(r.full || 'no GitHub remote')}</div></td>${c.accesses.map((x) => `<td>${cell(x.repos[r.name])}</td>`).join('')}${one ? `<td class="small">${esc(c.accesses[0].repos[r.name]?.ok ? '' : c.accesses[0].repos[r.name]?.reason || '')}</td>` : ''}<td class="num"><div class="row" style="gap:4px;justify-content:flex-end">${r.full === null || c.accesses.some((x) => x.repos[r.name] && !x.repos[r.name].ok) ? `<button class="btn sm" data-ga-diag="${esc(r.name)}">${icon('search')} Diagnose</button>` : ''}<button class="btn sm ghost" data-ga-retry="${esc(r.name)}">${icon('refresh')} Retry</button></div></td></tr>`
          )
          .join('');
        const why = [
          ...new Set(
            c.accesses.flatMap((x) =>
              c.repos
                .filter((r) => x.repos[r.name] && !x.repos[r.name].ok && !x.repos[r.name].skipped)
                .map((r) => `${x.label}${x.login ? ` (${x.login})` : ''}: ${x.repos[r.name].reason}`)
            )
          )
        ];
        const best =
          c.best && c.best.id !== d.preference
            ? `<div class="notice brand no-x">${icon('check')}<div><b>${esc(c.best.label)}</b> can see ${c.best.n} of ${c.best.of} repos. <button class="btn sm primary" data-ga-use="${esc(c.best.id)}">Use it</button></div></div>`
            : '';
        out.innerHTML = `${best}<div style="overflow:auto"><table><thead><tr><th style="text-align:left">Repo</th>${head}${one ? '<th style="text-align:left">Reason</th>' : ''}<th></th></tr></thead><tbody>${rows}</tbody></table></div>${
          why.length
            ? `<details class="mt"><summary class="small">Why some repos are refused (${why.length})</summary><ul class="small">${why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul><div class="small">Fine-grained token: Resource owner = the organisation, Repository access = these repos, Contents + Pull requests read. With SSO, authorize the token for the organisation. Or use a gh account that is a member. <a href="#" id="ga-to-token">Paste a new token</a></div></details>`
            : ''
        }<div id="ga-diag"></div>`;
        $$('[data-ga-diag]', out).forEach(
          (b) =>
            (b.onclick = async () => {
              const box = $('#ga-diag', out);
              box.innerHTML = '<div class="skeleton mt"></div>';
              try {
                const r = await api('github/diagnose', { body: { repo: b.dataset.gaDiag } });
                box.innerHTML = `<div class="card card-pad mt"><div class="row"><b>Diagnosis · ${esc(r.name)}</b>${r.repo ? `<span class="faint small">${esc(r.repo)}</span>` : ''}</div>
                  <ol class="small" style="margin:8px 0 0;padding-left:18px">${r.steps.map((x) => `<li><span style="color:var(--${x.ok ? 'ok' : 'bad'})">${x.ok ? '✓' : '✗'}</span> <b>${esc(x.step)}</b>: ${esc(x.detail)}</li>`).join('')}</ol>
                  <div class="notice ${/^No problem/.test(r.cause) ? 'brand' : 'warn'} no-x mt">${icon('info')}<div><b>Cause: ${esc(r.cause)}</b><ol class="small" style="margin:6px 0 0;padding-left:18px">${r.fix.map((f) => `<li>${esc(f)}</li>`).join('')}</ol>
                  <div class="row mt" style="gap:8px">${r.use ? `<button class="btn sm primary" data-ga-use="${esc(r.use)}">Use ${esc(r.useLabel)}</button>` : ''}<button class="btn sm" id="ga-diag-token">Paste a new token</button><button class="btn sm ghost" data-ga-retry="${esc(r.name)}">${icon('refresh')} Retry</button></div></div></div>
                  ${r.remotes ? `<details class="mt"><summary class="faint small">git remote -v</summary><pre class="small mono" style="white-space:pre-wrap">${esc(r.remotes)}</pre></details>` : ''}</div>`;
                bindRowButtons(box);
                $('#ga-diag-token', box).onclick = () => (
                  $('#ga-try', body).focus(),
                  $('#ga-try', body).scrollIntoView({ block: 'center' })
                );
              } catch (e) {
                box.innerHTML = `<div class="mt small" style="color:var(--bad)">${esc(e.message)}</div>`;
              }
            })
        );
        bindRowButtons(out);
      };
      // "Use this" and "Retry" buttons, in the table and in a diagnosis.
      const bindRowButtons = (out) => {
        $$('[data-ga-use]', out).forEach(
          (b) =>
            (b.onclick = async () => {
              try {
                const r = await api('github/prefer', { body: { source: b.dataset.gaUse } });
                d = await api('github/access?fresh=1');
                d.auth = r.auth;
                rerun = { opts: lastOpts.token ? {} : lastOpts, scope: $('#ga-scope', body).value };
                toast(`GitHub access: ${b.dataset.gaUse.replace(/^gh:/, 'gh account ')}`);
                onDone?.();
                draw();
              } catch (e) {
                toast(e.message);
              }
            })
        );
        $$('[data-ga-retry]', out).forEach(
          (b) =>
            (b.onclick = async () => {
              b.disabled = true;
              try {
                const r = await api('github/access-check', {
                  body: { scope: `repo:${b.dataset.gaRetry}`, ...lastOpts }
                });
                for (const x of r.accesses) {
                  const mine = last.accesses.find((y) => y.label === x.label);
                  if (mine) mine.repos[b.dataset.gaRetry] = x.repos[b.dataset.gaRetry];
                }
                render();
                toast(`Checked ${b.dataset.gaRetry} again`);
              } catch (e) {
                toast(e.message);
                b.disabled = false;
              }
            })
        );
        if ($('#ga-to-token', out))
          $('#ga-to-token', out).onclick = (e) => (e.preventDefault(), (current = 'token'), draw());
        if ($('#ga-try-save', out))
          $('#ga-try-save', out).onclick = async () => {
            try {
              await api('integrations/save', { body: { service: 'github', token: lastOpts.token } });
              const r = await api('github/prefer', { body: { source: 'saved' } });
              d = await api('github/access?fresh=1');
              d.auth = r.auth;
              rerun = { opts: { current: true }, scope: $('#ga-scope', body).value };
              toast('Token saved in Connections and in use');
              onDone?.();
              draw();
            } catch (e) {
              toast(e.message);
            }
          };
      };
      const run = async (opts, scope = $('#ga-scope', body).value) => {
        lastOpts = opts;
        $('#ga-check-res', body).innerHTML = '<div class="skeleton"></div>';
        try {
          last = await api('github/access-check', { body: { scope, ...opts } });
          render();
        } catch (e) {
          $('#ga-check-res', body).innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`;
        }
      };
      $('#ga-check', body).onclick = () => run({ current: true });
      $('#ga-every', body).onclick = () => run({});
      $('#ga-try-btn', body).onclick = () => {
        const t = $('#ga-try', body).value.trim();
        if (!t) return toast('Paste a token first');
        run({ token: t });
      };
      if (rerun) {
        const x = rerun;
        rerun = null;
        if ([...$('#ga-scope', body).options].some((o) => o.value === x.scope)) $('#ga-scope', body).value = x.scope;
        if (x.opts.token) $('#ga-try', body).value = x.opts.token;
        run(x.opts, $('#ga-scope', body).value);
      }
      const saveRepos = async (list) => {
        try {
          await api('github/repos', { body: { repos: list } });
          d.prRepos = list;
          toast(list.length ? `Pull requests: ${plural(list.length, 'repo')}` : "Pull requests: the project's repos");
          onDone?.();
          draw();
        } catch (e) {
          toast(e.message);
        }
      };
      $('#ga-repos', body).onclick = () => saveRepos($$('.repo-pick input:checked', body).map((i) => i.value));
      $('#ga-reset', body).onclick = () => saveRepos([]);
    }
    $$('[data-gt]', m.el).forEach((b) => (b.onclick = () => ((current = b.dataset.gt), draw())));
  };
  draw();
}

/** Add GitHub's MCP server to Claude Code / Cursor with an access that can see the repos (or with sign-in). */
async function openGithubMcp(onDone) {
  let d;
  try {
    d = await api('github/access?fresh=1');
  } catch (e) {
    return toast(e.message);
  }
  const opts = [
    ...(d.saved.connected ? [['saved', `Saved token (${d.saved.token})`, 'The token saved in Connections']] : []),
    ...d.gh.accounts.map((g) => [
      `gh:${g.user}`,
      `gh account ${g.user}`,
      `Your gh login${g.active ? ' · active in gh' : ''}. Usually the best choice: it already has your organisation access and SSO.`
    ]),
    [
      'oauth',
      'Sign in with GitHub (no token stored here)',
      'Claude Code / Cursor opens GitHub in the browser the first time. Needs your organisation to allow the GitHub MCP app.'
    ]
  ];
  const pick = d.preference && opts.some(([v]) => v === d.preference) ? d.preference : opts[0][0];
  const m = modal(
    'Add GitHub MCP',
    `<div class="stack">
      <div class="notice no-x">${icon('info')}<div class="small">An MCP server uses the same GitHub access as the REST API. If a token cannot see your organisation's repos over REST, the MCP server cannot see them either. So pick an access that can, and press <b>Check</b> first. The token goes only into Claude Code's / Cursor's own settings file on this computer, never into the kit or a repo.</div></div>
      <div class="field"><span>Access for the MCP server</span>${opts.map(([v, l, h]) => `<label class="check-row" style="padding:6px 0"><input type="radio" name="gm-acc" value="${esc(v)}" ${v === pick ? 'checked' : ''}><span><b>${esc(l)}</b><div class="muted small">${esc(h)}</div></span></label>`).join('')}</div>
      <div class="row" style="gap:14px;flex-wrap:wrap"><label class="check-row"><input type="checkbox" id="gm-claude" checked><span>Claude Code</span></label><label class="check-row"><input type="checkbox" id="gm-cursor"><span>Cursor</span></label><label class="check-row"><input type="checkbox" id="gm-replace"><span>Replace an existing "github" server</span></label></div>
      <div id="gm-out" class="small muted">Server: <code>https://api.githubcopilot.com/mcp/</code> (GitHub's own MCP server).</div>
      <div class="row"><span class="spacer"></span><button class="btn" id="gm-check">${icon('search')} Check</button><button class="btn primary" id="gm-add">${icon('plus')} Add the server</button></div>
    </div>`,
    { foot: false }
  );
  const acc = () => $('input[name="gm-acc"]:checked', m.el).value;
  const out = $('#gm-out', m.el);
  const line = (ok, text) =>
    `<div><span style="color:var(--${ok === true ? 'ok' : ok === false ? 'bad' : 'warn'})">${ok === true ? '✓' : ok === false ? '✗' : '•'}</span> ${esc(text)}</div>`;
  const showRepo = (rc) =>
    rc
      ? line(
          rc.seen > 0,
          `${rc.login ? `${rc.login}: ` : ''}can see ${rc.seen} of ${rc.of} project repos${rc.refused.length ? ` (refused: ${rc.refused.join(', ')})` : ''}`
        )
      : '';
  $('#gm-check', m.el).onclick = async () => {
    out.innerHTML = '<div class="skeleton"></div>';
    try {
      const r = await api('mcp/github-check', { body: { access: acc() } });
      out.innerHTML =
        showRepo(r.repoCheck) +
        line(r.mcp.ok, r.mcp.message) +
        (r.repoCheck && !r.repoCheck.seen
          ? '<div class="mt">This access cannot see the repos. Try a gh account, or open <a href="#" id="gm-diag">GitHub access → Repos → Diagnose</a> for the cause.</div>'
          : '');
      if ($('#gm-diag', out))
        $('#gm-diag', out).onclick = (e) => (e.preventDefault(), m.close(), openGithubAccess({ tab: 'repos', onDone }));
    } catch (e) {
      out.innerHTML = line(false, e.message);
    }
  };
  $('#gm-add', m.el).onclick = async () => {
    const tools = [
      ['#gm-claude', 'claude'],
      ['#gm-cursor', 'cursor']
    ]
      .filter(([id]) => $(id, m.el).checked)
      .map(([, t]) => t);
    out.innerHTML = '<div class="skeleton"></div>';
    try {
      const r = await api('mcp/github-add', {
        body: { access: acc(), tools, replace: $('#gm-replace', m.el).checked, confirmed: true }
      });
      out.innerHTML = `${showRepo(r.repoCheck)}${line(true, `Added "github" to ${r.done.join(' and ')}.`)}<ol style="margin:6px 0 0;padding-left:18px">${
        r.oauth
          ? '<li>Open Claude Code and run <code>/mcp</code> → <b>github</b> → <b>Authenticate</b> (Cursor: Settings → MCP → github → Login).</li><li>Sign in on GitHub and, if asked, <b>Authorize</b> your organisation (SSO).</li><li>Start a new chat: the GitHub tools are there.</li>'
          : '<li>Start a new Claude Code session (or reload Cursor) to load it.</li><li>Run <code>/mcp</code> in Claude Code: github should show <b>connected</b>.</li>'
      }<li>Kit commands still read GitHub over REST; set <b>Kit commands use</b> on the GitHub card to MCP or REST, then MCP if you want them to use it too.</li></ol>`;
      toast('GitHub MCP added');
      onDone?.();
    } catch (e) {
      out.innerHTML = (e.data?.repoCheck ? showRepo(e.data.repoCheck) : '') + line(false, e.message);
    }
  };
}

/** Every way the kit can work on one PR, in one place. */
function openReviewActions({
  repo = '',
  prUrl = '',
  prContext = null,
  title = 'What should the kit do with this PR?'
} = {}) {
  const cmds = S.data.catalog?.commands || [];
  const m = modal(
    title,
    `<div class="stack">
      ${prUrl ? `<div class="notice no-x">${icon('pr')}<div><b>${esc(prUrl)}</b>${prContext?.head ? ` · branch <code>${esc(prContext.head)}</code>` : ''}</div></div>` : '<p class="muted" style="margin:0">Pick what to do; the next step asks for the PR link and the options (model, your instructions, attachments).</p>'}
      <div class="tasks">${PR_ACTIONS.filter(([c]) => cmds.some((k) => k.name === c))
        .map(
          ([c, label, help]) =>
            `<button class="task" data-pick="${c}"><b>${esc(label)}</b><small>${esc(help)}</small></button>`
        )
        .join('')}
        <button class="task" data-pick="explain"><b>Explain this PR</b><small>What it changes, the risky parts, where to look first</small></button></div>
    </div>`,
    { foot: false }
  );
  $$('[data-pick]', m.el).forEach(
    (b) =>
      (b.onclick = () => {
        m.close();
        if (b.dataset.pick === 'explain')
          return openAsk(
            repo,
            `Explain pull request ${prUrl || '<PR link>'} in simple words: what it changes, why, the risky parts, and what a reviewer should look at first. Use gh pr view and the kit scripts; do not post anything.`
          );
        const c = cmds.find((k) => k.name === b.dataset.pick);
        if (c) runCommandModal(c, { repo, args: prUrl, prContext });
      })
  );
}

/** Ask Claude about something, with the question filled in (used by Explain buttons). */
function openAsk(repo, text) {
  if (repo) pickedRepo = repo;
  const m = modal(
    'Ask Claude',
    `<div class="stack">
      <label class="field">Repo${repoPicker('ak-repo')}</label>
      <label class="field">Question<textarea id="ak-text" rows="6">${esc(text)}</textarea></label>
      ${runOptionsHtml('ask')}
    </div>`,
    {
      okLabel: 'Ask',
      onOk: async () =>
        runAction('ai-ask', { repo: $('#ak-repo').value, task: $('#ak-text').value, ...collectRunOptions(m.el) })
    }
  );
  bindRunOptions(m.el);
}

// ---------------------------------------------------------------------------------------------------------------
// One review
// ---------------------------------------------------------------------------------------------------------------

const findingFilter = { sev: new Set(), gate: '', q: '' };

ROUTES.review = async (view, [repo, tag, runName]) => {
  const pr = S.data.reviews.find((r) => r.repo === repo && r.tag === tag);
  if (!pr) {
    setTitle('Review not found');
    view.innerHTML = emptyState(
      'search',
      'This review is not in the reports folder',
      '<a href="#/reviews">Back to all reviews</a>'
    );
    return;
  }
  const withFindings = pr.runs.filter((r) => r.hasFindings);
  const current = runName || (withFindings[withFindings.length - 1] || pr.runs[pr.runs.length - 1]).run;
  setTitle(`${prLabel(pr)} · ${pr.repo}`, esc(pr.title));
  view.innerHTML =
    '<div class="card card-pad"><div class="skeleton" style="width:40%"></div><div class="skeleton mt"></div></div>';
  const run = await api(
    `run?repo=${encodeURIComponent(repo)}&tag=${encodeURIComponent(tag)}&run=${encodeURIComponent(current)}`
  );
  const mainDoc = (run.findings.find((f) => f.name === run.main) || run.findings[0])?.doc || null;
  const fileUrl = (n) => `/files/${[repo, tag, current, n].map(encodeURIComponent).join('/')}`;
  // The report of this run's main findings (a run folder can also hold /address-review or /update-rules records).
  const base = String(run.main || '').replace(/-findings\.json$/, '');
  const pick = (kind) => {
    const list = run.files.filter((f) => f.kind === kind);
    const ext = kind === 'pdf' ? '.pdf' : '.html';
    return (
      list.find((f) => f.name === `${base}-review${ext}` || f.name === `${base}${ext}`) ||
      list.find((f) => !/address-review|update-rules/.test(f.name)) ||
      list[list.length - 1]
    );
  };
  const pdf = pick('pdf');
  const html = pick('html');
  const score = mainDoc?.score && typeof mainDoc.score === 'object' ? mainDoc.score : { total: mainDoc?.score };
  const findings = Array.isArray(mainDoc?.findings) ? mainDoc.findings : [];
  const counts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
  findings.forEach((f) => counts[f.severity] !== undefined && counts[f.severity]++);
  const gates = [...new Set(findings.map((f) => f.fixGate).filter(Boolean))];
  const dismissed = Array.isArray(mainDoc?.dismissedHits) ? mainDoc.dismissedHits : [];

  view.innerHTML = `
    <div class="row mb">
      <a class="btn ghost" href="#/reviews">${icon('back')} All reviews</a>
      <span class="spacer"></span>
      ${pr.prUrl ? `<a class="btn" href="${esc(pr.prUrl)}" target="_blank" rel="noopener">${icon('ext')} Open on GitHub</a>` : ''}
      ${pdf ? `<a class="btn" href="${fileUrl(pdf.name)}" target="_blank">${icon('file')} Open PDF</a>` : html ? `<a class="btn" href="${fileUrl(html.name)}" target="_blank">${icon('file')} Open report</a>` : ''}
      ${
        run.files.length
          ? `<div class="menu-wrap"><button class="btn" id="dl-btn">${icon('download')} Download</button><div class="menu" id="dl-menu" hidden>${run.files
              .filter((f) => ['pdf', 'summary', 'html', 'findings'].includes(f.kind))
              .map(
                (f) =>
                  `<a href="${fileUrl(f.name)}?download=1">${esc({ pdf: 'PDF report', summary: 'Summary (.md)', html: 'Web report (.html)', findings: 'Findings (.json)' }[f.kind])}${f.name.includes('rereview') ? ' · re-review' : ''}</a>`
              )
              .join('')}</div></div>`
          : ''
      }
      ${mainDoc ? `<div class="menu-wrap"><button class="btn" id="share-btn">${icon('copy')} Copy summary</button><div class="menu" id="share-menu" hidden><button data-share="slack">For Slack</button><button data-share="teams">For Teams / GitHub (markdown)</button><button data-share="plain">Plain text (email)</button></div></div>` : ''}
      <button class="btn primary" id="rereview">${icon('spark')} AI actions</button>
    </div>
    ${
      pr.runs.length > 1
        ? `<div class="tabs">${pr.runs
            .map(
              (r) =>
                `<button class="${r.run === current ? 'on' : ''}" data-run="${esc(r.run)}">${esc(r.run.replace('run-', 'Run '))}${r.rereview ? ' · re-review' : ''}${
                  r.hasFindings ? ` · ${r.score ?? '–'}` : ' · scan only'
                }</button>`
            )
            .join('')}</div>`
        : ''
    }
    ${
      mainDoc
        ? `<div class="card hero">
        ${scoreBadge(Number.isFinite(score.total) ? score.total : null, true)}
        <div class="grow">
          <div class="row">${mergeChip(mainDoc.mergeRecommendation)}${mainDoc.verdict ? `<span class="chip outline">${esc(mainDoc.verdict)}</span>` : ''}${countChips(counts)}</div>
          <div class="muted small mt" style="margin-top:8px">${score.target ? `Target ${score.target} · ` : ''}${mainDoc.headCommit ? `head <code>${esc(String(mainDoc.headCommit).slice(0, 8))}</code> · ` : ''}${dateStr(pr.runs.find((r) => r.run === current)?.updated)}</div>
        </div>
        ${scoreSpark(pr.runs)}
      </div>
      ${mainDoc.summary ? `<div class="card card-pad mt"><h3>Summary</h3><p class="muted" style="margin:6px 0 0">${esc(mainDoc.summary)}</p>${mainDoc.residualRisk ? `<details class="mt"><summary class="small"><b>Residual risk</b></summary><p class="muted small">${esc(mainDoc.residualRisk)}</p></details>` : ''}</div>` : ''}
      <div class="card mt">
        <div class="card-head"><h2>Findings</h2><span class="muted small">${plural(findings.length, 'finding')}</span>
          <div class="right">
            ${SEV.map((s) => `<button class="chip sev-chip sev-${s} ${findingFilter.sev.has(s) ? 'on' : ''}" data-sev="${s}">${s} ${counts[s]}</button>`).join('')}
            ${gates.length ? `<select id="gate" class="small"><option value="">Any fix gate</option>${gates.map((g) => `<option ${findingFilter.gate === g ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>` : ''}
            <div class="search">${icon('search')}<input type="text" id="fq" placeholder="Search findings" value="${esc(findingFilter.q)}" style="width:200px"></div>
          </div>
        </div>
        <div class="card-pad" id="findings"></div>
      </div>
      ${
        dismissed.length
          ? `<details class="card mt"><summary class="card-head" style="cursor:pointer"><h2>Dismissed scan hits</h2><span class="muted small">${plural(dismissed.length, 'hit')} the reviewer checked and set aside</span></summary>
          <table><thead><tr><th>Rule</th><th>Where</th><th>Why it is fine</th></tr></thead><tbody>${dismissed
            .map(
              (h) =>
                `<tr><td class="mono small">${esc(h.rule)}</td><td class="mono small">${esc(h.file)}${h.line ? `:${esc(h.line)}` : ''}</td><td class="small">${esc(h.reason)}</td></tr>`
            )
            .join('')}</tbody></table></details>`
          : ''
      }`
        : scanOnlyView(run, pr)
    }
    <div class="card mt" id="run-files">
      <div class="card-head"><h2>Files in this run</h2><span class="muted small">${plural(run.files.length, 'file')}</span><span class="spacer"></span>${fileSortSelect()}</div>
      ${fileTable(run.files, (f, dl) => `${fileUrl(f.name)}${dl ? '?download=1' : ''}`)}
    </div>`;

  const drawFindings = () => {
    const q = findingFilter.q.toLowerCase();
    const list = findings
      .map((f, i) => ({ f, i }))
      .filter(
        ({ f }) =>
          (!findingFilter.sev.size || findingFilter.sev.has(f.severity)) &&
          (!findingFilter.gate || f.fixGate === findingFilter.gate)
      )
      .filter(({ f }) => !q || `${f.title} ${f.location} ${f.rule} ${f.problem}`.toLowerCase().includes(q))
      .sort((a, b) => SEV.indexOf(a.f.severity) - SEV.indexOf(b.f.severity));
    $('#findings').innerHTML = list.length
      ? list.map(({ f, i }) => findingCard(f, i)).join('')
      : findings.length
        ? emptyState('search', 'No findings match', 'Clear the filters to see all findings.')
        : emptyState('check', 'No findings', 'The reviewer found nothing to fix in this run.');
    $$('.finding-head', $('#findings')).forEach(
      (h) => (h.onclick = (e) => !e.target.closest('button') && h.parentElement.classList.toggle('open'))
    );
    $$('[data-copy]', $('#findings')).forEach((b) => (b.onclick = () => copy(commentText(findings[b.dataset.copy]))));
    $$('[data-dismiss]', $('#findings')).forEach(
      (b) => (b.onclick = () => openDismiss(pr.repo, findings[b.dataset.dismiss]))
    );
    $$('[data-explain]', $('#findings')).forEach(
      (b) =>
        (b.onclick = () => {
          const f = findings[b.dataset.explain];
          openAsk(
            pr.repo,
            `Explain this review finding in easy words, with a small example, every place it applies, and the fix with code. Do not change any file.\n\nPR: ${pr.prUrl || pr.tag}\nFinding (${f.severity}): ${f.title}\nWhere: ${f.location}\nRule: ${f.rule}\nProblem: ${f.problem}\nRecommendation: ${f.recommendation || ''}`
          );
        })
    );
    $$('[data-idea]', $('#findings')).forEach(
      (b) =>
        (b.onclick = () => openIdeaForm({ repo: pr.repo, pr: pr.pr, finding: findings[b.dataset.idea], url: pr.prUrl }))
    );
  };
  $$('[data-sev]', view).forEach(
    (b) =>
      (b.onclick = () => {
        const s = b.dataset.sev;
        findingFilter.sev.has(s) ? findingFilter.sev.delete(s) : findingFilter.sev.add(s);
        b.classList.toggle('on');
        drawFindings();
      })
  );
  if ($('#gate')) $('#gate').onchange = (e) => ((findingFilter.gate = e.target.value), drawFindings());
  if ($('#fq')) $('#fq').oninput = (e) => ((findingFilter.q = e.target.value), drawFindings());
  $$('[data-run]', view).forEach(
    (b) => (b.onclick = () => (location.hash = `#/review/${repo}/${tag}/${b.dataset.run}`))
  );
  if ($('#rereview')) $('#rereview').onclick = () => openReviewActions({ repo: pr.repo, prUrl: pr.prUrl || '' });
  if ($('#dl-btn')) $('#dl-btn').onclick = (e) => (e.stopPropagation(), ($('#dl-menu').hidden = !$('#dl-menu').hidden));
  if ($('#share-btn')) {
    $('#share-btn').onclick = (e) => (e.stopPropagation(), ($('#share-menu').hidden = !$('#share-menu').hidden));
    $$('[data-share]', view).forEach(
      (b) =>
        (b.onclick = () => {
          $('#share-menu').hidden = true;
          copy(reviewSummary(b.dataset.share, { pr, doc: mainDoc, counts, score, run: current, pdf: pdf?.name }));
        })
    );
  }
  if (mainDoc) drawFindings();
  const runFiles = $('#run-files', view);
  const paintRunFiles = () => {
    runFiles.innerHTML = `<div class="card-head"><h2>Files in this run</h2><span class="muted small">${plural(run.files.length, 'file')}</span><span class="spacer"></span>${fileSortSelect()}</div>${fileTable(run.files, (f, dl) => `${fileUrl(f.name)}${dl ? '?download=1' : ''}`)}`;
    bindFileTable(runFiles, paintRunFiles);
  };
  if (runFiles) bindFileTable(runFiles, paintRunFiles);
  $$('[data-open-job]', view).forEach((b) => (b.onclick = () => openDrawer(b.dataset.openJob)));
  if ($('[data-scan-ai]', view))
    $('[data-scan-ai]', view).onclick = () => openReviewActions({ repo: pr.repo, prUrl: pr.prUrl || '' });
};

/** A short, ready-to-paste review summary for a chat or an email. */
function reviewSummary(fmt, { pr, doc, counts, score, run, pdf }) {
  const b = (t) => (fmt === 'slack' ? `*${t}*` : fmt === 'teams' ? `**${t}**` : t);
  const code = (t) => (fmt === 'plain' ? t : `\`${t}\``);
  const bullet = fmt === 'plain' ? '-' : '•';
  const merge = String(doc.mergeRecommendation || '').toUpperCase();
  const verdict = merge.includes('DO NOT')
    ? 'Do not merge'
    : merge.includes('WAIVER')
      ? 'Merge with waivers'
      : merge
        ? 'OK to merge'
        : 'Reviewed';
  const must = (doc.findings || [])
    .filter((f) => f.severity === 'Critical' || f.severity === 'High' || f.fixGate === 'mandatory')
    .sort((x, y) => SEV.indexOf(x.severity) - SEV.indexOf(y.severity))
    .slice(0, 6);
  const lines = [
    `${b(`${prLabel(pr)} · ${pr.repo}`)} — ${pr.title}`,
    `${b('Result')}: ${verdict}${Number.isFinite(score?.total) ? ` · score ${score.total}/100${score.target ? ` (target ${score.target})` : ''}` : ''} · Critical ${counts.Critical} · High ${counts.High} · Medium ${counts.Medium} · Low ${counts.Low}`
  ];
  if (must.length) {
    lines.push('', b(`Must fix (${must.length})`));
    for (const f of must)
      lines.push(`${bullet} [${f.severity}] ${f.title}${f.location ? ` — ${code(f.location)}` : ''}`);
  } else lines.push('', 'No Critical / High / mandatory findings.');
  const other = (doc.findings || []).length - must.length;
  if (other > 0) lines.push(`${bullet} plus ${other} other finding${other === 1 ? '' : 's'} (recommended / optional)`);
  lines.push('', `${run.replace('run-', 'Run ')}${pdf ? ` · report: ${pdf}` : ''}${pr.prUrl ? ` · ${pr.prUrl}` : ''}`);
  return lines.join('\n');
}

/** A run with the mechanical scan but no AI findings: show the scan, why, and how to go on. */
function scanOnlyView(run, pr) {
  const j = run.job;
  const sc = run.scan;
  const why = j
    ? j.status === 'running'
      ? 'The AI review is <b>still running</b>.'
      : j.status === 'stopped'
        ? 'The AI review was <b>stopped</b> before it wrote the findings.'
        : j.status === 'failed'
          ? 'The AI review <b>failed</b> before it wrote the findings. Its output says why.'
          : 'The AI step ended without writing the findings file. Its output and the conversation say why; you can ask it to finish.'
    : 'The AI step did not write the findings for this run: it was stopped, failed, ran out of turns, or was run from somewhere else. Run it again, or pick another run above.';
  return `<div class="card">
    <div class="card-head"><h2>Mechanical scan only</h2>${j ? statusHtml(j.status) : '<span class="chip warn">no AI findings</span>'}<div class="right">
      ${j ? `<button class="btn" data-open-job="${esc(j.id)}">${icon('terminal')} Show its output</button>${j.canReply ? `<button class="btn primary" data-open-job="${esc(j.id)}">${icon('send')} Continue in chat</button>` : ''}` : ''}
      <button class="btn ${j?.canReply ? '' : 'primary'}" data-scan-ai>${icon('spark')} Run the AI review</button></div></div>
    <div class="card-pad"><p class="muted" style="margin-top:0">${why}</p>${
      sc
        ? `<div class="row">${countChips(sc.counts)}<span class="muted small">${plural(sc.total, 'scan hit')} · ${sc.files ?? '–'} files · ${sc.diffLines ?? '–'} diff lines · ${esc(sc.kind || '')}</span></div>
          <p class="faint small">Scan hits are unconfirmed: the AI review confirms or dismisses each one. They are not findings yet.</p>`
        : ''
    }</div>
    ${
      sc?.hits.length
        ? `<table><thead><tr><th>Severity</th><th>Rule</th><th>Where</th><th>Hint</th></tr></thead><tbody>${sc.hits
            .map(
              (h) =>
                `<tr><td><span class="chip sev-chip sev-${esc(h.severity)}">${esc(h.severity)}</span></td><td class="mono small">${esc(h.rule)}</td><td class="mono small">${esc(h.file)}${h.line ? `:${esc(h.line)}` : ''}</td><td class="small">${esc(h.hint || '')}</td></tr>`
            )
            .join('')}</tbody></table>`
        : ''
    }
  </div>`;
}

function findingCard(f, i) {
  const sev = SEV.includes(f.severity) ? f.severity : 'Low';
  const suggestion = f.suggestedChange || f.suggestion || '';
  return `<div class="finding sev-${sev}">
    <div class="finding-head">
      ${icon('chev', 'class="chev"')}
      <div class="grow">
        <div class="finding-title">${esc(f.title || f.rule)}</div>
        <div class="finding-meta">
          <span class="chip sev-chip sev-${sev}">${esc(sev)}</span>
          ${f.fixGate ? `<span class="chip outline">${esc(f.fixGate)}</span>` : ''}
          ${f.status ? `<span class="chip brand">${esc(f.status)}</span>` : ''}
          <span class="mono small muted">${esc(f.location || '')}</span>
        </div>
      </div>
      <button class="icon-btn" title="Copy as a review comment" data-copy="${i}">${icon('copy')}</button>
    </div>
    <div class="finding-body">
      <div class="row small muted"><span>Rule <code>${esc(f.rule || '–')}</code></span>${f.confidence ? `<span>· confidence ${esc(f.confidence)}</span>` : ''}${f.source ? `<span>· from ${esc(f.source)}</span>` : ''}</div>
      ${f.problem ? `<div class="section-label">Problem</div><div>${esc(f.problem)}</div>` : ''}
      ${f.whyItMatters ? `<div class="section-label">Why it matters</div><div>${esc(f.whyItMatters)}</div>` : ''}
      ${f.recommendation ? `<div class="section-label">How to fix</div><div>${esc(f.recommendation)}</div>` : ''}
      ${f.currentCode ? `<div class="section-label">Current code</div><pre class="code">${esc(f.currentCode)}</pre>` : ''}
      ${suggestion ? `<div class="section-label">Suggested change</div><pre class="code suggest">${esc(suggestion)}</pre>` : ''}
      ${f.waiver ? `<div class="section-label">Waiver</div><div class="muted">${esc(typeof f.waiver === 'string' ? f.waiver : JSON.stringify(f.waiver))}</div>` : ''}
      <div class="row mt">
        <button class="btn sm" data-copy="${i}">${icon('copy')} Copy as comment</button>
        <button class="btn sm" data-explain="${i}">${icon('spark')} Explain</button>
        <button class="btn sm" data-idea="${i}">${icon('idea')} Save as rule idea</button>
        <button class="btn sm" data-dismiss="${i}">Not a real problem…</button>
      </div>
    </div>
  </div>`;
}

function commentText(f) {
  return [
    `**${f.severity}${f.fixGate ? ` · ${f.fixGate}` : ''}** — ${f.title}`,
    f.location ? `\`${f.location}\`` : '',
    '',
    f.problem,
    f.whyItMatters ? `\n**Why it matters:** ${f.whyItMatters}` : '',
    f.recommendation ? `\n**Fix:** ${f.recommendation}` : '',
    f.suggestedChange || f.suggestion ? `\n\`\`\`\n${f.suggestedChange || f.suggestion}\n\`\`\`` : ''
  ]
    .filter((x) => x !== undefined)
    .join('\n')
    .trim();
}

function scoreSpark(runs) {
  const pts = runs.filter((r) => Number.isFinite(r.score));
  if (pts.length < 2) return '';
  const w = 180,
    h = 56,
    pad = 6;
  const x = (i) => pad + (i * (w - pad * 2)) / (pts.length - 1);
  const y = (s) => h - pad - (s / 100) * (h - pad * 2);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.score).toFixed(1)}`).join(' ');
  return `<div class="chart" style="width:${w}px" title="Score by run">
    <svg viewBox="0 0 ${w} ${h}"><line class="axis" x1="${pad}" x2="${w - pad}" y1="${y(85)}" y2="${y(85)}" stroke-dasharray="3 3"/>
    <path d="${d}" fill="none" stroke="var(--brand)" stroke-width="2"/>${pts
      .map(
        (p, i) =>
          `<circle cx="${x(i)}" cy="${y(p.score)}" r="3" fill="var(--brand)"><title>${esc(p.run)}: ${p.score}</title></circle>`
      )
      .join('')}</svg>
    <div class="faint small" style="text-align:center">score by run</div></div>`;
}

function openDismiss(repo, f) {
  const loc = String(f.location || '').replace(/:\d+(-\d+)?$/, '');
  // "KC-C1 conditional-assert / title-claims" → "conditional-assert": the scan rule id, without the rule-book id.
  const rule =
    String(f.rule || '')
      .split('/')[0]
      .trim()
      .split(/\s+/)
      .pop() || '';
  modal(
    'Mark as not a real problem',
    `<div class="stack">
      <div class="notice brand">${icon('info')}<div>The next scan of <b>${esc(repo)}</b> will skip this rule in this file. It expires after the days you set, so it is checked again later.</div></div>
      <label class="field">Rule<input type="text" id="d-rule" value="${esc(rule)}"></label>
      <label class="field">File<input type="text" id="d-file" value="${esc(loc)}"><span class="help">A path inside the repo; a glob like <code>tests/**/*.spec.ts</code> also works.</span></label>
      <label class="field">Why it is fine<textarea id="d-reason" placeholder="For example: the branch records an RCA and throws, so it cannot pass silently."></textarea></label>
      <label class="field">Keep for (days)<input type="number" id="d-days" value="180" min="1" max="730"></label>
    </div>`,
    {
      okLabel: 'Save',
      onOk: async () => {
        await runAction(
          'dismiss',
          {
            repo,
            rule: $('#d-rule').value,
            file: $('#d-file').value,
            reason: $('#d-reason').value,
            days: $('#d-days').value
          },
          true
        );
      },
      narrow: true
    }
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Trends
// ---------------------------------------------------------------------------------------------------------------

let trendDays = 90;
const PALETTE = ['#3b5bdb', '#e8590c', '#2b8a3e', '#ae3ec9', '#1098ad', '#d6336c', '#5c940d', '#f08c00'];

let trendTab = 'scores';
ROUTES.trends = async (view) => {
  setTitle('Trends', 'How review results change over time, and who opens, merges and reviews PRs');
  if (trendTab === 'people') return peopleTab(view);
  const all = S.data.history.filter((h) => h.kind !== 'scan');
  const draw = () => {
    const since = trendDays ? Date.now() - trendDays * 864e5 : 0;
    const h = all.filter((x) => new Date(x.at).getTime() >= since);
    const repos = [...new Set(h.map((x) => x.repo))];
    const scored = h.filter((x) => Number.isFinite(x.score));
    const avg = scored.length ? Math.round(scored.reduce((a, b) => a + b.score, 0) / scored.length) : '–';
    const tot = (k) => h.reduce((n, x) => n + (x.counts?.[k] || 0), 0);
    const ruleCount = new Map();
    h.forEach((x) =>
      (x.topRules || []).forEach((r) => ruleCount.set(r.rule, (ruleCount.get(r.rule) || 0) + (r.n || 1)))
    );
    const topRules = [...ruleCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
    const maxRule = topRules[0]?.[1] || 1;
    $('#trend-body').innerHTML = h.length
      ? `<div class="grid g4">
          ${stat('Reviews', h.length, `${plural(repos.length, 'repo')}`)}
          ${stat('Average score', avg, 'target 85')}
          ${stat('Critical found', tot('Critical'), 'across all reviews')}
          ${stat('High found', tot('High'), 'across all reviews')}
        </div>
        <div class="grid g2 mt">
          <div class="card"><div class="card-head"><h2>Scores</h2><span class="muted small">every review in the period</span></div><div class="card-pad">${donut(
            [
              ['On target (85+)', (x) => x.score >= 85, 'var(--ok)'],
              ['Close (70–84)', (x) => x.score >= 70 && x.score < 85, 'var(--warn)'],
              ['Low (under 70)', (x) => x.score < 70, 'var(--bad)']
            ].map(([label, test, color]) => ({ label, value: scored.filter(test).length, color })),
            130
          )}</div></div>
          <div class="card"><div class="card-head"><h2>Average score by repo</h2><span class="muted small">latest run of each PR</span></div><div class="card-pad repo-rings">${repos
            .map((r) => {
              const sc = latestReviews(S.data)
                .filter((x) => x.repo === r)
                .map((x) => x.latest.score)
                .filter((n) => Number.isFinite(n));
              const a = sc.length ? Math.round(sc.reduce((s2, n) => s2 + n, 0) / sc.length) : null;
              return `<a href="#" class="repo-ring" data-go="reviews" data-repo="${esc(r)}">${scoreBadge(a, true)}<b>${esc(r)}</b><span class="faint small">${plural(sc.length, 'PR')}</span></a>`;
            })
            .join('')}</div></div>
        </div>
        <div class="grid g2 mt">
          <div class="card"><div class="card-head"><h2>By repo</h2></div>
            <table><thead><tr><th>Repo</th><th class="num">Reviews</th><th class="num">Avg score</th><th class="num">Latest</th><th class="num">Critical</th><th class="num">High</th></tr></thead><tbody>
            ${repos
              .map((r) => {
                const rs = h.filter((x) => x.repo === r);
                const sc = rs.filter((x) => Number.isFinite(x.score));
                const a = sc.length ? Math.round(sc.reduce((s, x) => s + x.score, 0) / sc.length) : '–';
                const last = sc[sc.length - 1]?.score ?? '–';
                return `<tr><td><b>${esc(r)}</b></td><td class="num">${rs.length}</td><td class="num">${a}</td><td class="num">${last}</td><td class="num">${rs.reduce((n, x) => n + (x.counts?.Critical || 0), 0)}</td><td class="num">${rs.reduce((n, x) => n + (x.counts?.High || 0), 0)}</td></tr>`;
              })
              .join('')}</tbody></table></div>
          <div class="card"><div class="card-head"><h2>Most frequent rules</h2><span class="muted small">good candidates for a fix campaign</span></div>
            <div class="card-pad">${
              topRules
                .map(
                  ([r, n]) =>
                    `<div class="bar-row"><span class="mono small ellipsis" title="${esc(r)}">${esc(r)}</span><div class="bar"><i style="width:${(n / maxRule) * 100}%"></i></div><span class="num small muted">${n}</span></div>`
                )
                .join('') || '<span class="muted">No rule data.</span>'
            }</div></div>
        </div>`
      : emptyState(
          'trend',
          'No reviews in this period',
          'Trends fill in as reviews run. Each report adds a line to <code>review-history.jsonl</code> in the reports folder.'
        );
  };
  view.innerHTML = `${trendTabs()}<div class="row mb"><span class="muted">Show</span>${[
    [30, 'Last 30 days'],
    [90, 'Last 90 days'],
    [0, 'All time']
  ]
    .map(([d, l]) => `<button class="chip ${trendDays === d ? 'brand on' : 'outline'}" data-days="${d}">${l}</button>`)
    .join(
      ''
    )}<span class="spacer"></span><button class="btn" data-task="review-trends">${icon('file')} Trends report (text)</button></div><div id="trend-body"></div>`;
  $$('[data-days]', view).forEach(
    (b) =>
      (b.onclick = () => {
        trendDays = Number(b.dataset.days);
        $$('[data-days]', view).forEach(
          (x) => (x.className = `chip ${Number(x.dataset.days) === trendDays ? 'brand on' : 'outline'}`)
        );
        draw();
      })
  );
  $$('[data-task]', view).forEach((b) => (b.onclick = () => openTask(b.dataset.task)));
  bindTrendTabs(view);
  draw();
};

const trendTabs = () =>
  `<div class="tabs">${[
    ['scores', 'Review scores'],
    ['people', 'People']
  ]
    .map(([k, l]) => `<button class="${trendTab === k ? 'on' : ''}" data-ttab="${k}">${l}</button>`)
    .join('')}</div>`;
const bindTrendTabs = (view) =>
  $$('[data-ttab]', view).forEach((b) => (b.onclick = () => ((trendTab = b.dataset.ttab), ROUTES.trends(view))));

let peopleDays = 90;
let peopleRepo = '';
async function peopleTab(view) {
  view.innerHTML = `${trendTabs()}<div class="card card-pad"><div class="skeleton"></div><div class="skeleton mt"></div></div>`;
  bindTrendTabs(view);
  const d = await api(
    `people?days=${peopleDays}${peopleRepo === '*' ? '&all=1' : peopleRepo ? `&repo=${encodeURIComponent(peopleRepo)}` : ''}`
  ).catch((e) => ({ error: e.message }));
  if (d.error) {
    view.innerHTML = `${trendTabs()}<div class="card">${emptyState('users', 'Cannot load people', esc(d.error), '<a class="btn primary" href="#/connections">Open Connections</a>')}</div>`;
    return bindTrendTabs(view);
  }
  const ch = d.choices || { project: [], all: [] };
  const scopeLabel = peopleRepo === '*' ? 'every repo in the folder' : peopleRepo || `${S.data.project.name} repos`;
  const maxO = Math.max(1, ...d.authors.map((a) => a.opened));
  const maxR = Math.max(1, ...d.reviewers.map((a) => a.reviews));
  const week = (n) =>
    n ? `<span class="chip brand" title="In the last 7 days">${n}</span>` : '<span class="faint">–</span>';
  const bar = (n, max, color = '') =>
    `<div class="bar-row" style="grid-template-columns:1fr 28px"><div class="bar"><i style="width:${(n / max) * 100}%${color ? `;background:${color}` : ''}"></i></div><span class="num small">${n}</span></div>`;
  const person = (a) =>
    `<div class="row" style="gap:8px;flex-wrap:nowrap"><span class="avatar">${esc(a.who.slice(0, 1).toUpperCase())}</span><div style="min-width:0"><b>${esc(a.who)}</b>${peopleRepo && peopleRepo !== '*' ? '' : `<div class="faint small ellipsis">${esc(a.repos.join(', '))}</div>`}</div></div>`;
  view.innerHTML = `${trendTabs()}
    <div class="card card-pad mb"><div class="row" style="gap:10px">
      <label class="row small" style="gap:6px"><span class="muted">Project / repo</span><select id="pp-repo">
        <option value="" ${!peopleRepo ? 'selected' : ''}>All ${esc(S.data.project.name)} repos (${ch.project.length})</option>
        ${ch.project.map((r) => `<option value="${esc(r)}" ${peopleRepo === r ? 'selected' : ''}>${esc(r)}</option>`).join('')}
        ${
          ch.all.filter((r) => !ch.project.includes(r)).length
            ? `<optgroup label="Other repos">${ch.all
                .filter((r) => !ch.project.includes(r))
                .map((r) => `<option value="${esc(r)}" ${peopleRepo === r ? 'selected' : ''}>${esc(r)}</option>`)
                .join(
                  ''
                )}</optgroup><option value="*" ${peopleRepo === '*' ? 'selected' : ''}>Every repo in the folder</option>`
            : ''
        }
      </select></label>
      <span class="muted small">Period</span><div class="seg">${[7, 30, 90, 180].map((x) => `<button class="${peopleDays === x ? 'on' : ''}" data-pd="${x}">${x === 7 ? 'Last 7 days' : `${x} days`}</button>`).join('')}</div>
      <span class="spacer"></span><span class="faint small">${esc(d.note)}</span></div></div>
    <div class="grid g4">${stat('PRs opened', d.scanned, `${scopeLabel}, ${peopleDays} days`)}${stat(
      'Last 7 days',
      d.repos.reduce((n, r) => n + (r.week || 0), 0),
      'PRs opened this week'
    )}${stat('People opening PRs', d.authors.length, `${d.authors.filter((a) => a.week).length} active this week`)}${stat('Reviewers', d.reviewers.length, `${d.reviewers.filter((a) => a.week).length} reviewed this week`)}</div>
    <div class="grid g2 mt">
      <div class="card"><div class="card-head"><h2>Who opens PRs</h2><span class="muted small">${plural(d.authors.length, 'person', 'people')}</span></div><table class="people"><thead><tr><th>Person</th><th>PRs</th><th class="num" title="Opened in the last 7 days">7 days</th><th class="num">Open</th><th class="num">Merged</th><th class="num">Closed</th></tr></thead><tbody>${
        d.authors
          .map(
            (a) =>
              `<tr><td>${person(a)}</td><td style="min-width:130px">${bar(a.opened, maxO)}</td><td class="num">${week(a.week)}</td><td class="num">${a.open}</td><td class="num">${a.merged}</td><td class="num">${a.closed}</td></tr>`
          )
          .join('') || '<tr><td colspan="6" class="muted">Nobody in this period.</td></tr>'
      }</tbody></table></div>
      <div class="card"><div class="card-head"><h2>Who reviews</h2><span class="muted small">${plural(d.reviewers.length, 'person', 'people')}</span></div><table class="people"><thead><tr><th>Person</th><th>PRs reviewed</th><th class="num" title="Reviewed in the last 7 days">7 days</th><th class="num">Approved</th><th class="num">Changes asked</th></tr></thead><tbody>${
        d.reviewers
          .map(
            (a) =>
              `<tr><td>${person(a)}</td><td style="min-width:130px">${bar(a.reviews, maxR, 'var(--ok)')}</td><td class="num">${week(a.week)}</td><td class="num">${a.approvals}</td><td class="num">${a.changes}</td></tr>`
          )
          .join('') || '<tr><td colspan="5" class="muted">No reviews in this period.</td></tr>'
      }</tbody></table></div>
    </div>
    ${
      d.repos.length > 1 || d.repos.some((r) => r.error)
        ? `<div class="card mt"><div class="card-head"><h2>By repo</h2></div><table><thead><tr><th>Repo</th><th class="num">PRs</th><th class="num">7 days</th><th class="num">Open</th><th class="num">Merged</th></tr></thead><tbody>${d.repos
            .map(
              (r) =>
                `<tr><td><b>${esc(r.repo)}</b></td>${r.error ? `<td colspan="4" class="small" style="color:var(--bad)">${esc(r.error)}</td>` : `<td class="num">${r.prs}</td><td class="num">${week(r.week)}</td><td class="num">${r.open}</td><td class="num">${r.merged}</td>`}</tr>`
            )
            .join('')}</tbody></table></div>`
        : ''
    }`;
  bindTrendTabs(view);
  $$('[data-pd]', view).forEach((b) => (b.onclick = () => ((peopleDays = Number(b.dataset.pd)), peopleTab(view))));
  $('#pp-repo', view).onchange = (e) => ((peopleRepo = e.target.value), peopleTab(view));
}

function lineChart(points, repos) {
  if (!points.length) return '<span class="muted">No scores yet.</span>';
  const w = 900,
    h = 240,
    l = 34,
    r = 12,
    t = 10,
    b = 28;
  const ts = points.map((p) => new Date(p.at).getTime());
  const t0 = Math.min(...ts),
    t1 = Math.max(...ts) || t0 + 1;
  const x = (tm) => l + ((tm - t0) / Math.max(1, t1 - t0)) * (w - l - r);
  const y = (s) => t + (1 - s / 100) * (h - t - b);
  const grid = [0, 25, 50, 75, 100]
    .map(
      (v) =>
        `<line class="axis" x1="${l}" x2="${w - r}" y1="${y(v)}" y2="${y(v)}"/><text class="lbl" x="${l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`
    )
    .join('');
  const target = `<line x1="${l}" x2="${w - r}" y1="${y(85)}" y2="${y(85)}" stroke="var(--ok)" stroke-dasharray="4 4" opacity="0.6"/><text class="lbl" x="${w - r}" y="${y(85) - 4}" text-anchor="end">target 85</text>`;
  const dates = [t0, (t0 + t1) / 2, t1]
    .map(
      (tm, i) =>
        `<text class="lbl" x="${x(tm)}" y="${h - 8}" text-anchor="${['start', 'middle', 'end'][i]}">${new Date(tm).toLocaleDateString([], { month: 'short', day: 'numeric' })}</text>`
    )
    .join('');
  const series = repos
    .map((repo, i) => {
      const ps = points.filter((p) => p.repo === repo);
      const c = PALETTE[i % PALETTE.length];
      const d = ps
        .map((p, j) => `${j ? 'L' : 'M'}${x(new Date(p.at).getTime()).toFixed(1)},${y(p.score).toFixed(1)}`)
        .join(' ');
      return `<path d="${d}" fill="none" stroke="${c}" stroke-width="1.5" opacity="0.35"/>${ps
        .map(
          (p) =>
            `<circle cx="${x(new Date(p.at).getTime())}" cy="${y(p.score)}" r="3.5" fill="${c}"><title>${esc(repo)} · ${esc(dateStr(p.at))} · score ${p.score} · ${esc(p.merge || '')}</title></circle>`
        )
        .join('')}`;
    })
    .join('');
  return `<svg viewBox="0 0 ${w} ${h}">${grid}${target}${dates}${series}</svg>`;
}

// ---------------------------------------------------------------------------------------------------------------
// Rule ideas
// ---------------------------------------------------------------------------------------------------------------

let ideaTab = 'pending';
ROUTES.ideas = async (view) => {
  setTitle('Rule ideas', 'Lessons from review comments that no kit rule covers yet');
  const ideas = await api('ideas');
  const draw = () => {
    const list = ideas
      .filter((i) => (ideaTab === 'all' ? true : i.status === ideaTab))
      .sort((a, b) => (b.count || 1) - (a.count || 1));
    const n = (s) => ideas.filter((i) => i.status === s).length;
    view.innerHTML = `
      <div class="notice brand mb">${icon('info')}<div>Ideas come from reviews and from review comments (<code>/address-review</code> saves the valid ones a reviewer raised). <b>Approve</b> one idea (you pick the checklist) or <b>Turn waiting ideas into rules</b> for all of them: <code>/update-rules</code> drafts each rule and adds it to the kit's rule files only after your yes, so it is checked in every future review.</div></div>
      <div class="row mb"><button class="btn primary" id="i-update" ${ideas.some((i) => i.status === 'pending') ? '' : 'disabled'}>${icon('spark')} Turn waiting ideas into rules</button><button class="btn" id="i-add">${icon('plus')} Add your own rule idea</button></div>
      <div class="tabs">${[
        ['pending', `Waiting (${n('pending')})`],
        ['added', `Added (${n('added')})`],
        ['rejected', `Rejected (${n('rejected')})`],
        ['all', `All (${ideas.length})`]
      ]
        .map(([k, l]) => `<button class="${ideaTab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`)
        .join('')}</div>
      ${
        list.length
          ? `<div class="grid g2">${list
              .map(
                (i) => `<div class="card card-pad">
            <div class="row"><h3 style="flex:1">${esc(i.title)}</h3>${i.count > 1 ? `<span class="chip brand">seen ${i.count}×</span>` : ''}<span class="chip ${i.status === 'added' ? 'ok' : i.status === 'rejected' ? 'bad' : 'warn'}">${esc(i.status)}</span></div>
            ${i.problem && !String(i.title || '').startsWith(String(i.problem).slice(0, 60)) && !String(i.problem).startsWith(String(i.title || '').slice(0, 60)) ? `<p class="muted">${esc(i.problem)}</p>` : ''}
            ${i.fix ? `<div class="section-label">Fix</div><div>${esc(i.fix)}</div>` : ''}
            ${i.badCode ? `<div class="section-label">Bad</div><pre class="code">${esc(i.badCode)}</pre>` : ''}
            ${i.goodCode ? `<div class="section-label">Good</div><pre class="code suggest">${esc(i.goodCode)}</pre>` : ''}
            ${i.status === 'pending' && i.id ? `<div class="row mt"><button class="btn sm primary" data-approve="${esc(i.id)}">${icon('check')} Approve → kit rule</button><button class="btn sm danger" data-reject="${esc(i.id)}">Reject</button></div>` : ''}
            <div class="row small faint mt">${i.id ? `<span class="mono">${esc(i.id)}</span>` : ''}${i.source && i.source !== 'unknown' ? `<span>· from ${esc(i.source)}</span>` : ''}${i.scope ? `<span>· ${esc(i.scope)}</span>` : ''}${i.url ? `<a href="${esc(i.url)}" target="_blank" rel="noopener">source</a>` : ''}</div>
          </div>`
              )
              .join('')}</div>`
          : `<div class="card">${emptyState('idea', 'Nothing here', ideaTab === 'pending' ? 'No rule ideas are waiting.' : 'No ideas in this list.')}</div>`
      }`;
    $$('[data-tab]', view).forEach((b) => (b.onclick = () => ((ideaTab = b.dataset.tab), draw())));
    $('#i-add').onclick = () => openIdeaForm({});
    $('#i-update').onclick = () => {
      const c = S.data.catalog.commands.find((k) => k.name === 'update-rules');
      if (c) runCommandModal(c, { repo: pickedRepo });
    };
    $$('[data-approve]', view).forEach(
      (b) => (b.onclick = () => approveIdea(ideas.find((x) => x.id === b.dataset.approve)))
    );
    $$('[data-reject]', view).forEach(
      (b) =>
        (b.onclick = () =>
          modal(
            'Reject this idea?',
            '<p class="muted" style="margin:0">It will not be proposed again.</p><label class="field mt">Why (optional)<input type="text" id="rj-note"></label>',
            {
              okLabel: 'Reject',
              narrow: true,
              onOk: async () => {
                await api('ideas/reject', {
                  body: { ids: [b.dataset.reject], note: $('#rj-note').value, confirmed: true }
                });
                ideas.find((x) => x.id === b.dataset.reject).status = 'rejected';
                await load(true);
                draw();
                toast('Rejected');
              }
            }
          ))
    );
  };
  draw();
};

const RULE_TARGETS = [
  ['auto', 'Let the kit decide (recommended)', 'It picks the lens from the idea.'],
  ['general', 'Every PR (general)', 'local-general.md'],
  ['ui-testing', 'UI / end-to-end tests', 'local-ui-testing.md'],
  ['api-testing', 'API tests', 'local-api-testing.md'],
  ['frontend', 'Frontend app code', 'local-frontend.md'],
  ['backend', 'Backend / service code', 'local-backend.md']
];
/** Approve one waiting idea: /update-rules drafts it for the checklist you pick and adds it after your yes. */
function approveIdea(i) {
  if (!i) return;
  const m = modal(
    'Add this idea to the kit rules',
    `<div class="stack">
      <div class="notice no-x"><div><b>${esc(i.title)}</b>${i.problem && !String(i.problem).startsWith(String(i.title || '').slice(0, 60)) ? `<div class="muted small">${esc(String(i.problem).slice(0, 240))}</div>` : ''}</div></div>
      <label class="field">Which checklist should it go in?<select id="ap-where">${RULE_TARGETS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select><span class="help" id="ap-help"></span></label>
      <label class="field">Repo to run in${repoPicker('ap-repo')}<span class="help">Any repo; the rule goes into your local rules, not the repo.</span></label>
      <div class="notice brand no-x">${icon('info')}<div><b>It goes into your local rules on this machine</b> (after you answer <code>yes</code> to Claude's draft) and every review here uses it from then on. A kit update keeps it, and no repo is changed. To share it with the team: <b>Rules & checklist → Export for a PR</b>, then raise a PR on the ai-kit repo. Nothing is committed or pushed.</div></div>
    </div>`,
    {
      okLabel: 'Draft the rule',
      onOk: async () => {
        const where = $('#ap-where', m.el).value;
        const target = RULE_TARGETS.find((t) => t[0] === where);
        const args = `${i.id}${where === 'auto' ? '' : ` -- put it in ${target[2]}`}`;
        await runAction(
          'ai-command',
          {
            repo: $('#ap-repo', m.el).value,
            command: 'update-rules',
            args,
            allowEdits: true,
            instructions: `Work on candidate ${i.id} only; leave the other candidates pending. ${where === 'auto' ? '' : `The user wants it in ${target[2]} (${target[1]}) unless it is clearly a duplicate.`}`
          },
          true
        );
      }
    }
  );
  const help = () =>
    ($('#ap-help', m.el).textContent = (RULE_TARGETS.find((t) => t[0] === $('#ap-where', m.el).value) || [])[2] || '');
  $('#ap-where', m.el).onchange = help;
  help();
}

/** Save a lesson as a rule idea: from a finding, a reviewer's comment, or typed in. */
function openIdeaForm({ repo = '', pr = '', finding = null, url = '' }) {
  const f = finding || {};
  modal(
    'Save as rule idea',
    `<div class="stack">
      <p class="muted small" style="margin:0">A rule idea is checked in <b>every future review</b> once <code>/update-rules</code> adds it (after your yes). Use it for a reviewer's own rule that the kit's checklist does not have yet.</p>
      <label class="field">Rule, in one line<input type="text" id="id-title" value="${esc(f.title || '')}" placeholder="For example: wait for the toast before asserting it"></label>
      <label class="field">The problem it catches<textarea id="id-problem" rows="3">${esc(f.problem || '')}</textarea></label>
      <label class="field">The fix<textarea id="id-fix" rows="2">${esc(f.recommendation || '')}</textarea></label>
      <div class="grid g2"><label class="field">Bad code (optional)<textarea id="id-bad" rows="3">${esc(f.currentCode || '')}</textarea></label><label class="field">Good code (optional)<textarea id="id-good" rows="3">${esc(f.suggestedChange || f.suggestion || '')}</textarea></label></div>
      <label class="row small" style="gap:6px"><input type="checkbox" id="id-generic"> Applies to any project (not only ${esc(S.data.project.name)})</label>
    </div>`,
    {
      okLabel: 'Save idea',
      onOk: async () => {
        const r = await api('ideas/add', {
          body: {
            title: $('#id-title').value,
            problem: $('#id-problem').value,
            fix: $('#id-fix').value,
            badCode: $('#id-bad').value,
            goodCode: $('#id-good').value,
            scope: $('#id-generic').checked ? 'generic' : 'project',
            repo,
            pr: String(pr || ''),
            file: f.location || '',
            url,
            source: finding ? 'review-comment' : 'dashboard'
          }
        });
        await load(true);
        toast(
          r.added ? 'Rule idea saved. Turn it into a rule from Rule ideas.' : 'Already in the list: counted again.',
          { label: 'Rule ideas', run: () => (location.hash = '#/ideas') }
        );
      }
    }
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Tests, Health, Usage
// ---------------------------------------------------------------------------------------------------------------

let pickedRepo = '';
const repoPicker = (id = 'repo-pick') => {
  const { repos } = S.data;
  if (!pickedRepo || !repos.some((r) => r.name === pickedRepo))
    pickedRepo =
      (repos.find((r) => r.name === S.data.settings.defaultRepo) || repos.find((r) => r.kind !== 'generic') || repos[0])
        ?.name || '';
  return `<select id="${id}">${repos.map((r) => `<option value="${esc(r.name)}" ${r.name === pickedRepo ? 'selected' : ''}>${esc(r.name)}${r.kind !== 'generic' ? ` (${r.kind.toUpperCase()})` : ''}</option>`).join('')}</select>`;
};

ROUTES.tests = async (view) => {
  setTitle('Tests', 'Run the kit’s test scripts on a repo. Scripts are quick and use no AI.');
  if (!S.data.repos.length) {
    view.innerHTML = `<div class="card">${emptyState('test', 'No repos found', 'Set the folder with your repos in <a href="#/settings">Settings</a>.')}</div>`;
    return;
  }
  const t = (id, title, text) =>
    `<button class="task" data-run="${id}"><b>${esc(title)}</b><small>${esc(text)}</small></button>`;
  view.innerHTML = `
    <div class="row mb"><span class="muted">Repo</span>${repoPicker()}</div>
    <div class="card"><div class="card-head"><h2>Scripts</h2><span class="muted small">Seconds, no AI, no tokens</span></div>
      <div class="card-pad"><div class="tasks">
        ${t('qa-triage', 'Triage last run', 'Group and rank failed tests from the newest report')}
        ${t('qa-history', 'Run history', 'Trends across the runs triage has seen')}
        ${t('qa-locators', 'Fragile locators', 'Locators that can break many specs')}
        ${t('qa-coverage', 'Coverage', 'Which test cases are automated')}
        ${t('qa-preflight', 'Pre-run check', 'Prerequisites before you run the suite')}
        ${t('check', 'Quality check', 'Lint, typecheck, rule scan and test impact (/check)')}
      </div></div></div>
    <div class="card mt"><div class="card-head"><h2>With AI</h2><span class="muted small">Claude Code · takes minutes · uses tokens</span></div>
      <div class="card-pad"><div class="tasks">
        ${t('ai-triage', 'AI triage', 'Claude reads the failures and suggests the cause and a test-side fix')}
        ${t('ai-verify', 'Self-review before push', 'Claude reviews your local changes (/verify-code)')}
      </div></div></div>`;
  $('#repo-pick').onchange = (e) => (pickedRepo = e.target.value);
  $$('[data-run]', view).forEach((b) => (b.onclick = () => openTask(b.dataset.run, { repo: pickedRepo })));
};

// Run history lives in run-history.js; it gets the page helpers it needs.
ROUTES.runhistory = (view) =>
  renderRunHistory(view, {
    $,
    $$,
    esc,
    icon,
    api,
    toast,
    copy,
    setTitle,
    stat,
    donut,
    modal,
    emptyState,
    repos: () => S.data.repos,
    repo: () => (repoPicker(), pickedRepo),
    // A job the screen started (a rerun): list it in the dock and open its live output.
    showJob: (job, open = true) => {
      if (!(S.data.jobs || []).some((j) => j.id === job.id)) S.data.jobs = [job, ...(S.data.jobs || [])];
      if (open) openDrawer(job.id);
      else drawDock();
      pollJobs();
    }
  });

let healthTab = 'doctor';
ROUTES.health = async (view) => {
  const d = S.data;
  setTitle('Health', 'Is the kit set up right, what the guardrails block, and the review evals');
  const tabs = `<div class="tabs">${[
    ['doctor', 'Doctor'],
    ['guardrails', 'Guardrails'],
    ['evals', 'Evals'],
    ['sync', 'Commands in sync']
  ]
    .map(([k, l]) => `<button class="${healthTab === k ? 'on' : ''}" data-htab="${k}">${l}</button>`)
    .join('')}</div>`;
  const bindTabs = () =>
    $$('[data-htab]', view).forEach((b) => (b.onclick = () => ((healthTab = b.dataset.htab), ROUTES.health(view))));
  if (healthTab === 'sync') return healthSync(view, tabs, bindTabs);
  if (healthTab === 'guardrails') {
    const g = await api('guardrails');
    const lvl = (l) =>
      l === 'deny'
        ? '<span class="chip bad">blocks</span>'
        : l === 'ask'
          ? '<span class="chip warn">asks</span>'
          : '<span class="chip">off</span>';
    view.innerHTML = `${tabs}
      <div class="notice brand mb">${icon('shield')}<div>The guardrails run before every command, file read and web fetch Claude makes, on this computer, in under a second, with no AI. They never approve anything. Levels are changed on purpose in <code>${esc(g.userFile)}</code>, not from this page. Details: <code>docs/guardrails.md</code>.</div></div>
      <div class="card"><table><thead><tr><th>Rule</th><th>Level</th><th>What it stops</th><th>Do this instead</th><th class="num">Last 200 checks</th></tr></thead><tbody>${g.rules
        .map(
          (x) =>
            `<tr><td><b class="mono">${esc(x.id)}</b><div class="small muted">${esc(x.title)}</div></td><td>${lvl(x.level)}</td><td class="small">${md(x.what || '')}</td><td class="small">${md(x.instead || '')}</td><td class="num">${g.counts[x.id] || 0}</td></tr>`
        )
        .join('')}</tbody></table></div>
      <div class="grid g3 mt">
        <div class="card card-pad"><h3>Production hosts (blocked)</h3><p class="mono small">${esc(g.productionHosts.join(', ') || '–')}</p></div>
        <div class="card card-pad"><h3>Stage / test hosts (allowed)</h3><p class="mono small">${esc(g.nonProductionHosts.join(', ') || '–')}</p></div>
        <div class="card card-pad"><h3>Protected branches</h3><p class="mono small">${esc(g.protectedBranches.join(', ') || '–')}</p></div>
      </div>
      <div class="card mt"><div class="card-head"><h2>Recent blocks and questions</h2><span class="muted small">${plural(g.audit.length, 'entry')}, newest first; secrets are removed</span></div>${
        g.audit.length
          ? `<table><thead><tr><th>When</th><th>Decision</th><th>Rule</th><th>What</th><th>Why</th></tr></thead><tbody>${g.audit
              .map(
                (a) =>
                  `<tr><td class="small muted" title="${esc(dateStr(a.time))}">${ago(a.time)}</td><td>${a.decision === 'deny' ? '<span class="chip bad">blocked</span>' : '<span class="chip warn">asked</span>'}</td><td class="mono small">${esc((a.rules || []).join(', '))}</td><td class="mono small ellipsis" style="max-width:320px" title="${esc(a.target)}">${esc(a.target)}</td><td class="small">${esc(a.reason)}</td></tr>`
              )
              .join('')}</tbody></table>`
          : emptyState('shield', 'Nothing blocked yet', 'Blocks and questions show here.')
      }</div>`;
    return bindTabs();
  }
  if (healthTab === 'evals') {
    const e = await api('evals');
    view.innerHTML = `${tabs}
      <div class="notice brand mb">${icon('info')}<div>Evals check the review kit itself before a kit release: a finished review run is scored against a "golden" case (known defects found, file:line on every finding, merge verdict, short chat), with no AI call. Run: <code>${esc(e.command)}</code>. Keep real cases in your own folder (<code>AI_KIT_EVALS_DIR</code>); see <code>${esc(e.doc)}</code>.</div></div>
      <div class="card">${
        e.cases.length
          ? `<table><thead><tr><th>Case</th><th>PR</th><th class="num">Known defects</th><th>Expected merge</th><th class="num">Min recall</th></tr></thead><tbody>${e.cases
              .map(
                (c) =>
                  `<tr><td><b>${esc(c.id)}</b>${c.template ? ' <span class="chip outline">template</span>' : ''}</td><td class="mono small">${esc(c.prUrl)}</td><td class="num">${c.expect}</td><td>${esc(c.expectMerge)}</td><td class="num">${c.minRecall ?? '–'}</td></tr>`
              )
              .join('')}</tbody></table>`
          : emptyState('check', 'No eval cases', 'Copy evals/golden/example.json to your cases folder to add one.')
      }</div>`;
    return bindTabs();
  }
  view.innerHTML = `${tabs}
    <div class="grid g2">
      <div class="card card-pad"><h2>Project</h2><div class="kv mt">
        <div>Name</div><div><b>${esc(d.project.name)}</b> <span class="muted small">(${d.project.source === 'default' ? 'built-in default' : esc(d.project.source)})</span></div>
        <div>Rules</div><div class="mono small">${esc(Object.values(d.project.rules).join(', '))}</div>
        <div>Review overlay</div><div>${esc(d.project.overlay || 'none')}</div>
        <div>Tickets</div><div>${esc(d.project.ticketSystem)}</div>
      </div></div>
      <div class="card card-pad"><h2>Kit</h2><div class="kv mt">
        <div>Version</div><div>${esc(d.kitVersion || '–')}</div>
        <div>Kit folder</div><div class="mono small">${esc(d.kitDir)}</div>
        <div>Claude Code</div><div>${d.claude ? '<span class="chip ok">found</span>' : '<span class="chip warn">not found</span>'}</div>
        <div>Repos</div><div>${d.repos.length}</div>
      </div></div>
    </div>
    <div class="card mt">
      <div class="card-head"><h2>Doctor</h2><div class="right"><span class="muted">Repo</span>${d.repos.length ? repoPicker() : ''}<button class="btn primary" id="run-doctor">${icon('play')} Run check</button></div></div>
      <div id="doctor">${emptyState('health', 'Pick a repo and run the check', 'It looks at Node, the kit install, guardrails, the token meter, the GitHub CLI, the rules and the repo layout.')}</div>
    </div>`;
  bindTabs();
  if ($('#repo-pick')) $('#repo-pick').onchange = (e) => (pickedRepo = e.target.value);
  $('#run-doctor').onclick = async () => {
    $('#doctor').innerHTML =
      '<div class="card-pad"><div class="skeleton"></div><div class="skeleton mt"></div><div class="skeleton mt"></div></div>';
    const r = await api(`doctor?repo=${encodeURIComponent(pickedRepo)}`).catch((e) => ({ error: e.message }));
    if (r.error || !r.rows) {
      $('#doctor').innerHTML =
        `<div class="card-pad"><div class="notice bad">${icon('warn')}<div>${esc(r.error || 'no result')}</div></div></div>`;
      return;
    }
    const st = (s) =>
      s === 'PASS'
        ? '<span class="chip ok">OK</span>'
        : s === 'WARN'
          ? '<span class="chip warn">Check</span>'
          : '<span class="chip bad">Fix</span>';
    const bad = r.rows.filter((x) => x.status !== 'PASS').length;
    $('#doctor').innerHTML = `<div class="card-pad" style="padding-bottom:0">${
      bad
        ? `<div class="notice warn">${icon('warn')}<div>${plural(bad, 'item')} to look at. Each row says how to fix it.</div></div>`
        : `<div class="notice brand">${icon('check')}<div>Everything looks good.</div></div>`
    }</div><table class="mt"><thead><tr><th>Check</th><th>Status</th><th>Detail</th><th>How to fix</th></tr></thead><tbody>${r.rows
      .map(
        (x) =>
          `<tr><td><b>${esc(x.check)}</b></td><td>${st(x.status)}</td><td class="small">${esc(x.detail)}</td><td class="small">${
            x.fix
              ? `${esc(x.fix)} ${/^Run: /.test(x.fix) ? `<button class="icon-btn" title="Copy command" data-cmd="${esc(x.fix.replace(/^Run: /, '').replace(/ \(from.*\)$/, ''))}">${icon('copy')}</button>` : ''}`
              : '<span class="faint">–</span>'
          }</td></tr>`
      )
      .join('')}</tbody></table>`;
    $$('[data-cmd]', $('#doctor')).forEach((b) => (b.onclick = () => copy(b.dataset.cmd)));
  };
};

let usageDays = 30;
ROUTES.usage = async (view) => {
  setTitle('Tokens & saver', 'What runs cost, and what keeps it low');
  const draw = async () => {
    view.innerHTML = `<div class="row mb"><span class="muted">Show</span>${[7, 30, 90]
      .map(
        (d) =>
          `<button class="chip ${usageDays === d ? 'brand on' : 'outline'}" data-days="${d}">Last ${d} days</button>`
      )
      .join('')}</div>
      <div id="u-saver"></div>
      <div class="card mt" id="u-dash"><div class="card-pad"><div class="skeleton"></div></div></div>
      <div class="card mt" id="u-meter"><div class="card-pad"><div class="skeleton"></div></div></div>`;
    $$('[data-days]', view).forEach((b) => (b.onclick = () => ((usageDays = Number(b.dataset.days)), draw())));
    const [runs, meter, integ, guard] = await Promise.all([
      api(`usage-runs?days=${usageDays}`).catch((e) => ({ error: e.message })),
      api(`tokens?days=${usageDays}`).catch((e) => ({ error: e.message })),
      api('integrations').catch(() => null),
      api('guardrails').catch(() => null)
    ]);
    // Token saver checklist: each item says if it is on, and how to fix it.
    const st = S.data.settings;
    const ghOn = (integ?.mcp || []).filter((m) => m.github && m.on);
    const tRules = (guard?.rules || []).filter((x) => /^T\d$/.test(x.id));
    const items = [
      [
        st.scriptsFirst,
        'Script-only commands run without AI',
        '/doctor, /check, /qa triage … cost nothing.',
        '#/settings'
      ],
      [
        integ?.services?.github?.transport === 'rest',
        'GitHub over REST only',
        'Kit scripts pass Claude a short summary instead of large MCP replies.',
        '#/connections'
      ],
      [
        !ghOn.length,
        'No GitHub MCP server loaded',
        ghOn.length
          ? `On: ${ghOn.map((m) => m.name).join(', ')} — its tool list is sent with every chat.`
          : 'No MCP tool list is added to every chat.',
        '#/connections'
      ],
      [
        tRules.length > 0 && tRules.every((x) => x.level !== 'off'),
        'Token guardrails on (T1–T3)',
        'Blocks reading whole large files, lockfiles and whole PR diffs into the chat.',
        '#/health'
      ],
      [
        st.models.ask !== 'opus' && st.models.agents !== 'opus',
        'Chat and agents on a lighter model',
        'Opus is best for reviews; Sonnet or Haiku is enough for chat and most agents.',
        '#/settings'
      ],
      [st.maxTurns > 0, 'A turn limit is set', 'Optional: stops a run that goes in circles.', '#/settings']
    ];
    $('#u-saver').innerHTML =
      `<div class="card"><div class="card-head"><h2>Token saver checklist</h2><span class="muted small">${items.filter((x) => x[0]).length} of ${items.length} on</span></div>
      <div class="saver">${items
        .map(
          ([ok, title, text, href]) =>
            `<div class="saver-item ${ok ? 'ok' : ''}">${icon(ok ? 'check' : 'warn', `style="width:18px;flex:none;color:var(--${ok ? 'ok' : 'warn'})"`)}<div class="grow"><b>${esc(title)}</b><div class="muted small">${esc(text)}</div></div>${ok ? '' : `<a class="btn sm" href="${href}">Fix</a>`}</div>`
        )
        .join('')}</div></div>`;
    // Runs from this dashboard (always measured).
    const t = runs.total || { runs: 0, processed: 0, cost: 0, fresh: 0 };
    $('#u-dash').innerHTML = runs.error
      ? `<div class="card-pad"><div class="notice bad">${icon('warn')}<div>${esc(runs.error)}</div></div></div>`
      : `<div class="card-head"><h2>Runs from this dashboard</h2><span class="muted small">measured from Claude's own report at the end of each turn</span></div>
        ${
          runs.rows?.length
            ? `<div class="grid g4 card-pad" style="padding-bottom:0">${stat('AI runs', t.runs, `last ${usageDays} days`)}${stat('Tokens processed', fmtK(t.processed), 'input + cache + output')}${stat('New tokens', fmtK(t.fresh), 'new input + output: what costs most')}${stat('Cost', t.cost ? `$${t.cost.toFixed(2)}` : '–', 'as Claude Code reports it')}</div>
              <table class="mt"><thead><tr><th>Task</th><th class="num">Runs</th><th class="num">Per run</th><th class="num">New input</th><th class="num">Output</th><th class="num">Cache read</th><th class="num">Cost</th><th>Model</th></tr></thead><tbody>${runs.rows
                .map(
                  (x) =>
                    `<tr><td><b>${esc(x.command)}</b></td><td class="num">${x.runs}</td><td class="num"><b>${fmtK(x.perRun)}</b></td><td class="num">${fmtK(x.input)}</td><td class="num">${fmtK(x.output)}</td><td class="num">${fmtK(x.cacheRead)}</td><td class="num">${x.cost ? `$${x.cost.toFixed(2)}` : '–'}</td><td class="small">${esc(x.models.join(', ') || 'default')}</td></tr>`
                )
                .join('')}</tbody></table>`
            : emptyState(
                'usage',
                'No AI runs from the dashboard yet',
                'Every AI run started here (reviews, agents, Spidy, Ask Claude) is measured automatically. Script-only runs cost no tokens and are not listed.'
              )
        }`;
    // Claude Code sessions (token meter hook).
    const rows = meter.rows || [];
    $('#u-meter').innerHTML =
      `<div class="card-head"><h2>All Claude Code sessions</h2><span class="muted small">the kit's token meter, also for work in the terminal and the IDE</span></div>${
        meter.error
          ? `<div class="card-pad"><div class="notice bad">${icon('warn')}<div>${esc(meter.error)}</div></div></div>`
          : rows.length
            ? `<table><thead><tr><th>Command</th><th class="num">Runs</th><th class="num">Processed</th><th class="num">Per run</th><th class="num">Largest turn</th><th class="num">New input</th><th class="num">Output</th><th class="num">Sub-agents</th></tr></thead><tbody>${rows
                .map(
                  (x) =>
                    `<tr><td class="mono">${esc(x.command)}</td><td class="num">${x.runs}</td><td class="num">${fmtK(x.processed)}</td><td class="num"><b>${fmtK(x.perRun)}</b></td><td class="num">${fmtK(x.max)}</td><td class="num">${fmtK(x.fresh)}</td><td class="num">${fmtK(x.output)}</td><td class="num">${fmtK(x.subagent)}</td></tr>`
                )
                .join(
                  ''
                )}</tbody></table><div class="card-pad muted small">Processed = cache read + new input + output. Cache reads cost far less than new input.</div>`
            : `<div class="card-pad"><p class="muted" style="margin-top:0">Nothing measured yet. The meter is a Claude Code hook the kit installs; it logs one line after every reply.</p>
              <ol class="steps"><li>In the ai-kit folder run <code>node install.mjs --update</code> (the meter is on by default; <code>--no-token-meter</code> turns it off).</li><li>Restart Claude Code so it loads the hook.</li><li>Use the kit as usual (<code>/pr-code-review</code>, <code>/qa</code> …). Rows appear here, per command.</li><li>In a terminal, <code>node ~/.ai-kit/hooks/token-meter.mjs --report</code> shows the same table.</li></ol>
              <p class="muted small">Check it on <a href="#/health">Health</a> → Doctor: the <b>Token meter</b> row should say PASS.</p></div>`
      }`;
  };
  draw();
};

// ---------------------------------------------------------------------------------------------------------------
// Activity (jobs)
// ---------------------------------------------------------------------------------------------------------------

function duration(j) {
  const end = j.endedAt ? new Date(j.endedAt) : new Date();
  const s = Math.max(0, Math.round((end - new Date(j.startedAt)) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}
const statusHtml = (s) =>
  `<span class="status ${s}">${s === 'running' ? '<i class="spin"></i>Running' : s === 'done' ? `${icon('check', 'style="width:14px"')}Done` : s === 'issues' ? `${icon('warn', 'style="width:14px"')}Finished with issues` : s === 'stopped' ? 'Stopped' : 'Failed'}</span>`;

// ---------------------------------------------------------------------------------------------------------------
// Agents & commands
// ---------------------------------------------------------------------------------------------------------------

let agentTab = 'agents';
const CMD_GROUPS = [
  ['review', 'Code review'],
  ['testing', 'Testing'],
  ['git', 'Git & ship'],
  ['setup', 'Setup & help'],
  ['yours', 'Your own commands']
];
function cmdGroup(name, source) {
  if (source === 'yours') return 'yours';
  if (/review|verify-code|verify-functional|dismiss-finding|update-rules/.test(name)) return 'review';
  if (/^(qa|check|generate-)/.test(name)) return 'testing';
  if (/^(ship)$/.test(name)) return 'git';
  return 'setup';
}
let cmdQuery = '';
let cmdSub = 'review';
const AGENT_HINT = {
  'api-tester': 'For example: KC-123 — POST /v1/companies, mode preview',
  'ui-tester': 'For example: KC-123 — the Scheduler Groups list screen, mode preview',
  'regression-writer': 'For example: the login → create company → logout path, mode preview',
  'test-fixer': 'For example: fix the failures in the last run, mode preview',
  'qa-scope': 'For example: KC-123 — which test layers does it need?',
  'pr-reviewer': 'For example: review https://github.com/<org>/<repo>/pull/22'
};

ROUTES.agents = async (view) => {
  setTitle(
    'Agents & commands',
    'Pick who does the work, give it a task, and follow it live. You can reply while it runs.'
  );
  const cat = await api('catalog');
  S.data.catalog = cat;
  if (!S.data.claude) {
    view.innerHTML = `<div class="notice warn">${icon('warn')}<div>Claude Code was not found, so agents cannot run. Install it or set its path in <a href="#/settings">Settings</a>.</div></div>`;
    return;
  }
  const draw = () => {
    const q = cmdQuery.toLowerCase();
    const cmds = cat.commands.filter((c) => !q || `${c.name} ${c.description}`.toLowerCase().includes(q));
    view.innerHTML = `
      <div class="tabs">${[
        ['agents', `Agents (${cat.agents.length})`],
        ['commands', `Commands (${cat.commands.length})`],
        ['ask', 'Ask Claude'],
        ['mine', 'My kit'],
        ['all', 'Everything in Claude']
      ]
        .map(([k, l]) => `<button class="${agentTab === k ? 'on' : ''}" data-tab="${k}">${l}</button>`)
        .join('')}</div>
      ${
        agentTab === 'all'
          ? '<div id="allc"><div class="card card-pad"><div class="skeleton"></div></div></div>'
          : agentTab === 'mine'
            ? '<div id="mykit"><div class="card card-pad"><div class="skeleton"></div></div></div>'
            : agentTab === 'agents'
              ? `<div class="grid g3">${cat.agents
                  .map(
                    (a) => `<div class="card card-pad agent">
              <div class="row"><div class="agent-mark">${icon('bot')}</div><h3 style="flex:1">${esc(a.name)}</h3>${a.writes ? '<span class="chip warn" title="Writes files when run in apply mode">writes files</span>' : a.writes === false ? '<span class="chip ok">read-only</span>' : ''}</div>
              <p class="muted small" style="min-height:58px">${esc(a.description || 'No description.')}</p>
              <div class="row"><span class="chip outline">${esc(a.source)}</span>${a.model && a.model !== 'inherit' ? `<span class="chip outline">${esc(a.model)}</span>` : ''}<span class="spacer"></span><button class="btn primary sm" data-agent="${esc(a.name)}">${icon('play')} Run</button></div>
            </div>`
                  )
                  .join('')}</div>`
              : agentTab === 'commands'
                ? (() => {
                    const groups = CMD_GROUPS.map(([g, label]) => [
                      g,
                      label,
                      cmds.filter((c) => cmdGroup(c.name, c.source) === g)
                    ]).filter(([, , l]) => l.length || !q);
                    const shown = q ? groups.filter(([, , l]) => l.length) : groups.filter(([g]) => g === cmdSub);
                    const row = (c) =>
                      `<div class="list-item" style="cursor:default"><div class="grow"><div><b class="mono">/${esc(c.name)}</b> ${S.data.scriptCommands.includes(c.name) ? '<span class="chip ok" title="Runs as a script: no AI, no tokens">no AI</span>' : c.script ? '<span class="chip">script</span>' : ''}${c.reviewOnly ? '<span class="chip ok">read-only</span>' : ''}${c.terminalOnly ? '<span class="chip warn" title="Commits and pushes: the dashboard never does that">terminal only</span>' : c.changes ? '<span class="chip warn">changes things</span>' : ''}<span class="chip outline">${esc(c.source)}</span></div><div class="muted small">${esc(c.description)}</div></div>${
                        c.terminalOnly
                          ? `<button class="btn sm" data-term-cmd="${esc(c.name)}" title="Open a terminal in a repo and type /${esc(c.name)} in Claude Code">${icon('terminal')} Terminal</button>`
                          : `<button class="btn sm" data-command="${esc(c.name)}">${icon('play')} Run</button>`
                      }</div>`;
                    return `<div class="row mb"><div class="seg cmd-seg">${groups
                      .map(
                        ([g, label, l]) =>
                          `<button class="${!q && g === cmdSub ? 'on' : ''}" data-csub="${g}">${esc(label)} <span class="faint">${l.length}</span></button>`
                      )
                      .join(
                        ''
                      )}</div><span class="spacer"></span><div class="search">${icon('search')}<input type="text" id="cq" placeholder="Search all commands" value="${esc(cmdQuery)}"></div></div>
                  ${shown.map(([, label, l]) => `<div class="card mb"><div class="card-head"><h2>${esc(label)}</h2><span class="muted small">${plural(l.length, 'command')} · each runs inside the repo you pick</span></div>${l.map(row).join('') || `<div class="card-pad muted small">${cmdSub === 'yours' ? 'None yet: add your own under <a href="#" data-goto-mine>My kit</a>.' : 'None.'}</div>`}</div>`).join('') || `<div class="card">${emptyState('search', 'No command matches', '')}</div>`}`;
                  })()
                : `<div class="card card-pad" style="max-width:820px"><div class="stack">
                <label class="field">Repo${repoPicker('ask-repo')}</label>
                <label class="field">What do you want?<textarea id="ask-text" rows="5" placeholder="For example: explain why AP-083 fails on stage, or: which specs use the old login helper?"></textarea></label>
                ${editsOn() ? '<label class="row small"><input type="checkbox" id="ask-edits"> Let Claude edit files <span class="faint">(off = read and run only; never commits or pushes)</span></label>' : EDITS_OFF.replace('__LOCK__', icon('lock'))}
                ${runOptionsHtml('ask')}
                <div class="row"><span class="spacer"></span><button class="btn primary" id="ask-go">${icon('send')} Start</button></div>
              </div></div>`
      }`;
    $$('[data-tab]', view).forEach((b) => (b.onclick = () => ((agentTab = b.dataset.tab), draw())));
    if (agentTab === 'all') everythingTab($('#allc'));
    if (agentTab === 'mine')
      myKit($('#mykit'), async () => {
        Object.assign(cat, await api('catalog'));
        S.data.catalog = cat;
      });
    $$('[data-agent]', view).forEach(
      (b) => (b.onclick = () => runAgentModal(cat.agents.find((a) => a.name === b.dataset.agent)))
    );
    $$('[data-command]', view).forEach(
      (b) => (b.onclick = () => runCommandModal(cat.commands.find((c) => c.name === b.dataset.command)))
    );
    $$('[data-csub]', view).forEach((b) => (b.onclick = () => ((cmdSub = b.dataset.csub), (cmdQuery = ''), draw())));
    $$('[data-goto-mine]', view).forEach((b) => (b.onclick = (e) => (e.preventDefault(), (agentTab = 'mine'), draw())));
    $$('[data-term-cmd]', view).forEach(
      (b) =>
        (b.onclick = () => {
          const m = modal(
            `/${b.dataset.termCmd} runs in a terminal`,
            `<p class="muted" style="margin:0">/${esc(b.dataset.termCmd)} commits and pushes. The dashboard never does that, so you run it yourself: pick the repo, open a terminal there and type <code>claude</code>, then <code>/${esc(b.dataset.termCmd)}</code>. The guardrails still stop pushes to protected branches.</p><label class="field mt">Repo${repoPicker('tc-repo')}</label>`,
            {
              okLabel: 'Open a terminal',
              narrow: true,
              onOk: () => openTerminalFor($('#tc-repo', m.el).value)
            }
          );
        })
    );
    if ($('#cq'))
      $('#cq').oninput = (e) => {
        cmdQuery = e.target.value;
        const pos = e.target.selectionStart;
        draw();
        $('#cq').focus();
        $('#cq').setSelectionRange(pos, pos);
      };
    if ($('#ask-go')) bindRunOptions(view);
    if ($('#ask-go'))
      $('#ask-go').onclick = async () => {
        const edits = !!$('#ask-edits')?.checked;
        if (edits && !confirm('Let Claude edit files in this repo?')) return;
        try {
          await runAction(
            'ai-ask',
            { repo: $('#ask-repo').value, task: $('#ask-text').value, allowEdits: edits, ...collectRunOptions(view) },
            edits
          );
        } catch (e) {
          toast(e.message);
        }
      };
  };
  draw();
};

/** My kit: the user's own agents, slash commands and rules. */
async function myKit(box, refreshCatalog) {
  const d = await api('custom').catch((e) => ({ error: e.message }));
  if (d.error) {
    box.innerHTML = `<div class="notice bad no-x">${icon('warn')}<div>${esc(/not found/i.test(d.error) ? 'Restart the dashboard: the server is older than this page.' : d.error)}</div></div>`;
    return;
  }
  const again = async () => {
    await refreshCatalog();
    myKit(box, refreshCatalog);
  };
  const KIND = {
    agent: ['My agents', 'Claude Code uses them in every project; they also show on the Agents tab.', d.paths.agents],
    command: [
      'My slash commands',
      'Type /name in Claude Code or Spidy; they also show on the Commands tab.',
      d.paths.commands
    ],
    rule: [
      'My rules',
      'Switched-on rules are added to every AI run from the dashboard, on top of the kit rules.',
      d.paths.rules
    ]
  };
  // Copies the kit's installer put in ~/.claude carry the kit's names: they are the kit's, not the user's.
  const items = { agent: d.agents.filter((x) => !x.clash), command: d.commands.filter((x) => !x.clash), rule: d.rules };
  const installed = { agent: d.agents.filter((x) => x.clash), command: d.commands.filter((x) => x.clash), rule: [] };
  const scopes = d.scopes || {};
  const scopeSelect = (id, value = 'all', attrs = '') =>
    `<select id="${id}" ${attrs} class="small" title="Where this rule applies">${Object.entries(scopes)
      .map(
        ([k, l]) =>
          `<option value="${k}" ${k === value ? 'selected' : ''}>${k === 'all' ? 'Applies to every run' : `Only ${esc(l)}`}</option>`
      )
      .join('')}</select>`;
  const section = (k) => {
    const [title, help, dir] = KIND[k];
    const list = items[k];
    const inst = installed[k];
    return `<div class="card mb"><div class="card-head"><h2>${title}</h2><span class="muted small">${plural(list.length, k === 'command' ? 'command' : k)}</span>
      <div class="right"><button class="btn sm" data-imp="${k}">${icon('folder')} Import a file</button><button class="btn sm primary" data-new="${k}">${icon('plus')} Write a new one</button></div></div>
      <div class="card-pad" style="padding-bottom:8px"><p class="muted small" style="margin:0">${esc(help)} Saved in <code>${esc(dir)}</code>.</p></div>
      ${
        list.length
          ? list
              .map(
                (x) => `<div class="list-item" style="cursor:default">
              ${k === 'rule' ? `<label class="switch-wrap" title="Use this rule"><input type="checkbox" data-rule="${esc(x.name)}" ${x.enabled ? 'checked' : ''}></label>` : ''}
              <div class="grow"><div><b class="mono">${k === 'command' ? '/' : ''}${esc(x.name)}</b> ${k === 'rule' ? (x.enabled ? '<span class="chip ok">on</span>' : '<span class="chip">off</span>') : ''}</div>
                <div class="muted small">${esc(x.description || x.title || '')}</div></div>
              ${k === 'rule' ? scopeSelect(`sc-${x.name}`, x.scope, `data-scope="${esc(x.name)}"`) : ''}
              <button class="btn sm" data-edit="${k}|${esc(x.name)}" title="Replace it with another file or new text">Replace</button>
              <button class="btn sm danger" data-rm="${k}|${esc(x.name)}">Remove</button></div>`
              )
              .join('')
          : '<div class="card-pad muted small">Nothing of yours yet.</div>'
      }
      ${
        inst.length
          ? `<div class="card-pad small muted" style="border-top:1px solid var(--line)">${icon('lock', 'style="width:13px;vertical-align:-2px"')} Also in this folder: ${plural(inst.length, k === 'command' ? 'command' : 'agent')} the kit installed (${esc(inst.map((x) => (k === 'command' ? `/${x.name}` : x.name)).join(', '))}). They belong to the kit, so they are not listed as yours and cannot be removed here; <code>node install.mjs</code> keeps them up to date.</div>`
          : ''
      }
      ${
        k === 'rule'
          ? `<div class="card-pad" style="border-top:1px solid var(--line)"><label class="check-row"><input type="checkbox" id="mk-claude" ${d.myRulesInClaude ? 'checked' : ''}><span><b>Use my rules in Claude Code too</b><div class="muted small">Adds a marked import block to <code>${esc(d.paths.claudeMd)}</code> (a copy of the file is kept first), so terminal and IDE sessions read the switched-on rules as well.</div></span></label>
            <p class="muted small" style="margin-bottom:0">A rule for <b>one repo</b> only belongs in that repo's <code>AGENTS.md</code>: use <a href="#" id="mk-ctx">/update-context</a>. A rule for <b>everyone</b>: save it as a <a href="#/ideas">rule idea</a> and turn it into a kit rule.</p></div>`
          : ''
      }</div>`;
  };
  const removed = d.removed || [];
  const removedHtml = removed.length
    ? `<div class="card mb"><div class="card-head"><h2>Removed</h2><span class="muted small">kept in the backup folder; put one back any time</span></div>${removed
        .map(
          (x) =>
            `<div class="list-item" style="cursor:default"><div class="grow"><b class="mono">${x.kind === 'command' ? '/' : ''}${esc(x.name)}</b> <span class="chip outline">${esc(x.kind)}</span><div class="faint small">removed ${esc(x.at.slice(0, 10))}</div></div><button class="btn sm" data-restore="${esc(x.file)}">${icon('back')} Restore</button></div>`
        )
        .join('')}</div>`
    : '';
  box.innerHTML = `<div class="notice brand mb">${icon('info')}<div>Your own files are used <b>together with</b> the kit's: nothing of the kit is changed or replaced. Only add files you trust: an agent or command runs with the same tools as the kit's.</div></div>${section('agent')}${section('command')}${section('rule')}${removedHtml}`;
  $$('[data-restore]', box).forEach(
    (b) =>
      (b.onclick = async () => {
        try {
          const r = await api('custom/restore', { body: { file: b.dataset.restore } });
          toast(
            `${r.kind === 'command' ? `/${r.name}` : r.name} is back${r.kind === 'rule' ? ' (switched off: turn it on above)' : ''}`
          );
          again();
        } catch (e) {
          toast(e.message);
        }
      })
  );
  $$('[data-scope]', box).forEach(
    (sel) =>
      (sel.onchange = async () => {
        try {
          await api('custom/scope', { body: { name: sel.dataset.scope, scope: sel.value } });
          toast(sel.value === 'all' ? 'Applies to every run' : `Only ${scopes[sel.value]}`);
        } catch (e) {
          toast(e.message);
        }
      })
  );

  $$('[data-imp]', box).forEach(
    (b) =>
      (b.onclick = () =>
        openBrowser({ files: true, title: 'Pick a .md file', onPick: (p) => importCustom(b.dataset.imp, p, again) }))
  );
  $$('[data-new]', box).forEach((b) => (b.onclick = () => newCustom(b.dataset.new, again)));
  $$('[data-edit]', box).forEach(
    (b) =>
      (b.onclick = () => {
        const [k, name] = b.dataset.edit.split('|');
        const m = modal(
          `Replace ${name}`,
          `<p class="muted" style="margin:0">Pick a file, or write the new text. The current one is kept in the backup folder.</p><div class="row mt"><button class="btn" id="rp-file">${icon('folder')} Pick a file</button><button class="btn primary" id="rp-new">Write new text</button></div>`,
          { foot: false, narrow: true }
        );
        $('#rp-file', m.el).onclick = () => (
          m.close(),
          openBrowser({ files: true, title: 'Pick a .md file', onPick: (p) => importCustom(k, p, again, name) })
        );
        $('#rp-new', m.el).onclick = () => (m.close(), newCustom(k, again, name));
      })
  );
  $$('[data-rm]', box).forEach(
    (b) =>
      (b.onclick = () => {
        const [k, name] = b.dataset.rm.split('|');
        modal(
          `Remove ${k === 'command' ? '/' : ''}${name}?`,
          '<p class="muted" style="margin:0">It is moved to the backup folder, not deleted: it stops being used now, and <b>Restore</b> (at the bottom of this page) brings it back.</p>',
          {
            okLabel: 'Remove',
            narrow: true,
            onOk: async () => {
              await api('custom/remove', { body: { kind: k, name, confirmed: true } });
              toast('Removed (a copy is in the backup folder)');
              again();
            }
          }
        );
      })
  );
  $$('[data-rule]', box).forEach(
    (c) =>
      (c.onchange = async () => {
        const enabled = $$('[data-rule]', box)
          .filter((x) => x.checked)
          .map((x) => x.dataset.rule);
        await api('custom/rules', { body: { enabled } }).catch((e) => toast(e.message));
        await load(true);
        toast(c.checked ? `Rule ${c.dataset.rule} is on` : `Rule ${c.dataset.rule} is off`);
        again();
      })
  );
  if ($('#mk-claude', box))
    $('#mk-claude', box).onchange = async (e) => {
      try {
        await api('custom/claude-md', { body: { link: e.target.checked, confirmed: true } });
        toast(e.target.checked ? 'Claude Code reads your rules too (new sessions)' : 'Removed from CLAUDE.md');
      } catch (err) {
        toast(err.message);
      }
    };
  if ($('#mk-ctx', box))
    $('#mk-ctx', box).onclick = (e) => {
      e.preventDefault();
      const c = S.data.catalog.commands.find((x) => x.name === 'update-context');
      if (c) runCommandModal(c, {});
    };
}

async function importCustom(kind, file, done, replaceName = '') {
  let pv;
  try {
    pv = await api('custom/preview', { body: { kind, path: file } });
  } catch (e) {
    return toast(e.message);
  }
  const m = modal(
    `Add ${kind === 'command' ? 'a slash command' : kind === 'agent' ? 'an agent' : 'a rule'}`,
    `<div class="stack">
      <label class="field">Name<input type="text" id="ic-name" value="${esc(replaceName || pv.name)}"><span class="help">${kind === 'command' ? 'You will type /' : kind === 'agent' ? 'Claude calls the agent' : 'The rule file is'} <b>${esc(replaceName || pv.name)}</b>${kind === 'rule' ? '.md' : ''}.</span></label>
      ${pv.description ? `<div class="muted small"><b>Description:</b> ${esc(pv.description)}</div>` : ''}
      ${pv.clash ? `<div class="notice warn no-x">${icon('warn')}<div>The kit already has one called <b>${esc(pv.name)}</b>. Pick another name, so both keep working.</div></div>` : ''}
      ${pv.problems.length ? `<div class="notice bad no-x">${icon('warn')}<div><b>Fix these in the file first:</b><ul style="margin:4px 0 0;padding-left:18px">${pv.problems.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>` : ''}
      <div class="field"><span>Preview <span class="faint small">${fmtK(pv.size)} characters</span></span><pre class="code" style="max-height:220px">${esc(pv.excerpt)}</pre></div>
      ${kind === 'rule' ? ruleWhereHtml() : ''}
      <label class="check-row small"><input type="checkbox" id="ic-over" ${replaceName ? 'checked' : ''}><span>Replace mine if one with this name exists (the old one is kept as a backup)</span></label>
    </div>`,
    {
      okLabel: 'Add it',
      onOk: async () => {
        if (kind === 'rule' && $('#rw-dest').value === 'kit')
          return ruleToKitIdea($('#ic-name').value, pv.excerpt, $('#rw-scope').value);
        const r = await api('custom/save', {
          body: {
            kind,
            path: file,
            name: $('#ic-name').value,
            overwrite: $('#ic-over').checked,
            scope: kind === 'rule' ? $('#rw-scope').value : undefined
          }
        });
        toast(`${kind === 'command' ? `/${r.name}` : r.name} added${kind === 'rule' ? ' and switched on' : ''}`);
        done();
      }
    }
  );
  return m;
}

/** Rules: where they go (mine / the kit for everyone) and where they apply. */
function ruleWhereHtml() {
  const sc = S.data.ruleScopes || { all: 'every run' };
  return `<div class="grid g2">
    <label class="field">Save it as<select id="rw-dest"><option value="mine">My rule: used in my runs, right away</option><option value="kit">A kit rule for everyone (as a rule idea)</option></select><span class="help">A kit rule goes through Rule ideas: <code>/update-rules</code> puts it in the right checklist after your yes.</span></label>
    <label class="field">Applies to<select id="rw-scope">${Object.entries(sc)
      .map(([k, l]) => `<option value="${k}">${k === 'all' ? 'Every run' : `Only ${esc(l)}`}</option>`)
      .join(
        ''
      )}</select><span class="help">For example API testing only: then it is not used when you work on UI tests.</span></label>
  </div>`;
}
const SCOPE_LENS = { ui: 'ui-testing', api: 'api-testing', frontend: 'frontend', backend: 'backend' };
async function ruleToKitIdea(title, text, scope) {
  const lines = String(text || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  const t = String(title || lines.find((l) => !l.startsWith('#') && !l.startsWith('<!--')) || '')
    .replace(/^#+\s*|^[-*]\s*/, '')
    .slice(0, 200);
  const r = await api('ideas/add', {
    body: {
      title: t.length >= 5 ? t : `Rule: ${t}`,
      problem: `${SCOPE_LENS[scope] ? `[lens: ${SCOPE_LENS[scope]}] ` : ''}${lines
        .filter((l) => !l.startsWith('<!--'))
        .join(' ')
        .slice(0, 1100)}`,
      scope: scope === 'all' ? 'generic' : 'project'
    }
  });
  toast(r.merged ? 'Merged into an existing rule idea' : 'Saved as a rule idea: approve it on Rule ideas');
  location.hash = '#/ideas';
}

function newCustom(kind, done, name = '') {
  const isRule = kind === 'rule';
  const ph = {
    agent:
      'You are a reviewer for our API test suite. For every new spec, check that… Always report file:line. Never edit files.',
    command:
      'Look at the changed files in this branch and list every new spec without a test-case ID. Use git diff --name-only.',
    rule: '- Every new spec has a test-case ID in its title.\n- Never use hard waits (waitForTimeout); wait for a locator.\n- Clean up created data in afterEach.'
  }[kind];
  modal(
    isRule ? 'Write a rule' : kind === 'agent' ? 'Write an agent' : 'Write a slash command',
    `<div class="stack">
      <label class="field">Name<input type="text" id="nc-name" value="${esc(name)}" placeholder="${kind === 'command' ? 'check-test-ids' : kind === 'agent' ? 'api-spec-reviewer' : 'our-test-style'}"><span class="help">Letters, digits and dashes.</span></label>
      <label class="field">${isRule ? 'Title' : 'Description'}<input type="text" id="nc-desc" placeholder="${isRule ? 'Our test style' : kind === 'agent' ? 'Reviews new API specs for our conventions. Use for API test PRs.' : 'Lists new specs without a test-case ID'}"><span class="help">${isRule ? 'Shown in the list.' : kind === 'agent' ? 'Claude reads this to decide when to use the agent: say what it does and when.' : 'Shown in the command list.'}</span></label>
      ${kind === 'agent' ? '<div class="grid g2"><label class="field">Model<select id="nc-model"><option value="inherit">Same as the session</option><option>opus</option><option>sonnet</option><option>haiku</option></select></label><label class="field">Tools <span class="faint small">optional</span><input type="text" id="nc-tools" placeholder="Read, Grep, Glob (empty = all the session has)"></label></div>' : ''}
      <label class="field">${isRule ? 'The rules' : 'Instructions'}<textarea id="nc-body" rows="9" placeholder="${esc(ph)}"></textarea>${kind === 'command' ? '<span class="help"><code>$ARGUMENTS</code> is replaced by what you type after the command.</span>' : ''}</label>
      ${isRule ? ruleWhereHtml() : ''}
      ${name ? '<input type="hidden" id="nc-over" value="1">' : ''}
    </div>`,
    {
      okLabel: 'Save',
      onOk: async () => {
        const form = {
          name: $('#nc-name').value,
          description: $('#nc-desc').value,
          model: $('#nc-model')?.value,
          tools: $('#nc-tools')?.value,
          body: $('#nc-body').value,
          scope: isRule ? $('#rw-scope').value : undefined
        };
        if (!form.body.trim()) throw new Error(isRule ? 'Write at least one rule.' : 'Write the instructions.');
        if (isRule && $('#rw-dest').value === 'kit')
          return ruleToKitIdea(form.description || form.name, form.body, form.scope);
        const r = await api('custom/save', { body: { kind, form, name: form.name, overwrite: !!name } });
        toast(`${kind === 'command' ? `/${r.name}` : r.name} saved${isRule ? ' and switched on' : ''}`);
        done();
      }
    }
  );
}

const editsOn = () => !!S.data?.settings?.allowEdits;
const EDITS_OFF = `<div class="notice no-x small">${'__LOCK__'}<div><b>Read-only run.</b> File edits from the dashboard are off, so Claude reads, searches and runs the kit scripts only. Change it in <a href="#/settings" data-st="s-safety">Settings → Safety</a>.</div></div>`;
function editsField(defaultOn, why) {
  if (!editsOn()) return EDITS_OFF.replace('__LOCK__', icon('lock'));
  return `<label class="notice ${defaultOn ? 'warn' : ''}" style="cursor:pointer"><input type="checkbox" id="m-edits" ${defaultOn ? 'checked' : ''}> <span>Let Claude edit files in the repo${why ? ` — ${esc(why)}` : ''}. Off: it can read, search and run node / git / gh only. It never commits, pushes or posts to GitHub.</span></label>`;
}

function runAgentModal(a) {
  const m = modal(
    `Run ${a.name}`,
    `<div class="stack">
      <p class="muted" style="margin:0">${esc(a.description)}</p>
      <label class="field">Repo${repoPicker('m-repo')}</label>
      <label class="field">Task<textarea id="m-task" rows="4" placeholder="${esc(AGENT_HINT[a.name] || 'Say what it should do')}"></textarea><span class="help">Written to the agent as is. Add a ticket key, a screen, a PR link or "mode preview" / "mode apply".</span></label>
      ${editsField(false, a.writes ? 'needed for "mode apply"' : '')}
      ${runOptionsHtml(kindOf('ai-agent', { agent: a.name }), { gap: a.name === 'pr-reviewer' })}
      <div class="notice brand">${icon('spark')}<div>Runs in the background. Follow it in the side panel, answer its questions there, or minimize it.</div></div>
    </div>`,
    {
      okLabel: 'Start',
      onOk: async () => {
        const edits = !!$('#m-edits')?.checked;
        await runAction(
          'ai-agent',
          {
            repo: $('#m-repo').value,
            agent: a.name,
            task: $('#m-task').value,
            allowEdits: edits,
            ...collectRunOptions(m.el)
          },
          edits
        );
      }
    }
  );
  bindRunOptions(m.el);
}

function runCommandModal(c, preset = {}) {
  const placeholder = /review|re-review|address|verify-functional/.test(c.name)
    ? 'https://github.com/<org>/<repo>/pull/<n>'
    : c.name === 'qa'
      ? 'KC-123 ui   ·   triage   ·   fix'
      : 'optional';
  if (preset.repo) pickedRepo = preset.repo;
  const kind = kindOf('ai-command', { command: c.name });
  const editsDefault = c.name === 'update-rules';
  // Token saver: script-only commands run their script directly (the server decides; this only changes the form).
  const direct = S.data.settings.scriptsFirst && S.data.scriptCommands.includes(c.name);
  const m = modal(
    `/${c.name}`,
    `<div class="stack">
      <p class="muted" style="margin:0">${esc(c.description)}</p>
      <label class="field">Repo${repoPicker('m-repo')}</label>
      ${preset.prContext?.head ? `<div class="notice brand">${icon('pr')}<div>PR #${esc(preset.prContext.number)}: branch <code>${esc(preset.prContext.head)}</code> → <code>${esc(preset.prContext.base || '')}</code>. Claude is told to review that branch, whatever is checked out locally.</div></div>` : ''}
      <label class="field">Arguments<input type="text" id="m-args" placeholder="${esc(placeholder)}" value="${esc(preset.args || '')}"><span class="help">Whatever you would type after <code>/${esc(c.name)}</code>.${direct ? ' Runs as a script: no AI, no tokens (token saver).' : c.name === 'qa' && S.data.settings.scriptsFirst ? ' <code>triage</code>, <code>history</code>, <code>locators</code>, <code>coverage</code>, <code>preflight</code> run as scripts (no AI).' : ''}</span></label>
      ${c.reviewOnly || direct || c.name === 'update-rules' || ['pr-code-review', 're-review', 'review-report', 'verify-code', 'verify-functional', 'review-help'].includes(c.name) ? '' : editsField(editsDefault, '')}
      ${c.name === 'update-rules' ? `<div class="notice no-x small">${icon('lock')}<div>Claude may change the <b>kit's rule files only</b> (the guardrails keep it out of your repos), and only after you answer <code>yes</code> to its proposal.</div></div>` : ''}
      ${direct ? '' : runOptionsHtml(kind, { gap: ['pr-code-review', 're-review'].includes(c.name) })}
      ${c.changes ? `<label class="notice warn" style="cursor:pointer"><input type="checkbox" id="m-ok-changes"> <span>/${esc(c.name)} can change files${c.name === 'update-rules' ? ' of the kit' : ''}. Commits, pushes and GitHub posts stay blocked from the dashboard. Tick to confirm you want it to run.</span></label>` : ''}
    </div>`,
    {
      okLabel: 'Run',
      onOk: async () => {
        const edits = !!$('#m-edits')?.checked;
        if (c.changes && !$('#m-ok-changes').checked) throw new Error('Tick the box to confirm.');
        await runAction(
          'ai-command',
          {
            repo: $('#m-repo').value,
            command: c.name,
            args: $('#m-args').value,
            allowEdits: edits,
            ...(direct ? {} : collectRunOptions(m.el)),
            ...(preset.prContext && $('#m-args').value.includes(`/pull/${preset.prContext.number}`)
              ? { prContext: preset.prContext }
              : {})
          },
          edits || c.changes
        );
      }
    }
  );
  bindRunOptions(m.el);
}

// ---------------------------------------------------------------------------------------------------------------
// Run options shared by every AI run: model, extra instructions, attachments, gap pass
// ---------------------------------------------------------------------------------------------------------------

const KIND_LABEL = { review: 'reviews', tests: 'tests', agents: 'agents', ask: 'chat' };
function kindOf(action, params = {}) {
  if (['ai-review', 'ai-rereview', 'ai-verify'].includes(action)) return 'review';
  if (action === 'ai-triage') return 'tests';
  if (action === 'ai-agent') return params.agent === 'pr-reviewer' ? 'review' : 'agents';
  if (action === 'ai-command')
    return /review|verify|dismiss|update-rules|address/.test(params.command || '') ? 'review' : 'tests';
  return 'ask';
}
function modelOptions(selected = '', kind = null) {
  const d = S.data;
  const def = kind ? d.settings.models?.[kind] || '' : '';
  const defLabel = (d.models.choices.find((c) => c.id === def) || { label: def }).label;
  const opts = kind
    ? [{ id: '', label: `Your setting for ${KIND_LABEL[kind]}: ${defLabel}` }, ...d.models.choices.filter((c) => c.id)]
    : [{ id: '', label: 'Same model' }, ...d.models.choices.filter((c) => c.id)];
  return opts
    .map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.label)}</option>`)
    .join('');
}
const INSTR_HINT = {
  review:
    'For example: also check that every new spec has a test-case ID; ignore the formatting-only files; focus on the archive flow.',
  tests: 'For example: use the test cases in the attached CSV; keep the new spec under tests/scheduler-groups.',
  agents: 'Anything the agent should know: ticket details, the screen, what to avoid.',
  ask: 'Anything Claude should keep in mind.'
};
const FOCUS_CHOICES = [
  ['auto', 'Detect it (recommended)', 'The scan reads the changed files and picks the checklist.'],
  ['ui', 'UI / end-to-end tests', 'Playwright or Selenium specs, page objects, locators.'],
  ['api', 'API tests', 'Request / response specs, no locators or page objects.'],
  ['frontend', 'Frontend app code', 'Components, state, rendering, accessibility.'],
  ['backend', 'Backend / service code', 'Endpoints, data, auth, errors, performance.'],
  ['fullstack', 'Frontend + backend', 'Both checklists, each on its own files.']
];
function reviewFocusHtml() {
  let last = 'auto';
  try {
    last = localStorage.getItem('aikit-focus') || 'auto';
  } catch {
    /* default */
  }
  const st = S.data.settings;
  const mine = (st.myRules || []).length;
  return `<div class="grid g3">
      <label class="field">What is this PR?<select id="ro-focus">${FOCUS_CHOICES.map(([v, l]) => `<option value="${v}" ${v === last ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select><span class="help" id="ro-focus-help"></span></label>
      <label class="field">Review depth<select id="ro-depth"><option value="full">Full: checklist, open review, report</option><option value="quick">Quick: scan + Critical / High only (faster)</option></select><span class="help">Quick skips the open-review research; the report is still written.</span></label>
      <label class="field">AI model<select id="ro-model">${modelOptions('', 'review')}</select><span class="help">Opus is the most thorough; Sonnet is faster and cheaper.</span></label>
    </div>
    <div class="field"><span>Checklists for this review</span><div class="check-chips">
      <label class="cchip on" title="Always used"><input type="checkbox" checked disabled> Kit checklist <span class="faint">(lens for the PR type + general)</span></label>
      <label class="cchip"><input type="checkbox" id="ro-local" checked> My local rules <a href="#/rules" class="faint small">see</a></label>
      <label class="cchip"><input type="checkbox" id="ro-mine" ${mine ? 'checked' : 'disabled'}> My kit rules <span class="faint">(${mine ? `${mine} on` : 'none on'})</span></label>
      <label class="cchip"><input type="checkbox" id="ro-gap" ${st.gapPass ? 'checked' : ''}> AI beyond the checklist <span class="faint">(gap pass: finds what rules miss, suggests new rules)</span></label>
    </div><span class="help">Script first: the scan finds the mechanical problems; the model only judges. Rules the AI suggests land on Rule ideas.</span></div>`;
}
function runOptionsHtml(kind, { gap = false, open = false } = {}) {
  const d = S.data;
  const top = kind === 'review' && gap;
  return `${top ? reviewFocusHtml() : ''}<details class="run-opts" ${open ? 'open' : ''}><summary>${icon('settings', 'style="width:15px"')} Options <span class="faint small">${top ? '' : 'model, '}your own instructions, attachments${gap && !top ? ', gap pass' : ''}</span></summary>
    <div class="stack" style="margin-top:10px">
      ${top ? '' : `<label class="field">Model<select id="ro-model">${modelOptions('', kind)}</select></label>`}
      <label class="field">Your instructions (optional)<textarea id="ro-instr" rows="3" placeholder="${esc(INSTR_HINT[kind] || INSTR_HINT.ask)}"></textarea><span class="help">Added to this run on top of the kit rules and checklist${d.settings.instructions?.all || d.settings.instructions?.[kind === 'review' ? 'review' : 'tests'] ? ' and your standing instructions from Settings' : ''}.</span></label>
      <div class="field"><span>Attachments (optional)</span>
        <div class="row" id="ro-files"></div>
        <div class="row"><button type="button" class="btn sm" id="ro-up">${icon('paperclip')} Upload files</button><button type="button" class="btn sm" id="ro-pick">${icon('folder')} Pick from this computer</button><input type="file" id="ro-input" multiple hidden></div>
        <span class="help">Test cases (CSV / Excel), a script, a spec or screenshots. Claude reads them for this run. Files with tokens or keys are refused.</span></div>
      ${gap && !top ? `<label class="check-row small"><input type="checkbox" id="ro-gap" ${d.settings.gapPass ? 'checked' : ''}> <span><b>Gap pass</b>: after the checklist and the open review, a second look for anything the rules missed (takes longer)</span></label>` : ''}
    </div></details>`;
}
function bindRunOptions(root) {
  root._att = [];
  const fo = $('#ro-focus', root);
  if (fo) {
    const help = () =>
      ($('#ro-focus-help', root).textContent = (FOCUS_CHOICES.find((c) => c[0] === fo.value) || [])[2] || '');
    fo.onchange = () => {
      help();
      try {
        localStorage.setItem('aikit-focus', fo.value);
      } catch {
        /* fine */
      }
    };
    help();
  }
  const draw = () => {
    $('#ro-files', root).innerHTML = root._att
      .map(
        (a, i) =>
          `<span class="chip outline">${icon('file', 'style="width:12px"')} ${esc(a.name)} <button type="button" class="icon-btn" data-rm="${i}" style="padding:0" title="Remove">${icon('x', 'style="width:12px"')}</button></span>`
      )
      .join('');
    $$('[data-rm]', root).forEach((b) => (b.onclick = () => (root._att.splice(Number(b.dataset.rm), 1), draw())));
  };
  if (!$('#ro-up', root)) return;
  $('#ro-up', root).onclick = () => $('#ro-input', root).click();
  $('#ro-input', root).onchange = async (e) => {
    for (const f of [...e.target.files].slice(0, 8)) {
      if (f.size > 8 * 1024 * 1024) {
        toast(`${f.name} is larger than 8 MB`);
        continue;
      }
      const data = await new Promise((res) => {
        const fr = new FileReader();
        fr.onload = () => res(String(fr.result).split(',')[1] || '');
        fr.readAsDataURL(f);
      });
      try {
        const u = await api('uploads', { body: { name: f.name, data } });
        root._att.push({ upload: u.id, name: u.name });
        draw();
      } catch (err) {
        toast(err.message);
      }
    }
    e.target.value = '';
  };
  $('#ro-pick', root).onclick = () =>
    openBrowser({
      files: true,
      title: 'Pick a file',
      onPick: (p) => {
        root._att.push({ path: p, name: p.split(/[\\/]/).pop() });
        draw();
      }
    });
}
function collectRunOptions(root) {
  return {
    model: $('#ro-model', root)?.value || '',
    instructions: $('#ro-instr', root)?.value || '',
    attachments: (root._att || []).map((a) => (a.upload ? { upload: a.upload, name: a.name } : { path: a.path })),
    gapPass: !!$('#ro-gap', root)?.checked,
    ...($('#ro-focus', root)
      ? {
          focus: $('#ro-focus', root).value,
          depth: $('#ro-depth', root).value,
          useLocal: $('#ro-local', root).checked,
          useMine: $('#ro-mine', root).checked || $('#ro-mine', root).disabled
        }
      : {})
  };
}

/**
 * Pick a file or folder: the computer's own dialog (Windows Explorer, macOS Finder) when the server can open one,
 * else the dashboard's own browser. Either way the path is checked on the server before it is used.
 */
function openBrowser(opts) {
  const { files = false, title = 'Pick a folder', start = '', onPick, md = false } = opts;
  if (!S.data?.nativePicker) return openPageBrowser(opts);
  const m = modal(
    title,
    `<div class="stack" style="align-items:center;text-align:center;padding:10px 0">
      <div class="spin-lg"></div>
      <b>The ${/win/i.test(navigator.platform) ? 'Windows' : 'system'} ${files ? 'file' : 'folder'} dialog is open</b>
      <div class="muted small">Pick ${files ? 'the file' : 'the folder'} there. Cannot see it? It may be behind this browser window (check the taskbar).</div>
      <button class="btn sm" id="nb-page">${icon('folder')} Browse inside the page instead</button>
    </div>`,
    { foot: false, narrow: true }
  );
  let done = false;
  $('#nb-page', m.el).onclick = () => ((done = true), m.close(), openPageBrowser(opts));
  let last = '';
  try {
    last = localStorage.getItem('aikit-last-pick') || '';
  } catch {
    /* none */
  }
  api('pick-native', {
    body: { kind: files ? 'file' : 'folder', title, start: start || last, md: md || /\.md/i.test(title) }
  })
    .then((r) => {
      if (done) return;
      m.close();
      if (r.path) {
        try {
          localStorage.setItem('aikit-last-pick', files ? r.path.replace(/[\\/][^\\/]*$/, '') : r.path);
        } catch {
          /* fine */
        }
        onPick(r.path);
      }
    })
    .catch((e) => {
      if (done) return;
      m.close();
      if (/no file dialog|could not open|not found|404/i.test(e.message)) {
        S.data.nativePicker = false;
        return openPageBrowser(opts);
      }
      toast(e.message);
    });
}

// The dashboard's own file and folder browser (names only; the page never reads file contents this way).
let browseSort = (() => {
  try {
    return localStorage.getItem('aikit-browse-sort') || 'newest';
  } catch {
    return 'newest';
  }
})();
function openPageBrowser({ files = false, title = 'Pick a folder', start = '', onPick }) {
  let current = start;
  const m = modal(title, '<div id="br"></div>', { foot: false });
  const fail = (msg) =>
    ($('#br', m.el).innerHTML =
      `<div class="notice bad no-x">${icon('warn')}<div><b>Cannot open the folder browser.</b> ${esc(msg)}${
        /not found|404/i.test(msg)
          ? '<br>The dashboard server is older than this page: restart the dashboard (close its window or Ctrl+C, then <code>npm run dashboard</code>).'
          : ''
      }<br>You can also type or paste the path into the field instead.</div></div>`);
  const go = async (p, retry = true) => {
    let d;
    $('#br', m.el).innerHTML = $('#br', m.el).innerHTML || '<div class="skeleton"></div>';
    try {
      d = await api(`browse?path=${encodeURIComponent(p || '')}${files ? '&files=1' : ''}`);
    } catch (e) {
      return fail(e.message);
    }
    if (d.error) {
      // The typed folder does not exist (yet): show its parent, else the drives / home.
      if (retry && p) {
        const up = String(p)
          .replace(/[\\/]+$/, '')
          .replace(/[\\/][^\\/]*$/, '');
        return go(up && up !== p ? up : '', !!(up && up !== p));
      }
      return fail(d.error);
    }
    current = d.path;
    const sorted = [...d.entries].sort((a, b) =>
      browseSort === 'newest'
        ? Number(b.dir) - Number(a.dir) || (b.mtime || 0) - (a.mtime || 0)
        : Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)
    );
    const when = (t) =>
      t
        ? new Date(t).toLocaleDateString([], {
            day: 'numeric',
            month: 'short',
            year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric'
          })
        : '';
    $('#br', m.el).innerHTML = `
      <div class="row mb"><button class="btn sm" id="br-up" ${d.parent === null ? 'disabled' : ''}>${icon('back')} Up</button><input type="text" id="br-path" value="${esc(d.path)}" style="flex:1" placeholder="Type a path and press Enter">
      ${!files && d.path ? '<button class="btn primary sm" id="br-use">Use this folder</button>' : ''}</div>
      ${d.markers?.git ? '<div class="notice brand mb">This folder is a git repo.</div>' : d.markers?.reports ? '<div class="notice brand mb">This looks like a review-reports folder.</div>' : ''}
      <div class="row small mb" style="gap:6px"><span class="muted">Sort</span><div class="seg"><button class="${browseSort === 'newest' ? 'on' : ''}" data-bsort="newest">Newest first</button><button class="${browseSort === 'name' ? 'on' : ''}" data-bsort="name">Name</button></div></div>
      <div class="browser">${
        sorted
          .map(
            (e) =>
              `<button class="br-item ${e.secret ? 'secret' : ''}" data-p="${esc(e.path)}" data-dir="${e.dir ? 1 : 0}" ${e.secret ? 'disabled title="Holds tokens or keys: cannot be attached"' : ''}>${icon(e.dir ? 'folder' : 'file', 'style="width:16px"')}<span class="ellipsis">${esc(e.name)}</span><span class="faint small" style="margin-left:auto;white-space:nowrap">${!e.dir ? `${fmtK(e.size)}B · ` : ''}${when(e.mtime)}</span></button>`
          )
          .join('') || '<div class="muted small" style="padding:10px">Empty folder.</div>'
      }</div>`;
    $('#br-up', m.el).onclick = () => go(d.parent || '');
    $$('[data-bsort]', m.el).forEach(
      (b) =>
        (b.onclick = () => {
          browseSort = b.dataset.bsort;
          try {
            localStorage.setItem('aikit-browse-sort', browseSort);
          } catch {
            /* fine */
          }
          go(current);
        })
    );
    $('#br-path', m.el).onkeydown = (e) => e.key === 'Enter' && go(e.target.value);
    if ($('#br-use', m.el)) $('#br-use', m.el).onclick = () => (m.close(), onPick(current));
    $$('.br-item', m.el).forEach(
      (b) =>
        (b.onclick = () => {
          if (b.dataset.dir === '1') go(b.dataset.p);
          else if (files) {
            m.close();
            onPick(b.dataset.p);
          }
        })
    );
  };
  go(start);
}

// ---------------------------------------------------------------------------------------------------------------
// Connections: REST tokens, GitHub CLI, MCP servers
// ---------------------------------------------------------------------------------------------------------------

const TRANSPORT_TEXT = {
  rest: ['REST only', 'The kit’s scripts call the API and pass Claude a short summary. Fewest tokens.'],
  both: ['REST, then MCP', 'REST first; Claude may also use the MCP server when it is connected.'],
  mcp: [
    'MCP only',
    'Claude calls the MCP server’s tools. Replies are large, and its tool list is loaded into every chat.'
  ]
};
const WHERE = (s) =>
  s.tool === 'cursor'
    ? 'Cursor'
    : s.scope === 'user'
      ? 'Claude Code · all projects'
      : s.scope === 'local'
        ? `Claude Code · ${s.project.split(/[\\/]/).pop()}`
        : `Repo ${s.repo} (.mcp.json)`;

ROUTES.connections = async (view) => {
  setTitle('Connections', 'Tokens for the kit’s REST scripts, the GitHub CLI, and MCP servers');
  view.innerHTML = '<div class="card card-pad"><div class="skeleton"></div><div class="skeleton mt"></div></div>';
  let data = await api('integrations');
  const draw = () => {
    const sv = data.services;
    const { mcp } = data;
    const card = (k) => {
      const st = sv[k];
      const def = data.defs[k];
      return `<div class="card">
        <div class="card-head"><h2>${esc(def.label)}</h2>${st.connected ? '<span class="chip ok">Connected</span>' : '<span class="chip">Not connected</span>'}
          <div class="right">${k === 'github' ? '<button class="btn sm" id="gh-access">Accounts & repos</button>' : ''}${st.connected ? `<button class="btn sm" data-test="${k}">Test</button><button class="btn sm" data-connect="${k}">Change</button><button class="btn sm danger" data-disconnect="${k}">Disconnect</button>` : `<button class="btn sm primary" data-connect="${k}">${icon('plug')} Connect</button>`}</div></div>
        <div class="card-pad"><div class="kv">
          <div>Used for</div><div>${esc(def.used)}</div>
          ${st.host ? `<div>Address</div><div class="mono small">${esc(st.host)}</div>` : ''}
          ${st.email ? `<div>Email</div><div>${esc(st.email)}</div>` : ''}
          ${st.token ? `<div>Token</div><div><span class="mono">${esc(st.token)}</span>${st.sharedToken ? ' <span class="muted small">(the Jira token)</span>' : ''}</div>` : ''}
          <div>Kit commands use</div><div><div class="seg" data-transport="${k}">${['rest', 'both', 'mcp']
            .map(
              (t) =>
                `<button class="${st.transport === t ? 'on' : ''}" data-t="${t}">${TRANSPORT_TEXT[t][0]}${t === 'rest' ? ' ★' : ''}</button>`
            )
            .join(
              ''
            )}</div><div class="muted small" style="margin-top:4px">${esc(TRANSPORT_TEXT[st.transport][1])}</div></div>
        </div><div class="muted small" id="res-${k}"></div></div>
      </div>`;
    };
    const { gh } = data;
    const ghMcpOn = mcp.filter((m) => m.github && m.on);
    view.innerHTML = `
      <div class="notice brand mb">${icon('lock')}<div>Tokens are saved only on this computer, in <code>${esc(data.envFile)}</code> (the same file <code>/setup integrations</code> uses). The page never shows a saved token again, only its last 4 characters. A token is tested before it is saved.</div></div>
      ${
        data.githubAuth
          ? `<div class="notice ${data.githubAuth.problems.length ? 'warn' : 'brand'} mb">${icon(data.githubAuth.problems.length ? 'warn' : 'check')}<div><b>Kit commands use ${esc(data.githubAuth.ok ? data.githubAuth.label : 'no GitHub token')}${data.githubAuth.login ? ` (${esc(data.githubAuth.login)})` : ''}.</b>${
              data.githubAuth.problems.length
                ? `<ul style="margin:6px 0 0;padding-left:18px">${data.githubAuth.problems.map((p) => `<li><b>${esc(p.label)}</b> is expired or wrong (GitHub answered ${esc(p.status)}), so it is skipped. ${esc(p.hint)}</li>`).join('')}</ul>`
                : ' Every run gets this token; a broken one elsewhere is skipped automatically.'
            } <a href="#" id="auth-recheck">Check again</a></div></div>`
          : ''
      }
      ${ghMcpOn.length && sv.github.connected ? `<div class="notice warn mb">${icon('info')}<div>A GitHub MCP server is on (${ghMcpOn.map((m) => esc(m.name)).join(', ')}). The kit already reads GitHub over REST, so you can turn the MCP server off below to save tokens in every chat.</div></div>` : ''}
      <h2 class="mb">Tools the kit uses</h2>
      <div class="stack">${['github', 'jira', 'confluence'].map(card).join('')}</div>
      <div class="card mt"><div class="card-head"><h2>GitHub CLI (gh)</h2>${
        !gh.installed
          ? '<span class="chip warn">Not installed</span>'
          : gh.loggedIn
            ? `<span class="chip ok">Logged in as ${esc(gh.account)}</span>`
            : '<span class="chip warn">Not logged in</span>'
      }<div class="right row" style="gap:6px">${gh.installed ? '<button class="btn sm" id="gh-switch">Switch / add account</button>' : ''}${gh.installed && sv.github.connected ? '<button class="btn sm" id="gh-login">Log gh in with the saved token</button>' : ''}</div></div>
        <div class="card-pad muted">${
          gh.installed
            ? `The review scripts use <code>gh</code> for the PR diff and for posting comments. You can also log it in yourself with <code>gh auth login</code> in a terminal.${data.githubAuth?.problems.some((p) => p.source === 'GH_TOKEN' || p.source === 'GITHUB_TOKEN') ? ' <b>Note:</b> in a normal terminal an expired GH_TOKEN / GITHUB_TOKEN still wins over this login until you remove it; runs started from this page are not affected.' : ''}`
            : 'Install GitHub CLI from <a href="https://cli.github.com" target="_blank" rel="noopener">cli.github.com</a>; the review scripts use it for the PR diff and for posting comments.'
        }</div></div>
      <div class="card mt"><div class="card-head"><h2>MCP servers</h2><span class="muted small">Each server that is on adds its tool list to every chat in that tool</span><div class="right"><button class="btn sm primary" id="mcp-gh-add">${icon('plus')} Add GitHub MCP</button></div></div>
        ${
          mcp.length
            ? `<table><thead><tr><th>Server</th><th>Where</th><th>Connects to</th><th></th><th class="num">On / off</th></tr></thead><tbody>${mcp
                .map(
                  (
                    m
                  ) => `<tr><td><b>${esc(m.name)}</b>${m.github ? ' <span class="chip brand">GitHub</span>' : ''}</td><td class="small">${esc(WHERE(m))}</td><td class="mono small">${esc(m.kind)} · ${esc(m.target || '–')}</td>
                  <td>${m.hasSecret ? '<span class="chip outline" title="Its settings hold a token">token inside</span>' : ''}</td>
                  <td class="num">${m.readOnly ? '<span class="muted small" title="Shared in git; change it in the repo">in repo</span>' : `<button class="switch ${m.on ? 'on' : ''}" data-mcp="${esc(m.id)}" title="${m.on ? 'Turn off' : 'Turn on'}" aria-pressed="${m.on}"><i></i></button>`}</td></tr>`
                )
                .join('')}</tbody></table>`
            : emptyState(
                'plug',
                'No MCP servers found',
                'Nothing in Claude Code (<code>~/.claude.json</code>) or Cursor (<code>~/.cursor/mcp.json</code>).'
              )
        }
        <div class="card-pad muted small">Turning a server off keeps its settings in <code>~/.ai-kit/mcp-parked.json</code>, so turning it on brings it back as it was. Connectors added on claude.ai are managed in claude.ai settings, not here.</div></div>`;

    $$('[data-connect]', view).forEach((b) => (b.onclick = () => openConnect(b.dataset.connect)));
    if ($('#gh-switch'))
      $('#gh-switch').onclick = () =>
        openGithubAccess({ onDone: async () => ((data = await api('integrations?fresh=1')), draw()) });
    if ($('#gh-access'))
      $('#gh-access').onclick = () =>
        openGithubAccess({ onDone: async () => ((data = await api('integrations?fresh=1')), draw()) });
    if ($('#auth-recheck'))
      $('#auth-recheck').onclick = async (e) => {
        e.preventDefault();
        data = await api('integrations?fresh=1');
        draw();
        toast('GitHub tokens checked');
      };
    $$('[data-test]', view).forEach(
      (b) =>
        (b.onclick = async () => {
          const out = $(`#res-${b.dataset.test}`);
          out.style.padding = '0 20px 14px';
          out.textContent = 'Testing…';
          try {
            const r = await api('integrations/test', { body: { service: b.dataset.test } });
            out.innerHTML = `<span style="color:var(--ok)">${esc(r.message)}</span>${r.warning ? ` <span style="color:var(--warn)">${esc(r.warning)}</span>` : ''}`;
          } catch (e) {
            out.innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`;
          }
        })
    );
    $$('[data-disconnect]', view).forEach(
      (b) =>
        (b.onclick = () =>
          modal(
            `Disconnect ${data.defs[b.dataset.disconnect].label}?`,
            `<p class="muted" style="margin:0">The saved address and token are removed from this computer. Kit commands that need ${esc(data.defs[b.dataset.disconnect].label)} stop working until you connect again. The token itself still works on the website until you delete it there.</p>`,
            {
              okLabel: 'Disconnect',
              narrow: true,
              onOk: async () => {
                const r = await api('integrations/disconnect', {
                  body: { service: b.dataset.disconnect, confirmed: true }
                });
                data.services = r.services;
                await load(true);
                draw();
                toast('Disconnected');
              }
            }
          ))
    );
    $$('[data-transport]', view).forEach((seg) =>
      $$('button', seg).forEach(
        (b) =>
          (b.onclick = async () => {
            try {
              const r = await api('integrations/transport', {
                body: { service: seg.dataset.transport, transport: b.dataset.t }
              });
              data.services = r.services;
              await load(true);
              draw();
              toast(`${data.defs[seg.dataset.transport].label}: ${TRANSPORT_TEXT[b.dataset.t][0]}`);
            } catch (e) {
              toast(e.message);
            }
          })
      )
    );
    if ($('#gh-login'))
      $('#gh-login').onclick = () =>
        modal(
          'Log the GitHub CLI in?',
          '<p class="muted" style="margin:0">Runs <code>gh auth login --with-token</code> with the saved GitHub token (passed privately, not on the command line). It replaces the account <code>gh</code> uses now.</p>',
          {
            okLabel: 'Log in',
            narrow: true,
            onOk: async () => {
              const r = await api('integrations/gh-login', { body: { confirmed: true } });
              data.gh = r.status;
              draw();
              toast('gh is logged in');
            }
          }
        );
    if ($('#mcp-gh-add'))
      $('#mcp-gh-add').onclick = () => openGithubMcp(async () => ((data = await api('integrations?fresh=1')), draw()));
    $$('[data-mcp]', view).forEach(
      (b) =>
        (b.onclick = () => {
          const m = mcp.find((x) => x.id === b.dataset.mcp);
          const off = m.on;
          modal(
            `${off ? 'Turn off' : 'Turn on'} ${m.name}?`,
            `<p class="muted" style="margin:0">${
              off
                ? `${esc(WHERE(m))} will stop loading this server. Its settings are kept here so you can turn it back on.`
                : `Puts ${esc(m.name)} back in ${esc(WHERE(m))} with the settings it had.`
            }</p>${m.tool === 'claude' ? '<p class="muted small">This uses Claude Code’s own <code>claude mcp</code> command.</p>' : ''}`,
            {
              okLabel: off ? 'Turn off' : 'Turn on',
              narrow: true,
              onOk: async () => {
                const r = await api(off ? 'mcp/off' : 'mcp/on', { body: { id: m.id, confirmed: true } });
                data.mcp = r.mcp;
                draw();
                toast(`${m.name} is ${off ? 'off' : 'on'}. ${r.restart || ''}`);
              }
            }
          );
        })
    );
  };

  function openConnect(k) {
    const def = data.defs[k];
    const st = data.services[k];
    const field = (id, label, value, extra = '', help = '') =>
      `<label class="field">${label}<input type="${id === 'token' ? 'password' : 'text'}" id="c-${id}" value="${esc(value || '')}" autocomplete="off" spellcheck="false" ${extra}>${help ? `<span class="help">${help}</span>` : ''}</label>`;
    const fields =
      k === 'github'
        ? field(
            'host',
            'GitHub address <span class="faint small">optional</span>',
            st.host === 'https://api.github.com' ? '' : st.host,
            'placeholder="leave empty for github.com"',
            'Only for GitHub Enterprise (for example https://github.yourcompany.com).'
          ) +
          field(
            'token',
            `Token ${st.token ? '' : '<span class="req">required</span>'}`,
            '',
            `placeholder="${st.token ? `saved ${esc(st.token)} · leave empty to keep` : 'github_pat_… or ghp_…'}"`
          )
        : k === 'jira'
          ? field(
              'host',
              'Jira address <span class="req">required</span>',
              st.host,
              'placeholder="https://yourcompany.atlassian.net"'
            ) +
            field(
              'email',
              'Email <span class="faint small">Jira Cloud only</span>',
              st.email,
              'placeholder="you@company.com"'
            ) +
            field(
              'token',
              'Token',
              '',
              `placeholder="${st.token ? `saved ${esc(st.token)} · leave empty to keep` : 'API token'}"`
            )
          : field(
              'host',
              'Confluence address',
              st.host,
              'placeholder="https://yourcompany.atlassian.net"',
              'On Atlassian Cloud this is the same address as Jira.'
            ) +
            field(
              'token',
              'Token (optional on Cloud)',
              '',
              `placeholder="${st.token ? `saved ${esc(st.token)} · leave empty to keep` : 'empty = use the Jira token'}"`
            );
    const steps =
      k === 'github'
        ? `<ol class="steps">
            <li><a href="${esc(def.tokenUrl)}" target="_blank" rel="noopener">Create a fine-grained token on GitHub</a> (opens github.com).</li>
            <li><b>Resource owner</b>: your organisation (the one that owns the repos). <b>Repository access</b>: only the repos you review.</li>
            <li><b>Permissions</b> → Repository: <b>Contents</b> read-only, <b>Pull requests</b> read-only (read and write only if you post review comments), <b>Metadata</b> read-only (added by itself).</li>
            <li>Generate, copy the token (it starts with <code>github_pat_</code>), paste it below, press <b>Test only</b>, then <b>Test and save</b>.</li>
          </ol>
          <div class="notice no-x">${icon('info')}<div>Already logged in with <code>gh auth login</code>? You do not need a token: the kit uses your gh login automatically (see the top of Connections).</div></div>`
        : `<div class="notice no-x">${icon('lock')}<div>${esc(def.tokenHelp)} <a href="${esc(def.tokenUrl)}" target="_blank" rel="noopener">Create a token</a></div></div>`;
    const m = modal(
      `Connect ${def.label}`,
      `<div class="stack">
        ${steps}
        ${fields}
        <div id="c-result" class="small"></div>
      </div>`,
      {
        okLabel: 'Test and save',
        onOk: async () => {
          const body = { service: k, host: $('#c-host')?.value, token: $('#c-token')?.value };
          if ($('#c-email')) body.email = $('#c-email').value;
          $('#c-result').textContent = 'Testing…';
          let r;
          try {
            r = await api('integrations/save', { body });
          } catch (e) {
            $('#c-result').innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`;
            throw new Error('Not saved.');
          }
          data.services = r.services;
          await load(true);
          draw();
          toast(`${def.label}: ${r.message}${r.warning ? ` ${r.warning}` : ''}`);
        }
      }
    );
    const foot = $('.modal-foot', m.el);
    const testBtn = document.createElement('button');
    testBtn.className = 'btn';
    testBtn.textContent = 'Test only';
    testBtn.onclick = async () => {
      const body = { service: k, host: $('#c-host')?.value, token: $('#c-token')?.value };
      if ($('#c-email')) body.email = $('#c-email').value;
      $('#c-result').textContent = 'Testing…';
      $('#m-err', m.el).textContent = '';
      try {
        const r = await api('integrations/test', { body });
        $('#c-result').innerHTML =
          `<span style="color:var(--ok)">${esc(r.message)}</span>${r.tokenKind ? ` <span class="muted">(${esc(r.tokenKind)} token${r.scopes ? `: ${esc(r.scopes)}` : ''})</span>` : ''}${r.warning ? `<div style="color:var(--warn)">${esc(r.warning)}</div>` : ''}`;
      } catch (e) {
        $('#c-result').innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`;
      }
    };
    foot.insertBefore(testBtn, $('#m-ok', m.el));
  }
  draw();
};

// ---------------------------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------------------------

let settingsTab = 's-general';
ROUTES.settings = async (view) => {
  const d = S.data;
  const st = d.settings;
  setTitle('Settings', `Saved for your user only, in <code>${esc(st.settingsFile)}</code>`);
  const projects = await api('projects').catch(() => null);
  const pathField = (id, label, value, help, kind) =>
    `<label class="field">${label}<div class="row" style="flex-wrap:nowrap"><input type="text" id="${id}" value="${esc(value || '')}" style="flex:1"><button type="button" class="btn sm" data-browse="${id}" data-kind="${kind}">${icon('folder')} Browse</button></div><span class="help">${help}</span></label>`;
  view.innerHTML = `
    <div class="settings">
      <nav class="settings-tabs">${[
        ['general', 'General'],
        ['appearance', 'Appearance'],
        ['folders', 'Folders & defaults'],
        ['project', 'Project'],
        ['ai', 'AI models'],
        ['saver', 'Token saver'],
        ['instr', 'Your instructions'],
        ['safety', 'Safety'],
        ['conn', 'Connections'],
        ['advanced', 'Advanced']
      ]
        .map(([k, l]) => `<a href="#" data-jump="s-${k}" class="${settingsTab === `s-${k}` ? 'on' : ''}">${l}</a>`)
        .join('')}</nav>
      <div class="stack" style="flex:1;min-width:0">
        <div class="card card-pad" id="s-general"><h2>General</h2><div class="stack mt">
          <label class="check-row"><input type="checkbox" id="s-auto" ${st.autoRefresh !== false ? 'checked' : ''}><span><b>Auto refresh</b><div class="muted small">Reload pull requests, reviews and the rest while the page is open. New results in the reports folder still show at once.</div></span></label>
          <label class="field" style="max-width:320px">Refresh every<select id="s-every">${[1, 2, 5, 10, 15, 30, 60].map((n) => `<option value="${n}" ${(st.refreshMinutes || 5) === n ? 'selected' : ''}>${n} minute${n === 1 ? '' : 's'}</option>`).join('')}</select><span class="help">GitHub allows 5,000 requests an hour; 5 minutes is plenty.</span></label>
          <div class="kept-box"><b>Kept on this computer</b><div class="muted small">Pages remember their filters and picks (Home repo, Feedback points repo / PR / priority, Docs type, tabs) so they look the same when you come back. Answers you save stay under Activity → Saved.</div>
            <div class="row mt" style="gap:8px"><button type="button" class="btn sm" id="s-reset-kept">${icon('refresh')} Reset filters and picks</button><a class="btn sm" href="#/activity" id="s-saved">${icon('save')} Saved answers</a></div></div>
        </div></div>

        <div class="card card-pad" id="s-appearance"><h2>Appearance</h2><p class="muted small" style="margin-top:4px">Saved for this browser. The button at the top right switches light / dark.</p>
          <div class="theme-grid"><button class="theme-card ${themeIsAuto() ? 'on' : ''}" data-theme-pick="auto"><span class="theme-swatch theme-auto"><i></i><b></b><u></u></span><span><b>Surprise me</b><div class="muted small">A different look each time you open the dashboard</div></span></button>${THEMES.map(
            ([id, label, help, c]) =>
              `<button class="theme-card ${!themeIsAuto() && document.documentElement.dataset.theme === id ? 'on' : ''}" data-theme-pick="${id}"><span class="theme-swatch" style="background:${c[0]}"><i style="background:${c[1]}"></i><b style="background:${c[2]}"></b><u style="background:${c[3]}"></u></span><span><b>${esc(label)}</b><div class="muted small">${esc(help)}</div></span></button>`
          ).join('')}</div>
          ${accentCard()}
        </div>

        <div class="card card-pad" id="s-folders"><h2>Folders & defaults</h2><div class="stack mt">
          ${pathField('s-root', 'Repos folder', st.root, 'The folder that holds your repos. Every git repo directly inside it is listed.', 'dir')}
          ${pathField('s-reports', 'Review reports folder', st.reportsDir, 'Where reviews write their PDFs and findings. Reviews started here use this folder too. Empty = the kit’s own setting.', 'dir')}
          <label class="field">Default repo<select id="s-repo"><option value="">First UI / API repo</option>${d.repos.map((r) => `<option ${st.defaultRepo === r.name ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select><span class="help">Picked first in every form.</span></label>
        </div></div>

        <div class="card card-pad" id="s-project"><div class="row"><h2 style="flex:1">Project</h2><button class="btn sm" id="p-new">${icon('plus')} Add a project</button></div>
          <p class="muted small">The active project decides the rule files, which repos count as its own, and the production hosts the guardrails protect. Switch here to use the kit for another project.</p>
          ${
            projects
              ? `<table><thead><tr><th>Project</th><th>Repos</th><th>Rules</th><th></th></tr></thead><tbody>${projects.profiles
                  .map(
                    (
                      p
                    ) => `<tr><td><b>${esc(p.name)}</b>${p.builtIn ? ' <span class="chip outline">built-in</span>' : ''}${projects.activeSlug === p.slug ? ' <span class="chip ok">active</span>' : ''}</td>
                  <td class="small mono">${esc([...(p.repoMatch?.prefixes || []).map((x) => `${x}*`), ...(p.repoMatch?.names || [])].join(', ') || '–')}</td><td class="small mono">${esc(p.rules?.core || '')}</td>
                  <td class="num">${p.builtIn ? '' : `<button class="btn sm" data-pedit="${esc(p.slug)}">Edit</button>`} ${projects.activeSlug === p.slug ? '' : `<button class="btn sm primary" data-puse="${esc(p.slug)}">Use</button>`}</td></tr>`
                  )
                  .join('')}</tbody></table>`
              : '<p class="muted">Could not read the projects.</p>'
          }</div>

        <div class="card card-pad" id="s-ai"><div class="row"><h2 style="flex:1">AI models</h2><button class="btn sm" id="m-rec">Use recommended</button></div>
          <p class="muted small">Which Claude model each kind of task uses. You can still change it for one run in its Options. Recommended: Opus for reviews (deepest), Sonnet for tests, agents and chat.</p>
          <div class="grid g2">${d.models.tasks
            .map(
              (t) =>
                `<label class="field">${esc({ review: 'Reviews (/pr-code-review, /re-review …)', tests: 'Tests (/qa, triage, generate)', agents: 'Agents', ask: 'Chat and Ask Claude' }[t])}<select data-model="${t}">${d.models.choices
                  .map(
                    (c) =>
                      `<option value="${esc(c.id)}" ${st.models[t] === c.id ? 'selected' : ''}>${esc(c.label)}</option>`
                  )
                  .join(
                    ''
                  )}${st.models[t] && !d.models.choices.some((c) => c.id === st.models[t]) ? `<option selected>${esc(st.models[t])}</option>` : ''}</select></label>`
            )
            .join('')}</div>
          <p class="muted small">The engine is Claude Code. Cursor and Copilot keep using the kit inside their own editors (installed by <code>node install.mjs</code>); they have no headless mode with the session control this page needs.</p></div>

        <div class="card card-pad" id="s-saver"><h2>Token saver</h2><div class="stack mt">
          <label class="row" style="gap:8px"><input type="checkbox" id="s-scripts" ${st.scriptsFirst ? 'checked' : ''}> <span><b>Run script-only commands without AI</b> (recommended). ${esc(d.scriptCommands.map((c) => `/${c}`).join(', '))} run their script directly: seconds, no tokens. Turn off only to have Claude explain their output.</span></label>
          <label class="field" style="max-width:420px">Stop a run after this many Claude turns<input type="number" id="s-turns" min="0" max="500" value="${st.maxTurns || 0}"><span class="help">0 = no limit. A guard against a run that goes in circles. Reviews usually need 30–80 turns, so keep it above 100 if you set one.</span></label>
          <label class="row" style="gap:8px"><input type="checkbox" id="s-gap" ${st.gapPass ? 'checked' : ''}> <span><b>Gap pass on every review</b>: after the checklist and the open review, one more look for what the rules missed. Better coverage, more tokens. Off = choose it per review in Options.</span></label>
          <p class="muted small" style="margin:0">Reviews always use the kit scripts for the diff, scan and PDF, and Claude only for judgement. Set GitHub to <b>REST only</b> in <a href="#/connections">Connections</a> to keep MCP tool lists out of every chat.</p>
        </div></div>

        <div class="card card-pad" id="s-instr"><h2>Your instructions</h2><p class="muted small">Standing notes added to every run of that kind, on top of the kit rules. Keep them short; anything that should become a rule for everyone belongs in <a href="#/ideas">Rule ideas</a>.</p><div class="stack">
          <label class="field">All AI tasks<textarea id="i-all" rows="2" placeholder="For example: answer in short bullet points.">${esc(st.instructions.all)}</textarea></label>
          <label class="field">Reviews<textarea id="i-review" rows="3" placeholder="For example: always check that new specs have a test-case ID and clean up their data.">${esc(st.instructions.review)}</textarea></label>
          <label class="field">Testing<textarea id="i-tests" rows="3" placeholder="For example: new UI tests go under tests/<module>; use the page objects in pages/.">${esc(st.instructions.tests)}</textarea></label>
        </div></div>

        <div class="card card-pad" id="s-safety"><h2>Safety</h2><div class="stack mt">
          <div class="notice ok no-x">${icon('lock')}<div><b>Always on:</b> nothing started here commits, pushes, merges, rebases, opens a PR or posts to GitHub (comments, reviews, approvals). <code>/ship</code> runs only in your own terminal. The kit guardrails (M8) block it even if Claude tries.</div></div>
          <label class="check-row"><input type="checkbox" id="s-edits" ${st.allowEdits ? 'checked' : ''}><span><b>Allow file edits when I ask for them</b><div class="muted small">Off (default): every AI run is read-only. It reads, searches and runs the kit scripts; only reports go to the reports folder. On: forms show <i>Let Claude edit files</i>, off by default and asked again each time (needed for agents in <i>mode apply</i>, test fixes and /address-review fixes).</div></span></label>
          <label class="check-row"><input type="checkbox" id="s-welcome" ${st.welcome !== false ? 'checked' : ''}><span><b>Show the welcome and project picker when the dashboard opens</b><div class="muted small">Once per browser session.</div></span></label>
          <p class="muted small" style="margin:0">Exceptions: <code>/update-rules</code> may change the kit's own rule files after your yes. The guardrails list is on <a href="#/health">Health → Guardrails</a>.</p>
        </div></div>

        <div class="card card-pad" id="s-conn"><h2>Connections</h2><p class="muted">Tokens (GitHub, Jira, Confluence), REST or MCP per tool, the GitHub CLI and MCP servers are on their own page.</p><a class="btn" href="#/connections">${icon('plug')} Open Connections</a></div>

        <div class="card card-pad" id="s-advanced"><h2>Advanced</h2><div class="stack mt">
          ${pathField('s-claude', 'Claude Code path', st.claudePath, 'Only needed when Claude Code is not on your PATH (found automatically otherwise).', 'file')}
          <label class="field">Tools AI tasks may use<textarea id="s-tools" rows="3">${esc(st.allowedTools)}</textarea><span class="help">The default: read, search, the kit’s node scripts and read-only git / gh. No file edits, commit or push unless you allow edits for a run. The kit’s guardrails still apply. <a href="#" id="s-reset">Reset to default</a></span></label>
        </div></div>

        <div class="save-bar"><span class="muted small" id="s-msg"></span><span class="spacer"></span><button class="btn primary" id="s-save">Save settings</button></div>
      </div>
    </div>`;
  const showTab = (id) => {
    settingsTab = id;
    $$('.settings > .stack > .card', view).forEach((c) => (c.hidden = c.id !== id));
    $$('[data-jump]', view).forEach((a) => a.classList.toggle('on', a.dataset.jump === id));
  };
  $$('[data-jump]', view).forEach((a) => (a.onclick = (e) => (e.preventDefault(), showTab(a.dataset.jump))));
  $('#s-saved', view).onclick = () => (activityTab = 'saved');
  $('#s-reset-kept', view).onclick = () => {
    try {
      localStorage.removeItem('aikit-kept');
      localStorage.removeItem('aikit.homeRepo');
    } catch {
      /* fine */
    }
    pointFilter = { prio: 'all', src: 'all', kind: 'feedback', q: '', repo: '', pr: '' };
    docFilter = { kind: 'all', repo: '', q: '' };
    homeRepo = null;
    activityTab = 'now';
    progStatus = 'all';
    toast('Filters and picks reset');
  };
  showTab(settingsTab);
  bindAccent(view);
  $$('[data-theme-pick]', view).forEach(
    (b) =>
      (b.onclick = () => {
        setTheme(b.dataset.themePick);
        $$('[data-theme-pick]', view).forEach((x) => x.classList.toggle('on', x === b));
      })
  );
  $('#s-edits').onchange = (e) =>
    e.target.checked &&
    !confirm('Allow Claude to edit files when you tick it for a run? It still never commits or pushes.') &&
    (e.target.checked = false);
  $$('[data-browse]', view).forEach(
    (b) =>
      (b.onclick = () =>
        openBrowser({
          files: b.dataset.kind === 'file',
          title: b.dataset.kind === 'file' ? 'Pick the file' : 'Pick a folder',
          start: $(`#${b.dataset.browse}`).value,
          onPick: (p) => ($(`#${b.dataset.browse}`).value = p)
        }))
  );
  $('#s-reset').onclick = (e) => (e.preventDefault(), ($('#s-tools').value = st.defaultTools));
  $('#m-rec').onclick = () =>
    $$('[data-model]', view).forEach((sel) => (sel.value = d.models.recommended[sel.dataset.model] || ''));
  $('#p-new').onclick = () => openProjectForm(null);
  $$('[data-pedit]', view).forEach(
    (b) => (b.onclick = () => openProjectForm(projects.profiles.find((p) => p.slug === b.dataset.pedit)))
  );
  $$('[data-puse]', view).forEach(
    (b) =>
      (b.onclick = () => {
        const p = projects.profiles.find((x) => x.slug === b.dataset.puse);
        modal(
          `Use ${p.name}?`,
          `<p class="muted" style="margin:0">The kit switches to ${esc(p.name)}'s rule files, repo names and production hosts for every command, here and in Claude Code.${p.folders?.root ? ' The dashboard also switches to its folders.' : ''}</p>`,
          {
            okLabel: 'Use it',
            narrow: true,
            onOk: async () => {
              await api('projects/activate', { body: { slug: p.slug, confirmed: true } });
              await load(true);
              toast(`Project: ${p.name}`);
              route();
            }
          }
        );
      })
  );
  $('#s-save').onclick = async () => {
    const models = {};
    $$('[data-model]', view).forEach((sel) => (models[sel.dataset.model] = sel.value));
    try {
      await api('settings', {
        body: {
          root: $('#s-root').value,
          reportsDir: $('#s-reports').value,
          defaultRepo: $('#s-repo').value,
          claudePath: $('#s-claude').value,
          allowedTools: $('#s-tools')
            .value.split(',')
            .map((t) => t.trim().replace(/\s+/g, ' '))
            .filter(Boolean)
            .join(','),
          models,
          scriptsFirst: $('#s-scripts').checked,
          gapPass: $('#s-gap').checked,
          maxTurns: Number($('#s-turns').value) || 0,
          instructions: { all: $('#i-all').value, review: $('#i-review').value, tests: $('#i-tests').value },
          setupDone: true,
          allowEdits: $('#s-edits').checked,
          welcome: $('#s-welcome').checked,
          autoRefresh: $('#s-auto').checked,
          refreshMinutes: Number($('#s-every').value)
        }
      });
      toast('Settings saved');
      await load(true);
      startAutoRefresh();
      route();
    } catch (e) {
      $('#s-msg').innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`;
    }
  };
};

function openProjectForm(p) {
  const v = p || {
    name: '',
    rules: { core: '', ui: '', api: '', generic: 'generic.md' },
    repoMatch: { prefixes: [], names: [], keywords: [] },
    productionHosts: [],
    nonProductionHosts: [],
    stageHint: '',
    reviewOverlay: null,
    folders: { root: '', reportsDir: '' }
  };
  const f = (id, label, value, help = '', ph = '') =>
    `<label class="field">${label}<input type="text" id="${id}" value="${esc(value || '')}" placeholder="${esc(ph)}">${help ? `<span class="help">${help}</span>` : ''}</label>`;
  const m = modal(
    p ? `Edit ${p.name}` : 'Add a project',
    `<div class="stack">
      <p class="muted small" style="margin:0">Put the project's rule files in the kit's <code>rules/</code> folder (copy <code>rules/core.md</code> as a start). Anything you leave empty keeps the kit default.</p>
      ${f('pf-name', 'Name', v.name, '', 'Acme')}
      <div class="grid g2">${f('pf-prefix', 'Repo name prefixes', (v.repoMatch?.prefixes || []).join(', '), 'Repos starting with these belong to the project.', 'acme-')}${f('pf-kw', 'Keywords', (v.repoMatch?.keywords || []).join(', '), 'Found in package.json or AGENTS.md.', 'acme')}</div>
      <div class="grid g2">${f('pf-core', 'Core rules file', v.rules?.core, '', 'acme-core.md')}${f('pf-ui', 'UI rules file', v.rules?.ui, '', 'acme-ui.md')}</div>
      <div class="grid g2">${f('pf-api', 'API rules file', v.rules?.api, '', 'acme-api.md')}${f('pf-overlay', 'Review overlay (optional)', v.reviewOverlay || '', 'A file in code-review/…/overlays/, without .md.', '')}</div>
      <div class="grid g2">${f('pf-prod', 'Production hosts', (v.productionHosts || []).join(', '), 'Added to the guardrails (never replacing the built-in ones).', 'acme.com')}${f('pf-stage', 'Stage / test hosts', (v.nonProductionHosts || []).join(', '), '', 'staging.acme.com')}</div>
      <div class="grid g2">${f('pf-root', 'Repos folder for this project', v.folders?.root, 'Optional: the dashboard switches to it.', '')}${f('pf-reports', 'Reports folder for this project', v.folders?.reportsDir, 'Optional.', '')}</div>
      <div class="row" style="gap:8px"><button class="btn sm" type="button" data-pf-browse="pf-root">${icon('folder')} Pick the repos folder</button><button class="btn sm" type="button" data-pf-browse="pf-reports">${icon('folder')} Pick the reports folder</button><span class="spacer"></span><label class="row small" style="gap:6px"><input type="checkbox" id="pf-use" ${p ? '' : 'checked'}> Use this project now</label></div>
    </div>`,
    {
      okLabel: 'Save project',
      onOk: async () => {
        const list = (id) => $(id).value;
        const saved = await api('projects/save', {
          body: {
            name: list('#pf-name'),
            repoMatch: { prefixes: list('#pf-prefix'), keywords: list('#pf-kw'), names: [] },
            rules: { core: list('#pf-core'), ui: list('#pf-ui'), api: list('#pf-api'), generic: 'generic.md' },
            reviewOverlay: list('#pf-overlay') || null,
            productionHosts: list('#pf-prod'),
            nonProductionHosts: list('#pf-stage'),
            stageHint: list('#pf-stage'),
            root: list('#pf-root'),
            reportsDir: list('#pf-reports')
          }
        });
        const { slug } = saved;
        if ($('#pf-use')?.checked && slug) {
          await api('projects/activate', { body: { slug, confirmed: true } });
          toast(`Project saved and in use: ${list('#pf-name')}`);
          await load(true);
        } else toast('Project saved. Pick it in the Project list to use it.');
        route();
      }
    }
  );
  $$('[data-pf-browse]', m.el).forEach(
    (b) =>
      (b.onclick = () =>
        openBrowser({
          title: 'Pick a folder',
          start: $(`#${b.dataset.pfBrowse}`).value,
          onPick: (p2) => ($(`#${b.dataset.pfBrowse}`).value = p2)
        }))
  );
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Welcome: two steps when the dashboard opens (once per browser session): hello, then pick the project
// ---------------------------------------------------------------------------------------------------------------

function welcomeWanted() {
  try {
    if (sessionStorage.getItem('aikit-welcome') === 'done') return false;
  } catch {
    /* show it */
  }
  return S.data?.settings?.welcome !== false;
}

function showWelcome(then) {
  $('#welcome')?.remove();
  const w = document.createElement('div');
  w.id = 'welcome';
  w.className = 'welcome';
  document.body.append(w);
  const finish = () => {
    try {
      sessionStorage.setItem('aikit-welcome', 'done');
    } catch {
      /* fine */
    }
    w.classList.add('out');
    setTimeout(() => w.remove(), 250);
    document.removeEventListener('keydown', onKey);
    then?.();
  };
  let step = 1;
  const onKey = (e) => {
    if (e.key === 'Enter' && step === 1) (e.preventDefault(), stepTwo());
    else if (e.key === 'Escape') finish();
  };
  document.addEventListener('keydown', onKey);
  const stepOne = () => {
    w.innerHTML = `<div class="wl-card wl-hello">
      <div class="wl-mascot">${SPIDY_SVG}</div>
      <h1>Hi, I am Spidy</h1>
      <div class="wl-tag">Welcome to the Spidyverse</div>
      <p class="muted">Spidy AI Kit, for code reviews and test automation: review PRs, triage tests, run agents and keep your rules in one place.</p>
      <button class="btn primary wl-go" id="wl-enter">Enter ${icon('chev', 'style="width:14px"')}</button>
      <div class="faint small">Press Enter</div>
      <div class="wl-steps"><i class="on"></i><i></i></div>
    </div>`;
    $('#wl-enter', w).onclick = stepTwo;
    $('#wl-enter', w).focus();
  };
  const stepTwo = async () => {
    step = 2;
    w.innerHTML = '<div class="wl-card wl-proj"><div class="skeleton"></div><div class="skeleton mt"></div></div>';
    const pr = await api('projects').catch(() => null);
    const repos = S.data.repos || [];
    const count = (p) =>
      repos.filter(
        (r) =>
          (p.repoMatch?.prefixes || []).some((x) => r.name.startsWith(x)) || (p.repoMatch?.names || []).includes(r.name)
      ).length;
    const profiles = pr?.profiles || [];
    let pick = pr?.activeSlug || profiles[0]?.slug;
    w.innerHTML = `<div class="wl-card wl-proj">
      <div class="wl-mascot sm">${SPIDY_SVG}</div>
      <h2>Which project are you working on?</h2>
      <p class="muted small" style="margin-top:0">The project decides the rule files, which repos are its own and the production hosts the guardrails protect. You can switch any time in Settings.</p>
      <div class="wl-list">${profiles
        .map(
          (p) => `<button class="wl-opt ${p.slug === pick ? 'on' : ''}" data-slug="${esc(p.slug)}">
            <span class="wl-radio"></span><span class="grow" style="text-align:left"><b>${esc(p.name)}</b>${p.builtIn ? ' <span class="chip outline">built-in</span>' : ''}${pr.activeSlug === p.slug ? ' <span class="chip ok">current</span>' : ''}
            <div class="muted small">${plural(count(p), 'repo')} in ${esc((S.data.settings.root || '').split(/[\\/]/).pop() || 'your folder')}${p.rules?.core ? ` · rules ${esc(p.rules.core)}` : ''}</div></span></button>`
        )
        .join('')}
        <button class="wl-opt add" id="wl-add">${icon('plus')}<span class="grow" style="text-align:left"><b>Add a project</b><div class="muted small">Another team or product: its repos, rule files and hosts</div></span></button>
      </div>
      <div class="row" style="margin-top:16px"><label class="small muted row" style="gap:6px"><input type="checkbox" id="wl-again" ${S.data.settings.welcome !== false ? 'checked' : ''}> Show this when the dashboard opens</label><span class="spacer"></span>
        <button class="btn" id="wl-back">Back</button><button class="btn primary" id="wl-ok">OK, take me home</button></div>
      <div class="wl-steps"><i></i><i class="on"></i></div>
    </div>`;
    $$('.wl-opt[data-slug]', w).forEach(
      (b) =>
        (b.onclick = () => (
          (pick = b.dataset.slug),
          $$('.wl-opt', w).forEach((x) => x.classList.toggle('on', x === b))
        ))
    );
    $('#wl-back', w).onclick = () => ((step = 1), stepOne());
    $('#wl-add', w).onclick = () => {
      finish();
      location.hash = '#/settings';
      settingsTab = 's-project';
      setTimeout(() => openProjectForm(null), 300);
    };
    $('#wl-ok', w).onclick = async () => {
      const btn = $('#wl-ok', w);
      btn.disabled = true;
      try {
        const again = $('#wl-again', w).checked;
        if (again !== (S.data.settings.welcome !== false)) await api('settings', { body: { welcome: again } });
        if (pick && pick !== pr?.activeSlug) {
          await api('projects/activate', { body: { slug: pick, confirmed: true } });
          toast(`Project: ${profiles.find((p) => p.slug === pick)?.name}`);
        }
        await load(true);
        if (location.hash && location.hash !== '#/home' && location.hash !== '#/') location.hash = '#/home';
        else await route();
        finish();
      } catch (e) {
        btn.disabled = false;
        toast(e.message);
      }
    };
  };
  stepOne();
}

ROUTES.guide = async (view) => {
  setTitle('Setup guide', 'Install the kit, start the dashboard and run your first review');
  const d = S.data;
  const code = (c) =>
    `<div class="code-line"><code>${esc(c)}</code><button class="icon-btn" data-copy="${esc(c)}" title="Copy">${icon('copy')}</button></div>`;
  const steps = [
    [
      'Install the kit',
      'Once per computer. It copies the kit to <code>~/.ai-kit</code> and its commands and agents to Claude Code and Cursor. Nothing is copied into your repos.',
      ['git clone <the ai-kit repo>', 'cd ai-kit', 'node install.mjs --dry-run', 'node install.mjs'],
      'Restart Claude Code (and reload Cursor) afterwards.'
    ],
    [
      'Start the dashboard',
      'From the kit folder, or type <code>/dashboard</code> in Claude Code. Keep the window open; Ctrl+C stops it.',
      ['npm run dashboard'],
      'After an update (<code>git pull</code> then <code>node install.mjs --update</code>) restart it: a red banner tells you when.'
    ],
    [
      'Pick the folders and the project',
      'Settings → Folders: the folder with your repos and the review reports folder. Settings → Project: the rule files and repos of your team.',
      [],
      '<a href="#" id="g-welcome">Show the welcome and project picker</a>'
    ],
    [
      'Connect GitHub',
      'Connections → GitHub: paste a token (tested before it is saved) or log in the GitHub CLI. Choose <b>REST only</b> to save tokens.',
      ['gh auth login'],
      '<a href="#/connections">Open Connections</a>'
    ],
    [
      'Review a pull request',
      'Pull requests → <b>AI actions</b> on a PR → Code review. Pick what the PR is (UI tests, API tests, frontend, backend) or let the kit detect it, and Full or Quick.',
      [],
      'Follow it live in the panel; the PDF and summary appear under <b>Files</b>.'
    ],
    [
      'Tests and health',
      'Tests: triage the last run, history, fragile locators, coverage, all without AI. Health: the doctor, guardrails and evals.',
      ['/doctor', '/qa triage'],
      ''
    ],
    [
      'Your own agents, commands and rules',
      'Agents & commands → <b>My kit</b>: import a <code>.md</code> file or write one. Rules can apply to every run or only to API, UI, frontend or backend work, and can become kit rules for everyone.',
      [],
      ''
    ],
    [
      'Safety',
      'Nothing started here commits, pushes or posts to GitHub. AI runs are read-only unless you allow file edits in Settings → Safety and tick it for a run.',
      [],
      '<a href="#/health">See the guardrails</a>'
    ]
  ];
  view.innerHTML = `<div class="guide">
    <div class="card card-pad guide-hero"><div class="wl-mascot sm">${SPIDY_SVG}</div><div><h2 style="margin:0">Getting started in eight steps</h2><div class="muted small">Kit v${esc(d.kitVersion || '')} · project ${esc(d.project.name)} · ${plural(d.repos.length, 'repo')} found</div></div><span class="spacer"></span><button class="btn" id="g-tour">${icon('spark')} Take the tour</button></div>
    ${steps
      .map(
        ([t, body, cmds, foot], i) =>
          `<div class="card card-pad guide-step"><div class="g-num">${i + 1}</div><div class="grow"><h3>${t}</h3><p class="muted">${body}</p>${cmds.map(code).join('')}${foot ? `<div class="small muted mt">${foot}</div>` : ''}</div></div>`
      )
      .join('')}
    <p class="muted small">Full documentation: <code>docs/dashboard.md</code>, <code>docs/guardrails.md</code> and the README in the kit folder.</p>
  </div>`;
  $$('[data-copy]', view).forEach((b) => (b.onclick = () => copy(b.dataset.copy)));
  $('#g-tour', view).onclick = () => {
    try {
      localStorage.removeItem('aikit-tour');
    } catch {
      /* fine */
    }
    location.hash = '#/home';
    setTimeout(() => startTour(0), 500);
  };
  $('#g-welcome', view).onclick = (e) => {
    e.preventDefault();
    try {
      sessionStorage.removeItem('aikit-welcome');
    } catch {
      /* fine */
    }
    showWelcome();
  };
};

// First run: confirm (or pick) the folders once.
function firstRunSetup() {
  const d = S.data;
  const st = d.settings;
  const m = modal(
    'Welcome — two folders and you are set',
    `<div class="stack">
      <p class="muted" style="margin:0">The dashboard found these on this computer. Change them if they are not right; you can always change them later in Settings.</p>
      <label class="field">Repos folder<div class="row" style="flex-wrap:nowrap"><input type="text" id="w-root" value="${esc(st.root)}" style="flex:1"><button type="button" class="btn sm" id="w-root-b">${icon('folder')} Browse</button></div><span class="help">${plural(d.repos.length, 'git repo')} found here${
        d.repos.length
          ? `: ${esc(
              d.repos
                .slice(0, 5)
                .map((r) => r.name)
                .join(', ')
            )}${d.repos.length > 5 ? '…' : ''}`
          : ''
      }.</span></label>
      <label class="field">Review reports folder<div class="row" style="flex-wrap:nowrap"><input type="text" id="w-rep" value="${esc(st.reportsDir || '')}" style="flex:1"><button type="button" class="btn sm" id="w-rep-b">${icon('folder')} Browse</button></div><span class="help">${d.reportsFound ? `${plural(d.reviews.length, 'reviewed PR')} found here.` : 'Not found yet. Reviews create it; pick where they should go.'}</span></label>
      <div class="notice">${icon('lock')}<div>Everything stays on this computer, for your user only. Tokens are added later in Connections and are never shown again.</div></div>
    </div>`,
    {
      okLabel: 'Looks right',
      onOk: async () => {
        await api('settings', { body: { root: $('#w-root').value, reportsDir: $('#w-rep').value, setupDone: true } });
        await load(true);
        await route();
        setTimeout(() => startTour(0), 400);
      }
    }
  );
  $('#w-root-b', m.el).onclick = () =>
    openBrowser({ start: $('#w-root').value, onPick: (p) => ($('#w-root').value = p) });
  $('#w-rep-b', m.el).onclick = () => openBrowser({ start: $('#w-rep').value, onPick: (p) => ($('#w-rep').value = p) });
}

function modal(title, body, { okLabel = 'OK', onOk, narrow = false, wide = false, foot = true } = {}) {
  $('#tour')?.remove();
  $$('.tour-target').forEach((e) => e.classList.remove('tour-target'));
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="modal ${narrow ? 'narrow' : ''} ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <div class="modal-head"><h2>${esc(title)}</h2><button class="icon-btn" data-close title="Close">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>
    ${foot ? `<div class="modal-foot"><span class="muted small" id="m-err" style="margin-right:auto;color:var(--bad)"></span><button class="btn" data-close>Cancel</button><button class="btn primary" id="m-ok">${esc(okLabel)}</button></div>` : ''}
  </div>`;
  const close = () => (o.remove(), document.removeEventListener('keydown', onKey));
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  o.onclick = (e) => (e.target === o || e.target.closest('[data-close]')) && close();
  document.body.append(o);
  if ($('#m-ok', o))
    $('#m-ok', o).onclick = async () => {
      const btn = $('#m-ok', o);
      btn.disabled = true;
      try {
        await onOk?.();
        close();
      } catch (e) {
        $('#m-err', o).textContent = e.message;
        btn.disabled = false;
      }
    };
  setTimeout(() => !o.contains(document.activeElement) && $('input, textarea, select', o)?.focus(), 30);
  return { el: o, close };
}

const TASK_ORDER = [
  'ai-review',
  'ai-rereview',
  'ai-verify',
  'review-trends',
  'qa-triage',
  'ai-triage',
  'qa-history',
  'qa-locators',
  'qa-coverage',
  'qa-preflight',
  'check',
  'doctor'
];

const TASK_TEXT = {
  'ai-review': 'Claude reviews the PR and writes the findings and PDF report into the reports folder.',
  'ai-rereview': 'Claude checks the new commits against the last review and updates the result.',
  'ai-verify': 'Claude reviews your uncommitted and unpushed changes in the repo.',
  'ai-triage': 'Claude reads the last failed run, finds the likely cause and suggests a test-side fix.',
  doctor: 'Checks Node, the kit install, guardrails, token meter, GitHub CLI, rules and repo layout.',
  check: 'Runs lint, typecheck, the rule scan and the test-impact summary (/check).',
  'qa-triage': 'Groups and ranks the failed tests from the newest Playwright, JUnit or CSV report.',
  'qa-history': 'Shows trends across the test runs that triage has seen.',
  'qa-locators':
    'Lists fragile locators (XPath, nth, deep CSS, generated ids) ranked by how many specs they can break.',
  'qa-coverage': 'Lists the tests and the test-case IDs they cover.',
  'qa-preflight': 'Checks the prerequisites before running the suite.',
  'review-trends': 'Writes a text summary of review results across every repo.'
};

function openTask(action, preset = {}) {
  const d = S.data;
  if (!action) {
    const groups = { reviews: 'Reviews', tests: 'Tests', health: 'Health' };
    const m = modal(
      'What do you want to do?',
      Object.entries(groups)
        .map(
          ([g, label]) =>
            `<div class="task-group"><h3>${label}</h3><div class="tasks">${Object.entries(d.actions)
              .filter(([k, a]) => a.group === g && k !== 'dismiss')
              .sort((x, y) => TASK_ORDER.indexOf(x[0]) - TASK_ORDER.indexOf(y[0]))
              .map(
                ([k, a]) =>
                  `<button class="task" data-pick="${k}"><b>${esc(a.label)} ${a.ai ? '<span class="chip brand">AI</span>' : ''}</b><small>${esc(TASK_TEXT[k] || '')}</small></button>`
              )
              .join('')}</div></div>`
        )
        .join(''),
      { foot: false }
    );
    $$('[data-pick]', m.el).forEach((b) => (b.onclick = () => (m.close(), openTask(b.dataset.pick, preset))));
    return;
  }
  const a = d.actions[action];
  if (!a) return;
  // Reviews: one chooser for every kind of PR work instead of a fixed command.
  if ((action === 'ai-review' || action === 'ai-rereview') && d.claude)
    return openReviewActions({ repo: preset.repo || '', prUrl: preset.prUrl || '' });
  if (a.ai && !d.claude) {
    toast('Claude Code was not found. Set its path in Settings.', {
      label: 'Settings',
      run: () => (location.hash = '#/settings')
    });
    return;
  }
  const needsRepo = a.need.includes('repo');
  const needsPr = a.need.includes('prUrl');
  if (preset.repo) pickedRepo = preset.repo;
  const repoGuess = (url) => {
    const m = /github\.com\/[^/]+\/([^/]+)\/pull/.exec(url || '');
    return m && d.repos.some((r) => r.name === m[1]) ? m[1] : null;
  };
  const m = modal(
    a.label,
    `<div class="stack">
      <p class="muted" style="margin:0">${esc(TASK_TEXT[action] || '')}</p>
      ${needsPr ? `<label class="field">Pull request link<input type="url" id="t-pr" placeholder="https://github.com/org/repo/pull/12" value="${esc(preset.prUrl || '')}"></label>` : ''}
      ${needsRepo ? `<label class="field">Repo${d.repos.length ? repoPicker('t-repo') : '<span class="notice warn">No repos found. Set the repos folder in Settings.</span>'}${needsPr ? '<span class="help">Picked from the link when it matches; Claude runs inside this repo.</span>' : ''}</label>` : ''}
      ${a.ai ? runOptionsHtml(kindOf(action), { gap: kindOf(action) === 'review' && action !== 'ai-verify' }) : ''}
      ${a.ai ? `<div class="notice brand">${icon('spark')}<div>Runs Claude Code in the background. It usually takes a few minutes and uses tokens. You can keep using the dashboard, reply to Claude, or stop it at any time.</div></div>` : `<div class="notice">${icon('check')}<div>Script only: no AI, no tokens.</div></div>`}
      ${a.writes ? `<label class="notice warn" style="cursor:pointer"><input type="checkbox" id="t-ok"> <span>This ${esc(a.writes)}. Tick to confirm.</span></label>` : ''}
    </div>`,
    {
      okLabel: a.ai ? 'Start with Claude' : 'Run',
      onOk: async () => {
        const params = {};
        if (needsRepo) params.repo = $('#t-repo')?.value || '';
        if (needsPr) params.prUrl = $('#t-pr').value.trim();
        if (a.ai) Object.assign(params, collectRunOptions(m.el));
        if (a.writes && !$('#t-ok').checked) throw new Error('Tick the box to confirm.');
        await runAction(action, params, !!a.writes);
      }
    }
  );
  if (a.ai) bindRunOptions(m.el);
  const pr = $('#t-pr', m.el);
  if (pr) {
    const sync = () => {
      const g = repoGuess(pr.value);
      if (g && $('#t-repo', m.el)) $('#t-repo', m.el).value = g;
    };
    pr.oninput = sync;
    sync();
  }
}

async function runAction(action, params, confirmed = false, { inSpidy = false, confirmedRepeat = false } = {}) {
  let job;
  try {
    job = await api('jobs', { body: { action, params, confirmed, confirmedRepeat } });
  } catch (e) {
    // Already reviewed on this commit: ask before spending tokens again.
    if (e.data?.confirm !== 'repeat') throw e;
    const rv = e.data.review;
    const m = modal('Already reviewed', `<p style="margin:0">${esc(e.message)}</p>`, {
      narrow: true,
      okLabel: 'Review again',
      onOk: () => runAction(action, params, confirmed, { inSpidy, confirmedRepeat: true })
    });
    const open = document.createElement('a');
    open.className = 'btn';
    open.href = `#/review/${encodeURIComponent(rv.repo)}/${encodeURIComponent(rv.tag)}`;
    open.textContent = 'Open the last review';
    open.onclick = () => m.close();
    $('.modal-foot', m.el)?.prepend(open);
    return null;
  }
  S.data.jobs = [job, ...(S.data.jobs || [])];
  renderNav(location.hash.replace(/^#\/?/, '').split('/')[0] || 'home');
  if (inSpidy) spidyShowRun(job.id);
  else openDrawer(job.id);
  pollJobs();
  return job;
}

// ---------------------------------------------------------------------------------------------------------------
// Run panel: live output (terminal view or conversation), replies, files, minimize
// ---------------------------------------------------------------------------------------------------------------

let drawer = null;
const minimized = new Set();
const fileHref = (f, download = false) =>
  `/files/${f.parts.map(encodeURIComponent).join('/')}${download ? '?download=1' : ''}`;
const FILE_LABEL = {
  pdf: 'PDF report',
  summary: 'Summary',
  html: 'Web report',
  findings: 'Findings data',
  scan: 'Scan data',
  other: 'File'
};

function openDrawer(id, host = null) {
  // host: Spidy's chat area. Without it the run opens in the side panel.
  if (host) destroySpidyRun();
  else closeDrawer(false);
  minimized.delete(id);
  drawDock();
  const el = document.createElement('div');
  el.className = host ? 'run-embed' : 'drawer';
  el.innerHTML = `
    <div class="drawer-head">
      <div style="flex:1;min-width:0"><h2 id="dr-title" class="ellipsis">…</h2>
        <div class="row small" style="margin-top:4px"><span id="dr-status"></span><span class="faint" id="dr-time"></span><span class="muted ellipsis" id="dr-target"></span></div></div>
      ${host ? '' : `<button class="icon-btn" id="dr-max" title="Maximize">${icon('max')}</button>`}
      <button class="icon-btn" id="dr-min" title="Minimize (keeps running)">${icon('minus')}</button>
      <button class="icon-btn" id="dr-close" title="${host ? 'Back to Spidy home' : 'Close'}">${icon(host ? 'back' : 'x')}</button>
    </div>
    <div class="drawer-tools">
      <div class="seg" id="dr-view"><button data-v="chat" class="on">Conversation</button><button data-v="flow" title="The run as a graph: each step, sub-agents, how long each took">Flow</button><button data-v="term">Terminal</button><button data-v="result">Result</button></div>
      <label class="small muted row" id="dr-steps-wrap" style="gap:5px"><input type="checkbox" id="dr-steps" checked> steps</label>
      <span class="spacer"></span>
      <button class="btn sm" id="dr-term" title="Open a terminal window in this folder">${icon('terminal')} Terminal</button>
      <div class="menu-wrap" id="dr-files-wrap" hidden><button class="btn sm" id="dr-files-btn" title="Reports this run wrote">${icon('file')} <span id="dr-files-n"></span></button><div class="menu wide" id="dr-files" hidden></div></div>
      <div class="menu-wrap"><button class="btn sm" id="dr-dl">${icon('download')} Download</button><div class="menu" id="dr-menu" hidden>
        <a id="dl-result" href="#">Result (.md)</a><a id="dl-log" href="#">Full output (.txt)</a><button id="dl-copy">Copy output</button><button id="dl-cmd">Copy the command</button></div></div>
      <button class="btn sm" id="dr-save" hidden title="Keep this answer: it stays under Activity → Saved (and on its feedback point) until you remove it">${icon('save')} Save</button>
      <button class="btn sm primary" id="dr-resume" hidden title="Continue the stopped run where it left off (same Claude session)">${icon('play')} Resume</button>
      <button class="btn sm" id="dr-retry" hidden title="Start the same task again from the beginning">${icon('refresh')} Retry</button>
      <button class="btn sm danger" id="dr-stop" hidden title="Stop now; Resume continues later">${icon('stop')} Stop</button>
    </div>
    <div class="drawer-body"><div id="dr-log"></div></div>
    <div class="drawer-foot" id="dr-foot" hidden>
      <div class="row" id="dr-opts" style="margin-bottom:8px"></div>
      <div class="chat-box">
        <textarea id="dr-input" rows="2" placeholder="Reply to Claude: answer its question, say yes, or ask for more…"></textarea>
        <button class="btn primary" id="dr-send">${icon('send')} Send</button>
      </div>
      <div class="row small muted" style="gap:12px;margin-top:6px">${editsOn() ? '<label class="row" style="gap:6px"><input type="checkbox" id="dr-edits"> Let Claude edit files in this reply</label>' : `<span class="row" style="gap:5px">${icon('lock', 'style="width:13px"')} read-only</span>`}
        <label class="row" style="gap:6px">Model <select id="dr-model" class="small">${modelOptions('', null)}</select></label></div>
    </div>`;
  (host || document.body).append(el);
  const state = {
    id,
    job: null,
    log: [],
    view: localStorage.getItem('aikit-view') || 'chat',
    es: null,
    timer: null,
    lastText: ''
  };
  if (host) spidyRun = { el, state };
  else drawer = { el, state };
  const body = $('.drawer-body', el);
  const atBottom = () => body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  const plain = () =>
    state.log
      .map((e) => (e.kind === 'user' ? `\n> ${e.text}\n` : /\n$/.test(e.text) ? e.text : `${e.text}\n`))
      .join('');

  const termLine = (e) => {
    if (e.kind === 'result' && state.log.some((x) => x.kind === 'text' && x.text.trim() === e.text.trim())) return '';
    const t = esc(e.text) + (/\n$/.test(e.text) ? '' : '\n');
    if (e.kind === 'user') return `<span class="t-user">❯ ${t}</span>`;
    if (e.kind === 'tool') return `<span class="t-tool">  › ${t}</span>`;
    return `<span class="t-${esc(e.kind)}">${t}</span>`;
  };
  const same = (a, b) =>
    String(a || '')
      .replace(/\s+/g, ' ')
      .trim() ===
    String(b || '')
      .replace(/\s+/g, ' ')
      .trim();
  const chatItem = (e) => {
    if (e.kind === 'user') {
      state.lastText = '';
      return `<div class="msg me">${esc(e.text)}</div>`;
    }
    const cp = `<button class="msg-copy" data-copy-text title="Copy">${icon('copy')}</button>`;
    if (e.kind === 'text') {
      state.lastText = e.text;
      return `<div class="msg ai" data-raw="${esc(e.text)}">${cp}${md(e.text)}</div>`;
    }
    // Claude's final answer repeats its last message: show it once.
    if (e.kind === 'result')
      return same(e.text, state.lastText)
        ? ''
        : `<div class="msg ai result" data-raw="${esc(e.text)}">${cp}${md(e.text)}</div>`;
    if (e.kind === 'tool')
      return `<div class="step">${icon('chev', 'style="width:12px"')}<span class="mono">${esc(e.text)}</span></div>`;
    if (e.kind === 'done') return `<div class="sys ok">${icon('check', 'style="width:14px"')} ${esc(e.text)}</div>`;
    if (e.kind === 'error') return `<div class="sys bad">${icon('warn', 'style="width:14px"')} ${esc(e.text)}</div>`;
    if (e.kind === 'info') return `<div class="sys">${esc(e.text)}</div>`;
    return `<pre class="term-inline">${esc(e.text)}</pre>`;
  };
  const view = () => (state.job && !state.job.ai && state.view === 'chat' ? 'term' : state.view);

  const drawHead = () => {
    const j = state.job;
    if (!j) return;
    $('#dr-title', el).textContent = j.label;
    $('#dr-status', el).innerHTML = statusHtml(j.status);
    $('#dr-time', el).textContent = duration(j) + (j.turns > 1 ? ` · ${j.turns} turns` : '');
    const tgt = /\/pull\/(\d+)/.exec(j.target || '');
    $('#dr-target', el).textContent =
      `${j.repo ? `· ${j.repo}` : ''}${tgt ? ` · PR #${tgt[1]}` : j.target && j.target !== j.repo ? ` · ${j.target}` : ''}${j.model ? ` · ${j.model}` : ''}${j.ai ? '' : ' · no AI'}`;
    $('#dr-target', el).title = j.target || '';
    $('#dr-stop', el).hidden = j.status !== 'running';
    // An AI run keeps its Claude session: Pause stops it now and Resume carries on from there. A script can only stop.
    // A recorded test run (Run history): this Stop ends it at once and records nothing; the card there can also stop it gently.
    const recRun = j.action === 'run-history-run' || j.action === 'run-history-rerun';
    $('#dr-stop', el).innerHTML = j.ai ? `${icon('pause')} Pause` : `${icon('stop')} ${recRun ? 'Stop now' : 'Stop'}`;
    $('#dr-stop', el).title = j.ai
      ? 'Pause now: Resume continues where it stopped (same Claude session)'
      : recRun
        ? 'Ends the run at once: nothing is recorded. To keep the finished TCs as a partial run, use “Stop after current tests” on the Run history card, when the run offers it.'
        : 'Stop the script';
    $('#dr-stop', el).className = j.ai ? 'btn sm warn-btn' : 'btn sm danger';
    $('#dr-retry', el).hidden = j.status === 'running' && j.turns <= 0;
    $('#dr-resume', el).hidden = !(j.ai && j.status === 'stopped' && j.canReply);
    $('#dr-save', el).hidden = j.status === 'running';
    $('[data-v="chat"]', el).hidden = !j.ai;
    $('#dr-steps-wrap', el).hidden = !j.ai || view() !== 'chat';
    $$('#dr-view button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === view()));
    $('#dl-result', el).href = `/api/jobs/${encodeURIComponent(j.id)}/download?what=result`;
    $('#dl-log', el).href = `/api/jobs/${encodeURIComponent(j.id)}/download?what=log`;
    const foot = $('#dr-foot', el);
    foot.hidden = !j.ai;
    if (j.ai) {
      const busy = j.status === 'running';
      $('#dr-input', el).disabled = busy || !j.canReply;
      $('#dr-send', el).disabled = busy || !j.canReply;
      $('#dr-input', el).placeholder = busy
        ? 'Claude is working… you can reply when it stops (or press Pause).'
        : j.canReply
          ? 'Reply to Claude: answer its question, say yes, or ask for more…'
          : 'This run cannot be continued.';
      // Only the answers Claude itself offered (`yes pdf`, `yes all` …); nothing made up.
      const opts = busy || !j.canReply ? [] : j.options || [];
      $('#dr-opts', el).hidden = !opts.length;
      $('#dr-opts', el).innerHTML = opts.length
        ? `<span class="muted small">Claude asks — reply with:</span>${opts.map((o) => `<button class="chip outline" data-opt="${esc(o)}">${esc(o)}</button>`).join('')}`
        : '';
      $$('[data-opt]', el).forEach((b) => (b.onclick = () => send(b.dataset.opt)));
    }
    // Reports this run wrote: a small menu in the toolbar, only when there are any.
    const files = j.files || [];
    $('#dr-files-wrap', el).hidden = !files.length;
    $('#dr-files-n', el).textContent = files.length ? `Files (${files.length})` : '';
    const paintFiles = () => {
      $('#dr-files', el).innerHTML =
        `<div class="ft-head"><b>Files from this run</b>${fileSortSelect()}</div>${fileTable(files, fileHref)}`;
      bindFileTable($('#dr-files', el), paintFiles);
    };
    paintFiles();
  };
  const drawLog = () => {
    const stick = atBottom();
    const box = $('#dr-log', el);
    const v = view();
    if (v === 'flow') {
      box.className = 'flow-wrap';
      if (!box.querySelector('.flow'))
        box.innerHTML = '<div class="card-pad"><div class="skeleton"></div><div class="skeleton mt"></div></div>';
      drawFlow(box, id);
    } else if (v === 'term') {
      box.className = 'terminal';
      box.innerHTML = `<div class="t-prompt">${esc(state.job?.cwd || '')}&gt; ${esc(state.job?.command || '')}</div>${state.log.map(termLine).join('')}`;
    } else if (v === 'result') {
      box.className = '';
      const text = state.job?.ai
        ? state.log
            .filter((e) => e.kind === 'result')
            .map((e) => e.text)
            .pop() ||
          state.log
            .filter((e) => e.kind === 'text')
            .map((e) => e.text)
            .join('\n\n')
        : plain();
      box.innerHTML = `<div id="dr-outcome"></div>${text ? `<div class="result-box"><div class="row mb"><b>Claude's answer</b><span class="spacer"></span><button class="btn sm" id="dr-copy-result">${icon('copy')} Copy</button></div>${md(text)}</div>` : emptyState('file', 'No result yet', 'The result shows here when the run finishes.')}`;
      if ($('#dr-copy-result', el)) $('#dr-copy-result', el).onclick = () => copy(text);
      if (state.job?.status !== 'running') drawOutcome($('#dr-outcome', el), id, (t) => send(t));
    } else {
      box.className = `chat ${$('#dr-steps', el).checked ? '' : 'hide-steps'}`;
      state.lastText = '';
      box.innerHTML = `${state.log.map(chatItem).join('')}${state.job && state.job.status !== 'running' && state.job.kind === 'review' ? '<div id="dr-outcome" class="mt"></div>' : ''}`;
      if ($('#dr-outcome', el)) drawOutcome($('#dr-outcome', el), id, (t) => send(t));
    }
    if (stick || v === 'term') body.scrollTop = body.scrollHeight;
  };
  const append = (e) => {
    const box = $('#dr-log', el);
    const stick = atBottom();
    const v = view();
    if (v === 'term') box.insertAdjacentHTML('beforeend', termLine(e));
    else if (v === 'chat') box.insertAdjacentHTML('beforeend', chatItem(e));
    else if (v === 'flow') {
      clearTimeout(state.flowT);
      state.flowT = setTimeout(() => drawFlow(box, id), 700);
      return;
    } else return;
    if (stick) body.scrollTop = body.scrollHeight;
  };

  async function send(text) {
    const t = String(text || '').trim();
    if (!t) return;
    const edits = !!$('#dr-edits', el)?.checked;
    if (edits && !confirm('Let Claude edit files in the repo for this reply? (It still never commits or pushes.)'))
      return;
    try {
      const j = await api(`jobs/${encodeURIComponent(id)}/reply`, {
        body: { text: t, allowEdits: edits, confirmed: edits, model: $('#dr-model', el).value }
      });
      state.job = j;
      $('#dr-input', el).value = '';
      if ($('#dr-edits', el)) $('#dr-edits', el).checked = false;
      drawHead();
      pollJobs();
    } catch (e) {
      toast(e.message);
    }
  }

  const es = new EventSource(`/api/jobs/${encodeURIComponent(id)}/stream`);
  state.es = es;
  es.onmessage = (m) => {
    const ev = JSON.parse(m.data);
    if (ev.type === 'snapshot') {
      state.job = ev.job;
      state.log = ev.log;
      drawHead();
      drawLog();
      body.scrollTop = body.scrollHeight;
    } else if (ev.type === 'log') {
      state.log.push(ev.entry);
      append(ev.entry);
    } else if (ev.type === 'turn' || ev.type === 'end') {
      state.job = ev.job;
      drawHead();
      if (ev.type === 'end') {
        noteJobEnd(ev.job);
        if (view() === 'result' || view() === 'flow') drawLog();
      }
    }
  };
  let tick = 0;
  state.timer = setInterval(() => {
    if (state.job?.status !== 'running') return;
    drawHead();
    if (view() === 'flow' && ++tick % 3 === 0) drawFlow($('#dr-log', el), id);
  }, 1000);

  $('#dr-close', el).onclick = () => (host ? spidyHome() : closeDrawer());
  $('#dr-min', el).onclick = () => {
    minimized.add(id);
    if (host) {
      destroySpidyRun();
      spidyHome();
      toggleSpidy(false);
    } else closeDrawer(false);
    drawDock();
  };
  if ($('#dr-max', el))
    $('#dr-max', el).onclick = () => {
      el.classList.toggle('max');
      $('#dr-max', el).innerHTML = icon(el.classList.contains('max') ? 'restore' : 'max');
    };
  $$('#dr-view button', el).forEach(
    (b) =>
      (b.onclick = () => {
        state.view = b.dataset.v;
        try {
          localStorage.setItem('aikit-view', state.view);
        } catch {
          /* fine */
        }
        drawHead();
        drawLog();
      })
  );
  $('#dr-steps', el).onchange = drawLog;
  $('#dr-stop', el).onclick = () => {
    const a = state.job?.action;
    if (
      (a === 'run-history-run' || a === 'run-history-rerun') &&
      !confirm(
        'Stop the run now? It ends at once: nothing is recorded, and the tests’ own clean-up does not run. To keep the TCs that finished as a partial run, close this and use “Stop after current tests” on the Run history card, when the run offers it.'
      )
    )
      return;
    api(`jobs/${encodeURIComponent(id)}/stop`, { body: {} }).catch((e) => toast(e.message));
  };
  $('#dr-resume', el).onclick = () =>
    send('Continue from where you stopped. Do not repeat the steps you already finished.');
  $('#dr-save', el).onclick = async (e) => {
    const b = e.currentTarget;
    try {
      const r = await api('saved/job', { body: { id: state.id } });
      if (r.item?.key) savedByKey.set(r.item.key, r.item);
      b.innerHTML = `${icon('check')} Saved`;
      toast(
        r.item?.key?.startsWith('point:')
          ? 'Saved: it shows on the feedback point and under Activity → Saved'
          : 'Saved under Activity → Saved'
      );
      if (location.hash.startsWith('#/points')) route();
    } catch (err) {
      toast(err.message);
    }
  };
  $('#dr-retry', el).onclick = () =>
    modal(
      'Start again from the beginning?',
      `<p class="muted" style="margin:0">${state.job?.status === 'running' ? 'The run is stopped first. ' : ''}This run and its conversation are removed, and the same task starts again with the same options. Reports it already wrote stay in the reports folder.</p>`,
      {
        okLabel: 'Retry',
        narrow: true,
        onOk: async () => {
          const j = await api(`jobs/${encodeURIComponent(id)}/retry`, { body: { confirmed: true } });
          minimized.delete(id);
          await load(true).catch(() => {});
          if (host) spidyShowRun(j.id);
          else openDrawer(j.id);
          pollJobs();
        }
      }
    );
  $('#dr-files-btn', el).onclick = (e) => {
    e.stopPropagation();
    $('#dr-files', el).hidden = !$('#dr-files', el).hidden;
  };
  $('#dr-send', el).onclick = () => send($('#dr-input', el).value);
  $('#dr-input', el).onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send(e.target.value);
    }
  };
  $('#dr-term', el).onclick = () => openTerminalFor(state.job?.repo || '');
  $('#dr-dl', el).onclick = (e) => {
    e.stopPropagation();
    $('#dr-menu', el).hidden = !$('#dr-menu', el).hidden;
  };
  el.addEventListener(
    'click',
    (e) => !e.target.closest('.menu-wrap') && (($('#dr-menu', el).hidden = true), ($('#dr-files', el).hidden = true))
  );
  $('#dl-copy', el).onclick = () => copy(plain());
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-copy-text]');
    if (b) copy(b.parentElement.dataset.raw || b.parentElement.textContent);
  });
  $('#dl-cmd', el).onclick = () => copy(state.job?.command || '');
}

function closeDrawer(redrawDock = true) {
  if (!drawer) return;
  drawer.state.es?.close();
  clearInterval(drawer.state.timer);
  drawer.el.remove();
  drawer = null;
  if (redrawDock) drawDock();
}

async function openTerminalFor(repo) {
  try {
    const r = await api('open-terminal', { body: { repo } });
    toast(`Terminal opened in ${r.dir}`);
  } catch (e) {
    toast(e.message);
  }
}

// Dock: running and minimized tasks, always one click away.
function drawDock() {
  const busy = (S.data?.jobs || []).some((j) => j.status === 'running');
  $('#spidy-btn')?.classList.toggle('busy', busy);
  let dock = $('#dock');
  if (!dock) {
    dock = document.createElement('div');
    dock.id = 'dock';
    dock.className = 'dock';
    document.body.append(dock);
  }
  const jobs = (S.data?.jobs || []).filter(
    (j) =>
      (j.status === 'running' || minimized.has(j.id)) &&
      drawer?.state.id !== j.id &&
      !(spidyRun && spidyOpen && spidyRun.state.id === j.id)
  );
  dock.innerHTML = jobs
    .map(
      (j) => `<div class="dock-item" data-open="${esc(j.id)}" title="Open">
      <span class="status ${j.status}">${j.status === 'running' ? '<i class="spin"></i>' : j.status === 'done' ? icon('check', 'style="width:14px"') : icon('warn', 'style="width:14px"')}</span>
      <span class="ellipsis"><b>${esc(j.label)}</b><span class="faint small"> · ${esc(j.target || '')}</span></span>
      ${j.canReply ? '<span class="chip brand">reply</span>' : ''}
      <span class="faint small">${duration(j)}</span>
      ${j.status !== 'running' ? `<button class="icon-btn" data-drop="${esc(j.id)}" title="Remove from here">${icon('x', 'style="width:14px"')}</button>` : ''}
    </div>`
    )
    .join('');
  $$('[data-open]', dock).forEach(
    (d) => (d.onclick = (e) => !e.target.closest('[data-drop]') && openDrawer(d.dataset.open))
  );
  $$('[data-drop]', dock).forEach((b) => (b.onclick = () => (minimized.delete(b.dataset.drop), drawDock())));
}

// One place that notices finished runs (open, minimized or started elsewhere): toast, fresh data, redraw.
const seenEnds = new Set();
function noteJobEnd(job) {
  const key = `${job.id}:${job.turns}`;
  if (seenEnds.has(key)) return;
  seenEnds.add(key);
  const ok = job.status === 'done';
  const files = (job.files || []).filter((f) => f.kind === 'pdf');
  toast(
    `${job.label}: ${ok ? 'finished' : job.status === 'issues' ? 'finished with issues' : job.status}${job.canReply && job.options?.length ? ' · Claude is waiting for your reply' : ''}`,
    {
      label: files.length ? 'Open PDF' : 'Show',
      run: () => (files.length ? window.open(fileHref(files[files.length - 1]), '_blank') : openDrawer(job.id))
    }
  );
  load(true)
    .then(() => {
      const page = location.hash.replace(/^#\/?/, '').split('/')[0] || 'home';
      renderNav(page === 'review' ? 'reviews' : page);
      drawDock();
      if (['home', 'reviews', 'trends', 'prs'].includes(page) && (job.ai || job.action === 'dismiss')) route();
    })
    .catch(() => {});
}

let pollTimer = null;
async function pollJobs() {
  clearTimeout(pollTimer);
  try {
    const jobs = await api('jobs');
    const before = new Map((S.data?.jobs || []).map((j) => [j.id, j]));
    if (S.data) S.data.jobs = jobs;
    for (const j of jobs) {
      const b = before.get(j.id);
      if (
        b &&
        b.status === 'running' &&
        j.status !== 'running' &&
        drawer?.state.id !== j.id &&
        spidyRun?.state.id !== j.id
      )
        noteJobEnd(j);
    }
    renderNav((location.hash.replace(/^#\/?/, '').split('/')[0] || 'home').replace(/^review$/, 'reviews'));
    drawDock();
    if (location.hash.startsWith('#/prs')) updatePrChips();
    if (jobs.some((j) => j.status === 'running')) pollTimer = setTimeout(pollJobs, 2500);
  } catch {
    pollTimer = setTimeout(pollJobs, 5000);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Spidy: the movable chat helper (Home · Conversation · Terminal · Result)
// ---------------------------------------------------------------------------------------------------------------

let spidyRun = null;
let spidyOpen = false;
// An original little spider: round body, eight legs, two eyes.
// Animated: it bobs, its legs wiggle, it blinks; while a task runs it spins a web.
const SPIDY_SVG = `<svg class="spidy-svg" viewBox="0 0 64 64" aria-hidden="true">
  <g class="web" stroke="currentColor" stroke-width="1" fill="none"><circle cx="32" cy="32" r="29"/><circle cx="32" cy="32" r="21"/><path d="M32 3v58M3 32h58M11 11l42 42M53 11 11 53"/></g>
  <g class="body">
    <g class="legs-l" stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none"><path d="M22 30 10 22 6 12M22 34 8 34 3 28M23 38 11 46 7 56M26 41 20 52 21 60"/></g>
    <g class="legs-r" stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none"><path d="M42 30 54 22 58 12M42 34 56 34 61 28M41 38 53 46 57 56M38 41 44 52 43 60"/></g>
    <ellipse cx="32" cy="36" rx="13" ry="12" fill="currentColor"/><circle cx="32" cy="22" r="8" fill="currentColor"/>
    <g class="eyes"><circle cx="29" cy="21" r="2.6" fill="#fff"/><circle cx="35" cy="21" r="2.6" fill="#fff"/><circle cx="29.5" cy="21.5" r="1.2" fill="#1b2230"/><circle cx="35.5" cy="21.5" r="1.2" fill="#1b2230"/></g>
    <path d="M29.5 25.5q2.5 2 5 0" stroke="#fff" stroke-width="1.2" fill="none" stroke-linecap="round"/>
  </g></svg>`;

function destroySpidyRun() {
  if (!spidyRun) return;
  spidyRun.state.es?.close();
  clearInterval(spidyRun.state.timer);
  spidyRun.el.remove();
  spidyRun = null;
}

function initSpidy() {
  if ($('#spidy-btn')) return;
  const btn = document.createElement('button');
  btn.id = 'spidy-btn';
  btn.className = 'spidy-btn';
  btn.title = 'Spidy — ask, run a /command, follow a task (drag to move)';
  btn.innerHTML = SPIDY_SVG;
  const pop = document.createElement('div');
  pop.id = 'spidy';
  pop.className = 'spidy';
  pop.hidden = true;
  pop.innerHTML = `<div class="spidy-head" id="spidy-drag"><span class="spidy-mark">${SPIDY_SVG}</span><b>Spidy</b>
      <div class="seg" id="sp-tabs" style="margin-left:10px"><button data-sp="home" class="on">Home</button><button data-sp="chat">Chat</button></div>
      <span class="spacer"></span><button class="icon-btn" id="sp-max" title="Maximize">${icon('max')}</button><button class="icon-btn" id="sp-close" title="Hide (tasks keep running)">${icon('minus')}</button></div>
    <div class="spidy-body"><div id="sp-home"></div><div id="sp-chat" hidden></div></div>`;
  document.body.append(btn, pop);
  // Movable: drag the button or the header; the place is remembered.
  const place = (() => {
    try {
      return JSON.parse(localStorage.getItem('aikit-spidy') || 'null');
    } catch {
      return null;
    }
  })();
  if (place) Object.assign(btn.style, { left: `${place.x}px`, top: `${place.y}px`, right: 'auto', bottom: 'auto' });
  let drag = null;
  let moved = false;
  const down = (e) => {
    drag = { x: e.clientX, y: e.clientY, bx: btn.getBoundingClientRect().left, by: btn.getBoundingClientRect().top };
    moved = false;
    (e.currentTarget === btn ? btn : $('#spidy-drag')).setPointerCapture?.(e.pointerId);
  };
  const move = (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
    if (!moved) return;
    const x = Math.max(4, Math.min(innerWidth - 60, drag.bx + dx));
    const y = Math.max(4, Math.min(innerHeight - 60, drag.by + dy));
    Object.assign(btn.style, { left: `${x}px`, top: `${y}px`, right: 'auto', bottom: 'auto' });
    placePopup();
  };
  const up = () => {
    if (drag && moved) {
      const r = btn.getBoundingClientRect();
      try {
        localStorage.setItem('aikit-spidy', JSON.stringify({ x: r.left, y: r.top }));
      } catch {
        /* fine */
      }
    }
    drag = null;
  };
  btn.addEventListener('pointerdown', down);
  $('#spidy-drag').addEventListener('pointerdown', (e) => !e.target.closest('button') && down(e));
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
  btn.onclick = () => !moved && toggleSpidy();
  $('#sp-close').onclick = () => toggleSpidy(false);
  $('#sp-max').onclick = () => {
    pop.classList.toggle('max');
    $('#sp-max').innerHTML = icon(pop.classList.contains('max') ? 'restore' : 'max');
    placePopup();
  };
  $$('#sp-tabs button').forEach((b) => (b.onclick = () => (b.dataset.sp === 'home' ? spidyHome() : spidyChat())));
  addEventListener('resize', placePopup);
}

function placePopup() {
  const pop = $('#spidy');
  const btn = $('#spidy-btn');
  if (!pop || pop.hidden || pop.classList.contains('max')) return;
  const r = btn.getBoundingClientRect();
  // Always fully on screen with its header visible, and never over the Spidy button: above the button when there is
  // room, else beside it, from just under the page header to the bottom.
  const w = Math.min(460, innerWidth - 16);
  const above = r.top - 12 - 72;
  let left;
  let top;
  let h;
  if (above >= 380) {
    h = Math.min(640, above);
    top = r.top - 12 - h;
    left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width - w));
  } else {
    h = Math.max(320, innerHeight - 72 - 12);
    top = Math.max(8, innerHeight - h - 12);
    left = r.left - w - 12 >= 8 ? r.left - w - 12 : Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width - w));
  }
  Object.assign(pop.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${w}px`,
    height: `${Math.min(h, innerHeight - 16)}px`
  });
}

function toggleSpidy(force) {
  const pop = $('#spidy');
  spidyOpen = force === undefined ? pop.hidden : force;
  pop.hidden = !spidyOpen;
  if (spidyOpen) {
    if (!spidyRun) spidyHome();
    placePopup();
  }
  drawDock();
}

function openSpidy({ terminal = false } = {}) {
  toggleSpidy(true);
  spidyHome({ terminal });
}

function spidyTabs(which) {
  $$('#sp-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.sp === which));
  $('#sp-home').hidden = which !== 'home';
  $('#sp-chat').hidden = which !== 'chat';
}

function spidyChat() {
  if (!spidyRun) {
    const last = (S.data?.jobs || [])[0];
    if (last) return spidyShowRun(last.id);
    return spidyHome();
  }
  spidyTabs('chat');
}

function spidyShowRun(id) {
  toggleSpidy(true);
  spidyTabs('chat');
  openDrawer(id, $('#sp-chat'));
}

function spidyHome({ terminal = false } = {}) {
  spidyTabs('home');
  const d = S.data;
  const recent = (d.jobs || []).slice(0, 6);
  const tips = terminal
    ? [
        ['/doctor', 'Health check (no AI)'],
        ['/qa triage', 'Group failed tests (no AI)'],
        ['/check', 'Gate + scan + impact (no AI)'],
        ['/help', 'All kit commands (no AI)']
      ]
    : [
        ['/pr-code-review ', 'Review a PR: add its link'],
        ['/qa triage', 'Why did the last run fail?'],
        ['Explain the last review of this repo in simple words', 'Explain a review'],
        ['/doctor', 'Is the kit set up right?']
      ];
  $('#sp-home').innerHTML = `
    <div class="sp-scroll">
      <div class="sp-hello">
        ${terminal ? `<div class="sp-mascot term">${icon('terminal')}</div><b>Kit terminal</b><div class="muted small">Type a kit command. Script-only commands run without AI; the rest go to Claude in the repo below.</div>` : `<div class="sp-mascot">${SPIDY_SVG}</div><b class="sp-hi">Hi, I am Spidy.</b><div class="muted small sp-sub">Ask anything about a repo, or type a /command. I run it with the kit and show the conversation, the terminal output and the result.</div>`}
      </div>
      <div class="sp-tips">${tips.map(([t, l]) => `<button class="chip outline" data-tip="${esc(t)}" title="${esc(t)}">${esc(l)}</button>`).join('')}</div>
      ${
        recent.length
          ? `<div class="section-label">Recent</div>${recent
              .map(
                (j) =>
                  `<button class="sp-recent" data-job="${esc(j.id)}">${statusHtml(j.status)}<span class="ellipsis"><b>${esc(j.label)}</b> <span class="faint small">${esc(j.target || '')}</span></span><span class="faint small">${ago(j.startedAt)}</span></button>`
              )
              .join('')}`
          : ''
      }
    </div>
    <div class="sp-input ${terminal ? 'term' : ''}">
      <div class="row" style="gap:6px;margin-bottom:6px"><span class="small muted">Repo</span>${repoPicker('sp-repo')}${editsOn() ? '<label class="small muted row" style="gap:4px;margin-left:auto" title="Let Claude edit files in the repo (never commits or pushes)"><input type="checkbox" id="sp-edits"> edits</label>' : `<span class="small muted row" style="gap:4px;margin-left:auto" title="File edits are off (Settings → Safety)">${icon('lock', 'style="width:13px"')} read-only</span>`}</div>
      <textarea id="sp-text" rows="2" placeholder="${terminal ? '/doctor   ·   /qa triage   ·   /pr-code-review <PR link>' : 'Ask, or type /command …  (Enter to send, Shift+Enter for a new line)'}"></textarea>
      <div class="row" style="margin-top:6px"><select id="sp-model" class="small" title="Model">${modelOptions('', 'ask')}</select><span class="spacer"></span><button class="btn primary sm" id="sp-go">${icon('send')} ${terminal ? 'Run' : 'Send'}</button></div>
    </div>`;
  const go = async () => {
    const text = $('#sp-text').value.trim();
    if (!text) return;
    const repo = $('#sp-repo').value;
    const edits = !!$('#sp-edits')?.checked;
    if (edits && !confirm('Let Claude edit files in this repo? (It never commits or pushes.)')) return;
    const model = $('#sp-model').value;
    try {
      const words = text.slice(1).split(/\s+/);
      const scriptName = [words.slice(0, 2).join(' '), words[0]]
        .map((x) => x.toLowerCase())
        .find((x) => d.scriptCommands.includes(x));
      if (text.startsWith('/') && d.settings.scriptsFirst && scriptName) {
        await runAction('script-command', { repo, line: text.slice(1) }, false, { inSpidy: true });
      } else if (text.startsWith('/')) {
        const [name, ...rest] = text.slice(1).split(/\s+/);
        const c = d.catalog.commands.find((k) => k.name === name.toLowerCase());
        if (!c) throw new Error(`/${name} is not a kit command. Type /help for the list.`);
        if (c.terminalOnly)
          throw new Error(
            `/${c.name} commits and pushes, which the dashboard never does. Run it yourself in a terminal.`
          );
        const changes =
          c.changes &&
          !confirm(
            `/${c.name} can change files${c.name === 'update-rules' ? ' of the kit' : ''}. Commits, pushes and GitHub posts stay blocked. Run it?`
          );
        if (changes) return;
        await runAction(
          'ai-command',
          { repo, command: c.name, args: rest.join(' '), allowEdits: edits || c.name === 'update-rules', model },
          edits || c.changes || c.name === 'update-rules',
          { inSpidy: true }
        );
      } else {
        await runAction('ai-ask', { repo, task: text, allowEdits: edits, model }, edits, { inSpidy: true });
      }
    } catch (e) {
      toast(e.message);
    }
  };
  $('#sp-go').onclick = go;
  $('#sp-text').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      go();
    }
  };
  $$('[data-tip]', $('#sp-home')).forEach(
    (b) =>
      (b.onclick = () => {
        $('#sp-text').value = b.dataset.tip;
        $('#sp-text').focus();
        if (!b.dataset.tip.endsWith(' ')) go();
      })
  );
  $$('[data-job]', $('#sp-home')).forEach((b) => (b.onclick = () => spidyShowRun(b.dataset.job)));
  setTimeout(() => $('#sp-text')?.focus(), 30);
}

// ---------------------------------------------------------------------------------------------------------------
// Getting-started tour: six short tips, each pointing at the place it talks about
// ---------------------------------------------------------------------------------------------------------------

const TOUR = [
  [
    'a[href="#/prs"]',
    'Your pull requests',
    'Open and closed PRs from GitHub, grouped by repo. <b>Actions</b> on a PR runs /pr-code-review, /re-review, /address-review and more.'
  ],
  [
    '#new-task',
    'Start any task',
    'Reviews, test scripts and health checks. AI runs have <b>Options</b>: model, your own instructions, attachments, gap pass.'
  ],
  [
    'a[href="#/reviews"]',
    'Every review the kit wrote',
    'Score, findings, PDF and summary per run. On a finding: <b>Explain</b>, <b>Save as rule idea</b>, or mark it as not a real problem. <b>Copy summary</b> for Slack or Teams.'
  ],
  [
    '#spidy-btn',
    'Spidy',
    'Ask anything about a repo or type a /command. A task shows its Conversation, Terminal and Result; reply there (for example <b>yes pdf</b>). Drag Spidy anywhere.'
  ],
  [
    'a[href="#/connections"]',
    'Connect GitHub once',
    'Use your <code>gh</code> login or paste a token. Set GitHub to <b>REST only</b> to save tokens. The top of the page says which token is really used.'
  ],
  [
    '#bell',
    'Notifications and tips',
    'Finished tasks land here. Close any tip with its <b>X</b>; Settings has models, the token saver and your standing instructions.'
  ]
];

function startTour(i = 0) {
  $('#tour')?.remove();
  // Never on top of an open window: try again when it is closed.
  if ($('.overlay') && i < TOUR.length) return setTimeout(() => startTour(i), 1500);
  $$('.tour-target').forEach((e) => e.classList.remove('tour-target'));
  if (i >= TOUR.length) {
    try {
      localStorage.setItem('aikit-tour', 'done');
    } catch {
      /* fine */
    }
    return;
  }
  const [sel, title, text] = TOUR[i];
  const target = $(sel);
  if (!target) return startTour(i + 1);
  target.classList.add('tour-target');
  target.scrollIntoView?.({ block: 'nearest' });
  const card = document.createElement('div');
  card.id = 'tour';
  card.className = 'tour';
  card.innerHTML = `<div class="faint small">Tip ${i + 1} of ${TOUR.length}</div><h3 style="margin:4px 0 6px">${esc(title)}</h3><div class="muted">${text}</div>
    <div class="row" style="margin-top:12px"><button class="btn sm ghost" data-t="skip">Skip the tour</button><span class="spacer"></span>${i ? '<button class="btn sm" data-t="back">Back</button>' : ''}<button class="btn sm primary" data-t="next">${i === TOUR.length - 1 ? 'Done' : 'Next'}</button></div>`;
  document.body.append(card);
  const r = target.getBoundingClientRect();
  const w = 320;
  const left =
    r.right + 14 + w < innerWidth
      ? r.right + 14
      : Math.max(10, Math.min(innerWidth - w - 10, r.left - w - 14 > 0 ? r.left - w - 14 : r.left));
  const top = Math.max(
    10,
    Math.min(
      innerHeight - card.offsetHeight - 10,
      r.top - 8 + (r.right + 14 + w < innerWidth || r.left - w - 14 > 0 ? 0 : r.height + 18)
    )
  );
  Object.assign(card.style, { left: `${left}px`, top: `${top}px`, width: `${w}px` });
  $('[data-t="next"]', card).onclick = () => startTour(i + 1);
  $('[data-t="skip"]', card).onclick = () => startTour(TOUR.length);
  if ($('[data-t="back"]', card)) $('[data-t="back"]', card).onclick = () => startTour(i - 1);
}

// Live refresh: when a review lands in the reports folder (from here, Claude Code or a teammate's run), redraw.
let lastPulse = null;
function startPulse() {
  lastPulse = S.data?.pulse || null;
  setInterval(async () => {
    if (document.hidden) return;
    try {
      const p = await api('pulse');
      if (p.stale && !S.data.stale) {
        S.data.stale = true;
        drawBanner();
      }
      if (lastPulse && p.pulse !== lastPulse) {
        lastPulse = p.pulse;
        await load(true);
        const page = location.hash.replace(/^#\/?/, '').split('/')[0] || 'home';
        const busy = $('.overlay') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
        if (['home', 'reviews', 'review', 'trends', 'ideas'].includes(page) && !busy) route();
        else renderNav(page === 'review' ? 'reviews' : page);
        toast('New results in the reports folder', { label: 'Reviews', run: () => (location.hash = '#/reviews') });
      } else lastPulse = p.pulse;
    } catch {
      /* server stopped; the next tick tries again */
    }
  }, 15000);
}

// ---------------------------------------------------------------------------------------------------------------
// Round 9 pages: Home overview, My queue, Feedback points, Rules & checklist, Module progress, Docs & reports
// ---------------------------------------------------------------------------------------------------------------

const b64 = (file) =>
  new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1] || '');
    fr.onerror = () => rej(new Error(`could not read ${file.name}`));
    fr.readAsDataURL(file);
  });
const pickFile = (accept) =>
  new Promise((res) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = accept;
    i.onchange = () => res(i.files[0] || null);
    i.click();
  });
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const STATUS_COLOR = {
  'Not started': 'var(--faint)',
  'In progress': '#3b82f6',
  'In review': '#7048e8',
  Blocked: 'var(--bad)',
  Merged: '#0ca678',
  Done: 'var(--ok)'
};
const statusChip = (s) =>
  `<span class="chip st" style="--c:${STATUS_COLOR[s] || 'var(--faint)'}">${esc(s || '–')}</span>`;

/** A donut of counts (SVG), with its legend. */
function donut(parts, size = 120) {
  const total = parts.reduce((n, p) => n + p.value, 0);
  const r = size / 2 - 10;
  const c = 2 * Math.PI * r;
  let off = 0;
  const arcs = total
    ? parts
        .filter((p) => p.value)
        .map((p) => {
          const len = (p.value / total) * c;
          const a = `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="${p.color}" stroke-width="16" stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-off}" transform="rotate(-90 ${size / 2} ${size / 2})"><title>${esc(p.label)}: ${p.value}</title></circle>`;
          off += len;
          return a;
        })
        .join('')
    : `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="var(--line)" stroke-width="16"/>`;
  return `<div class="donut"><svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${arcs}<text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" class="donut-n">${total}</text></svg>
    <div class="legend">${parts.map((p) => `<div ${p.go ? `class="click" data-go="${esc(p.go)}" title="Open"` : ''}><i style="background:${p.color}"></i>${esc(p.label)} <b>${p.value}</b></div>`).join('')}</div></div>`;
}
/** Stacked pass / fail / blocked bar for one module. */
const passBar = (m) => {
  const t = Math.max(m.total || 0, (m.passed || 0) + (m.failed || 0) + (m.blocked || 0)) || 1;
  return `<div class="pbar" title="${m.passed} passed · ${m.failed} failed · ${m.blocked || 0} blocked · ${Math.max(0, (m.total || 0) - m.passed - m.failed - (m.blocked || 0))} not run"><i style="width:${(m.passed / t) * 100}%;background:var(--ok)"></i><i style="width:${(m.failed / t) * 100}%;background:var(--bad)"></i><i style="width:${((m.blocked || 0) / t) * 100}%;background:var(--warn)"></i></div>`;
};

// ----- Home ------------------------------------------------------------------------------------------------------

// ----- My queue ----------------------------------------------------------------------------------------------------

const QKIND = {
  task: ['Task', 'check'],
  checklist: ['Checklist', 'queue'],
  reminder: ['Reminder', 'bell'],
  workflow: ['Workflow', 'clock']
};
const dueText = (iso) => {
  if (!iso) return '';
  const t = Date.parse(iso);
  const late = t < Date.now();
  const s = new Date(iso).toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit'
  });
  return `<span class="${late ? 'due late' : 'due'}" title="${esc(dateStr(iso))}">${icon('clock', 'style="width:12px;vertical-align:-2px"')} ${esc(s)}</span>`;
};
function queueRow(it) {
  const [label, ic] = QKIND[it.kind] || QKIND.task;
  const cl = it.checklist || [];
  return `<div class="list-item q-row ${it.done ? 'done' : ''}" data-q="${esc(it.id)}">
    <input type="checkbox" class="q-done" ${it.done ? 'checked' : ''} title="${it.repeat !== 'none' ? 'Done for now: it comes back at the next time' : 'Done'}">
    <div class="grow"><div><b>${esc(it.title)}</b> <span class="chip outline">${icon(ic, 'style="width:12px;vertical-align:-2px"')} ${label}</span>${it.priority === 'high' ? '<span class="chip bad">high</span>' : ''}${it.repeat && it.repeat !== 'none' ? `<span class="chip">${esc(it.repeat)}</span>` : ''}</div>
      <div class="muted small">${it.due ? dueText(it.due) : ''}${it.workflow ? ` · runs <b>${esc(it.workflow.label || it.workflow.action)}</b>${it.workflow.repo ? ` in ${esc(it.workflow.repo)}` : ''}` : ''}${cl.length ? ` · ${cl.filter((c) => c.done).length}/${cl.length} done` : ''}${it.lastRun ? ` · last run ${ago(it.lastRun.at)}${it.lastRun.error ? ` <span style="color:var(--bad)">(${esc(it.lastRun.error)})</span>` : ''}` : ''}${it.link ? ` · <a href="${esc(it.link)}" ${/^https?:/.test(it.link) ? 'target="_blank" rel="noopener"' : ''}>open</a>` : ''}</div></div>
    ${it.workflow ? `<button class="btn sm" data-qrun title="Run it now">${icon('play')}</button>` : ''}<button class="btn sm ghost" data-qedit title="Edit">${icon('edit')}</button></div>`;
}
function bindQueueRows(root, again) {
  const items = () => S.queue?.items || [];
  $$('[data-q]', root).forEach((row) => {
    const id = row.dataset.q;
    $('.q-done', row).onchange = async (e) => {
      try {
        await api('queue/save', { body: { id, done: e.target.checked } });
        again();
      } catch (err) {
        toast(err.message);
      }
    };
    if ($('[data-qrun]', row))
      $('[data-qrun]', row).onclick = async () => {
        try {
          const r = await api('queue/run', { body: { id } });
          openDrawer(r.job.id);
          pollJobs();
        } catch (err) {
          toast(err.message);
        }
      };
    $('[data-qedit]', row).onclick = async () => {
      if (!S.queue) S.queue = await api('queue');
      editQueueItem(
        S.queue.items.find((x) => x.id === id),
        again
      );
    };
  });
  return items;
}
function editQueueItem(it, done, kind = 'task', project = '') {
  const q = S.queue || { kinds: ['task'], repeats: ['none'], workflows: [] };
  const x = it || { kind, repeat: kind === 'workflow' ? 'daily' : 'none', priority: 'normal', checklist: [] };
  const local = (iso) =>
    iso ? new Date(Date.parse(iso) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
  const m = modal(
    it ? 'Edit' : 'Add to my queue',
    `<div class="stack">
      <div class="seg" id="qk">${q.kinds.map((k) => `<button class="${x.kind === k ? 'on' : ''}" data-k="${k}">${icon(QKIND[k][1], 'style="width:14px"')} ${QKIND[k][0]}</button>`).join('')}</div>
      <label class="field">Title<input id="q-title" value="${esc(x.title || '')}" placeholder="For example: re-review PR #22 after the fixes"></label>
      <div class="grid g3">
        <label class="field">When<input type="datetime-local" id="q-due" value="${local(x.due)}"></label>
        <label class="field">Repeat<select id="q-rep">${q.repeats.map((r) => `<option value="${r}" ${x.repeat === r ? 'selected' : ''}>${r === 'none' ? 'Once' : r[0].toUpperCase() + r.slice(1)}</option>`).join('')}</select></label>
        <label class="field">Priority<select id="q-pri">${['high', 'normal', 'low'].map((p) => `<option ${x.priority === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
      </div>
      <div id="q-wf" ${x.kind === 'workflow' ? '' : 'hidden'} class="grid g2">
        <label class="field">Runs<select id="q-act">${q.workflows.map((w) => `<option value="${w.action}" ${x.workflow?.action === w.action ? 'selected' : ''}>${esc(w.label)}</option>`).join('')}</select><span class="help">Kit scripts only: no AI, no tokens. It runs at its time while the dashboard is open, and the result lands in Activity.</span></label>
        <label class="field">Repo${repoPicker('q-repo')}</label>
      </div>
      <div id="q-cl" ${x.kind === 'checklist' ? '' : 'hidden'} class="field"><span>Checklist (one item per line; tick them from the queue)</span><textarea id="q-items" rows="5" placeholder="Pull the latest kc-main&#10;Run the smoke suite&#10;Attach the report">${esc((x.checklist || []).map((c) => `${c.done ? '[x] ' : ''}${c.text}`).join('\n'))}</textarea></div>
      <label class="field">Notes<textarea id="q-notes" rows="2">${esc(x.notes || '')}</textarea></label>
      <label class="field">Link (optional)<input id="q-link" value="${esc(x.link || '')}" placeholder="https://github.com/…/pull/22 or #/progress"></label>
      ${it ? '<button class="btn sm danger" id="q-del" style="align-self:flex-start">Remove</button>' : ''}
    </div>`,
    {
      okLabel: it ? 'Save' : 'Add',
      onOk: async () => {
        const kind = $('#qk .on', m.el).dataset.k;
        const due = $('#q-due', m.el).value;
        const act = $('#q-act', m.el)?.value;
        await api('queue/save', {
          body: {
            id: it?.id,
            kind,
            ...(project ? { project } : {}),
            title: $('#q-title', m.el).value,
            due: due ? new Date(due).toISOString() : null,
            repeat: $('#q-rep', m.el).value,
            priority: $('#q-pri', m.el).value,
            notes: $('#q-notes', m.el).value,
            link: $('#q-link', m.el).value,
            checklist: $('#q-items', m.el)
              .value.split('\n')
              .map((l) => l.trim())
              .filter(Boolean)
              .map((l) => ({ text: l.replace(/^\[x\]\s*/i, ''), done: /^\[x\]/i.test(l) })),
            ...(kind === 'workflow'
              ? {
                  workflow: {
                    action: act,
                    repo: $('#q-repo', m.el).value,
                    label: q.workflows.find((w) => w.action === act)?.label
                  }
                }
              : {})
          }
        });
        toast(it ? 'Saved' : 'Added to your queue');
        done();
      }
    }
  );
  if (x.workflow?.repo && $('#q-repo', m.el)) $('#q-repo', m.el).value = x.workflow.repo;
  $$('#qk button', m.el).forEach(
    (b) =>
      (b.onclick = () => {
        $$('#qk button', m.el).forEach((y) => y.classList.toggle('on', y === b));
        $('#q-wf', m.el).hidden = b.dataset.k !== 'workflow';
        $('#q-cl', m.el).hidden = b.dataset.k !== 'checklist';
      })
  );
  if ($('#q-del', m.el))
    $('#q-del', m.el).onclick = async () => {
      await api('queue/remove', { body: { id: it.id } });
      m.close();
      toast('Removed');
      done();
    };
}

ROUTES.queue = async (view) => {
  setTitle(
    'My queue',
    'Your work, checklists, reminders and scheduled workflows, plus what GitHub and the kit say needs you'
  );
  view.innerHTML = '<div class="card card-pad"><div class="skeleton"></div><div class="skeleton mt"></div></div>';
  const [q, prs] = await Promise.all([api('queue'), api('prs?state=open').catch(() => ({ items: [] }))]);
  S.queue = q;
  const me = prs.login || '';
  const askedMe = (prs.items || []).filter((p) => me && p.reviewers.includes(me));
  const mine = (prs.items || []).filter((p) => me && p.author === me);
  const crit = latestReviews(S.data).filter((r) => (r.latest.counts?.Critical || 0) + (r.latest.counts?.High || 0) > 0);
  const now = Date.now();
  const open = q.items.filter((i) => !i.done);
  const overdue = open.filter((i) => i.due && Date.parse(i.due) < now);
  const today = open.filter((i) => i.due && Date.parse(i.due) >= now && Date.parse(i.due) < now + 864e5);
  const later = open.filter((i) => !overdue.includes(i) && !today.includes(i));
  const section = (title, list, empty) =>
    `<div class="card mb"><div class="card-head"><h2>${title}</h2><span class="muted small">${list.length}</span></div>${list.length ? list.map(queueRow).join('') : `<div class="card-pad muted small">${empty}</div>`}</div>`;
  const auto = (title, rows) =>
    `<div class="card mb"><div class="card-head"><h2>${title}</h2><span class="muted small">${rows.length}</span></div>${rows.length ? rows.join('') : '<div class="card-pad muted small">Nothing.</div>'}</div>`;
  const prRow = (p) =>
    `<div class="list-item" style="cursor:default"><div class="grow"><b>#${p.number}</b> ${esc(p.title)}<div class="muted small">${esc(p.repo)} · ${esc(p.author)} · updated ${ago(p.updated)}${p.review ? ` · kit score ${p.review.score ?? '–'}` : ''}</div></div><button class="btn sm" data-qadd="${esc(`Review PR #${p.number} (${p.repo})`)}" data-qlink="${esc(p.url)}">${icon('plus')} Queue</button><button class="btn sm primary" data-prrev="${esc(p.repo)}|${esc(p.url)}">${icon('spark')} Review</button></div>`;
  view.innerHTML = `
    <div class="row mb"><button class="btn primary" id="q-add">${icon('plus')} Add</button><button class="btn" id="q-add-wf">${icon('clock')} Schedule a workflow</button><button class="btn" id="q-add-cl">${icon('queue')} New checklist</button><span class="spacer"></span>
      <span class="muted small">Reminders pop up while the dashboard is open${'Notification' in window && Notification.permission !== 'granted' ? ' · <a href="#" id="q-notif">also as desktop notifications</a>' : ''}</span></div>
    <div class="grid g2" style="align-items:start">
      <div>${section('Overdue', overdue, 'Nothing overdue.')}${section('Today', today, 'Nothing due today.')}${section('Later and no date', later, 'Add a task, checklist, reminder or workflow.')}
        ${
          q.items.some((i) => i.done)
            ? `<details class="card card-pad"><summary class="muted small">Done (${q.items.filter((i) => i.done).length})</summary>${q.items
                .filter((i) => i.done)
                .slice(0, 30)
                .map(queueRow)
                .join('')}</details>`
            : ''
        }</div>
      <div>
        ${me ? auto(`Review asked from you (${esc(me)})`, askedMe.map(prRow)) : `<div class="notice mb">${icon('info')}<div>Connect GitHub to see the PRs waiting for you.</div></div>`}
        ${me ? auto('Your open PRs', mine.map(prRow)) : ''}
        ${auto(
          'Reviews with Critical / High open',
          crit.slice(0, 8).map((r) => reviewListItem(r))
        )}
        ${S.data.ideas ? `<div class="card mb card-pad row">${icon('idea', 'style="width:18px;height:18px"')} <b>${plural(S.data.ideas, 'rule idea')}</b> waiting <span class="spacer"></span><a class="btn sm" href="#/ideas">Look at them</a></div>` : ''}
      </div>
    </div>`;
  const again = () => ROUTES.queue(view);
  bindQueueRows(view, again);
  bindReviewLinks(view);
  $('#q-add', view).onclick = () => editQueueItem(null, again);
  $('#q-add-wf', view).onclick = () => editQueueItem(null, again, 'workflow');
  $('#q-add-cl', view).onclick = () => editQueueItem(null, again, 'checklist');
  if ($('#q-notif', view))
    $('#q-notif', view).onclick = (e) => (e.preventDefault(), Notification.requestPermission().then(() => again()));
  $$('[data-qadd]', view).forEach(
    (b) =>
      (b.onclick = async () => (
        await api('queue/save', { body: { title: b.dataset.qadd, link: b.dataset.qlink, kind: 'task' } }),
        toast('Added to your queue'),
        again()
      ))
  );
  $$('[data-prrev]', view).forEach((b) => {
    const [repo, url] = b.dataset.prrev.split('|');
    b.onclick = () => openReviewActions({ repo, prUrl: url });
  });
};

// Reminders: a toast (and a desktop notification when allowed) when an item comes due, while the page is open.
const reminded = new Set();
async function checkReminders() {
  try {
    const q = await api('queue');
    S.queue = q;
    const now = Date.now();
    const due = q.items.filter((i) => !i.done && i.due && Date.parse(i.due) <= now && i.kind !== 'workflow');
    S.data.queueDue = due.length;
    for (const i of due) {
      const key = `${i.id}@${i.due}`;
      if (reminded.has(key)) continue;
      reminded.add(key);
      toast(`Due: ${i.title}`, { label: 'My queue', run: () => (location.hash = '#/queue') });
      if ('Notification' in window && Notification.permission === 'granted')
        new Notification('Spidy AI Kit: due now', { body: i.title });
    }
    renderNav((location.hash.replace(/^#\/?/, '').split('/')[0] || 'home').replace(/^review$/, 'reviews'));
  } catch {
    /* server busy or stopped */
  }
}

// ----- Feedback points ---------------------------------------------------------------------------------------------

const PRIO_CHIP = { High: 'bad', Medium: 'warn', Low: 'outline' };
const SRC_LABEL = {
  person: 'person',
  codeant: 'CodeAnt',
  copilot: 'Copilot',
  coderabbit: 'CodeRabbit',
  sonar: 'Sonar',
  codacy: 'Codacy',
  'github-actions': 'GitHub Actions',
  bot: 'bot'
};
let pointFilter = { prio: 'all', src: 'all', kind: 'feedback', q: '', repo: '', pr: '', state: 'open' };
function pointsHtml(points, { showPr = true } = {}) {
  const f = pointFilter;
  const list = points.filter(
    (p) =>
      (f.prio === 'all' || p.priority === f.prio) &&
      (f.src === 'all' || (f.src === 'people' ? p.source === 'person' : p.source !== 'person')) &&
      (f.kind === 'all' || (f.kind === 'feedback' ? p.kind !== 'summary' : p.kind === f.kind)) &&
      (!f.q || `${p.body} ${p.path || ''} ${p.author}`.toLowerCase().includes(f.q.toLowerCase()))
  );
  return {
    count: list.length,
    html: list.length
      ? list
          .map(
            (p, i) => `<div class="point" data-pi="${points.indexOf(p)}">
        <div class="row small" style="gap:6px"><span class="chip ${PRIO_CHIP[p.priority]}">${p.priority}</span><span class="chip outline">${esc(SRC_LABEL[p.source] || p.source)}</span><b>${esc(p.author)}</b>
          ${showPr ? `<a href="${esc(p.prUrl || p.url)}" target="_blank" rel="noopener" class="faint">${esc(p.repo)} #${p.pr}</a>` : ''}
          ${p.path ? `<span class="mono faint">${esc(p.path)}${p.line ? `:${p.line}` : ''}</span>` : `<span class="faint">${esc(p.kind)}</span>`}
          ${p.outdated ? '<span class="chip">outdated</span>' : ''}${p.replies ? `<span class="faint">${plural(p.replies, 'reply', 'replies')}${p.lastReplyBy ? ` · last ${esc(p.lastReplyBy)}` : ''}</span>` : ''}<span class="spacer"></span><span class="faint">${ago(p.at)}</span></div>
        <div class="point-body">${esc(
          String(p.body)
            .replace(/\*\*/g, '')
            .replace(/^#{1,4}\s*/gm, '')
        )}</div>
        <div class="row" style="gap:6px;margin-top:6px"><button class="btn sm" data-pidea>${icon('idea')} Save as rule idea</button><button class="btn sm" data-pcheck title="Claude checks whether the comment is valid and how to fix it (read-only)">${icon('spark')} Is it valid?</button><a class="btn sm ghost" href="${esc(p.url)}" target="_blank" rel="noopener">${icon('ext')} GitHub</a></div>
      </div>`
          )
          .join('')
      : '<div class="card-pad muted small">No feedback points match.</div>'
  };
}
function pointFilters({ prio = true } = {}) {
  const f = pointFilter;
  const seg = (key, opts) =>
    `<div class="seg" data-pf="${key}">${opts.map(([v, l]) => `<button class="${f[key] === v ? 'on' : ''}" data-v="${v}">${l}</button>`).join('')}</div>`;
  return `<div class="row" style="gap:8px;flex-wrap:wrap">${
    prio
      ? seg('prio', [
          ['all', 'All'],
          ['High', 'High'],
          ['Medium', 'Medium'],
          ['Low', 'Low']
        ])
      : ''
  }${seg('src', [
    ['all', 'Everyone'],
    ['people', 'People'],
    ['bots', 'Review bots']
  ])}${seg('kind', [
    ['feedback', 'Comments'],
    ['inline', 'Inline only'],
    ['summary', 'Bot summaries'],
    ['all', 'All']
  ])}<div class="search">${icon('search')}<input id="pf-q" placeholder="Search text, file or person" value="${esc(f.q)}"></div></div>`;
}
function bindPoints(root, points, redraw) {
  $$('[data-pf]', root).forEach((g) =>
    $$('button', g).forEach((b) => (b.onclick = () => ((pointFilter[g.dataset.pf] = b.dataset.v), redraw())))
  );
  if ($('#pf-q', root))
    $('#pf-q', root).oninput = (e) => (
      (pointFilter.q = e.target.value),
      clearTimeout(bindPoints.t),
      (bindPoints.t = setTimeout(() => redraw(true), 250))
    );
  $$('[data-pi]', root).forEach((el) => {
    const p = points[Number(el.dataset.pi)];
    $('[data-pidea]', el).onclick = () =>
      openRuleIdea({
        title: String(p.body).split('\n')[0].slice(0, 160),
        problem: `${p.path ? `${p.path}${p.line ? `:${p.line}` : ''}: ` : ''}${String(p.body).slice(0, 900)}`,
        source: SRC_LABEL[p.source] || p.source,
        url: p.url
      });
    $('[data-pcheck]', el).onclick = () =>
      openAsk(
        p.repo,
        `A reviewer (${p.author}, ${SRC_LABEL[p.source] || p.source}) left this comment on pull request ${p.prUrl || `#${p.pr}`}${p.path ? ` at ${p.path}${p.line ? `:${p.line}` : ''}` : ''}:\n\n${String(p.body).slice(0, 1500)}\n\nIs it valid on the PR's current code? Answer VALID / STALE / WRONG / FALSE POSITIVE with the evidence (quote the line), the fix if valid, and whether a kit rule already covers it (name the rule id) or a new rule is worth adding. Use the kit scripts and gh read-only commands; do not post anything.`
      );
  });
}
/** "Save as rule idea", pre-filled (also used from feedback points). */
function openRuleIdea({ title = '', problem = '', source = '', url = '' }) {
  const m = modal(
    'Save as a rule idea',
    `<div class="stack"><label class="field">Rule in one line<input id="ri-t" value="${esc(title)}"></label>
      <label class="field">What goes wrong, with an example<textarea id="ri-p" rows="5">${esc(problem)}</textarea></label>
      <span class="help">It waits on Rule ideas. <b>Approve → kit rule</b> there turns it into a rule for every future review (after your yes).</span></div>`,
    {
      okLabel: 'Save idea',
      onOk: async () => (
        await api('ideas/add', {
          body: {
            title: $('#ri-t', m.el).value,
            problem: `${$('#ri-p', m.el).value}${source ? ` (raised by ${source})` : ''}`,
            source: 'review-comment',
            url
          }
        }),
        toast('Saved on Rule ideas'),
        load(true)
      )
    }
  );
}

function openPrPoints(pr) {
  const m = modal(`Feedback on #${pr.number}`, '<div id="pp"><div class="skeleton"></div></div>', { foot: false });
  api(`pr-comments?repo=${encodeURIComponent(pr.repo)}&n=${pr.number}`)
    .then((d) => {
      if (d.error) return ($('#pp', m.el).innerHTML = `<div class="notice bad">${esc(d.error)}</div>`);
      const points = d.points.map((p) => ({ ...p, prUrl: pr.url }));
      const redraw = () => {
        const r = pointsHtml(points, { showPr: false });
        $('#pp', m.el).innerHTML =
          `${pointFilters()}<div class="muted small mt">${plural(r.count, 'point')} · High ${d.counts.High} · Medium ${d.counts.Medium} · Low ${d.counts.Low}</div><div class="mt">${r.html}</div>`;
        bindPoints(m.el, points, redraw);
      };
      redraw();
    })
    .catch((e) => ($('#pp', m.el).innerHTML = `<div class="notice bad">${esc(e.message)}</div>`));
}

// ----- Rules & checklist -------------------------------------------------------------------------------------------

let rulesTab = 'local';
let rulesQuery = '';

function editLocalRule(c, rule, done, preset = null) {
  const r = rule || preset || { lens: 'general', gate: 'Recommended' };
  const m = modal(
    rule ? `Edit ${rule.id}` : preset?.replaces ? `Change ${preset.replaces} for me` : 'New local rule',
    `<div class="stack">
      ${preset?.replaces ? `<div class="notice no-x small">${icon('info')}<div>Your rule is checked <b>instead of</b> the kit's ${esc(preset.replaces)} on this machine. The kit's own file is not changed.</div></div>` : ''}
      <div class="grid g2"><label class="field">Applies to<select id="lr-lens" ${rule ? 'disabled' : ''}>${Object.entries(
        c.lenses
      )
        .map(([k, l]) => `<option value="${k}" ${r.lens === k ? 'selected' : ''}>${esc(l)}</option>`)
        .join('')}</select><span class="help">The review loads it only for PRs of that kind.</span></label>
      <label class="field">Gate<select id="lr-gate">${c.gates.map((g) => `<option ${(r.gate || 'Recommended') === g ? 'selected' : ''}>${g}</option>`).join('')}</select><span class="help">Mandatory blocks the merge recommendation; Optional is a hint.</span></label></div>
      <label class="field">Check (short)<input id="lr-check" value="${esc(r.check || '')}" placeholder="For example: Every new spec has a test-case ID"></label>
      <label class="field">Flag when<textarea id="lr-flag" rows="3" placeholder="When it is a problem, so the reviewer can prove it on a changed line">${esc(String(r.flag || '').replace(/^Replaces [\w.-]+\.\s*/, ''))}</textarea></label>
    </div>`,
    {
      okLabel: rule ? 'Save' : 'Add rule',
      onOk: async () => {
        const body = {
          lens: $('#lr-lens', m.el).value,
          gate: $('#lr-gate', m.el).value,
          check: $('#lr-check', m.el).value,
          flag: $('#lr-flag', m.el).value,
          replaces: preset?.replaces || (/^Replaces ([\w.-]+)\./.exec(rule?.flag || '')?.[1] ?? '')
        };
        const x = rule
          ? await api('rules/local/update', { body: { ...body, id: rule.id } })
          : await api('rules/local/add', { body });
        toast(rule ? 'Saved' : `Added ${x.rule.id}: used in your next review`);
        done();
      }
    }
  );
}

// ----- Module progress ---------------------------------------------------------------------------------------------

let progQuery = '';
let progStatus = 'all';
let progRefreshedAt = 0;
const progGroupKey = (m) =>
  m.source === 'sheet' ? `file:${m.sourceFile || ''}` : m.source === 'tests' ? `tests:${m.repo || ''}` : 'manual';
const progGroupLabel = (k) =>
  k === 'manual'
    ? 'Added by hand'
    : k === 'file:'
      ? 'Imported earlier (file name not recorded)'
      : k.startsWith('tests:')
        ? `Test folders · ${k.slice(6)}`
        : k.slice(5);
const progClosed = new Set();
/** Second line of a module row (HTML): repo (not for test-folder rows, the group names it), spec files, where pass / fail come from. */
const progSub = (m) =>
  [
    m.repo && m.source !== 'tests' ? esc(m.repo) : '',
    m.specFiles ? plural(m.specFiles, 'spec file') : '',
    // No source recorded: "not run yet" only when there are no results either (rows synced before the source was kept
    // have counts but no source until the next sync).
    m.source === 'tests'
      ? m.resultsFrom
        ? `<span title="${esc(dateStr(m.resultsAt))}">${m.resultsFrom === 'run-history' ? 'Run history' : '/qa triage'} ${esc(ago(m.resultsAt))}</span>`
        : m.passed || m.failed || m.blocked
          ? ''
          : 'not run yet'
      : ''
  ]
    .filter(Boolean)
    .join(' · ');
// Module progress look (scoped to .mp-root, so no other screen changes): softer cards, pill filters, quiet table head.
const MP_STYLE = `
.mp-root{--mp-sh:0 1px 2px rgba(16,24,40,.04),0 8px 24px rgba(16,24,40,.06)}
.mp-root .card{border-radius:16px;box-shadow:var(--mp-sh)}
.mp-root .stat{padding:16px 18px}
.mp-root .stat .label{display:flex;align-items:center;gap:7px}
.mp-root .g6>.stat:nth-child(3) .label::before,.mp-root .g6>.stat:nth-child(4) .label::before{content:'';width:8px;height:8px;border-radius:2px;background:var(--ok)}
.mp-root .g6>.stat:nth-child(4) .label::before{background:var(--bad)}
.mp-root .stat .value{font-size:28px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1.25}
.mp-root .g6>.stat:nth-child(5) .value::after{content:'';display:block;height:6px;margin:8px 0 2px;border-radius:999px;background:linear-gradient(var(--ok),var(--ok)) 0 0/var(--mp-rate,0%) 100% no-repeat,var(--panel-2)}
.mp-root .g6[data-overdue] >.stat:nth-child(6) .value{color:var(--bad)}
.mp-root .g6[data-overdue] >.stat:nth-child(6) .label::before{content:'';width:8px;height:8px;border-radius:2px;background:var(--bad)}
.mp-root .mp-sync{display:flex;align-items:center;gap:6px;margin-top:-6px}
.mp-root .mp-sync svg{width:13px;height:13px;flex:none}
.mp-root h2{letter-spacing:-.01em}
.mp-root .pbar{gap:2px;height:8px;border-radius:999px}
.mp-root .pbar i:empty[style*="width:0%"]{display:none}
.mp-root .donut{flex-wrap:nowrap;gap:24px;margin-top:4px}
.mp-root .donut svg{flex:none}
.mp-root .donut circle{stroke-width:14}
.mp-root .donut .legend{display:grid;gap:8px;flex:1;min-width:0}
.mp-root .donut .legend div{display:grid;grid-template-columns:10px 1fr auto;gap:9px;font-size:13px;color:var(--text)}
.mp-root .donut .legend b{padding-left:0;font-variant-numeric:tabular-nums}
.mp-root .mod-bars{gap:10px}
.mp-root .mod-bar{font-size:13px;grid-template-columns:minmax(110px,200px) 1fr 64px;gap:12px}
.mp-root .mod-bar .num{font-variant-numeric:tabular-nums}
.mp-root .legend i[style*="panel-2"]{box-shadow:inset 0 0 0 1px var(--line)}
.mp-root table.mods td.num{font-variant-numeric:tabular-nums}
.mp-root .grp-row td{background:color-mix(in srgb,var(--panel-2) 60%,var(--panel))}
.mp-root .card-head{padding:14px 18px;flex-wrap:wrap}
.mp-root .card-head .seg{border:0;border-radius:0;overflow:visible;display:flex;flex-wrap:wrap;gap:6px}
.mp-root .card-head .seg button{border:1px solid var(--line);border-radius:999px;padding:5px 12px;font-size:12.5px;font-weight:500;background:var(--panel)}
.mp-root .card-head .seg button+button{border-left:1px solid var(--line)}
.mp-root .card-head .seg button .faint{color:inherit;opacity:.7}
.mp-root .card-head .seg button:hover{background:var(--panel-2)}
.mp-root .card-head .seg button.on{background:var(--text);border-color:var(--text);color:var(--panel);font-weight:600}
.mp-root .search input{border-radius:10px;background:var(--panel-2)}
.mp-root table.mods th{font-size:11.5px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:var(--faint)}
.mp-root table.mods td{padding-top:12px;padding-bottom:12px}
.mp-root table.mods tbody tr.click:hover td{background:var(--panel-2)}
.mp-root .grp-row td{font-size:13px}
.mp-root .chip.st{border:0;padding:2px 10px 2px 8px;gap:6px}
.mp-root .chip.st::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}
.mp-root details.card>summary{cursor:pointer;font-weight:600;color:var(--text);font-size:14px}
.mp-root .legend i{border-radius:3px}
`;
ROUTES.progress = async (view) => {
  setTitle(
    'Module progress',
    'Modules, test cases, pass / fail and status: from your sheet, by hand, or from the test folders. Local, no AI'
  );
  if (!document.getElementById('mp-style')) {
    const st = document.createElement('style');
    st.id = 'mp-style';
    st.textContent = MP_STYLE;
    document.head.append(st);
  }
  const d = await api('progress');
  const s = d.summary;
  const today = new Date().toISOString().slice(0, 10);
  const list = d.modules.filter(
    (m) =>
      (progStatus === 'all' || m.status === progStatus) &&
      (!progQuery ||
        `${m.name} ${m.owner} ${m.repo || ''} ${m.sourceFile || ''}`.toLowerCase().includes(progQuery.toLowerCase()))
  );
  const order = [
    ...d.sheets.map((x) => `file:${x.file}`),
    'file:',
    ...S.data.repos.map((r) => `tests:${r.name}`),
    'manual'
  ];
  const byGroup = new Map();
  for (const m of list) {
    const k = progGroupKey(m);
    if (!byGroup.has(k)) byGroup.set(k, []);
    byGroup.get(k).push(m);
  }
  const groups = [...byGroup].sort((a, b) => (order.indexOf(a[0]) + 1 || 999) - (order.indexOf(b[0]) + 1 || 999));
  const unused = d.sheets.filter((x) => !d.modules.some((m) => progGroupKey(m) === `file:${x.file}`));
  const plan = d.modules.some((m) => m.owner || m.start || m.due);
  const cols = plan ? 9 : 7;
  view.innerHTML = `<div class="mp-root">
    <div class="row mb"><button class="btn primary" id="pg-add">${icon('plus')} Add module</button><button class="btn" id="pg-import">${icon('upload')} Import Excel / CSV</button><button class="btn" id="pg-tests">${icon('test')} From test folders</button>
      <span class="spacer"></span>
      <button class="btn" id="pg-pdf" ${d.modules.length ? '' : 'disabled'}>${icon('download')} PDF report</button>${d.modules.length || d.sheets.length ? `<button class="btn ghost" id="pg-reset" title="Remove every module, sheet and the history">${icon('trash')} Start again</button>` : ''}</div>
    <div class="faint small mb mp-sync">${icon('refresh')}<span>${d.syncedAt ? `Synced ${ago(d.syncedAt)} · ${esc(d.syncedFrom || '')}` : 'Not synced yet'}${d.refreshedAt ? ` · results refreshed ${ago(d.refreshedAt)}` : ''}${d.updatedAt ? ` · updated ${ago(d.updatedAt)}` : ''}</span></div>
    ${
      d.modules.length
        ? `
    <div class="grid g6 mb" style="--mp-rate:${s.passRate || 0}%"${s.overdue ? ' data-overdue' : ''}>${stat('Modules', s.modules, `${s.done} done or merged`)}${stat('Test cases', s.total, `${Math.max(0, s.total - s.passed - s.failed - s.blocked)} not run`)}${stat('Passed', s.passed, `${pct(s.passed, s.total)}% of all`)}${stat('Failed', s.failed, s.failed ? 'to fix or triage' : 'none')}${stat('Pass rate', s.passRate === null ? '–' : `${s.passRate}%`, 'passed / (passed + failed)')}${stat('Overdue', s.overdue, 'due date passed, not done')}</div>
    <div class="grid g2 mb" style="grid-template-columns:minmax(280px,1fr) 2fr">
      <div class="card card-pad"><h2 style="margin:0 0 10px">Status</h2>${donut(d.statuses.map((st) => ({ label: st, value: s.byStatus[st] || 0, color: STATUS_COLOR[st] })))}</div>
      <div class="card card-pad"><h2 style="margin:0 0 10px">Pass / fail per module</h2><div class="mod-bars">${d.modules
        .slice(0, 14)
        .map(
          (m) =>
            `<div class="mod-bar"><span class="ellipsis" title="${esc(m.name)}">${esc(m.name)}</span>${passBar(m)}<span class="faint small num">${m.passed}/${m.total}</span></div>`
        )
        .join(
          ''
        )}</div>${d.modules.length > 14 ? `<div class="faint small" style="margin-top:6px">+${d.modules.length - 14} more in the table below</div>` : ''}<div class="legend row small" style="margin-top:8px;gap:12px"><div><i style="background:var(--ok)"></i>passed</div><div><i style="background:var(--bad)"></i>failed</div><div><i style="background:var(--warn)"></i>blocked / flaky</div><div><i style="background:var(--panel-2)"></i>not run</div></div></div>
    </div>
    <div class="card"><div class="card-head"><div class="seg">${['all', ...d.statuses].map((x) => `<button class="${progStatus === x ? 'on' : ''}" data-ps="${esc(x)}">${x === 'all' ? 'All' : esc(x)} <span class="faint">${x === 'all' ? d.modules.length : s.byStatus[x] || 0}</span></button>`).join('')}</div><span class="spacer"></span><div class="search">${icon('search')}<input id="pg-q" placeholder="Search module, owner, repo" value="${esc(progQuery)}"></div></div>
      <table class="mods"><thead><tr><th>Module</th><th>Status</th><th style="width:150px">Pass / fail</th><th class="num">Total</th><th class="num">Passed</th><th class="num">Failed</th>${plan ? '<th>Owner</th><th>Start → due</th>' : ''}<th></th></tr></thead><tbody>${
        groups
          .map(([k, ms]) => {
            const shut = progClosed.has(k);
            const sh = k.startsWith('file:') ? d.sheets.find((x) => `file:${x.file}` === k) : null;
            return `<tr class="grp-row" data-grp="${esc(k)}"><td colspan="${cols}"><div class="row" style="gap:8px"><span class="grp-caret">${shut ? '▸' : '▾'}</span>${icon(k.startsWith('file:') ? 'docs' : k.startsWith('tests:') ? 'test' : 'edit', 'style="width:15px"')}<b>${esc(progGroupLabel(k))}</b><span class="faint small">${plural(ms.length, 'module')} · ${ms.reduce((a, m) => a + m.passed, 0)}/${ms.reduce((a, m) => a + m.total, 0)} passed${sh ? ` · imported ${ago(sh.at)}` : ''}</span><span class="spacer"></span>${sh ? `<button class="btn sm" data-sheet="${esc(sh.id)}">${icon('edit')} Manage</button>` : ''}<button class="btn sm ghost" data-grp-del="${esc(k)}" title="Remove these ${ms.length} modules">${icon('trash')}</button></div></td></tr>${
              shut
                ? ''
                : ms
                    .map(
                      (
                        m
                      ) => `<tr class="click" data-mod="${esc(m.id)}"><td><b>${esc(m.name)}</b>${progSub(m) ? `<div class="faint small">${progSub(m)}</div>` : ''}</td><td>${statusChip(m.status)}</td><td>${passBar(m)}</td><td class="num">${m.total}</td><td class="num">${m.passed}</td><td class="num">${m.failed ? `<b style="color:var(--bad)">${m.failed}</b>` : 0}</td>${
                        plan
                          ? `<td>${esc(m.owner || '')}</td>
          <td class="small">${esc(m.start || '')}${m.start || m.due ? ' → ' : ''}${m.due ? `<span style="${m.due < today && !['Done', 'Merged'].includes(m.status) ? 'color:var(--bad);font-weight:600' : ''}">${esc(m.due)}</span>` : ''}</td>`
                          : ''
                      }
          <td class="num small faint">${(m.comments || []).length ? `${icon('chat', 'style="width:13px;vertical-align:-2px"')} ${m.comments.length}` : ''} ${(m.attachments || []).length ? `${icon('paperclip', 'style="width:13px;vertical-align:-2px"')} ${m.attachments.length}` : ''}</td></tr>`
                    )
                    .join('')
            }`;
          })
          .join('') || `<tr><td colspan="${cols}" class="muted">No module matches.</td></tr>`
      }</tbody></table></div>
    ${unused.length ? `<div class="card mt"><div class="card-head"><h2>Imported, no modules yet</h2><span class="muted small">open Manage → Change the import to pick the columns</span></div>${unused.map((sh) => `<div class="list-item" style="cursor:default"><div class="grow"><b>${esc(sh.file)}</b><div class="faint small">${esc(sh.sheets.map((x) => `${x.name} (${x.rows.length} rows)`).join(' · '))} · ${ago(sh.at)}</div></div><button class="btn sm" data-sheet="${esc(sh.id)}">${icon('edit')} Manage</button></div>`).join('')}</div>` : ''}
    ${
      d.log.length
        ? `<details class="card card-pad mt"><summary class="muted small">History (${d.log.length})</summary>${d.log
            .slice(0, 40)
            .map((l) => `<div class="small"><span class="faint">${esc(dateStr(l.at))}</span> ${esc(l.what)}</div>`)
            .join('')}</details>`
        : ''
    }`
        : `${unused.length ? `<div class="card mb"><div class="card-head"><h2>Imported, no modules yet</h2><span class="muted small">open Manage → Change the import to pick the columns</span></div>${unused.map((sh) => `<div class="list-item" style="cursor:default"><div class="grow"><b>${esc(sh.file)}</b><div class="faint small">${esc(sh.sheets.map((x) => `${x.name} (${x.rows.length} rows)`).join(' · '))} · ${ago(sh.at)}</div></div><button class="btn sm" data-sheet="${esc(sh.id)}">${icon('edit')} Manage</button></div>`).join('')}</div>` : ''}<div class="card">${emptyState('chart', 'Track your modules here', "Import the project plan or test plan sheet (Excel / CSV): module, test cases, passed, failed, status, owner, dates. Or add modules by hand, or read them from a repo's tests/ folders and its last test run.", '<button class="btn primary" id="pg-import2">Import a sheet</button> <button class="btn" id="pg-tests2">From test folders</button>')}</div>`
    }</div>`;
  const again = () => ROUTES.progress(view);
  // Results refresh on their own: modules read from test folders get the newest Run history / triage results when the
  // screen opens (at most every 30 s). No module is added; owner, dates, comments and a status a person set stay.
  if (
    d.modules.some((m) => m.repo && (m.source === 'tests' || m.resultsFrom)) &&
    Date.now() - progRefreshedAt > 30000
  ) {
    progRefreshedAt = Date.now();
    api('progress/refresh', { body: {} })
      .then((r) => {
        if (!r?.changed?.length || !view.isConnected || !view.querySelector('.mp-root')) return;
        toast(`Results refreshed: ${r.changed.join(', ')}`);
        again();
      })
      .catch(() => {});
  }
  $('#pg-add', view).onclick = () => editModule(d, null, again);
  for (const id of ['#pg-import', '#pg-import2']) if ($(id, view)) $(id, view).onclick = () => importProgress(again);
  for (const id of ['#pg-tests', '#pg-tests2'])
    if ($(id, view))
      $(id, view).onclick = () => {
        const m = modal(
          'Read modules from test folders',
          `<div class="stack"><label class="field">Repo${repoPicker('pt-r')}</label><p class="muted small" style="margin:0">Each folder under <code>tests/</code> (or <code>e2e/</code>, <code>specs/</code>) becomes a module, and so does each module <b>Run history</b> records (any framework, also from a JUnit report); the total is every TC the module is known to have (tests in its specs, TCs recorded or in its imported test-case sheet), passed / failed come from the newer of the last <b>/qa triage</b> run and, for modules recorded there, <b>Run history</b> (latest result per TC, left-out runs not counted; flaky counts as blocked). Modules you already have are updated, their comments and files kept; their status too, except a <i>Done</i> module with failures goes back to its computed status. After this, their results refresh on their own whenever Module progress opens.</p></div>`,
          {
            okLabel: 'Read them',
            onOk: async () => {
              const r = await api('progress/sync-tests', { body: { repo: $('#pt-r', m.el).value } });
              toast(
                `${r.added} added, ${r.updated} updated${r.recordedOnly?.length ? ` · from Run history only: ${r.recordedOnly.join(', ')}` : ''}${r.fromHistory?.length ? ` · results from Run history for ${r.fromHistory.join(', ')}` : ''}${r.lastRun || r.fromHistory?.length ? '' : ' (no test run yet: record a run or run /qa triage for pass / fail)'}`
              );
              again();
            }
          }
        );
      };
  if ($('#pg-pdf', view))
    $('#pg-pdf', view).onclick = async () => {
      try {
        const r = await api('progress/pdf', { body: {} });
        const href = (n, dl) => `/api/doc?source=progress&p=${encodeURIComponent(n)}${dl ? '&download=1' : ''}`;
        modal(
          'Progress report',
          `<div class="stack"><p style="margin:0">${r.pdf ? 'The PDF is ready.' : 'No browser for PDF printing was found next to your repos, so the report is a web page: open it and print it as PDF (Ctrl+P → Save as PDF).'}</p><div class="row">${r.pdf ? `<a class="btn primary" href="${href(r.pdf, true)}">${icon('download')} Download PDF</a><a class="btn" href="${href(r.pdf)}" target="_blank">Open PDF</a>` : ''}<a class="btn ${r.pdf ? '' : 'primary'}" href="${href(r.html)}" target="_blank">Open the web report</a></div><span class="help">Saved under Docs & reports too.</span></div>`,
          { foot: false, narrow: true }
        );
      } catch (e) {
        toast(e.message);
      }
    };
  $$('[data-ps]', view).forEach((b) => (b.onclick = () => ((progStatus = b.dataset.ps), again())));
  if ($('#pg-q', view))
    $('#pg-q', view).oninput = (e) => {
      progQuery = e.target.value;
      clearTimeout(again.t);
      again.t = setTimeout(
        async () => (
          await again(),
          $('#pg-q', view)?.focus(),
          $('#pg-q', view)?.setSelectionRange(progQuery.length, progQuery.length)
        ),
        300
      );
    };
  $$('[data-mod]', view).forEach(
    (row) =>
      (row.onclick = () =>
        openModule(
          d,
          d.modules.find((m) => m.id === row.dataset.mod),
          again
        ))
  );
  $$('[data-sheet]', view).forEach(
    (b) =>
      (b.onclick = (e) => (
        e.stopPropagation(),
        manageSheet(
          d.sheets.find((x) => x.id === b.dataset.sheet),
          again
        )
      ))
  );
  $$('[data-grp]', view).forEach(
    (r) =>
      (r.onclick = () => (
        progClosed.has(r.dataset.grp) ? progClosed.delete(r.dataset.grp) : progClosed.add(r.dataset.grp),
        again()
      ))
  );
  $$('[data-grp-del]', view).forEach(
    (b) =>
      (b.onclick = async (e) => {
        e.stopPropagation();
        const k = b.dataset.grpDel;
        const n = d.modules.filter((m) => progGroupKey(m) === k).length;
        if (
          !confirm(
            `Remove the ${n} module${n === 1 ? '' : 's'} in "${progGroupLabel(k)}"? Their comments and status go too.${k.startsWith('file:') ? ' The imported file is forgotten as well.' : ''}`
          )
        )
          return;
        try {
          const r = await api('progress/group/remove', { body: { key: k, confirmed: true } });
          toast(`${plural(r.removed, 'module')} removed`);
          again();
        } catch (err) {
          toast(err.message);
        }
      })
  );
  if ($('#pg-reset', view))
    $('#pg-reset', view).onclick = async () => {
      if (
        !confirm(
          'Start again? Every module, imported sheet and the history are removed for this project. A backup of the old progress is kept.'
        )
      )
        return;
      await api('progress/reset', { body: { confirmed: true } });
      progClosed.clear();
      toast('Progress cleared');
      again();
    };
};

function editModule(d, m, done) {
  const x = m || { status: 'Not started', total: 0, passed: 0, failed: 0, blocked: 0 };
  const md = modal(
    m ? `Edit ${m.name}` : 'Add a module',
    `<div class="stack">
      <div class="grid g2"><label class="field">Module<input id="md-name" value="${esc(x.name || '')}" placeholder="For example: Location & Localization"></label><label class="field">Status<select id="md-st">${d.statuses.map((st) => `<option ${x.status === st ? 'selected' : ''}>${st}</option>`).join('')}</select></label></div>
      <div class="grid g4"><label class="field">Test cases<input type="number" min="0" id="md-total" value="${x.total || 0}"></label><label class="field">Passed<input type="number" min="0" id="md-pass" value="${x.passed || 0}"></label><label class="field">Failed<input type="number" min="0" id="md-fail" value="${x.failed || 0}"></label><label class="field">Blocked<input type="number" min="0" id="md-block" value="${x.blocked || 0}"></label></div>
      <div class="grid g3"><label class="field">Owner<input id="md-owner" value="${esc(x.owner || '')}"></label><label class="field">Start<input type="date" id="md-start" value="${esc(x.start || '')}"></label><label class="field">Due<input type="date" id="md-due" value="${esc(x.due || '')}"></label></div>
      <label class="field">Repo (optional)<select id="md-repo"><option value="">–</option>${S.data.repos.map((r) => `<option ${x.repo === r.name ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
      <label class="field">Pull requests (links, one per line)<textarea id="md-prs" rows="2">${esc((x.prs || []).join('\n'))}</textarea></label>
      <label class="field">Notes<textarea id="md-notes" rows="2">${esc(x.notes || '')}</textarea></label>
      ${m ? '<button class="btn sm danger" id="md-del" style="align-self:flex-start">Remove module</button>' : ''}
    </div>`,
    {
      okLabel: m ? 'Save' : 'Add',
      onOk: async () => {
        await api('progress/module', {
          body: {
            id: m?.id,
            name: $('#md-name', md.el).value,
            status: $('#md-st', md.el).value,
            total: $('#md-total', md.el).value,
            passed: $('#md-pass', md.el).value,
            failed: $('#md-fail', md.el).value,
            blocked: $('#md-block', md.el).value,
            owner: $('#md-owner', md.el).value,
            start: $('#md-start', md.el).value,
            due: $('#md-due', md.el).value,
            repo: $('#md-repo', md.el).value,
            prs: $('#md-prs', md.el).value,
            notes: $('#md-notes', md.el).value
          }
        });
        toast(m ? 'Saved' : 'Module added');
        done();
      }
    }
  );
  if ($('#md-del', md.el))
    $('#md-del', md.el).onclick = async () => {
      if (!confirm(`Remove ${m.name} with its comments and files?`)) return;
      await api('progress/module/remove', { body: { id: m.id, confirmed: true } });
      md.close();
      toast('Removed');
      done();
    };
}

function openModule(d, m, done) {
  const fileHref2 = (a, dl) =>
    `/api/progress/file?m=${encodeURIComponent(m.id)}&n=${encodeURIComponent(a.name)}${dl ? '&download=1' : ''}`;
  const md = modal(
    m.name,
    `<div class="stack">
      <div class="row" style="gap:10px">${statusChip(m.status)}<span class="muted small">${m.passed}/${m.total} passed · ${m.failed} failed · ${m.blocked || 0} blocked${m.owner ? ` · ${esc(m.owner)}` : ''}${m.due ? ` · due ${esc(m.due)}` : ''}</span><span class="spacer"></span><button class="btn sm" id="mo-edit">${icon('edit')} Edit</button></div>
      ${passBar(m)}
      <div class="row" style="gap:6px">${d.statuses.map((st) => `<button class="chip ${m.status === st ? 'on-chip' : 'outline'}" data-set="${esc(st)}">${esc(st)}</button>`).join('')}</div>
      ${(m.prs || []).length ? `<div class="small">${m.prs.map((u) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace('https://github.com/', ''))}</a>`).join(' · ')}</div>` : ''}
      ${m.notes ? `<div class="muted small">${esc(m.notes)}</div>` : ''}
      <div class="section-label">Attachments</div>
      <div id="mo-files">${(m.attachments || []).map((a) => `<div class="file-row">${icon('file', 'style="width:16px;color:var(--faint)"')}<span class="grow ellipsis">${esc(a.name)} <span class="faint small">${fmtK(a.size)}B · ${ago(a.at)}</span></span><a class="btn sm" href="${fileHref2(a)}" target="_blank">Open</a><a class="btn sm" href="${fileHref2(a, true)}">${icon('download')}</a><button class="btn sm ghost" data-unattach="${esc(a.name)}">${icon('x')}</button></div>`).join('') || '<div class="faint small">No files yet: add the test report, screenshots or the sheet.</div>'}</div>
      <button class="btn sm" id="mo-attach" style="align-self:flex-start">${icon('paperclip')} Attach a file</button>
      <div class="section-label">Comments</div>
      <div class="row"><input id="mo-c" placeholder="Add a comment: what changed, what blocks it, who is on it" style="flex:1"><button class="btn primary sm" id="mo-send">${icon('send')}</button></div>
      <div>${(m.comments || []).map((c) => `<div class="comment"><div class="faint small">${esc(c.by)} · ${esc(dateStr(c.at))}</div>${esc(c.text)}</div>`).join('') || '<div class="faint small">No comments yet.</div>'}</div>
    </div>`,
    { foot: false }
  );
  const reopen = async () => {
    md.close();
    const fresh = await api('progress');
    done();
    openModule(
      fresh,
      fresh.modules.find((x) => x.id === m.id),
      done
    );
  };
  $('#mo-edit', md.el).onclick = () => (md.close(), editModule(d, m, done));
  $$('[data-set]', md.el).forEach(
    (b) =>
      (b.onclick = async () => (
        await api('progress/module', { body: { id: m.id, status: b.dataset.set } }),
        toast(`${m.name}: ${b.dataset.set}`),
        reopen()
      ))
  );
  $('#mo-send', md.el).onclick = async () => {
    try {
      await api('progress/comment', { body: { id: m.id, text: $('#mo-c', md.el).value } });
      reopen();
    } catch (e) {
      toast(e.message);
    }
  };
  $('#mo-c', md.el).onkeydown = (e) => e.key === 'Enter' && $('#mo-send', md.el).click();
  $('#mo-attach', md.el).onclick = async () => {
    const f = await pickFile('.pdf,.png,.jpg,.jpeg,.gif,.webp,.csv,.xlsx,.docx,.txt,.md,.html,.json,.zip');
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) return toast(`${f.name} is larger than 15 MB`);
    try {
      await api('progress/attach', { body: { id: m.id, name: f.name, data: await b64(f) } });
      toast(`Attached ${f.name}`);
      reopen();
    } catch (e) {
      toast(e.message);
    }
  };
  $$('[data-unattach]', md.el).forEach(
    (b) =>
      (b.onclick = async () => (
        await api('progress/attach/remove', { body: { id: m.id, name: b.dataset.unattach } }),
        reopen()
      ))
  );
}

async function importProgress(done, kept = null) {
  let r = kept ? { sheet: kept } : null;
  if (!r) {
    const f = await pickFile('.xlsx,.csv,.tsv,.txt');
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) return toast('The sheet is larger than 15 MB');
    try {
      r = await api('progress/import', { body: { name: f.name, data: await b64(f) } });
    } catch (e) {
      return toast(e.message);
    }
  }
  const sh = r.sheet;
  let cur = sh.sheets[0];
  const FIELD_LABEL = {
    name: 'Module *',
    total: 'Test cases',
    passed: 'Passed',
    failed: 'Failed',
    blocked: 'Blocked / not run',
    status: 'Status',
    owner: 'Owner',
    start: 'Start date',
    due: 'Due date',
    prs: 'PR links',
    notes: 'Comments'
  };
  const m = modal(`Import ${sh.file}`, '<div class="stack"><div id="im-body"></div></div>', {
    okLabel: 'Import',
    onOk: async () => {
      const map = {};
      $$('[data-map]', m.el).forEach((s2) => s2.value !== '' && (map[s2.dataset.map] = Number(s2.value)));
      const x = await api('progress/import/apply', {
        body: {
          sheetId: sh.id,
          sheetName: cur.name,
          headerRow: Number($('#im-head', m.el).value),
          map,
          mode: $('#im-mode', m.el).value
        }
      });
      toast(`${x.added} added, ${x.updated} updated`);
      done();
    }
  });
  const draw = () => {
    const g = cur.guess;
    const headers = cur.preview[g.headerRow] || [];
    $('#im-body', m.el).innerHTML = `
      ${sh.sheets.length > 1 ? `<label class="field">Sheet<select id="im-sheet">${sh.sheets.map((x) => `<option ${x.name === cur.name ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>` : ''}
      <div class="grid g2"><label class="field">Header row<select id="im-head">${cur.preview.map((row, i) => `<option value="${i}" ${i === g.headerRow ? 'selected' : ''}>Row ${i + 1}: ${esc(row.filter(Boolean).slice(0, 4).join(' · ').slice(0, 60))}</option>`).join('')}</select></label>
      <label class="field">Modules you already have<select id="im-mode"><option value="merge">Update them, add new ones (keeps comments and files)</option><option value="replace">Replace the whole list with this sheet</option></select></label></div>
      <div class="section-label">Which column is which <span class="faint small">(guessed from the header; change any)</span></div>
      <div class="grid g3">${Object.entries(FIELD_LABEL)
        .map(
          ([k, l]) =>
            `<label class="field small">${l}<select data-map="${k}"><option value="">–</option>${headers.map((h, i) => `<option value="${i}" ${g.map[k] === i ? 'selected' : ''}>${esc(h || `Column ${i + 1}`)}</option>`).join('')}</select></label>`
        )
        .join('')}</div>
      <div class="section-label">Preview <span class="faint small">${plural(cur.rows, 'row')}</span></div>
      <div class="sheet-view"><table>${cur.preview.map((row, i) => `<tr class="${i === g.headerRow ? 'head' : ''}">${row.map((c2) => `<td>${esc(c2)}</td>`).join('')}</tr>`).join('')}</table></div>`;
    if ($('#im-sheet', m.el))
      $('#im-sheet', m.el).onchange = (e) => ((cur = sh.sheets.find((x) => x.name === e.target.value)), draw());
    $('#im-head', m.el).onchange = (e) => ((cur.guess = { ...cur.guess, headerRow: Number(e.target.value) }), draw());
  };
  draw();
}

function viewSheet(sh) {
  let i = 0;
  const m = modal(sh.file, '<div id="vs"></div>', { foot: false });
  const draw = () => {
    const s2 = sh.sheets[i];
    $('#vs', m.el).innerHTML =
      `${sh.sheets.length > 1 ? `<div class="seg mb">${sh.sheets.map((x, k) => `<button class="${k === i ? 'on' : ''}" data-vs="${k}">${esc(x.name)}</button>`).join('')}</div>` : ''}<div class="faint small mb">${plural(s2.rows.length, 'row')} · imported ${ago(sh.at)}</div><div class="sheet-view tall"><table>${s2.rows
        .slice(0, 500)
        .map((row) => `<tr>${row.map((c2) => `<td>${esc(c2)}</td>`).join('')}</tr>`)
        .join('')}</table></div>`;
    $$('[data-vs]', m.el).forEach((b) => (b.onclick = () => ((i = Number(b.dataset.vs)), draw())));
  };
  draw();
}

// ----- Docs & reports ----------------------------------------------------------------------------------------------

let docFilter = { kind: 'all', repo: '', q: '' };

// ---------------------------------------------------------------------------------------------------------------
// Round 10: Home layout, Activity report, Docs tree, Feedback points (collapsed, quick check), Rules + ideas,
// Projects, your own guardrails and evals, accent colour
// ---------------------------------------------------------------------------------------------------------------

/** Click anything with data-go="page" (and data-set="filters…") to open that page with the filter set. */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-go]');
  if (!el || el.closest('.overlay')) return;
  e.preventDefault();
  const [page, ...rest] = el.dataset.go.split(':');
  const arg = rest.join(':');
  if (page === 'prs') Object.assign(prFilter, { state: arg || 'open', repo: el.dataset.repo || '' });
  if (page === 'reviews') Object.assign(filters, { repo: el.dataset.repo || '', merge: arg || '', q: '' });
  if (page === 'trends') trendTab = arg || 'scores';
  if (page === 'trends' && arg === 'people') peopleRepo = el.dataset.repo || '';
  if (page === 'progress') progStatus = arg || 'all';
  if (page === 'rules') rulesTab = arg || rulesTab;
  location.hash = `#/${page}`;
  if (location.hash === `#/${page}`) route();
});

// ----- Accent colour ---------------------------------------------------------------------------------------------

function applyAccent(c) {
  const root = document.documentElement.style;
  if (!c || !/^#[0-9a-f]{6}$/i.test(c)) {
    root.removeProperty('--brand');
    root.removeProperty('--brand-soft');
    return;
  }
  root.setProperty('--brand', c);
  root.setProperty('--brand-soft', `color-mix(in srgb, ${c} 16%, var(--panel))`);
}
try {
  applyAccent(localStorage.getItem('aikit-accent'));
} catch {
  /* default colours */
}
const ACCENTS = ['#3451d1', '#7048e8', '#0b7285', '#2b8a3e', '#e8590c', '#d6336c', '#ff3b47', '#495057'];
function accentCard() {
  let cur = '';
  try {
    cur = localStorage.getItem('aikit-accent') || '';
  } catch {
    /* none */
  }
  return `<div class="card card-pad mt"><h2>Accent colour</h2><p class="muted small" style="margin-top:4px">Buttons, links and highlights. Drag in the colour box, or pick one. Works with every theme.</p>
    <div class="row mt" style="gap:10px"><input type="color" id="acc-pick" value="${esc(cur || getComputedStyle(document.documentElement).getPropertyValue('--brand').trim() || '#3451d1')}" title="Drag to choose a colour">
      ${ACCENTS.map((c) => `<button class="acc-dot ${cur === c ? 'on' : ''}" data-acc="${c}" style="background:${c}" title="${c}"></button>`).join('')}
      <button class="btn sm" id="acc-reset">Theme default</button></div></div>`;
}
function bindAccent(root) {
  const set = (c) => {
    try {
      if (c) localStorage.setItem('aikit-accent', c);
      else localStorage.removeItem('aikit-accent');
    } catch {
      /* fine */
    }
    applyAccent(c);
    $$('[data-acc]', root).forEach((b) => b.classList.toggle('on', b.dataset.acc === c));
  };
  $('#acc-pick', root).oninput = (e) => set(e.target.value);
  $$('[data-acc]', root).forEach(
    (b) => (b.onclick = () => (($('#acc-pick', root).value = b.dataset.acc), set(b.dataset.acc)))
  );
  $('#acc-reset', root).onclick = () => set('');
}

// ----- Home ------------------------------------------------------------------------------------------------------

let homeRepo = (() => {
  try {
    return localStorage.getItem('aikit.homeRepo'); // null: never picked, so Home starts on Settings → Default repo
  } catch {
    return null;
  }
})();
ROUTES.home = async (view) => {
  const d = S.data;
  const mine = d.repos.filter((r) => r.project);
  const repoChoices = [...mine, ...d.repos.filter((r) => !r.project)].map((r) => r.name);
  const folderChoices = [d.settings.root, ...(d.settings.folders || [])];
  const baseName = (f) => String(f).split(/[\\/]/).filter(Boolean).pop() || f;
  if (homeRepo === null)
    homeRepo = d.settings.defaultRepo && repoChoices.includes(d.settings.defaultRepo) ? d.settings.defaultRepo : '';
  if (homeRepo && !repoChoices.includes(homeRepo)) homeRepo = '';
  // With one folder picked, the numbers count only that folder's repos (by folder name or GitHub name).
  const ghName = (r) => (r.github ? r.github.split('/').pop() : null);
  const inView = new Set(d.repos.flatMap((r) => [r.name, ghName(r)].filter(Boolean)));
  const homeGh = homeRepo ? ghName(d.repos.find((r) => r.name === homeRepo) || {}) : null;
  const scoped = !!d.settings.activeFolder;
  const inRepo = (name) =>
    homeRepo ? name === homeRepo || (!!homeGh && name === homeGh) : !scoped || inView.has(name);
  const hour = new Date().getHours();
  setTitle(
    `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}`,
    `${esc(d.project.name)} · ${scoped ? `folder ${esc(baseName(d.settings.activeFolder))}` : `${plural(folderChoices.length, 'folder')}`} · ${plural(d.repos.length, 'repo')}. Everything below follows the project, folder and repo you pick.`
  );
  const reviewed = latestReviews(d).filter((r) => inRepo(r.repo));
  const allReviews = d.reviews.filter((r) => inRepo(r.repo));
  const scores = reviewed.map((r) => r.latest.score).filter((x) => Number.isFinite(x));
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
  const openCH = reviewed.reduce((n, r) => n + (r.latest.counts?.Critical || 0) + (r.latest.counts?.High || 0), 0);
  const attention = reviewed
    .filter(
      (r) => (r.latest.counts?.Critical || 0) + (r.latest.counts?.High || 0) > 0 || /DO NOT/i.test(r.latest.merge || '')
    )
    .slice(0, 5);
  const projects = await api('projects').catch(() => null);
  const notices = [];
  if (!d.reportsFound)
    notices.push(
      `<div class="notice warn">${icon('warn')}<div><b>No review reports folder found.</b> Set it in <a href="#/settings" data-st="s-folders">Settings → Folders</a>.</div></div>`
    );
  if (!d.repos.length)
    notices.push(
      `<div class="notice warn">${icon('warn')}<div><b>No repos found in ${esc(d.settings.activeFolder || d.settings.root)}.</b> Load another folder from the Folder list above, or Point the dashboard at the folder that holds your repos in <a href="#/settings" data-st="s-folders">Settings</a>.</div></div>`
    );
  if (!d.claude)
    notices.push(
      `<div class="notice">${icon('info')}<div>Claude Code was not found, so the AI buttons are off. Script buttons still work.</div></div>`
    );
  const tile = (go, label, value, hint, id = '') =>
    `<a class="card stat link" data-go="${go}" ${homeRepo && /^(prs|reviews)/.test(go) ? `data-repo="${esc(homeRepo)}"` : ''} ${id ? `id="${id}"` : ''} href="#"><div class="label">${label}</div><div class="value">${value}</div><div class="hint">${hint}</div></a>`;
  view.innerHTML = `
    <div class="card card-pad mb home-bar"><div class="row" style="gap:14px;flex-wrap:wrap">
      <span class="proj-label">${icon('folder')} Project</span>
      <select id="h-proj" class="proj-pick">${(projects?.profiles || [{ slug: '', name: d.project.name }]).map((p) => `<option value="${esc(p.slug)}" ${p.slug === projects?.activeSlug ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}<option value="__add">+ Add project…</option></select>
      <span class="proj-label">${icon('folder')} Folder</span>
      <select id="h-folder" class="proj-pick" title="${esc(d.settings.activeFolder || 'Every loaded folder')}"><option value="">All folders (${folderChoices.length})</option>${folderChoices.map((f) => `<option value="${esc(f)}" title="${esc(f)}" ${d.settings.activeFolder === f ? 'selected' : ''}>${esc(baseName(f))}</option>`).join('')}<option value="__load">+ Load folder…</option></select>
      <span class="proj-label">${icon('pr')} Repo</span>
      <select id="h-repo" class="proj-pick" title="Show the numbers below for one repo">${repoChoices.length ? `<option value="">All repos (${repoChoices.length})</option>${repoChoices.map((n) => `<option ${n === homeRepo ? 'selected' : ''}>${esc(n)}</option>`).join('')}` : '<option value="">no repos of this project in the folder</option>'}</select>
      <span class="spacer"></span><a class="btn sm" href="#/projects">${icon('settings')} Projects</a>
    </div></div>
    ${notices.length ? `<div class="stack mb">${notices.join('')}</div>` : ''}
    <div class="grid g6" id="h-stats">
      ${tile('prs:open', 'Open PRs', '…', 'loading from GitHub', 'h-open')}${tile('prs:closed', 'Merged', '…', 'in the last 30 days', 'h-merged')}${tile('prs:open', 'Waiting for review', '…', 'open, no approval yet', 'h-wait')}
      ${tile('reviews', 'Reviewed by the kit', reviewed.length, `${plural(allReviews.length, 'PR')} with reports`)}${tile('trends:scores', 'Average score', avg ?? '–', 'latest run of each PR · target 85')}${tile('reviews:no', 'Open Critical + High', openCH, openCH ? 'in the latest runs' : 'nothing serious open')}
    </div>
    <div class="grid g2 mt">
      <div class="card"><div class="card-head"><h2>Needs attention</h2><div class="right"><a href="#" data-go="reviews" class="small">All reviews</a></div></div>${attention.length ? attention.map(reviewListItem).join('') : emptyState('check', 'All clear', 'No PR has an open Critical or High finding in its latest review.')}</div>
      <div class="card"><div class="card-head"><h2>Recently reviewed</h2><div class="right"><a href="#" data-go="reviews" class="small">All reviews</a></div></div>${allReviews.length ? allReviews.slice(0, 5).map(reviewListItem).join('') : emptyState('inbox', 'No reviews yet', 'Review a PR from <b>Pull requests → Actions</b>.')}</div>
    </div>
    <div class="card mt"><div class="card-head"><h2>Quick start</h2></div><div class="card-pad"><div class="tasks">
      ${quickTask('ai-review', 'Review a PR with AI', 'Kit checklist + AI open review; report and PDF')}
      ${quickTask('ai-rereview', 'Re-review after fixes', 'Check what changed since the last review')}
      ${quickTask('qa-triage', 'Triage the last test run', 'Group and rank the failed tests (no AI)')}
      <a class="task" href="#/points"><b>Feedback points</b><small>Reviewer comments on open PRs, by priority</small></a>
      <a class="task" href="#/progress"><b>Module progress</b><small>Test cases, pass / fail, status, files</small></a>
    </div></div></div>
    <div class="grid g2 mt">
      <div class="card"><div class="card-head"><h2>${homeRepo ? `Pull requests · ${esc(homeRepo)}` : 'Pull requests by repo'}</h2><div class="right"><a href="#" data-go="prs:all" class="small">All pull requests</a></div></div><div id="h-repos"><div class="card-pad"><div class="skeleton"></div></div></div></div>
      <div class="card"><div class="card-head"><h2>Who opens PRs${homeRepo ? ` · ${esc(homeRepo)}` : ''}</h2><div class="right"><a href="#" data-go="trends:people" data-repo="${esc(homeRepo)}" class="small">People</a></div></div><div id="h-people"><div class="card-pad"><div class="skeleton"></div></div></div></div>
    </div>
    <div class="grid g2 mt">
      <div class="card"><div class="card-head"><h2>Module progress · ${esc(d.project.name)}</h2><div class="right"><a href="#/progress" class="small">Open progress</a></div></div><div id="h-prog"><div class="card-pad"><div class="skeleton"></div></div></div></div>
      <div class="card"><div class="card-head"><h2>My queue · ${esc(d.project.name)}${homeRepo ? ` · ${esc(homeRepo)}` : ''}</h2><div class="right"><a href="#/queue" class="small">Open my queue</a></div></div><div id="h-queue"><div class="card-pad"><div class="skeleton"></div></div></div></div>
    </div>`;
  bindReviewLinks(view);
  $$('[data-task]', view).forEach((b) => (b.onclick = () => openTask(b.dataset.task)));
  $('#h-repo', view).onchange = (e) => {
    homeRepo = e.target.value;
    try {
      localStorage.setItem('aikit.homeRepo', homeRepo);
    } catch {}
    ROUTES.home(view);
  };
  $('#h-folder', view).onchange = async (e) => {
    const v = e.target.value;
    const useFolder = async (path, add) => {
      try {
        const r = await api(add ? 'folders/add' : 'folders/active', { body: add ? { path, use: true } : { path } });
        toast(path ? `Folder: ${baseName(path)} · ${plural(r.repos || 0, 'repo')}` : 'All folders');
        homeRepo = '';
        await load(true);
        route();
      } catch (err) {
        toast(err.message);
        ROUTES.home(view);
      }
    };
    if (v !== '__load') return useFolder(v, false);
    e.target.value = d.settings.activeFolder || '';
    openBrowser({
      title: 'Pick a folder with your repos (or one repo)',
      onPick: (p) =>
        folderChoices.some((f) => f.toLowerCase() === String(p).toLowerCase())
          ? useFolder(p, false)
          : useFolder(p, true)
    });
  };
  $('#h-proj', view).onchange = async (e) => {
    if (e.target.value === '__add') {
      e.target.value = projects?.activeSlug || '';
      return openProjectForm(null);
    }
    try {
      await api('projects/activate', { body: { slug: e.target.value, confirmed: true } });
      toast(`Project: ${e.target.selectedOptions[0].textContent}`);
      await load(true);
      route();
    } catch (err) {
      toast(err.message);
    }
  };
  const setTile = (id, v, hint) => {
    const el = $(`#${id}`);
    if (!el) return;
    el.querySelector('.value').textContent = v;
    el.querySelector('.hint').textContent = hint;
  };
  api('prs?state=all')
    .then((x) => {
      if (!$('#h-repos')) return;
      if (x.error) {
        $('#h-repos').innerHTML =
          `<div class="card-pad muted small">${esc(x.error)} <a href="#/connections">Connections</a></div>`;
        for (const id of ['h-open', 'h-merged', 'h-wait']) setTile(id, '–', 'GitHub not connected');
        return;
      }
      const items = x.items.filter((p) => !p.bot && inRepo(p.repo));
      const month = Date.now() - 30 * 864e5;
      const open = items.filter((p) => p.state === 'open');
      const merged = items.filter((p) => p.merged && Date.parse(p.merged) >= month);
      setTile(
        'h-open',
        open.length,
        `${open.filter((p) => p.draft).length} draft · ${homeRepo || plural(x.repos.length, 'repo')}`
      );
      setTile('h-merged', merged.length, 'last 30 days (newest 50 PRs a repo)');
      setTile(
        'h-wait',
        open.filter((p) => !p.draft && (p.reviewers.length || !p.review)).length,
        `${open.filter((p) => p.reviewers.length).length} with a reviewer asked`
      );
      const repos = [...new Set(items.map((p) => p.repo))];
      $('#h-repos').innerHTML = repos.length
        ? repos
            .map((r) => {
              const mineR = items.filter((p) => p.repo === r);
              const rv = mineR.filter((p) => p.review);
              const sc = rv.map((p) => p.review.score).filter((n) => Number.isFinite(n));
              const a = sc.length ? Math.round(sc.reduce((s2, n) => s2 + n, 0) / sc.length) : null;
              const o = mineR.filter((p) => p.state === 'open').length;
              const m = mineR.filter((p) => p.merged && Date.parse(p.merged) >= month).length;
              return `<a href="#" class="list-item" data-go="prs:open" data-repo="${esc(r)}">${scoreBadge(a)}<div class="grow"><b>${esc(r)}</b><div class="muted small">${o} open · ${m} merged in 30 days · ${rv.length} reviewed by the kit</div></div>${a === null ? '<span class="chip">no score</span>' : a < 85 ? '<span class="chip warn">below 85</span>' : '<span class="chip ok">on target</span>'}${icon('chev', 'style="width:14px;color:var(--faint)"')}</a>`;
            })
            .join('')
        : '<div class="card-pad muted small">No pull requests found.</div>';
    })
    .catch(
      (e) => $('#h-repos') && ($('#h-repos').innerHTML = `<div class="card-pad muted small">${esc(e.message)}</div>`)
    );
  api(`people?days=30${homeRepo ? `&repo=${encodeURIComponent(homeRepo)}` : ''}`)
    .then((pp) => {
      if (!$('#h-people')) return;
      if (pp.error) return ($('#h-people').innerHTML = `<div class="card-pad muted small">${esc(pp.error)}</div>`);
      const top = pp.authors.slice(0, 6);
      const max = Math.max(1, ...top.map((a) => a.opened));
      $('#h-people').innerHTML = top.length
        ? `${top
            .map(
              (a) =>
                `<a href="#" class="list-item" data-go="trends:people" data-repo="${esc(homeRepo)}"><span class="avatar">${esc(a.who.slice(0, 1).toUpperCase())}</span><div class="grow"><div class="row" style="gap:8px"><b>${esc(a.who)}</b><span class="faint small">${a.week ? `${a.week} this week` : ''}</span></div><div class="pbar" style="margin-top:4px"><i style="width:${(a.opened / max) * 100}%;background:var(--brand)"></i></div></div><span class="small muted" style="white-space:nowrap">${a.opened} opened · ${a.merged} merged</span></a>`
            )
            .join(
              ''
            )}<div class="card-pad faint small" style="padding-top:8px">Last 30 days · ${plural(pp.reviewers.length, 'reviewer')} active</div>`
        : '<div class="card-pad muted small">No PRs in the last 30 days.</div>';
    })
    .catch(
      () => $('#h-people') && ($('#h-people').innerHTML = '<div class="card-pad muted small">Cannot load people.</div>')
    );
  api('progress')
    .then((p) => {
      if (!$('#h-prog')) return;
      const s = p.summary;
      $('#h-prog').innerHTML = s.modules
        ? `<div class="card-pad"><div class="row" style="gap:20px;align-items:flex-start">${donut(
            p.statuses.map((st) => ({
              label: st,
              value: s.byStatus[st] || 0,
              color: STATUS_COLOR[st],
              go: `progress:${st}`
            })),
            110
          )}
            <div class="stack" style="flex:1;gap:6px;min-width:200px"><div class="row small"><b>${s.passed}</b>&nbsp;passed · <b style="color:var(--bad)">${s.failed}</b>&nbsp;failed · ${s.total} test cases</div>${passBar(s)}<div class="muted small">Pass rate ${s.passRate ?? '–'}${s.passRate === null ? '' : '%'} · ${s.done}/${s.modules} done or merged${s.overdue ? ` · <b style="color:var(--bad)">${s.overdue} overdue</b>` : ''}</div>
            <div class="faint small">${p.syncedAt ? `Synced ${ago(p.syncedAt)} from ${esc(p.syncedFrom || '')}` : p.updatedAt ? `Updated ${ago(p.updatedAt)}` : ''}</div></div></div></div>`
        : `<div class="card-pad">${emptyState('chart', 'No modules yet', "Import your test plan sheet, add modules by hand, or read them from a repo's test folders.", '<a class="btn primary sm" href="#/progress">Set up progress</a>')}</div>`;
    })
    .catch(() => {});
  api('queue')
    .then((q) => {
      if (!$('#h-queue')) return;
      S.queue = q;
      const act = projects?.activeSlug || '';
      const open = q.items
        .filter(
          (i) =>
            !i.done &&
            (!i.project || !act || i.project === act) &&
            (!homeRepo || !i.workflow?.repo || i.workflow.repo === homeRepo)
        )
        .sort((a, b) => String(a.due || '9').localeCompare(String(b.due || '9')))
        .slice(0, 6);
      $('#h-queue').innerHTML = open.length
        ? open.map(queueRow).join('')
        : `<div class="card-pad">${emptyState('queue', 'Nothing queued', 'Add a task, a checklist, a reminder or a scheduled workflow.', '<a class="btn sm" href="#/queue">Add one</a>')}</div>`;
      bindQueueRows($('#h-queue'), () => route());
    })
    .catch(() => {});
};

// ----- Activity: what is running, and a report of everything run from here ------------------------------------

let activityTab = 'now';
let activityState = 'all';
let activityDays = 30;
const fmtMs = (ms) =>
  !ms
    ? '–'
    : ms < 60_000
      ? `${Math.round(ms / 1000)} s`
      : ms < 3_600_000
        ? `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`
        : `${(ms / 3_600_000).toFixed(1)} h`;
ROUTES.activity = async (view) => {
  setTitle('Activity', 'What runs now, and a report of every task started from the dashboard: time, tokens and cost');
  const tabs = `<div class="tabs">${[
    ['now', 'Running and recent'],
    ['report', 'Report'],
    ['saved', 'Saved']
  ]
    .map(([k, l]) => `<button class="${activityTab === k ? 'on' : ''}" data-atab="${k}">${l}</button>`)
    .join('')}</div>`;
  const bind = () =>
    $$('[data-atab]', view).forEach((b) => (b.onclick = () => ((activityTab = b.dataset.atab), ROUTES.activity(view))));
  if (activityTab === 'now') {
    // Live: every run with where it stands, refreshed every 2 seconds while this tab is open.
    const STATES = [
      ['all', 'All'],
      ['running', 'Running'],
      ['waiting', 'Waiting for you'],
      ['paused', 'Paused'],
      ['done', 'Done'],
      ['failed', 'Failed']
    ];
    const LABEL = {
      running: 'running',
      waiting: 'waiting for your answer',
      paused: 'paused',
      done: 'done',
      failed: 'failed'
    };
    const paint = (jobs) => {
      const n = (k) => (k === 'all' ? jobs.length : jobs.filter((j) => jobState(j) === k).length);
      const list = jobs.filter((j) => activityState === 'all' || jobState(j) === activityState);
      const pr = (j) => (/\/pull\/(\d+)/.exec(j.target || '') || [])[1];
      view.innerHTML = `${tabs}<div class="row mb" style="gap:10px;flex-wrap:wrap"><div class="seg">${STATES.map(([k, l]) => `<button class="${activityState === k ? 'on' : ''}" data-ast="${k}">${l} <span class="faint">${n(k)}</span></button>`).join('')}</div><span class="spacer"></span><span class="faint small"><i class="live-dot"></i> live</span></div>
      <div class="card">${
        list.length
          ? `<table><thead><tr><th>Task</th><th>Repo</th><th>PR</th><th>Status</th><th class="num">Started</th><th class="num">Took</th><th class="num">Tokens</th><th></th></tr></thead><tbody>${list
              .map((j) => {
                const st = jobState(j);
                return `<tr class="click" data-job="${esc(j.id)}"><td><b>${esc(j.label)}</b> ${j.ai ? '<span class="chip brand">AI</span>' : '<span class="chip">script</span>'}</td><td class="small">${esc(j.repo || '–')}</td><td class="small">${pr(j) ? `#${pr(j)}` : '–'}</td>
                  <td><span class="state-chip ${st}">${st === 'running' ? '<span class="spin-dot"></span>' : ''}${LABEL[st]}</span></td><td class="num muted small" title="${esc(dateStr(j.startedAt))}">${ago(j.startedAt)}</td><td class="num muted small">${duration(j)}${j.turns > 1 ? ` · ${j.turns} turns` : ''}</td>
                  <td class="num small">${j.usage ? `${fmtK(j.usage.input + j.usage.output + j.usage.cacheRead + j.usage.cacheWrite)}${j.usage.cost ? ` · $${j.usage.cost.toFixed(2)}` : ''}` : '–'}</td>
                  <td class="num">${st === 'running' ? '' : `<button class="icon-btn" data-jclose="${esc(j.id)}" title="Take it off the list (reports stay)">${icon('x')}</button>`}</td></tr>`;
              })
              .join('')}</tbody></table>`
          : emptyState(
              'activity',
              activityState === 'all' ? 'Nothing has run yet' : 'Nothing here',
              'Use <b>New task</b> at the top right. Past runs, with time and tokens, are on the <b>Report</b> tab.'
            )
      }</div>`;
      bind();
      $$('[data-ast]', view).forEach((b) => (b.onclick = () => ((activityState = b.dataset.ast), paint(jobs))));
      $$('[data-job]', view).forEach(
        (r) => (r.onclick = (e) => !e.target.closest('[data-jclose]') && openDrawer(r.dataset.job))
      );
      $$('[data-jclose]', view).forEach(
        (b) =>
          (b.onclick = async () => (
            await api(`jobs/${encodeURIComponent(b.dataset.jclose)}/close`, { body: {} }),
            refresh()
          ))
      );
    };
    const refresh = async () => {
      const jobs = await api('jobs').catch(() => null);
      if (!jobs || !location.hash.startsWith('#/activity') || activityTab !== 'now') return;
      S.data.jobs = jobs;
      renderNav('activity');
      paint(jobs);
    };
    await refresh();
    clearInterval(ROUTES.activity.live);
    ROUTES.activity.live = setInterval(
      () =>
        location.hash.startsWith('#/activity') && activityTab === 'now'
          ? !document.hidden && refresh()
          : clearInterval(ROUTES.activity.live),
      2000
    );
    return;
  }
  if (activityTab === 'saved') {
    const items = await loadSaved();
    view.innerHTML = `${tabs}<div class="row mb"><span class="muted small">Answers you kept with ${icon('save', 'style="width:13px;vertical-align:-2px"')} <b>Save</b> in the run panel. They stay here, after restarts too, until you remove them.</span><span class="spacer"></span><button class="btn sm danger" id="sv-clear" ${items.length ? '' : 'disabled'}>${icon('trash')} Clear all</button></div>
      <div class="card">${
        items.length
          ? items
              .map(
                (
                  x
                ) => `<div class="point" data-sv="${esc(x.id)}"><button class="point-row" data-svopen>${icon('chev', 'class="tree-chev"')}${x.key?.startsWith('point:') ? `<span class="chip ${VERDICT_CHIP[verdictOf(x.text)] || 'brand'}">${esc(verdictOf(x.text) || 'check')}</span>` : '<span class="chip outline">result</span>'}<span class="point-first ellipsis"><b>${esc(x.title)}</b> ${x.target ? `<span class="faint">· ${esc(x.target)}</span>` : ''}</span><span class="faint small point-meta">${ago(x.at)}</span></button>
                <div class="point-detail" hidden><div class="md">${md(x.text)}</div><div class="row mt" style="gap:6px"><button class="btn sm" data-svcopy>${icon('copy')} Copy</button><button class="btn sm ghost" data-svdel>${icon('trash')} Remove</button></div></div></div>`
              )
              .join('')
          : emptyState(
              'inbox',
              'Nothing saved yet',
              'Open a run (for example <b>Is it valid?</b> on a feedback point) and press <b>Save</b> when it has answered.'
            )
      }</div>`;
    bind();
    $$('[data-sv]', view).forEach((row) => {
      const x = items.find((i) => i.id === row.dataset.sv);
      $('[data-svopen]', row).onclick = () => {
        const det = $('.point-detail', row);
        det.hidden = !det.hidden;
        row.classList.toggle('open', !det.hidden);
      };
      $('[data-svcopy]', row).onclick = () => (navigator.clipboard?.writeText(x.text), toast('Copied'));
      $('[data-svdel]', row).onclick = async () => (
        await api('saved/remove', { body: { id: x.id } }),
        ROUTES.activity(view)
      );
    });
    if ($('#sv-clear', view))
      $('#sv-clear', view).onclick = async () => {
        if (!confirm(`Remove all ${items.length} saved answers? A backup is kept.`)) return;
        await api('saved/clear', { body: { confirmed: true } });
        savedByKey = new Map();
        ROUTES.activity(view);
      };
    return;
  }
  const r = await api(`activity-report?days=${activityDays}`);
  const t = r.total;
  const maxDay = Math.max(1, ...r.byDay.map((x) => x.runs));
  const table = (rows, label) =>
    rows.length
      ? `<table class="rep"><thead><tr><th>${label}</th><th class="num">Runs</th><th class="num">AI</th><th class="num">Failed</th><th class="num">Avg time</th><th class="num">Tokens</th><th class="num">New tokens</th><th class="num">Cost</th></tr></thead><tbody>${rows
          .map(
            (x) =>
              `<tr><td><b>${esc(x.key)}</b></td><td class="num">${x.runs}</td><td class="num">${x.ai}</td><td class="num">${x.failed ? `<b style="color:var(--bad)">${x.failed}</b>` : 0}</td><td class="num">${fmtMs(x.avgMs)}</td><td class="num">${fmtK(x.tokens)}</td><td class="num">${fmtK(x.fresh)}</td><td class="num">${x.cost ? `$${x.cost.toFixed(2)}` : '–'}</td></tr>`
          )
          .join('')}</tbody></table>`
      : '<div class="card-pad muted small">Nothing yet.</div>';
  view.innerHTML = `${tabs}
    <div class="row mb"><div class="seg">${[7, 30, 90].map((n) => `<button class="${activityDays === n ? 'on' : ''}" data-ad="${n}">Last ${n} days</button>`).join('')}</div><span class="spacer"></span><button class="btn sm" id="a-csv" ${r.recent.length ? '' : 'disabled'}>${icon('download')} Download CSV</button></div>
    ${
      t.runs
        ? `<div class="grid g6">${stat('Runs', t.runs, `${t.ai} with AI · ${t.runs - t.ai} scripts`)}${stat('Failed', t.failed, t.runs ? `${Math.round((t.failed / t.runs) * 100)}% of runs` : '')}${stat('Time', fmtMs(t.ms), `avg ${fmtMs(t.runs ? t.ms / t.runs : 0)} a run`)}${stat('Tokens', fmtK(t.tokens), 'input + cache + output')}${stat('New tokens', fmtK(t.fresh), 'new input + output: what costs most')}${stat('Cost', t.cost ? `$${t.cost.toFixed(2)}` : '–', 'as Claude Code reports it')}</div>
      <div class="card mt"><div class="card-head"><h2>Runs per day</h2><div class="right legend row" style="gap:12px"><div><i style="background:var(--brand)"></i>AI</div><div><i style="background:var(--faint)"></i>script</div></div></div><div class="card-pad"><div class="day-bars">${r.byDay
        .map(
          (x) =>
            `<div class="day" title="${esc(x.key)}: ${x.runs} runs, ${fmtK(x.tokens)} tokens${x.cost ? `, $${x.cost.toFixed(2)}` : ''}"><div class="col"><i style="height:${((x.runs - x.ai) / maxDay) * 100}%;background:var(--faint)"></i><i style="height:${(x.ai / maxDay) * 100}%;background:var(--brand)"></i></div><span>${esc(x.key.slice(5))}</span></div>`
        )
        .join('')}</div></div></div>
      <details class="card mt" open><summary class="card-head"><h2>By task</h2><span class="muted small">${plural(r.byTask.length, 'task')}</span></summary>${table(r.byTask, 'Task')}</details>
      <div class="mt">
        <details class="card"><summary class="card-head"><h2>Slowest runs</h2></summary>${r.slowest.length ? `<table><tbody>${r.slowest.map((x) => `<tr><td><b>${esc(x.label)}</b><div class="faint small">${esc(x.repo || '')} · ${ago(x.at)}</div></td><td class="num" style="width:110px">${fmtMs(x.ms)}</td><td class="num small">${x.ai ? fmtK(x.tokens) : 'script'}</td><td>${x.ok ? '' : '<span class="chip bad">failed</span>'}</td></tr>`).join('')}</tbody></table>` : '<div class="card-pad muted small">Nothing yet.</div>'}</details>
      </div>
      <details class="card mt"><summary class="card-head"><h2>By model</h2><span class="muted small">${plural(r.byModel.length, 'model')}</span></summary>${table(r.byModel, 'Model')}</details>
      <details class="card mt"><summary class="card-head"><h2>By repo</h2><span class="muted small">${plural(r.byRepo.length, 'repo')}</span></summary>${table(r.byRepo, 'Repo')}</details>
      <details class="card mt"><summary class="card-head"><h2>Every run</h2><span class="muted small">newest ${r.recent.length}</span></summary><table><thead><tr><th>When</th><th>Task</th><th>Repo</th><th>Model</th><th class="num">Time</th><th class="num">Tokens</th><th class="num">Cost</th><th></th></tr></thead><tbody>${r.recent
        .map(
          (x) =>
            `<tr><td class="small muted" title="${esc(dateStr(x.at))}">${ago(x.at)}</td><td><b>${esc(x.label)}</b>${x.ai ? '' : ' <span class="chip">script</span>'}</td><td class="small">${esc(x.repo || '')}</td><td class="small">${esc(x.model || '')}</td><td class="num">${fmtMs(x.ms)}</td><td class="num">${x.ai ? fmtK(x.tokens) : '–'}</td><td class="num">${x.cost ? `$${x.cost.toFixed(2)}` : '–'}</td><td>${x.ok ? '' : '<span class="chip bad">failed</span>'}</td></tr>`
        )
        .join('')}</tbody></table></details>
      <p class="faint small">How tokens are counted: from Claude Code's own report at the end of each turn, sub-agents included. "Tokens" adds cache reads, which cost about a tenth of new input; "New tokens" is what drives the cost.</p>`
        : `<div class="card">${emptyState('activity', 'No runs in this period', 'Every task started here is recorded: AI runs with their tokens and cost, scripts with their time.')}</div>`
    }`;
  bind();
  $$('[data-ad]', view).forEach(
    (b) => (b.onclick = () => ((activityDays = Number(b.dataset.ad)), ROUTES.activity(view)))
  );
  if ($('#a-csv', view))
    $('#a-csv', view).onclick = () => {
      const rows = [
        ['when', 'task', 'repo', 'ai', 'model', 'seconds', 'tokens', 'new tokens', 'cost usd', 'ok'],
        ...r.recent.map((x) => [
          x.at,
          x.label,
          x.repo || '',
          x.ai,
          x.model,
          Math.round((x.ms || 0) / 1000),
          x.tokens,
          x.fresh,
          x.cost || 0,
          x.ok
        ])
      ];
      const csv = rows.map((row) => row.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      a.download = `ai-kit-activity-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
    };
};

// ----- Docs & reports: the reports folder as a tree --------------------------------------------------------------

const docOpen = new Set();
const docClosed = new Set();
ROUTES.docs = async (view) => {
  setTitle(
    'Docs & reports',
    'The reports folder as it is on disk: open a folder to see its files. Counts are files inside, sub-folders included'
  );
  const d = await api('docs');
  const kinds = [...new Set(d.items.map((x) => x.kind))].sort();
  const draw = () => {
    const f = docFilter;
    const list = d.items.filter(
      (x) =>
        (f.kind === 'all' || x.kind === f.kind) &&
        (!f.q || `${x.parts.join('/')} ${x.repo}`.toLowerCase().includes(f.q.toLowerCase()))
    );
    // Build the tree: source → folders → files.
    const root = { name: '', path: '', dirs: new Map(), files: [], count: 0, newest: '' };
    const SRC = { reports: 'Reports folder', progress: 'Progress reports' };
    for (const x of list) {
      const top = SRC[x.source] || `${x.source.replace(/^repo:/, '')} · docs/reports`;
      const parts = [top, ...x.parts.slice(0, -1)];
      let node = root;
      node.count++;
      let p = '';
      for (const name of parts) {
        p += `/${name}`;
        if (!node.dirs.has(name))
          node.dirs.set(name, { name, path: p, dirs: new Map(), files: [], count: 0, newest: '' });
        node = node.dirs.get(name);
        node.count++;
        if (x.mtime > node.newest) node.newest = x.mtime;
      }
      node.files.push(x);
    }
    const href = (x, dl) =>
      `/api/doc?source=${encodeURIComponent(x.source)}&p=${encodeURIComponent(x.parts.join('/'))}${dl ? '&download=1' : ''}`;
    // With a filter or a search every folder starts open; any folder can still be closed and opened by hand.
    const filtered = !!f.q || f.kind !== 'all';
    const isOpen = (n, depth, parent) =>
      docOpen.has(n.path) ? true : docClosed.has(n.path) ? false : filtered || (depth === 0 && parent.dirs.size === 1);
    const render = (node, depth) =>
      [...node.dirs.values()]
        .sort((a, b) => (depth === 0 ? a.name.localeCompare(b.name) : b.newest.localeCompare(a.newest)))
        .map((n) => {
          const open = isOpen(n, depth, node);
          return `<div class="tree-dir ${open ? 'open' : ''}" style="--d:${depth}"><button class="tree-row tgrid" data-dir="${esc(n.path)}" data-open="${open ? 1 : 0}" aria-expanded="${open}"><span class="tname">${icon('chev', 'class="tree-chev"')}${icon('folder', 'style="width:16px;flex:none;color:var(--brand)"')}<span class="ellipsis">${esc(n.name)}</span></span><span class="tkind faint small">${plural(n.count, 'file')}</span><span class="tsize"></span><span class="tage faint small">${ago(n.newest)}</span><span class="tact"></span></button>
            ${
              open
                ? `<div class="tree-kids">${render(n, depth + 1)}${n.files
                    .sort((a, b) => b.mtime.localeCompare(a.mtime))
                    .map(
                      (x) =>
                        `<div class="tree-file tgrid" style="--d:${depth + 1}"><span class="tname">${icon(x.kind === 'PDF' ? 'file' : 'docs', 'style="width:15px;flex:none;color:var(--faint)"')}<span class="ellipsis" title="${esc(x.name)}">${esc(x.name)}</span></span><span class="tkind"><span class="chip outline">${esc(x.kind)}</span></span><span class="tsize faint small">${fmtK(x.size)}B</span><span class="tage faint small" title="${esc(dateStr(x.mtime))}">${ago(x.mtime)}</span><span class="tact"><a class="btn sm" href="${href(x)}" target="_blank">${icon('ext')} Open</a><a class="btn sm icon-only" href="${href(x, true)}" title="Download">${icon('download')}</a></span></div>`
                    )
                    .join('')}</div>`
                : ''
            }</div>`;
        })
        .join('');
    view.innerHTML = `<div class="card card-pad mb"><div class="row" style="gap:8px;flex-wrap:wrap"><div class="seg">${['all', ...kinds].map((k) => `<button class="${f.kind === k ? 'on' : ''}" data-dk="${esc(k)}">${k === 'all' ? 'All' : esc(k)} <span class="faint">${k === 'all' ? d.items.length : d.items.filter((x) => x.kind === k).length}</span></button>`).join('')}</div>
      <span class="spacer"></span><div class="search">${icon('search')}<input id="dc-q" placeholder="Search name, repo, PR" value="${esc(f.q)}"></div></div></div>
      <div class="card tree">${list.length ? `<div class="tree-head tgrid"><span class="tname">Name</span><span class="tkind">Type</span><span class="tsize">Size</span><span class="tage">Modified</span><span class="tact"></span></div>${render(root, 0)}` : emptyState('docs', 'No documents', d.items.length ? 'Nothing matches.' : 'Reviews, triage runs and progress reports show up here once they are written.')}</div>
      <p class="faint small">Shown: PDFs, web reports, PR summaries, findings, notes and sheets. Scan files and pointer files are left out.</p>`;
    $$('[data-dk]', view).forEach(
      (b) => (b.onclick = () => ((docFilter.kind = b.dataset.dk), docClosed.clear(), draw()))
    );
    $$('[data-dir]', view).forEach(
      (b) =>
        (b.onclick = () => {
          const pth = b.dataset.dir;
          const opening = b.dataset.open !== '1';
          if (!opening) (docOpen.delete(pth), docClosed.add(pth));
          else (docClosed.delete(pth), docOpen.add(pth));
          draw();
          if (opening) $(`[data-dir="${CSS.escape(pth)}"]`, view)?.nextElementSibling?.classList.add('just-opened');
        })
    );
    $('#dc-q', view).oninput = (e) => {
      docFilter.q = e.target.value;
      clearTimeout(draw.t);
      draw.t = setTimeout(
        () => (
          draw(),
          $('#dc-q', view).focus(),
          $('#dc-q', view).setSelectionRange(docFilter.q.length, docFilter.q.length)
        ),
        250
      );
    };
  };
  draw();
};

// ----- Feedback points: one line each, click to open; quick validity check -------------------------------------

const pointOpen = new Set();
let savedByKey = new Map();
const verdictOf = (t) =>
  (/VERDICT:\s*\**\s*(VALID|STALE|WRONG|FALSE POSITIVE)/i.exec(t || '') || [])[1]?.toUpperCase() || '';
const VERDICT_CHIP = { VALID: 'bad', STALE: 'outline', WRONG: 'ok', 'FALSE POSITIVE': 'ok' };
pointsHtml = function (points, { showPr = true, byPr = false, skipPrio = false } = {}) {
  const f = pointFilter;
  const list = points.filter(
    (p) =>
      (skipPrio || f.prio === 'all' || p.priority === f.prio) &&
      (!byPr || !f.pr || `${p.repo}#${p.pr}` === f.pr) &&
      (f.src === 'all' || (f.src === 'people' ? p.source === 'person' : p.source !== 'person')) &&
      (f.kind === 'all' || (f.kind === 'feedback' ? p.kind !== 'summary' : p.kind === f.kind)) &&
      (!f.q || `${p.body} ${p.path || ''} ${p.author}`.toLowerCase().includes(f.q.toLowerCase()))
  );
  const clean = (t) =>
    String(t)
      .replace(/\*\*/g, '')
      .replace(/^#{1,4}\s*/gm, '');
  return {
    ids: new Set(list.map((p) => p.id)),
    count: list.length,
    html: list.length
      ? list
          .map((p) => {
            const open = pointOpen.has(p.id);
            const first =
              clean(p.body)
                .split('\n')
                .find((l) => l.trim()) || '';
            const sv = savedByKey.get(`point:${p.id}`);
            const vd = sv ? verdictOf(sv.text) : '';
            return `<div class="point ${open ? 'open' : ''}" data-pi="${points.indexOf(p)}">
        <button class="point-row" data-ptoggle>${icon('chev', 'class="tree-chev"')}<span class="chip ${PRIO_CHIP[p.priority]}">${p.priority}</span><span class="point-first ellipsis">${esc(first)}</span>${sv ? `<span class="chip ${VERDICT_CHIP[vd] || 'brand'}" title="Saved check ${esc(ago(sv.at))}">${icon('save', 'style="width:12px;vertical-align:-2px"')} ${esc(vd || 'saved')}</span>` : ''}
          <span class="faint small point-meta">${esc(SRC_LABEL[p.source] || p.source)} · ${esc(p.author)}${showPr ? ` · ${esc(p.repo)} #${p.pr}` : ''}${p.replies ? ` · ${plural(p.replies, 'reply', 'replies')}` : ''}${p.outdated ? ' · outdated' : ''} · ${ago(p.at)}</span></button>
        ${
          open
            ? `<div class="point-detail">
          ${p.path ? `<div class="mono small faint">${esc(p.path)}${p.line ? `:${p.line}` : ''}</div>` : ''}
          <div class="point-body">${esc(clean(p.body))}</div>
          ${p.hunk ? `<details class="mt"><summary class="small muted">Code it is about</summary><pre class="hunk">${esc(p.hunk)}</pre></details>` : ''}
          ${(p.thread || []).length ? `<div class="mt">${p.thread.map((t) => `<div class="comment"><div class="faint small">${esc(t.author)} · ${ago(t.at)}</div>${esc(clean(t.body))}</div>`).join('')}</div>` : ''}
          ${sv ? `<div class="saved-box mt"><div class="row small" style="gap:6px">${icon('save', 'style="width:14px;color:var(--brand)"')}<b>Saved check</b><span class="faint">${ago(sv.at)}</span><span class="spacer"></span><button class="btn sm ghost" data-punsave="${esc(sv.id)}">${icon('trash')} Remove</button></div><div class="md">${md(sv.text)}</div></div>` : ''}
          <div class="row mt" style="gap:6px"><button class="btn sm primary" data-pcheck title="One short read-only Claude run on this comment and its diff lines (Sonnet)">${icon('spark')} Is it valid?</button><button class="btn sm" data-pidea>${icon('idea')} Save as rule idea</button><a class="btn sm ghost" href="${esc(p.url)}" target="_blank" rel="noopener">${icon('ext')} GitHub</a><span class="faint small" data-pres></span></div>
        </div>`
            : ''
        }
      </div>`;
          })
          .join('')
      : '<div class="card-pad muted small">No feedback points match.</div>'
  };
};
bindPoints = function (root, points, redraw) {
  $$('[data-pf]', root).forEach((g) =>
    $$('button', g).forEach((b) => (b.onclick = () => ((pointFilter[g.dataset.pf] = b.dataset.v), redraw())))
  );
  if ($('#pf-q', root))
    $('#pf-q', root).oninput = (e) => (
      (pointFilter.q = e.target.value),
      clearTimeout(bindPoints.t),
      (bindPoints.t = setTimeout(() => redraw(true), 250))
    );
  $$('[data-pi]', root).forEach((el) => {
    const p = points[Number(el.dataset.pi)];
    $('[data-ptoggle]', el).onclick = () => {
      const opening = !pointOpen.has(p.id);
      if (opening) pointOpen.add(p.id);
      else pointOpen.delete(p.id);
      redraw();
      if (opening) $(`[data-pi="${points.indexOf(p)}"] .point-detail`, root)?.classList.add('just-opened');
    };
    if (!$('[data-pcheck]', el)) return;
    if ($('[data-punsave]', el))
      $('[data-punsave]', el).onclick = async (ev) => {
        await api('saved/remove', { body: { id: ev.currentTarget.dataset.punsave } });
        savedByKey.delete(`point:${p.id}`);
        redraw();
      };
    $('[data-pidea]', el).onclick = () =>
      openRuleIdea({
        title: String(p.body).replace(/\*\*/g, '').split('\n')[0].slice(0, 160),
        problem: `${p.path ? `${p.path}${p.line ? `:${p.line}` : ''}: ` : ''}${String(p.body).slice(0, 900)}`,
        source: SRC_LABEL[p.source] || p.source,
        url: p.url
      });
    $('[data-pcheck]', el).onclick = async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const send = (force) =>
          api('points/check', {
            body: {
              id: p.id,
              repo: p.repo,
              pr: p.pr,
              url: p.prUrl || p.url,
              path: p.path,
              line: p.line,
              body: p.body,
              hunk: p.hunk,
              author: p.author,
              outdated: p.outdated,
              force
            }
          });
        let r = await send(false);
        if (r.stale) {
          $('[data-pres]', el).innerHTML = `${esc(r.note)} <a href="#" data-pforce>Check with AI</a>`;
          $('[data-pforce]', el).onclick = async (ev) => (
            ev.preventDefault(),
            (r = await send(true)),
            openDrawer(r.id),
            pollJobs()
          );
          btn.disabled = false;
          return;
        }
        openDrawer(r.id);
        pollJobs();
      } catch (err) {
        toast(err.message);
      }
      btn.disabled = false;
    };
  });
};

// ----- Rules: one page with your rules, rule ideas, the kit checklist, rulebooks and the review steps ----------

const _ideasPage = ROUTES.ideas;
ROUTES.ideas = (view) => ((rulesTab = 'ideas'), ROUTES.rules(view));
const ruleOpen = new Set();
ROUTES.rules = async (view) => {
  setTitle('Rules', 'Your rules, rule ideas, everything the kit checks, and the review steps');
  const c = await api('checklist');
  const local = c.sources.filter((x) => x.group === 'local');
  const localRules = local.flatMap((s) => s.rules.map((r) => ({ ...r, lens: s.lens })));
  const groups = [
    ['local', 'My local rules', localRules.length],
    ['ideas', 'Rule ideas', S.data.ideas || 0],
    ['lens', 'Kit checklist', c.sources.filter((s) => s.group === 'lens').reduce((n, s) => n + s.rules.length, 0)],
    [
      'project',
      `${c.project || 'Project'} rulebooks`,
      c.sources.filter((s) => s.group === 'project').reduce((n, s) => n + s.rules.length, 0)
    ],
    ['overlay', 'Overlays', c.sources.filter((s) => s.group === 'overlay').length],
    ['steps', 'Review steps', c.steps.length]
  ];
  const draw = () => {
    const q = rulesQuery.toLowerCase();
    const match = (r) => !q || `${r.id} ${r.check} ${r.flag} ${r.section}`.toLowerCase().includes(q);
    const gateChip = (g) =>
      g
        ? `<span class="chip ${/mandatory|critical|high/i.test(g) ? 'bad' : /recommended|medium/i.test(g) ? 'warn' : 'outline'}">${esc(g)}</span>`
        : '';
    const rows = (list, { editable = false, src = null } = {}) =>
      list.length
        ? list
            .map((r) => {
              const key = `${src?.id || 'local'}:${r.id}`;
              const open = ruleOpen.has(key);
              return `<div class="rule ${open ? 'open' : ''}"><button class="rule-row" data-rtoggle="${esc(key)}">${icon('chev', 'class="tree-chev"')}${/·/.test(r.id) ? `<span class="faint small rule-id">#${esc(r.id.split('·')[1])}</span>` : `<b class="mono small rule-id">${esc(r.id)}</b>`}${gateChip(r.gate)}<span class="grow ellipsis">${esc(r.check)}</span></button>
                ${
                  open
                    ? `<div class="rule-detail"><div class="kv"><div>Check</div><div>${esc(r.check)}</div><div>Flag when</div><div>${esc(r.flag || '–')}</div>${r.section ? `<div>Section</div><div>${esc(r.section)}</div>` : ''}${src ? `<div>File</div><div class="mono small">${esc(src.name)}.md</div>` : ''}</div>
                  <div class="row mt" style="gap:6px">${editable ? `<button class="btn sm" data-redit="${esc(r.id)}">${icon('edit')} Edit</button><button class="btn sm danger" data-rdel="${esc(r.id)}">${icon('trash')} Remove</button>` : `<button class="btn sm" data-rcopy="${esc(r.id)}" data-rsrc="${esc(src.id)}">${icon('copy')} Change it for me</button>${src ? `<button class="btn sm ghost" data-rfile="${esc(src.id)}">${icon('docs')} View the file</button>` : ''}`}</div></div>`
                    : ''
                }</div>`;
            })
            .join('')
        : '<div class="card-pad muted small">No rules match.</div>';
    let body = '';
    if (rulesTab === 'ideas') body = '<div id="r-ideas"></div>';
    else if (rulesTab === 'local') {
      body = `<div class="row mb"><button class="btn primary" id="r-add">${icon('plus')} New rule</button><button class="btn" id="r-export" ${localRules.length ? '' : 'disabled'}>${icon('download')} Export for a PR</button><span class="spacer"></span><span class="faint small">Used in every review on this machine · <code>${esc(c.localDir)}</code></span></div>
        ${
          Object.entries(c.lenses)
            .map(([lens, label]) => {
              const list = localRules.filter((r) => r.lens === lens && match(r));
              return list.length
                ? `<div class="card mb"><div class="card-head"><h2>${esc(label)}</h2><span class="muted small">${plural(list.length, 'rule')}</span></div>${rows(list, { editable: true })}</div>`
                : '';
            })
            .join('') ||
          `<div class="card">${emptyState('book', 'No local rules yet', 'Add one with <b>New rule</b>, approve a rule idea, or open a kit rule and choose <b>Change it for me</b>.')}</div>`
        }`;
    } else if (rulesTab === 'steps') {
      body = `<div class="card"><div class="card-head"><h2>What /pr-code-review does, in order</h2><span class="muted small">scripts first, the model only for judgement</span></div>${c.steps
        .map((st, i) => {
          const key = `step:${i}`;
          const open = ruleOpen.has(key);
          return `<div class="rule ${open ? 'open' : ''}"><button class="rule-row" data-rtoggle="${key}">${icon('chev', 'class="tree-chev"')}<span class="g-num sm">${i + 1}</span><span class="grow ellipsis"><b>${esc(st.title)}</b></span></button>${open ? `<div class="rule-detail muted small">${esc(st.detail)}</div>` : ''}</div>`;
        })
        .join('')}</div>`;
    } else {
      const srcs = c.sources.filter((s) => s.group === rulesTab);
      body =
        srcs
          .map((s) => {
            const list = s.rules.filter(match);
            const key = `src:${s.id}`;
            const open = q ? list.length > 0 : ruleOpen.has(key);
            return list.length || !q
              ? `<div class="card mb src ${open ? 'open' : ''}"><button class="card-head src-head" data-rtoggle="${esc(key)}">${icon('chev', 'class="tree-chev"')}<h2>${esc(s.title)}</h2><span class="chip outline">${plural(list.length, 'rule')}</span><span class="spacer"></span><span class="faint small mono">${esc(s.name)}.md</span></button>${open ? `<div class="row card-pad" style="padding-bottom:0;gap:6px"><button class="btn sm ghost" data-rfile="${esc(s.id)}">${icon('docs')} View the whole file</button></div>${rows(list, { src: s })}` : ''}</div>`
              : '';
          })
          .join('') || '<div class="card card-pad muted">Nothing here.</div>';
    }
    view.innerHTML = `<div class="row mb"><div class="seg">${groups.map(([k, l, n]) => `<button class="${rulesTab === k ? 'on' : ''}" data-rt="${k}">${esc(l)} <span class="faint">${n}</span></button>`).join('')}</div><span class="spacer"></span>${rulesTab === 'ideas' ? '' : `<div class="search">${icon('search')}<input id="r-q" placeholder="Search rules" value="${esc(rulesQuery)}"></div>`}</div>${body}`;
    $$('[data-rt]', view).forEach((b) => (b.onclick = () => ((rulesTab = b.dataset.rt), draw())));
    if (rulesTab === 'ideas') {
      _ideasPage($('#r-ideas', view)).then(() =>
        setTitle('Rules', 'Your rules, rule ideas, everything the kit checks, and the review steps')
      );
      return;
    }
    $$('[data-rtoggle]', view).forEach(
      (b) =>
        (b.onclick = () => (
          ruleOpen.has(b.dataset.rtoggle) ? ruleOpen.delete(b.dataset.rtoggle) : ruleOpen.add(b.dataset.rtoggle),
          draw()
        ))
    );
    if ($('#r-q', view))
      $('#r-q', view).oninput = (e) => {
        rulesQuery = e.target.value;
        clearTimeout(draw.t);
        draw.t = setTimeout(
          () => (
            draw(),
            $('#r-q', view).focus(),
            $('#r-q', view).setSelectionRange(rulesQuery.length, rulesQuery.length)
          ),
          250
        );
      };
    if ($('#r-add', view)) $('#r-add', view).onclick = () => editLocalRule(c, null, again);
    if ($('#r-export', view))
      $('#r-export', view).onclick = () =>
        openBrowser({
          title: 'Export my local rules to…',
          onPick: async (dest) => {
            try {
              const r = await api('rules/local/export', { body: { dest } });
              toast(`Exported ${plural(r.files, 'file')} to ${r.folder}`);
            } catch (e) {
              toast(e.message);
            }
          }
        });
    $$('[data-redit]', view).forEach(
      (b) =>
        (b.onclick = () =>
          editLocalRule(
            c,
            localRules.find((r) => r.id === b.dataset.redit),
            again
          ))
    );
    $$('[data-rdel]', view).forEach(
      (b) =>
        (b.onclick = () =>
          modal(
            `Remove ${b.dataset.rdel}?`,
            '<p class="muted" style="margin:0">Reviews stop checking it. A copy of the file is kept in the .history folder next to it.</p>',
            {
              okLabel: 'Remove',
              narrow: true,
              onOk: async () => (
                await api('rules/local/remove', { body: { id: b.dataset.rdel, confirmed: true } }),
                toast('Removed'),
                again()
              )
            }
          ))
    );
    $$('[data-rcopy]', view).forEach((b) => {
      const src = c.sources.find((s) => s.id === b.dataset.rsrc);
      const r = src.rules.find((x) => x.id === b.dataset.rcopy);
      b.onclick = () =>
        editLocalRule(c, null, again, {
          ...r,
          replaces: /·/.test(r.id) ? '' : r.id,
          lens:
            { 'ui-testing': 'ui-testing', 'api-testing': 'api-testing', frontend: 'frontend', backend: 'backend' }[
              src.name
            ] || 'general'
        });
    });
    $$('[data-rfile]', view).forEach(
      (b) => (b.onclick = () => viewRuleFile(c.sources.find((s) => s.id === b.dataset.rfile)))
    );
  };
  const again = () => ROUTES.rules(view);
  draw();
};

/** The whole rule file, rendered, with a search box. */
async function viewRuleFile(src) {
  const m = modal(src.title, '<div class="skeleton"></div>', { foot: false, wide: true });
  try {
    const r = await api(`checklist/file?id=${encodeURIComponent(src.id)}`);
    $('.modal-body', m.el).innerHTML =
      `<div class="faint small mono mb">${esc(r.file)}</div><div class="md-view">${md(r.text)}</div>`;
  } catch (e) {
    $('.modal-body', m.el).innerHTML = `<div class="notice bad">${esc(e.message)}</div>`;
  }
}

// ----- Folders: load local folders; each lists its git repos (GitHub ones show owner/repo, the others can be removed) ---

function foldersCard() {
  return `<div class="card" id="pj-folders"><div class="card-head"><h2>Folders</h2><span class="muted small">Local folders with your project repos</span><span class="spacer"></span><button class="btn sm primary" id="fd-add">${icon('folder')} Load folder</button></div><div id="fd-body" class="card-pad muted small">Reading the folders…</div></div>`;
}

async function bindFolders(view, again) {
  const box = $('#pj-folders', view);
  if (!box) return;
  const done = async (msg) => {
    if (msg) toast(msg);
    await load(true);
    again();
  };
  const post = async (path, body, msg) => {
    try {
      await api(path, { body });
      await done(msg);
    } catch (e) {
      toast(e.message);
    }
  };
  $('#fd-add', box).onclick = () =>
    openBrowser({
      title: 'Pick a folder with your repos (or one repo)',
      onPick: async (p) => {
        try {
          const r = await api('folders/add', { body: { path: p } });
          await done(`Folder loaded: ${plural(r.repos || 0, 'repo')} found`);
        } catch (e) {
          toast(e.message);
        }
      }
    });
  let d;
  try {
    d = await api('folders');
  } catch (e) {
    $('#fd-body', box).textContent = e.message;
    return;
  }
  const repoRow = (r) =>
    `<div class="list-item fd-repo">${icon('gitrepo', 'class="fd-ico"')}<div class="grow"><b>${esc(r.name)}</b><div class="faint small">${esc(r.kind || '')}${r.duplicate ? ' · same name as another repo, not used' : ''}</div></div>${
      r.github
        ? `<span class="chip ok" title="Connected to GitHub (${esc(r.host || '')})">GitHub · ${esc(r.github)}</span>`
        : `<span class="chip">local only</span><button class="icon-btn" data-fd-hide="${esc(r.path)}" title="Remove from the list (the files stay on disk)">${icon('minus')}</button>`
    }</div>`;
  $('#fd-body', box).outerHTML = `<div id="fd-body">${d.folders
    .map((f) => {
      const shown = f.repos.filter((r) => !r.hidden);
      const hid = f.repos.filter((r) => r.hidden);
      return `<div class="fd-folder"><div class="row fd-head">${icon('folder', 'class="fd-ico"')}<div class="grow"><b class="mono small">${esc(f.path)}</b><div class="faint small">${f.root ? 'Main repos folder (change it in Settings)' : 'Loaded folder'} · ${f.missing ? 'not found' : plural(shown.length, 'repo')}</div></div>${
        f.active
          ? '<span class="chip ok">in use</span>'
          : `<button class="btn sm" data-fd-use="${esc(f.path)}" title="Show only this folder's repos on every page">Use only this</button>`
      }${
        f.root
          ? ''
          : `<button class="icon-btn" data-fd-remove="${esc(f.path)}" title="Remove this folder from the dashboard (the files stay on disk)">${icon('minus')}</button>`
      }</div>
        ${shown.map(repoRow).join('') || '<div class="faint small fd-empty">No git repos found here.</div>'}
        ${hid.length ? `<details class="fd-hidden"><summary class="faint small">Removed from the list (${hid.length})</summary>${hid.map((r) => `<div class="list-item fd-repo"><div class="grow">${esc(r.name)}<div class="faint small mono">${esc(r.path)}</div></div><button class="btn sm" data-fd-unhide="${esc(r.path)}">Restore</button></div>`).join('')}</details>` : ''}</div>`;
    })
    .join('')}</div>`;
  if (d.folders.some((f) => f.active))
    $('.card-head .muted', box).innerHTML =
      'Showing one folder on every page · <a href="#" id="fd-all">show all folders</a>';
  if ($('#fd-all', box))
    $('#fd-all', box).onclick = (e) => (e.preventDefault(), post('folders/active', { path: '' }, 'All folders'));
  $$('[data-fd-use]', box).forEach(
    (b) => (b.onclick = () => post('folders/active', { path: b.dataset.fdUse }, 'Folder in use on every page'))
  );
  $$('[data-fd-hide]', box).forEach(
    (b) =>
      (b.onclick = () =>
        post('repos/hide', { path: b.dataset.fdHide }, 'Removed from the list. The files stay on disk.'))
  );
  $$('[data-fd-unhide]', box).forEach(
    (b) => (b.onclick = () => post('repos/unhide', { path: b.dataset.fdUnhide }, 'Repo restored'))
  );
  $$('[data-fd-remove]', box).forEach(
    (b) =>
      (b.onclick = () =>
        confirm(`Remove ${b.dataset.fdRemove} from the dashboard? The files stay on disk.`) &&
        post('folders/remove', { path: b.dataset.fdRemove }, 'Folder removed'))
  );
}

// ----- Progress: imported sheets can be changed or removed ------------------------------------------------------

async function manageSheet(sh, done) {
  const m = modal(
    sh.file,
    `<div class="stack"><div class="faint small">${esc(sh.sheets.map((x) => `${x.name} (${x.rows.length} rows)`).join(' · '))} · imported ${ago(sh.at)}</div>
    <div class="row" style="gap:8px"><button class="btn" id="sh-view">${icon('docs')} View</button><button class="btn primary" id="sh-edit">${icon('edit')} Change the import</button><button class="btn danger" id="sh-del">${icon('trash')} Remove the sheet</button></div>
    <p class="muted small" style="margin:0"><b>Change the import</b> opens the column mapping again (another header row, other columns, merge or replace). <b>Remove</b> forgets the sheet and removes the modules imported from it.</p></div>`,
    { foot: false, narrow: true }
  );
  $('#sh-view', m.el).onclick = () => (m.close(), viewSheet(sh));
  $('#sh-edit', m.el).onclick = async () => {
    m.close();
    const r = await api('progress/sheet', { body: { id: sh.id } });
    importProgress(done, r.sheet);
  };
  $('#sh-del', m.el).onclick = async () => {
    if (!confirm(`Remove ${sh.file} and the modules imported from it?`)) return;
    const r = await api('progress/sheet/remove', { body: { id: sh.id, confirmed: true } });
    m.close();
    toast(`Sheet removed${r.removed ? ` with ${plural(r.removed, 'module')}` : ''}`);
    done();
  };
}

// ----- Projects: each project with its repos and its own checklist ---------------------------------------------

let projectPick = '';
ROUTES.projects = async (view) => {
  setTitle('Projects', 'Each project with its repos, its rules and its own checklist');
  const [pr, q, prs] = await Promise.all([
    api('projects'),
    api('queue'),
    api('prs?state=open&all=1').catch(() => ({ items: [] }))
  ]);
  S.queue = q;
  const list = pr.profiles || [];
  const cur = list.find((p) => p.slug === (projectPick || pr.activeSlug)) || list[0];
  if (!cur)
    return (view.innerHTML = `<div class="card">${emptyState('folder', 'No projects', 'Add one in Settings → Project.')}</div>`);
  const matched = S.data.repos.filter(
    (r) =>
      (cur.repoMatch?.prefixes || []).some((x) => r.name.startsWith(x)) ||
      (cur.repoMatch?.names || []).includes(r.name) ||
      (cur.slug === pr.activeSlug && r.project)
  );
  // No repo matches the project's names: show every repo in view (the picked folder, or all folders).
  const repos = matched.length || cur.slug !== pr.activeSlug ? matched : S.data.repos;
  const tasks = q.items.filter((i) => (i.project || pr.activeSlug) === cur.slug);
  const reviews = latestReviews(S.data);
  const st = S.data.settings || {};
  const bn = (f) =>
    String(f || '')
      .split(/[\\/]/)
      .filter(Boolean)
      .pop() || f;
  const hasKit = S.data.repos.some((r) => r.kit);
  const openN = (prs.items || []).filter((p) => repos.some((r) => r.name === p.repo)).length;
  const stat = (label, value, hint = '') =>
    `<div class="pj-stat"><div class="faint small">${label}</div><b>${value}</b>${hint ? `<div class="faint small">${hint}</div>` : ''}</div>`;
  view.innerHTML = `<div class="pj-row pj-top">
    <div class="card pj-col"><div class="card-head"><h2>Projects</h2><span class="muted small">${list.length}</span><span class="spacer"></span><button class="btn sm" id="pj-add" title="Add a project">${icon('plus')}</button></div><div class="pj-scroll">${list
      .map(
        (p) =>
          `<button class="list-item proj-item ${p.slug === cur.slug ? 'on' : ''}" data-pj="${esc(p.slug)}"><div class="grow" style="text-align:left"><b>${esc(p.name)}</b><div class="faint small">${p.slug === pr.activeSlug ? 'active' : 'not active'}${p.builtIn ? ' · built-in' : ''}</div></div>${p.slug === pr.activeSlug ? '<span class="chip ok">active</span>' : ''}</button>`
      )
      .join('')}</div></div>
    <div class="card pj-col"><div class="card-head"><h2>${esc(cur.name)}</h2>${cur.slug === pr.activeSlug ? '<span class="chip ok">active</span>' : '<button class="btn sm primary" id="pj-use">Make it active</button>'}<span class="spacer"></span>${cur.builtIn ? '' : `<button class="btn sm" id="pj-edit">${icon('edit')} Edit</button>`}</div>
      <div class="pj-scroll card-pad">
        <div class="pj-stats">${stat('Repos', repos.length, matched.length ? 'match the project' : 'in the folder in use')}${stat('On GitHub', repos.filter((r) => r.github).length, `of ${repos.length}`)}${stat('Open PRs', openN, 'in these repos')}${hasKit ? stat('Kit installed', repos.filter((r) => r.kit?.installed).length, `of ${repos.length}`) : stat('Checklist', tasks.filter((t) => !t.done).length, 'open items')}</div>
        <div class="kv mt"><div>Folder in use</div><div class="mono small">${esc(st.activeFolder || `all folders (${1 + (st.folders || []).length})`)}</div><div>Rules</div><div class="mono small">${esc(
          Object.values(cur.rules || {})
            .filter(Boolean)
            .join(', ') || '–'
        )}</div><div>Repos match</div><div class="small">${esc([...(cur.repoMatch?.prefixes || []).map((x) => `${x}*`), ...(cur.repoMatch?.names || [])].join(', ') || 'by the repo text')}</div>${cur.productionHosts?.length ? `<div>Production hosts</div><div class="mono small">${esc(cur.productionHosts.join(', '))}</div>` : ''}${cur.folders?.root ? `<div>Project folder</div><div class="mono small">${esc(cur.folders.root)}</div>` : ''}</div>
      </div></div>
  </div>
  <div class="pj-row pj-mid">
    <div class="card pj-col"><div class="card-head"><h2>Repos</h2><span class="muted small">${matched.length ? `${repos.length} in your folder` : repos.length ? `${repos.length} in ${esc(st.activeFolder ? bn(st.activeFolder) : 'your folders')} (none match the project names)` : '0 in your folder'}</span></div><div class="pj-scroll">${
      repos
        .map((r) => {
          const open = (prs.items || []).filter((p) => p.repo === r.name).length;
          const rv = reviews.filter((x) => x.repo === r.name);
          const sc = rv.map((x) => x.latest.score).filter((n) => Number.isFinite(n));
          const a2 = sc.length ? Math.round(sc.reduce((s2, n) => s2 + n, 0) / sc.length) : null;
          return `<a href="#" class="list-item" data-go="prs:open" data-repo="${esc(r.name)}">${scoreBadge(a2)}<div class="grow"><b>${esc(r.name)}</b><div class="faint small">${esc(r.kind || '')} · ${open} open PRs · ${rv.length} reviewed${r.github ? ` · ${esc(r.github)}` : ' · local only'}</div></div>${icon('chev', 'style="width:14px;color:var(--faint)"')}</a>`;
        })
        .join('') ||
      '<div class="card-pad muted small">No repo of this project is in your folder. Load a folder below.</div>'
    }</div></div>
    <div class="card pj-col"><div class="card-head"><h2>Project checklist</h2><span class="muted small">${tasks.filter((t) => !t.done).length} open</span><span class="spacer"></span><button class="btn sm primary" id="pj-task">${icon('plus')} Add</button></div><div class="pj-scroll">${tasks.length ? tasks.map(queueRow).join('') : '<div class="card-pad muted small">Tasks, checklists and reminders for this project. They also show in My queue.</div>'}</div></div>
  </div>
    ${foldersCard()}`;
  const again = () => ROUTES.projects(view);
  $$('[data-pj]', view).forEach((b) => (b.onclick = () => ((projectPick = b.dataset.pj), again())));
  if ($('#pj-use', view))
    $('#pj-use', view).onclick = async () => (
      await api('projects/activate', { body: { slug: cur.slug, confirmed: true } }),
      toast(`Project: ${cur.name}`),
      await load(true),
      again()
    );
  if ($('#pj-edit', view)) $('#pj-edit', view).onclick = () => openProjectForm(cur);
  $('#pj-add', view).onclick = () => openProjectForm(null);
  $('#pj-task', view).onclick = () => editQueueItem(null, again, 'checklist', cur.slug);
  bindQueueRows(view, again);
  bindFolders(view, again);
};

// ----- Health: your own guardrails and eval cases, and AI analysis ---------------------------------------------

const _health = ROUTES.health;
ROUTES.health = async (view) => {
  await _health(view);
  if (healthTab === 'guardrails') {
    const g = await api('guardrails');
    const box = document.createElement('div');
    box.innerHTML = `<div class="card mt"><div class="card-head"><h2>Your own guardrails</h2><span class="muted small">kept on this machine in <code>${esc(g.userFile)}</code>; a kit update keeps them</span><div class="right row" style="gap:6px"><button class="btn sm" id="gr-ai">${icon('spark')} Suggest with AI</button><button class="btn sm primary" id="gr-add">${icon('plus')} Add</button></div></div>
      ${g.customRules.length ? `<table><thead><tr><th>Id</th><th>Rule</th><th>On</th><th>Pattern</th><th>Level</th><th></th></tr></thead><tbody>${g.customRules.map((r) => `<tr><td class="mono"><b>${esc(r.id)}</b></td><td><b>${esc(r.title)}</b><div class="faint small">${esc(r.reason || '')}</div></td><td class="small">${r.on === 'file' ? `file ${esc(r.tools || 'any')}` : 'command'}</td><td class="mono small ellipsis" style="max-width:260px">${esc(r.match)}</td><td>${r.enabled === false ? '<span class="chip">off</span>' : r.level === 'ask' ? '<span class="chip warn">asks</span>' : '<span class="chip bad">blocks</span>'}</td><td class="num"><button class="icon-btn" data-gedit="${esc(r.id)}">${icon('edit')}</button><button class="icon-btn" data-gdel="${esc(r.id)}">${icon('trash')}</button></td></tr>`).join('')}</tbody></table>` : '<div class="card-pad muted small">None yet. Add one to block or question a command (for example <code>npm publish</code>) or a file path.</div>'}
      <div class="card-pad" style="border-top:1px solid var(--line)"><div class="row" style="gap:8px"><input id="gr-test" placeholder="Try a command, e.g. git push origin main" style="flex:1"><label class="small muted row" style="gap:4px"><input type="checkbox" id="gr-dash"> as a dashboard run</label><button class="btn sm" id="gr-run">Test</button></div><div id="gr-out" class="small mt"></div></div></div>`;
    view.append(box);
    $('#gr-add', box).onclick = () => editGuardrail(null, () => ROUTES.health(view));
    $$('[data-gedit]', box).forEach(
      (b) =>
        (b.onclick = () =>
          editGuardrail(
            g.customRules.find((r) => r.id === b.dataset.gedit),
            () => ROUTES.health(view)
          ))
    );
    $$('[data-gdel]', box).forEach(
      (b) =>
        (b.onclick = async () =>
          confirm(`Remove guardrail ${b.dataset.gdel}?`) &&
          (await api('guardrails/custom/remove', { body: { id: b.dataset.gdel } }), ROUTES.health(view)))
    );
    const test = async () => {
      const r = await api('guardrails/test', {
        body: { command: $('#gr-test', box).value, dashboard: $('#gr-dash', box).checked }
      });
      $('#gr-out', box).innerHTML =
        r.decision === 'none'
          ? '<span class="chip ok">allowed</span> <span class="muted">No guardrail stops it (Claude Code\'s own permissions still apply).</span>'
          : `<span class="chip ${r.decision === 'deny' ? 'bad' : 'warn'}">${r.decision === 'deny' ? 'blocked' : 'asks'}</span> <span class="mono">${esc(r.message)}</span>`;
    };
    $('#gr-run', box).onclick = test;
    $('#gr-test', box).onkeydown = (e) => e.key === 'Enter' && test();
    $('#gr-ai', box).onclick = () => {
      const audit = g.audit
        .slice(0, 40)
        .map((a) => `- ${a.decision} ${(a.rules || []).join(',')}: ${String(a.target || '').slice(0, 120)}`)
        .join('\n');
      openAsk(
        S.data.settings.defaultRepo || S.data.repos.find((r) => r.project)?.name || '',
        `Suggest guardrails for this team. The kit guardrails (M1–M8, R1–R2, T1–T3) already exist. Our own rules: ${JSON.stringify(g.customRules.map((r) => ({ id: r.id, title: r.title, on: r.on, match: r.match })))}. Production hosts: ${g.productionHosts.join(', ') || 'none'}. Protected branches: ${g.protectedBranches.join(', ')}.\nRecent blocks and questions:\n${audit || '(none)'}\n\nLook at this repo's scripts, CI and package.json (read-only) and propose at most 5 new rules as a table: title, on (command or file), a regular expression, deny or ask, and why. Only rules that a real mistake would hit; no duplicates of the kit's. Do not change any file.`
      );
    };
  }
  if (healthTab === 'evals') {
    const e = await api('evals');
    const mineCases = e.cases.filter((c) => c.local);
    const box = document.createElement('div');
    box.innerHTML = `<div class="card mt"><div class="card-head"><h2>Your eval cases</h2><span class="muted small">in <code>${esc(e.localDir)}</code></span><div class="right"><button class="btn sm primary" id="ev-add">${icon('plus')} Add a case</button></div></div>
      ${mineCases.length ? mineCases.map((c) => `<div class="list-item" style="cursor:default"><div class="grow"><b>${esc(c.id)}</b> <span class="chip outline">${esc(c.status || 'seed')}</span><div class="faint small">${esc(c.prUrl || '')} · ${plural(c.expect, 'known defect')}${c.expectMerge ? ` · expects ${esc(c.expectMerge)}` : ''}</div></div><button class="btn sm primary" data-evrun="${esc(c.id)}">${icon('play')} Score a run</button><button class="icon-btn" data-evedit="${esc(c.id)}">${icon('edit')}</button><button class="icon-btn" data-evdel="${esc(c.id)}">${icon('trash')}</button></div>`).join('') : '<div class="card-pad muted small">No cases yet. A case lists the defects a PR really has; scoring a review run against it shows whether a kit change made reviews better or worse. No AI, no tokens.</div>'}</div>`;
    view.append(box);
    $('#ev-add', box).onclick = () => editEvalCase(null, () => ROUTES.health(view));
    $$('[data-evedit]', box).forEach(
      (b) =>
        (b.onclick = () =>
          editEvalCase(
            mineCases.find((c) => c.id === b.dataset.evedit),
            () => ROUTES.health(view)
          ))
    );
    $$('[data-evdel]', box).forEach(
      (b) =>
        (b.onclick = async () =>
          confirm(`Remove case ${b.dataset.evdel}?`) &&
          (await api('evals/case/remove', { body: { id: b.dataset.evdel } }), ROUTES.health(view)))
    );
    $$('[data-evrun]', box).forEach(
      (b) =>
        (b.onclick = () => {
          const m = modal(
            `Score a review run: ${b.dataset.evrun}`,
            `<div class="stack"><label class="field">Review run (folder)<input id="ev-dir" placeholder="${esc(S.data.settings.reportsDir || '')}\\<repo>\\pr-<n>\\run-<n>"></label><button class="btn sm" id="ev-browse" style="align-self:flex-start">${icon('folder')} Browse</button><p class="muted small" style="margin:0">Runs the kit's eval script on that folder (no AI). Then use <b>Ask Claude</b> in the result to explain a failed check.</p></div>`,
            {
              okLabel: 'Score it',
              onOk: async () => {
                const j = await api('evals/run', {
                  body: { caseId: b.dataset.evrun, runDir: $('#ev-dir', m.el).value }
                });
                openDrawer(j.id);
                pollJobs();
              }
            }
          );
          $('#ev-browse', m.el).onclick = () =>
            openBrowser({
              title: 'Pick the review run folder',
              start: S.data.settings.reportsDir || '',
              onPick: (p) => ($('#ev-dir', m.el).value = p)
            });
        })
    );
  }
};

function editGuardrail(r, done) {
  const x = r || { on: 'command', level: 'deny', tools: 'any', enabled: true };
  const m = modal(
    r ? `Edit ${r.id}` : 'New guardrail',
    `<div class="stack">
      <label class="field">Title<input id="g-title" value="${esc(x.title || '')}" placeholder="For example: No npm publish"></label>
      <div class="grid g3"><label class="field">Checks<select id="g-on"><option value="command" ${x.on === 'command' ? 'selected' : ''}>a shell command</option><option value="file" ${x.on === 'file' ? 'selected' : ''}>a file path</option></select></label>
        <label class="field">Then<select id="g-level"><option value="deny" ${x.level === 'deny' ? 'selected' : ''}>block it</option><option value="ask" ${x.level === 'ask' ? 'selected' : ''}>ask me first</option></select></label>
        <label class="field" id="g-tools-f" ${x.on === 'file' ? '' : 'hidden'}>For<select id="g-tools">${['any', 'write', 'read'].map((t) => `<option ${x.tools === t ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
      <label class="field">Match<input id="g-match" class="mono" value="${esc(x.match || '')}" placeholder="npm publish"><span class="help"><label class="row" style="gap:6px;display:inline-flex"><input type="checkbox" id="g-plain" ${r ? '' : 'checked'}> plain text</label> (untick to write a regular expression, e.g. <code>\\bnpm\\s+publish\\b</code>)</span></label>
      <label class="field">Why (shown when it stops something)<input id="g-reason" value="${esc(x.reason || '')}" placeholder="Publishing is done by CI"></label>
      <label class="field">What to do instead<input id="g-fix" value="${esc(x.fix || '')}" placeholder="Tag a release"></label>
      <label class="check-row small"><input type="checkbox" id="g-on2" ${x.enabled !== false ? 'checked' : ''}><span>On</span></label>
    </div>`,
    {
      okLabel: r ? 'Save' : 'Add',
      onOk: async () => {
        await api('guardrails/custom/save', {
          body: {
            id: r?.id,
            title: $('#g-title', m.el).value,
            on: $('#g-on', m.el).value,
            level: $('#g-level', m.el).value,
            tools: $('#g-tools', m.el).value,
            match: $('#g-match', m.el).value,
            plain: $('#g-plain', m.el).checked,
            reason: $('#g-reason', m.el).value,
            fix: $('#g-fix', m.el).value,
            enabled: $('#g-on2', m.el).checked
          }
        });
        toast('Saved: it applies to the next command Claude runs');
        done();
      }
    }
  );
  $('#g-on', m.el).onchange = (e) => ($('#g-tools-f', m.el).hidden = e.target.value !== 'file');
}

function editEvalCase(c, done) {
  const x = c || { status: 'seed', minRecall: 0.8, defects: [] };
  const m = modal(
    c ? `Edit ${c.id}` : 'New eval case',
    `<div class="stack">
      <div class="grid g2"><label class="field">Case id<input id="e-id" value="${esc(x.id || '')}" ${c ? 'readonly' : ''} placeholder="pr-22-settings-list"></label><label class="field">PR link<input id="e-pr" value="${esc(x.prUrl || '')}" placeholder="https://github.com/org/repo/pull/22"></label></div>
      <div class="grid g3"><label class="field">Expected result<select id="e-merge"><option value="">any</option>${['OK TO MERGE', 'MERGE WITH WAIVERS', 'DO NOT MERGE'].map((v) => `<option ${x.expectMerge === v ? 'selected' : ''}>${v}</option>`).join('')}</select></label><label class="field">Must find at least<select id="e-recall">${[0.5, 0.6, 0.7, 0.8, 0.9, 1].map((v) => `<option value="${v}" ${Number(x.minRecall) === v ? 'selected' : ''}>${Math.round(v * 100)}% of the defects</option>`).join('')}</select></label><label class="field">Status<select id="e-status"><option value="seed" ${x.status !== 'confirmed' ? 'selected' : ''}>seed (not checked yet)</option><option value="confirmed" ${x.status === 'confirmed' ? 'selected' : ''}>confirmed by a person</option></select></label></div>
      <div class="field"><span>Known defects (one per line: <code>file | lines | severity</code>, e.g. <code>tests/settings/02.spec.ts | 40-44 | High</code>). Leave empty for a clean PR.</span><textarea id="e-def" rows="5" class="mono">${esc((x.defects || []).map((d) => `${d.file} | ${(d.lines || []).join('-')} | ${d.severity}`).join('\n'))}</textarea></div>
    </div>`,
    {
      okLabel: 'Save case',
      onOk: async () => {
        const expect = $('#e-def', m.el)
          .value.split('\n')
          .map((l) => l.split('|').map((s) => s.trim()))
          .filter((p) => p[0])
          .map(([file, lines, severity]) => ({ file, lines, severity }));
        await api('evals/case/save', {
          body: {
            id: $('#e-id', m.el).value,
            prUrl: $('#e-pr', m.el).value,
            expectMerge: $('#e-merge', m.el).value,
            minRecall: $('#e-recall', m.el).value,
            status: $('#e-status', m.el).value,
            expect
          }
        });
        toast('Case saved');
        done();
      }
    }
  );
}

// ---------------------------------------------------------------------------------------------------------------
// ----- Round 12: Feedback points by PR and priority; saved answers; back button; kept filters ----------------

const loadSaved = async () => {
  const r = await api('saved').catch(() => ({ items: [] }));
  savedByKey = new Map(r.items.filter((x) => x.key).map((x) => [x.key, x]));
  return r.items;
};
ROUTES.points = async (view) => {
  setTitle(
    'Feedback points',
    'Review comments on the open PRs (people and review bots), most important first. Pick a repo and a PR to see its points. Read from GitHub, no AI'
  );
  const draw = async (fresh = false) => {
    view.innerHTML = `<div class="card card-pad mb"><div class="row" style="gap:12px;flex-wrap:wrap">
        <label class="row small" style="gap:6px"><span class="muted">Repo</span><select id="pt-repo"><option value="">All ${esc(S.data.project.name)} repos</option>${S.data.repos
          .filter((r) => r.project || !S.data.repos.some((x) => x.project))
          .map((r) => `<option ${pointFilter.repo === r.name ? 'selected' : ''}>${esc(r.name)}</option>`)
          .join('')}</select></label>
        <div class="seg" id="pt-state" title="Which pull requests">${[
          ['open', 'Open'],
          ['merged', 'Merged'],
          ['closed', 'Closed'],
          ['all', 'All']
        ]
          .map(
            ([v, l]) =>
              `<button class="${(pointFilter.state || 'open') === v ? 'on' : ''}" data-pst="${v}">${l}</button>`
          )
          .join('')}</div>
        <label class="row small" style="gap:6px"><span class="muted">Pull request</span><select id="pt-pr" style="min-width:260px;max-width:440px"><option>Loading…</option></select></label>
        <span class="spacer"></span><span class="faint small" id="pt-at"></span><button class="btn sm" id="pt-fresh" title="Read the comments from GitHub again">${icon('refresh')} Reload</button></div></div>
      <div id="pt-body"><div class="card card-pad"><div class="skeleton"></div><div class="skeleton mt"></div></div></div>`;
    $('#pt-repo', view).onchange = (e) => ((pointFilter.repo = e.target.value), (pointFilter.pr = ''), draw());
    $$('#pt-state button', view).forEach(
      (b) =>
        (b.onclick = (e) => (e.stopPropagation(), (pointFilter.state = b.dataset.pst), (pointFilter.pr = ''), draw()))
    );
    $('#pt-fresh', view).onclick = () => draw(true);
    const [d] = await Promise.all([
      api(
        `points?state=${pointFilter.state || 'open'}&${pointFilter.repo ? `repo=${encodeURIComponent(pointFilter.repo)}&` : ''}${fresh ? 'fresh=1' : ''}`
      ).catch((e) => ({ error: e.message, points: [], prs: [] })),
      loadSaved()
    ]);
    const body = $('#pt-body', view);
    if (!body) return;
    if (d.error)
      return (body.innerHTML = `<div class="card">${emptyState('chat', 'Cannot load feedback', esc(d.error), '<a class="btn primary" href="#/connections">Connections</a>')}</div>`);
    if (pointFilter.pr && !d.prs.some((x) => `${x.repo}#${x.number}` === pointFilter.pr)) pointFilter.pr = '';
    const per = (pr) =>
      d.points.filter((p) => p.kind !== 'summary' && `${p.repo}#${p.pr}` === `${pr.repo}#${pr.number}`).length;
    $('#pt-pr', view).innerHTML =
      `<option value="">All ${{ open: 'open', merged: 'merged', closed: 'closed', all: '' }[pointFilter.state || 'open']} PRs (${d.prs.length})</option>${d.prs.map((x) => `<option value="${esc(`${x.repo}#${x.number}`)}" ${pointFilter.pr === `${x.repo}#${x.number}` ? 'selected' : ''}>${pointFilter.repo ? '' : `${esc(x.repo)} `}#${x.number} · ${esc(String(x.title).slice(0, 60))}${(pointFilter.state || 'open') === 'all' && x.state !== 'open' ? ` [${esc(x.state)}]` : ''} (${per(x)})</option>`).join('')}`;
    $('#pt-pr', view).onchange = (e) => ((pointFilter.pr = e.target.value), redraw());
    $('#pt-at', view).textContent =
      `Read ${ago(d.at)} · newest ${d.prs.length} ${pointFilter.state && pointFilter.state !== 'all' ? pointFilter.state : ''} PR${d.prs.length === 1 ? '' : 's'}`;
    const redraw = (keepFocus) => {
      // Counts follow every filter except the priority itself, so the tabs say what each one holds.
      const base = pointsHtml(d.points, { byPr: true, skipPrio: true });
      const inView = d.points.filter((p) => base.ids.has(p.id));
      const c = { all: inView.length, High: 0, Medium: 0, Low: 0 };
      inView.forEach((p) => c[p.priority]++);
      const r = pointsHtml(d.points, { byPr: true, showPr: !pointFilter.pr });
      const pr = d.prs.find((x) => `${x.repo}#${x.number}` === pointFilter.pr);
      body.innerHTML = `<div class="prio-tabs mb">${[
        ['all', 'All', ''],
        ['High', 'High', 'security, bugs, changes asked'],
        ['Medium', 'Medium', 'should be fixed'],
        ['Low', 'Low', 'nits and suggestions']
      ]
        .map(
          ([k, l, hint]) =>
            `<button class="prio-tab ${k.toLowerCase()} ${pointFilter.prio === k ? 'on' : ''}" data-prio="${k}" title="${esc(hint)}"><span>${l}</span><b>${c[k]}</b></button>`
        )
        .join('')}</div>
        <div class="card"><div class="card-head" style="flex-wrap:wrap;gap:10px"><h2>${pr ? `<a href="${esc(pr.url || `https://github.com/${pr.repo}/pull/${pr.number}`)}" target="_blank" rel="noopener">#${pr.number}</a> ${esc(pr.title)}` : plural(r.count, 'point')}</h2>${pr ? `<span class="muted small">${esc(pr.repo)} · ${plural(r.count, 'point')}</span>` : ''}<span class="spacer"></span>${pointFilters({ prio: false })}</div>${r.html}</div>
        <p class="faint small">Priority comes from the reviewer's own words (critical, bug, must, nit …): check it before you act. A check you save (${icon('save', 'style="width:12px;vertical-align:-2px"')} in the run panel) stays on its point until you remove it.</p>
        ${d.problems?.length ? `<div class="notice warn mt">${icon('warn')}<div>${d.problems.map(esc).join('<br>')}</div></div>` : ''}`;
      $$('[data-prio]', body).forEach((b) => (b.onclick = () => ((pointFilter.prio = b.dataset.prio), redraw())));
      bindPoints(body, d.points, redraw);
      if (keepFocus) $('#pf-q', body)?.focus();
    };
    redraw();
  };
  draw();
};

// Back: every page has it. It goes to the page you came from in the dashboard, or Home when there is none.
const backStack = (() => {
  try {
    return JSON.parse(sessionStorage.getItem('aikit-back') || '[]');
  } catch {
    return [];
  }
})();
let goingBack = false;
function trackBack() {
  const h = location.hash || '#/home';
  if (goingBack) goingBack = false;
  else if (backStack[backStack.length - 1] !== h) backStack.push(h);
  backStack.splice(0, Math.max(0, backStack.length - 30));
  try {
    sessionStorage.setItem('aikit-back', JSON.stringify(backStack));
  } catch {
    /* fine */
  }
  const b = $('#back');
  if (b) {
    const home = ['', '#', '#/', '#/home'].includes(h);
    b.disabled = backStack.length < 2 && home;
    b.title = backStack.length >= 2 ? 'Back to the previous page' : 'Back to Home';
  }
}
function goBack() {
  if (backStack.length >= 2) {
    backStack.pop();
    goingBack = true;
    location.hash = backStack[backStack.length - 1];
  } else location.hash = '#/home';
}

// Filters and picks are kept on this computer, so a page looks the same when you come back (until you change them).
const KEEP = {
  pointFilter: [() => pointFilter, (v) => (pointFilter = { ...pointFilter, ...v })],
  docFilter: [() => docFilter, (v) => (docFilter = { ...docFilter, ...v })],
  activityTab: [() => activityTab, (v) => (activityTab = v)],
  activityDays: [() => activityDays, (v) => (activityDays = v)],
  rulesTab: [() => rulesTab, (v) => (rulesTab = v)],
  progStatus: [() => progStatus, (v) => (progStatus = v)],
  trendTab: [() => trendTab, (v) => (trendTab = v)],
  peopleRepo: [() => peopleRepo, (v) => (peopleRepo = v)],
  healthTab: [() => healthTab, (v) => (healthTab = v)],
  settingsTab: [() => settingsTab, (v) => (settingsTab = v)],
  fileSort: [() => fileSort, (v) => (fileSort = v)]
};
function restoreKept() {
  try {
    const saved = JSON.parse(localStorage.getItem('aikit-kept') || '{}');
    for (const [k, [, set]] of Object.entries(KEEP)) if (saved[k] !== undefined && saved[k] !== null) set(saved[k]);
  } catch {
    /* fresh start */
  }
}
function storeKept() {
  try {
    localStorage.setItem(
      'aikit-kept',
      JSON.stringify(Object.fromEntries(Object.entries(KEEP).map(([k, [get]]) => [k, get()])))
    );
  } catch {
    /* storage off */
  }
}

// Wide tables scroll sideways inside their card instead of squeezing their columns.
function wrapTables(root = document) {
  for (const t of root.querySelectorAll('table:not(.no-wrap)')) {
    if (t.parentElement?.classList.contains('tbl-wrap') || t.closest('.md, .md-view, .sheet-view')) continue;
    const w = document.createElement('div');
    w.className = 'tbl-wrap';
    t.replaceWith(w);
    w.append(t);
  }
}

// ----- Flow: a run as a graph of its steps -------------------------------------------------------------------------

const FLOW_KIND = [
  [(x) => x.name === 'Text', 'text', 'chat', 'Claude says'],
  [(x) => ['Task', 'Agent'].includes(x.name), 'agent', 'bot', 'Sub-agent'],
  [(x) => /code-review-scan/.test(x.what), 'scan', 'search', 'Kit scan of the PR'],
  [(x) => /review-slices/.test(x.what), 'slices', 'docs', 'Diff slices'],
  [(x) => /code-review-report|review-report\.mjs/.test(x.what), 'report', 'file', 'Report and PDF'],
  [(x) => x.name === 'Bash' && /(^|&&\s*|\s)gh\s/.test(x.what), 'gh', 'pr', 'GitHub (gh)'],
  [(x) => x.name === 'Bash' && /(^|&&\s*|\s)git\s/.test(x.what), 'git', 'pr', 'Git'],
  [(x) => x.name === 'Bash' && /(^|&&\s*)node\s/.test(x.what), 'script', 'terminal', 'Kit script'],
  [(x) => x.name === 'Bash', 'shell', 'terminal', 'Shell'],
  [(x) => x.name === 'Read' && /\.md$/i.test(x.what), 'readmd', 'book', 'Reads rules and guides'],
  [(x) => x.name === 'Read', 'read', 'file', 'Reads code'],
  [(x) => ['Grep', 'Glob'].includes(x.name), 'search', 'search', 'Searches'],
  [(x) => ['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(x.name), 'write', 'edit', 'Writes'],
  [(x) => x.name === 'TodoWrite', 'todo', 'check', 'Plans the steps'],
  [() => true, 'other', 'spark', 'Tool']
];
const flowKind = (x) => {
  const k = FLOW_KIND.find(([t]) => t(x));
  return { kind: k[1], ic: k[2], label: k[3] };
};
const fmtDur = (ms) =>
  ms == null
    ? '–'
    : ms < 1000
      ? `${Math.max(0, Math.round(ms))} ms`
      : ms < 60_000
        ? `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`
        : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;

/** Consecutive steps of the same kind become one node; a sub-agent becomes a branch with its own steps. */
function flowGroups(steps, parent, now) {
  const mine = steps.filter((x) => (x.parent || null) === parent);
  const groups = [];
  for (const st of mine) {
    const k = flowKind(st);
    const last = groups[groups.length - 1];
    if (last && last.kind === k.kind && k.kind !== 'agent') last.items.push(st);
    else groups.push({ ...k, items: [st] });
  }
  for (const g of groups) {
    g.start = Math.min(...g.items.map((x) => x.start));
    g.end = g.items.some((x) => !x.end) ? null : Math.max(...g.items.map((x) => x.end));
    g.ms = (g.end || now) - g.start;
    g.blocked = g.items.filter((x) => x.blocked).length;
    g.errors = g.items.filter((x) => x.error && !x.blocked).length;
    if (g.kind === 'agent') g.children = flowGroups(steps, g.items[0].id, now);
  }
  return groups;
}

const flowOpen = new Set();
async function drawFlow(box, id) {
  let d;
  try {
    d = await api(`jobs/${encodeURIComponent(id)}/flow`);
  } catch (e) {
    box.innerHTML = `<div class="notice bad">${esc(e.message)}</div>`;
    return;
  }
  if (!d.ai) {
    box.innerHTML = emptyState(
      'terminal',
      'A script run',
      'Scripts run in one step: see the Terminal view. The flow graph is for Claude runs.'
    );
    return;
  }
  const now = Date.now();
  const sum = d.summary;
  if (!d.steps.length || !sum) {
    box.innerHTML = emptyState(
      'spark',
      d.status === 'running' ? 'Starting Claude…' : 'No steps recorded',
      d.status === 'running'
        ? `Claude Code is starting${d.model ? ` (${esc(d.model)})` : ''}. Steps show here as they happen.`
        : 'This run was started before the flow was recorded.'
    );
    return;
  }
  const groups = flowGroups(d.steps, null, now);
  const total = Math.max(1, sum.totalMs);
  const part = (ms) => `${Math.max(0, (ms / total) * 100).toFixed(1)}%`;
  const node = (g, depth = 0) => {
    const key = `${g.kind}:${g.items[0].id}`;
    const open = flowOpen.has(key);
    const running = g.end === null && d.status === 'running';
    const n = g.items.length;
    const what =
      g.kind === 'text'
        ? esc(g.items[g.items.length - 1].what)
        : g.kind === 'agent'
          ? `<b>${esc(g.items[0].agent || 'sub-agent')}</b> · ${esc(g.items[0].what)}`
          : n === 1
            ? `<span class="mono">${esc(g.items[0].what || g.items[0].name)}</span>`
            : `${n} steps`;
    const status = running ? 'run' : g.blocked ? 'blocked' : g.errors ? 'err' : 'ok';
    return `<div class="fl-node ${g.kind} ${status} ${g.kind === 'text' ? 'say' : ''}" style="--depth:${depth}">
      <button class="fl-card" data-fl="${esc(key)}" ${n > 1 || g.kind === 'agent' ? '' : 'data-single'}>
        <span class="fl-ic">${icon(g.ic)}</span>
        <span class="fl-body"><span class="fl-title">${esc(g.label)}${n > 1 && g.kind !== 'text' ? ` <span class="fl-n">×${n}</span>` : ''}${g.blocked ? ` <span class="chip warn">${g.blocked} blocked</span>` : ''}${g.errors ? ` <span class="chip bad">${g.errors} error${g.errors > 1 ? 's' : ''}</span>` : ''}</span><span class="fl-what ellipsis">${what}</span></span>
        <span class="fl-time">${running ? '<span class="spin-dot"></span>' : ''}${fmtDur(g.ms)}</span>
      </button>
      ${open && n > 1 && g.kind !== 'agent' ? `<div class="fl-items">${g.items.map((x) => `<div class="fl-item ${x.blocked ? 'blocked' : x.error ? 'err' : ''}"><span class="mono ellipsis" title="${esc(x.what)}">${esc(x.what || x.name)}</span><span class="faint small">${fmtDur((x.end || now) - x.start)}</span></div>${x.note ? `<div class="fl-note">${esc(x.note)}</div>` : ''}`).join('')}</div>` : ''}
      ${g.kind === 'agent' ? `<div class="fl-branch">${(g.children || []).map((c) => node(c, depth + 1)).join('') || '<div class="faint small" style="padding:6px 10px">working…</div>'}</div>` : ''}
    </div>`;
  };
  const statusNode =
    d.status === 'running'
      ? '<div class="fl-end run"><span class="spin-dot"></span> Running…</div>'
      : `<div class="fl-end ${d.status === 'done' ? 'ok' : d.status === 'stopped' ? 'paused' : 'err'}">${icon(d.status === 'done' ? 'check' : d.status === 'stopped' ? 'pause' : 'warn')} ${d.status === 'done' ? 'Finished' : d.status === 'stopped' ? 'Paused' : 'Stopped with an error'} · ${fmtDur(sum.totalMs)}</div>`;
  const tips = [];
  if (sum.blocked)
    tips.push(
      `<b>${plural(sum.blocked, 'step was', 'steps were')} refused</b>${
        sum.denials.length
          ? `: ${sum.denials
              .slice(0, 3)
              .map((x) => `<code>${esc(x.tool)}${x.what ? ` ${esc(x.what.slice(0, 50))}` : ''}</code>`)
              .join(', ')}`
          : ''
      }. You don't need to change any setting: dashboard runs refuse anything that is not read-only or that leaves the repo and the reports folder, on purpose. Claude then uses another way, which costs a little time. Open the steps marked <i>blocked</i> to see each one.`
    );
  if (sum.startupMs > 15_000)
    tips.push(
      `Claude Code took ${fmtDur(sum.startupMs)} to start (MCP servers and settings load first). Fewer MCP servers start faster.`
    );
  if (sum.mdReads > 12)
    tips.push(
      `${sum.mdReads} rule and guide files were read. Quick review reads fewer; your own rules (My kit) add more.`
    );
  box.innerHTML = `<div class="flow">
    <div class="fl-sum">
      <div><span>Total</span><b>${fmtDur(sum.totalMs)}</b></div><div><span>Start-up</span><b>${fmtDur(sum.startupMs)}</b></div><div><span>Claude thinking</span><b>${fmtDur(sum.thinkMs)}</b></div><div><span>Tools</span><b>${fmtDur(sum.toolMs)}</b></div><div><span>Steps</span><b>${sum.tools}</b></div><div><span>Files read</span><b>${sum.reads}${sum.mdReads ? ` <small>(${sum.mdReads} .md)</small>` : ''}</b></div><div><span>Sub-agents</span><b>${sum.agents}</b></div><div class="${sum.blocked ? 'warn' : ''}"><span>Blocked</span><b>${sum.blocked}</b></div>
      <div class="tok" title="${esc(`new input ${fmtK(sum.tokens.input)} · output ${fmtK(sum.tokens.output)} · cache read ${fmtK(sum.tokens.cacheRead)} · cache write ${fmtK(sum.tokens.cacheWrite)} · ${sum.tokens.replies} replies`)}"><span>Tokens${d.status === 'running' ? ' <i class="live-dot"></i> live' : ''}</span><b>${fmtK(sum.tokens.total)}</b></div><div class="tok"><span>New tokens <small>(what costs most)</small></span><b>${fmtK(sum.tokens.fresh)}</b></div>
    </div>
    <div class="fl-bar" title="Where the time went"><i class="b-start" style="width:${part(sum.startupMs || 0)}"></i><i class="b-think" style="width:${part(sum.thinkMs)}"></i><i class="b-tools" style="width:${part(sum.toolMs)}"></i></div>
    <div class="legend row small" style="gap:12px;margin:6px 0 12px"><div><i class="b-start"></i>start-up</div><div><i class="b-think"></i>Claude thinking</div><div><i class="b-tools"></i>tools and scripts</div>${d.model ? `<span class="faint">model ${esc(d.model)}</span>` : ''}</div>
    ${tips.length ? `<div class="notice warn small mb">${icon('info')}<div>${tips.join('<br>')}</div></div>` : ''}
    <div class="fl-graph"><div class="fl-start">${icon('play')} Started · ${esc(d.label)}</div>${groups.map((g) => node(g)).join('')}${statusNode}</div>
    ${sum.longest.length ? `<details class="mt"><summary class="small muted">Slowest steps</summary>${sum.longest.map((x) => `<div class="fl-item"><span class="mono ellipsis">${esc(x.name)}: ${esc(x.what)}</span><span class="faint small">${fmtDur(x.ms)}</span></div>`).join('')}</details>` : ''}
  </div>`;
  $$('[data-fl]', box).forEach(
    (b) =>
      (b.onclick = () =>
        b.hasAttribute('data-single')
          ? null
          : (flowOpen.has(b.dataset.fl) ? flowOpen.delete(b.dataset.fl) : flowOpen.add(b.dataset.fl),
            drawFlow(box, id)))
  );
}

/** Health → Commands in sync: are the commands and agents Claude Code runs the same as the kit's? */
async function healthSync(view, tabs, bindTabs) {
  const r = await api('command-sync');
  const chip = (st) =>
    st === 'same'
      ? '<span class="chip ok">in sync</span>'
      : st === 'missing'
        ? '<span class="chip bad">not installed</span>'
        : '<span class="chip warn">different</span>';
  const bad = r.rows.filter((x) => x.status !== 'same');
  view.innerHTML = `${tabs}
    <div class="grid g3 mb">${stat('In sync', r.same, 'same as the kit')}${stat('Different', r.different, r.different ? 'Claude Code runs an older or edited copy' : 'none')}${stat('Not installed', r.missing, r.missing ? 'Claude Code cannot find these' : 'none')}</div>
    ${
      bad.length
        ? `<div class="notice warn mb">${icon('warn')}<div><b>${plural(bad.length, 'command or agent differs', 'commands or agents differ')}</b> from the kit. A command then behaves one way in the terminal and another way here, or is not found. Update the installed copies in a terminal (nothing is changed from this page):<div class="row mt" style="gap:8px"><code class="mono small">${esc(r.fix)}</code><button class="btn sm" id="sy-copy">${icon('copy')} Copy</button></div></div></div>`
        : `<div class="notice ok mb">${icon('check')}<div>Every kit command and agent Claude Code uses is the same as the kit. The terminal and the dashboard run the same steps.</div></div>`
    }
    <div class="card"><div class="card-head"><h2>Commands and agents</h2><span class="muted small">compared with <code>${esc(r.claudeHome)}</code> (folder paths ignored)</span></div>
      <table><thead><tr><th>Name</th><th>Kind</th><th>Status</th><th class="num">Kit copy changed</th><th class="num">Installed copy</th></tr></thead><tbody>${[
        ...bad,
        ...r.rows.filter((x) => x.status === 'same')
      ]
        .map(
          (x) =>
            `<tr><td><b class="mono">${x.kind === 'command' ? '/' : ''}${esc(x.name)}</b></td><td class="small">${esc(x.kind)}</td><td>${chip(x.status)}</td><td class="num small muted">${x.sourceAt ? ago(new Date(x.sourceAt).toISOString()) : '–'}</td><td class="num small muted">${x.installedAt ? ago(new Date(x.installedAt).toISOString()) : '–'}</td></tr>`
        )
        .join('')}</tbody></table></div>
    <p class="faint small">Why a run can be slower here than in the terminal: open a run and look at its <b>Flow</b> view. It shows the start-up time, each step and how long it took, sub-agents, and any step that was blocked.</p>`;
  bindTabs();
  if ($('#sy-copy', view)) $('#sy-copy', view).onclick = () => copy(r.fix);
}

/** A menu inside a scrolling table would be cut off: show it fixed next to its button, above it when there is no room below. */
function placeMenu(menu, btn) {
  if (menu.hidden) return;
  const r = btn.getBoundingClientRect();
  Object.assign(menu.style, {
    position: 'fixed',
    right: `${Math.max(8, innerWidth - r.right)}px`,
    left: 'auto',
    top: `${r.bottom + 6}px`,
    maxHeight: `${Math.max(240, innerHeight - 24)}px`,
    overflowY: 'auto'
  });
  const h = menu.offsetHeight;
  if (r.bottom + 6 + h > innerHeight - 8)
    menu.style.top = `${Math.max(8, Math.min(r.top - h - 6, innerHeight - h - 8))}px`;
  const close = (e) => {
    if (e?.target instanceof Node && menu.contains(e.target)) return;
    menu.hidden = true;
    removeEventListener('scroll', close, true);
    removeEventListener('resize', close);
  };
  addEventListener('scroll', close, true);
  addEventListener('resize', close);
}

/** A run on this PR (running, waiting for an answer, or paused): shown on its row, opens the run. */
function prJobChip(p) {
  const j = (S.data?.jobs || []).find(
    (x) =>
      x.ai &&
      /\/pull\/\d+/.test(x.target || '') &&
      x.target.replace(/\/$/, '').endsWith(`/${p.repo}/pull/${p.number}`) &&
      (x.status === 'running' || jobState(x) === 'waiting' || x.status === 'stopped')
  );
  if (!j) return '';
  const st = jobState(j);
  const label =
    st === 'running' ? `${esc(j.label)} · ${duration(j)}` : st === 'waiting' ? 'Claude asks you something' : 'Paused';
  return `<button class="chip run-chip ${st}" data-openjob="${esc(j.id)}" title="Open the run">${st === 'running' ? '<span class="spin-dot"></span>' : icon(st === 'waiting' ? 'chat' : 'pause', 'style="width:12px"')} ${label}</button>`;
}
/** One word for where a run is: running, waiting (Claude asked a question), paused, done, failed. */
function jobState(j) {
  if (j.status === 'running') return 'running';
  if (j.ai && j.canReply && (j.options || []).length) return 'waiting';
  if (j.status === 'stopped') return 'paused';
  if (j.status === 'done' || j.status === 'issues') return 'done';
  return 'failed';
}

/** Keep the run chips on the Pull requests rows up to date without reloading the list. */
function updatePrChips() {
  $$('#pr-body tr[data-pr]').forEach((row) => {
    const [repo, n] = row.dataset.pr.split('|');
    const cell = row.children[4];
    if (!cell) return;
    cell.querySelector('.run-chip')?.remove();
    const html = prJobChip({ repo, number: Number(n) });
    if (html) cell.insertAdjacentHTML('afterbegin', html);
    const b = cell.querySelector('[data-openjob]');
    if (b) b.onclick = (e) => (e.stopPropagation(), openDrawer(b.dataset.openjob));
  });
}

// ----- Files: one table everywhere (name, type, size, modified, location), sorted the way you pick ------------------

let fileSort = 'date-desc';
const FILE_SORTS = [
  ['date-desc', 'Newest first'],
  ['date-asc', 'Oldest first'],
  ['name-asc', 'Name A–Z'],
  ['name-desc', 'Name Z–A'],
  ['size-desc', 'Largest first'],
  ['size-asc', 'Smallest first'],
  ['type-asc', 'Type']
];
const FILE_TYPE = {
  pdf: 'PDF report',
  html: 'Web report',
  summary: 'Summary',
  findings: 'Findings data',
  scan: 'Scan data',
  other: 'File'
};
const fileTypeOf = (f) =>
  /-pr-summary\.md$/.test(f.name)
    ? 'PR summary'
    : /-brief\.md$/.test(f.name)
      ? 'Review brief'
      : /\.diff$/.test(f.name)
        ? 'Diff'
        : FILE_TYPE[f.kind] || 'File';
const fileSortSelect = () =>
  `<label class="row small ft-sort" style="gap:6px"><span class="muted">Sort</span><select data-fsort>${FILE_SORTS.map(([v, l]) => `<option value="${v}" ${fileSort === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
function sortFiles(files) {
  const [by, dir] = fileSort.split('-');
  const k = (f) =>
    by === 'date'
      ? Date.parse(f.at || 0) || 0
      : by === 'size'
        ? f.size || 0
        : by === 'type'
          ? fileTypeOf(f)
          : f.name.toLowerCase();
  return [...files].sort((a, b) => {
    const x = k(a);
    const y = k(b);
    const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
    return dir === 'desc' ? -c : c || a.name.localeCompare(b.name);
  });
}
function fileTable(files, href, { compact = false } = {}) {
  if (!files.length) return emptyState('file', 'No files', 'This run has not written any files yet.');
  return `<table class="ftable"><thead><tr><th>Name</th><th>Type</th><th class="num">Size</th><th class="num">Modified</th><th></th></tr></thead><tbody>${sortFiles(
    files
  )
    .map(
      (
        f
      ) => `<tr><td class="ft-name"><span class="row" style="gap:8px;flex-wrap:nowrap">${icon(f.kind === 'pdf' ? 'file' : 'docs', 'style="width:15px;flex:none;color:var(--faint)"')}<span style="min-width:0"><a class="ellipsis" style="display:block" href="${href(f)}" target="_blank" title="${esc(f.name)}">${esc(f.name)}</a>${f.path && !compact ? `<span class="mono ft-path ellipsis" title="${esc(f.path)}">${esc(f.path)}</span>` : ''}</span></span></td>
        <td class="small muted nowrap">${esc(fileTypeOf(f))}</td><td class="num small muted">${f.size != null ? `${fmtK(f.size)}B` : '–'}</td><td class="num small muted nowrap" title="${esc(f.at ? dateStr(f.at) : '')}">${f.at ? `${ago(f.at)}${compact ? '' : `<div class="faint" style="font-size:11px">${esc(dateStr(f.at))}</div>`}` : '–'}</td>
        <td class="num nowrap"><span class="row" style="gap:4px;justify-content:flex-end;flex-wrap:nowrap">${f.path ? `<button class="icon-btn" data-copy-path="${esc(f.path)}" title="Copy the location">${icon('copy')}</button>` : ''}<a class="btn sm" href="${href(f)}" target="_blank">Open</a><a class="btn sm icon-only" href="${href(f, true)}" title="Download">${icon('download')}</a></span></td></tr>`
    )
    .join('')}</tbody></table>`;
}
function bindFileTable(root, repaint) {
  const sel = $('[data-fsort]', root);
  if (sel) {
    sel.onclick = (e) => e.stopPropagation();
    sel.onchange = (e) => ((fileSort = e.target.value), storeKept(), repaint());
  }
  $$('[data-copy-path]', root).forEach((b) => (b.onclick = (e) => (e.stopPropagation(), copy(b.dataset.copyPath))));
}

// ----- What a review produced: verdict, score %, counts, summary, files and next steps (read by script) -------------

async function drawOutcome(box, id, reply) {
  if (!box) return;
  const o = await api(`jobs/${encodeURIComponent(id)}/outcome`).catch(() => null);
  if (!o || !o.found) {
    if (o && o.kind === 'review')
      box.innerHTML = `<div class="notice warn">${icon('warn')}<div><b>No report from this run yet.</b> No findings file was written for this PR after the run started. If Claude said an agent is still working, it was cut off when the run ended: reply <i>wait for the review and write the report</i>, or Retry.</div></div>`;
    return;
  }
  const c = o.counts || {};
  const pct = Number.isFinite(o.score) ? Math.max(0, Math.min(100, o.score)) : null;
  const href = (f, dl) => `/files/${f.parts.map(encodeURIComponent).join('/')}${dl ? '?download=1' : ''}`;
  const pdf = o.files.filter((f) => f.kind === 'pdf').pop();
  const steps = [
    pdf
      ? `<a class="btn sm primary" href="${href(pdf)}" target="_blank">${icon('file')} Open the PDF</a>`
      : `<button class="btn sm primary" data-next="Generate the HTML and PDF report from the findings and scan JSON of this run (scripts/code-review-report.mjs), then give the paths.">${icon('file')} Make the PDF</button>`,
    o.pdfOlder
      ? `<button class="btn sm" data-next="The findings file changed after the PDF was made. Regenerate the HTML and PDF report from the current findings JSON (scripts/code-review-report.mjs) and give the paths.">${icon('refresh')} Update the PDF</button>`
      : '',
    o.review
      ? `<a class="btn sm" href="#/review/${encodeURIComponent(o.review.repo)}/${encodeURIComponent(o.review.tag)}/${encodeURIComponent(o.review.run)}">${icon('review')} Open the review</a>`
      : '',
    o.missing.length
      ? `<button class="btn sm" data-next="The findings file of this run is missing: ${esc(o.missing.join(', '))}. Add them from your review (summary, mergeRecommendation, score with the kit formula, prUrl, title), keep everything else, then regenerate the report.">${icon('edit')} Complete the report</button>`
      : '',
    o.prUrl ? `<a class="btn sm" href="#/points" data-go="points">${icon('chat')} Feedback points</a>` : '',
    `<button class="btn sm" data-copy-sum>${icon('copy')} Copy summary</button>`
  ].filter(Boolean);
  const sumText = `${o.title || 'Review'}\n${o.merge || ''}${pct != null ? ` · score ${pct}% (target ${o.target}%)` : ''}\nCritical ${c.Critical || 0} · High ${c.High || 0} · Medium ${c.Medium || 0} · Low ${c.Low || 0}\n${o.summary || ''}\nReport folder: ${o.folder}`;
  box.innerHTML = `<div class="outcome card">
    <div class="oc-top">
      <div class="oc-ring ${pct == null ? '' : pct >= o.target ? 'ok' : pct >= 60 ? 'warn' : 'bad'}" style="--p:${pct ?? 0}"><b>${pct == null ? '–' : `${pct}%`}</b><span>score</span></div>
      <div class="grow" style="min-width:0">
        <div class="row" style="gap:8px;flex-wrap:wrap">${mergeChip(o.merge)}<span class="muted small">target ${o.target}%${pct != null ? ` · ${pct >= o.target ? 'meets it' : `${o.target - pct} below`}` : ''}</span>${o.derived ? '<span class="chip outline" title="The run did not write it; worked out from the findings with the kit rule">worked out</span>' : ''}</div>
        <div class="oc-title ellipsis">${esc(o.title || 'Review')}</div>
        <div class="oc-counts">${['Critical', 'High', 'Medium', 'Low'].map((k) => `<span class="sev-pill ${k.toLowerCase()}"><b>${c[k] || 0}</b> ${k}</span>`).join('')}</div>
      </div>
    </div>
    ${o.summary ? `<div class="oc-sum md">${md(o.summary)}</div>` : ''}
    ${o.missing.length ? `<div class="notice warn small mt">${icon('warn')}<div>The findings file has no <b>${esc(o.missing.join(', '))}</b>, so the PDF shows less. <i>Complete the report</i> fixes it in this session.</div></div>` : ''}
    ${o.pdfOlder ? `<div class="notice warn small mt">${icon('warn')}<div>The findings changed after the PDF was made: the PDF is out of date.</div></div>` : ''}
    <div class="oc-files"><div class="row small mb" style="gap:8px"><b>Files</b><span class="mono faint ellipsis" title="${esc(o.folder)}">${esc(o.folder)}</span><button class="icon-btn" data-copy-path="${esc(o.folder)}" title="Copy the folder">${icon('copy')}</button><span class="spacer"></span>${fileSortSelect()}</div><div class="oc-ft">${fileTable(o.files, href, { compact: true })}</div></div>
    <div class="oc-next"><b class="small">Next</b>${steps.join('')}</div>
  </div>`;
  const repaint = () => {
    $('.oc-ft', box).innerHTML = fileTable(o.files, href, { compact: true });
    bindFileTable(box, repaint);
  };
  bindFileTable(box, repaint);
  $$('[data-next]', box).forEach((b) => (b.onclick = () => reply(b.dataset.next)));
  const cs = $('[data-copy-sum]', box);
  if (cs) cs.onclick = () => copy(sumText);
}

// ----- Everything in Claude: every command, agent and skill, where it comes from, who can change it, what it may do --

const debounce = (fn, ms) => {
  let t;
  return (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
};
const allFilter = { source: 'all', type: 'all', q: '', issues: false };
let allInv = null;
const SRC = [
  ['builtin', 'Built into Claude Code', 'claude'],
  ['kit', 'Spidy AI Kit', 'spark'],
  ['yours', 'Yours', 'edit'],
  ['repo', 'In your repos', 'repo'],
  ['plugin', 'Plugins', 'plug']
];
const ACCESS_CHIP = {
  'read-only': ['outline', 'Read only'],
  kit: ['brand', 'Kit: change in the kit'],
  editable: ['ok', 'Editable'],
  'ask-first': ['warn', 'Edit asks first']
};
function capBadges(c) {
  if (c.builtin) return '<span class="faint small">Claude Code</span>';
  if (c.inherits)
    return '<span class="cap all" title="No tool list: it can use every tool of the session (read, write, shell, GitHub, web)">all tools</span>';
  const caps = [
    ['read', 'Read', 'reads files'],
    ['write', 'Write', 'changes files'],
    ['shell', 'Shell', 'runs commands'],
    ['github', 'GitHub', 'talks to GitHub'],
    ['web', 'Web', 'opens web pages']
  ].filter(([k]) => c[k]);
  return caps.length
    ? caps.map(([k, l, t]) => `<span class="cap ${k}" title="${t}">${l}</span>`).join('')
    : '<span class="faint small">no tools</span>';
}

async function everythingTab(box, { usage = false } = {}) {
  if (!allInv || usage)
    allInv = await api(`claude-items${usage ? '?usage=1' : ''}`).catch((e) => ({ error: e.message }));
  if (allInv.error) return (box.innerHTML = `<div class="notice bad">${esc(allInv.error)}</div>`);
  const inv = allInv;
  const draw = () => {
    const f = allFilter;
    const q = f.q.toLowerCase();
    const shown = inv.items.filter(
      (x) =>
        (f.source === 'all' || x.source === f.source) &&
        (f.type === 'all' || x.type === f.type) &&
        (!f.issues || x.issues.length) &&
        (!q || `${x.name} ${x.description} ${x.repo || ''} ${x.plugin || ''}`.toLowerCase().includes(q))
    );
    const typeN = (t) =>
      inv.items.filter((x) => (f.source === 'all' || x.source === f.source) && (t === 'all' || x.type === t)).length;
    const row = (x) => {
      const [cc, cl] = ACCESS_CHIP[x.access] || ['outline', x.access];
      const can = ['editable', 'ask-first'].includes(x.access);
      return `<tr class="${x.disabled ? 'off' : ''}" data-it="${esc(x.path || '')}">
        <td><div class="row" style="gap:6px;flex-wrap:nowrap"><b class="mono">${x.type === 'command' ? '/' : ''}${esc(x.name)}</b>${x.disabled ? '<span class="chip">off</span>' : ''}${x.repo ? `<span class="chip outline">${esc(x.repo)} only</span>` : ''}${x.plugin ? `<span class="chip outline">${esc(x.plugin)}</span>` : ''}${x.installState === 'not installed' ? '<span class="chip warn" title="In the kit but not in ~/.claude: run node install.mjs --update">not installed</span>' : ''}</div><div class="muted small it-desc">${esc(x.description || 'No description')}</div>${x.issues.map((i) => `<div class="it-issue">${icon('warn')} ${esc(i)}</div>`).join('')}</td>
        <td class="small">${esc(x.type)}</td>
        <td><span class="chip ${cc}" title="${esc(x.accessNote)}">${cl}</span></td>
        <td><span class="caps">${capBadges(x.caps)}</span></td>
        ${inv.usage ? `<td class="num small">${x.used ?? '–'}</td>` : ''}
        <td>${x.issues.length ? `<span class="chip warn" title="${esc(x.issues.join('\n'))}">${icon('warn', 'style="width:12px;vertical-align:-2px"')} ${x.issues.length}</span>` : x.mentions?.length ? `<span class="chip outline" title="Its steps mention: ${esc(x.mentions.join(', '))}">mentions ${esc(x.mentions[0])}</span>` : '<span class="faint small">ok</span>'}</td>
        <td class="num nowrap">${x.path ? `<button class="btn sm" data-view="${esc(x.path)}">${can ? `${icon('edit')} Edit` : 'View'}</button>` : ''}${can ? `<button class="btn sm ghost" data-onoff="${esc(x.path)}" data-on="${x.disabled ? 1 : 0}" title="${x.disabled ? 'Switch on: Claude loads it again' : 'Switch off: Claude stops loading it (the file stays)'}">${x.disabled ? 'Switch on' : 'Switch off'}</button>` : ''}</td></tr>`;
    };
    box.innerHTML = `
      <div class="src-tiles">${SRC.map(([k, l, ic]) => `<button class="src-tile ${f.source === k ? 'on' : ''}" data-src="${k}">${icon(ic === 'claude' ? 'bot' : ic === 'repo' ? 'pr' : ic)}<span>${l}</span><b>${inv.totals.bySource[k] || 0}</b></button>`).join('')}</div>
      <div class="row mb mt" style="gap:10px;flex-wrap:wrap">
        <div class="seg">${[
          ['all', 'All'],
          ['command', 'Commands'],
          ['agent', 'Agents'],
          ['skill', 'Skills']
        ]
          .map(
            ([k, l]) =>
              `<button class="${f.type === k ? 'on' : ''}" data-ty="${k}">${l} <span class="faint">${typeN(k)}</span></button>`
          )
          .join('')}</div>
        <label class="row small" style="gap:6px"><input type="checkbox" id="it-issues" ${f.issues ? 'checked' : ''}> Only with something to check <span class="faint">(${inv.totals.issues})</span></label>
        <span class="spacer"></span>
        <div class="search">${icon('search')}<input type="text" id="it-q" placeholder="Search name or description" value="${esc(f.q)}"></div>
        <button class="btn sm" id="it-usage" title="Count how often each was used in the last 30 days (reads Claude Code's local history; no AI)">${icon('chart')} ${inv.usage ? 'Use counted' : 'Count use'}</button>
        <button class="btn sm primary" id="it-new">${icon('plus')} New</button>
      </div>
      <div class="card">${
        shown.length
          ? `<table class="it-table"><thead><tr><th>Name</th><th>Type</th><th>Who can change it</th><th>Allowed to</th>${inv.usage ? `<th class="num">Used (${inv.usage.days} d)</th>` : ''}<th>Check</th><th></th></tr></thead><tbody>${SRC.filter(
              ([k]) => shown.some((x) => x.source === k)
            )
              .map(
                ([k, l]) =>
                  `<tr class="grp-row"><td colspan="${inv.usage ? 7 : 6}"><b>${esc(l)}</b> <span class="faint small">${plural(shown.filter((x) => x.source === k).length, 'item')}${k === 'builtin' ? ` · list as of ${esc(inv.builtinVersion)}, type /help in Claude Code for yours` : ''}</span></td></tr>${shown
                    .filter((x) => x.source === k)
                    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name))
                    .map(row)
                    .join('')}`
              )
              .join('')}</tbody></table>`
          : emptyState('search', 'Nothing matches', 'Clear the filters to see everything.')
      }</div>
      <p class="faint small">Read from <code>${esc(inv.claudeHome)}</code>, the kit and each repo's <code>.claude</code> folder. Listing and checks are a script (no AI): <code>node scripts/claude-inventory.mjs</code> shows the same in a terminal. Changes keep a backup in <code>~/.ai-kit/backups/claude</code>; nothing is committed.</p>`;
    $$('[data-src]', box).forEach(
      (b) => (b.onclick = () => ((f.source = f.source === b.dataset.src ? 'all' : b.dataset.src), draw()))
    );
    $$('[data-ty]', box).forEach((b) => (b.onclick = () => ((f.type = b.dataset.ty), draw())));
    $('#it-issues', box).onchange = (e) => ((f.issues = e.target.checked), draw());
    $('#it-q', box).oninput = debounce((e) => {
      f.q = e.target.value;
      draw();
      const i = $('#it-q', box);
      i.focus();
      i.setSelectionRange(i.value.length, i.value.length);
    }, 200);
    $('#it-usage', box).onclick = () => everythingTab(box, { usage: true });
    $('#it-new', box).onclick = () => newClaudeItemModal(() => ((allInv = null), everythingTab(box)));
    $$('[data-view]', box).forEach(
      (b) => (b.onclick = () => openClaudeItem(b.dataset.view, () => ((allInv = null), everythingTab(box))))
    );
    $$('[data-onoff]', box).forEach(
      (b) =>
        (b.onclick = async () => {
          const it = inv.items.find((x) => x.path === b.dataset.onoff);
          const on = b.dataset.on === '1';
          if (
            it.source === 'repo' &&
            !confirm(
              `/${it.name} is inside ${it.repo}. Switching it ${on ? 'on' : 'off'} renames the file in that repo (nothing is committed). Go ahead?`
            )
          )
            return;
          try {
            await api('claude-items/toggle', { body: { path: it.path, on, confirmedRepo: it.source === 'repo' } });
            toast(`${it.name} switched ${on ? 'on' : 'off'}. Claude Code picks it up in its next session.`);
            allInv = null;
            everythingTab(box);
          } catch (e) {
            toast(e.message);
          }
        })
    );
  };
  draw();
}

/** Line diff (old → new) for the save preview: kept, removed and added lines. */
function lineDiff(a, b) {
  const x = a.split('\n');
  const y = b.split('\n');
  if (x.length * y.length > 4_000_000) return [{ t: '~', s: 'Too long to compare line by line.' }];
  const m = x.length;
  const n = y.length;
  const L = Array.from({ length: m + 1 }, () => new Uint16Array(n + 1));
  for (let i = m - 1; i >= 0; i--)
    for (let j = n - 1; j >= 0; j--) L[i][j] = x[i] === y[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (x[i] === y[j]) (out.push({ t: ' ', s: x[i++] }), j++);
    else if (L[i + 1][j] >= L[i][j + 1]) out.push({ t: '-', s: x[i++] });
    else out.push({ t: '+', s: y[j++] });
  }
  while (i < m) out.push({ t: '-', s: x[i++] });
  while (j < n) out.push({ t: '+', s: y[j++] });
  return out;
}
const diffHtml = (d) => {
  const changed = d.map((l, i) => (l.t !== ' ' ? i : -1)).filter((i) => i >= 0);
  if (!changed.length) return '<p class="muted">No changes.</p>';
  const keep = new Set(changed.flatMap((i) => [i - 2, i - 1, i, i + 1, i + 2]));
  let last = -1;
  return `<pre class="diff">${d
    .map((l, i) => {
      if (!keep.has(i)) return '';
      const gap = last >= 0 && i > last + 1 ? '<span class="d-gap">…</span>\n' : '';
      last = i;
      return `${gap}<span class="d-${l.t === '+' ? 'add' : l.t === '-' ? 'del' : 'eq'}">${l.t} ${esc(l.s)}</span>\n`;
    })
    .join('')}</pre>`;
};

async function openClaudeItem(file, after) {
  let r;
  try {
    r = await api(`claude-items/file?path=${encodeURIComponent(file)}`);
  } catch (e) {
    return toast(e.message);
  }
  const it = r.item;
  const can = ['editable', 'ask-first'].includes(it.access);
  const [cc, cl] = ACCESS_CHIP[it.access] || ['outline', it.access];
  const m = modal(
    `${it.type === 'command' ? '/' : ''}${it.name}`,
    `<div class="row small mb" style="gap:8px;flex-wrap:wrap"><span class="chip ${cc}">${cl}</span><span class="caps">${capBadges(it.caps)}</span><span class="mono faint ellipsis" title="${esc(it.path)}" style="max-width:420px">${esc(it.path)}</span><button class="icon-btn" data-copy-path="${esc(it.path)}" title="Copy the location">${icon('copy')}</button></div>
      <p class="muted small" style="margin-top:0">${esc(it.accessNote)}</p>
      ${it.issues.length ? `<div class="notice warn small mb">${icon('warn')}<div>${it.issues.map(esc).join('<br>')}</div></div>` : ''}
      ${can ? `<textarea id="ci-text" class="mono" rows="22" spellcheck="false" style="width:100%;font-size:12.5px">${esc(r.text)}</textarea><div id="ci-diff"></div>` : `<pre class="code-view">${esc(r.text)}</pre>`}`,
    can
      ? {
          wide: true,
          okLabel: 'Review changes',
          onOk: async () => {
            const text = $('#ci-text', m.el).value;
            const box = $('#ci-diff', m.el);
            if (!box.dataset.ready || box.dataset.ready !== text) {
              box.innerHTML = `<div class="mt"><b class="small">What changes</b>${diffHtml(lineDiff(r.text, text))}</div>`;
              box.dataset.ready = text;
              $('.modal-foot .btn.primary', m.el).textContent = 'Save';
              throw new Error('Check the changes below, then press Save.');
            }
            if (
              it.source === 'repo' &&
              !confirm(`This changes the file inside ${it.repo} (nothing is committed). Save?`)
            )
              throw new Error('Not saved.');
            const s = await api('claude-items/save', {
              body: { path: it.path, text, confirmedRepo: it.source === 'repo' }
            });
            toast('Saved. The old version is in the backups folder. Claude Code uses it from its next session.');
            after?.();
            return s;
          }
        }
      : { wide: true, okLabel: 'Close', onOk: () => {} }
  );
  $$('[data-copy-path]', m.el).forEach((b) => (b.onclick = () => copy(b.dataset.copyPath)));
  const ta = $('#ci-text', m.el);
  if (ta)
    ta.oninput = () => (
      ($('#ci-diff', m.el).innerHTML = ''),
      delete $('#ci-diff', m.el).dataset.ready,
      ($('.modal-foot .btn.primary', m.el).textContent = 'Review changes')
    );
}

function newClaudeItemModal(after) {
  const m = modal(
    'New command, agent or skill',
    `<div class="stack">
      <div class="seg" id="ni-type"><button class="on" data-t="command">Slash command</button><button data-t="agent">Agent</button><button data-t="skill">Skill</button></div>
      <label class="field">Name<input id="ni-name" placeholder="for example: release-notes" autocomplete="off"><span class="help">lower-case letters, digits and -; a command is then /name</span></label>
      <label class="field">What it does and when to use it<textarea id="ni-desc" rows="3" placeholder="Claude reads this to decide when to use it. For example: Write release notes from the merged PRs since the last tag."></textarea></label>
      <p class="faint small" style="margin:0">Saved in your own folder (<code>~/.claude</code>), so it works in every repo. It starts read-only (Read, Grep, Glob); open it to write the steps.</p>
    </div>`,
    {
      narrow: true,
      okLabel: 'Create',
      onOk: async () => {
        const type = $('#ni-type .on', m.el).dataset.t;
        const r = await api('claude-items/new', {
          body: { type, name: $('#ni-name', m.el).value, description: $('#ni-desc', m.el).value }
        });
        toast('Created. Opening it so you can write the steps.');
        after?.();
        setTimeout(() => openClaudeItem(r.path, after), 300);
        return r;
      }
    }
  );
  $$('#ni-type button', m.el).forEach(
    (b) => (b.onclick = () => $$('#ni-type button', m.el).forEach((x) => x.classList.toggle('on', x === b)))
  );
}

// Boot
// ---------------------------------------------------------------------------------------------------------------

// Themes: light and dark, and a few more (Settings → Appearance). The top-right button switches light / dark.
const THEMES = [
  ['light', 'Light', 'Clean and bright', ['#f6f7f9', '#ffffff', '#3b5bdb', '#111827']],
  ['dark', 'Dark', 'Easy on the eyes', ['#0f1219', '#171b24', '#8ea2ff', '#f1f3f7']],
  ['spidyverse', 'Spidyverse', 'Comic night: red, blue and a web', ['#0b1026', '#141a3a', '#ff3b47', '#f4f6ff']],
  ['ocean', 'Ocean', 'Calm blues and teal', ['#eef6fa', '#ffffff', '#0b7285', '#0b2530']],
  ['forest', 'Forest', 'Soft greens', ['#f1f6f1', '#ffffff', '#2b8a3e', '#132a17']],
  ['sunset', 'Sunset', 'Warm dark orange', ['#1a1210', '#241915', '#ff8a3d', '#fbeee6']],
  ['contrast', 'High contrast', 'Strongest text and borders', ['#ffffff', '#ffffff', '#0033cc', '#000000']]
];
const DARK_THEMES = new Set(['dark', 'spidyverse', 'sunset']);
const themeIsAuto = () => {
  try {
    return localStorage.getItem('aikit-theme') === 'auto';
  } catch {
    return false;
  }
};
/** "Surprise me": one of the themes at random each time the dashboard opens (never the same twice in a row). */
function randomTheme() {
  let last = '';
  try {
    last = sessionStorage.getItem('aikit-last-theme') || localStorage.getItem('aikit-last-theme') || '';
  } catch {
    /* fine */
  }
  const pool = THEMES.map(([id]) => id).filter((id) => id !== 'contrast' && id !== last);
  const t = pool[Math.floor(Math.random() * pool.length)];
  try {
    localStorage.setItem('aikit-last-theme', t);
  } catch {
    /* fine */
  }
  return t;
}
function setTheme(t, { keep = true } = {}) {
  const auto = t === 'auto';
  if (auto) t = randomTheme();
  if (!THEMES.some(([id]) => id === t)) t = 'light';
  document.documentElement.classList.add('theme-anim');
  setTimeout(() => document.documentElement.classList.remove('theme-anim'), 450);
  document.documentElement.dataset.theme = t;
  try {
    if (keep) localStorage.setItem('aikit-theme', auto ? 'auto' : t);
  } catch {
    /* private window */
  }
  $('#theme').innerHTML = `${icon(DARK_THEMES.has(t) ? 'sun' : 'moon')} ${DARK_THEMES.has(t) ? 'Light' : 'Dark'}`;
}
let theme = 'light';
try {
  theme =
    localStorage.getItem('aikit-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
} catch {
  /* default */
}
setTheme(theme, { keep: false });
$('#theme').onclick = () => setTheme(DARK_THEMES.has(document.documentElement.dataset.theme) ? 'light' : 'dark');
$('#refresh').innerHTML = `${icon('refresh')} Refresh`;
$('#refresh').onclick = async () => {
  await fullRefresh(true);
  toast('Up to date');
};

// Auto refresh (Settings → General): reload the data, GitHub lists included, every N minutes while the page is open.
let lastSync = Date.now();
let autoTimer = null;
async function fullRefresh(force = false) {
  const busy =
    $('.overlay') || $('#welcome') || ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);
  if (busy && !force) return;
  await api('prs?fresh=1&state=open').catch(() => null); // clears the GitHub cache (lists are cached for 3 minutes)
  await load(true);
  await route();
  lastSync = Date.now();
  drawSync();
}
function drawSync() {
  const el = $('#sync');
  if (!el) return;
  const st = S.data?.settings || {};
  el.textContent = `Synced ${new Date(lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  el.title =
    st.autoRefresh !== false
      ? `Refreshes every ${st.refreshMinutes || 5} min (Settings → General)`
      : 'Auto refresh is off (Settings → General)';
}
function startAutoRefresh() {
  clearInterval(autoTimer);
  const st = S.data?.settings || {};
  drawSync();
  if (st.autoRefresh === false) return;
  autoTimer = setInterval(
    () => !document.hidden && fullRefresh(false).catch(() => {}),
    (st.refreshMinutes || 5) * 60_000
  );
}
$('#new-task').innerHTML = `${icon('plus')} New task`;
$('#new-task').onclick = () => openTask();
drawBell();
$('#bell').onclick = openBell;
new MutationObserver(() => decorateNotices($('#view'))).observe($('#view'), { childList: true, subtree: true });
new MutationObserver(() => wrapTables()).observe(document.body, { childList: true, subtree: true });
restoreKept();
$('#back').innerHTML = icon('back');
$('#brand-mark').innerHTML = SPIDY_SVG;
$('#brand-mark').classList.add('spidy-mark');
$('#back').onclick = goBack;
trackBack();
window.addEventListener('hashchange', () => {
  if (spidyOpen && !$('#spidy')?.classList.contains('max')) toggleSpidy(false);
  storeKept();
  trackBack();
  route();
});
window.addEventListener('beforeunload', storeKept);
document.addEventListener('visibilitychange', () => document.hidden && storeKept());
document.addEventListener('pointerdown', (e) => {
  if (spidyOpen && !e.target.closest('#spidy, #spidy-btn, .overlay, .toasts, .bell-panel')) toggleSpidy(false);
  if ($('#bell-panel') && !e.target.closest('#bell-panel, #bell')) $('#bell-panel').remove();
});
// Links that open one Settings tab (Settings → Safety …).
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-st]');
  if (a) settingsTab = a.dataset.st;
});
// Any open menu closes on a click outside it.
document.addEventListener('click', (e) =>
  $$('.menu').forEach((m) => !m.parentElement.contains(e.target) && (m.hidden = true))
);
route().then(() => {
  drawDock();
  pollJobs();
  let toured = false;
  try {
    toured = localStorage.getItem('aikit-tour') === 'done';
  } catch {
    toured = true;
  }
  const next = () => {
    if (S.data?.settings?.needsSetup) firstRunSetup();
    else if (!toured) setTimeout(() => startTour(0), 600);
  };
  if (welcomeWanted()) showWelcome(next);
  else next();
  startPulse();
  startAutoRefresh();
  checkReminders();
  setInterval(() => !document.hidden && checkReminders(), 60_000);
  initSpidy();
});
