// Run reports: HTML-only copies of the Playwright reports of recorded runs (dashboard/run-reports.mjs, server routes).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readZip, writeZip } from '../dashboard/html-report.mjs';
import {
  allureZip,
  deleteReport,
  keepAllure,
  listReports,
  matchRun,
  pinReport,
  reportDirs,
  reportFile,
  reportIds,
  reportZip,
  setReportKeep,
  syncReports,
  syncReportsAsync,
  withReports
} from '../dashboard/run-reports.mjs';
import { createServer } from '../dashboard/server.mjs';

// Synthetic repo with a recorder folder and report folders: no real project data.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-reports-'));
const ROOT = path.join(tmp, 'repos');
const REPO = { name: 'demo-repo', path: path.join(ROOT, 'demo-repo') };
const FOLDER = path.join(REPO.path, 'tools', 'run-history');
const ENV = { ...process.env, AI_KIT_HOME: path.join(tmp, 'home'), AI_KIT_PROJECT_CONFIG: path.join(tmp, 'none.json') };
const STORE = path.join(tmp, 'home', 'run-history', 'reports', REPO.name);

fs.mkdirSync(path.join(REPO.path, '.git'), { recursive: true });
fs.mkdirSync(FOLDER, { recursive: true });
fs.writeFileSync(
  path.join(FOLDER, 'run-history.config.json'),
  JSON.stringify({ version: 1, runsDir: '.local/runs', modules: { alpha: { title: 'Alpha module' } } })
);

const HEAD =
  'run_id,run_type,parent_run_id,rerun_no,label,run_started_at,run_finished_at,run_status,run_scope,branch,tc_id,status';
/** A recorded run of `module` from `start` to `end` (ISO), with rows [tc, status]. */
function runFile(module, id, start, end, rows, { type = 'automation', parent = '', label = '' } = {}) {
  const dir = path.join(FOLDER, '.local', 'runs', module);
  fs.mkdirSync(dir, { recursive: true });
  const lines = [
    '#kc-run-history,v1',
    HEAD,
    ...rows.map(([tc, st]) =>
      [id, type, parent, type === 'rerun' ? 1 : '', label, start, end, 'complete', 'full', 'main', tc, st].join(',')
    ),
    `#END,${rows.length}`
  ];
  fs.writeFileSync(path.join(dir, `${id}.csv`), `${lines.join('\n')}\n`);
}

/** A small Playwright-shaped HTML report in `rel` (inside the repo) that started at `start`. */
function report(rel, start, { failed = 1 } = {}) {
  const dir = path.join(REPO.path, rel);
  const result = {
    status: failed ? 'failed' : 'passed',
    attachments: [
      { name: 'screenshot', contentType: 'image/png', path: 'data/shot.png' },
      { name: 'error-context', contentType: 'text/markdown', path: 'data/ctx.md' },
      { name: 'trace', contentType: 'application/zip', path: 'data/trace.zip' }
    ],
    steps: []
  };
  const zip = writeZip([
    {
      name: 'f1.json',
      data: Buffer.from(JSON.stringify({ fileId: 'f1', tests: [{ testId: 't1', results: [result] }] }))
    },
    {
      name: 'report.json',
      data: Buffer.from(
        JSON.stringify({
          startTime: Date.parse(start),
          duration: 90_000,
          stats: { total: 2, expected: 2 - failed, unexpected: failed, flaky: 0, skipped: 0 },
          files: []
        })
      )
    }
  ]).toString('base64');
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><div id=root></div><template id="playwrightReportBase64">data:application/zip;base64,${zip}</template><script>/*app*/</script>`
  );
  fs.writeFileSync(path.join(dir, 'data', 'shot.png'), Buffer.alloc(40_000, 1));
  fs.writeFileSync(path.join(dir, 'data', 'trace.zip'), Buffer.alloc(90_000, 2));
  fs.writeFileSync(path.join(dir, 'data', 'ctx.md'), '- heading "Users"');
  return dir;
}

// Runs: alpha A1 (full) and its rerun A1R, beta B1. Reports: A1 in an archive and in playwright-report (the same
// run twice), A1R in another archive, one of a run that was not recorded, and a broken one.
runFile(
  'alpha',
  'A1',
  '2026-12-01T10:00:00Z',
  '2026-12-01T10:30:00Z',
  [
    ['TC-1', 'Pass'],
    ['TC-2', 'Fail']
  ],
  { label: 'nightly' }
);
runFile('alpha', 'A1R', '2026-12-01T11:00:00Z', '2026-12-01T11:05:00Z', [['TC-2', 'Pass']], {
  type: 'rerun',
  parent: 'A1'
});
runFile('beta', 'B1', '2026-12-02T09:00:00Z', '2026-12-02T09:20:00Z', [['TC-9', 'Pass']]);
report('reports/runs/s1/html', '2026-12-01T10:01:00Z');
report('playwright-report', '2026-12-01T10:01:00Z');
report('reports/runs/s2/html', '2026-12-01T11:00:30Z', { failed: 0 });
report('reports/runs/s3/html', '2026-12-02T09:02:00Z', { failed: 0 });
report('reports/runs/s4/html', '2026-11-20T08:00:00Z');
fs.mkdirSync(path.join(REPO.path, 'reports', 'runs', 's5', 'html'), { recursive: true });
fs.writeFileSync(path.join(REPO.path, 'reports', 'runs', 's5', 'html', 'index.html'), '<html>half written</html>');

test('report folders: the config entries inside the repo, * for one folder level', () => {
  const rel = (list) => list.map((d) => path.relative(REPO.path, d).split(path.sep).join('/')).sort();
  assert.deepEqual(rel(reportDirs(REPO.path, {})), [
    'playwright-report',
    'reports/runs/s1/html',
    'reports/runs/s2/html',
    'reports/runs/s3/html',
    'reports/runs/s4/html',
    'reports/runs/s5/html'
  ]);
  assert.deepEqual(
    rel(
      reportDirs(REPO.path, {
        reportDirs: ['reports/runs/s1/html', '../outside', path.join(tmp, 'abs'), 'reports/*/s2/html', 'missing']
      })
    ),
    ['reports/runs/s1/html', 'reports/runs/s2/html']
  );
});

test('a report belongs to the recorded run it started in (closest start when they overlap)', () => {
  const runs = [
    { id: 'R1', startedAt: '2026-12-01T10:00:00Z', finishedAt: '2026-12-01T10:30:00Z' },
    { id: 'R2', startedAt: '2026-12-01T10:29:00Z', finishedAt: '2026-12-01T10:50:00Z' }
  ];
  const at = (iso) => matchRun({ startTime: Date.parse(iso) }, runs)?.id || null;
  assert.equal(at('2026-12-01T10:00:20Z'), 'R1');
  assert.equal(at('2026-12-01T09:59:00Z'), 'R1', 'a minute early is still that run');
  assert.equal(at('2026-12-01T10:29:30Z'), 'R2');
  assert.equal(at('2026-12-01T12:00:00Z'), null);
  assert.equal(matchRun({ startTime: 0 }, runs), null);
});

test('sync keeps an HTML-only, one-page copy per recorded run; reports of other runs are left alone', () => {
  const r = syncReports(REPO, ENV);
  assert.deepEqual(r.added.sort(), ['A1', 'A1R', 'B1']);
  assert.deepEqual(
    r.skipped.map((x) => x.folder),
    ['reports/runs/s5/html'],
    'the broken report is named'
  );
  assert.deepEqual(
    r.reports.map((m) => m.id),
    ['B1', 'A1R', 'A1'],
    'newest run first'
  );
  const a1 = r.reports.find((m) => m.id === 'A1');
  assert.equal(a1.module, 'alpha');
  assert.equal(a1.moduleTitle, 'Alpha module');
  assert.equal(a1.label, 'nightly');
  assert.equal(a1.runFound, true);
  assert.deepEqual(a1.report.stats, { total: 2, expected: 1, unexpected: 1, flaky: 0, skipped: 0 });
  assert.deepEqual(a1.dropped, { screenshots: 1, videos: 0, traces: 1, other: 0 });
  assert.ok(a1.bytes < a1.bytesBefore / 10, `${a1.bytes} < ${a1.bytesBefore}`);
  assert.equal(r.reports.find((m) => m.id === 'A1R').type, 'rerun');
  assert.deepEqual(fs.readdirSync(path.join(STORE, 'A1', 'report', 'data')), [], 'text is in the page');
  assert.equal(r.keep, 50);
  assert.deepEqual(reportIds(REPO, ENV).sort(), ['A1', 'A1R', 'B1']);

  const again = syncReports(REPO, ENV);
  assert.deepEqual(again.added, [], 'nothing new');
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(STORE, 'scan.json'), 'utf8')).dirs['reports/runs/s1/html'].info.stats.total,
    2,
    'the scan is remembered'
  );
});

test('sync: the closest report wins, run IDs that are not plain names and linked folders are never used (in a worker too)', async () => {
  const repo2 = { name: 'demo-two', path: path.join(ROOT, 'demo-two') };
  const folder2 = path.join(repo2.path, 'tools', 'run-history');
  fs.mkdirSync(path.join(folder2, '.local', 'runs', 'gamma'), { recursive: true });
  fs.writeFileSync(
    path.join(folder2, 'run-history.config.json'),
    JSON.stringify({ version: 1, runsDir: '.local/runs' })
  );
  const csv = (id, start, end) =>
    [
      '#kc-run-history,v1',
      HEAD,
      [id, 'automation', '', '', '', start, end, 'complete', 'full', 'main', 'TC-1', 'Pass'].join(','),
      '#END,1'
    ].join('\n');
  fs.writeFileSync(
    path.join(folder2, '.local', 'runs', 'gamma', 'C1.csv'),
    csv('C1', '2026-12-03T10:00:00Z', '2026-12-03T10:30:00Z')
  );
  fs.writeFileSync(
    path.join(folder2, '.local', 'runs', 'gamma', 'dots.csv'),
    csv('..', '2026-12-03T12:00:00Z', '2026-12-03T12:10:00Z')
  );
  const at = (rel, start) => {
    const was = REPO.path;
    REPO.path = repo2.path;
    try {
      return report(rel, start);
    } finally {
      REPO.path = was;
    }
  };
  // playwright-report: a stopped rerun right after C1 (not recorded); the archive holds C1's own report.
  at('playwright-report', '2026-12-03T10:31:00Z');
  at('reports/runs/t1/html', '2026-12-03T10:00:20Z');
  at('reports/runs/t2/html', '2026-12-03T12:00:20Z');
  // A linked report folder that points outside the repo.
  const outside = path.join(tmp, 'outside-report');
  fs.mkdirSync(outside, { recursive: true });
  let linked = true;
  try {
    fs.symlinkSync(outside, path.join(repo2.path, 'reports', 'runs', 't3'), 'junction');
    const was = REPO.path;
    REPO.path = tmp;
    report('outside-report/html', '2026-12-03T10:00:10Z');
    REPO.path = was;
  } catch {
    linked = false; // no links on this machine
  }
  const dirs = reportDirs(repo2.path, {})
    .map((d) => path.relative(repo2.path, d).split(path.sep).join('/'))
    .sort();
  assert.deepEqual(
    dirs,
    ['playwright-report', 'reports/runs/t1/html', 'reports/runs/t2/html'],
    linked ? 'the linked folder is left out' : 'no link made'
  );
  const r = await syncReportsAsync(repo2, ENV);
  assert.deepEqual(r.added, ['C1'], 'the run named .. is not taken');
  const store2 = path.join(tmp, 'home', 'run-history', 'reports', repo2.name);
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(store2, 'C1', 'meta.json'), 'utf8')).source,
    'reports/runs/t1/html',
    'the report that started closest to the run'
  );
  assert.deepEqual(
    fs.readdirSync(path.join(tmp, 'home', 'run-history', 'reports')).sort(),
    ['demo-repo', 'demo-two'],
    'nothing written beside the store'
  );
  assert.deepEqual(
    (await Promise.all([syncReportsAsync(repo2, ENV), syncReportsAsync(repo2, ENV)])).map((x) => x.added.length),
    [0, 0],
    'one after another'
  );
  // A keep change and a removal asked while a sync runs wait for it, and the sync does not write over them.
  const order = [];
  const sync = syncReportsAsync(repo2, ENV).then(() => order.push('sync'));
  const keep = withReports(repo2, ENV, () => (order.push('keep'), setReportKeep(repo2, 30, ENV)));
  const del = withReports(repo2, ENV, () => (order.push('delete'), deleteReport(repo2, 'C1', ENV)));
  await Promise.all([sync, keep, del]);
  assert.deepEqual(order, ['sync', 'keep', 'delete']);
  const settings = JSON.parse(fs.readFileSync(path.join(store2, 'settings.json'), 'utf8'));
  assert.deepEqual([settings.keep, settings.removed], [30, ['C1']]);
  assert.deepEqual((await syncReportsAsync(repo2, ENV)).added, [], 'a removed report is not taken again');
  assert.deepEqual(
    fs.readdirSync(store2).filter((n) => n.endsWith('.tmp')),
    [],
    'no temp files left'
  );
});

test('keep limit per module, pin and delete; a removed report is not taken again', () => {
  // Twenty more alpha runs with reports: 22 alpha reports (A1, A1R, K1..K20) and beta's B1.
  for (let i = 1; i <= 20; i++) {
    const day = `2026-12-${String(10 + i).padStart(2, '0')}`;
    runFile('alpha', `K${i}`, `${day}T10:00:00Z`, `${day}T10:30:00Z`, [['TC-1', 'Pass']]);
    report(`reports/runs/k${i}/html`, `${day}T10:01:00Z`, { failed: 0 });
  }
  assert.equal(syncReports(REPO, ENV).reports.length, 23);
  assert.equal(pinReport(REPO, 'A1', true, ENV).reports.find((m) => m.id === 'A1').pinned, true);
  assert.match(setReportKeep(REPO, 12, ENV).error, /one of 20, 30, 50/);
  const kept = setReportKeep(REPO, 20, ENV);
  assert.deepEqual(kept.pruned, ['A1R'], "alpha's oldest unpinned report goes; the pinned one and beta's stay");
  assert.equal(kept.reports.length, 22);
  assert.ok(
    kept.reports.some((m) => m.id === 'B1'),
    'the limit counts each module on its own'
  );
  assert.equal(syncReports(REPO, ENV).added.length, 0, 'the pruned report is not taken again');

  assert.equal(
    deleteReport(REPO, 'B1', ENV).reports.some((m) => m.id === 'B1'),
    false
  );
  assert.equal(syncReports(REPO, ENV).added.length, 0, 'the deleted report is not taken again');
  assert.match(deleteReport(REPO, 'B1', ENV).error, /not found/);
  assert.match(pinReport(REPO, '../x', true, ENV).error, /not found/);

  // A new alpha report pushes out alpha's oldest; a new beta report has room (beta has its own 20).
  runFile('alpha', 'N10', '2027-01-01T10:00:00Z', '2027-01-01T10:30:00Z', [['TC-1', 'Pass']]);
  report('reports/runs/n10/html', '2027-01-01T10:01:00Z', { failed: 0 });
  const r = syncReports(REPO, ENV);
  assert.deepEqual([r.added, r.pruned], [['N10'], ['K1']]);
  runFile('beta', 'N11', '2027-01-02T10:00:00Z', '2027-01-02T10:30:00Z', [['TC-9', 'Pass']]);
  report('reports/runs/n11/html', '2027-01-02T10:01:00Z', { failed: 0 });
  const r2 = syncReports(REPO, ENV);
  assert.deepEqual([r2.added, r2.pruned], [['N11'], []]);
  assert.equal(r2.reports.filter((m) => !m.pinned && m.module === 'alpha').length, 20);
  assert.equal(listReports(REPO, ENV).keep, 20);
});

test('report files and the zip stay inside the kept report', () => {
  assert.ok(reportFile(REPO.name, 'A1', 'index.html', ENV));
  assert.ok(reportFile(REPO.name, 'A1', '', ENV), 'empty means index.html');
  for (const bad of ['../meta.json', '..', 'data/../../meta.json', 'a\\..\\b']) {
    assert.equal(reportFile(REPO.name, 'A1', bad, ENV), null, bad);
  }
  assert.equal(reportFile(REPO.name, '..', 'index.html', ENV), null);
  assert.equal(reportFile(REPO.name, 'nope', 'index.html', ENV), null);
  const z = reportZip(REPO, 'A1', ENV);
  assert.equal(z.name, 'alpha-202612011000-report.zip');
  assert.ok(readZip(z.data).some((e) => e.name === 'index.html'));
  assert.match(reportZip(REPO, 'nope', ENV).error, /not found/);
});

test('Allure results of a run are kept with its report: new text files only, no screenshots, videos or traces', () => {
  const dir = path.join(REPO.path, 'allure-results');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'old-result.json'), '{}');
  const old = new Date(Date.now() - 3600_000);
  fs.utimesSync(path.join(dir, 'old-result.json'), old, old);
  fs.writeFileSync(path.join(dir, 'a-result.json'), '{"name":"TC-1"}');
  fs.writeFileSync(path.join(dir, 'a-container.json'), '{}');
  fs.writeFileSync(path.join(dir, 'b-attachment.png'), Buffer.alloc(1000));
  fs.writeFileSync(path.join(dir, 'c-attachment.zip'), Buffer.alloc(1000));
  const since = Date.now() - 60_000;
  assert.deepEqual(keepAllure(REPO, 'A1', 'allure-results', since, ENV), {
    files: 2,
    bytes: fs.statSync(path.join(STORE, 'A1', 'allure-results.zip')).size,
    dropped: 2
  });
  assert.deepEqual(
    readZip(allureZip(REPO, 'A1', ENV).data)
      .map((e) => e.name)
      .sort(),
    ['a-container.json', 'a-result.json']
  );
  assert.equal(allureZip(REPO, 'A1', ENV).name, 'alpha-202612011000-allure-results.zip');
  assert.equal(listReports(REPO, ENV).reports.find((m) => m.id === 'A1').allure.files, 2);
  assert.match(keepAllure(REPO, 'nope', 'allure-results', since, ENV).error, /no kept report/);
  assert.match(keepAllure(REPO, 'A1', '../x', since, ENV).error, /no Allure folder/);
  assert.match(keepAllure(REPO, 'A1', 'allure-results', Date.now() + 60_000, ENV).error, /no Allure results written/);
  assert.match(allureZip(REPO, 'B1', ENV).error, /no Allure results/);
});

function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: p, headers: { Host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

test('server: reports list, sync, keep, pin, delete, zip, and the report page (signed in, sandboxed)', async () => {
  const server = createServer({
    flags: { root: ROOT, reports: path.join(tmp, 'review-reports') },
    env: ENV,
    key: 'rep-key'
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const page = `/rh-report/${REPO.name}/A1/`;
    assert.equal((await request(port, { path: page })).status, 401, 'not signed in');
    const login = await request(port, { path: '/?k=rep-key' });
    const Cookie = String(login.headers['set-cookie']).split(';')[0];
    const get = (p) => request(port, { path: p, headers: { Cookie } });
    const post = (p, body) =>
      request(port, {
        method: 'POST',
        path: `/api/${p}`,
        headers: { Cookie, 'X-Aikit': '1', 'Content-Type': 'application/json' },
        body
      });

    const list = JSON.parse((await get(`/api/run-history/reports?repo=${REPO.name}`)).body);
    assert.ok(list.reports.some((m) => m.id === 'A1'));
    assert.equal((await get('/api/run-history/reports?repo=nope')).status, 400);
    const view = JSON.parse((await get(`/api/run-history?repo=${REPO.name}&module=alpha`)).body);
    assert.ok(view.reportIds.includes('A1'), 'the screen knows which runs have a report');

    assert.equal((await post('run-history/reports/sync', { repo: REPO.name })).status, 200);
    assert.equal((await post('run-history/reports/keep', { repo: REPO.name, keep: 7 })).status, 400);
    assert.equal(
      JSON.parse(
        (await post('run-history/reports/pin', { repo: REPO.name, id: 'N10', pinned: true })).body
      ).reports.find((m) => m.id === 'N10').pinned,
      true
    );
    assert.equal((await post('run-history/reports/delete', { repo: REPO.name, id: 'N10' })).status, 400, 'asked first');
    assert.equal(
      (await post('run-history/reports/delete', { repo: REPO.name, id: 'N10', confirmed: true })).status,
      200
    );

    const zip = await get(`/api/run-history/reports/zip?repo=${REPO.name}&id=A1`);
    assert.equal(zip.status, 200);
    assert.equal(zip.headers['content-type'], 'application/zip');
    assert.match(zip.headers['content-disposition'], /attachment; filename="alpha-202612011000-report\.zip"/);
    assert.ok(readZip(zip.body).length > 0);
    assert.equal((await get(`/api/run-history/reports/zip?repo=${REPO.name}&id=nope`)).status, 404);

    assert.equal(
      (await get(`/rh-report/${REPO.name}/A1`)).headers.location,
      page,
      'a trailing slash for relative links'
    );
    const html = await get(page);
    assert.equal(html.status, 200);
    assert.match(html.headers['content-type'], /text\/html/);
    assert.match(
      html.headers['content-security-policy'],
      /^sandbox allow-scripts /,
      'scripts run, without the dashboard origin'
    );
    assert.doesNotMatch(html.headers['content-security-policy'], /allow-same-origin/);
    const text = html.body.toString('utf8');
    assert.match(text, /playwrightReportBase64/);
    assert.match(
      text,
      /^<!doctype html><script>\(\(\)=>\{try\{window\.localStorage;return\}/,
      'storage stand-in after the doctype, before the report'
    );
    assert.equal(
      fs.readFileSync(path.join(STORE, 'A1', 'report', 'index.html'), 'utf8').includes('window.localStorage'),
      false,
      'the kept file is not changed'
    );
    assert.equal((await get(`/rh-report/${REPO.name}/A1/..%2Fmeta.json`)).status, 404);
    assert.equal((await get('/rh-report/other-repo/A1/')).status, 404);
  } finally {
    server.close();
  }
});
