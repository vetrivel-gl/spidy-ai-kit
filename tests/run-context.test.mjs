import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildContext, renderMarkdown } from '../scripts/run-context.mjs';
import { classifyHost } from '../scripts/lib/repo.mjs';
import {
  cleanup,
  git,
  makeApiRepo,
  makeGenericRepo,
  makeKitHome,
  makeUiRepo,
  run,
  write
} from './fixtures/make-repos.mjs';

const envFor = (home) => ({ ...process.env, AI_KIT_HOME: home });

test('repo kind: ui, api and generic are told apart, with evidence', () => {
  const home = makeKitHome();
  const ui = makeUiRepo();
  const api = makeApiRepo();
  const gen = makeGenericRepo();
  try {
    const u = buildContext(ui, { noCache: true, env: envFor(home) });
    const a = buildContext(api, { noCache: true, env: envFor(home) });
    const g = buildContext(gen, { noCache: true, env: envFor(home) });
    assert.equal(u.kind, 'ui');
    assert.ok(u.evidence.includes('pages/') && u.evidence.includes('locators/'));
    assert.equal(a.kind, 'api');
    assert.deepEqual(a.evidence, ['src/modules', 'src/schemas', 'framework-tests']);
    assert.equal(g.kind, 'generic');
    assert.equal(u.runner.name, 'playwright');
    assert.ok('lint:changed' in u.scripts && 'check:locators' in u.scripts);
    assert.ok(u.inventory.pages.items.some((p) => p.name === 'LoginPage'));
    assert.deepEqual(
      a.inventory.modules.items.map((m) => m.name),
      ['location']
    );
  } finally {
    cleanup(home, ui, api, gen);
  }
});

test('rules: core + ui, core + api, core (+ fallback) for generic; the repo AGENTS.md is reported', () => {
  const home = makeKitHome();
  const ui = makeUiRepo();
  const api = makeApiRepo();
  const gen = makeGenericRepo();
  try {
    const names = (c) => c.rules.files.map((f) => path.basename(f));
    const u = buildContext(ui, { noCache: true, env: envFor(home) });
    assert.deepEqual(names(u), ['core.md', 'ui.md']);
    assert.equal(u.rules.source, 'AI_KIT_HOME');
    assert.ok(u.rules.files.every((f) => path.isAbsolute(f)));
    assert.ok(u.agentsMd.endsWith('AGENTS.md'));
    assert.deepEqual(names(buildContext(api, { noCache: true, env: envFor(home) })), [
      'core.md',
      'api.md'
    ]);
    const g = buildContext(gen, { noCache: true, env: envFor(home) });
    assert.deepEqual(names(g), ['core.md']);
    assert.equal(g.agentsMd, null);
  } finally {
    cleanup(home, ui, api, gen);
  }
});

test('git: branch, base and every kind of changed file are counted', () => {
  const home = makeKitHome();
  const ui = makeUiRepo();
  try {
    git(ui, 'checkout', '-q', '-b', 'feature/ATS-1');
    write(ui, { 'pages/NewPage.ts': 'export class NewPage {}\n' });
    git(ui, 'add', 'pages/NewPage.ts');
    write(ui, { 'pages/LoginPage.ts': '// edited\n', 'tests/settings/untracked.spec.ts': '// new\n' });
    const c = buildContext(ui, { noCache: true, env: envFor(home) });
    assert.equal(c.git.branch, 'feature/ATS-1');
    assert.equal(c.git.base, 'main');
    assert.equal(c.git.counts.staged, 1);
    assert.equal(c.git.counts.unstaged, 1);
    assert.equal(c.git.counts.untracked, 1);
    assert.deepEqual(c.git.changed.items, [
      'pages/LoginPage.ts',
      'pages/NewPage.ts',
      'tests/settings/untracked.spec.ts'
    ]);
  } finally {
    cleanup(home, ui);
  }
});

test('cache: miss, hit, miss after an edit, and --no-cache never reads or writes', () => {
  const home = makeKitHome();
  const ui = makeUiRepo();
  try {
    const env = envFor(home);
    assert.equal(buildContext(ui, { env }).cache.hit, false);
    assert.equal(buildContext(ui, { env }).cache.hit, true);
    assert.equal(buildContext(ui, { env, noCache: true }).cache.hit, false);
    write(ui, { 'pages/LoginPage.ts': '// changed\n' });
    const after = buildContext(ui, { env });
    assert.equal(after.cache.hit, false);
    assert.equal(after.git.counts.unstaged, 1);
    assert.equal(buildContext(ui, { env }).cache.hit, true);
    assert.ok(fs.readdirSync(path.join(home, 'cache')).length >= 1, 'cache lives under AI_KIT_HOME, not in the repo');
    assert.equal(fs.existsSync(path.join(ui, '.cursor')), false);
  } finally {
    cleanup(home, ui);
  }
});

test('production host: flagged, stage passes, unknown is unknown, env lists override', () => {
  const home = makeKitHome();
  const prod = makeUiRepo({ baseUrl: 'https://app.prod.example.com' });
  const stage = makeUiRepo({ baseUrl: 'https://stage.example.test' });
  const odd = makeUiRepo({ baseUrl: 'https://portal.example.com' });
  try {
    const p = buildContext(prod, { noCache: true, env: envFor(home) });
    assert.equal(p.baseUrl.class, 'prod');
    assert.match(renderMarkdown(p), /BLOCK: never run against production/);
    assert.equal(buildContext(stage, { noCache: true, env: envFor(home) }).baseUrl.class, 'nonprod');
    assert.equal(buildContext(odd, { noCache: true, env: envFor(home) }).baseUrl.class, 'unknown');
    assert.equal(classifyHost('portal.example.com', { KC_PROD_HOSTS: 'portal.' }), 'prod');
    assert.equal(classifyHost('portal.example.com', { KC_NONPROD_HOSTS: 'example.com' }), 'nonprod');
    assert.equal(classifyHost('localhost'), 'nonprod');
  } finally {
    cleanup(home, prod, stage, odd);
  }
});

test('env: names only, never values; credentials in a base URL never leak', () => {
  const home = makeKitHome();
  const ui = makeUiRepo({
    extra: {
      '.env':
        'QA_BASE_URL=https://user:SUPERSECRET99@stage.example.test/x\nQA_ADMIN_PASSWORD=SUPERSECRET99\nQA_TOKEN=\n'
    }
  });
  try {
    const c = buildContext(ui, { noCache: true, env: envFor(home) });
    assert.deepEqual(c.env.missingInEnv.items, ['QA_ADMIN_USER']);
    assert.deepEqual(c.env.emptyInEnv.items, ['QA_TOKEN']);
    const blob = JSON.stringify(c) + renderMarkdown(c);
    assert.equal(blob.includes('SUPERSECRET99'), false);
    assert.equal(blob.includes('user:'), false);
  } finally {
    cleanup(home, ui);
  }
});

test('markdown stays compact (about 3 KB) even for a big repo, and the cap is honoured', () => {
  const home = makeKitHome();
  const files = {};
  for (let i = 0; i < 80; i++) files[`pages/Page${i}Long.ts`] = 'export {};\n';
  for (let i = 0; i < 60; i++) files[`tests/m/helpers/helper${i}.ts`] = 'export {};\n';
  const ui = makeUiRepo({ extra: files });
  try {
    const c = buildContext(ui, { noCache: true, env: envFor(home) });
    const md = renderMarkdown(c);
    assert.ok(md.length <= 3000, `markdown is ${md.length} chars`);
    assert.ok(renderMarkdown(c, 600).length <= 600);
    assert.ok(c.inventory.pages.items.length <= 25 && c.inventory.pages.total === 80);
  } finally {
    cleanup(home, ui);
  }
});

test('not a git repo: still works, no changed list; CLI exit codes and --json', () => {
  const home = makeKitHome();
  const gen = makeGenericRepo({ git: false });
  try {
    const c = buildContext(gen, { noCache: true, env: envFor(home) });
    assert.equal(c.git, null);
    assert.match(renderMarkdown(c), /not a git repo/);
    const ok = run('run-context.mjs', ['--repo', gen, '--json', '--no-cache'], { AI_KIT_HOME: home });
    assert.equal(ok.status, 0);
    assert.equal(JSON.parse(ok.stdout).kind, 'generic');
    assert.equal(run('run-context.mjs', ['--repo', path.join(gen, 'nope')], { AI_KIT_HOME: home }).status, 2);
    assert.equal(run('run-context.mjs', ['--bogus'], { AI_KIT_HOME: home }).status, 2);
  } finally {
    cleanup(home, gen);
  }
});

