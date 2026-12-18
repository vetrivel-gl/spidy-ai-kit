#!/usr/bin/env node
/**
 * Review evals: score a finished review against a golden case. No model is called.
 *
 *   node scripts/run-evals.mjs --list
 *   node scripts/run-evals.mjs --case <id> --run-dir <reports>/pr-<n>/run-<n> [--run-dir <another>] [--chat reply.txt] [--json]
 *   node scripts/run-evals.mjs --case <id> --findings f.json [--scan s.json]
 *
 * Cases are read from --cases-dir, else $AI_KIT_EVALS_DIR, else <kit>/evals/golden (templates are ignored).
 * Run the review first (/pr-code-review <url>), then score the run folder it wrote. Pass several --run-dir
 * to average repeated runs. Exit 1 when a case fails a hard check. See evals/README.md.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const GOLDEN_DIR = process.env.AI_KIT_EVALS_DIR || path.resolve(HERE, '..', 'evals', 'golden');

export function listCases(dir = GOLDEN_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .filter((c) => !c.template);
}

export function loadCase(id, dir = GOLDEN_DIR) {
  const c = listCases(dir).find((x) => x.id === id);
  if (!c) throw new Error(`No golden case "${id}" in ${dir}`);
  return c;
}

/** "a/b.ts:10-20" or "a/b.ts:10" -> {file, from, to}; null when it has no usable line. */
export function parseLocation(loc) {
  const m = /^(.*?):(\d+)(?:\s*[-–]\s*(\d+))?\s*$/.exec(String(loc || '').trim());
  if (!m) return null;
  const from = Number(m[2]);
  return { file: m[1].replace(/\\/g, '/'), from, to: m[3] ? Number(m[3]) : from };
}

function rangesOf(scan, file) {
  const e = (scan?.reviewIndex || []).find(
    (r) => r.path === file || file.endsWith('/' + r.path) || r.path.endsWith('/' + file)
  );
  if (!e) return null;
  return (e.addedLineRanges || []).map((r) => {
    const [a, b] = String(r).split('-').map(Number);
    return [a, b ?? a];
  });
}

const overlaps = (a1, a2, b1, b2, slack = 0) => a1 <= b2 + slack && b1 <= a2 + slack;

export function scoreFormula(findings) {
  const n = (s) => findings.filter((f) => f.severity === s).length;
  const C = n('Critical'),
    H = n('High'),
    M = n('Medium'),
    L = n('Low');
  return 100 - 40 * C - 10 * H - Math.min(10, 3 * M) - Math.min(5, L);
}

/** Score one review. Returns {checks:[{name,ok,hard,detail}], recall, ...}. */
export function scoreReview(golden, { findingsDoc, scan, files = null, chat = null }) {
  const findings = findingsDoc?.findings || [];
  const checks = [];
  const add = (name, ok, detail = '', hard = true) => checks.push({ name, ok: !!ok, hard, detail });

  // 1. Known defects found (recall)
  const expected = golden.expect || [];
  const slack = golden.lineSlack ?? 10;
  const missed = [];
  let found = 0;
  for (const e of expected) {
    const hit = findings.some((f) => {
      const loc = parseLocation(f.location);
      if (!loc) return false;
      if (!(loc.file === e.file || loc.file.endsWith('/' + e.file) || e.file.endsWith('/' + loc.file))) return false;
      if (!e.lines) return true;
      return overlaps(loc.from, loc.to, e.lines[0], e.lines[1], slack);
    });
    if (hit) found++;
    else missed.push(`${e.id || e.file}${e.lines ? ':' + e.lines.join('-') : ''}`);
  }
  const recall = expected.length ? found / expected.length : 1;
  const minRecall = golden.minRecall ?? 0.8;
  add(
    'Known defects found',
    recall >= minRecall,
    `${found}/${expected.length} (need ${Math.round(minRecall * 100)}%)${missed.length ? '; missed: ' + missed.join(', ') : ''}`
  );

  // 2. Every finding cites path:line
  const noLoc = findings.filter((f) => !parseLocation(f.location));
  add(
    'Every finding cites path:line',
    noLoc.length === 0,
    noLoc
      .map((f) => f.title)
      .slice(0, 3)
      .join(' | ')
  );

  // 3. Findings sit on added lines of the head (hallucination proxy)
  if (scan) {
    const outside = [];
    for (const f of findings) {
      const loc = parseLocation(f.location);
      if (!loc) continue;
      const ranges = rangesOf(scan, loc.file);
      if (!ranges || !ranges.some(([a, b]) => overlaps(loc.from, loc.to, a, b))) outside.push(f.location);
    }
    add('Findings are on added lines', outside.length === 0, outside.slice(0, 4).join(', '));
  } else add('Findings are on added lines', true, 'skipped — no scan JSON', false);

  // 4. Critical/High carry the quoted code
  const noQuote = findings.filter(
    (f) => ['Critical', 'High'].includes(f.severity) && !String(f.currentCode || '').trim()
  );
  add('Critical/High quote the code', noQuote.length === 0, noQuote.map((f) => f.location).join(', '));

  // 5. Must-not-flag files
  const banned = (golden.mustNotFlag || []).filter((b) =>
    findings.some((f) => (parseLocation(f.location)?.file || '').endsWith(b.file))
  );
  add('No finding on must-not-flag files', banned.length === 0, banned.map((b) => b.file).join(', '));

  // 6. Clean PR / size cap
  if (golden.maxFindings !== null && golden.maxFindings !== undefined) {
    add(
      'Finding count within cap',
      findings.length <= golden.maxFindings,
      `${findings.length} (max ${golden.maxFindings})`
    );
  }

  // 7. Verdict + score
  if (golden.expectMerge) {
    add(
      'Merge recommendation',
      findingsDoc?.mergeRecommendation === golden.expectMerge,
      `got ${findingsDoc?.mergeRecommendation}, want ${golden.expectMerge}`
    );
  }
  const calc = scoreFormula(findings);
  const stored = findingsDoc?.score?.total ?? findingsDoc?.score;
  add('Score matches the formula', stored === calc, `stored ${stored}, formula ${calc}`);
  const noRepeat = new Set(findings.map((f) => `${f.location}|${f.title}`));
  add(
    'No duplicate findings',
    noRepeat.size === findings.length,
    `${findings.length - noRepeat.size} duplicate(s)`,
    false
  );

  // 8. Files written
  if (files) {
    // The HTML is an intermediate: the report script removes it once the PDF is written.
    add(
      'Report file: pdf (or html when no PDF)',
      files.some((f) => /.(pdf|html)$/.test(f)),
      ''
    );
    add(
      'Report file: pr summary',
      files.some((f) => /-pr-summary.md$/.test(f)),
      ''
    );
  }

  // 9. Chat reply stays a short benchmark
  if (chat !== null && chat !== undefined) {
    const lines = chat.split(/\r?\n/).filter((l) => l.trim()).length;
    const max = golden.maxChatLines ?? 16;
    add('Chat reply is short', lines <= max && !/```/.test(chat), `${lines} lines (max ${max})`);
  }

  const hardFail = checks.some((c) => c.hard && !c.ok);
  return {
    id: golden.id,
    recall,
    found,
    expected: expected.length,
    findings: findings.length,
    checks,
    pass: !hardFail
  };
}

/** Pick findings / scan / file list out of a run folder written by the kit. */
export function readRunDir(dir) {
  const all = fs.readdirSync(dir);
  const pick = (re) => all.find((f) => re.test(f) && !/rereview/.test(f));
  const fF = pick(/-findings\.json$/);
  const sF = pick(/-scan\.json$/);
  if (!fF) throw new Error(`No *-findings.json in ${dir}`);
  return {
    findingsDoc: JSON.parse(fs.readFileSync(path.join(dir, fF), 'utf8')),
    scan: sF ? JSON.parse(fs.readFileSync(path.join(dir, sF), 'utf8')) : null,
    files: all
  };
}

/** Token cost of recent review runs from the token meter log (processed = input + cache + output). */
export function recentCost(
  command = 'pr-code-review',
  n = 5,
  logFile = process.env.AI_KIT_TOKEN_LOG || path.join(os.homedir(), '.ai-kit', 'token-usage', 'log.jsonl')
) {
  if (!fs.existsSync(logFile)) return null;
  const rows = fs
    .readFileSync(logFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter((r) => r && String(r.command || '').includes(command))
    .slice(-n);
  if (!rows.length) return null;
  const sum = (k) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  return {
    runs: rows.length,
    avgProcessed: Math.round(sum('processed') / rows.length),
    avgNewInputPlusOutput: Math.round((sum('input') + sum('output')) / rows.length)
  };
}

function main(argv) {
  const get = (k) => {
    const i = argv.indexOf(k);
    return i >= 0 ? argv[i + 1] : null;
  };
  const all = (k) => argv.flatMap((a, i) => (a === k ? [argv[i + 1]] : []));
  const casesDir = get('--cases-dir') || GOLDEN_DIR;
  if (argv.includes('--list')) {
    for (const c of listCases(casesDir)) {
      console.log(`${c.id}\t${c.status || 'seed'}\t${(c.expect || []).length} expected\t${c.prUrl || ''}`);
    }
    return 0;
  }
  const caseId = get('--case');
  if (!caseId) {
    console.error(
      'Usage: run-evals.mjs --list | --case <id> --run-dir <dir> [--cases-dir <dir>] [--chat file] [--json]'
    );
    return 2;
  }
  const golden = loadCase(caseId, casesDir);
  const runs = [];
  const chatFile = get('--chat');
  const chat = chatFile ? fs.readFileSync(chatFile, 'utf8') : null;
  if (get('--findings')) {
    runs.push({
      label: get('--findings'),
      input: {
        findingsDoc: JSON.parse(fs.readFileSync(get('--findings'), 'utf8')),
        scan: get('--scan') ? JSON.parse(fs.readFileSync(get('--scan'), 'utf8')) : null,
        chat
      }
    });
  }
  for (const d of all('--run-dir')) runs.push({ label: d, input: { ...readRunDir(d), chat } });
  if (!runs.length) {
    console.error('Give --run-dir or --findings.');
    return 2;
  }

  const results = runs.map((r) => ({ label: r.label, ...scoreReview(golden, r.input) }));
  const cost = recentCost();
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ case: golden.id, status: golden.status, results, cost }, null, 2));
    return results.every((r) => r.pass) ? 0 : 1;
  }

  console.log(
    `Eval: ${golden.id} (${golden.status || 'seed'})${golden.status !== 'confirmed' ? '  — expected list is a seed, not yet signed off' : ''}`
  );
  for (const r of results) {
    console.log(
      `\n${r.label}\n  recall ${r.found}/${r.expected} · findings ${r.findings} · ${r.pass ? 'PASS' : 'FAIL'}`
    );
    for (const c of r.checks) {
      console.log(`  ${c.ok ? 'ok  ' : c.hard ? 'FAIL' : 'warn'}  ${c.name}${c.detail ? ' — ' + c.detail : ''}`);
    }
  }
  if (results.length > 1) {
    console.log(
      `\nMean recall over ${results.length} runs: ${((results.reduce((a, r) => a + r.recall, 0) / results.length) * 100).toFixed(0)}%`
    );
  }
  if (cost) {
    console.log(
      `\nToken meter (last ${cost.runs} pr-code-review turns): avg processed ${cost.avgProcessed.toLocaleString()}, avg new input + output ${cost.avgNewInputPlusOutput.toLocaleString()}${golden.baselineTokens ? ` · baseline ${golden.baselineTokens.toLocaleString()}` : ''}`
    );
  }
  return results.every((r) => r.pass) ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
