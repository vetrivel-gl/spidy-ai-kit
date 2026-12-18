/**
 * Project tracking for the dashboard, all local and script-only (no model, no tokens):
 *   - progress: modules with test cases, passed / failed, status, PRs, comments and attachments; filled by hand,
 *     from an Excel / CSV sheet, or from the test folders of a repo (and its last test run)
 *   - queue: my work items, checklists, reminders and scheduled workflows
 *   - docs: every report the kit wrote, to open or download
 * Data lives in ~/.ai-kit/tracker/ (one file per project) and ~/.ai-kit/queue.json.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const aiHome = (env) => env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit');
const id = (p) => `${p}${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
const now = () => new Date().toISOString();
const text = (v, max = 200) =>
  String(v ?? '')
    // eslint-disable-next-line no-control-regex -- strips control characters on purpose
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);
const int = (v) => {
  const n = Number(String(v ?? '').replace(/[, ]/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
};
const readJson = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return fallback;
  }
};
const writeJson = (f, v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(v, null, 2)}\n`);
  fs.renameSync(tmp, f);
};

// ---------------------------------------------------------------------------------------------------------------
// Excel (.xlsx) and CSV reading, zero dependencies
// ---------------------------------------------------------------------------------------------------------------

/** The files inside a zip (an .xlsx is one). Returns Map name → Buffer for the names asked for (or all). */
export function unzip(buf, want = null) {
  const out = new Map();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not an Excel (.xlsx) file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let k = 0; k < count; k++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + xlen + clen;
    if (want && !want(name)) continue;
    const lnlen = buf.readUInt16LE(local + 26);
    const lxlen = buf.readUInt16LE(local + 28);
    const data = buf.slice(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize);
    out.set(name, method === 8 ? zlib.inflateRawSync(data) : data);
  }
  return out;
}

const xmlText = (s) =>
  String(s)
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');

const colIndex = (ref) => {
  const letters = /^([A-Z]+)/.exec(ref)?.[1] || 'A';
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
};

/** Every sheet of an .xlsx as rows of cell texts. */
export function readXlsx(buf) {
  const files = unzip(buf, (n) =>
    /^xl\/(workbook\.xml|sharedStrings\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(n)
  );
  const shared = [];
  const ss = files.get('xl/sharedStrings.xml')?.toString('utf8') || '';
  for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
    shared.push(xmlText((m[1].match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).join('')));
  }
  const wb = files.get('xl/workbook.xml')?.toString('utf8') || '';
  const rels = files.get('xl/_rels/workbook.xml.rels')?.toString('utf8') || '';
  const attr = (tag, name) => new RegExp(`\\b${name}="([^"]*)"`).exec(tag)?.[1] || '';
  const target = new Map(
    [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [
      attr(m[0], 'Id'),
      attr(m[0], 'Target').replace(/^\/?xl\//, '')
    ])
  );
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const file = `xl/${target.get(attr(m[0], 'r:id')) || ''}`;
    const xml = files.get(file)?.toString('utf8');
    if (!xml) continue;
    const rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1];
        const ref = /\br="([A-Z]+\d+)"/.exec(attrs)?.[1] || '';
        const t = /\bt="([^"]+)"/.exec(attrs)?.[1] || '';
        const body = c[2] || '';
        let v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '';
        if (t === 's') v = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') v = xmlText((body.match(/<t[^>]*>[\s\S]*?<\/t>/g) || []).join(''));
        else v = xmlText(v);
        row[ref ? colIndex(ref) : row.length] = v;
      }
      rows.push(Array.from(row, (x) => x ?? ''));
    }
    sheets.push({ name: xmlText(attr(m[0], 'name')), rows });
  }
  return sheets;
}

/** CSV (comma, semicolon or tab) with quoted fields. */
export function readCsv(textIn) {
  const t = String(textIn).replace(/^\uFEFF/, '');
  const first = t.split(/\r?\n/, 1)[0] || '';
  const sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [];
  let f = '';
  let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') ((f += '"'), i++);
      else if (ch === '"') q = false;
      else f += ch;
    } else if (ch === '"') q = true;
    else if (ch === sep) (row.push(f), (f = ''));
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      row.push(f);
      rows.push(row);
      row = [];
      f = '';
    } else f += ch;
  }
  if (f || row.length) (row.push(f), rows.push(row));
  return [{ name: 'CSV', rows: rows.filter((r) => r.some((c) => String(c).trim())) }];
}

/** Read an uploaded sheet: .xlsx or .csv. */
export function readSheet(name, buf) {
  if (/\.xlsx$/i.test(name)) return readXlsx(buf);
  if (/\.(csv|tsv|txt)$/i.test(name)) return readCsv(buf.toString('utf8'));
  throw new Error('use an Excel (.xlsx) or CSV file; for an old .xls, Save As .xlsx first');
}

/** Columns a progress sheet usually has, by the words in its header. */
export const FIELDS = {
  name: ['module', 'feature', 'area', 'screen', 'component', 'name', 'suite'],
  total: ['total', 'test cases', 'tcs', 'cases', 'no. of tc', 'count', 'planned'],
  passed: ['pass', 'passed'],
  failed: ['fail', 'failed'],
  blocked: ['blocked', 'skip', 'skipped', 'not run', 'pending'],
  status: ['status', 'state', 'progress'],
  owner: ['owner', 'assignee', 'assigned', 'tester', 'qa', 'resource'],
  start: ['start', 'started', 'from'],
  due: ['due', 'end', 'eta', 'target', 'deadline', 'merge due'],
  prs: ['pr', 'pull request', 'link'],
  notes: ['comment', 'remark', 'notes', 'note']
};

/** The header row (the first row with at least 2 known words) and a guess of which column holds which field. */
export function guessMapping(rows) {
  let best = { row: 0, score: -1 };
  rows.slice(0, 10).forEach((r, i) => {
    const score = r.filter((c) =>
      Object.values(FIELDS).some((ws) => ws.some((w) => String(c).toLowerCase().includes(w)))
    ).length;
    if (score > best.score) best = { row: i, score };
  });
  const head = (rows[best.row] || []).map((c) => String(c).toLowerCase().trim());
  const map = {};
  const used = new Set();
  for (const [field, words] of Object.entries(FIELDS)) {
    const k = head.findIndex(
      (h, i) =>
        !used.has(i) && h && words.some((w) => (w.length <= 3 ? h === w || h.split(/\W+/).includes(w) : h.includes(w)))
    );
    if (k >= 0) ((map[field] = k), used.add(k));
  }
  return { headerRow: best.row, headers: rows[best.row] || [], map };
}

const excelDate = (v) => {
  const n = Number(v);
  if (Number.isFinite(n) && n > 30000 && n < 60000) {
    return new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10);
  }
  const d = Date.parse(v);
  return Number.isFinite(d) ? new Date(d).toISOString().slice(0, 10) : text(v, 20);
};

export const STATUSES = ['Not started', 'In progress', 'In review', 'Blocked', 'Merged', 'Done'];
export function normStatus(v) {
  const s = String(v || '').toLowerCase();
  if (!s) return '';
  if (/done|complete|closed|pass(ed)?$|100\s*%/.test(s)) return 'Done';
  if (/merg/.test(s)) return 'Merged';
  if (/block|hold|stuck/.test(s)) return 'Blocked';
  if (/review|pr raised|qa/.test(s)) return 'In review';
  if (/not\s*(yet\s*)?start|todo|to do|^open$|^new$|pending|planned|^0\s*%/.test(s)) return 'Not started';
  if (/progress|wip|ongoing|started|doing|\d+\s*%/.test(s)) return 'In progress';
  return 'In progress';
}

/** Rows of a sheet → modules, with the mapping chosen in the page. */
export function rowsToModules(rows, { headerRow = 0, map = {} }) {
  const get = (r, f) => (map[f] === undefined || map[f] === null || map[f] === '' ? '' : (r[Number(map[f])] ?? ''));
  const out = [];
  for (const r of rows.slice(headerRow + 1)) {
    const name = text(get(r, 'name'), 120);
    if (!name) continue;
    const m = {
      name,
      total: int(get(r, 'total')),
      passed: int(get(r, 'passed')),
      failed: int(get(r, 'failed')),
      blocked: int(get(r, 'blocked')),
      status: normStatus(get(r, 'status')) || '',
      owner: text(get(r, 'owner'), 60),
      start: get(r, 'start') ? excelDate(get(r, 'start')) : '',
      due: get(r, 'due') ? excelDate(get(r, 'due')) : '',
      prs: String(get(r, 'prs')).match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g) || [],
      notes: text(get(r, 'notes'), 400)
    };
    if (!m.total) m.total = m.passed + m.failed + m.blocked;
    if (!m.status) m.status = autoStatus(m);
    out.push(m);
  }
  return out;
}

const autoStatus = (m) =>
  !m.total && !m.passed
    ? 'Not started'
    : m.total && m.passed >= m.total
      ? 'Done'
      : m.passed || m.failed
        ? 'In progress'
        : 'Not started';

// ---------------------------------------------------------------------------------------------------------------
// Test folders → modules
// ---------------------------------------------------------------------------------------------------------------

const TEST_RE = /\b(?:test|it)(?:\.(?:only|skip|fixme|fail|slow))?\s*\(\s*['"`]/g;
// The start of each test() title, for counting the tests whose title starts with a TC ID (lines that are comments skipped).
const TITLE_RE = /\b(?:test|it)(?:\.(?:only|skip|fixme|fail|slow))?\s*\(\s*['"`]([^'"`\n]{0,80})/g;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*)/;
const tcRegex = (p) => {
  try {
    return p ? new RegExp(String(p)) : null;
  } catch {
    return null;
  }
};
const SPEC_RE = /\.(spec|test)\.[cm]?[jt]sx?$/;

/**
 * Modules = the folders under tests/ (or e2e/, specs/); totals = test() calls; results = the last /qa triage run, or,
 * for a module with recorded runs (Run history, passed in as `recorded`), the latest recorded results when newer.
 * Flaky results count as blocked (neither passed nor failed).
 */
export function modulesFromTests(repoPath, recorded = null) {
  const root = ['tests', 'e2e', 'specs', 'test']
    .map((d) => path.join(repoPath, d))
    .find((d) => fs.existsSync(d) && fs.statSync(d).isDirectory());
  const recordedNames = Object.keys(recorded || {});
  // Module names match whatever their case (a folder api and a recorded API are one module, named as the folder is).
  const canon = new Map();
  const nameOf = (n) => {
    const k = String(n).toLowerCase();
    if (!canon.has(k)) canon.set(k, n);
    return canon.get(k);
  };
  if (!root && !recordedNames.length) {
    return { error: 'no tests/, e2e/ or specs/ folder in this repo, and no Run history', modules: [] };
  }
  const counts = new Map();
  const walk = (dir, mod, depth) => {
    if (depth > 6) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, mod || nameOf(e.name), depth + 1);
      else if (SPEC_RE.test(e.name)) {
        const key = mod || '(top level)';
        const c = counts.get(key) || { files: 0, tests: 0, titles: [] };
        c.files++;
        try {
          const text = fs.readFileSync(p, 'utf8');
          c.tests += (text.match(TEST_RE) || []).length;
          const code = text
            .split(/\r?\n/)
            .filter((l) => !COMMENT_LINE.test(l))
            .join('\n');
          for (const t of code.matchAll(TITLE_RE)) c.titles.push(t[1]);
        } catch {
          /* unreadable */
        }
        counts.set(key, c);
      }
    }
  };
  if (root) walk(root, '', 0);
  // Modules Run history records that no test folder has (another layout, or a JUnit report of any framework).
  // The newest of recorded names that differ only in case.
  const recByName = new Map();
  for (const n of recordedNames) {
    const k = nameOf(n);
    const was = recByName.get(k);
    if (!was || (Date.parse(recorded[n]?.at) || 0) > (Date.parse(was.at) || 0)) recByName.set(k, recorded[n]);
  }
  const recordedOnly = [...recByName.keys()].filter((n) => !counts.has(n)).sort();
  for (const n of recordedOnly) counts.set(n, { files: 0, tests: 0, titles: [] });
  // The newest run /qa triage saw: test keys are "project::file::title".
  let run = null;
  try {
    const lines = fs
      .readFileSync(path.join(repoPath, '.cursor', 'last-run', 'qa-history.jsonl'), 'utf8')
      .split(/\r?\n/)
      .filter(Boolean);
    run = JSON.parse(lines[lines.length - 1]);
  } catch {
    /* no run yet */
  }
  const modOf = (key) => {
    const file = String(key).split('::')[1] || '';
    const parts = file
      .replace(/\\/g, '/')
      .replace(new RegExp(`^(.*/)?${path.basename(root || 'tests')}/`), '')
      .split('/');
    return parts.length > 1 ? nameOf(parts[0]) : '(top level)';
  };
  const res = new Map();
  for (const [kind, list] of [
    ['passed', run?.passed],
    ['failed', run?.failed],
    ['blocked', run?.flaky]
  ]) {
    for (const k of list || []) {
      const m = modOf(k);
      const r = res.get(m) || { passed: 0, failed: 0, blocked: 0 };
      r[kind]++;
      res.set(m, r);
    }
  }
  const triageAt = run?.at ? Date.parse(run.at) || 0 : 0;
  const fromHistory = [];
  const modules = [...counts.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, c]) => {
      let r = res.get(name) || { passed: 0, failed: 0, blocked: 0 };
      let resultsFrom = res.has(name) ? 'triage' : '';
      let resultsAt = res.has(name) ? run.at : '';
      const h = recByName.get(name);
      if (h && (!res.has(name) || (Date.parse(h.at) || 0) >= triageAt)) {
        r = { passed: h.passed, failed: h.failed, blocked: h.flaky };
        resultsFrom = 'run-history';
        resultsAt = h.at;
        fromHistory.push(name);
      }
      // Total: every TC the module is known to have: tests in its specs, TCs Run history knows (recorded, or in its
      // imported test-case sheet), and the results themselves. With recorded results, only the TC IDs that spec test titles
      // start with count (what the recorder can record): every test() would also take helper tests
      // without one (seed, clean-up), so a fully passing module could never be Done. Tests not recorded yet still count.
      const done = r.passed + r.failed + r.blocked;
      const tcRe = resultsFrom === 'run-history' ? tcRegex(h.tcIdPattern) : null;
      // Each TC ID once, as Run history records it (two tests may share one: a variant per project or account).
      const tcIds = tcRe
        ? new Set(
            c.titles
              .map((t) => t.match(tcRe))
              .filter(Boolean)
              .map((m) => m[1] || m[0])
          )
        : null;
      const specTests = tcIds ? tcIds.size : c.tests;
      const total = Math.max(specTests, h?.total || 0, done);
      const m = {
        name,
        total,
        passed: r.passed,
        failed: r.failed,
        blocked: r.blocked,
        specFiles: c.files,
        resultsFrom,
        resultsAt
      };
      return { ...m, status: autoStatus(m) };
    });
  return {
    modules,
    folder: root ? path.relative(repoPath, root) : '',
    lastRun: run?.at || null,
    fromHistory,
    recordedOnly
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Progress store
// ---------------------------------------------------------------------------------------------------------------

const slugOf = (project) =>
  String(project || 'default')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'default';
export const trackerDir = (env = process.env) => path.join(aiHome(env), 'tracker');
const trackerFile = (project, env) => path.join(trackerDir(env), `${slugOf(project)}.json`);

export function loadProgress(project, env = process.env) {
  const d = readJson(trackerFile(project, env), null) || { modules: [], sheets: [], log: [] };
  d.modules ||= [];
  d.sheets ||= [];
  d.log ||= [];
  return d;
}
function saveProgress(project, d, env) {
  d.updatedAt = now();
  writeJson(trackerFile(project, env), d);
  return d;
}
const logIt = (d, what) => (d.log = [{ at: now(), what }, ...d.log].slice(0, 100));

export function progressSummary(d) {
  const t = {
    modules: d.modules.length,
    total: 0,
    passed: 0,
    failed: 0,
    blocked: 0,
    byStatus: Object.fromEntries(STATUSES.map((s) => [s, 0])),
    overdue: 0
  };
  const today = new Date().toISOString().slice(0, 10);
  for (const m of d.modules) {
    t.total += m.total || 0;
    t.passed += m.passed || 0;
    t.failed += m.failed || 0;
    t.blocked += m.blocked || 0;
    t.byStatus[m.status] = (t.byStatus[m.status] || 0) + 1;
    if (m.due && m.due < today && !['Done', 'Merged'].includes(m.status)) t.overdue++;
  }
  t.passRate = t.passed + t.failed ? Math.round((t.passed / (t.passed + t.failed)) * 100) : null;
  t.done = t.byStatus.Done + t.byStatus.Merged;
  return t;
}

function cleanModule(input, old = {}) {
  const m = { ...old };
  if (input.name !== undefined) m.name = text(input.name, 120);
  for (const k of ['total', 'passed', 'failed', 'blocked']) if (input[k] !== undefined) m[k] = int(input[k]);
  if (input.status !== undefined) m.status = STATUSES.includes(input.status) ? input.status : autoStatus(m);
  for (const k of ['owner', 'repo']) if (input[k] !== undefined) m[k] = text(input[k], 80);
  for (const k of ['start', 'due']) {
    if (input[k] !== undefined) m[k] = /^\d{4}-\d{2}-\d{2}$/.test(input[k]) ? input[k] : '';
  }
  if (input.notes !== undefined) m.notes = text(input.notes, 1000);
  if (input.prs !== undefined) {
    m.prs = [
      ...new Set(
        String(Array.isArray(input.prs) ? input.prs.join(' ') : input.prs).match(
          /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g
        ) || []
      )
    ].slice(0, 20);
  }
  if (!m.name) return { error: 'give the module a name' };
  if (m.total && m.passed + m.failed + (m.blocked || 0) > m.total) {
    return { error: 'passed + failed + blocked is more than the total' };
  }
  m.status ||= autoStatus(m);
  return { module: m };
}

export function saveModule(project, input, env = process.env) {
  const d = loadProgress(project, env);
  const i = input.id ? d.modules.findIndex((m) => m.id === input.id) : -1;
  if (input.id && i < 0) return { error: 'module not found' };
  const r = cleanModule(
    input,
    i >= 0
      ? d.modules[i]
      : {
          id: id('m'),
          total: 0,
          passed: 0,
          failed: 0,
          blocked: 0,
          owner: '',
          start: '',
          due: '',
          prs: [],
          notes: '',
          comments: [],
          attachments: [],
          created: now(),
          source: 'manual'
        }
  );
  if (r.error) return r;
  if (i < 0 && d.modules.some((m) => m.name.toLowerCase() === r.module.name.toLowerCase())) {
    return { error: 'a module with that name exists' };
  }
  r.module.updated = now();
  if (i >= 0) {
    const before = d.modules[i];
    if (before.status !== r.module.status) logIt(d, `${r.module.name}: ${before.status} → ${r.module.status}`);
    d.modules[i] = r.module;
  } else {
    d.modules.push(r.module);
    logIt(d, `Added ${r.module.name}`);
  }
  saveProgress(project, d, env);
  return { ok: true, module: r.module };
}

export function removeModule(project, mid, env = process.env) {
  const d = loadProgress(project, env);
  const m = d.modules.find((x) => x.id === mid);
  if (!m) return { error: 'module not found' };
  d.modules = d.modules.filter((x) => x.id !== mid);
  logIt(d, `Removed ${m.name}`);
  fs.rmSync(path.join(trackerDir(env), 'files', mid), { recursive: true, force: true });
  saveProgress(project, d, env);
  return { ok: true };
}

export function addComment(project, mid, body, who, env = process.env) {
  const d = loadProgress(project, env);
  const m = d.modules.find((x) => x.id === mid);
  if (!m) return { error: 'module not found' };
  const t = text(body, 2000);
  if (t.length < 2) return { error: 'write a comment' };
  m.comments = [{ id: id('c'), at: now(), by: text(who, 60) || 'me', text: t }, ...(m.comments || [])].slice(0, 200);
  m.updated = now();
  saveProgress(project, d, env);
  return { ok: true, module: m };
}

const FILE_NAME = /^[\w][\w .()-]{0,120}\.(pdf|png|jpe?g|gif|webp|csv|xlsx|docx|txt|md|html|json|zip)$/i;
export function attachFile(project, mid, { name, data }, env = process.env) {
  const d = loadProgress(project, env);
  const m = d.modules.find((x) => x.id === mid);
  if (!m) return { error: 'module not found' };
  const n = String(name || '')
    .replace(/[\\/]/g, '_')
    .trim();
  if (!FILE_NAME.test(n)) {
    return {
      error: `${n || 'that file'}: use a report, image, sheet or document (pdf, png, jpg, csv, xlsx, docx, txt, md, html, json, zip)`
    };
  }
  const buf = Buffer.from(String(data || ''), 'base64');
  if (!buf.length || buf.length > 15 * 1024 * 1024) return { error: 'the file is empty or larger than 15 MB' };
  const dir = path.join(trackerDir(env), 'files', mid);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, n), buf);
  m.attachments = [{ name: n, size: buf.length, at: now() }, ...(m.attachments || []).filter((a) => a.name !== n)];
  m.updated = now();
  saveProgress(project, d, env);
  return { ok: true, module: m };
}
export function attachmentPath(mid, name, env = process.env) {
  if (!/^m[a-z0-9]+$/.test(String(mid)) || !FILE_NAME.test(String(name))) return null;
  const f = path.join(trackerDir(env), 'files', mid, name);
  return fs.existsSync(f) ? f : null;
}
export function removeAttachment(project, mid, name, env = process.env) {
  const f = attachmentPath(mid, name, env);
  const d = loadProgress(project, env);
  const m = d.modules.find((x) => x.id === mid);
  if (!m || !f) return { error: 'not found' };
  fs.rmSync(f, { force: true });
  m.attachments = (m.attachments || []).filter((a) => a.name !== name);
  saveProgress(project, d, env);
  return { ok: true, module: m };
}

/** Keep an uploaded sheet (to look at in the page) and return what it holds. */
export function importSheet(project, { name, data }, env = process.env) {
  const n = String(name || 'sheet')
    .replace(/[\\/]/g, '_')
    .slice(0, 120);
  let sheets;
  try {
    sheets = readSheet(n, Buffer.from(String(data || ''), 'base64'));
  } catch (e) {
    return { error: e.message };
  }
  sheets = sheets.filter((s) => s.rows.length);
  if (!sheets.length) return { error: 'the file has no rows' };
  const d = loadProgress(project, env);
  const same = d.sheets.find((s) => s.file === n);
  const sheet = {
    id: same?.id || id('s'),
    file: n,
    at: now(),
    sheets: sheets.map((s) => ({
      name: s.name,
      rows: s.rows.slice(0, 2000).map((r) => r.slice(0, 40).map((c) => text(c, 300)))
    }))
  };
  d.sheets = [sheet, ...d.sheets.filter((s) => s.file !== n)].slice(0, 10);
  saveProgress(project, d, env);
  return {
    ok: true,
    sheet: {
      id: sheet.id,
      file: n,
      sheets: sheet.sheets.map((s) => ({
        name: s.name,
        rows: s.rows.length,
        preview: s.rows.slice(0, 12),
        guess: guessMapping(s.rows)
      }))
    }
  };
}

/** Which group a module is listed under: the file it was imported from, the repo its tests came from, or added by hand. */
export function groupKey(m) {
  if (m.source === 'sheet') return `file:${m.sourceFile || ''}`;
  if (m.source === 'tests') return `tests:${m.repo || ''}`;
  return 'manual';
}

/** Remove an imported sheet and, unless keepModules, the modules that came from it. */
export function removeSheet(project, sheetId, { keepModules = false } = {}, env = process.env) {
  const d = loadProgress(project, env);
  const sh = d.sheets.find((s) => s.id === sheetId);
  if (!sh) return { error: 'sheet not found' };
  d.sheets = d.sheets.filter((s) => s.id !== sheetId);
  const before = d.modules.length;
  if (!keepModules) {
    d.modules = d.modules.filter((m) => !(m.source === 'sheet' && (m.sheetId === sheetId || m.sourceFile === sh.file)));
  }
  const removed = before - d.modules.length;
  if (!d.modules.length) delete d.syncedFrom;
  logIt(
    d,
    `Removed ${sh.file}${keepModules ? ' (modules kept)' : `, with its ${removed} module${removed === 1 ? '' : 's'}`}`
  );
  saveProgress(project, d, env);
  return { ok: true, removed };
}

/** Remove every module in one group (a file, a repo's tests, or the ones added by hand). */
export function removeGroup(project, key, env = process.env) {
  const k = String(key || '');
  if (!/^(file:|tests:|manual$)/.test(k)) return { error: 'unknown group' };
  const d = loadProgress(project, env);
  const before = d.modules.length;
  d.modules = d.modules.filter((m) => groupKey(m) !== k);
  if (k.startsWith('file:')) d.sheets = d.sheets.filter((s) => `file:${s.file}` !== k);
  const removed = before - d.modules.length;
  if (!removed) return { error: 'nothing in that group' };
  if (!d.modules.length) delete d.syncedFrom;
  logIt(
    d,
    `Removed ${removed} module${removed === 1 ? '' : 's'} (${k === 'manual' ? 'added by hand' : k.replace(/^file:/, '').replace(/^tests:/, 'tests of ') || 'older import'})`
  );
  saveProgress(project, d, env);
  return { ok: true, removed };
}

/** Start again: empty modules, sheets and history. The old file is kept as .bak. */
export function resetProgress(project, env = process.env) {
  const f = trackerFile(project, env);
  if (fs.existsSync(f)) fs.copyFileSync(f, `${f}.bak`);
  const d = { modules: [], sheets: [], log: [] };
  logIt(d, 'Started again (the old progress is kept as a .bak file)');
  saveProgress(project, d, env);
  return { ok: true };
}

/** A kept sheet again, with its preview and guessed columns, to change the import. */
export function sheetForImport(project, sheetId, env = process.env) {
  const sh = loadProgress(project, env).sheets.find((s) => s.id === sheetId);
  if (!sh) return { error: 'sheet not found' };
  return {
    ok: true,
    sheet: {
      id: sh.id,
      file: sh.file,
      sheets: sh.sheets.map((s) => ({
        name: s.name,
        rows: s.rows.length,
        preview: s.rows.slice(0, 12),
        guess: guessMapping(s.rows)
      }))
    }
  };
}

export function applySheet(project, { sheetId, sheetName, headerRow, map, mode = 'merge' }, env = process.env) {
  const d = loadProgress(project, env);
  const imp = d.sheets.find((s) => s.id === sheetId);
  const sh = imp?.sheets.find((s) => s.name === sheetName) || imp?.sheets[0];
  if (!sh) return { error: 'import the sheet again' };
  const mods = rowsToModules(sh.rows, { headerRow: int(headerRow), map: map || {} });
  if (!mods.length) return { error: 'no module names found: pick the column that holds the module' };
  const byName = new Map(d.modules.map((m) => [m.name.toLowerCase(), m]));
  const next = mode === 'replace' ? [] : [...d.modules];
  let added = 0;
  let updated = 0;
  for (const m of mods) {
    const old = byName.get(m.name.toLowerCase());
    if (old) {
      // The sheet owns the results now: no resultsFrom, so the automatic refresh from test results leaves them alone
      // (From test folders takes them back).
      const merged = {
        ...old,
        ...m,
        prs: [...new Set([...(old.prs || []), ...m.prs])],
        comments: old.comments || [],
        attachments: old.attachments || [],
        source: 'sheet',
        sheetId: imp.id,
        sourceFile: imp.file,
        resultsFrom: '',
        resultsAt: '',
        updated: now()
      };
      if (mode === 'replace') next.push(merged);
      else next[next.indexOf(old)] = merged;
      updated++;
    } else {
      next.push({
        ...m,
        id: id('m'),
        comments: [],
        attachments: [],
        created: now(),
        updated: now(),
        source: 'sheet',
        sheetId: imp.id,
        sourceFile: imp.file
      });
      added++;
    }
  }
  d.modules = next;
  d.syncedAt = now();
  d.syncedFrom = `${imp.file} (${sh.name})`;
  logIt(d, `Imported ${imp.file}: ${added} added, ${updated} updated`);
  saveProgress(project, d, env);
  return { ok: true, added, updated };
}

const RESULT_KEYS = ['total', 'passed', 'failed', 'blocked', 'specFiles', 'resultsFrom', 'resultsAt'];

/** Counts and results of a module from the test folders; the status follows unless a person set a final one. */
function applyResults(old, m, repo) {
  Object.assign(old, {
    total: m.total,
    passed: m.passed,
    failed: m.failed,
    blocked: m.blocked,
    repo: repo.name,
    specFiles: m.specFiles,
    resultsFrom: m.resultsFrom,
    resultsAt: m.resultsAt,
    updated: now()
  });
  if (!['Merged', 'Done', 'Blocked', 'In review'].includes(old.status) || (old.status === 'Done' && m.failed)) {
    old.status = autoStatus(old);
  }
}

/**
 * Refresh the results of modules already read from a repo's test folders (Module progress does this when it opens):
 * counts, pass / fail and where they come from, as **From test folders** would. Adds no module and keeps owner,
 * dates, comments, files and a status a person set. Writes only when something changed.
 * recordedOf(repo) gives that repo's Run history results (moduleResults) or null.
 */
export function refreshFromTests(project, repos, env = process.env, recordedOf = () => null) {
  const d = loadProgress(project, env);
  const changed = [];
  for (const repo of repos || []) {
    const mine = d.modules.filter((x) => x.repo === repo.name && (x.source === 'tests' || x.resultsFrom));
    if (!mine.length) continue;
    let recorded = null;
    try {
      recorded = recordedOf(repo);
    } catch {
      recorded = null;
    }
    const r = modulesFromTests(repo.path, recorded);
    if (r.error) continue;
    for (const m of r.modules) {
      const name = m.name === '(top level)' ? repo.name : m.name;
      const old = mine.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!old || RESULT_KEYS.every((k) => (old[k] ?? '') === (m[k] ?? ''))) continue;
      applyResults(old, m, repo);
      changed.push(old.name);
    }
  }
  if (changed.length) {
    d.refreshedAt = now();
    logIt(d, `Results refreshed: ${changed.join(', ')}`);
    saveProgress(project, d, env);
  }
  return { ok: true, changed, refreshedAt: d.refreshedAt || null };
}

/** Fill modules from a repo's test folders and last run. */
export function syncFromTests(project, repo, env = process.env, recorded = null) {
  const r = modulesFromTests(repo.path, recorded);
  if (r.error) return r;
  const d = loadProgress(project, env);
  let added = 0;
  let updated = 0;
  for (const m of r.modules) {
    const name = m.name === '(top level)' ? `${repo.name}` : m.name;
    const old = d.modules.find((x) => x.name.toLowerCase() === name.toLowerCase() && (!x.repo || x.repo === repo.name));
    if (old) {
      applyResults(old, m, repo);
      updated++;
    } else {
      d.modules.push({
        id: id('m'),
        name,
        repo: repo.name,
        total: m.total,
        passed: m.passed,
        failed: m.failed,
        blocked: m.blocked,
        specFiles: m.specFiles,
        resultsFrom: m.resultsFrom,
        resultsAt: m.resultsAt,
        status: m.status,
        owner: '',
        start: '',
        due: '',
        prs: [],
        notes: '',
        comments: [],
        attachments: [],
        created: now(),
        updated: now(),
        source: 'tests'
      });
      added++;
    }
  }
  d.syncedAt = now();
  const results = [
    r.lastRun ? `/qa triage run ${r.lastRun.slice(0, 16).replace('T', ' ')}` : '',
    r.fromHistory.length ? `Run history (${r.fromHistory.join(', ')})` : ''
  ].filter(Boolean);
  d.syncedFrom = `${repo.name}${r.folder ? `/${r.folder}` : ''} · ${results.length ? `results from ${results.join(' and ')}` : 'no test run yet'}`;
  logIt(
    d,
    `Synced from ${repo.name}: ${added} added, ${updated} updated${r.fromHistory.length ? `; recorded results for ${r.fromHistory.join(', ')}` : ''}`
  );
  saveProgress(project, d, env);
  return { ok: true, added, updated, lastRun: r.lastRun, fromHistory: r.fromHistory, recordedOnly: r.recordedOnly };
}

const h = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** A printable progress report (HTML), with the chart drawn in plain SVG. */
export function progressHtml(project, d) {
  const s = progressSummary(d);
  const colors = {
    'Not started': '#94a3b8',
    'In progress': '#3b5bdb',
    'In review': '#7048e8',
    Blocked: '#c92a2a',
    Merged: '#0ca678',
    Done: '#2b8a3e'
  };
  let x = 0;
  const bar = STATUSES.map((st) => {
    const w = s.modules ? (s.byStatus[st] / s.modules) * 600 : 0;
    const r = w ? `<rect x="${x}" y="0" width="${w}" height="22" fill="${colors[st]}"/>` : '';
    x += w;
    return r;
  }).join('');
  const rows = d.modules
    .map((m) => {
      const rate = m.passed + m.failed ? Math.round((m.passed / (m.passed + m.failed)) * 100) : null;
      return `<tr><td><b>${h(m.name)}</b>${m.repo ? `<br><small>${h(m.repo)}</small>` : ''}</td><td><span class="st" style="background:${colors[m.status] || '#999'}">${h(m.status)}</span></td><td class="n">${m.total}</td><td class="n">${m.passed}</td><td class="n">${m.failed}</td><td class="n">${m.blocked || 0}</td><td class="n">${rate === null ? '–' : `${rate}%`}</td><td>${h(m.owner || '')}</td><td>${h(m.start || '')}</td><td>${h(m.due || '')}</td><td>${(
        m.comments || []
      )
        .slice(0, 2)
        .map((c) => `<div><small>${h(c.at.slice(0, 10))}</small> ${h(c.text)}</div>`)
        .join('')}</td></tr>`;
    })
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${h(project)} progress</title><style>
body{font:12px/1.45 'Segoe UI',system-ui,sans-serif;color:#1b2230;margin:28px}h1{font-size:20px;margin:0}small{color:#5e6878}
.k{display:flex;gap:10px;margin:16px 0}.k div{border:1px solid #dfe3ea;border-radius:8px;padding:8px 12px;min-width:90px}.k b{font-size:18px;display:block}
table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border-bottom:1px solid #e3e6eb;padding:6px;text-align:left;vertical-align:top}th{background:#f1f3f6;font-size:11px}
.n{text-align:right}.st{color:#fff;border-radius:10px;padding:1px 8px;font-size:11px;white-space:nowrap}.leg span{display:inline-block;margin-right:12px}.leg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:4px}
</style></head><body>
<h1>${h(project)}: module progress</h1><small>${new Date().toISOString().slice(0, 16).replace('T', ' ')}${d.syncedFrom ? ` · synced from ${h(d.syncedFrom)}` : ''}</small>
<div class="k"><div><b>${s.modules}</b>modules</div><div><b>${s.done}</b>done / merged</div><div><b>${s.total}</b>test cases</div><div><b>${s.passed}</b>passed</div><div><b>${s.failed}</b>failed</div><div><b>${s.passRate ?? '–'}${s.passRate === null ? '' : '%'}</b>pass rate</div><div><b>${s.overdue}</b>overdue</div></div>
<svg width="600" height="22">${bar}</svg>
<div class="leg">${STATUSES.map((st) => `<span><i style="background:${colors[st]}"></i>${st} ${s.byStatus[st]}</span>`).join('')}</div>
<table><thead><tr><th>Module</th><th>Status</th><th class="n">Total</th><th class="n">Passed</th><th class="n">Failed</th><th class="n">Blocked</th><th class="n">Pass rate</th><th>Owner</th><th>Start</th><th>Due</th><th>Latest comments</th></tr></thead><tbody>${rows}</tbody></table>
</body></html>`;
}

// ---------------------------------------------------------------------------------------------------------------
// My queue: tasks, checklists, reminders, scheduled workflows
// ---------------------------------------------------------------------------------------------------------------

const queueFile = (env) => path.join(aiHome(env), 'queue.json');
export const loadQueue = (env = process.env) => readJson(queueFile(env), { items: [] });
const saveQueue = (q, env) => writeJson(queueFile(env), q);
export const KINDS = ['task', 'checklist', 'reminder', 'workflow'];
export const REPEATS = ['none', 'daily', 'weekdays', 'weekly'];

export function nextDue(due, repeat, from = Date.now()) {
  if (!due || repeat === 'none') return null;
  let t = Date.parse(due);
  if (!Number.isFinite(t)) return null;
  const step = repeat === 'weekly' ? 7 * 864e5 : 864e5;
  do {
    t += step;
    while (repeat === 'weekdays' && [0, 6].includes(new Date(t).getDay())) t += 864e5;
  } while (t <= from);
  return new Date(t).toISOString();
}

export function saveQueueItem(input, { allowedActions = [] } = {}, env = process.env) {
  const q = loadQueue(env);
  const i = input.id ? q.items.findIndex((x) => x.id === input.id) : -1;
  if (input.id && i < 0) return { error: 'item not found' };
  const it = i >= 0 ? { ...q.items[i] } : { id: id('q'), created: now(), done: false };
  if (input.title !== undefined) it.title = text(input.title, 200);
  if (!it.title) return { error: 'give it a title' };
  if (input.kind !== undefined) it.kind = KINDS.includes(input.kind) ? input.kind : 'task';
  it.kind ||= 'task';
  if (input.notes !== undefined) it.notes = text(input.notes, 1500);
  if (input.due !== undefined) {
    it.due = input.due && Number.isFinite(Date.parse(input.due)) ? new Date(input.due).toISOString() : null;
  }
  if (input.repeat !== undefined) it.repeat = REPEATS.includes(input.repeat) ? input.repeat : 'none';
  it.repeat ||= 'none';
  if (input.priority !== undefined) {
    it.priority = ['high', 'normal', 'low'].includes(input.priority) ? input.priority : 'normal';
  }
  if (input.project !== undefined) it.project = text(input.project, 60);
  if (input.link !== undefined) it.link = /^https?:\/\/|^#\//.test(String(input.link)) ? text(input.link, 300) : '';
  if (input.checklist !== undefined) {
    it.checklist = (Array.isArray(input.checklist) ? input.checklist : [])
      .map((c) => ({ text: text(c.text ?? c, 200), done: !!c.done }))
      .filter((c) => c.text)
      .slice(0, 50);
  }
  if (input.workflow !== undefined) {
    const w = input.workflow || {};
    if (!allowedActions.includes(w.action)) return { error: 'pick one of the listed workflows' };
    it.workflow = { action: w.action, repo: text(w.repo, 120), label: text(w.label, 120) };
  }
  if (it.kind === 'workflow' && !it.workflow) return { error: 'pick what the workflow runs' };
  if (it.kind === 'workflow' && !it.due) return { error: 'a workflow needs a time to run' };
  if (input.done !== undefined) {
    it.done = !!input.done;
    it.doneAt = it.done ? now() : null;
    // A repeating item comes back at its next time instead of staying done.
    if (it.done && it.repeat !== 'none' && it.due) {
      it.due = nextDue(it.due, it.repeat);
      it.done = false;
      it.doneAt = null;
      it.lastDone = now();
    }
  }
  it.updated = now();
  if (i >= 0) q.items[i] = it;
  else q.items.unshift(it);
  saveQueue(q, env);
  return { ok: true, item: it };
}

export function removeQueueItem(qid, env = process.env) {
  const q = loadQueue(env);
  if (!q.items.some((x) => x.id === qid)) return { error: 'item not found' };
  q.items = q.items.filter((x) => x.id !== qid);
  saveQueue(q, env);
  return { ok: true };
}

/** Workflows whose time has come; the caller starts them and reports back with markRan. */
export function dueWorkflows(env = process.env, at = Date.now()) {
  return loadQueue(env).items.filter(
    (x) => x.kind === 'workflow' && !x.done && x.due && Date.parse(x.due) <= at && !x.running
  );
}
export function markRan(qid, result, env = process.env) {
  const q = loadQueue(env);
  const it = q.items.find((x) => x.id === qid);
  if (!it) return;
  it.lastRun = { at: now(), ...result };
  if (it.repeat !== 'none') it.due = nextDue(it.due, it.repeat);
  else it.done = true;
  saveQueue(q, env);
}

// ---------------------------------------------------------------------------------------------------------------
// Docs: every report the kit wrote
// ---------------------------------------------------------------------------------------------------------------

const DOC_RE = /\.(pdf|html|md|json|csv|xlsx|txt)$/i;
const NAME_OK = /^[A-Za-z0-9][A-Za-z0-9._-]{0,160}$/;
const kindOf = (n) =>
  /\.pdf$/i.test(n)
    ? 'PDF'
    : /\.html$/i.test(n)
      ? 'Web report'
      : /summary\.md$/i.test(n)
        ? 'PR summary'
        : /findings\.json$/i.test(n)
          ? 'Findings'
          : /scan\.json$/i.test(n)
            ? 'Scan'
            : /\.md$/i.test(n)
              ? 'Notes'
              : /\.(csv|xlsx)$/i.test(n)
                ? 'Sheet'
                : 'File';

/** Report files: the central reports folder (repo / pr-n / run-n / file, and other kit records), and each repo's docs/reports. */
export function listDocs({ reportsDir, repos = [], trackerExports = null }) {
  const out = [];
  const walk = (dir, parts, depth, source) => {
    if (depth > 4 || out.length > 2000) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (!NAME_OK.test(e.name) || e.name === 'node_modules' || e.name === 'evals') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, [...parts, e.name], depth + 1, source);
      else if (DOC_RE.test(e.name) && !/\.jsonl$/.test(e.name)) {
        let st;
        try {
          st = fs.statSync(p);
        } catch {
          continue;
        }
        if (/\.json$/i.test(e.name) && !/findings\.json$/i.test(e.name)) continue; // scans and raw JSON stay out of the list
        if (/^latest\.txt$/i.test(e.name)) continue; // a pointer file, not a document
        out.push({
          source,
          parts: [...parts, e.name],
          name: e.name,
          kind: kindOf(e.name),
          size: st.size,
          mtime: st.mtime.toISOString(),
          repo: source === 'reports' ? parts[0] || '' : source.replace(/^repo:/, ''),
          pr: (parts.find((x) => /^pr-\d+$/.test(x)) || '').replace('pr-', '')
        });
      }
    }
  };
  if (reportsDir) walk(reportsDir, [], 0, 'reports');
  for (const r of repos) {
    const d = path.join(r.path, 'docs', 'reports');
    if (fs.existsSync(d)) walk(d, [], 2, `repo:${r.name}`);
  }
  if (trackerExports && fs.existsSync(trackerExports)) walk(trackerExports, [], 3, 'progress');
  return out.sort((a, b) => b.mtime.localeCompare(a.mtime));
}

/** The file behind one entry of listDocs, checked to stay inside its folder. */
export function docPath({ reportsDir, repos = [], trackerExports }, source, parts) {
  if (!Array.isArray(parts) || !parts.length || parts.some((p) => !NAME_OK.test(String(p)))) return null;
  let base = null;
  if (source === 'reports') base = reportsDir;
  else if (source === 'progress') base = trackerExports;
  else if (/^repo:/.test(source)) {
    const r = repos.find((x) => x.name === source.slice(5));
    base = r ? path.join(r.path, 'docs', 'reports') : null;
  }
  if (!base) return null;
  const root = path.resolve(base);
  const f = path.resolve(root, ...parts);
  return f.startsWith(root + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : null;
}
