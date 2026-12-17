// Run history with the kit's own recorder (recorder/): the repo's run-history folder in the kit home, {recorder} and
// {folder} in its config, and the same folder on both sides (dashboard and recorder). Synthetic repo, nothing runs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { configPath, RECORDER_DIR, resolveScript, runHistoryFolder, setFolder } from '../dashboard/run-history.mjs';
import { runModulePlan, runOptions, stopPlan } from '../dashboard/run-module.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lib = createRequire(import.meta.url)('../recorder/lib.cjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-kitrec-'));
const REPO = { name: 'demo-tests', path: path.join(tmp, 'repos', 'demo-tests') };
const HOME = path.join(tmp, 'home');
const ENV = {
  ...process.env,
  AI_KIT_HOME: HOME,
  AI_KIT_PROJECT_CONFIG: path.join(tmp, 'none.json'),
  KCT_HISTORY_HOME: ''
};
const KIT_FOLDER = path.join(HOME, 'run-history', 'repos', REPO.name);
fs.mkdirSync(path.join(REPO.path, 'tests', 'company-tenancy'), { recursive: true });
fs.writeFileSync(path.join(REPO.path, '.env.example'), 'BASE_URL=https://stage.example.com\nQA_ADMIN_PASSWORD=\n');

test('the recorder is part of the kit: its entry points and the kc-app-testing config template', () => {
  assert.equal(RECORDER_DIR, path.join(KIT, 'recorder'));
  for (const f of [
    'record.mjs',
    'sweep.mjs',
    'lib.cjs',
    'reporter.cjs',
    'progress.cjs',
    'stop-watcher.cjs',
    '.env.example',
    'README.md',
    'RUN-FILE-FORMAT.md'
  ]) {
    assert.ok(fs.existsSync(path.join(RECORDER_DIR, f)), f);
  }
  const cfg = JSON.parse(fs.readFileSync(path.join(RECORDER_DIR, 'configs', 'kc-app-testing.json'), 'utf8'));
  // Every command names the kit's recorder, every file the run-history folder: nothing points into the test repo.
  const cmds = [
    cfg.rerunCommand.all,
    cfg.rerunCommand.some,
    cfg.cleanCommand.cmd,
    cfg.cleanCommand.list,
    cfg.runCommand.single.cmd,
    cfg.runCommand.parallel.cmd,
    cfg.runCommand.stop
  ];
  for (const c of cmds) assert.match(c, /^node \{recorder\}\/(record|sweep)\.mjs /, c);
  for (const f of [cfg.cleanCommand.result, cfg.cleanCommand.history, cfg.runCommand.progress]) {
    assert.match(f, /^\{folder\}\/\.local\//, f);
  }
  assert.ok(!JSON.stringify(cfg).includes('tools/run-history'));
});

test('folder: a repo recorder (tools/run-history) until the kit folder is set up, then the kit folder; a chosen one wins', () => {
  assert.equal(runHistoryFolder(REPO, ENV), path.join(REPO.path, 'tools', 'run-history'));
  fs.mkdirSync(KIT_FOLDER, { recursive: true });
  fs.copyFileSync(
    path.join(RECORDER_DIR, 'configs', 'kc-app-testing.json'),
    path.join(KIT_FOLDER, 'run-history.config.json')
  );
  assert.equal(runHistoryFolder(REPO, ENV), KIT_FOLDER);
  // The recorder finds the same folder (it never falls back to the repo).
  assert.equal(lib.historyFolder(REPO.path, ENV), KIT_FOLDER);
  const chosen = path.join(tmp, 'elsewhere');
  fs.mkdirSync(chosen);
  assert.deepEqual(setFolder(REPO.name, REPO.path, chosen, ENV), { ok: true });
  assert.equal(runHistoryFolder(REPO, ENV), chosen);
  assert.equal(lib.historyFolder(REPO.path, ENV), chosen);
  // KCT_HISTORY_HOME is the recorder's own override (tests, a one-off folder).
  assert.equal(lib.historyFolder(REPO.path, { ...ENV, KCT_HISTORY_HOME: 'x/y' }), path.resolve(REPO.path, 'x/y'));
  assert.deepEqual(setFolder(REPO.name, REPO.path, '', ENV), { ok: true });
  assert.equal(runHistoryFolder(REPO, ENV), KIT_FOLDER);
  // The dashboard uses the recorder's rule: KCT_HISTORY_HOME moves its default too (when that folder has a config).
  const moved = { ...ENV, KCT_HISTORY_HOME: 'x/y' };
  assert.equal(runHistoryFolder(REPO, moved), path.join(REPO.path, 'tools', 'run-history'), 'no config there yet');
  fs.mkdirSync(path.join(REPO.path, 'x', 'y'), { recursive: true });
  fs.copyFileSync(
    path.join(KIT_FOLDER, 'run-history.config.json'),
    path.join(REPO.path, 'x', 'y', 'run-history.config.json')
  );
  assert.equal(runHistoryFolder(REPO, moved), path.resolve(REPO.path, 'x/y'));
});

test('{recorder}: only record.mjs and sweep.mjs of the kit; repo scripts as before; nothing climbs out', () => {
  assert.deepEqual(resolveScript(REPO.path, '{recorder}/record.mjs', 'x'), {
    full: path.join(RECORDER_DIR, 'record.mjs'),
    shown: path.join(RECORDER_DIR, 'record.mjs')
  });
  assert.equal(resolveScript(REPO.path, '{recorder}\\sweep.mjs', 'x').full, path.join(RECORDER_DIR, 'sweep.mjs'));
  assert.match(resolveScript(REPO.path, '{recorder}/lib.cjs', 'x').error, /runs only record\.mjs or sweep\.mjs/);
  assert.match(resolveScript(REPO.path, '{recorder}/../install.mjs', 'x').error, /runs only/);
  assert.match(resolveScript(REPO.path, '{recorder}/missing.mjs', 'x').error, /runs only/);
  fs.mkdirSync(path.join(REPO.path, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(REPO.path, 'scripts', 'own.mjs'), '');
  assert.deepEqual(resolveScript(REPO.path, 'scripts/own.mjs', 'x'), {
    full: path.join(REPO.path, 'scripts', 'own.mjs'),
    shown: 'scripts/own.mjs'
  });
  assert.match(resolveScript(REPO.path, '../outside.mjs', 'x').error, /not found in the repo/);
  assert.match(
    resolveScript(REPO.path, path.join(RECORDER_DIR, 'record.mjs'), 'x').error,
    /not found in the repo/,
    'a full path is not taken'
  );
});

test('{folder}: files in the run-history folder; other paths only inside the repo', () => {
  assert.equal(
    configPath(REPO.path, KIT_FOLDER, '{folder}/.local/progress'),
    path.join(KIT_FOLDER, '.local', 'progress')
  );
  assert.equal(configPath(REPO.path, KIT_FOLDER, '{folder}/../other'), '');
  assert.equal(configPath(REPO.path, KIT_FOLDER, 'out/x.json'), path.join(REPO.path, 'out', 'x.json'));
  assert.equal(configPath(REPO.path, KIT_FOLDER, '../x.json'), '');
  assert.equal(configPath(REPO.path, KIT_FOLDER, path.join(KIT_FOLDER, 'x')), '');
});

test('a dashboard run with the template: the kit recorder runs in the repo, live counts from the kit folder', () => {
  const opts = runOptions(REPO, ENV);
  assert.equal(opts.error, '');
  assert.equal(opts.progress, true);
  assert.equal(opts.stop, true);
  const plan = runModulePlan(REPO, { module: 'company-tenancy', mode: 'single', label: 'kit recorder' }, ENV, 'node');
  assert.equal(plan.error, undefined);
  const run = plan.steps.find((s) => s.kind === 'run');
  assert.deepEqual(run.args, [
    path.join(RECORDER_DIR, 'record.mjs'),
    'tests/company-tenancy',
    '--label',
    'kit recorder'
  ]);
  assert.equal(plan.progressDir, path.join(KIT_FOLDER, '.local', 'progress'));
  const stop = stopPlan(REPO, ENV, 'node');
  assert.deepEqual(stop, { cmd: 'node', args: [path.join(RECORDER_DIR, 'record.mjs'), '--stop'], cwd: REPO.path });
});
