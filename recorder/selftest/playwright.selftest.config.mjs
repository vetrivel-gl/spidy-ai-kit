// Self-test for the run-history reporter: plain tests, no browser, no stage. Used by tests/recorder.test.mjs.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// The recorder's files: the kit's recorder folder (SELFTEST_RECORDER, set by tests/recorder.test.mjs, which runs a copy of
// this folder in a stand-in repo), else the folder above.
const R = (f) =>
  path.join(process.env.SELFTEST_RECORDER || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), f);

// SELFTEST_GREP stands in for the repo config's own filter (STLC_ONE_CASE, PW_GREP): the reporter must see it.
const grep = process.env.SELFTEST_GREP ? new RegExp(process.env.SELFTEST_GREP) : undefined;

export default defineConfig({
  testDir: './tests',
  retries: 1,
  workers: 1,
  ...(grep ? { grep } : {}),
  reporter: [[R('reporter.cjs')]]
});
