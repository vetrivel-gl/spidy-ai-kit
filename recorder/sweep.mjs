/**
 * Clean up leftover test data: runs the repo's own sweepers (tests/maintenance/sweep-<module>.spec.ts, engine in
 * utils/cleanup/sweep-engine.ts) for the modules asked, and keeps what they found or removed in
 * <run-history folder>/.local/sweep/last.json (and removals in .local/sweep/history.json) for the AI kit dashboard
 * (Run history → Clean up). Part of the AI kit; run it from the test repo's root:
 *
 *   node $HOME/.ai-kit/recorder/sweep.mjs --modules user-access,company-tenancy --dry-run
 *   node $HOME/.ai-kit/recorder/sweep.mjs --modules user-access --min-age 12 --account 2
 *   node $HOME/.ai-kit/recorder/sweep.mjs --list   modules with a sweeper, the kinds each cleans, complete accounts
 *
 * The engine's rules stay as they are: only records named with the runtime tag (Automation_<time>) and older than the
 * age limit (QA_SWEEP_MIN_AGE_HOURS, default 6) are touched, a record with no readable time never is, and the log
 * carries ids and names only. --dry-run (QA_SWEEP_DRY_RUN=1) lists what would be removed without touching it.
 *
 * --account N signs in with the slot N accounts of .env (QA_WEB_COMPANY_ADMIN_*_N, QA_ADMIN_SUPER_*_N) the way
 * scripts/run-parallel.mts gives a shard its account, so it cleans what runs with that account left behind (its
 * company). Default 1. Signing in ends that account's other sessions, so this takes the recorded-run lock: it does
 * not start while a recorded run is going on, and no recorded run starts while it runs. Started from the dashboard
 * (AI_KIT_DASHBOARD=1) it refuses a base URL host that does not look like a test environment, as record.mjs does.
 * Credentials are read here only to pass them to the sweep's own processes; nothing prints them.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { baseUrlHost, looksLikeProd, takeLock } from './record.mjs';

const lib = createRequire(import.meta.url)('./lib.cjs');
// The test repo, found as record.mjs finds it (lib.repoRoot).
const ROOT = lib.repoRoot();
// The self-test points KCT_SWEEP_OUT (and the spec folder and config below) at its own folders.
const OUT = process.env.KCT_SWEEP_OUT || path.join(lib.historyFolder(ROOT), '.local', 'sweep');
const LOCK = process.env.KCT_SWEEP_OUT ? path.join(OUT, 'run.lock') : undefined;
const LAST = path.join(OUT, 'last.json');
const HISTORY = path.join(OUT, 'history.json');
const PW_CLI = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
const SPEC_DIR = process.env.KCT_SWEEP_SPEC_DIR || path.join(ROOT, 'tests', 'maintenance');
const PW_CONFIG = process.env.KCT_SWEEP_CONFIG || '';
const MODULE_RE = /^[a-z0-9][\w-]{0,60}$/i;
const HISTORY_KEEP = 60;
const say = (s) => console.log(`Clean up: ${s}`);

export function parseArgs(argv) {
  const o = {
    modules: [],
    dryRun: false,
    minAge: null,
    account: 1,
    list: false,
    help: false,
    error: ''
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const value = () => {
      const v = argv[++i];
      if (v === undefined) o.error = `${a} needs a value`;
      return v ?? '';
    };
    if (a === '--modules') {
      o.modules = value()
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);
    } else if (a === '--dry-run') o.dryRun = true;
    else if (a === '--min-age') o.minAge = Number(value());
    else if (a === '--account') o.account = Number(value());
    else if (a === '--list') o.list = true;
    else if (a === '--help' || a === '-h') o.help = true;
    else o.error = `unknown option ${a}`;
  }
  if (o.error || o.help || o.list) return o;
  if (!o.modules.length) o.error = '--modules is required (comma-separated module folders)';
  else if (o.modules.some((m) => !MODULE_RE.test(m))) o.error = 'a module name is not a folder name';
  else if (o.minAge !== null && !(Number.isFinite(o.minAge) && o.minAge >= 1 && o.minAge <= 720)) {
    o.error = '--min-age: hours from 1 to 720';
  } else if (!(Number.isInteger(o.account) && o.account >= 1 && o.account <= 20)) {
    o.error = '--account: a slot number from 1 to 20';
  }
  return o;
}

export const specFile = (module, dir = SPEC_DIR) => {
  const ext = ['.spec.ts', '.spec.mjs'].find((e) => fs.existsSync(path.join(dir, `sweep-${module}${e}`)));
  return ext ? path.join(dir, `sweep-${module}${ext}`) : '';
};

/** Modules that have a sweeper, and the kinds each cleans (the `kind: '…'` of its SweepKinds). */
export function sweepers(dir = SPEC_DIR) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .map((n) => n.match(/^sweep-([\w-]+)\.spec\.(?:ts|mjs)$/))
    .filter(Boolean)
    .map((m) => {
      const text = fs.readFileSync(path.join(dir, m[0]), 'utf8');
      const kinds = [...text.matchAll(/\bkind:\s*['"`]([^'"`\n]{1,60})['"`]/g)].map((k) => k[1]);
      return { module: m[1], kinds: [...new Set(kinds)] };
    })
    .sort((a, b) => a.module.localeCompare(b.module));
}

/** KEY=value lines of a .env file (values never printed). */
export function readDotenv(file) {
  const out = {};
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return out;
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const eq = line.indexOf('=');
    out[line.slice(0, eq).trim()] = line
      .slice(eq + 1)
      .trim()
      // One matching pair of quotes only (as record.mjs): a value that ends in a quote keeps it.
      .replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

const ACCOUNT_NAMES = [
  'QA_WEB_COMPANY_ADMIN_EMAIL',
  'QA_WEB_COMPANY_ADMIN_PASSWORD',
  'QA_ADMIN_SUPER_EMAIL',
  'QA_ADMIN_SUPER_PASSWORD'
];

/** Slots with all four sign-in names set (website and admin email and password): numbers only. */
export function completeAccounts(dotenv, environ = process.env) {
  const pick = (n) => environ[n] || dotenv[n] || '';
  const slots = new Set();
  for (const k of [...Object.keys(dotenv), ...Object.keys(environ)]) {
    const m = k.match(/^QA_(?:WEB_COMPANY_ADMIN|ADMIN_SUPER)_(?:EMAIL|PASSWORD)_(\d{1,2})$/);
    if (m) slots.add(Number(m[1]));
  }
  return [...slots].filter((i) => ACCOUNT_NAMES.every((n) => pick(`${n}_${i}`))).sort((a, b) => a - b);
}

/**
 * Environment that signs the sweep in with slot `n`, as run-parallel does for a shard: the slot's names under the
 * slot 1 names utils/env.ts reads, its own saved sessions, and the slot 1 id overrides cleared so the ids are looked
 * up for this account. Slot 1: nothing changes. { env } or { error }.
 */
export function accountEnv(n, dotenv, environ = process.env) {
  if (n === 1) return { env: {} };
  if (!completeAccounts(dotenv, environ).includes(n)) {
    return { error: `account ${n} is not complete in .env (website and admin email and password)` };
  }
  const pick = (k) => environ[k] || dotenv[k] || '';
  const env = {
    QA_STORAGE_STATE: path.join(ROOT, 'auth', `website_sweep${n}.json`),
    QA_ADMIN_STORAGE_STATE: path.join(ROOT, 'auth', `admin_sweep${n}.json`),
    QA_WEB_COMPANY_ADMIN_USER_ID_1: '',
    QA_WEB_COMPANY_ADMIN_COMPANY_ID_1: '',
    QA_ADMIN_SUPER_USER_ID_1: ''
  };
  for (const name of ACCOUNT_NAMES) env[`${name}_1`] = pick(`${name}_${n}`);
  return { env };
}

const ROW = /^SWEEP (would|done|failed) (.+?) (\d{1,12}) "([^"]{0,60})"(?:: (.*))?$/;
const TALLY =
  /^SWEEP (.+?): (\d+) listed by keyword, (\d+) with the pattern, (\d+) newer than ([\d.]+) h, (\d+) (?:to touch|done), (\d+) failed$/;
const NOT_RUN = /^SWEEP (.+?) failed to run: (.*)$/;

/** The SWEEP lines of one sweeper's output: per kind its counts, the rows it touched (or would), kinds that did not run. */
export function parseSweepOutput(text) {
  const kinds = [];
  const rows = [];
  const notRun = [];
  for (const raw of String(text).split(/\r?\n/)) {
    // eslint-disable-next-line no-control-regex
    const line = raw.replace(/\u001b\[[0-9;]*m/g, '').trim();
    let m;
    if ((m = line.match(ROW))) {
      rows.push({
        action: m[1],
        kind: m[2],
        id: Number(m[3]),
        name: m[4],
        ...(m[5] ? { error: m[5].slice(0, 160) } : {})
      });
    } else if ((m = line.match(TALLY))) {
      kinds.push({
        kind: m[1],
        listed: Number(m[2]),
        matched: Number(m[3]),
        tooNew: Number(m[4]),
        touched: Number(m[6]),
        failed: Number(m[7])
      });
    } else if ((m = line.match(NOT_RUN))) notRun.push({ kind: m[1], error: m[2].slice(0, 200) });
  }
  return { kinds, rows, notRun };
}

const writeJson = (file, data) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf-8');
  fs.renameSync(tmp, file);
};
const readJson = (file, fallback) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};

/** One sweeper as its own Playwright process; its output is shown as it comes and kept for the SWEEP lines. */
function runSweeper(spec, env) {
  // Playwright reads a file argument as a pattern: relative to the repo, with forward slashes.
  const filter = path.relative(ROOT, spec).split(path.sep).join('/');
  const args = [
    PW_CLI,
    'test',
    filter,
    '--workers=1',
    '--retries=0',
    '--reporter=line',
    `--output=${path.join(OUT, 'results')}`
  ];
  if (PW_CONFIG) args.splice(2, 0, '--config', PW_CONFIG);
  return new Promise((resolve) => {
    const proc = spawn(process.execPath, args, {
      cwd: ROOT,
      env,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let out = '';
    const keep = (chunk, stream) => {
      stream.write(chunk);
      if (out.length < 4_000_000) out += chunk;
    };
    proc.stdout.on('data', (c) => keep(c, process.stdout));
    proc.stderr.on('data', (c) => keep(c, process.stderr));
    proc.on('close', (code) => resolve({ code: code ?? 1, out: String(out) }));
    proc.on('error', () => resolve({ code: 1, out }));
  });
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  if (o.help) {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0]);
    return 0;
  }
  if (o.error) {
    say(o.error);
    return 1;
  }
  const dotenv = readDotenv(path.join(ROOT, '.env'));
  if (o.list) {
    console.log(JSON.stringify({ sweepers: sweepers(), accounts: completeAccounts(dotenv) }));
    return 0;
  }
  const missing = o.modules.filter((m) => !specFile(m));
  if (missing.length) {
    say(`no sweeper for ${missing.join(', ')} (tests/maintenance/sweep-<module>.spec.ts)`);
    return 1;
  }
  const acc = accountEnv(o.account, dotenv);
  if (acc.error) {
    say(acc.error);
    return 1;
  }
  const host = baseUrlHost();
  if (process.env.AI_KIT_DASHBOARD === '1' && (!host || looksLikeProd(host))) {
    say(
      `not running from the dashboard: the base URL host (${host || 'unknown'}) does not look like a test environment. Run from a terminal if that is intended`
    );
    return 1;
  }
  // A removal after a dashboard preview: the base URL must still point at the host the preview listed.
  const expectHost = String(process.env.KCT_SWEEP_EXPECT_HOST || '').trim();
  if (!o.dryRun && expectHost && host !== expectHost) {
    say(
      `not removing: the preview ran on ${expectHost}, but the base URL host is now ${host || 'unknown'}. Preview again on this host first`
    );
    return 1;
  }
  const release = takeLock({ args: `sweep ${process.argv.slice(2).join(' ')}`.slice(0, 300) }, LOCK);
  if (typeof release !== 'function') {
    say(
      `a recorded run is going on in this repo (process ${release.busy.pid}, started ${release.busy.startedAt}); clean up after it ends`
    );
    return 1;
  }
  const minAge = o.minAge ?? (Number(process.env.QA_SWEEP_MIN_AGE_HOURS || dotenv.QA_SWEEP_MIN_AGE_HOURS) || 6); // the environment wins, as for every other name
  const result = {
    startedAt: new Date().toISOString(),
    finishedAt: '',
    dryRun: o.dryRun,
    minAgeHours: minAge,
    account: o.account,
    host,
    modules: {}
  };
  let code = 0;
  try {
    for (const st of [acc.env.QA_STORAGE_STATE, acc.env.QA_ADMIN_STORAGE_STATE].filter(Boolean)) {
      fs.rmSync(st, { force: true });
    }
    say(
      `${o.dryRun ? 'preview (dry run) of' : 'removing'} leftover records of ${o.modules.join(', ')} older than ${minAge} h on ${host || 'the base URL'}, signed in with account ${o.account}`
    );
    for (const module of o.modules) {
      const r = await runSweeper(specFile(module), {
        ...process.env,
        ...acc.env,
        QA_SWEEP_DRY_RUN: o.dryRun ? '1' : '',
        QA_SWEEP_MIN_AGE_HOURS: String(minAge),
        // A suite filter would filter the sweep out ("No tests found").
        PW_GREP: '',
        PW_GREP_INVERT: '',
        STLC_ONE_CASE: '',
        STLC_CASE_GREP: '',
        FORCE_COLOR: '0',
        DOTENV_CONFIG_QUIET: 'true'
      });
      const parsed = parseSweepOutput(r.out);
      const failed = parsed.rows.filter((x) => x.action === 'failed').length;
      const ok = r.code === 0 && !parsed.notRun.length && !failed;
      result.modules[module] = {
        status: ok ? 'ok' : parsed.kinds.length || parsed.notRun.length ? 'problems' : 'error',
        exit: r.code,
        ...parsed
      };
      if (!ok) code = 1;
      if (!o.dryRun) {
        const history = readJson(HISTORY, []);
        history.push({
          at: new Date().toISOString(),
          module,
          removed: parsed.rows.filter((x) => x.action === 'done').length,
          failed,
          status: result.modules[module].status,
          minAgeHours: minAge,
          account: o.account,
          host
        });
        writeJson(HISTORY, history.slice(-HISTORY_KEEP));
      }
    }
  } finally {
    result.finishedAt = new Date().toISOString();
    writeJson(LAST, result);
    release();
  }
  const touched = Object.values(result.modules).reduce(
    (n, m) => n + m.rows.filter((x) => x.action === (o.dryRun ? 'would' : 'done')).length,
    0
  );
  say(
    `${o.dryRun ? `${touched} record(s) would be removed` : `${touched} record(s) removed`}${code ? '; some sweeps had problems (see above)' : ''}`
  );
  return code;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) process.exit(await main());
