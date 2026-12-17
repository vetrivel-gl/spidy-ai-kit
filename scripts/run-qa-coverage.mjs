#!/usr/bin/env node
/**
 * /qa coverage — which test cases are automated. No model. Changes nothing.
 *
 *   node <ai-kit>/scripts/run-qa-coverage.mjs                     inventory: tests, test-case IDs found, tests without one
 *   node <ai-kit>/scripts/run-qa-coverage.mjs <cases.csv>         compare with a test-case export (ID and/or name column)
 *   node <ai-kit>/scripts/run-qa-coverage.mjs <KEY>               compare with docs/reports/<KEY>-test-cases.csv (from /qa <KEY> csv)
 *
 * IDs are read from test titles, tags and annotations: PROJ-123, PROJ-T123, TC-123, C1234, @PROJ-123, and
 * annotations such as { type: 'issue' | 'testcase' | 'tms', description: 'PROJ-123' }. Cases without an ID
 * are matched by name (same words). Writes .cursor/last-run/qa-coverage.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';
import { listCode } from './run-qa-impact.mjs';
import { parseCsv } from './run-qa-triage.mjs';

const SPEC = /\.(spec|test)\.[cm]?[jt]sx?$/i;
const ID = /(?<![A-Za-z0-9])(?:[A-Z][A-Z0-9]{1,9}-T?\d+|TC[-_]?\d+|C\d{3,})(?![A-Za-z0-9])/g;

export function testsIn(text, file) {
  const out = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((line, i) => {
    const m = line.match(/\btest(?:\.(?:only|skip|fixme|fail))?\s*\(\s*(['"`])((?:(?!\1).)+)\1/);
    if (!m) return;
    // Annotations belong to this test only: from its line up to the next test (max 6 lines).
    let end = i + 1;
    while (end < lines.length && end < i + 7 && !/\btest(?:\.\w+)?\s*\(\s*['"`]/.test(lines[end])) end += 1;
    const near = lines.slice(i, end).join('\n');
    const ann = [
      ...near.matchAll(
        /type\s*:\s*['"`](?:issue|testcase|test case|tms|test)['"`]\s*,\s*description\s*:\s*['"`]([^'"`]+)['"`]/gi
      )
    ].map((a) => a[1]);
    // Playwright tag option, scoped to this test: { tag: '@PROJ-1' } or { tag: ['@PROJ-1', '@smoke'] }.
    const tagBlock = near.match(/\btag\s*:\s*(\[[\s\S]*?\]|(['"`])[^'"`]+\2)/);
    const tags = tagBlock ? [...tagBlock[1].matchAll(/(['"`])([^'"`]+)\1/g)].map((t) => t[2].replace(/^@/, '')) : [];
    const ids = [
      ...new Set([
        ...(m[2].match(ID) || []),
        ...ann.flatMap((a) => a.match(ID) || [a]),
        ...tags.flatMap((t) => t.match(ID) || [])
      ])
    ];
    out.push({ file, line: i + 1, title: m[2], ids });
  });
  return out;
}

const words = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/@\S+/g, ' ')
    .replace(ID, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

export function readCases(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  // Exact header names first, then "contains"; a column is used for one role only.
  const taken = new Set();
  const col = (...names) => {
    let i = head.findIndex((h, k) => !taken.has(k) && names.includes(h));
    if (i < 0) i = head.findIndex((h, k) => !taken.has(k) && names.some((n) => h.includes(n)));
    if (i >= 0) taken.add(i);
    return i;
  };
  const iId = col('test case id', 'case id', 'issue key', 'key', 'id');
  const iName = col('summary', 'title', 'test case', 'name', 'scenario');
  const iType = col('type', 'automation');
  const seen = new Map();
  for (const r of rows.slice(1)) {
    const id = iId >= 0 ? String(r[iId] || '').trim() : '';
    const name = iName >= 0 ? String(r[iName] || '').trim() : '';
    const key = id || words(name);
    if (!key || seen.has(key)) continue; // one row per case (a CSV may have one row per step)
    seen.set(key, { id, name, type: iType >= 0 ? String(r[iType] || '').trim() : '' });
  }
  return [...seen.values()];
}

export function compare(cases, tests) {
  const byId = new Map();
  for (const t of tests) for (const id of t.ids) (byId.get(id) || byId.set(id, []).get(id)).push(t);
  const used = new Set();
  const rows = cases.map((c) => {
    let hits = c.id ? byId.get(c.id) || [] : [];
    // Name matching is only a fallback for cases without an ID — an explicit ID must match exactly.
    if (!c.id && c.name) {
      const w = words(c.name);
      hits = tests.filter((t) => {
        const tw = words(t.title);
        return w && tw && (tw === w || tw.includes(w) || w.includes(tw));
      });
    }
    hits.forEach((h) => used.add(h));
    const manual = /manual/i.test(c.type);
    return {
      ...c,
      status: hits.length ? 'automated' : manual ? 'manual (by design)' : 'not automated',
      tests: hits.map((h) => `${h.file}:${h.line}`)
    };
  });
  return { rows, extra: tests.filter((t) => !used.has(t)) };
}

export function formatCoverage(tests, cmp, source) {
  const withId = tests.filter((t) => t.ids.length);
  const ids = new Map();
  for (const t of withId) for (const id of t.ids) ids.set(id, (ids.get(id) || 0) + 1);
  const dup = [...ids.entries()].filter(([, n]) => n > 1);
  const lines = [
    '# QA coverage',
    '',
    `${tests.length} automated test(s) · ${withId.length} carry a test-case ID (${ids.size} unique) · ${tests.length - withId.length} without one${dup.length ? ` · ${dup.length} ID(s) used by more than one test` : ''}.`,
    ''
  ];
  if (!cmp) {
    if (tests.length - withId.length) {
      lines.push(
        'Tests without a test-case ID (first 10):',
        '',
        ...tests
          .filter((t) => !t.ids.length)
          .slice(0, 10)
          .map((t) => `- ${t.file}:${t.line} — ${t.title}`),
        ''
      );
    }
    lines.push(
      'Compare with your test cases: `/qa coverage <cases.csv>` (export from your test-management tool) or `/qa coverage <KEY>` after `/qa <KEY> csv`.'
    );
    return lines.join('\n');
  }
  const count = (s) => cmp.rows.filter((r) => r.status === s).length;
  const auto = count('automated');
  const pct = cmp.rows.length ? Math.round((auto / cmp.rows.length) * 100) : 0;
  lines.push(
    `Against ${source}: ${cmp.rows.length} case(s) · automated ${auto} (${pct}%) · not automated ${count('not automated')} · manual by design ${count('manual (by design)')}.`,
    ''
  );
  lines.push('| Case | Status | Automated by |', '|---|---|---|');
  for (const r of cmp.rows.slice(0, 40)) {
    const label = `${r.id ? `${r.id} ` : ''}${r.name}`.replace(/\|/g, '/').slice(0, 90);
    lines.push(`| ${label} | ${r.status} | ${r.tests.slice(0, 2).join(', ') || '—'} |`);
  }
  if (cmp.rows.length > 40) lines.push('', `${cmp.rows.length - 40} more in .cursor/last-run/qa-coverage.json.`);
  lines.push('', 'What next?');
  const missing = cmp.rows.filter((r) => r.status === 'not automated');
  if (missing.length) {
    lines.push(`1. \`/qa <KEY> ui\` or \`api\` — automate "${missing[0].name || missing[0].id}" (preview first)`);
  }
  lines.push(
    `${missing.length ? 2 : 1}. Add the case ID to each test title or a \`{ type: 'issue', description: '<ID>' }\` annotation so matching is exact`
  );
  lines.push(`${missing.length ? 3 : 2}. \`stop\``);
  return lines.join('\n');
}

function main() {
  const root = process.cwd();
  const arg = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const files = listCode(root).filter((f) => SPEC.test(f));
  const tests = files.flatMap((f) => testsIn(fs.readFileSync(path.join(root, f), 'utf8'), f));
  let cmp = null;
  let source = null;
  if (arg) {
    const file = /\.csv$/i.test(arg) ? arg : `docs/reports/${arg}-test-cases.csv`;
    if (!fs.existsSync(path.resolve(root, file))) {
      console.log(`Not found: ${file}. Give a CSV export of your test cases, or run \`/qa ${arg} csv\` first.`);
      return 1;
    }
    cmp = compare(readCases(fs.readFileSync(path.resolve(root, file), 'utf8')), tests);
    source = file;
  }
  lastRunDir(root);
  fs.writeFileSync(
    path.join(root, '.cursor', 'last-run', 'qa-coverage.json'),
    `${JSON.stringify({ at: new Date().toISOString(), source, tests: tests.length, rows: cmp?.rows || null }, null, 2)}\n`
  );
  console.log(formatCoverage(tests, cmp, source));
  return 0;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) process.exit(main());
