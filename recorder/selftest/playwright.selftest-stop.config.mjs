// Self-test for "Stop after current tests" (stop-watcher.cjs): plain tests, no browser, no stage. A test writes the
// stop file itself, as the dashboard or `record.mjs --stop` would. Used by tests/recorder.test.mjs only.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// The recorder's files: the kit's recorder folder (SELFTEST_RECORDER, set by tests/recorder.test.mjs, which runs a copy of
// this folder in a stand-in repo), else the folder above.
const R = (f) =>
  path.join(process.env.SELFTEST_RECORDER || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), f);

export default defineConfig({
  testDir: './stop-tests',
  retries: 1,
  workers: 1,
  reporter: [[R('reporter.cjs')], [R('stop-watcher.cjs')]]
});
