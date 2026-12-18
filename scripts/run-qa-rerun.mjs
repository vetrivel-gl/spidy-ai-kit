#!/usr/bin/env node
/**
 * /qa rerun — re-run failed tests with no retries and compare with the original failure. No model.
 *
 *   node <ai-kit>/scripts/run-qa-rerun.mjs --group 1             preview: which tests, which command
 *   node <ai-kit>/scripts/run-qa-rerun.mjs --group 1 --apply     run them (default 3 times each)
 *   node <ai-kit>/scripts/run-qa-rerun.mjs --test "saves order" --apply
 *   options: --times N (1-10) · --dir <suite folder with playwright.config> · --target <test URL>
 *            · --env <name>  test environment for suites that pick the site by an env variable
 *              (e.g. ENVIRONMENT=stage in a package.json test script)
 *
 * Status per test: Reproducible failure · Reproducible — different error · Intermittent / flaky ·
 * Not reproduced · Environment-related · Inconclusive. Nothing is edited. The original evidence stays in
 * .cursor/last-run/qa-triage.json; results go to .cursor/last-run/qa-rerun.json and onto the group there.
 * Runs Playwright through its own CLI (node_modules/@playwright/test/cli.js) — no shell, nothing installed.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';
import { looksLikeProd } from './run-cd-tests.mjs';
import { cleanError, fromPlaywrightJson, kindOf } from './run-qa-triage.mjs';

export function parseArgs(argv) {
  const opts = { group: null, test: null, times: 3, dir: null, target: null, env: null, apply: false, help: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--group') opts.group = Number(argv[++i]);
    else if (a === '--test') opts.test = argv[++i] || null;
    else if (a === '--times') opts.times = Math.min(10, Math.max(1, Number(argv[++i]) || 3));
    else if (a === '--dir') opts.dir = argv[++i] || null;
    else if (a === '--target') opts.target = argv[++i] || null;
    else if (a === '--env') opts.env = argv[++i] || null;
    else if (a === '--apply') opts.apply = true;
    else if (a === '--help' || a === '-h') opts.help = true;
  }
  return opts;
}

const CONFIG = /^playwright\.config\.[cm]?[jt]s$/;

/** Folder that holds playwright.config.*: the repo root, or one or two levels down. */
export function findSuiteDir(root = process.cwd()) {
  const has = (d) => fs.existsSync(d) && fs.readdirSync(d).some((f) => CONFIG.test(f));
  if (has(root)) return root;
  const skip = new Set(['node_modules', '.git', 'dist', 'build', 'playwright-report', 'test-results']);
  for (const a of fs.readdirSync(root, { withFileTypes: true })) {
    if (!a.isDirectory() || skip.has(a.name) || a.name.startsWith('.')) continue;
    const d1 = path.join(root, a.name);
    if (has(d1)) return d1;
    for (const b of fs.readdirSync(d1, { withFileTypes: true })) {
      if (b.isDirectory() && !skip.has(b.name) && !b.name.startsWith('.') && has(path.join(d1, b.name))) {
        return path.join(d1, b.name);
      }
    }
  }
  return null;
}

export function playwrightCli(suiteDir) {
  let dir = suiteDir;
  for (let i = 0; i < 4 && dir; i++) {
    const cli = path.join(dir, 'node_modules', '@playwright', 'test', 'cli.js');
    if (fs.existsSync(cli)) return cli;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

/**
 * Every URL the suite can reach from its config: each `baseURL:` (top level and per project). A literal is
 * used as is; `process.env.X` uses X when set, else its `|| '…'` / `?? '…'` fallback; anything else (an
 * imported value, a function call) is unresolved. Returns { urls, unresolved, found }.
 */
export function suiteTargets(suiteDir, env = process.env) {
  const cfg = fs.readdirSync(suiteDir).find((f) => CONFIG.test(f));
  const text = stripComments(cfg ? fs.readFileSync(path.join(suiteDir, cfg), 'utf8') : '');
  const urls = [];
  const unresolved = [];
  for (const m of text.matchAll(/baseURL\s*:\s*([^,}\n]+)/g)) {
    const expr = m[1].trim();
    const lit = expr.match(/^(['"`])(https?:\/\/[^'"`]+)\1$/);
    if (lit) {
      urls.push(lit[2]);
      continue;
    }
    const envRef = expr.match(
      /^process\.env(?:\.([A-Za-z0-9_]+)|\[['"]([A-Za-z0-9_]+)['"]\])(?:\s*(?:\|\||\?\?)\s*(['"`])(https?:\/\/[^'"`]+)\3)?$/
    );
    if (envRef) {
      const name = envRef[1] || envRef[2];
      if (env[name]) urls.push(env[name]);
      else if (envRef[4]) urls.push(envRef[4]);
      else unresolved.push(`${name} is not set`);
      continue;
    }
    unresolved.push(`baseURL: ${expr.slice(0, 60)}`);
  }
  return { urls: [...new Set(urls)], unresolved, found: /baseURL\s*:/.test(text) };
}

/** Config text without comments, so a commented-out `// baseURL: …` is not read as the real one. */
export function stripComments(text) {
  // String-aware: `'**/*.spec.ts'` and `'https://…'` stay; line breaks inside block comments are kept.
  const s = String(text || '');
  let out = '';
  let quote = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      out += c;
      if (c === '\\') {
        out += s[++i] || '';
        continue;
      }
      if (c === quote) quote = null;
    } else if (c === "'" || c === '"' || c === '`') {
      quote = c;
      out += c;
    } else if (c === '/' && s[i + 1] === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      if (i < s.length) out += '\n';
    } else if (c === '/' && s[i + 1] === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) {
        if (s[i] === '\n') out += '\n';
        i++;
      }
      i++;
    } else out += c;
  }
  return out;
}

/** Variables suites commonly use to pick the environment, and environment names that mean production. */
const ENV_VARS = /^(ENV|ENVIRONMENT|TEST_ENV|TARGET_ENV|APP_ENV|STAGE|TEST_ENVIRONMENT)$/i;
const PROD_ENV = /^(prod|production|prd|live)$/i;

/**
 * How the repo's own test script picks the environment: `cross-env ENVIRONMENT=stage playwright test` →
 * { name: 'ENVIRONMENT', value: 'stage', script: 'test:staging' }. Only non-production values count;
 * a `test` script wins over others. Returns null when no script sets one.
 */
export function scriptEnv(root) {
  let scripts = {};
  try {
    scripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts || {};
  } catch {
    return null;
  }
  const found = [];
  for (const [script, cmd] of Object.entries(scripts)) {
    if (!/playwright\s+test/.test(String(cmd))) continue;
    for (const m of String(cmd).matchAll(/\b([A-Z][A-Z0-9_]*)=([\w.-]+)/g)) {
      if (ENV_VARS.test(m[1]) && !PROD_ENV.test(m[2])) found.push({ name: m[1], value: m[2], script });
    }
  }
  return found.find((f) => f.script === 'test') || found[0] || null;
}

/** The environment this re-run will use: --env (with the script's variable), else the repo's test script. */
export function envSelection(root, wanted, env = process.env) {
  const fromScript = scriptEnv(root);
  if (!fromScript) return wanted ? { name: null, value: wanted, script: null } : null;
  const { name } = fromScript;
  if (env[name] && !wanted) return { name, value: env[name], script: 'shell' };
  return { ...fromScript, value: wanted || fromScript.value, script: wanted ? '--env' : fromScript.script };
}

/** First reachable URL (kept for callers that need one value). */
export function suiteBaseUrl(suiteDir, env = process.env) {
  const t = suiteTargets(suiteDir, env);
  return t.urls[0] || env.PLAYWRIGHT_BASE_URL || env.BASE_URL || null;
}

/**
 * Fail closed: refuse when any URL looks like production, when a baseURL cannot be resolved, or when the
 * config has none (tests then carry their own URLs). `--target <test-url>` is the person stating the URL
 * the suite will hit; it must not look like production either.
 */
export function prodCheck(targets, declared, envSel = null, env = process.env) {
  // Every production value in the shell counts, except the one variable this run overrides with a test value.
  const overridden = (k) => envSel && envSel.name === k && !PROD_ENV.test(String(envSel.value));
  const prodVar = Object.keys(env).find((k) => ENV_VARS.test(k) && PROD_ENV.test(String(env[k])) && !overridden(k));
  if (prodVar) return { ok: false, why: `${prodVar}=${env[prodVar]} selects production` };
  if (envSel && PROD_ENV.test(String(envSel.value))) {
    return { ok: false, why: `environment "${envSel.value}" is production` };
  }
  if (envSel && !envSel.name) {
    return {
      ok: false,
      why: `--env ${envSel.value} given, but no package.json test script shows which variable picks the environment`
    };
  }
  const prod = targets.urls.filter((u) => looksLikeProd(u));
  if (prod.length) {
    return {
      ok: false,
      why: `the suite's base URL looks like production (${prod
        .map((u) => {
          try {
            return new URL(u).origin;
          } catch {
            return u;
          }
        })
        .join(', ')})`
    };
  }
  const selected =
    envSel && envSel.name
      ? { env: { [envSel.name]: envSel.value }, note: `${envSel.name}=${envSel.value} (from ${envSel.script})` }
      : {};
  if (declared) {
    if (!/^https?:\/\//i.test(declared) || looksLikeProd(declared)) {
      return { ok: false, why: `--target ${declared} is not a test-environment URL` };
    }
    return { ok: true, ...selected };
  }
  // A configured baseURL that cannot be read is never approved by an environment name.
  if (targets.unresolved.length) {
    return { ok: false, why: `the base URL cannot be verified (${targets.unresolved.join('; ')})` };
  }
  // No baseURL in the config: the suite picks its site from an environment name, as its own test script does.
  if (envSel && envSel.name) return { ok: true, ...selected };
  if (!targets.found) {
    return { ok: false, why: 'the config has no baseURL, so the URLs the tests use cannot be verified' };
  }
  return { ok: true };
}

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const lastTitle = (t) =>
  String(t || '')
    .split(' › ')
    .filter(Boolean)
    .pop() || '';

/** Results that belong to this exact test: same full title, same file and project when triage knew them. */
export function sameTest(result, target) {
  if (!target.exact) return !lastTitle(target.title) || result.title.endsWith(lastTitle(target.title));
  if (result.title !== target.title) return false;
  if (target.file && result.file && !result.file.replace(/\\/g, '/').endsWith(target.file.replace(/\\/g, '/'))) {
    return false;
  }
  if (target.project && result.project && result.project !== target.project) return false;
  return true;
}

/** Targets from a triage group or a test name. */
export function targetsFrom(opts, triage) {
  if (opts.test) return [{ title: opts.test, file: '', project: '', exact: false, kind: null, error: null }];
  const g = (triage?.groups || []).find((x) => x.id === opts.group);
  if (!g) return [];
  return g.tests.map((t) => ({
    title: t.title,
    file: t.file || '',
    project: t.project || '',
    exact: true,
    kind: g.kind,
    error: g.error
  }));
}

export function argsFor(target, times) {
  const args = ['test'];
  // Full spec path (regex-escaped) so same-named files in other folders are not picked up.
  if (target.file) args.push(esc(target.file.replace(/\\/g, '/')));
  const title = lastTitle(target.title);
  if (title) args.push('-g', esc(title));
  if (target.project) args.push(`--project=${target.project}`);
  args.push('--retries=0', `--repeat-each=${times}`, '--reporter=json');
  return args;
}

/** Compare the re-run results for one test with its original failure. */
export function verdict(results, original) {
  const ran = results.filter((r) => r.status === 'passed' || r.status === 'failed' || r.status === 'flaky');
  if (!ran.length) {
    return { status: 'Inconclusive', note: 'the test did not run (not found, skipped, or the run failed to start)' };
  }
  const fails = ran.filter((r) => r.status !== 'passed');
  const passes = ran.length - fails.length;
  if (!fails.length) {
    return {
      status: 'Not reproduced',
      note: `passed ${passes}/${ran.length} — investigate before changing the test (data, order, environment)`
    };
  }
  const kinds = [...new Set(fails.map((r) => kindOf(r.rawError)))];
  if (kinds.includes('environment')) {
    return { status: 'Environment-related', note: `failed ${fails.length}/${ran.length} with an environment error` };
  }
  if (passes) {
    return {
      status: 'Intermittent / flaky',
      note: `passed ${passes}/${ran.length}, failed ${fails.length}/${ran.length} — do not patch with waits or retries`
    };
  }
  const same = !original?.kind || kinds.includes(original.kind);
  return same
    ? { status: 'Reproducible failure', note: `failed ${fails.length}/${ran.length}, same type (${kinds[0]})` }
    : {
        status: 'Reproducible — different error',
        note: `failed ${fails.length}/${ran.length}, now ${kinds[0]} (was ${original.kind})`,
        error: cleanError(fails[0].rawError)
      };
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function main() {
  const opts = parseArgs(process.argv);
  if (opts.help || (!opts.group && !opts.test)) {
    console.log('Usage: /qa rerun group <n> [yes] · /qa rerun "<test title>" [yes] — options --times N, --dir <suite>');
    return opts.help ? 0 : 1;
  }
  const root = process.cwd();
  const triageFile = path.join(root, '.cursor', 'last-run', 'qa-triage.json');
  const triage = readJson(triageFile);
  const targets = targetsFrom(opts, triage);
  if (!targets.length) {
    console.log(opts.group ? `Group ${opts.group} not found. Run /qa triage first.` : 'No test given.');
    return 1;
  }
  const suite = opts.dir ? path.resolve(opts.dir) : findSuiteDir(root);
  if (!suite) {
    console.log(
      'No playwright.config found (repo root or two levels down). Re-run with --dir <suite folder>. For other runners, run your own command and paste the result.'
    );
    return 1;
  }
  const cli = playwrightCli(suite);
  const rel = path.relative(root, suite) || '.';
  const envSel = envSelection(root, opts.env);
  const guard = prodCheck(suiteTargets(suite), opts.target, envSel);
  if (!guard.ok) {
    console.log(
      `Refused: ${guard.why}. Re-runs can create test data, so production must be ruled out first. Point baseURL at a test environment (or set its env variable), state the test URL (\`/qa rerun … <test-url> yes\`), or name the test environment (\`/qa rerun … env=<name> yes\`).`
    );
    return 1;
  }
  console.log(
    `# QA rerun — ${opts.group ? `group ${opts.group}` : opts.test}\n\nSuite: ${rel} · ${targets.length} test(s) · ${opts.times} run(s) each · no retries${guard.note ? ` · ${guard.note}` : ''}\n`
  );
  if (!opts.apply) {
    for (const t of targets.slice(0, 10)) console.log(`- ${t.title}${t.file ? ` (${t.file})` : ''}`);
    if (targets.length > 10) console.log(`- … ${targets.length - 10} more`);
    const shown = argsFor(targets[0], opts.times)
      .map((a) => (/\s/.test(a) ? `"${a}"` : a))
      .join(' ');
    console.log(['', 'Command for each test:', '', '```', `npx playwright ${shown}`, '```', ''].join('\n'));
    console.log('Preview only. Nothing ran. Re-running may create test data on the test site.');
    if (!cli) {
      console.log('Note: @playwright/test is not installed in that folder — run your package install there first.');
    }
    return 0;
  }
  if (!cli) {
    console.log(
      `Inconclusive: @playwright/test is not installed for ${rel}. Run your package install there, then \`retry\`.`
    );
    return 1;
  }
  const rows = [];
  for (const t of targets) {
    const out = path.join(os.tmpdir(), `qa-rerun-${process.pid}-${rows.length}.json`);
    const r = spawnSync(process.execPath, [cli, ...argsFor(t, opts.times)], {
      cwd: suite,
      encoding: 'utf8',
      timeout: 540_000,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, ...(guard.env || {}), PLAYWRIGHT_JSON_OUTPUT_NAME: out, CI: process.env.CI || '' }
    });
    const data =
      readJson(out) ||
      (() => {
        try {
          return JSON.parse(r.stdout);
        } catch {
          return null;
        }
      })();
    try {
      fs.unlinkSync(out);
    } catch {
      /* none */
    }
    const results = data ? fromPlaywrightJson(data).filter((x) => sameTest(x, t)) : [];
    const v = verdict(results, t);
    if (!data && r.error) v.note = `run did not start: ${r.error.message}`;
    rows.push({ title: t.title, file: t.file, original: t.kind, runs: results.length, ...v });
  }
  console.log('| Test | Runs | Status | Note |\n|---|---|---|---|');
  for (const x of rows) {
    console.log(`| ${x.title.replace(/\|/g, '/').slice(0, 80)} | ${x.runs} | ${x.status} | ${x.note} |`);
  }
  const count = (s) => rows.filter((x) => x.status === s).length;
  const summary = {
    reproducible: count('Reproducible failure') + count('Reproducible — different error'),
    flaky: count('Intermittent / flaky'),
    notReproduced: count('Not reproduced'),
    environment: count('Environment-related'),
    inconclusive: count('Inconclusive')
  };
  fs.mkdirSync(path.dirname(triageFile), { recursive: true });
  fs.writeFileSync(
    path.join(lastRunDir(root), 'qa-rerun.json'),
    `${JSON.stringify({ at: new Date().toISOString(), group: opts.group, test: opts.test, times: opts.times, summary, rows }, null, 2)}\n`
  );
  if (triage && opts.group) {
    const g = triage.groups.find((x) => x.id === opts.group);
    g.rerun = { at: new Date().toISOString(), times: opts.times, summary };
    g.status =
      summary.reproducible === rows.length
        ? 'confirmed (re-run)'
        : summary.flaky
          ? 'intermittent (re-run)'
          : summary.notReproduced === rows.length
            ? 'not reproduced (re-run)'
            : 'mixed (re-run)';
    fs.writeFileSync(triageFile, `${JSON.stringify(triage, null, 2)}\n`);
  }
  console.log(
    `\nReproducible ${summary.reproducible} · flaky ${summary.flaky} · not reproduced ${summary.notReproduced} · environment ${summary.environment} · inconclusive ${summary.inconclusive}\n\nWhat next?`
  );
  const opts2 = [];
  const target = opts.group ? `group ${opts.group}` : `"${opts.test}"`;
  const defect = targets[0]?.kind === 'assertion — possible defect';
  if (summary.reproducible && defect) {
    opts2.push('raise a bug — the failure repeats and the expected value stays as it is');
    opts2.push(`\`/qa fix ${target}\` — only if the requirement really changed (a person confirms)`);
  } else if (summary.reproducible) opts2.push(`\`/qa fix ${target}\` — confirmed failure, fix the test-side cause`);
  if (summary.flaky || summary.notReproduced) {
    opts2.push('leave the flaky / not reproduced ones — report them, do not patch');
  }
  if (summary.environment) opts2.push('check the environment, then `retry`');
  opts2.push('`/qa triage` — back to the list');
  opts2.slice(0, 4).forEach((o, i) => console.log(`${i + 1}. ${o}`));
  return 0;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) process.exit(main());
