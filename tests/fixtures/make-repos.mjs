/**
 * Fixture builders for the hybrid-script tests: throw-away repos in os.tmpdir() (ui-like, api-like, generic) and a
 * throw-away AI_KIT_HOME with the rules copied from this kit. Nothing here touches the real home folder or repos.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const KIT = path.resolve(HERE, '..', '..');
export const SCRIPTS = path.join(KIT, 'scripts');

export function tmp(prefix = 'kc-hybrid-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

export function cleanup(...dirs) {
  for (const d of dirs) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* best effort */
    }
  }
}

export function write(root, files) {
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
}

export function git(root, ...args) {
  const r = spawnSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args],
    { cwd: root, encoding: 'utf8' }
  );
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
}

export function initGit(root) {
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
}

const PKG = (extra = {}) =>
  JSON.stringify({
    name: 'fixture',
    private: true,
    scripts: {
      lint: 'eslint .',
      'lint:changed': 'node scripts/lint-changed.mjs',
      'check:locators': 'node scripts/check-locators.mjs',
      test: 'playwright test'
    },
    devDependencies: { '@playwright/test': '1.48.0' },
    ...extra
  });

export function makeUiRepo({ baseUrl = 'https://stage.example.test', git: useGit = true, extra = {} } = {}) {
  const root = tmp('kc-ui-');
  write(root, {
    'package.json': PKG(),
    'playwright.config.ts': `export default { use: { baseURL: '${baseUrl}' } };\n`,
    'pages/BasePage.ts': 'export class BasePage {\n  async open() {}\n}\n',
    'pages/LoginPage.ts': "import { BasePage } from './BasePage';\nexport class LoginPage extends BasePage {}\n",
    'locators/settingsUi.ts': 'export const settingsUiLocators = {};\n',
    'utils/fixtures.ts': 'export const test = {};\n',
    'utils/env.ts': "export const env = { baseUrl: process.env.QA_BASE_URL ?? '' };\n",
    'utils/test-data/settings.ts': "export const settingsData = { countries: { australia: 'Australia' } };\n",
    'tests/settings/a.spec.ts':
      "import { test, expect } from './fixtures';\ntest('TC-SET-001: ok', async ({ page }) => {\n  await expect(page.locator('h1')).toBeVisible();\n});\n",
    '.env.example': 'QA_BASE_URL=\nQA_ADMIN_USER=\nQA_ADMIN_PASSWORD=\nQA_TOKEN=\n',
    'AGENTS.md': '# example-org test automation rules\n\nKeep specs small.\n',
    ...extra
  });
  if (useGit) initGit(root);
  return root;
}

export function makeApiRepo({ git: useGit = true, extra = {} } = {}) {
  const root = tmp('kc-api-');
  write(root, {
    'package.json': PKG({ scripts: { check: 'tsc', 'test:unit': 'node --test', test: 'playwright test' } }),
    'playwright.config.ts': "export default { use: { baseURL: 'https://stageapi.example.test' } };\n",
    'src/modules/location/endpoints.ts': "export const LocationEndpoints = { list: '/api/location/list' };\n",
    'src/modules/location/index.ts': 'export {};\n',
    'src/schemas/location/list.schema.json': '{}\n',
    'framework-tests/a.test.ts': "import { test } from 'node:test';\ntest('x', () => {});\n",
    'fixtures/index.ts': 'export const test = {};\n',
    'tests/location/a.spec.ts': [
      "import { test, assert } from '../../fixtures';",
      "test.describe('x', suiteMeta(Modules.location, 'Lists'), () => {",
      "  test('LOC-API-001 Verify list', tcMeta({ id: 'LOC-API-001', endpoint: 'list' }), async ({ clientApi }) => {",
      '    const res = await clientApi.list();',
      '    assert.response(res, 200, LocationSchemas.list);',
      '  });',
      '});',
      ''
    ].join('\n'),
    '.env.example': 'BASE_URL=\nAPI_TOKEN_KEY=\nALLOW_WRITES=\n',
    ...extra
  });
  if (useGit) initGit(root);
  return root;
}

export function makeGenericRepo({ git: useGit = true, extra = {} } = {}) {
  const root = tmp('kc-gen-');
  write(root, {
    'package.json': JSON.stringify({ name: 'g', private: true, scripts: { test: 'node --test' } }),
    'test/a.spec.js': "import test from 'node:test';\ntest('a', () => {});\n",
    ...extra
  });
  if (useGit) initGit(root);
  return root;
}

/** AI_KIT_HOME with the kit's real rules and (optionally) an install manifest. */
export function makeKitHome({ manifest = null } = {}) {
  const home = tmp('kc-home-');
  fs.mkdirSync(path.join(home, 'rules'), { recursive: true });
  for (const f of ['core.md', 'ui.md', 'api.md']) {
    fs.copyFileSync(path.join(KIT, 'rules', f), path.join(home, 'rules', f));
  }
  if (manifest) fs.writeFileSync(path.join(home, '.install-manifest.json'), JSON.stringify(manifest));
  return home;
}

/** Run a script as a process; returns { status, stdout, stderr }. */
export function run(script, args = [], env = {}) {
  const r = spawnSync(process.execPath, [path.join(SCRIPTS, script), ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 60_000
  });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
