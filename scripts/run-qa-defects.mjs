#!/usr/bin/env node
/**
 * /qa defects — health of the known-defects register in an API repo (kc-api-testing layout). Read-only.
 * Parses src/modules/<module>/known-defects.ts with regexes (no TypeScript compile), then compares with the specs
 * and, when present, a Playwright JSON report and reports/known-defects.md.
 *
 *   node scripts/run-qa-defects.mjs [--repo <path>] [--report <playwright.json>] [--json]
 *
 * Per entry: now-passing (all its TCs ran and passed: verify the fix, then remove the entry), stale (a TC id is no
 * longer in any spec), no-signature / weak-signature (a `defect` must pin the offenders: values or count),
 * no-ticket (neither `ticket` nor `source`), no-tests (informational).
 * Exit: 0 nothing stale or unpinned · 1 stale or unpinned entries exist · 2 not an API repo / usage error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isMain, parseArgs, usageError } from './lib/args.mjs';
import { exists, isDir, norm, readJson, readText, walk } from './lib/repo.mjs';
import { maskSource, matchBracket } from './lib/scan.mjs';

const USAGE = 'usage: run-qa-defects.mjs [--repo <path>] [--report <playwright.json>] [--json]';
const TC_ID = /\b[A-Z]{2,}(?:-[A-Z]{2,})*-\d{1,4}\b/g;
const MAX_ROWS = 80;

const quoted = (s) => [...String(s).matchAll(/(['"`])((?:\\.|(?!\1).)*)\1/gs)].map((m) => m[2]);

/** Entries of one known-defects.ts: the outermost `{ ... }` blocks that carry both `id:` and `kind:`. */
export function parseKnownDefects(text, file = '') {
  const { code, blank } = maskSource(text);
  const entries = [];
  let i = 0;
  while (i < blank.length) {
    if (blank[i] !== '{') {
      i++;
      continue;
    }
    const end = matchBracket(blank, i);
    if (end === -1) break;
    const body = code.slice(i, end + 1);
    if (/\bid\s*:\s*['"`]/.test(body) && /\bkind\s*:\s*['"`]/.test(body)) {
      const get = (re) => (body.match(re) || [])[2];
      const sig = body.match(
        /\bsignature\s*:\s*(\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+\/[a-z]*|(['"`])(?:\\.|(?!\2).)*\2|[^\s,][^,]*)/s
      );
      entries.push({
        id: (body.match(/\bid\s*:\s*(['"`])(.*?)\1/) || [])[2],
        kind: get(/\bkind\s*:\s*(['"`])(.*?)\1/),
        title:
          get(/\btitle\s*:\s*(['"`])((?:\\.|(?!\1).)*)\1/s)
            ?.replace(/\s+/g, ' ')
            .trim() || '',
        tests: quoted((body.match(/\b(?:tests|tcIds|tcs|testCases)\s*:\s*\[([^\]]*)\]/) || [])[1] || ''),
        signature: sig ? sig[1].trim() : null,
        ticket: get(/\b(?:ticket|jira|issue)\s*:\s*(['"`])(.*?)\1/) || null,
        source: get(/\bsource\s*:\s*(['"`])(.*?)\1/) || null,
        file: norm(file)
      });
      i = end + 1;
    } else i++;
  }
  return entries;
}

export function signatureStatus(entry) {
  const s = entry.signature;
  if (!s || /^(null|undefined|''|""|``)$/.test(s)) return 'none';
  if (!/\d/.test(s) && !/['"`]/.test(s) && s.length < 25) return 'weak';
  return 'pinned';
}

/** TC id → ok, from a Playwright JSON report. */
export function readReport(file) {
  const json = readJson(file);
  if (!json || !Array.isArray(json.suites)) return null;
  const results = new Map();
  const visit = (suite) => {
    for (const spec of suite.specs || []) {
      const ids = String(spec.title || '').match(TC_ID) || [];
      const ok = spec.ok === true || (spec.tests || []).every((t) => t.status === 'expected' || t.status === 'skipped');
      for (const id of ids) results.set(id, results.has(id) ? results.get(id) && ok : ok);
    }
    for (const s of suite.suites || []) visit(s);
  };
  for (const s of json.suites) visit(s);
  return results;
}

function findReport(root, given) {
  if (given) return path.resolve(given);
  const dir = path.join(root, 'reports');
  if (!isDir(dir)) return null;
  const jsons = fs
    .readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .map((n) => path.join(dir, n))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  for (const f of jsons) if (readReport(f)) return f;
  return null;
}

/** Defect ids listed under a "now passing" heading in reports/known-defects.md. */
function nowPassingFromMd(root) {
  const md = readText(path.join(root, 'reports', 'known-defects.md'));
  const ids = new Set();
  let on = false;
  for (const l of md.split(/\r?\n/)) {
    const h = l.match(/^#{1,6}\s+(.*)$/);
    if (h) on = /now passing/i.test(h[1]);
    else if (on) for (const m of l.matchAll(/\b[A-Z]\d{1,3}\b/g)) ids.add(m[0]);
  }
  return ids;
}

export function analyse({ repo = process.cwd(), report = null } = {}) {
  const root = path.resolve(repo);
  if (!isDir(path.join(root, 'src', 'modules'))) return { error: 'not an API repo: src/modules/ not found' };
  const files = walk(root, 'src/modules', { exts: new Set(['.ts']), max: 400 }).filter((f) =>
    /\/known-defects\.ts$/.test(f)
  );
  const entries = files.flatMap((f) => parseKnownDefects(readText(path.join(root, f)), f));
  const specTcs = new Set();
  for (const f of walk(root, 'tests', { exts: new Set(['.ts']), max: 600 }).filter((x) => /\.spec\.ts$/.test(x))) {
    for (const m of readText(path.join(root, f)).matchAll(TC_ID)) specTcs.add(m[0]);
  }
  const reportFile = findReport(root, report);
  const results = reportFile ? readReport(reportFile) : null;
  const mdPassing = nowPassingFromMd(root);

  const rows = entries.map((e) => {
    const flags = [];
    const sig = signatureStatus(e);
    if (e.kind === 'defect' && sig === 'none') flags.push('no-signature');
    if (e.kind === 'defect' && sig === 'weak') flags.push('weak-signature');
    if (specTcs.size && e.tests.some((t) => !specTcs.has(t))) flags.push('stale');
    if (!e.tests.length) flags.push('no-tests');
    if (!e.ticket && !e.source) flags.push('no-ticket');
    const ran = results && e.tests.length && e.tests.every((t) => results.has(t));
    if ((ran && e.tests.every((t) => results.get(t) === true) && e.kind === 'defect') || mdPassing.has(e.id)) {
      flags.push('now-passing');
    }
    return { id: e.id, kind: e.kind, file: e.file, tests: e.tests, signature: sig, title: e.title.slice(0, 90), flags };
  });
  const count = (flag) => rows.filter((r) => r.flags.includes(flag)).length;
  const totals = {
    entries: rows.length,
    stale: count('stale'),
    noSignature: count('no-signature'),
    weakSignature: count('weak-signature'),
    nowPassing: count('now-passing'),
    noTicket: count('no-ticket'),
    noTests: count('no-tests')
  };
  return {
    tool: 'run-qa-defects',
    version: 1,
    root: norm(root),
    report: reportFile ? norm(reportFile) : null,
    specTcIds: specTcs.size,
    rows: rows.slice(0, MAX_ROWS),
    truncated: Math.max(0, rows.length - MAX_ROWS),
    totals,
    ok: totals.stale === 0 && totals.noSignature === 0 && totals.weakSignature === 0
  };
}

function main() {
  const { flags, errors } = parseArgs(process.argv.slice(2), { bool: ['json', 'help'], string: ['repo', 'report'] });
  if (flags.help) {
    console.log(USAGE);
    return;
  }
  if (flags.report && !exists(flags.report)) errors.push(`report not found: ${flags.report}`);
  if (errors.length) {
    process.exitCode = usageError('run-qa-defects', errors, USAGE);
    return;
  }
  const res = analyse({ repo: flags.repo || process.cwd(), report: flags.report || null });
  if (res.error) {
    process.stderr.write(`run-qa-defects: ${res.error}\n`);
    process.exitCode = 2;
    return;
  }
  if (flags.json) console.log(JSON.stringify(res, null, 2));
  else {
    const t = res.totals;
    console.log(
      `known defects · ${t.entries} entr${t.entries === 1 ? 'y' : 'ies'} · ${t.stale} stale · ${t.noSignature + t.weakSignature} unpinned · ${t.nowPassing} now passing` +
        `${res.report ? ` · report ${res.report}` : ' · no Playwright JSON report found'}`
    );
    for (const r of res.rows) {
      if (!r.flags.length) continue;
      console.log(
        `${r.id.padEnd(5)} ${r.kind.padEnd(7)} ${r.flags.join(', ').padEnd(34)} ${r.tests.join(' ') || '(no TCs)'}  ${r.title}`
      );
    }
    if (res.truncated) console.log(`… ${res.truncated} more entries (use --json)`);
    if (t.nowPassing) console.log('now passing: verify the fix, then remove the entry from known-defects.ts');
    if (res.ok) console.log('register is healthy: no stale or unpinned entries');
  }
  process.exitCode = res.ok ? 0 : 1;
}

if (isMain(import.meta.url)) main();
