import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { evaluate, loadConfig, stageHintFor } from '../hooks/guardrails.mjs';
import { DEFAULT_PROJECT, isProjectRepo, loadProject } from '../scripts/lib/project.mjs';
import { ruleFilesFor } from '../scripts/lib/repo.mjs';

// The review scan (code-review/scripts/code-review-scan.mjs) has no project support yet: it exports nothing and runs
// a scan when imported, so it is not imported here. Its test below stays skipped until the code-review kit adds it.
const REVIEW_SCAN_SKIP = 'code-review kit has no reviewProject export yet';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-project-'));
const write = (name, data) => {
  const f = path.join(dir, name);
  fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data));
  return f;
};
const MISSING = path.join(dir, 'missing.json');
const ACME = write('acme.json', {
  name: 'Acme',
  rules: { core: 'acme-core.md', ui: 'acme-ui.md', api: '../../etc/passwd' },
  reviewOverlay: null,
  repoMatch: { prefixes: ['acme-'], names: [], keywords: ['acme'] },
  productionHosts: ['acme.com'],
  nonProductionHosts: ['staging.acme.com']
});
const guardEnv = (project) => ({
  ...process.env,
  AI_KIT_PROJECT_CONFIG: project,
  AI_KIT_GUARDRAILS_CONFIG: MISSING,
  AI_KIT_GUARDRAILS_LOG: path.join(dir, 'audit.jsonl'),
  BASE_URL: '',
  KC_PROD_HOSTS: '',
  KC_NONPROD_HOSTS: ''
});

test('no project file: generic defaults that match no repo', () => {
  const p = loadProject({ AI_KIT_PROJECT_CONFIG: MISSING });
  assert.equal(p.name, 'Default');
  assert.equal(p.source, 'default');
  assert.deepEqual(p.rules, { ...DEFAULT_PROJECT.rules });
  assert.equal(p.reviewOverlay, 'default');
  assert.ok(!isProjectRepo('kc-app-testing', {}, '', p));
  assert.ok(!isProjectRepo('x', { description: 'API tests' }, '', p));
  assert.ok(!isProjectRepo('other-repo', {}, '', p));
});

test('broken project file falls back to the defaults', () => {
  const p = loadProject({ AI_KIT_PROJECT_CONFIG: write('broken.json', '{ not json') });
  assert.equal(p.name, 'Default');
  assert.equal(loadProject({ AI_KIT_PROJECT_CONFIG: write('array.json', '[1,2]') }).name, 'Default');
});

test('project file overrides only the keys it sets; rule names stay plain file names', () => {
  const p = loadProject({ AI_KIT_PROJECT_CONFIG: ACME });
  assert.equal(p.name, 'Acme');
  assert.equal(p.rules.core, 'acme-core.md');
  assert.equal(p.rules.ui, 'acme-ui.md');
  assert.equal(p.rules.api, 'api.md', 'a path is refused, the default is kept');
  assert.equal(p.rules.generic, 'generic.md');
  assert.equal(p.reviewOverlay, null);
  assert.equal(p.ticketSystem, 'jira');
  assert.ok(isProjectRepo('acme-web', {}, '', p));
  assert.ok(!isProjectRepo('kc-app-testing', {}, '', p));
});

test('rule files follow the project names', () => {
  const rules = fs.mkdtempSync(path.join(dir, 'rules-'));
  for (const f of ['acme-core.md', 'acme-ui.md']) fs.writeFileSync(path.join(rules, f), '# x\n');
  const p = loadProject({ AI_KIT_PROJECT_CONFIG: ACME });
  assert.deepEqual(
    ruleFilesFor('ui', rules, p).files.map((f) => path.basename(f)),
    ['acme-core.md', 'acme-ui.md']
  );
});

test('guardrails: project hosts are added to the built-in lists', () => {
  const env = guardEnv(ACME);
  const cfg = loadConfig(env);
  assert.ok(cfg.productionHosts.includes('acme.com'));
  assert.ok(cfg.nonProductionHosts.includes('staging.acme.com'));
  const run = (command) => evaluate({ tool_name: 'Bash', tool_input: { command }, cwd: dir }, env).decision;
  assert.equal(run('curl https://app.acme.com/api'), 'deny');
  assert.equal(run('curl https://staging.acme.com/health'), 'none');
});

test('guardrails: no project file keeps the empty built-in host lists and the generic stage hint', () => {
  const cfg = loadConfig(guardEnv(MISSING));
  assert.deepEqual(cfg.productionHosts, []);
  assert.deepEqual(cfg.nonProductionHosts, []);
  assert.equal(stageHintFor(cfg), 'Use stage or another test environment.');
});

test('review scan: default overlay, project file can change or turn it off', { skip: REVIEW_SCAN_SKIP }, () => {
  // Kept for when the code-review kit exports reviewProject and isProjectRepo from its scan.
});
