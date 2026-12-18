#!/usr/bin/env node
/**
 * Validate and write a review findings JSON (from stdin or --in) into reports/review-reports/ only.
 * Used by the read-only pr-reviewer agent and CI, which have no file-editing tools.
 *
 *   node scripts/write-findings.mjs --out reports/review-reports/pr-4/pr-4-findings.json --scan <scan.json> <<'JSON'
 *   { "findings": [] }
 *   JSON
 *
 * Every finding is normalised (aliases such as issue → problem, file + line → location; missing fix gate derived from
 * severity) and validated. It refuses to write when a finding has no line number, no problem, no recommendation,
 * placeholder code instead of the real line, or a Critical / High without high confidence — fix those and run it again.
 * --allow-incomplete writes anyway (the report then marks the findings as incomplete). Refuses any path outside
 * <cwd>/reports/review-reports/.
 */

import fs from 'node:fs';
import path from 'node:path';
import { normalizeFinding, validateFinding, rangesFromScan } from './findings-schema.mjs';
import {
  resolveReportPath,
  resolveReportInput,
  isCentral,
  findGitRoot,
  tagFrom,
  centralReportsDir
} from './report-paths.mjs';
import { appendSuppressions, learnedSuppressionsFile } from './review-filters.mjs';
import { addCandidates } from './rule-candidates.mjs';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const next = process.argv[i + 1];
    args[a.slice(2)] = next && !next.startsWith('--') ? (i++, next) : true;
  }
}

const fail = (msg) => {
  console.error(`write-findings: ${msg}`);
  process.exit(1);
};

if (!args.out || args.out === true) fail('pass --out reports/review-reports/<tag>/<file>.json');
const gitRoot = findGitRoot();
let scan = null;
if (args.scan && args.scan !== true) {
  try {
    scan = JSON.parse(
      fs.readFileSync(
        resolveReportInput(String(args.scan), { repo: gitRoot, tag: tagFrom({ file: args.scan }) }),
        'utf8'
      )
    );
  } catch (e) {
    console.error(`write-findings: scan ${args.scan} not read (${e.message}) — line ranges not checked.`);
  }
}
const allowedRoot = path.resolve(process.cwd(), 'reports', 'review-reports');
// reports/review-reports/… (or any other path) maps to the central reports folder, into the current run.
const out = resolveReportPath(String(args.out), {
  repo: scan?.meta?.repo || gitRoot,
  tag: tagFrom({ pr: scan?.meta?.pr, file: args.out })
});
if (!out.startsWith(allowedRoot + path.sep) && !isCentral(out)) {
  fail(
    `refusing to write outside ${path.relative(process.cwd(), allowedRoot)}/ (or the central reports folder): ${args.out}`
  );
}
if (!/\.json$/i.test(out)) fail('output must be a .json file');

let text = '';
if (args.in && args.in !== true) {
  text = fs.readFileSync(resolveReportInput(String(args.in)), 'utf8');
} else {
  try {
    text = fs.readFileSync(0, 'utf8');
  } catch {
    fail('no JSON on stdin (or pass --in <file>)');
  }
}

let data;
try {
  data = JSON.parse(text);
} catch (e) {
  fail(`input is not valid JSON: ${e.message}`);
}
if (!data || typeof data !== 'object' || Array.isArray(data)) fail('findings JSON must be an object');
if (data.findings !== undefined && !Array.isArray(data.findings)) fail('"findings" must be an array');

const ranges = rangesFromScan(scan);

const problems = [];
const notes = [];
data.findings = (data.findings || []).map((raw, i) => {
  const f = normalizeFinding(raw);
  const v = validateFinding(f, { ranges });
  const where = f.location || f.rule || `#${i + 1}`;
  for (const e of v.errors) problems.push(`  [${i + 1}] ${where}: ${e}`);
  for (const w of v.warnings) notes.push(`  [${i + 1}] ${where}: ${w}`);
  return f;
});
if (!data.headCommit && scan?.meta?.head) data.headCommit = scan.meta.head;

if (notes.length) console.error(`write-findings: ${notes.length} warning(s):\n${notes.join('\n')}`);
if (problems.length && !args['allow-incomplete']) {
  fail(
    `${problems.length} problem(s) — fix the findings and run again (or confirm/omit them):\n${problems.join('\n')}`
  );
}
if (problems.length) {
  console.error(
    `write-findings: writing with ${problems.length} problem(s) (--allow-incomplete); the report marks them.`
  );
}

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(data, null, 2) + '\n', 'utf8');
console.log(out.replace(/\\/g, '/'));

// Learn from dismissals: scan hits the reviewer proved false (dismissedHits[].falsePositive) are not reported
// again on that exact line. Only with the central reports folder (outside the repo); --no-learn skips it.
const learn = (data.dismissedHits || []).filter(
  (h) => h && h.falsePositive === true && h.rule && (h.file || h.path) && h.reason
);
const learnRepo = scan?.meta?.repo || gitRoot;
if (learn.length && !args['no-learn'] && learnRepo) {
  if (centralReportsDir()) {
    const expires = new Date(Date.now() + 180 * 864e5).toISOString().slice(0, 10);
    const target = learnedSuppressionsFile(learnRepo);
    const { added } = appendSuppressions(
      target,
      learn.map((h) => ({
        rule: h.rule,
        path: h.file || h.path,
        contains: h.snippet || h.contains || '',
        reason: h.reason,
        expires: h.expires || expires
      })),
      { by: 'review' }
    );
    if (added) console.error(`write-findings: learned ${added} false positive(s) → ${target.replace(/\\/g, '/')}`);
  } else {
    console.error(
      `write-findings: ${learn.length} false positive(s) not recorded (no central reports folder). Record them for the team with: node scripts/dismiss-finding.mjs --from <findings.json> --shared`
    );
  }
}

// Rule candidates: lessons the reviewer found that no kit rule covers (suggestedKitRules / ruleCandidates).
// A note for /update-rules only — nothing becomes a rule without the user's yes.
const candidates = [...(data.ruleCandidates || []), ...(data.suggestedKitRules || [])];
if (candidates.length && !args['no-learn']) {
  try {
    const r = addCandidates(candidates, { source: 'kit-review', repo: learnRepo || '', pr: scan?.meta?.pr || '' });
    if (r.added || r.merged) {
      console.error(
        `write-findings: ${r.added} new rule candidate(s), ${r.merged} seen again — review them with /update-rules`
      );
    }
  } catch (e) {
    console.error(`write-findings: rule candidates not saved (${e.message})`);
  }
}
