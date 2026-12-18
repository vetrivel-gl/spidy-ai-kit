import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { manifestCheck, runDoctor, tokenMeterCheck } from '../scripts/run-doctor.mjs';
import fs from 'node:fs';
import { kitVersion } from '../scripts/lib/repo.mjs';
import { cleanup, makeApiRepo, makeGenericRepo, makeKitHome, makeUiRepo, run } from './fixtures/make-repos.mjs';

const POINTER = '\nGlobal rules: ~/.ai-kit/rules/core.md and ui.md apply.\n';
const status = (res, check) => res.rows.find((r) => r.check === check)?.status;
// Claude settings come from the temp home too, so a guardrail hook installed on this machine does not leak in.
const envFor = (home) => ({ ...process.env, AI_KIT_HOME: home, CLAUDE_HOME: path.join(home, '.claude') });

test('kit install: no manifest FAILs, matching version PASSes, an older install WARNs', () => {
  const none = makeKitHome();
  const same = makeKitHome({ manifest: { version: kitVersion() } });
  const old = makeKitHome({ manifest: { version: '0.0.1' } });
  const blank = makeKitHome({ manifest: {} });
  try {
    assert.equal(manifestCheck(envFor(none)).status, 'FAIL');
    assert.match(manifestCheck(envFor(none)).fix, /install\.mjs/);
    assert.equal(manifestCheck(envFor(same)).status, 'PASS');
    const w = manifestCheck(envFor(old));
    assert.equal(w.status, 'WARN');
    assert.match(w.detail, /installed 0\.0\.1/);
    assert.match(w.fix, /--update/);
    assert.equal(manifestCheck(envFor(blank)).status, 'WARN');
  } finally {
    cleanup(none, same, old, blank);
  }
});

test('healthy UI repo: every check passes (gh may only warn) and the run is ok', () => {
  const home = makeKitHome({ manifest: { version: kitVersion() } });
  const ui = makeUiRepo({
    extra: {
      'AGENTS.md': `# Rules\n${POINTER}`,
      '.env': 'QA_BASE_URL=x\nQA_ADMIN_USER=x\nQA_ADMIN_PASSWORD=x\nQA_TOKEN=x\n'
    }
  });
  try {
    const r = runDoctor({ repo: ui, env: envFor(home) });
    assert.equal(r.ok, true, JSON.stringify(r.rows.filter((x) => x.status === 'FAIL')));
    for (const check of [
      'Node',
      'Kit install',
      'Git repo',
      'Rules',
      'Repo kind',
      'Env names',
      'Target host',
      'Rule drift'
    ]) {
      assert.equal(status(r, check), 'PASS', check);
    }
    assert.ok(['PASS', 'WARN'].includes(status(r, 'GitHub CLI')));
    assert.equal(r.kind, 'ui');
  } finally {
    cleanup(home, ui);
  }
});

test('target host: production FAILs, unknown WARNs, stage PASSes', () => {
  const home = makeKitHome({ manifest: { version: kitVersion() } });
  const prod = makeUiRepo({ baseUrl: 'https://app.prod.example.com' });
  const odd = makeUiRepo({ baseUrl: 'https://portal.example.com' });
  const stage = makeUiRepo({ baseUrl: 'https://stage.example.test' });
  try {
    const p = runDoctor({ repo: prod, env: envFor(home) });
    assert.equal(status(p, 'Target host'), 'FAIL');
    assert.equal(p.ok, false);
    assert.equal(status(runDoctor({ repo: odd, env: envFor(home) }), 'Target host'), 'WARN');
    assert.equal(status(runDoctor({ repo: stage, env: envFor(home) }), 'Target host'), 'PASS');
  } finally {
    cleanup(home, prod, odd, stage);
  }
});

test('env names: missing names are listed (names only); no .env warns; values never appear', () => {
  const home = makeKitHome({ manifest: { version: kitVersion() } });
  const partial = makeUiRepo({
    extra: { '.env': 'QA_BASE_URL=https://u:TOPSECRET77@stage.example.test\nQA_ADMIN_USER=TOPSECRET77\n' }
  });
  const none = makeUiRepo();
  try {
    const r = runDoctor({ repo: partial, env: envFor(home) });
    const row = r.rows.find((x) => x.check === 'Env names');
    assert.equal(row.status, 'WARN');
    assert.match(row.detail, /QA_ADMIN_PASSWORD, QA_TOKEN/);
    assert.equal(JSON.stringify(r).includes('TOPSECRET77'), false);
    assert.equal(runDoctor({ repo: none, env: envFor(home) }).rows.find((x) => x.check === 'Env names').status, 'WARN');
    assert.match(
      runDoctor({ repo: none, env: envFor(home) }).rows.find((x) => x.check === 'Env names').detail,
      /no \.env/
    );
  } finally {
    cleanup(home, partial, none);
  }
});

test('rule drift: a contradicting AGENTS.md FAILs the doctor, a missing pointer only WARNs', () => {
  const home = makeKitHome({ manifest: { version: kitVersion() } });
  const bad = makeUiRepo({
    extra: { 'AGENTS.md': `# Rules\n${POINTER}\n## Waits\nIt is fine to use waitForTimeout when the page is slow.\n` }
  });
  const noPointer = makeUiRepo();
  try {
    const b = runDoctor({ repo: bad, env: envFor(home) });
    assert.equal(status(b, 'Rule drift'), 'FAIL');
    assert.equal(b.ok, false);
    assert.equal(status(runDoctor({ repo: noPointer, env: envFor(home) }), 'Rule drift'), 'WARN');
  } finally {
    cleanup(home, bad, noPointer);
  }
});

test('repo kind and rules: api resolves api.md, a generic repo warns that only core applies', () => {
  const home = makeKitHome({ manifest: { version: kitVersion() } });
  const api = makeApiRepo();
  const gen = makeGenericRepo();
  try {
    const a = runDoctor({ repo: api, env: envFor(home) });
    assert.match(a.rows.find((r) => r.check === 'Rules').detail, /\bcore\.md \+ api\.md/);
    assert.equal(status(a, 'Repo kind'), 'PASS');
    const g = runDoctor({ repo: gen, env: envFor(home) });
    assert.equal(status(g, 'Repo kind'), 'WARN');
    assert.equal(status(g, 'Rule drift'), 'PASS');
  } finally {
    cleanup(home, api, gen);
  }
});

test('CLI: markdown table, --json, exit 1 on a FAIL, exit 2 on a missing repo', () => {
  const home = makeKitHome();
  const ui = makeUiRepo();
  try {
    const out = run('run-doctor.mjs', ['--repo', ui], { AI_KIT_HOME: home, CLAUDE_HOME: path.join(home, '.claude') });
    assert.equal(out.status, 1, 'no manifest in the temp home is a FAIL');
    assert.match(out.stdout, /\| Check \| Status \| Detail \| Fix \|/);
    assert.match(out.stdout, /Kit install \| FAIL/);
    const j = run('run-doctor.mjs', ['--repo', ui, '--json'], {
      AI_KIT_HOME: home,
      CLAUDE_HOME: path.join(home, '.claude')
    });
    assert.equal(JSON.parse(j.stdout).totals.fail, 1);
    assert.equal(
      run('run-doctor.mjs', ['--repo', path.join(ui, 'nope')], {
        AI_KIT_HOME: home,
        CLAUDE_HOME: path.join(home, '.claude')
      }).status,
      2
    );
    assert.equal(run('run-doctor.mjs', ['--bogus']).status, 2);
  } finally {
    cleanup(home, ui);
  }
});

test('token meter: WARN when the hook is missing, PASS with the number of logged turns', () => {
  const home = makeKitHome();
  try {
    const env = envFor(home);
    assert.equal(tokenMeterCheck(env).status, 'WARN');
    const claude = path.join(home, '.claude');
    fs.mkdirSync(claude, { recursive: true });
    const cmd = (ev) => ({ hooks: [{ type: 'command', command: `node "x/hooks/token-meter.mjs" --event ${ev}` }] });
    fs.writeFileSync(
      path.join(claude, 'settings.json'),
      JSON.stringify({ hooks: { UserPromptSubmit: [cmd('prompt')], Stop: [cmd('stop')] } })
    );
    fs.mkdirSync(path.join(home, 'token-usage'), { recursive: true });
    fs.writeFileSync(path.join(home, 'token-usage', 'log.jsonl'), '{}\n{}\n');
    const r = tokenMeterCheck(env);
    assert.equal(r.status, 'PASS');
    assert.match(r.detail, /2 turn\(s\) logged/);
  } finally {
    cleanup(home);
  }
});
