import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const scriptsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts');

function runNode(script, args, cwd, env = {}) {
  return spawnSync(process.execPath, [path.join(scriptsDir, script), ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env }
  });
}

function git(cwd, args) {
  const result = spawnSync('git', ['-c', 'credential.helper=', '-c', 'core.askPass=', ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' }
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return (result.stdout || '').trim();
}

function initRepo(cwd, branch) {
  fs.mkdirSync(cwd, { recursive: true });
  git(cwd, ['init', '-b', 'master']);
  git(cwd, ['config', 'user.email', 'kit-test@example.com']);
  git(cwd, ['config', 'user.name', 'kit-test']);
  fs.writeFileSync(path.join(cwd, 'README.md'), 'base\n');
  git(cwd, ['add', 'README.md']);
  git(cwd, ['commit', '-m', 'base']);
  git(cwd, ['checkout', '-b', branch]);
}

test('help prints the command list', () => {
  const result = runNode('run-help.mjs', [], os.tmpdir());
  assert.equal(result.status, 0);
  assert.match(result.stdout, /\/qa/);
  assert.match(result.stdout, /\/ship/);
});

test('help exits 1 for an unknown command', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'help-'));
  const result = runNode('run-help.mjs', ['not-a-command'], cwd);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /No kit command/);
});

test('commit preview leaves secrets unstaged and --apply commits the safe file', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-'));
  initRepo(cwd, 'feature/ATS-9-widget');
  fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'src', 'app.ts'), 'export const n = 1;\n');
  fs.writeFileSync(path.join(cwd, '.env'), 'TOKEN=secret\n');

  const preview = runNode('run-commit.mjs', [], cwd);
  assert.equal(preview.status, 0);
  assert.match(preview.stdout, /src\/app\.ts|src\\app\.ts/);
  assert.match(preview.stdout, /secret/);
  assert.match(preview.stdout, /Preview only/);
  assert.equal(git(cwd, ['status', '--porcelain']).includes('.env'), true);

  const apply = runNode('run-commit.mjs', ['--apply'], cwd);
  assert.equal(apply.status, 0, apply.stderr || apply.stdout);
  assert.match(git(cwd, ['log', '-1', '--format=%s']), /feat\(ATS-9\):/);
  const tracked = git(cwd, ['ls-files']);
  assert.match(tracked, /src\/app\.ts|src\\app\.ts/);
  assert.doesNotMatch(tracked, /\.env/);
});

test('commit preview fails lint and does not commit', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-lint-'));
  initRepo(cwd, 'feature/ATS-11-lint');
  fs.writeFileSync(path.join(cwd, 'src.ts'), 'export const n = 1;\n');
  fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ scripts: { lint: 'node -e "process.exit(1)"' } }));

  const preview = runNode('run-commit.mjs', [], cwd);
  assert.equal(preview.status, 1);
  assert.match(`${preview.stdout}${preview.stderr}`, /lint/);
  assert.match(preview.stdout, /Will commit/);
  assert.match(preview.stdout, /src\.ts/);

  const apply = runNode('run-commit.mjs', ['--apply'], cwd);
  assert.equal(apply.status, 1);
  assert.equal(git(cwd, ['log', '-1', '--format=%s']), 'base');
});

test('commit runs passing lint and format:check, then commits only the ticket file', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-ok-'));
  initRepo(cwd, 'feature/ATS-12-fmt');
  fs.writeFileSync(path.join(cwd, 'src.ts'), 'export const n = 1;\n');
  fs.writeFileSync(path.join(cwd, 'AGENTS.md'), 'kit\n');
  fs.writeFileSync(
    path.join(cwd, 'package.json'),
    JSON.stringify({
      scripts: {
        lint: 'node -e "process.exit(0)"',
        'format:check': 'node -e "process.exit(0)"'
      }
    })
  );

  const preview = runNode('run-commit.mjs', [], cwd);
  assert.equal(preview.status, 0, preview.stderr || preview.stdout);
  assert.match(preview.stdout, /lint[\s\S]*pass/i);
  assert.match(preview.stdout, /format[\s\S]*pass/i);
  assert.match(preview.stdout, /Will commit/);
  assert.match(preview.stdout, /Will leave out/);
  assert.match(preview.stdout, /AGENTS\.md/);

  const apply = runNode('run-commit.mjs', ['--apply'], cwd);
  assert.equal(apply.status, 0, apply.stderr || apply.stdout);
  const tracked = git(cwd, ['ls-files']);
  assert.match(tracked, /src\.ts/);
  assert.doesNotMatch(tracked, /AGENTS\.md/);
});

test('commit names an install command when lint and format scripts are missing and still commits on yes', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-missing-'));
  initRepo(cwd, 'feature/ATS-13-tools');
  fs.writeFileSync(path.join(cwd, 'src.ts'), 'export const n = 1;\n');
  fs.writeFileSync(path.join(cwd, 'package.json'), '{}\n');

  const preview = runNode('run-commit.mjs', [], cwd);
  assert.equal(preview.status, 0, preview.stderr || preview.stdout);
  assert.match(preview.stdout, /skipped/);
  assert.match(preview.stdout, /npm install -D eslint prettier/);
  assert.match(preview.stdout, /or skip/i);

  const apply = runNode('run-commit.mjs', ['--apply'], cwd);
  assert.equal(apply.status, 0, apply.stderr || apply.stdout);
  assert.match(git(cwd, ['log', '-1', '--format=%s']), /ATS-13/);
});

test('commit preview fails typecheck and does not commit', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-types-'));
  initRepo(cwd, 'feature/ATS-15-types');
  fs.writeFileSync(path.join(cwd, 'src.ts'), 'export const n = 1;\n');
  fs.writeFileSync(
    path.join(cwd, 'package.json'),
    JSON.stringify({
      scripts: {
        lint: 'node -e "process.exit(0)"',
        'format:check': 'node -e "process.exit(0)"',
        typecheck: 'node -e "process.exit(1)"'
      }
    })
  );

  const preview = runNode('run-commit.mjs', [], cwd);
  assert.equal(preview.status, 1);
  assert.match(preview.stdout, /typecheck[\s\S]*fail/);

  const apply = runNode('run-commit.mjs', ['--apply'], cwd);
  assert.equal(apply.status, 1);
  assert.equal(git(cwd, ['log', '-1', '--format=%s']), 'base');
});

test('commit names a typescript install command when typecheck is missing and still commits on yes', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-notypes-'));
  initRepo(cwd, 'feature/ATS-16-notypes');
  fs.writeFileSync(path.join(cwd, 'src.ts'), 'export const n = 1;\n');
  fs.writeFileSync(
    path.join(cwd, 'package.json'),
    JSON.stringify({
      scripts: {
        lint: 'node -e "process.exit(0)"',
        'format:check': 'node -e "process.exit(0)"'
      }
    })
  );

  const preview = runNode('run-commit.mjs', [], cwd);
  assert.equal(preview.status, 0, preview.stderr || preview.stdout);
  assert.match(preview.stdout, /typecheck[\s\S]*skipped/);
  assert.match(preview.stdout, /npm install -D typescript/);
  assert.match(preview.stdout, /or skip/i);

  const apply = runNode('run-commit.mjs', ['--apply'], cwd);
  assert.equal(apply.status, 0, apply.stderr || apply.stdout);
  assert.match(git(cwd, ['log', '-1', '--format=%s']), /ATS-16/);
});

test('push preview refuses a kit file and --apply pushes a clean feature branch', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'push-'));
  const remote = path.join(root, 'remote.git');
  const cwd = path.join(root, 'repo');
  git(root, ['init', '--bare', remote]);
  initRepo(cwd, 'feature/ATS-4-push');
  git(cwd, ['remote', 'add', 'origin', remote]);
  fs.writeFileSync(path.join(cwd, 'src.txt'), 'ticket\n');
  git(cwd, ['add', 'src.txt']);
  git(cwd, ['commit', '-m', 'feat(ATS-4): add src']);

  const preview = runNode('run-push.mjs', [], cwd);
  assert.equal(preview.status, 0, preview.stderr || preview.stdout);
  assert.match(preview.stdout, /Preview only/);
  const before = spawnSync('git', ['rev-parse', '--verify', 'feature/ATS-4-push'], { cwd: remote, encoding: 'utf8' });
  assert.notEqual(before.status, 0);

  const apply = runNode('run-push.mjs', ['--apply'], cwd);
  assert.equal(apply.status, 0, apply.stderr || apply.stdout);
  assert.match(git(remote, ['log', '-1', '--format=%s', 'feature/ATS-4-push']), /feat\(ATS-4\): add src/);

  fs.mkdirSync(path.join(cwd, '.cursor'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.cursor', 'hooks.json'), '{}\n');
  git(cwd, ['add', '.cursor/hooks.json']);
  git(cwd, ['commit', '-m', 'chore: kit']);
  const blocked = runNode('run-push.mjs', ['--apply'], cwd);
  assert.equal(blocked.status, 1);
  assert.match(`${blocked.stdout}${blocked.stderr}`, /Refusing to push/);
});

test('create-pr preview needs no remote and --apply stops without a token', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-'));
  initRepo(cwd, 'feature/ATS-3-pr');
  const preview = runNode('run-create-pr.mjs', [], cwd, {
    GITHUB_TOKEN: '',
    GITHUB_PERSONAL_ACCESS_TOKEN: ''
  });
  assert.equal(preview.status, 0, preview.stderr || preview.stdout);
  assert.match(preview.stdout, /Preview only/);
  assert.match(preview.stdout, /On origin: no/);

  git(cwd, ['remote', 'add', 'origin', cwd]);
  git(cwd, ['update-ref', 'refs/remotes/origin/feature/ATS-3-pr', 'HEAD']);
  git(cwd, ['branch', '--set-upstream-to', 'origin/feature/ATS-3-pr']);
  const applyNoToken = runNode('run-create-pr.mjs', ['--apply'], cwd, {
    GITHUB_TOKEN: '',
    GITHUB_PERSONAL_ACCESS_TOKEN: ''
  });
  assert.equal(applyNoToken.status, 1);
  assert.match(`${applyNoToken.stdout}${applyNoToken.stderr}`, /GITHUB_TOKEN/);

  // Token set but origin is a local path, not a GitHub URL → cannot resolve owner/repo
  const applyBadRemote = runNode('run-create-pr.mjs', ['--apply'], cwd, {
    GITHUB_TOKEN: 'test-token'
  });
  assert.equal(applyBadRemote.status, 1);
  assert.match(`${applyBadRemote.stdout}${applyBadRemote.stderr}`, /owner\/repo|origin remote/i);
});

test('create-pr preview uses GitHub when origin is GitHub', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'pr-gh-'));
  initRepo(cwd, 'feature/ATS-5-pr');
  git(cwd, ['remote', 'add', 'origin', 'https://github.com/example-org/kc-app-testing.git']);
  git(cwd, ['update-ref', 'refs/remotes/origin/feature/ATS-5-pr', 'HEAD']);
  git(cwd, ['branch', '--set-upstream-to', 'origin/feature/ATS-5-pr']);
  const preview = runNode('run-create-pr.mjs', [], cwd, {
    GITHUB_TOKEN: '',
    GITHUB_PERSONAL_ACCESS_TOKEN: ''
  });
  assert.equal(preview.status, 0, preview.stderr || preview.stdout);
  assert.match(preview.stdout, /Host: GitHub/);
  assert.match(preview.stdout, /example-org\/kc-app-testing/);
  assert.match(preview.stdout, /Preview only/);

  const apply = runNode('run-create-pr.mjs', ['--apply'], cwd, {
    GITHUB_TOKEN: '',
    GITHUB_PERSONAL_ACCESS_TOKEN: ''
  });
  assert.equal(apply.status, 1);
  assert.match(`${apply.stdout}${apply.stderr}`, /GITHUB_TOKEN/);
});

test('quality gate names the install command when lint and format scripts are missing', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-missing-'));
  initRepo(cwd, 'feature/ATS-14-gate');
  fs.writeFileSync(path.join(cwd, 'src.ts'), 'export const n = 1;\n');
  fs.writeFileSync(path.join(cwd, 'package.json'), '{}\n');

  const result = runNode('run-quality-gate.mjs', ['--skip-audit'], cwd);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /skipped/);
  assert.match(result.stdout, /npm install -D eslint prettier/);
  assert.match(result.stdout, /does not install/);
});

test('quality gate fails when typecheck fails', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-types-'));
  initRepo(cwd, 'feature/ATS-17-types');
  fs.writeFileSync(path.join(cwd, 'src.ts'), 'export const n = 1;\n');
  fs.writeFileSync(
    path.join(cwd, 'package.json'),
    JSON.stringify({
      scripts: {
        lint: 'node -e "process.exit(0)"',
        typecheck: 'node -e "process.exit(1)"'
      }
    })
  );

  const result = runNode('run-quality-gate.mjs', ['--skip-audit'], cwd);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /typecheck[\s\S]*fail/);
});

test('quality gate names the typescript install command when typecheck is missing', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-notypes-'));
  initRepo(cwd, 'feature/ATS-18-notypes');
  fs.writeFileSync(path.join(cwd, 'src.ts'), 'export const n = 1;\n');
  fs.writeFileSync(path.join(cwd, 'package.json'), JSON.stringify({ scripts: { lint: 'node -e "process.exit(0)"' } }));

  const result = runNode('run-quality-gate.mjs', ['--skip-audit'], cwd);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /typecheck[\s\S]*skipped/);
  assert.match(result.stdout, /npm install -D typescript/);
  assert.match(result.stdout, /does not install/);
});

test('commit does not ask for typescript when the repo has no TypeScript', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-js-'));
  initRepo(cwd, 'feature/ATS-19-js');
  fs.writeFileSync(path.join(cwd, 'index.js'), 'module.exports = 1;\n');
  fs.writeFileSync(path.join(cwd, 'package.json'), '{}\n');

  const preview = runNode('run-commit.mjs', [], cwd);
  assert.equal(preview.status, 0, preview.stderr || preview.stdout);
  assert.match(preview.stdout, /npm install -D eslint prettier/);
  assert.doesNotMatch(preview.stdout, /typescript/);
});

test('commit plans a Java check from pom.xml and does not ask for typescript', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-java-'));
  initRepo(cwd, 'feature/ATS-20-java');
  fs.mkdirSync(path.join(cwd, 'src', 'main', 'java'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'pom.xml'), '<project></project>\n');
  fs.writeFileSync(path.join(cwd, 'src', 'main', 'java', 'App.java'), 'class App {}\n');

  const preview = runNode('run-commit.mjs', [], cwd, { AI_KIT_PLAN_ONLY: '1' });
  assert.equal(preview.status, 0, preview.stderr || preview.stdout);
  assert.match(preview.stdout, /mvn/);
  assert.doesNotMatch(preview.stdout, /typescript/);
  assert.doesNotMatch(preview.stdout, /no package\.json/);
});

test('commit names a Python install command when no Python linter is declared', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-py-'));
  initRepo(cwd, 'feature/ATS-21-py');
  fs.writeFileSync(path.join(cwd, 'pyproject.toml'), '[project]\nname = "demo"\n');
  fs.writeFileSync(path.join(cwd, 'main.py'), 'print(1)\n');

  const preview = runNode('run-commit.mjs', [], cwd, { AI_KIT_PLAN_ONLY: '1' });
  assert.equal(preview.status, 0, preview.stderr || preview.stdout);
  assert.match(preview.stdout, /pip install ruff/);
  assert.doesNotMatch(preview.stdout, /typescript/);
});

test('quality gate runs typecheck for a JavaScript change when that script exists', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-js-'));
  initRepo(cwd, 'feature/ATS-22-js');
  fs.writeFileSync(path.join(cwd, 'index.js'), 'module.exports = 1;\n');
  fs.writeFileSync(
    path.join(cwd, 'package.json'),
    JSON.stringify({
      scripts: {
        lint: 'node -e "process.exit(0)"',
        typecheck: 'node -e "process.exit(1)"'
      }
    })
  );

  const result = runNode('run-quality-gate.mjs', ['--skip-audit'], cwd);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /typecheck[\s\S]*fail/);
});

test('quality gate plans checks from a non-node manifest', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-go-'));
  initRepo(cwd, 'feature/ATS-23-go');
  fs.writeFileSync(path.join(cwd, 'go.mod'), 'module example.com/demo\n\ngo 1.22\n');
  fs.writeFileSync(path.join(cwd, 'main.go'), 'package main\nfunc main() {}\n');

  const result = runNode('run-quality-gate.mjs', ['--skip-audit'], cwd, { AI_KIT_PLAN_ONLY: '1' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /go vet/);
  assert.doesNotMatch(result.stdout, /typescript/);
  assert.doesNotMatch(result.stdout, /Use Maven\/Gradle/);
});

test('help advanced prints the step commands', () => {
  const result = runNode('run-help.mjs', ['advanced'], os.tmpdir());
  assert.equal(result.status, 0);
  assert.match(result.stdout, /\/generate-ui-tests/);
  assert.doesNotMatch(result.stdout, /\/quality-gate|\/commit\b/);
});

test('help lists the daily agent commands', () => {
  const result = runNode('run-help.mjs', [], os.tmpdir());
  assert.match(result.stdout, /\/check/);
  assert.match(result.stdout, /\/ship/);
  assert.match(result.stdout, /\/qa/);
});

test('regression selection picks the test that uses a changed file', async () => {
  const { selectTests } = await import('../scripts/select-affected-tests.mjs');
  const texts = {
    'src/cart.test.ts': "import { total } from './cart';",
    'src/user.test.ts': "import { name } from './user';",
    'src/index.test.ts': "import x from './index';"
  };
  const { picked, uncovered } = selectTests(['src/cart.ts', 'src/orphan.ts'], Object.keys(texts), (f) => texts[f]);
  assert.ok(picked.has('src/cart.test.ts'));
  assert.ok(!picked.has('src/user.test.ts'));
  assert.deepEqual(uncovered, ['src/orphan.ts']);
});

test('regression preview in a repo with no changes selects nothing', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'reg-'));
  initRepo(cwd, 'feature/ATS-40-reg');
  const result = runNode('select-affected-tests.mjs', [], cwd);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /No changed files/);
});

test('cd tests list only post-deploy scripts by default and always refuse a non-test URL', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-'));
  fs.writeFileSync(
    path.join(cwd, 'package.json'),
    JSON.stringify({
      scripts: {
        'test:smoke': 'echo smoke',
        'test:api': 'echo api',
        'test:e2e': 'echo e2e',
        'test:watch': 'x',
        build: 'x'
      }
    })
  );
  const listed = runNode('run-cd-tests.mjs', [], cwd);
  assert.equal(listed.status, 0);
  assert.match(listed.stdout, /test:smoke/);
  assert.doesNotMatch(listed.stdout, /test:api/);
  assert.doesNotMatch(listed.stdout, /test:e2e/);
  assert.doesNotMatch(listed.stdout, /test:watch/);
  const refused = runNode('run-cd-tests.mjs', ['--apply', '--env', 'https://app.example.com'], cwd);
  assert.equal(refused.status, 1);
  assert.match(refused.stdout, /Refused/);
  const noOverride = runNode('run-cd-tests.mjs', ['--apply', '--env', 'https://app.example.com', '--allow-prod'], cwd);
  assert.equal(noOverride.status, 1);
  assert.match(noOverride.stdout, /Refused/);
  const unknown = runNode('run-cd-tests.mjs', ['--apply', '--env', 'https://qa.example.test', '--suite', 'nope'], cwd);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stdout, /Unknown suite/);
});

test('cd stage preview is N/A without a CI file and shown for a Jenkinsfile', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-stage-'));
  assert.match(runNode('run-cd-tests.mjs', ['--stage'], cwd).stdout, /N\/A/);
  fs.writeFileSync(path.join(cwd, 'Jenkinsfile'), 'pipeline {}\n');
  const shown = runNode('run-cd-tests.mjs', ['--stage'], cwd);
  assert.match(shown.stdout, /stage\('CD tests'\)/);
  assert.equal(fs.readFileSync(path.join(cwd, 'Jenkinsfile'), 'utf8'), 'pipeline {}\n');
});

test('qa report says not run when no script ran', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-report-'));
  const result = runNode('run-qa-report.mjs', ['--ticket', 'ATS-9'], cwd);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /not run/);
  assert.match(result.stdout, /nothing run yet/);
});

test('check reads Critical counts from the last scan', async () => {
  const { readScanCounts } = await import('../scripts/run-check.mjs');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'check-'));
  fs.mkdirSync(path.join(cwd, '.cursor', 'last-run'), { recursive: true });
  fs.writeFileSync(
    path.join(cwd, '.cursor', 'last-run', 'code-review-scan.json'),
    JSON.stringify({
      meta: {
        criticalCount: 1,
        highCount: 1,
        score: { total: 50, target: 85 },
        mergeHint: { mergeRecommendation: 'DO NOT MERGE' }
      }
    })
  );
  const r = readScanCounts(cwd);
  assert.equal(r.counts.Critical, 1);
  assert.equal(r.counts.High, 1);
  assert.equal(r.score, 50);
});

test('cd env maps the URL to the names the repo reads', async () => {
  const { cdEnv } = await import('../scripts/run-cd-tests.mjs');
  const env = cdEnv('https://qa1.example.test:8443/', { cd: { env: { HOST: '{origin}', SERVER_PORT: '{port}' } } });
  assert.equal(env.HOST, 'https://qa1.example.test');
  assert.equal(env.SERVER_PORT, '8443');
  assert.equal(env.BASE_URL, 'https://qa1.example.test:8443');
});

test('qa triage groups failures by cause, cleans errors, and keeps flaky apart', async () => {
  const { fromPlaywrightJson, fromCsv, fromJunit, triage, cleanError, kindOf, formatTriage } =
    await import('../scripts/run-qa-triage.mjs');
  const fail = (title, message, stack = '') => ({
    title,
    file: 'tests/orders/list.spec.ts',
    line: 1,
    tests: [{ status: 'unexpected', results: [{ status: 'failed', error: { message, stack } }] }]
  });
  const data = {
    suites: [
      {
        title: 'list.spec.ts',
        file: 'tests/orders/list.spec.ts',
        specs: [
          fail(
            'a',
            "\u001b[31mError: locator.click: Timeout 30000ms exceeded.\u001b[39m\nCall log:\n  - waiting for getByRole('button', { name: 'Save' })\n<div>dom</div>",
            'at OrdersPage.save (pages/OrdersPage.ts:42:15)'
          ),
          fail(
            'b',
            "Error: locator.click: Timeout 30000ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'Save' })",
            'at OrdersPage.save (pages/OrdersPage.ts:42:15)'
          ),
          {
            title: 'c',
            file: 'tests/orders/list.spec.ts',
            tests: [
              {
                status: 'flaky',
                results: [
                  { status: 'failed', error: { message: 'Error: Timeout 5000ms exceeded' } },
                  { status: 'passed' }
                ]
              }
            ]
          },
          {
            title: 'd',
            file: 'tests/orders/list.spec.ts',
            tests: [{ status: 'expected', results: [{ status: 'passed' }] }]
          }
        ]
      }
    ]
  };
  const r = triage(fromPlaywrightJson(data));
  assert.equal(r.counts.failed, 2);
  assert.equal(r.counts.flaky, 1);
  assert.equal(r.groups[0].tests.length, 2);
  assert.equal(r.groups[0].kind, 'locator / UI change');
  assert.equal(r.groups[0].where, 'pages/OrdersPage.ts:42');
  assert.equal(r.groups.at(-1).kind, 'flaky');
  // eslint-disable-next-line no-control-regex -- checks that no ANSI escape is left
  assert.doesNotMatch(cleanError(data.suites[0].specs[0].tests[0].results[0].error.message), /dom|\u001b|Call log/);
  assert.equal(kindOf('Expected: "Saved"\nReceived: "Draft"'), 'assertion — possible defect');
  assert.equal(kindOf('net::ERR_CONNECTION_REFUSED'), 'environment');
  assert.equal(kindOf('Field Email is required'), 'config / test data');
  const text = formatTriage(r, 'results.json');
  assert.match(text, /What next\?/);
  assert.match(text, /1\. `\/qa rerun group 1 yes`/);
  assert.match(text, /2\. `\/qa fix group 1` — recommended fix/);

  const csv = fromCsv(
    'Module,Test Case,Status,Error Message\nProfile,TC1,Fail,"waiting for getByLabel(\'First name\')"\nProfile,TC2,Failed,"waiting for getByLabel(\'First name\')"\nOrders,TC3,Pass,\n'
  );
  const rc = triage(csv);
  assert.equal(rc.counts.passed, 1);
  assert.equal(rc.groups.length, 1);
  assert.equal(rc.groups[0].modules[0], 'Profile');

  const junit = fromJunit(
    '<testsuites><testsuite><testcase name="t1" classname="x"><failure message="Timeout">waiting for locator(\'#save\')</failure></testcase><testcase name="t2" classname="x"/></testsuite></testsuites>'
  );
  assert.equal(junit.filter((t) => t.status === 'failed').length, 1);
  assert.equal(junit.filter((t) => t.status === 'passed').length, 1);
});

test('qa impact follows imports and aliases to specs and rates the risk', async () => {
  const { buildReverseGraph, impactOf } = await import('../scripts/run-qa-impact.mjs');
  const src = {
    'pages/LoginPage.ts': 'export class LoginPage {}',
    'fixtures/base.ts': "import { LoginPage } from '../pages/LoginPage';",
    'tests/orders/a.spec.ts': "import { test } from '../../fixtures/base';",
    'tests/profile/b.spec.ts': "import { LoginPage } from '@pages/LoginPage';",
    'tests/profile/c.spec.ts': "import x from './helper';",
    'tests/profile/helper.ts': 'export default 1;'
  };
  const files = Object.keys(src);
  const rev = buildReverseGraph(files, (f) => src[f], [{ prefix: '@pages/', target: 'pages/' }]);
  const [page, helper] = impactOf(['pages/LoginPage.ts', 'tests/profile/helper.ts'], files, rev);
  assert.deepEqual(page.specs, ['tests/orders/a.spec.ts', 'tests/profile/b.spec.ts']);
  assert.equal(page.risk, 'High');
  assert.deepEqual(helper.specs, ['tests/profile/c.spec.ts']);
  assert.equal(helper.risk, 'Low');
  assert.equal(impactOf(['fixtures/base.ts'], files, rev)[0].risk, 'High');
});

test('triage adds confidence, priority and why from counted facts only', async () => {
  const { scoreGroup, kindOf } = await import('../scripts/run-qa-triage.mjs');
  const t = (title, module) => ({ title, module, file: `tests/${module}/a.spec.ts` });
  const shared = scoreGroup({
    kind: 'locator / UI change',
    locator: "getByRole('button')",
    where: 'pages/OrdersPage.ts:42',
    modules: ['orders', 'profile'],
    tests: [t('a', 'orders'), t('b', 'orders'), t('c', 'profile')]
  });
  assert.equal(shared.confidence, 'High');
  assert.equal(shared.priority, 'P1');
  assert.equal(shared.shared, true);
  assert.equal(shared.status, 'suspected');
  assert.match(shared.why, /3 tests · 2 modules · shared code/);
  const one = scoreGroup({
    kind: 'timing',
    where: 'tests/orders/a.spec.ts:9',
    modules: ['orders'],
    tests: [t('a', 'orders')]
  });
  assert.equal(one.priority, 'P3');
  assert.equal(one.confidence, 'Low');
  assert.equal(
    scoreGroup({ kind: 'assertion — possible defect', modules: ['x'], tests: [t('a', 'x')] }).priority,
    'Decide (bug?)'
  );
  assert.equal(scoreGroup({ kind: 'unknown', modules: ['x'], tests: [t('a', 'x')] }).confidence, 'Low');
  assert.equal(
    scoreGroup({ kind: 'timing', modules: ['x'], tests: [{ title: 'checkout @smoke', module: 'x', file: '' }] })
      .priority,
    'P1'
  );
  assert.equal(kindOf('page.goto: net::ERR_CONNECTION_REFUSED'), 'environment');
  assert.equal(kindOf('Response status 503 from /api/orders'), 'network / API');
  assert.equal(kindOf('Expected URL /home, redirected to login page'), 'auth / session');
  assert.equal(kindOf('something odd happened'), 'unknown');
});

test('qa rerun compares runs and never calls a single pass a fix', async () => {
  const { verdict, argsFor, targetsFrom } = await import('../scripts/run-qa-rerun.mjs');
  const fail = (m) => ({ status: 'failed', rawError: m });
  const pass = { status: 'passed', rawError: '' };
  const loc = "locator.click: Timeout 30000ms exceeded. waiting for getByRole('button')";
  assert.equal(
    verdict([fail(loc), fail(loc), fail(loc)], { kind: 'locator / UI change' }).status,
    'Reproducible failure'
  );
  assert.equal(
    verdict([fail('Expected: 1 Received: 2'), fail('Expected: 1 Received: 2')], { kind: 'locator / UI change' }).status,
    'Reproducible — different error'
  );
  assert.equal(verdict([fail(loc), pass, fail(loc)], { kind: 'locator / UI change' }).status, 'Intermittent / flaky');
  assert.equal(verdict([pass, pass, pass], { kind: 'timing' }).status, 'Not reproduced');
  assert.equal(verdict([fail('net::ERR_CONNECTION_REFUSED')], {}).status, 'Environment-related');
  assert.equal(verdict([], {}).status, 'Inconclusive');
  assert.deepEqual(argsFor({ title: 'Orders › saves (order)', file: 'orders/list.spec.ts' }, 3), [
    'test',
    'orders/list\\.spec\\.ts',
    '-g',
    'saves \\(order\\)',
    '--retries=0',
    '--repeat-each=3',
    '--reporter=json'
  ]);
  const triage = { groups: [{ id: 2, kind: 'timing', error: 'x', tests: [{ title: 'a', file: 'f.spec.ts' }] }] };
  assert.equal(targetsFrom({ group: 2 }, triage)[0].kind, 'timing');
  assert.equal(targetsFrom({ group: 9 }, triage).length, 0);
});

test('qa preflight checks generic prerequisites and never prints values', async () => {
  const { preflight, formatPreflight, readConfig, envNames } = await import('../scripts/run-qa-preflight.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preflight-'));
  fs.mkdirSync(path.join(root, 'ui-tests', 'tests'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'ui-tests', 'playwright.config.ts'),
    "export default { testDir: './tests', use: { baseURL: process.env.APP_URL_PF, storageState: 'auth/user.json' } };\n"
  );
  fs.writeFileSync(path.join(root, 'ui-tests', 'tests', 'a.spec.ts'), 'const p = process.env.SECRET_PW_PF;\n');
  const cfg = readConfig(fs.readFileSync(path.join(root, 'ui-tests', 'playwright.config.ts'), 'utf8'));
  assert.equal(cfg.baseURLEnv, 'APP_URL_PF');
  assert.deepEqual(envNames(["process.env.A_B; process.env['C_D']; process.env.CI"]), ['A_B', 'C_D']);
  const r = await preflight({ root });
  const byCheck = Object.fromEntries(r.rows.map((x) => [x.check, x]));
  assert.equal(byCheck['Playwright config'].result, 'ok');
  assert.equal(byCheck['Test folder'].result, 'ok');
  assert.equal(byCheck['Base URL'].result, 'missing');
  assert.equal(byCheck['Saved login (storageState)'].result, 'missing');
  assert.match(byCheck['Env variables'].note, /SECRET_PW_PF/);
  process.env.SECRET_PW_PF = 'do-not-print-me';
  const text = formatPreflight(await preflight({ root }), root);
  delete process.env.SECRET_PW_PF;
  assert.doesNotMatch(text, /do-not-print-me/);
  assert.match(text, /Nothing was changed/);
});

test('qa report adds suite sections only when those scripts ran', async () => {
  const { buildMaintenance } = await import('../scripts/run-qa-report.mjs');
  assert.deepEqual(buildMaintenance({}), { rows: [], md: [] });
  const m = buildMaintenance(
    {
      triage: {
        report: 'results.json',
        passRate: 50,
        counts: { total: 4, passed: 2, failed: 2, flaky: 0, skipped: 0 },
        groups: [
          {
            id: 1,
            kind: 'locator / UI change',
            tests: [{}, {}],
            modules: ['orders'],
            confidence: 'High',
            priority: 'P2',
            status: 'confirmed (re-run)',
            error: 'e',
            where: 'pages/A.ts:1'
          }
        ]
      },
      rerun: {
        group: 1,
        times: 3,
        summary: { reproducible: 2, flaky: 0, notReproduced: 0, environment: 0, inconclusive: 0 },
        rows: [{ title: 't1', original: 'locator / UI change', status: 'Reproducible failure', note: 'failed 3/3' }]
      },
      impact: { rows: [{ file: 'pages/A.ts', specs: ['a.spec.ts'], modules: ['orders'], risk: 'Low', shared: false }] },
      preflight: { rows: [{ check: 'Base URL', result: 'missing' }] }
    },
    ['docs/reports/qa-fix-group-1-preview.md']
  );
  assert.equal(m.rows.length, 4);
  const md = m.md.join('\n');
  assert.match(md, /## Failure groups \(prioritised\)/);
  assert.match(md, /confirmed \(re-run\)/);
  assert.match(md, /## Verification \(before → after re-run\)/);
  assert.match(md, /## Regression impact/);
  assert.match(md, /qa-fix-group-1-preview\.md/);
});

test('triage keeps the page snapshot and screenshot paths for test-fixer', async () => {
  const { fromPlaywrightJson, triage } = await import('../scripts/run-qa-triage.mjs');
  const data = {
    suites: [
      {
        title: 'a.spec.ts',
        file: 'orders/a.spec.ts',
        specs: [
          {
            title: 'saves',
            file: 'orders/a.spec.ts',
            tests: [
              {
                status: 'unexpected',
                results: [
                  {
                    status: 'failed',
                    error: {
                      message:
                        "locator.click: Timeout 30000ms exceeded. waiting for getByRole('button', { name: 'Save' })"
                    },
                    attachments: [
                      { name: 'screenshot', path: 'test-results/a/test-failed-1.png' },
                      { name: 'error-context', path: 'test-results/a/error-context.md' },
                      { name: 'trace', path: 'test-results/a/trace.zip' }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ]
  };
  const t = triage(fromPlaywrightJson(data)).groups[0].tests[0];
  assert.equal(t.context, 'test-results/a/error-context.md');
  assert.equal(t.screenshot, 'test-results/a/test-failed-1.png');
  assert.equal(t.trace, 'test-results/a/trace.zip');
});

test('guardrails: secrets masked, production refused, scope warning, agent deny list', async () => {
  const { cleanError } = await import('../scripts/run-qa-triage.mjs');
  const masked = cleanError(
    'Error: 401 https://bob:hunter2@test.example.com/a?token=abc123 Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N password=Secret123 ghp_abcdefghijklmnop1234'
  );
  for (const secret of ['hunter2', 'abc123', 'eyJhbGci', 'Secret123', 'ghp_abcdefghijklmnop1234']) {
    assert.doesNotMatch(masked, new RegExp(secret));
  }

  const { suiteBaseUrl } = await import('../scripts/run-qa-rerun.mjs');
  const { looksLikeProd } = await import('../scripts/run-cd-tests.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prodguard-'));
  fs.writeFileSync(
    path.join(dir, 'playwright.config.ts'),
    "export default { use: { baseURL: 'https://app.example.com' } };\n"
  );
  assert.equal(suiteBaseUrl(dir), 'https://app.example.com');
  assert.equal(looksLikeProd(suiteBaseUrl(dir)), true);
  fs.writeFileSync(
    path.join(dir, 'playwright.config.ts'),
    'export default { use: { baseURL: process.env.PF_URL } };\n'
  );
  assert.equal(suiteBaseUrl(dir, { PF_URL: 'https://qa.example.com' }), 'https://qa.example.com');
  const r = runNode('run-qa-rerun.mjs', ['--test', 'x', '--dir', dir, '--apply'], dir, {
    PF_URL: 'https://shop.example.com'
  });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Refused: .*production/);

  const { preflight } = await import('../scripts/run-qa-preflight.mjs');
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tests', 'a.spec.ts'), '\n');
  const pre = await preflight({ root: dir, dir, url: 'https://shop.example.com' });
  assert.match(pre.rows.find((x) => x.check === 'Base URL').note, /looks like production — refused, not contacted/);

  const { planPaths, scopeCheck } = await import('../scripts/run-check.mjs');
  const plan = planPaths('| `src/api/save.ts` | edit |\n| `src/ui/Form.tsx:12` | edit |');
  assert.deepEqual(scopeCheck(['src/api/save.ts', 'src/util/x.ts', 'tests/a.spec.ts'], plan, false).files, [
    'src/util/x.ts'
  ]);
  assert.equal(scopeCheck(['src/api/save.ts', 'tests/a.spec.ts'], plan, false).ok, true);
  assert.equal(scopeCheck(['src/x.ts', 'tests/a.spec.ts'], null, true).why, 'test-only task changed product code');
  assert.equal(scopeCheck(['src/x.ts'], null, false), null);

  const settings = JSON.parse(
    fs.readFileSync(path.join(scriptsDir, '..', 'templates', 'claude-settings.json'), 'utf8')
  );
  for (const rule of [
    'Bash(git push:*)',
    'Bash(rm -rf:*)',
    'Bash(npm install:*)',
    'Bash(curl:*)',
    'Read(./.env)',
    'Read(~/.ai-kit/**)'
  ]) {
    assert.ok(settings.permissions.deny.includes(rule), rule);
  }
  assert.ok(settings.hooks.UserPromptSubmit, 'hooks kept');
});

test('qa history: one line per report, flaky candidates, always failing, recurring groups', async () => {
  const { appendHistory } = await import('../scripts/run-qa-triage.mjs');
  const { readHistory, analyse, formatHistory } = await import('../scripts/run-qa-history.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-history-'));
  const all = ['a::A', 'b::B', 'c::C'];
  const run = (failed, flaky, id) => ({
    at: '2026-11-0' + id,
    report: 'r.json',
    reportId: String(id),
    counts: { total: 10, failed: failed.length, flaky: flaky.length },
    passRate: 100 - failed.length * 10,
    failed,
    flaky,
    passed: all.filter((k) => !failed.includes(k) && !flaky.includes(k)),
    groups: [{ key: 'locator | x | p.ts:1', kind: 'locator / UI change', tests: failed.length, error: 'e' }]
  });
  assert.equal(appendHistory(run(['a::A', 'b::B'], [], 1), root), true);
  assert.equal(appendHistory(run(['a::A', 'b::B'], [], 1), root), false, 'same report recorded once');
  appendHistory(run(['a::A'], ['c::C'], 2), root);
  appendHistory(run(['a::A', 'b::B'], ['c::C'], 3), root);
  appendHistory(run(['a::A'], [], 4), root);
  const runs = readHistory(root);
  assert.equal(runs.length, 4);
  const a = analyse(runs);
  assert.deepEqual(
    a.alwaysFailing.map((t) => t.key),
    ['a::A']
  );
  assert.ok(
    a.flakyCandidates.some((t) => t.key === 'b::B'),
    'B flips F P F P'
  );
  assert.ok(
    a.flakyCandidates.some((t) => t.key === 'c::C'),
    'C flaky twice'
  );
  assert.equal(a.recurring.length, 1);
  assert.deepEqual(a.flakyCandidates.find((t) => t.key === 'b::B').runsSeen, ['F', 'P', 'F', 'P']);
  // A test missing from a run is absent, not an assumed pass.
  const gaps = analyse([{ failed: ['d::D'] }, { failed: [] }, { failed: ['d::D'] }]);
  assert.deepEqual(
    gaps.alwaysFailing.map((t) => [t.key, t.runsSeen.join('')]),
    [['d::D', 'F-F']]
  );
  assert.equal(gaps.flakyCandidates.length, 0);
  assert.match(formatHistory(runs), /Pass rate 80% → 90%/);
  assert.match(formatHistory([]), /No history yet/);
});

test('qa locators ranks fragile locators by how many specs they can break', async () => {
  const { scanText, locatorHealth } = await import('../scripts/run-qa-locators.mjs');
  const { buildReverseGraph } = await import('../scripts/run-qa-impact.mjs');
  assert.deepEqual(
    scanText(
      "import { Page } from '@playwright/test';\nconst a = page.locator('tr:nth-child(2)');\n// page.locator('//old')\nconst b = page.getByRole('button');"
    ).map((h) => [h.line, h.reason]),
    [[2, 'index / nth']]
  );
  const src = {
    'pages/A.ts': "import { Page } from '@playwright/test';\nexport const x = (page) => page.locator('//div[2]/a');",
    'pages/B.ts':
      "import { Page } from '@playwright/test';\nexport const y = (page) => page.locator('#id-123456');\nexport const z = (page) => page.locator('.css-1x2ab3c');",
    'tests/a.spec.ts': "import { x } from '../pages/A';\nimport { y } from '../pages/B';",
    'tests/b.spec.ts': "import { x } from '../pages/A';"
  };
  const files = Object.keys(src);
  const rows = locatorHealth(
    files,
    (f) => src[f],
    buildReverseGraph(files, (f) => src[f])
  );
  assert.deepEqual(
    rows.map((r) => [r.file, r.hits.length, r.specs]),
    [
      ['pages/A.ts', 1, 2],
      ['pages/B.ts', 2, 1]
    ]
  );
  assert.deepEqual(
    rows[1].hits.map((h) => h.reason),
    ['generated ID', 'generated class']
  );
});

test('qa coverage reads IDs from titles and annotations and matches cases by ID or name', async () => {
  const { testsIn, readCases, compare } = await import('../scripts/run-qa-coverage.mjs');
  const tests = testsIn(
    [
      "test('SHOP-101 saves an order @smoke', async () => {});",
      "test('shows an error for an empty cart', async () => {",
      "  test.info().annotations.push({ type: 'issue', description: 'SHOP-T7' });",
      '});',
      "test('no id here', async () => {});"
    ].join('\n'),
    'tests/orders.spec.ts'
  );
  assert.deepEqual(
    tests.map((t) => t.ids),
    [['SHOP-101'], ['SHOP-T7'], []]
  );
  const cases = readCases(
    'Test case id,Summary,Step,Type\nSHOP-101,Saves an order,1,Automated\nSHOP-101,Saves an order,2,Automated\nSHOP-102,Refund an order,1,Automated\nSHOP-103,Visual check,1,Manual\n'
  );
  assert.equal(cases.length, 3, 'one row per case, not per step');
  assert.equal(cases[0].name, 'Saves an order', 'the ID column is not reused as the name');
  const byName = readCases('Test case,Step,Action\nShows an error for an empty cart,1,open cart\n');
  const r = compare([...cases, ...byName], tests);
  assert.deepEqual(
    r.rows.map((x) => x.status),
    ['automated', 'not automated', 'manual (by design)', 'automated']
  );
  assert.deepEqual(
    r.extra.map((t) => t.title),
    ['no id here']
  );
});

test('PR description: plan steps, files, and last check results — "not run" when missing', async () => {
  const { planSummary, buildPrBody } = await import('../scripts/pr-body.mjs');
  const p = planSummary('# Plan\n| Scope | IN |\n| Export button | OUT |\n1. Add the save call\n2. Show the toast\n');
  assert.deepEqual(p.steps, ['1. Add the save call', '2. Show the toast']);
  assert.deepEqual(p.out, ['Export button']);
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'prbody-'));
  initRepo(cwd, 'feature/ATS-40-save');
  fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
  fs.mkdirSync(path.join(cwd, 'docs', 'reports'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'src', 'save.ts'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(cwd, 'src', 'save.test.ts'), 'test("x", () => {});\n');
  fs.writeFileSync(path.join(cwd, 'docs', 'reports', 'ATS-40-plan.md'), '1. Add the save call\n');
  git(cwd, ['add', 'src']);
  git(cwd, ['commit', '-qm', 'feat: save']);
  fs.mkdirSync(path.join(cwd, '.cursor', 'last-run'), { recursive: true });
  fs.writeFileSync(
    path.join(cwd, '.cursor', 'last-run', 'code-review-scan.json'),
    JSON.stringify({
      branch: 'feature/ATS-40-save',
      meta: { score: { total: 92, target: 85 }, mergeHint: { mergeRecommendation: 'OK TO MERGE' } }
    })
  );
  const prev = process.cwd();
  process.chdir(cwd);
  let body;
  try {
    const base = spawnSync('git', ['rev-list', '--max-parents=0', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
    body = buildPrBody({ root: cwd, base, branch: 'feature/ATS-40-save', jiraHost: 'https://jira.example.com' });
  } finally {
    process.chdir(prev);
  }
  assert.match(body, /\[ATS-40\]\(https:\/\/jira\.example\.com\/browse\/ATS-40\)/);
  assert.match(body, /1\. Add the save call/);
  assert.match(body, /Code: `src\/save\.ts`/);
  assert.match(body, /Tests: `src\/save\.test\.ts`/);
  assert.ok(body.includes('| Code review scan | 92 / 100 (target 85, unconfirmed hits) · OK TO MERGE |'));
  assert.match(body, /\| Quality gate \| not run \|/);
  assert.match(body, /A person reviews and merges/);
});

test('PR review comments: open ones listed, resolved / outdated counted, secrets masked', async () => {
  const { fromGitHub, formatComments } = await import('../scripts/run-pr-comments.mjs');
  const gh = fromGitHub({
    inline: [
      {
        id: 1,
        user: { login: 'copilot' },
        path: 'src/save.ts',
        line: 12,
        position: 3,
        body: 'Handle the error case. token=abc12345'
      },
      { id: 2, user: { login: 'dev' }, path: 'src/save.ts', line: 12, position: 3, body: 'Will do', in_reply_to_id: 1 },
      { id: 3, user: { login: 'rev' }, path: 'src/old.ts', line: null, position: null, body: 'old comment' }
    ],
    reviews: [
      { id: 9, user: { login: 'rev' }, state: 'CHANGES_REQUESTED', body: 'Please add a test.' },
      { id: 10, user: { login: 'x' }, state: 'APPROVED', body: '' }
    ],
    conversation: []
  });
  assert.equal(gh.length, 3);
  assert.equal(gh[0].replies.length, 1);
  assert.equal(gh[1].state, 'outdated');
  const text = formatComments({ id: 7, title: 'Save order', url: 'https://example/pr/7' }, gh);
  assert.match(text, /open 2 · resolved 0 · outdated 1/);
  assert.match(text, /`src\/save\.ts:12` — copilot/);
  assert.doesNotMatch(text, /abc12345/);
  assert.doesNotMatch(text, /old comment/);
});

test('review fixes: rerun guard, exact test match, Playwright helpers, report status', async () => {
  const { suiteTargets, prodCheck, sameTest } = await import('../scripts/run-qa-rerun.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'targets-'));
  const cfg = (body) => fs.writeFileSync(path.join(dir, 'playwright.config.ts'), body);
  cfg(
    "export default { use: { baseURL: process.env.QA_URL || 'https://qa.example.com' }, projects: [{ use: { baseURL: 'https://app.example.com' } }] };\n"
  );
  const t = suiteTargets(dir, {});
  assert.deepEqual(
    t.urls,
    ['https://qa.example.com', 'https://app.example.com'],
    'every baseURL, fallback used when unset'
  );
  assert.equal(prodCheck(t).ok, false, 'one production URL refuses the run');
  cfg('export default { use: { baseURL: process.env.QA_URL } };\n');
  assert.match(prodCheck(suiteTargets(dir, {})).why, /cannot be verified/);
  assert.equal(prodCheck(suiteTargets(dir, {}), 'https://qa.example.com').ok, true, 'a stated test URL is accepted');
  assert.equal(prodCheck(suiteTargets(dir, {}), 'https://shop.example.com').ok, false);
  assert.equal(prodCheck(suiteTargets(dir, { QA_URL: 'https://qa.example.com' })).ok, true);
  cfg('export default { use: { baseURL: getUrl() } };\n');
  assert.equal(prodCheck(suiteTargets(dir, {})).ok, false, 'unknown expressions fail closed');

  const target = { title: 'Orders › saves', file: 'tests/orders.spec.ts', project: 'chromium', exact: true };
  assert.equal(sameTest({ title: 'Orders › saves', file: 'tests/orders.spec.ts', project: 'chromium' }, target), true);
  assert.equal(
    sameTest({ title: 'Refunds › saves', file: 'tests/refunds.spec.ts', project: 'chromium' }, target),
    false
  );
  assert.equal(sameTest({ title: 'Orders › saves', file: 'tests/orders.spec.ts', project: 'firefox' }, target), false);

  const { usesPlaywright, resolveImport } = await import('../scripts/playwright-heuristics.mjs');
  const src = {
    'fixtures/base.ts': "import { test as base } from '@playwright/test';\nexport const test = base.extend({});",
    'tests/a.spec.ts': "import { test } from '../fixtures/base';\ntest('x', async () => {});",
    'src/util.ts': 'export const a = 1;'
  };
  const read = (f) => src[f.replace(/\\/g, '/')] ?? '';
  assert.equal(
    resolveImport('tests/a.spec.ts', '../fixtures/base', (f) => f in src),
    'fixtures/base.ts'
  );
  assert.equal(usesPlaywright('tests/a.spec.ts', read), true, 'found through a fixture import');
  assert.equal(usesPlaywright('src/util.ts', read), false);

  const { buildMaintenance } = await import('../scripts/run-qa-report.mjs');
  const m = buildMaintenance(
    { triage: { report: 'r.json', counts: { total: 3, passed: 1, failed: 2, flaky: 0 }, groups: [] } },
    []
  );
  assert.equal(m.rows.find((r) => r[0] === 'Run report (triage)')[1], 'fail');
});

test('review fixes: PR body freshness, PR reuse, comment paging and threads, GitHub API base', async () => {
  const { provenance } = await import('../scripts/pr-body.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prov-'));
  fs.mkdirSync(path.join(root, '.cursor', 'last-run'), { recursive: true });
  const rel = '.cursor/last-run/code-review-scan.json';
  assert.equal(provenance(root, rel, 'b', []).state, 'not run');
  fs.writeFileSync(path.join(root, rel), '{}');
  assert.match(provenance(root, rel, 'b', []).state, /not verified/);
  fs.writeFileSync(path.join(root, rel), JSON.stringify({ branch: 'other' }));
  assert.match(provenance(root, rel, 'b', []).state, /stale — ran on other/);
  fs.writeFileSync(path.join(root, rel), JSON.stringify({ branch: 'b' }));
  fs.writeFileSync(path.join(root, 'a.ts'), '1');
  assert.equal(provenance(root, rel, 'b', ['a.ts']).state, 'current');
  const later = new Date(Date.now() + 60_000);
  fs.utimesSync(path.join(root, 'a.ts'), later, later);
  assert.match(provenance(root, rel, 'b', ['a.ts']).state, /stale — a\.ts changed/);

  const { findOpenGitHubPr } = await import('../scripts/run-create-pr.mjs');
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(url);
    return {
      ok: true,
      json: async () => (url.includes('pulls') ? [{ number: 7, html_url: 'https://gh/pr/7' }] : { values: [] })
    };
  };
  try {
    assert.equal(
      await findOpenGitHubPr({ api: 'https://api/repos/o/r', owner: 'o', branch: 'feature/x', headers: {} }),
      'https://gh/pr/7'
    );
    assert.match(seen[0], /head=o%3Afeature%2Fx&state=open/);
  } finally {
    globalThis.fetch = realFetch;
  }

  const { nextLink, fromGitHub } = await import('../scripts/run-pr-comments.mjs');
  assert.equal(
    nextLink('<https://api/x?page=2>; rel="next", <https://api/x?page=5>; rel="last"'),
    'https://api/x?page=2'
  );
  assert.equal(nextLink('<https://api/x?page=1>; rel="prev"'), null);
  const threads = new Map([
    [1, { resolved: true, outdated: false }],
    [2, { resolved: false, outdated: true }]
  ]);
  const c = fromGitHub({
    inline: [
      { id: 1, user: { login: 'a' }, path: 'f', line: 1, position: 1, body: 'x' },
      { id: 2, user: { login: 'b' }, path: 'f', line: 2, position: 2, body: 'y' },
      { id: 3, user: { login: 'c' }, path: 'f', line: 3, position: 3, body: 'z' }
    ],
    threads
  });
  assert.deepEqual(
    c.map((x) => x.state),
    ['resolved', 'outdated', 'open']
  );

  const { githubApiBase } = await import('../scripts/git-host.mjs');
  const prev = process.env.GITHUB_API_URL;
  try {
    process.env.GITHUB_API_URL = 'https://github.example.com';
    assert.equal(githubApiBase('github.com'), 'https://github.example.com/api/v3', 'env value is normalised too');
    delete process.env.GITHUB_API_URL;
    assert.equal(githubApiBase('github.com'), 'https://api.github.com');
  } finally {
    if (prev === undefined) delete process.env.GITHUB_API_URL;
    else process.env.GITHUB_API_URL = prev;
  }
});

test('review fixes: coverage tags and ID-only match, impact of config and branch, newest report, CSV delimiter', async () => {
  const { testsIn, compare } = await import('../scripts/run-qa-coverage.mjs');
  const tests = testsIn(
    "test('saves', { tag: ['@smoke', '@SHOP-201'] }, async () => {});\ntest('SHOP-202 refunds', async () => {});",
    'tests/a.spec.ts'
  );
  assert.deepEqual(
    tests.map((x) => x.ids),
    [['SHOP-201'], ['SHOP-202']]
  );
  const r = compare([{ id: 'SHOP-203', name: 'refunds', type: 'Automated' }], tests);
  assert.equal(r.rows[0].status, 'not automated', 'a case with an ID is not matched by name');

  const { impactOf, suiteSpecs, baseBranch } = await import('../scripts/run-qa-impact.mjs');
  const files = ['ui/playwright.config.ts', 'ui/tests/a.spec.ts', 'ui/tests/b.spec.ts', 'api/tests/c.spec.ts'];
  assert.deepEqual(suiteSpecs('ui/playwright.config.ts', files), ['ui/tests/a.spec.ts', 'ui/tests/b.spec.ts']);
  const row = impactOf(['ui/playwright.config.ts'], files, new Map())[0];
  assert.deepEqual([row.specs.length, row.risk], [2, 'High']);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'impact-base-'));
  assert.equal(baseBranch(['node', 'x'], root), 'master');
  fs.writeFileSync(path.join(root, '.ai-kit.json'), JSON.stringify({ prBase: 'develop' }));
  assert.equal(baseBranch(['node', 'x'], root), 'develop');
  assert.equal(baseBranch(['node', 'x', '--base', 'release'], root), 'release');

  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'impact-branch-'));
  initRepo(cwd, 'feature/ATS-50-impact');
  fs.mkdirSync(path.join(cwd, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(cwd, 'tests', 'a.spec.ts'), "test('a', () => {});\n");
  git(cwd, ['add', '.']);
  git(cwd, ['commit', '-qm', 'spec']);
  const run = runNode('run-qa-impact.mjs', [], cwd);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /tests\/a\.spec\.ts/, 'committed branch changes are included');

  const { findReport, parseCsv, csvDelimiter } = await import('../scripts/run-qa-triage.mjs');
  const rep = fs.mkdtempSync(path.join(os.tmpdir(), 'newest-'));
  fs.writeFileSync(path.join(rep, 'results.json'), '{}');
  const old = new Date(Date.now() - 3_600_000);
  fs.utimesSync(path.join(rep, 'results.json'), old, old);
  fs.mkdirSync(path.join(rep, 'test-results'));
  fs.writeFileSync(path.join(rep, 'test-results', 'run-2.xml'), '<testsuites/>');
  assert.equal(findReport(rep).replace(/\\/g, '/'), 'test-results/run-2.xml');
  assert.equal(csvDelimiter('Name;Status\nSaves, then shows a toast;passed\n'), ';');
  assert.deepEqual(parseCsv('Name;Status\nSaves, then shows a toast;passed\n'), [
    ['Name', 'Status'],
    ['Saves, then shows a toast', 'passed']
  ]);
  assert.deepEqual(parseCsv('"a;b",c\n1,2\n')[0], ['a;b', 'c']);
});

test('test repos that pick the site by environment name: rerun, preflight, nested reports', async () => {
  const { suiteTargets, scriptEnv, envSelection, prodCheck } = await import('../scripts/run-qa-rerun.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'envsel-'));
  fs.writeFileSync(
    path.join(dir, 'playwright.config.ts'),
    "export default {\n  globalSetup: require.resolve('./global-setup'),\n  use: {\n    // baseURL: config.appBaseUrl,\n  },\n};\n"
  );
  fs.writeFileSync(path.join(dir, 'global-setup.ts'), 'export default async () => {};\n');
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      scripts: {
        'test:staging': 'cross-env ENVIRONMENT=stage playwright test',
        'test:prod': 'cross-env ENVIRONMENT=prod playwright test'
      }
    })
  );
  const t = suiteTargets(dir, {});
  assert.deepEqual([t.found, t.unresolved.length], [false, 0], 'a commented-out baseURL is ignored');
  assert.deepEqual(
    scriptEnv(dir),
    { name: 'ENVIRONMENT', value: 'stage', script: 'test:staging' },
    'production scripts never count'
  );
  assert.equal(prodCheck(t, null, envSelection(dir, null, {}), {}).ok, true);
  assert.deepEqual(prodCheck(t, null, envSelection(dir, null, {}), {}).env, { ENVIRONMENT: 'stage' });
  assert.equal(prodCheck(t, null, envSelection(dir, 'sandbox', {}), {}).env.ENVIRONMENT, 'sandbox');
  assert.equal(prodCheck(t, null, envSelection(dir, 'prod', {}), {}).ok, false);
  assert.equal(
    prodCheck(t, null, envSelection(dir, null, { ENVIRONMENT: 'production' }), { ENVIRONMENT: 'production' }).ok,
    false,
    'a production value in the shell refuses'
  );
  assert.equal(prodCheck({ urls: [], unresolved: [], found: false }, null, null, { TEST_ENV: 'prod' }).ok, false);

  const { preflight } = await import('../scripts/run-qa-preflight.mjs');
  fs.mkdirSync(path.join(dir, 'tests'));
  fs.writeFileSync(path.join(dir, 'tests', 'a.spec.ts'), '\n');
  const pre = await preflight({ root: dir, dir });
  const by = Object.fromEntries(pre.rows.map((x) => [x.check, x]));
  assert.equal(by.globalSetup.result, 'ok', 'require.resolve path without extension');
  assert.match(by['Test environment'].note, /ENVIRONMENT=stage/);

  const { findReport } = await import('../scripts/run-qa-triage.mjs');
  const rep = fs.mkdtempSync(path.join(os.tmpdir(), 'nested-'));
  fs.mkdirSync(path.join(rep, 'test-results', 'results'), { recursive: true });
  fs.writeFileSync(
    path.join(rep, 'test-results', 'results', 'results.xml'),
    '<testsuites><testsuite name="a"/></testsuites>'
  );
  const old = new Date(Date.now() - 60_000);
  fs.utimesSync(path.join(rep, 'test-results', 'results', 'results.xml'), old, old);
  fs.writeFileSync(path.join(rep, 'test-results', 'test-history.json'), '{"suites": []}');
  fs.writeFileSync(path.join(rep, 'test-results', 'other.json'), '{"runs": []}');
  assert.equal(
    findReport(rep).replace(/\\/g, '/'),
    'test-results/results/results.xml',
    'history and non-report JSON are skipped'
  );
});

test('test-repo conventions: test-case keys, PR template, base branch, gate steps, aliases, affected, suite script', async () => {
  const { ticketKey, isTestCaseKey, defaultBase } = await import('../scripts/run-meta.mjs');
  assert.equal(ticketKey('feature/ats-t123-requisition-approval'), 'ATS-T123');
  assert.equal(ticketKey('fix/TXTE-T45-login'), 'TXTE-T45');
  assert.equal(ticketKey('feature/ATS-40-save'), 'ATS-40');
  assert.equal(ticketKey('release/v1-2'), null, 'a version is not a key');
  assert.deepEqual([isTestCaseKey('ATS-T123'), isTestCaseKey('ATS-40')], [true, false]);

  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'base-'));
  initRepo(repo, 'feature/x');
  git(repo, ['branch', 'develop']);
  git(repo, ['update-ref', 'refs/remotes/origin/develop', 'develop']);
  git(repo, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/develop']);
  assert.equal(defaultBase(repo), 'develop', 'origin/HEAD, not a hard-coded master');
  fs.writeFileSync(path.join(repo, '.ai-kit.json'), JSON.stringify({ prBase: 'main' }));
  assert.equal(defaultBase(repo), 'main', 'prBase wins');

  const { withTemplate } = await import('../scripts/pr-body.mjs');
  fs.mkdirSync(path.join(repo, '.github'), { recursive: true });
  fs.writeFileSync(
    path.join(repo, '.github', 'pull_request_template.md'),
    '## Summary\n\n<!-- what and why -->\n\n## Jira\n\nJira ID:\n\n## Test evidence\n\n<!-- runs -->\n'
  );
  const filled = withTemplate(repo, 'KIT BODY', 'ATS-T123');
  assert.match(filled, /## Summary\n\n<!-- what and why -->\n\nKIT BODY\n/);
  assert.match(filled, /Jira ID: ATS-T123/);
  assert.match(filled, /## Test evidence/, 'other sections stay for the author');
  assert.equal(withTemplate(fs.mkdtempSync(path.join(os.tmpdir(), 'notpl-')), 'KIT BODY', null), 'KIT BODY');

  const { lintName, testRunsUiSuite, repoCheckScripts } = await import('../scripts/run-quality-gate.mjs');
  assert.equal(lintName({ lint: 'eslint .', 'lint:ci': 'node scripts/lint-ci.mjs' }), 'lint:ci');
  assert.equal(lintName({ lint: 'eslint .' }), 'lint');
  assert.equal(testRunsUiSuite({ test: 'playwright test' }), true);
  assert.equal(testRunsUiSuite({ test: 'vitest run' }), false);
  assert.deepEqual(
    repoCheckScripts(
      {
        'kb:check': 'node a --check',
        'registry:check': 'node b --check',
        'format:check': 'prettier --check .',
        'x:check': 'tool --fix'
      },
      ['format:check']
    ),
    ['kb:check', 'registry:check']
  );

  const { parseJsonc } = await import('../scripts/run-qa-impact.mjs');
  assert.deepEqual(
    parseJsonc('{ // c\n "paths": { "@src/*": ["./src/*"], }, /* b */ "include": ["tests/**/*.ts",] }').paths,
    { '@src/*': ['./src/*'] }
  );

  const { addImportedBy } = await import('../scripts/select-affected-tests.mjs');
  const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'affected-alias-'));
  fs.writeFileSync(path.join(proj, 'tsconfig.json'), '{ "compilerOptions": { "paths": { "@src/*": ["./src/*"] } } }');
  fs.mkdirSync(path.join(proj, 'src', 'components'), { recursive: true });
  fs.mkdirSync(path.join(proj, 'tests', 'specs', 'Orders'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'src', 'components', 'button.component.ts'), 'export class Button {}');
  fs.writeFileSync(
    path.join(proj, 'src', 'pages', 'x.ts').replace('pages', 'components'),
    "import { Button } from './button.component';"
  );
  fs.writeFileSync(path.join(proj, 'tests', 'specs', 'Orders', 'a.spec.ts'), "import { x } from '@src/components/x';");
  const picked = new Map();
  const left = await addImportedBy(
    picked,
    ['src/components/button.component.ts'],
    ['src/components/button.component.ts'],
    proj
  );
  assert.deepEqual([...picked.keys()], ['tests/specs/Orders/a.spec.ts'], 'found through an alias and a page object');
  assert.deepEqual(left, []);
  const { moduleOf } = await import('../scripts/run-qa-impact.mjs');
  assert.equal(moduleOf('tests/specs/Orders/a.spec.ts'), 'Orders');

  const { suiteScript, uiSuiteRefusal } = await import('../scripts/run-tests.mjs');
  assert.equal(
    suiteScript({
      'rerun:failed': 'playwright test --last-failed',
      'test:staging': 'cross-env ENVIRONMENT=stage playwright test'
    }),
    'test:staging'
  );
  assert.equal(await uiSuiteRefusal(proj, 'vitest run'), null);
  assert.match(await uiSuiteRefusal(proj, 'cross-env ENVIRONMENT=prod playwright test'), /production/);

  const { findCiFiles } = await import('../scripts/run-cd-tests.mjs');
  fs.mkdirSync(path.join(proj, '.jenkins', 'workflows'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.jenkins', 'workflows', 'Jenkinsfile.nightly'), '');
  assert.ok(findCiFiles(proj).includes('.jenkins/workflows/Jenkinsfile.nightly'));
});

test('a long affected list runs folders so the command fits every shell', async () => {
  const { shortList } = await import('../scripts/select-affected-tests.mjs');
  const many = Array.from({ length: 300 }, (_, i) => `tests/specs/area${i % 3}/sub${i % 7}/spec-number-${i}.spec.ts`);
  const short = shortList(many);
  assert.ok(short.join(' ').length <= 6000);
  assert.ok(
    many.every((t) => short.some((d) => t === d || t.startsWith(`${d}/`))),
    'every selected spec is still covered'
  );
  assert.deepEqual(shortList(['a/b.spec.ts']), ['a/b.spec.ts'], 'short lists stay as files');
});

test('review round 2: production guard, comments in strings, locator aliases, remote-only base, runner batching', async () => {
  const { prodCheck, stripComments } = await import('../scripts/run-qa-rerun.mjs');
  const none = { urls: [], unresolved: [], found: false };
  const sandbox = { name: 'ENVIRONMENT', value: 'sandbox', script: '--env' };
  // 1. every production variable counts, not only the first
  assert.equal(prodCheck(none, null, sandbox, { ENVIRONMENT: 'prod', TEST_ENV: 'prod' }).ok, false);
  assert.equal(prodCheck(none, null, sandbox, { ENVIRONMENT: 'prod' }).ok, true, 'the overridden one alone is fine');
  // 2. a stated test URL keeps the chosen environment for the run
  assert.deepEqual(prodCheck(none, 'https://qa.example.com', sandbox, { ENVIRONMENT: 'prod' }).env, {
    ENVIRONMENT: 'sandbox'
  });
  // 3. an environment name never approves a baseURL that cannot be read
  assert.equal(
    prodCheck({ urls: [], unresolved: ['baseURL: getAdminUrl()'], found: true }, null, sandbox, {}).ok,
    false
  );
  assert.equal(prodCheck(none, null, sandbox, {}).ok, true, 'no baseURL at all: the environment name decides');
  // 9. comment stripping keeps quoted globs and URLs
  const cfg = stripComments(
    "export default { testMatch: '**/*.spec.ts', use: { baseURL: 'https://qa.example.com' }, testIgnore: '**/generated/**' }; // done\n/* a\nb */ x"
  );
  assert.match(cfg, /baseURL: 'https:\/\/qa\.example\.com'/);
  assert.doesNotMatch(cfg, /done/);
  assert.equal(cfg.split('\n').length, 3, 'line breaks kept');

  // 4 + 5. run-tests: Cypress needs a stated URL; the approved environment is returned for the run
  const { uiSuiteGuard } = await import('../scripts/run-tests.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard2-'));
  assert.equal((await uiSuiteGuard(dir, 'cypress run', null, {})).ok, false);
  assert.equal((await uiSuiteGuard(dir, 'cypress run', 'https://qa.example.com', {})).ok, true);
  assert.equal((await uiSuiteGuard(dir, 'cypress run', 'https://qa.example.com', { TEST_ENV: 'prod' })).ok, false);
  fs.writeFileSync(path.join(dir, 'playwright.config.ts'), 'export default { use: {} };\n');
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({
      scripts: { test: 'playwright test', 'test:stage': 'cross-env ENVIRONMENT=stage playwright test' }
    })
  );
  assert.deepEqual(
    (await uiSuiteGuard(dir, 'playwright test', null, {})).env,
    { ENVIRONMENT: 'stage' },
    'borrowed value is passed to the run'
  );
  assert.deepEqual(
    (await uiSuiteGuard(dir, 'cross-env ENVIRONMENT=sandbox playwright test', null, {})).env,
    { ENVIRONMENT: 'sandbox' },
    "the script's own value wins"
  );

  // 7. /qa locators sees files reached only through an alias
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'loc-alias-'));
  fs.writeFileSync(
    path.join(repo, 'tsconfig.json'),
    '{ "compilerOptions": { "paths": { "@fx/*": ["./fixtures/*"] } } }'
  );
  fs.mkdirSync(path.join(repo, 'fixtures'));
  fs.mkdirSync(path.join(repo, 'pages'));
  fs.writeFileSync(
    path.join(repo, 'fixtures', 'base.ts'),
    "import { test } from '@playwright/test';\nexport { test };"
  );
  fs.writeFileSync(
    path.join(repo, 'pages', 'A.ts'),
    "import { test } from '@fx/base';\nexport const a = (p) => p.locator('//div[2]/a');"
  );
  const loc = runNode('run-qa-locators.mjs', [], repo);
  assert.equal(loc.status, 0, loc.stderr);
  assert.match(loc.stdout, /pages\/A\.ts/);

  // 8. only origin/<base> exists: comparisons use it
  const { gitRef } = await import('../scripts/run-meta.mjs');
  const g = fs.mkdtempSync(path.join(os.tmpdir(), 'gitref-'));
  initRepo(g, 'feature/x');
  git(g, ['update-ref', 'refs/remotes/origin/develop', 'HEAD']);
  assert.equal(gitRef('develop', g), 'origin/develop');
  assert.equal(gitRef('master', g), 'master');

  // 10. folders only for runners that take paths
  const { commandFor, shortList } = await import('../scripts/select-affected-tests.mjs');
  const many = Array.from(
    { length: 300 },
    (_, i) => `src/test/java/com/acme/area${i % 3}/SomeLongServiceNameTest${i}.java`
  );
  assert.ok(commandFor('maven', many, false)[1].includes('SomeLongServiceNameTest0'), 'Maven keeps class names');
  assert.notDeepEqual(shortList(many), many, 'shortList itself compacts');
});
