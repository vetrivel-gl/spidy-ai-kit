// "Stop after current tests" for runs that record.mjs starts (README.md, Stop a run). A Playwright reporter, so it
// runs inside the test runner and needs no change to specs or fixtures.
//
// Off unless KCT_STOP_FILE is set (record.mjs sets it; plain `playwright test`, npm scripts and CI never do). When
// that file appears, newer than KCT_STOP_SINCE (epoch ms, the start of the recorded run):
//   - the TCs running at that moment finish, retries included, and keep their real result;
//   - then Playwright is stopped the way Ctrl+C stops it: a TC that just started is interrupted, teardown and the
//     tests' clean-up run, and every reporter still writes its results (the run is recorded as partial).
// Ctrl+C cannot reach a run started in the background on Windows; a file can (the AI kit dashboard, or
// `node <AI kit>/recorder/record.mjs --stop` from another terminal).
'use strict';

const fs = require('node:fs');
const { clearInterval, setImmediate, setInterval } = require('node:timers');

const say = (s) => console.log(`Run history: ${s}`);

/** Whether this attempt is the TC's last one: it got its expected result, or no retry is left. */
function isFinal(test, result) {
  return (
    result.status === test.expectedStatus ||
    result.status === 'skipped' ||
    result.status === 'interrupted' ||
    result.retry >= test.retries
  );
}

/** True when the stop file exists and was written during this run (an older one never stops a run). */
function stopAsked(file, since) {
  if (!file) return false;
  const st = fs.statSync(file, { throwIfNoEntry: false });
  return !!st && st.mtimeMs >= since - 1000;
}

class StopWatcher {
  constructor() {
    this.file = String(process.env.KCT_STOP_FILE || '').trim();
    this.since = Number(process.env.KCT_STOP_SINCE) || 0;
    this.pollMs = Math.max(100, Number(process.env.KCT_STOP_POLL_MS) || 2000);
    this.running = new Map(); // test id -> title, while no stop is asked
    this.waiting = null; // test ids to wait for, once a stop is asked
    this.stopped = false;
    this.timer = null;
  }

  printsToStdio() {
    return false;
  }

  onBegin() {
    if (!this.file) return;
    this.timer = setInterval(() => this.check(), this.pollMs);
    this.timer.unref?.();
    this.check();
  }

  onTestBegin(test) {
    // A TC that starts after the stop was asked is not waited for: it is interrupted with the stop.
    if (this.file && !this.waiting) this.running.set(test.id, test.title);
  }

  onTestEnd(test, result) {
    if (!this.file || !isFinal(test, result)) return;
    this.running.delete(test.id);
    if (this.waiting) {
      this.waiting.delete(test.id);
      this.finish();
    }
  }

  onEnd() {
    if (this.timer) clearInterval(this.timer);
  }

  check() {
    if (this.waiting || !stopAsked(this.file, this.since)) return;
    this.waiting = new Set(this.running.keys());
    say(
      this.waiting.size
        ? `stop asked: waiting for ${this.waiting.size} running TC(s) to finish (${[...this.running.values()].map((t) => t.split(' ')[0]).join(', ')}); a TC that starts meanwhile is interrupted`
        : 'stop asked: no TC is running; stopping now'
    );
    this.finish();
  }

  finish() {
    if (this.stopped || !this.waiting || this.waiting.size) return;
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    say('stopping the test run (as Ctrl+C does): the results so far are kept');
    // Outside the reporter callback: Playwright's own SIGINT handling stops the run gracefully.
    setImmediate(() => process.emit('SIGINT'));
  }
}

module.exports = StopWatcher;
module.exports.isFinal = isFinal;
module.exports.stopAsked = stopAsked;
