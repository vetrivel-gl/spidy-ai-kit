/**
 * Where review output goes.
 *
 * Default (CI, per-repo installs): inside the reviewed repo, <repo>/reports/review-reports/<tag>/.
 * Central (set by `install.mjs --global`): one folder outside every repo, so repos never get a reports/ folder.
 * Every review run gets its own numbered folder and nothing is ever replaced:
 *   <reportsDir>/<repo-name>/<tag>/run-<n>/<tag>-run-<n>-<rest>     e.g. pr-24/run-2/pr-24-run-2-review.pdf
 *   <reportsDir>/<repo-name>/<tag>/latest.txt                       name of the newest run folder
 * A scan (--json-out) starts a new run; every later write (findings, PDF, summary) goes into the newest run, and a
 * report generated again in the same run gets _2, _3 … instead of overwriting. Every kit script keeps passing the
 * usual in-repo path (reports/review-reports/<tag>/<tag>-<rest>); resolveReportPath() maps it.
 *
 * Setting, first match wins:
 *   1. CODE_REVIEW_REPORTS_DIR — a folder, or "repo" to force the in-repo layout
 *   2. ~/.code-review-kit.json  — { "reportsDir": "C:/work/review-reports" } (written by install.mjs --global)
 *   3. none → in-repo
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CONFIG_FILE = path.join(process.env.AI_KIT_USER_HOME || os.homedir(), '.code-review-kit.json');

let cached;
/** @returns {string|null} absolute central reports folder, or null for the in-repo layout */
export function centralReportsDir() {
  if (cached !== undefined) return cached;
  const env = process.env.CODE_REVIEW_REPORTS_DIR;
  if (env !== undefined && env !== '') {
    cached = /^(?:repo|in-repo|none|off)$/i.test(env) ? null : path.resolve(env);
    return cached;
  }
  try {
    const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    cached = cfg.reportsDir ? path.resolve(String(cfg.reportsDir)) : null;
    return cached;
  } catch {
    /* no settings file */
  }
  // Scripts running from the kit folder itself (the global install points every command there) default to
  // <kit parent>/review-reports, so reports never land in a repo even before the settings file exists.
  // Per-repo installs and CI copy only scripts/ into the repo, so they keep the in-repo layout.
  cached = isKitFolder(KIT_ROOT) ? path.join(path.dirname(KIT_ROOT), 'review-reports') : null;
  return cached;
}

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function isKitFolder(dir) {
  return (
    fs.existsSync(path.join(dir, 'install.mjs')) && fs.existsSync(path.join(dir, 'cursor', 'skills', 'code-review'))
  );
}

/** Nearest folder with .git at or above dir (the reviewed repo), or null. */
export function findGitRoot(dir = process.cwd()) {
  let d = path.resolve(dir);
  for (;;) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

/** Review target folder name: pr-<n> from a PR number / URL, else from a file name like pr24-review, else "local". */
export function tagFrom({ pr, file } = {}) {
  const n = pr && pr !== true ? String(pr).match(/(\d+)\/?$/)?.[1] : null;
  if (n) return `pr-${n}`;
  const m = file ? path.basename(String(file)).match(/\bpr[-_]?(\d+)/i) : null;
  return m ? `pr-${m[1]}` : 'local';
}

/** pr24-review → pr-24-review; review → pr-24-review. */
function namedForTag(file, tag) {
  const rest = path.basename(file).replace(/^(?:pr[-_]?\d+|local)(?:[-_]|$)/i, '');
  return `${tag}-${rest || 'review'}`;
}

const MARKER = `${path.sep}reports${path.sep}review-reports${path.sep}`;
const RUN_RE = /^run-(\d+)$/i;

/** Split a report path into [repo, tag, …rest] under the central folder, or null when it is not a report path. */
function centralParts(abs, hints = {}) {
  const central = centralReportsDir();
  if (!central) return null;
  let parts = null;
  if (abs.startsWith(central + path.sep)) parts = abs.slice(central.length + 1).split(path.sep);
  else {
    const i = abs.indexOf(MARKER);
    if (i >= 0) parts = [path.basename(abs.slice(0, i)), ...abs.slice(i + MARKER.length).split(path.sep)];
  }
  // Any other output path (pr24-review in the repo root, a temp file, reports/x.pdf …) still goes to the central
  // folder: <repo>/<tag>/ from the hints, so nothing is written inside the repo.
  if ((!parts || parts.length < 3) && hints.repo) {
    const tag = hints.tag || tagFrom({ file: abs });
    parts = [path.basename(path.resolve(hints.repo)), tag, namedForTag(abs, tag)];
  }
  return parts ? { central, parts } : null;
}

/** Run numbers present in a <tag> folder, ascending. */
export function runNumbers(tagDir) {
  try {
    return fs
      .readdirSync(tagDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && RUN_RE.test(e.name))
      .map((e) => Number(e.name.match(RUN_RE)[1]))
      .sort((a, b) => a - b);
  } catch {
    return [];
  }
}

function writeLatest(tagDir, n) {
  fs.mkdirSync(path.join(tagDir, `run-${n}`), { recursive: true });
  try {
    fs.writeFileSync(path.join(tagDir, 'latest.txt'), `run-${n}\n`, 'utf8');
  } catch {
    /* read-only or locked: the run folders still say which is newest */
  }
}

/** A run that only holds scan output (a scan repeated before any findings) is reused, not left empty behind. */
function onlyScanOutput(runDir) {
  try {
    return fs.readdirSync(runDir).every((f) => /-scan\.(?:json|md)$|\.sarif$|tools\.json$/i.test(f));
  } catch {
    return true;
  }
}

/** Start a run in tagDir: reuse the newest run when it has no review yet, else make run-<last+1>. */
export function startRun(tagDir) {
  const runs = runNumbers(tagDir);
  const last = runs[runs.length - 1];
  const n = last && onlyScanOutput(path.join(tagDir, `run-${last}`)) ? last : (last || 0) + 1;
  writeLatest(tagDir, n);
  return n;
}

/** Newest run in tagDir; creates run-1 when there is none yet. */
function latestRun(tagDir) {
  const runs = runNumbers(tagDir);
  if (runs.length) return runs[runs.length - 1];
  writeLatest(tagDir, 1);
  return 1;
}

/** pr-24-review → pr-24-run-2-review (file names keep the target and the run, so a shared PDF still says what it is). */
function runFileName(file, tag, n) {
  return file.toLowerCase().startsWith(`${tag.toLowerCase()}-`)
    ? `${tag}-run-${n}-${file.slice(tag.length + 1)}`
    : file;
}

/**
 * Map <repo>/reports/review-reports/<tag>/<file> to <central>/<repo-name>/<tag>/run-<n>/<tag>-run-<n>-… when a central
 * folder is set. `newRun: true` (the scan) starts a new run; otherwise the newest run is used. Paths that already name
 * a run folder, other layouts, and the in-repo layout are returned unchanged (absolute).
 * @param {string} p
 * `repo` / `tag` (hints): where a path outside reports/review-reports/ belongs, so it is moved into the central folder.
 * @param {{ base?: string, newRun?: boolean, repo?: string, tag?: string }} [opts]
 */
export function resolveReportPath(p, { base = process.cwd(), newRun = false, repo, tag } = {}) {
  if (!p || p === true) return p;
  const abs = path.resolve(base, String(p));
  const hit = centralParts(abs, { repo, tag });
  if (!hit) return abs;
  const { central, parts } = hit;
  if (parts.length !== 3) return path.join(central, ...parts);
  const [repoName, tagName, file] = parts;
  const tagDir = path.join(central, repoName, tagName);
  const n = newRun ? startRun(tagDir) : latestRun(tagDir);
  return path.join(tagDir, `run-${n}`, runFileName(file, tagName, n));
}

/**
 * For reading: the newest run that has the file, then an older flat file, then the path as given (in-repo reports).
 * Reading never creates a run folder.
 */
export function resolveReportInput(p, opts) {
  if (!p || p === true) return p;
  const abs = path.resolve(opts?.base || process.cwd(), String(p));
  const inCentralLayout = abs.includes(MARKER) || isCentral(abs);
  if (!inCentralLayout && fs.existsSync(abs)) return abs;
  const hit = centralParts(abs, { repo: opts?.repo, tag: opts?.tag });
  if (hit && hit.parts.length === 3) {
    const [repo, tag, file] = hit.parts;
    const tagDir = path.join(hit.central, repo, tag);
    for (const n of runNumbers(tagDir).reverse()) {
      const c = path.join(tagDir, `run-${n}`, runFileName(file, tag, n));
      if (fs.existsSync(c)) return c;
    }
    const flat = path.join(tagDir, file);
    if (fs.existsSync(flat)) return flat;
  } else if (hit) {
    const mapped = path.join(hit.central, ...hit.parts);
    if (fs.existsSync(mapped)) return mapped;
  }
  return abs;
}

/** Run folder of a central output path, and the run before it (for /re-review). Nulls for the in-repo layout. */
export function runInfo(outPath) {
  const dir = path.dirname(path.resolve(String(outPath)));
  const m = path.basename(dir).match(RUN_RE);
  if (!m || !isCentral(dir)) return { run: null, runDir: null, previousRunDir: null };
  const n = Number(m[1]);
  const prev = runNumbers(path.dirname(dir))
    .filter((k) => k < n)
    .pop();
  return { run: n, runDir: dir, previousRunDir: prev ? path.join(path.dirname(dir), `run-${prev}`) : null };
}

/** In the central folder, never overwrite a report: pr-24-run-2-review → pr-24-run-2-review_2, _3 … */
export function nextFreeBase(outBase, exts = ['.pdf', '.html', '-pr-summary.md']) {
  if (!isCentral(outBase)) return outBase;
  const taken = (b) => exts.some((ext) => fs.existsSync(`${b}${ext}`));
  if (!taken(outBase)) return outBase;
  let k = 2;
  while (taken(`${outBase}_${k}`)) k++;
  return `${outBase}_${k}`;
}

/** Folder for one repo's reports: <central>/<repo-name> or <repo>/reports/review-reports. */
export function reportsDirForRepo(repo) {
  const central = centralReportsDir();
  return central
    ? path.join(central, path.basename(path.resolve(repo)))
    : path.join(path.resolve(repo), 'reports', 'review-reports');
}

/** True when the path is inside the central folder (no per-repo clean-up there: every PR folder is kept). */
export function isCentral(p) {
  const central = centralReportsDir();
  return Boolean(central && path.resolve(String(p)).startsWith(central + path.sep));
}

/** History file and repo name for a report written to outBase. */
export function historyTarget(outBase) {
  const central = centralReportsDir();
  const abs = path.resolve(outBase);
  if (central && abs.startsWith(central + path.sep)) {
    const repo = abs.slice(central.length + 1).split(path.sep)[0];
    return { file: path.join(central, 'review-history.jsonl'), repo };
  }
  const i = abs.indexOf(MARKER);
  const root = i >= 0 ? abs.slice(0, i) : process.cwd();
  return { file: path.join(root, 'reports', 'review-history.jsonl'), repo: path.basename(root) };
}
