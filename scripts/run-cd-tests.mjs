#!/usr/bin/env node
/**
 * /qa cd — run the post-deploy (CD) suites this repo already has, against a test environment. No model.
 *
 *   node <ai-kit>/scripts/run-cd-tests.mjs                            list suites + CI files (preview)
 *   node <ai-kit>/scripts/run-cd-tests.mjs --apply --env <url>        run every listed suite against <url>
 *   node <ai-kit>/scripts/run-cd-tests.mjs --apply --env <url> --suite test:smoke
 *   node <ai-kit>/scripts/run-cd-tests.mjs --stage                    print a pipeline-stage preview (writes nothing)
 *
 * Suites come from the repo only. By default only post-deploy package.json scripts run: names with smoke,
 * subsystem, acceptance, sanity, or post-deploy. Any other package script, and Playwright suite folders (a folder
 * with its own package.json that depends on @playwright/test), run only when named with --suite.
 * The kit never creates a CI system and never installs a runner.
 * A URL that does not look like a test environment is always refused. There is no override.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';

const CD_SCRIPT = /(^|[:_-])(smoke|subsystem|acceptance|sanity|post-?deploy)([:_-]|$)/i;
const NOT_CD = /(watch|coverage|lint|build|format|dev|start|serve|debug|update|ui-mode)/i;
const CI_FILES = ['Jenkinsfile', 'azure-pipelines.yml', 'azure-pipelines.yaml', '.gitlab-ci.yml'];

export function parseArgs(argv) {
  const opts = { apply: false, env: null, suites: [], stage: false, help: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') opts.apply = true;
    else if (a === '--env') opts.env = argv[++i] || null;
    else if (a === '--suite') opts.suites.push(argv[++i]);
    else if (a === '--stage') opts.stage = true;
    else if (a === '--help' || a === '-h') opts.help = true;
  }
  return opts;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function pmFor(dir) {
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  return 'npm';
}

/** Suites this repo already defines. Pure enough to test with a temp folder. */
export function findSuites(root) {
  const suites = [];
  const pkg = readJson(path.join(root, 'package.json'));
  if (pkg?.scripts) {
    for (const name of Object.keys(pkg.scripts)) {
      if (CD_SCRIPT.test(name) && !NOT_CD.test(name)) {
        suites.push({ id: name, dir: '.', script: name, kind: 'post-deploy script', byDefault: true });
      }
    }
  }
  const walk = (dir, depth) => {
    if (depth > 3) return;
    let entries = [];
    try {
      entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory() || /^(node_modules|\.git|dist|build|coverage|\.cursor|\.claude|\.github)$/.test(e.name)) {
        continue;
      }
      const rel = dir === '.' ? e.name : `${dir}/${e.name}`;
      const sub = readJson(path.join(root, rel, 'package.json'));
      const deps = { ...(sub?.dependencies || {}), ...(sub?.devDependencies || {}) };
      if (sub && deps['@playwright/test'] && sub.scripts?.test) {
        suites.push({ id: `${rel}:test`, dir: rel, script: 'test', kind: 'Playwright suite', byDefault: false });
      } else {
        walk(rel, depth + 1);
      }
    }
  };
  walk('.', 0);
  return suites;
}

export function findCiFiles(root) {
  const found = CI_FILES.filter((f) => fs.existsSync(path.join(root, f)));
  const wf = path.join(root, '.github', 'workflows');
  if (fs.existsSync(wf)) {
    for (const f of fs.readdirSync(wf)) if (/\.ya?ml$/.test(f)) found.push(`.github/workflows/${f}`);
  }
  // Jenkinsfile.<name> at the root, or Jenkinsfiles under .jenkins/ or jenkins/ (one level of folders).
  try {
    for (const f of fs.readdirSync(root)) if (/^Jenkinsfile\..+/.test(f)) found.push(f);
  } catch {
    /* none */
  }
  for (const dir of ['.jenkins', 'jenkins']) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) continue;
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      if (e.isFile() && /^Jenkinsfile/.test(e.name)) found.push(`${dir}/${e.name}`);
      else if (e.isDirectory()) {
        for (const f of fs.readdirSync(path.join(abs, e.name))) {
          if (/^Jenkinsfile/.test(f)) found.push(`${dir}/${e.name}/${f}`);
        }
      }
    }
  }
  const ci = path.join(root, 'ci');
  if (fs.existsSync(ci) && fs.statSync(ci).isDirectory()) for (const f of fs.readdirSync(ci)) found.push(`ci/${f}`);
  return found;
}

// One host label (split on . and -) that names a test environment: stage, qa1, uat, stageapi, dev-web ...
// Whole labels only, so devices., latest., backstage., aqua. or ?qa=1 in the path do not count.
const TEST_LABEL =
  /^(?:preprod|nonprod|staging|stage|stg|tests?|testing|qa|dev|develop|development|uat|sandbox|localhost)\d*(?:api|app|web|admin|portal)?\d*$/;

/** The host name of a URL or a bare host ('stage.example.com', 'localhost:3000', '::1'); '' when there is none. */
export function hostOf(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  // A bare IPv6 address needs its brackets to parse as a host.
  const bare = /^[\da-f:.]+$/i.test(s) && (s.match(/:/g) || []).length >= 2 ? `[${s}]` : s;
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${bare}`).hostname
      .toLowerCase()
      .replace(/^\[|\]$/g, '');
  } catch {
    return '';
  }
}

/** A URL counts as a test environment only when its host says so. Anything else is treated as production. */
export function looksLikeProd(url) {
  const h = hostOf(url);
  if (!h) return true;
  if (h === '::1' || /^127(?:\.\d{1,3}){3}$/.test(h) || h.endsWith('.local') || h.endsWith('.localhost')) return false;
  const parts = h.split(/[.-]/);
  return !parts.some((p, i) => TEST_LABEL.test(p) || ((p === 'pre' || p === 'non') && parts[i + 1] === 'prod'));
}

export function stagePreview(ciFiles) {
  const line = 'node <ai-kit>/scripts/run-cd-tests.mjs --apply --env "$TEST_BASE_URL"';
  const blocks = [];
  if (ciFiles.some((f) => /(^|\/)Jenkinsfile/.test(f) || f.startsWith('ci/'))) {
    blocks.push([
      'Jenkins (Jenkinsfile or ci/ template)',
      ["stage('CD tests') {", '  steps {', `    sh '${line}'`, '  }', '}']
    ]);
  }
  if (ciFiles.some((f) => f.startsWith('.github/workflows/'))) {
    blocks.push([
      'GitHub Actions (after the deploy job)',
      ['- name: CD tests', `  run: ${line}`, '  env:', '    TEST_BASE_URL: ${{ vars.TEST_BASE_URL }}']
    ]);
  }
  if (ciFiles.some((f) => f.startsWith('azure-pipelines'))) {
    blocks.push(['Azure Pipelines', ['- script: ' + line, '  displayName: CD tests']]);
  }
  if (ciFiles.includes('.gitlab-ci.yml')) {
    blocks.push(['GitLab CI', ['cd-tests:', '  stage: test', `  script: ${line}`]]);
  }
  return blocks;
}

/**
 * Env vars that point the suites at the environment. Defaults cover the common names.
 * A repo whose tests read other names (for example HOST + SERVER_PORT) maps them in sdlc.config.json:
 *   "cd": { "env": { "HOST": "{origin}", "SERVER_PORT": "{port}" } }
 * Tokens: {url} {origin} (scheme + host, no port) {host} {port} {protocol}.
 */
export function cdEnv(url, config) {
  const u = new URL(url);
  const port = u.port || (u.protocol === 'https:' ? '443' : '80');
  const tokens = {
    url: url.replace(/\/$/, ''),
    origin: `${u.protocol}//${u.hostname}`,
    host: u.hostname,
    port,
    protocol: u.protocol.replace(':', '')
  };
  const fill = (v) => String(v).replace(/\{(url|origin|host|port|protocol)\}/g, (_, k) => tokens[k]);
  const env = {
    BASE_URL: tokens.url,
    API_BASE_URL: tokens.url,
    TEST_BASE_URL: tokens.url,
    PLAYWRIGHT_BASE_URL: tokens.url
  };
  for (const [k, v] of Object.entries(config?.cd?.env || {})) env[k] = fill(v);
  return env;
}

function persist(entry) {
  try {
    const dir = lastRunDir(process.cwd());
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'cd.json'), JSON.stringify(entry, null, 2));
  } catch {
    // ignore
  }
}

function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log('run-cd-tests.mjs [--apply --env <test-env-url>] [--suite <id>]... [--stage]');
    process.exit(0);
  }
  const root = process.cwd();
  const suites = findSuites(root);
  const ciFiles = findCiFiles(root);

  console.log('# CD tests');
  console.log('');
  if (opts.stage) {
    const blocks = stagePreview(ciFiles);
    if (!blocks.length) {
      console.log(
        'No CI file found (Jenkinsfile, ci/, .github/workflows, azure-pipelines, .gitlab-ci). N/A — the kit does not create a CI system.'
      );
      process.exit(0);
    }
    console.log('Preview only — nothing written. A lead adds the stage in a separate PR, after the deploy step.');
    console.log('');
    for (const [title, lines] of blocks) {
      console.log(`### ${title}`);
      console.log('```');
      console.log(lines.join('\n'));
      console.log('```');
      console.log('');
    }
    process.exit(0);
  }

  console.log('| Suite | Folder | Kind | Runs by default |');
  console.log('|---|---|---|---|');
  for (const s of suites) {
    console.log(`| ${s.id} | ${s.dir} | ${s.kind} | ${s.byDefault ? 'yes' : 'only with --suite'} |`);
  }
  if (!suites.length) console.log('| (none) | — | — | — |');
  console.log('');
  console.log(`CI files: ${ciFiles.length ? ciFiles.join(', ') : 'none'}`);
  console.log('');
  if (!suites.length) {
    console.log(
      'N/A — this repo has no smoke / subsystem / acceptance / sanity / post-deploy script and no Playwright suite. Add tests with /qa <KEY> api or ui first.'
    );
    persist({ ts: new Date().toISOString(), suites: [], ran: false });
    process.exit(0);
  }
  if (!opts.apply) {
    console.log(
      'Reply `/qa cd <test-env-url> yes` to run the default suites against a test environment. Add a suite id to run another one: `/qa cd <url> <suite> yes`. `/qa cd stage` prints a pipeline-stage preview.'
    );
    process.exit(0);
  }
  if (!opts.env) {
    console.log('Needs a test environment: `--env <url>`. Nothing ran.');
    process.exit(1);
  }
  if (looksLikeProd(opts.env)) {
    console.log(
      `Refused: ${opts.env} does not look like a test environment (no test / qa / dev / staging / uat / localhost label in the host name). The kit never runs against production.`
    );
    process.exit(1);
  }
  const pkgScripts = (readJson(path.join(root, 'package.json')) || {}).scripts || {};
  for (const id of opts.suites) {
    if (!suites.some((s) => s.id === id) && pkgScripts[id]) {
      suites.push({ id, dir: '.', script: id, kind: 'package script', byDefault: false });
    }
  }
  const unknown = opts.suites.filter((id) => !suites.some((s) => s.id === id));
  if (unknown.length) {
    console.log(`Unknown suite: ${unknown.join(', ')}. Nothing ran. Pick one from the table above.`);
    process.exit(1);
  }
  const chosen = opts.suites.length
    ? suites.filter((s) => opts.suites.includes(s.id))
    : suites.filter((s) => s.byDefault);
  if (!chosen.length) {
    console.log(
      'No default post-deploy suite. Name one with --suite (for example a Playwright suite from the table). Nothing ran.'
    );
    process.exit(1);
  }
  const env = { ...process.env, CI: 'true', ...cdEnv(opts.env, readJson(path.join(root, 'sdlc.config.json'))) };
  const results = [];
  for (const s of chosen) {
    const dir = path.join(root, s.dir);
    const pm = pmFor(dir);
    const args = pm === 'yarn' ? [s.script] : ['run', s.script];
    const started = Date.now();
    const r = spawnSync(pm, args, {
      cwd: dir,
      encoding: 'utf8',
      env,
      shell: process.platform === 'win32',
      timeout: 1_800_000,
      maxBuffer: 16 * 1024 * 1024
    });
    const code = r.status === null ? 1 : r.status;
    const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
    results.push({ id: s.id, code, ms: Date.now() - started, tail: out.slice(-3000) });
  }
  persist({ ts: new Date().toISOString(), env: opts.env, results, ran: true });
  console.log('| Suite | Result | Time |');
  console.log('|---|---|---|');
  for (const r of results) {
    console.log(`| ${r.id} | **${r.code === 0 ? 'pass' : 'fail'}** (exit ${r.code}) | ${r.ms}ms |`);
  }
  console.log('');
  for (const r of results.filter((x) => x.code !== 0)) {
    console.log(`### ${r.id} — last lines`);
    console.log('```');
    console.log(r.tail || '(no output)');
    console.log('```');
  }
  console.log('_Source: terminal test runs against the environment (exit codes, not AI judgment)._');
  process.exit(results.every((r) => r.code === 0) ? 0 : 1);
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) main();
