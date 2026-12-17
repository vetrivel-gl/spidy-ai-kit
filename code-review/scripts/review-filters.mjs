/**
 * Post-processing for code-review-scan.mjs:
 *
 * - groupRepeatedHits(): one finding per rule + file when a rule fires many times in one file, and a cap on how many
 *   files one rule may report (large legacy repos stay readable; the score counts each group once).
 * - loadSuppressions() / applySuppressions(): `.review/suppressions.yml` (or `.json`) — accepted exceptions with a
 *   reason, owner and optional expiry, so they stop coming back in every review.
 * - changedSince(): line set changed between an earlier reviewed commit and the head (incremental /re-review).
 * - loadToolFindings(): results from real tools (scripts/tool-checks.mjs: npm audit, gitleaks, semgrep, eslint, tsc …),
 *   kept only when they land on the files / lines this diff changes.
 * - toSarif(): SARIF 2.1.0 for GitHub code scanning annotations.
 * - kitVersionInfo(): the kit version and warnings for installed copies that are older.
 *
 * Nothing here throws on bad input: a missing or unreadable file means "no data", and the reason goes to warnings.
 */

import fs from 'node:fs';
import path from 'node:path';
import { centralReportsDir, reportsDirForRepo } from './report-paths.mjs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const norm = (p) => String(p || '').replace(/\\/g, '/');
const SEV_RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 };

// --- Grouping -------------------------------------------------------------------------------------

/**
 * @param {object[]} hits mechanical findings (already enriched)
 * @param {{ perFile?: number, perRule?: number }} opts group when a rule hits a file >= perFile times; keep at most perRule files per rule
 * @returns {{ hits: object[], grouped: { rule: string, file: string, count: number }[], truncated: { rule: string, files: number, hits: number, kept: number }[] }}
 */
export function groupRepeatedHits(hits, { perFile = 4, perRule = 25 } = {}) {
  const byKey = new Map();
  const order = [];
  for (const h of hits) {
    const key = `${h.rule}\u0000${h.file}`;
    if (!byKey.has(key)) {
      byKey.set(key, []);
      order.push(key);
    }
    byKey.get(key).push(h);
  }
  const grouped = [];
  const merged = [];
  for (const key of order) {
    const list = byKey.get(key);
    // Already one aggregated hit, or few hits: keep as they are.
    if (list.length < perFile || list.some((h) => h.count)) {
      merged.push(...list);
      continue;
    }
    list.sort((a, b) => (a.line || 0) - (b.line || 0));
    const first = list[0];
    const lines = list.map((h) => h.line).filter((n) => Number.isFinite(n));
    const shown = lines.slice(0, 15);
    merged.push({
      ...first,
      count: list.length,
      lines: shown,
      grouped: true,
      hint: `${first.hint || ''} (${list.length} in this file: lines ${shown.join(', ')}${lines.length > shown.length ? ', …' : ''} — one finding for the file)`.trim()
    });
    grouped.push({ rule: first.rule, file: first.file, count: list.length });
  }

  // Per-rule cap across files.
  const perRuleFiles = new Map();
  const out = [];
  const truncated = new Map();
  for (const h of merged) {
    const files = perRuleFiles.get(h.rule) || new Set();
    perRuleFiles.set(h.rule, files);
    if (!files.has(h.file) && files.size >= perRule) {
      const t = truncated.get(h.rule) || { rule: h.rule, files: perRule, hits: 0, kept: perRule };
      t.files += 1;
      t.hits += h.count || 1;
      truncated.set(h.rule, t);
      continue;
    }
    files.add(h.file);
    out.push(h);
  }
  return { hits: out, grouped, truncated: [...truncated.values()] };
}

// --- Suppressions ---------------------------------------------------------------------------------

function globToRe(glob) {
  const g = norm(glob).replace(/^\.\//, '');
  const re = g
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\/\*\*$/g, '\u0001')
    .replace(/\*\*\//g, '\u0000')
    .replace(/\*\*/g, '\u0002')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    // eslint-disable-next-line no-control-regex -- placeholder characters of the glob conversion, on purpose
    .replace(/\u0001/g, '(?:/.*)?')
    // eslint-disable-next-line no-control-regex -- placeholder characters of the glob conversion, on purpose
    .replace(/\u0000/g, '(?:.*/)?')
    // eslint-disable-next-line no-control-regex -- placeholder characters of the glob conversion, on purpose
    .replace(/\u0002/g, '.*');
  return new RegExp(`^${re}$`, 'i');
}

/** Minimal YAML for a list of flat maps (`- key: value` items). Enough for suppressions; no anchors / nesting. */
function parseSimpleYamlList(text) {
  const items = [];
  let cur = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, '');
    if (!line.trim() || /^\s*#/.test(raw)) continue;
    const start = /^\s*-\s+([\w-]+)\s*:\s*(.*)$/.exec(line);
    const cont = /^\s+([\w-]+)\s*:\s*(.*)$/.exec(line);
    const unq = (v) => v.trim().replace(/^['"]|['"]$/g, '');
    if (start) {
      cur = { [start[1]]: unq(start[2]) };
      items.push(cur);
    } else if (cont && cur) {
      cur[cont[1]] = unq(cont[2]);
    }
  }
  return items;
}

/**
 * @returns {{ entries: object[], file: string|null, warnings: string[] }}
 * Entry fields: rule (id or glob, required), path (glob, default **), contains (substring of snippet), reason (required),
 * owner, expires (YYYY-MM-DD).
 */
export function loadSuppressions(repo) {
  const warnings = [];
  const entries = [];
  const files = [];
  const today = new Date().toISOString().slice(0, 10);
  const parse = (file, label) => {
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      return false;
    }
    let raw = [];
    try {
      raw = file.endsWith('.json') ? JSON.parse(text) : parseSimpleYamlList(text);
      if (!Array.isArray(raw)) raw = raw?.suppressions || [];
    } catch (e) {
      warnings.push(`Suppressions file ${label} could not be read: ${e.message}`);
      return true;
    }
    files.push(label);
    for (const e of raw) {
      if (!e?.rule || !e?.reason) {
        warnings.push(`Suppression without rule or reason ignored in ${label}: ${JSON.stringify(e).slice(0, 120)}`);
        continue;
      }
      if (e.expires && String(e.expires) < today) {
        warnings.push(
          `Suppression for ${e.rule} on ${e.path || '**'} expired ${e.expires} — the hits are reported again.`
        );
        continue;
      }
      entries.push({ ...e, source: label, ruleRe: globToRe(e.rule), pathRe: globToRe(e.path || '**') });
    }
    return true;
  };
  // The team's file in the repo (first one found), then the false positives learned on this machine.
  for (const rel of ['.review/suppressions.yml', '.review/suppressions.yaml', '.review/suppressions.json']) {
    if (parse(path.join(repo, rel), rel)) break;
  }
  if (centralReportsDir()) {
    const learned = path.join(reportsDirForRepo(repo), LEARNED_FILE);
    parse(learned, learned.replace(/\\/g, '/'));
  }
  return { entries, file: files.length ? files.join(', ') : null, warnings };
}

const LEARNED_FILE = 'learned-suppressions.yml';

/** Where a new dismissal goes: the central folder (personal, outside the repo) or the repo's shared file. */
export function learnedSuppressionsFile(repo, { shared = false } = {}) {
  if (!shared && centralReportsDir()) return path.join(reportsDirForRepo(repo), LEARNED_FILE);
  return path.join(repo, '.review', 'suppressions.yml');
}

/** Quote a value for the simple YAML list reader (no escapes: pick a quote the value does not contain). */
function yamlValue(v) {
  const s = String(v ?? '')
    .replace(/\r?\n.*$/s, '')
    .replace(/\s+#.*$/, '')
    .trim();
  if (!s.includes("'")) return `'${s}'`;
  if (!s.includes('"')) return `"${s}"`;
  return `'${s.slice(0, s.indexOf("'")).trim()}'`;
}

/**
 * Append suppressions (rule, path, contains?, reason, owner?, expires?) to a YAML file; skips ones already there.
 * @returns {{ added: number, skipped: number }}
 */
export function appendSuppressions(file, list, { by = 'kit' } = {}) {
  let current = '';
  try {
    current = fs.readFileSync(file, 'utf8');
  } catch {
    /* new file */
  }
  const have = new Set(
    parseSimpleYamlList(current).map((e) => `${e.rule}\u0000${e.path || '**'}\u0000${e.contains || ''}`)
  );
  const lines = [];
  let skipped = 0;
  for (const e of list) {
    const contains = e.contains ? String(e.contains).trim().slice(0, 80) : '';
    const containsVal = contains ? yamlValue(contains).slice(1, -1) : '';
    const key = `${e.rule}\u0000${e.path || '**'}\u0000${containsVal}`;
    if (have.has(key)) {
      skipped++;
      continue;
    }
    have.add(key);
    lines.push(`- rule: ${yamlValue(e.rule)}`, `  path: ${yamlValue(e.path || '**')}`);
    if (containsVal) lines.push(`  contains: ${yamlValue(contains)}`);
    lines.push(`  reason: ${yamlValue(e.reason)}`);
    if (e.owner) lines.push(`  owner: ${yamlValue(e.owner)}`);
    if (e.expires) lines.push(`  expires: ${e.expires}`);
  }
  if (lines.length) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const head = current
      ? current.endsWith('\n')
        ? ''
        : '\n'
      : '# False positives — the scan does not report these. Each needs a reason; expired entries are reported again.\n';
    fs.appendFileSync(
      file,
      `${current ? head : head}# added ${new Date().toISOString().slice(0, 10)} by ${by}\n${lines.join('\n')}\n`
    );
  }
  return { added: lines.length ? list.length - skipped : 0, skipped };
}

export function applySuppressions(hits, entries) {
  if (!entries.length) return { hits, suppressed: [] };
  const kept = [];
  const counts = new Map();
  for (const h of hits) {
    const e = entries.find(
      (x) =>
        x.ruleRe.test(String(h.rule || '')) &&
        x.pathRe.test(norm(h.file)) &&
        (!x.contains || String(h.snippet || '').includes(x.contains))
    );
    if (!e) {
      kept.push(h);
      continue;
    }
    const key = `${e.rule}\u0000${e.path || '**'}`;
    const c = counts.get(key) || {
      rule: e.rule,
      path: e.path || '**',
      reason: e.reason,
      owner: e.owner || null,
      expires: e.expires || null,
      hits: 0
    };
    c.hits += h.count || 1;
    counts.set(key, c);
  }
  return { hits: kept, suppressed: [...counts.values()] };
}

// --- Incremental review ---------------------------------------------------------------------------

/**
 * Lines added / changed between `since` and `head` (local git). Returns null when either commit is not available.
 * @returns {Map<string, Set<number>> | null}
 */
export function changedSince(repo, since, head = 'HEAD') {
  const has = (ref) => spawnSync('git', ['cat-file', '-e', `${ref}^{commit}`], { cwd: repo }).status === 0;
  if (!since || !has(since) || !has(head)) return null;
  const r = spawnSync('git', ['diff', '--unified=0', '--no-color', since, head], {
    cwd: repo,
    encoding: 'utf8',
    maxBuffer: 50 * 1024 * 1024
  });
  if (r.status !== 0) return null;
  const map = new Map();
  let file = null;
  for (const line of r.stdout.split('\n')) {
    if (line.startsWith('+++ ')) {
      file = line.slice(4).replace(/^b\//, '').trim();
      if (file === '/dev/null') file = null;
      else if (!map.has(file)) map.set(file, new Set());
      continue;
    }
    const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (m && file) {
      const start = Number(m[1]);
      const len = m[2] === undefined ? 1 : Number(m[2]);
      for (let i = 0; i < len; i++) map.get(file).add(start + i);
    }
  }
  return map;
}

// --- Tool findings --------------------------------------------------------------------------------

/**
 * @param {string} file JSON from scripts/tool-checks.mjs: { tools: [{ tool, ran, findings: [{ rule, severity, file, line, message }] }] }
 * @param {Map<string, Set<number>>} addedByFile changed lines per file (repo-relative)
 */
export function loadToolFindings(file, addedByFile) {
  const warnings = [];
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return { findings: [], summary: [], warnings: [`Tool results ${file} could not be read: ${e.message}`] };
  }
  const findings = [];
  const summary = [];
  for (const t of doc.tools || []) {
    let kept = 0;
    let dropped = 0;
    for (const f of t.findings || []) {
      const p = norm(f.file);
      // Repo-wide results (dependency advisories) have no file; keep them, they concern the whole change.
      const inDiff = !p || addedByFile.has(p);
      const onLine = !p || !f.line || !addedByFile.get(p)?.size || addedByFile.get(p).has(Number(f.line));
      if (!inDiff || !onLine) {
        dropped++;
        continue;
      }
      kept++;
      findings.push({
        severity: ['Critical', 'High', 'Medium', 'Low'].includes(f.severity) ? f.severity : 'Medium',
        rule: `tool:${t.tool}/${f.rule || 'finding'}`,
        file: p || 'repo',
        line: Number(f.line) || 1,
        status: 'modified',
        scope: p ? 'tool-on-changed-lines' : 'tool-repo-wide',
        snippet: String(f.message || '').slice(0, 160),
        hint: `${t.tool}: ${String(f.message || '').slice(0, 200)}`,
        fixGate: f.fixGate || (f.severity === 'Critical' || f.severity === 'High' ? 'mandatory' : 'recommended'),
        source: 'tool'
      });
    }
    summary.push({ tool: t.tool, ran: t.ran !== false, reason: t.reason || null, kept, dropped });
  }
  return { findings, summary, warnings };
}

// --- SARIF ----------------------------------------------------------------------------------------

export function toSarif(hits, { toolName = 'code-review-kit', version = '0.0.0' } = {}) {
  const level = (s) => (s === 'Critical' || s === 'High' ? 'error' : s === 'Medium' ? 'warning' : 'note');
  const rules = new Map();
  const results = [];
  for (const h of hits) {
    if (!rules.has(h.rule)) {
      rules.set(h.rule, {
        id: h.rule,
        name: h.rule,
        shortDescription: { text: h.rule },
        fullDescription: { text: String(h.hint || h.rule).slice(0, 1000) },
        defaultConfiguration: { level: level(h.severity) },
        properties: { tags: [h.category || 'code-review'], 'problem.severity': level(h.severity) }
      });
    }
    if (!h.file || h.file === 'repo') continue;
    results.push({
      ruleId: h.rule,
      level: level(h.severity),
      message: {
        text: `[${h.severity}${h.fixGate ? ` · ${h.fixGate}` : ''}] ${String(h.hint || h.rule).slice(0, 900)}`
      },
      locations: [
        {
          physicalLocation: {
            artifactLocation: { uri: norm(h.file) },
            region: { startLine: Math.max(1, Number(h.line) || 1) }
          }
        }
      ]
    });
  }
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: { name: toolName, version, informationUri: 'https://github.com/', rules: [...rules.values()] }
        },
        results
      }
    ]
  };
}

// --- Kit version ----------------------------------------------------------------------------------

const cmpVer = (a, b) => {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};

/**
 * The version of the kit this script belongs to, and warnings for installed copies (repo / user folder) that are older.
 * @param {string} scriptDir directory of the scan script
 * @param {string} repo repo under review
 */
export function kitVersionInfo(scriptDir, repo) {
  const read = (p) => {
    try {
      return fs.readFileSync(p, 'utf8').trim();
    } catch {
      return null;
    }
  };
  const skill = (base) => path.join(base, 'skills', 'code-review', 'VERSION');
  const own =
    read(path.join(scriptDir, '..', 'cursor', 'skills', 'code-review', 'VERSION')) ||
    read(skill(path.join(scriptDir, '..', '.claude'))) ||
    read(skill(path.join(scriptDir, '..', '.cursor'))) ||
    read(path.join(scriptDir, '..', '.github', 'code-review', 'VERSION')) ||
    read(path.join(scriptDir, '..', 'skills', 'code-review', 'VERSION'));
  const warnings = [];
  if (!own) return { version: null, warnings };
  const home = os.homedir();
  const copies = [
    skill(path.join(repo, '.claude')),
    skill(path.join(repo, '.cursor')),
    path.join(repo, '.github', 'code-review', 'VERSION'),
    skill(path.join(home, '.claude')),
    skill(path.join(home, '.cursor'))
  ];
  for (const c of copies) {
    const v = read(c);
    if (v && cmpVer(v, own) < 0) {
      warnings.push(
        `Installed kit copy ${norm(c).replace(/\/VERSION$/, '')} is version ${v}; the kit is ${own}. Re-run install.mjs (--global for the user folder).`
      );
    }
  }
  return { version: own, warnings };
}

export { SEV_RANK };
