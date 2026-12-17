#!/usr/bin/env node
/**
 * /qa report — QA report from the last script runs. No model.
 *
 *   node <ai-kit>/scripts/run-qa-report.mjs                 short chat table
 *   node <ai-kit>/scripts/run-qa-report.mjs --pdf           write docs/reports/<TICKET>-qa-report.md + PDF
 *   node <ai-kit>/scripts/run-qa-report.mjs --ticket ATS-1  ticket key (default: from the branch name)
 *
 * Reads only what scripts wrote: .cursor/last-run/{tests,affected,cd,code-review-scan}.json and
 * docs/reports/<TICKET>-test-scope.md. A missing run stays "not run" — nothing is estimated.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ticketKey } from './run-meta.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

export function parseArgs(argv) {
  const opts = { pdf: false, ticket: null, help: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--pdf') opts.pdf = true;
    else if (a === '--ticket') opts.ticket = argv[++i] || null;
    else if (a === '--help' || a === '-h') opts.help = true;
  }
  return opts;
}

export function ticketFromBranch(branch) {
  return ticketKey(branch);
}

function branchName() {
  const r = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: process.cwd(), encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : '';
}

function readJson(rel) {
  const file = path.join(process.cwd(), rel);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function buildRows(last) {
  const rows = [];
  const { tests } = last;
  rows.push([
    'New / changed tests',
    tests ? (tests.code === 0 ? 'pass' : 'fail') : 'not run',
    tests ? `\`${tests.command}\` · ${tests.files?.length || 0} files · ${tests.ms}ms` : '—'
  ]);
  const reg = last.regression;
  rows.push([
    'Affected existing tests',
    reg?.ran ? (reg.code === 0 ? 'pass' : 'fail') : 'not run',
    reg
      ? `${reg.selected?.length || 0} tests selected${reg.uncovered?.length ? ` · ${reg.uncovered.length} changed files with no test` : ''}`
      : '—'
  ]);
  const { cd } = last;
  if (cd?.ran) {
    for (const r of cd.results || []) {
      rows.push([`CD · ${r.id}`, r.code === 0 ? 'pass' : 'fail', `${cd.env} · ${r.ms}ms`]);
    }
  } else {
    rows.push(['CD (post-deploy)', 'not run', '—']);
  }
  const { scan } = last;
  if (scan) {
    const auto = (scan.checklist || []).filter(
      (c) => /Automation|API testing/.test(c.area) && /fail|❌/i.test(String(c.result))
    );
    rows.push([
      'Review — test checks',
      auto.length ? 'findings' : 'clean',
      auto.length ? auto.map((c) => c.item).join('; ') : 'weak, skipped, sleep, pause, URL credentials'
    ]);
  }
  return rows;
}

/**
 * Suite-maintenance part of the report — only when those scripts ran (preflight, triage, rerun, impact,
 * fix previews). Empty otherwise, so a ticket-only report is unchanged.
 */
export function buildMaintenance(last, fixPreviews = []) {
  const rows = [];
  const md = [];
  const pre = last.preflight;
  if (pre) {
    const missing = (pre.rows || []).filter((r) => r.result === 'missing');
    rows.push([
      'Prerequisites',
      missing.length ? 'missing' : 'ok',
      missing.length ? missing.map((r) => r.check).join('; ') : `${(pre.rows || []).length} checks`
    ]);
  }
  const tri = last.triage;
  if (tri) {
    const c = tri.counts || {};
    rows.push([
      'Run report (triage)',
      c.failed ? 'fail' : c.flaky ? 'findings' : 'clean',
      `${tri.report} · ${c.total} tests · ${c.failed} failed · ${c.flaky} flaky · ${(tri.groups || []).length} groups`
    ]);
    md.push(
      '## Execution summary',
      '',
      `Report \`${tri.report}\` · total ${c.total} · passed ${c.passed} · failed ${c.failed} · flaky ${c.flaky} · skipped ${c.skipped}${tri.passRate === null || tri.passRate === undefined ? '' : ` · pass rate ${tri.passRate}%`}`,
      ''
    );
    md.push(
      '## Failure groups (prioritised)',
      '',
      '| # | Type | Tests | Modules | Confidence | Priority | Status | Error | Where |',
      '|---|---|---|---|---|---|---|---|---|'
    );
    for (const g of (tri.groups || []).slice(0, 25)) {
      md.push(
        `| ${g.id} | ${g.kind} | ${g.tests.length} | ${(g.modules || []).join(', ')} | ${g.confidence || '—'} | ${g.priority || '—'} | ${g.status || 'suspected'} | ${String(
          (g.locator ? `${g.locator} — ` : '') + (g.error || '')
        )
          .replace(/\|/g, '/')
          .slice(0, 120)} | ${g.where || '—'} |`
      );
    }
    md.push(
      '',
      '"suspected" = grouped from the report only; "confirmed (re-run)" = the failure repeated with no retries.',
      ''
    );
  }
  const rr = last.rerun;
  if (rr) {
    const sm = rr.summary || {};
    rows.push([
      'Re-run verification',
      sm.reproducible ? 'reproducible' : sm.flaky ? 'flaky' : 'not reproduced',
      `${rr.group ? `group ${rr.group}` : rr.test} · ${rr.times}× each · reproducible ${sm.reproducible} · flaky ${sm.flaky} · not reproduced ${sm.notReproduced} · environment ${sm.environment} · inconclusive ${sm.inconclusive}`
    ]);
    md.push(
      '## Verification (before → after re-run)',
      '',
      '| Test | Before | After (re-run) | Note |',
      '|---|---|---|---|'
    );
    for (const r of rr.rows || []) {
      md.push(
        `| ${String(r.title).replace(/\|/g, '/')} | failed${r.original ? ` (${r.original})` : ''} | ${r.status} | ${r.note} |`
      );
    }
    md.push('');
  }
  const imp = last.impact;
  if (imp && (imp.rows || []).length) {
    const order = { High: 0, Medium: 1, Low: 2 };
    const risk = imp.rows.reduce((a, r) => (order[r.risk] < order[a] ? r.risk : a), 'Low');
    const specs = new Set(imp.rows.flatMap((r) => r.specs));
    rows.push(['Change impact', risk, `${imp.rows.length} changed file(s) · ${specs.size} spec(s) to re-run`]);
    md.push('## Regression impact', '', '| Changed file | Specs | Modules | Risk |', '|---|---|---|---|');
    for (const r of imp.rows) {
      md.push(
        `| ${r.file} | ${r.specs.length} | ${(r.modules || []).join(', ') || '—'} | ${r.risk}${r.shared ? ' (shared)' : ''} |`
      );
    }
    md.push('');
  }
  if (fixPreviews.length) {
    md.push('## Proposed / applied fixes', '', ...fixPreviews.map((f) => `- \`${f}\``), '');
  }
  return { rows, md };
}

function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log('run-qa-report.mjs [--ticket <KEY>] [--pdf]');
    process.exit(0);
  }
  const ticket = opts.ticket || ticketFromBranch(branchName()) || 'qa';
  const last = {
    tests: readJson('.cursor/last-run/tests.json'),
    regression: readJson('.cursor/last-run/affected.json'),
    cd: readJson('.cursor/last-run/cd.json'),
    scan: readJson('.cursor/last-run/code-review-scan.json'),
    preflight: readJson('.cursor/last-run/qa-preflight.json'),
    triage: readJson('.cursor/last-run/qa-triage.json'),
    rerun: readJson('.cursor/last-run/qa-rerun.json'),
    impact: readJson('.cursor/last-run/qa-impact.json')
  };
  const reportsDir = path.join(process.cwd(), 'docs', 'reports');
  const fixPreviews = fs.existsSync(reportsDir)
    ? fs
        .readdirSync(reportsDir)
        .filter((f) => /^qa-fix-.*-preview\.md$/.test(f))
        .map((f) => `docs/reports/${f}`)
    : [];
  const maint = buildMaintenance(last, fixPreviews);
  const scopeRel = `docs/reports/${ticket}-test-scope.md`;
  const scope = fs.existsSync(path.join(process.cwd(), scopeRel))
    ? fs.readFileSync(path.join(process.cwd(), scopeRel), 'utf8').trim()
    : null;
  const rows = [...buildRows(last), ...maint.rows];
  const failed = rows.filter((r) => r[1] === 'fail').length;

  const table = ['| Layer | Result | Evidence |', '|---|---|---|', ...rows.map((r) => `| ${r.join(' | ')} |`)].join(
    '\n'
  );
  console.log(`# QA report — ${ticket}`);
  console.log('');
  console.log(table);
  console.log('');
  console.log(
    `Overall: **${failed ? `${failed} failing` : rows.some((r) => r[1] === 'pass') ? 'pass' : maint.rows.length ? 'suite checks recorded — see the rows above' : 'nothing run yet'}**`
  );

  if (!opts.pdf) {
    console.log('');
    console.log('Reply `/qa report yes` to write the PDF.');
    process.exit(0);
  }
  const md = [
    `# QA report — ${ticket}`,
    '',
    `Generated ${new Date().toISOString()} from script runs only. "not run" means no run was recorded.`,
    '',
    '## Results',
    '',
    table,
    '',
    ...maint.md,
    '## Scope and test cases',
    '',
    scope || `_No ${scopeRel}. Run /qa ${ticket} to create it._`,
    '',
    '## Failures',
    '',
    failed
      ? rows
          .filter((r) => r[1] === 'fail')
          .map((r) => `- ${r[0]}: ${r[2]}`)
          .join('\n')
      : 'None recorded.',
    '',
    '## Not covered',
    '',
    last.regression?.uncovered?.length
      ? last.regression.uncovered.map((f) => `- ${f}`).join('\n')
      : 'No gaps recorded.',
    '',
    'Manual and exploratory QA are still required.',
    ''
  ].join('\n');
  const dir = path.join(process.cwd(), 'docs', 'reports');
  fs.mkdirSync(dir, { recursive: true });
  const rel = `docs/reports/${ticket}-qa-report.md`;
  fs.writeFileSync(path.join(process.cwd(), rel), md);
  console.log('');
  console.log(`Wrote ${rel}`);
  const r = spawnSync(process.execPath, [path.join(here, 'md-to-pdf.mjs'), rel], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 180_000
  });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  if (out) console.log(out);
  if (r.status !== 0) console.log(`Markdown saved at ${rel}. PDF was not written.`);
  process.exit(0);
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) main();
