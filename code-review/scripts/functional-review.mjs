#!/usr/bin/env node
/**
 * One command: functional-verification scan + MD / HTML / PDF report (no LLM).
 *
 *   node scripts/functional-review.mjs --repo <git-root>                 # uncommitted + untracked changes
 *   node scripts/functional-review.mjs --repo <git-root> --pr 11
 *   node scripts/functional-review.mjs --repo <git-root> --base main
 *   node scripts/functional-review.mjs --repo <git-root> --diff pr.diff
 *
 * Optional: --findings <findings.json>  reviewer-confirmed findings (from /verify-functional) instead of raw hits
 *           --out <path-without-ext>    default <repo>/reports/review-reports/functional-<tag>/functional-<tag>-review
 *           --title "..."  --pr-url <url>  --workspace <project-root>
 *
 * Writes <out>-scan.json (when it runs the scan), <out>.md, <out>.html, <out>.pdf.
 * Without --findings the report is "mechanical only" (unconfirmed hits).
 */

import { resolveReportPath, nextFreeBase } from './report-paths.mjs';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARGS = parseArgs(process.argv.slice(2));

const repoArg = ARGS.repo && ARGS.repo !== true ? String(ARGS.repo) : '.';
const repoDir = path.resolve(repoArg);
const mode = ARGS.pr
  ? ['--pr', String(ARGS.pr)]
  : ARGS.diff
    ? ['--diff', String(ARGS.diff)]
    : ARGS.base
      ? ['--base', String(ARGS.base)]
      : ['--local'];
const tag = ARGS.pr
  ? `pr-${String(ARGS.pr).match(/(\d+)\/?$/)?.[1] ?? String(ARGS.pr).replace(/\W+/g, '-')}`
  : ARGS.base
    ? `vs-${String(ARGS.base).replace(/\W+/g, '-')}`
    : 'local';
const outBase = nextFreeBase(
  resolveReportPath(
    ARGS.out && ARGS.out !== true
      ? String(ARGS.out)
      : // A PR shares reports/review-reports/pr-<n>/ with /pr-code-review, so neither run clears the other.
        path.join(repoDir, 'reports', 'review-reports', ARGS.pr ? tag : `functional-${tag}`, `functional-${tag}-review`)
  ),
  ['.pdf', '.html', '-pr-summary.md', '-scan.json']
);
const scanPath = `${outBase}-scan.json`;
fs.mkdirSync(path.dirname(outBase), { recursive: true });

const passThrough = ARGS.workspace && ARGS.workspace !== true ? ['--workspace', String(ARGS.workspace)] : [];

runNode(
  'code-review-scan.mjs',
  ['--repo', repoArg, ...mode, '--profile', 'functional', '--json-out', scanPath, ...passThrough],
  true
);
// The report step removes the scan JSON afterwards unless --keep-intermediate is passed.

const reportArgs = ['--scan', scanPath, '--out', outBase];
if (ARGS.findings && ARGS.findings !== true) reportArgs.push('--findings', String(ARGS.findings));
if (ARGS.title && ARGS.title !== true) reportArgs.push('--title', String(ARGS.title));
if (ARGS['pr-url'] && ARGS['pr-url'] !== true) reportArgs.push('--pr-url', String(ARGS['pr-url']));
if (ARGS['keep-intermediate']) reportArgs.push('--keep-intermediate');
runNode('code-review-report.mjs', reportArgs, false);

function runNode(script, args, quiet) {
  const r = spawnSync(process.execPath, [path.join(__dirname, script), ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: quiet ? ['ignore', 'ignore', 'inherit'] : 'inherit'
  });
  if (r.status !== 0) {
    console.error(`${script} failed (exit ${r.status}).`);
    process.exit(r.status || 1);
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}
