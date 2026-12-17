// Every outcome the reporter maps. Run only by tests/recorder.test.mjs (never part of the suite).
import { test, expect } from '@playwright/test';

test('TC-SELF-001 passes', () => {
  expect(1).toBe(1);
});

test('TC-SELF-002 fails with an email and a token in the message', () => {
  throw new Error(
    'login failed for qa+admin1@example.com with key abcdefghijklmnopqrstuvwxyz0123456789ABCD\nsecond line'
  );
});

// eslint-disable-next-line no-empty-pattern -- Playwright requires a destructured first argument
test('TC-SELF-003 fails once, then passes on the retry', ({}, testInfo) => {
  expect(testInfo.retry).toBe(1);
});

test('TC-SELF-004 is skipped', () => {
  test.skip(true, 'skipped on purpose');
});

test('TC-SELF-005 is a known failure marked with test.fail()', () => {
  test.fail();
  expect(1).toBe(2);
});

test('a test without a TC ID is not recorded', () => {
  expect(true).toBeTruthy();
});
