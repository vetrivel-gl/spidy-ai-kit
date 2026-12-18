#!/usr/bin/env node
/**
 * Git pre-push check: the fast mechanical scan (no AI, no network) on the commits being pushed.
 * Installed per repo by `node install.mjs --hook <repo-or-folder>`; git runs it before every push.
 *
 * - Blocks the push when a Critical hit is found (secrets, credentials, committed .env …).
 *   REVIEW_HOOK_STRICT=1 (or --strict) also blocks on High hits whose fix gate is Mandatory.
 * - Prints High / Medium hits as warnings, with path:line.
 * - Skip once: `git push --no-verify`, or SKIP_REVIEW_HOOK=1.
 * - Manual run (no push): node scripts/pre-push.mjs --base origin/main
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] || true : null;
};
const strict = argv.includes('--strict') || process.env.REVIEW_HOOK_STRICT === '1';
if (process.env.SKIP_REVIEW_HOOK === '1') process.exit(0);

const git = (args, cwd) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 200 * 1024 * 1024 });
  return { ok: r.status === 0, out: (r.stdout || '').trim() };
};
const repo = git(['rev-parse', '--show-toplevel'], process.cwd()).out;
if (!repo) {
  console.error('pre-push: not inside a git repo — skipped.');
  process.exit(0);
}
const ZERO = /^0+$/;

function defaultBase() {
  const head = git(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], repo);
  for (const b of [head.ok ? head.out : '', 'origin/main', 'origin/master', 'main', 'master']) {
    if (b && git(['rev-parse', '--verify', '--quiet', b], repo).ok) return b;
  }
  return null;
}

// What is being pushed: stdin lines "<local ref> <local sha> <remote ref> <remote sha>" (none for a manual run).
const ranges = [];
let stdin = '';
if (!process.stdin.isTTY && !opt('base')) {
  try {
    stdin = fs.readFileSync(0, 'utf8');
  } catch {
    stdin = '';
  }
}
for (const line of stdin.split(/\r?\n/).filter(Boolean)) {
  const [, localSha, , remoteSha] = line.split(/\s+/);
  if (!localSha || ZERO.test(localSha)) continue; // deleting a branch
  let base =
    remoteSha && !ZERO.test(remoteSha) && git(['cat-file', '-e', `${remoteSha}^{commit}`], repo).ok ? remoteSha : null;
  if (!base) {
    const d = defaultBase();
    base = d ? git(['merge-base', d, localSha], repo).out || d : null;
  }
  if (base) ranges.push([base, localSha]);
}
if (!stdin.trim()) {
  const b = opt('base') && opt('base') !== true ? String(opt('base')) : defaultBase();
  if (!b) {
    console.error('pre-push: no base branch found (pass --base <branch>) — skipped.');
    process.exit(0);
  }
  ranges.push([git(['merge-base', b, 'HEAD'], repo).out || b, 'HEAD']);
}
if (!ranges.length) process.exit(0);

const scanScript = path.join(__dirname, 'code-review-scan.mjs');
const hits = [];
for (const [from, to] of ranges) {
  const diff = spawnSync('git', ['diff', '--no-color', '--no-ext-diff', from, to], {
    cwd: repo,
    encoding: 'utf8',
    maxBuffer: 200 * 1024 * 1024
  });
  if (diff.status !== 0 || !diff.stdout.trim()) continue;
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'review-hook-')), 'push.diff');
  fs.writeFileSync(tmp, diff.stdout, 'utf8');
  const r = spawnSync(process.execPath, [scanScript, '--repo', repo, '--diff', tmp], {
    cwd: repo,
    encoding: 'utf8',
    maxBuffer: 200 * 1024 * 1024
  });
  try {
    fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
  } catch {
    /* temp */
  }
  if (r.status !== 0) {
    console.error(`pre-push: scan failed — push not blocked.\n${(r.stderr || '').slice(0, 400)}`);
    continue;
  }
  try {
    hits.push(...(JSON.parse(r.stdout).mechanical || []));
  } catch {
    console.error('pre-push: could not read the scan output — push not blocked.');
  }
}

const sev = (h) => String(h.severity || '');
const blocking = hits.filter(
  (h) => sev(h) === 'Critical' || (strict && sev(h) === 'High' && h.fixGate === 'mandatory')
);
const warn = hits.filter((h) => !blocking.includes(h) && ['High', 'Medium'].includes(sev(h)));
const show = (h) =>
  `  [${sev(h)}] ${h.file}:${h.line}  ${h.rule}${h.count > 1 ? ` (×${h.count})` : ''} — ${String(h.hint || '').slice(0, 110)}`;

if (warn.length) {
  console.error(`pre-push: ${warn.length} warning(s) (not blocking):`);
  for (const h of warn.slice(0, 15)) console.error(show(h));
  if (warn.length > 15) console.error(`  … ${warn.length - 15} more — run /verify-code for the full review.`);
}
if (blocking.length) {
  console.error(`\npre-push: push BLOCKED — ${blocking.length} issue(s) must be fixed first:`);
  for (const h of blocking) console.error(show(h));
  console.error(
    '\nFix them, or if one is a false positive: node scripts/dismiss-finding.mjs --rule <id> --path <file> --reason "<why>"'
  );
  console.error('Skip once (not recommended): git push --no-verify');
  process.exit(1);
}
if (!warn.length) console.error('pre-push: review scan clean.');
process.exit(0);
