// Report (single checklist source, NO FINDINGS rows, history), lens index freshness, installer (per repo + global).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { KIT, REPORT, makeRepo, scan } from './helpers.mjs';

test('report reads the checklist JSON, marks unverified rows NO FINDINGS, appends history', () => {
  const r = makeRepo(
    'svc',
    { 'package.json': '{"name":"svc","dependencies":{"express":"4"}}', 'src/a.js': 'x\n' },
    { 'src/a.js': 'debugger;\n' }
  );
  const j = scan(r.dir);
  const dir = path.join(r.dir, 'reports', 'review-reports', 'pr-1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'scan.json'), JSON.stringify(j));
  fs.writeFileSync(
    path.join(dir, 'f.json'),
    JSON.stringify({
      findings: [
        {
          severity: 'High',
          fixGate: 'mandatory',
          location: 'src/a.js:1',
          rule: 'debugger-statement',
          title: 'debugger left in'
        }
      ]
    })
  );
  const res = spawnSync(
    'node',
    [
      REPORT,
      '--scan',
      path.join(dir, 'scan.json'),
      '--findings',
      path.join(dir, 'f.json'),
      '--out',
      path.join(dir, 'pr-1-review'),
      '--keep-intermediate'
    ],
    { cwd: r.dir, encoding: 'utf8' }
  );
  assert.equal(res.status, 0, res.stderr);
  const md = fs.readFileSync(path.join(dir, 'pr-1-review-pr-summary.md'), 'utf8');
  assert.match(md, /❌ \*\*Hygiene\*\*/, 'HYG-1 fails on the debugger finding');
  assert.match(md, /☑️/, 'rows without a finding are NO FINDINGS, not PASS');
  const hist = fs
    .readFileSync(path.join(r.dir, 'reports', 'review-history.jsonl'), 'utf8')
    .trim()
    .split('\n');
  assert.equal(JSON.parse(hist.at(-1)).counts.High, 1);
});

test('PR summary omits N/A checklist rows and shows NOT RUN as pending, not failed', () => {
  const r = makeRepo(
    'ui',
    { 'package.json': '{"name":"ui","devDependencies":{"@playwright/test":"1"}}', 'tests/a.spec.ts': 'x\n' },
    { 'tests/a.spec.ts': 'y\n' }
  );
  const j = scan(r.dir);
  const dir = path.join(r.dir, 'reports', 'review-reports', 'pr-2');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'scan.json'), JSON.stringify(j));
  fs.writeFileSync(
    path.join(dir, 'f.json'),
    JSON.stringify({
      findings: [],
      checklist: [
        {
          id: 'API-1',
          gate: 'mandatory',
          group: 'API',
          item: 'Exact status + schema',
          result: 'N/A',
          evidence: 'Does not apply: ui-automation PR'
        },
        {
          id: 'LOCAL-1',
          gate: 'mandatory',
          group: 'Local verification',
          item: 'npm run lint locally',
          result: 'NOT RUN',
          evidence: 'Head not checked out'
        },
        {
          id: 'TEST-1',
          gate: 'mandatory',
          group: 'Tests',
          item: 'Genuine assertions',
          result: 'FAIL',
          evidence: 'toHaveURL(/.+/) placeholders'
        }
      ]
    })
  );
  const res = spawnSync(
    'node',
    [
      REPORT,
      '--scan',
      path.join(dir, 'scan.json'),
      '--findings',
      path.join(dir, 'f.json'),
      '--out',
      path.join(dir, 'pr-2-review'),
      '--keep-intermediate'
    ],
    { cwd: r.dir, encoding: 'utf8' }
  );
  assert.equal(res.status, 0, res.stderr);
  const md = fs.readFileSync(path.join(dir, 'pr-2-review-pr-summary.md'), 'utf8');
  assert.doesNotMatch(md, /\*\*API\*\* — Exact status/, 'N/A rows are left out of the summary');
  assert.match(md, /do not apply[^\n]*\(N\/A\)/, 'summary says how many rows are N/A');
  assert.match(md, /⏳ \*\*Local verification\*\*/, 'NOT RUN is pending');
  assert.doesNotMatch(md, /❌ \*\*Local verification\*\*/, 'NOT RUN is not a failure');
  assert.match(md, /❌ \*\*Tests\*\* — Genuine assertions/, 'FAIL keeps ❌');
  const html = fs.readFileSync(path.join(dir, 'pr-2-review.html'), 'utf8');
  assert.doesNotMatch(html, /Exact status \+ schema/, 'PDF/HTML leaves N/A rows out too');
  assert.match(html, /1 checklist rows do not apply[^<]*\(N\/A\) and are not listed/, 'PDF/HTML notes the N/A count');
  assert.match(html, /Genuine assertions/, 'PDF/HTML keeps the FAIL row');
  assert.match(html, /NOT RUN 1/, 'PDF/HTML counts NOT RUN on its own');
});

test('lens-index.md is up to date with the lenses', () => {
  const res = spawnSync('node', [path.join(KIT, 'scripts', 'build-lens-index.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr);
});

test('checklist JSON ids are unique and report rows have rules', () => {
  const doc = JSON.parse(
    fs.readFileSync(path.join(KIT, 'cursor', 'skills', 'code-review', 'references', 'review-checklist.json'), 'utf8')
  );
  const ids = doc.items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, 'duplicate checklist id');
  for (const i of doc.items) assert.ok(Array.isArray(i.rules), `${i.id} has rules`);
});

test('install --tool all --with-ci writes every target', () => {
  const target = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-inst-'));
  const res = spawnSync('node', [path.join(KIT, 'install.mjs'), '--target', target, '--tool', 'all', '--with-ci'], {
    encoding: 'utf8'
  });
  assert.equal(res.status, 0, res.stderr);
  for (const rel of [
    '.claude/agents/pr-reviewer.md',
    '.claude/commands/pr-code-review.md',
    '.cursor/commands/review-help.md',
    '.github/prompts/pr-code-review.prompt.md',
    '.github/code-review/SKILL.md',
    '.github/workflows/ai-pr-review.yml',
    'scripts/review-filters.mjs',
    'scripts/tool-checks.mjs',
    '.claude/skills/code-review/VERSION',
    'scripts/review-project.mjs'
  ]) {
    assert.ok(fs.existsSync(path.join(target, rel)), rel);
  }
  const prompt = fs.readFileSync(path.join(target, '.github/prompts/pr-code-review.prompt.md'), 'utf8');
  assert.match(prompt, /mode: 'agent'/);
  assert.ok(!/\.cursor\//.test(fs.readFileSync(path.join(target, '.github/code-review/SKILL.md'), 'utf8')));
});

test('install --global points at the kit scripts and ignores review output', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-home-'));
  const res = spawnSync('node', [path.join(KIT, 'install.mjs'), '--global'], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config') }
  });
  assert.equal(res.status, 0, res.stderr);
  const cmd = fs.readFileSync(path.join(home, '.claude', 'commands', 'pr-code-review.md'), 'utf8');
  assert.ok(cmd.includes(`${KIT.replace(/\\/g, '/')}/scripts/code-review-scan.mjs`));
  assert.ok(!/(?<![\w./-])scripts\/code-review-scan\.mjs/.test(cmd), 'no relative script path left');
  assert.match(fs.readFileSync(path.join(home, '.config', 'git', 'ignore'), 'utf8'), /reports\/review-reports\//);
});

test('PR-1 is filled from the CI checks on the head, and hidden without them', () => {
  const r = makeRepo(
    'ci-svc',
    { 'package.json': '{"name":"svc","dependencies":{"express":"4"}}', 'src/a.js': 'x\n' },
    { 'src/a.js': 'y\n' }
  );
  const j = scan(r.dir);
  const dir = path.join(r.dir, 'reports', 'review-reports', 'pr-2');
  fs.mkdirSync(dir, { recursive: true });
  const build = (ci, name) => {
    fs.writeFileSync(path.join(dir, `${name}-scan.json`), JSON.stringify({ ...j, meta: { ...j.meta, ciChecks: ci } }));
    const res = spawnSync(
      'node',
      [REPORT, '--scan', path.join(dir, `${name}-scan.json`), '--out', path.join(dir, name), '--keep-intermediate'],
      { cwd: r.dir, encoding: 'utf8' }
    );
    assert.equal(res.status, 0, res.stderr);
    return fs.readFileSync(path.join(dir, `${name}-pr-summary.md`), 'utf8');
  };
  assert.match(
    build({ total: 3, passed: 2, failed: 1, pending: 0, skipped: 0, failing: ['lint'] }, 'a'),
    /❌ \*\*PR readiness\*\* — CI checks[^\n]*/
  );
  assert.match(
    build({ total: 2, passed: 2, failed: 0, pending: 0, skipped: 0, failing: [] }, 'b'),
    /✅ \*\*PR readiness\*\* — CI checks/
  );
  assert.doesNotMatch(build(null, 'c'), /PR readiness\*\* — CI checks/);
});
