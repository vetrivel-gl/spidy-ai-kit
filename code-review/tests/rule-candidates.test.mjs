// Rule candidates: lessons from valid review comments, turned into rules by /update-rules after a yes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIT, makeRepo } from './helpers.mjs';

const RC = path.join(KIT, 'scripts', 'rule-candidates.mjs');

test('rule-candidates: add, merge the same lesson, list, reject (never proposed again)', () => {
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-rc-'));
  const env = { ...process.env, CODE_REVIEW_REPORTS_DIR: central };
  const run = (args, input) =>
    spawnSync(process.execPath, [RC, ...args], { env, input, encoding: 'utf8', cwd: central });
  const c = {
    title: 'HTTP client created without a timeout',
    problem: 'axios.create() has no timeout',
    fix: 'set timeout',
    badCode: "axios.create({ baseURL, headers: { Authorization: 'Bearer abc.def.ghi' } })",
    scope: 'generic',
    type: 'scan-rule'
  };
  let r = run(['add', '--source', 'codeant', '--pr', '7'], JSON.stringify(c));
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /1 new rule candidate/);
  r = run(
    ['add', '--source', 'copilot'],
    JSON.stringify([{ ...c, problem: 'again' }, 'Retry on POST without an idempotency key'])
  );
  assert.match(r.stdout, /1 new rule candidate\(s\), 1 seen again/);
  const file = path.join(central, 'rule-candidates.jsonl');
  const list = fs
    .readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.equal(list.length, 2);
  const http = list.find((x) => /timeout/.test(x.title));
  assert.equal(http.count, 2);
  assert.deepEqual(http.sources.sort(), ['codeant', 'copilot']);
  assert.doesNotMatch(http.badCode, /abc\.def\.ghi/, 'secrets redacted');
  const table = run(['list']);
  assert.match(table.stdout, new RegExp(`${http.id} \\| 2 \\|`));
  r = run(['decide', '--id', http.id, '--status', 'rejected', '--note', 'too noisy']);
  assert.match(r.stdout, /1 candidate\(s\) marked rejected/);
  run(['add', '--source', 'codeant'], JSON.stringify(c));
  assert.doesNotMatch(run(['list']).stdout, new RegExp(http.id), 'a rejected lesson is not proposed again');
  assert.match(run(['where']).stdout, /candidates: .*rule-candidates\.jsonl/);
});

test('write-findings collects ruleCandidates and suggestedKitRules', () => {
  const central = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-rc2-'));
  const env = { ...process.env, CODE_REVIEW_REPORTS_DIR: central };
  const r = makeRepo('rc-repo', { 'package.json': '{"name":"x"}', 'src/a.js': 'x\n' }, { 'src/a.js': 'y\n' });
  const doc = {
    findings: [],
    ruleCandidates: [{ title: 'Unbounded Promise.all over user input', problem: 'p', type: 'lens-row' }],
    suggestedKitRules: ['Overlay: flag HTTP clients without a timeout']
  };
  const w = spawnSync(
    process.execPath,
    [path.join(KIT, 'scripts', 'write-findings.mjs'), '--out', 'reports/review-reports/pr-5/pr-5-findings.json'],
    { cwd: r.dir, env, input: JSON.stringify(doc), encoding: 'utf8' }
  );
  assert.equal(w.status, 0, w.stderr);
  assert.match(w.stderr, /2 new rule candidate/);
  const lines = fs.readFileSync(path.join(central, 'rule-candidates.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  assert.equal(JSON.parse(lines[0]).seen[0].repo, 'rc-repo');
});
