'use strict';
/**
 * Run-history reporter: one CSV per module per recorded run (see RUN-FILE-FORMAT.md).
 *
 * Attached only by the AI kit's recorder/record.mjs (a temporary config, or merge-reports for parallel
 * runs). It does nothing unless KCT_PUBLISH=1, which only record.mjs sets, so a normal `npm test`
 * never records even if someone adds this reporter by hand.
 */
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { URL } = require('url');
const lib = require('./lib.cjs');

const { env } = process;
const list = (v) =>
  String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

function baseUrlHost(config) {
  const projects = (config && config.projects) || [];
  for (const p of projects) {
    const u = p && p.use && p.use.baseURL;
    if (u) {
      try {
        return new URL(u).hostname;
      } catch {
        /* not a URL */
      }
    }
  }
  return '';
}

class RunHistoryReporter {
  constructor() {
    this.active = env.KCT_PUBLISH === '1';
    this.startedAt = new Date();
    this.suite = null;
    this.config = null;
  }

  printsToStdio() {
    return false;
  }

  onBegin(config, suite) {
    this.config = config;
    this.suite = suite;
    this.startedAt = new Date();
  }

  onEnd(result) {
    if (!this.active || !this.suite) return;
    try {
      this.write(result);
    } catch (e) {
      console.log(`Run history: not recorded (${e && e.message ? e.message : e})`);
    }
  }

  write(result) {
    const pattern = lib.tcPattern();
    const modulesWanted = list(env.KCT_HISTORY_MODULES || 'company-tenancy');
    const team = String(env.KCT_HISTORY_TEAM || 'GL').toUpperCase();
    const runner = env.KCT_RUNNER_NAME || os.userInfo().username;
    const runId =
      env.KCT_HISTORY_RUN_ID || lib.makeRunId(this.startedAt, team, runner, crypto.randomBytes(2).toString('hex'));
    const finishedAt = new Date();
    const rs = String((result && result.status) || '');
    // KCT_HISTORY_STOPPED: record.mjs, when a stop kept a parallel phase from starting (its tests are not in the
    // merged results at all, so the merge alone looks complete).
    const runStatus =
      rs === 'interrupted' || env.KCT_HISTORY_STOPPED === '1'
        ? 'interrupted'
        : rs === 'timedout'
          ? 'timedout'
          : 'complete';
    // Merged parallel results carry each shard's own filter, so only record.mjs's view counts there.
    const cfg = env.KCT_HISTORY_MERGE === '1' ? {} : this.config || {};
    // A rerun is narrowed on purpose (its failures only): the scope is for original runs.
    const runScope =
      (env.KCT_HISTORY_RUN_TYPE || 'automation') === 'rerun'
        ? ''
        : lib.runScope({
            runStatus,
            grep: cfg.grep,
            grepInvert: cfg.grepInvert,
            shard: cfg.shard,
            narrowedBy: env.KCT_HISTORY_NARROWED_BY || ''
          });
    const meta = {
      run_id: runId,
      run_type: env.KCT_HISTORY_RUN_TYPE || 'automation',
      parent_run_id: env.KCT_HISTORY_PARENT || '',
      rerun_no: env.KCT_HISTORY_RERUN_NO || '',
      label: env.KCT_HISTORY_LABEL || '',
      run_started_at: (env.KCT_HISTORY_STARTED_AT && new Date(env.KCT_HISTORY_STARTED_AT)) || this.startedAt,
      run_finished_at: finishedAt,
      run_status: runStatus,
      run_scope: runScope,
      team,
      runner,
      machine: os.hostname(),
      // Merged parallel results drop baseURL: record.mjs then passes the host in KCT_HISTORY_ENV.
      env: baseUrlHost(this.config) || env.KCT_HISTORY_ENV || '',
      branch: env.KCT_HISTORY_BRANCH || '',
      commit: env.KCT_HISTORY_COMMIT || ''
    };
    meta.run_started_at = new Date(meta.run_started_at).toISOString();
    meta.run_finished_at = meta.run_finished_at.toISOString();

    const byModule = new Map();
    let notRecorded = 0;
    const projectOf = (test) => (typeof test.parent.project === 'function' ? test.parent.project() : null);
    // Projects with a failed test (a setup project, for example): a test whose project depends on one did not run.
    const failedProjects = new Set();
    for (const test of this.suite.allTests()) {
      const p = projectOf(test);
      if (p && lib.statusOf(test.results) === 'Fail') failedProjects.add(p.name);
    }
    for (const test of this.suite.allTests()) {
      const project = projectOf(test);
      const file = (test.location && test.location.file) || '';
      const mod = lib.moduleOf(file, project && project.testDir);
      if (!mod || !modulesWanted.includes(mod)) continue;
      // The test's own title must start with the TC ID (a TC ID in a describe title alone does not count).
      const tcId = lib.tcIdOf(test.title, pattern);
      if (!tcId) continue;
      let status = lib.statusOf(test.results);
      let reason = '';
      if (!status) {
        const started = (test.results || []).length;
        // Interrupted, or not started in a stopped run (that run is partial): not recorded.
        if (started || runStatus !== 'complete') {
          if (started) notRecorded++;
          continue;
        }
        // Planned but never started in a complete run: Skipped, with the reason, so the run still lists the TC.
        status = 'Skipped';
        const deps = ((project && project.dependencies) || []).filter((d) => failedProjects.has(d));
        reason = lib.didNotRunReason(deps);
      }
      const results = test.results || [];
      const duration = results.reduce((n, r) => n + (Number(r.duration) || 0), 0);
      const rows = byModule.get(mod) || [];
      rows.push({
        ...meta,
        module: mod,
        spec_file: path.basename(file),
        project: (project && project.name) || '',
        tc_id: tcId,
        title: String(test.title || '').slice(0, 200),
        status,
        attempts: results.length,
        duration_s: (duration / 1000).toFixed(1),
        error: reason || (status === 'Pass' || status === 'Skipped' ? '' : lib.errorOf(results))
      });
      byModule.set(mod, rows);
    }

    // record.mjs sets both; the fallback is the repo's run-history folder (lib.historyFolder), never this kit folder.
    const local = env.KCT_HISTORY_LOCAL || path.join(lib.historyFolder(process.cwd()), '.local');
    const outDir = env.KCT_HISTORY_OUT || path.join(local, 'runs');
    const pendingDir = path.join(local, 'pending');
    const summary = { runId, runStatus, runScope, modules: {} };
    if (!byModule.size) {
      console.log('Run history: nothing to record (no TC from the recorded modules ran)');
    }
    for (const [mod, rows] of byModule) {
      const csv = lib.buildCsv(rows);
      const tmp = path.join(os.tmpdir(), `kc-run-history-${process.pid}-${mod}.csv`);
      fs.writeFileSync(tmp, csv);
      let dest = path.join(outDir, mod, `${runId}.csv`);
      try {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(tmp, dest);
      } catch {
        dest = path.join(pendingDir, mod, `${runId}.csv`);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(tmp, dest);
        console.log(
          `Run history: run folder not reachable, kept in ${pendingDir} (move it later: node <AI kit>/recorder/record.mjs --flush)`
        );
      }
      fs.unlinkSync(tmp);
      const counts = { total: rows.length, Pass: 0, Fail: 0, Flaky: 0, Skipped: 0 };
      for (const r of rows) counts[r.status]++;
      const didNotRun = rows.filter((r) => r.status === 'Skipped' && r.error).length;
      summary.modules[mod] = {
        file: dest,
        counts,
        failed: [...new Set(rows.filter((r) => r.status === 'Fail').map((r) => r.tc_id))],
        // A skipped TC got no result, so it does not close an open failure.
        ran: [...new Set(rows.filter((r) => r.status !== 'Skipped').map((r) => r.tc_id))]
      };
      console.log(
        `Run history: recorded ${rows.length} TCs (${counts.Pass} pass, ${counts.Fail} fail, ${counts.Flaky} flaky, ${counts.Skipped} skipped${didNotRun ? ` of which ${didNotRun} did not run` : ''}${notRecorded ? `, ${notRecorded} interrupted not recorded` : ''})${runScope === 'partial' ? ', partial run' : ''} → ${path.basename(dest)}`
      );
    }
    if (env.KCT_HISTORY_RESULT) {
      fs.mkdirSync(path.dirname(env.KCT_HISTORY_RESULT), { recursive: true });
      fs.writeFileSync(env.KCT_HISTORY_RESULT, `${JSON.stringify(summary, null, 2)}\n`);
    }
  }
}

module.exports = RunHistoryReporter;
