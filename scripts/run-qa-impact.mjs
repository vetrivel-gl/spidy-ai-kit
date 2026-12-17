#!/usr/bin/env node
/**
 * /qa impact — which specs and modules use the files you changed, and the risk. No model.
 *
 *   node <ai-kit>/scripts/run-qa-impact.mjs                     branch changes (committed since the base,
 *                                                              staged, unstaged, untracked)
 *   node <ai-kit>/scripts/run-qa-impact.mjs --base develop      compare with another base branch
 *   node <ai-kit>/scripts/run-qa-impact.mjs pages/LoginPage.ts  given files
 *
 * Follows imports (relative paths and tsconfig "paths" aliases) from each changed file up to the
 * spec files that use it. Risk: High = shared config / fixtures / setup, or 2+ modules, or 10+ specs;
 * Medium = 4+ specs; Low otherwise. Prints the command to re-run every affected spec.
 * Writes .cursor/last-run/qa-impact.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';
import { defaultBase, runMeta } from './run-meta.mjs';
import { changedFiles as branchChanges } from './select-affected-tests.mjs';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  'playwright-report',
  'test-results',
  '.cursor',
  '.claude',
  '.github',
  'docs'
]);
const CODE = /\.[cm]?[jt]sx?$/i;
const SPEC = /\.(spec|test)\.[cm]?[jt]sx?$/i;
const SHARED =
  /(^|\/)(playwright\.config\.[cm]?[jt]s|global[-.]?(setup|teardown)\.[cm]?[jt]s|fixtures?(\/|\.[cm]?[jt]s$)|test-data\/|testdata\/|\.env)/i;

export function listCode(root) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name));
      } else if (CODE.test(e.name)) out.push(path.relative(root, path.join(dir, e.name)).replace(/\\/g, '/'));
    }
  };
  walk(root);
  return out;
}

/** tsconfig is JSON with comments and trailing commas. Strips both outside strings (`"@src/*"` stays). */
export function parseJsonc(text) {
  let out = '';
  let str = false;
  const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (str) {
      out += c;
      if (c === '\\') {
        out += s[++i] || '';
        continue;
      }
      if (c === '"') str = false;
    } else if (c === '"') {
      str = true;
      out += c;
    } else if (c === '/' && s[i + 1] === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && s[i + 1] === '*') {
      i += 2;
      while (i < s.length && !(s[i] === '*' && s[i + 1] === '/')) i++;
      i++;
    } else out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

export function readAliases(root) {
  try {
    const cfg = parseJsonc(fs.readFileSync(path.join(root, 'tsconfig.json'), 'utf8'));
    const base = (cfg.compilerOptions && cfg.compilerOptions.baseUrl) || '.';
    const paths = (cfg.compilerOptions && cfg.compilerOptions.paths) || {};
    return Object.entries(paths).map(([k, v]) => ({
      prefix: k.replace(/\*$/, ''),
      target: path.posix.join(base, String(v[0] || '').replace(/\*$/, ''))
    }));
  } catch {
    return [];
  }
}

const strip = (f) =>
  f
    .replace(/\\/g, '/')
    .replace(/\.[cm]?[jt]sx?$/i, '')
    .replace(/\/index$/, '');

export function importsOf(text) {
  return [
    ...String(text).matchAll(
      /(?:import|export)\s[^'"`]*?from\s*['"`]([^'"`]+)['"`]|require\(\s*['"`]([^'"`]+)['"`]\s*\)|import\(\s*['"`]([^'"`]+)['"`]\s*\)/g
    )
  ].map((m) => m[1] || m[2] || m[3]);
}

/** Map: file → files that import it. */
export function buildReverseGraph(files, read, aliases = []) {
  const known = new Map(files.map((f) => [strip(f), f]));
  const rev = new Map(files.map((f) => [f, new Set()]));
  for (const f of files) {
    for (const spec of importsOf(read(f))) {
      let target = null;
      if (spec.startsWith('.')) target = strip(path.posix.normalize(path.posix.join(path.posix.dirname(f), spec)));
      else {
        const a = aliases.find((x) => spec.startsWith(x.prefix));
        if (a) target = strip(path.posix.normalize(path.posix.join(a.target, spec.slice(a.prefix.length))));
      }
      const hit = target && known.get(target);
      if (hit && hit !== f) rev.get(hit).add(f);
    }
  }
  return rev;
}

export function moduleOf(file) {
  const parts = file.split('/');
  // The last test folder in the path, so tests/specs/Orders/a.spec.ts is module Orders, not specs.
  const i = parts.findLastIndex((p) => /^(tests?|e2e|specs?|ui-tests|playwright)$/i.test(p));
  const after = i >= 0 ? parts.slice(i + 1, -1) : parts.slice(0, -1);
  return after[0] || 'root';
}

const SUITE_WIDE = /(^|\/)(playwright\.config\.[cm]?[jt]s|global[-.]?(setup|teardown)\.[cm]?[jt]s)$/i;

/** Specs a Playwright config or global setup/teardown applies to: every spec under its folder. */
export function suiteSpecs(file, files) {
  const dir = path.posix.dirname(file);
  const prefix = dir === '.' ? '' : `${dir}/`;
  return files.filter((f) => SPEC.test(f) && f.startsWith(prefix));
}

export function impactOf(changed, files, rev) {
  const rows = [];
  for (const c of changed) {
    const seen = new Set([c]);
    const queue = [c];
    const specs = new Set(SPEC.test(c) ? [c] : []);
    // Config and global setup are loaded by the runner, not imported, so the graph never reaches the specs.
    if (SUITE_WIDE.test(c)) {
      for (const f of suiteSpecs(c, files)) {
        specs.add(f);
        seen.add(f);
      }
    }
    while (queue.length) {
      const cur = queue.shift();
      for (const user of rev.get(cur) || []) {
        if (seen.has(user)) continue;
        seen.add(user);
        if (SPEC.test(user)) specs.add(user);
        queue.push(user);
      }
    }
    const list = [...specs].sort();
    const modules = [...new Set(list.map(moduleOf))];
    const shared = SHARED.test(c);
    const risk = shared || modules.length >= 2 || list.length >= 10 ? 'High' : list.length >= 4 ? 'Medium' : 'Low';
    rows.push({ file: c, specs: list, modules, shared, risk, users: seen.size - 1 });
  }
  return rows;
}

/** Base branch: --base, then .ai-kit.json / profile prBase, then master. */
export function baseBranch(argv = process.argv, root = process.cwd()) {
  const i = argv.indexOf('--base');
  if (i >= 0 && argv[i + 1]) return argv[i + 1];
  for (const rel of ['.ai-kit.json']) {
    try {
      const json = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
      const value = String(json.prBase || json.baseBranch || '').trim();
      if (value && !value.includes('CONFIRM')) return value;
    } catch {
      /* try the next file */
    }
  }
  return defaultBase(root);
}

function changedFiles(base) {
  return branchChanges(base)
    .map((f) => f.replace(/\\/g, '/'))
    .filter((f) => CODE.test(f) || SHARED.test(f));
}

export function formatImpact(rows) {
  if (!rows.length) return 'No changed test or code files.';
  const order = { High: 0, Medium: 1, Low: 2 };
  const overall = rows.reduce((a, r) => (order[r.risk] < order[a] ? r.risk : a), 'Low');
  const all = [...new Set(rows.flatMap((r) => r.specs))].sort();
  const lines = [
    '# QA impact',
    '',
    `Overall risk: **${overall}** · ${all.length} spec(s) to re-run`,
    '',
    '| Changed file | Used by specs | Modules | Risk |',
    '|---|---|---|---|'
  ];
  for (const r of rows) {
    lines.push(
      `| ${r.file} | ${r.specs.length} | ${r.modules.join(', ') || '—'} | ${r.risk}${r.shared ? ' (shared config / fixtures)' : ''} |`
    );
  }
  if (all.length) {
    lines.push(
      '',
      'Re-run all affected specs (no retries, so flaky passes do not hide a break):',
      '',
      '```',
      `npx playwright test ${all.slice(0, 40).join(' ')} --retries=0`,
      '```'
    );
    if (all.length > 40) lines.push(`(${all.length - 40} more in .cursor/last-run/qa-impact.json)`);
  }
  if (overall === 'High') {
    lines.push('', 'High risk: re-run every module listed before you push, and tell the owners of the other modules.');
  }
  return lines.join('\n');
}

function main() {
  const argv = process.argv.slice(2);
  const args = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--base');
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('Usage: node <ai-kit>/scripts/run-qa-impact.mjs [--base <branch>] [file ...]');
    return 0;
  }
  const root = process.cwd();
  const files = listCode(root);
  const changed = (args.length ? args : changedFiles(baseBranch())).map((f) => f.replace(/\\/g, '/'));
  const cache = new Map();
  const read = (f) => {
    if (!cache.has(f)) {
      try {
        cache.set(f, fs.readFileSync(path.join(root, f), 'utf8'));
      } catch {
        cache.set(f, '');
      }
    }
    return cache.get(f);
  };
  const rev = buildReverseGraph(files, read, readAliases(root));
  const rows = impactOf(changed, files, rev);
  lastRunDir(root);
  fs.writeFileSync(
    path.join(root, '.cursor', 'last-run', 'qa-impact.json'),
    `${JSON.stringify({ at: new Date().toISOString(), ...runMeta(), rows }, null, 2)}\n`
  );
  console.log(formatImpact(rows));
  return 0;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) process.exit(main());
