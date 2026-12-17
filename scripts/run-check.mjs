#!/usr/bin/env node
/**
 * /check — quality gate → mechanical review scan → test impact. No model.
 *
 *   node scripts/run-check.mjs                 run gate + review scan + summary
 *   node scripts/run-check.mjs --apply         same (kept for the "/check yes" wording; the scan JSON is always written)
 *   node scripts/run-check.mjs --base develop  compare with another base branch
 *   node scripts/run-check.mjs --waive-gate    continue after a failed gate (recorded in the output)
 *
 * The review scan is the code-review kit's code-review-scan.mjs (installed next to these scripts in
 * code-review/). The confirmed review and its PDF come from /pr-code-review and /review-report.
 * Stops when the gate fails (unless --waive-gate) and when the scan has a Critical hit.
 * Exit code: 0 pass, 1 gate failed, 2 Critical finding, 3 the scan failed.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';
import { defaultBase, gitRef, ticketKey } from './run-meta.mjs';
import { updateNotice } from './update-check.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const REVIEW_SCAN = path.join(here, '..', 'code-review', 'scripts', 'code-review-scan.mjs');
const SCAN_JSON = path.join('.cursor', 'last-run', 'code-review-scan.json');

export function parseArgs(argv) {
  const opts = { apply: false, base: null, waiveGate: false, help: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') opts.apply = true;
    else if (a === '--waive-gate') opts.waiveGate = true;
    else if (a === '--base') opts.base = argv[++i] || null;
    else if (a === '--help' || a === '-h') opts.help = true;
  }
  return opts;
}

function run(script, args) {
  const file = path.isAbsolute(script) ? script : path.join(here, script);
  const r = spawnSync(process.execPath, [file, ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 900_000,
    maxBuffer: 8 * 1024 * 1024
  });
  return { code: r.status === null ? 1 : r.status, out: `${r.stdout || ''}${r.stderr || ''}`.trim() };
}

function clip(text, max = 2500) {
  if (!text) return '(no output)';
  return text.length <= max ? text : `${text.slice(0, max)}\n… (truncated ${text.length - max} chars)`;
}

/** Severity counts from the scan the review step just wrote. */
export function readScanCounts(cwd = process.cwd()) {
  const file = path.join(cwd, '.cursor', 'last-run', 'code-review-scan.json');
  if (!fs.existsSync(file)) return null;
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    const m = doc.meta || {};
    const counts = {
      Critical: m.criticalCount || 0,
      High: m.highCount || 0,
      Medium: m.mediumCount || 0,
      Low: m.lowCount || 0
    };
    const score = m.score?.total ?? null;
    const merge = m.mergeHint?.mergeRecommendation || m.mergeHint?.recommendation || '';
    return { counts, score, target: m.score?.target ?? 85, merge };
  } catch {
    return null;
  }
}

function section(title, result) {
  console.log(`## ${title} — ${result.code === 0 ? 'pass' : 'fail'}`);
  console.log('');
  console.log(clip(result.out));
  console.log('');
}

const NOT_PRODUCT =
  /(^|\/)(tests?|__tests__|e2e|specs?|ui-tests|playwright|cypress|docs|\.cursor|\.claude|\.github|tools\/ai-kit)\/|\.(spec|test)\.[cm]?[jt]sx?$|_test\.(go|py)$|^test_.*\.py$|Tests?\.(java|cs)$|\.md$|(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i;

function gitLines(args) {
  const r = spawnSync('git', args, { cwd: process.cwd(), encoding: 'utf8' });
  return r.status === 0
    ? r.stdout
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean)
    : [];
}

/** Paths named in a plan file (backticked, with a folder or an extension). */
export function planPaths(text) {
  return [
    ...new Set(
      [...String(text).matchAll(/`([^`\s]+\/[^`\s]+|[^`\s/]+\.[A-Za-z]{1,5})`/g)].map((m) =>
        m[1].replace(/^\.\//, '').replace(/:\d+$/, '')
      )
    )
  ];
}

/**
 * Scope warning (never blocks): product files changed outside the plan, or any product file changed
 * when the ticket has only a test scope. Null when there is no plan / test-scope file.
 */
export function scopeCheck(changed, plan, testScopeOnly) {
  const product = changed.filter((f) => !NOT_PRODUCT.test(f.replace(/\\/g, '/')));
  if (testScopeOnly) {
    return product.length
      ? { ok: false, files: product, why: 'test-only task changed product code' }
      : { ok: true, files: [] };
  }
  if (!plan) return null;
  const inPlan = (f) => plan.some((p) => f === p || f.endsWith(`/${p}`) || p.endsWith(`/${f}`));
  const outside = product.filter((f) => !inPlan(f));
  return outside.length ? { ok: false, files: outside, why: 'outside the plan' } : { ok: true, files: [] };
}

function readScope(base) {
  const branch = gitLines(['rev-parse', '--abbrev-ref', 'HEAD'])[0] || '';
  const ticket = ticketKey(branch);
  if (!ticket) return null;
  const dir = path.join(process.cwd(), 'docs', 'reports');
  const planFile = path.join(dir, `${ticket}-plan.md`);
  const scopeFile = path.join(dir, `${ticket}-test-scope.md`);
  const plan = fs.existsSync(planFile) ? planPaths(fs.readFileSync(planFile, 'utf8')) : null;
  const testOnly = !plan && fs.existsSync(scopeFile);
  if (!plan && !testOnly) return null;
  const mb = gitLines(['merge-base', 'HEAD', gitRef(base || defaultBase())])[0];
  const changed = [
    ...new Set([
      ...(mb ? gitLines(['diff', '--name-only', `${mb}...HEAD`]) : []),
      ...gitLines(['diff', '--name-only']),
      ...gitLines(['diff', '--name-only', '--cached']),
      ...gitLines(['ls-files', '--others', '--exclude-standard'])
    ])
  ];
  return scopeCheck(changed, plan, testOnly);
}

/** Short impact line when shared test code (page objects, helpers, fixtures) changed; null otherwise. */
export function readImpact(result, cwd = process.cwd()) {
  if (!result || result.code !== 0) return null;
  try {
    const data = JSON.parse(fs.readFileSync(path.join(cwd, '.cursor', 'last-run', 'qa-impact.json'), 'utf8'));
    const rows = (data.rows || []).filter((r) => !/\.(spec|test)\.[cm]?[jt]sx?$/i.test(r.file) && r.specs.length);
    if (!rows.length) return null;
    const order = { High: 0, Medium: 1, Low: 2 };
    const risk = rows.reduce((a, r) => (order[r.risk] < order[a] ? r.risk : a), 'Low');
    const specs = new Set(rows.flatMap((r) => r.specs));
    const modules = new Set(rows.flatMap((r) => r.modules));
    return `${risk} · ${specs.size} spec(s) in ${modules.size} module(s) use the changed files — /qa impact for the list`;
  } catch {
    return null;
  }
}

function main() {
  const notice = updateNotice();
  if (notice) {
    console.log(`${notice}
`);
  }
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log('run-check.mjs [--apply] [--base <branch>] [--waive-gate]');
    process.exit(0);
  }
  const baseArgs = opts.base ? ['--base', opts.base] : [];
  console.log('# Check');
  console.log('');

  const gate = run('run-quality-gate.mjs', baseArgs);
  section('1. Quality gate', gate);
  if (gate.code !== 0 && !opts.waiveGate) {
    console.log('Stopped: the gate failed.');
    console.log('Next: /check address, or reply "continue anyway" and run /check yes with --waive-gate');
    process.exit(1);
  }
  if (gate.code !== 0) console.log('**Gate waived by the user — recorded.**\n');

  const scanBase = opts.base || gitRef(defaultBase());
  lastRunDir(process.cwd());
  const scan = run(REVIEW_SCAN, [
    '--repo',
    process.cwd(),
    '--local',
    '--base',
    scanBase,
    '--markdown',
    '--json-out',
    SCAN_JSON
  ]);
  section('2. Code review scan', scan);
  const review = readScanCounts();
  if (review && review.counts.Critical > 0) {
    console.log(`Stopped: ${review.counts.Critical} Critical hit(s) — DO NOT MERGE.`);
    console.log('Next: fix them (/check address), then /check again');
    process.exit(2);
  }

  const impact = readImpact(run('run-qa-impact.mjs', []));
  const scope = readScope(opts.base);

  console.log('| Step | Result |');
  console.log('|---|---|');
  console.log(`| Gate | ${gate.code === 0 ? 'pass' : 'waived'} |`);
  console.log(
    `| Review | ${review ? `scan score ${review.score ?? 'n/a'} / 100 (target ${review.target}) · Critical ${review.counts.Critical} · High ${review.counts.High}${review.merge ? ` · ${review.merge}` : ''} — unconfirmed hits; /pr-code-review confirms` : 'see above'} |`
  );
  if (impact) console.log(`| Test impact | ${impact} |`);
  if (scope) {
    console.log(
      `| Scope | ${scope.ok ? 'ok — only planned files changed' : `warning: ${scope.files.length} file(s) ${scope.why}: ${scope.files.slice(0, 5).join(', ')}${scope.files.length > 5 ? ' …' : ''}`} |`
    );
  }
  console.log('');
  console.log('_Source: terminal scripts (exit codes, not AI judgment)._');
  console.log('Next: /pr-code-review for the confirmed review (or /ship)');
  process.exit(scan.code === 0 ? 0 : 3);
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) main();
