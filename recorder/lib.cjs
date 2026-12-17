'use strict';
/**
 * Shared helpers for the run-history recorder (reporter.cjs and record.mjs).
 * Self-contained: nothing in the test framework imports this folder, and nothing of it lives in the test repo.
 * File format: see RUN-FILE-FORMAT.md.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const aiHome = (env = process.env) => env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit');

/**
 * The run-history folder of a test repo: its run-history.config.json, its .env and its .local/ (run files, state,
 * lock, live counts, clean-up results). Never inside the repo unless asked:
 *   1. KCT_HISTORY_HOME (relative to the repo, or a full path);
 *   2. the folder chosen for this repo on the AI kit dashboard (Run history → Change folder);
 *   3. <AI kit home>/run-history/repos/<repo folder name>, which `record.mjs --setup` creates.
 * The dashboard finds the folder the same way, so both sides read and write the same files.
 */
/**
 * The test repo the recorder works on: KCT_REPO_ROOT, else the nearest folder from `cwd` up that has a package.json
 * (so a run from a subfolder of the repo still finds it), else `cwd`.
 */
function repoRoot(cwd = process.cwd(), env = process.env) {
  if (String(env.KCT_REPO_ROOT || '').trim()) return path.resolve(env.KCT_REPO_ROOT.trim());
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    if (path.dirname(dir) === dir) return path.resolve(cwd);
  }
}

function historyFolder(root, env = process.env) {
  if (String(env.KCT_HISTORY_HOME || '').trim()) return path.resolve(root, env.KCT_HISTORY_HOME.trim());
  const name = path.basename(path.resolve(root));
  try {
    const chosen = JSON.parse(fs.readFileSync(path.join(aiHome(env), 'run-history', 'choices.json'), 'utf8')).repos?.[
      name
    ]?.folder;
    if (typeof chosen === 'string' && chosen.trim()) return path.resolve(root, chosen.trim());
  } catch {
    /* no choices yet */
  }
  return path.join(aiHome(env), 'run-history', 'repos', name);
}

const FORMAT_TAG = '#kc-run-history,v1';
const COLUMNS = [
  'run_id',
  'run_type',
  'parent_run_id',
  'rerun_no',
  'label',
  'run_started_at',
  'run_finished_at',
  'run_status',
  'run_scope',
  'team',
  'runner',
  'machine',
  'env',
  'branch',
  'commit',
  'module',
  'spec_file',
  'project',
  'tc_id',
  'title',
  'status',
  'attempts',
  'duration_s',
  'error'
];
const STATUSES = ['Pass', 'Fail', 'Flaky', 'Skipped'];
// At the start of the title only: SEED / CLEANUP helpers name the TCs they serve later in their title and must not
// be recorded as those TCs. Optional letter suffix for IDs like TC-US-192A.
const DEFAULT_TC_PATTERN = '^\\s*([A-Z]{2,12}-(?:[A-Z]+-)?J?\\d+[A-Z]?)\\b';
/** The TC ID pattern from run-history.config.json (record.mjs passes its path as KCT_HISTORY_CONFIG), else the default. */
function tcPattern(configFile = process.env.KCT_HISTORY_CONFIG || '') {
  try {
    const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    if (cfg && typeof cfg.tcIdPattern === 'string' && cfg.tcIdPattern) return cfg.tcIdPattern;
  } catch {
    /* no config: default */
  }
  return DEFAULT_TC_PATTERN;
}

/**
 * The TC ID a title starts with, or '' when there is none. Case-sensitive: the rerun filter (PW_GREP) is too, so a
 * TC recorded here can always be re-run, and "iso-8859 export" is not read as a TC ID.
 */
function tcIdOf(title, pattern = DEFAULT_TC_PATTERN) {
  const m = String(title || '').match(new RegExp(pattern));
  return m ? m[1] || m[0] : '';
}

/**
 * Did a run cover its modules in full? Partial when it was stopped, or when Playwright's config narrowed it (grep,
 * grep-invert or shard, which --grep, PW_GREP and STLC_* end up in). record.mjs adds what the config cannot show
 * (file arguments, --project, --last-failed …) as `narrowedBy`.
 */
function runScope({ runStatus = 'complete', grep, grepInvert, shard, narrowedBy = '' } = {}) {
  if (runStatus !== 'complete' || narrowedBy) return 'partial';
  const greps = (Array.isArray(grep) ? grep : grep ? [grep] : []).map(String);
  if (greps.some((g) => g !== '/.*/')) return 'partial';
  if (grepInvert && (!Array.isArray(grepInvert) || grepInvert.length)) return 'partial';
  if (shard) return 'partial';
  return 'full';
}

/**
 * The real result of a test across its attempts (not Playwright's "expected"): test.fail() marks a
 * failure as expected, but it is still a failure here.
 *   null     not run, or interrupted (Ctrl+C / global timeout): not recorded
 *   Skipped  last attempt skipped
 *   Flaky    failed, then passed on a retry
 *   Pass     last attempt passed
 *   Fail     last attempt failed or timed out
 */
function statusOf(results) {
  const list = Array.isArray(results) ? results : [];
  if (!list.length) return null;
  const last = list[list.length - 1];
  const st = String(last && last.status);
  if (st === 'interrupted') return null;
  if (st === 'skipped') return 'Skipped';
  if (st === 'passed') {
    const failedBefore = list.slice(0, -1).some((r) => ['failed', 'timedOut'].includes(r.status));
    return failedBefore ? 'Flaky' : 'Pass';
  }
  if (st === 'failed' || st === 'timedOut') return 'Fail';
  return null;
}

/**
 * Why a test of a complete run has no result: it was planned but never started, e.g. a setup project it depends on
 * failed. Recorded as Skipped with this reason, so the run still lists every TC it covered.
 */
function didNotRunReason(failedDependencies = []) {
  const deps = [...new Set(failedDependencies)].filter(Boolean);
  return deps.length ? `did not run: ${deps.join(', ')} failed` : 'did not run';
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const JWT = /\beyJ[\w-]+\.[\w-]+\.[\w-]*/g;
// Bearer / Basic as written in a header (capitalised), then a token-like value: 8 or more characters with a digit, a
// symbol other than - (. ~ + / = _), or a capital after a small letter. "Basic info" and "Basic details" stay.
const AUTH_HEADER = /\b(Bearer|Basic)\s+(?=[\w.~+/=-]{8})(?=[\w.~+/=-]*?(?:[\d.~+/=_]|[a-z][A-Z]))[\w.~+/=-]+/g;
// A value after a key that names a secret: password=…, token: …, api_key=…, ?access_token=…, "password":"…" (JSON).
// The key and any quotes stay. Groups: key, separator (with the key's closing quote), = or :, value quote, value.
const SECRET_VALUE =
  /\b([\w-]*(?:token|secret|passw(?:or)?d|pwd|api[-_]?key|cookie|session[-_]?id)[\w-]*)(["']?\s*([=:])\s*)(["']?)([^\s"'&,;)]+)\4/gi;

/**
 * Masks the value of a secret key. After "key: " an unquoted value of letters only is a word, not a secret
 * ("reset-password: link expired"), so it stays; after =, or in quotes, every value is masked.
 */
function maskSecretValue(all, key, sep, op, quote, value) {
  if (op === ':' && !quote && /^[A-Za-z]+$/.test(value)) return all;
  return `${key}${sep}${quote}[token]${quote}`;
}
const LONG_RUN = /[A-Za-z0-9+/_=-]{32,}/g;

/**
 * Does a long run of characters look like a random key rather than a name? Names stay: FE ids (kebab-case), env names
 * (SNAKE_CASE) and URL paths are words joined by -, _ or / in one case. A key: letters and digits with no separator,
 * upper and lower case mixed with digits (base64, API keys), or hex only (hashes, UUIDs).
 */
function looksRandom(s) {
  if (!/\d/.test(s) || !/[A-Za-z]/.test(s)) return false;
  if (!/[-_/]/.test(s)) return true;
  if (/[A-Z]/.test(s) && /[a-z]/.test(s)) return true;
  return /^[0-9a-f-]+$/i.test(s);
}

/**
 * First line of an error, without colour codes, emails or secrets, at most 300 characters. Secrets: JWTs, Bearer /
 * Basic values, the value of a key such as password= or token:, and long random keys (see looksRandom). Locators,
 * env names and URLs stay, so errors group and read as they are.
 */
function maskError(message) {
  const first =
    String(message || '')
      .replace(ANSI, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) || '';
  return first
    .replace(EMAIL, '[email]')
    .replace(JWT, '[token]')
    .replace(AUTH_HEADER, '$1 [token]')
    .replace(SECRET_VALUE, maskSecretValue)
    .replace(LONG_RUN, (s) => (looksRandom(s) ? '[token]' : s))
    .slice(0, 300);
}

/** The first error message of the last attempt that failed. */
function errorOf(results) {
  const list = Array.isArray(results) ? results : [];
  for (let i = list.length - 1; i >= 0; i--) {
    const r = list[i];
    const e = (r && r.error) || (r && Array.isArray(r.errors) && r.errors[0]);
    if (e && (e.message || e.value)) return maskError(e.message || e.value);
  }
  return '';
}

function csvCell(v) {
  const s = String(v === undefined || v === null ? '' : v).replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The whole run file: format tag, header, one line per row, end marker with the row count. */
function buildCsv(rows) {
  const lines = [FORMAT_TAG, COLUMNS.join(',')];
  for (const r of rows) lines.push(COLUMNS.map((c) => csvCell(r[c])).join(','));
  lines.push(`#END,${rows.length}`);
  return `${lines.join('\n')}\n`;
}

/** Split one CSV line (quotes, doubled quotes, commas). */
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/** Read a run file. complete = the end marker is there and its count matches. */
function parseRunFile(text) {
  const lines = String(text || '')
    .replace(/^./u, (c) => (c.charCodeAt(0) === 0xfeff ? '' : c))
    .split(/\r?\n/)
    .filter((l) => l.length);
  if (lines[0] !== FORMAT_TAG) return { rows: [], complete: false, error: 'not a run-history file' };
  const head = splitCsvLine(lines[1] || '');
  const rows = [];
  let end = null;
  for (const l of lines.slice(2)) {
    if (l.startsWith('#END,')) {
      end = Number(l.slice(5));
      continue;
    }
    if (l.startsWith('#')) continue;
    const cells = splitCsvLine(l);
    const row = {};
    head.forEach((h, i) => (row[h] = cells[i] === undefined ? '' : cells[i]));
    rows.push(row);
  }
  return { rows, complete: end !== null && end === rows.length };
}

const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'unknown';

const pad = (n) => String(n).padStart(2, '0');

/** yyyyMMdd-HHmmss_<TEAM>_<runner-slug>_<4hex>, local time. */
function makeRunId(date, team, runner, hex) {
  const d = date;
  const ts = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `${ts}_${String(team || 'GL').toUpperCase()}_${slug(runner)}_${hex}`;
}

/** Module = first folder under the project's testDir (tests/<module>/...), else the folder after /tests/. */
const SPEC_FILE = /\.(spec|test)\.[cm]?[jt]sx?$/;
const MODULE_NAME = /^(?!\.+$)[\w.-]{1,120}$/;
// The start of a test() title in a spec file.
const TEST_TITLE = /\b(?:test|it)(?:\.(?:only|skip|fixme|fail|slow))?\s*\(\s*['"`]([^'"`\n]{0,80})/g;

/**
 * The TCs a module has in the code now: the distinct TC IDs that start a test() title in the spec files of
 * <root>/tests/<module> (up to 6 folders down), sorted. Empty when the folder is missing or has none.
 */
function moduleTcIds(root, module, pattern = DEFAULT_TC_PATTERN) {
  if (!MODULE_NAME.test(String(module))) return [];
  let tcRe;
  try {
    tcRe = new RegExp(pattern || DEFAULT_TC_PATTERN);
  } catch {
    tcRe = new RegExp(DEFAULT_TC_PATTERN);
  }
  const ids = new Set();
  const walk = (dir, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (depth < 6 && !e.name.startsWith('.') && e.name !== 'node_modules') walk(full, depth + 1);
      } else if (SPEC_FILE.test(e.name)) {
        let text = '';
        try {
          text = fs.readFileSync(full, 'utf8');
        } catch {
          continue;
        }
        for (const m of text.matchAll(TEST_TITLE)) {
          const id = m[1].match(tcRe);
          if (id) ids.add(id[1] || id[0]);
        }
      }
    }
  };
  walk(path.join(root, 'tests', String(module)), 1);
  return [...ids].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
}

/** How many TCs a module has in the code now (moduleTcIds). */
const moduleTcCount = (root, module, pattern) => moduleTcIds(root, module, pattern).length;

/**
 * The run-history hooks of the repo's parallel runner (scripts/run-parallel.mts), which a recorded parallel run needs:
 * stop (it reads KCT_STOP_FILE, so "Stop after current tests" works) and progress (it adds KCT_EXTRA_REPORTERS to every
 * shard, so the live counts are written). A branch whose runner predates them runs to the end with no live counts.
 * { found, stop, progress }.
 */
function parallelHooks(root) {
  let text;
  try {
    text = fs.readFileSync(path.join(root, 'scripts', 'run-parallel.mts'), 'utf8');
  } catch {
    return { found: false, stop: false, progress: false };
  }
  return { found: true, stop: text.includes('KCT_STOP_FILE'), progress: text.includes('KCT_EXTRA_REPORTERS') };
}

/**
 * The modules of a test repo: the folders under <root>/tests with a spec file that has a test whose title starts with
 * a TC ID (tcPattern; at any depth, up to 6 folders down). A new tests/<folder> of TCs is a module without any
 * setting; a folder of helpers, data or tests without TC IDs (clean-up sweeps, a smoke check) is not, since nothing of
 * it could be recorded.
 */
function testModules(root, pattern = DEFAULT_TC_PATTERN) {
  const base = path.join(root, 'tests');
  let tcRe;
  try {
    tcRe = new RegExp(pattern || DEFAULT_TC_PATTERN);
  } catch {
    tcRe = new RegExp(DEFAULT_TC_PATTERN);
  }
  const hasTc = (file) => {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      return false;
    }
    for (const m of text.matchAll(TEST_TITLE)) if (tcRe.test(m[1])) return true;
    return false;
  };
  const hasTcSpec = (dir, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return false;
    }
    return entries.some((e) =>
      e.isDirectory()
        ? depth < 6 &&
          !e.name.startsWith('.') &&
          e.name !== 'node_modules' &&
          hasTcSpec(path.join(dir, e.name), depth + 1)
        : SPEC_FILE.test(e.name) && hasTc(path.join(dir, e.name))
    );
  };
  let dirs = [];
  try {
    dirs = fs.readdirSync(base, { withFileTypes: true }).filter((e) => e.isDirectory());
  } catch {
    return [];
  }
  return dirs
    .map((e) => e.name)
    .filter(
      (n) => !n.startsWith('.') && n !== 'node_modules' && MODULE_NAME.test(n) && hasTcSpec(path.join(base, n), 1)
    )
    .sort();
}

function moduleOf(file, testDir) {
  const f = String(file || '');
  if (testDir) {
    const rel = path.relative(testDir, f);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      const parts = rel.split(/[\\/]/);
      if (parts.length > 1) return parts[0];
    }
  }
  const m = f.match(/[\\/]tests[\\/]([^\\/]+)[\\/]/);
  return m ? m[1] : '';
}

/** run_id, run_type, parent_run_id and started time of a run file, from its first row. */
function runFileInfo(file) {
  try {
    const { rows, complete } = parseRunFile(fs.readFileSync(file, 'utf8'));
    const r = rows[0] || {};
    return {
      file,
      runId: r.run_id || path.basename(file, '.csv'),
      type: r.run_type || 'automation',
      parent: r.parent_run_id || '',
      startedAt: r.run_started_at || '',
      // Files written before run_scope existed: a stopped run is partial, anything else full.
      scope: r.run_scope === 'partial' || (r.run_status && r.run_status !== 'complete') ? 'partial' : 'full',
      rows,
      complete
    };
  } catch {
    return null;
  }
}

/** Every run file in a module folder (not _older), oldest first. */
function listRunFiles(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.csv'));
  } catch {
    return [];
  }
  return names
    .map((n) => runFileInfo(path.join(dir, n)))
    .filter(Boolean)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.file.localeCompare(b.file));
}

/**
 * Keep the newest `keep` full runs (and their reruns) in the module folder, plus the partial runs since the oldest
 * of them; move the rest to _older/. Partial runs do not use up the limit. Nothing is deleted. Returns the moved names.
 */
function pruneRuns(dir, keep) {
  const files = listRunFiles(dir);
  const parents = files.filter((f) => f.type !== 'rerun');
  const full = parents.filter((f) => f.scope !== 'partial');
  const keptFull = full.slice(-Math.max(1, keep));
  const since = keptFull.length ? keptFull[0].startedAt : '';
  const kept = new Set(
    parents.filter((f) => (f.scope === 'partial' ? f.startedAt >= since : keptFull.includes(f))).map((f) => f.runId)
  );
  const moved = [];
  for (const f of files) {
    const owner = f.type === 'rerun' ? f.parent : f.runId;
    if (kept.has(owner)) continue;
    const older = path.join(dir, '_older');
    fs.mkdirSync(older, { recursive: true });
    fs.renameSync(f.file, path.join(older, path.basename(f.file)));
    moved.push(path.basename(f.file));
  }
  return moved;
}

/**
 * Failures still open after a rerun: the earlier failures the rerun did not run, plus what failed in the rerun.
 * A rerun narrowed with --grep therefore keeps the other failures for the next --failed. `ran` lists the TCs that
 * got a result: a TC skipped in the rerun did not, so it stays open (pass `skipped` when `ran` includes them).
 */
function nextFailed(previous, ran, failed, skipped = []) {
  const skip = new Set(skipped || []);
  const ranSet = new Set((ran || []).filter((t) => !skip.has(t)));
  return [...new Set([...(previous || []).filter((t) => !ranSet.has(t)), ...(failed || [])])];
}

module.exports = {
  aiHome,
  historyFolder,
  repoRoot,
  nextFailed,
  COLUMNS,
  DEFAULT_TC_PATTERN,
  FORMAT_TAG,
  STATUSES,
  buildCsv,
  csvCell,
  didNotRunReason,
  errorOf,
  listRunFiles,
  makeRunId,
  maskError,
  moduleOf,
  testModules,
  moduleTcCount,
  moduleTcIds,
  parallelHooks,
  parseRunFile,
  pruneRuns,
  runFileInfo,
  runScope,
  slug,
  splitCsvLine,
  statusOf,
  tcIdOf,
  tcPattern
};
