#!/usr/bin/env node
/**
 * /qa history — trends across the runs /qa triage has seen. No model. Changes nothing.
 *
 *   node <ai-kit>/scripts/run-qa-history.mjs            last 10 runs
 *   node <ai-kit>/scripts/run-qa-history.mjs --runs 20
 *
 * Reads .cursor/last-run/qa-history.jsonl (one line per triaged report, written by /qa triage).
 * Shows the pass-rate trend, tests that flip between pass and fail (flaky candidates), tests that fail in
 * every run, and failure groups that keep coming back. It never skips or quarantines a test — a person decides.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function readHistory(root = process.cwd()) {
  try {
    return fs
      .readFileSync(path.join(root, '.cursor', 'last-run', 'qa-history.jsonl'), 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

/**
 * Per test and run: F failed, ~ flaky, P passed (only when the report listed it as passed), - absent
 * (not in that run, skipped, or an older history line without passes). Flips and "always failing" count
 * only the runs where the test was actually seen.
 */
export function analyse(runs) {
  const keys = new Set();
  for (const r of runs) for (const k of [...(r.failed || []), ...(r.flaky || [])]) keys.add(k);
  const rows = [...keys].map((key) => {
    const timeline = runs.map((r) => {
      if ((r.failed || []).includes(key)) return 'F';
      if ((r.flaky || []).includes(key)) return '~';
      if ((r.passed || []).includes(key)) return 'P';
      return '-';
    });
    const seen = timeline.filter((c) => c !== '-');
    const flips = seen.reduce((n, c, i) => n + (i && (c === 'P') !== (seen[i - 1] === 'P') ? 1 : 0), 0);
    return {
      key,
      runsSeen: timeline,
      seen: seen.length,
      fails: seen.filter((c) => c === 'F').length,
      flaky: seen.filter((c) => c === '~').length,
      passes: seen.filter((c) => c === 'P').length,
      flips
    };
  });
  const groups = new Map();
  runs.forEach((r, i) => {
    for (const g of r.groups || []) {
      if (!groups.has(g.key)) groups.set(g.key, { ...g, runs: 0, lastTests: 0 });
      const x = groups.get(g.key);
      x.runs += 1;
      x.lastTests = g.tests;
      x.lastRun = i;
    }
  });
  const flakyCandidates = rows
    .filter((t) => t.flaky >= 2 || t.flips >= 2)
    .sort((a, b) => b.flips + b.flaky - (a.flips + a.flaky));
  const alwaysFailing = rows.filter((t) => t.seen >= 2 && t.fails === t.seen);
  const recurring = [...groups.values()]
    .filter((g) => g.runs >= Math.min(3, runs.length) && runs.length >= 2)
    .sort((a, b) => b.runs - a.runs || b.lastTests - a.lastTests);
  return { flakyCandidates, alwaysFailing, recurring };
}

const name = (key) => key.split('::').pop();

export function formatHistory(runs) {
  if (!runs.length) return 'No history yet. Each `/qa triage` adds one run; come back after a few runs.';
  const a = analyse(runs);
  const lines = [
    '# QA history',
    '',
    `Last ${runs.length} run(s) seen by /qa triage.`,
    '',
    '| Run | Report | Tests | Failed | Flaky | Pass rate |',
    '|---|---|---|---|---|---|'
  ];
  runs.forEach((r, i) =>
    lines.push(
      `| ${i + 1} · ${String(r.at).slice(0, 10)} | ${r.report} | ${r.counts?.total ?? '—'} | ${r.counts?.failed ?? '—'} | ${r.counts?.flaky ?? '—'} | ${r.passRate === null || r.passRate === undefined ? '—' : `${r.passRate}%`} |`
    )
  );
  const first = runs.find((r) => r.passRate !== null && r.passRate !== undefined);
  const last = [...runs].reverse().find((r) => r.passRate !== null && r.passRate !== undefined);
  if (first && last && first !== last) {
    lines.push(
      '',
      `Pass rate ${first.passRate}% → ${last.passRate}% (${last.passRate >= first.passRate ? '+' : ''}${Math.round((last.passRate - first.passRate) * 10) / 10} points).`
    );
  }
  lines.push(
    '',
    `## Flaky candidates (${a.flakyCandidates.length})`,
    '',
    'Pass in some runs and fail in others. Investigate the cause (data, order, timing); do not add retries or skips.',
    ''
  );
  if (a.flakyCandidates.length) {
    lines.push('| Test | Timeline (P pass · F fail · ~ flaky · - not in run) | Flips |', '|---|---|---|');
    for (const t of a.flakyCandidates.slice(0, 15)) {
      lines.push(`| ${name(t.key).replace(/\|/g, '/')} | ${t.runsSeen.join(' ')} | ${t.flips} |`);
    }
  } else lines.push('None yet.');
  lines.push('', `## Failing in every run (${a.alwaysFailing.length})`, '');
  lines.push(
    a.alwaysFailing.length
      ? a.alwaysFailing
          .slice(0, 15)
          .map((t) => `- ${name(t.key)}`)
          .join('\n')
      : 'None.'
  );
  lines.push('', `## Groups that keep coming back (${a.recurring.length})`, '');
  if (a.recurring.length) {
    lines.push('| Type | Seen in runs | Tests last time | Error |', '|---|---|---|---|');
    for (const g of a.recurring.slice(0, 10)) {
      lines.push(
        `| ${g.kind} | ${g.runs}/${runs.length} | ${g.lastTests} | ${String(g.error).replace(/\|/g, '/').slice(0, 100)} |`
      );
    }
  } else lines.push('None.');
  lines.push('', 'What next?');
  const opts = [];
  if (a.alwaysFailing.length) {
    opts.push('`/qa triage` then `/qa rerun group <n> yes` — start with tests failing every run');
  }
  if (a.flakyCandidates.length) opts.push('`/qa rerun "<test title>" yes` with `x5` — confirm a flaky candidate');
  opts.push('`/qa locators` — fragile locators across the suite');
  opts.push('`stop`');
  opts.slice(0, 4).forEach((o, i) => lines.push(`${i + 1}. ${o}`));
  return lines.join('\n');
}

function main() {
  const i = process.argv.indexOf('--runs');
  const n = i > 0 ? Math.max(2, Number(process.argv[i + 1]) || 10) : 10;
  console.log(formatHistory(readHistory().slice(-n)));
  return 0;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) process.exit(main());
