#!/usr/bin/env node
/**
 * Terminal-first test runner — execute real test command; print output for chat.
 *
 * Usage:
 *   node <ai-kit>/scripts/run-tests.mjs
 *   node <ai-kit>/scripts/run-tests.mjs --files src/foo.test.ts src/bar.test.ts
 *   node <ai-kit>/scripts/run-tests.mjs --script test:unit
 *   node <ai-kit>/scripts/run-tests.mjs --script test:smoke --env https://qa.example.test --ci
 *
 * Prefer this after /generate-*-tests instead of asking the model to "remember" results.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';
import { runMeta } from './run-meta.mjs';

function parseArgs(argv) {
  const opts = { files: [], script: null, help: false, timeoutMs: 600_000, env: null, ci: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--script') opts.script = argv[++i];
    else if (a === '--timeout-ms') opts.timeoutMs = Number(argv[++i]) || opts.timeoutMs;
    else if (a === '--env') opts.env = argv[++i] || null;
    else if (a === '--ci') opts.ci = true;
    else if (a === '--files') {
      while (argv[i + 1] && !argv[i + 1].startsWith('--')) opts.files.push(argv[++i]);
    } else if (!a.startsWith('-')) opts.files.push(a);
  }
  return opts;
}

function detectPm(root) {
  if (fs.existsSync(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(root, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(root, 'package-lock.json'))) return 'npm';
  if (fs.existsSync(path.join(root, 'package.json'))) return 'npm';
  return null;
}

function readPkg(root) {
  const p = path.join(root, 'package.json');
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

function clip(text, max = 4000) {
  if (!text) return '(no output)';
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… (truncated ${text.length - max} chars)`;
}

/** Best-effort persist so `address` can read this run without a chat re-paste. */
function persistLastRun(entry) {
  try {
    const dir = lastRunDir(process.cwd());
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${entry.check}.json`), JSON.stringify({ ...entry, ...runMeta() }, null, 2));
  } catch {
    // never fail the real run because logging failed
  }
}

const UI_SUITE = /\b(playwright\s+test|cypress\s+run|wdio)\b/;
const ODD_MODE = /--last-failed|merge-reports|show-report|codegen|--ui\b|--debug\b/;
const PROD_ASSIGN =
  /\b(ENV|ENVIRONMENT|TEST_ENV|TARGET_ENV|APP_ENV|STAGE|TEST_ENVIRONMENT)=(prod|production|prd|live)\b/i;

/** No `test` script: a test repo's own suite script (test:e2e, e2e, else the first plain `playwright test` one). */
export function suiteScript(scripts) {
  const ok = (name) => UI_SUITE.test(String(scripts[name] || '')) && !ODD_MODE.test(String(scripts[name]));
  return ['test:e2e', 'e2e'].find(ok) || Object.keys(scripts).find(ok) || null;
}

const ENV_ASSIGN = /\b(ENV|ENVIRONMENT|TEST_ENV|TARGET_ENV|APP_ENV|STAGE|TEST_ENVIRONMENT)=([\w.-]+)/i;

/**
 * A UI suite runs against a test environment only (same rule as /qa rerun). Checks the script that will run:
 * its own `ENVIRONMENT=…` wins, else the repo's test-script value, which is then passed to the run.
 * Cypress / WebdriverIO configs are not read, so those need a stated test URL (--env).
 * Returns { ok, why } or { ok, env } — `env` must reach the child process.
 */
export async function uiSuiteGuard(root, command, envUrl, env = process.env) {
  if (!UI_SUITE.test(String(command))) return { ok: true };
  if (PROD_ASSIGN.test(String(command))) return { ok: false, why: 'the script selects production' };
  const { findSuiteDir, suiteTargets, envSelection, prodCheck } = await import('./run-qa-rerun.mjs');
  const m = String(command).match(ENV_ASSIGN);
  const own = m ? { name: m[1], value: m[2], script: 'this script' } : null;
  const suite = /playwright\s+test/.test(String(command)) ? findSuiteDir(root) : null;
  if (!suite) {
    if (!envUrl) return { ok: false, why: "this suite's target cannot be verified (no Playwright config read)" };
    return prodCheck({ urls: [], unresolved: [], found: true }, envUrl, own, env);
  }
  return prodCheck(suiteTargets(suite, env), envUrl, own || (envUrl ? null : envSelection(root, null, env)), env);
}

/** Kept for callers that only need the reason: null when the run may go ahead. */
export async function uiSuiteRefusal(root, command, envUrl, env = process.env) {
  const g = await uiSuiteGuard(root, command, envUrl, env);
  return g.ok ? null : g.why;
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log(`run-tests.mjs

  --script <name>     package.json script (default: test)
  --files <paths...>  pass paths after -- (vitest/jest style)
  --timeout-ms <n>
  --env <url>         run against a test environment (sets BASE_URL, API_BASE_URL, TEST_BASE_URL, PLAYWRIGHT_BASE_URL)
  --ci                set CI=true (headless, no watch)
`);
    process.exit(0);
  }

  const root = process.cwd();
  const pm = detectPm(root);
  const pkg = readPkg(root);
  if (!opts.script) opts.script = pkg?.scripts?.test ? 'test' : (pkg?.scripts && suiteScript(pkg.scripts)) || 'test';
  if (!pm || !pkg?.scripts?.[opts.script]) {
    console.log(`# Tests\n\nNo script \`${opts.script}\` in package.json (pm=${pm}).\n`);
    process.exit(1);
  }

  const guard = await uiSuiteGuard(root, pkg.scripts[opts.script], opts.env);
  if (!guard.ok) {
    const refused = guard.why;
    console.log(
      `# Tests\n\nRefused: ${refused}. UI suites run against a test environment only. Pass one with \`--env <test-url>\`, or name it: \`/qa rerun … env=<name>\`.\n`
    );
    process.exit(1);
  }

  let cmd;
  let args;
  if (pm === 'yarn') {
    cmd = 'yarn';
    args = [opts.script, ...opts.files];
  } else if (pm === 'pnpm') {
    cmd = 'pnpm';
    args = ['run', opts.script, ...(opts.files.length ? ['--', ...opts.files] : [])];
  } else {
    cmd = 'npm';
    args = ['run', opts.script, ...(opts.files.length ? ['--', ...opts.files] : [])];
  }

  const started = Date.now();
  const r = spawnSync(cmd, args, {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: opts.timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    env: {
      ...process.env,
      ...(guard.env || {}),
      ...(opts.ci || opts.env ? { CI: 'true' } : {}),
      ...(opts.env
        ? { BASE_URL: opts.env, API_BASE_URL: opts.env, TEST_BASE_URL: opts.env, PLAYWRIGHT_BASE_URL: opts.env }
        : {})
    }
  });
  const code = r.status === null ? 1 : r.status;
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  const ms = Date.now() - started;

  persistLastRun({
    check: 'tests',
    command: [cmd, ...args].join(' '),
    code,
    ms,
    ts: new Date().toISOString(),
    files: opts.files,
    output: clip(out, 20000)
  });

  console.log('# Tests');
  console.log('');
  console.log('| Field | Value |');
  console.log('|-------|-------|');
  console.log(`| Command | \`${[cmd, ...args].join(' ')}\` |`);
  console.log(`| Exit | **${code}** |`);
  console.log(`| Duration | ${ms}ms |`);
  console.log(`| Files | ${opts.files.length ? opts.files.map((f) => `\`${f}\``).join(', ') : '(script default)'} |`);
  console.log(`| Result | **${code === 0 ? 'pass' : 'fail'}** |`);
  console.log('');
  console.log('## Output');
  console.log('');
  console.log('```');
  console.log(clip(out));
  console.log('```');
  console.log('');
  console.log('_Source: terminal `node <ai-kit>/scripts/run-tests.mjs` (exit code, not AI judgment)._');

  process.exit(code === 0 ? 0 : 1);
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) main();
