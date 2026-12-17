/**
 * Read-only repo inspection helpers for the hybrid scripts (run-context, check-rules, run-doctor, ...).
 * Zero dependencies. Never reads env VALUES for display, never writes to the target repo, never uses the network.
 */
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostOf } from './redact.mjs';
import { loadProject } from './project.mjs';

const LIB_DIR = path.dirname(fileURLToPath(import.meta.url));
/** The kit checkout this script lives in (scripts/lib → kit root). */
export const KIT_ROOT = path.resolve(LIB_DIR, '..', '..');

export const norm = (p) => String(p).replace(/\\/g, '/');
export const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');

export const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  'playwright-report',
  'test-results',
  'stlc-evidence',
  'allure-results',
  'allure-report',
  '.next',
  '.cache',
  '.cursor',
  '.claude',
  'reports',
  'auth',
  '.run'
]);

export function exists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

export function isDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Text file read with a size cap; binary or oversized files return ''. */
export function readText(file, max = 300_000) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > max) return '';
    const buf = fs.readFileSync(file);
    if (buf.includes(0)) return '';
    return buf.toString('utf8');
  } catch {
    return '';
  }
}

export function git(cwd, args, timeout = 15_000) {
  const r = spawnSync('git', ['-c', 'core.quotepath=off', ...args], {
    cwd,
    encoding: 'utf8',
    timeout,
    maxBuffer: 20 * 1024 * 1024,
    windowsHide: true
  });
  if (r.error || r.status !== 0) return { ok: false, out: '', err: String(r.stderr || r.error?.message || '') };
  return { ok: true, out: String(r.stdout).replace(/\r\n/g, '\n') };
}

export function gitRoot(cwd) {
  const r = git(cwd, ['rev-parse', '--show-toplevel']);
  return r.ok ? path.resolve(r.out.trim()) : null;
}

const lines = (s) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

/** Recursively list files under `rel` (posix paths relative to root), skipping tool/output folders. */
export function walk(root, rel = '', { exts = null, max = 2000, ignore = IGNORE_DIRS } = {}) {
  const out = [];
  const start = path.join(root, rel);
  if (!isDir(start)) return out;
  const stack = [rel];
  while (stack.length && out.length < max) {
    const cur = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(path.join(root, cur), { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const next = cur ? `${cur}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!ignore.has(e.name)) stack.push(next);
      } else if (e.isFile() && (!exts || exts.has(path.extname(e.name)))) {
        out.push(next);
        if (out.length >= max) break;
      }
    }
  }
  return out.sort();
}

const CODE_EXT = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs']);
export const isCodeFile = (rel) => CODE_EXT.has(path.extname(rel));

function hasMatch(dir, re) {
  try {
    return fs.readdirSync(dir).find((n) => re.test(n)) || null;
  } catch {
    return null;
  }
}

/**
 * Repo kind from the files present. UI = pages/ + playwright.config.* + (locators/ or utils/fixtures.*);
 * API = src/modules + src/schemas + framework-tests; otherwise generic (core rules only).
 */
export function detectKind(root) {
  const has = (p) => exists(path.join(root, p));
  const pwConfig = hasMatch(root, /^playwright\.config\.(ts|js|mjs|cjs)$/);
  const fixtures = hasMatch(path.join(root, 'utils'), /^fixtures\.(ts|js)$/);
  const ui = {
    pages: isDir(path.join(root, 'pages')),
    pwConfig,
    locators: isDir(path.join(root, 'locators')),
    fixtures
  };
  const api = {
    modules: isDir(path.join(root, 'src', 'modules')),
    schemas: isDir(path.join(root, 'src', 'schemas')),
    frameworkTests: isDir(path.join(root, 'framework-tests'))
  };
  const evidence = [];
  if (api.modules && api.schemas && api.frameworkTests) {
    evidence.push('src/modules', 'src/schemas', 'framework-tests');
    return { kind: 'api', evidence };
  }
  if (ui.pages && ui.pwConfig && (ui.locators || ui.fixtures)) {
    evidence.push('pages/', ui.pwConfig, ui.locators ? 'locators/' : `utils/${ui.fixtures}`);
    return { kind: 'ui', evidence };
  }
  if (ui.pwConfig) evidence.push(`partial: ${ui.pwConfig} only (no pages/ + locators/ or utils/fixtures)`);
  else if (has('package.json')) evidence.push('no test automation UI or API layout found');
  else evidence.push('no package.json');
  return { kind: 'generic', evidence };
}

/** Where the global rule files live: AI_KIT_HOME/rules, ~/.ai-kit/rules, else the kit checkout next to the scripts. */
export function resolveRulesDir(env = process.env) {
  const candidates = [];
  if (env.AI_KIT_HOME) candidates.push({ dir: path.join(env.AI_KIT_HOME, 'rules'), source: 'AI_KIT_HOME' });
  candidates.push({ dir: path.join(os.homedir(), '.ai-kit', 'rules'), source: 'home' });
  candidates.push({ dir: path.join(KIT_ROOT, 'rules'), source: 'kit' });
  const core = loadProject(env).rules.core;
  for (const c of candidates) if (exists(path.join(c.dir, core))) return { ...c, dir: norm(path.resolve(c.dir)) };
  return null;
}

/** Rule files for a repo kind: core always, then UI or API, or the generic fallback. */
export function ruleFilesFor(kind, rulesDir, project = loadProject()) {
  if (!rulesDir) return { files: [], fallback: null };
  const f = (n) => norm(path.join(rulesDir, n));
  const r = project.rules;
  const files = [f(r.core)];
  let fallback = null;
  if (kind === 'ui' && exists(f(r.ui))) files.push(f(r.ui));
  else if (kind === 'api' && exists(f(r.api))) files.push(f(r.api));
  else if (kind === 'generic') {
    if (exists(f(r.generic))) files.push(f(r.generic));
    else {
      const std = norm(path.join(rulesDir, '..', 'docs', 'testing', 'playwright-standards.md'));
      if (exists(std)) fallback = std;
    }
  }
  return { files, fallback };
}

/** Default PR base: .ai-kit.json prBase, origin/HEAD, else the first of kc-main / main / master / develop that exists. */
export function defaultBase(root) {
  try {
    const j = JSON.parse(readText(path.join(root, '.ai-kit.json')) || '{}');
    const v = String(j.prBase || j.baseBranch || '').trim();
    if (v) return v;
  } catch {
    /* ignore */
  }
  const head = git(root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
  if (head.ok && head.out.trim()) return head.out.trim().replace(/^refs\/remotes\//, '');
  for (const b of [
    'origin/kc-main',
    'kc-main',
    'origin/main',
    'main',
    'origin/master',
    'master',
    'origin/develop',
    'develop'
  ]) {
    if (git(root, ['rev-parse', '--verify', '--quiet', b]).ok) return b;
  }
  return null;
}

export function currentBranch(root) {
  const r = git(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
  return r.ok ? r.out.trim() : null;
}

/** Changed files: staged, unstaged, untracked and committed vs the base. Counts are exact; lists are capped by the caller. */
export function changedFiles(root, base) {
  const staged = lines(git(root, ['diff', '--name-only', '--cached', '--diff-filter=ACMR']).out);
  const unstaged = lines(git(root, ['diff', '--name-only', '--diff-filter=ACMR']).out);
  const untracked = lines(git(root, ['ls-files', '--others', '--exclude-standard']).out);
  let committed = [];
  if (base) {
    const mb = git(root, ['merge-base', base, 'HEAD']);
    const from = mb.ok ? mb.out.trim() : base;
    committed = lines(git(root, ['diff', '--name-only', '--diff-filter=ACMR', `${from}..HEAD`]).out);
  }
  const all = [...new Set([...staged, ...unstaged, ...untracked, ...committed])].map(norm).sort();
  return {
    staged: staged.map(norm),
    unstaged: unstaged.map(norm),
    untracked: untracked.map(norm),
    committed: committed.map(norm),
    all
  };
}

/** Cache key part: HEAD + a hash of the working-tree state (porcelain status plus size/mtime of dirty files). */
export function dirtyKey(root) {
  const head = git(root, ['rev-parse', 'HEAD']);
  const status = git(root, ['status', '--porcelain']);
  if (!head.ok && !status.ok) return null;
  const parts = [head.ok ? head.out.trim() : 'nohead', status.out];
  for (const l of lines(status.out).slice(0, 500)) {
    const f = l.slice(3).replace(/^.* -> /, '');
    try {
      const st = fs.statSync(path.join(root, f));
      parts.push(`${f}:${st.size}:${Math.round(st.mtimeMs)}`);
    } catch {
      /* deleted */
    }
  }
  return sha1(parts.join('\n'));
}

/** Nearest AGENTS.md from `root` up to the git root (repo file wins over the global rules). */
export function nearestAgents(root, top) {
  let cur = path.resolve(root);
  const stop = top ? path.resolve(top) : cur;
  for (let i = 0; i < 8; i++) {
    const f = path.join(cur, 'AGENTS.md');
    if (exists(f)) return norm(f);
    if (cur === stop) break;
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  return null;
}

/** Variable NAMES from an env file. `hasValue` says whether the value is non-empty; values are never returned. */
export function envNames(file) {
  const text = readText(file, 100_000);
  const out = {};
  for (const l of text.split(/\r?\n/)) {
    const m = l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)$/);
    if (!m) continue;
    const v = m[2]
      .replace(/\s+#.*$/, '')
      .trim()
      .replace(/^['"]|['"]$/g, '');
    out[m[1]] = v !== '';
  }
  return out;
}

/** The only env values read for display: URL-ish keys, reduced to a hostname. */
function urlHostFromEnvFile(file) {
  const text = readText(file, 100_000);
  for (const l of text.split(/\r?\n/)) {
    const m = l.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*(?:BASE_URL|_URL|_HOST))\s*=\s*(.*)$/);
    if (!m) continue;
    const host = hostOf(m[2].replace(/\s+#.*$/, ''));
    if (host) return { key: m[1], host };
  }
  return null;
}

/** baseURL host: a literal in playwright.config.*, else a *BASE_URL / *_URL key in .env, else .env.example. */
export function baseUrlHost(root) {
  const cfg = hasMatch(root, /^playwright\.config\.(ts|js|mjs|cjs)$/);
  if (cfg) {
    const m = readText(path.join(root, cfg)).match(/baseURL\s*:\s*(['"`])([^'"`$]+)\1/);
    const host = m && hostOf(m[2]);
    if (host) return { host, source: cfg };
  }
  for (const f of ['.env', '.env.example']) {
    const r = urlHostFromEnvFile(path.join(root, f));
    if (r) return { host: r.host, source: `${f}:${r.key}` };
  }
  return null;
}

const NONPROD =
  /(^|[.-])(stage|staging|stg|test|testing|qa|dev|uat|sandbox|preprod|pre-prod|demo|localhost|local|int)([.-]|$)|^127\.|^10\.|^192\.168\.|\.local$|^localhost$/i;
const PROD = /(^|[.-])(prod|production|live)([.-]|$)/i;

/** 'nonprod' | 'prod' | 'unknown'. KC_NONPROD_HOSTS / KC_PROD_HOSTS (comma lists of host substrings) override the heuristic. */
export function classifyHost(host, env = process.env) {
  const h = String(host || '').toLowerCase();
  if (!h) return 'unknown';
  const list = (v) =>
    String(v || '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
  if (list(env.KC_PROD_HOSTS).some((s) => h.includes(s))) return 'prod';
  if (list(env.KC_NONPROD_HOSTS).some((s) => h.includes(s))) return 'nonprod';
  if (PROD.test(h)) return 'prod';
  if (NONPROD.test(h)) return 'nonprod';
  return 'unknown';
}

export function readJson(file) {
  try {
    return JSON.parse(readText(file, 2_000_000));
  } catch {
    return null;
  }
}

export function aiKitHome(env = process.env) {
  return env.AI_KIT_HOME ? path.resolve(env.AI_KIT_HOME) : path.join(os.homedir(), '.ai-kit');
}

export function kitVersion() {
  return readJson(path.join(KIT_ROOT, 'package.json'))?.version || null;
}

/** Cap a list and say how many were cut. */
export function cap(list, n) {
  return { items: list.slice(0, n), more: Math.max(0, list.length - n) };
}

