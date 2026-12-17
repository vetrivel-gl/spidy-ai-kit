/**
 * Clean up leftover test data from the dashboard (Run history → Clean up): runs the repo's own sweepers through its
 * clean-up script: a dry run (preview), then for real when that preview is recent and asked the same, or for real at
 * once when the page asks for it without a preview (asked first there).
 *
 * The repo says how; the kit only fills the template. In run-history.config.json:
 *
 *   "cleanCommand": {
 *     "cmd": "node <script> --modules {modules}",                 the modules, comma-separated, as one argument
 *     "options": { "dryRun": "--dry-run", "minAge": "--min-age {value}", "account": "--account {value}" },
 *     "list": "node <script> --list",        prints { sweepers: [{ module, kinds }], accounts: [slot numbers] }
 *     "result": "<file in the repo, or {folder}/…>",   what the last clean-up found or removed (JSON, see readResult)
 *     "history": "<file in the repo, or {folder}/…>"   the removals so far: [{ at, module, removed, failed, status, account }]
 *   }
 *
 * Every command must be `node <script in the repo> …` or `node {recorder}/sweep.mjs …` (the kit's recorder; no shell);
 * the result and history files must be in the repo or in the run-history folder ({folder}/…).
 * cmd must take {modules} (so only the ticked modules are cleaned), dryRun must be a flag, minAge and account must take
 * {value}; a blank option would silently run without it, so the tab refuses such a config. Account 1 is the default
 * (no argument); with an account option, only the complete accounts the list command prints can be picked, 1 too.
 * Their content comes from the repo, so only the known fields are kept, as numbers or short text. A clean-up signs in
 * like a test run (ending that account's other sessions), so it counts as a test run: one at a time.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { configPath, recordedRuns, runHistoryFolder } from './run-history.mjs';
import { fill, nodeCommand, quote } from './run-module.mjs';

const NAME_OK = /^(?!\.+$)[\w.-]{1,120}$/;
const MODULE_OK = /^[a-z0-9][\w-]{0,60}$/i;
const ACTIONS = new Set(['would', 'done', 'failed']);
const STATUSES = new Set(['ok', 'problems', 'error']);
export const PREVIEW_FOR_MIN = 30;
const MAX_ROWS = 500;
const listCache = new Map(); // repo path -> { at, value }
const listLoading = new Map(); // repo path -> promise of the list command running now

const num = (v) => (Number.isFinite(v) && v >= 0 && v < 1e7 ? v : 0);
const str = (v, max) => String(v ?? '').slice(0, max);
const iso = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : '');
const readJson = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return fallback;
  }
};

/** A file the config names, only inside the repo or the run-history folder ({folder}/…); '' otherwise. */
function repoFile(repo, rel, env) {
  return configPath(repo.path, runHistoryFolder(repo, env), rel);
}

/** The clean-up result the repo's script wrote, with only the known fields. */
export function readResult(file) {
  const d = file ? readJson(file, null) : null;
  if (!d || typeof d !== 'object' || !d.modules || typeof d.modules !== 'object') return null;
  const modules = {};
  for (const [id, m] of Object.entries(d.modules).slice(0, 60)) {
    if (!MODULE_OK.test(id) || !m || typeof m !== 'object') continue;
    const arr = (v) => (Array.isArray(v) ? v : []);
    modules[id] = {
      status: STATUSES.has(m.status) ? m.status : 'error',
      exit: Number.isInteger(m.exit) ? m.exit : null,
      kinds: arr(m.kinds)
        .slice(0, 40)
        .map((k) => ({
          kind: str(k?.kind, 60),
          listed: num(k?.listed),
          matched: num(k?.matched),
          tooNew: num(k?.tooNew),
          touched: num(k?.touched),
          failed: num(k?.failed)
        })),
      rows: arr(m.rows)
        .filter((x) => ACTIONS.has(x?.action))
        .slice(0, MAX_ROWS)
        .map((x) => ({
          action: x.action,
          kind: str(x.kind, 60),
          id: Number.isInteger(x.id) ? x.id : 0,
          name: str(x.name, 60),
          ...(x.error ? { error: str(x.error, 160) } : {})
        })),
      rowsCut: arr(m.rows).length > MAX_ROWS,
      notRun: arr(m.notRun)
        .slice(0, 40)
        .map((x) => ({ kind: str(x?.kind, 60), error: str(x?.error, 200) }))
    };
  }
  return {
    startedAt: iso(d.startedAt),
    finishedAt: iso(d.finishedAt),
    dryRun: d.dryRun === true,
    minAgeHours: num(d.minAgeHours),
    account: Number.isInteger(d.account) ? d.account : 1,
    host: /^[\w.-]{1,120}$/.test(String(d.host || '')) ? d.host : '',
    modules
  };
}

/** The removals so far, newest first. */
export function readHistory(file) {
  const d = file ? readJson(file, []) : [];
  return (Array.isArray(d) ? d : [])
    .filter((h) => h && MODULE_OK.test(String(h.module || '')) && iso(h.at))
    .map((h) => ({
      at: h.at,
      module: h.module,
      removed: num(h.removed),
      failed: num(h.failed),
      status: STATUSES.has(h.status) ? h.status : 'error',
      account: Number.isInteger(h.account) ? h.account : 1,
      minAgeHours: num(h.minAgeHours)
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
}

/**
 * Runs a command without blocking the server: { status, stdout, stderr } like spawnSync (status null when it could not
 * start or ran past the timeout and was stopped).
 */
export function spawnText(cmd, args, { cwd, env = process.env, timeout = 30_000 } = {}) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let child;
    try {
      child = spawn(cmd, args, { cwd, env, windowsHide: true });
    } catch (e) {
      resolve({ status: null, stdout: '', stderr: e.message });
      return;
    }
    const timer = setTimeout(() => child.kill(), timeout);
    child.stdout.on('data', (b) => (stdout = (stdout + b).slice(-200_000)));
    child.stderr.on('data', (b) => (stderr = (stderr + b).slice(-200_000)));
    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ status: null, stdout, stderr: stderr || e.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ status: code, stdout, stderr });
    });
  });
}

const listCached = (repo, force) => {
  const cached = listCache.get(repo.path);
  // An answer is kept a minute; a failed one 5 s, so the route's own read does not run the command a second time.
  return !force && cached && Date.now() - cached.at < (cached.value.error ? 5_000 : 60_000) ? cached.value : null;
};

/**
 * Runs the repo's list command in the background and caches its answer, so the Clean up routes do not block the server
 * while the sweepers load (the server awaits this before cleanOptions / cleanPlan). Calls at the same time share one run.
 */
export async function loadSweepers(repo, env = process.env, { nodePath = process.execPath, force = false } = {}) {
  if (listCached(repo, force)) return;
  const cc = recordedRuns(repo, env)?.config?.cleanCommand;
  if (!cc || typeof cc !== 'object') return;
  const c = nodeCommand(repo.path, cc.list, 'cleanCommand.list');
  if (c.error) return;
  if (!listLoading.has(repo.path)) {
    const p = spawnText(nodePath, [c.full, ...c.words], { cwd: repo.path, env: { ...process.env, NO_COLOR: '1' } })
      .then((out) => {
        listCache.set(repo.path, { at: Date.now(), value: parseList(out) });
      })
      .finally(() => listLoading.delete(repo.path));
    listLoading.set(repo.path, p);
  }
  await listLoading.get(repo.path);
}

/** The repo's sweepers and complete account slots, from its list command (cached a minute; loadSweepers fills it without blocking). */
function listSweepers(repo, cc, nodePath, force) {
  const cached = listCached(repo, force);
  if (cached) return cached;
  const c = nodeCommand(repo.path, cc.list, 'cleanCommand.list');
  if (c.error) return { error: c.error };
  const value = parseList(
    spawnSync(nodePath, [c.full, ...c.words], {
      cwd: repo.path,
      encoding: 'utf8',
      timeout: 30_000,
      windowsHide: true,
      env: { ...process.env, NO_COLOR: '1' }
    })
  );
  listCache.set(repo.path, { at: Date.now(), value });
  return value;
}

/** The list command's answer: its last JSON line, only the known fields. */
function parseList(out) {
  const line = String(out.stdout || '')
    .split(/\r?\n/)
    .reverse()
    .find((l) => l.trim().startsWith('{'));
  let d = null;
  try {
    d = JSON.parse(line || '');
  } catch {
    d = null;
  }
  if (out.status !== 0 || !d) {
    return {
      error: `the list command did not answer (${
        str(
          String(out.stderr || out.stdout || '')
            .trim()
            .split(/\r?\n/)
            .pop(),
          200
        ) || `exit ${out.status}`
      })`
    };
  }
  const value = {
    sweepers: (Array.isArray(d.sweepers) ? d.sweepers : [])
      .filter((s) => MODULE_OK.test(String(s?.module || '')))
      .slice(0, 60)
      .map((s) => ({
        module: s.module,
        kinds: (Array.isArray(s.kinds) ? s.kinds : []).slice(0, 20).map((k) => str(k, 60))
      })),
    accounts: (Array.isArray(d.accounts) ? d.accounts : []).filter((n) => Number.isInteger(n) && n >= 1 && n <= 20)
  };
  return value;
}

/** What the Clean up tab shows: modules with or without a sweeper, accounts, the last clean-up and the removals. */
export function cleanOptions(repo, env = process.env, { nodePath = process.execPath, force = false } = {}) {
  const rec = recordedRuns(repo, env);
  if (!rec) return { error: 'the repo has no run history (run-history.config.json not found)' };
  const cc = rec.config.cleanCommand;
  if (!cc || typeof cc !== 'object') {
    return { error: "the repo's run-history.config.json has no cleanCommand: add one to clean up from here" };
  }
  const base = nodeCommand(repo.path, cc.cmd, 'cleanCommand.cmd');
  if (base.error) return { error: base.error };
  if (!base.words.some((w) => w.includes('{modules}'))) {
    return { error: 'cleanCommand.cmd must take {modules}: only the modules ticked here may be cleaned' };
  }
  const opt = cc.options && typeof cc.options === 'object' ? cc.options : {};
  if (typeof opt.dryRun !== 'string' || !opt.dryRun.trim()) {
    return {
      error: 'cleanCommand.options.dryRun is required (the dry-run flag): a clean-up always starts with a dry run'
    };
  }
  for (const k of ['minAge', 'account']) {
    if (opt[k] !== undefined && !(typeof opt[k] === 'string' && opt[k].includes('{value}'))) {
      return { error: `cleanCommand.options.${k} must take {value} (or leave it out)` };
    }
  }
  const list = listSweepers(repo, cc, nodePath, force);
  if (list.error) return { error: list.error };
  const history = readHistory(repoFile(repo, cc.history, env));
  const by = Object.fromEntries(list.sweepers.map((s) => [s.module, s]));
  const ids = [
    ...new Set([
      ...Object.keys(rec.config.modules || {}),
      ...rec.runs.map((r) => r.module),
      ...list.sweepers.map((s) => s.module)
    ])
  ]
    .filter((m) => MODULE_OK.test(m) && NAME_OK.test(m))
    .sort();
  return {
    error: '',
    checksHost: rec.config.rerunChecksHost === true,
    modules: ids.map((id) => ({
      id,
      title: rec.config.modules?.[id]?.title || id,
      sweeper: !!by[id],
      kinds: by[id]?.kinds || [],
      lastClean: history.find((h) => h.module === id) || null
    })),
    accounts: list.accounts,
    options: { minAge: typeof opt.minAge === 'string', account: typeof opt.account === 'string' },
    last: readResult(repoFile(repo, cc.result, env)),
    history: history.slice(0, 20),
    previewForMin: PREVIEW_FOR_MIN
  };
}

const sameSet = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();
/**
 * Records a result would remove (dry run) or removed: the sweepers' counts per kind (the name rows are cut at
 * MAX_ROWS a module), else the rows.
 */
export const touched = (result, action) =>
  Object.values(result?.modules || {}).reduce(
    (n, m) =>
      n +
      Math.max(
        m.kinds.reduce((k, x) => k + x.touched, 0),
        m.rows.filter((x) => x.action === action).length
      ),
    0
  );

/**
 * The checked command of one clean-up: { cmd, args, shown, modules, dryRun, minAge, account } or { error }. `o`:
 * { modules: [ids], dryRun, minAge, account, skipPreview }. A removal needs a preview (dry run) of the same modules, age
 * and account that ended in the last PREVIEW_FOR_MIN minutes and found something to remove, unless skipPreview (the
 * page's Remove without preview, asked first): the sweepers' own rules (runtime tag, age limit) still apply. After a
 * preview, the removal gets the preview's host (env KCT_SWEEP_EXPECT_HOST): the sweep refuses when the base URL in
 * .env now points at another host.
 */
export function cleanPlan(repo, o = {}, env = process.env, nodePath = process.execPath) {
  const opts = cleanOptions(repo, env, { nodePath });
  if (opts.error) return { error: opts.error };
  const cc = recordedRuns(repo, env).config.cleanCommand;
  const want = Array.isArray(o.modules) ? [...new Set(o.modules.map(String))] : [];
  if (!want.length) return { error: 'pick at least one module with a sweeper' };
  const ready = new Set(opts.modules.filter((m) => m.sweeper).map((m) => m.id));
  const bad = want.find((m) => !ready.has(m));
  if (bad) return { error: `no sweeper for ${bad.slice(0, 60)}` };
  const dryRun = o.dryRun !== false;
  const skipPreview = !dryRun && o.skipPreview === true;
  let minAge = o.minAge === undefined || o.minAge === null || o.minAge === '' ? null : Number(o.minAge);
  // A removal uses the preview's age limit, said out loud (not the repo's default, which can differ).
  if (!dryRun && !skipPreview && minAge === null && opts.options.minAge && opts.last?.minAgeHours) {
    minAge = opts.last.minAgeHours;
  }
  if (minAge !== null && !(Number.isInteger(minAge) && minAge >= 1 && minAge <= 720)) {
    return { error: 'only records older than: whole hours from 1 to 720' };
  }
  if (minAge !== null && !opts.options.minAge) return { error: 'the repo has no minAge option in cleanCommand' };
  const account = o.account === undefined || o.account === null || o.account === '' ? 1 : Number(o.account);
  if (!Number.isInteger(account)) return { error: 'the account is a slot number' };
  if (account !== 1 && !opts.options.account) return { error: 'the repo has no account option in cleanCommand' };
  if (opts.options.account && !opts.accounts.includes(account)) {
    return { error: `account ${account} is not one of the complete accounts in the repo's .env` };
  }
  if (!dryRun && !skipPreview) {
    const p = opts.last;
    const fresh = p?.dryRun && Date.now() - Date.parse(p.finishedAt) < PREVIEW_FOR_MIN * 60_000;
    const same =
      p &&
      sameSet(Object.keys(p.modules), want) &&
      (minAge === null || p.minAgeHours === minAge) &&
      p.account === account;
    if (!fresh || !same) {
      return {
        error: `preview first: a dry run of the same modules, age and account in the last ${PREVIEW_FOR_MIN} minutes`
      };
    }
    if (!touched(p, 'would')) return { error: 'the preview found nothing to remove' };
    if (!p.host) return { error: 'the preview did not record its host: preview again' };
  }
  const expectHost = !dryRun && !skipPreview ? opts.last.host : '';
  const base = nodeCommand(repo.path, cc.cmd, 'cleanCommand.cmd');
  const args = fill(base.words, { modules: want.join(',') });
  const add = (key, value) =>
    args.push(...fill(String(cc.options[key]).split(/\s+/).filter(Boolean), { value: String(value) }));
  if (dryRun) add('dryRun');
  if (minAge !== null) add('minAge', minAge);
  if (account !== 1) add('account', account);
  return {
    cmd: nodePath,
    args: [base.full, ...args],
    shown: ['node', base.script, ...args].map(quote).join(' '),
    modules: want,
    dryRun,
    skipPreview,
    minAge,
    account,
    env: expectHost ? { KCT_SWEEP_EXPECT_HOST: expectHost } : {},
    expectHost
  };
}

/** Forget the cached list (after a clean-up, or Check again). */
export const forgetList = (repo) => listCache.delete(repo.path);
