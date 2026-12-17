// Findings JSON gate: normalisation, validation, write-findings rejection, report "incomplete" marking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { normalizeFinding, validateFinding } from '../scripts/findings-schema.mjs';
import { KIT, REPORT } from './helpers.mjs';

test('normalise: aliases and fix gate from severity; Critical is always Mandatory', () => {
  const f = normalizeFinding({
    severity: 'critical',
    fixGate: 'recommended',
    file: 'a.ts',
    line: 3,
    rule: 'x',
    issue: 'bad',
    fix: 'do y'
  });
  assert.equal(f.severity, 'Critical');
  assert.equal(f.fixGate, 'mandatory');
  assert.equal(f.location, 'a.ts:3');
  assert.equal(f.problem, 'bad');
  assert.equal(f.recommendation, 'do y');
  assert.equal(normalizeFinding({ severity: 'High' }).fixGate, 'mandatory');
  const pr24 = normalizeFinding({
    severity: 'High',
    mandatory: true,
    file: 'pages/A.ts',
    line: 36,
    details: 'expect in POM',
    current: 'expect(x)',
    suggested: 'move'
  });
  assert.equal(pr24.fixGate, 'mandatory');
  assert.equal(pr24.location, 'pages/A.ts:36');
  assert.equal(pr24.problem, 'expect in POM');
  assert.equal(pr24.currentCode, 'expect(x)');
  assert.equal(pr24.suggestedChange, 'move');
  assert.equal(normalizeFinding({ severity: 'Medium' }).fixGate, 'recommended');
});

test('validate: flags missing line, empty problem, placeholder code, low-confidence High', () => {
  const bad = normalizeFinding({
    severity: 'High',
    location: 'pages/A.ts',
    rule: 'expect-in-pages',
    title: 't',
    currentCode: 'expect( ... ) without await',
    confidence: 'medium'
  });
  const { errors } = validateFinding(bad);
  assert.ok(errors.some((e) => /no line number/.test(e)));
  assert.ok(errors.some((e) => /no problem/.test(e)));
  assert.ok(errors.some((e) => /placeholder/.test(e)));
  assert.ok(errors.some((e) => /high confidence/.test(e)));
  const good = normalizeFinding({
    severity: 'High',
    location: 'pages/A.ts:12',
    rule: 'r',
    problem: 'p',
    recommendation: 'r',
    currentCode: 'await expect(x).toBeVisible();',
    confidence: 'high'
  });
  assert.deepEqual(validateFinding(good).errors, []);
});

test('write-findings refuses incomplete findings, writes complete ones', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-wf-'));
  const run = (doc, extra = []) =>
    spawnSync(
      'node',
      [path.join(KIT, 'scripts', 'write-findings.mjs'), '--out', 'reports/review-reports/pr-1/f.json', ...extra],
      { cwd: dir, input: JSON.stringify(doc), encoding: 'utf8' }
    );
  const bad = run({
    findings: [{ severity: 'Critical', location: 'a.ts', rule: 'hardcoded-credential', title: 'pw' }]
  });
  assert.notEqual(bad.status, 0);
  assert.match(bad.stderr, /no line number/);
  const good = run({
    findings: [
      {
        severity: 'Critical',
        location: 'a.ts:4',
        rule: 'hardcoded-credential',
        problem: 'password literal',
        recommendation: 'read from env',
        currentCode: "password: '[REDACTED]'",
        confidence: 'high'
      }
    ]
  });
  assert.equal(good.status, 0, good.stderr);
  const saved = JSON.parse(fs.readFileSync(path.join(dir, 'reports/review-reports/pr-1/f.json'), 'utf8'));
  assert.equal(saved.findings[0].fixGate, 'mandatory');
});

test('report marks incomplete findings and fails TAG-1; Critical counts as Mandatory', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-rp-'));
  const rd = path.join(dir, 'reports', 'review-reports', 'pr-2');
  fs.mkdirSync(rd, { recursive: true });
  fs.writeFileSync(
    path.join(rd, 'f.json'),
    JSON.stringify({
      findings: [
        { severity: 'Critical', location: 'tests/x.ts', rule: 'hardcoded-credential', title: 'Hardcoded password' }
      ]
    })
  );
  const r = spawnSync(
    'node',
    [REPORT, '--findings', path.join(rd, 'f.json'), '--out', path.join(rd, 'pr-2-review'), '--keep-intermediate'],
    { cwd: dir, encoding: 'utf8' }
  );
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /incomplete/);
  const html = fs.readFileSync(path.join(rd, 'pr-2-review.html'), 'utf8');
  assert.match(html, /finding\(s\) are incomplete/);
  const md = fs.readFileSync(path.join(rd, 'pr-2-review-pr-summary.md'), 'utf8');
  assert.match(md, /Mandatory \*\*1\*\*/);
});
