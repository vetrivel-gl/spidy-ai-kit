import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  addedLines,
  commitHits,
  evaluate,
  hostKind,
  isSecretPath,
  loadConfig,
  parseShell
} from '../hooks/guardrails.mjs';
import { applyGuardrails, removeGuardrails, GUARD_MATCHER } from '../install.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOOK = path.join(ROOT, 'hooks', 'guardrails.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-guard-'));
const LOG_DIR = tmp();
// The built-in host lists are empty, so the tests bring their own project file (never the machine's own).
const PROJECT_FILE = path.join(LOG_DIR, 'project.json');
fs.writeFileSync(
  PROJECT_FILE,
  JSON.stringify({
    productionHosts: ['example-org.net', 'example-org.com'],
    nonProductionHosts: ['stage.example-org.net', 'stageapi.example-org.net']
  })
);
const ENV = {
  ...process.env,
  AI_KIT_GUARDRAILS_LOG: path.join(LOG_DIR, 'audit.jsonl'),
  AI_KIT_GUARDRAILS_CONFIG: path.join(LOG_DIR, 'none.json'),
  AI_KIT_PROJECT_CONFIG: PROJECT_FILE,
  BASE_URL: '',
  KC_PROD_HOSTS: '',
  KC_NONPROD_HOSTS: ''
};
const CWD = tmp(); // not a git repo: push / commit checks that need git stay quiet

const bash = (command, extra = {}) =>
  evaluate({ tool_name: 'Bash', tool_input: { command }, cwd: CWD, ...extra }, ENV).decision;
const tool = (tool_name, tool_input, extra = {}) =>
  evaluate({ tool_name, tool_input, cwd: CWD, ...extra }, ENV).decision;

// Secrets are assembled at run time so this file never contains one.
const AWS = 'AKIA' + 'ABCDEFGHIJKLMNOP';
const GH = 'ghp_' + 'a'.repeat(36);
const PK = '-----BEGIN ' + 'RSA PRIVATE KEY-----';

function expectAll(want, list, extra) {
  for (const cmd of list) assert.equal(bash(cmd, extra), want, `${want}: ${cmd.replace(/\n/g, '\\n')}`);
}

test('M1 protected branches, force-push, remote delete, --all are denied', () => {
  expectAll('deny', [
    'git push origin main',
    'git push origin master',
    'git push upstream develop',
    'git push origin HEAD:refs/heads/main',
    'git push -f origin feat/x',
    'git push --force-with-lease origin feat/x',
    'git push origin +feat/x',
    'git push origin --delete feat/x',
    'git push origin :feat/x',
    'git push --all',
    'git push --mirror origin',
    'cd x && git push origin main',
    'bash -c "git push origin main"'
  ]);
});

test('M2 skipping hooks is denied', () => {
  expectAll('deny', [
    'git commit --no-verify -m x',
    'git commit -nm x',
    'git push --no-verify origin feat/x',
    'HUSKY=0 git commit -m x',
    'SKIP_REVIEW_HOOK=1 git push origin feat/x',
    '$env:SKIP_REVIEW_HOOK=1; git push origin feat/x',
    'git -c core.hooksPath=/dev/null commit -m x'
  ]);
  assert.equal(bash('git commit -m "no -n here" --amend'), 'none');
});

test('M3 reading secret files is denied; examples, names-only and loaders are fine', () => {
  expectAll('deny', [
    'cat .env',
    'type .env.local',
    'Get-Content auth\\admin.json',
    'gc .\\auth\\client_admin.json',
    'cat ~/.ssh/id_rsa',
    'cat ~/.aws/credentials',
    'grep PASSWORD .env',
    'Select-String -Path .env -Pattern MFA',
    'cp .env /tmp/x',
    'git show HEAD:.env',
    'git diff .env',
    'bash -c "cat .env"',
    'echo $(cat .env)',
    'cat playwright/.auth/user.json',
    "node -e \"console.log(require('fs').readFileSync('.env','utf8'))\"",
    "[IO.File]::ReadAllText('.env')",
    'cat .env | head -3',
    'head -c 100 < .env',
    'cat key.pem'
  ]);
  expectAll('none', [
    'cat .env.example',
    'ls auth/',
    'Test-Path .env',
    'grep -n ".env" .gitignore',
    'echo ".env" >> .gitignore',
    'cp .env.example .env',
    'node --env-file=.env scripts/x.mjs',
    'npx playwright codegen --save-storage=auth/admin.json',
    'jq .key data.json',
    'git status',
    'git rm --cached .env',
    'git check-ignore .env'
  ]);
  assert.equal(tool('Read', { file_path: 'C:/r/.env' }), 'deny');
  assert.equal(tool('Read', { file_path: '/r/auth/admin.json' }), 'deny');
  assert.equal(tool('Grep', { pattern: 'x', path: '/r/.env' }), 'deny');
  assert.equal(tool('Read', { file_path: '/r/.env.example' }), 'none');
  assert.equal(tool('Read', { file_path: '/r/pages/BasePage.ts' }), 'none');
  assert.equal(tool('Write', { file_path: '/r/.env' }), 'ask');
});

test('isSecretPath', () => {
  for (const p of [
    '.env',
    'a/.env.stage',
    'auth/admin.json',
    '.auth/user.json',
    'C:\\Users\\a\\.ssh\\id_ed25519',
    'id_rsa',
    'x/storageState.json',
    'creds/credentials.json',
    'a.pem',
    '@.env',
    '--file=.env'
  ]) {
    assert.ok(isSecretPath(p), p);
  }
  for (const p of [
    '.env.example',
    '.env.sample',
    'auth.ts',
    'auth/README.md',
    'id_rsa.pub',
    '.key',
    'src/env.ts',
    'environment.json'
  ]) {
    assert.ok(!isSecretPath(p), p);
  }
});

test('M4 staging a secret file is denied; commit contents are checked', () => {
  assert.equal(bash('git add .env'), 'deny');
  assert.equal(bash('git add -f auth/admin.json'), 'deny');
  assert.equal(bash('git add pages/A.ts'), 'none');
  const cfg = loadConfig(ENV);
  const one = (file, line) => commitHits([file], addedLines(`+++ b/${file}\n@@ -0,0 +1 @@\n+${line}\n`), cfg);
  for (const line of [
    `const k = '${AWS}';`,
    `token: "${GH}"`,
    PK,
    "const a = process.env.QA_ADMIN_MFA_ANSWER || 'teacher1';",
    "const p = process.env['QA_PASSWORD'] ?? 'Secret#123';"
  ]) {
    const h = one('tests/a.spec.ts', line);
    assert.equal(h[0]?.level, 'deny', line);
    assert.ok(!JSON.stringify(h).includes(AWS) && !JSON.stringify(h).includes(GH), 'secret is redacted in the message');
  }
  assert.equal(one('tests/a.spec.ts', "const password = 'Kl3arP@ss9';")[0]?.level, 'ask');
  assert.equal(
    one('tests/a.spec.ts', "const password = 'invalidPass1';").length,
    0,
    'negative-test data is not flagged'
  );
  assert.equal(one('tests/a.spec.ts', 'const answer = process.env.QA_ADMIN_MFA_ANSWER;').length, 0);
  assert.equal(commitHits(['.env'], {}, cfg)[0].rule, 'M4');
});

test('R2 evidence and oversized fixtures ask', () => {
  const cfg = loadConfig(ENV);
  assert.equal(commitHits(['test-results/run/video.webm'], {}, cfg)[0].rule, 'R2');
  assert.equal(commitHits(['reports/results.json'], {}, cfg)[0].rule, 'R2');
  const big = `+++ b/fixtures/huge.xml\n@@ -0,0 +1,600 @@\n${'+<row/>\n'.repeat(600)}`;
  assert.equal(commitHits(['fixtures/huge.xml'], addedLines(big), cfg)[0].rule, 'R2');
  const small = `+++ b/fixtures/stub.json\n@@ -0,0 +1,30 @@\n${'+{}\n'.repeat(30)}`;
  assert.equal(commitHits(['fixtures/stub.json'], addedLines(small), cfg).length, 0);
});

test('M4 against a real staged commit', () => {
  const repo = tmp();
  const git = (...a) => spawnSync('git', a, { cwd: repo, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'qa@example.invalid');
  git('config', 'user.name', 'qa');
  fs.writeFileSync(path.join(repo, 'ok.ts'), 'export const a = 1;\n');
  git('add', 'ok.ts');
  const ctx = { cwd: repo };
  assert.equal(
    evaluate({ tool_name: 'Bash', tool_input: { command: 'git commit -m ok' }, ...ctx }, ENV).decision,
    'none'
  );
  fs.writeFileSync(path.join(repo, 'leak.ts'), `export const k = '${AWS}';\n`);
  git('add', 'leak.ts');
  const r = evaluate({ tool_name: 'Bash', tool_input: { command: 'git commit -m leak' }, ...ctx }, ENV);
  assert.equal(r.decision, 'deny');
  assert.match(r.hits[0].reason, /leak\.ts:1 adds a AWS access key/);
  fs.rmSync(repo, { recursive: true, force: true });
});

test('M1 bare git push on a protected branch is denied', () => {
  const repo = tmp();
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: repo });
  assert.equal(evaluate({ tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: repo }, ENV).decision, 'deny');
  assert.equal(
    evaluate({ tool_name: 'Bash', tool_input: { command: 'git push -u origin HEAD' }, cwd: repo }, ENV).decision,
    'deny'
  );
  spawnSync('git', ['checkout', '-q', '-b', 'feat/x'], { cwd: repo });
  assert.equal(
    evaluate({ tool_name: 'Bash', tool_input: { command: 'git push -u origin HEAD' }, cwd: repo }, ENV).decision,
    'ask'
  );
  fs.rmSync(repo, { recursive: true, force: true });
});

test('M5 production hosts are denied; stage is fine', () => {
  const cfg = loadConfig(ENV);
  assert.equal(hostKind('stage.example-org.net', cfg, ENV), 'nonprod');
  assert.equal(hostKind('stageapi.example-org.net', cfg, ENV), 'nonprod');
  assert.equal(hostKind('api.example-org.net', cfg, ENV), 'prod');
  assert.equal(hostKind('app.example-org.com', cfg, ENV), 'prod');
  assert.equal(hostKind('github.com', cfg, ENV), 'unknown');
  expectAll('deny', [
    'curl https://api.example-org.net/v1/users',
    'Invoke-RestMethod https://app.example-org.net/api',
    'BASE_URL=https://app.example-org.net npx playwright test',
    'ENVIRONMENT=production npm test',
    'npx playwright test https://beta.example-org.net'
  ]);
  expectAll('none', [
    'curl https://stage.example-org.net/health',
    'npx playwright test tests/location',
    'curl https://playwright.dev',
    'git commit -m "see https://api.example-org.net"'
  ]);
  assert.equal(
    evaluate(
      { tool_name: 'Bash', tool_input: { command: 'npx playwright test' }, cwd: CWD },
      { ...ENV, BASE_URL: 'https://app.example-org.net' }
    ).decision,
    'deny'
  );
  assert.equal(tool('WebFetch', { url: 'https://app.example-org.net/x' }), 'deny');
  assert.equal(tool('WebFetch', { url: 'https://playwright.dev/docs' }), 'none');
});

test('M6 the review agent cannot change the repo or GitHub; reports folder is fine', () => {
  const rv = { agent_type: 'pr-reviewer', cwd: ROOT }; // outside the temp folder, which reviews may write to
  expectAll(
    'deny',
    [
      'git checkout -b x',
      'git commit -m x',
      'git stash',
      'gh pr comment 5 -b hi',
      'gh pr review 5 --approve',
      'npm install',
      'echo x > src/a.ts',
      'rm pages/A.ts',
      'gh api -X POST repos/a/b/issues/1/comments -f body=x',
      'prettier --write .'
    ],
    rv
  );
  expectAll(
    'none',
    [
      'git fetch origin pull/5/head',
      'gh pr diff 5 --name-only',
      'gh api repos/a/b/pulls/1/comments',
      'git log -3',
      `cat > ${os.tmpdir().replace(/\\/g, '/')}/f.json <<'J'\n{}\nJ`
    ],
    rv
  );
  assert.equal(tool('Edit', { file_path: path.join(ROOT, 'pages', 'A.ts') }, rv), 'deny');
  assert.equal(bash('git checkout -b x'), 'none', 'the main session is not limited by M6');
});

test('M6 the central reports folder is read from the moved user folder (AI_KIT_USER_HOME)', () => {
  const userHome = tmp();
  const reports = path.join(path.dirname(ROOT), 'central-reports'); // outside the temp folder; never created
  fs.writeFileSync(path.join(userHome, '.code-review-kit.json'), JSON.stringify({ reportsDir: reports }));
  const write = (env) =>
    evaluate(
      {
        tool_name: 'Write',
        tool_input: { file_path: path.join(reports, 'a.md') },
        cwd: ROOT,
        agent_type: 'pr-reviewer'
      },
      env
    ).decision;
  assert.equal(write({ ...ENV, AI_KIT_USER_HOME: userHome }), 'none');
  assert.equal(write({ ...ENV, AI_KIT_USER_HOME: tmp() }), 'deny', 'no settings file there');
});

test('R1 destructive commands ask; disposable folders and dry runs do not', () => {
  expectAll('ask', [
    'git push origin feat/x',
    'git reset --hard HEAD~1',
    'git clean -fd',
    'git branch -D old',
    'gh pr merge 12'
  ]);
  expectAll('ask', ['rm -rf src', 'Remove-Item -Recurse -Force pages', 'rmdir /s /q tests'], { cwd: ROOT }); // temp folders are exempt
  expectAll('none', [
    'rm -rf node_modules test-results',
    'git push --dry-run origin feat/x',
    'git clean -n',
    'git branch -d merged',
    `rm -rf ${os.tmpdir().replace(/\\/g, '/')}/x`
  ]);
});

test('M7 guardrail settings changes ask', () => {
  assert.equal(bash('echo {} > ~/.claude/settings.json'), 'ask');
  assert.equal(bash('node install.mjs --no-guardrails'), 'ask');
  assert.equal(tool('Edit', { file_path: path.join(os.homedir(), '.claude', 'settings.json') }), 'ask');
});

test('M8 dashboard runs never publish; read-only runs change no files', () => {
  const ro = { ...ENV, AI_KIT_NO_PUSH: '1', AI_KIT_READ_ONLY: '1', AI_KIT_WRITE_ROOTS: path.join(CWD, 'out') };
  const ed = { ...ENV, AI_KIT_NO_PUSH: '1' };
  const b = (command, env) => evaluate({ tool_name: 'Bash', tool_input: { command }, cwd: CWD }, env).decision;
  const t = (file, env) => evaluate({ tool_name: 'Edit', tool_input: { file_path: file }, cwd: CWD }, env).decision;
  for (const env of [ro, ed]) {
    for (const c of [
      'git push origin feat/x',
      'git commit -m x',
      'git merge main',
      'gh pr comment 3 -b hi',
      'gh pr review 3 --approve',
      'gh api -X POST repos/a/b/issues/1/comments',
      'gh api repos/a/b/pulls/1/reviews -f event=APPROVE',
      'node scripts/post-review-comments.mjs --pr 2 --findings f.json'
    ]) {
      assert.equal(b(c, env), 'deny', c);
    }
    for (const c of [
      'git status',
      'git fetch origin',
      'gh pr view 3',
      'gh api repos/a/b/pulls',
      'node scripts/post-review-comments.mjs --pr 2 --findings f.json --dry-run'
    ]) {
      assert.equal(b(c, env), 'none', c);
    }
  }
  assert.equal(b('sed -i s/a/b/ src/x.ts', ro), 'deny');
  const src = path.join(ROOT, 'src', 'a.ts').replace(/\\/g, '/'); // the temp folder itself is always writable
  assert.equal(b(`echo hi > ${src}`, ro), 'deny');
  assert.equal(t(src, ro), 'deny');
  assert.equal(t(path.join(ROOT, 'out', 'a.md'), { ...ro, AI_KIT_WRITE_ROOTS: path.join(ROOT, 'out') }), 'none');
  assert.equal(t(src, ed), 'none');
  assert.equal(b('echo hi > src/a.ts', ed), 'none');
  assert.equal(bash('git commit -m x'), 'none'); // outside the dashboard nothing changes
});

test('your own guardrails (customRules): commands and file paths, deny or ask; a broken pattern is skipped', () => {
  const dir = tmp();
  const f = path.join(dir, 'g.json');
  fs.writeFileSync(
    f,
    JSON.stringify({
      customRules: [
        {
          id: 'U1',
          title: 'No npm publish',
          on: 'command',
          match: '\\bnpm\\s+publish\\b',
          level: 'deny',
          reason: 'CI publishes'
        },
        {
          id: 'U2',
          on: 'file',
          match: '(^|/)fixtures/prod/',
          tools: 'write',
          level: 'ask',
          reason: 'production fixtures'
        },
        { id: 'U3', on: 'command', match: '(', level: 'deny' },
        { id: 'U4', on: 'command', match: 'rm ', level: 'deny', enabled: false }
      ]
    })
  );
  const env = { ...ENV, AI_KIT_GUARDRAILS_CONFIG: f };
  const ev = (input) => evaluate({ cwd: CWD, ...input }, env);
  assert.equal(ev({ tool_name: 'Bash', tool_input: { command: 'cd x && npm publish --tag beta' } }).decision, 'deny');
  assert.match(
    ev({ tool_name: 'Bash', tool_input: { command: 'npm publish' } }).hits[0].reason,
    /No npm publish: CI publishes/
  );
  assert.equal(ev({ tool_name: 'Bash', tool_input: { command: 'npm test' } }).decision, 'none');
  assert.equal(ev({ tool_name: 'Write', tool_input: { file_path: 'src/fixtures/prod/a.json' } }).decision, 'ask');
  assert.equal(
    ev({ tool_name: 'Read', tool_input: { file_path: 'src/fixtures/prod/a.json' } }).decision,
    'none',
    'write-only rule'
  );
  assert.equal(ev({ tool_name: 'Bash', tool_input: { command: 'rm x' } }).decision, 'none', 'a switched-off rule');
});

test('heredoc and here-string bodies are data, not commands', () => {
  expectAll('none', [
    'git commit -m "$(cat <<\'EOM\'\nfix: never git push origin main\n\nEOM\n)"',
    'cat > out.json <<\'JSON\'\n{ "cmd": "git push --force origin main", "f": "cat .env" }\nJSON',
    "$m = @'\ngit push -f origin main\n'@\nWrite-Output $m"
  ]);
  assert.deepEqual(
    parseShell('a && b | c; d').map((s) => s.words[0]),
    ['a', 'b', 'c', 'd']
  );
});

test('config can soften or switch off a rule', () => {
  const dir = tmp();
  const conf = path.join(dir, 'g.json');
  fs.writeFileSync(conf, JSON.stringify({ rules: { M1: 'ask', R1: 'off' } }));
  const env = { ...ENV, AI_KIT_GUARDRAILS_CONFIG: conf };
  assert.equal(
    evaluate({ tool_name: 'Bash', tool_input: { command: 'git push origin main' }, cwd: CWD }, env).decision,
    'ask'
  );
  assert.equal(
    evaluate({ tool_name: 'Bash', tool_input: { command: 'git reset --hard' }, cwd: CWD }, env).decision,
    'none'
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('hook process: Claude JSON for deny/ask, silence for no opinion, audit line written', () => {
  const run = (input, args = []) =>
    spawnSync(process.execPath, [HOOK, ...args], { input: JSON.stringify(input), encoding: 'utf8', env: ENV });
  const deny = run({ tool_name: 'Bash', tool_input: { command: 'git push origin main' }, cwd: CWD });
  assert.equal(deny.status, 0);
  const out = JSON.parse(deny.stdout).hookSpecificOutput;
  assert.equal(out.permissionDecision, 'deny');
  assert.match(out.permissionDecisionReason, /M1/);
  const quiet = run({ tool_name: 'Bash', tool_input: { command: 'git status' }, cwd: CWD });
  assert.equal(quiet.stdout, '');
  assert.ok(!/"allow"/.test(quiet.stdout), 'never answers allow');
  const cursor = run({ hook_event_name: 'beforeShellExecution', command: 'cat .env', cwd: CWD }, ['--host', 'cursor']);
  assert.equal(JSON.parse(cursor.stdout).permission, 'deny');
  const log = fs
    .readFileSync(ENV.AI_KIT_GUARDRAILS_LOG, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.ok(log.some((e) => e.decision === 'deny' && e.rules.includes('M1')));
  assert.equal(run({}, []).status, 0, 'empty input never breaks the tool call');
  assert.equal(spawnSync(process.execPath, [HOOK], { input: 'not json', encoding: 'utf8', env: ENV }).status, 0);
});

test('install adds only its own hook entry and uninstall removes only that', () => {
  const dir = tmp();
  const homes = {
    userHome: dir,
    aiHome: path.join(dir, 'ai'),
    claudeHome: path.join(dir, 'claude'),
    cursorHome: path.join(dir, 'cursor')
  };
  fs.mkdirSync(homes.claudeHome, { recursive: true });
  const mine = { matcher: 'Bash', hooks: [{ type: 'command', command: 'node my-own-hook.mjs' }] };
  fs.writeFileSync(
    path.join(homes.claudeHome, 'settings.json'),
    JSON.stringify({ enabledPlugins: { a: true }, hooks: { PreToolUse: [mine], Stop: [] } })
  );
  const say = () => {};
  applyGuardrails(homes, { tool: 'both', 'guardrails-cursor': true }, say);
  applyGuardrails(homes, { tool: 'both', 'guardrails-cursor': true }, say); // idempotent
  const s = JSON.parse(fs.readFileSync(path.join(homes.claudeHome, 'settings.json'), 'utf8'));
  assert.equal(s.hooks.PreToolUse.length, 2);
  assert.equal(s.hooks.PreToolUse[1].matcher, GUARD_MATCHER);
  assert.deepEqual(s.enabledPlugins, { a: true });
  assert.ok(fs.existsSync(path.join(homes.claudeHome, 'settings.json.ai-kit-backup')));
  const c = JSON.parse(fs.readFileSync(path.join(homes.cursorHome, 'hooks.json'), 'utf8'));
  assert.equal(c.hooks.beforeShellExecution.length, 1);
  removeGuardrails(homes, say);
  const after = JSON.parse(fs.readFileSync(path.join(homes.claudeHome, 'settings.json'), 'utf8'));
  assert.deepEqual(after.hooks.PreToolUse, [mine]);
  assert.deepEqual(after.enabledPlugins, { a: true });
  assert.ok(
    !fs.existsSync(path.join(homes.cursorHome, 'hooks.json')),
    'a hooks.json that only held the guardrail is removed'
  );
  fs.writeFileSync(path.join(homes.claudeHome, 'settings.json'), '{ not json');
  assert.deepEqual(applyGuardrails(homes, { tool: 'claude' }, say), [], 'invalid settings are never overwritten');
  assert.equal(fs.readFileSync(path.join(homes.claudeHome, 'settings.json'), 'utf8'), '{ not json');
  fs.rmSync(dir, { recursive: true, force: true });
});

test.after(() => {
  fs.rmSync(LOG_DIR, { recursive: true, force: true });
  fs.rmSync(CWD, { recursive: true, force: true });
});

test('T1–T3 token rules: whole reads of huge, generated or raw review files and the whole PR diff are denied; parts are fine', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'big.spec.ts'), 'const x = 1; // filler line for size\n'.repeat(2000));
  fs.writeFileSync(path.join(dir, 'small.ts'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(dir, 'pr-9-scan-brief.md'), '# brief\n'.repeat(8000));
  const at = { cwd: dir };
  const t = (name, input) => evaluate({ tool_name: name, tool_input: input, cwd: dir }, ENV);
  assert.equal(t('Read', { file_path: 'big.spec.ts' }).decision, 'deny');
  assert.equal(t('Read', { file_path: 'big.spec.ts' }).hits[0].rule, 'T1');
  assert.equal(
    t('Read', { file_path: 'big.spec.ts', offset: 100, limit: 200 }).decision,
    'none',
    'a line range is fine'
  );
  assert.equal(t('Read', { file_path: 'small.ts' }).decision, 'none');
  assert.equal(
    t('Read', { file_path: 'pr-9-scan-brief.md' }).decision,
    'none',
    'the review brief is meant to be read whole'
  );
  for (const f of [
    'package-lock.json',
    'web/yarn.lock',
    'dist/app.min.js',
    'node_modules/x/index.js',
    'reports/pr-9-scan.json',
    'reports/pr-9-scan.diff'
  ]) {
    const r = t('Read', { file_path: f });
    assert.equal(r.decision, 'deny', f);
    assert.equal(r.hits[0].rule, 'T2', f);
  }
  expectAll(
    'deny',
    [
      'cat big.spec.ts',
      'Get-Content big.spec.ts',
      'type package-lock.json',
      'gh pr diff 22',
      'gh pr diff 22 --repo o/r'
    ],
    at
  );
  expectAll(
    'none',
    [
      'head -50 big.spec.ts',
      'Get-Content big.spec.ts -TotalCount 40',
      'cat big.spec.ts | grep foo',
      'gh pr diff 22 --name-only',
      'gh pr diff 22 > pr.diff',
      'cat small.ts'
    ],
    at
  );
  const off = path.join(dir, 'g.json');
  fs.writeFileSync(off, JSON.stringify({ rules: { T1: 'off', T3: 'off' }, largeFileLines: 5000 }));
  assert.equal(
    evaluate(
      { tool_name: 'Bash', tool_input: { command: 'gh pr diff 22' }, cwd: dir },
      { ...ENV, AI_KIT_GUARDRAILS_CONFIG: off }
    ).decision,
    'none',
    'T3 can be switched off'
  );
  assert.equal(
    evaluate(
      { tool_name: 'Read', tool_input: { file_path: 'big.spec.ts' }, cwd: dir },
      { ...ENV, AI_KIT_GUARDRAILS_CONFIG: off }
    ).decision,
    'none'
  );
  fs.rmSync(dir, { recursive: true, force: true });
});
