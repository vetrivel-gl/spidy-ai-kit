// activity-report.mjs: the optional PDF / MD record of /address-review and /update-rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIT, makeRepo } from './helpers.mjs';

test('activity-report writes the address-review record into the run folder, secrets redacted, never replaced', () => {
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-act-'));
  const env = { ...process.env, CODE_REVIEW_REPORTS_DIR: central };
  const r = makeRepo('act-repo', { 'package.json': '{"name":"x"}', 'src/a.js': 'x\n' }, {});
  const rec = {
    kind: 'address-review',
    title: 'PR #9 — review comments addressed',
    counts: { Valid: 1, 'Not valid': 1 },
    rows: [
      {
        n: 1,
        comment: 'missing await',
        author: 'copilot',
        location: 'tests/a.spec.ts:4',
        verdict: 'VALID',
        reply: 'Good catch — fixed.',
        fix: 'added await'
      },
      { n: 2, comment: "token = 'Bearer abc.def'", author: 'codeant', verdict: 'NOT VALID', reply: 'Not in this PR.' }
    ]
  };
  const run = () =>
    spawnSync(
      process.execPath,
      [
        path.join(KIT, 'scripts', 'activity-report.mjs'),
        '--pr',
        '9',
        '--out',
        'reports/review-reports/pr-9/pr-9-address-review'
      ],
      { cwd: r.dir, env, input: JSON.stringify(rec), encoding: 'utf8' }
    );
  const a = run();
  assert.equal(a.status, 0, a.stderr);
  const dir = path.join(central, 'act-repo', 'pr-9', 'run-1');
  const md = fs.readFileSync(path.join(dir, 'pr-9-run-1-address-review.md'), 'utf8');
  assert.match(md, /\| # \| Comment \| From \| Location \| Verdict/);
  assert.match(md, /Good catch — fixed\./);
  assert.doesNotMatch(md, /abc\.def/, 'secrets redacted');
  assert.equal(run().status, 0);
  assert.ok(
    fs.existsSync(path.join(dir, 'pr-9-run-1-address-review_2.md')),
    'a second record does not replace the first'
  );
  assert.ok(!fs.existsSync(path.join(r.dir, 'reports')), 'nothing inside the repo');
});
