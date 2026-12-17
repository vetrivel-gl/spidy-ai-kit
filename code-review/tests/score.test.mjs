// Score caps: Medium and Low cannot sink the score; Critical and High stay uncapped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreFromCounts, scoreAndMerge } from '../scripts/code-review-score.mjs';

test('score caps Medium at −10 and Low at −5; Critical / High uncapped', () => {
  const s = scoreFromCounts({ Critical: 0, High: 1, Medium: 8, Low: 10 });
  assert.equal(s.total, 75);
  assert.deepEqual(s.capped, ['Medium: 8 found (−10, capped)', 'Low: 10 found (−5, capped)']);
  assert.equal(scoreFromCounts({ Medium: 2, Low: 1 }).total, 93);
  assert.deepEqual(scoreFromCounts({ Medium: 2, Low: 1 }).capped, []);
  const many = scoreFromCounts({ Medium: 50, Low: 50 });
  assert.equal(many.total, 85);
  assert.equal(many.meetsTarget, true);
  assert.equal(scoreAndMerge({ Medium: 50, Low: 50 }).mergeRecommendation, 'OK TO MERGE');
  assert.equal(scoreFromCounts({ Critical: 1 }).meetsTarget, false);
  assert.equal(scoreFromCounts({ High: 3 }).total, 70);
  assert.match(s.formula, /max −10.*max −5/);
});
