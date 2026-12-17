#!/usr/bin/env node
/**
 * /qa affected — pick the existing tests that cover the changed files, then run them. No model.
 * Not the same as /generate-regression (one new critical-path spec in the shared Playwright repo).
 *
 *   node <ai-kit>/scripts/select-affected-tests.mjs                preview the selection
 *   node <ai-kit>/scripts/select-affected-tests.mjs --apply        run the selected tests
 *   node <ai-kit>/scripts/select-affected-tests.mjs --full --apply run the whole suite
 *   node <ai-kit>/scripts/select-affected-tests.mjs --area api     only API tests (or: ui, unit)
 *   node <ai-kit>/scripts/select-affected-tests.mjs --base develop
 *
 * Selection is file-based: a test is picked when it imports or names a changed file, or sits beside it.
 * Changed files = staged + unstaged + untracked + commits since the base branch.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';
import { defaultBase, gitRef, runMeta } from './run-meta.mjs';

const TEST_FILE =
  /(\.|_)(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.(py|go)$|(Test|Tests|IT)\.(java|kt|cs)$|\.(cy|e2e)\.[jt]sx?$/;
const API_HINT = /(^|\/)(api|apis|subsystem|contract|contracts|integration-tests?|rest)(\/|[._-])/i;
const UI_HINT = /(^|\/)(e2e|ui|playwright|cypress|selenium|pages?|page-objects|specs?)(\/|[._-])|\.(cy|e2e)\.[jt]sx?$/i;
const GENERIC = new Set([
  'index',
  'utils',
  'util',
  'types',
  'main',
  'app',
  'constants',
  'config',
  'helpers',
  'common',
  'mod',
  'init',
  '__init__'
]);
const SKIP_DIR = /(^|\/)(node_modules|dist|build|coverage|\.git|\.cursor|\.claude|\.github|target|vendor)\//;
/** Kit files are not product code. */
const KIT_FILE = /^(tools\/ai-kit\/|docs\/|AGENTS\.md$|CLAUDE\.md$|sdlc\.config\.json)/;
const CODE_FILE = /\.(m?[jt]sx?|py|go|java|kt|cs|php|rb)$/;

export function parseArgs(argv) {
  const opts = { apply: false, full: false, area: null, base: null, help: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') opts.apply = true;
    else if (a === '--full') opts.full = true;
    else if (a === '--area') opts.area = (argv[++i] || '').toLowerCase() || null;
    else if (a === '--base') opts.base = argv[++i] || opts.base;
    else if (a === '--help' || a === '-h') opts.help = true;
  }
  if (!opts.base) opts.base = defaultBase();
  return opts;
}

function git(args) {
  const r = spawnSync('git', ['-c', 'credential.helper=', '-c', 'core.askPass=', ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' }
  });
  return r.status === 0
    ? (r.stdout || '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
}

export function changedFiles(base) {
  const all = new Set([
    ...git(['diff', '--name-only', '--cached']),
    ...git(['diff', '--name-only']),
    ...git(['ls-files', '--others', '--exclude-standard']),
    ...git(['diff', '--name-only', `${gitRef(base)}...HEAD`])
  ]);
  return [...all].filter((f) => !SKIP_DIR.test(`${f}`) && !KIT_FILE.test(f));
}

function trackedTests() {
  const files = git(['ls-files']).concat(git(['ls-files', '--others', '--exclude-standard']));
  return [...new Set(files)].filter((f) => TEST_FILE.test(f) && !SKIP_DIR.test(f));
}

function stem(file) {
  return path
    .basename(file)
    .replace(/\.[^.]+$/, '')
    .replace(/(\.|_)(test|spec|cy|e2e)$/i, '')
    .replace(/^test_/, '')
    .replace(/(Test|Tests|IT)$/, '');
}

export function areaOf(testFile) {
  if (UI_HINT.test(testFile)) return 'ui';
  if (API_HINT.test(testFile)) return 'api';
  return 'unit';
}

/** Pure selection — used by the script and by tests. */
export function selectTests(changed, tests, readText = (f) => fs.readFileSync(f, 'utf8')) {
  const changedSource = changed.filter((f) => !TEST_FILE.test(f) && CODE_FILE.test(f));
  const changedTests = changed.filter((f) => TEST_FILE.test(f));
  const picked = new Map();
  for (const t of changedTests) picked.set(t, 'test changed');
  const covered = new Set();
  for (const t of tests) {
    if (picked.has(t)) continue;
    let text = '';
    try {
      text = readText(t);
    } catch {
      text = '';
    }
    for (const src of changedSource) {
      const s = stem(src);
      if (!s || s.length < 3) continue;
      const sameDir = path.dirname(src) === path.dirname(t);
      const nameMatch = stem(t).toLowerCase() === s.toLowerCase();
      const importRe = new RegExp(
        `['"\`/]${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\.[a-z]+)?['"\`]|\\b${s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`
      );
      const generic = GENERIC.has(s.toLowerCase());
      if (nameMatch || (importRe.test(text) && (!generic || sameDir))) {
        picked.set(t, nameMatch ? `name matches ${src}` : `uses ${src}`);
        covered.add(src);
      }
    }
  }
  const uncovered = changedSource.filter((f) => !covered.has(f));
  return { picked, uncovered, changedSource, changedTests };
}

function detectRunner(root) {
  if (fs.existsSync(path.join(root, 'package.json'))) return 'node';
  if (fs.existsSync(path.join(root, 'pom.xml'))) return 'maven';
  if (fs.existsSync(path.join(root, 'build.gradle')) || fs.existsSync(path.join(root, 'build.gradle.kts'))) {
    return 'gradle';
  }
  if (fs.existsSync(path.join(root, 'go.mod'))) return 'go';
  if (
    fs.existsSync(path.join(root, 'pyproject.toml')) ||
    fs.existsSync(path.join(root, 'pytest.ini')) ||
    fs.existsSync(path.join(root, 'requirements.txt'))
  ) {
    return 'python';
  }
  if (fs.readdirSync(root).some((f) => /\.(csproj|sln)$/.test(f))) return 'dotnet';
  return null;
}

const SCRIPTS_DIR = path.dirname(fileURLToPath(import.meta.url));
const RUN_TESTS = path.join(SCRIPTS_DIR, 'run-tests.mjs');

export function commandFor(runner, tests, full) {
  const classes = tests.map((t) => path.basename(t).replace(/\.[^.]+$/, ''));
  switch (runner) {
    case 'node':
      return full ? ['node', RUN_TESTS] : ['node', RUN_TESTS, '--files', ...tests];
    case 'maven':
      return full ? ['mvn', 'test'] : ['mvn', `-Dtest=${classes.join(',')}`, 'test'];
    case 'gradle':
      return full ? ['./gradlew', 'test'] : ['./gradlew', 'test', ...classes.flatMap((c) => ['--tests', `*${c}`])];
    case 'python':
      return full ? ['pytest'] : ['pytest', ...tests];
    case 'go':
      return full ? ['go', 'test', './...'] : ['go', 'test', ...[...new Set(tests.map((t) => `./${path.dirname(t)}`))]];
    case 'dotnet':
      return full
        ? ['dotnet', 'test']
        : ['dotnet', 'test', '--filter', classes.map((c) => `FullyQualifiedName~${c}`).join('|')];
    default:
      return null;
  }
}

function persist(entry) {
  try {
    const dir = lastRunDir(process.cwd());
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'affected.json'), JSON.stringify({ ...entry, ...runMeta() }, null, 2));
  } catch {
    // never fail the run because logging failed
  }
}

/**
 * JS / TS repos: add the tests that import a changed file, directly or through page objects, fixtures and
 * tsconfig aliases (the /qa impact import graph). Name matching alone misses `@src/…` imports.
 */
export async function addImportedBy(picked, uncovered, changedSource, root) {
  const js = changedSource.filter((f) => /\.[cm]?[jt]sx?$/i.test(f));
  if (!js.length) return uncovered;
  const { listCode, buildReverseGraph, readAliases, impactOf } = await import('./run-qa-impact.mjs');
  const files = listCode(root);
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
  const rows = impactOf(js, files, buildReverseGraph(files, read, readAliases(root)));
  const covered = new Set();
  for (const r of rows) {
    for (const spec of r.specs) {
      if (!picked.has(spec)) picked.set(spec, `imports ${r.file}`);
      covered.add(r.file);
    }
  }
  return uncovered.filter((f) => !covered.has(f));
}

/**
 * Keep the command short enough for every shell (Windows cmd stops near 8 KB): past ~6 KB of paths, run
 * their folders instead, moving up one level at a time. A folder can hold a few more specs than selected.
 */
export function shortList(tests, max = 6000) {
  let list = [...new Set(tests)];
  for (let up = 0; list.join(' ').length > max && up < 6; up++) {
    list = [...new Set(list.map((t) => (t.includes('/') ? t.slice(0, t.lastIndexOf('/')) : t)))];
    list = list.filter((d) => !list.some((o) => o !== d && d.startsWith(`${o}/`)));
  }
  return list;
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log('select-affected-tests.mjs [--apply] [--full] [--area api|ui|unit] [--base <branch>]');
    process.exit(0);
  }
  const root = process.cwd();
  const runner = detectRunner(root);
  const changed = changedFiles(opts.base);
  const tests = trackedTests();
  const sel = selectTests(changed, tests, (f) => fs.readFileSync(path.join(root, f), 'utf8'));
  const { picked, changedSource } = sel;
  const uncovered = runner === 'node' ? await addImportedBy(picked, sel.uncovered, changedSource, root) : sel.uncovered;
  let selected = [...picked.keys()];
  if (opts.area) selected = selected.filter((t) => areaOf(t) === opts.area);

  console.log('# Affected tests');
  console.log('');
  console.log('| Item | Value |');
  console.log('|---|---|');
  console.log(`| Changed source files | ${changedSource.length} |`);
  console.log(`| Tests in repo | ${tests.length} |`);
  console.log(
    `| Selected | ${opts.full ? 'full suite' : selected.length}${opts.area ? ` (area: ${opts.area})` : ''} |`
  );
  console.log(`| Skipped (unrelated) | ${opts.full ? 0 : Math.max(tests.length - selected.length, 0)} |`);
  console.log(`| Runner | ${runner || 'not found'} |`);
  console.log('');
  if (!opts.full && selected.length) {
    console.log('| Test | Why |');
    console.log('|---|---|');
    for (const t of selected.slice(0, 30)) console.log(`| ${t} | ${picked.get(t)} |`);
    if (selected.length > 30) console.log(`| … | ${selected.length - 30} more |`);
    console.log('');
  }
  if (uncovered.length) {
    console.log('| Changed file with no test found | Gap |');
    console.log('|---|---|');
    for (const f of uncovered.slice(0, 20)) console.log(`| ${f} | add a test (/qa <KEY>) |`);
    console.log('');
  }
  if (!changed.length && !opts.full) {
    console.log('No changed files. Nothing to select. Use --full to run the whole suite.');
    persist({ ts: new Date().toISOString(), selected: [], code: 0, ran: false });
    process.exit(0);
  }
  if (!opts.full && !selected.length) {
    console.log('No existing test covers the changed files. That is a gap, not a pass.');
    persist({ ts: new Date().toISOString(), selected: [], uncovered, code: 0, ran: false });
    process.exit(0);
  }
  // Folders work only for runners that take paths (Playwright / Jest / Vitest, pytest); others need files or classes.
  const compact = runner === 'node' || runner === 'python' ? shortList(selected) : selected;
  const cmd = commandFor(runner, compact, opts.full);
  if (!cmd) {
    console.log("No known test runner at the repo root. Run the selected tests with the repo's own command.");
    process.exit(1);
  }
  if (!opts.apply) {
    const shown = cmd.join(' ');
    console.log(`Run: \`${shown.length > 400 ? `${cmd.slice(0, 4).join(' ')} … (${cmd.length - 4} paths)` : shown}\``);
    console.log('');
    console.log('Reply `/qa affected yes` to run it, `/qa affected full yes` for the whole suite.');
    persist({ ts: new Date().toISOString(), selected, uncovered, command: cmd.join(' '), ran: false });
    process.exit(0);
  }
  const started = Date.now();
  const r = spawnSync(cmd[0], cmd.slice(1), {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: 1_800_000,
    maxBuffer: 16 * 1024 * 1024
  });
  const code = r.status === null ? 1 : r.status;
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  persist({
    ts: new Date().toISOString(),
    selected,
    uncovered,
    command: cmd.join(' '),
    code,
    ms: Date.now() - started,
    ran: true,
    output: out.slice(-20000)
  });
  console.log(`| Result | **${code === 0 ? 'pass' : 'fail'}** (exit ${code}, ${Date.now() - started}ms) |`);
  console.log('|---|---|');
  console.log('');
  console.log('```');
  console.log(out.length > 4000 ? `… ${out.slice(-4000)}` : out || '(no output)');
  console.log('```');
  console.log('');
  console.log('_Source: terminal test run (exit code, not AI judgment)._');
  process.exit(code === 0 ? 0 : 1);
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) main();
