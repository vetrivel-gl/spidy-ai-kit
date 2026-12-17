#!/usr/bin/env node
/**
 * JUnit XML → Run history. Turns the JUnit XML report of any test framework (Playwright, Jest, Vitest, pytest,
 * JUnit / TestNG via Maven Surefire, RestAssured, Newman, k6 …) into a run file the dashboard's Run history screen
 * reads, so a repo without its own recorder still gets trends, the TC × run grid, reruns and the RCA sheet.
 * No model. Writes only into the repo's run-history folder (git-ignored run files); never changes the report.
 *
 *   node <ai-kit>/scripts/junit-to-run-history.mjs <report.xml|folder> … --module api
 *   node <ai-kit>/scripts/junit-to-run-history.mjs reports/junit.xml --module api --init        first time: starter config
 *   node <ai-kit>/scripts/junit-to-run-history.mjs reports/junit.xml --module-from file         module = folder under tests/
 *   node <ai-kit>/scripts/junit-to-run-history.mjs reports/rerun.xml --module api --rerun-of <run_id>
 *
 * Options:
 *   --module <id>          module the results belong to (a folder name or any short id)
 *   --module-from <how>    instead of --module: `file` (the folder under tests/ of each test's file, else its first
 *                          folder) or `suite` (each test suite's name)
 *   --repo <path>          the repo (default: current folder)
 *   --folder <path>        run-history folder in the repo (default: tools/run-history)
 *   --init                 write a starter run-history.config.json (and .gitignore) when the folder has none
 *   --label <text>         label shown on the dashboard
 *   --partial              a run of part of the module (a few tests): not the latest run or a trend point
 *   --rerun-of <run_id>    a rerun of that run: its results update that run's failures
 *   --env <host|url>       host the tests ran against
 *   --team <name>          team column (default KCT_HISTORY_TEAM or GL)
 *   --runner <name>        who ran it (default KCT_RUNNER_NAME, git user.name, or the OS user)
 *   --branch / --commit    default: the repo's current git branch and short commit
 *   --started / --finished ISO times of the run (default: from the report, else the report file's time)
 *   --dry-run              print what would be written, write nothing
 *   --json                 print the summary as JSON
 *
 * A test is recorded only when its name starts with a TC ID (tcIdPattern in run-history.config.json; a `tc_id`
 * property on the test case also counts). Status: failure or error → Fail; skipped → Skipped; Surefire's
 * flakyFailure / flakyError (failed, then passed on a retry) or a repeated test case that passed after failing →
 * Flaky; otherwise Pass. Error lines are masked like the recorder's (no colour codes, emails, long tokens).
 * File format: tools/run-history/RUN-FILE-FORMAT.md in kc-app-testing, and docs/dashboard.md (Run history).
 */
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { isMain, parseArgs, usageError } from './lib/args.mjs';

const TOOL = 'junit-to-run-history';
const USAGE = `usage: node <ai-kit>/scripts/${TOOL}.mjs <report.xml|folder> … (--module <id> | --module-from file|suite) [--repo <path>] [--folder tools/run-history] [--init] [--label <text>] [--partial] [--rerun-of <run_id>] [--env <host>] [--team <name>] [--runner <name>] [--branch <name>] [--commit <sha>] [--started <iso>] [--finished <iso>] [--dry-run] [--json]`;

export const FORMAT_TAG = '#kc-run-history,v1';
export const COLUMNS = [
  'run_id',
  'run_type',
  'parent_run_id',
  'rerun_no',
  'label',
  'run_started_at',
  'run_finished_at',
  'run_status',
  'run_scope',
  'team',
  'runner',
  'machine',
  'env',
  'branch',
  'commit',
  'module',
  'spec_file',
  'project',
  'tc_id',
  'title',
  'status',
  'attempts',
  'duration_s',
  'error'
];
// The recorder's default: a TC ID at the start of the title (TC-CMP-001, LOC-001, TC-US-192A …).
export const DEFAULT_TC_PATTERN = '^\\s*([A-Z]{2,12}-(?:[A-Z]+-)?J?\\d+[A-Z]?)\\b';
const MODULE_OK = /^(?!\.+$)[\w.-]{1,120}$/;

// ---------------------------------------------------------------------------------------------------------------
// XML: a small, tolerant reader for JUnit reports (elements, attributes, text, CDATA, comments, entities)
// ---------------------------------------------------------------------------------------------------------------

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
function decode(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

/** Parse XML into { name, attrs, children, text }. Throws on a document with no root element. */
export function parseXml(text) {
  const s = String(text || '').replace(/^\uFEFF/, '');
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const top = () => stack[stack.length - 1];
  let i = 0;
  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) {
      top().text += decode(s.slice(i));
      break;
    }
    if (lt > i) top().text += decode(s.slice(i, lt));
    if (s.startsWith('<!--', lt)) {
      const end = s.indexOf('-->', lt + 4);
      i = end === -1 ? s.length : end + 3;
    } else if (s.startsWith('<![CDATA[', lt)) {
      const end = s.indexOf(']]>', lt + 9);
      top().text += s.slice(lt + 9, end === -1 ? s.length : end);
      i = end === -1 ? s.length : end + 3;
    } else if (s[lt + 1] === '?' || s[lt + 1] === '!') {
      const end = s.indexOf('>', lt);
      i = end === -1 ? s.length : end + 1;
    } else if (s[lt + 1] === '/') {
      const end = s.indexOf('>', lt);
      const name = s.slice(lt + 2, end === -1 ? s.length : end).trim();
      // Close up to the matching element; a stray end tag is ignored.
      const at = stack.map((e) => e.name).lastIndexOf(name);
      if (at > 0) stack.length = at;
      i = end === -1 ? s.length : end + 1;
    } else {
      // A start tag: find its end outside quoted attribute values.
      let j = lt + 1;
      let q = '';
      for (; j < s.length; j++) {
        const c = s[j];
        if (q) {
          if (c === q) q = '';
        } else if (c === '"' || c === "'") q = c;
        else if (c === '>') break;
      }
      const body = s.slice(lt + 1, j);
      const selfClosing = body.endsWith('/');
      const inner = selfClosing ? body.slice(0, -1) : body;
      const name = (inner.match(/^[^\s/>]+/) || [''])[0];
      const attrs = {};
      for (const m of inner.slice(name.length).matchAll(/([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) {
        attrs[m[1]] = decode(m[3] ?? m[4] ?? '');
      }
      const el = { name, attrs, children: [], text: '' };
      if (name) {
        top().children.push(el);
        if (!selfClosing) stack.push(el);
      }
      i = j + 1;
    }
  }
  const doc = root.children[0];
  if (!doc) throw new Error('no XML element found');
  return doc;
}

const local = (name) => String(name || '').replace(/^.*:/, '');
const kids = (el, name) => (el.children || []).filter((c) => local(c.name) === name);

// ---------------------------------------------------------------------------------------------------------------
// JUnit → test results
// ---------------------------------------------------------------------------------------------------------------

/** First line of an error, without colour codes, emails or secrets, at most 300 characters: the recorder's own rule. */
export const { maskError } = createRequire(import.meta.url)('../recorder/lib.cjs');

const errorText = (el) => (el ? el.attrs.message || el.text || el.attrs.type || '' : '');

/** One JUnit <testcase> as an attempt: status, seconds, error, and the retries a Surefire report lists inside it. */
function attemptOf(tc) {
  const failure = kids(tc, 'failure')[0] || kids(tc, 'error')[0];
  const skipped = kids(tc, 'skipped')[0];
  const flaky = [...kids(tc, 'flakyFailure'), ...kids(tc, 'flakyError')];
  const reruns = [...kids(tc, 'rerunFailure'), ...kids(tc, 'rerunError')];
  const seconds = Number(tc.attrs.time) || 0;
  if (failure) return { status: 'Fail', seconds, error: errorText(failure), tries: 1 + reruns.length };
  if (skipped) return { status: 'Skipped', seconds, error: '', tries: 1 };
  if (flaky.length) {
    return { status: 'Flaky', seconds, error: errorText(flaky[flaky.length - 1]), tries: 1 + flaky.length };
  }
  return { status: 'Pass', seconds, error: '', tries: 1 };
}

/** Every <testcase> with its suite: name, classname, file, suite name, suite time and properties. */
export function junitCases(doc) {
  const out = [];
  const suites = [];
  const walk = (el, parentSuite) => {
    let suite = parentSuite;
    const n = local(el.name);
    if (n === 'testsuite') {
      // hostname: Playwright writes the project there (one suite per project and file); other tools the machine.
      suite = {
        name: el.attrs.name || '',
        file: el.attrs.file || '',
        host: el.attrs.hostname || '',
        timestamp: el.attrs.timestamp || '',
        time: Number(el.attrs.time) || 0
      };
      suites.push(suite);
    }
    if (n === 'testcase') {
      const props = {};
      for (const p of kids(el, 'properties').flatMap((x) => kids(x, 'property'))) {
        props[String(p.attrs.name || '').toLowerCase()] = p.attrs.value ?? p.text;
      }
      out.push({
        name: el.attrs.name || '',
        classname: el.attrs.classname || '',
        file: el.attrs.file || suite?.file || '',
        suite: suite?.name || '',
        host: suite?.host || '',
        props,
        attempt: attemptOf(el)
      });
      return;
    }
    for (const c of el.children || []) walk(c, suite);
  };
  const rootName = local(doc.name);
  if (!['testsuites', 'testsuite', 'testrun'].includes(rootName)) {
    throw new Error(`not a JUnit XML report (root element <${doc.name}>)`);
  }
  walk(doc, null);
  return { cases: out, suites };
}

const TC_PROPS = ['tc_id', 'tcid', 'tc-id', 'test_id', 'test-case', 'testcase', 'test_case'];

/**
 * The TC ID of a test: a TC ID property, else the ID its name starts with (the config's pattern). Playwright writes
 * the name as "describe › title", so the title alone is tried too. '' when there is none.
 */
export function tcIdOf(c, pattern = DEFAULT_TC_PATTERN) {
  const prop = TC_PROPS.map((k) => c.props?.[k]).find((v) => String(v || '').trim());
  if (prop) return String(prop).trim();
  const re = new RegExp(pattern);
  const title = String(c.name || '')
    .split(' › ')
    .pop();
  for (const s of [c.name, title, `${c.classname} ${c.name}`]) {
    const m = String(s || '').match(re);
    if (m) return m[1] || m[0];
  }
  return '';
}

/** Module of a test file: the folder under tests/ (or test/, e2e/, specs/), else its first folder; '' for none. */
export function moduleOfFile(file) {
  const f = String(file || '').replace(/\\/g, '/');
  const m = f.match(/(?:^|\/)(?:tests?|e2e|specs?)\/([^/]+)\//);
  if (m) return m[1];
  const parts = f.replace(/^\.?\//, '').split('/');
  return parts.length > 1 && !path.isAbsolute(f) ? parts[0] : '';
}

const slugId = (s) =>
  String(s || '')
    .trim()
    .replace(/[^\w.-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);

/**
 * Rows of one report: one per test with a TC ID. A test case listed more than once in the same suite (a retry
 * written as its own test case) is one result: the last one, Flaky when it passed after failing. The same test in
 * another project (Playwright: a suite per project and file, the project as its hostname) is its own result.
 */
export function resultsOf(cases, { pattern = DEFAULT_TC_PATTERN, module = '', moduleFrom = '' } = {}) {
  const groups = new Map();
  const noId = [];
  const noModule = [];
  for (const c of cases) {
    const tc = tcIdOf(c, pattern);
    if (!tc) {
      noId.push(c.name || c.classname);
      continue;
    }
    // From the file: the file attribute, else a path-like classname (Playwright, Jest), else the suite name.
    const fromFile = () =>
      [c.file, /[\\/]/.test(c.classname) ? c.classname : '', c.suite].map(moduleOfFile).find(Boolean) || '';
    const mod = module || slugId(moduleFrom === 'suite' ? c.suite : fromFile());
    if (!mod || !MODULE_OK.test(mod)) {
      noModule.push(c.name);
      continue;
    }
    const key = `${mod}\u0000${c.host || ''}\u0000${c.suite}\u0000${c.classname}\u0000${c.name}`;
    const g = groups.get(key) || { mod, tc, c, attempts: [] };
    g.attempts.push(c.attempt);
    groups.set(key, g);
  }
  const rows = [];
  for (const { mod, tc, c, attempts } of groups.values()) {
    const last = attempts[attempts.length - 1];
    const failedBefore = attempts.slice(0, -1).some((a) => a.status === 'Fail' || a.status === 'Flaky');
    const status = last.status === 'Pass' && failedBefore ? 'Flaky' : last.status;
    const lastError = [...attempts].reverse().find((a) => a.error)?.error || '';
    rows.push({
      module: mod,
      spec_file: path.basename(String(c.file || '').replace(/\\/g, '/')) || c.classname || c.suite,
      project: '',
      tc_id: tc,
      // The test's own title, as the recorder writes it (Playwright prefixes its describe blocks with " › ").
      title: String(c.name || '')
        .split(' › ')
        .pop()
        .slice(0, 200),
      status,
      attempts: attempts.reduce((n, a) => n + a.tries, 0),
      duration_s: attempts.reduce((n, a) => n + a.seconds, 0).toFixed(1),
      error: status === 'Pass' || status === 'Skipped' ? '' : maskError(lastError)
    });
  }
  return { rows, noId, noModule };
}

/** Start and end of the run from the suites' timestamps and times (a timestamp with no zone is this machine's time). */
export function runTimes(suites, fallbackEnd) {
  let start = Infinity;
  let end = -Infinity;
  let total = 0;
  for (const s of suites) {
    total += s.time;
    const t = s.timestamp ? Date.parse(s.timestamp) : NaN;
    if (!Number.isFinite(t)) continue;
    start = Math.min(start, t);
    end = Math.max(end, t + s.time * 1000);
  }
  if (Number.isFinite(start)) return { started: new Date(start), finished: new Date(end) };
  const fin = fallbackEnd instanceof Date && Number.isFinite(fallbackEnd.getTime()) ? fallbackEnd : new Date();
  return { started: new Date(fin.getTime() - total * 1000), finished: fin };
}

// ---------------------------------------------------------------------------------------------------------------
// Run files
// ---------------------------------------------------------------------------------------------------------------

function csvCell(v) {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildCsv(rows) {
  const lines = [FORMAT_TAG, COLUMNS.join(',')];
  for (const r of rows) lines.push(COLUMNS.map((c) => csvCell(r[c])).join(','));
  lines.push(`#END,${rows.length}`);
  return `${lines.join('\n')}\n`;
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/** run_id, run_type and parent of every run file in a module folder (first row of each). */
function runsIn(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith('.csv'));
  } catch {
    return [];
  }
  const out = [];
  for (const n of names) {
    try {
      const lines = fs
        .readFileSync(path.join(dir, n), 'utf8')
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/);
      if (lines[0] !== FORMAT_TAG || !lines[2] || lines[2].startsWith('#')) continue;
      const head = splitCsvLine(lines[1]);
      const cells = splitCsvLine(lines[2]);
      const r = Object.fromEntries(head.map((h, i) => [h, cells[i] ?? '']));
      out.push({
        id: r.run_id || path.basename(n, '.csv'),
        type: r.run_type || 'automation',
        parent: r.parent_run_id || ''
      });
    } catch {
      /* unreadable: not counted */
    }
  }
  return out;
}

const pad = (n) => String(n).padStart(2, '0');
const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'unknown';

/** yyyyMMdd-HHmmss_<TEAM>_<runner-slug>_<4hex>, local time: the recorder's run ID. */
export function makeRunId(date, team, runner, hex = crypto.randomBytes(2).toString('hex')) {
  const d = date;
  const ts = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  return `${ts}_${String(team || 'GL').toUpperCase()}_${slug(runner)}_${hex}`;
}

function git(repo, args) {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', timeout: 10_000 });
  return r.status === 0 ? String(r.stdout || '').trim() : '';
}

const hostOf = (v) => {
  const s = String(v || '').trim();
  if (!s) return '';
  try {
    return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `http://${s}`).hostname;
  } catch {
    return s;
  }
};

/** A starter config for a repo without a recorder: the recorder's keys, no sheet layout or rerun command yet. */
export function starterConfig(modules = []) {
  return {
    version: 1,
    tcIdPattern: DEFAULT_TC_PATTERN,
    runsDir: '.local/runs',
    modules: Object.fromEntries(modules.map((m) => [m, { title: m }])),
    failCategories: [
      'Product defect',
      'Environment issue',
      'Test data limitation',
      'Automation limitation',
      'Script failure (Fix needed)'
    ],
    failCategorySuggest: [],
    match: []
  };
}

/**
 * Convert reports into run files. Returns { written: [{ module, file, counts }], runId, notRecorded, … } or
 * { error }. Nothing is written with dryRun.
 */
export function convert(reports, opts = {}, env = process.env) {
  const repo = path.resolve(opts.repo || process.cwd());
  const folder = path.resolve(repo, opts.folder || path.join('tools', 'run-history'));
  if (!opts.module === !opts.moduleFrom) return { error: 'give --module <id> or --module-from file|suite' };
  if (opts.module && !MODULE_OK.test(opts.module)) return { error: `not a module id: ${opts.module}` };
  if (opts.moduleFrom && !['file', 'suite'].includes(opts.moduleFrom)) {
    return { error: '--module-from takes file or suite' };
  }
  if (opts.rerunOf && opts.partial) return { error: '--partial is for original runs; a rerun is narrowed on purpose' };

  const configFile = path.join(folder, 'run-history.config.json');
  let config = null;
  let created = '';
  try {
    config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  } catch (e) {
    if (fs.existsSync(configFile)) return { error: `${configFile} is not valid JSON: ${e.message}` };
  }

  // Reports: files, or every .xml in a folder.
  const files = [];
  for (const r of reports) {
    const p = path.resolve(r);
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) {
      files.push(
        ...fs
          .readdirSync(p)
          .filter((n) => /\.xml$/i.test(n))
          .sort()
          .map((n) => path.join(p, n))
      );
    } else if (fs.existsSync(p)) files.push(p);
    else return { error: `no such report: ${r}` };
  }
  if (!files.length) return { error: 'no JUnit XML report given (a .xml file or a folder of them)' };

  const pattern =
    typeof config?.tcIdPattern === 'string' && config.tcIdPattern ? config.tcIdPattern : DEFAULT_TC_PATTERN;
  try {
    new RegExp(pattern);
  } catch {
    return { error: `tcIdPattern in ${configFile} is not a valid regular expression` };
  }
  const all = [];
  const suites = [];
  const noId = [];
  const noModule = [];
  let newest = 0;
  for (const f of files) {
    let parsed;
    try {
      parsed = junitCases(parseXml(fs.readFileSync(f, 'utf8')));
    } catch (e) {
      return { error: `${path.basename(f)}: ${e.message}` };
    }
    const r = resultsOf(parsed.cases, { pattern, module: opts.module, moduleFrom: opts.moduleFrom });
    all.push(...r.rows);
    suites.push(...parsed.suites);
    noId.push(...r.noId);
    noModule.push(...r.noModule);
    newest = Math.max(newest, fs.statSync(f).mtimeMs);
  }

  const times = runTimes(suites, new Date(newest));
  const started = opts.started ? new Date(opts.started) : times.started;
  const finished = opts.finished
    ? new Date(opts.finished)
    : opts.started
      ? new Date(Math.max(started.getTime(), times.finished.getTime()))
      : times.finished;
  if (!Number.isFinite(started.getTime()) || !Number.isFinite(finished.getTime())) {
    return { error: '--started / --finished must be dates (ISO 8601)' };
  }

  const byModule = new Map();
  for (const r of all) byModule.set(r.module, [...(byModule.get(r.module) || []), r]);
  const result = {
    runId: '',
    folder,
    configFile,
    written: [],
    notRecorded: { noTcId: noId.length, noTcIdExamples: noId.slice(0, 5), noModule: noModule.length },
    dryRun: !!opts.dryRun
  };
  if (!byModule.size) {
    return {
      ...result,
      error: noId.length
        ? `no test name starts with a TC ID (tcIdPattern ${pattern}); e.g. "${noId[0]}"`
        : 'the report has no test cases'
    };
  }

  if (!config) {
    if (!opts.init) {
      return { ...result, error: `no run-history.config.json in ${folder}; add --init to write a starter one` };
    }
    config = starterConfig([...byModule.keys()].sort());
    created = configFile;
  }
  const runsDir = path.resolve(folder, config.runsDir || '.local/runs');

  const team = String(opts.team || env.KCT_HISTORY_TEAM || 'GL').toUpperCase();
  const runner = opts.runner || env.KCT_RUNNER_NAME || git(repo, ['config', 'user.name']) || os.userInfo().username;
  const runId = makeRunId(started, team, runner);
  result.runId = runId;

  // A rerun: its original run must be in each module, and it gets the next number.
  const plans = [];
  for (const [mod, rows] of byModule) {
    const dir = path.join(runsDir, mod);
    const known = runsIn(dir);
    let rerunNo = '';
    if (opts.rerunOf) {
      const parent = known.find((r) => r.id === opts.rerunOf);
      if (!parent) return { ...result, error: `run ${opts.rerunOf} is not in ${dir}` };
      if (parent.type === 'rerun') {
        return { ...result, error: `${opts.rerunOf} is itself a rerun; give the original run` };
      }
      rerunNo = known.filter((r) => r.type === 'rerun' && r.parent === opts.rerunOf).length + 1;
    }
    plans.push({ mod, rows, dir, rerunNo });
  }

  const meta = {
    run_id: runId,
    run_type: opts.rerunOf ? 'rerun' : 'automation',
    parent_run_id: opts.rerunOf || '',
    label: opts.label || '',
    run_started_at: started.toISOString(),
    run_finished_at: finished.toISOString(),
    run_status: 'complete',
    run_scope: opts.rerunOf ? '' : opts.partial ? 'partial' : 'full',
    team,
    runner,
    machine: os.hostname(),
    env: hostOf(opts.env),
    branch: opts.branch ?? git(repo, ['rev-parse', '--abbrev-ref', 'HEAD']),
    commit: opts.commit ?? git(repo, ['rev-parse', '--short', 'HEAD'])
  };

  if (!opts.dryRun && created) {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`, { flag: 'wx' });
    // Run files stay on this machine: ignore them in git unless the folder already says something.
    const ignore = path.join(folder, '.gitignore');
    if (!fs.existsSync(ignore)) fs.writeFileSync(ignore, '.local/\n');
  }
  result.created = created;
  for (const { mod, rows, dir, rerunNo } of plans) {
    const full = rows.map((r) => ({ ...meta, rerun_no: rerunNo, ...r }));
    const file = path.join(dir, `${runId}.csv`);
    const counts = { total: rows.length, Pass: 0, Fail: 0, Flaky: 0, Skipped: 0 };
    for (const r of rows) counts[r.status]++;
    if (!opts.dryRun) {
      fs.mkdirSync(dir, { recursive: true });
      // Written whole, then moved into place: the dashboard never reads half a file.
      const tmp = path.join(dir, `.${runId}.${process.pid}.tmp`);
      fs.writeFileSync(tmp, buildCsv(full));
      if (fs.existsSync(file)) {
        fs.unlinkSync(tmp);
        return { ...result, error: `${file} exists already` };
      }
      fs.renameSync(tmp, file);
    }
    result.written.push({ module: mod, file, counts, rerunNo: rerunNo || undefined });
  }
  return result;
}

// ---------------------------------------------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------------------------------------------

export function main(argv = process.argv.slice(2), env = process.env) {
  const { flags, rest, errors } = parseArgs(argv, {
    bool: ['init', 'partial', 'dry-run', 'json', 'help'],
    string: [
      'module',
      'module-from',
      'repo',
      'folder',
      'label',
      'rerun-of',
      'env',
      'team',
      'runner',
      'branch',
      'commit',
      'started',
      'finished'
    ]
  });
  if (flags.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (errors.length) return usageError(TOOL, errors, USAGE);
  if (!rest.length) return usageError(TOOL, ['give a JUnit XML report or a folder of them'], USAGE);
  const r = convert(
    rest,
    {
      module: flags.module,
      moduleFrom: flags['module-from'],
      repo: flags.repo,
      folder: flags.folder,
      init: flags.init,
      label: flags.label,
      partial: flags.partial,
      rerunOf: flags['rerun-of'],
      env: flags.env,
      team: flags.team,
      runner: flags.runner,
      branch: flags.branch,
      commit: flags.commit,
      started: flags.started,
      finished: flags.finished,
      dryRun: flags['dry-run']
    },
    env
  );
  if (flags.json) {
    process.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
    return r.error ? 1 : 0;
  }
  if (r.error) {
    process.stderr.write(`${TOOL}: ${r.error}\n`);
    return 1;
  }
  const out = [];
  if (r.created) {
    out.push(
      `${r.dryRun ? 'Would write' : 'Wrote'} a starter config: ${r.created} (set the sheet layout, fail categories and status rules there when you need them).`
    );
  }
  for (const w of r.written) {
    const c = w.counts;
    out.push(
      `${r.dryRun ? 'Would record' : 'Recorded'} ${c.total} TCs in ${w.module} (${c.Pass} pass, ${c.Fail} fail, ${c.Flaky} flaky, ${c.Skipped} skipped)${w.rerunNo ? `, rerun ${w.rerunNo} of ${flags['rerun-of']}` : ''} → ${w.file}`
    );
  }
  const n = r.notRecorded;
  if (n.noTcId) {
    out.push(
      `${n.noTcId} test(s) without a TC ID at the start of the name were not recorded, e.g. ${n.noTcIdExamples.map((x) => `"${x}"`).join(', ')}.`
    );
  }
  if (n.noModule) {
    out.push(`${n.noModule} test(s) had no module (--module-from ${flags['module-from']}) and were not recorded.`);
  }
  out.push(`Run ID: ${r.runId}. Open it in the dashboard: QA & testing → Run history.`);
  process.stdout.write(`${out.join('\n')}\n`);
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
