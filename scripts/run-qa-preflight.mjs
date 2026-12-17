#!/usr/bin/env node
/**
 * /qa preflight — check generic test prerequisites before a run. No model. Changes nothing.
 *
 *   node <ai-kit>/scripts/run-qa-preflight.mjs                 suite found automatically
 *   node <ai-kit>/scripts/run-qa-preflight.mjs <test-url>      also check that URL answers
 *   options: --dir <suite folder with playwright.config>
 *
 * Checks: config file · test folder · @playwright/test installed · browsers installed · base URL set and
 * reachable · env variables the config and tests read (names only, values never printed) · saved login
 * (storageState) file · globalSetup / globalTeardown files. Project-specific prerequisites (mandatory fields,
 * site settings, templates) belong in docs/testing/qa-context.md — listed at the end, not guessed.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';
import { looksLikeProd } from './run-cd-tests.mjs';
import { envSelection, findSuiteDir, playwrightCli, prodCheck, stripComments, suiteTargets } from './run-qa-rerun.mjs';

const OK = 'ok';
const WARN = 'check';
const FAIL = 'missing';

function read(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

export function configFile(dir) {
  return fs.readdirSync(dir).find((f) => /^playwright\.config\.[cm]?[jt]s$/.test(f)) || null;
}

/** Values read from the config text (no execution). */
/** A config path as Node resolves it: as written, or with a .ts / .js / .mjs / .cjs extension. */
export function resolveFile(dir, f) {
  const base = path.resolve(dir, f);
  return (
    ['', '.ts', '.js', '.mjs', '.cjs', '.mts', '.cts']
      .map((e) => base + e)
      .find((p) => fs.existsSync(p) && fs.statSync(p).isFile()) || null
  );
}

export function readConfig(raw) {
  const text = stripComments(raw);
  // `key: './x'` or `key: require.resolve('./x')`
  const str = (key) => {
    const m = text.match(new RegExp(`\\b${key}\\s*:\\s*(?:require\\.resolve\\(\\s*)?(['"\`])([^'"\`]+)\\1`));
    return m ? m[2] : null;
  };
  const baseEnv = text.match(/baseURL\s*:\s*process\.env\.([A-Z0-9_]+)/);
  return {
    testDir: str('testDir') || './',
    baseURL: str('baseURL'),
    baseURLEnv: baseEnv ? baseEnv[1] : null,
    storageState: str('storageState'),
    globalSetup: str('globalSetup'),
    globalTeardown: str('globalTeardown')
  };
}

export function envNames(texts) {
  const names = new Set();
  for (const t of texts) {
    for (const m of String(t).matchAll(/process\.env\.([A-Z][A-Z0-9_]+)|process\.env\[['"]([A-Z][A-Z0-9_]+)['"]\]/g)) {
      names.add(m[1] || m[2]);
    }
  }
  for (const n of ['CI', 'NODE_ENV', 'DEBUG', 'PWDEBUG', 'HOME', 'PATH', 'USER', 'PORT']) names.delete(n);
  return [...names].sort();
}

function listFiles(dir, re, max = 400) {
  const out = [];
  const walk = (d) => {
    if (out.length >= max || !fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (out.length >= max) return;
      if (e.isDirectory()) {
        if (!['node_modules', '.git', 'playwright-report', 'test-results'].includes(e.name)) walk(path.join(d, e.name));
      } else if (re.test(e.name)) out.push(path.join(d, e.name));
    }
  };
  walk(dir);
  return out;
}

function dotenvNames(dir) {
  const names = new Set();
  for (const f of ['.env', '.env.local', '.env.test']) {
    for (const line of read(path.join(dir, f)).split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=/);
      if (m) names.add(m[1]);
    }
  }
  return names;
}

function browsersInstalled() {
  const dirs = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    path.join(os.homedir(), '.cache', 'ms-playwright'),
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright'),
    path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright')
  ].filter(Boolean);
  return dirs.some((d) => fs.existsSync(d) && fs.readdirSync(d).some((n) => /^(chromium|firefox|webkit)/.test(n)));
}

async function reachable(url) {
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(10000) });
    return { ok: res.status < 500, note: `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, note: e.name === 'TimeoutError' ? 'no answer in 10 s (VPN?)' : e.message };
  }
}

export async function preflight({ root = process.cwd(), dir = null, url = null } = {}) {
  const rows = [];
  const add = (check, result, note) => rows.push({ check, result, note });
  const suite = dir ? path.resolve(dir) : findSuiteDir(root);
  if (!suite || !fs.existsSync(suite)) {
    add('Playwright config', FAIL, 'no playwright.config in the repo root or two levels down (use --dir)');
    return { suite: null, rows };
  }
  const cfgName = configFile(suite);
  const cfgText = read(path.join(suite, cfgName));
  const cfg = readConfig(cfgText);
  add('Playwright config', OK, path.relative(root, path.join(suite, cfgName)) || cfgName);
  const testDir = path.resolve(suite, cfg.testDir);
  const specs = listFiles(testDir, /\.(spec|test)\.[cm]?[jt]sx?$/);
  add('Test folder', specs.length ? OK : FAIL, `${path.relative(root, testDir) || '.'} · ${specs.length} spec file(s)`);
  add(
    '@playwright/test installed',
    playwrightCli(suite) ? OK : FAIL,
    playwrightCli(suite) ? 'found' : 'run your package install in the suite folder'
  );
  add(
    'Browsers installed',
    browsersInstalled() ? OK : WARN,
    browsersInstalled()
      ? 'found'
      : 'not found in the default folder — run `npx playwright install` if tests cannot start a browser'
  );

  // Every URL the suite can reach (all baseURLs, env values, `||` fallbacks). Production is never contacted.
  const targets = suiteTargets(suite);
  const all = [...new Set([...(url ? [url] : []), ...targets.urls])];
  const prod = all.filter((u) => /^https?:\/\//i.test(u) && looksLikeProd(u));
  if (prod.length) {
    add(
      'Base URL',
      FAIL,
      `${prod.map((u) => new URL(u).origin).join(', ')} looks like production — refused, not contacted. Use a test environment.`
    );
  } else if (all.length) {
    for (const u of all.slice(0, 3)) {
      const r = await reachable(u);
      add('Base URL reachable', r.ok ? OK : FAIL, `${new URL(u).origin} · ${r.note}`);
    }
  }
  const envSel = url ? null : envSelection(root, null);
  const envGuard = envSel ? prodCheck(targets, null, envSel) : null;
  if (envGuard && !prod.length) {
    add(
      'Test environment',
      envGuard.ok ? OK : FAIL,
      envGuard.ok ? `${envGuard.note} — the suite picks its site from this` : envGuard.why
    );
  } else if (!url && targets.unresolved.length) {
    add('Base URL', FAIL, `cannot verify: ${targets.unresolved.join('; ')}`);
  }
  if (!envGuard && !url && !targets.unresolved.length && !all.length && !targets.found) {
    add('Base URL', WARN, 'no baseURL in the config — tests must use full URLs; pass one: /qa preflight <test-url>');
  }

  const extra = [cfg.globalSetup, cfg.globalTeardown]
    .filter(Boolean)
    .map((f) => read(resolveFile(suite, f) || path.resolve(suite, f)));
  const names = envNames([cfgText, ...extra, ...specs.slice(0, 200).map(read)]);
  const fromFile = dotenvNames(suite);
  const missing = names.filter((n) => !process.env[n] && !fromFile.has(n));
  if (names.length) {
    add(
      'Env variables',
      missing.length ? WARN : OK,
      missing.length
        ? `not set here: ${missing.slice(0, 12).join(', ')}${missing.length > 12 ? ' …' : ''} (may be set by CI or a loader)`
        : `${names.length} referenced, all set`
    );
  }

  if (cfg.storageState) {
    const f = path.resolve(suite, cfg.storageState);
    const exists = fs.existsSync(f);
    const made = cfg.globalSetup && /storageState/.test(extra[0] || '');
    add(
      'Saved login (storageState)',
      exists ? OK : made ? WARN : FAIL,
      exists ? path.relative(root, f) : made ? 'created by globalSetup at run time' : `${cfg.storageState} not found`
    );
  }
  for (const [label, f] of [
    ['globalSetup', cfg.globalSetup],
    ['globalTeardown', cfg.globalTeardown]
  ]) {
    if (f) add(label, resolveFile(suite, f) ? OK : FAIL, f);
  }
  return { suite, rows };
}

export function formatPreflight({ suite, rows }, root = process.cwd()) {
  const bad = rows.filter((r) => r.result === FAIL).length;
  const warn = rows.filter((r) => r.result === WARN).length;
  const lines = [
    `# QA preflight${suite ? ` — ${path.relative(root, suite) || '.'}` : ''}`,
    '',
    '| Check | Result | Note |',
    '|---|---|---|'
  ];
  for (const r of rows) lines.push(`| ${r.check} | ${r.result} | ${r.note} |`);
  lines.push(
    '',
    bad
      ? `${bad} missing — fix these before running, or failures will be environment noise.`
      : warn
        ? `Ready, with ${warn} item(s) to check.`
        : 'Ready to run.'
  );
  lines.push(
    'Project-specific prerequisites (site settings, mandatory fields, templates, test users): see the UI tests / Regression sections of `docs/testing/qa-context.md`. Nothing was changed.'
  );
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: node <ai-kit>/scripts/run-qa-preflight.mjs [test-url] [--dir <suite folder>]');
    return 0;
  }
  const i = args.indexOf('--dir');
  const dir = i >= 0 ? args[i + 1] : null;
  const url = args.find((a) => /^https?:\/\//i.test(a)) || null;
  const result = await preflight({ dir, url });
  const text = formatPreflight(result);
  console.log(text);
  lastRunDir(process.cwd());
  fs.writeFileSync(
    path.join(process.cwd(), '.cursor', 'last-run', 'qa-preflight.json'),
    `${JSON.stringify({ at: new Date().toISOString(), ...result }, null, 2)}\n`
  );
  return result.rows.some((r) => r.result === FAIL) ? 1 : 0;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) main().then((c) => process.exit(c));
