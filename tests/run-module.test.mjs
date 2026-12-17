// Run a module from the dashboard (dashboard/run-module.mjs and the server's run job).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  deletePreset,
  envNames,
  isSecretName,
  progressSnapshot,
  readProgress,
  runModulePlan,
  runOptions,
  runStartedSince,
  savePreset,
  stopPlan,
  tcInfo
} from '../dashboard/run-module.mjs';
import { createServer } from '../dashboard/server.mjs';

// Synthetic repo with a fake recorder: no real project data, no real tests.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-runmod-'));
const ROOT = path.join(tmp, 'repos');
const REPO = { name: 'demo-repo', path: path.join(ROOT, 'demo-repo') };
const FOLDER = path.join(REPO.path, 'tools', 'run-history');
const ENV = { ...process.env, AI_KIT_HOME: path.join(tmp, 'home'), AI_KIT_PROJECT_CONFIG: path.join(tmp, 'none.json') };
const RUNS = path.join(FOLDER, '.local', 'runs');

const HEAD =
  'run_id,run_type,parent_run_id,rerun_no,label,run_started_at,run_finished_at,run_status,run_scope,env,branch,tc_id,status';
// The fake recorder: a run writes TC-1 Pass and TC-2 Fail (env FAKE_FAIL=0: both pass); a rerun (--of) passes TC-2.
const RECORDER = `import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2);
if (a.includes('--stop')) { console.log('no recorded run is going on'); process.exit(1); }
const of = a.includes('--of') ? a[a.indexOf('--of') + 1] : '';
const mod = of ? a[a.indexOf('--module') + 1] : (a.find((x) => x.startsWith('tests/')) || '').slice(6) || a[a.indexOf('--modules') + 1];
const now = new Date().toISOString();
const id = (of ? 'R' : 'P') + Date.now();
const rows = of ? [['TC-2', 'Pass']] : [['TC-1', 'Pass'], ['TC-2', process.env.FAKE_FAIL === '0' ? 'Pass' : 'Fail']];
const dir = path.join('tools', 'run-history', '.local', 'runs', mod);
fs.mkdirSync(dir, { recursive: true });
const line = (tc, st) => [id, of ? 'rerun' : 'automation', of, of ? 1 : '', process.env.LABEL_SEEN || '', now, now, 'complete', 'full', 'stage.example', 'main', tc, st].join(',');
fs.writeFileSync(path.join(dir, id + '.csv'), ['#kc-run-history,v1', '${HEAD}', ...rows.map(([t, s]) => line(t, s)), '#END,' + rows.length].join('\\n') + '\\n');
// Label "hold": live counts as the parallel runner writes them, then wait for the test to release the run.
if (a.includes('hold')) {
  const pd = path.join('tools', 'run-history', '.local', 'progress');
  fs.mkdirSync(pd, { recursive: true });
  const w = (n, d) => fs.writeFileSync(path.join(pd, n + '.json'), JSON.stringify(d));
  w('plan', { total: 5, sweep: true, shards: [{ idx: 1, account: 2, phases: [{ name: 'shard1-admin', phase: 'admin', tests: 2 }, { name: 'shard1-web', phase: 'web', tests: 2 }] }], mixed: { idx: 2, name: 'shard2-mixed', tests: 1, cannotRun: 0 } });
  w('shard1-admin', { total: 2, done: 2, passed: 1, failed: 1, flaky: 0, skipped: 0, interrupted: 0, running: [], ended: true, status: 'failed' });
  w('shard1-web', { total: 2, done: 1, passed: 1, failed: 0, flaky: 0, skipped: 0, interrupted: 0, running: ['TC-4 opens the page'], ended: false });
  const release = path.join(pd, 'release');
  const until = Date.now() + 15000;
  while (!fs.existsSync(release) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
}
console.log('recorded ' + id + ' args=' + JSON.stringify(a) + ' allure=' + (process.env.KCT_ALLURE || '') + ' company=' + (process.env.QA_COMPANY_PRIMARY || ''));
`;

fs.mkdirSync(path.join(REPO.path, '.git'), { recursive: true });
fs.mkdirSync(path.join(REPO.path, 'scripts'), { recursive: true });
fs.mkdirSync(FOLDER, { recursive: true });
fs.writeFileSync(path.join(FOLDER, 'record.mjs'), RECORDER);
fs.writeFileSync(
  path.join(REPO.path, 'scripts', 'check.mjs'),
  "console.log('checked ' + process.argv.slice(2).join(' ')); process.exit(process.argv.includes('--fail') ? 1 : 0);\n"
);
fs.writeFileSync(
  path.join(REPO.path, '.env.example'),
  [
    'BASE_URL=https://stage.example.com',
    'QA_COMPANY_PRIMARY=',
    '# QA_SWEEP_MIN_AGE_HOURS=2',
    'QA_COMPANY_MAX_USERS=',
    'QA_ADMIN_SUPER_EMAIL_1=',
    'QA_ADMIN_SUPER_PASSWORD_1=',
    'QA_MFA_DEFAULT_FIRST_CAR=',
    'QA_RESET_URL_TC_1=',
    'QA_JIRA_TOKEN=',
    'QA_ADMIN_SUPER_USER_ID_1=',
    'lower_case=1',
    '#      PORTAL  ADMIN = admin site',
    '#      WEB     = website',
    '#  P3 = low priority',
    '# REPORT_KEEP_COUNT = 5',
    'export QA_SN_INSTANCE=dev1',
    'QA_STORAGE_STATE=auth/website.json',
    'QA_ADMIN_SUPER_DISPLAY_NAME_1=',
    'QA_WEB_NO_ACCESS_DISPLAY_NAME_1='
  ].join('\n')
);
const CONFIG = {
  version: 1,
  runsDir: '.local/runs',
  rerunChecksHost: true,
  modules: { alpha: { title: 'Alpha module' } },
  rerunCommand: { all: 'node tools/run-history/record.mjs --failed --module {module} --of {run}' },
  runCommand: {
    single: {
      cmd: 'node tools/run-history/record.mjs tests/{module}',
      options: {
        label: '--label {value}',
        grep: '--grep {value}',
        grepInvert: '--grep-invert {value}',
        project: '--project {value}',
        headed: '--headed'
      }
    },
    parallel: {
      cmd: 'node tools/run-history/record.mjs --parallel --modules {module}',
      options: { label: '--label {value}', accounts: '--accounts {value}', noSweep: '--no-sweep' }
    },
    stop: 'node tools/run-history/record.mjs --stop',
    progress: 'tools/run-history/.local/progress',
    projects: ['web', 'admin'],
    envExample: '.env.example',
    envSkip: ['QA_STORAGE_STATE', 'QA_*_DISPLAY_NAME_*'],
    allure: { env: 'KCT_ALLURE', dir: 'allure-results' },
    before: [
      {
        id: 'check',
        label: 'Check names',
        help: 'names only',
        cmd: 'node scripts/check.mjs --module {module}',
        on: true
      },
      { id: 'broken', label: 'Broken check', cmd: 'node scripts/check.mjs --fail' }
    ]
  }
};
const writeConfig = (c) => fs.writeFileSync(path.join(FOLDER, 'run-history.config.json'), JSON.stringify(c));
writeConfig(CONFIG);

test('secret names are never offered: any part of the name (split on _) that is a secret word', () => {
  for (const n of [
    'QA_ADMIN_SUPER_PASSWORD_1',
    'QA_WEB_COMPANY_ADMIN_EMAIL_2',
    'QA_MFA_DEFAULT_FIRST_CAR',
    'QA_JIRA_TOKEN',
    'QA_RESET_URL_TC_US_028',
    'QA_ADMIN_RESET_LINK_1',
    'QA_ADMIN_SUPER_USER_ID_1',
    'API_KEY',
    'QA_JIRA_LOGIN',
    'CLIENT_SECRET',
    'QA_PASSWORD2',
    'QA_SECRET1',
    'QA_APITOKEN',
    'QA_ACCESSTOKEN',
    'QA_CLIENTSECRET',
    'QA_PIN2',
    'QA_SESSIONCOOKIE',
    'QA_PASSPHRASE',
    'QA_ADMINPASS',
    'QA_ADMINPASS2',
    'QA_PASSCODE_1'
  ]) {
    assert.equal(isSecretName(n), true, n);
  }
  for (const n of [
    'BASE_URL',
    'QA_COMPANY_MAX_USERS',
    'QA_COMPANY_PRIMARY',
    'QA_SWEEP_MIN_AGE_HOURS',
    'QA_GLOBAL_CALLER_COUNTRY',
    'QA_IDLE_TIMEOUT_MINUTES'
  ]) {
    assert.equal(isSecretName(n), false, n);
  }
  const all = [
    'BASE_URL',
    'QA_ADMIN_SUPER_DISPLAY_NAME_1',
    'QA_COMPANY_MAX_USERS',
    'QA_COMPANY_PRIMARY',
    'QA_SN_INSTANCE',
    'QA_STORAGE_STATE',
    'QA_SWEEP_MIN_AGE_HOURS',
    'QA_WEB_NO_ACCESS_DISPLAY_NAME_1'
  ];
  // Explanations in comments (`#   WEB   = website`, `# NAME = …`) are not variables; `# NAME=…` is.
  assert.deepEqual(envNames(REPO.path, '.env.example'), all);
  // envSkip: exact names and * patterns; bad entries are ignored.
  assert.deepEqual(
    envNames(REPO.path, '.env.example', ['QA_STORAGE_STATE', 'QA_*_DISPLAY_NAME_*', 'bad name', '.*', 42]),
    ['BASE_URL', 'QA_COMPANY_MAX_USERS', 'QA_COMPANY_PRIMARY', 'QA_SN_INSTANCE', 'QA_SWEEP_MIN_AGE_HOURS']
  );
  assert.deepEqual(envNames(REPO.path, '.env.example', 'QA_STORAGE_STATE'), all, 'a string is not a list');
  assert.deepEqual(envNames(REPO.path, '../outside.env'), []);
  assert.deepEqual(envNames(REPO.path, ''), []);
});

test('run options come from the repo config', () => {
  const o = runOptions(REPO, ENV);
  assert.equal(o.error, '');
  assert.deepEqual(o.modes.single.options, ['label', 'grep', 'grepInvert', 'project', 'headed']);
  assert.deepEqual(o.modes.parallel.options, ['label', 'accounts', 'noSweep']);
  assert.deepEqual(
    o.envNames,
    ['BASE_URL', 'QA_COMPANY_MAX_USERS', 'QA_COMPANY_PRIMARY', 'QA_SN_INSTANCE', 'QA_SWEEP_MIN_AGE_HOURS'],
    'less runCommand.envSkip'
  );
  assert.deepEqual(
    o.modules.map((m) => [m.id, m.title]),
    [['alpha', 'Alpha module']]
  );
  assert.deepEqual(
    o.before.map((b) => [b.id, b.on]),
    [
      ['check', true],
      ['broken', false]
    ]
  );
  assert.deepEqual(o.projects, ['web', 'admin']);
  assert.equal(o.allure && o.stop && o.reruns && o.checksHost, true);
  writeConfig({ ...CONFIG, runCommand: undefined });
  assert.match(runOptions(REPO, ENV).error, /no runCommand/);
  writeConfig({ ...CONFIG, runCommand: { single: { cmd: 'npx playwright test' } } });
  assert.match(runOptions(REPO, ENV).error, /must start with: node/);
  writeConfig({ ...CONFIG, runCommand: { single: { cmd: 'node ../elsewhere.mjs' } } });
  assert.match(runOptions(REPO, ENV).error, /not found in the repo/);
  writeConfig(CONFIG);
});

test('a run plan: the commands with each value as one argument, the env for this run, refusals', () => {
  const ok = runModulePlan(
    REPO,
    {
      module: 'alpha',
      mode: 'single',
      label: 'after FE drop 42',
      grep: 'TC-1|TC-2',
      project: 'web',
      headed: true,
      before: ['check'],
      env: { QA_COMPANY_PRIMARY: 'QA Regression Co', BASE_URL: 'https://stage.example.com' },
      reruns: 2,
      allure: true
    },
    ENV,
    'node'
  );
  assert.equal(ok.error, undefined, ok.error);
  assert.deepEqual(
    ok.steps.map((s) => s.kind),
    ['before', 'run']
  );
  assert.deepEqual(ok.steps[0].args.slice(1), ['--module', 'alpha']);
  assert.deepEqual(ok.steps[1].args.slice(1), [
    'tests/alpha',
    '--label',
    'after FE drop 42',
    '--grep',
    'TC-1|TC-2',
    '--project',
    'web',
    '--headed'
  ]);
  assert.equal(
    ok.steps[1].shown,
    'node tools/run-history/record.mjs tests/alpha --label "after FE drop 42" --grep "TC-1|TC-2" --project web --headed'
  );
  // KCT_HISTORY_MODULES: the recorder records the module of this run, whatever its .env lists.
  assert.deepEqual(ok.env, {
    QA_COMPANY_PRIMARY: 'QA Regression Co',
    BASE_URL: 'https://stage.example.com',
    KCT_HISTORY_MODULES: 'alpha',
    KCT_ALLURE: '1'
  });
  assert.equal(ok.filtered, true);
  assert.equal(ok.reruns, 2);

  const par = runModulePlan(REPO, { module: 'alpha', mode: 'parallel', accounts: 3, sweep: false }, ENV, 'node');
  assert.deepEqual(
    par.steps.map((s) => s.kind),
    ['run']
  );
  assert.deepEqual(par.steps[0].args.slice(1), ['--parallel', '--modules', 'alpha', '--accounts', '3', '--no-sweep']);
  assert.equal(
    runModulePlan(REPO, { module: 'alpha', mode: 'parallel', accounts: 0 }, ENV).steps[0].args.includes('--accounts'),
    false,
    'auto = no option'
  );

  const refused = (o) => runModulePlan(REPO, { module: 'alpha', mode: 'single', ...o }, ENV).error;
  assert.match(refused({ module: 'nope' }), /listed modules/);
  assert.match(refused({ mode: 'parallel', headed: true }), /headed is not an option of a parallel run/);
  assert.match(refused({ grep: '(' }), /not a valid regular expression/);
  assert.match(refused({ label: 'a\nb' }), /one line/);
  assert.match(refused({ project: 'other' }), /listed projects/);
  assert.match(refused({ env: { QA_ADMIN_SUPER_PASSWORD_1: 'x' } }), /cannot be set from here/);
  assert.match(refused({ env: { QA_JIRA_TOKEN: 'x' } }), /cannot be set from here/);
  assert.match(
    refused({ env: { PATH: 'x' } }),
    /not one of the names a run may set here \(\.env\.example, less runCommand\.envSkip\)/
  );
  assert.match(
    refused({ env: { QA_STORAGE_STATE: 'auth/x.json' } }),
    /QA_STORAGE_STATE is not one of the names/,
    'a skipped name is refused too'
  );
  assert.match(refused({ env: { BASE_URL: 'https://app.example.com' } }), /does not look like a test environment/);
  assert.match(refused({ env: { QA_COMPANY_PRIMARY: 'a\nb' } }), /one line/);
  assert.match(refused({ reruns: 4 }), /0 to 3/);
  assert.match(refused({ before: ['nope'] }), /unknown step/);
  assert.match(refused({ mode: 'parallel', accounts: 9 }), /0 \(auto\) to 8/);

  writeConfig({ ...CONFIG, rerunChecksHost: false });
  assert.match(refused({}), /does not check the host/);
  writeConfig(CONFIG);
  assert.deepEqual(stopPlan(REPO, ENV, 'node').args.slice(1), ['--stop']);
});

test('presets are kept per repo in the kit home, without secret names', () => {
  const r = savePreset(
    REPO,
    'Nightly (parallel)',
    { module: 'alpha', mode: 'parallel', env: { QA_COMPANY_PRIMARY: 'Co', QA_JIRA_TOKEN: 'x' }, junk: 1 },
    ENV
  );
  assert.deepEqual(r.presets['Nightly (parallel)'], {
    module: 'alpha',
    mode: 'parallel',
    env: { QA_COMPANY_PRIMARY: 'Co' }
  });
  assert.match(savePreset(REPO, 'bad/name', {}, ENV).error, /name the preset/);
  assert.deepEqual(Object.keys(runOptions(REPO, ENV).presets), ['Nightly (parallel)']);
  assert.deepEqual(deletePreset(REPO, 'Nightly (parallel)', ENV).presets, {});
  assert.match(deletePreset(REPO, 'Nightly (parallel)', ENV).error, /not found/);
});

test('checkboxes (runCommand.switches) set one name each, ticked or not, and that name is no longer a variable', () => {
  const switches = [
    {
      id: 'post-modernization',
      label: 'Post-modernisation locators',
      help: 'FE ids',
      env: 'QA_POST_MODERNIZATION',
      onValue: 'true',
      offValue: 'false'
    },
    { id: 'sn', label: 'Other SN instance', env: 'QA_SN_INSTANCE', onValue: 'dev2', on: true },
    { id: 'secret', label: 'Bad', env: 'QA_ADMIN_PASSWORD', onValue: 'x' },
    { id: 'post-modernization', label: 'Same id again', env: 'QA_OTHER', onValue: '1' },
    { id: 'no-value', env: 'QA_OTHER', onValue: 1 }
  ];
  writeConfig({ ...CONFIG, runCommand: { ...CONFIG.runCommand, switches } });
  try {
    const o = runOptions(REPO, ENV);
    assert.deepEqual(
      o.switches.map((s) => [s.id, s.env, s.onValue, s.offValue, s.on]),
      [
        ['post-modernization', 'QA_POST_MODERNIZATION', 'true', 'false', false],
        ['sn', 'QA_SN_INSTANCE', 'dev2', null, true]
      ],
      'a secret name, a repeated id and a value that is not text are left out'
    );
    assert.equal(o.envNames.includes('QA_SN_INSTANCE'), false, 'a name a checkbox sets is not a variable');
    assert.equal(o.envNames.includes('QA_COMPANY_PRIMARY'), true);

    const plan = (sw, extra = {}) =>
      runModulePlan(REPO, { module: 'alpha', mode: 'single', switches: sw, ...extra }, ENV, 'node');
    assert.deepEqual(plan(['post-modernization', 'sn']).env, {
      QA_POST_MODERNIZATION: 'true',
      QA_SN_INSTANCE: 'dev2',
      KCT_HISTORY_MODULES: 'alpha'
    });
    assert.deepEqual(plan(['post-modernization']).switches, ['post-modernization']);
    // Unticked: the off value when there is one (so .env cannot turn it on unseen), otherwise not set.
    assert.deepEqual(plan([]).env, { QA_POST_MODERNIZATION: 'false', KCT_HISTORY_MODULES: 'alpha' });
    assert.match(plan([]).shownEnv, /QA_POST_MODERNIZATION=false/);
    // A call without the list (from before checkboxes) sets none of them, as before.
    assert.deepEqual(plan(undefined).env, { KCT_HISTORY_MODULES: 'alpha' });
    assert.match(plan(['nope']).error, /unknown checkbox: nope/);
    assert.match(plan('post-modernization').error, /list of ids/);
    assert.match(
      plan(undefined, { env: { QA_POST_MODERNIZATION: 'true' } }).error,
      /set by the "Post-modernisation locators" checkbox/
    );

    const saved = savePreset(REPO, 'Post', { module: 'alpha', switches: ['post-modernization', 7, '../x'] }, ENV);
    assert.deepEqual(saved.presets.Post, { module: 'alpha', switches: ['post-modernization', '7'] });
    deletePreset(REPO, 'Post', ENV);
  } finally {
    writeConfig(CONFIG);
  }
});

test('retries: a run sets them for itself (0 to 3) through KCT_HISTORY_RETRIES; none given leaves the recorder setting', () => {
  const ownEnv = path.join(FOLDER, '.env');
  const plan = (extra = {}) => runModulePlan(REPO, { module: 'alpha', mode: 'single', ...extra }, ENV, 'node');
  assert.deepEqual(
    runOptions(REPO, ENV).retries,
    { default: 1, max: 3 },
    'no run-history .env: the recorder default, 1'
  );
  fs.writeFileSync(ownEnv, 'KCT_HISTORY_TEAM=GL\nKCT_HISTORY_RETRIES=2\n');
  try {
    assert.equal(runOptions(REPO, ENV).retries.default, 2, 'the setting in the run-history folder .env');
    assert.deepEqual(plan({ retries: 0 }).env, { KCT_HISTORY_MODULES: 'alpha', KCT_HISTORY_RETRIES: '0' });
    assert.equal(plan({ retries: 0 }).retries, 0);
    assert.match(plan({ retries: 3 }).shownEnv, /KCT_HISTORY_RETRIES=3/);
    for (const none of [undefined, null, '']) {
      assert.deepEqual(plan({ retries: none }).env, { KCT_HISTORY_MODULES: 'alpha' }, 'nothing given: not set');
      assert.equal(plan({ retries: none }).retries, null);
    }
    for (const bad of [4, -1, 1.5, 'x']) assert.match(plan({ retries: bad }).error, /retries: 0 to 3/);
    const saved = savePreset(REPO, 'No retries', { module: 'alpha', retries: 0 }, ENV);
    assert.deepEqual(saved.presets['No retries'], { module: 'alpha', retries: 0 });
    deletePreset(REPO, 'No retries', ENV);
  } finally {
    fs.rmSync(ownEnv, { force: true });
  }
});

test('steps before the run go in the config order, whatever order they were ticked in', () => {
  const plan = runModulePlan(REPO, { module: 'alpha', mode: 'single', before: ['broken', 'check'] }, ENV, 'node');
  assert.deepEqual(
    plan.steps.map((s) => s.id || s.kind),
    ['check', 'broken', 'run']
  );
  assert.match(
    runModulePlan(REPO, { module: 'alpha', mode: 'single', before: ['check', 'gone'] }, ENV, 'node').error,
    /unknown step before the run: gone/
  );
});

function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: p, headers: { Host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

test('live counts: only files of this run, only the known fields, as numbers or short text', () => {
  const dir = path.join(tmp, 'progress-unit');
  fs.mkdirSync(dir, { recursive: true });
  const w = (n, d) => fs.writeFileSync(path.join(dir, n), typeof d === 'string' ? d : JSON.stringify(d));
  assert.equal(readProgress(path.join(tmp, 'missing'), 0), null);
  assert.equal(readProgress(dir, 0), null, 'nothing yet');
  w('single.json', {
    total: 4,
    done: 3,
    passed: 2,
    failed: 1,
    flaky: '9',
    skipped: -1,
    interrupted: 2.5,
    running: ['x'.repeat(500), { a: 1 }],
    ended: 'yes',
    status: 'running'.repeat(10),
    secret: 'never',
    stack: 'at …'
  });
  w('bad name.json', { total: 9 });
  w('notes.txt', 'x');
  w('broken.json', '{');
  w('old.json', { total: 7 });
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(dir, 'old.json'), old, old);
  // From a snapshot at the step's start: the step before's files are left out exactly as they were, and a file of this
  // step counts even when its time reads earlier than the step's start (a file system that rounds times, a clock behind).
  const snapDir = path.join(tmp, 'progress-snap');
  fs.mkdirSync(snapDir, { recursive: true });
  const sw = (n, d, at) => {
    fs.writeFileSync(path.join(snapDir, n), JSON.stringify(d));
    if (at) fs.utimesSync(path.join(snapDir, n), at, at);
  };
  sw('prev.json', { total: 5 }, new Date(Date.now() - 1000));
  const before = progressSnapshot(snapDir);
  const names = () => (readProgress(snapDir, Date.now(), before)?.procs || []).map((x) => x.name);
  assert.deepEqual(names(), [], 'the step before');
  sw('now.json', { total: 2 }, new Date(Date.now() - 1500));
  assert.deepEqual(names(), ['now'], 'a new file with a time from before the step');
  sw('prev.json', { total: 6, done: 1 });
  assert.deepEqual(names(), ['now', 'prev'], 'a file written again');
  assert.deepEqual(progressSnapshot(path.join(tmp, 'nope')), {});
  const p = readProgress(dir, Date.now() - 10_000);
  assert.equal(p.plan, null);
  assert.deepEqual(
    p.procs.map((x) => x.name),
    ['single'],
    'an older file, a bad name, a broken file and other files are left out'
  );
  const [x] = p.procs;
  assert.deepEqual([x.total, x.done, x.passed, x.failed, x.flaky, x.skipped, x.interrupted], [4, 3, 2, 1, 0, 0, 0]);
  assert.equal(x.ended, false);
  assert.equal(x.status.length, 20);
  assert.deepEqual(
    x.running.map((t) => t.length),
    [160, 15]
  );
  assert.equal('secret' in x || 'stack' in x, false);
  w('plan.json', {
    total: 3,
    sweep: 1,
    shards: [
      {
        idx: 1,
        account: 'a',
        phases: [
          { name: '../x', phase: 'admin', tests: 3 },
          { name: 'shard1-web', phase: 'web', tests: 'many' }
        ]
      }
    ],
    mixed: { idx: 2, name: 'shard2-mixed', tests: 1, cannotRun: 1, extra: 'no' }
  });
  const q = readProgress(dir, Date.now() - 10_000);
  assert.deepEqual(q.plan, {
    total: 3,
    sweep: false,
    shards: [
      {
        idx: 1,
        account: null,
        phases: [
          { name: '', phase: 'admin', tests: 3 },
          { name: 'shard1-web', phase: 'web', tests: 0 }
        ]
      }
    ],
    mixed: { idx: 2, name: 'shard2-mixed', phase: 'mixed', tests: 1, cannotRun: 1 }
  });
});

test('server: preview, confirm, one job that runs the step before, the run, then an automatic rerun', async () => {
  const server = createServer({
    flags: { root: ROOT, reports: path.join(tmp, 'review-reports') },
    env: ENV,
    key: 'run-key'
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const login = await new Promise((resolve) =>
    http.get({ host: '127.0.0.1', port, path: '/?k=run-key', headers: { Host: `127.0.0.1:${port}` } }, resolve)
  );
  const Cookie = String(login.headers['set-cookie']).split(';')[0];
  const get = (p) => request(port, { path: `/api/${p}`, headers: { Cookie } });
  const post = (p, body) =>
    request(port, {
      method: 'POST',
      path: `/api/${p}`,
      headers: { Cookie, 'X-Aikit': '1', 'Content-Type': 'application/json' },
      body
    });
  const view = async () => (await get(`run-history?repo=${REPO.name}&module=alpha`)).body;
  const settle = async () => {
    for (let i = 0; i < 150; i++) {
      const j = (await view()).runJob;
      if (j && j.status !== 'running' && !j.continuing) return j;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('the run job did not end');
  };
  try {
    assert.equal((await get(`run-history/run-options?repo=${REPO.name}`)).body.modules[0].id, 'alpha');
    assert.equal((await view()).commands.run, true, 'the screen shows Run module');
    const ask = {
      repo: REPO.name,
      module: 'alpha',
      mode: 'single',
      label: 'from test',
      before: ['check'],
      env: { QA_COMPANY_PRIMARY: 'Co' },
      reruns: 2
    };
    const pre = await post('run-history/run', { ...ask, preview: true });
    assert.equal(pre.status, 200);
    assert.deepEqual(
      pre.body.steps.map((s) => s.kind),
      ['before', 'run']
    );
    assert.match(pre.body.shownEnv, /QA_COMPANY_PRIMARY=Co/);
    assert.equal((await post('run-history/run', ask)).status, 400, 'asked first');
    assert.equal(
      (await post('run-history/run', { ...ask, env: { QA_ADMIN_SUPER_PASSWORD_1: 'x' }, confirmed: true })).status,
      400
    );

    const started = await post('run-history/run', { ...ask, confirmed: true });
    assert.equal(started.status, 200);
    assert.equal(started.body.module, 'alpha');
    const busy = await post('run-history/run', { ...ask, confirmed: true });
    assert.equal(busy.status, 409, 'one test run at a time');
    const j = await settle();
    assert.equal(j.rerunNo, 1, 'one automatic rerun: after it nothing failed');
    const runs = fs.readdirSync(path.join(RUNS, 'alpha'));
    assert.equal(runs.filter((n) => n.startsWith('P')).length, 1);
    assert.equal(runs.filter((n) => n.startsWith('R')).length, 1);
    assert.match(j.runId, /^P\d+$/);
    const log = (await get(`jobs/${j.id}`)).body;
    const text = JSON.stringify(log);
    assert.match(text, /checked --module alpha/, 'the step before ran');
    assert.match(text, /company=Co/, 'the env for this run reached the run');
    assert.match(text, /Automatic rerun 1 of 2/);
    assert.match(text, /No automatic rerun: nothing failed/);

    // A failing step before the run: the run does not start.
    const before = fs.readdirSync(path.join(RUNS, 'alpha')).length;
    assert.equal(
      (await post('run-history/run', { ...ask, before: ['broken'], reruns: 0, confirmed: true })).status,
      200
    );
    const j2 = await settle();
    assert.equal(fs.readdirSync(path.join(RUNS, 'alpha')).length, before, 'nothing recorded');
    assert.equal(j2.runId, '');
    assert.match(JSON.stringify((await get(`jobs/${j2.id}`)).body), /failed, so the run did not start/);

    // Live counts while the run goes on (the recorder writes them; the screen polls run-history/run/progress).
    assert.equal(
      (
        await post('run-history/run', {
          repo: REPO.name,
          module: 'alpha',
          mode: 'parallel',
          label: 'hold',
          reruns: 0,
          confirmed: true
        })
      ).status,
      200
    );
    let live = null;
    for (let i = 0; i < 100 && !live?.progress; i++) {
      live = (await get(`run-history/run/progress?repo=${REPO.name}`)).body.runJob;
      if (!live?.progress) await new Promise((r) => setTimeout(r, 100));
    }
    assert.equal(live.status, 'running');
    assert.deepEqual(
      live.progress.plan.shards[0].phases.map((ph) => ph.name),
      ['shard1-admin', 'shard1-web']
    );
    assert.deepEqual(
      live.progress.procs.map((x) => [x.name, x.done, x.failed, x.ended]),
      [
        ['shard1-admin', 2, 1, true],
        ['shard1-web', 1, 0, false]
      ]
    );
    assert.deepEqual(live.progress.procs[1].running, ['TC-4 opens the page']);
    assert.equal((await get('run-history/run/progress?repo=nope')).status, 400);
    // Stop after current tests whose stop command fails: the run goes on as it was (later steps not cancelled).
    assert.equal((await post('run-history/run/stop-after', { repo: REPO.name })).status, 409);
    assert.equal((await get(`run-history/run/progress?repo=${REPO.name}`)).body.runJob.stopAsked, false);
    // Stop now: the card says the processes are ending, not that the running tests finish.
    assert.equal((await post(`jobs/${live.id}/stop`, {})).body.stopped, true);
    const stopping = (await get(`run-history/run/progress?repo=${REPO.name}`)).body.runJob;
    assert.deepEqual([stopping.stopNow, stopping.stopAsked], [true, false]);
    await settle();

    // Stop after current tests with no recorded run going on: the recorder says so.
    assert.equal((await post('run-history/run/stop-after', { repo: REPO.name })).status, 409);
  } finally {
    server.close();
  }
});

test('the run a step recorded: one that started after the step, not an earlier run of the module', () => {
  const dir = path.join(RUNS, 'zeta');
  fs.mkdirSync(dir, { recursive: true });
  const file = (id, at) =>
    fs.writeFileSync(
      path.join(dir, id + '.csv'),
      [
        '#kc-run-history,v1',
        HEAD,
        [id, 'automation', '', '', '', at, at, 'complete', 'full', 'stage.example', 'main', 'TC-1', 'Pass'].join(','),
        '#END,1'
      ].join('\n') + '\n'
    );
  file('Z1', '2026-12-12T10:00:00Z');
  const step = '2026-12-12T10:00:40Z';
  assert.equal(runStartedSince(REPO, 'zeta', step, ENV), null, 'a run 40 s before the step is an earlier one');
  file('Z2', '2026-12-12T10:00:39Z');
  assert.equal(
    runStartedSince(REPO, 'zeta', step, ENV)?.id,
    'Z2',
    'a start written in whole seconds, just before the step'
  );
  file('Z3', '2026-12-12T10:01:30Z');
  assert.equal(runStartedSince(REPO, 'zeta', step, ENV)?.id, 'Z3', 'the newest');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('module tiles: the TC IDs in the code, the last full run and the newest run of any scope', () => {
  const dir = path.join(RUNS, 'eta');
  const specs = path.join(REPO.path, 'tests', 'eta');
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(specs, 'deep'), { recursive: true });
  const file = (id, at, scope, n) =>
    fs.writeFileSync(
      path.join(dir, id + '.csv'),
      [
        '#kc-run-history,v1',
        HEAD,
        ...Array.from({ length: n }, (_, i) =>
          [
            id,
            'automation',
            '',
            '',
            '',
            at,
            at,
            'complete',
            scope,
            'stage.example',
            'main',
            `TC-ETA-00${i + 1}`,
            'Pass'
          ].join(',')
        ),
        `#END,${n}`
      ].join('\n') + '\n'
    );
  try {
    fs.writeFileSync(
      path.join(specs, 'a.spec.ts'),
      "test('TC-ETA-001 opens', async () => {});\ntest('TC-ETA-002 saves', async () => {});\ntest('no id here', async () => {});\n"
    );
    fs.writeFileSync(
      path.join(specs, 'deep', 'b.spec.ts'),
      "test.skip('TC-ETA-010 later', async () => {});\ntest('TC-ETA-001 again', async () => {});\n"
    );
    file('E1', '2026-12-12T10:00:00Z', 'full', 3);
    file('E2', '2026-12-12T11:00:00Z', 'partial', 1);
    const eta = runOptions(REPO, ENV, { counts: true }).modules.find((m) => m.id === 'eta');
    assert.equal(eta.tcs, 3, 'distinct TC IDs, at any depth, skipped tests included');
    assert.deepEqual(eta.tcSample, {
      prefix: 'TC-ETA-',
      width: 3,
      min: 1,
      max: 10,
      some: ['TC-ETA-001', 'TC-ETA-002', 'TC-ETA-010']
    });
    assert.equal(eta.lastFull.total, 3);
    assert.deepEqual(
      [eta.lastRun.scope, eta.lastRun.total, eta.lastRun.at],
      ['partial', 1, '2026-12-12T11:00:00.000Z']
    );
    assert.equal(
      'tcs' in runOptions(REPO, ENV).modules.find((m) => m.id === 'eta'),
      false,
      'counted only when asked (not on every preview)'
    );
    assert.deepEqual(tcInfo([]), { tcs: 0, tcSample: null });
    assert.equal(tcInfo(['A-1', 'B-001', 'B-002', 'B-003']).tcSample.prefix, 'B-', 'the most common prefix');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(specs, { recursive: true, force: true });
  }
});

test("parallel runner hooks: the kit recorder's parallel run says when the branch's run-parallel.mts lacks them", () => {
  const runner = path.join(REPO.path, 'scripts', 'run-parallel.mts');
  const kitParallel = {
    ...CONFIG,
    runCommand: { ...CONFIG.runCommand, parallel: { cmd: 'node {recorder}/record.mjs --parallel --modules {module}' } }
  };
  try {
    assert.equal(runOptions(REPO, ENV).modes.parallel.hooks, null, 'a repo command the kit cannot check');
    assert.equal(runModulePlan(REPO, { module: 'alpha', mode: 'parallel' }, ENV, 'node').hooks, null);
    assert.equal(
      runModulePlan(REPO, { module: 'alpha', mode: 'single' }, ENV, 'node').hooks,
      null,
      'single runs need no hooks'
    );
    writeConfig(kitParallel);
    assert.deepEqual(
      runOptions(REPO, ENV).modes.parallel.hooks,
      { stop: false, progress: false },
      'no run-parallel.mts'
    );
    fs.writeFileSync(runner, '// an older runner\nconst x = process.env.PW_GREP;\n');
    assert.deepEqual(
      runOptions(REPO, ENV).modes.parallel.hooks,
      { stop: false, progress: false },
      'a runner before the hooks'
    );
    assert.equal('hooks' in runOptions(REPO, ENV).modes.single, false);
    fs.writeFileSync(
      runner,
      'const STOP_FILE = process.env.KCT_STOP_FILE;\nconst EXTRA = process.env.KCT_EXTRA_REPORTERS;\n'
    );
    assert.deepEqual(runOptions(REPO, ENV).modes.parallel.hooks, { stop: true, progress: true });
    assert.deepEqual(
      runModulePlan(REPO, { module: 'alpha', mode: 'parallel' }, ENV, 'node').hooks,
      { stop: true, progress: true },
      'the run job carries them'
    );
  } finally {
    fs.rmSync(runner, { force: true });
    writeConfig(CONFIG);
  }
});

test('looksLikeProd: whole host labels only, the path and query do not count', async () => {
  const { looksLikeProd } = await import('../scripts/run-cd-tests.mjs');
  for (const u of [
    'https://stage.example.com',
    'stage.example',
    'https://api.stage.example/v1',
    'stageapi.example.net',
    'https://qa1.example.test',
    'http://localhost:3000',
    '127.0.0.1:8080',
    'http://[::1]:3000',
    'app-uat.example.com',
    'pre-prod.example.com',
    'sandbox',
    'printer.local'
  ]) {
    assert.equal(looksLikeProd(u), false, u);
  }
  for (const u of [
    '',
    'https://app.example.com',
    'devices.example.com',
    'latest.example.com',
    'https://backstage.example.com',
    'aqua.example.com',
    'https://app.example.com/?qa=1',
    'https://app.example.com/test/x',
    'contest.example.com'
  ]) {
    assert.equal(looksLikeProd(u), true, u || '(empty)');
  }
});

test('a new tests/<folder> with TCs is a module without any setting; helpers and tests without TC IDs are not', () => {
  const made = ['beta', 'helpers'].map((n) => path.join(REPO.path, 'tests', n));
  try {
    fs.mkdirSync(path.join(made[0], 'deep'), { recursive: true });
    fs.mkdirSync(made[1], { recursive: true });
    fs.writeFileSync(path.join(made[0], 'deep', 'b.spec.ts'), "test('TC-BET-001 opens', async () => {});\n");
    fs.writeFileSync(path.join(made[1], 'sweep.spec.ts'), "test('clean up leftovers', async () => {});\n");
    const ids = runOptions(REPO, ENV).modules.map((m) => m.id);
    assert.ok(ids.includes('beta'), ids.join(','));
    assert.ok(!ids.includes('helpers'), 'no TC ID in its test titles');
    const plan = runModulePlan(REPO, { module: 'beta', mode: 'single' }, ENV);
    assert.equal(plan.error, undefined, plan.error);
    assert.equal(plan.env.KCT_HISTORY_MODULES, 'beta');
  } finally {
    for (const d of made) fs.rmSync(d, { recursive: true, force: true });
  }
});

test('server: a repo from a loaded folder (Load folder) works in Run history, Run module and Clean up', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-rm-folders-'));
  const emptyRoot = path.join(home, 'main-repos');
  fs.mkdirSync(emptyRoot);
  // The main repos folder has no repos; demo-repo is only in a loaded folder.
  fs.writeFileSync(path.join(home, 'dashboard.json'), JSON.stringify({ root: emptyRoot, folders: [ROOT] }));
  const server = createServer({
    flags: { root: emptyRoot, reports: path.join(home, 'review-reports') },
    env: { ...ENV, AI_KIT_HOME: home },
    key: 'folder-key'
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const login = await new Promise((resolve) =>
      http.get({ host: '127.0.0.1', port, path: '/?k=folder-key', headers: { Host: `127.0.0.1:${port}` } }, resolve)
    );
    const Cookie = String(login.headers['set-cookie']).split(';')[0];
    const get = (p) => request(port, { path: `/api/${p}`, headers: { Cookie } });
    const opts = await get(`run-history/run-options?repo=${REPO.name}`);
    assert.equal(opts.status, 200, JSON.stringify(opts.body));
    assert.equal(opts.body.modules[0].id, 'alpha');
    const reports = await get(`run-history/reports?repo=${REPO.name}`);
    assert.notEqual(reports.status, 400, JSON.stringify(reports.body));
    assert.equal(
      (await get('run-history/run-options?repo=no-such-repo')).status,
      400,
      'an unknown repo is still refused'
    );
  } finally {
    server.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
