// Self-test for the recorder's sweep.mjs: a stand-in sweeper that prints the engine's SWEEP lines, no browser, no
// stage. Used by tests/recorder.test.mjs only.
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './sweep-tests',
  workers: 1
});
