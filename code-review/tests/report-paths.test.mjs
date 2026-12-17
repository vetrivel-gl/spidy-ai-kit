// Central reports folder (install.mjs --global): output outside the repo, nothing cleared, history in one file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIT, REPORT, makeRepo, SCAN } from './helpers.mjs';

test('central folder: scan, write-findings and report write outside the repo and keep every PR', () => {
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-central-'));
  const env = { ...process.env, CODE_REVIEW_REPORTS_DIR: central };
  const r = makeRepo(
    'kc-app-testing',
    { 'package.json': '{"name":"x","dependencies":{"express":"4"}}', 'src/a.js': 'x\n' },
    { 'src/a.js': 'debugger;\n' }
  );
  const run = (script, args, input) =>
    spawnSync('node', [script, ...args], { cwd: r.dir, env, input, encoding: 'utf8' });

  for (const n of [1, 2]) {
    const s = run(SCAN, [
      '--repo',
      r.dir,
      '--local',
      '--base',
      'main',
      '--json-out',
      `reports/review-reports/pr-${n}/pr-${n}-scan.json`
    ]);
    assert.equal(s.status, 0, s.stderr);
    const w = run(
      path.join(KIT, 'scripts', 'write-findings.mjs'),
      [
        '--out',
        `reports/review-reports/pr-${n}/pr-${n}-findings.json`,
        '--scan',
        `reports/review-reports/pr-${n}/pr-${n}-scan.json`
      ],
      JSON.stringify({
        findings: [
          {
            severity: 'High',
            location: 'src/a.js:1',
            rule: 'debugger-statement',
            problem: 'debugger left in',
            recommendation: 'remove it',
            currentCode: 'debugger;',
            confidence: 'high'
          }
        ]
      })
    );
    assert.equal(w.status, 0, w.stderr);
    const rep = run(REPORT, [
      '--scan',
      `reports/review-reports/pr-${n}/pr-${n}-scan.json`,
      '--findings',
      `reports/review-reports/pr-${n}/pr-${n}-findings.json`,
      '--out',
      `reports/review-reports/pr-${n}/pr-${n}-review`
    ]);
    assert.equal(rep.status, 0, rep.stderr);
  }
  assert.ok(!fs.existsSync(path.join(r.dir, 'reports')), 'no reports/ folder inside the repo');
  for (const n of [1, 2]) {
    assert.ok(
      fs.existsSync(path.join(central, 'kc-app-testing', `pr-${n}`, 'run-1', `pr-${n}-run-1-review-pr-summary.md`)),
      `pr-${n} kept`
    );
    assert.ok(fs.existsSync(path.join(central, 'kc-app-testing', `pr-${n}`, 'run-1', `pr-${n}-run-1-findings.json`)));
  }
  const hist = fs
    .readFileSync(path.join(central, 'review-history.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(hist.length, 2);
  assert.equal(hist[0].repo, 'kc-app-testing');
});

test('install --global writes the reports folder setting', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-home2-'));
  const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config') };
  const dir = path.join(home, 'my-reports');
  const res = spawnSync('node', [path.join(KIT, 'install.mjs'), '--global', '--tool', 'claude', '--reports-dir', dir], {
    env,
    encoding: 'utf8'
  });
  assert.equal(res.status, 0, res.stderr);
  const cfg = JSON.parse(fs.readFileSync(path.join(home, '.code-review-kit.json'), 'utf8'));
  assert.equal(path.resolve(cfg.reportsDir), path.resolve(dir));
  assert.ok(fs.existsSync(dir));
});

test('central folder: every review of a PR gets a new run folder and nothing is replaced', () => {
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-runs-'));
  const env = { ...process.env, CODE_REVIEW_REPORTS_DIR: central };
  const r = makeRepo('kc-web', { 'package.json': '{"name":"x"}', 'src/a.js': 'x\n' }, { 'src/a.js': 'debugger;\n' });
  const run = (script, args, input) =>
    spawnSync('node', [script, ...args], { cwd: r.dir, env, input, encoding: 'utf8' });
  const scan = () =>
    run(SCAN, [
      '--repo',
      r.dir,
      '--local',
      '--base',
      'main',
      '--json-out',
      'reports/review-reports/pr-9/pr-9-scan.json'
    ]);
  const findings = () =>
    run(
      path.join(KIT, 'scripts', 'write-findings.mjs'),
      [
        '--out',
        'reports/review-reports/pr-9/pr-9-findings.json',
        '--scan',
        'reports/review-reports/pr-9/pr-9-scan.json'
      ],
      JSON.stringify({
        findings: [
          {
            severity: 'High',
            location: 'src/a.js:1',
            rule: 'debugger-statement',
            problem: 'debugger left in',
            recommendation: 'remove it',
            currentCode: 'debugger;',
            confidence: 'high'
          }
        ]
      })
    );
  const report = () =>
    run(REPORT, [
      '--scan',
      'reports/review-reports/pr-9/pr-9-scan.json',
      '--findings',
      'reports/review-reports/pr-9/pr-9-findings.json',
      '--out',
      'reports/review-reports/pr-9/pr-9-review'
    ]);
  const tagDir = path.join(central, 'kc-web', 'pr-9');

  // A scan repeated before any findings reuses the same run.
  assert.equal(scan().status, 0);
  assert.equal(scan().status, 0);
  assert.deepEqual(
    fs.readdirSync(tagDir).filter((f) => f.startsWith('run-')),
    ['run-1']
  );
  assert.equal(findings().status, 0);
  {
    const x = report();
    assert.equal(x.status, 0, x.stderr + x.stdout);
  }
  // "yes pdf" again in the same run: _2, the first summary stays.
  {
    const x = report();
    assert.equal(x.status, 0, x.stderr + x.stdout);
  }
  assert.ok(fs.existsSync(path.join(tagDir, 'run-1', 'pr-9-run-1-review-pr-summary.md')));
  assert.ok(fs.existsSync(path.join(tagDir, 'run-1', 'pr-9-run-1-review_2-pr-summary.md')));

  // The next review starts run-2; run-1 is untouched and the scan names it as the previous run.
  const s2 = scan();
  assert.equal(s2.status, 0, s2.stderr);
  const { meta } = JSON.parse(fs.readFileSync(path.join(tagDir, 'run-2', 'pr-9-run-2-scan.json'), 'utf8'));
  assert.equal(meta.reportRun, 2);
  assert.equal(path.resolve(meta.previousRunDir), path.join(tagDir, 'run-1'));
  assert.equal(fs.readFileSync(path.join(tagDir, 'latest.txt'), 'utf8').trim(), 'run-2');
  // Before run-2 has findings, a read falls back to the newest run that has them.
  {
    const x = report();
    assert.equal(x.status, 0, x.stderr + x.stdout);
  }
  assert.ok(fs.existsSync(path.join(tagDir, 'run-1', 'pr-9-run-1-findings.json')));
  assert.ok(fs.existsSync(path.join(tagDir, 'run-2', 'pr-9-run-2-review-pr-summary.md')));
  assert.ok(!fs.existsSync(path.join(r.dir, 'reports')));
});

test('central folder: loose paths (pr24-review in the repo root) still go to the run folder', () => {
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-loose-'));
  const env = { ...process.env, CODE_REVIEW_REPORTS_DIR: central };
  const r = makeRepo('app-tests', { 'package.json': '{"name":"x"}', 'src/a.js': 'x\n' }, { 'src/a.js': 'debugger;\n' });
  const run = (script, args, input) =>
    spawnSync('node', [script, ...args], { cwd: r.dir, env, input, encoding: 'utf8' });
  let x = run(SCAN, ['--repo', r.dir, '--local', '--base', 'main', '--json-out', 'pr24-scan.json']);
  assert.equal(x.status, 0, x.stderr);
  x = run(
    path.join(KIT, 'scripts', 'write-findings.mjs'),
    ['--out', 'pr24-findings.json', '--scan', 'pr24-scan.json'],
    JSON.stringify({
      findings: [
        {
          severity: 'High',
          location: 'src/a.js:1',
          rule: 'debugger-statement',
          problem: 'debugger left in',
          recommendation: 'remove it',
          currentCode: 'debugger;',
          confidence: 'high'
        }
      ]
    })
  );
  assert.equal(x.status, 0, x.stderr);
  x = run(REPORT, ['--scan', 'pr24-scan.json', '--findings', 'pr24-findings.json', '--out', 'pr24-review']);
  assert.equal(x.status, 0, x.stderr + x.stdout);
  const runDir = path.join(central, 'app-tests', 'pr-24', 'run-1');
  for (const f of ['pr-24-run-1-scan.json', 'pr-24-run-1-findings.json', 'pr-24-run-1-review-pr-summary.md']) {
    assert.ok(fs.existsSync(path.join(runDir, f)), f);
  }
  assert.deepEqual(
    fs.readdirSync(r.dir).filter((f) => /pr24|review/i.test(f) || f === 'reports'),
    [],
    'nothing written inside the repo'
  );
  const hist = fs
    .readFileSync(path.join(central, 'review-history.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(hist[0].tag, 'pr-24');
});
