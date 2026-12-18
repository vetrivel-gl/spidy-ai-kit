// Clean up leftover test data from the dashboard (dashboard/run-clean.mjs and the server's clean-up job).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  cleanOptions,
  cleanPlan,
  forgetList,
  loadSweepers,
  readHistory,
  readResult,
  spawnText
} from '../dashboard/run-clean.mjs';
import { createServer } from '../dashboard/server.mjs';

// Synthetic repo with a fake clean-up script: no real project data, no stage.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-clean-'));
const ROOT = path.join(tmp, 'repos');
const REPO = { name: 'demo-repo', path: path.join(ROOT, 'demo-repo') };
const FOLDER = path.join(REPO.path, 'tools', 'run-history');
const ENV = { ...process.env, AI_KIT_HOME: path.join(tmp, 'home'), AI_KIT_PROJECT_CONFIG: path.join(tmp, 'none.json') };
const RESULT = path.join(FOLDER, '.local', 'sweep', 'last.json');

// The fake script: --list names two sweepers and accounts 1 and 2; a run writes what it would remove (dry run) or
// removed, two users per module; module "slow" takes a second.
const SWEEP = `import fs from 'node:fs';
import path from 'node:path';
const a = process.argv.slice(2);
if (a.includes('--list')) { console.log('noise'); console.log(JSON.stringify({ sweepers: [{ module: 'alpha', kinds: ['delete user'] }, { module: 'slow', kinds: [] }, { module: '../bad', kinds: [] }], accounts: a.includes('--no-one') ? [2] : [1, 2, 99] })); process.exit(0); }
const mods = a[a.indexOf('--modules') + 1].split(',');
const dry = a.includes('--dry-run');
const age = a.includes('--min-age') ? Number(a[a.indexOf('--min-age') + 1]) : 6;
const account = a.includes('--account') ? Number(a[a.indexOf('--account') + 1]) : 1;
if (mods.includes('slow')) await new Promise((r) => setTimeout(r, 1500));
const out = path.join('tools', 'run-history', '.local', 'sweep');
fs.mkdirSync(out, { recursive: true });
const modules = {};
for (const m of mods) modules[m] = { status: 'ok', exit: 0, kinds: [{ kind: 'delete user', listed: 5, matched: 3, tooNew: 1, touched: 2, failed: 0 }], rows: [{ action: dry ? 'would' : 'done', kind: 'delete user', id: 1, name: 'Automation_a A' }, { action: dry ? 'would' : 'done', kind: 'delete user', id: 2, name: 'Automation_b B' }], notRun: [] };
const now = new Date().toISOString();
fs.writeFileSync(path.join(out, 'last.json'), JSON.stringify({ startedAt: now, finishedAt: now, dryRun: dry, minAgeHours: age, account, host: 'stage.example.com', modules }));
if (!dry) {
  const f = path.join(out, 'history.json');
  const h = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : [];
  for (const m of mods) h.push({ at: now, module: m, removed: 2, failed: 0, status: 'ok', minAgeHours: age, account });
  fs.writeFileSync(f, JSON.stringify(h));
}
console.log('clean ' + JSON.stringify(a) + ' dashboard=' + (process.env.AI_KIT_DASHBOARD || ''));
`;

fs.mkdirSync(path.join(REPO.path, '.git'), { recursive: true });
fs.mkdirSync(FOLDER, { recursive: true });
fs.writeFileSync(path.join(FOLDER, 'sweep.mjs'), SWEEP);
fs.writeFileSync(path.join(FOLDER, 'record.mjs'), "console.log('run'); \n");
const CONFIG = {
  version: 1,
  runsDir: '.local/runs',
  rerunChecksHost: true,
  modules: { alpha: { title: 'Alpha module' }, beta: { title: 'Beta' } },
  runCommand: { single: { cmd: 'node tools/run-history/record.mjs tests/{module}' } },
  cleanCommand: {
    cmd: 'node tools/run-history/sweep.mjs --modules {modules}',
    options: { dryRun: '--dry-run', minAge: '--min-age {value}', account: '--account {value}' },
    list: 'node tools/run-history/sweep.mjs --list',
    result: 'tools/run-history/.local/sweep/last.json',
    history: 'tools/run-history/.local/sweep/history.json'
  }
};
const writeConfig = (c) => {
  fs.writeFileSync(path.join(FOLDER, 'run-history.config.json'), JSON.stringify(c));
  forgetList(REPO);
};
writeConfig(CONFIG);
const preview = (over = {}) => {
  fs.mkdirSync(path.dirname(RESULT), { recursive: true });
  const now = new Date().toISOString();
  fs.writeFileSync(
    RESULT,
    JSON.stringify({
      startedAt: now,
      finishedAt: now,
      dryRun: true,
      minAgeHours: 8,
      account: 1,
      host: 'stage.example.com',
      modules: {
        alpha: {
          status: 'ok',
          exit: 0,
          kinds: [],
          rows: [{ action: 'would', kind: 'delete user', id: 3, name: 'Automation_c C' }],
          notRun: []
        }
      },
      ...over
    })
  );
};

test('clean-up options come from the repo config and its list command', () => {
  writeConfig({ ...CONFIG, cleanCommand: undefined });
  assert.match(cleanOptions(REPO, ENV).error, /no cleanCommand/);
  writeConfig({ ...CONFIG, cleanCommand: { ...CONFIG.cleanCommand, cmd: 'npx playwright test tests/maintenance' } });
  assert.match(cleanOptions(REPO, ENV).error, /must start with: node/);
  writeConfig({ ...CONFIG, cleanCommand: { ...CONFIG.cleanCommand, options: {} } });
  assert.match(cleanOptions(REPO, ENV).error, /dryRun is required/);
  // A blank option would run without it (a preview that removes, another account, no age limit): refused.
  writeConfig({
    ...CONFIG,
    cleanCommand: { ...CONFIG.cleanCommand, options: { ...CONFIG.cleanCommand.options, dryRun: ' ' } }
  });
  assert.match(cleanOptions(REPO, ENV).error, /dryRun is required/);
  writeConfig({
    ...CONFIG,
    cleanCommand: { ...CONFIG.cleanCommand, options: { ...CONFIG.cleanCommand.options, account: '' } }
  });
  assert.match(cleanOptions(REPO, ENV).error, /options\.account must take \{value\}/);
  writeConfig({
    ...CONFIG,
    cleanCommand: { ...CONFIG.cleanCommand, options: { ...CONFIG.cleanCommand.options, minAge: '--min-age' } }
  });
  assert.match(cleanOptions(REPO, ENV).error, /options\.minAge must take \{value\}/);
  // Without {modules} the sweepers would clean their default scope, not the ticked modules.
  writeConfig({
    ...CONFIG,
    cleanCommand: { ...CONFIG.cleanCommand, cmd: 'node tools/run-history/sweep.mjs --modules all' }
  });
  assert.match(cleanOptions(REPO, ENV).error, /must take \{modules\}/);
  writeConfig(CONFIG);
  const o = cleanOptions(REPO, ENV);
  assert.equal(o.error, '');
  assert.deepEqual(
    o.modules.map((m) => [m.id, m.sweeper]),
    [
      ['alpha', true],
      ['beta', false],
      ['slow', true]
    ],
    'a module name that is not a folder name is left out'
  );
  assert.deepEqual(o.modules[0].kinds, ['delete user']);
  assert.deepEqual(o.accounts, [1, 2], 'only slot numbers 1 to 20');
  assert.equal(o.last, null);
});

test('the list command can load without blocking: the options then read its cached answer', async () => {
  writeConfig(CONFIG);
  // Two calls at the same time share one run of the list command.
  await Promise.all([loadSweepers(REPO, ENV), loadSweepers(REPO, ENV)]);
  // A list command that no longer works is not run again while the answer is fresh: the loaded one is used.
  fs.writeFileSync(
    path.join(FOLDER, 'run-history.config.json'),
    JSON.stringify({
      ...CONFIG,
      cleanCommand: { ...CONFIG.cleanCommand, list: 'node tools/run-history/missing.mjs --list' }
    })
  );
  const o = cleanOptions(REPO, ENV);
  assert.equal(o.error, '');
  assert.deepEqual(o.accounts, [1, 2]);
  writeConfig(CONFIG);
  const slow = await spawnText(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { timeout: 200 });
  assert.equal(slow.status, null, 'stopped at the timeout');
  const ok = await spawnText(process.execPath, ['-e', 'console.log("hi"); process.exit(3)']);
  assert.deepEqual([ok.status, ok.stdout.trim()], [3, 'hi']);
});

test('result and history files: only the known fields, as numbers or short text', () => {
  const f = path.join(tmp, 'junk.json');
  fs.writeFileSync(
    f,
    JSON.stringify({
      finishedAt: 'yesterday',
      dryRun: 'yes',
      minAgeHours: -3,
      host: 'a b',
      secret: 'x',
      modules: {
        '../x': {},
        alpha: {
          status: 'weird',
          kinds: [{ kind: 'k'.repeat(99), listed: '7', touched: 2 }],
          rows: [
            { action: 'drop', id: 1 },
            { action: 'would', id: 'x', name: 'n'.repeat(99), email: 'a@b.c' }
          ],
          notRun: 'no'
        }
      }
    })
  );
  const r = readResult(f);
  assert.deepEqual(Object.keys(r.modules), ['alpha']);
  assert.equal(r.dryRun, false);
  assert.equal(r.finishedAt, '');
  assert.equal(r.minAgeHours, 0);
  assert.equal(r.host, '');
  assert.equal('secret' in r, false);
  const m = r.modules.alpha;
  assert.equal(m.status, 'error');
  assert.deepEqual(m.kinds[0], { kind: 'k'.repeat(60), listed: 0, matched: 0, tooNew: 0, touched: 2, failed: 0 });
  assert.deepEqual(m.rows, [{ action: 'would', kind: '', id: 0, name: 'n'.repeat(60) }], 'no email kept');
  assert.deepEqual(m.notRun, []);
  fs.writeFileSync(
    f,
    JSON.stringify([
      { at: '2026-12-01T10:00:00Z', module: 'a', removed: 2 },
      { at: 'x', module: 'b' },
      { at: '2026-12-02T10:00:00Z', module: 'c/d' },
      { at: '2026-12-03T10:00:00Z', module: 'b', failed: 1 }
    ])
  );
  assert.deepEqual(
    readHistory(f).map((h) => [h.module, h.removed, h.failed]),
    [
      ['b', 0, 1],
      ['a', 2, 0]
    ],
    'newest first; bad rows left out'
  );
});

test('a clean-up plan: a dry run first; removing needs a recent preview of the same choices', () => {
  fs.rmSync(RESULT, { force: true });
  assert.match(cleanPlan(REPO, { modules: [] }, ENV).error, /at least one module/);
  assert.match(cleanPlan(REPO, { modules: ['beta'] }, ENV).error, /no sweeper for beta/);
  assert.match(cleanPlan(REPO, { modules: ['alpha'], minAge: 0 }, ENV).error, /1 to 720/);
  assert.match(cleanPlan(REPO, { modules: ['alpha'], minAge: 2.5 }, ENV).error, /whole hours/);
  assert.match(cleanPlan(REPO, { modules: ['alpha'], account: 3 }, ENV).error, /account 3 is not one/);
  const dry = cleanPlan(REPO, { modules: ['alpha', 'slow'], minAge: 8, account: 2 }, ENV);
  assert.deepEqual(dry.args.slice(1), ['--modules', 'alpha,slow', '--dry-run', '--min-age', '8', '--account', '2']);
  assert.equal(dry.dryRun, true, 'a dry run unless asked otherwise');
  assert.match(cleanPlan(REPO, { modules: ['alpha'], dryRun: false }, ENV).error, /preview first/);

  preview();
  const go = cleanPlan(REPO, { modules: ['alpha'], dryRun: false }, ENV);
  assert.deepEqual(
    go.args.slice(1),
    ['--modules', 'alpha', '--min-age', '8'],
    "the preview's age limit, said out loud"
  );
  assert.deepEqual(
    go.env,
    { KCT_SWEEP_EXPECT_HOST: 'stage.example.com' },
    "the removal must run on the preview's host"
  );
  assert.deepEqual(dry.env, {}, 'a preview runs on whatever host .env names');
  assert.match(
    cleanPlan(REPO, { modules: ['alpha'], dryRun: false, minAge: 6 }, ENV).error,
    /preview first/,
    'another age'
  );
  assert.match(
    cleanPlan(REPO, { modules: ['alpha'], dryRun: false, account: 2 }, ENV).error,
    /preview first/,
    'another account'
  );
  assert.match(
    cleanPlan(REPO, { modules: ['alpha', 'slow'], dryRun: false }, ENV).error,
    /preview first/,
    'other modules'
  );
  // Remove without preview: no preview needed; the age asked (or the repo default) and the account still checked.
  const direct = cleanPlan(REPO, { modules: ['alpha', 'slow'], dryRun: false, skipPreview: true, minAge: 12 }, ENV);
  assert.deepEqual(direct.args.slice(1), ['--modules', 'alpha,slow', '--min-age', '12']);
  assert.equal(direct.skipPreview, true);
  assert.deepEqual(direct.env, {}, 'no preview, no host to hold it to');
  assert.deepEqual(
    cleanPlan(REPO, { modules: ['alpha'], dryRun: false, skipPreview: true }, ENV).args.slice(1),
    ['--modules', 'alpha'],
    "no age: the repo's default"
  );
  assert.match(
    cleanPlan(REPO, { modules: ['alpha'], dryRun: false, skipPreview: true, account: 3 }, ENV).error,
    /account 3 is not one/
  );
  assert.equal(
    cleanPlan(REPO, { modules: ['alpha'], skipPreview: true }, ENV).dryRun,
    true,
    'skipPreview means nothing for a dry run'
  );
  preview({ finishedAt: new Date(Date.now() - 31 * 60_000).toISOString() });
  assert.match(cleanPlan(REPO, { modules: ['alpha'], dryRun: false }, ENV).error, /preview first/, 'too old');
  preview({ modules: { alpha: { status: 'ok', kinds: [], rows: [], notRun: [] } } });
  assert.match(cleanPlan(REPO, { modules: ['alpha'], dryRun: false }, ENV).error, /found nothing to remove/);
  // More than the names kept (500 a module): the sweeper's count says there is something to remove.
  preview({
    modules: {
      alpha: {
        status: 'ok',
        kinds: [{ kind: 'delete user', listed: 900, matched: 800, tooNew: 0, touched: 800, failed: 0 }],
        rows: Array.from({ length: 600 }, (_, i) => ({ action: 'failed', kind: 'delete user', id: i + 1, name: 'x' })),
        notRun: []
      }
    }
  });
  assert.equal(cleanPlan(REPO, { modules: ['alpha'], dryRun: false }, ENV).error, undefined, 'past the kept names');
  preview({ host: '' });
  assert.match(cleanPlan(REPO, { modules: ['alpha'], dryRun: false }, ENV).error, /did not record its host/);
  // Account 1 only when the repo lists it as complete; without an account option, only account 1.
  writeConfig({
    ...CONFIG,
    cleanCommand: { ...CONFIG.cleanCommand, list: 'node tools/run-history/sweep.mjs --list --no-one' }
  });
  assert.match(cleanPlan(REPO, { modules: ['alpha'] }, ENV).error, /account 1 is not one/);
  assert.equal(cleanPlan(REPO, { modules: ['alpha'], account: 2 }, ENV).account, 2);
  const noAccount = { ...CONFIG.cleanCommand.options };
  delete noAccount.account;
  writeConfig({ ...CONFIG, cleanCommand: { ...CONFIG.cleanCommand, options: noAccount } });
  assert.equal(cleanPlan(REPO, { modules: ['alpha'] }, ENV).account, 1);
  assert.match(cleanPlan(REPO, { modules: ['alpha'], account: 2 }, ENV).error, /no account option/);
  writeConfig(CONFIG);
  preview({ dryRun: false });
  assert.match(
    cleanPlan(REPO, { modules: ['alpha'], dryRun: false }, ENV).error,
    /preview first/,
    'the last one was a removal'
  );
  fs.rmSync(RESULT, { force: true });
});

function request(port, { method = 'GET', path: p, headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: p,
        headers: {
          Host: `127.0.0.1:${port}`,
          ...headers,
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {})
        }
      },
      (res) => {
        let text = '';
        res.on('data', (c) => (text += c));
        res.on('end', () => {
          let parsed = text;
          try {
            parsed = JSON.parse(text);
          } catch {
            /* not JSON: keep the raw text */
          }
          resolve({ status: res.statusCode, body: parsed });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('server: preview, then remove after confirming; one test run at a time', async () => {
  fs.rmSync(path.dirname(RESULT), { recursive: true, force: true });
  forgetList(REPO);
  const server = createServer({
    flags: { root: ROOT, reports: path.join(tmp, 'review-reports') },
    env: ENV,
    key: 'clean-key'
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const login = await new Promise((resolve) =>
    http.get({ host: '127.0.0.1', port, path: '/?k=clean-key', headers: { Host: `127.0.0.1:${port}` } }, resolve)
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
  const settle = async () => {
    for (let i = 0; i < 100; i++) {
      const d = (await get(`run-history/clean?repo=${REPO.name}`)).body;
      if (d.job && d.job.status !== 'running') return d;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('the clean-up job did not end');
  };
  try {
    const first = (await get(`run-history/clean?repo=${REPO.name}`)).body;
    assert.equal(first.error, '');
    assert.equal(first.job, null);
    assert.equal(first.busy, null);
    assert.equal(
      (await get(`run-history?repo=${REPO.name}&module=alpha`)).body.commands.clean,
      true,
      'the screen shows Clean up'
    );

    assert.equal(
      (await post('run-history/clean', { repo: REPO.name, modules: ['alpha'], dryRun: false, confirmed: true })).status,
      400,
      'no preview yet'
    );
    const started = await post('run-history/clean', { repo: REPO.name, modules: ['alpha'], minAge: 8 });
    assert.equal(started.status, 200);
    assert.equal(started.body.dryRun, true);
    const d = await settle();
    assert.equal(d.last.dryRun, true);
    assert.equal(d.last.minAgeHours, 8);
    assert.deepEqual(
      d.last.modules.alpha.rows.map((x) => x.action),
      ['would', 'would']
    );
    const log = JSON.stringify((await get(`jobs/${d.job.id}`)).body);
    assert.match(log, /--dry-run/);
    assert.match(log, /dashboard=1/, 'the script knows it runs from the dashboard (it checks the host)');

    assert.equal(
      (await post('run-history/clean', { repo: REPO.name, modules: ['alpha'], minAge: 8, dryRun: false })).status,
      400,
      'asked first'
    );
    assert.equal(
      (
        await post('run-history/clean', {
          repo: REPO.name,
          modules: ['alpha'],
          minAge: 8,
          dryRun: false,
          confirmed: true
        })
      ).status,
      200
    );
    const done = await settle();
    assert.equal(done.last.dryRun, false);
    assert.deepEqual(done.modules.find((m) => m.id === 'alpha').lastClean.removed, 2);
    assert.equal(done.history.length, 1);

    // Remove without preview: asked first, then removes at once.
    assert.equal(
      (
        await post('run-history/clean', {
          repo: REPO.name,
          modules: ['alpha'],
          minAge: 10,
          dryRun: false,
          skipPreview: true
        })
      ).status,
      400,
      'asked first'
    );
    assert.equal(
      (
        await post('run-history/clean', {
          repo: REPO.name,
          modules: ['alpha'],
          minAge: 10,
          dryRun: false,
          skipPreview: true,
          confirmed: true
        })
      ).status,
      200
    );
    const direct = await settle();
    assert.equal(direct.last.dryRun, false);
    assert.equal(direct.last.minAgeHours, 10);
    assert.equal(direct.history.length, 2);
    assert.match(JSON.stringify((await get(`jobs/${direct.job.id}`)).body), /without a preview/);

    // A slow clean-up holds the test-run slot: no run, rerun or second clean-up meanwhile.
    assert.equal((await post('run-history/clean', { repo: REPO.name, modules: ['slow'] })).status, 200);
    assert.equal((await post('run-history/clean', { repo: REPO.name, modules: ['alpha'] })).status, 409);
    const run = await post('run-history/run', { repo: REPO.name, module: 'alpha', mode: 'single', confirmed: true });
    assert.equal(run.status, 409, run.body.error);
    assert.equal((await get(`run-history?repo=${REPO.name}&module=alpha`)).body.cleanJob.status, 'running');
    await settle();
    assert.equal((await get('run-history/clean?repo=nope')).status, 400);
  } finally {
    server.close();
  }
});
