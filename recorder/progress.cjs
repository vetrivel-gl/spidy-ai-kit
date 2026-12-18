// Live TC counts for runs that record.mjs starts (the AI kit dashboard shows them while the run is going). A
// Playwright reporter, so it needs no change to specs, fixtures or playwright.config.ts.
//
// Off unless KCT_PROGRESS_DIR is set (record.mjs sets it; plain `playwright test`, npm scripts and CI never do). Then
// it keeps <KCT_PROGRESS_DIR>/<KCT_PROGRESS_NAME or "single">.json up to date: how many TCs this Playwright process
// has, how many finished and how (a TC counts once, with its final result: a retry is not a second TC), and the TCs
// running now. run-parallel.mts names each phase (shard1-admin, shard1-web, shard3-mixed) and writes plan.json.
// Counts and titles only: no error text, no data the tests use.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { clearTimeout, setTimeout } = require('node:timers');
const { isFinal } = require('./stop-watcher.cjs');

const NAME_RE = /^[\w.-]{1,60}$/;
const TITLE_MAX = 160;

/** Writes the file whole (temp file + rename), so a reader never sees half of it. */
function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data)}\n`, 'utf-8');
  fs.renameSync(tmp, file);
}

/** Counts a TC's final result: the outcome Playwright gives it (test.fail() that fails is a pass). */
function outcomeOf(test, result) {
  if (result.status === 'interrupted') return 'interrupted';
  const o = typeof test.outcome === 'function' ? test.outcome() : '';
  if (o === 'expected') return 'passed';
  if (o === 'unexpected') return 'failed';
  if (o === 'flaky') return 'flaky';
  if (o === 'skipped') return 'skipped';
  return result.status === test.expectedStatus ? 'passed' : 'failed';
}

class Progress {
  constructor() {
    this.dir = String(process.env.KCT_PROGRESS_DIR || '').trim();
    const name = String(process.env.KCT_PROGRESS_NAME || 'single').trim();
    this.name = NAME_RE.test(name) ? name : 'single';
    this.writeMs = Math.max(100, Number(process.env.KCT_PROGRESS_WRITE_MS) || 1000);
    this.file = this.dir ? path.join(this.dir, `${this.name}.json`) : '';
    this.timer = null;
    this.last = 0;
    this.running = new Map(); // test id -> title
    this.data = {
      name: this.name,
      pid: process.pid,
      startedAt: new Date().toISOString(),
      updatedAt: '',
      ended: false,
      status: '',
      total: 0,
      done: 0,
      passed: 0,
      failed: 0,
      flaky: 0,
      skipped: 0,
      interrupted: 0,
      running: []
    };
  }

  printsToStdio() {
    return false;
  }

  onBegin(_config, suite) {
    if (!this.file) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
    } catch {
      this.file = '';
      return;
    }
    this.data.total = suite.allTests().length;
    this.write(true);
  }

  onTestBegin(test) {
    if (!this.file) return;
    this.running.set(test.id, String(test.title).slice(0, TITLE_MAX));
    this.write();
  }

  onTestEnd(test, result) {
    if (!this.file) return;
    this.running.delete(test.id);
    if (isFinal(test, result)) {
      this.data.done++;
      this.data[outcomeOf(test, result)]++;
    }
    this.write();
  }

  onEnd(result) {
    if (!this.file) return;
    this.running.clear();
    this.data.ended = true;
    this.data.status = String(result?.status || '');
    this.write(true);
  }

  /** At most one write per KCT_PROGRESS_WRITE_MS; the last change is always written. */
  write(now = false) {
    const wait = this.last + this.writeMs - Date.now();
    if (!now && wait > 0) {
      if (!this.timer) {
        this.timer = setTimeout(() => {
          this.timer = null;
          this.write(true);
        }, wait);
        this.timer.unref?.();
      }
      return;
    }
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.last = Date.now();
    this.data.running = [...this.running.values()];
    this.data.updatedAt = new Date().toISOString();
    try {
      writeJson(this.file, this.data);
    } catch {
      // Progress is a convenience: a failed write never fails the run.
    }
  }
}

module.exports = Progress;
module.exports.outcomeOf = outcomeOf;
