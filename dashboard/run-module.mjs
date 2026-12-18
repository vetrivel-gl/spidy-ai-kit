/**
 * Run a module from the dashboard, recorded: what the run can be (from the repo's `runCommand` in
 * run-history.config.json) and the checked plan of one run (its steps, commands and environment).
 *
 * The repo says how it runs; the kit only fills the templates. In run-history.config.json:
 *
 *   "runCommand": {
 *     "single":   { "cmd": "node <recorder> tests/{module}", "options": { "label": "--label {value}", "grep": …,
 *                   "grepInvert": …, "project": …, "headed": "--headed" } },
 *     "parallel": { "cmd": "node <recorder> --parallel --modules {module}", "options": { "label": …, "grep": …,
 *                   "accounts": "--accounts {value}", "noSweep": "--no-sweep" } },
 *     "stop": "node <recorder> --stop",                  Stop after current tests (optional)
 *     "progress": "<folder in the repo, or {folder}/…>", live TC counts the recorder keeps while it runs (optional)
 *     "projects": ["…"],                                 for the project option
 *     "envExample": ".env.example",                      the names a run may set (non-secret ones only)
 *     "envSkip": ["QA_STORAGE_STATE", "QA_*_DISPLAY_NAME_*"],   names not offered (the runner sets them, nothing reads them)
 *     "allure": { "env": "KCT_ALLURE", "dir": "allure-results" },   Allure results, kept with the run's report
 *     "before": [{ "id", "label", "help", "cmd", "on" }]           steps before the run, in this order (a failing one
 *                   stops it); e.g. "node {recorder}/record.mjs --clear-auth" removes the saved logins first
 *     "authFiles": ["auth/*.json"]                       the saved logins --clear-auth removes (git-ignored files only)
 *     "switches": [{ "id", "label", "help", "env", "onValue", "offValue", "on" }]   checkboxes: ticked sets env=onValue,
 *                   unticked env=offValue (left unset without one); that name leaves the variable list; "on" ticks
 *                   it by default; a secret name cannot be a switch
 *   }
 *
 * Retries: a run can set them (0 to 3) for itself through KCT_HISTORY_RETRIES; without one the recorder's
 * setting in the run-history folder's .env holds (1 when unset).
 *
 * Every command must be `node <script in the repo> …` or `node {recorder}/record.mjs …` (the kit's recorder; no shell). Option values go in as single arguments. A run
 * needs `rerunChecksHost: true` (the recorder checks the base URL host of every dashboard run itself). Secret names
 * (password, token, secret, MFA, email, login, user, key, reset links …) are never offered and are refused.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { looksLikeProd } from '../scripts/run-cd-tests.mjs';
import {
  configPath,
  RECORDER_DIR,
  recordedRuns,
  resolveScript,
  runHistoryFolder,
  splitCommand
} from './run-history.mjs';

// The kit recorder's helpers (its rule for which tests/ folders are modules).
const recorderLib = createRequire(import.meta.url)('../recorder/lib.cjs');

const NAME_OK = /^(?!\.+$)[\w.-]{1,120}$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]{0,79}$/;
// A name with one of these parts (split on _) is a secret or points at one: never listed, never set from here.
const SECRET_PARTS = new Set([
  'PASSWORD',
  'PASSWD',
  'PASS',
  'PWD',
  'TOKEN',
  'SECRET',
  'SECRETS',
  'MFA',
  'OTP',
  'TOTP',
  'EMAIL',
  'LOGIN',
  'USER',
  'USERNAME',
  'KEY',
  'APIKEY',
  'COOKIE',
  'SESSION',
  'CREDENTIAL',
  'CREDENTIALS',
  'AUTH',
  'RESET',
  'LINK',
  'PRIVATE',
  'CERT',
  'PIN'
]);
// Words that mark a secret even inside a longer part (QA_APITOKEN, QA_CLIENTSECRET, QA_PASSWORD2, QA_PASSPHRASE).
const SECRET_WORDS = /PASSWORD|PASSWD|PASSPHRASE|PASSCODE|TOKEN|SECRET|APIKEY|CREDENTIAL|PRIVATEKEY|COOKIE/;
// A trailing number on a part is ignored (QA_SECRET1, QA_PIN2), so numbered variants are caught too; a part that ends
// in PASS is one too (QA_ADMINPASS).
export const isSecretName = (name) => {
  const up = String(name).toUpperCase();
  return (
    SECRET_WORDS.test(up.replace(/_/g, '')) ||
    up.split('_').some((p) => SECRET_PARTS.has(p) || SECRET_PARTS.has(p.replace(/\d+$/, '')) || /PASS\d*$/.test(p))
  );
};
const OPTION_KEYS = ['label', 'grep', 'grepInvert', 'project', 'headed', 'accounts', 'noSweep'];
const MAX_RERUNS = 3;
const MAX_RETRIES = 3;

const presetsFile = (env) =>
  path.join(env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit'), 'run-history', 'run-presets.json');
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

/** `envSkip` entries: exact names or patterns with `*` (any run of A-Z, 0-9, _). */
function skipList(list) {
  return (Array.isArray(list) ? list : [])
    .map(String)
    .filter((s) => /^[A-Z0-9_*]{1,80}$/.test(s))
    .map((s) => new RegExp(`^${s.replace(/\*/g, '[A-Z0-9_]*')}$`));
}

/**
 * Names in the repo's env example file, secret ones and `skip` ones left out. A line counts as `NAME=…`, or
 * commented out as `#NAME=…` / `# NAME=…` (one space at most, `=` right after the name): an explanation in a comment
 * (`#   WEB   = website`) is not a variable.
 */
export function envNames(repoPath, file, skip = []) {
  if (!file || path.isAbsolute(file)) return [];
  const full = path.resolve(repoPath, file);
  const rel = path.relative(repoPath, full);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return [];
  let text = '';
  try {
    text = fs.readFileSync(full, 'utf8');
  } catch {
    return [];
  }
  const names = new Set();
  const skips = skipList(skip);
  for (const line of text.split(/\r?\n/)) {
    const m =
      line.match(/^\s*(?:export\s+)?([A-Z][A-Z0-9_]{0,79})\s*=/) || line.match(/^\s*# ?([A-Z][A-Z0-9_]{0,79})=/);
    if (m && !isSecretName(m[1]) && !skips.some((r) => r.test(m[1]))) names.add(m[1]);
  }
  return [...names].sort();
}

/** `node <script in the repo, or {recorder}/<script>> …` → { script, full, words } (words after the script), or { error }. */
export function nodeCommand(repoPath, tpl, what) {
  const words = splitCommand(String(tpl || ''));
  if (!words || words.length < 2 || !/^node(\.exe)?$/i.test(words[0])) {
    return { error: `${what} must start with: node <script in the repo, or {recorder}/<script>>` };
  }
  const sc = resolveScript(repoPath, words[1], what);
  if (sc.error) return sc;
  return { script: sc.shown, full: sc.full, words: words.slice(2) };
}

/**
 * The hooks of the repo's parallel runner ({ stop, progress }, see recorder/lib.cjs parallelHooks) when a mode runs the
 * kit recorder's parallel run ({recorder}/record.mjs --parallel); null for any other command, which the kit cannot check.
 */
function runnerHooks(repoPath, c) {
  if (
    !c ||
    c.error ||
    !c.words?.includes('--parallel') ||
    path.relative(path.resolve(c.full), path.join(RECORDER_DIR, 'record.mjs')) !== ''
  ) {
    return null;
  }
  const h = recorderLib.parallelHooks(repoPath);
  return { stop: h.stop, progress: h.progress };
}

export const fill = (words, values) =>
  words.map((w) => w.replace(/\{(\w+)\}/g, (all, k) => (k in values ? values[k] : all)));
export const quote = (a) => (/^[\w\-.:/\\=,@]+$/.test(a) ? a : `"${String(a).replace(/"/g, '\\"')}"`);

const oneLine = (v) => typeof v === 'string' && v.length <= 200 && !/[\r\n\0]/.test(v);

/**
 * The repo's checkboxes (runCommand.switches) that are well formed: an id, a non-secret env name, a value when
 * ticked and, optionally, one when unticked. At most 10; a repeated id or name keeps the first.
 */
export function switchList(rc) {
  const out = [];
  for (const s of Array.isArray(rc?.switches) ? rc.switches : []) {
    if (!s || typeof s !== 'object' || out.length >= 10) continue;
    const id = String(s.id || '');
    const name = String(s.env || '');
    if (!NAME_OK.test(id) || !ENV_NAME.test(name) || isSecretName(name) || !oneLine(s.onValue)) continue;
    if (s.offValue !== undefined && !oneLine(s.offValue)) continue;
    if (out.some((x) => x.id === id || x.env === name)) continue;
    out.push({
      id,
      label: String(s.label || id).slice(0, 80),
      help: String(s.help || '').slice(0, 300),
      env: name,
      onValue: s.onValue,
      offValue: s.offValue,
      on: s.on === true
    });
  }
  return out;
}

/**
 * Retries a recorded run gets when the dashboard does not set them: KCT_HISTORY_RETRIES in the run-history folder's
 * .env (only that line is read), else the recorder's default, 1.
 */
export function defaultRetries(repo, env = process.env) {
  let text = '';
  try {
    text = fs.readFileSync(path.join(runHistoryFolder(repo, env), '.env'), 'utf8');
  } catch {
    return 1;
  }
  const m = text.match(/^\s*KCT_HISTORY_RETRIES\s*=\s*['"]?(\d+)['"]?\s*$/m);
  return m ? Number(m[1]) : 1;
}

/**
 * A module's TCs in the code, for its tile and the filter examples: { tcs: count, tcSample: { prefix, width, min, max,
 * some } } — the most common ID prefix (TC-NUM-), its number width, lowest and highest number, and three of its IDs.
 */
export function tcInfo(ids) {
  const list = Array.isArray(ids) ? ids.map(String) : [];
  const parts = list.map((id) => id.match(/^(.*?)(\d+)$/)).filter(Boolean);
  const byPrefix = {};
  for (const m of parts) (byPrefix[m[1]] ||= []).push(m);
  const main = Object.values(byPrefix).sort((a, b) => b.length - a.length)[0];
  if (!main) return { tcs: list.length, tcSample: null };
  const nums = main.map((m) => Number(m[2]));
  const some = [main[0], main[Math.floor(main.length / 2)], main[main.length - 1]].map((m) => m[0]);
  return {
    tcs: list.length,
    tcSample: {
      prefix: main[0][1],
      width: main[0][2].length,
      min: Math.min(...nums),
      max: Math.max(...nums),
      some: [...new Set(some)]
    }
  };
}

/**
 * What the repo lets a dashboard run be: modes and their options, modules, names, steps, presets. With `counts`, each
 * module also has `tcs`: its TC IDs in the code now (tests/<module> on the branch checked out), for the module tiles.
 */
export function runOptions(repo, env = process.env, { counts = false } = {}) {
  const rec = recordedRuns(repo, env);
  if (!rec) return { error: 'the repo has no run history (run-history.config.json not found)' };
  const rc = rec.config.runCommand;
  if (!rc || typeof rc !== 'object') {
    return { error: "the repo's run-history.config.json has no runCommand: add one to run modules from here" };
  }
  const modes = {};
  for (const mode of ['single', 'parallel']) {
    const m = rc[mode];
    if (!m?.cmd) continue;
    const ok = nodeCommand(repo.path, m.cmd, `runCommand.${mode}`);
    modes[mode] = ok.error
      ? { error: ok.error }
      : {
          options: OPTION_KEYS.filter((k) => typeof m.options?.[k] === 'string'),
          ...(mode === 'parallel' ? { hooks: runnerHooks(repo.path, ok) } : {})
        };
  }
  const usable = Object.values(modes).some((m) => !m.error);
  // The newest full run of each module, and the newest run of any scope (a filtered run is partial).
  const lastFull = {};
  const lastRun = {};
  const brief = (r) => {
    const s = (Date.parse(r.finishedAt) - Date.parse(r.startedAt)) / 1000;
    return {
      at: r.startedAt,
      durationS: Number.isFinite(s) && s > 0 ? Math.round(s) : null,
      env: r.env,
      total: r.counts.total,
      scope: r.scope
    };
  };
  const newer = (a, r) => !a || Date.parse(r.startedAt) >= Date.parse(a.at);
  for (const r of rec.runs) {
    if (r.type !== 'run' || !r.include) continue;
    if (newer(lastRun[r.module], r)) lastRun[r.module] = brief(r);
    if (r.scope === 'full' && newer(lastFull[r.module], r)) lastFull[r.module] = brief(r);
  }
  // Modules: those in the config, those with recorded runs, and every tests/<folder> with a TC in it (a new module
  // needs no setting).
  const ids = [
    ...new Set([
      ...Object.keys(rec.config.modules || {}),
      ...rec.runs.map((r) => r.module),
      ...recorderLib.testModules(repo.path, rec.config.tcIdPattern)
    ])
  ]
    .filter((m) => NAME_OK.test(m))
    .sort();
  const switches = switchList(rc);
  return {
    modes,
    error: usable
      ? ''
      : Object.values(modes).find((m) => m.error)?.error || 'runCommand has no single or parallel command',
    checksHost: rec.config.rerunChecksHost === true,
    modules: ids.map((id) => ({
      id,
      title: rec.config.modules?.[id]?.title || id,
      lastFull: lastFull[id] || null,
      lastRun: lastRun[id] || null,
      ...(counts ? tcInfo(recorderLib.moduleTcIds(repo.path, id, rec.config.tcIdPattern)) : {})
    })),
    projects: Array.isArray(rc.projects) ? rc.projects.map(String).filter((p) => NAME_OK.test(p)) : [],
    // A name a checkbox sets is not a variable too.
    envNames: envNames(repo.path, rc.envExample, rc.envSkip).filter((n) => !switches.some((s) => s.env === n)),
    switches: switches.map((s) => ({
      id: s.id,
      label: s.label,
      help: s.help,
      env: s.env,
      onValue: s.onValue,
      offValue: s.offValue ?? null,
      on: s.on
    })),
    before: (Array.isArray(rc.before) ? rc.before : [])
      .filter((b) => b && NAME_OK.test(String(b.id || '')) && b.cmd)
      .map((b) => ({
        id: String(b.id),
        label: String(b.label || b.id),
        help: String(b.help || ''),
        on: b.on === true
      })),
    allure: !!(rc.allure?.env && ENV_NAME.test(rc.allure.env) && rc.allure.dir),
    stop: !!rc.stop,
    progress: !!progressDir(repo, rc.progress, env),
    reruns: !!(rec.config.rerunCommand?.all || rec.config.rerunCommand?.some),
    retries: { default: defaultRetries(repo, env), max: MAX_RETRIES },
    presets: readJson(presetsFile(env), { repos: {} }).repos?.[repo.name] || {}
  };
}

const text = (v, max) => (typeof v === 'string' ? v.trim() : '').slice(0, max);
const plainText = (v) => !/[\r\n\0]/.test(v);

/**
 * The checked plan of one run: { steps: [{ kind, label, cmd, args, shown }], env, shownEnv, module, mode, title,
 * reruns, allure } or { error }. `o`: { module, mode, label, grep, grepInvert, project, headed, accounts, sweep, env,
 * before: [ids], reruns, allure }.
 */
export function runModulePlan(repo, o = {}, env = process.env, nodePath = process.execPath) {
  const opts = runOptions(repo, env);
  if (opts.error) return { error: opts.error };
  if (!opts.checksHost) {
    return {
      error:
        "this repo's recorder does not check the host before a dashboard run (rerunChecksHost in run-history.config.json): run it from a terminal"
    };
  }
  const rec = recordedRuns(repo, env);
  const rc = rec.config.runCommand;
  const mod = opts.modules.find((m) => m.id === o.module);
  if (!mod) return { error: 'pick one of the listed modules' };
  const mode = o.mode === 'parallel' ? 'parallel' : 'single';
  if (!opts.modes[mode] || opts.modes[mode].error) {
    return { error: opts.modes[mode]?.error || `this repo has no ${mode} run command` };
  }
  const can = new Set(opts.modes[mode].options);
  const base = nodeCommand(repo.path, rc[mode].cmd, `runCommand.${mode}`);
  const args = [...fill(base.words, { module: mod.id })];
  const add = (key, value) => {
    if (!can.has(key)) return `${key} is not an option of a ${mode} run here`;
    const words = splitCommand(rc[mode].options[key]);
    if (!words) return `runCommand.${mode}.options.${key} is not a valid template`;
    args.push(...fill(words, { value: String(value ?? '') }));
    return '';
  };
  const problems = [];
  const label = text(o.label, 120);
  if (label && !plainText(label)) problems.push('the label must be one line');
  else if (label) problems.push(add('label', label));
  for (const key of ['grep', 'grepInvert']) {
    const v = text(o[key], 300);
    if (!v) continue;
    if (!plainText(v)) problems.push(`${key} must be one line`);
    else {
      try {
        new RegExp(v);
        problems.push(add(key, v));
      } catch {
        problems.push(`${key} is not a valid regular expression`);
      }
    }
  }
  if (o.project) {
    if (!opts.projects.includes(o.project)) problems.push('pick one of the listed projects');
    else problems.push(add('project', o.project));
  }
  if (o.headed === true) problems.push(add('headed'));
  if (o.accounts !== undefined && o.accounts !== null && o.accounts !== '' && mode === 'parallel') {
    const n = Number(o.accounts);
    if (!Number.isInteger(n) || n < 0 || n > 8) problems.push('accounts must be 0 (auto) to 8');
    else if (n > 0) problems.push(add('accounts', n));
  }
  if (o.sweep === false && mode === 'parallel') problems.push(add('noSweep'));

  // Environment for this run only: listed, non-secret names; one-line values; a URL must not look like production.
  const runEnv = {};
  const given = o.env && typeof o.env === 'object' && !Array.isArray(o.env) ? Object.entries(o.env) : [];
  if (given.length > 30) problems.push('at most 30 variables');
  const switches = switchList(rc);
  for (const [name, raw] of given.slice(0, 30)) {
    const value = typeof raw === 'string' ? raw : String(raw ?? '');
    const sw = switches.find((s) => s.env === name);
    if (!ENV_NAME.test(name) || isSecretName(name)) {
      problems.push(`${String(name).slice(0, 60)} cannot be set from here (secrets come from .env only)`);
    } else if (sw) problems.push(`${name} is set by the "${sw.label}" checkbox, not as a variable`);
    else if (!opts.envNames.includes(name)) {
      problems.push(
        `${name} is not one of the names a run may set here (${rc.envExample || 'the env example file'}, less runCommand.envSkip)`
      );
    } else if (value.length > 500 || !plainText(value)) problems.push(`${name}: one line, up to 500 characters`);
    else if (/^https?:\/\//i.test(value.trim()) && looksLikeProd(value)) {
      problems.push(`${name}: ${value.trim().slice(0, 80)} does not look like a test environment`);
    } else runEnv[name] = value;
  }
  // Checkboxes: the ids of the ticked ones. Without the list (a call from before switches) none is set, as before.
  const ticked = [];
  if (o.switches !== undefined) {
    if (!Array.isArray(o.switches)) problems.push('switches must be a list of ids');
    else {
      const want = new Set(o.switches.map(String));
      for (const id of want) {
        if (!switches.some((s) => s.id === id)) problems.push(`unknown checkbox: ${id.slice(0, 60)}`);
      }
      for (const s of switches) {
        const on = want.has(s.id);
        if (on) ticked.push(s.id);
        const v = on ? s.onValue : s.offValue;
        if (v !== undefined) runEnv[s.env] = v;
      }
    }
  }
  // The recorder records the module this run is for, whatever the module list in its .env says.
  runEnv.KCT_HISTORY_MODULES = mod.id;
  const allure = o.allure === true;
  if (allure && !opts.allure) problems.push('this repo has no Allure setting (runCommand.allure)');
  if (allure) runEnv[rc.allure.env] = '1';
  const reruns = Number(o.reruns) || 0;
  if (!Number.isInteger(reruns) || reruns < 0 || reruns > MAX_RERUNS) {
    problems.push(`automatic reruns: 0 to ${MAX_RERUNS}`);
  }
  if (reruns && !opts.reruns) problems.push('the repo has no rerunCommand for automatic reruns');
  // Retries per failed TC for this run (and its automatic reruns); none given = the recorder's own setting.
  let retries = null;
  if (o.retries !== undefined && o.retries !== null && o.retries !== '') {
    const n = Number(o.retries);
    if (!Number.isInteger(n) || n < 0 || n > MAX_RETRIES) problems.push(`retries: 0 to ${MAX_RETRIES}`);
    else {
      retries = n;
      runEnv.KCT_HISTORY_RETRIES = String(n);
    }
  }
  const firstProblem = problems.find(Boolean);
  if (firstProblem) return { error: firstProblem };

  const steps = [];
  const want = Array.isArray(o.before) ? o.before.map(String) : [];
  for (const id of want) {
    if (!(rc.before || []).some((x) => String(x?.id) === id)) {
      return { error: `unknown step before the run: ${id.slice(0, 60)}` };
    }
  }
  // In the config's order (removing the saved logins before the env check, say), whatever order they were ticked in.
  for (const b of (rc.before || []).filter((x) => want.includes(String(x?.id)))) {
    const id = String(b.id);
    const c = nodeCommand(repo.path, b.cmd, `runCommand.before ${id}`);
    if (c.error) return { error: c.error };
    const bArgs = fill(c.words, { module: mod.id });
    steps.push({
      kind: 'before',
      id,
      label: String(b.label || id),
      cmd: nodePath,
      args: [c.full, ...bArgs],
      shown: ['node', c.script, ...bArgs].map(quote).join(' ')
    });
  }
  steps.push({
    kind: 'run',
    label: `${mode === 'parallel' ? 'Parallel' : 'Single runner'} run`,
    cmd: nodePath,
    args: [base.full, ...args],
    shown: ['node', base.script, ...args].map(quote).join(' ')
  });
  const shownEnv = Object.entries(runEnv)
    .map(([k, v]) => `${k}=${quote(v)}`)
    .join('  ');
  return {
    steps,
    env: runEnv,
    shownEnv,
    module: mod.id,
    title: mod.title,
    mode,
    // A parallel run of a branch whose runner has no hooks: no live counts, no stop after current tests.
    hooks: mode === 'parallel' ? runnerHooks(repo.path, base) : null,
    label,
    switches: ticked,
    retries,
    reruns,
    allure,
    allureDir: allure ? String(rc.allure.dir) : '',
    // A grep, a project or a narrower template makes the run partial; the recorder decides and writes it.
    progressDir: progressDir(repo, rc.progress, env),
    filtered: !!(text(o.grep, 300) || text(o.grepInvert, 300) || o.project),
    lastFull: mod.lastFull
  };
}

/** The repo's live-count folder (runCommand.progress), only inside the repo or the run-history folder; '' when there is none. */
function progressDir(repo, rel, env) {
  return configPath(repo.path, runHistoryFolder(repo, env), rel);
}

const PROC_NAME = /^[\w.-]{1,60}$/;
const count = (v) => (Number.isInteger(v) && v >= 0 && v < 1e6 ? v : 0);
const PROGRESS_COUNTS = ['total', 'done', 'passed', 'failed', 'flaky', 'skipped', 'interrupted'];
// A file as it is: which file (a new one, once the recorder clears the folder, is another), its time and size.
const fileKey = (st) => `${st.ino}:${st.mtimeMs}:${st.size}`;

/** The progress files there are now ({ name: key }), taken when a step starts (see readProgress). */
export function progressSnapshot(dir) {
  const out = {};
  if (!dir) return out;
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return out;
  }
  for (const n of names) {
    try {
      out[n] = fileKey(fs.statSync(path.join(dir, n)));
    } catch {
      /* gone */
    }
  }
  return out;
}

/**
 * Live TC counts of the running recorded run, from the files the recorder keeps in its progress folder (written
 * since `sinceMs`): { plan, procs } or null. One file per Playwright process ({ total, done, passed, failed, flaky,
 * skipped, interrupted, running: [titles], ended, status }), and plan.json from the parallel runner ({ total, sweep,
 * shards: [{ idx, account, phases: [{ name, phase, tests }] }], mixed: { idx, name, tests, cannotRun } }). The
 * files come from the repo, so only these fields are kept, as numbers or short text.
 *
 * Which files are this run's: with `before` (progressSnapshot when the step started), every file that is not exactly as
 * it was then (the step before's files stay until the recorder clears them); no clock is compared, so a file system that
 * rounds times or a clock slightly behind loses nothing. Without it, files written since `sinceMs` (2 s of slack).
 */
export function readProgress(dir, sinceMs = 0, before = null) {
  if (!dir) return null;
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return null;
  }
  let plan = null;
  const procs = [];
  for (const n of names.sort()) {
    const name = n.endsWith('.json') ? n.slice(0, -5) : '';
    if (!PROC_NAME.test(name)) continue;
    const f = path.join(dir, n);
    let st;
    try {
      st = fs.statSync(f);
    } catch {
      continue;
    }
    if (!st.isFile() || st.size > 256 * 1024) continue;
    if (before ? before[n] === fileKey(st) : st.mtimeMs < sinceMs - 2000) continue;
    const d = readJson(f, null);
    if (!d || typeof d !== 'object') continue;
    if (name === 'plan') {
      const phase = (p) => ({
        name: PROC_NAME.test(String(p?.name)) ? String(p.name) : '',
        phase: String(p?.phase || '').slice(0, 20),
        tests: count(p?.tests)
      });
      plan = {
        total: count(d.total),
        sweep: d.sweep === true,
        shards: (Array.isArray(d.shards) ? d.shards : []).slice(0, 32).map((x) => ({
          idx: count(x?.idx),
          account: count(x?.account) || null,
          phases: (Array.isArray(x?.phases) ? x.phases : []).slice(0, 4).map(phase)
        })),
        mixed:
          d.mixed && typeof d.mixed === 'object'
            ? { idx: count(d.mixed.idx), ...phase({ ...d.mixed, phase: 'mixed' }), cannotRun: count(d.mixed.cannotRun) }
            : null
      };
      continue;
    }
    const p = {
      name,
      ended: d.ended === true,
      status: String(d.status || '').slice(0, 20),
      running: (Array.isArray(d.running) ? d.running : []).slice(0, 8).map((t) => String(t).slice(0, 160))
    };
    for (const k of PROGRESS_COUNTS) p[k] = count(d[k]);
    procs.push(p);
  }
  return plan || procs.length ? { plan, procs } : null;
}

/** The command that asks the recorder to stop after the tests running now: { cmd, args, cwd } or { error }. */
export function stopPlan(repo, env = process.env, nodePath = process.execPath) {
  const rec = recordedRuns(repo, env);
  const tpl = rec?.config?.runCommand?.stop;
  if (!tpl) return { error: 'this repo has no runCommand.stop' };
  const c = nodeCommand(repo.path, tpl, 'runCommand.stop');
  if (c.error) return c;
  return { cmd: nodePath, args: [c.full, ...c.words], cwd: repo.path };
}

const PRESET_NAME = /^[\w .,()+-]{1,60}$/;
const PRESET_KEYS = [
  'module',
  'mode',
  'label',
  'grep',
  'grepInvert',
  'project',
  'headed',
  'accounts',
  'sweep',
  'env',
  'switches',
  'before',
  'retries',
  'reruns',
  'allure'
];

/** Save a named set of run options for a repo (kept in the kit home). */
export function savePreset(repo, name, options, env = process.env) {
  const n = text(name, 60);
  if (!PRESET_NAME.test(n)) return { error: 'name the preset with letters, numbers, spaces or .,()+-' };
  const o = options && typeof options === 'object' ? options : {};
  const keep = Object.fromEntries(PRESET_KEYS.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
  if (keep.env && typeof keep.env === 'object') {
    keep.env = Object.fromEntries(Object.entries(keep.env).filter(([k]) => ENV_NAME.test(k) && !isSecretName(k)));
  }
  if (keep.switches !== undefined) {
    keep.switches = Array.isArray(keep.switches)
      ? keep.switches
          .map(String)
          .filter((id) => NAME_OK.test(id))
          .slice(0, 10)
      : [];
  }
  if (JSON.stringify(keep).length > 8000) return { error: 'the preset is too big' };
  const all = readJson(presetsFile(env), { repos: {} });
  all.repos ||= {};
  all.repos[repo.name] = { ...(all.repos[repo.name] || {}), [n]: keep };
  if (Object.keys(all.repos[repo.name]).length > 30) return { error: 'at most 30 presets per repo' };
  writeJson(presetsFile(env), all);
  return { presets: all.repos[repo.name] };
}

export function deletePreset(repo, name, env = process.env) {
  const all = readJson(presetsFile(env), { repos: {} });
  const list = all.repos?.[repo.name] || {};
  if (!(name in list)) return { error: 'preset not found' };
  delete list[name];
  all.repos[repo.name] = list;
  writeJson(presetsFile(env), all);
  return { presets: list };
}

/**
 * The newest recorded run of `module` (a run, not a rerun) that started after `since` (ISO, the step's start), or
 * null. A few seconds of slack for a start time written in whole seconds; an earlier run of the module is not taken.
 */
export function runStartedSince(repo, module, since, env = process.env) {
  const t = Date.parse(since) - 5_000;
  const rec = recordedRuns(repo, env);
  return (
    (rec?.runs || [])
      .filter((r) => r.module === module && r.type === 'run' && Date.parse(r.startedAt) >= t)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] || null
  );
}
