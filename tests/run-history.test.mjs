import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  aiCategoryPlan,
  aiTriagePlan,
  clearRunLock,
  colIndex,
  compareRuns,
  computeMatch,
  hasRunHistory,
  importRunSheet,
  noFormula,
  moduleResults,
  parseRunFile,
  rcaSheet,
  runLock,
  runLockFile,
  rerunPlan,
  runDetail,
  runHistoryReport,
  runHistoryView,
  saveAiCategories,
  setCategory,
  setFolder,
  setInclude,
  setIncludeMany,
  setLabel,
  splitCommand
} from '../dashboard/run-history.mjs';

// Synthetic repo with a recorder folder: no real project data.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-rh-'));
const REPO = { name: 'demo-repo', path: path.join(tmp, 'demo-repo') };
const FOLDER = path.join(REPO.path, 'tools', 'run-history');
const RUNS = path.join(FOLDER, '.local', 'runs', 'demo');
const ENV = { ...process.env, AI_KIT_HOME: path.join(tmp, 'home') };

const COLS =
  'run_id,run_type,parent_run_id,rerun_no,label,run_started_at,run_finished_at,run_status,team,runner,machine,env,branch,commit,module,spec_file,project,tc_id,title,status,attempts,duration_s,error';
function runFile(
  id,
  started,
  rows,
  { type = 'automation', parent = '', rerunNo = '', label = '', branch = 'main', end = true } = {}
) {
  const lines = ['#kc-run-history,v1', COLS];
  for (const [tc, status, error = ''] of rows) {
    lines.push(
      [
        id,
        type,
        parent,
        rerunNo,
        label,
        started,
        started,
        'complete',
        'GL',
        'Tester',
        'pc',
        'stage.example',
        branch,
        'abc1234',
        'demo',
        'a.spec.ts',
        'chromium',
        tc,
        `${tc} title`,
        status,
        status === 'Flaky' ? 2 : 1,
        '1.5',
        error ? `"${error}"` : ''
      ].join(',')
    );
  }
  if (end) lines.push(`#END,${rows.length}`);
  fs.mkdirSync(RUNS, { recursive: true });
  fs.writeFileSync(path.join(RUNS, `${id}.csv`), `${lines.join('\n')}\n`);
}

fs.mkdirSync(FOLDER, { recursive: true });
fs.writeFileSync(
  path.join(FOLDER, 'run-history.config.json'),
  JSON.stringify({
    version: 1,
    runsDir: '.local/runs',
    modules: {
      demo: {
        title: 'Demo module',
        sheet: {
          headerRow: 1,
          columns: { id: 'B', title: 'C', gl: 'D', kc: 'E', failCategory: 'F', ab: 'G' },
          show: ['F', 'G', 'H']
        }
      }
    },
    match: [
      { gl: '', result: 'Pending GL' },
      { kc: '', result: 'Pending KC' },
      { gl: 'Pass', kc: 'PASSED', result: 'Pass Matched' },
      { anyOf: { gl: 'Flaky', kc: 'FLAKY' }, result: 'Flaky - re-run' },
      { kc: 'FAILED', failCategory: 'Script failure (Fix needed)', result: 'Fix needed' },
      { gl: 'Fail', kc: 'FAILED', result: 'Fail Matched' },
      { result: 'Need attention' }
    ]
  })
);

// Run 1: all pass. Run 2: T2 fails (new failure), T3 flaky. Run 3: T2 fails again, T4 fails; rerun 1 passes T4.
runFile('r1', '2026-12-01T10:00:00Z', [
  ['T-1', 'Pass'],
  ['T-2', 'Pass'],
  ['T-3', 'Pass'],
  ['T-4', 'Pass']
]);
runFile(
  'r2',
  '2026-12-02T10:00:00Z',
  [
    ['T-1', 'Pass'],
    ['T-2', 'Fail', 'Timeout 30000ms exceeded'],
    ['T-3', 'Flaky'],
    ['T-4', 'Pass']
  ],
  { label: 'after fix', branch: 'feat' }
);
runFile('r3', '2026-12-03T10:00:00Z', [
  ['T-1', 'Pass'],
  ['T-2', 'Fail', 'Timeout 31000ms exceeded'],
  ['T-3', 'Pass'],
  ['T-4', 'Fail', 'Element not found']
]);
runFile(
  'r3a',
  '2026-12-03T11:00:00Z',
  [
    ['T-2', 'Fail', 'Timeout 30000ms exceeded'],
    ['T-4', 'Pass']
  ],
  { type: 'rerun', parent: 'r3', rerunNo: 1 }
);
runFile('broken', '2026-12-04T10:00:00Z', [['T-1', 'Pass']], { end: false });

test('a repo has run history only when its folder holds the config', () => {
  assert.equal(hasRunHistory(REPO, ENV), true);
  assert.equal(hasRunHistory({ name: 'other', path: path.join(tmp, 'other') }, ENV), false);
});

test('run files: end marker and BOM', () => {
  const ok = parseRunFile(
    `${String.fromCharCode(0xfeff)}#kc-run-history,v1\n${COLS}\nx,automation,,,,,,,,,,,,,,,,T-1,t,Pass,1,1,\n#END,1\n`
  );
  assert.equal(ok.complete, true);
  assert.equal(ok.rows[0].tc_id, 'T-1');
  assert.equal(parseRunFile('#kc-run-history,v1\nrun_id\nx\n').complete, false);
  assert.equal(parseRunFile('something else').complete, false);
});

test('column letters and status rules', () => {
  assert.equal(colIndex('A'), 0);
  assert.equal(colIndex('Z'), 25);
  assert.equal(colIndex('AB'), 27);
  assert.equal(colIndex('1'), -1);
  const rules = [
    { gl: '', result: 'P' },
    { anyOf: { gl: 'Flaky', kc: 'FLAKY' }, result: 'F' },
    { gl: 'pass', kc: ['passed', 'ok'], result: 'M' },
    { result: 'D' }
  ];
  assert.equal(computeMatch(rules, { gl: '', kc: 'PASSED' }), 'P');
  assert.equal(computeMatch(rules, { gl: 'Pass', kc: ' FLAKY ' }), 'F');
  assert.equal(computeMatch(rules, { gl: 'Pass', kc: 'OK' }), 'M');
  assert.equal(computeMatch(rules, { gl: 'Fail', kc: 'PASSED' }), 'D');
});

test('runs, reruns, latest results and what needs attention', () => {
  const v = runHistoryView(REPO, 'demo', ENV);
  assert.equal(v.module, 'demo');
  assert.equal(v.moduleTitle, 'Demo module');
  assert.equal(v.runs.length, 4, 'the incomplete file is not shown');
  assert.match(v.warnings.join(' '), /1 run file\(s\) are incomplete/);
  assert.equal(v.trend.length, 3, 'reruns are not separate points');
  // No partial run: nothing extra for "Show partial runs" (the toggle is not shown).
  assert.equal(v.gridAll, undefined);
  assert.equal(v.trendAll, undefined);
  assert.ok(v.tcs.every((x) => !('timelineAll' in x)));
  const r3 = v.runs.find((r) => r.id === 'r3');
  assert.equal(r3.reruns, 1);
  assert.equal(r3.firstRate, 50);
  assert.equal(r3.finalRate, 75);
  assert.equal(r3.passedOnRerun, 1);
  const t = Object.fromEntries(v.tcs.map((x) => [x.id, x]));
  assert.equal(t['T-4'].latest, 'Pass', 'the newest result (the rerun) wins');
  assert.equal(t['T-4'].passedOnRerun, true);
  assert.deepEqual(t['T-4'].timeline[2], { s: 'Pass', first: 'Fail', rr: true, cat: null });
  assert.equal(t['T-2'].latest, 'Fail');
  assert.equal(t['T-2'].streak, 2);
  assert.equal(t['T-3'].flakyRuns, 1);
  assert.deepEqual(v.attention.passedOnRerun, ['T-4']);
  assert.ok(v.attention.flaky.includes('T-3'));
  assert.equal(v.attention.errors.length, 1, 'errors grouped with the numbers ignored');
  assert.deepEqual(v.attention.errors[0].tcs, ['T-2']);
  assert.equal(v.latestRun.id, 'r3');
  assert.deepEqual(v.filters.branches, ['feat', 'main']);
  // Module progress reads the same latest results.
  const mr = moduleResults(REPO, ENV);
  const n = (s) => v.tcs.filter((x) => x.latest === s).length;
  assert.deepEqual(Object.keys(mr), ['demo']);
  assert.deepEqual(
    [mr.demo.passed, mr.demo.failed, mr.demo.flaky, mr.demo.skipped],
    [n('Pass'), n('Fail'), n('Flaky'), n('Skipped')]
  );
  const sources = new Set(v.tcs.map((t) => t.latestRun).filter(Boolean));
  const ends = v.runs
    .filter((r) => r.include && sources.has(r.id))
    .map((r) => r.finishedAt || r.startedAt)
    .sort((x, y) => Date.parse(x) - Date.parse(y));
  assert.equal(
    mr.demo.at,
    ends[ends.length - 1],
    'when the newest run that gave a current result ended (compared with the /qa triage time)'
  );
  assert.equal(moduleResults({ name: 'none', path: tmp }, ENV), null, 'no run history: null');
});

test('leaving a run out changes the trend and the latest results; the file stays', () => {
  setInclude(REPO.name, 'r3a', false, ENV);
  let v = runHistoryView(REPO, 'demo', ENV);
  assert.equal(v.tcs.find((x) => x.id === 'T-4').latest, 'Fail');
  assert.equal(v.runs.find((r) => r.id === 'r3').finalRate, 50);
  setInclude(REPO.name, 'r3', false, ENV);
  v = runHistoryView(REPO, 'demo', ENV);
  assert.equal(v.trend.length, 2);
  assert.equal(v.latestRun.id, 'r2');
  assert.equal(v.runs.find((r) => r.id === 'r3a').excludedByParent, true);
  assert.ok(fs.existsSync(path.join(RUNS, 'r3.csv')));
  setInclude(REPO.name, 'r3', true, ENV);
  setInclude(REPO.name, 'r3a', true, ENV);
  assert.equal(runHistoryView(REPO, 'demo', ENV).latestRun.id, 'r3');
  assert.equal(setInclude(REPO.name, '../x', false, ENV).error, 'unknown run');
});

test('label edits are kept outside the run file', () => {
  setLabel(REPO.name, 'r2', 'renamed', ENV);
  assert.equal(runHistoryView(REPO, 'demo', ENV).runs.find((r) => r.id === 'r2').label, 'renamed');
  setLabel(REPO.name, 'r2', '', ENV);
  assert.equal(runHistoryView(REPO, 'demo', ENV).runs.find((r) => r.id === 'r2').label, 'after fix');
});

test('sheet: join by TC ID, computed status, copy in sheet order with blank-ID rows kept', () => {
  const csv = [
    'No,TC ID,Title,GL result,KC result,Fail category,KC vs GL,Notes',
    '1,T-1,One,Pass,PASSED,,Pass Matched,ok',
    '2,T-2,Two,Pass,FAILED,Script failure (Fix needed),Need attention,flaky env',
    'section,,,,,,,',
    '3,T-9,Nine,,,,,',
    '4,t-4,Four,Fail,FAILED,,Fail Matched,'
  ].join('\n');
  const r = importRunSheet(
    REPO.name,
    { module: 'demo', name: 'cases.csv', data: Buffer.from(csv).toString('base64') },
    ENV
  );
  assert.equal(r.ok, true);
  const v = runHistoryView(REPO, 'demo', ENV);
  assert.equal(v.sheetSetup, true, 'the demo module has sheet columns');
  assert.equal(v.sheetPending, null, 'shown, so not pending');
  assert.deepEqual(
    v.columnCopy.map((x) => x.status),
    ['Pass', 'Fail', '', '', 'Pass'],
    'one line per sheet row, blank for the row without an ID and for a TC never run'
  );
  const t = Object.fromEntries(v.tcs.map((x) => [x.id, x]));
  assert.equal(t['T-1'].computedAb, 'Pass Matched');
  assert.equal(t['T-2'].computedAb, 'Fix needed');
  assert.equal(t['T-2'].abDiffers, true);
  assert.equal(t['T-4'].computedAb, 'Need attention', 'recorded Pass vs sheet FAILED');
  assert.equal(t['T-9'].inRuns, false);
  assert.equal(t['T-9'].computedAb, 'Pending GL');
  assert.deepEqual(
    v.sheet.columns.map((c) => c.name),
    ['Fail category', 'KC vs GL', 'Notes']
  );
  assert.match(v.warnings.join(' '), /1 TC\(s\) of the sheet have no recorded result/);
  assert.match(v.warnings.join(' '), /recorded TC\(s\) are not in the sheet: T-3/);
  assert.ok(v.breakdown.some((b) => b.name === 'Computed status'));
});

test('bad sheet input is refused', () => {
  assert.equal(
    importRunSheet(REPO.name, { module: '../x', name: 'a.csv', data: '' }, ENV).error,
    'pick a module first'
  );
  assert.ok(importRunSheet(REPO.name, { module: 'demo', name: 'a.pdf', data: 'eA==' }, ENV).error);
});

test('folder setting, missing config and the printable report', () => {
  assert.ok(setFolder(REPO.name, REPO.path, 'no/such/folder', ENV).error);
  fs.mkdirSync(path.join(REPO.path, 'elsewhere'), { recursive: true });
  assert.equal(setFolder(REPO.name, REPO.path, 'elsewhere', ENV).ok, true);
  const empty = runHistoryView(REPO, 'demo', ENV);
  assert.equal(empty.configFound, false);
  setFolder(REPO.name, REPO.path, '', ENV);
  const v = runHistoryView(REPO, 'demo', ENV);
  const html = runHistoryReport(v);
  assert.match(html, /Run history · Demo module/);
  assert.match(html, /Passed on rerun \(latest run\) \(1\)/);
  assert.doesNotMatch(html, /<script/i);
});

test('fail categories: suggested from the error, set by a person, carried to the next failure, used by the status rules', () => {
  const cfgFile = path.join(FOLDER, 'run-history.config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  cfg.failCategories = ['Product defect', 'Account gap', 'Script failure (Fix needed)'];
  cfg.failCategorySuggest = [
    { pattern: String.raw`\[Account gap\]`, value: 'Account gap' },
    { pattern: String.raw`\[Bad`, value: 'Not a listed value' }
  ];
  cfg.match = [{ gl: 'Fail', glCategory: 'Script failure (Fix needed)', result: 'Fix needed' }, { result: 'Other' }];
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));
  const MOD = path.join(FOLDER, '.local', 'runs', 'cats');
  const write = (id, started, rows) => {
    fs.mkdirSync(MOD, { recursive: true });
    const lines = [
      '#kc-run-history,v1',
      COLS,
      ...rows.map(([tc, st, err]) =>
        [
          id,
          'automation',
          '',
          '',
          '',
          started,
          started,
          'complete',
          'GL',
          'Tester',
          'pc',
          '',
          'main',
          'abc',
          'cats',
          'a.spec.ts',
          'p',
          tc,
          tc,
          st,
          1,
          '1',
          err
        ].join(',')
      ),
      `#END,${rows.length}`
    ];
    fs.writeFileSync(path.join(MOD, `${id}.csv`), `${lines.join('\n')}\n`);
  };
  write('c1', '2026-12-05T10:00:00Z', [
    ['C-1', 'Fail', 'Timeout 45000ms exceeded'],
    ['C-2', 'Fail', '[Account gap] QA_X missing'],
    ['C-3', 'Fail', '[Bad thing]']
  ]);
  write('c2', '2026-12-06T10:00:00Z', [
    ['C-1', 'Fail', 'Timeout 46000ms exceeded'],
    ['C-2', 'Pass', ''],
    ['C-3', 'Fail', 'other error']
  ]);

  let v = runHistoryView(REPO, 'cats', ENV);
  assert.deepEqual(v.failCategories, cfg.failCategories);
  const c1 = (t) => v.tcs.find((x) => x.id === t).timeline[0].cat;
  assert.deepEqual(c1('C-2'), { value: 'Account gap', source: 'suggested' });
  assert.equal(c1('C-1'), null, 'a plain timeout is left for a person');
  assert.equal(c1('C-3'), null, 'a suggestion outside the list is ignored');

  assert.ok(setCategory(REPO, { module: 'cats', runId: 'c1', tcs: ['C-1'], value: 'Nope' }, ENV).error);
  assert.ok(setCategory(REPO, { module: 'cats', runId: 'zz', tcs: ['C-1'], value: 'Account gap' }, ENV).error);
  assert.equal(
    setCategory(REPO, { module: 'cats', runId: 'c1', tcs: ['C-1', 'C-3'], value: 'Script failure (Fix needed)' }, ENV)
      .ok,
    true
  );
  assert.ok(fs.existsSync(path.join(MOD, 'categories.json')), 'stored next to the run files');

  v = runHistoryView(REPO, 'cats', ENV);
  const t = (id) => v.tcs.find((x) => x.id === id);
  assert.equal(t('C-1').timeline[0].cat.source, 'set');
  assert.deepEqual(
    t('C-1').timeline[1].cat,
    { value: 'Script failure (Fix needed)', source: 'carried' },
    'same error (numbers ignored) carries the category'
  );
  assert.equal(t('C-3').timeline[1].cat, null, 'a different error is not carried');
  assert.equal(t('C-1').category.value, 'Script failure (Fix needed)');
  assert.equal(t('C-2').category, null, 'no category while the latest result is not Fail');
  assert.deepEqual(v.latestRun.categories, [
    ['Script failure (Fix needed)', 1],
    ['(not set)', 1]
  ]);
  assert.equal(v.runs.find((r) => r.id === 'c2').categorised, 1);
  assert.equal(v.attention.errors.find((g) => g.tcs.includes('C-1')).runId, 'c2');

  const sheet = [
    'N,TC,T,GL,KC,X,AB,H',
    '1,C-1,x,Fail,FAILED,,Fail Matched,',
    '2,C-2,y,Pass,PASSED,,Pass Matched,'
  ].join('\n');
  importRunSheet(REPO.name, { module: 'cats', name: 's.csv', data: Buffer.from(sheet).toString('base64') }, ENV);
  cfg.modules.cats = {
    sheet: { headerRow: 1, columns: { id: 'B', gl: 'D', kc: 'E', failCategory: 'F', ab: 'G' }, show: [] }
  };
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));
  v = runHistoryView(REPO, 'cats', ENV);
  assert.equal(v.tcs.find((x) => x.id === 'C-1').computedAb, 'Fix needed', 'GL category drives the status rule');
  assert.deepEqual(
    v.columnCopy.map((x) => x.category),
    ['Script failure (Fix needed)', '']
  );

  assert.equal(setCategory(REPO, { module: 'cats', runId: 'c1', tcs: ['C-1'], value: '' }, ENV).ok, true);
  v = runHistoryView(REPO, 'cats', ENV);
  assert.equal(v.tcs.find((x) => x.id === 'C-1').timeline[0].cat, null, 'removed: back to no category');
});

test('run detail: TCs with first and final result, error groups, and the change against the run before', () => {
  for (const id of ['r1', 'r2', 'r3', 'r3a']) setInclude(REPO.name, id, true, ENV);
  const cfgFile = path.join(FOLDER, 'run-history.config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  cfg.rerunCommand = { all: 'rec --of {run}', some: 'rec --of {run} --only "^({tcs})$"' };
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));

  const v = runHistoryView(REPO, 'demo', ENV);
  assert.deepEqual(v.commands, {
    rerunAll: 'rec --of {run}',
    rerunSome: 'rec --of {run} --only "^({tcs})$"',
    run: false,
    stop: false,
    clean: false
  });
  const t = (id) => v.tcs.find((x) => x.id === id);
  assert.equal(t('T-3').flips, 0, 'Pass → Flaky → Pass is not a flip');
  assert.deepEqual([t('T-2').flips, t('T-2').passCount, t('T-2').ranCount], [1, 1, 3]);

  const d = runDetail(REPO, 'demo', 'r3', ENV);
  assert.equal(d.run.type, 'run');
  assert.deepEqual(
    d.rows.map((x) => [x.tc, x.status, x.final]),
    [
      ['T-2', 'Fail', 'Fail'],
      ['T-1', 'Pass', 'Pass'],
      ['T-3', 'Pass', 'Pass'],
      ['T-4', 'Fail', 'Pass']
    ].sort((a, b) => ({ Fail: 0, Pass: 2 })[a[2]] - { Fail: 0, Pass: 2 }[b[2]] || a[0].localeCompare(b[0]))
  );
  assert.equal(d.reruns.length, 1);
  assert.equal(d.compare.with.id, 'r2');
  assert.deepEqual([d.compare.fixed, d.compare.broke, d.compare.still], [[], [], ['T-2']]);
  assert.deepEqual(
    d.errors.map((g) => g.tcs),
    [['T-2']]
  );

  const rr = runDetail(REPO, 'demo', 'r3a', ENV);
  assert.equal(rr.run.type, 'rerun');
  assert.equal(rr.compare, null);
  assert.deepEqual(
    rr.errors.map((g) => [g.runId, g.tcs]),
    [['r3', ['T-2']]],
    'a rerun groups its failures under the original run'
  );

  const first = runDetail(REPO, 'demo', 'r1', ENV);
  assert.equal(first.compare, null, 'nothing before the first run');
  assert.ok(runDetail(REPO, 'demo', 'nope', ENV).error);
});

test('rerun from the dashboard: node + a script in the repo, values only inside words, open failures only', () => {
  assert.deepEqual(splitCommand('node a.mjs --only "^(x|y)$" --of {run}'), [
    'node',
    'a.mjs',
    '--only',
    '^(x|y)$',
    '--of',
    '{run}'
  ]);
  assert.equal(splitCommand('node "a'), null, 'an open quote is refused');

  const cfgFile = path.join(FOLDER, 'run-history.config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  const setCmd = (all, some) => fs.writeFileSync(cfgFile, JSON.stringify({ ...cfg, rerunCommand: { all, some } }));
  fs.writeFileSync(path.join(FOLDER, 'record.mjs'), '');
  setCmd(
    'node tools/run-history/record.mjs --failed --module {module} --of {run}',
    'node tools/run-history/record.mjs --failed --of {run} --only "^({tcs})$"'
  );

  // r3 still fails T-2 after its rerun (T-4 passed on the rerun). "All" sends the screen's own list (the `some`
  // template), so what runs is what the screen shows as still failing.
  const all = rerunPlan(REPO, { module: 'demo', runId: 'r3' }, ENV, '/bin/node');
  assert.equal(all.cmd, '/bin/node');
  assert.equal(all.cwd, REPO.path);
  assert.deepEqual(all.args, [path.join(FOLDER, 'record.mjs'), '--failed', '--of', 'r3', '--only', '^(T-2)$']);
  assert.equal(all.count, 1);
  // A repo with only the `all` template keeps using it.
  setCmd('node tools/run-history/record.mjs --failed --module {module} --of {run}', '');
  assert.deepEqual(rerunPlan(REPO, { module: 'demo', runId: 'r3' }, ENV).args.slice(1), [
    '--failed',
    '--module',
    'demo',
    '--of',
    'r3'
  ]);
  setCmd(
    'node tools/run-history/record.mjs --failed --module {module} --of {run}',
    'node tools/run-history/record.mjs --failed --of {run} --only "^({tcs})$"'
  );
  // A rerun left out with Include: its TC counts as failing again, and "all" sends it (the recorder's --exact runs it).
  setInclude(REPO.name, 'r3a', false, ENV);
  assert.deepEqual(rerunPlan(REPO, { module: 'demo', runId: 'r3' }, ENV).args.slice(-1), ['^(T-2|T-4)$']);
  setInclude(REPO.name, 'r3a', true, ENV);
  assert.equal(
    rerunPlan(REPO, { module: 'demo', runId: 'r3a' }, ENV).runId,
    'r3',
    'a rerun re-runs under its original run'
  );

  const some = rerunPlan(REPO, { module: 'demo', runId: 'r3', tcs: ['T-2'] }, ENV);
  assert.deepEqual(some.args.slice(-2), ['--only', '^(T-2)$'], 'the TC list stays one word');
  assert.match(
    rerunPlan(REPO, { module: 'demo', runId: 'r3', tcs: ['T-4'] }, ENV).error,
    /not failing/,
    'passed on the rerun: nothing to re-run'
  );
  assert.match(rerunPlan(REPO, { module: 'demo', runId: 'r3', tcs: ['T-2 --grep x'] }, ENV).error, /not valid/);
  assert.match(rerunPlan(REPO, { module: 'demo', runId: 'r1' }, ENV).error, /nothing failed/);
  assert.match(rerunPlan(REPO, { module: 'demo', runId: 'nope' }, ENV).error, /unknown run/);
  assert.match(rerunPlan(REPO, { module: 'other', runId: 'r3' }, ENV).error, /unknown module/);

  // A run recorded on a host that does not say it is a test environment is not re-run from the dashboard.
  const prodDir = path.join(path.dirname(RUNS), 'prod');
  fs.mkdirSync(prodDir, { recursive: true });
  fs.writeFileSync(
    path.join(prodDir, 'p1.csv'),
    fs
      .readFileSync(path.join(RUNS, 'r3.csv'), 'utf8')
      .replaceAll('r3,', 'p1,')
      .replaceAll('stage.example', 'app.example.com')
  );
  assert.match(rerunPlan(REPO, { module: 'prod', runId: 'p1' }, ENV).error, /does not look like a test environment/);
  // No recorded host: only when the repo's recorder checks the current host itself (rerunChecksHost).
  fs.writeFileSync(
    path.join(prodDir, 'p1.csv'),
    fs.readFileSync(path.join(RUNS, 'r3.csv'), 'utf8').replaceAll('r3,', 'p1,').replaceAll('stage.example', '')
  );
  assert.match(rerunPlan(REPO, { module: 'prod', runId: 'p1' }, ENV).error, /no recorded host/);
  fs.writeFileSync(cfgFile, JSON.stringify({ ...JSON.parse(fs.readFileSync(cfgFile, 'utf8')), rerunChecksHost: true }));
  assert.equal(rerunPlan(REPO, { module: 'prod', runId: 'p1' }, ENV).error, undefined, 'the recorder checks the host');
  fs.rmSync(prodDir, { recursive: true });

  setCmd('npx something {run}', '');
  assert.match(rerunPlan(REPO, { module: 'demo', runId: 'r3' }, ENV).error, /must start with/);
  setCmd('node ../outside.mjs {run}', '');
  assert.match(rerunPlan(REPO, { module: 'demo', runId: 'r3' }, ENV).error, /not found in the repo/);
  setCmd('node tools/run-history/missing.mjs {run}', '');
  assert.match(rerunPlan(REPO, { module: 'demo', runId: 'r3' }, ENV).error, /not found in the repo/);
  assert.match(rerunPlan(REPO, { module: 'demo', runId: 'r3', tcs: ['T-2'] }, ENV).error, /no rerunCommand.some/);
  fs.writeFileSync(cfgFile, JSON.stringify(cfg));
});

test('one default sheet layout for every module; a sheet that does not fit is highlighted', () => {
  const repo = { name: 'layout-repo', path: path.join(tmp, 'layout-repo') };
  const folder = path.join(repo.path, 'tools', 'run-history');
  fs.mkdirSync(path.join(folder, '.local', 'runs', 'mod-a'), { recursive: true });
  fs.writeFileSync(
    path.join(folder, 'run-history.config.json'),
    JSON.stringify({
      version: 1,
      runsDir: '.local/runs',
      tcIdPattern: '^\\s*([A-Z]{2,12}-(?:[A-Z]+-)?J?\\d+[A-Z]?)\\b',
      failCategories: ['Product defect', 'Script failure (Fix needed)'],
      sheet: {
        headerRow: 1,
        columns: { id: 'A', title: 'B', gl: 'C', kc: 'D', failCategory: 'E', ab: 'F' },
        show: ['E', 'F']
      },
      modules: {
        'mod-a': { title: 'Module A' },
        'mod-b': { title: 'Module B', sheet: { headerRow: 1, columns: { id: 'B' }, show: [] } }
      },
      match: [{ result: 'Need attention' }]
    })
  );
  const lines = [
    '#kc-run-history,v1',
    COLS,
    [
      'a1',
      'automation',
      '',
      '',
      '',
      '2026-12-01T10:00:00Z',
      '2026-12-01T10:00:00Z',
      'complete',
      'GL',
      'Tester',
      'pc',
      'stage.example',
      'main',
      'abc1234',
      'mod-a',
      'a.spec.ts',
      'chromium',
      'AB-1',
      'AB-1 t',
      'Pass',
      1,
      '1',
      ''
    ].join(','),
    '#END,1'
  ];
  fs.writeFileSync(path.join(folder, '.local', 'runs', 'mod-a', 'a1.csv'), `${lines.join('\n')}\n`);
  const csv = (rows) => Buffer.from(rows.map((r) => r.join(',')).join('\n')).toString('base64');
  const good = [
    ['TC ID', 'Title', 'GL', 'KC', 'Category', 'Status'],
    ['AB-1', 'One', 'Pass', 'PASSED', '', 'Pass Matched'],
    ['AB-2', 'Two', 'Fail', 'FAILED', 'Product defect', 'Fail Matched']
  ];
  assert.equal(importRunSheet(repo.name, { module: 'mod-a', name: 'good.csv', data: csv(good) }, ENV).ok, true);
  let v = runHistoryView(repo, 'mod-a', ENV);
  assert.equal(v.sheetLayout, 'default', 'a module without its own layout uses the default');
  assert.equal(v.sheet.rows, 2);
  assert.deepEqual(v.sheetIssues, [], 'a sheet in the default layout fits');
  // Another layout read with the default: TC IDs in B, other values in D and E, too narrow.
  const other = [
    ['No', 'TC ID', 'Result', 'Notes'],
    ['1', 'AB-1', 'ok', 'x'],
    ['2', 'AB-2', 'bad', 'y']
  ];
  importRunSheet(repo.name, { module: 'mod-a', name: 'other.csv', data: csv(other) }, ENV);
  v = runHistoryView(repo, 'mod-a', ENV);
  assert.ok(
    v.sheetIssues.some((i) => /column A \(TC ID\): only 0 of 2/.test(i)),
    v.sheetIssues.join(' | ')
  );
  assert.ok(v.sheetIssues.some((i) => /ends before column F/.test(i)));
  assert.ok(v.sheetIssues.some((i) => /column D \(KC result\)/.test(i)));
  assert.match(v.warnings.join(' '), /does not fit the default sheet layout/);
  assert.equal(v.sheet.rows, 0, 'rows whose ID is not a TC ID do not join the runs');
  assert.deepEqual(
    v.tcs.map((t) => t.id),
    ['AB-1'],
    'no made-up TCs from the other layout'
  );
  // A module's own layout wins over the default.
  assert.equal(runHistoryView(repo, 'mod-b', ENV).sheetLayout, 'module');
});

test('review fixes: skipped in a rerun is not fixed, partial runs are not the latest run, categories, sheet compare, lock', () => {
  const repo = { name: 'fix-repo', path: path.join(tmp, 'fix-repo') };
  const folder = path.join(repo.path, 'tools', 'run-history');
  const runs = path.join(folder, '.local', 'runs', 'mod');
  fs.mkdirSync(runs, { recursive: true });
  fs.writeFileSync(
    path.join(folder, 'run-history.config.json'),
    JSON.stringify({
      version: 1,
      runsDir: '.local/runs',
      failCategories: ['Product defect', 'Script failure (Fix needed)'],
      failCategorySuggest: [{ pattern: 'Timeout', value: 'Product defect' }],
      sheet: { headerRow: 1, columns: { id: 'A', gl: 'B', kc: 'C', ab: 'D' }, show: [] },
      modules: { mod: { title: 'Mod' } },
      match: [
        { gl: '', result: 'Pending GL' },
        { gl: 'Fail', glCategory: 'Script failure (Fix needed)', result: 'Fix needed' },
        { kc: '', result: 'Pending KC' },
        { result: 'Need attention' }
      ]
    })
  );
  const head = 'run_id,run_type,parent_run_id,rerun_no,run_started_at,run_status,run_scope,env,tc_id,status,error';
  const write = (id, started, rows, { type = 'automation', parent = '', scope = 'full', status = 'complete' } = {}) =>
    fs.writeFileSync(
      path.join(runs, `${id}.csv`),
      [
        '#kc-run-history,v1',
        head,
        ...rows.map(([tc, st, err = '']) =>
          [
            id,
            type,
            parent,
            type === 'rerun' ? 1 : '',
            started,
            status,
            type === 'rerun' ? '' : scope,
            'stage.example',
            tc,
            st,
            err
          ].join(',')
        ),
        `#END,${rows.length}`
      ].join('\n') + '\n'
    );
  // P1: TC-1..3 fail, TC-4 passes. Its rerun skips TC-1 and fixes TC-2.
  write('P1', '2026-12-01T10:00:00Z', [
    ['TC-1', 'Fail', 'Timeout 30000ms'],
    ['TC-2', 'Fail'],
    ['TC-3', 'Fail', 'Locator not found'],
    ['TC-4', 'Pass']
  ]);
  write(
    'P1R1',
    '2026-12-01T11:00:00Z',
    [
      ['TC-1', 'Skipped'],
      ['TC-2', 'Pass'],
      ['TC-4', 'Fail']
    ],
    { type: 'rerun', parent: 'P1' }
  );
  let v = runHistoryView(repo, 'mod', ENV);
  assert.deepEqual(
    v.latestRun.final,
    { total: 4, Pass: 2, Fail: 2, Flaky: 0, Skipped: 0 },
    'TC-1 stays Fail; TC-4 (passed in P1) keeps its result'
  );
  assert.equal(v.latestRun.finalRate, 50);
  assert.deepEqual(v.latestRun.open.sort(), ['TC-1', 'TC-3']);
  // Skipped in the rerun is not a result: TC-1's newest result stays its failure (grid, sheet copy, Module progress).
  assert.deepEqual(
    [v.tcs.find((t) => t.id === 'TC-1').latest, v.tcs.find((t) => t.id === 'TC-1').latestRun],
    ['Fail', 'P1']
  );
  assert.equal(moduleResults(repo, ENV).mod.skipped, 0);
  assert.equal(
    moduleResults(repo, ENV).mod.at,
    '2026-12-01T11:00:00.000Z',
    'times are read as UTC ISO, the recorder format'
  );
  // A rerun that only skipped changed no result, so it does not move the module time.
  write('P1R2', '2026-12-01T12:00:00Z', [['TC-1', 'Skipped', 'did not run: setup-admin failed']], {
    type: 'rerun',
    parent: 'P1'
  });
  assert.equal(moduleResults(repo, ENV).mod.at, '2026-12-01T11:00:00.000Z', 'skip-only rerun: time unchanged');
  assert.equal(
    runHistoryView(repo, 'mod', ENV).tcs.find((t) => t.id === 'TC-1').lastError.error,
    'Timeout 30000ms',
    'the last error is a failure, not a did-not-run reason'
  );
  fs.rmSync(path.join(runs, 'P1R2.csv'));
  // Times are read as times: 12:30+02:00 is 10:30Z, before P1R1's 11:00Z, though it sorts after it as text. So
  // P1R1 (TC-4 Fail) stays TC-4's newest result and the module time stays P1R1's.
  write('P1R3', '2026-12-01T12:30:00+02:00', [['TC-4', 'Pass']], { type: 'rerun', parent: 'P1' });
  v = runHistoryView(repo, 'mod', ENV);
  assert.deepEqual(
    [v.tcs.find((t) => t.id === 'TC-4').latest, v.tcs.find((t) => t.id === 'TC-4').latestRun],
    ['Fail', 'P1R1'],
    'offset time: run order by time'
  );
  assert.equal(v.runs.find((r) => r.id === 'P1R3').startedAt, '2026-12-01T10:30:00.000Z');
  assert.equal(moduleResults(repo, ENV).mod.at, '2026-12-01T11:00:00.000Z', 'offset time: module time by time');
  fs.rmSync(path.join(runs, 'P1R3.csv'));
  // A date-time with no zone is UTC (the recorder's convention), whatever this machine's zone: 10:30 is before 11:00Z.
  write('P1R3', '2026-12-01T10:30:00', [['TC-4', 'Pass']], { type: 'rerun', parent: 'P1' });
  v = runHistoryView(repo, 'mod', ENV);
  assert.equal(v.runs.find((r) => r.id === 'P1R3').startedAt, '2026-12-01T10:30:00.000Z', 'no zone: read as UTC');
  assert.deepEqual(
    [v.tcs.find((t) => t.id === 'TC-4').latest, v.tcs.find((t) => t.id === 'TC-4').latestRun],
    ['Fail', 'P1R1']
  );
  fs.rmSync(path.join(runs, 'P1R3.csv'));

  // A later run of one TC (partial) is not the latest run or a trend point; its result is still the TC's newest.
  write('P2', '2026-12-02T10:00:00Z', [['TC-3', 'Pass']], { scope: 'partial' });
  // A stopped run written before run_scope existed counts as partial too.
  write(
    'P3',
    '2026-12-02T11:00:00Z',
    [
      ['TC-4', 'Pass'],
      ['TC-6', 'Fail']
    ],
    { scope: '', status: 'interrupted' }
  );
  v = runHistoryView(repo, 'mod', ENV);
  assert.equal(v.latestRun.id, 'P1');
  assert.deepEqual(
    v.trend.map((t) => t.id),
    ['P1']
  );
  assert.deepEqual(
    v.grid.map((g) => g.id),
    ['P1']
  );
  assert.equal(v.tcs.find((t) => t.id === 'TC-3').latest, 'Pass', 'the partial run still gives the newest result');
  assert.deepEqual(
    v.runs
      .filter((r) => r.scope === 'partial')
      .map((r) => r.id)
      .sort(),
    ['P2', 'P3']
  );
  // "Show partial runs": every included run as a column and trend point, partial ones too, sent next to the default
  // (full runs only, unchanged). A TC a partial run did not run has no cell there; the TC numbers stay on full runs.
  assert.deepEqual(
    v.gridAll.map((g) => [g.id, g.scope]),
    [
      ['P1', 'full'],
      ['P2', 'partial'],
      ['P3', 'partial']
    ]
  );
  assert.deepEqual(
    v.trendAll.map((t) => [t.id, t.scope]),
    v.gridAll.map((g) => [g.id, g.scope])
  );
  assert.equal(v.trendAll[1].counts.Pass, 1, 'a partial run counts only its own TCs');
  const tc3 = v.tcs.find((t) => t.id === 'TC-3');
  assert.equal(tc3.timeline.length, 1, 'the default timeline is unchanged');
  assert.equal(tc3.timelineAll.length, 3);
  assert.equal(tc3.timelineAll[1].s, 'Pass', 'the partial run has its own cell');
  assert.equal(tc3.timelineAll[2], null, 'not in that partial run');
  assert.equal(tc3.ranCount, tc3.timeline.filter(Boolean).length, 'passed / ran still counts full runs only');
  // Select all in the Runs table: leave every run out, then bring them all back, in one call each.
  const ids = v.runs.map((r) => r.id);
  assert.equal(setIncludeMany(repo.name, ids, false, ENV).count, ids.length);
  assert.equal(runHistoryView(repo, 'mod', ENV).runs.filter((r) => r.include).length, 0);
  assert.equal(runHistoryView(repo, 'mod', ENV).latestRun, null);
  assert.ok(setIncludeMany(repo.name, ids, true, ENV).ok);
  assert.ok(runHistoryView(repo, 'mod', ENV).runs.every((r) => r.include));
  assert.equal(setIncludeMany(repo.name, ['../x'], true, ENV).error, 'unknown run');
  assert.equal(setIncludeMany(repo.name, [], true, ENV).error, 'unknown run');
  // ...and it counts for the full run before it, like a rerun (the recorder merges it into the saved failures too):
  // TC-3 is fixed, TC-6 (not in P1) is not added, and the rerun list no longer holds TC-3.
  assert.deepEqual(v.latestRun.final, { total: 4, Pass: 3, Fail: 1, Flaky: 0, Skipped: 0 });
  assert.deepEqual(v.latestRun.open, ['TC-1']);
  const d1 = runDetail(repo, 'mod', 'P1', ENV);
  assert.deepEqual(
    d1.partials.map((x) => x.id),
    ['P2', 'P3'],
    'the run detail names them'
  );
  assert.equal(d1.rows.find((r) => r.tc === 'TC-3').final, 'Pass');

  // Categories: a person's choice for an error is carried to the same error later, before a suggestion.
  setCategory(repo, { module: 'mod', runId: 'P1', tcs: ['TC-1'], value: 'Script failure (Fix needed)' }, ENV);
  write('P4', '2026-12-03T10:00:00Z', [
    ['TC-1', 'Fail', 'Timeout 31000ms'],
    ['TC-5', 'Fail', 'Timeout 30000ms']
  ]);
  v = runHistoryView(repo, 'mod', ENV);
  const cat = (id) => v.tcs.find((t) => t.id === id).category;
  assert.deepEqual(
    [cat('TC-1').value, cat('TC-1').source],
    ['Script failure (Fix needed)', 'carried'],
    'the person beats the suggestion'
  );
  assert.deepEqual(
    [cat('TC-5').value, cat('TC-5').source],
    ['Product defect', 'suggested'],
    'no earlier choice: the suggestion'
  );

  // Sheet compare: the dashboard-only glCategory rule does not flag a row the sheet's formula cannot know.
  const csv = ['TC ID,GL,KC,Status', 'TC-1,Fail,,Pending KC'].join('\n');
  importRunSheet(repo.name, { module: 'mod', name: 's.csv', data: Buffer.from(csv).toString('base64') }, ENV);
  v = runHistoryView(repo, 'mod', ENV);
  const t1 = v.tcs.find((t) => t.id === 'TC-1');
  assert.equal(t1.computedAb, 'Fix needed', 'the dashboard still shows its own rule');
  assert.equal(t1.abDiffers, false, 'the sheet says Pending KC, as its formula would');

  // A partial run after the next full run (P4) counts for P4, not for P1.
  write(
    'P5',
    '2026-12-04T10:00:00Z',
    [
      ['TC-5', 'Pass'],
      ['TC-9', 'Fail']
    ],
    { scope: 'partial' }
  );
  v = runHistoryView(repo, 'mod', ENV);
  assert.equal(v.latestRun.id, 'P4');
  assert.deepEqual(v.latestRun.open, ['TC-1']);
  assert.deepEqual(v.runs.find((r) => r.id === 'P1').open, ['TC-1']);
  assert.deepEqual(
    runDetail(repo, 'mod', 'P1', ENV).partials.map((x) => x.id),
    ['P2', 'P3']
  );

  // "Against the run before": a full run is compared with the full run before it (P4 with P1 after its rerun and
  // partial runs), never with a partial run in between.
  const c4 = runDetail(repo, 'mod', 'P4', ENV).compare;
  assert.equal(c4.with.id, 'P1');
  assert.deepEqual([c4.still, c4.added, c4.gone], [['TC-1'], ['TC-5'], ['TC-2', 'TC-3', 'TC-4']]);
  // A partial run is compared with the full run it counts for, as that run stood when it started, and lists nothing
  // as "not in this run": P2 fixed TC-3, which P1's rerun had left failing.
  const c2 = runDetail(repo, 'mod', 'P2', ENV).compare;
  assert.deepEqual([c2.with.id, c2.with.scope, c2.fixed, c2.still, c2.gone], ['P1', 'full', ['TC-3'], [], []]);
  const c5 = runDetail(repo, 'mod', 'P5', ENV).compare;
  assert.deepEqual([c5.with.id, c5.fixed, c5.added], ['P4', ['TC-5'], ['TC-9']]);

  // A category is saved by the run ID the file records, whatever the file is called; reruns have none of their own.
  fs.renameSync(path.join(runs, 'P4.csv'), path.join(runs, 'p4-copied-in.csv'));
  assert.deepEqual(setCategory(repo, { module: 'mod', runId: 'P4', tcs: ['TC-5'], value: 'Product defect' }, ENV), {
    ok: true,
    count: 1
  });
  assert.ok(setCategory(repo, { module: 'mod', runId: 'P1R1', tcs: ['TC-1'], value: 'Product defect' }, ENV).error);
  assert.ok(
    setCategory(repo, { module: '..', runId: 'P4', tcs: ['TC-5'], value: 'Product defect' }, ENV).error,
    'no climbing out of the runs folder'
  );

  // The recorder's lock: a live process holds it; a gone one does not.
  const lock = path.join(folder, '.local', 'run.lock');
  assert.equal(runLock(repo, ENV), null);
  fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, startedAt: '2026-12-11T10:00:00Z', args: 'tests/x' }));
  assert.equal(runLock(repo, ENV).pid, process.pid);
  fs.writeFileSync(lock, JSON.stringify({ pid: 2147483646 }));
  assert.equal(runLock(repo, ENV), null, 'stale');
  // After Stop: the lock is removed only while it names the stopped process.
  assert.equal(runLockFile(repo, ENV), lock);
  assert.equal(clearRunLock(lock, 12345), false);
  assert.equal(fs.existsSync(lock), true);
  assert.equal(clearRunLock(lock, 2147483646), true);
  assert.equal(fs.existsSync(lock), false);
  assert.equal(clearRunLock(lock, 2147483646), false, 'nothing left to remove');
});

test('run time and slow TCs, compare any two runs, error history, RCA sheet, AI prompts and suggestions', () => {
  const repo = { name: 'more-repo', path: path.join(tmp, 'more-repo') };
  const folder = path.join(repo.path, 'tools', 'run-history');
  const runs = path.join(folder, '.local', 'runs', 'mod');
  fs.mkdirSync(runs, { recursive: true });
  const cats = ['Product defect', 'Environment issue', 'Script failure (Fix needed)', 'Session limit (re-run)'];
  fs.writeFileSync(
    path.join(folder, 'run-history.config.json'),
    JSON.stringify({
      version: 1,
      runsDir: '.local/runs',
      failCategories: cats,
      failCategorySuggest: [
        { pattern: '^(?!.*expect\\().*(session lost|logged out)', value: 'Session limit (re-run)' }
      ],
      rcaSheet: {
        types: [
          { type: 'Dev to Fix', responsible: 'KC To Check', categories: ['Product defect'] },
          {
            type: 'Automation Script',
            responsible: 'QA GL',
            categories: ['Script failure (Fix needed)', 'Session limit (re-run)']
          }
        ]
      },
      modules: { mod: { title: 'Mod & Co' } }
    })
  );
  const head =
    'run_id,run_type,parent_run_id,rerun_no,label,run_started_at,run_finished_at,run_status,run_scope,branch,tc_id,title,status,duration_s,error,spec_file';
  const write = (id, started, finished, rows, { type = 'automation', parent = '', label = '', branch = 'main' } = {}) =>
    fs.writeFileSync(
      path.join(runs, `${id}.csv`),
      [
        '#kc-run-history,v1',
        head,
        ...rows.map(([tc, st, d, err = '']) =>
          [
            id,
            type,
            parent,
            type === 'rerun' ? 1 : '',
            label,
            started,
            finished,
            'complete',
            type === 'rerun' ? '' : 'full',
            branch,
            tc,
            `${tc} title`,
            st,
            d,
            err,
            `${tc.toLowerCase()}.spec.ts`
          ].join(',')
        ),
        `#END,${rows.length}`
      ].join('\n') + '\n'
    );
  // TC-1 passes in ~10 s, then 40 s in R3 (got slower). TC-2 fails with the same error in R1 and R3, fixed in R2.
  write('R1', '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z', [
    ['TC-1', 'Pass', 10],
    ['TC-2', 'Fail', 30, 'Timeout 30000ms waiting for #save'],
    ['TC-3', 'Pass', 5]
  ]);
  write(
    'R2',
    '2026-12-02T10:00:00Z',
    '2026-12-02T11:10:00Z',
    [
      ['TC-1', 'Pass', 12],
      ['TC-2', 'Pass', 8],
      ['TC-3', 'Pass', 5]
    ],
    { label: 'after FE 14403', branch: 'fe-14403' }
  );
  write('R3', '2026-12-03T10:00:00Z', '2026-12-03T12:00:00Z', [
    ['TC-1', 'Pass', 40],
    ['TC-2', 'Fail', 31, 'Timeout 31000ms waiting for #save'],
    ['TC-3', 'Fail', 6, 'Admin session lost on Providers'],
    ['TC-4', 'Fail', 9, 'Unknown thing broke']
  ]);
  write('R3R1', '2026-12-03T13:00:00Z', '2026-12-03T13:05:00Z', [['TC-4', 'Fail', 9, 'Unknown thing broke']], {
    type: 'rerun',
    parent: 'R3'
  });

  let v = runHistoryView(repo, 'mod', ENV);
  // Run time: wall time per trend point, the reruns apart; the latest against the median of the runs before.
  assert.deepEqual(
    v.trend.map((t) => t.durationS),
    [3600, 4200, 7200]
  );
  assert.equal(v.trend[2].rerunS, 300);
  assert.equal(v.runs.find((r) => r.id === 'R2').durationS, 4200);
  assert.deepEqual(v.slow.runTime, { latest: 7200, usual: 3900, runs: 2 });
  assert.deepEqual(
    v.slow.slowest.map((t) => t.id),
    ['TC-1', 'TC-2', 'TC-4', 'TC-3']
  );
  assert.deepEqual(
    v.slow.slower.map((t) => [t.id, t.duration, t.usual]),
    [['TC-1', 40, 11]],
    'passing TCs only, 1.5x and 15 s over the median'
  );
  // Run time tab: each TC's time per shown run, its usual (median of earlier passing runs), and each run's TC time.
  const tc1 = v.tcs.find((x) => x.id === 'TC-1');
  assert.deepEqual([tc1.times, tc1.usualTime], [[10, 12, 40], 11]);
  assert.deepEqual(v.tcs.find((x) => x.id === 'TC-4').times, [null, null, 9]);
  assert.equal(v.tcs.find((x) => x.id === 'TC-2').usualTime, null, 'passed in only one earlier run');
  assert.equal(v.runs.find((r) => r.id === 'R3').tcTimeS, 86);

  // Compare any two runs, either order.
  const c = compareRuns(repo, 'mod', 'R3', 'R1', ENV);
  assert.deepEqual([c.a.id, c.b.id], ['R1', 'R3']);
  assert.deepEqual(c.still, ['TC-2']);
  assert.deepEqual(c.broke, ['TC-3']);
  assert.deepEqual(c.added, ['TC-4']);
  assert.equal(compareRuns(repo, 'mod', 'R2', 'R3', ENV).a.label, 'after FE 14403');
  assert.ok(compareRuns(repo, 'mod', 'R3', 'R3R1', ENV).error, 'not a rerun');

  // Error history: the timeout is open since R1, in 2 of 3 runs; each latest error group says so.
  const t = v.errorHistory.find((h) => h.error.startsWith('Timeout'));
  assert.deepEqual([t.firstRun, t.runs, t.since, t.open, t.tcs], ['R1', 2, 3, true, ['TC-2']]);
  assert.deepEqual(v.attention.errors.find((g) => g.tcs.includes('TC-2')).seen, {
    firstAt: '2026-12-01T10:00:00.000Z',
    runs: 2,
    since: 3
  });
  // Session-limit pattern from the config.
  assert.deepEqual(v.tcs.find((x) => x.id === 'TC-3').category.value, 'Session limit (re-run)');

  // RCA sheet in the team layout: summary, then one row per TC still failing.
  const rca = rcaSheet(repo, 'mod', 'R3', ENV);
  const lines = rca.csv.split('\r\n');
  assert.equal(rca.name, 'RCA Mod & Co - 2026-12-03.csv');
  assert.equal(lines[0], 'RCA Type,Responsible,Failed cases');
  assert.equal(lines[1], 'Dev to Fix,KC To Check,0');
  assert.equal(lines[2], 'Automation Script,QA GL,1', 'the session-limit TC');
  assert.equal(lines[3], 'Not categorised,QA GL (to review),2');
  assert.deepEqual(lines.slice(4, 7), [
    'Total failed,,3',
    'Total passed,,1',
    '"Total executed (full run 2026-12-03, + 1 rerun(s))",,4'
  ]);
  assert.equal(lines[8], 'Test Case ID,Module / Feature,RCA Type,Responsible,RCA,Details (run 2026-12-03)');
  assert.equal(
    lines[10],
    'TC-3,title,Automation Script,QA GL,Session limit (re-run),Admin session lost on Providers',
    'the TC ID only in its own column'
  );
  assert.ok(rcaSheet(repo, 'mod', 'R3R1', ENV).error);

  // AI triage prompt: built from the run files, read-only, the categories to pick from.
  const { key } = v.attention.errors.find((g) => g.tcs.includes('TC-4'));
  const tri = aiTriagePlan(repo, { module: 'mod', runId: 'R3', key }, ENV);
  assert.match(tri.prompt, /Read-only/);
  assert.match(tri.prompt, /TC-4: TC-4 title \(tc-4\.spec\.ts\)/);
  assert.match(tri.prompt, /Category: <one of: Product defect \| Environment issue/);
  assert.ok(aiTriagePlan(repo, { module: 'mod', runId: 'R3', key: 'nope' }, ENV).error);
  // A run written with an offset: the RCA date and the prompt's clock are the run's own (01:30 on the 5th), not UTC
  // (20:00 on the 4th); its time still orders it as UTC.
  write('R4', '2026-12-05T01:30:00+05:30', '2026-12-05T02:00:00+05:30', [['TC-5', 'Fail', 3, 'Boom on save']]);
  const r4 = runHistoryView(repo, 'mod', ENV);
  assert.deepEqual([r4.latestRun.id, r4.runs.find((r) => r.id === 'R4').startedAt], ['R4', '2026-12-04T20:00:00.000Z']);
  assert.equal(rcaSheet(repo, 'mod', 'R4', ENV).name, 'RCA Mod & Co - 2026-12-05.csv');
  const k4 = r4.attention.errors.find((g) => g.tcs.includes('TC-5')).key;
  assert.match(aiTriagePlan(repo, { module: 'mod', runId: 'R4', key: k4 }, ENV).prompt, /Run of 2026-12-05 01:30 /);
  fs.rmSync(path.join(runs, 'R4.csv'));

  // AI categories: only groups with no category; the answer is checked against the ids and the config's list.
  const plan = aiCategoryPlan(repo, { module: 'mod', runId: 'R3' }, ENV);
  assert.equal(plan.count, 2, 'the timeout and the unknown error; the session one has a pattern');
  const unknown = plan.request.groups.find((g) => g.key.startsWith('Unknown'));
  const answer = `Here you go.\n\`\`\`json\n{"suggestions":[{"id":"${unknown.id}","category":"Product defect","why":"the page shows an error"},{"id":"g9","category":"Product defect"},{"id":"${plan.request.groups.find((g) => g !== unknown).id}","category":"Not a category"}]}\n\`\`\``;
  assert.deepEqual(saveAiCategories(repo, plan.request, answer, ENV), { saved: 1, of: 2 });
  v = runHistoryView(repo, 'mod', ENV);
  assert.deepEqual(
    [v.tcs.find((x) => x.id === 'TC-4').category.value, v.tcs.find((x) => x.id === 'TC-4').category.source],
    ['Product defect', 'ai']
  );
  assert.equal(v.tcs.find((x) => x.id === 'TC-2').category.value, '', 'an answer with an unknown category is not kept');
  assert.equal(
    aiCategoryPlan(repo, { module: 'mod', runId: 'R3' }, ENV).count,
    1,
    'a suggested group is not asked again'
  );
  // The asked form is plain lines without quotes (on Windows a .cmd shim drops quotes and line breaks from the prompt).
  assert.match(plan.prompt, /SUGGEST <group id> :: <category> :: /);
  assert.doesNotMatch(plan.prompt, /```|\{"/);
  const other = plan.request.groups.find((g) => g !== unknown);
  const lineAnswer = `Done.\n- \`SUGGEST ${other.id} :: environment issue :: the stage server timed out\`\nSUGGEST g9 :: Product defect :: unknown group`;
  assert.deepEqual(
    saveAiCategories(repo, plan.request, lineAnswer, ENV),
    { saved: 1, of: 2 },
    'case and markdown tolerated; unknown ids dropped'
  );
  v = runHistoryView(repo, 'mod', ENV);
  assert.deepEqual(
    [v.tcs.find((x) => x.id === 'TC-2').category.value, v.tcs.find((x) => x.id === 'TC-2').category.why],
    ['Environment issue', 'the stage server timed out']
  );
  // A person's choice wins over the AI suggestion.
  setCategory(repo, { module: 'mod', runId: 'R3', tcs: ['TC-4'], value: 'Environment issue' }, ENV);
  v = runHistoryView(repo, 'mod', ENV);
  assert.equal(v.tcs.find((x) => x.id === 'TC-4').category.source, 'set');
  assert.deepEqual(saveAiCategories(repo, plan.request, 'no json here', ENV), { saved: 0, of: 2 });
});

test('CSV cells a spreadsheet would run as a formula show as text; plain numbers stay numbers', () => {
  for (const [v, want] of [
    ['=HYPERLINK("x")', '\'=HYPERLINK("x")'],
    ['+cmd', "'+cmd"],
    ['-1+2', "'-1+2"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\tx', "'\tx"],
    ['-3', '-3'],
    ['+1.5', '+1.5'],
    ['50%', '50%'],
    ['Error: expected 1', 'Error: expected 1'],
    ['', ''],
    [7, '7']
  ]) {
    assert.equal(noFormula(v), want, JSON.stringify(v));
  }
});
