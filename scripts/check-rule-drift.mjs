#!/usr/bin/env node
/**
 * Rule drift: keeps the repo's AGENTS.md and the global test automation rules from becoming two sources of truth.
 *
 *   node scripts/check-rule-drift.mjs [--repo <path>] [--rules-dir <dir>] [--kind ui|api|generic|auto] [--min-run 8] [--json]
 *   node scripts/check-rule-drift.mjs --rules-a <dir> --rules-b <dir> [--json]      (kit maintainers: compare two rule sets)
 *
 * Repo mode reports (a) missing pointer to the global rules, (b) verbatim / near-duplicate overlap that should be a
 * pointer instead, (c) repo rules that contradict the global ones. Exit: 0 no findings · 1 findings · 2 usage/path.
 * Severity: contradiction = fail; missing pointer / overlap = warn.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isMain, parseArgs, usageError } from './lib/args.mjs';
import { loadProject } from './lib/project.mjs';
import {
  detectKind,
  exists,
  gitRoot,
  isDir,
  nearestAgents,
  norm,
  readText,
  resolveRulesDir,
  ruleFilesFor
} from './lib/repo.mjs';

const USAGE =
  'usage: check-rule-drift.mjs [--repo <path>] [--rules-dir <dir>] [--kind ui|api|generic|auto] [--min-run 8] [--json] ' +
  '| --rules-a <dir> --rules-b <dir>';
const POINTER =
  /(~\/\.ai-kit\/rules|\.ai-kit\/rules|test automation-(?:core|ui|api)\.md|ai-kit[^\n]{0,60}rules|global (?:test automation )?rules)/i;
const NEGATIVE =
  /\b(no|never|not|don'?t|do not|ban(?:ned)?|forbidden|avoid|must not|must throw|throws?|cannot|can'?t|without|instead of|reject)\b/i;
const NEG_HEADING = /(must not|forbidden|banned|avoid|never|anti-?pattern|not allowed|do not)/i;

export function normalizeLine(l) {
  return String(l)
    .toLowerCase()
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/[*_`#>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function meaningful(text, minLen = 25) {
  const out = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const n = normalizeLine(raw);
    if (n.length >= minLen) out.push({ n, line: i + 1 });
  });
  return out;
}

const shingles = (text, k = 5) => {
  const w = normalizeLine(text).split(' ').filter(Boolean);
  const s = new Set();
  for (let i = 0; i + k <= w.length; i++) s.add(w.slice(i, i + k).join(' '));
  return s;
};
const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
};

function paragraphs(text) {
  const out = [];
  let line = 1;
  for (const p of text.split(/\r?\n\s*\r?\n/)) {
    const lines = p.split(/\r?\n/).length;
    if (p.trim().length >= 200) out.push({ text: p, line, end: line + lines - 1 });
    line += lines + 1;
  }
  return out;
}

function contradictions(text, kind) {
  const found = [];
  let heading = '';
  let label = '';
  const lines = text.split(/\r?\n/);
  let fence = false;
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) fence = !fence;
    const h = l.match(/^#{1,6}\s+(.*)$/);
    if (h) heading = h[1];
    else if (l.trim() && !/^\s*(?:[-*+]|\d+[.)]|\|)/.test(l)) label = l;
    if (fence || NEG_HEADING.test(heading) || NEG_HEADING.test(label) || NEGATIVE.test(l)) return;
    const add = (ruleId, detail) =>
      found.push({
        type: 'contradiction',
        severity: 'fail',
        line: i + 1,
        ruleId,
        detail,
        text: l.trim().slice(0, 160)
      });
    if (
      /\b(allow(?:ed)?|ok|fine|may use|can use|use)\b[^.\n]*\b(waitForTimeout|fixed (?:sleep|wait)s?|sleeps?)\b/i.test(
        l
      )
    ) {
      add('C-2.1', 'allows sleeps / waitForTimeout; the global rule bans them');
    }
    if (/process\.env\.\w+\s*\|\|\s*['"`]/.test(l)) {
      add('C-3.1', "shows process.env.X || 'fallback' as acceptable; a missing secret must throw");
    }
    if (
      kind !== 'api' &&
      /\b(skip|test\.skip)\b[^.\n]*\b(missing|no)\b[^.\n]*\b(credential|data|role|fixture|env)/i.test(l)
    ) {
      add('C-5.1', 'skips a test when data/role/env is missing; the global rule is to throw a clear error');
    }
    if (/\b(add|raise|increase|bump)\b[^.\n]*\b(retries|timeouts?)\b[^.\n]*\b(flak|hide|green|pass)/i.test(l)) {
      add('C-2.4', 'raises retries/timeouts to hide a flake; the global rule bans it');
    }
    if (/\b(weaken|loosen|remove|relax)\b[^.\n]*\b(assert|expect)/i.test(l)) {
      add('C-1.5', 'weakens or removes an assertion to turn a run green');
    }
    if (/\b(page objects?|pages?)\b[^.\n]*\b(may|can|should)\b[^.\n]*\bexpect\b/i.test(l)) {
      add('C-3', 'lets page objects assert; specs own every assertion');
    }
  });
  return found;
}

export function checkDrift({
  repo = process.cwd(),
  rulesDir = null,
  kind = 'auto',
  minRun = 8,
  env = process.env
} = {}) {
  const given = path.resolve(repo);
  if (!isDir(given)) return { error: `repo path not found: ${repo}` };
  const top = gitRoot(given);
  const k = kind === 'auto' ? detectKind(given).kind : kind;
  const rules = rulesDir ? { dir: norm(path.resolve(rulesDir)), source: 'flag' } : resolveRulesDir(env);
  const agents = nearestAgents(given, top);
  const res = {
    tool: 'check-rule-drift',
    version: 1,
    repo: norm(given),
    kind: k,
    agentsMd: agents,
    rulesDir: rules?.dir || null,
    findings: [],
    notes: []
  };
  if (!rules) {
    res.error = 'global rules not found (run node install.mjs, or pass --rules-dir)';
    return res;
  }
  if (!agents) {
    res.notes.push('no AGENTS.md in this repo: the global rules apply as they are (nothing to drift)');
    return res;
  }
  const text = readText(agents);
  const project = loadProject(env);
  const { files } = ruleFilesFor(k, rules.dir, project);
  const globalFiles = files.length
    ? files
    : fs
        .readdirSync(rules.dir)
        .filter((f) => f.endsWith('.md'))
        .map((f) => norm(path.join(rules.dir, f)));
  const r = project.rules;
  const named = [r.core, r.ui, r.api].some((f) => text.toLowerCase().includes(f.toLowerCase()));
  if (!POINTER.test(text) && !named) {
    res.findings.push({
      type: 'missing-pointer',
      severity: 'warn',
      line: 1,
      detail: `AGENTS.md has no pointer to the global rules (~/.ai-kit/rules/${k === 'generic' || !r[k] ? r.core : `${r.core} + ${r[k]}`}). Add one line so agents load them.`
    });
  }
  const glines = [];
  const gparas = [];
  for (const f of globalFiles) {
    const gt = readText(f);
    for (const m of meaningful(gt)) glines.push({ ...m, file: path.basename(f) });
    for (const p of paragraphs(gt)) gparas.push({ ...p, file: path.basename(f), sh: shingles(p.text) });
  }
  const pos = new Map();
  glines.forEach((g, i) => {
    if (!pos.has(g.n)) pos.set(g.n, []);
    pos.get(g.n).push(i);
  });
  const rl = meaningful(text);
  const covered = new Set();
  for (let i = 0; i < rl.length;) {
    let best = 0;
    let at = -1;
    for (const p of pos.get(rl[i].n) || []) {
      let n = 0;
      while (i + n < rl.length && p + n < glines.length && rl[i + n].n === glines[p + n].n) n++;
      if (n > best) {
        best = n;
        at = p;
      }
    }
    if (best >= minRun) {
      const a = rl[i].line;
      const b = rl[i + best - 1].line;
      for (let l = a; l <= b; l++) covered.add(l);
      res.findings.push({
        type: 'overlap',
        severity: 'warn',
        line: a,
        endLine: b,
        detail: `${best} consecutive lines (AGENTS.md ${a}-${b}) copy ${glines[at].file}:${glines[at].line}. Replace them with the pointer so there is one source of truth.`
      });
      i += best;
    } else i++;
  }
  for (const p of paragraphs(text)) {
    if ([...Array(p.end - p.line + 1).keys()].some((o) => covered.has(p.line + o))) continue;
    const sh = shingles(p.text);
    const hit = gparas.find((g) => jaccard(sh, g.sh) >= 0.8);
    if (hit) {
      res.findings.push({
        type: 'overlap',
        severity: 'warn',
        line: p.line,
        endLine: p.end,
        detail: `paragraph at AGENTS.md ${p.line}-${p.end} is a near-duplicate of ${hit.file}:${hit.line}. Point to the rule instead.`
      });
    }
  }
  res.findings.push(...contradictions(text, k).slice(0, 20));
  res.findings = res.findings.slice(0, 40);
  return res;
}

const ID_DEF =
  /^\s*(?:[-*]\s+\*\*([CUA]-\d+(?:\.\d+)?)\*\*|\|\s*([CUA]-\d+(?:\.\d+)?)\s*\||#{2,4}\s+([CUA]-\d+(?:\.\d+)?)\b)(.*)$/;

function ruleMap(dir) {
  const map = new Map();
  for (const f of fs
    .readdirSync(dir)
    .filter((n) => n.endsWith('.md'))
    .sort()) {
    for (const l of readText(path.join(dir, f)).split(/\r?\n/)) {
      const m = l.match(ID_DEF);
      if (m) map.set(m[1] || m[2] || m[3], normalizeLine(m[4] || ''));
    }
  }
  return map;
}

/** Kit maintainers: what differs between two rule sets (by rule id). */
export function compareRules(dirA, dirB) {
  const a = ruleMap(dirA);
  const b = ruleMap(dirB);
  const findings = [];
  for (const [id, t] of a) {
    if (!b.has(id)) {
      findings.push({ type: 'only-in-a', severity: 'warn', ruleId: id, detail: `${id} exists only in ${dirA}` });
    } else if (b.get(id) !== t) {
      findings.push({
        type: 'changed',
        severity: 'warn',
        ruleId: id,
        detail: `${id} text differs between the two sets`
      });
    }
  }
  for (const id of b.keys()) {
    if (!a.has(id)) {
      findings.push({ type: 'only-in-b', severity: 'warn', ruleId: id, detail: `${id} exists only in ${dirB}` });
    }
  }
  return {
    tool: 'check-rule-drift',
    version: 1,
    mode: 'compare',
    a: norm(dirA),
    b: norm(dirB),
    rulesA: a.size,
    rulesB: b.size,
    findings: findings.slice(0, 80)
  };
}

function main() {
  const { flags, errors } = parseArgs(process.argv.slice(2), {
    bool: ['json', 'help'],
    string: ['repo', 'rules-dir', 'kind', 'min-run', 'rules-a', 'rules-b']
  });
  if (flags.help) {
    console.log(USAGE);
    return;
  }
  if (Boolean(flags['rules-a']) !== Boolean(flags['rules-b'])) errors.push('--rules-a and --rules-b go together');
  if (flags.kind && !['ui', 'api', 'generic', 'auto'].includes(flags.kind)) {
    errors.push('--kind must be ui, api, generic or auto');
  }
  if (errors.length) {
    process.exitCode = usageError('check-rule-drift', errors, USAGE);
    return;
  }
  let res;
  if (flags['rules-a']) {
    for (const d of [flags['rules-a'], flags['rules-b']]) {
      if (!isDir(d)) {
        process.stderr.write(`check-rule-drift: not a folder: ${d}\n`);
        process.exitCode = 2;
        return;
      }
    }
    res = compareRules(flags['rules-a'], flags['rules-b']);
  } else {
    res = checkDrift({
      repo: flags.repo || process.cwd(),
      rulesDir: flags['rules-dir'] || null,
      kind: flags.kind || 'auto',
      minRun: Number(flags['min-run']) || 8
    });
    if (res.error && !res.rulesDir && !res.agentsMd && !exists(path.resolve(flags.repo || process.cwd()))) {
      process.stderr.write(`check-rule-drift: ${res.error}\n`);
      process.exitCode = 2;
      return;
    }
    if (res.error) {
      process.stderr.write(`check-rule-drift: ${res.error}\n`);
      process.exitCode = 2;
      return;
    }
  }
  if (flags.json) console.log(JSON.stringify(res, null, 2));
  else {
    if (res.mode === 'compare') console.log(`rule sets: A ${res.rulesA} rule(s) · B ${res.rulesB} rule(s)`);
    else console.log(`rule drift · ${res.repo} · kind ${res.kind} · AGENTS.md ${res.agentsMd || 'none'}`);
    for (const n of res.notes || []) console.log(`note: ${n}`);
    for (const f of res.findings) {
      console.log(
        `${f.severity === 'fail' ? 'FAIL' : 'warn'}  ${f.type}${f.ruleId ? ` ${f.ruleId}` : ''}${f.line ? ` @${f.line}` : ''}: ${f.detail}`
      );
    }
    if (!res.findings.length) console.log('no drift');
  }
  process.exitCode = res.findings.length ? 1 : 0;
}

if (isMain(import.meta.url)) main();
