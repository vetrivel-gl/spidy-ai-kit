import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { analyse, parseKnownDefects, readReport, signatureStatus } from '../scripts/run-qa-defects.mjs';
import { cleanup, makeApiRepo, makeUiRepo, run, write } from './fixtures/make-repos.mjs';

const KNOWN = `import type { KnownDefect } from '../../known-defects/types';

export const LocationKnownDefects: readonly KnownDefect[] = [
  {
    id: 'B4',
    kind: 'defect',
    title: 'Placeholder language rows with truncated codes',
    tests: ['LOC-API-001'],
    // pinned to the offender count
    signature: /Language rows with an invalid code \\(21\\)$/m,
    source: 'stage',
  },
  {
    id: 'B5',
    kind: 'defect',
    title:
      'Timezone "UTC" returned twice with {braces} and a ( paren',
    tests: ['LOC-API-002'],
    ticket: 'KC-12',
  },
  {
    id: 'B6',
    kind: 'defect',
    title: 'weak one',
    tests: ['LOC-API-003'],
    signature: /bad/,
    ticket: 'KC-13',
  },
  {
    id: 'B7',
    kind: 'risk',
    title: 'risk without signature is fine',
    tests: ['LOC-API-001'],
    ticket: 'KC-14',
  },
  {
    id: 'B8',
    kind: 'defect',
    title: 'stale: its TC is gone',
    tests: ['LOC-API-099'],
    signature: 'Duplicate names (3)',
    source: 'x',
  },
];
`;

const SPEC = (ids) =>
  ids.map((id) => `test('${id} Verify x', tcMeta({ id: '${id}' }), async () => { assert.ok(1); });`).join('\n');

function apiRepo(extra = {}) {
  return makeApiRepo({
    extra: {
      'src/modules/location/known-defects.ts': KNOWN,
      'tests/location/a.spec.ts': SPEC(['LOC-API-001', 'LOC-API-002', 'LOC-API-003']),
      ...extra
    }
  });
}

test('parseKnownDefects reads id, kind, multi-line title, tests, signature, ticket and source', () => {
  const e = parseKnownDefects(KNOWN, 'src/modules/location/known-defects.ts');
  assert.deepEqual(
    e.map((x) => x.id),
    ['B4', 'B5', 'B6', 'B7', 'B8']
  );
  assert.equal(e[0].kind, 'defect');
  assert.deepEqual(e[0].tests, ['LOC-API-001']);
  assert.match(e[0].signature, /^\/Language rows/);
  assert.equal(e[1].title, 'Timezone "UTC" returned twice with {braces} and a ( paren');
  assert.equal(e[1].ticket, 'KC-12');
  assert.equal(e[1].signature, null);
  assert.equal(e[4].signature, "'Duplicate names (3)'");
  assert.equal(e[0].source, 'stage');
});

test('signatureStatus: none, weak and pinned', () => {
  assert.equal(signatureStatus({ signature: null }), 'none');
  assert.equal(signatureStatus({ signature: '' }), 'none');
  assert.equal(signatureStatus({ signature: '/bad/' }), 'weak');
  assert.equal(signatureStatus({ signature: '/Rows with an invalid code \\(21\\)$/m' }), 'pinned');
  assert.equal(signatureStatus({ signature: "'Duplicate names'" }), 'pinned');
});

test('analyse: stale TCs, unpinned defects, risks without a signature are fine; exit code follows', () => {
  const repo = apiRepo();
  try {
    const r = analyse({ repo });
    const by = Object.fromEntries(r.rows.map((x) => [x.id, x.flags]));
    assert.deepEqual(by.B4, []);
    assert.deepEqual(by.B5, ['no-signature']);
    assert.deepEqual(by.B6, ['weak-signature']);
    assert.deepEqual(by.B7, []);
    assert.deepEqual(by.B8, ['stale']);
    assert.equal(r.totals.stale, 1);
    assert.equal(r.totals.noSignature, 1);
    assert.equal(r.totals.weakSignature, 1);
    assert.equal(r.ok, false);
    const cli = run('run-qa-defects.mjs', ['--repo', repo]);
    assert.equal(cli.status, 1);
    assert.match(cli.stdout, /B8 .*stale/);
    assert.match(cli.stdout, /B5 .*no-signature/);
  } finally {
    cleanup(repo);
  }
});

test('a healthy register exits 0', () => {
  const healthy = KNOWN.replace(/\{\n {4}id: 'B5'[\s\S]*?ticket: 'KC-12',\n {2}\},\n/, '')
    .replace(/\{\n {4}id: 'B6'[\s\S]*?ticket: 'KC-13',\n {2}\},\n/, '')
    .replace(/\{\n {4}id: 'B8'[\s\S]*?source: 'x',\n {2}\},\n/, '');
  const repo = apiRepo({ 'src/modules/location/known-defects.ts': healthy });
  try {
    const r = analyse({ repo });
    assert.deepEqual(
      r.rows.map((x) => x.id),
      ['B4', 'B7']
    );
    assert.equal(r.ok, true);
    const cli = run('run-qa-defects.mjs', ['--repo', repo]);
    assert.equal(cli.status, 0);
    assert.match(cli.stdout, /register is healthy/);
  } finally {
    cleanup(repo);
  }
});

test('now passing: from a Playwright JSON report and from reports/known-defects.md', () => {
  const report = {
    suites: [
      {
        suites: [
          {
            specs: [
              { title: 'LOC-API-001 Verify x', ok: true, tests: [{ status: 'expected' }] },
              { title: 'LOC-API-002 Verify y', ok: false, tests: [{ status: 'unexpected' }] }
            ]
          }
        ]
      }
    ]
  };
  const repo = apiRepo({
    'reports/results.json': JSON.stringify(report),
    'reports/known-defects.md': '# Known defects\n\n## Still failing\n- B5\n\n## Now passing\n- B8 passed this run\n'
  });
  try {
    const r = analyse({ repo });
    const by = Object.fromEntries(r.rows.map((x) => [x.id, x.flags]));
    assert.ok(by.B4.includes('now-passing'), 'its only TC passed in the report');
    assert.equal(by.B7.includes('now-passing'), false, 'risks are never "now passing" from a report');
    assert.ok(by.B8.includes('now-passing'), 'listed under "now passing" in the markdown report');
    assert.equal(by.B5.includes('now-passing'), false, 'its TC failed / listed under "still failing"');
    assert.match(r.report, /results\.json$/);
    const m = readReport(path.join(repo, 'reports', 'results.json'));
    assert.equal(m.get('LOC-API-001'), true);
    assert.equal(m.get('LOC-API-002'), false);
    const given = run('run-qa-defects.mjs', [
      '--repo',
      repo,
      '--report',
      path.join(repo, 'reports', 'results.json'),
      '--json'
    ]);
    assert.equal(JSON.parse(given.stdout).totals.nowPassing, 2);
  } finally {
    cleanup(repo);
  }
});

test('not an API repo and bad usage exit 2; a missing report file exits 2', () => {
  const ui = makeUiRepo();
  const api = apiRepo();
  try {
    const r = run('run-qa-defects.mjs', ['--repo', ui]);
    assert.equal(r.status, 2);
    assert.match(r.stderr, /not an API repo/);
    assert.equal(run('run-qa-defects.mjs', ['--bogus']).status, 2);
    assert.equal(run('run-qa-defects.mjs', ['--repo', api, '--report', path.join(api, 'nope.json')]).status, 2);
  } finally {
    cleanup(ui, api);
  }
});

test('read-only: the repo is unchanged after a run', () => {
  const repo = apiRepo();
  try {
    const before = fs.readdirSync(repo).sort().join();
    run('run-qa-defects.mjs', ['--repo', repo]);
    assert.equal(fs.readdirSync(repo).sort().join(), before);
    write(repo, {});
  } finally {
    cleanup(repo);
  }
});
