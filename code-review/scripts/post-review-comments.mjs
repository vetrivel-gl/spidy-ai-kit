#!/usr/bin/env node
/**
 * Post confirmed findings as inline PR review comments (one GitHub review, event COMMENT), like Copilot / CodeAnt.
 *
 *   node scripts/post-review-comments.mjs --pr <n> --findings reports/review-reports/pr-<n>/pr-<n>-findings.json \
 *        --scan reports/review-reports/pr-<n>/pr-<n>-scan.json [--min-severity Medium] [--max 30] [--dry-run]
 *
 * - Needs `gh` authenticated (GH_TOKEN in CI). Uses the head commit from the findings / scan JSON.
 * - Comments only on lines inside the scan's addedLineRanges (GitHub rejects other lines).
 * - Skips a finding that already has a kit comment on the same path + line + rule (re-runs do not duplicate).
 * - Findings without a usable line are listed in the review body instead.
 * - A finding whose suggestedChange replaces its Current code lines is posted as a GitHub ```suggestion block, so the
 *   author applies it with one click ("Commit suggestion"). Skip with --no-suggestions or "suggestion": false on the finding.
 */

import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolveReportInput } from './report-paths.mjs';

const ARGS = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const n = process.argv[i + 1];
    ARGS[a.slice(2)] = n && !n.startsWith('--') ? (i++, n) : true;
  }
}
const fail = (m) => {
  console.error(`post-review-comments: ${m}`);
  process.exit(1);
};
if (!ARGS.pr || !ARGS.findings) fail('pass --pr <n> --findings <findings.json> [--scan <scan.json>]');

const read = (p) => JSON.parse(fs.readFileSync(resolveReportInput(String(p)), 'utf8'));
const findingsDoc = read(ARGS.findings);
const scan = ARGS.scan && fs.existsSync(resolveReportInput(String(ARGS.scan))) ? read(ARGS.scan) : null;
const head = findingsDoc.headCommit || scan?.meta?.head;
if (!head) fail('no head commit in findings (headCommit) or scan (meta.head)');

const RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 };
const minRank = RANK[String(ARGS['min-severity'] || 'Medium')] ?? 2;
const max = Number(ARGS.max) || 30;
const MARK = '<!-- code-review-kit -->';

const ranges = new Map();
for (const f of scan?.reviewIndex || []) ranges.set(f.path, f.addedLineRanges || []);
const inRange = (p, line) => {
  const r = ranges.get(p);
  if (!r) return !scan; // without a scan, trust the finding
  return r.some((x) =>
    Array.isArray(x)
      ? line >= x[0] && line <= x[1]
      : typeof x === 'string'
        ? (([a, b]) => line >= a && line <= (b ?? a))(x.split('-').map(Number))
        : line === x
  );
};

const gh = (args, input) => {
  const r = spawnSync('gh', args, { encoding: 'utf8', input, maxBuffer: 50 * 1024 * 1024 });
  return { ok: r.status === 0, out: r.stdout || '', err: r.stderr || '' };
};
const repoSlug = (() => {
  const r = gh(['repo', 'view', '--json', 'nameWithOwner', '-q', '.nameWithOwner']);
  return r.ok ? r.out.trim() : null;
})();
if (!repoSlug && !ARGS['dry-run']) fail('cannot resolve the GitHub repo (gh repo view)');

const existing = new Set();
if (!ARGS['dry-run']) {
  const r = gh([
    'api',
    '--paginate',
    `repos/${repoSlug}/pulls/${ARGS.pr}/comments`,
    '-q',
    '.[] | [.path, (.line // .original_line), .body] | @json'
  ]);
  for (const l of r.out.split('\n').filter(Boolean)) {
    try {
      const [p, line, body] = JSON.parse(l);
      const rule = /\*\*Rule:\*\* `([^`]+)`/.exec(body || '')?.[1];
      if (String(body).includes(MARK)) existing.add(`${p}:${line}:${rule}`);
    } catch {
      /* ignore */
    }
  }
}

/**
 * A one-click suggestion replaces the commented lines, so only offer it when suggestedChange is the replacement for
 * the Current code: the lines it covers (location range, or as many lines as currentCode) must all be changed lines.
 */
function suggestionFor(f, file, start, endFromLocation) {
  if (ARGS['no-suggestions'] || f.suggestion === false || !f.suggestedChange || !f.currentCode) return null;
  const curLines = String(f.currentCode).replace(/\r/g, '').replace(/\n+$/, '').split('\n');
  if (curLines.some((l) => /^\s*(?:\/\/|#)\s*(?:\.\.\.|…)\s*$/.test(l) || /^\s*(?:\.\.\.|…)\s*$/.test(l))) return null; // elided code
  const end = endFromLocation || start + curLines.length - 1;
  if (end < start || end - start > 15) return null;
  for (let l = start; l <= end; l++) if (!inRange(file, l)) return null;
  return { start, end };
}

const comments = [];
const bodyOnly = [];
for (const f of findingsDoc.findings || []) {
  if ((RANK[f.severity] ?? 3) > minRank) continue;
  const m = /^(.+?):(\d+)(?:-(\d+))?$/.exec(String(f.location || ''));
  const sug = m ? suggestionFor(f, m[1], Number(m[2]), m[3] ? Number(m[3]) : null) : null;
  const text = [
    `${MARK}`,
    `**[${f.severity}][${String(f.fixGate || '').replace(/^./, (c) => c.toUpperCase())}] ${f.title || f.rule}**`,
    `**Rule:** \`${f.rule}\``,
    '',
    f.problem || '',
    f.whyItMatters ? `\n_Why it matters:_ ${f.whyItMatters}` : '',
    f.recommendation ? `\n**Fix:** ${f.recommendation}` : '',
    sug
      ? `\n\`\`\`suggestion\n${f.suggestedChange}\n\`\`\`\n_Click **Commit suggestion** to apply this fix._`
      : f.suggestedChange
        ? `\n\`\`\`\n${f.suggestedChange}\n\`\`\``
        : '',
    f.reference ? `\nReference: ${f.reference}` : ''
  ].join('\n');
  if (!m || !inRange(m[1], Number(m[2]))) {
    bodyOnly.push(`- **${f.severity}** \`${f.location || 'n/a'}\` — ${f.title || f.rule}`);
    continue;
  }
  if (existing.has(`${m[1]}:${m[2]}:${f.rule}`)) continue;
  comments.push(
    sug && sug.end > sug.start
      ? { path: m[1], start_line: sug.start, line: sug.end, start_side: 'RIGHT', side: 'RIGHT', body: text }
      : { path: m[1], line: Number(m[2]), side: 'RIGHT', body: text }
  );
  if (comments.length >= max) break;
}

const body = [
  MARK,
  `**Code-review kit** — ${findingsDoc.mergeRecommendation || ''} · score ${findingsDoc.score?.total ?? '—'}/100 · ${comments.length} inline comment(s).`,
  bodyOnly.length ? `\nFindings without an inline position:\n${bodyOnly.join('\n')}` : ''
].join('\n');

if (ARGS['dry-run']) {
  console.log(JSON.stringify({ commit_id: head, event: 'COMMENT', body, comments }, null, 2));
  process.exit(0);
}
if (!comments.length && !bodyOnly.length) {
  console.log('No new inline comments to post.');
  process.exit(0);
}
const payload = JSON.stringify({ commit_id: head, event: 'COMMENT', body, comments });
const r = gh(['api', '-X', 'POST', `repos/${repoSlug}/pulls/${ARGS.pr}/reviews`, '--input', '-'], payload);
if (!r.ok) fail(`GitHub rejected the review: ${r.err.slice(0, 400)}`);
console.log(`Posted review with ${comments.length} inline comment(s).`);
