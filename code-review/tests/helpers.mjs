// Shared helpers for the integration tests: throw-away git repos and a scan runner.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Tests use the in-repo report layout, whatever ~/.code-review-kit.json says on this machine.
process.env.CODE_REVIEW_REPORTS_DIR = 'repo';

export const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCAN = path.join(KIT, 'scripts', 'code-review-scan.mjs');
export const REPORT = path.join(KIT, 'scripts', 'code-review-report.mjs');

const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

/**
 * Create a repo with `base` files committed on main, then apply `change` files (uncommitted).
 * @param {string} name folder name (classification reads it: kc-*, e2e …)
 * @param {Record<string,string>} base
 * @param {Record<string,string|Buffer>} change
 * @param {{ commitChange?: boolean }} [opts]
 */
export function makeRepo(name, base, change, opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-'));
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 't@t');
  git(dir, 'config', 'user.name', 't');
  const write = (files) => {
    for (const [rel, content] of Object.entries(files)) {
      const p = path.join(dir, rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, content);
    }
  };
  write({ 'README.md': '# t\n', ...base });
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  const baseSha = git(dir, 'rev-parse', 'HEAD');
  git(dir, 'checkout', '-q', '-b', 'feature'); // changes live on a branch, so --base main sees them
  write(change);
  if (opts.commitChange) {
    git(dir, 'add', '-A');
    git(dir, 'commit', '-qm', 'change');
  }
  return { dir, baseSha, git: (...a) => git(dir, ...a), write };
}

export function scan(dir, extra = []) {
  const out = path.join(dir, '..', `scan-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  const r = spawnSync('node', [SCAN, '--repo', dir, '--local', '--base', 'main', '--json-out', out, ...extra], {
    encoding: 'utf8',
    // AI_KIT_HOME in the temp folder: the machine's own project file, project overlays and local rules never apply.
    env: {
      ...process.env,
      HOME: path.join(dir, '..'),
      USERPROFILE: path.join(dir, '..'),
      AI_KIT_HOME: path.join(dir, '..', '.ai-kit')
    }
  });
  if (!fs.existsSync(out)) throw new Error(`scan failed: ${r.stderr}`);
  return JSON.parse(fs.readFileSync(out, 'utf8'));
}

export const rules = (j) => j.mechanical.map((h) => h.rule);
