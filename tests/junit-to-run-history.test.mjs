import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  convert,
  junitCases,
  makeRunId,
  maskError,
  moduleOfFile,
  parseXml,
  resultsOf,
  runTimes
} from '../scripts/junit-to-run-history.mjs';
import { moduleResults, parseRunFile, runHistoryView } from '../dashboard/run-history.mjs';

const SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'junit-to-run-history.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-junit-'));
const ENV = { ...process.env, AI_KIT_HOME: path.join(tmp, 'home'), KCT_RUNNER_NAME: 'Test Runner' };

// Playwright's junit reporter: one suite per spec file, the file path as classname; a retry written as its own case.
const PLAYWRIGHT = `<?xml version="1.0" encoding="UTF-8"?>
<!-- generated -->
<testsuites id="" name="" tests="6" failures="2" skipped="1" time="12.5">
  <testsuite name="orders/create.spec.ts" timestamp="2026-12-10T10:00:00.000Z" hostname="api" tests="4" time="10">
    <testcase name="API-001 creates an order" classname="orders/create.spec.ts" time="1.5"/>
    <testcase name="API-002 rejects a bad body &amp; says why" classname="orders/create.spec.ts" time="2">
      <failure message="expected 400, got 500 for qa.user@example.com" type="FAILURE"><![CDATA[Error: expected 400, got 500
    at create.spec.ts:20]]></failure>
    </testcase>
    <testcase name="API-003 is skipped for now" classname="orders/create.spec.ts" time="0"><skipped/></testcase>
    <testcase name="API-004 retried" classname="orders/create.spec.ts" time="3"><failure message="timeout"/></testcase>
    <testcase name="API-004 retried" classname="orders/create.spec.ts" time="2"/>
  </testsuite>
  <testsuite name="health.spec.ts" timestamp="2026-12-10T10:00:10.000Z" tests="2" time="2.5">
    <testcase name="health check without an id" classname="health.spec.ts" time="0.5"/>
    <testcase name="API-005 health" classname="users/health.spec.ts" time="2"/>
    <testcase name="Health › API-006 nested title" classname="users\\health.spec.ts" time="1"/>
    <testcase name="Health › no id in the title" classname="users/health.spec.ts" time="1"><properties><property name="test-case" value="API-007"/></properties></testcase>
  </testsuite>
</testsuites>`;

// Maven Surefire (JUnit / TestNG / RestAssured): flakyFailure, rerunFailure, error, a tc_id property, no zone.
const SUREFIRE = `<?xml version="1.0" encoding="UTF-8"?>
<testsuite name="com.kc.api.UsersTest" time="9.0" tests="4" errors="1" failures="1" timestamp="2026-12-11T09:30:00">
  <testcase name="TC-API-010 lists users" classname="com.kc.api.UsersTest" time="1.0"/>
  <testcase name="TC-API-011 retried and passed" classname="com.kc.api.UsersTest" time="3.0">
    <flakyFailure message="Connection reset" type="java.net.SocketException"/>
  </testcase>
  <testcase name="TC-API-012 still failing" classname="com.kc.api.UsersTest" time="4.0">
    <failure message="expected:&lt;200&gt; but was:&lt;404&gt;" type="AssertionError"/>
    <rerunFailure message="expected:&lt;200&gt; but was:&lt;404&gt;"/>
  </testcase>
  <testcase name="creates a user" classname="com.kc.api.UsersTest" time="1.0">
    <properties><property name="tc_id" value="TC-API-013"/></properties>
    <error message="NullPointerException"/>
  </testcase>
</testsuite>`;

function write(name, text) {
  const f = path.join(tmp, name);
  fs.writeFileSync(f, text);
  return f;
}

test('XML reader: entities, CDATA, comments, self-closing elements', () => {
  const doc = parseXml(
    '<?xml version="1.0"?><!-- c --><a x="1 &lt; 2" y=\'q\'><b/><c>t &#65;&#x42; <![CDATA[<raw>]]></c></a>'
  );
  assert.equal(doc.name, 'a');
  assert.deepEqual(doc.attrs, { x: '1 < 2', y: 'q' });
  assert.deepEqual(
    doc.children.map((c) => c.name),
    ['b', 'c']
  );
  assert.equal(doc.children[1].text, 't AB <raw>');
  assert.throws(() => parseXml('just text'), /no XML element/);
  assert.throws(() => junitCases(parseXml('<html><body/></html>')), /not a JUnit XML report/);
});

test('Playwright projects: the same test in two projects is two results, not a retry', () => {
  const xml = `<testsuites>
  <testsuite name="orders/create.spec.ts" hostname="chromium" timestamp="2026-12-10T10:00:00.000Z" time="2"><testcase name="API-001 creates" classname="orders/create.spec.ts" time="1"><failure message="boom"/></testcase></testsuite>
  <testsuite name="orders/create.spec.ts" hostname="firefox" timestamp="2026-12-10T10:00:00.000Z" time="2"><testcase name="API-001 creates" classname="orders/create.spec.ts" time="1"/></testsuite>
</testsuites>`;
  const r = resultsOf(junitCases(parseXml(xml)).cases, { moduleFrom: 'file' });
  assert.deepEqual(
    r.rows.map((x) => x.status).sort(),
    ['Fail', 'Pass'],
    'a fail in one project and a pass in another, not Flaky'
  );
});

test('Playwright report: statuses, retries, masking, TC IDs, module from the file', () => {
  const { cases, suites } = junitCases(parseXml(PLAYWRIGHT));
  assert.equal(cases.length, 9);
  const r = resultsOf(cases, { moduleFrom: 'file' });
  const by = Object.fromEntries(r.rows.map((x) => [x.tc_id, x]));
  assert.deepEqual(Object.keys(by).sort(), [
    'API-001',
    'API-002',
    'API-003',
    'API-004',
    'API-005',
    'API-006',
    'API-007'
  ]);
  assert.deepEqual(
    [by['API-006'].title, by['API-006'].module],
    ['API-006 nested title', 'users'],
    'Playwright "describe › title": the title, backslash path'
  );
  assert.equal(by['API-007'].title, 'no id in the title', 'a test-case property gives the TC ID');
  assert.deepEqual(
    [by['API-001'].status, by['API-002'].status, by['API-003'].status, by['API-004'].status],
    ['Pass', 'Fail', 'Skipped', 'Flaky']
  );
  assert.equal(by['API-002'].error, 'expected 400, got 500 for [email]', 'first line, email masked');
  assert.equal(by['API-002'].title, 'API-002 rejects a bad body & says why');
  assert.deepEqual(
    [by['API-004'].attempts, by['API-004'].duration_s, by['API-004'].error],
    [2, '5.0', 'timeout'],
    'a retry written as its own case: one Flaky result'
  );
  assert.deepEqual([by['API-001'].module, by['API-005'].module], ['orders', 'users']);
  assert.deepEqual(r.noId, ['health check without an id']);
  const t = runTimes(suites);
  assert.deepEqual(
    [t.started.toISOString(), t.finished.toISOString()],
    ['2026-12-10T10:00:00.000Z', '2026-12-10T10:00:12.500Z']
  );
});

test('Surefire report: flakyFailure, rerunFailure, error, tc_id property', () => {
  const r = resultsOf(junitCases(parseXml(SUREFIRE)).cases, { pattern: '^\\s*(TC-[A-Z]+-\\d+)\\b', module: 'users' });
  const by = Object.fromEntries(r.rows.map((x) => [x.tc_id, x]));
  assert.deepEqual(
    [by['TC-API-010'].status, by['TC-API-011'].status, by['TC-API-012'].status, by['TC-API-013'].status],
    ['Pass', 'Flaky', 'Fail', 'Fail']
  );
  assert.deepEqual([by['TC-API-011'].attempts, by['TC-API-011'].error], [2, 'Connection reset']);
  assert.deepEqual([by['TC-API-012'].attempts, by['TC-API-012'].error], [2, 'expected:<200> but was:<404>']);
  assert.equal(by['TC-API-013'].error, 'NullPointerException');
  assert.equal(by['TC-API-010'].spec_file, 'com.kc.api.UsersTest');
});

test('helpers: module of a file, masking, run ID', () => {
  assert.equal(moduleOfFile('tests/orders/a.spec.ts'), 'orders');
  assert.equal(moduleOfFile('C:\\repo\\test\\users\\b.test.js'), 'users');
  assert.equal(moduleOfFile('orders/a.spec.ts'), 'orders');
  assert.equal(moduleOfFile('a.spec.ts'), '');
  assert.equal(
    maskError('\u001b[31mBoom\u001b[0m with key abcdefghijklmnopqrstuvwxyz0123456789\nmore'),
    'Boom with key [token]'
  );
  assert.match(
    makeRunId(new Date(2026, 11, 10, 9, 5, 7), 'gl', 'Jane Doe', 'ab12'),
    /^20261210-090507_GL_jane-doe_ab12$/
  );
});

test('convert: needs a config or --init; writes run files the dashboard reads; reruns and partial runs', () => {
  const repo = { name: 'api-repo', path: path.join(tmp, 'api-repo') };
  fs.mkdirSync(repo.path, { recursive: true });
  const pw = write('pw.xml', PLAYWRIGHT);
  const base = {
    repo: repo.path,
    moduleFrom: 'file',
    branch: 'main',
    commit: 'abc1234',
    env: 'https://api.stage.example/v1'
  };

  assert.match(convert([pw], base, ENV).error, /no run-history\.config\.json .*--init/);
  assert.match(convert([pw], { ...base, moduleFrom: '' }, ENV).error, /--module/);
  assert.match(convert([pw], { ...base, module: 'x' }, ENV).error, /--module/, 'not both');
  assert.match(convert([path.join(tmp, 'missing.xml')], base, ENV).error, /no such report/);

  // Dry run: nothing written.
  const dry = convert([pw], { ...base, init: true, dryRun: true }, ENV);
  assert.equal(dry.error, undefined);
  assert.equal(fs.existsSync(path.join(repo.path, 'tools')), false);

  const r = convert([pw], { ...base, init: true, label: 'nightly' }, ENV);
  assert.equal(r.error, undefined);
  const folder = path.join(repo.path, 'tools', 'run-history');
  const cfg = JSON.parse(fs.readFileSync(path.join(folder, 'run-history.config.json'), 'utf8'));
  assert.deepEqual(Object.keys(cfg.modules), ['orders', 'users']);
  assert.equal(fs.readFileSync(path.join(folder, '.gitignore'), 'utf8'), '.local/\n');
  assert.deepEqual(
    r.written.map((w) => [w.module, w.counts.total]),
    [
      ['orders', 4],
      ['users', 3]
    ]
  );
  const parsed = parseRunFile(fs.readFileSync(r.written[0].file, 'utf8'));
  assert.equal(parsed.complete, true);
  assert.deepEqual(
    [
      parsed.rows[0].run_type,
      parsed.rows[0].run_scope,
      parsed.rows[0].env,
      parsed.rows[0].label,
      parsed.rows[0].runner,
      parsed.rows[0].run_started_at
    ],
    ['automation', 'full', 'api.stage.example', 'nightly', 'Test Runner', '2026-12-10T10:00:00.000Z']
  );

  // The dashboard shows it: module list, latest results, Module progress counts.
  let v = runHistoryView(repo, 'orders', ENV);
  assert.deepEqual(
    v.modules.map((m) => m.id),
    ['orders', 'users']
  );
  assert.equal(v.latestRun.id, r.runId);
  assert.deepEqual(Object.fromEntries(v.tcs.map((t) => [t.id, t.latest])), {
    'API-001': 'Pass',
    'API-002': 'Fail',
    'API-003': 'Skipped',
    'API-004': 'Flaky'
  });
  const { tcIdPattern, ...orders } = moduleResults(repo, ENV).orders;
  assert.deepEqual(orders, { passed: 1, failed: 1, flaky: 1, skipped: 1, total: 4, at: '2026-12-10T10:00:12.500Z' });
  assert.ok(tcIdPattern, 'the TC ID pattern, for counting the spec tests in Module progress');

  // A rerun of the failure: linked to the run, numbered, and it fixes API-002 in the run's final result.
  const rr = write(
    'rerun.xml',
    '<testsuites><testsuite name="orders/create.spec.ts" timestamp="2026-12-10T11:00:00Z" time="2"><testcase name="API-002 rejects a bad body" classname="orders/create.spec.ts" time="2"/></testsuite></testsuites>'
  );
  assert.match(convert([rr], { ...base, rerunOf: 'nope' }, ENV).error, /not in/);
  const r2 = convert([rr], { ...base, rerunOf: r.runId }, ENV);
  assert.equal(r2.error, undefined);
  assert.equal(r2.written[0].rerunNo, 1);
  v = runHistoryView(repo, 'orders', ENV);
  assert.equal(v.tcs.find((t) => t.id === 'API-002').latest, 'Pass');
  assert.deepEqual(v.latestRun.open, [], 'nothing left failing after the rerun');
  assert.match(convert([rr], { ...base, rerunOf: r2.runId }, ENV).error, /itself a rerun/);

  // A partial run is not the latest run.
  const part = write(
    'part.xml',
    '<testsuite name="orders/create.spec.ts" timestamp="2026-12-10T12:00:00Z" time="1"><testcase name="API-001 creates an order" classname="orders/create.spec.ts" time="1"><failure message="new bug"/></testcase></testsuite>'
  );
  convert([part], { ...base, partial: true }, ENV);
  v = runHistoryView(repo, 'orders', ENV);
  assert.equal(v.latestRun.id, r.runId);
  assert.equal(v.tcs.find((t) => t.id === 'API-001').latest, 'Fail', 'its result is still the newest');
  assert.match(
    convert([part], { ...base, partial: true, rerunOf: r.runId }, ENV).error,
    /--partial is for original runs/
  );
});

test('CLI: usage, a report with no TC IDs, JSON summary', () => {
  const repo = path.join(tmp, 'cli-repo');
  fs.mkdirSync(repo, { recursive: true });
  const run = (args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: repo, encoding: 'utf8', env: ENV });
  assert.equal(run([]).status, 2);
  assert.equal(run(['--bogus']).status, 2);
  const noIds = write('noids.xml', '<testsuite name="s"><testcase name="does a thing" classname="s"/></testsuite>');
  const bad = run([noIds, '--module', 'm', '--init']);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /no test name starts with a TC ID/);
  const ok = run([
    write(
      'one.xml',
      '<testsuite name="s" timestamp="2026-12-10T10:00:00Z"><testcase name="MD-001 works" classname="s" time="1"/></testsuite>'
    ),
    '--module',
    'm',
    '--init',
    '--json'
  ]);
  assert.equal(ok.status, 0, ok.stderr);
  const j = JSON.parse(ok.stdout);
  assert.deepEqual([j.written[0].module, j.written[0].counts.Pass], ['m', 1]);
  assert.ok(fs.existsSync(j.written[0].file));
});
