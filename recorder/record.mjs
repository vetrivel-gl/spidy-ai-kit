#!/usr/bin/env node
/**
 * Record a test run into the run history (see README.md). Part of the AI kit; run it from the test repo's root
 * (kc-app-testing), where `$HOME/.ai-kit/recorder` is the installed kit (or use the kit clone's recorder folder):
 *
 *   node $HOME/.ai-kit/recorder/record.mjs --setup                      once per repo: config and .env (see README)
 *   node $HOME/.ai-kit/recorder/record.mjs tests/company-tenancy [playwright args]   record a run
 *   node $HOME/.ai-kit/recorder/record.mjs tests/company-tenancy --label "after FE 14403"
 *   node $HOME/.ai-kit/recorder/record.mjs --failed [--of <run_id>] [--module <name>] re-run the failures
 *   node $HOME/.ai-kit/recorder/record.mjs --failed --module <name> --parallel        re-run them in parallel shards
 *   node $HOME/.ai-kit/recorder/record.mjs --parallel --modules company-tenancy       parallel run
 *   node $HOME/.ai-kit/recorder/record.mjs --flush                                    move pending files
 *   node $HOME/.ai-kit/recorder/record.mjs --stop                 stop the running run after its current tests
 *   node $HOME/.ai-kit/recorder/record.mjs --clear-auth           remove the saved logins (runCommand.authFiles)
 *
 * Nothing of the recorder is in the test repo. Its config, .env and run files are in the repo's run-history folder
 * (lib.historyFolder: by default <AI kit home>/run-history/repos/<repo folder name>). The test framework is not
 * changed: the reporters are attached through a temporary config (/.run-history.config.ts in the repo root, deleted
 * after the run and listed in the repo's local .git/info/exclude), or through merge-reports for parallel runs, whose
 * shards get the stop and live-count reporters from KCT_EXTRA_REPORTERS (read by the repo's scripts/run-parallel.mts).
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { looksLikeProd } from '../scripts/run-cd-tests.mjs';

const require = createRequire(import.meta.url);
const lib = require('./lib.cjs');

const HERE = path.dirname(fileURLToPath(import.meta.url));
// The test repo: the folder this is run from or the nearest one above with a package.json (the dashboard runs it in
// the repo), or KCT_REPO_ROOT.
const ROOT = lib.repoRoot();
// The repo's run-history folder: config, .env and .local/ (see lib.historyFolder).
const FOLDER = lib.historyFolder(ROOT);
const CONFIG = path.join(FOLDER, 'run-history.config.json');
const LOCAL = path.join(FOLDER, '.local');
const STATE = path.join(LOCAL, 'state.json');
const RESULT = path.join(LOCAL, 'last-result.json');
const TEMP_CONFIG = path.join(ROOT, '.run-history.config.ts');
const PW_CLI = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
const TSX_CLI = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const BLOBS = path.join(ROOT, '.parallel-run', 'all-blobs');
const LOCK = path.join(LOCAL, 'run.lock');
// "Stop after current tests": written by --stop or the AI kit dashboard, read by stop-watcher.cjs and run-parallel.
const STOP = path.join(LOCAL, 'stop');
// Live TC counts (progress.cjs, run-parallel's plan.json), read by the AI kit dashboard while the run is going.
const PROGRESS = path.join(LOCAL, 'progress');
// run-parallel leaves this when a stop kept a phase from starting (the merged results alone look complete then).
const STOPPED_MARK = path.join(ROOT, '.parallel-run', 'stopped');

const say = (s) => console.log(`Run history: ${s}`);

export function parseArgs(argv) {
  const o = {
    failed: false,
    of: '',
    only: '',
    exact: false,
    module: '',
    label: '',
    parallel: false,
    flush: false,
    stop: false,
    clearAuth: false,
    setup: false,
    config: '',
    from: '',
    help: false,
    rest: []
  };
  // --module belongs to --failed; with --parallel, run-parallel's own --module(s) pass through.
  const rerun = argv.includes('--failed');
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--failed') o.failed = true;
    else if (a === '--of') o.of = argv[++i] || '';
    else if (a === '--only' && rerun) o.only = argv[++i] || '';
    else if (a === '--exact' && rerun) o.exact = true;
    else if (a === '--module' && rerun) o.module = argv[++i] || '';
    else if (a === '--label') o.label = String(argv[++i] || '').slice(0, 120);
    else if (a === '--parallel') o.parallel = true;
    else if (a === '--flush') o.flush = true;
    else if (a === '--stop') o.stop = true;
    else if (a === '--clear-auth') o.clearAuth = true;
    else if (a === '--setup') o.setup = true;
    else if (a === '--config' && argv.includes('--setup')) o.config = argv[++i] || '';
    else if (a === '--from' && argv.includes('--setup')) o.from = argv[++i] || '';
    else if (a === '--help' || a === '-h') o.help = true;
    else o.rest.push(a);
  }
  return o;
}

// Playwright options that take their value as the next word (so that word is not read as a file filter).
const VALUE_FLAGS = new Set([
  '-c',
  '--config',
  '-g',
  '--grep',
  '--grep-invert',
  '-j',
  '--workers',
  '--project',
  '--reporter',
  '--retries',
  '--timeout',
  '--global-timeout',
  '--max-failures',
  '--output',
  '--repeat-each',
  '--shard',
  '--trace',
  '--tsconfig',
  '--browser',
  '--modules',
  '--module',
  '--accounts'
]);
const SNAPSHOT_MODES = new Set(['all', 'changed', 'missing', 'none']);
// Options that make a run cover less than its modules (the config shows grep and shard itself). --project is
// checked on its own: it narrows only a module that also has tests in another project.
const NARROWING = [
  '-g',
  '--grep',
  '--grep-invert',
  '--last-failed',
  '--only-changed',
  '-x',
  '--max-failures',
  '--shard'
];

/**
 * Why a run (not a rerun) covers less than its modules, or '' when it covers them in full: a narrowing option, or a
 * file argument other than a whole tests/<module> folder (a spec file, file:line, or a name filter). `--project`
 * counts when `projectLeavesOut()` says it leaves out tests of a recorded module (asked last, as it lists the tests).
 */
export function narrowedBy(args, projectLeavesOut = () => true) {
  const list = Array.isArray(args) ? args : [];
  let project = false;
  for (let i = 0; i < list.length; i++) {
    const a = String(list[i]);
    const flag = a.split('=')[0];
    if (flag === '--project') {
      project = true;
      if (a === flag) i++;
      continue;
    }
    if (NARROWING.includes(flag)) return flag;
    if (a.startsWith('-')) {
      if (VALUE_FLAGS.has(a)) i++;
      else if (a === '--update-snapshots' || a === '-u') {
        if (SNAPSHOT_MODES.has(String(list[i + 1]))) i++;
      }
      continue;
    }
    if (!/^(\.[\\/])?tests([\\/][^\\/:]+)?[\\/]?$/.test(a)) return a;
  }
  return project && projectLeavesOut() ? '--project' : '';
}

/**
 * Module and project of each test in some test folders, from `playwright test --list` (no browser, nothing runs),
 * or null when the list cannot be read.
 */
function listedProjects(folders) {
  const r = spawnSync(process.execPath, [PW_CLI, 'test', '--list', '--reporter=json', ...folders], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, DOTENV_CONFIG_QUIET: 'true' }
  });
  const out = String(r.stdout || '');
  const at = out.search(/^\{\s*$/m);
  if (r.status !== 0 || at < 0) return null;
  try {
    const found = [];
    const walk = (s) => {
      for (const spec of s.specs || []) {
        for (const t of spec.tests || []) {
          found.push({ module: String(spec.file || '').split(/[\\/]/)[0], project: t.projectName });
        }
      }
      for (const c of s.suites || []) walk(c);
    };
    for (const s of JSON.parse(out.slice(at)).suites || []) walk(s);
    return found;
  } catch {
    return null;
  }
}

/**
 * Whether --project leaves out tests of a recorded module: a module with tests in a project that was not chosen.
 * A module whose tests are all in the chosen project(s) (company-tenancy, settings: chromium-admin only) still runs in
 * full. Names match like Playwright's: any case, `*` as a wildcard. True when the tests cannot be listed.
 */
export function projectLeavesOut(args, modules, list = listedProjects) {
  const chosen = [];
  const folders = [];
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (a === '--project') chosen.push(String(args[++i] || ''));
    else if (a.startsWith('--project=')) chosen.push(a.slice('--project='.length));
    else if (a.startsWith('-')) {
      if (VALUE_FLAGS.has(a)) i++;
    } else {
      const mod = a
        .replace(/^\.[\\/]/, '')
        .split(/[\\/]/)
        .filter(Boolean)[1];
      if (mod && modules.includes(mod)) folders.push(mod);
    }
  }
  const scope = folders.length ? folders : modules;
  const names = chosen
    .flatMap((c) => c.split(','))
    .map((c) => c.trim())
    .filter(Boolean)
    .map((c) => new RegExp(`^${c.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i'));
  const found = list(scope.map((m) => `tests/${m}`));
  if (!found) return true;
  return found.some((t) => scope.includes(t.module) && !names.some((n) => n.test(t.project)));
}

/**
 * Suite filter a parallel run's shards get from the environment: PW_GREP or PW_GREP_INVERT, from the shell or the
 * repo's .env (read through utils/env.ts like the tests do; only the name is printed). The merged results do not
 * show it. run-parallel clears STLC_ONE_CASE / STLC_CASE_GREP for its shards, so those do not narrow it.
 */
export function parallelEnvFilter() {
  const code =
    "import './utils/env'; console.log('RH_FILTER=' + ['PW_GREP', 'PW_GREP_INVERT'].filter((k) => String(process.env[k] || '').trim()).join(','));";
  const r = spawnSync(process.execPath, [TSX_CLI, '--eval', code], { cwd: ROOT, encoding: 'utf8' });
  const m = String(r.stdout || '').match(/^RH_FILTER=([A-Z_,]*)\s*$/m);
  return r.status === 0 && m && m[1] ? m[1].split(',')[0] : '';
}

/** KEY=value lines of the run-history folder's .env; values already in the environment win. */
function loadOwnEnv() {
  const file = path.join(FOLDER, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || m[1] in process.env) continue;
    process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

const readJson = (f, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return fallback;
  }
};
const writeJson = (f, v) => {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`);
};

function git(args) {
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

/**
 * KCT_HISTORY_MODULES: comma-separated tests/<folder> names, or `all` = every module in run-history.config.json and
 * every tests/<folder> with a test whose title starts with a TC ID (so a new module folder needs no setting). Unset = company-tenancy. A run
 * started from the dashboard sets it to the module it runs.
 */
export function modulesSetting(value, configFile = CONFIG, root = ROOT) {
  const list = String(value || 'company-tenancy')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length === 1 && list[0].toLowerCase() === 'all') {
    return [
      ...new Set([
        ...Object.keys(readJson(configFile, {}).modules || {}),
        ...lib.testModules(root, lib.tcPattern(configFile))
      ])
    ].sort();
  }
  return list;
}

function settings() {
  const e = process.env;
  const runner = e.KCT_RUNNER_NAME || git(['config', 'user.name']) || os.userInfo().username;
  // One setting for both sides: runsDir in run-history.config.json, which the dashboard reads too.
  const configDir = path.resolve(FOLDER, readJson(CONFIG, {}).runsDir || '.local/runs');
  const outDir = e.KCT_HISTORY_DIR ? path.resolve(ROOT, e.KCT_HISTORY_DIR) : configDir;
  return {
    outDirNote:
      outDir === configDir
        ? ''
        : `KCT_HISTORY_DIR (${outDir}) differs from runsDir in run-history.config.json (${configDir}): the dashboard reads runsDir, so set the same folder there to see these runs`,
    enabled: /^(1|true|yes|on)$/i.test(String(e.KCT_HISTORY_ENABLED || '')),
    team: String(e.KCT_HISTORY_TEAM || 'GL').toUpperCase(),
    runner,
    modules: modulesSetting(e.KCT_HISTORY_MODULES),
    retries: /^\d+$/.test(String(e.KCT_HISTORY_RETRIES || '')) ? Number(e.KCT_HISTORY_RETRIES) : 1,
    keep: /^\d+$/.test(String(e.KCT_HISTORY_KEEP || '')) ? Math.max(1, Number(e.KCT_HISTORY_KEEP)) : 50,
    outDir
  };
}

// The recorder's reporters, by full path (they live in the kit, not in the repo).
const REPORTER = path.join(HERE, 'reporter.cjs');
const STOP_WATCHER = path.join(HERE, 'stop-watcher.cjs');
const PROGRESS_REPORTER = path.join(HERE, 'progress.cjs');
const asTs = (p) => JSON.stringify(p.split(path.sep).join('/'));

export const TEMP_CONFIG_TEXT = `// Generated by the AI kit's recorder (recorder/record.mjs) for one recorded run - safe to delete.
import type { PlaywrightTestConfig, ReporterDescription } from '@playwright/test';
import base from './playwright.config';

// The repo's own reporters: a list, or one name (reporter: 'html').
const own: ReporterDescription[] =
  typeof base.reporter === 'string' ? [[base.reporter] as ReporterDescription] : Array.isArray(base.reporter) ? base.reporter : [];
const config: PlaywrightTestConfig = {
  ...base,
  reporter: [
    ...own,
    [${asTs(REPORTER)}],
    [${asTs(STOP_WATCHER)}],
    [${asTs(PROGRESS_REPORTER)}],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
};
export default config;
`;

/**
 * Keeps the temporary config out of git without changing the repo's .gitignore: one line in the repo's own
 * .git/info/exclude (local to this clone, never committed). Nothing happens when it is there already or git is missing.
 */
export function excludeTempConfig(root = ROOT, run = git) {
  const file = run(['rev-parse', '--git-path', 'info/exclude']);
  if (!file) return false;
  const full = path.resolve(root, file);
  const line = '/.run-history.config.ts';
  let text = '';
  try {
    text = fs.readFileSync(full, 'utf8');
  } catch {
    /* no exclude file yet */
  }
  if (text.split(/\r?\n/).some((l) => l.trim() === line)) return false;
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const sep = text && !text.endsWith('\n') ? '\n' : '';
  fs.appendFileSync(full, `${sep}# AI kit run history: temporary config, exists only during a recorded run\n${line}\n`);
  return true;
}

function node(args, env) {
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: 'inherit' });
  return r.status === null ? 1 : r.status;
}

/** Newest modification time (ms) of the files in a folder, 0 when it is missing or empty. */
function newestMtime(dir) {
  let newest = 0;
  try {
    for (const n of fs.readdirSync(dir)) newest = Math.max(newest, fs.statSync(path.join(dir, n)).mtimeMs);
  } catch {
    return 0;
  }
  return newest;
}

/**
 * Host name of the suite's base URL, for the env column of parallel runs (merged results do not
 * carry it). Read through utils/env.ts like the tests do; only the host name is kept.
 */
export function baseUrlHost() {
  // dotenv may log to stdout too: the host goes on its own marked line.
  const code =
    "import { env } from './utils/env'; try { console.log('RH_HOST=' + new URL(env.baseUrl).hostname); } catch {}";
  const r = spawnSync(process.execPath, [TSX_CLI, '--eval', code], { cwd: ROOT, encoding: 'utf8' });
  const m = String(r.stdout || '').match(/^RH_HOST=([\w.-]{1,120})\s*$/m);
  return r.status === 0 && m ? m[1] : '';
}

/** Move files from .local/pending/<module>/ to the run folder. */
function flush(s) {
  const pending = path.join(LOCAL, 'pending');
  let moved = 0;
  for (const mod of fs.existsSync(pending) ? fs.readdirSync(pending) : []) {
    for (const name of fs.readdirSync(path.join(pending, mod))) {
      const dest = path.join(s.outDir, mod, name);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(path.join(pending, mod, name), dest);
      fs.unlinkSync(path.join(pending, mod, name));
      moved++;
    }
  }
  say(moved ? `moved ${moved} pending file(s) to ${s.outDir}` : 'no pending files');
  return 0;
}

/** Which TCs to re-run, and the run they belong to. */
export function rerunPlan(o, s) {
  const mod = o.module || (s.modules.length === 1 ? s.modules[0] : '');
  if (!mod) {
    return {
      error: `more than one module is recorded (${s.modules.join(', ')}): add --module <name>`
    };
  }
  const dir = path.join(s.outDir, mod);
  let failed;
  let parent;
  let exactFrom = null;
  if (o.of) {
    const files = [...lib.listRunFiles(dir), ...lib.listRunFiles(path.join(dir, '_older'))];
    const f = files.find((x) => x.runId === o.of);
    if (!f) return { error: `run ${o.of} not found in ${dir}` };
    parent = f.parent || f.runId;
    // Failures still open: the original run's failures, updated by each of its reruns in order.
    const fails = (x) => [...new Set(x.rows.filter((r) => r.status === 'Fail').map((r) => r.tc_id))];
    const original = files.find((x) => x.runId === parent);
    failed = original ? fails(original) : fails(f);
    const family = files.filter((x) => x.type === 'rerun' && x.parent === parent);
    const everFailed = [...new Set([...failed, ...family.flatMap(fails)])];
    for (const rr of family) {
      failed = lib.nextFailed(
        failed,
        rr.rows.map((r) => r.tc_id),
        fails(rr),
        rr.rows.filter((r) => r.status === 'Skipped').map((r) => r.tc_id)
      );
    }
    if (o.exact) {
      // --exact: the TCs named in --only, from everything that failed in this run or its reruns. The dashboard
      // sends its own list (its Include choices may leave a rerun out), so a TC it shows as open always runs.
      if (!o.only) return { error: '--exact needs --only with the TCs to re-run' };
      exactFrom = everFailed;
    }
  } else {
    if (o.exact) return { error: '--exact needs --of <run>' };
    const st = readJson(STATE, {}).modules?.[mod];
    if (!st) return { error: `no recorded run of ${mod} yet` };
    failed = st.failed || [];
    ({ parent } = st);
  }
  const open = failed;
  // --only narrows the failures to re-run (Playwright's own --grep would replace the failure filter).
  if (o.only) {
    let re;
    try {
      re = new RegExp(o.only, 'i');
    } catch {
      return { error: `--only: not a valid pattern (${o.only})` };
    }
    failed = (exactFrom || failed).filter((t) => re.test(t));
  }
  const reruns = [...lib.listRunFiles(dir), ...lib.listRunFiles(path.join(dir, '_older'))].filter(
    (x) => x.type === 'rerun' && x.parent === parent
  ).length;
  return { mod, failed, open, parent, rerunNo: reruns + 1 };
}

/** The test filter of a rerun: its failed TC IDs as whole words (case-sensitive, like the TC IDs). */
export function rerunGrep(failed) {
  return `\\b(${failed.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`;
}

/**
 * Arguments of a rerun: one Playwright process on the module folder, or with --parallel run-parallel.mts on the
 * module with the same filter (its shards use their own accounts; the merged results are recorded as the rerun).
 */
export function rerunArgs(plan, rest, parallel) {
  return parallel ? ['--modules', plan.mod, '--grep', rerunGrep(plan.failed), ...rest] : [`tests/${plan.mod}`, ...rest];
}

/**
 * Remember the run for --failed, then keep the newest runs per module. A rerun of an older run
 * (--of) leaves the saved failures of the latest run alone.
 */
function afterRun(s, runType, plan) {
  const res = readJson(RESULT, null);
  if (!res) return;
  const state = readJson(STATE, { modules: {} });
  state.modules ||= {};
  for (const [mod, m] of Object.entries(res.modules || {})) {
    const before = state.modules[mod];
    const failed = [...new Set(m.failed)];
    if (runType !== 'rerun' && res.runScope === 'partial' && before) {
      // A partial run (a few TCs, a stopped run): its results update the saved failures of the full run; it does
      // not replace them, so the next --failed still covers the rest.
      state.modules[mod] = {
        ...before,
        lastRun: res.runId,
        failed: lib.nextFailed(before.failed || [], m.ran, failed),
        at: new Date().toISOString()
      };
      say(`partial run: the saved failures of ${before.parent} were updated, not replaced`);
    } else if (runType !== 'rerun') {
      state.modules[mod] = {
        parent: res.runId,
        lastRun: res.runId,
        failed,
        at: new Date().toISOString()
      };
    } else if (!before || before.parent === plan.parent) {
      state.modules[mod] = {
        parent: plan.parent,
        lastRun: res.runId,
        failed: lib.nextFailed(plan.open, m.ran, failed),
        at: new Date().toISOString()
      };
    } else {
      say(`rerun of an older run: the saved failures of ${before.parent} are unchanged`);
    }
    const moved = lib.pruneRuns(path.dirname(m.file), s.keep);
    if (moved.length) say(`kept the newest ${s.keep} runs; moved ${moved.length} older file(s) to _older/`);
  }
  writeJson(STATE, state);
}

/**
 * Same rule as the AI kit's /qa rerun and the dashboard (scripts/run-cd-tests.mjs, installed next to this folder): a
 * host that does not say it is a test environment (whole labels such as stage, qa1, uat) counts as production.
 */
export { looksLikeProd };

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e && e.code === 'EPERM';
  }
};

/**
 * One recorded run at a time in this repo (a second login ends the first run's sessions, and both would share the
 * temporary config and result file). The lock holds the pid; a lock whose process is gone is stale and replaced.
 * The AI kit dashboard reads the same file before it starts a rerun. Returns a release function, or { busy }.
 */
export function takeLock(info, file = LOCK) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString(), ...info }, null, 2)}\n`;
  const release = () => {
    if (readJson(file, null)?.pid === process.pid) fs.rmSync(file, { force: true });
  };
  const justNow = { pid: '?', startedAt: 'just now' };
  const age = (f) => Date.now() - (fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs ?? 0);
  // 'mine', what holds the lock ({ busy }), or null when it is missing or stale (its process is gone).
  const holder = () => {
    const held = readJson(file, null);
    if (held && Number(held.pid) === process.pid) return 'mine';
    if (held && Number(held.pid) > 0 && alive(Number(held.pid))) return { busy: held };
    // Unreadable: another run may be writing it this moment, unless it is old.
    if (!held && fs.existsSync(file) && age(file) < 10_000) return { busy: justNow };
    return null;
  };
  // A stale lock is replaced only by the start that holds this takeover file, after it checks again. Without it, two
  // starts that both saw the stale lock would each remove it, and the later one could remove the other's fresh lock.
  const guard = `${file}.takeover`;
  // Created only when missing ('wx'), so two runs started together cannot both take it.
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      fs.writeFileSync(file, body, { flag: 'wx' });
      return release;
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
    }
    const seen = holder();
    if (seen === 'mine') return release;
    if (seen) return seen;
    try {
      fs.writeFileSync(guard, `${process.pid}\n`, { flag: 'wx' });
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e;
      if (age(guard) < 10_000) return { busy: justNow }; // another start is replacing it this moment
      fs.rmSync(guard, { force: true }); // left by a start that ended while replacing it
      continue;
    }
    try {
      const now = holder();
      if (now === 'mine') return release;
      if (now) return now;
      fs.rmSync(file, { force: true });
      fs.writeFileSync(file, body, { flag: 'wx' });
      return release;
    } catch (e) {
      if (e?.code !== 'EEXIST') throw e; // a run took it after the removal: the next attempt reports it
    } finally {
      fs.rmSync(guard, { force: true });
    }
  }
  return { busy: readJson(file, null) || justNow };
}

// A saved-login pattern: a folder in the repo, then a file name where * stands for any characters (auth/*.json).
const AUTH_PATTERN = /^(?:[\w-][\w.-]*\/)+[\w.*-]+$/;

/**
 * The saved-login files to remove before a fresh login: files in the repo that match one of the patterns
 * (runCommand.authFiles, e.g. "auth/*.json": a folder, then a file name with *) and that git ignores, so a tracked or
 * new file is never removed. No pattern reaches outside the repo or into node_modules or .git. Returns
 * { files: [repo-relative paths], skipped: [bad patterns] }.
 */
export function authFilesToClear(root, patterns, ignored = gitIgnored) {
  const files = [];
  const skipped = [];
  for (const p of Array.isArray(patterns) ? patterns.map(String) : []) {
    const parts = p.split('/');
    if (!AUTH_PATTERN.test(p) || parts.some((x) => x === '.' || x === '..' || x === '.git' || x === 'node_modules')) {
      skipped.push(p);
      continue;
    }
    const name = parts.pop();
    const dir = path.join(root, ...parts);
    const re = new RegExp(`^${name.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    let names = [];
    try {
      names = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of names) if (d.isFile() && re.test(d.name)) files.push([...parts, d.name].join('/'));
  }
  const keep = new Set(ignored(root, [...new Set(files)]));
  return { files: [...new Set(files)].filter((f) => keep.has(f)).sort(), skipped };
}

/** The ones of `files` (repo-relative) that git ignores; tracked files are never listed. None without git. */
function gitIgnored(root, files) {
  if (!files.length) return [];
  const r = spawnSync('git', ['check-ignore', '--stdin'], { cwd: root, input: files.join('\n'), encoding: 'utf8' });
  // 0: some are ignored, 1: none; anything else (no git, not a repo) removes nothing.
  return r.status === 0
    ? r.stdout
        .split(/\r?\n/)
        .map((l) => l.trim().replace(/\\/g, '/'))
        .filter(Boolean)
    : [];
}

/**
 * --clear-auth: removes the saved logins so the next run logs in again. Not while a recorded run is going (it is
 * using them): the lock is taken for the time it takes.
 */
function clearAuth() {
  const patterns = readJson(CONFIG, {}).runCommand?.authFiles;
  if (!Array.isArray(patterns) || !patterns.length) {
    say('this repo has no saved-login files set (runCommand.authFiles in run-history.config.json); nothing removed');
    return 1;
  }
  const release = takeLock({ args: '--clear-auth' });
  if (release.busy) {
    say(
      `a recorded run is running in this repo (pid ${release.busy.pid}, started ${release.busy.startedAt}) and uses the saved logins: nothing removed`
    );
    return 1;
  }
  try {
    const r = authFilesToClear(ROOT, patterns);
    for (const p of r.skipped) {
      say(`skipped the pattern ${p}: a folder in the repo, then a file name with * (e.g. auth/*.json)`);
    }
    let removed = 0;
    for (const f of r.files) {
      try {
        fs.rmSync(path.join(ROOT, f));
        removed++;
      } catch (e) {
        say(`could not remove ${f}: ${e.code || e.message}`);
        return 1;
      }
    }
    say(
      removed
        ? `removed ${removed} saved login file(s), the run logs in again: ${r.files.join(', ')}`
        : `no saved login files to remove (${patterns.join(', ')}, git-ignored only)`
    );
    return 0;
  } finally {
    release();
  }
}

/**
 * Can a parallel run of this repo stop after its current tests? Only when its scripts/run-parallel.mts reads the stop
 * file (KCT_STOP_FILE) and so adds the stop watcher to each shard; without that hook it goes on to the end.
 */
export function parallelCanStop(root = ROOT) {
  return lib.parallelHooks(root).stop;
}

/**
 * Asks the running recorded run to stop after its current tests: writes the stop file that stop-watcher.cjs and
 * run-parallel read. Nothing happens when no recorded run holds the lock.
 */
export function requestStop(lockFile = LOCK, stopFile = STOP) {
  const held = readJson(lockFile, null);
  if (!held || !(Number(held.pid) > 0) || !alive(Number(held.pid))) return { running: false };
  fs.mkdirSync(path.dirname(stopFile), { recursive: true });
  fs.writeFileSync(stopFile, `${JSON.stringify({ askedAt: new Date().toISOString(), run: held.args || '' })}\n`);
  return { running: true, held };
}

/** Config templates shipped with the kit (recorder/configs/<name>.json), by name. */
export function configTemplates(dir = path.join(HERE, 'configs')) {
  try {
    return fs
      .readdirSync(dir)
      .filter((n) => n.endsWith('.json'))
      .map((n) => n.slice(0, -5))
      .sort();
  } catch {
    return [];
  }
}

/**
 * Sets up (or refreshes) a repo's run-history folder: run-history.config.json from the kit's template (`--config
 * <name>`, else the one named like the repo's package.json name), .env from .env.example when there is none, and the
 * temporary config's line in .git/info/exclude. `--from <old folder>` also copies an earlier folder's .env and run
 * data (.local/runs, state.json, sweep), never over files that are there already. Nothing in the repo is changed.
 */
export function setupFolder({
  root = ROOT,
  folder = FOLDER,
  config = '',
  from = '',
  templates = path.join(HERE, 'configs'),
  exclude = excludeTempConfig
} = {}) {
  const src = from ? path.resolve(root, from) : '';
  if (src && !fs.existsSync(src)) return { error: `--from: ${src} not found` };
  const names = configTemplates(templates);
  const pkgName = String(readJson(path.join(root, 'package.json'), {}).name || '');
  const name = config || (names.includes(pkgName) ? pkgName : '');
  if (!name) {
    return {
      error: `no config template for this repo${pkgName ? ` (package ${pkgName})` : ''}: add --config <name> (one of: ${names.join(', ') || 'none'}), or write ${path.join(folder, 'run-history.config.json')} yourself`
    };
  }
  if (!names.includes(name)) {
    return { error: `no config template named ${name} (there are: ${names.join(', ') || 'none'})` };
  }
  const done = [];
  fs.mkdirSync(folder, { recursive: true });
  const target = path.join(folder, 'run-history.config.json');
  const text = fs.readFileSync(path.join(templates, `${name}.json`), 'utf8');
  const before = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
  if (before === text) done.push(`config is the kit's ${name} template already`);
  else {
    if (before !== null) fs.copyFileSync(target, `${target}.bak`);
    fs.writeFileSync(target, text);
    done.push(
      before === null
        ? `config written from the kit's ${name} template`
        : `config refreshed from the kit's ${name} template (the old one is run-history.config.json.bak)`
    );
  }
  const envFile = path.join(folder, '.env');
  if (fs.existsSync(envFile)) done.push('.env kept');
  else if (src && fs.existsSync(path.join(src, '.env'))) {
    fs.copyFileSync(path.join(src, '.env'), envFile);
    done.push(`.env copied from ${src}`);
  } else {
    fs.copyFileSync(path.join(HERE, '.env.example'), envFile);
    done.push('.env written from .env.example (KCT_HISTORY_ENABLED=true): check it');
  }
  if (src) {
    let copied = 0;
    const copy = (from, to) => {
      if (!fs.existsSync(from)) return;
      if (fs.statSync(from).isDirectory()) {
        fs.mkdirSync(to, { recursive: true });
        for (const n of fs.readdirSync(from)) copy(path.join(from, n), path.join(to, n));
      } else if (!fs.existsSync(to)) {
        fs.copyFileSync(from, to);
        copied++;
      }
    };
    for (const part of ['runs', 'state.json', 'sweep']) {
      copy(path.join(src, '.local', part), path.join(folder, '.local', part));
    }
    done.push(
      `${copied} run data file(s) copied from ${path.join(src, '.local')} (files already here kept; the old folder is not changed)`
    );
  }
  if (exclude(root)) done.push('/.run-history.config.ts added to .git/info/exclude (local to this clone)');
  return { folder, done };
}

/**
 * A note when the folder's config differs from the kit's template for this repo (a kit update changed it, or it was
 * edited here): `--setup` refreshes it. '' when they are the same or there is no template.
 */
export function templateNote(root = ROOT, config = CONFIG, templates = path.join(HERE, 'configs')) {
  const name = String(readJson(path.join(root, 'package.json'), {}).name || '');
  if (!configTemplates(templates).includes(name)) return '';
  let a = '';
  let b = '';
  try {
    a = fs.readFileSync(path.join(templates, `${name}.json`), 'utf8');
    b = fs.readFileSync(config, 'utf8');
  } catch {
    return '';
  }
  return a === b
    ? ''
    : `note: ${config} differs from the kit's ${name} template (a kit update, or an edit here). To take the template: node ${path.join(HERE, 'record.mjs')} --setup (the current one is kept as run-history.config.json.bak)`;
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
    return 0;
  }
  if (o.setup) {
    const r = setupFolder({ config: o.config, from: o.from });
    if (r.error) {
      say(r.error);
      return 1;
    }
    say(`run-history folder for ${path.basename(ROOT)}: ${r.folder}`);
    for (const d of r.done) say(`  ${d}`);
    return 0;
  }
  if (!fs.existsSync(CONFIG)) {
    say(
      `no run-history.config.json in ${FOLDER}. Set up this repo once, from its root: node ${path.join(HERE, 'record.mjs')} --setup`
    );
    return 1;
  }
  loadOwnEnv();
  if (!o.stop && !o.flush) {
    const note = templateNote();
    if (note) say(note);
  }
  const s = settings();
  if (o.flush) return flush(s);
  if (o.stop) {
    const r = requestStop();
    const parallel = r.running && /(?:^|\s)--parallel(?:\s|$)/.test(String(r.held.args || ''));
    say(
      !r.running
        ? 'no recorded run is going on in this repo; nothing to stop'
        : parallel && !parallelCanStop()
          ? `stop asked for the parallel run started ${r.held.startedAt || 'earlier'} (process ${r.held.pid}), but this repo's scripts/run-parallel.mts has no stop hook (KCT_STOP_FILE): the run goes on to the end and is recorded in full (on the dashboard, only the steps after it are cancelled)`
          : `stop asked for the run started ${r.held.startedAt || 'earlier'} (process ${r.held.pid}): the TCs running now finish, a TC that starts meanwhile is interrupted (its clean-up runs), and the results so far are recorded as a partial run`
    );
    return r.running ? 0 : 1;
  }
  if (o.clearAuth) return clearAuth();
  if (!fs.existsSync(PW_CLI)) {
    console.error('Run history: @playwright/test is not installed here (run npm ci first).');
    return 1;
  }
  const release = takeLock({ args: process.argv.slice(2).join(' ').slice(0, 300) });
  if (release.busy) {
    say(
      `another recorded run is still running in this repo (pid ${release.busy.pid}, started ${release.busy.startedAt}): test runs go one at a time. If it is not running, delete ${LOCK}`
    );
    return 1;
  }
  try {
    return recordRun(o, s);
  } finally {
    release();
  }
}

function recordRun(o, s) {
  if (s.outDirNote) say(s.outDirNote);

  // Started from the AI kit dashboard (a run or a rerun): the tests go to the base URL the repo holds now, or the one
  // the dashboard set for this run, so check that host first. Same rule as /qa rerun; a terminal run is the person's
  // own call. The dashboard only starts recorded runs.
  if (process.env.AI_KIT_DASHBOARD === '1') {
    if (!s.enabled) {
      say(
        `not running from the dashboard: recording is off (KCT_HISTORY_ENABLED is not true in ${path.join(FOLDER, '.env')})`
      );
      return 1;
    }
    const host = baseUrlHost();
    if (!host || looksLikeProd(host)) {
      say(
        `not running from the dashboard: the base URL host (${host || 'unknown'}) does not look like a test environment. Run from a terminal if that is intended`
      );
      return 1;
    }
  }

  if (!s.enabled) {
    if (o.failed) {
      say(`disabled (KCT_HISTORY_ENABLED is not true in ${path.join(FOLDER, '.env')}); nothing to re-run from`);
      return 1;
    }
    say('disabled (KCT_HISTORY_ENABLED is not true); running the tests without recording');
    if (o.parallel) return node([TSX_CLI, 'scripts/run-parallel.mts', ...o.rest], process.env);
    return node([PW_CLI, 'test', ...o.rest], process.env);
  }

  const started = new Date();
  const runId = lib.makeRunId(started, s.team, s.runner, crypto.randomBytes(2).toString('hex'));
  const env = {
    ...process.env,
    KCT_PUBLISH: '1',
    KCT_HISTORY_RUN_ID: runId,
    KCT_HISTORY_RUN_TYPE: 'automation',
    KCT_HISTORY_STARTED_AT: started.toISOString(),
    KCT_HISTORY_LABEL: o.label,
    KCT_HISTORY_TEAM: s.team,
    KCT_RUNNER_NAME: s.runner,
    KCT_HISTORY_MODULES: s.modules.join(','),
    KCT_HISTORY_OUT: s.outDir,
    KCT_HISTORY_RESULT: RESULT,
    KCT_HISTORY_BRANCH: git(['rev-parse', '--abbrev-ref', 'HEAD']),
    KCT_HISTORY_COMMIT: git(['rev-parse', '--short', 'HEAD']),
    // Stop after current tests (stop-watcher.cjs, run-parallel): only a stop file written during this run counts.
    KCT_STOP_FILE: STOP,
    KCT_STOP_SINCE: String(started.getTime()),
    KCT_PROGRESS_DIR: PROGRESS,
    // Where the reporter finds the config (TC ID pattern) and keeps files it cannot write to the runs folder.
    KCT_HISTORY_CONFIG: CONFIG,
    KCT_HISTORY_LOCAL: LOCAL,
    // A run of a few TCs or files is partial: it does not replace the saved failures or become the latest run.
    KCT_HISTORY_NARROWED_BY: o.failed
      ? ''
      : narrowedBy(o.rest, () => projectLeavesOut(o.rest, s.modules)) || (o.parallel ? parallelEnvFilter() : '')
  };
  let args = o.rest;
  let plan = null;
  if (o.failed) {
    plan = rerunPlan(o, s);
    if (plan.error) {
      say(plan.error);
      return 1;
    }
    if (!plan.failed.length) {
      say(
        plan.open.length
          ? `nothing to re-run: none of the ${plan.open.length} open failure(s) of ${plan.parent} matches --only`
          : `nothing to re-run: no failed TC in the last ${plan.mod} run`
      );
      return 0;
    }
    Object.assign(env, {
      KCT_HISTORY_RUN_TYPE: 'rerun',
      KCT_HISTORY_PARENT: plan.parent,
      KCT_HISTORY_RERUN_NO: String(plan.rerunNo),
      KCT_HISTORY_MODULES: plan.mod,
      PW_GREP: rerunGrep(plan.failed),
      STLC_ONE_CASE: '',
      STLC_CASE_GREP: ''
    });
    args = rerunArgs(plan, o.rest, o.parallel);
    say(
      `re-running ${plan.failed.length} failed TC(s) of ${plan.parent} (rerun ${plan.rerunNo})${o.parallel ? ' in parallel' : ''}`
    );
  }
  fs.rmSync(RESULT, { force: true });
  fs.rmSync(STOP, { force: true });
  fs.rmSync(PROGRESS, { recursive: true, force: true });

  let code;
  if (o.parallel) {
    // run-parallel.mts makes its own config per shard; record from its merged blobs afterwards.
    // KCT_EXTRA_REPORTERS: the repo's run-parallel adds these to every shard (stop after current tests, live counts).
    const hooks = lib.parallelHooks(ROOT);
    if (!hooks.stop || !hooks.progress) {
      say(
        `this branch's scripts/run-parallel.mts has no ${[!hooks.progress && 'KCT_EXTRA_REPORTERS (live counts)', !hooks.stop && 'KCT_STOP_FILE (stop after current tests)'].filter(Boolean).join(' or ')} hook: the run goes to the end and is recorded then`
      );
    }
    code = node([TSX_CLI, 'scripts/run-parallel.mts', ...args], {
      ...env,
      PW_RETRIES: String(s.retries),
      KCT_EXTRA_REPORTERS: [STOP_WATCHER, PROGRESS_REPORTER].join(path.delimiter)
    });
    // Only results written by this run: an early stop must not record the blobs of an earlier run.
    if (newestMtime(BLOBS) >= started.getTime() - 1000) {
      // A stop that kept a phase from starting: the merged results can look complete, so say it was stopped.
      const stopped = (fs.statSync(STOPPED_MARK, { throwIfNoEntry: false })?.mtimeMs ?? 0) >= started.getTime();
      node([PW_CLI, 'merge-reports', `--reporter=${REPORTER}`, BLOBS], {
        ...env,
        KCT_HISTORY_ENV: baseUrlHost(),
        KCT_HISTORY_MERGE: '1',
        KCT_HISTORY_STOPPED: stopped ? '1' : ''
      });
    } else say('no results of this run in .parallel-run/all-blobs; nothing recorded');
  } else {
    excludeTempConfig();
    fs.writeFileSync(TEMP_CONFIG, TEMP_CONFIG_TEXT);
    try {
      code = node([PW_CLI, 'test', '--config', TEMP_CONFIG, `--retries=${s.retries}`, ...args], env);
    } finally {
      fs.rmSync(TEMP_CONFIG, { force: true });
    }
  }
  if (fs.existsSync(STOP)) {
    // What the recorded run says, not the stop file alone: a stop after the last test, or a parallel run in a repo
    // whose run-parallel has no stop hook, leaves a full run.
    const res = readJson(RESULT, null);
    if (!res) say('stop asked: no results of this run were recorded');
    else if (res.runStatus === 'interrupted') {
      say('stopped on request: the TCs that finished are recorded; the run is partial');
    } else {
      say(
        `stop asked, but the run went to the end (${o.parallel && !parallelCanStop() ? "this repo's scripts/run-parallel.mts has no stop hook" : 'the stop came after its last tests'}): recorded as a ${res.runScope === 'partial' ? 'partial' : 'full'} run`
      );
    }
    fs.rmSync(STOP, { force: true });
  }
  afterRun(s, env.KCT_HISTORY_RUN_TYPE, plan);
  return code;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) {
  // Ctrl+C reaches Playwright too; stay alive so it can finish and the run file is still written.
  process.on('SIGINT', () => {});
  process.exit(main());
}
