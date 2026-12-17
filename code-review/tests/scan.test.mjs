// Integration tests: classification, whole-diff checks, grouping, suppressions, project rules, incremental, tools, SARIF.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeRepo, scan, rules } from './helpers.mjs';

const POM =
  '<project><dependencies><dependency><artifactId>selenium-java</artifactId></dependency><dependency><groupId>org.testng</groupId><artifactId>testng</artifactId></dependency></dependencies></project>';

test('Selenium / TestNG suite is ui-automation, not backend', () => {
  const r = makeRepo(
    'automated_testing',
    { 'pom.xml': POM, 'src/test/java/A.java': 'class A {}\n' },
    {
      'src/test/java/LoginTest.java':
        'class L {\n  void t() throws Exception {\n    Thread.sleep(3000);\n    driver.close();\n  }\n}\n',
      'chromedriver1.exe': Buffer.from('MZ\x00\x01')
    }
  );
  const j = scan(r.dir);
  assert.equal(j.meta.primaryKind, 'ui-automation');
  assert.ok(j.meta.applyLenses.some((l) => l.startsWith('selenium-java.md')));
  assert.ok(!j.meta.surfaces.includes('unit-tests'), 'suite tests are not unit tests');
  for (const id of ['thread-sleep', 'driver-not-quit', 'committed-binary']) assert.ok(rules(j).includes(id), id);
});

test('React app: frontend lenses and frontend rules', () => {
  const r = makeRepo(
    'web',
    { 'package.json': '{"name":"web","dependencies":{"react":"18"}}', 'src/A.tsx': 'x\n' },
    {
      'src/A.tsx':
        'export const A = () => <a href={u} target="_blank">x</a>;\nlocalStorage.setItem(\'authToken\', t);\n'
    }
  );
  const j = scan(r.dir);
  assert.equal(j.meta.primaryKind, 'frontend-react');
  assert.ok(j.meta.applyLenses.some((l) => l.startsWith('accessibility-testing.md')));
  assert.ok(rules(j).includes('target-blank-no-rel'));
  assert.ok(rules(j).includes('token-in-web-storage'));
});

test('API suite: undefined route-map key, cancel-in-progress beside tests, lockfile', () => {
  const pkg = (v) => `{\n  "name": "kc-api-testing",\n  "devDependencies": {\n    "@playwright/test": "${v}"\n  }\n}\n`;
  const r = makeRepo(
    'kc-api-testing',
    {
      'package.json': pkg('1.48.0'),
      'package-lock.json': '{}',
      'src/endpoints.ts':
        "export const LocationModernEndpoints = {\n  admin: {\n    list: '/v4/admin/locations',\n  },\n};\n"
    },
    {
      'package.json': pkg('1.49.0'),
      'src/route-map.ts':
        'export const LocationRouteMap = {\n  list: LocationModernEndpoints.admin.list,\n  bulk: LocationModernEndpoints.admin.bulkUpdate,\n};\n',
      '.github/workflows/pr.yml':
        'on: pull_request\nconcurrency:\n  group: x\n  cancel-in-progress: true\njobs:\n  t:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npx playwright test\n'
    }
  );
  const j = scan(r.dir);
  assert.equal(j.meta.primaryKind, 'api-testing');
  const route = j.mechanical.filter((h) => h.rule === 'route-key-not-defined');
  assert.equal(route.length, 1);
  assert.equal(route[0].line, 3);
  assert.ok(rules(j).includes('ci-cancel-with-mutating-tests'));
  assert.ok(!rules(j).includes('ci-cancel-in-progress'), 'generic cancel hit folded into the stronger one');
  assert.ok(rules(j).includes('manifest-without-lockfile'));
  assert.ok(j.meta.newDependencies.some((d) => d.name === '@playwright/test' && d.change === 'bumped'));
});

test('project overlay and project rules (user-level folder) run only on the project repos', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-project-'));
  const overlays = path.join(home, 'review-overlays');
  const local = path.join(home, 'local-rules');
  fs.mkdirSync(overlays, { recursive: true });
  fs.mkdirSync(local, { recursive: true });
  const projectFile = path.join(home, 'project.json');
  fs.writeFileSync(
    projectFile,
    JSON.stringify({ name: 'Acme', reviewOverlay: 'acme', repoMatch: { prefixes: ['acme-'] } })
  );
  fs.writeFileSync(path.join(overlays, 'acme.md'), '---\nname: acme\nappliesTo: [acme]\n---\n# Acme overlay\n');
  fs.writeFileSync(
    path.join(overlays, 'acme.rules.mjs'),
    "export const scanRules = [{ id: 'acme-raw-session', severity: 'Critical', stacks: ['playwright-ui', 'frontend'], test: /localStorage\\.setItem\\(\\s*['\"]acmeSession['\"]/, hint: 'Sign in through the app.' }];\nexport const fixGates = { 'acme-raw-session': 'mandatory' };\n"
  );
  fs.writeFileSync(
    path.join(local, 'local-general.md'),
    '---\nname: local-general\nappliesTo: [any]\n---\n# Local rules\n'
  );
  const spec = {
    'tests/a.spec.ts':
      "test('x', async ({ page }) => {\n  await page.evaluate(() => localStorage.setItem('acmeSession', '{}'));\n  await expect(page).toHaveTitle('x');\n});\n"
  };
  const base = {
    'package.json': '{"name":"x","devDependencies":{"@playwright/test":"1"}}',
    'pages/A.ts': 'x\n',
    'tests/a.spec.ts': 'x\n'
  };
  const keep = {};
  const set = { AI_KIT_PROJECT_CONFIG: projectFile, CODE_REVIEW_OVERLAYS: overlays, CODE_REVIEW_LOCAL_RULES: local };
  for (const [k, v] of Object.entries(set)) {
    keep[k] = process.env[k];
    process.env[k] = v;
  }
  try {
    const mine = scan(makeRepo('acme-app-testing', base, spec).dir);
    const other = scan(makeRepo('shop-e2e', base, spec).dir);
    assert.ok(rules(mine).includes('acme-raw-session'), 'project rule runs on the project repo');
    assert.equal(mine.mechanical.find((h) => h.rule === 'acme-raw-session').fixGate, 'mandatory');
    assert.equal(mine.meta.projectOverlay, 'acme');
    assert.ok(
      mine.meta.overlays.some((o) => o.name === 'acme'),
      'project overlay listed'
    );
    assert.ok(!rules(other).includes('acme-raw-session'), 'project rule skipped elsewhere');
    assert.ok(!other.meta.overlays.some((o) => o.name === 'acme'));
    assert.ok(
      other.meta.overlays.some((o) => o.name === 'local-general'),
      'approved local rules apply to every repo'
    );
  } finally {
    for (const [k, v] of Object.entries(keep)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('without a project file the scan is generic: no project overlay or project rules', () => {
  const j = scan(
    makeRepo('team-app-testing', { 'package.json': '{"name":"x"}', 'src/a.js': 'x\n' }, { 'src/a.js': 'debugger;\n' })
      .dir
  );
  assert.equal(j.meta.projectOverlay ?? null, null);
  assert.deepEqual(
    j.meta.overlays.map((o) => o.name).filter((n) => n !== 'default'),
    [],
    'only the kit default overlay, no project overlay'
  );
});

test('the default overlay (AI kit rule ids) applies to test-automation repos only', () => {
  const ui = scan(
    makeRepo(
      'web-e2e',
      { 'package.json': '{"name":"web-e2e","devDependencies":{"@playwright/test":"1"}}', 'tests/a.spec.ts': 'x\n' },
      { 'tests/a.spec.ts': "import { test } from '@playwright/test';\ntest('a', async () => {});\n" }
    ).dir
  );
  assert.ok(
    ui.meta.overlays.some((o) => o.name === 'default'),
    `default overlay for a Playwright repo (${ui.meta.primaryKind})`
  );
  const lib = scan(makeRepo('lib', { 'package.json': '{"name":"lib"}', 'src/a.js': 'x\n' }, { 'src/a.js': 'y\n' }).dir);
  assert.ok(!lib.meta.overlays.some((o) => o.name === 'default'), 'no default overlay outside test automation');
});

test('repeated hits are grouped per file and suppressions apply', () => {
  const body = Array.from({ length: 8 }, (_, i) => `    Thread.sleep(${i + 1}00);`).join('\n');
  const r = makeRepo(
    'automated_testing',
    { 'pom.xml': POM, 'src/test/java/A.java': 'class A {}\n' },
    {
      'src/test/java/A.java': `class A {\n  void t() throws Exception {\n${body}\n  }\n}\n`,
      'src/test/java/B.java': `class B {\n  void t() throws Exception {\n${body}\n  }\n}\n`
    }
  );
  const j = scan(r.dir);
  const sleeps = j.mechanical.filter((h) => h.rule === 'thread-sleep');
  assert.equal(sleeps.length, 2, 'one finding per file');
  assert.equal(sleeps[0].count, 8);

  r.write({
    '.review/suppressions.yml':
      '- rule: thread-sleep\n  path: src/test/java/B.java\n  reason: legacy, KC-1\n  owner: qa\n'
  });
  const j2 = scan(r.dir);
  assert.equal(j2.mechanical.filter((h) => h.rule === 'thread-sleep').length, 1);
  assert.equal(j2.meta.suppressed[0].hits, 8);

  r.write({ '.review/suppressions.yml': '- rule: thread-sleep\n  path: "**"\n  reason: x\n  expires: 2000-01-01\n' });
  const j3 = scan(r.dir);
  assert.equal(j3.mechanical.filter((h) => h.rule === 'thread-sleep').length, 2, 'expired suppression ignored');
  assert.ok(j3.meta.warnings.some((w) => /expired/.test(w)));
});

test('--since keeps only lines changed after that commit', () => {
  const r = makeRepo(
    'svc',
    { 'package.json': '{"name":"svc","dependencies":{"express":"4"}}', 'src/a.js': 'x\n' },
    {
      'src/a.js': 'debugger;\n'
    },
    { commitChange: true }
  );
  const mid = r.git('rev-parse', 'HEAD');
  r.write({ 'src/b.js': "const h = crypto.createHash('md5');\n" });
  r.git('add', '-A');
  r.git('commit', '-qm', 'second');
  const full = scan(r.dir);
  const inc = scan(r.dir, ['--since', mid]);
  assert.ok(rules(full).includes('debugger-statement'));
  assert.ok(!rules(inc).includes('debugger-statement'), 'older change filtered out');
  assert.ok(rules(inc).includes('weak-hash-crypto'));
  assert.equal(inc.meta.incremental.since, mid);
});

test('--tools merges tool results on changed lines and --sarif-out writes SARIF', () => {
  const r = makeRepo(
    'svc',
    { 'package.json': '{"name":"svc","dependencies":{"express":"4"}}', 'src/a.js': 'a\nb\n' },
    { 'src/a.js': 'a\nb\nconst x = 1;\n' }
  );
  const tools = path.join(r.dir, '..', 'tools.json');
  fs.writeFileSync(
    tools,
    JSON.stringify({
      tools: [
        {
          tool: 'eslint',
          ran: true,
          findings: [
            { rule: 'no-unused-vars', severity: 'Medium', file: 'src/a.js', line: 3, message: 'x unused' },
            { rule: 'old', severity: 'Low', file: 'src/a.js', line: 1, message: 'pre-existing' }
          ]
        },
        {
          tool: 'npm-audit',
          ran: true,
          findings: [
            { rule: 'dependency-advisory', severity: 'High', file: '', message: 'lodash — prototype pollution' }
          ]
        },
        { tool: 'semgrep', ran: false, reason: 'not on PATH', findings: [] }
      ]
    })
  );
  const sarif = path.join(r.dir, '..', 'scan.sarif');
  const j = scan(r.dir, ['--tools', tools, '--sarif-out', sarif]);
  assert.ok(rules(j).includes('tool:eslint/no-unused-vars'));
  assert.ok(!rules(j).includes('tool:eslint/old'), 'tool hit on an unchanged line dropped');
  assert.ok(rules(j).includes('tool:npm-audit/dependency-advisory'));
  assert.equal(j.meta.toolChecks.find((t) => t.tool === 'semgrep').ran, false);
  const s = JSON.parse(fs.readFileSync(sarif, 'utf8'));
  assert.equal(s.version, '2.1.0');
  assert.ok(s.runs[0].results.some((x) => x.ruleId === 'tool:eslint/no-unused-vars'));
});

test('scan score is labelled as unconfirmed and the kit version is reported', () => {
  const j = scan(
    makeRepo(
      'lib',
      { 'pyproject.toml': '[project]\nname="x"\n', 'x/a.py': 'x\n' },
      { 'x/a.py': 'import pickle\npickle.loads(d)\n' }
    ).dir
  );
  assert.equal(j.meta.primaryKind, 'library');
  assert.match(j.meta.scoreBasis, /UNCONFIRMED/);
  assert.match(String(j.meta.kitVersion), /^\d+\.\d+\.\d+$/);
});
