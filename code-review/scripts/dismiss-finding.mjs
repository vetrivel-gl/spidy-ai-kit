#!/usr/bin/env node
/**
 * Record a false positive so the scan stops reporting it ("learn from dismissals").
 *
 *   node scripts/dismiss-finding.mjs --rule <id|glob> --path <file|glob> --reason "<why it is not a problem>"
 *        [--contains "<text on the line>"] [--days 180 | --expires YYYY-MM-DD] [--owner <name>] [--shared] [--repo <git-root>]
 *   node scripts/dismiss-finding.mjs --from <findings.json> [--repo <git-root>]
 *        (records every `dismissedHits` entry marked "falsePositive": true)
 *
 * Where it is saved:
 *   - central reports folder set (install.mjs --global): <reportsDir>/<repo>/learned-suppressions.yml — outside the repo,
 *     nothing to commit. Read by the next scan of that repo.
 *   - --shared, or no central folder: <repo>/.review/suppressions.yml — commit it so the whole team gets it.
 * Every entry needs a reason and expires (default 180 days), so a dismissal is checked again later.
 */

import fs from 'node:fs';
import path from 'node:path';
import { appendSuppressions, learnedSuppressionsFile } from './review-filters.mjs';
import { findGitRoot, resolveReportInput } from './report-paths.mjs';

const ARGS = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) continue;
  const n = process.argv[i + 1];
  ARGS[a.slice(2)] = n !== undefined && !n.startsWith('--') ? (i++, n) : true;
}
const fail = (m) => {
  console.error(`dismiss-finding: ${m}`);
  process.exit(1);
};
const str = (v) => (v && v !== true ? String(v) : '');

const repo = path.resolve(str(ARGS.repo) || findGitRoot() || process.cwd());
const days = Number(ARGS.days) || 180;
const expires = str(ARGS.expires) || new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
if (!/^\d{4}-\d{2}-\d{2}$/.test(expires)) fail('--expires must be YYYY-MM-DD');

const entries = [];
if (ARGS.from) {
  const file = resolveReportInput(str(ARGS.from), { repo });
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    fail(`cannot read ${ARGS.from}: ${e.message}`);
  }
  for (const h of doc.dismissedHits || []) {
    if (h.falsePositive !== true) continue;
    if (!h.rule || !(h.file || h.path) || !h.reason) {
      console.error(
        `dismiss-finding: skipped a dismissed hit without rule, file or reason: ${JSON.stringify(h).slice(0, 120)}`
      );
      continue;
    }
    entries.push({
      rule: h.rule,
      path: h.file || h.path,
      contains: h.snippet || h.contains || '',
      reason: h.reason,
      owner: h.owner || str(ARGS.owner),
      expires: h.expires || expires
    });
  }
  if (!entries.length) {
    console.log('No dismissed hits marked "falsePositive": true — nothing recorded.');
    process.exit(0);
  }
} else {
  if (!str(ARGS.rule) || !str(ARGS.path) || !str(ARGS.reason)) {
    fail('pass --rule <id> --path <file|glob> --reason "<why>" (or --from <findings.json>)');
  }
  entries.push({
    rule: str(ARGS.rule),
    path: str(ARGS.path),
    contains: str(ARGS.contains),
    reason: str(ARGS.reason),
    owner: str(ARGS.owner),
    expires
  });
}

const target = learnedSuppressionsFile(repo, { shared: Boolean(ARGS.shared) });
const { added, skipped } = appendSuppressions(target, entries, { by: 'dismiss-finding' });
console.log(
  `${added} dismissal(s) recorded${skipped ? `, ${skipped} already there` : ''} → ${target.replace(/\\/g, '/')}`
);
console.log(
  `They expire on ${expires} (or their own date); the next scan of ${path.basename(repo)} stops reporting them.`
);
