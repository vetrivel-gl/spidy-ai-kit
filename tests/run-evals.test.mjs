import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLocation, scoreFormula, scoreReview } from '../scripts/run-evals.mjs';

const golden = {
  id: 'x',
  minRecall: 1,
  expectMerge: 'MERGE WITH WAIVERS',
  expect: [{ id: 'a', file: 'src/a.ts', lines: [10, 20] }]
};
const scan = { reviewIndex: [{ path: 'src/a.ts', addedLineRanges: ['1-50'] }] };
const good = {
  mergeRecommendation: 'MERGE WITH WAIVERS',
  score: { total: 90 },
  findings: [{ severity: 'High', location: 'src/a.ts:12-14', title: 't', currentCode: 'x' }]
};

test('parseLocation handles ranges and bad input', () => {
  assert.deepEqual(parseLocation('a\\b.ts:3-9'), { file: 'a/b.ts', from: 3, to: 9 });
  assert.equal(parseLocation('a.ts'), null);
});

test('score formula caps Medium and Low', () => {
  assert.equal(scoreFormula(Array(6).fill({ severity: 'Medium' })), 90);
  assert.equal(scoreFormula([{ severity: 'Critical' }, { severity: 'High' }]), 50);
});

test('a good review passes', () => {
  const r = scoreReview(golden, {
    findingsDoc: good,
    scan,
    files: ['p.pdf', 'p.html', 'p-pr-summary.md'],
    chat: 'one\ntwo'
  });
  assert.equal(r.pass, true, JSON.stringify(r.checks.filter((c) => !c.ok)));
});

test('missed defect, off-diff line, missing quote and wrong score fail', () => {
  const bad = {
    mergeRecommendation: 'OK TO MERGE',
    score: { total: 100 },
    findings: [{ severity: 'High', location: 'src/a.ts:900', title: 't' }]
  };
  const r = scoreReview(golden, { findingsDoc: bad, scan });
  const failed = r.checks.filter((c) => !c.ok).map((c) => c.name);
  for (const n of [
    'Known defects found',
    'Findings are on added lines',
    'Critical/High quote the code',
    'Merge recommendation',
    'Score matches the formula'
  ]) {
    assert.ok(failed.includes(n), n);
  }
  assert.equal(r.pass, false);
});

test('clean PR cap and long chat fail', () => {
  const r = scoreReview(
    { id: 'c', expect: [], maxFindings: 0 },
    { findingsDoc: good, scan, chat: '```\n' + 'l\n'.repeat(30) }
  );
  assert.ok(r.checks.some((c) => c.name === 'Finding count within cap' && !c.ok));
  assert.ok(r.checks.some((c) => c.name === 'Chat reply is short' && !c.ok));
});
