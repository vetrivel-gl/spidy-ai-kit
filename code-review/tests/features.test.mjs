// New helpers: one-click suggestions, learning from false positives, pre-push hook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIT, SCAN, makeRepo } from './helpers.mjs';

const node = (script, args, opts = {}) =>
  spawnSync(process.execPath, [path.join(KIT, 'scripts', script), ...args], { encoding: 'utf8', ...opts });

test('post-review-comments: a replacement for the Current code becomes a one-click GitHub suggestion', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-sug-'));
  const scan = { meta: { head: 'abc123' }, reviewIndex: [{ path: 'src/a.js', addedLineRanges: [[10, 12]] }] };
  const findings = {
    headCommit: 'abc123',
    findings: [
      {
        severity: 'High',
        fixGate: 'mandatory',
        rule: 'r1',
        location: 'src/a.js:10',
        problem: 'p',
        currentCode: 'debugger;',
        suggestedChange: '' + 'console.log(1);'
      },
      {
        severity: 'High',
        fixGate: 'mandatory',
        rule: 'r2',
        location: 'src/a.js:11-12',
        problem: 'p',
        currentCode: 'a();\nb();',
        suggestedChange: 'await a();\nawait b();'
      },
      {
        severity: 'High',
        fixGate: 'mandatory',
        rule: 'r3',
        location: 'src/a.js:12',
        problem: 'p',
        currentCode: 'x();\ny();',
        suggestedChange: 'z();'
      },
      {
        severity: 'High',
        fixGate: 'mandatory',
        rule: 'r4',
        location: 'src/a.js:10',
        problem: 'p',
        currentCode: 'q();',
        suggestedChange: 'w();',
        suggestion: false
      }
    ]
  };
  fs.writeFileSync(path.join(dir, 's.json'), JSON.stringify(scan));
  fs.writeFileSync(path.join(dir, 'f.json'), JSON.stringify(findings));
  const r = node(
    'post-review-comments.mjs',
    ['--pr', '1', '--findings', path.join(dir, 'f.json'), '--scan', path.join(dir, 's.json'), '--dry-run'],
    { cwd: dir, env: { ...process.env, PATH: '' } }
  );
  assert.equal(r.status, 0, r.stderr);
  const c = JSON.parse(r.stdout).comments;
  assert.match(c[0].body, /```suggestion\nconsole\.log\(1\);\n```/);
  assert.equal(c[1].start_line, 11);
  assert.equal(c[1].line, 12);
  assert.match(c[1].body, /```suggestion/);
  assert.doesNotMatch(c[2].body, /```suggestion/, 'range 12-13 leaves the changed lines');
  assert.doesNotMatch(c[3].body, /```suggestion/, 'suggestion: false');
});

test('dismiss-finding records a false positive and the next scan no longer reports that line', () => {
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-learn-'));
  const env = { ...process.env, CODE_REVIEW_REPORTS_DIR: central };
  const r = makeRepo(
    'learn-repo',
    { 'package.json': '{"name":"x"}', 'src/a.js': 'x\n' },
    { 'src/a.js': 'debugger;\nconst y = 1;\n' }
  );
  const scan = () =>
    JSON.parse(
      spawnSync('node', [SCAN, '--repo', r.dir, '--local', '--base', 'main'], { cwd: r.dir, env, encoding: 'utf8' })
        .stdout
    );
  assert.ok(scan().mechanical.some((h) => h.rule === 'debugger-statement'));
  const d = node(
    'dismiss-finding.mjs',
    ['--rule', 'debugger-statement', '--path', 'src/a.js', '--contains', 'debugger;', '--reason', 'demo file'],
    { cwd: r.dir, env }
  );
  assert.equal(d.status, 0, d.stderr);
  const file = path.join(central, 'learn-repo', 'learned-suppressions.yml');
  assert.match(
    fs.readFileSync(file, 'utf8'),
    /rule: 'debugger-statement'[\s\S]*contains: 'debugger;'[\s\S]*expires: \d{4}-/
  );
  const again = node(
    'dismiss-finding.mjs',
    ['--rule', 'debugger-statement', '--path', 'src/a.js', '--contains', 'debugger;', '--reason', 'demo file'],
    { cwd: r.dir, env }
  );
  assert.match(again.stdout, /0 dismissal\(s\) recorded, 1 already there/);
  const j = scan();
  assert.ok(!j.mechanical.some((h) => h.rule === 'debugger-statement'));
  assert.ok(j.meta.suppressed.some((s) => s.rule === 'debugger-statement'));
  assert.ok(!fs.existsSync(path.join(r.dir, '.review')), 'nothing written inside the repo');
});

test('write-findings learns dismissedHits marked falsePositive', () => {
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-learn2-'));
  const env = { ...process.env, CODE_REVIEW_REPORTS_DIR: central };
  const r = makeRepo('learn-two', { 'package.json': '{"name":"x"}', 'src/a.js': 'x\n' }, { 'src/a.js': 'debugger;\n' });
  const doc = {
    findings: [],
    dismissedHits: [
      {
        rule: 'debugger-statement',
        file: 'src/a.js',
        line: 1,
        snippet: 'debugger;',
        reason: 'fixture',
        falsePositive: true
      },
      { rule: 'x', file: 'b', reason: 'not fp', falsePositive: false }
    ]
  };
  const w = node('write-findings.mjs', ['--out', 'reports/review-reports/pr-3/pr-3-findings.json'], {
    cwd: r.dir,
    env,
    input: JSON.stringify(doc)
  });
  assert.equal(w.status, 0, w.stderr);
  const text = fs.readFileSync(path.join(central, 'learn-two', 'learned-suppressions.yml'), 'utf8');
  assert.match(text, /rule: 'debugger-statement'/);
  assert.doesNotMatch(text, /rule: 'x'/);
});

test('pre-push blocks a push that adds a Critical issue and passes a clean one; install --hook never replaces a foreign hook', () => {
  const r = makeRepo('hook-repo', { 'package.json': '{"name":"x"}', 'src/a.js': 'x\n' }, {});
  const git = (...a) => spawnSync('git', a, { cwd: r.dir, encoding: 'utf8' });
  git('checkout', '-q', '-b', 'feature');
  fs.writeFileSync(path.join(r.dir, 'src', 'b.js'), "const password = 'Sup3rSecretValue!';\n");
  git('add', '-A');
  git('-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-qm', 'secret');
  const head = git('rev-parse', 'HEAD').stdout.trim();
  const push = (sha) =>
    spawnSync('node', [path.join(KIT, 'scripts', 'pre-push.mjs')], {
      cwd: r.dir,
      encoding: 'utf8',
      input: `refs/heads/feature ${sha} refs/heads/feature ${'0'.repeat(40)}\n`
    });
  const bad = push(head);
  assert.equal(bad.status, 1, bad.stderr);
  assert.match(bad.stderr, /push BLOCKED/);
  fs.writeFileSync(path.join(r.dir, 'src', 'b.js'), 'const password = process.env.APP_PASSWORD;\n');
  git('add', '-A');
  git('-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-qm', 'fix');
  const ok = push(git('rev-parse', 'HEAD').stdout.trim());
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(
    spawnSync('node', [path.join(KIT, 'scripts', 'pre-push.mjs')], {
      cwd: r.dir,
      encoding: 'utf8',
      input: '',
      env: { ...process.env, SKIP_REVIEW_HOOK: '1' }
    }).status,
    0
  );

  const inst = spawnSync('node', [path.join(KIT, 'install.mjs'), '--hook', r.dir], { encoding: 'utf8' });
  assert.equal(inst.status, 0, inst.stderr);
  const hook = path.join(r.dir, '.git', 'hooks', 'pre-push');
  assert.match(fs.readFileSync(hook, 'utf8'), /pre-push\.mjs/);
  fs.writeFileSync(hook, '#!/bin/sh\necho mine\n');
  const again = spawnSync('node', [path.join(KIT, 'install.mjs'), '--hook', r.dir], { encoding: 'utf8' });
  assert.match(again.stdout, /already exists/);
  assert.equal(fs.readFileSync(hook, 'utf8'), '#!/bin/sh\necho mine\n');
});
