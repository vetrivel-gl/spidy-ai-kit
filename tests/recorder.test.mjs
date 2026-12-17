// Checks for the kit's run-history recorder (recorder/). No browser, no stage, nothing written to a test repo:
//   node --test tests/recorder.test.mjs
// The checks that run Playwright need one installed: KCT_REPO_ROOT=<a test repo with node_modules, e.g. kc-app-testing>.
// They run in a stand-in repo (a temp folder with a copy of recorder/selftest and a link to that node_modules);
// without KCT_REPO_ROOT they are skipped.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  TEMP_CONFIG_TEXT,
  authFilesToClear,
  configTemplates,
  templateNote,
  excludeTempConfig,
  looksLikeProd,
  modulesSetting,
  narrowedBy,
  parallelCanStop,
  parseArgs,
  projectLeavesOut,
  rerunArgs,
  rerunGrep,
  requestStop,
  rerunPlan,
  setupFolder,
  takeLock
} from '../recorder/record.mjs';

const require = createRequire(import.meta.url);
const lib = require('../recorder/lib.cjs');
const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'recorder');
const TEMPLATE = path.join(HERE, 'configs', 'kc-app-testing.json');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kc-rh-'));
const REPO_ROOT = process.env.KCT_REPO_ROOT ? path.resolve(process.env.KCT_REPO_ROOT) : '';
const PW_MODULES =
  REPO_ROOT && fs.existsSync(path.join(REPO_ROOT, 'node_modules', '@playwright', 'test', 'cli.js'))
    ? path.join(REPO_ROOT, 'node_modules')
    : '';
const NO_PW = PW_MODULES ? false : 'needs Playwright: set KCT_REPO_ROOT to a test repo with node_modules';
// Only its node_modules is used: the recorder's processes run in the stand-in repo (their cwd), never in that repo.
delete process.env.KCT_REPO_ROOT;
delete process.env.KCT_HISTORY_HOME;
// The stand-in repo the Playwright checks run in.
const ROOT = tmp();
const SELF = path.join(ROOT, 'selftest');
// A repo root has a package.json: the recorder looks for the nearest one from where it runs.
fs.writeFileSync(path.join(ROOT, 'package.json'), '{"name":"stand-in"}');
if (PW_MODULES) {
  fs.cpSync(path.join(HERE, 'selftest'), SELF, { recursive: true });
  fs.symlinkSync(PW_MODULES, path.join(ROOT, 'node_modules'), 'junction');
}
// The selftest configs attach the kit's reporters from here (they run from the copy).
process.env.SELFTEST_RECORDER = HERE;
// The recorder's folder rule must not reach the real kit home while these run.
process.env.AI_KIT_HOME = path.join(ROOT, 'kit-home');
test.after(() => {
  // The link only, never what it points to.
  if (PW_MODULES) fs.rmSync(path.join(ROOT, 'node_modules'), { force: true });
});

test('TC ID comes from the start of the title, upper case only (the rerun filter is case-sensitive too)', () => {
  assert.equal(lib.tcIdOf('TC-CMP-002 Verify sorting'), 'TC-CMP-002');
  assert.equal(lib.tcIdOf('TC-CO-J02 journey'), 'TC-CO-J02');
  assert.equal(lib.tcIdOf('tc-co-j02 journey'), '', 'lower case is not a TC ID');
  assert.equal(lib.tcIdOf('iso-8859 export'), '');
  assert.equal(lib.tcIdOf('no id here'), '');
  assert.equal(lib.tcPattern(path.join(HERE, 'no-such-config.json')), lib.DEFAULT_TC_PATTERN);
});

test('run-history.config.json is valid JSON and its pattern finds TC IDs', () => {
  const file = TEMPLATE;
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(lib.tcPattern(file), cfg.tcIdPattern, 'the config pattern is used, not the fallback');
  assert.equal(lib.tcIdOf('TC-CMP-112 Verify Zoho', cfg.tcIdPattern), 'TC-CMP-112');
  // ID formats of the recorded modules
  for (const [title, id] of [
    ['FTS-001 Single number create', 'FTS-001'],
    ['LOC-J012 journey', 'LOC-J012'],
    ['TC-NUM-045 Edit a number', 'TC-NUM-045'],
    ['TC-US-192A changed MFA answer', 'TC-US-192A'],
    ['TC-SET-007: colon after the ID', 'TC-SET-007']
  ]) {
    assert.equal(lib.tcIdOf(title, cfg.tcIdPattern), id, title);
  }
  // Only at the start: helpers that name TCs later in the title are not those TCs.
  assert.equal(lib.tcIdOf('SEED admin Users list rows for TC-UAC-040 to 050', cfg.tcIdPattern), '');
  assert.equal(lib.tcIdOf('CLEANUP timestamped users left by TC-UAC-047/048/050', cfg.tcIdPattern), '');
  assert.equal(lib.tcIdOf('Sweep leftover runtime records: user-access', cfg.tcIdPattern), '');
  assert.equal(lib.tcIdOf('TC-CMP-112 Verify Zoho'), 'TC-CMP-112', 'the fallback pattern works too');
  assert.equal(lib.tcIdOf('SEED rows for TC-UAC-040'), '', 'the fallback pattern is anchored too');
  assert.ok(cfg.sheet.columns.id, 'one default sheet layout for every module');
  for (const m of [
    'fax-tone-send',
    'location-localisation',
    'number-inventory',
    'providers-telecom',
    'settings',
    'user-access'
  ]) {
    assert.ok(cfg.modules[m]?.title, `${m} has a title`);
  }
  assert.ok(Array.isArray(cfg.match) && cfg.match.length);
});

test('status is the real result across attempts', () => {
  assert.equal(lib.statusOf([]), null);
  assert.equal(lib.statusOf([{ status: 'passed' }]), 'Pass');
  assert.equal(lib.statusOf([{ status: 'failed' }, { status: 'passed' }]), 'Flaky');
  assert.equal(lib.statusOf([{ status: 'timedOut' }, { status: 'passed' }]), 'Flaky');
  assert.equal(lib.statusOf([{ status: 'failed' }, { status: 'failed' }]), 'Fail');
  assert.equal(lib.statusOf([{ status: 'timedOut' }]), 'Fail');
  assert.equal(lib.statusOf([{ status: 'skipped' }]), 'Skipped');
  assert.equal(lib.statusOf([{ status: 'failed' }, { status: 'interrupted' }]), null);
});

test('errors keep the first line only, without colours, emails or tokens', () => {
  const msg =
    '\u001b[31mError:\u001b[39m login failed for qa+a1@x.com key abcdefghijklmnopqrstuvwxyz0123456789\nCall log';
  assert.equal(lib.maskError(msg), 'Error: login failed for [email] key [token]');
  assert.equal(lib.maskError('word '.repeat(100)).length, 300);
});

test('errors keep env names, locators and URL paths, and mask secrets', () => {
  const kept = [
    '[Account gap] web_ctg_user needs QA_WEB_CTG_USER_EMAIL_ADDRESS and QA_WEB_CTG_USER_PASSWORD_VALUE set',
    'Live URL=https://stage.example.com/number-inventory/edit/12345/details-page; heading visible=false',
    "locator('#company-modernisation-allowed-domains-input') not visible",
    'waiting for locator(\'[data-testid="tc-cmp-027-allowed-domains-row-2"]\')',
    'Missing QA_WEB_COMPANY_ADMIN_EXPIRED_PASSWORD2'
  ];
  for (const line of kept) assert.equal(lib.maskError(line), line);
  assert.equal(lib.maskError('h Bearer abc.def-ghi, Basic dXNlcjpwYXNz'), 'h Bearer [token], Basic [token]');
  assert.equal(lib.maskError('jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig found'), 'jwt [token] found');
  assert.equal(
    lib.maskError('GET /api?access_token=s3cr3t&x=1; password: hunter22; apiKey="abc123"'),
    'GET /api?access_token=[token]&x=1; password: [token]; apiKey="[token]"'
  );
  assert.equal(
    lib.maskError('400 body {"email":"a@b.co","password":"Abc123!x"}'),
    '400 body {"email":"[email]","password":"[token]"}',
    'a JSON-quoted secret'
  );
  assert.equal(lib.maskError("{'token': 'abcdef'}"), "{'token': '[token]'}", 'a quoted value, even letters only');
  assert.equal(lib.maskError('password=secret'), 'password=[token]', 'after =, every value');
  for (const line of [
    "name: 'Basic info' not found",
    'Basic details section missing',
    'Bearer of bad news',
    'reset-password: link expired',
    'Expected "password": "" got'
  ]) {
    assert.equal(lib.maskError(line), line, 'ordinary words stay');
  }
  assert.equal(lib.maskError('key sk_live_51HxYzAbCdEf1234567890QwErTy'), 'key [token]');
  assert.equal(lib.maskError('id 123e4567-e89b-12d3-a456-426614174000'), 'id [token]');
});

test('CSV round trip with quotes, commas and the end marker', () => {
  const rows = [
    { run_id: 'r1', tc_id: 'TC-1', title: 'a, "quoted" title', status: 'Pass' },
    { run_id: 'r1', tc_id: 'TC-2', title: 'plain', status: 'Fail', error: 'x\ny' }
  ];
  const parsed = lib.parseRunFile(lib.buildCsv(rows));
  assert.equal(parsed.complete, true);
  assert.equal(parsed.rows[0].title, 'a, "quoted" title');
  assert.equal(parsed.rows[1].error, 'x y');
  const bom = String.fromCharCode(0xfeff) + lib.buildCsv(rows);
  assert.equal(lib.parseRunFile(bom).complete, true, 'a BOM (file saved by Excel) is ignored');
  const cut = lib.buildCsv(rows).replace(/#END,2\n$/, '');
  assert.equal(lib.parseRunFile(cut).complete, false);
});

test('run ID and module', () => {
  const id = lib.makeRunId(new Date(2026, 11, 10, 20, 30, 15), 'gl', 'Test User', 'a3f9');
  assert.equal(id, '20261210-203015_GL_test-user_a3f9');
  const testDir = path.join('C:', 'repo', 'tests');
  assert.equal(lib.moduleOf(path.join(testDir, 'company-tenancy', 'a.spec.ts'), testDir), 'company-tenancy');
  assert.equal(lib.moduleOf('/x/tests/user-access/b.spec.ts', ''), 'user-access');
  assert.equal(lib.moduleOf(path.join(testDir, 'top.spec.ts'), testDir), '');
});

test('keep the newest N parent runs with their reruns; move the rest to _older', () => {
  const dir = tmp();
  const write = (id, started, type = 'automation', parent = '') =>
    fs.writeFileSync(
      path.join(dir, `${id}.csv`),
      lib.buildCsv([
        {
          run_id: id,
          run_type: type,
          parent_run_id: parent,
          run_started_at: started,
          tc_id: 'TC-1',
          status: 'Pass'
        }
      ])
    );
  write('p1', '2026-12-01T10:00:00Z');
  write('p1r1', '2026-12-01T11:00:00Z', 'rerun', 'p1');
  write('p2', '2026-12-02T10:00:00Z');
  write('p3', '2026-12-03T10:00:00Z');
  write('p3r1', '2026-12-03T11:00:00Z', 'rerun', 'p3');
  const moved = lib.pruneRuns(dir, 2).sort();
  assert.deepEqual(moved, ['p1.csv', 'p1r1.csv']);
  assert.deepEqual(
    fs
      .readdirSync(dir)
      .filter((n) => n.endsWith('.csv'))
      .sort(),
    ['p2.csv', 'p3.csv', 'p3r1.csv']
  );
  assert.deepEqual(fs.readdirSync(path.join(dir, '_older')).sort(), ['p1.csv', 'p1r1.csv']);
});

test('record.mjs arguments: own flags out, Playwright and run-parallel flags through', () => {
  const a = parseArgs(['tests/company-tenancy', '--label', 'after FE', '--grep', 'TC-CMP-001']);
  assert.equal(a.label, 'after FE');
  assert.deepEqual(a.rest, ['tests/company-tenancy', '--grep', 'TC-CMP-001']);
  const b = parseArgs(['--failed', '--module', 'company-tenancy', '--of', 'r1']);
  assert.equal(b.failed, true);
  assert.equal(b.module, 'company-tenancy');
  assert.equal(b.of, 'r1');
  const c = parseArgs(['--parallel', '--module', 'company-tenancy']);
  assert.equal(c.parallel, true);
  assert.deepEqual(c.rest, ['--module', 'company-tenancy']);
  const d = parseArgs(['--failed', '--module', 'location-localisation', '--parallel', '--accounts', '2']);
  assert.deepEqual(
    [d.failed, d.parallel, d.module, d.rest],
    [true, true, 'location-localisation', ['--accounts', '2']]
  );
});

test('--clear-auth: own flag; the saved logins are the git-ignored files of the patterns, never a tracked one', () => {
  assert.equal(parseArgs(['--clear-auth']).clearAuth, true);
  assert.deepEqual(parseArgs(['--clear-auth']).rest, []);
  const root = tmp();
  fs.mkdirSync(path.join(root, 'auth'), { recursive: true });
  fs.mkdirSync(path.join(root, 'node_modules', 'x'), { recursive: true });
  for (const f of [
    'auth/website.json',
    'auth/admin_shard2.json',
    'auth/readme.md',
    'auth/kept.json',
    'node_modules/x/a.json',
    'package.json'
  ]) {
    fs.writeFileSync(path.join(root, f), '{}');
  }
  fs.mkdirSync(path.join(root, 'auth', 'sub.json'));
  // Stand-in for git: kept.json is tracked (never ignored).
  const ignoredSeen = [];
  const ignored = (r, files) => (ignoredSeen.push(...files), files.filter((f) => f !== 'auth/kept.json'));
  const r = authFilesToClear(
    root,
    [
      'auth/*.json',
      '*.json',
      '../auth/*.json',
      'node_modules/x/*.json',
      'auth/../package.json',
      '/abs/*.json',
      'auth\\*.json'
    ],
    ignored
  );
  assert.deepEqual(r.files, ['auth/admin_shard2.json', 'auth/website.json'], 'files only, matching, ignored by git');
  assert.deepEqual(r.skipped, [
    '*.json',
    '../auth/*.json',
    'node_modules/x/*.json',
    'auth/../package.json',
    '/abs/*.json',
    'auth\\*.json'
  ]);
  assert.ok(!ignoredSeen.includes('package.json'));
  assert.deepEqual(authFilesToClear(root, undefined, ignored), { files: [], skipped: [] });
  assert.deepEqual(authFilesToClear(path.join(root, 'none'), ['auth/*.json'], ignored).files, [], 'no folder: nothing');

  // With real git: a tracked file that matches .gitignore is still never listed.
  const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' });
  if (git('init', '-q').status !== 0) return;
  fs.writeFileSync(path.join(root, '.gitignore'), 'auth/*.json\n');
  git('add', '-f', 'auth/kept.json');
  assert.deepEqual(authFilesToClear(root, ['auth/*.json']).files, ['auth/admin_shard2.json', 'auth/website.json']);
});

test('the kc-app-testing template removes the saved logins only when asked, before the env check', () => {
  const rc = JSON.parse(fs.readFileSync(TEMPLATE, 'utf8')).runCommand;
  assert.deepEqual(rc.authFiles, ['auth/*.json']);
  const fresh = rc.before.find((b) => b.id === 'fresh-login');
  assert.equal(fresh.cmd, 'node {recorder}/record.mjs --clear-auth');
  assert.equal(fresh.on, false);
  assert.ok(rc.before.indexOf(fresh) < rc.before.findIndex((b) => b.id === 'env-check'));
});

test('rerun arguments: one process on the module folder, or run-parallel on the module with the same filter', () => {
  const plan = { mod: 'location-localisation', failed: ['LOC-001', 'TC-US-192A'] };
  const grep = rerunGrep(plan.failed);
  assert.equal(grep, '\\b(LOC-001|TC-US-192A)\\b');
  assert.ok(new RegExp(grep).test('TC-US-192A Verify the thing') && !new RegExp(grep).test('TC-US-192 other'));
  assert.deepEqual(rerunArgs(plan, ['--headed'], false), ['tests/location-localisation', '--headed']);
  assert.deepEqual(rerunArgs(plan, ['--accounts', '2'], true), [
    '--modules',
    'location-localisation',
    '--grep',
    grep,
    '--accounts',
    '2'
  ]);
  assert.equal(rerunGrep(['A.B-1']), '\\b(A\\.B-1)\\b', 'regex characters escaped');
});

test('KCT_HISTORY_MODULES: a list, `all` from the config and the tests/ folders with TCs, unset = company-tenancy', () => {
  assert.deepEqual(modulesSetting(' user-access , settings '), ['user-access', 'settings']);
  assert.deepEqual(modulesSetting(''), ['company-tenancy']);
  const cfg = JSON.parse(fs.readFileSync(TEMPLATE, 'utf8'));
  const empty = tmp();
  assert.deepEqual(modulesSetting('all', TEMPLATE, empty), Object.keys(cfg.modules).sort());
  assert.deepEqual(modulesSetting('ALL', TEMPLATE, empty), Object.keys(cfg.modules).sort());
  assert.deepEqual(
    modulesSetting('all', path.join(tmp(), 'missing.json'), empty),
    [],
    'no config and no tests/ folder: nothing to record'
  );
  // A new tests/<folder> whose tests start with a TC ID is a module at once; helpers and tests without TC IDs are not.
  const repo = tmp();
  for (const [dir, file, text] of [
    ['new-module/deep', 'a.spec.ts', "test.describe('x', () => {\n  test('NEW-001 opens', async () => {});\n});\n"],
    ['maintenance', 'sweep.spec.ts', "test('sweep leftovers', async () => {});\n"],
    ['support', 'helpers.ts', "export const x = 'TC-HLP-001';\n"]
  ]) {
    fs.mkdirSync(path.join(repo, 'tests', dir), { recursive: true });
    fs.writeFileSync(path.join(repo, 'tests', dir, file), text);
  }
  assert.deepEqual(lib.testModules(repo), ['new-module']);
  assert.deepEqual(modulesSetting('all', TEMPLATE, repo), [...Object.keys(cfg.modules), 'new-module'].sort());
  assert.deepEqual(lib.testModules(repo, '^\\s*(TC-\\d+)'), [], "the repo's own TC ID pattern");
});

test('a TC that did not run (its setup project failed) is Skipped with the reason', { skip: NO_PW }, () => {
  assert.equal(lib.didNotRunReason(['setup-admin', 'setup-admin']), 'did not run: setup-admin failed');
  assert.equal(lib.didNotRunReason([]), 'did not run');
  const run = (fail, id) => {
    const out = tmp();
    const result = path.join(out, 'result.json');
    spawnSync(
      process.execPath,
      [
        path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'),
        'test',
        '--config',
        path.join(SELF, 'playwright.selftest-deps.config.mjs')
      ],
      {
        cwd: ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          KCT_PUBLISH: '1',
          KCT_HISTORY_MODULES: 'selftest-module',
          KCT_HISTORY_OUT: out,
          KCT_HISTORY_RESULT: result,
          KCT_HISTORY_RUN_ID: id,
          KCT_RUNNER_NAME: 'tester',
          SELFTEST_SETUP_FAIL: fail ? '1' : ''
        }
      }
    );
    const summary = JSON.parse(fs.readFileSync(result, 'utf8'));
    const m = summary.modules['selftest-module'];
    return {
      m,
      rows: lib.parseRunFile(fs.readFileSync(m.file, 'utf8')).rows,
      scope: summary.runScope
    };
  };
  const { m, rows, scope } = run(true, 'selftest_GL_tester_0003');
  assert.equal(rows.length, 5, 'every planned TC is in the file');
  assert.ok(rows.every((r) => r.status === 'Skipped' && r.error === 'did not run: selftest-setup failed'));
  assert.ok(rows.every((r) => r.attempts === '0'));
  assert.equal(scope, 'full', 'the run covered the module; its TCs did not run');
  assert.deepEqual([m.failed, m.ran], [[], []], 'not a failure, and does not close one');
  // With the setup passing, nothing is marked as did not run.
  const ok = run(false, 'selftest_GL_tester_0004').rows;
  assert.ok(!ok.some((r) => r.error.startsWith('did not run')));
});

test('real Playwright run: every outcome lands in one complete file', { skip: NO_PW }, () => {
  const out = tmp();
  const result = path.join(out, 'result.json');
  const r = spawnSync(
    process.execPath,
    [
      path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'),
      'test',
      '--config',
      path.join(SELF, 'playwright.selftest.config.mjs')
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        KCT_PUBLISH: '1',
        KCT_HISTORY_MODULES: 'selftest-module',
        KCT_HISTORY_OUT: out,
        KCT_HISTORY_RESULT: result,
        KCT_HISTORY_RUN_ID: 'selftest_GL_tester_0000',
        KCT_RUNNER_NAME: 'tester',
        KCT_HISTORY_LABEL: 'self, test'
      }
    }
  );
  assert.equal(r.status, 1, 'the run has a real failure, so Playwright exits 1');
  const summary = JSON.parse(fs.readFileSync(result, 'utf8'));
  const { file } = summary.modules['selftest-module'];
  const { rows, complete } = lib.parseRunFile(fs.readFileSync(file, 'utf8'));
  assert.equal(complete, true);
  const by = Object.fromEntries(rows.map((x) => [x.tc_id, x]));
  assert.deepEqual(Object.keys(by).sort(), ['TC-SELF-001', 'TC-SELF-002', 'TC-SELF-003', 'TC-SELF-004', 'TC-SELF-005']);
  assert.equal(by['TC-SELF-001'].status, 'Pass');
  assert.equal(by['TC-SELF-002'].status, 'Fail');
  assert.equal(by['TC-SELF-002'].attempts, '2');
  assert.equal(by['TC-SELF-002'].error, 'Error: login failed for [email] with key [token]');
  assert.equal(by['TC-SELF-003'].status, 'Flaky');
  assert.equal(by['TC-SELF-004'].status, 'Skipped');
  assert.equal(by['TC-SELF-005'].status, 'Fail', 'test.fail() is still a failure in the history');
  assert.equal(by['TC-SELF-001'].label, 'self, test');
  assert.equal(by['TC-SELF-001'].run_id, 'selftest_GL_tester_0000');
  assert.equal(by['TC-SELF-001'].run_scope, 'full', 'the whole module ran');
  assert.equal(summary.runScope, 'full');
  assert.ok(!summary.modules['selftest-module'].ran.includes('TC-SELF-004'), 'a skipped TC did not run to a result');
  // The same run narrowed by the config's own filter (how STLC_ONE_CASE and PW_GREP work) is partial. A CLI --grep is
  // not in the config the reporter sees; record.mjs passes that one (narrowedBy, tested above).
  const out2 = tmp();
  spawnSync(
    process.execPath,
    [
      path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'),
      'test',
      '--config',
      path.join(SELF, 'playwright.selftest.config.mjs')
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      env: {
        ...process.env,
        SELFTEST_GREP: 'TC-SELF-001',
        KCT_PUBLISH: '1',
        KCT_HISTORY_MODULES: 'selftest-module',
        KCT_HISTORY_OUT: out2,
        KCT_HISTORY_RESULT: path.join(out2, 'result.json'),
        KCT_HISTORY_RUN_ID: 'selftest_GL_tester_0001'
      }
    }
  );
  assert.equal(JSON.parse(fs.readFileSync(path.join(out2, 'result.json'), 'utf8')).runScope, 'partial');
  assert.deepEqual(summary.modules['selftest-module'].failed.sort(), ['TC-SELF-002', 'TC-SELF-005']);
});

test('without KCT_PUBLISH=1 the reporter writes nothing', { skip: NO_PW }, () => {
  const out = tmp();
  const env = { ...process.env, KCT_HISTORY_MODULES: 'selftest-module', KCT_HISTORY_OUT: out };
  delete env.KCT_PUBLISH;
  spawnSync(
    process.execPath,
    [
      path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'),
      'test',
      '--config',
      path.join(SELF, 'playwright.selftest.config.mjs')
    ],
    { cwd: ROOT, encoding: 'utf8', env }
  );
  assert.deepEqual(fs.readdirSync(out), []);
});

test('a narrowed rerun keeps the failures it did not run', () => {
  const before = ['TC-1', 'TC-2', 'TC-3', 'TC-4'];
  assert.deepEqual(lib.nextFailed(before, ['TC-2', 'TC-3'], ['TC-3']), ['TC-1', 'TC-4', 'TC-3']);
  assert.deepEqual(lib.nextFailed(before, before, []), []);
  assert.deepEqual(lib.nextFailed(undefined, ['TC-9'], ['TC-9']), ['TC-9']);
});

test('--only is read only with --failed', () => {
  assert.equal(parseArgs(['--failed', '--only', 'TC-CMP-07']).only, 'TC-CMP-07');
  assert.deepEqual(parseArgs(['tests/x', '--only', 'y']).rest, ['tests/x', '--only', 'y']);
});

test('--failed --of re-runs what is still open after the earlier reruns', () => {
  const out = tmp();
  const dir = path.join(out, 'mod-a');
  fs.mkdirSync(dir, { recursive: true });
  const write = (id, started, rows, type = 'automation', parent = '') =>
    fs.writeFileSync(
      path.join(dir, `${id}.csv`),
      lib.buildCsv(
        rows.map(([tc, status]) => ({
          run_id: id,
          run_type: type,
          parent_run_id: parent,
          run_started_at: started,
          tc_id: tc,
          status
        }))
      )
    );
  write('p1', '2026-12-01T10:00:00Z', [
    ['TC-1', 'Fail'],
    ['TC-2', 'Fail'],
    ['TC-3', 'Fail'],
    ['TC-4', 'Pass']
  ]);
  write(
    'p1r1',
    '2026-12-01T11:00:00Z',
    [
      ['TC-1', 'Pass'],
      ['TC-2', 'Fail']
    ],
    'rerun',
    'p1'
  );
  const s = { modules: ['mod-a'], outDir: out };
  const plan = rerunPlan({ of: 'p1', only: '', module: '' }, s);
  assert.equal(plan.parent, 'p1');
  assert.equal(plan.rerunNo, 2);
  assert.deepEqual(plan.failed.sort(), ['TC-2', 'TC-3']);
  const viaRerun = rerunPlan({ of: 'p1r1', only: '^TC-3$', module: '' }, s);
  assert.equal(viaRerun.parent, 'p1');
  assert.deepEqual(viaRerun.failed, ['TC-3']);
  assert.deepEqual(viaRerun.open.sort(), ['TC-2', 'TC-3']);
});

test('a run of part of a module is partial: options, file arguments, the config filter, a stop', () => {
  assert.equal(narrowedBy([]), '', 'the whole suite');
  assert.equal(narrowedBy(['tests/company-tenancy']), '');
  assert.equal(narrowedBy(['tests/company-tenancy/', 'tests\\user-access']), '');
  assert.equal(
    narrowedBy(['--workers', '1', 'tests/settings', '--reporter', 'list']),
    '',
    'option values are not files'
  );
  assert.equal(narrowedBy(['--modules', 'all', '--accounts', '4', '--no-sweep']), '', 'run-parallel options');
  assert.equal(narrowedBy(['--update-snapshots', 'all', 'tests/settings']), '');
  assert.equal(
    narrowedBy(['tests/company-tenancy/01-list-view.spec.ts']),
    'tests/company-tenancy/01-list-view.spec.ts'
  );
  assert.equal(narrowedBy(['tests/settings/a.spec.ts:12']), 'tests/settings/a.spec.ts:12');
  assert.equal(narrowedBy(['company']), 'company', 'a name filter');
  for (const flag of [
    '--grep',
    '-g',
    '--grep-invert',
    '--project=chromium-admin',
    '--last-failed',
    '--only-changed',
    '-x',
    '--shard=1/2'
  ]) {
    assert.notEqual(narrowedBy(['tests/settings', flag, 'v']), '', flag);
  }
  assert.equal(lib.runScope({}), 'full');
  assert.equal(lib.runScope({ grep: /.*/ }), 'full', "Playwright's default grep");
  assert.equal(lib.runScope({ grep: [/.*/], grepInvert: [] }), 'full');
  assert.equal(lib.runScope({ grep: /TC-SET-038/ }), 'partial', 'STLC_ONE_CASE / PW_GREP / --grep');
  assert.equal(lib.runScope({ grepInvert: /x/ }), 'partial');
  assert.equal(lib.runScope({ shard: { current: 1, total: 2 } }), 'partial');
  assert.equal(lib.runScope({ runStatus: 'interrupted' }), 'partial');
  assert.equal(lib.runScope({ narrowedBy: '--project' }), 'partial');
});

test('--project narrows only a module that also has tests in another project', () => {
  const no = () => false;
  assert.equal(narrowedBy(['tests/settings', '--project=chromium-admin'], no), '');
  assert.equal(narrowedBy(['--project', 'chromium-admin', 'tests/settings'], no), '', 'its value is not a file');
  assert.equal(narrowedBy(['tests/settings', '--project=chromium-admin']), '--project');
  const asked = [];
  const ask = () => asked.push(1) && true;
  assert.equal(narrowedBy(['--project=x', '--grep', 'y'], ask), '--grep');
  assert.equal(asked.length, 0, 'the tests are listed only when nothing else narrows the run');

  // Listed tests: company-tenancy in chromium-admin only, fax-tone-send in both.
  const listed = [
    { module: 'setup', project: 'setup-admin' },
    { module: 'company-tenancy', project: 'chromium-admin' },
    { module: 'fax-tone-send', project: 'chromium-admin' },
    { module: 'fax-tone-send', project: 'chromium-website' }
  ];
  let folders;
  const list = (f) => ((folders = f), listed);
  const mods = ['company-tenancy', 'fax-tone-send'];
  assert.equal(projectLeavesOut(['tests/company-tenancy', '--project=chromium-admin'], mods, list), false);
  assert.deepEqual(folders, ['tests/company-tenancy'], 'lists only the folders given');
  assert.equal(projectLeavesOut(['./tests/fax-tone-send', '--project', 'chromium-admin'], mods, list), true);
  assert.equal(projectLeavesOut(['--project=chromium-admin'], mods, list), true, 'every recorded module');
  assert.deepEqual(folders, ['tests/company-tenancy', 'tests/fax-tone-send']);
  assert.equal(projectLeavesOut(['--project=Chromium-*'], mods, list), false, 'any case, * wildcard');
  assert.equal(projectLeavesOut(['--project=chromium-admin', '--project=chromium-website'], mods, list), false);
  assert.equal(
    projectLeavesOut(['--project=chromium-admin'], mods, () => null),
    true,
    'not listed: partial'
  );
});

test('a TC skipped in a rerun is not fixed', () => {
  assert.deepEqual(lib.nextFailed(['TC-1', 'TC-2', 'TC-3'], ['TC-1', 'TC-2'], [], ['TC-1']), ['TC-1', 'TC-3']);
});

test('partial runs do not use up the kept runs', () => {
  const dir = path.join(tmp(), 'mod');
  fs.mkdirSync(dir, { recursive: true });
  const write = (id, started, scope) =>
    fs.writeFileSync(
      path.join(dir, `${id}.csv`),
      lib.buildCsv([{ run_id: id, run_started_at: started, run_scope: scope, tc_id: 'TC-1', status: 'Pass' }])
    );
  write('f1', '2026-12-01T10:00:00Z', 'full');
  write('q1', '2026-12-01T11:00:00Z', 'partial');
  write('f2', '2026-12-02T10:00:00Z', 'full');
  write('q2', '2026-12-02T11:00:00Z', 'partial');
  write('q3', '2026-12-02T12:00:00Z', 'partial');
  write('f3', '2026-12-03T10:00:00Z', 'full');
  assert.deepEqual(
    lib.pruneRuns(dir, 2).sort(),
    ['f1.csv', 'q1.csv'],
    'two full runs kept, with the partial runs since'
  );
  assert.deepEqual(
    fs
      .readdirSync(dir)
      .filter((n) => n.endsWith('.csv'))
      .sort(),
    ['f2.csv', 'f3.csv', 'q2.csv', 'q3.csv']
  );
});

test('--exact re-runs the TCs the dashboard names, even when a rerun it left out fixed them', () => {
  const out = tmp();
  const dir = path.join(out, 'mod');
  fs.mkdirSync(dir, { recursive: true });
  const write = (id, started, rows, type = 'automation', parent = '') =>
    fs.writeFileSync(
      path.join(dir, `${id}.csv`),
      lib.buildCsv(
        rows.map(([tc, status]) => ({
          run_id: id,
          run_type: type,
          parent_run_id: parent,
          run_started_at: started,
          tc_id: tc,
          status
        }))
      )
    );
  write('p1', '2026-12-01T10:00:00Z', [
    ['TC-1', 'Fail'],
    ['TC-2', 'Fail'],
    ['TC-3', 'Fail']
  ]);
  write(
    'p1r1',
    '2026-12-01T11:00:00Z',
    [
      ['TC-1', 'Skipped'],
      ['TC-2', 'Pass']
    ],
    'rerun',
    'p1'
  );
  const s = { modules: ['mod'], outDir: out };
  const open = rerunPlan({ of: 'p1', only: '', module: '' }, s);
  assert.deepEqual(open.failed.sort(), ['TC-1', 'TC-3'], 'the skipped TC-1 is still open');
  assert.deepEqual(
    rerunPlan({ of: 'p1', only: '^(TC-2)$', module: '' }, s).failed,
    [],
    'without --exact: TC-2 counts as fixed'
  );
  const exact = rerunPlan({ of: 'p1', only: '^(TC-2)$', exact: true, module: '' }, s);
  assert.deepEqual(exact.failed, ['TC-2']);
  assert.deepEqual(exact.open.sort(), ['TC-1', 'TC-3'], 'the saved open list is still the real one');
  assert.match(rerunPlan({ of: 'p1', only: '', exact: true, module: '' }, s).error, /--exact needs --only/);
  assert.match(rerunPlan({ of: '', only: 'x', exact: true, module: 'mod' }, s).error, /--exact needs --of/);
  assert.equal(parseArgs(['--failed', '--exact']).exact, true);
  assert.deepEqual(parseArgs(['tests/x', '--exact']).rest, ['tests/x', '--exact'], 'only with --failed');
});

test('one recorded run at a time: a live lock refuses, a stale one is replaced', () => {
  const file = path.join(tmp(), 'run.lock');
  fs.writeFileSync(file, JSON.stringify({ pid: process.ppid, startedAt: 'x' }));
  assert.equal(takeLock({}, file).busy.pid, process.ppid, 'another live process holds it');
  fs.writeFileSync(file, JSON.stringify({ pid: 2147483646, startedAt: 'x' }));
  const release = takeLock({ args: 'tests/x' }, file);
  assert.equal(typeof release, 'function', 'a lock whose process is gone is stale');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pid, process.pid);
  release();
  assert.equal(fs.existsSync(file), false);
  const again = takeLock({}, file);
  assert.equal(typeof again, 'function', 'taken when there is none');
  fs.writeFileSync(file, '');
  assert.ok(takeLock({}, file).busy, 'a lock being written this moment counts as held');
  fs.utimesSync(file, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  assert.equal(typeof takeLock({}, file), 'function', 'an old unreadable lock is stale');
});

test('a stale lock is replaced only by the start that holds the takeover file', () => {
  const file = path.join(tmp(), 'run.lock');
  const guard = `${file}.takeover`;
  const stale = JSON.stringify({ pid: 2147483646, startedAt: 'x' });
  fs.writeFileSync(file, stale);
  fs.writeFileSync(guard, '1\n');
  assert.deepEqual(takeLock({}, file).busy, { pid: '?', startedAt: 'just now' }, 'another start is replacing it');
  assert.equal(fs.readFileSync(file, 'utf8'), stale, 'the lock is left to that start');
  fs.utimesSync(guard, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  const release = takeLock({}, file);
  assert.equal(typeof release, 'function', 'an old takeover file was left by a start that ended');
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).pid, process.pid);
  assert.equal(fs.existsSync(guard), false, 'the takeover file is removed after use');
  release();
  fs.writeFileSync(file, JSON.stringify({ pid: process.ppid, startedAt: 'x' }));
  assert.equal(takeLock({}, file).busy.pid, process.ppid, 'a live lock is never replaced');
  assert.equal(fs.existsSync(guard), false);
});

test('--stop: asks the running recorded run to stop; nothing to stop without one', () => {
  assert.equal(parseArgs(['--stop']).stop, true);
  assert.deepEqual(parseArgs(['--stop']).rest, [], 'not passed on to Playwright');
  const dir = tmp();
  const lock = path.join(dir, 'run.lock');
  const stop = path.join(dir, 'stop');
  assert.equal(requestStop(lock, stop).running, false, 'no lock');
  assert.equal(fs.existsSync(stop), false);
  fs.writeFileSync(lock, JSON.stringify({ pid: 2147483646, startedAt: 'x' }));
  assert.equal(requestStop(lock, stop).running, false, 'the lock of a process that is gone');
  assert.equal(fs.existsSync(stop), false);
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: 'x', args: 'tests/x' }));
  const r = requestStop(lock, stop);
  assert.equal(r.running, true);
  assert.equal(JSON.parse(fs.readFileSync(stop, 'utf8')).run, 'tests/x');
  // A parallel run stops between phases only when the repo's run-parallel reads the stop file.
  const repo = tmp();
  assert.equal(parallelCanStop(repo), false, 'no run-parallel');
  fs.mkdirSync(path.join(repo, 'scripts'));
  fs.writeFileSync(path.join(repo, 'scripts', 'run-parallel.mts'), 'const x = 1;\n');
  assert.equal(parallelCanStop(repo), false, 'run-parallel without the hook');
  fs.writeFileSync(path.join(repo, 'scripts', 'run-parallel.mts'), 'const STOP_FILE = process.env.KCT_STOP_FILE;\n');
  assert.equal(parallelCanStop(repo), true);
});

test('stop watcher: off without KCT_STOP_FILE; an older stop file never stops a run', () => {
  const watcher = require('../recorder/stop-watcher.cjs');
  const t = { expectedStatus: 'passed', retries: 1 };
  assert.equal(watcher.isFinal(t, { status: 'failed', retry: 0 }), false, 'a retry is coming');
  assert.equal(watcher.isFinal(t, { status: 'failed', retry: 1 }), true, 'no retry left');
  assert.equal(watcher.isFinal(t, { status: 'passed', retry: 0 }), true);
  assert.equal(watcher.isFinal(t, { status: 'skipped', retry: 0 }), true);
  const file = path.join(tmp(), 'stop');
  assert.equal(watcher.stopAsked('', 0), false);
  assert.equal(watcher.stopAsked(file, 0), false, 'no file');
  fs.writeFileSync(file, 'x');
  assert.equal(watcher.stopAsked(file, Date.now() - 5000), true);
  fs.utimesSync(file, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
  assert.equal(watcher.stopAsked(file, Date.now()), false, 'written before this run');
});

test(
  'stop after current tests: the running TC finishes (with its retry), the rest is left out, the run is partial',
  { skip: NO_PW },
  () => {
    const run = (id, { watch, write, stale }) => {
      const out = tmp();
      const result = path.join(out, 'result.json');
      const stop = path.join(out, 'stop');
      if (stale) {
        fs.writeFileSync(stop, 'old');
        fs.utimesSync(stop, new Date(Date.now() - 60_000), new Date(Date.now() - 60_000));
      }
      const r = spawnSync(
        process.execPath,
        [
          path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'),
          'test',
          '--config',
          path.join(SELF, 'playwright.selftest-stop.config.mjs')
        ],
        {
          cwd: ROOT,
          encoding: 'utf8',
          env: {
            ...process.env,
            KCT_PUBLISH: '1',
            KCT_HISTORY_MODULES: 'selftest-module',
            KCT_HISTORY_OUT: out,
            KCT_HISTORY_RESULT: result,
            KCT_HISTORY_RUN_ID: id,
            KCT_RUNNER_NAME: 'tester',
            KCT_STOP_FILE: watch ? stop : '',
            KCT_STOP_SINCE: String(Date.now()),
            KCT_STOP_POLL_MS: '100',
            SELFTEST_STOP_PATH: write ? stop : ''
          }
        }
      );
      const summary = JSON.parse(fs.readFileSync(result, 'utf8'));
      const m = summary.modules['selftest-module'];
      const by = Object.fromEntries(
        lib.parseRunFile(fs.readFileSync(m.file, 'utf8')).rows.map((x) => [x.tc_id, x.status])
      );
      return { by, summary, log: `${r.stdout}${r.stderr}` };
    };

    const stopped = run('selftest_GL_tester_0005', { watch: true, write: true });
    assert.deepEqual(
      stopped.by,
      { 'TC-STOP-001': 'Pass', 'TC-STOP-002': 'Flaky' },
      'TC-STOP-002 asked for the stop and still finished its retry; nothing after it is recorded'
    );
    assert.equal(stopped.summary.runStatus, 'interrupted');
    assert.equal(stopped.summary.runScope, 'partial');
    assert.match(stopped.log, /stop asked: waiting for 1 running TC\(s\) to finish \(TC-STOP-002\)/);

    const all = { 'TC-STOP-001': 'Pass', 'TC-STOP-002': 'Flaky' };
    for (const n of [3, 4, 5]) all[`TC-STOP-00${n}`] = 'Pass';
    // The same file written without KCT_STOP_FILE (plain Playwright, npm scripts, CI): nothing stops.
    const off = run('selftest_GL_tester_0006', { watch: false, write: true });
    assert.deepEqual(off.by, all);
    assert.equal(off.summary.runStatus, 'complete');
    // A stop file left from an earlier run does not stop this one.
    const stale = run('selftest_GL_tester_0007', { watch: true, write: false, stale: true });
    assert.deepEqual(stale.by, all);
    assert.equal(stale.summary.runScope, 'full');
  }
);

test(
  'live progress: one file per Playwright process, final results counted once; off without KCT_PROGRESS_DIR',
  { skip: NO_PW },
  () => {
    const run = (dir, name) =>
      spawnSync(
        process.execPath,
        [
          path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js'),
          'test',
          '--config',
          path.join(SELF, 'playwright.selftest.config.mjs'),
          `--reporter=${path.join(HERE, 'progress.cjs')}`
        ],
        {
          cwd: ROOT,
          encoding: 'utf8',
          env: {
            ...process.env,
            KCT_PROGRESS_DIR: dir,
            KCT_PROGRESS_NAME: name,
            KCT_PROGRESS_WRITE_MS: '100'
          }
        }
      );
    const dir = path.join(tmp(), 'progress');
    run(dir, 'shard2-admin');
    assert.deepEqual(fs.readdirSync(dir), ['shard2-admin.json'], 'no temp file is left');
    const p = JSON.parse(fs.readFileSync(path.join(dir, 'shard2-admin.json'), 'utf8'));
    assert.equal(p.name, 'shard2-admin');
    assert.equal(p.ended, true);
    assert.equal(p.status, 'failed');
    // TC-SELF-003 fails once and passes on its retry: one flaky TC, not a fail and a pass. test.fail() that fails passes.
    assert.deepEqual([p.total, p.done, p.passed, p.failed, p.flaky, p.skipped, p.interrupted], [6, 6, 3, 1, 1, 1, 0]);
    assert.deepEqual(p.running, []);

    const odd = path.join(tmp(), 'progress');
    run(odd, '../outside');
    assert.deepEqual(fs.readdirSync(odd), ['single.json'], 'a name that is not a plain file name is not used');

    // Plain Playwright, npm scripts and CI never set KCT_PROGRESS_DIR: the reporter writes nothing.
    const Progress = require('../recorder/progress.cjs');
    const saved = process.env.KCT_PROGRESS_DIR;
    delete process.env.KCT_PROGRESS_DIR;
    try {
      const quiet = new Progress();
      quiet.onBegin({}, { allTests: () => [] });
      quiet.onEnd({ status: 'passed' });
      assert.equal(quiet.file, '');
    } finally {
      if (saved !== undefined) process.env.KCT_PROGRESS_DIR = saved;
    }
  }
);

test('clean up: options, accounts by slot (names only), the SWEEP lines of a sweeper', async () => {
  const sw = await import('../recorder/sweep.mjs');
  assert.deepEqual(sw.parseArgs(['--modules', 'a, b', '--dry-run', '--min-age', '12', '--account', '2']), {
    modules: ['a', 'b'],
    dryRun: true,
    minAge: 12,
    account: 2,
    list: false,
    help: false,
    error: ''
  });
  assert.match(sw.parseArgs([]).error, /--modules is required/);
  assert.match(sw.parseArgs(['--modules', '../x']).error, /not a folder name/);
  assert.match(sw.parseArgs(['--modules', 'a', '--min-age', '0.5']).error, /1 to 720/);
  // The env file: one matching pair of quotes comes off, so a value that ends in a quote keeps it.
  const envFile = path.join(tmp(), 'vars');
  fs.writeFileSync(envFile, 'A="x"\nB=\'y\'\nC=ends\'\nD=pa"ss"\nE=""two""\n# F=no\n');
  assert.deepEqual(sw.readDotenv(envFile), { A: 'x', B: 'y', C: "ends'", D: 'pa"ss"', E: '"two"' });
  assert.match(sw.parseArgs(['--modules', 'a', '--account', 'x']).error, /slot number/);
  assert.match(sw.parseArgs(['--modules', 'a', '--force']).error, /unknown option/);

  const dotenv = {
    QA_WEB_COMPANY_ADMIN_EMAIL_2: 'w2@example.test',
    QA_WEB_COMPANY_ADMIN_PASSWORD_2: 'p',
    QA_ADMIN_SUPER_EMAIL_2: 'a2@example.test',
    QA_ADMIN_SUPER_PASSWORD_2: 'p',
    QA_WEB_COMPANY_ADMIN_EMAIL_3: 'w3@example.test'
  };
  assert.deepEqual(sw.completeAccounts(dotenv, {}), [2], 'slot 3 has only one of the four names');
  assert.deepEqual(sw.accountEnv(1, dotenv, {}), { env: {} }, 'slot 1: the run as configured');
  assert.match(sw.accountEnv(3, dotenv, {}).error, /account 3 is not complete/);
  const two = sw.accountEnv(2, dotenv, {}).env;
  assert.equal(two.QA_ADMIN_SUPER_EMAIL_1, 'a2@example.test');
  assert.equal(two.QA_WEB_COMPANY_ADMIN_USER_ID_1, '', 'the slot 1 ids are looked up again');
  assert.match(two.QA_STORAGE_STATE, /website_sweep2\.json$/, 'its own saved session');

  const parsed = sw.parseSweepOutput(
    [
      '\u001b[2mSWEEP would delete user 101 "Automation_abc Alice"\u001b[22m',
      'SWEEP failed archive tag 7 "Automation_abe Tag": Error: 500 Internal',
      'SWEEP delete user: 9 listed by keyword, 3 with the pattern, 1 newer than 6 h, 2 to touch, 0 failed',
      'SWEEP deactivate role failed to run: Error: 401',
      'SWEEP user-access summary (dry run): delete user=2',
      '[chromium-website] › sweep-user-access.spec.ts:101:5 › Sweep'
    ].join('\n')
  );
  assert.deepEqual(parsed.rows, [
    { action: 'would', kind: 'delete user', id: 101, name: 'Automation_abc Alice' },
    {
      action: 'failed',
      kind: 'archive tag',
      id: 7,
      name: 'Automation_abe Tag',
      error: 'Error: 500 Internal'
    }
  ]);
  assert.deepEqual(parsed.kinds, [{ kind: 'delete user', listed: 9, matched: 3, tooNew: 1, touched: 2, failed: 0 }]);
  assert.deepEqual(parsed.notRun, [{ kind: 'deactivate role', error: 'Error: 401' }]);
  // The real repo's sweepers, when one is given (read only).
  const specs = REPO_ROOT && path.join(REPO_ROOT, 'tests', 'maintenance');
  if (specs && fs.existsSync(specs)) {
    const found = sw.sweepers(specs);
    assert.ok(found.length > 0, 'the repo has sweepers');
    assert.ok(found.find((s) => s.module === 'user-access')?.kinds.includes('delete user'));
  }
});

test(
  'clean up: a dry run lists, a removal is kept in the history; account 2 signs in under the slot 1 names',
  { skip: NO_PW },
  () => {
    const out = tmp();
    const run = (args, extra = {}) =>
      spawnSync(process.execPath, [path.join(HERE, 'sweep.mjs'), ...args], {
        cwd: ROOT,
        encoding: 'utf8',
        env: {
          ...process.env,
          ...extra,
          KCT_SWEEP_OUT: out,
          KCT_SWEEP_SPEC_DIR: path.join(SELF, 'sweep-tests'),
          KCT_SWEEP_CONFIG: path.join(SELF, 'playwright.selftest-sweep.config.mjs'),
          AI_KIT_DASHBOARD: '',
          QA_WEB_COMPANY_ADMIN_EMAIL_2: 'second-web@example.test',
          QA_WEB_COMPANY_ADMIN_PASSWORD_2: 'x',
          QA_ADMIN_SUPER_EMAIL_2: 'second-admin@example.test',
          QA_ADMIN_SUPER_PASSWORD_2: 'x'
        }
      });
    const dry = run(['--modules', 'selftest-module', '--dry-run', '--min-age', '8']);
    assert.equal(dry.status, 0, dry.stdout + dry.stderr);
    const last = JSON.parse(fs.readFileSync(path.join(out, 'last.json'), 'utf8'));
    assert.equal(last.dryRun, true);
    assert.equal(last.minAgeHours, 8);
    const m = last.modules['selftest-module'];
    assert.equal(m.status, 'ok');
    assert.deepEqual(
      m.rows.map((x) => [x.action, x.id]),
      [
        ['would', 101],
        ['would', 102]
      ]
    );
    assert.deepEqual(
      m.kinds.map((k) => [k.kind, k.touched]),
      [
        ['delete user', 2],
        ['archive tag', 1]
      ]
    );
    assert.equal(fs.existsSync(path.join(out, 'history.json')), false, 'a dry run is not a clean-up');
    assert.match(dry.stdout, /account email slot 1 now: slot 1/);
    assert.match(dry.stdout, /Clean up: 2 record\(s\) would be removed/);
    // A removal after a dashboard preview: refused when the base URL host is no longer the preview's.
    const moved = run(['--modules', 'selftest-module', '--min-age', '8'], {
      KCT_SWEEP_EXPECT_HOST: 'other-host.example'
    });
    assert.equal(moved.status, 1, moved.stdout + moved.stderr);
    assert.match(moved.stdout + moved.stderr, /preview ran on other-host\.example/);
    assert.equal(fs.existsSync(path.join(out, 'history.json')), false, 'nothing was removed');

    const real = run(['--modules', 'selftest-module', '--account', '2']);
    assert.equal(real.status, 1, 'a failed row fails the clean-up');
    assert.match(real.stdout, /account email slot 1 now: slot 2/);
    const after = JSON.parse(fs.readFileSync(path.join(out, 'last.json'), 'utf8'));
    assert.equal(after.dryRun, false);
    assert.equal(after.account, 2);
    assert.equal(after.modules['selftest-module'].status, 'problems');
    const history = JSON.parse(fs.readFileSync(path.join(out, 'history.json'), 'utf8'));
    assert.deepEqual(
      history.map((h) => [h.module, h.removed, h.failed, h.account]),
      [['selftest-module', 2, 1, 2]]
    );
    assert.equal(fs.existsSync(path.join(out, 'run.lock')), false, 'the lock is released');

    assert.match(run(['--modules', 'nope']).stdout, /no sweeper for nope/);
    assert.match(run(['--modules', 'selftest-module', '--account', '9']).stdout, /account 9 is not complete/);
    const list = JSON.parse(run(['--list']).stdout);
    assert.deepEqual(list.sweepers, [{ module: 'selftest-module', kinds: [] }]);
    assert.ok(list.accounts.includes(2));
  }
);

test('config: session-kick errors suggest "Session limit (re-run)"; every category has an RCA sheet type', () => {
  const config = JSON.parse(fs.readFileSync(TEMPLATE, 'utf8'));
  const rule = config.failCategorySuggest.find((s) => s.value === 'Session limit (re-run)');
  assert.ok(config.failCategories.includes('Session limit (re-run)'));
  const re = new RegExp(rule.pattern, 'i'); // the dashboard reads patterns without case
  for (const hit of [
    'Error: Admin session lost on Telecom Providers (https://stage.example/admin/x)',
    'Error: Admin session lost during page load at /admin/fax_reporting',
    'Error: Signed in but bounced to website /login — admin session not established'
  ]) {
    assert.ok(re.test(hit), hit);
  }
  for (const miss of [
    'Error: expect(locator).toBeVisible() failed: Session expired dialog',
    'Error: Session Interrupted: Cross-Company Mismatch',
    'Error: Session Terminated dialog not shown'
  ]) {
    assert.ok(!re.test(miss), miss);
  }
  const typed = config.rcaSheet.types.flatMap((t) => t.categories);
  assert.deepEqual(
    config.failCategories.filter((c) => !typed.includes(c)),
    []
  );
});

test('dashboard reruns: the current host must look like a test environment', () => {
  for (const h of [
    'stage.example.net',
    'stageapi.example.net',
    'qa.example.com',
    'qa1.example.com',
    'localhost',
    '127.0.0.1',
    '::1',
    'app-uat.example.com',
    'pre-prod.example.com',
    'printer.local'
  ]) {
    assert.equal(looksLikeProd(h), false, h);
  }
  // Whole labels only: a test word inside a longer label does not make a host a test environment.
  for (const h of [
    'app.example.net',
    'example.org',
    '',
    'devices.example.com',
    'latest.example.com',
    'backstage.example.com',
    'aqua.example.com',
    'contest.example.com'
  ]) {
    assert.equal(looksLikeProd(h), true, h || '(empty)');
  }
});

test('the temporary config attaches the kit reporters by full path and keeps the repo config', () => {
  assert.match(TEMP_CONFIG_TEXT, /import base from '\.\/playwright\.config';/);
  for (const f of ['reporter.cjs', 'stop-watcher.cjs', 'progress.cjs']) {
    assert.ok(TEMP_CONFIG_TEXT.includes(JSON.stringify(path.join(HERE, f).split(path.sep).join('/'))), f);
  }
  assert.ok(!TEMP_CONFIG_TEXT.includes('tools/run-history'));
});

test(
  'the temporary config keeps the repo reporters, a list or one name',
  { skip: !process.features?.typescript && 'needs Node with TypeScript type stripping' },
  async () => {
    const dir = tmp();
    const kit = (r) => (Array.isArray(r) ? r[0] : r);
    for (const [i, [given, want]] of [
      ["'html'", ['html']],
      ["[['list'], ['html', { open: 'never' }]]", ['list', 'html']],
      ['undefined', []]
    ].entries()) {
      const sub = path.join(dir, String(i));
      fs.mkdirSync(sub);
      fs.writeFileSync(path.join(sub, 'playwright.config.mts'), `export default { reporter: ${given}, workers: 1 };\n`);
      fs.writeFileSync(
        path.join(sub, 'temp.mts'),
        TEMP_CONFIG_TEXT.replace("'./playwright.config'", "'./playwright.config.mts'")
      );
      const cfg = (await import(pathToFileURL(path.join(sub, 'temp.mts')).href)).default;
      assert.equal(cfg.workers, 1, 'the repo config is kept');
      const names = cfg.reporter.map(kit);
      assert.deepEqual(names.slice(0, want.length), want, given);
      assert.equal(names.length, want.length + 4, 'then the 3 kit reporters and json');
    }
  }
);

test('.git/info/exclude gets the temporary config once, after what is there', () => {
  const dir = tmp();
  const file = path.join(dir, 'info', 'exclude');
  const run = () => path.join('info', 'exclude');
  assert.equal(excludeTempConfig(dir, run), true);
  assert.equal(excludeTempConfig(dir, run), false, 'already there');
  assert.match(fs.readFileSync(file, 'utf8'), /^# AI kit run history.*\n\/\.run-history\.config\.ts\n$/);
  fs.writeFileSync(file, '*.log');
  assert.equal(excludeTempConfig(dir, run), true);
  assert.match(fs.readFileSync(file, 'utf8'), /^\*\.log\n# AI kit/, 'the earlier lines are kept');
  assert.equal(
    excludeTempConfig(dir, () => ''),
    false,
    'not a git repo: nothing'
  );
});

test('--setup: config from the template named like the package, .env once, run data copied without overwriting', () => {
  assert.ok(configTemplates().includes('kc-app-testing'));
  const root = tmp();
  const folder = path.join(tmp(), 'repos', 'x');
  const exclude = () => false;
  assert.match(setupFolder({ root, folder, exclude }).error, /no config template for this repo: add --config/);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'kc-app-testing' }));
  const first = setupFolder({ root, folder, exclude });
  assert.equal(first.error, undefined);
  assert.equal(
    fs.readFileSync(path.join(folder, 'run-history.config.json'), 'utf8'),
    fs.readFileSync(TEMPLATE, 'utf8')
  );
  assert.equal(
    fs.readFileSync(path.join(folder, '.env'), 'utf8'),
    fs.readFileSync(path.join(HERE, '.env.example'), 'utf8')
  );
  assert.match(setupFolder({ root, folder, exclude }).done.join(' | '), /template already.*\.env kept/);
  // A config changed by hand is kept as .bak when the template is written again.
  fs.writeFileSync(path.join(folder, 'run-history.config.json'), '{"mine":1}');
  assert.match(setupFolder({ root, folder, exclude }).done[0], /refreshed/);
  assert.equal(fs.readFileSync(path.join(folder, 'run-history.config.json.bak'), 'utf8'), '{"mine":1}');
  assert.match(setupFolder({ root, folder, config: 'nope', exclude }).error, /no config template named nope/);

  // --from: an earlier folder's .env and run data; files already in the new folder win, the old folder is not changed.
  const old = tmp();
  fs.mkdirSync(path.join(old, '.local', 'runs', 'm'), { recursive: true });
  fs.writeFileSync(path.join(old, '.env'), 'KCT_HISTORY_TEAM=GL\n');
  fs.writeFileSync(path.join(old, '.local', 'runs', 'm', 'a.csv'), 'old a');
  fs.writeFileSync(path.join(old, '.local', 'runs', 'm', 'b.csv'), 'old b');
  fs.writeFileSync(path.join(old, '.local', 'state.json'), '{}');
  fs.writeFileSync(path.join(old, '.local', 'run.lock'), '{}');
  const fresh = path.join(tmp(), 'f');
  fs.mkdirSync(path.join(fresh, '.local', 'runs', 'm'), { recursive: true });
  fs.writeFileSync(path.join(fresh, '.local', 'runs', 'm', 'b.csv'), 'new b');
  const r = setupFolder({ root, folder: fresh, from: old, exclude });
  assert.match(r.done.join(' | '), /\.env copied from .* 2 run data file\(s\) copied/);
  assert.equal(fs.readFileSync(path.join(fresh, '.env'), 'utf8'), 'KCT_HISTORY_TEAM=GL\n');
  assert.equal(fs.readFileSync(path.join(fresh, '.local', 'runs', 'm', 'a.csv'), 'utf8'), 'old a');
  assert.equal(fs.readFileSync(path.join(fresh, '.local', 'runs', 'm', 'b.csv'), 'utf8'), 'new b');
  assert.equal(fs.existsSync(path.join(fresh, '.local', 'run.lock')), false, 'a lock is never copied');
  assert.ok(fs.existsSync(path.join(old, '.local', 'runs', 'm', 'b.csv')));
  assert.match(
    setupFolder({ root, folder: fresh, from: path.join(old, 'missing'), exclude }).error,
    /--from: .* not found/
  );
});

test(
  'record.mjs end to end in a repo without the recorder: run file in the run-history folder, nothing left in the repo',
  { skip: NO_PW },
  () => {
    const repo = path.join(ROOT, 'e2e-repo');
    fs.mkdirSync(repo, { recursive: true });
    fs.symlinkSync(PW_MODULES, path.join(repo, 'node_modules'), 'junction');
    try {
      fs.cpSync(path.join(SELF, 'tests'), path.join(repo, 'tests'), { recursive: true });
      fs.writeFileSync(path.join(repo, 'package.json'), '{"name":"e2e-repo"}');
      fs.writeFileSync(
        path.join(repo, 'playwright.config.ts'),
        "import { defineConfig } from '@playwright/test';\nexport default defineConfig({ testDir: './tests', workers: 1, reporter: [['line']] });\n"
      );
      const folder = path.join(tmp(), 'history');
      fs.mkdirSync(folder);
      fs.writeFileSync(
        path.join(folder, 'run-history.config.json'),
        JSON.stringify({ version: 1, runsDir: '.local/runs', modules: { 'selftest-module': {} } })
      );
      fs.writeFileSync(
        path.join(folder, '.env'),
        'KCT_HISTORY_ENABLED=true\nKCT_HISTORY_MODULES=all\nKCT_RUNNER_NAME=tester\n'
      );
      const before = fs.readdirSync(repo).sort();
      // The folder's .env decides: a name set in the environment (even empty) would win over it.
      const runEnv = { ...process.env, KCT_HISTORY_HOME: folder };
      for (const k of ['KCT_HISTORY_ENABLED', 'KCT_HISTORY_MODULES', 'KCT_RUNNER_NAME', 'KCT_HISTORY_DIR']) {
        delete runEnv[k];
      }
      const r = spawnSync(
        process.execPath,
        [path.join(HERE, 'record.mjs'), 'tests/selftest-module', '--label', 'e2e'],
        {
          cwd: repo,
          encoding: 'utf8',
          env: runEnv
        }
      );
      assert.equal(r.status, 1, `the selftest has real failures\n${r.stdout}${r.stderr}`);
      const files = fs
        .readdirSync(path.join(folder, '.local', 'runs', 'selftest-module'))
        .filter((n) => n.endsWith('.csv'));
      assert.equal(files.length, 1);
      const { rows, complete } = lib.parseRunFile(
        fs.readFileSync(path.join(folder, '.local', 'runs', 'selftest-module', files[0]), 'utf8')
      );
      assert.equal(complete, true);
      const by = Object.fromEntries(rows.map((x) => [x.tc_id, x]));
      assert.deepEqual(
        [by['TC-SELF-001'].status, by['TC-SELF-002'].status, by['TC-SELF-003'].status],
        ['Pass', 'Fail', 'Flaky']
      );
      assert.equal(by['TC-SELF-001'].label, 'e2e');
      assert.equal(by['TC-SELF-001'].run_scope, 'full');
      // The live counts went to the run-history folder too.
      assert.ok(fs.existsSync(path.join(folder, '.local', 'progress', 'single.json')));
      assert.deepEqual(
        JSON.parse(fs.readFileSync(path.join(folder, '.local', 'state.json'), 'utf8')).modules[
          'selftest-module'
        ].failed.sort(),
        ['TC-SELF-002', 'TC-SELF-005']
      );
      assert.equal(fs.existsSync(path.join(folder, '.local', 'run.lock')), false, 'the lock is released');
      // The repo: only what Playwright itself writes (test-results); the temporary config is gone.
      const added = fs.readdirSync(repo).filter((n) => !before.includes(n));
      assert.deepEqual(added, ['test-results']);
    } finally {
      fs.rmSync(path.join(repo, 'node_modules'), { force: true });
    }
  }
);

test('the repo is the nearest folder with a package.json (a run from a subfolder finds it); KCT_REPO_ROOT wins', () => {
  const root = tmp();
  fs.writeFileSync(path.join(root, 'package.json'), '{}');
  const sub = path.join(root, 'tests', 'company-tenancy');
  fs.mkdirSync(sub, { recursive: true });
  assert.equal(lib.repoRoot(sub, {}), root);
  assert.equal(lib.repoRoot(root, {}), root);
  assert.equal(lib.repoRoot(sub, { KCT_REPO_ROOT: sub }), sub);
});

test('a note when the folder config differs from the kit template; none when equal or there is no template', () => {
  const root = tmp();
  const config = path.join(tmp(), 'run-history.config.json');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'kc-app-testing' }));
  fs.copyFileSync(TEMPLATE, config);
  assert.equal(templateNote(root, config), '');
  fs.writeFileSync(config, '{}');
  assert.match(templateNote(root, config), /differs from the kit's kc-app-testing template.*--setup/);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'other' }));
  assert.equal(templateNote(root, config), '');
});
