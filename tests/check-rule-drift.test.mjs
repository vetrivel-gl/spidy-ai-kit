import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { checkDrift, compareRules, normalizeLine } from '../scripts/check-rule-drift.mjs';
import { cleanup, makeApiRepo, makeGenericRepo, makeUiRepo, run, tmp, write } from './fixtures/make-repos.mjs';

const RULES = [
  '# Core rules',
  '',
  '- **C-1.1** Forbidden because they cannot fail: expect(true), expect(x || true), length >= 0, a test with no assertion.',
  '- **C-1.2** No conditional assertion that passes when the condition is false; assert with a waiting assertion.',
  '- **C-1.3** Assert a specific locator, text, URL, status, value, count or disabled state, not something loaded.',
  '- **C-1.4** A negative case must fail when the product does not meet the expected state; never skip it.',
  '- **C-1.5** Never weaken or remove an assertion to turn a run green; a real product bug stays a failing test.',
  '- **C-2.1** waitForTimeout, setTimeout as a sleep and page.pause are banned in every spec and page object.',
  '- **C-2.2** Wait on visibility, URL, response, spinner detach or the API response itself, never on time.',
  '- **C-2.3** Register a response listener before the action that triggers it, then assert status and outcome.',
  '- **C-3.1** Secrets come only from the repo env module; a missing required value must throw a clear error.',
  ''
].join('\n');

const POINTER_LINE =
  'Global rules: ~/.ai-kit/rules/core.md and ui.md apply; this file only adds repo details.';

function setup(agents, kitRepo = makeUiRepo) {
  const repo = kitRepo({ extra: agents === null ? {} : { 'AGENTS.md': agents } });
  const rulesDir = tmp('kc-rules-dir-');
  write(rulesDir, { 'core.md': RULES, 'ui.md': '# UI\n\n- **U-1.1** pages only return locators.\n' });
  return { repo, rulesDir, done: () => cleanup(repo, rulesDir) };
}

test('normalizeLine strips markdown and list markers', () => {
  assert.equal(normalizeLine('- **C-1.1** Forbidden `x` | y'), 'c-1.1 forbidden x y');
});

test('no AGENTS.md: nothing to drift, a note explains', () => {
  const s = setup(null);
  try {
    // the fixture creates an AGENTS.md by default: remove it by pointing at a repo without one
    const gen = makeGenericRepo();
    try {
      const r = checkDrift({ repo: gen, rulesDir: s.rulesDir });
      assert.equal(r.agentsMd, null);
      assert.deepEqual(r.findings, []);
      assert.match(r.notes[0], /no AGENTS\.md/);
      assert.equal(run('check-rule-drift.mjs', ['--repo', gen, '--rules-dir', s.rulesDir]).status, 0);
    } finally {
      cleanup(gen);
    }
  } finally {
    s.done();
  }
});

test('missing pointer is a warn; a pointer line clears it', () => {
  const noPointer = setup('# Rules\n\nKeep specs small.\n');
  const withPointer = setup(`# Rules\n\n${POINTER_LINE}\n`);
  try {
    const a = checkDrift({ repo: noPointer.repo, rulesDir: noPointer.rulesDir });
    assert.deepEqual(
      a.findings.map((f) => [f.type, f.severity]),
      [['missing-pointer', 'warn']]
    );
    assert.equal(run('check-rule-drift.mjs', ['--repo', noPointer.repo, '--rules-dir', noPointer.rulesDir]).status, 1);
    assert.deepEqual(checkDrift({ repo: withPointer.repo, rulesDir: withPointer.rulesDir }).findings, []);
    assert.equal(
      run('check-rule-drift.mjs', ['--repo', withPointer.repo, '--rules-dir', withPointer.rulesDir]).status,
      0
    );
  } finally {
    noPointer.done();
    withPointer.done();
  }
});

test('overlap: 8+ consecutive copied lines are reported, 5 are not; paragraph near-duplicates are caught', () => {
  const lines = RULES.split('\n').filter((l) => l.startsWith('- **'));
  const copy8 = setup(`# Rules\n\n${POINTER_LINE}\n\n${lines.slice(0, 8).join('\n')}\n`);
  const copy5 = setup(`# Rules\n\n${POINTER_LINE}\n\n${lines.slice(0, 5).join('\n')}\n`);
  const para =
    'Secrets come only from the repo env module and a missing required value must throw a clear error naming the variable so nobody ever commits a personal fallback string into git for a test run on stage today.';
  const rulesWithPara = `${RULES}\n${para}\n`;
  const nearDup = setup(`# Rules\n\n${POINTER_LINE}\n\n${para.replace('today', 'tomorrow')}\n`);
  try {
    const a = checkDrift({ repo: copy8.repo, rulesDir: copy8.rulesDir });
    const overlap = a.findings.find((f) => f.type === 'overlap');
    assert.ok(overlap, JSON.stringify(a.findings));
    assert.match(overlap.detail, /8 consecutive lines/);
    assert.equal(overlap.severity, 'warn');
    assert.deepEqual(checkDrift({ repo: copy5.repo, rulesDir: copy5.rulesDir }).findings, []);
    write(nearDup.rulesDir, { 'core.md': rulesWithPara });
    const n = checkDrift({ repo: nearDup.repo, rulesDir: nearDup.rulesDir });
    assert.ok(
      n.findings.some((f) => f.type === 'overlap' && /near-duplicate/.test(f.detail)),
      JSON.stringify(n.findings)
    );
    assert.equal(
      checkDrift({ repo: copy8.repo, rulesDir: copy8.rulesDir, minRun: 20 }).findings.some((f) =>
        /consecutive lines/.test(f.detail || '')
      ),
      false
    );
  } finally {
    copy8.done();
    copy5.done();
    nearDup.done();
  }
});

test('contradictions are fails; prohibitions, throw wording and "must not return" sections are not', () => {
  const bad = setup(
    [
      '# Rules',
      '',
      POINTER_LINE,
      '',
      '## Waits',
      'It is fine to use waitForTimeout when the page is slow.',
      '## Secrets',
      "- Read the answer with process.env.QA_ANSWER || 'personal answer' in specs.",
      '## Data',
      '- We skip a test when the admin role is missing in the environment.',
      '## Flakes',
      '- Raise the retries to hide flakes so the run goes green.',
      ''
    ].join('\n')
  );
  const good = setup(
    [
      '# Rules',
      '',
      POINTER_LINE,
      '',
      '## Waits',
      'Never use waitForTimeout; wait on a state.',
      '## Patterns that must not return',
      "- `process.env.X || 'fallback'` is the shape to search for.",
      '## Secrets',
      '**Forbidden without explicit approval**',
      "- Reading secrets with process.env.X || 'fallback' in specs.",
      '- A missing secret must throw; do not skip a test when a role is missing.',
      ''
    ].join('\n')
  );
  try {
    const r = checkDrift({ repo: bad.repo, rulesDir: bad.rulesDir });
    const fails = r.findings.filter((f) => f.severity === 'fail');
    assert.deepEqual(fails.map((f) => f.ruleId).sort(), ['C-2.1', 'C-2.4', 'C-3.1', 'C-5.1']);
    assert.ok(fails.every((f) => f.type === 'contradiction' && f.line > 0));
    assert.equal(checkDrift({ repo: good.repo, rulesDir: good.rulesDir }).findings.length, 0);
  } finally {
    bad.done();
    good.done();
  }
});

test('API repos may skip on missing credentials (sanctioned by the API rules)', () => {
  const s = setup(
    `# Rules\n\n${POINTER_LINE}\n\n- Skip the test when credentials are missing in the environment.\n`,
    makeApiRepo
  );
  try {
    assert.equal(
      checkDrift({ repo: s.repo, rulesDir: s.rulesDir }).findings.some((f) => f.ruleId === 'C-5.1'),
      false
    );
  } finally {
    s.done();
  }
});

test('compare mode: two rule sets differ by id (only in A, only in B, changed); identical sets are clean', () => {
  const a = tmp('kc-a-');
  const b = tmp('kc-b-');
  try {
    write(a, { 'core.md': '- **C-1.1** same text here\n- **C-1.2** only in a\n- **C-1.3** old wording\n' });
    write(b, { 'core.md': '- **C-1.1** same text here\n- **C-1.3** new wording\n- **C-1.4** only in b\n' });
    const r = compareRules(a, b);
    assert.deepEqual(r.findings.map((f) => `${f.type}:${f.ruleId}`).sort(), [
      'changed:C-1.3',
      'only-in-a:C-1.2',
      'only-in-b:C-1.4'
    ]);
    const cli = run('check-rule-drift.mjs', ['--rules-a', a, '--rules-b', b, '--json']);
    assert.equal(cli.status, 1);
    assert.equal(JSON.parse(cli.stdout).findings.length, 3);
    assert.equal(run('check-rule-drift.mjs', ['--rules-a', a, '--rules-b', a]).status, 0);
    assert.equal(run('check-rule-drift.mjs', ['--rules-a', a]).status, 2);
    assert.equal(run('check-rule-drift.mjs', ['--rules-a', a, '--rules-b', path.join(a, 'nope')]).status, 2);
  } finally {
    cleanup(a, b);
  }
});

test('CLI: usage errors and a missing repo exit 2; --json is parseable', () => {
  const s = setup(`# Rules\n\n${POINTER_LINE}\n`);
  try {
    assert.equal(run('check-rule-drift.mjs', ['--bogus']).status, 2);
    assert.equal(
      run('check-rule-drift.mjs', ['--repo', path.join(s.repo, 'missing'), '--rules-dir', s.rulesDir]).status,
      2
    );
    const j = run('check-rule-drift.mjs', ['--repo', s.repo, '--rules-dir', s.rulesDir, '--json']);
    assert.equal(j.status, 0);
    assert.equal(JSON.parse(j.stdout).kind, 'ui');
  } finally {
    s.done();
  }
});

