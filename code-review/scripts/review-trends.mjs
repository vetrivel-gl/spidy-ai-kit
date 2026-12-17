#!/usr/bin/env node
/**
 * Review trends across repos from reports/review-history.jsonl (one line per report, written by code-review-report.mjs).
 *
 *   node scripts/review-trends.mjs --root C:\work            # every repo under the folder (depth 2)
 *   node scripts/review-trends.mjs --root . --days 90 --out reports/review-trends.md
 *
 * Prints a markdown summary: per repo — reviews, average / latest score, Critical / High totals, top rules;
 * and the most frequent rules overall (candidates for a fix campaign, a better rule, or an overlay).
 */

import fs from 'node:fs';
import path from 'node:path';
import { centralReportsDir } from './report-paths.mjs';

const ARGS = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const n = process.argv[i + 1];
    ARGS[a.slice(2)] = n && !n.startsWith('--') ? (i++, n) : true;
  }
}
const root = path.resolve(String(ARGS.root || '.'));
const days = Number(ARGS.days) || 0;
const since = days ? Date.now() - days * 86_400_000 : 0;

const files = [];
const visit = (dir, depth) => {
  const f = path.join(dir, 'reports', 'review-history.jsonl');
  if (fs.existsSync(f)) files.push(f);
  if (depth >= 2) return;
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.') || ['node_modules', 'reports', 'vendor', 'dist'].includes(e.name)) {
      continue;
    }
    visit(path.join(dir, e.name), depth + 1);
  }
};
visit(root, 0);
// Central reports folder (install.mjs --global) and a root that is itself a reports folder.
for (const f of [
  path.join(root, 'review-history.jsonl'),
  centralReportsDir() && path.join(centralReportsDir(), 'review-history.jsonl')
]) {
  if (f && fs.existsSync(f) && !files.includes(f)) files.push(f);
}

const rows = [];
for (const f of files) {
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const e = JSON.parse(line);
      if (!since || Date.parse(e.at) >= since) rows.push(e);
    } catch {
      /* skip bad line */
    }
  }
}

const out = [];
out.push(
  '# Code review trends',
  '',
  `Root: \`${root}\` · history files: ${files.length} · reviews: ${rows.length}${days ? ` · last ${days} days` : ''}`,
  ''
);
if (!rows.length) {
  out.push(
    '_No review history yet. Reports written by code-review-report.mjs add one line each to reports/review-history.jsonl._'
  );
} else {
  const byRepo = new Map();
  for (const r of rows) {
    const list = byRepo.get(r.repo) || [];
    list.push(r);
    byRepo.set(r.repo, list);
  }
  out.push(
    '| Repo | Reviews | Avg score | Latest score | Latest merge | Critical | High | Top rules |',
    '|:--|--:|--:|--:|:--|--:|--:|:--|'
  );
  for (const [repo, list] of [...byRepo.entries()].sort()) {
    list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const scores = list.map((r) => r.score).filter((n) => Number.isFinite(n));
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : '—';
    const latest = list[list.length - 1];
    const sum = (k) => list.reduce((n, r) => n + (r.counts?.[k] || 0), 0);
    const rules = new Map();
    for (const r of list) for (const t of r.topRules || []) rules.set(t.rule, (rules.get(t.rule) || 0) + t.n);
    const top = [...rules.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([r, n]) => `${r} ×${n}`)
      .join(', ');
    out.push(
      `| ${repo} | ${list.length} | ${avg} | ${latest.score ?? '—'} | ${latest.merge || '—'} | ${sum('Critical')} | ${sum('High')} | ${top || '—'} |`
    );
  }
  const all = new Map();
  for (const r of rows) for (const t of r.topRules || []) all.set(t.rule, (all.get(t.rule) || 0) + t.n);
  out.push('', '## Most frequent rules', '', '| Rule | Findings |', '|:--|--:|');
  for (const [rule, n] of [...all.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)) {
    out.push(`| \`${rule}\` | ${n} |`);
  }
  out.push(
    '',
    '_A rule that keeps coming back is a candidate for a fix campaign, a shared helper, or a team overlay._'
  );
}

const md = out.join('\n') + '\n';
if (ARGS.out && ARGS.out !== true) {
  fs.mkdirSync(path.dirname(path.resolve(String(ARGS.out))), { recursive: true });
  fs.writeFileSync(String(ARGS.out), md, 'utf8');
  console.log(`Trends: ${ARGS.out}`);
} else {
  process.stdout.write(md);
}
