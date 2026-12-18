// Self-test for tests that did not run: a setup project the module depends on fails on purpose
// (SELFTEST_SETUP_FAIL=1), so the module's tests never start. Used by tests/recorder.test.mjs only.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';

// The recorder's files: the kit's recorder folder (SELFTEST_RECORDER, set by tests/recorder.test.mjs, which runs a copy of
// this folder in a stand-in repo), else the folder above.
const R = (f) =>
  path.join(process.env.SELFTEST_RECORDER || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), f);

export default defineConfig({
  retries: 0,
  workers: 1,
  reporter: [[R('reporter.cjs')]],
  projects: [
    { name: 'selftest-setup', testDir: './setup', testMatch: /.*\.setup\.mjs/ },
    { name: 'selftest-main', testDir: './tests', dependencies: ['selftest-setup'] }
  ]
});
