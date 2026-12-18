/**
 * Run reports: HTML-only copies of the Playwright HTML reports of recorded runs, kept in the kit home so a report
 * survives the next run (which overwrites playwright-report) and the repo's own archive pruning.
 *
 * Where reports come from: the repo's report folders, `reportDirs` in run-history.config.json (paths inside the repo,
 * `*` for one folder level), by default playwright-report and reports/runs/<stamp>/html. A report belongs to the
 * recorded run it started in (its start time inside the run's start and end); reports of runs that were not recorded
 * are not kept. The copy has no screenshots, videos or traces (see html-report.mjs) and its text attachments are in
 * the page, so it is one self-contained file of a few MB.
 *
 *   <AI_KIT_HOME>/run-history/reports/<repo>/settings.json        keep (newest N), removed (run IDs not taken again)
 *   <AI_KIT_HOME>/run-history/reports/<repo>/scan.json            what each report folder held when last read
 *   <AI_KIT_HOME>/run-history/reports/<repo>/<runId>/meta.json    the run and the report's numbers
 *   <AI_KIT_HOME>/run-history/reports/<repo>/<runId>/report/      the HTML-only report
 *
 * The newest `keep` reports of each module (20, 30 or 50; by run start) are kept; pinned ones are kept on top of those.
 * A report removed by hand or by the keep limit is not taken again.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMainThread, parentPort, threadId, Worker, workerData } from 'node:worker_threads';
import { reportInfo, stripHtmlReport, writeZip } from './html-report.mjs';
import { recordedRuns } from './run-history.mjs';

export const KEEP_CHOICES = [20, 30, 50];
const DEFAULT_KEEP = 50;
const DEFAULT_DIRS = ['playwright-report', 'reports/runs/*/html'];
const MAX_DIRS = 200;
const MAX_REMOVED = 2000;
// Text attachments up to this size go into the page; bigger ones stay files next to it.
const INLINE_UP_TO = 1024 * 1024;
// A report counts for a run when it started inside the run, with this much slack either side.
const SLACK_MS = 2 * 60 * 1000;
const ID_OK = /^(?!\.+$)[\w.-]{1,120}$/;

const store = (repo, env) =>
  path.join(env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit'), 'run-history', 'reports', repo);
const readJson = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return fallback;
  }
};
const writeJson = (f, v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  // Its own temp name per thread and write: a sync in a worker shares the process id with the main thread.
  const tmp = `${f}.${process.pid}.${threadId}.${Math.random().toString(36).slice(2, 10)}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(v, null, 2)}\n`);
  fs.renameSync(tmp, f);
};
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
function sizeOf(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    n += e.isDirectory() ? sizeOf(f) : fs.statSync(f).size;
  }
  return n;
}

function settingsOf(repo, env) {
  const s = readJson(path.join(store(repo, env), 'settings.json'), {});
  return {
    keep: KEEP_CHOICES.includes(s.keep) ? s.keep : DEFAULT_KEEP,
    removed: Array.isArray(s.removed) ? s.removed.map(String) : []
  };
}
const saveSettings = (repo, s, env) =>
  writeJson(path.join(store(repo, env), 'settings.json'), { keep: s.keep, removed: s.removed.slice(-MAX_REMOVED) });

/** IDs of the newest `keep` items of each module (items newest first, each { id, module }). */
function newestPerModule(items, keep) {
  const seen = new Map();
  const out = new Set();
  for (const x of items) {
    const n = seen.get(x.module) || 0;
    if (n < keep) out.add(x.id);
    seen.set(x.module, n + 1);
  }
  return out;
}

/** The stored reports of a repo (meta.json of each), newest run first. */
function storedMetas(repo, env) {
  const dir = store(repo, env);
  if (!isDir(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((n) => ID_OK.test(n) && isDir(path.join(dir, n)))
    .map((n) => readJson(path.join(dir, n, 'meta.json'), null))
    .filter((m) => m && m.id && fs.existsSync(path.join(dir, m.id, 'report', 'index.html')))
    .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
}

/**
 * The report folders a repo's config points at, expanded: each entry is a path inside the repo, where a `*` part
 * stands for every folder at that level. Paths that climb out of the repo are skipped, by name or through a link.
 */
export function reportDirs(repoPath, config) {
  const list = Array.isArray(config?.reportDirs) ? config.reportDirs.map(String) : DEFAULT_DIRS;
  const root = path.resolve(repoPath);
  let realRoot = root;
  try {
    realRoot = fs.realpathSync(root);
  } catch {
    /* no repo folder: nothing is found below */
  }
  const under = (base, p) => {
    const rel = path.relative(base, p);
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  const inside = (p) => {
    if (!under(root, p)) return false;
    try {
      return under(realRoot, fs.realpathSync(p));
    } catch {
      return false;
    }
  };
  const out = new Set();
  for (const entry of list) {
    if (!entry || path.isAbsolute(entry)) continue;
    let level = [root];
    for (const part of entry.split(/[\\/]+/).filter(Boolean)) {
      if (part === '..') {
        level = [];
        break;
      }
      level =
        part === '*'
          ? level.flatMap((d) => {
              try {
                return fs
                  .readdirSync(d, { withFileTypes: true })
                  .filter((e) => e.isDirectory())
                  .map((e) => path.join(d, e.name));
              } catch {
                return [];
              }
            })
          : level.map((d) => path.join(d, part));
    }
    for (const d of level) if (inside(d) && fs.existsSync(path.join(d, 'index.html'))) out.add(d);
  }
  return [...out].slice(0, MAX_DIRS);
}

/** How far a report's start is from a run's start (ms). */
export const runGap = (info, run) => Math.abs(Number(info?.startTime) - Date.parse(run.startedAt));

/** The recorded run a report started in, or null. Closest run start wins when runs overlap. */
export function matchRun(info, runs) {
  const t = Number(info?.startTime);
  if (!Number.isFinite(t) || t <= 0) return null;
  let best = null;
  let bestGap = Infinity;
  for (const r of runs) {
    const from = Date.parse(r.startedAt);
    const to = Date.parse(r.finishedAt || r.startedAt);
    if (!Number.isFinite(from) || t < from - SLACK_MS || t > (Number.isFinite(to) ? to : from) + SLACK_MS) continue;
    const gap = runGap(info, r);
    if (gap < bestGap) [best, bestGap] = [r, gap];
  }
  return best;
}

/** The report list of a repo: { keep, keepChoices, reports, totalBytes, folders }. */
export function listReports(repo, env = process.env) {
  const rec = recordedRuns(repo, env);
  const runs = new Map((rec?.runs || []).map((r) => [r.id, r]));
  const s = settingsOf(repo.name, env);
  const reports = storedMetas(repo.name, env).map((m) => {
    const r = runs.get(m.id);
    // Label and in/out as the screen has them now; the rest as when the report was taken.
    return { ...m, label: r ? r.label : m.label, include: r ? r.include : true, runFound: !!r };
  });
  return {
    keep: s.keep,
    keepChoices: KEEP_CHOICES,
    reports,
    totalBytes: reports.reduce((n, m) => n + (m.bytes || 0), 0),
    folders: Array.isArray(rec?.config?.reportDirs) ? rec.config.reportDirs.map(String) : DEFAULT_DIRS,
    configFound: !!rec
  };
}

/** Stored report IDs of a repo (run IDs), for the Report links on the screen. */
export function reportIds(repo, env = process.env) {
  return storedMetas(repo.name, env).map((m) => m.id);
}

function removeStored(repo, id, env) {
  fs.rmSync(path.join(store(repo, env), id), { recursive: true, force: true });
}

/**
 * Takes the reports of recorded runs from the repo's report folders that are not kept yet, and applies the keep limit.
 * Returns the list (listReports) with { added: [runId], pruned: [runId], skipped: [{ folder, why }] }.
 */
export function syncReports(repo, env = process.env) {
  const rec = recordedRuns(repo, env);
  if (!rec) return { error: 'the repo has no run history (run-history.config.json not found)' };
  const dir = store(repo.name, env);
  const scanFile = path.join(dir, 'scan.json');
  const cache = readJson(scanFile, { dirs: {} }).dirs || {};
  const seen = {};
  const found = new Map();
  const skipped = [];
  // A run ID names the report's folder in the store: one that is not a plain name is never taken.
  const runs = rec.runs.filter((r) => ID_OK.test(String(r.id || '')));
  for (const d of reportDirs(repo.path, rec.config)) {
    const page = path.join(d, 'index.html');
    let st;
    try {
      st = fs.statSync(page);
    } catch {
      continue;
    }
    const rel = path.relative(repo.path, d).split(path.sep).join('/');
    let c = cache[rel];
    if (!c || c.mtimeMs !== st.mtimeMs || c.size !== st.size) {
      try {
        c = { mtimeMs: st.mtimeMs, size: st.size, info: reportInfo(d) };
      } catch (e) {
        c = { mtimeMs: st.mtimeMs, size: st.size, error: String(e.message).slice(0, 200) };
      }
    }
    seen[rel] = c;
    if (c.error) {
      skipped.push({ folder: rel, why: c.error });
      continue;
    }
    const run = matchRun(c.info, runs);
    // Two reports for one run (a report of a stopped, unrecorded rerun right after it): the one that started
    // closest to the run's start is the run's own.
    const had = run && found.get(run.id);
    if (run && (!had || runGap(c.info, run) < runGap(had.info, run))) {
      found.set(run.id, { dir: d, rel, info: c.info, run });
    }
  }
  writeJson(scanFile, { dirs: seen });

  const s = settingsOf(repo.name, env);
  const removed = new Set(s.removed);
  const stored = storedMetas(repo.name, env);
  const have = new Set(stored.map((m) => m.id));
  const fresh = [...found.values()].filter((f) => !have.has(f.run.id) && !removed.has(f.run.id));
  // The newest `keep` of the unpinned stored and new reports of each module stay; a new one outside them is not
  // taken at all.
  const pool = [
    ...stored.filter((m) => !m.pinned).map((m) => ({ id: m.id, module: m.module, at: m.startedAt })),
    ...fresh.map((f) => ({ id: f.run.id, module: f.run.module, at: f.run.startedAt, f }))
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const keepIds = newestPerModule(pool, s.keep);
  const added = [];
  for (const x of pool) {
    if (!x.f || !keepIds.has(x.id)) continue;
    const { run, info, rel } = x.f;
    const final = path.join(dir, run.id);
    const tmp = path.join(dir, `.${run.id}.${process.pid}.${threadId}.tmp`);
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
      const r = stripHtmlReport(x.f.dir, path.join(tmp, 'report'), { inlineUpTo: INLINE_UP_TO });
      const meta = {
        id: run.id,
        module: run.module,
        moduleTitle: run.moduleTitle,
        type: run.type,
        parent: run.parent,
        rerunNo: run.rerunNo,
        scope: run.scope,
        runStatus: run.runStatus,
        label: run.label,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        branch: run.branch,
        env: run.env,
        runCounts: run.counts,
        report: info,
        source: rel,
        importedAt: new Date().toISOString(),
        bytes: sizeOf(path.join(tmp, 'report')),
        bytesBefore: r.bytesBefore,
        dropped: r.dropped,
        pinned: false
      };
      writeJson(path.join(tmp, 'meta.json'), meta);
      if (settingsOf(repo.name, env).removed.includes(run.id)) {
        fs.rmSync(tmp, { recursive: true, force: true });
        continue;
      }
      fs.rmSync(final, { recursive: true, force: true });
      fs.renameSync(tmp, final);
      added.push(run.id);
    } catch (e) {
      fs.rmSync(tmp, { recursive: true, force: true });
      skipped.push({ folder: rel, why: String(e.message).slice(0, 200) });
    }
  }
  const pruned = prune(repo.name, env);
  return { ...listReports(repo, env), added, pruned, skipped };
}

const chains = new Map(); // store folder -> the newest change of it (changes run one after another)

/**
 * Runs `fn` (sync or async) after every earlier change of the repo's report store: syncs in a worker, keep, pin,
 * remove, Allure. So a change made on the main thread never lands in the middle of a sync and is never written over
 * by it. Resolves to what `fn` returns.
 */
export function withReports(repo, env, fn) {
  const key = store(repo.name, env);
  const p = (chains.get(key) || Promise.resolve()).catch(() => {}).then(fn);
  chains.set(key, p);
  p.finally(() => chains.get(key) === p && chains.delete(key)).catch(() => {});
  return p;
}

/**
 * syncReports in a worker thread, so reading and copying large reports does not hold up the dashboard's requests.
 * It waits for the store's earlier changes (withReports). Resolves to syncReports' result.
 */
export function syncReportsAsync(repo, env = process.env) {
  const job = () =>
    new Promise((resolve, reject) => {
      const w = new Worker(new URL(import.meta.url), {
        workerData: { task: 'syncReports', repo: { name: repo.name, path: repo.path }, env: { ...env } }
      });
      let done = false;
      w.once('message', (m) => {
        done = true;
        if (m?.error === true) reject(new Error(m.message));
        else resolve(m);
      });
      w.once('error', (e) => {
        done = true;
        reject(e);
      });
      w.once('exit', (code) => {
        if (!done) reject(new Error(`the report sync ended without an answer (exit ${code})`));
      });
    });
  return withReports(repo, env, job);
}

/** Removes unpinned reports past the newest `keep` of their module; they are not taken again. Returns their IDs. */
function prune(repo, env) {
  // The settings as they are now (not as a caller read them earlier).
  const s = settingsOf(repo, env);
  const unpinned = storedMetas(repo, env).filter((m) => !m.pinned);
  const kept = newestPerModule(unpinned, s.keep);
  const extra = unpinned.filter((m) => !kept.has(m.id));
  for (const m of extra) removeStored(repo, m.id, env);
  if (extra.length) {
    saveSettings(
      repo,
      { ...s, removed: [...s.removed.filter((id) => !extra.some((m) => m.id === id)), ...extra.map((m) => m.id)] },
      env
    );
  }
  return extra.map((m) => m.id);
}

/** Keep the newest `keep` reports of each module (20, 30 or 50). Lowering it removes the older unpinned ones at once. */
export function setReportKeep(repo, keep, env = process.env) {
  const n = Number(keep);
  if (!KEEP_CHOICES.includes(n)) return { error: `keep must be one of ${KEEP_CHOICES.join(', ')}` };
  const s = { ...settingsOf(repo.name, env), keep: n };
  saveSettings(repo.name, s, env);
  const pruned = prune(repo.name, env);
  return { ...listReports(repo, env), pruned };
}

function metaFile(repo, id, env) {
  if (!ID_OK.test(String(id || ''))) return null;
  const f = path.join(store(repo, env), id, 'meta.json');
  return fs.existsSync(f) ? f : null;
}

/** Pin a report (kept on top of the newest N of its module) or unpin it. */
export function pinReport(repo, id, pinned, env = process.env) {
  const f = metaFile(repo.name, id, env);
  if (!f) return { error: 'report not found' };
  writeJson(f, { ...readJson(f, {}), pinned: pinned === true });
  const pruned = pinned === true ? [] : prune(repo.name, env);
  return { ...listReports(repo, env), pruned };
}

/** Delete a kept report; it is not taken again from the repo's report folders. */
export function deleteReport(repo, id, env = process.env) {
  if (!metaFile(repo.name, id, env)) return { error: 'report not found' };
  removeStored(repo.name, id, env);
  const s = settingsOf(repo.name, env);
  saveSettings(repo.name, { ...s, removed: [...s.removed.filter((x) => x !== id), id] }, env);
  return listReports(repo, env);
}

/** A file of a kept report (index.html when `rel` is empty), or null when it is not one. */
export function reportFile(repoName, id, rel, env = process.env) {
  if (!ID_OK.test(String(id || ''))) return null;
  const root = path.join(store(repoName, env), id, 'report');
  const parts = String(rel || 'index.html')
    .split('/')
    .filter(Boolean);
  if (!parts.length || parts.some((p) => !ID_OK.test(p))) return null;
  const file = path.join(root, ...parts);
  const back = path.relative(root, file);
  if (!back || back.startsWith('..') || path.isAbsolute(back)) return null;
  try {
    return fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

/** A kept report as a zip download: { name, data }. */
export function reportZip(repo, id, env = process.env) {
  const f = metaFile(repo.name, id, env);
  if (!f) return { error: 'report not found' };
  const meta = readJson(f, {});
  const root = path.join(path.dirname(f), 'report');
  const entries = [];
  const walk = (d, pre) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full, `${pre}${e.name}/`);
      else entries.push({ name: `${pre}${e.name}`, data: fs.readFileSync(full) });
    }
  };
  walk(root, '');
  const stamp = String(meta.startedAt || '')
    .slice(0, 16)
    .replace(/[^0-9]/g, '');
  const name = `${String(meta.module || 'run').replace(/[^\w.-]/g, '_')}-${stamp || id}${meta.type === 'rerun' ? `-rerun${meta.rerunNo || ''}` : ''}-report.zip`;
  return { name, data: writeZip(entries) };
}

// Allure results kept with a run's report: the raw files the run wrote (results, containers, text attachments),
// without screenshots, videos and traces, as one zip. Open with `npx allure serve <unzipped folder>` (Java 17+).
const ALLURE_TEXT = /\.(json|properties|txt|md|log|csv|xml|html?)$/i;

/**
 * Zips the files in the repo's Allure folder written since `sinceMs` into the kept report of `runId`. Returns
 * { files, bytes, dropped } or { error } (no kept report for that run, nothing new in the folder, a folder outside the
 * repo).
 */
export function keepAllure(repo, runId, dir, sinceMs, env = process.env) {
  const f = metaFile(repo.name, runId, env);
  if (!f) return { error: 'no kept report for that run' };
  const root = path.resolve(repo.path, String(dir || ''));
  const rel = path.relative(repo.path, root);
  if (!dir || !rel || rel.startsWith('..') || path.isAbsolute(rel) || !isDir(root)) {
    return { error: `no Allure folder ${dir || ''} in the repo` };
  }
  const entries = [];
  let dropped = 0;
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (!e.isFile()) continue;
    const full = path.join(root, e.name);
    const st = fs.statSync(full);
    if (st.mtimeMs < sinceMs) continue;
    if (!ALLURE_TEXT.test(e.name) || st.size > 5 * 1024 * 1024) {
      dropped++;
      continue;
    }
    entries.push({ name: e.name, data: fs.readFileSync(full) });
  }
  if (!entries.length) return { error: 'no Allure results written by this run' };
  const zip = writeZip(entries);
  fs.writeFileSync(path.join(path.dirname(f), 'allure-results.zip'), zip);
  const meta = { ...readJson(f, {}), allure: { files: entries.length, bytes: zip.length, dropped } };
  meta.bytes = (meta.bytes || 0) + zip.length;
  writeJson(f, meta);
  return meta.allure;
}

/** The kept Allure results of a run: { name, data } or { error }. */
export function allureZip(repo, id, env = process.env) {
  const f = metaFile(repo.name, id, env);
  const zip = f && path.join(path.dirname(f), 'allure-results.zip');
  if (!zip || !fs.existsSync(zip)) return { error: 'no Allure results kept for that run' };
  const meta = readJson(f, {});
  const stamp = String(meta.startedAt || '')
    .slice(0, 16)
    .replace(/[^0-9]/g, '');
  return {
    name: `${String(meta.module || 'run').replace(/[^\w.-]/g, '_')}-${stamp || id}-allure-results.zip`,
    data: fs.readFileSync(zip)
  };
}

// In the worker syncReportsAsync starts: do the sync and answer.
if (!isMainThread && workerData?.task === 'syncReports') {
  try {
    parentPort.postMessage(syncReports(workerData.repo, workerData.env));
  } catch (e) {
    parentPort.postMessage({ error: true, message: String(e?.message || e) });
  }
}
