import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  checkParams,
  createServer,
  describeClaudeEvent,
  getRun,
  listRepos,
  listReviews,
  resolveSettings
} from '../dashboard/server.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-dash-'));
const REPORTS = path.join(tmp, 'review-reports');
const ROOT = path.join(tmp, 'repos');
const HOME = path.join(tmp, 'home');
const ENV = { ...process.env, AI_KIT_HOME: HOME, AI_KIT_PROJECT_CONFIG: path.join(tmp, 'none.json') };

function write(rel, data) {
  const f = path.join(REPORTS, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, typeof data === 'string' ? data : JSON.stringify(data));
}
const finding = (severity, title) => ({
  severity,
  title,
  rule: 'xpath-locator',
  location: 'pages/a.ts:10',
  fixGate: 'mandatory',
  problem: 'p'
});

write('kc-app-testing/pr-7/latest.txt', 'run-2');
write('kc-app-testing/pr-7/run-1/pr-7-run-1-scan.json', {});
write('kc-app-testing/pr-7/run-1/pr-7-run-1-findings.json', {
  title: 'PR #7 code review',
  prUrl: 'https://github.com/example-org-in/kc-app-testing/pull/7',
  mergeRecommendation: 'DO NOT MERGE',
  score: { total: 40, target: 85 },
  findings: [finding('Critical', 'a'), finding('High', 'b')]
});
write('kc-app-testing/pr-7/run-2/pr-7-run-2-rereview-findings.json', {
  title: 'PR #7 re-review',
  mergeRecommendation: 'OK TO MERGE',
  score: { total: 92 },
  findings: [finding('Low', 'c')]
});
write('kc-app-testing/pr-7/run-2/pr-7-run-2-rereview-pr-summary.md', '## Code review\n');
write('kc-app-testing/pr-7/run-2/pr-7-run-2-rereview.pdf', '%PDF-1.4');
write('kc-app-testing/pr-8/latest.txt', 'run-1');
write('kc-app-testing/pr-8/run-1/pr-8-run-1-scan.json', {});
write(
  'review-history.jsonl',
  `${JSON.stringify({ at: '2026-12-01T00:00:00Z', repo: 'kc-app-testing', score: 40 })}\nnot json\n`
);
for (const r of ['kc-app-testing', 'kc-api-testing']) fs.mkdirSync(path.join(ROOT, r, '.git'), { recursive: true });
fs.mkdirSync(path.join(ROOT, 'not-a-repo'), { recursive: true });

test('reviews: one entry per PR, latest reviewed run wins, scan-only runs kept', () => {
  const list = listReviews(REPORTS);
  const pr7 = list.find((r) => r.tag === 'pr-7');
  assert.equal(pr7.pr, 7);
  assert.equal(pr7.runs.length, 2);
  assert.equal(pr7.latest.run, 'run-2');
  assert.equal(pr7.latest.score, 92);
  assert.equal(pr7.latest.merge, 'OK TO MERGE');
  assert.equal(pr7.latest.rereview, true);
  assert.deepEqual(pr7.latest.counts, { Critical: 0, High: 0, Medium: 0, Low: 1 });
  assert.equal(pr7.prUrl, 'https://github.com/example-org-in/kc-app-testing/pull/7', 'link taken from an earlier run');
  const pr8 = list.find((r) => r.tag === 'pr-8');
  assert.equal(pr8.latest.hasFindings, false);
  assert.deepEqual(listReviews(path.join(tmp, 'missing')), []);
});

test('run: findings, summary and files; nothing outside the reports folder', () => {
  const r = getRun(REPORTS, 'kc-app-testing', 'pr-7', 'run-2');
  assert.equal(r.main, 'pr-7-run-2-rereview-findings.json');
  assert.match(r.summaryMd, /Code review/);
  assert.ok(r.files.some((f) => f.kind === 'pdf'));
  assert.equal(getRun(REPORTS, '..', 'pr-7', 'run-2'), null);
  assert.equal(getRun(REPORTS, 'kc-app-testing', '../..', 'run-2'), null);
  assert.equal(getRun(REPORTS, 'kc-app-testing', 'pr-7', 'run-9'), null);
});

test('repos: only git folders', () => {
  assert.deepEqual(
    listRepos(ROOT).map((r) => r.name),
    ['kc-api-testing', 'kc-app-testing']
  );
});

test('settings: flags win, then the saved file', () => {
  const s = resolveSettings({ root: ROOT, reports: REPORTS }, ENV);
  assert.equal(s.root, path.resolve(ROOT));
  assert.equal(s.reportsDir, path.resolve(REPORTS));
  assert.match(s.allowedTools, /Bash\(node:\*\)/);
  assert.doesNotMatch(s.allowedTools, /\b(Edit|Write)\b/, 'AI tasks cannot edit files by default');
});

test('action inputs are checked', () => {
  const ctx = { repos: listRepos(ROOT) };
  assert.match(checkParams('rm -rf', {}, ctx).error, /unknown/);
  assert.match(checkParams('doctor', { repo: 'other' }, ctx).error, /listed repos/);
  assert.equal(checkParams('doctor', { repo: 'kc-app-testing' }, ctx).params.repo.name, 'kc-app-testing');
  for (const bad of [
    'https://evil.com/x/y/pull/1',
    'https://github.com/a/b/pull/1; rm -rf /',
    'https://github.com/a/b/pull/1 --dangerously-skip-permissions',
    '/pr-code-review x'
  ]) {
    assert.ok(checkParams('ai-review', { repo: 'kc-app-testing', prUrl: bad }, ctx).error, bad);
  }
  assert.equal(
    checkParams(
      'ai-review',
      { repo: 'kc-app-testing', prUrl: 'https://github.com/example-org-in/kc-app-testing/pull/22/' },
      ctx
    ).params.prUrl,
    'https://github.com/example-org-in/kc-app-testing/pull/22'
  );
  const base = {
    repo: 'kc-app-testing',
    rule: 'xpath-locator',
    file: 'pages/a.ts:10',
    reason: 'stable test id in this page'
  };
  const ok = checkParams('dismiss', base, ctx).params;
  assert.equal(ok.file, 'pages/a.ts', 'line number dropped');
  assert.equal(ok.days, 180);
  assert.ok(checkParams('dismiss', { ...base, file: '../../etc/passwd' }, ctx).error);
  assert.ok(checkParams('dismiss', { ...base, file: '/etc/passwd' }, ctx).error);
  assert.ok(checkParams('dismiss', { ...base, reason: 'no' }, ctx).error);
  assert.ok(checkParams('dismiss', { ...base, rule: 'x; rm' }, ctx).error);
});

test('Claude events become short lines', () => {
  assert.deepEqual(
    describeClaudeEvent({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node scan.mjs' } }] }
    }),
    [{ kind: 'tool', text: 'Bash: node scan.mjs' }]
  );
  const end = describeClaudeEvent({
    type: 'result',
    is_error: false,
    duration_ms: 61000,
    total_cost_usd: 0.5,
    result: 'done'
  });
  assert.match(end[0].text, /finished in 61 s/);
  assert.equal(end[1].text, 'done');
  assert.deepEqual(describeClaudeEvent(null), []);
});

function request(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path: p, headers: { Host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
      }
    );
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

test('server: key, cookie, host, origin and header checks', async () => {
  const server = createServer({ flags: { root: ROOT, reports: REPORTS }, env: ENV, key: 'test-key-123' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    assert.equal((await request(port, { path: '/api/overview' })).status, 401, 'no cookie');
    assert.equal((await request(port, { path: '/?k=wrong' })).status, 403);
    const login = await request(port, { path: '/?k=test-key-123' });
    assert.equal(login.status, 302);
    const cookie = String(login.headers['set-cookie']).split(';')[0];
    assert.match(String(login.headers['set-cookie']), /HttpOnly; SameSite=Strict/);
    const auth = { Cookie: cookie };
    assert.equal(
      (await request(port, { path: '/api/overview', headers: { ...auth, Host: 'evil.example' } })).status,
      403,
      'DNS rebinding host'
    );
    assert.equal(
      (await request(port, { path: '/api/overview', headers: { ...auth, Origin: 'http://evil.example' } })).status,
      403
    );
    const ov = JSON.parse((await request(port, { path: '/api/overview', headers: auth })).body);
    assert.equal(ov.project.name, 'Default');
    assert.equal(ov.reviews.length, 2);
    assert.equal(ov.history.length, 1, 'bad lines skipped');
    const pdf = await request(port, {
      path: '/files/kc-app-testing/pr-7/run-2/pr-7-run-2-rereview.pdf',
      headers: auth
    });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers['content-type'], 'application/pdf');
    assert.equal(
      (await request(port, { path: '/files/kc-app-testing/pr-7/..%2F..%2F..%2Fx/a', headers: auth })).status,
      404
    );
    assert.equal(
      (await request(port, { method: 'POST', path: '/api/jobs', headers: auth, body: { action: 'doctor' } })).status,
      403,
      'custom header needed'
    );
    const post = (body) =>
      request(port, {
        method: 'POST',
        path: '/api/jobs',
        headers: { ...auth, 'x-aikit': '1', 'Content-Type': 'application/json' },
        body
      });
    assert.equal((await post({ action: 'nope', params: {} })).status, 400);
    const unconfirmed = await post({
      action: 'dismiss',
      params: { repo: 'kc-app-testing', rule: 'x', file: 'a.ts', reason: 'because it is fine' }
    });
    assert.equal(unconfirmed.status, 400);
    assert.match(unconfirmed.body, /confirm/);
    const page = await request(port, { path: '/', headers: auth });
    assert.match(page.headers['content-security-policy'], /default-src 'self'/);
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------------------------------------------

import {
  describeServer,
  hint,
  integrationPaths,
  listMcp,
  mcpOff,
  mcpOn,
  resolveInput,
  serviceStatus,
  setTransport,
  testConnection,
  updateEnvFile
} from '../dashboard/integrations.mjs';

const UH = path.join(tmp, 'userhome');
const IENV = { AI_KIT_USER_HOME: UH };
const IP = integrationPaths(IENV);
fs.mkdirSync(path.join(UH, '.ai-kit'), { recursive: true });
fs.mkdirSync(path.join(UH, '.cursor'), { recursive: true });

test('connections: env file keeps other lines, removes with null, hides tokens', () => {
  fs.writeFileSync(
    IP.envFile,
    '# mine\nOTHER=1\nJIRA_HOST=https://kc.atlassian.net\nJIRA_EMAIL=me@kc.com\nJIRA_TOKEN=ATATT-secret-9876\n'
  );
  updateEnvFile(IP.envFile, { GITHUB_TOKEN: 'github_pat_abc_1234', OTHER: undefined, JIRA_EMAIL: null });
  const text = fs.readFileSync(IP.envFile, 'utf8');
  assert.match(text, /^# mine$/m);
  assert.doesNotMatch(text, /^OTHER=/m, 'undefined or null drops the key');
  assert.doesNotMatch(text, /JIRA_EMAIL/);
  assert.match(text, /^GITHUB_TOKEN=github_pat_abc_1234$/m);
  updateEnvFile(IP.envFile, { JIRA_EMAIL: 'me@kc.com' });
  const st = serviceStatus(IP);
  assert.equal(st.github.token, '…1234');
  assert.equal(st.jira.token, '…9876');
  assert.equal(st.confluence.sharedToken, true, 'Cloud Confluence reuses the Jira token');
  assert.ok(!JSON.stringify(st).includes('ATATT-secret'), 'no token in the status');
  if (process.platform !== 'win32') assert.equal(fs.statSync(IP.envFile).mode & 0o777, 0o600);
  assert.equal(hint(''), null);
});

test('connections: inputs are checked before any request', () => {
  assert.match(resolveInput('github', { host: 'http://github.example.com', token: 'x'.repeat(20) }, IP).error, /https/);
  assert.match(resolveInput('github', { token: 'has space in it' }, IP).error, /spaces/);
  assert.match(
    resolveInput('jira', { host: 'https://user:pw@kc.atlassian.net', token: 'x'.repeat(20) }, IP).error,
    /token field/
  );
  assert.match(
    resolveInput('jira', { host: 'https://kc.atlassian.net', email: 'not-an-email', token: 'x'.repeat(20) }, IP).error,
    /email/
  );
  assert.match(resolveInput('nope', {}, IP).error, /unknown/);
  const kept = resolveInput('github', { token: '' }, IP).cfg;
  assert.equal(kept.token, 'github_pat_abc_1234', 'empty token field keeps the saved one');
  assert.equal(kept.api, 'https://api.github.com');
});

test('connections: the test call reports the account and warns on broad tokens', async () => {
  const fake = (status, body, scopes) => async (url, init) => {
    fake.last = { url, init };
    return {
      ok: status < 400,
      status,
      json: async () => body,
      headers: { get: (k) => (k === 'x-oauth-scopes' ? (scopes ?? null) : null) }
    };
  };
  const f = fake(200, { login: 'ayush' }, null);
  let r = await testConnection('github', { api: 'https://api.github.com', token: 't' }, f);
  assert.equal(r.ok, true);
  assert.equal(r.account, 'ayush');
  assert.equal(r.tokenKind, 'fine-grained');
  assert.equal(fake.last.init.redirect, 'error', 'a redirect cannot carry the token elsewhere');
  r = await testConnection(
    'github',
    { api: 'https://api.github.com', token: 't' },
    fake(200, { login: 'x' }, 'repo, delete_repo')
  );
  assert.match(r.warning, /more than the kit needs/);
  r = await testConnection(
    'jira',
    { host: 'https://kc.atlassian.net', cloud: true, email: 'a@b.c', token: 't' },
    fake(401, {})
  );
  assert.equal(r.ok, false);
  assert.match(r.message, /not accepted/);
  r = await testConnection(
    'jira',
    { host: 'https://kc.atlassian.net', cloud: true, email: 'a@b.c', token: 't' },
    async () => {
      throw Object.assign(new Error('x'), { name: 'TimeoutError' });
    }
  );
  assert.match(r.message, /VPN/);
});

test('connections: transport switch writes both files', () => {
  assert.ok(setTransport('github', 'rest', IP).ok);
  assert.ok(setTransport('github', 'sideways', IP).error);
  assert.equal(JSON.parse(fs.readFileSync(IP.configFile, 'utf8')).transport.github, 'rest');
  assert.match(fs.readFileSync(IP.envFile, 'utf8'), /^GITHUB_TRANSPORT=rest$/m);
  assert.equal(serviceStatus(IP).github.transport, 'rest');
});

test('MCP: listed without secrets; off parks the settings, on puts them back as they were', () => {
  const gh = {
    type: 'http',
    url: 'https://api.githubcopilot.com/mcp/',
    headers: { Authorization: 'Bearer ghp_secret' }
  };
  fs.writeFileSync(
    IP.claudeJson,
    JSON.stringify({
      keep: 7,
      mcpServers: { github: gh },
      projects: { '/p/repo': { mcpServers: { sentry: { url: 'https://mcp.sentry.dev/mcp' } } } }
    })
  );
  fs.writeFileSync(
    IP.cursorMcp,
    JSON.stringify({ mcpServers: { atlassian: { url: 'https://mcp.atlassian.com/v2/mcp' } } })
  );
  assert.deepEqual(describeServer(gh), { kind: 'http', target: 'api.githubcopilot.com', hasSecret: true });
  const list = listMcp(IP, []);
  assert.equal(list.length, 3);
  assert.ok(list.find((s) => s.name === 'github').github);
  assert.ok(!JSON.stringify(list).includes('ghp_secret'));

  // A stand-in for `claude mcp remove / add-json` that edits the file like Claude Code does.
  const calls = [];
  const runClaude = (args, cwd) => {
    calls.push({ args, cwd });
    const d = JSON.parse(fs.readFileSync(IP.claudeJson, 'utf8'));
    const scope = args[args.indexOf('-s') + 1];
    const t = scope === 'user' ? d.mcpServers : d.projects[cwd].mcpServers;
    if (args[1] === 'remove') delete t[args[2]];
    else t[args[2]] = JSON.parse(args[3]);
    fs.writeFileSync(IP.claudeJson, JSON.stringify(d));
    return { ok: true };
  };
  assert.ok(mcpOff(IP, 'claude|user||github', runClaude).ok);
  assert.deepEqual(calls[0].args, ['mcp', 'remove', 'github', '-s', 'user']);
  assert.equal(listMcp(IP, []).find((s) => s.name === 'github').on, false);
  assert.ok(mcpOn(IP, 'claude|user||github', runClaude).ok);
  const back = JSON.parse(fs.readFileSync(IP.claudeJson, 'utf8'));
  assert.deepEqual(back.mcpServers.github, gh, 'same settings, token included');
  assert.equal(back.keep, 7);

  assert.ok(mcpOff(IP, 'claude|local|/p/repo|sentry', runClaude).ok);
  assert.equal(calls.at(-1).cwd, '/p/repo', 'local scope runs in the project folder');
  assert.ok(mcpOff(IP, 'cursor|user||atlassian', runClaude).ok);
  assert.deepEqual(JSON.parse(fs.readFileSync(IP.cursorMcp, 'utf8')).mcpServers, {});
  assert.ok(
    fs.readdirSync(path.dirname(IP.cursorMcp)).some((f) => f.startsWith('mcp.json.bak.')),
    'backup first'
  );
  assert.ok(mcpOn(IP, 'cursor|user||atlassian', runClaude).ok);

  assert.ok(mcpOff(IP, 'claude|user||nope', runClaude).error);
  assert.ok(mcpOff(IP, 'claude|project|x|github', runClaude).error, 'repo .mcp.json is never changed');
  assert.ok(mcpOff(IP, 'claude|user||bad name;rm', runClaude).error);
  const failing = () => ({ error: 'boom' });
  assert.match(mcpOff(IP, 'claude|user||github', failing).error, /could not remove/);
});

// ---------------------------------------------------------------------------------------------------------------
// Agents, commands, replies
// ---------------------------------------------------------------------------------------------------------------

import { CHANGING_COMMANDS, catalog, replyOptions, toolsFor } from '../dashboard/server.mjs';

test('reply options are read from what Claude asked', () => {
  assert.deepEqual(replyOptions('Create a PDF / MD record? Reply: `yes pdf`.'), ['yes pdf']);
  assert.deepEqual(replyOptions('Apply these fixes? (yes/no)'), ['yes', 'no']);
  assert.deepEqual(replyOptions('Reply "apply 1,3" or `skip`'), ['skip']);
  assert.deepEqual(replyOptions('All done.'), []);
  assert.ok(replyOptions('`yes`'.repeat(20)).length <= 6);
});

test('catalog lists the kit agents and commands with their kind', () => {
  const c = catalog();
  for (const a of ['api-tester', 'qa-scope', 'regression-writer', 'test-fixer', 'ui-tester', 'pr-reviewer']) {
    assert.ok(
      c.agents.some((x) => x.name === a),
      a
    );
  }
  assert.equal(c.agents.find((x) => x.name === 'pr-reviewer').writes, false, 'the reviewer is read-only');
  assert.equal(c.agents.find((x) => x.name === 'test-fixer').writes, true);
  assert.ok(c.commands.some((x) => x.name === 'pr-code-review' && x.reviewOnly));
  assert.ok(c.commands.find((x) => x.name === 'ship').changes);
  assert.ok(!c.commands.some((x) => x.name === 'dashboard'), 'the dashboard does not offer itself');
});

test('AI tools: read-only by default, edits only when allowed, no git push', () => {
  const s = resolveSettings({ root: ROOT, reports: REPORTS }, ENV);
  const base = toolsFor(s, false).split(',');
  assert.ok(base.includes('Bash(git diff:*)'));
  assert.ok(!base.some((t) => /^Bash\(git:\*\)$|git push|git commit|^Edit$|^Write$/.test(t)));
  const edits = toolsFor(s, true).split(',');
  assert.ok(edits.includes('Edit') && edits.includes('Write'));
  assert.ok(CHANGING_COMMANDS.has('ship'));
});

test('agent, command and ask inputs are checked', () => {
  const ctx = { repos: listRepos(ROOT) };
  const repo = 'kc-app-testing';
  assert.match(checkParams('ai-agent', { repo, agent: 'rm', task: 'do it' }, ctx).error, /listed agents/);
  assert.match(checkParams('ai-agent', { repo, agent: 'ui-tester', task: '' }, ctx).error, /say what/);
  const a = checkParams(
    'ai-agent',
    { repo, agent: 'ui-tester', task: 'KC-1 login screen, mode preview', allowEdits: true },
    ctx
  ).params;
  assert.equal(a.agent, 'ui-tester');
  assert.equal(a.allowEdits, true);
  assert.equal(
    checkParams('ai-agent', { repo, agent: 'ui-tester', task: 'x y z', allowEdits: 'yes' }, ctx).params.allowEdits,
    false,
    'only true counts'
  );
  assert.match(checkParams('ai-command', { repo, command: 'nope' }, ctx).error, /listed commands/);
  assert.match(checkParams('ai-command', { repo, command: 'qa', args: 'KC-1 `rm -rf`' }, ctx).error, /unexpected/);
  assert.match(
    checkParams('ai-command', { repo, command: 'ship', args: '' }, ctx).error,
    /terminal/,
    '/ship is never started from the page'
  );
  assert.equal(checkParams('ai-command', { repo, command: 'address-review', args: '' }, ctx).params.changes, true);
  assert.equal(
    checkParams(
      'ai-command',
      { repo, command: 'pr-code-review', args: 'https://github.com/example-org-in/kc-app-testing/pull/22' },
      ctx
    ).params.changes,
    false
  );
});

test('server: changing commands and edits need a confirmation; catalog and replies are guarded', async () => {
  const server = createServer({ flags: { root: ROOT, reports: REPORTS }, env: ENV, key: 'k-2' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const login = await request(port, { path: '/?k=k-2' });
    const auth = {
      Cookie: String(login.headers['set-cookie']).split(';')[0],
      'x-aikit': '1',
      'Content-Type': 'application/json'
    };
    const post = (p, body) => request(port, { method: 'POST', path: p, headers: auth, body });
    const ship = await post('/api/jobs', { action: 'ai-command', params: { repo: 'kc-app-testing', command: 'ship' } });
    assert.equal(ship.status, 400);
    assert.match(ship.body, /terminal/);
    const edit = await post('/api/jobs', {
      action: 'ai-ask',
      params: { repo: 'kc-app-testing', task: 'fix the typo', allowEdits: true }
    });
    assert.match(edit.body, /edits from the dashboard are off|confirm/);
    const cat = JSON.parse((await request(port, { path: '/api/catalog', headers: auth })).body);
    assert.ok(cat.agents.length >= 6);
    assert.equal((await post('/api/jobs/nope/reply', { text: 'yes' })).status, 404);
    assert.equal((await post('/api/open-terminal', { repo: '../etc' })).status, 400);
    const dl = await request(port, {
      path: '/files/kc-app-testing/pr-7/run-2/pr-7-run-2-rereview.pdf?download=1',
      headers: auth
    });
    assert.match(dl.headers['content-disposition'], /attachment; filename="pr-7-run-2-rereview.pdf"/);
  } finally {
    server.close();
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Round 3: models, instructions, attachments, token saver, secrets, PRs, people, projects, ideas, guardrails
// ---------------------------------------------------------------------------------------------------------------

import { KIT, claudeArgs, extraSystemPrompt, scriptCommandOf } from '../dashboard/server.mjs';
import {
  activateProfile,
  addIdea,
  browse,
  cleanProfile,
  guardrailsView,
  isPrivateFile,
  listProjects,
  makeRedactor,
  pulse,
  rejectIdeas,
  resolveAttachments,
  saveProfile,
  saveUpload,
  secretValues
} from '../dashboard/extras.mjs';
import { clearGithubCache, githubToken, listPRs, people, prDetails } from '../dashboard/github.mjs';
import { execFileSync } from 'node:child_process';

const R3 = path.join(tmp, 'r3');
const R3ENV = {
  ...process.env,
  AI_KIT_HOME: path.join(R3, 'kit-home'),
  AI_KIT_USER_HOME: path.join(R3, 'user'),
  AI_KIT_PROJECT_CONFIG: path.join(R3, 'kit-home', 'project.json')
};
fs.mkdirSync(path.join(R3ENV.AI_KIT_USER_HOME, '.ai-kit'), { recursive: true });

test('token saver: script-only commands are found, anything else is not', () => {
  assert.equal(scriptCommandOf('/doctor').script, 'scripts/run-doctor.mjs');
  const t = scriptCommandOf('qa triage --top 10');
  assert.equal(t.name, 'qa triage');
  assert.deepEqual(t.args, ['--top', '10']);
  assert.equal(scriptCommandOf('/pr-code-review https://github.com/a/b/pull/1'), null);
  assert.equal(scriptCommandOf('qa KC-1 ui'), null, '/qa for a ticket needs Claude');
  assert.match(scriptCommandOf('check `rm -rf /`').error, /unexpected/);
});

test('claude arguments: model per task, instructions, attachments, gap pass, add-dir, blocked tools', () => {
  const s = {
    ...resolveSettings({ root: ROOT, reports: REPORTS }, ENV),
    models: { review: 'opus', tests: 'sonnet', agents: '', ask: 'haiku' },
    instructions: { all: 'Short answers.', review: 'Check test-case IDs.', tests: '' }
  };
  const att = path.join(R3, 'cases.csv');
  fs.mkdirSync(R3, { recursive: true });
  fs.writeFileSync(att, 'id,title\n');
  const a = claudeArgs(
    '/pr-code-review https://github.com/a/b/pull/1',
    { instructions: 'Focus on the archive flow', attachments: [att], gapPass: true },
    s,
    'review'
  );
  const val = (flag) => a[a.indexOf(flag) + 1];
  assert.equal(val('--model'), 'opus');
  const sys = val('--append-system-prompt');
  for (const part of ['Short answers.', 'Check test-case IDs.', 'Focus on the archive flow', att, 'second reviewer']) {
    assert.ok(sys.includes(part), part);
  }
  assert.equal(val('--add-dir'), R3);
  assert.match(val('--disallowedTools'), /Bash\(git push:\*\).*Edit/);
  assert.equal(
    claudeArgs('hi', { model: 'sonnet' }, s, 'ask')[
      claudeArgs('hi', { model: 'sonnet' }, s, 'ask').indexOf('--model') + 1
    ],
    'sonnet',
    'run choice wins'
  );
  assert.ok(!claudeArgs('hi', {}, { ...s, models: {} }, 'agents').includes('--model'), 'empty = Claude Code default');
  const ur = claudeArgs('/update-rules', { command: 'update-rules', allowEdits: true }, s, 'review');
  assert.ok(
    ur.includes('--add-dir') && !ur[ur.indexOf('--disallowedTools') + 1].includes('Edit'),
    '/update-rules may edit the kit'
  );
  assert.match(
    extraSystemPrompt('ask', {}, { instructions: {} }),
    /Never invent file paths/,
    'every run is told to stay with what it can check'
  );
});

test('secrets: private files cannot be attached or uploaded; saved tokens are hidden in output', async () => {
  const kitHome = path.join(R3ENV.AI_KIT_USER_HOME, '.ai-kit');
  const envFile = path.join(kitHome, 'integrations.env');
  fs.writeFileSync(
    envFile,
    'GITHUB_TOKEN=ghp_abcdefghijklmnopqrstuvwxyz0123456789\nJIRA_HOST=https://x.atlassian.net\n'
  );
  for (const p of [
    envFile,
    path.join(R3ENV.AI_KIT_USER_HOME, '.claude.json'),
    path.join(R3, '.env'),
    path.join(R3, 'prod.env'),
    path.join(R3, 'id_rsa')
  ]) {
    assert.ok(isPrivateFile(p, R3ENV), p);
  }
  assert.ok(!isPrivateFile(path.join(R3, 'cases.csv'), R3ENV));
  assert.match(resolveAttachments([{ path: envFile }], R3ENV).error, /tokens/);
  assert.match(resolveAttachments([{ path: path.join(R3, 'missing.csv') }], R3ENV).error, /not found/);
  assert.deepEqual(resolveAttachments([{ path: path.join(R3, 'cases.csv') }], R3ENV).files, [
    path.join(R3, 'cases.csv')
  ]);
  assert.match(saveUpload({ name: 'integrations.env', data: 'eA==' }, R3ENV).error, /secret|not accepted/);
  assert.match(saveUpload({ name: 'tool.exe', data: 'eA==' }, R3ENV).error, /not accepted/);
  const up = saveUpload({ name: '../../cases.csv', data: Buffer.from('a,b').toString('base64') }, R3ENV);
  assert.equal(up.name, 'cases.csv', 'no path in the name');
  assert.deepEqual(resolveAttachments([{ upload: up.id, name: up.name }], R3ENV).files.length, 1);
  const red = makeRedactor(secretValues(envFile, {}));
  const out = red(
    'token=ghp_abcdefghijklmnopqrstuvwxyz0123456789 and Authorization: Bearer abc.def and ATATT3xFfGF0abcdefghijklmnop'
  );
  assert.ok(!out.includes('ghp_abc') && !out.includes('abc.def') && !out.includes('ATATT3x'), out);
  const b = await browse(R3ENV.AI_KIT_USER_HOME, { files: true });
  assert.ok(!b.entries.some((e) => e.name === '.ai-kit'), 'token folder hidden in the browser');
});

test('projects: add, list, activate; the built-in default is always there', () => {
  assert.match(cleanProfile({}).error, /name/);
  assert.match(cleanProfile({ name: 'Acme', productionHosts: 'bad host!' }).error, /hosts/);
  const s = saveProfile(
    {
      name: 'Acme Corp',
      repoMatch: { prefixes: 'acme-', keywords: 'acme' },
      rules: { core: 'acme-core.md' },
      productionHosts: 'https://acme.com/x',
      root: R3
    },
    R3ENV
  );
  assert.equal(s.slug, 'acme-corp');
  assert.deepEqual(s.profile.productionHosts, ['acme.com']);
  const l = listProjects(R3ENV);
  assert.deepEqual(l.profiles.map((p) => p.slug).sort(), ['acme-corp', 'default']);
  const a = activateProfile('acme-corp', R3ENV);
  assert.equal(a.folders.root, path.resolve(R3));
  assert.equal(JSON.parse(fs.readFileSync(R3ENV.AI_KIT_PROJECT_CONFIG, 'utf8')).name, 'Acme Corp');
  assert.ok(!('folders' in JSON.parse(fs.readFileSync(R3ENV.AI_KIT_PROJECT_CONFIG, 'utf8'))));
  activateProfile('default', R3ENV);
  assert.equal(listProjects(R3ENV).active.name, 'Default');
  assert.ok(activateProfile('nope', R3ENV).error);
});

test('rule ideas: add from the page, reject by id', () => {
  const dir = path.join(R3, 'reports');
  fs.mkdirSync(dir, { recursive: true });
  assert.match(addIdea(dir, { title: 'x', problem: 'y' }).error, /title/);
  assert.equal(
    addIdea(dir, {
      title: 'Wait for the toast first',
      problem: 'Specs assert the toast before it renders',
      fix: 'await expect(toast).toBeVisible()'
    }).added,
    1
  );
  const line = JSON.parse(fs.readFileSync(path.join(dir, 'rule-candidates.jsonl'), 'utf8').trim().split('\n')[0]);
  assert.equal(line.status, 'pending');
  assert.equal(rejectIdeas(dir, [line.id]).rejected, 1);
  assert.match(rejectIdeas(dir, ['bad id; rm']).error, /pick/);
  const p1 = pulse(dir);
  addIdea(dir, { title: 'Another lesson here', problem: 'Something that recurs in reviews' });
  assert.notEqual(pulse(dir), p1, 'the pulse changes when the folder does');
});

test('guardrails view reads levels, the docs table (escaped pipes too) and the audit log', () => {
  const log = path.join(R3, 'audit.jsonl');
  fs.writeFileSync(
    log,
    `${JSON.stringify({ time: '2026-12-09T09:00:00Z', decision: 'deny', rules: ['M1'], target: 'git push origin main', reason: 'protected' })}\n`
  );
  const g = guardrailsView(KIT, {
    ...R3ENV,
    AI_KIT_GUARDRAILS_LOG: log,
    AI_KIT_GUARDRAILS_CONFIG: path.join(R3, 'none.json')
  });
  assert.equal(g.rules.find((r) => r.id === 'M1').level, 'deny');
  assert.match(g.rules.find((r) => r.id === 'M4').instead || '', /environment/);
  assert.equal(g.counts.M1, 1);
});

test('GitHub: PR list with the kit review linked, details with reviewers, people', async () => {
  const repo = path.join(R3, 'repos', 'kc-web');
  fs.mkdirSync(repo, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd: repo });
  execFileSync('git', ['remote', 'add', 'origin', 'https://github.com/example-org-in/kc-web.git'], { cwd: repo });
  const envFile = path.join(R3, 'gh.env');
  fs.writeFileSync(envFile, 'GITHUB_TOKEN=github_pat_test_0000000000\n');
  const pr = (n, user, state = 'open', merged = null) => ({
    number: n,
    title: `PR ${n}`,
    user: { login: user },
    state,
    merged_at: merged,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    html_url: `https://github.com/example-org-in/kc-web/pull/${n}`,
    head: { ref: 'f' },
    base: { ref: 'main' },
    requested_reviewers: [],
    labels: []
  });
  const calls = [];
  const fake = async (url, init) => {
    calls.push(url);
    assert.equal(init.headers.Authorization, 'Bearer github_pat_test_0000000000');
    let body = [];
    if (/\/pulls\?state=open/.test(url)) body = [pr(5, 'ayush')];
    else if (/\/pulls\?state=all/.test(url)) {
      body = [pr(5, 'ayush'), pr(4, 'priya', 'closed', new Date().toISOString()), pr(3, 'dependabot[bot]')];
    } else if (/\/pulls\/\d+\/reviews/.test(url)) {
      body = [
        { user: { login: 'priya' }, state: 'APPROVED', submitted_at: '2026-12-09T10:00:00Z' },
        { user: { login: 'priya' }, state: 'COMMENTED', submitted_at: '2026-12-09T11:00:00Z' }
      ];
    } else if (/\/pulls\/\d+\/commits/.test(url)) {
      body = [
        {
          sha: 'abcdef123456',
          author: { login: 'ayush' },
          commit: { message: 'first\nbody', committer: { date: '2026-12-09T09:00:00Z' } }
        }
      ];
    } else if (/\/pulls\/\d+$/.test(url)) {
      body = { ...pr(5, 'ayush'), commits: 1, additions: 10, deletions: 2, changed_files: 3, merged_by: null };
    }
    return { ok: true, status: 200, json: async () => body, headers: { get: () => null } };
  };
  const list = await listPRs({
    repos: [
      { name: 'kc-web', path: repo },
      { name: 'local-only', path: R3 }
    ],
    state: 'open',
    envFile,
    fetchImpl: fake
  });
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].author, 'ayush');
  assert.equal(list.repos.find((r) => r.repo === 'local-only').skipped, 'not a GitHub repo');
  const d = await prDetails({ repoPath: repo, repoName: 'kc-web', number: 5, envFile, fetchImpl: fake });
  assert.deepEqual(d.approvedBy, ['priya'], 'a later comment does not undo an approval');
  assert.equal(d.lastCommit.message, 'first');
  const ppl = await people({ repos: [{ name: 'kc-web', path: repo }], days: 90, envFile, fetchImpl: fake });
  assert.deepEqual(ppl.authors.map((a) => a.who).sort(), ['ayush', 'priya'], 'bots left out');
  assert.equal(ppl.reviewers.find((r) => r.who === 'priya').approvals, 1, 'her review of her own PR does not count');
  assert.ok(
    calls
      .filter((u) => !u.endsWith('/user'))
      .every((u) => u.startsWith('https://api.github.com/repos/example-org-in/kc-web/'))
  );
  const none = await listPRs({ repos: [], envFile: path.join(R3, 'missing.env'), fetchImpl: fake });
  assert.ok(none.error || none.items.length === 0);
});

test('server: settings validate models; token saver turns /doctor into a script run; uploads and pulse answer', async () => {
  const server = createServer({ flags: { root: ROOT, reports: REPORTS }, env: ENV, key: 'k-3' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const login = await request(port, { path: '/?k=k-3' });
    const auth = {
      Cookie: String(login.headers['set-cookie']).split(';')[0],
      'x-aikit': '1',
      'Content-Type': 'application/json'
    };
    const post = (p, body) => request(port, { method: 'POST', path: p, headers: auth, body });
    assert.equal((await post('/api/settings', { models: { review: 'opus; rm -rf' } })).status, 400);
    assert.equal(
      // Saving drops --root / --reports from the start flags, so save the test folders too; otherwise the server
      // falls back to folders next to the kit on this machine.
      (
        await post('/api/settings', {
          root: ROOT,
          reportsDir: REPORTS,
          models: { review: 'opus', tests: 'sonnet', agents: '', ask: 'haiku' },
          scriptsFirst: true,
          instructions: { review: 'Check IDs' }
        })
      ).status,
      200
    );
    const ov = JSON.parse((await request(port, { path: '/api/overview', headers: auth })).body);
    assert.equal(ov.settings.models.review, 'opus');
    assert.equal(ov.settings.instructions.review, 'Check IDs');
    assert.ok(ov.scriptCommands.includes('doctor'));
    const job = JSON.parse(
      (
        await post('/api/jobs', {
          action: 'ai-command',
          params: { repo: 'kc-app-testing', command: 'doctor', args: '' }
        })
      ).body
    );
    assert.equal(job.action, 'script-command', 'ran as a script');
    assert.equal(job.ai, false);
    assert.equal(
      (
        await post('/api/jobs', {
          action: 'ai-ask',
          params: { repo: 'kc-app-testing', task: 'hello there', model: 'x; y' }
        })
      ).status,
      400
    );
    assert.equal(JSON.parse((await request(port, { path: '/api/pulse', headers: auth })).body).pulse.length, 16);
    assert.equal((await post('/api/projects/activate', { slug: 'example-org' })).status, 400, 'needs a confirmation');
    assert.equal((await post('/api/ideas/reject', { ids: ['RC-1234abcd'] })).status, 400, 'needs a confirmation');
  } finally {
    server.close();
  }
});

test('GitHub auth: an expired token is skipped and named; the working one is used', async () => {
  clearGithubCache();
  const envFile = path.join(R3, 'expired.env');
  fs.writeFileSync(envFile, 'GITHUB_TOKEN=ghp_expiredexpiredexpired000000\n');
  const fake = async (url, init) => ({
    ok: init.headers.Authorization === 'Bearer gho_goodgoodgoodgood1111',
    status: init.headers.Authorization === 'Bearer gho_goodgoodgoodgood1111' ? 200 : 401,
    json: async () => ({ login: 'test-user-1' }),
    headers: { get: () => null }
  });
  const t = await githubToken(envFile, { GH_TOKEN: 'gho_goodgoodgoodgood1111' }, fake);
  assert.equal(t.token, 'gho_goodgoodgoodgood1111');
  assert.equal(t.source, 'GH_TOKEN');
  assert.equal(t.login, 'test-user-1');
  assert.equal(t.problems[0].source, 'saved');
  assert.equal(t.problems[0].status, 401);
  clearGithubCache();
  const bad = await githubToken(envFile, { GH_TOKEN: 'ghp_alsoexpiredalsoexpired00' }, async () => ({
    ok: false,
    status: 401,
    json: async () => ({}),
    headers: { get: () => null }
  }));
  assert.equal(bad.token, '');
  assert.ok(bad.problems.some((p) => p.source === 'GH_TOKEN' && /environment variables/.test(p.hint)));
  assert.ok(!JSON.stringify(bad.problems).includes('ghp_'), 'problems never carry a token');
  clearGithubCache();
});

test('a run started from a PR is told its real head branch', () => {
  const sys = extraSystemPrompt(
    'review',
    { prContext: { number: 22, head: 'scheduler-group', base: 'main' } },
    { instructions: {} }
  );
  assert.match(sys, /#22 has head branch "scheduler-group" and base "main"/);
  assert.match(sys, /Do not switch the gh account/);
  const ctx = { repos: listRepos(ROOT) };
  const p = checkParams(
    'ai-command',
    {
      repo: 'kc-app-testing',
      command: 'pr-code-review',
      args: 'https://github.com/a/b/pull/22',
      prContext: { number: 22, head: 'feat; rm -rf', base: 'main' }
    },
    ctx
  ).params;
  assert.equal(p.prContext.head, null, 'odd branch names are dropped');
});

import { getRun as getRun4, jobSignature, recordUsage, serverIsStale, usageSummary } from '../dashboard/server.mjs';

test('round 4: scan-only run shows the scan; usage is recorded; same task twice is one signature; fresh server is not stale', () => {
  write('kc-app-testing/pr-9/latest.txt', 'run-1');
  write('kc-app-testing/pr-9/run-1/pr-9-run-1-scan.json', {
    meta: { primaryKind: 'ui-automation' },
    mechanical: [
      { severity: 'High', rule: 'xpath-locator', file: 'pages/a.ts', line: 3, hint: 'use getByRole' },
      { severity: 'Low', rule: 'todo', file: 'b.ts', line: 1 }
    ],
    fileIndex: [1, 2, 3],
    diffStats: { lines: 120 }
  });
  const r = getRun4(REPORTS, 'kc-app-testing', 'pr-9', 'run-1');
  assert.equal(r.scan.total, 2);
  assert.deepEqual(r.scan.counts, { Critical: 0, High: 1, Medium: 0, Low: 0 + 1 });
  assert.equal(r.scan.files, 3);
  assert.equal(r.job, null);

  const uenv = { ...process.env, AI_KIT_HOME: path.join(tmp, 'usage-home') };
  const job = { label: '/pr-code-review', action: 'ai-command', kind: 'review', model: 'opus', repo: 'kc-web' };
  recordUsage(
    job,
    {
      usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 20000 },
      total_cost_usd: 0.4,
      duration_ms: 1000,
      num_turns: 12
    },
    uenv
  );
  recordUsage(job, { usage: { input_tokens: 3000, output_tokens: 500 }, total_cost_usd: 0.6 }, uenv);
  assert.equal(job.usage.input, 4000);
  const u = usageSummary(30, uenv);
  assert.equal(u.total.runs, 2);
  assert.equal(u.rows[0].command, '/pr-code-review');
  assert.equal(Math.round(u.total.cost * 10) / 10, 1);
  assert.deepEqual(u.rows[0].models, ['opus']);

  const a = jobSignature('ai-command', {
    repo: { name: 'kc-web' },
    command: 're-review',
    args: 'https://github.com/a/b/pull/1 '
  });
  assert.equal(
    a,
    jobSignature('ai-command', {
      repo: { name: 'kc-web' },
      command: 're-review',
      args: 'https://github.com/A/B/pull/1'
    })
  );
  assert.notEqual(
    a,
    jobSignature('ai-command', {
      repo: { name: 'kc-web' },
      command: 'pr-code-review',
      args: 'https://github.com/a/b/pull/1'
    })
  );
  assert.equal(serverIsStale(), false);
});

test('round 4: repos say whether they belong to the project', () => {
  const root = path.join(tmp, 'r4repos');
  for (const n of ['kc-web', 'other-tool']) fs.mkdirSync(path.join(root, n, '.git'), { recursive: true });
  // The built-in project matches no repo, so give it a name prefix the way a user's project file would.
  const cfg = path.join(tmp, 'r4-project.json');
  fs.writeFileSync(cfg, JSON.stringify({ repoMatch: { prefixes: ['kc-'] } }));
  const before = process.env.AI_KIT_PROJECT_CONFIG;
  process.env.AI_KIT_PROJECT_CONFIG = cfg;
  let list;
  try {
    list = listRepos(root);
  } finally {
    if (before === undefined) delete process.env.AI_KIT_PROJECT_CONFIG;
    else process.env.AI_KIT_PROJECT_CONFIG = before;
  }
  assert.equal(list.find((r) => r.name === 'kc-web').project, true);
  assert.equal(list.find((r) => r.name === 'other-tool').project, false);
});

test('round 4: no answer from GitHub (proxy, VPN) gives a readable reason, not "fetch failed"', async () => {
  clearGithubCache();
  const repo = path.join(R3, 'repos', 'kc-web');
  const envFile = path.join(R3, 'net.env');
  fs.writeFileSync(envFile, 'GITHUB_TOKEN=github_pat_net_000000000000\n');
  const down = async () => {
    throw new TypeError('fetch failed');
  };
  const r = await listPRs({ repos: [{ name: 'kc-web', path: repo }], state: 'open', envFile, fetchImpl: down });
  const msg = r.error || r.repos?.[0]?.error || '';
  assert.match(msg, /could not reach GitHub|not accepted|token/i, msg);
  assert.doesNotMatch(msg, /^fetch failed$/);
  clearGithubCache();
});

test('round 5: the server tells the page its API version (the page asks for a restart on a mismatch)', async () => {
  const { API_VERSION } = await import('../dashboard/server.mjs');
  const server = createServer({ flags: { root: ROOT, reports: REPORTS }, env: ENV, key: 'k-5' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const login = await request(port, { path: '/?k=k-5' });
    const ov = JSON.parse(
      (
        await request(port, {
          path: '/api/overview',
          headers: { Cookie: String(login.headers['set-cookie']).split(';')[0] }
        })
      ).body
    );
    assert.equal(ov.apiVersion, API_VERSION);
    const page = fs.readFileSync(path.join(KIT, 'dashboard', 'public', 'app.js'), 'utf8');
    assert.match(page, new RegExp(`PAGE_API_VERSION = ${API_VERSION};`), 'page and server agree');
  } finally {
    server.close();
  }
});

import { accessReason, parseGhStatus, setGithubPreference } from '../dashboard/github.mjs';

test('round 6: gh accounts are read from gh auth status; GitHub refusals say what to do', () => {
  const text = `github.com
  ✔ Logged in to github.com account test-user-1 (keyring)
  - Active account: true
  - Git operations protocol: https
  ✔ Logged in to github.com account test-user-2 (keyring)
  - Active account: false
  ✔ Logged in to github.com account test-account-3 (keyring)
  - Active account: false`;
  assert.deepEqual(
    parseGhStatus(text).map((a) => `${a.user}:${a.active}`),
    ['test-user-1:true', 'test-user-2:false', 'test-account-3:false']
  );
  assert.equal(
    parseGhStatus('  ✓ Logged in to github.com as old-user (oauth_token)')[0].active,
    true,
    'older gh: the only account is active'
  );
  assert.match(accessReason(404), /Resource owner = the organisation/);
  assert.match(accessReason(403, 'Resource protected by organization SAML enforcement.'), /SSO/);
  assert.match(accessReason(403, 'The fine-grained personal access token has not been approved'), /not approved/);
  assert.match(accessReason(401), /expired or wrong/);
});

test('round 6: the picked account goes first; a broken pick falls back to one that works', async () => {
  clearGithubCache();
  const envFile = path.join(R3, 'pref.env');
  fs.writeFileSync(envFile, 'GITHUB_TOKEN=ghp_savedsavedsavedsaved0000\n');
  const fake = async (url, init) => ({
    ok: true,
    status: 200,
    json: async () => ({ login: init.headers.Authorization.endsWith('0000') ? 'saved-user' : 'env-user' }),
    headers: { get: () => null }
  });
  setGithubPreference('saved');
  assert.equal((await githubToken(envFile, { GH_TOKEN: 'gho_envenvenvenvenv1111' }, fake)).login, 'saved-user');
  setGithubPreference('gh:nobody-here');
  const t = await githubToken(envFile, {}, fake);
  assert.equal(t.login, 'saved-user', 'gh account not available here: the saved token is next');
  setGithubPreference('auto; rm -rf');
  setGithubPreference('auto');
  clearGithubCache();
});

import {
  customPaths,
  inspect,
  linkClaudeMd,
  listCustom,
  readForImport,
  removeCustom,
  rulesPrompt,
  saveCustom,
  template
} from '../dashboard/custom.mjs';

test('My kit: agents, commands and rules of the user, next to the kit, never replacing it', () => {
  const env = {
    ...process.env,
    AI_KIT_USER_HOME: path.join(tmp, 'mykit-user'),
    AI_KIT_HOME: path.join(tmp, 'mykit-user', '.ai-kit')
  };
  const kit = { agents: ['ui-tester'], commands: ['pr-code-review'] };
  const P = customPaths(env);
  // agent from the form
  const a = saveCustom(
    'agent',
    {
      name: 'API spec reviewer',
      text: template('agent', {
        name: 'api-spec-reviewer',
        description: 'Reviews API specs',
        body: 'Check every spec.'
      })
    },
    kit,
    env
  );
  assert.equal(a.name, 'api-spec-reviewer');
  assert.match(fs.readFileSync(a.file, 'utf8'), /^---\nname: api-spec-reviewer\ndescription: Reviews API specs/);
  assert.match(
    saveCustom(
      'agent',
      { name: 'ui-tester', text: template('agent', { name: 'ui-tester', description: 'x', body: 'y' }) },
      kit,
      env
    ).error,
    /kit already has/
  );
  assert.match(saveCustom('agent', { name: 'no-front', text: 'just text' }, kit, env).error, /front matter/);
  assert.match(
    saveCustom(
      'agent',
      {
        name: 'api-spec-reviewer',
        text: template('agent', { name: 'api-spec-reviewer', description: 'v2', body: 'z' })
      },
      kit,
      env
    ).error,
    /replace/
  );
  assert.ok(
    saveCustom(
      'agent',
      {
        name: 'api-spec-reviewer',
        text: template('agent', { name: 'api-spec-reviewer', description: 'v2', body: 'z' }),
        overwrite: true
      },
      kit,
      env
    ).ok
  );
  assert.ok(
    fs.readdirSync(P.backup).some((f) => f.startsWith('agent-api-spec-reviewer-')),
    'old one kept'
  );
  // command from a local file
  const src = path.join(tmp, 'check-ids.md');
  fs.writeFileSync(
    src,
    '---\ndescription: Lists specs without a test-case ID\n---\n\nUse git diff --name-only. $ARGUMENTS\n'
  );
  const f = readForImport(src, env);
  assert.equal(inspect('command', f.text, f.name).problems.length, 0);
  assert.ok(saveCustom('command', { name: 'check-ids', text: f.text }, kit, env).ok);
  assert.match(readForImport(path.join(tmp, 'x.txt'), env).error, /Markdown/);
  // rule + prompt + CLAUDE.md block
  assert.ok(
    saveCustom(
      'rule',
      { name: 'our-test-style', text: template('rule', { description: 'Our test style', body: '- No hard waits.' }) },
      kit,
      env
    ).ok
  );
  const list = listCustom(kit, { myRules: ['our-test-style'] }, env);
  assert.deepEqual(
    [list.agents.length, list.commands.length, list.rules.length, list.rules[0].enabled],
    [1, 1, 1, true]
  );
  const rp = rulesPrompt({ myRules: ['our-test-style', 'missing-one'] }, env);
  assert.match(rp.text, /our-test-style\.md/);
  assert.doesNotMatch(rp.text, /missing-one/);
  fs.mkdirSync(path.dirname(P.claudeMd), { recursive: true });
  fs.writeFileSync(P.claudeMd, '# My notes\n\nKeep answers short.\n');
  linkClaudeMd(true, { myRules: ['our-test-style'] }, env);
  let md = fs.readFileSync(P.claudeMd, 'utf8');
  assert.match(md, /Keep answers short\./);
  assert.match(md, /@.*my-rules\/our-test-style\.md/);
  linkClaudeMd(true, { myRules: ['our-test-style'] }, env);
  assert.equal(
    (fs.readFileSync(P.claudeMd, 'utf8').match(/ai-kit my-rules: start/g) || []).length,
    1,
    'one block, not two'
  );
  linkClaudeMd(false, {}, env);
  md = fs.readFileSync(P.claudeMd, 'utf8');
  assert.doesNotMatch(md, /ai-kit my-rules/);
  assert.match(md, /Keep answers short\./, 'the user text stays');
  // remove = moved to backup
  assert.ok(removeCustom('command', 'check-ids', env).ok);
  assert.ok(!fs.existsSync(path.join(P.commands, 'check-ids.md')));
});

// ---------------------------------------------------------------------------------------------------------------
// Round 8: safety (never publish, read-only by default), tool list repair, review focus, retry, rule scopes
// ---------------------------------------------------------------------------------------------------------------
import { PUBLISH_TOOLS, cleanTools, guardEnv } from '../dashboard/server.mjs';
import { restoreCustom, ruleScopeOf, withRuleScope } from '../dashboard/custom.mjs';

test('runs from the dashboard never publish, and are read-only unless edits are allowed', () => {
  const s = { allowedTools: 'Read', models: {}, instructions: {} };
  for (const p of [{}, { allowEdits: true }, { command: 'ship', allowEdits: true }]) {
    const a = claudeArgs('/x', p, s, 'ask');
    const blocked = a[a.indexOf('--disallowedTools') + 1];
    for (const t of PUBLISH_TOOLS) assert.ok(blocked.includes(t), `${t} blocked for ${JSON.stringify(p)}`);
  }
  assert.deepEqual(guardEnv({ ai: true, allowEdits: false, params: {} }, '/r'), {
    AI_KIT_NO_PUSH: '1',
    AI_KIT_READ_ONLY: '1',
    AI_KIT_WRITE_ROOTS: '/r'
  });
  assert.deepEqual(guardEnv({ ai: true, allowEdits: true, params: {} }, '/r'), { AI_KIT_NO_PUSH: '1' });
  const ur = guardEnv({ ai: true, allowEdits: true, params: { command: 'update-rules' } }, '/r');
  assert.equal(ur.AI_KIT_READ_ONLY, '1', '/update-rules may only write the local rules');
  assert.ok(ur.AI_KIT_WRITE_ROOTS.split(path.delimiter).some((d) => /local-rules$/.test(d)));
  assert.ok(!ur.AI_KIT_WRITE_ROOTS.split(path.delimiter).includes(KIT), 'the kit itself is not written');
  assert.deepEqual(guardEnv({ ai: false }, '/r'), {});
  const ctx = { repos: listRepos(ROOT), settings: { allowEdits: false } };
  assert.match(checkParams('ai-ask', { repo: 'kc-app-testing', task: 'fix it', allowEdits: true }, ctx).error, /off/);
  assert.equal(
    checkParams('ai-command', { repo: 'kc-app-testing', command: 'update-rules', args: '' }, ctx).params.allowEdits,
    true
  );
  assert.equal(
    checkParams(
      'ai-ask',
      { repo: 'kc-app-testing', task: 'fix it', allowEdits: true },
      { ...ctx, settings: { allowEdits: true } }
    ).params.allowEdits,
    true
  );
});

test('a tool list saved without spaces is repaired', () => {
  assert.equal(
    cleanTools(
      'Read, Bash(gitstatus:*),Bash(gitrev-parse:*),Bash(ghprview:*),Bash(ghapi:*),Bash(ghauthstatus:*),Bash(git diff:*)'
    ),
    'Read,Bash(git status:*),Bash(git rev-parse:*),Bash(gh pr view:*),Bash(gh api:*),Bash(gh auth status:*),Bash(git diff:*)'
  );
  assert.equal(cleanTools(''), '');
});

test('review focus and quick depth reach the prompt; reviews use the pr-reviewer agent as in the terminal', () => {
  const ctx = { repos: listRepos(ROOT) };
  const p = checkParams(
    'ai-command',
    {
      repo: 'kc-app-testing',
      command: 'pr-code-review',
      args: 'https://github.com/example-org-in/kc-app-testing/pull/22',
      focus: 'backend',
      depth: 'quick'
    },
    ctx
  ).params;
  assert.equal(p.focus, 'backend');
  assert.equal(
    checkParams('ai-ask', { repo: 'kc-app-testing', task: 'x y z', focus: 'evil' }, ctx).params.focus,
    'auto'
  );
  const sys = extraSystemPrompt('review', p, { instructions: {} });
  assert.match(sys, /backend \/ service code/);
  assert.match(sys, /Quick review/);
  assert.doesNotMatch(sys, /do not hand the work to the pr-reviewer/);
  assert.match(sys, /Stay in the repo you were started in/);
  assert.doesNotMatch(extraSystemPrompt('ask', { focus: 'backend' }, { instructions: {} }), /backend/);
  assert.match(
    extraSystemPrompt('review', { command: 'update-rules', allowEdits: true }, { instructions: {} }),
    /LOCAL rules, not into the kit files/
  );
  assert.match(
    extraSystemPrompt('review', { useLocal: false }, { instructions: {} }),
    /skip the overlays whose name starts with local-/
  );
});

test('reply options come only from what Claude offered', () => {
  assert.deepEqual(
    replyOptions(
      'Reply with one of:\n- yes all          → apply every proposal\n- reject 2         → never again\n- no               → change nothing'
    ),
    ['yes all', 'reject 2', 'no']
  );
  assert.deepEqual(replyOptions('Here is the review. Score 91.'), []);
});

test('My kit: rule scopes, and a removed file can be restored', () => {
  const env = {
    ...process.env,
    AI_KIT_USER_HOME: path.join(tmp, 'mykit-r8'),
    AI_KIT_HOME: path.join(tmp, 'mykit-r8', '.ai-kit')
  };
  const kit = { agents: [], commands: [] };
  const t = template('rule', { description: 'API style', body: '- Assert the status first.', scope: 'api' });
  assert.equal(ruleScopeOf(t), 'api');
  assert.equal(ruleScopeOf(withRuleScope(t, 'all')), 'all');
  assert.equal(ruleScopeOf(withRuleScope('# X\n\n- y', 'review')), 'review');
  assert.ok(saveCustom('rule', { name: 'api-style', text: t }, kit, env).ok);
  assert.ok(saveCustom('rule', { name: 'review-only', text: withRuleScope('# R\n\n- z', 'review') }, kit, env).ok);
  const s = { myRules: ['api-style', 'review-only'] };
  assert.match(rulesPrompt(s, env, 'tests').text, /api-style\.md \(only for API testing code\)/);
  assert.doesNotMatch(rulesPrompt(s, env, 'tests').text, /review-only/, 'a review rule stays out of test runs');
  assert.match(rulesPrompt(s, env, 'review').text, /review-only/);
  assert.ok(removeCustom('rule', 'api-style', env).ok);
  const gone = listCustom(kit, s, env).removed;
  assert.equal(gone[0].name, 'api-style');
  assert.ok(restoreCustom(gone[0].file, env).ok);
  assert.ok(listCustom(kit, s, env).rules.some((r) => r.name === 'api-style'));
  assert.match(restoreCustom('../../etc/passwd', env).error, /unknown/);
});

// ---------------------------------------------------------------------------------------------------------------
// Round 9: local rules, checklist catalog, progress tracking (sheets, test folders), queue, docs, feedback points
// ---------------------------------------------------------------------------------------------------------------
import {
  addLocalRule,
  checklistCatalog,
  exportLocalRules,
  parseRules,
  removeLocalRule,
  updateLocalRule
} from '../dashboard/rules.mjs';
import {
  applySheet,
  guessMapping,
  importSheet,
  listDocs,
  loadProgress,
  modulesFromTests,
  nextDue,
  normStatus,
  readCsv,
  readXlsx,
  refreshFromTests,
  rowsToModules,
  saveModule,
  saveQueueItem,
  dueWorkflows,
  markRan,
  syncFromTests,
  unzip
} from '../dashboard/tracker.mjs';
import { commentPriority, commentSource } from '../dashboard/github.mjs';
import zlib from 'node:zlib';

test('rules: tables with or without an id column, bullets; local rules add / edit / remove / export', () => {
  const md =
    '# T\n\n## Checklist\n\n| Id | Gate | Check | Flag when |\n|----|------|-------|-----------|\n| FE-1 | Mandatory | No secrets | Token in the bundle |\n\n## Laws\n\n| Law | Rule | Severity |\n|---|---|---|\n| Genuine | Can fail | High |\n\n- **U-1.1** Pages model screens.\n';
  const rows = parseRules(md);
  assert.deepEqual(
    rows.map((r) => r.id),
    ['FE-1', 'Laws·1', 'U-1.1']
  );
  assert.equal(rows[1].check, 'Genuine');
  assert.equal(rows[1].flag, 'Can fail');
  const env = { ...process.env, AI_KIT_HOME: path.join(tmp, 'r9-home'), CODE_REVIEW_LOCAL_RULES: '' };
  const a = addLocalRule(
    { lens: 'frontend', gate: 'Mandatory', check: 'Buttons have test ids', flag: 'A new button has no data-testid' },
    env
  );
  assert.equal(a.rule.id, 'LOC-FE-1');
  assert.match(fs.readFileSync(a.file, 'utf8'), /^---\nname: local-frontend\nappliesTo: \[frontend, frontend-react\]/);
  assert.match(
    addLocalRule({ lens: 'frontend', check: 'Buttons have test ids', flag: 'again again' }, env).error,
    /already/
  );
  assert.equal(
    addLocalRule({ lens: 'frontend', check: 'Second one here', flag: 'x is wrong here', replaces: 'FE-7' }, env).rule
      .id,
    'LOC-FE-2'
  );
  assert.match(addLocalRule({ lens: 'nope', check: 'abcde', flag: 'abcde' }, env).error, /applies/);
  assert.ok(
    updateLocalRule('LOC-FE-1', { gate: 'Optional', check: 'Buttons have test ids', flag: 'changed text' }, env).ok
  );
  assert.match(updateLocalRule('FE-1', { check: 'abcde', flag: 'abcde' }, env).error, /only your local rules/);
  const cat = checklistCatalog({ kit: KIT, env });
  const local = cat.sources.find((x) => x.group === 'local' && x.lens === 'frontend');
  assert.equal(local.rules.length, 2);
  assert.match(local.rules[1].flag, /^Replaces FE-7\./);
  assert.ok(
    cat.sources.some((x) => x.group === 'lens' && x.rules.length > 5),
    'the kit lenses are listed'
  );
  assert.ok(cat.steps.length >= 5, 'the review steps are listed');
  const out = exportLocalRules(path.join(tmp, 'r9-export-' + Date.now()), env);
  fs.mkdirSync(path.dirname(out.folder || path.join(tmp, 'x')), { recursive: true });
  assert.ok(
    out.ok &&
      fs.existsSync(path.join(out.folder, 'local-frontend.md')) &&
      fs.existsSync(path.join(out.folder, 'HOW-TO-ADD.md'))
  );
  assert.ok(removeLocalRule('LOC-FE-2', env).ok);
  assert.ok(fs.readdirSync(path.join(env.AI_KIT_HOME, 'local-rules', '.history')).length >= 1, 'old versions kept');
});

/** A minimal .xlsx (stored, not compressed) for the reader. */
function makeXlsx(rows) {
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const col = (i) => String.fromCharCode(65 + i);
  const sheet = `<worksheet><sheetData>${rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => (typeof c === 'number' ? `<c r="${col(ci)}${ri + 1}"><v>${c}</v></c>` : `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t>${esc(c)}</t></is></c>`)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const files = {
    'xl/workbook.xml': '<workbook xmlns:r="r"><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Target="worksheets/sheet1.xml" Id="rId1"/></Relationships>',
    'xl/worksheets/sheet1.xml': sheet
  };
  const locals = [];
  const central = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = zlib.deflateRawSync(Buffer.from(text));
    const n = Buffer.from(name);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt16LE(n.length, 26);
    locals.push(lh, n, data);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt16LE(n.length, 28);
    ch.writeUInt32LE(off, 42);
    central.push(ch, n);
    off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}

test('progress: Excel and CSV import with a guessed mapping, merge keeps comments, test folders', () => {
  const buf = makeXlsx([
    ['Project plan'],
    ['Module', 'Owner', 'Total TCs', 'Passed', 'Failed', 'Status', 'Due date'],
    ['Settings', 'Rahul', 25, 20, 3, 'In Progress', 46356],
    ['Fax', '', 12, 0, 0, 'Not started', '']
  ]);
  assert.equal(unzip(buf).size, 3);
  const sh = readXlsx(buf)[0];
  assert.equal(sh.name, 'Plan');
  const g = guessMapping(sh.rows);
  assert.equal(g.headerRow, 1);
  assert.deepEqual(
    [g.map.name, g.map.total, g.map.passed, g.map.failed, g.map.status, g.map.owner, g.map.due],
    [0, 2, 3, 4, 5, 1, 6]
  );
  const mods = rowsToModules(sh.rows, g);
  assert.deepEqual(
    mods.map((m) => [m.name, m.total, m.passed, m.failed, m.status, m.due]),
    [
      ['Settings', 25, 20, 3, 'In progress', '2026-11-30'],
      ['Fax', 12, 0, 0, 'Not started', '']
    ]
  );
  assert.deepEqual(readCsv('Module;Passed\n"A; b";3\n')[0].rows, [
    ['Module', 'Passed'],
    ['A; b', '3']
  ]);
  assert.deepEqual(['Not started', 'WIP', '100%', 'Merged', 'on hold', 'PR raised'].map(normStatus), [
    'Not started',
    'In progress',
    'Done',
    'Merged',
    'Blocked',
    'In review'
  ]);
  const env = { ...process.env, AI_KIT_HOME: path.join(tmp, 'r9-prog') };
  const imp = importSheet('Acme', { name: 'plan.xlsx', data: buf.toString('base64') }, env);
  assert.ok(imp.ok);
  assert.equal(applySheet('Acme', { sheetId: imp.sheet.id, headerRow: 1, map: g.map }, env).added, 2);
  const d = loadProgress('Acme', env);
  const set = d.modules.find((m) => m.name === 'Settings');
  saveModule('Acme', { id: set.id, status: 'Blocked' }, env);
  assert.match(saveModule('Acme', { name: 'Fax' }, env).error, /exists/);
  assert.match(saveModule('Acme', { name: 'X', total: 2, passed: 3 }, env).error, /more than the total/);
  assert.equal(
    applySheet('Acme', { sheetId: imp.sheet.id, headerRow: 1, map: g.map }, env).updated,
    2,
    'a second import updates'
  );
  assert.ok(importSheet('Acme', { name: 'x.xls', data: 'AAAA' }, env).error);
  // test folders + the last run
  const repo = path.join(tmp, 'r9-repo');
  fs.mkdirSync(path.join(repo, 'tests', 'settings'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.cursor', 'last-run'), { recursive: true });
  fs.writeFileSync(
    path.join(repo, 'tests', 'settings', 'a.spec.ts'),
    "test('one', () => {});\ntest.skip('two', () => {});\ntest.describe('g', () => {});\n"
  );
  fs.writeFileSync(
    path.join(repo, '.cursor', 'last-run', 'qa-history.jsonl'),
    JSON.stringify({
      at: '2026-12-09T10:00:00Z',
      passed: ['c::tests/settings/a.spec.ts::one'],
      failed: ['c::tests/settings/a.spec.ts::two'],
      flaky: []
    }) + '\n'
  );
  const t = modulesFromTests(repo);
  assert.deepEqual(
    t.modules.map((m) => [m.name, m.total, m.passed, m.failed]),
    [['settings', 2, 1, 1]]
  );
  // Recorded results (Run history) win when newer than the /qa triage run; flaky counts as blocked.
  const newer = modulesFromTests(repo, {
    settings: { passed: 0, failed: 1, flaky: 1, skipped: 0, at: '2026-12-10T08:00:00Z' }
  });
  assert.deepEqual(
    newer.modules.map((m) => [m.passed, m.failed, m.blocked, m.resultsFrom]),
    [[0, 1, 1, 'run-history']]
  );
  assert.deepEqual(newer.fromHistory, ['settings']);
  const older = modulesFromTests(repo, {
    settings: { passed: 2, failed: 0, flaky: 0, skipped: 0, at: '2026-12-01T08:00:00Z' }
  });
  assert.deepEqual(
    older.modules.map((m) => [m.passed, m.failed, m.resultsFrom]),
    [[1, 1, 'triage']],
    'an older recorded run does not replace a newer triage run'
  );
  const sy = syncFromTests('Acme', { name: 'r9-repo', path: repo }, env);
  assert.deepEqual(
    [sy.added, sy.updated],
    [0, 1],
    'the tests/settings folder updates the Settings module of the sheet'
  );
  const st = loadProgress('Acme', env).modules.find((m) => m.name === 'Settings');
  assert.deepEqual(
    [st.total, st.passed, st.failed, st.status, st.owner],
    [2, 1, 1, 'In progress', 'Rahul'],
    'counts from the run; the owner from the sheet stays'
  );

  // Run history modules no test folder has get their own row; the total is every TC a module is known to have.
  const rec = {
    settings: { passed: 3, failed: 1, flaky: 0, skipped: 0, total: 6, at: '2026-12-10T08:00:00Z' },
    api: { passed: 5, failed: 2, flaky: 1, skipped: 2, total: 10, at: '2026-12-10T09:00:00Z' }
  };
  const both = modulesFromTests(repo, rec);
  assert.deepEqual(
    both.modules.map((m) => [m.name, m.total, m.passed, m.failed, m.blocked, m.specFiles, m.resultsFrom]),
    [
      ['api', 10, 5, 2, 1, 0, 'run-history'],
      ['settings', 6, 3, 1, 0, 1, 'run-history']
    ]
  );
  assert.deepEqual(both.recordedOnly, ['api']);
  // Recorded results: only spec tests whose title starts with a TC ID count (not test() in comments or helper tests
  // without one; each TC ID once), so a fully passing recorded module is Done; TCs in the specs not recorded yet count.
  const tcRepo = path.join(tmp, 'r9-tc');
  fs.mkdirSync(path.join(tcRepo, 'tests', 'billing'), { recursive: true });
  fs.mkdirSync(path.join(tcRepo, 'tests', 'audit'), { recursive: true });
  fs.writeFileSync(
    path.join(tcRepo, 'tests', 'billing', 'a.spec.ts'),
    "test('TC-BIL-001 pays', () => {});\ntest('TC-BIL-002 refunds', () => {});\n// per test (`test('QA_x')`)\n  // test('TC-BIL-009 old', () => {});\ntest('SEED data for TC-BIL-001', () => {});\n"
  );
  fs.writeFileSync(
    path.join(tcRepo, 'tests', 'audit', 'a.spec.ts'),
    "test('TC-AUD-001 a', () => {});\ntest('TC-AUD-002 b', () => {});\ntest('TC-AUD-003 c', () => {});\ntest('TC-AUD-003 c, second account', () => {});\n"
  );
  const pat = '^\\s*([A-Z]{2,12}-(?:[A-Z]+-)?J?\\d+[A-Z]?)\\b';
  const green = modulesFromTests(tcRepo, {
    billing: { passed: 2, failed: 0, flaky: 0, skipped: 0, total: 2, tcIdPattern: pat, at: '2026-12-10T08:00:00Z' },
    audit: { passed: 1, failed: 0, flaky: 0, skipped: 0, total: 1, tcIdPattern: pat, at: '2026-12-10T08:00:00Z' }
  });
  assert.deepEqual(
    green.modules.map((m) => [m.name, m.total, m.passed, m.status]),
    [
      ['audit', 3, 1, 'In progress'],
      ['billing', 2, 2, 'Done']
    ]
  );
  assert.deepEqual(
    modulesFromTests(tcRepo).modules.map((m) => [m.name, m.total]),
    [
      ['audit', 4],
      ['billing', 6]
    ],
    'no recorded results: every test() as before (comments too)'
  );
  const noTests = path.join(tmp, 'r9-java');
  fs.mkdirSync(noTests, { recursive: true });
  assert.match(modulesFromTests(noTests).error, /no tests\/.*no Run history/);
  assert.deepEqual(
    modulesFromTests(noTests, { api: rec.api }).modules.map((m) => [m.name, m.total]),
    [['api', 10]],
    'no tests/ folder: Run history alone'
  );

  // Refresh (Module progress opening): results of modules read from test folders only; nothing added; the owner stays.
  const r9 = { name: 'r9-repo', path: repo };
  saveModule('Acme', { id: st.id, owner: 'Rahul', due: '2026-12-31' }, env);
  const before = loadProgress('Acme', env).modules.length;
  const rf = refreshFromTests('Acme', [r9, { name: 'other', path: noTests }], env, (x) =>
    x.name === 'r9-repo' ? rec : null
  );
  assert.deepEqual(rf.changed, ['Settings']);
  const st2 = loadProgress('Acme', env).modules.find((m) => m.name === 'Settings');
  assert.deepEqual(
    [st2.total, st2.passed, st2.failed, st2.resultsFrom, st2.owner, st2.due],
    [6, 3, 1, 'run-history', 'Rahul', '2026-12-31']
  );
  assert.equal(loadProgress('Acme', env).modules.length, before, 'the api module is not added by a refresh');
  assert.ok(loadProgress('Acme', env).refreshedAt);
  const stamp = fs.statSync(path.join(env.AI_KIT_HOME, 'tracker', 'acme.json')).mtimeMs;
  assert.deepEqual(refreshFromTests('Acme', [r9], env, () => rec).changed, [], 'nothing new: nothing changed');
  assert.equal(fs.statSync(path.join(env.AI_KIT_HOME, 'tracker', 'acme.json')).mtimeMs, stamp, 'and nothing written');
  // The sync button adds the recorded-only module.
  const sy2 = syncFromTests('Acme', r9, env, rec);
  assert.deepEqual([sy2.added, sy2.recordedOnly], [1, ['api']]);
  assert.equal(loadProgress('Acme', env).modules.find((m) => m.name === 'api').total, 10);
  // A recorded module and a folder that differ only in case are one module, named as the folder.
  const cased = modulesFromTests(repo, { Settings: rec.settings, API: rec.api });
  assert.deepEqual(
    cased.modules.map((m) => [m.name, m.total, m.resultsFrom]),
    [
      ['API', 10, 'run-history'],
      ['settings', 6, 'run-history']
    ]
  );
  assert.deepEqual(cased.recordedOnly, ['API']);
  // Importing the sheet again after the test folders: the sheet owns the results; the refresh leaves them alone.
  assert.equal(loadProgress('Acme', env).modules.find((m) => m.name === 'Settings').resultsFrom, 'run-history');
  applySheet('Acme', { sheetId: imp.sheet.id, headerRow: 1, map: g.map }, env);
  const fromSheet = loadProgress('Acme', env).modules.find((m) => m.name === 'Settings');
  assert.deepEqual([fromSheet.source, fromSheet.resultsFrom], ['sheet', '']);
  assert.equal(
    refreshFromTests('Acme', [r9], env, () => rec).changed.includes('Settings'),
    false,
    'the imported results stay'
  );
  assert.deepEqual(loadProgress('Acme', env).modules.find((m) => m.name === 'Settings').total, fromSheet.total);
});

test('queue: repeat moves the due date, workflows only kit scripts, due ones are found', () => {
  assert.equal(
    nextDue('2026-12-11T09:00:00Z', 'weekdays', Date.parse('2026-12-11T10:00:00Z')).slice(0, 10),
    '2026-12-14',
    'Friday → Monday'
  );
  assert.equal(nextDue('2026-12-10T09:00:00Z', 'none'), null);
  const env = { ...process.env, AI_KIT_HOME: path.join(tmp, 'r9-queue') };
  assert.match(
    saveQueueItem(
      { title: 'x', kind: 'workflow', due: '2026-12-01T09:00:00Z', workflow: { action: 'ai-review' } },
      { allowedActions: ['doctor'] },
      env
    ).error,
    /listed workflows/
  );
  const w = saveQueueItem(
    {
      title: 'Daily doctor',
      kind: 'workflow',
      due: '2026-12-01T09:00:00Z',
      repeat: 'daily',
      workflow: { action: 'doctor', repo: 'r' }
    },
    { allowedActions: ['doctor'] },
    env
  ).item;
  assert.deepEqual(
    dueWorkflows(env).map((x) => x.id),
    [w.id]
  );
  markRan(w.id, { job: 'j1' }, env);
  assert.equal(dueWorkflows(env).length, 0, 'moved to its next time');
  const t = saveQueueItem({ title: 'Weekly sync', due: '2026-12-01T09:00:00Z', repeat: 'weekly' }, {}, env).item;
  const done = saveQueueItem({ id: t.id, done: true }, {}, env).item;
  assert.equal(done.done, false, 'a repeating task comes back');
  assert.ok(Date.parse(done.due) > Date.now());
});

test('docs and feedback points: report list, priorities from the reviewer words', () => {
  const items = listDocs({ reportsDir: REPORTS, repos: [] });
  assert.ok(items.length > 0 && items.every((x) => x.source === 'reports' && !/scan\.json$|latest\.txt$/.test(x.name)));
  assert.equal(commentPriority('**Severity: High** SQL injection here', 'codeant'), 'High');
  assert.equal(commentPriority('nit: rename this', 'person'), 'Low');
  assert.equal(commentPriority('This will fail when the list is empty', 'person'), 'Medium');
  assert.equal(commentPriority('Looks fine to me', 'person'), 'Medium');
  assert.equal(commentPriority('Consider a shorter name', 'copilot'), 'Low');
  assert.equal(commentSource({ login: 'codeant-ai[bot]', type: 'Bot' }), 'codeant');
  assert.equal(commentSource({ login: 'priya-qa', type: 'User' }), 'person');
});

// ---------------------------------------------------------------------------------------------------------------
// Round 10: token counting with sub-agents, activity report, your own guardrails and eval cases, sheets, queue
// ---------------------------------------------------------------------------------------------------------------
import { activityReport, turnTokens, usageFile } from '../dashboard/server.mjs';
import {
  removeCustomGuardrail,
  saveCustomGuardrail,
  saveEvalCase,
  removeEvalCase,
  evalsView as evalsView10
} from '../dashboard/extras.mjs';
import { removeSheet, sheetForImport } from '../dashboard/tracker.mjs';

test('tokens of a turn include the sub-agents (modelUsage) when Claude Code reports them', () => {
  const ev = {
    usage: { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 1000, cache_creation_input_tokens: 50 },
    modelUsage: {
      'claude-opus': { inputTokens: 10, outputTokens: 100, cacheReadInputTokens: 1000, cacheCreationInputTokens: 50 },
      'claude-sonnet': { inputTokens: 5, outputTokens: 400, cacheReadInputTokens: 2000, cacheCreationInputTokens: 0 }
    }
  };
  const t = turnTokens(ev);
  assert.deepEqual([t.input, t.output, t.cacheRead, t.cacheWrite], [15, 500, 3000, 50]);
  assert.deepEqual(t.models, ['claude-opus', 'claude-sonnet']);
  assert.deepEqual(turnTokens({ usage: { input_tokens: 3, output_tokens: 4 } }), {
    input: 3,
    output: 4,
    cacheRead: 0,
    cacheWrite: 0,
    models: []
  });
});

test('activity report: AI runs and script runs, per day, task and model', () => {
  const env = { ...process.env, AI_KIT_HOME: path.join(tmp, 'r10-act') };
  fs.mkdirSync(env.AI_KIT_HOME, { recursive: true });
  const now = new Date().toISOString();
  fs.writeFileSync(
    usageFile(env),
    [
      {
        at: now,
        label: '/pr-code-review',
        ai: true,
        model: 'opus',
        input: 10,
        output: 90,
        cacheRead: 900,
        cacheWrite: 0,
        cost: 1.5,
        ms: 600000,
        ok: true
      },
      { at: now, label: 'Health check', ai: false, ms: 3000, ok: true },
      {
        at: now,
        label: '/pr-code-review',
        ai: true,
        model: 'sonnet',
        input: 5,
        output: 45,
        cacheRead: 0,
        cacheWrite: 0,
        cost: 0.5,
        ms: 300000,
        ok: false
      }
    ]
      .map((r) => JSON.stringify(r))
      .join('\n') + '\n'
  );
  const r = activityReport(30, env);
  assert.deepEqual(
    [r.total.runs, r.total.ai, r.total.failed, r.total.tokens, r.total.fresh, r.total.cost],
    [3, 2, 1, 1050, 150, 2]
  );
  assert.equal(r.byTask[0].key, '/pr-code-review');
  assert.equal(r.byTask[0].avgMs, 450000);
  assert.ok(r.byModel.some((m) => m.key === 'no AI (script)'));
  assert.equal(usageSummary(30, env).total.runs, 2, 'the Tokens page counts AI runs only');
});

test('your own guardrails and eval cases are saved on this machine', () => {
  const env = {
    ...process.env,
    AI_KIT_HOME: path.join(tmp, 'r10-gr'),
    AI_KIT_GUARDRAILS_CONFIG: '',
    AI_KIT_EVALS_DIR: ''
  };
  fs.mkdirSync(env.AI_KIT_HOME, { recursive: true });
  fs.writeFileSync(path.join(env.AI_KIT_HOME, 'guardrails.json'), JSON.stringify({ rules: { R1: 'ask' } }));
  const a = saveCustomGuardrail(
    { title: 'No npm publish', match: 'npm publish', plain: true, reason: 'CI publishes' },
    env
  );
  assert.equal(a.rule.id, 'U1');
  assert.equal(a.rule.match, 'npm publish');
  assert.equal(
    saveCustomGuardrail(
      { title: 'Prod fixtures', on: 'file', match: 'fixtures/prod/', tools: 'write', level: 'ask' },
      env
    ).rule.id,
    'U2'
  );
  assert.match(saveCustomGuardrail({ title: 'Bad', match: '(abc' }, env).error, /not a valid regular expression/);
  const saved = JSON.parse(fs.readFileSync(path.join(env.AI_KIT_HOME, 'guardrails.json'), 'utf8'));
  assert.equal(saved.rules.R1, 'ask', 'the other settings stay');
  assert.equal(guardrailsView(KIT, env).customRules.length, 2);
  assert.ok(removeCustomGuardrail('U1', env).ok);
  const c = saveEvalCase(
    {
      id: 'PR 22 list',
      prUrl: 'https://github.com/o/r/pull/22',
      expectMerge: 'DO NOT MERGE',
      expect: [{ file: 'tests/a.spec.ts', lines: '40-44', severity: 'High' }]
    },
    env
  );
  assert.equal(c.case.id, 'pr-22-list');
  assert.deepEqual(c.case.expect[0].lines, [40, 44]);
  assert.match(saveEvalCase({ id: 'x12', prUrl: 'nope' }, env).error, /PR link/);
  const v = evalsView10(KIT, env);
  assert.ok(v.cases.some((x) => x.id === 'pr-22-list' && x.local));
  assert.ok(removeEvalCase('pr-22-list', env).ok);
  assert.match(removeEvalCase('example', env).error, /only your own/);
});

test('an imported sheet can be opened again and removed; queue items carry a project', () => {
  const env = { ...process.env, AI_KIT_HOME: path.join(tmp, 'r10-sheet') };
  const imp = importSheet('P', { name: 'a.csv', data: Buffer.from('Module,Total\nA,3\n').toString('base64') }, env);
  assert.equal(sheetForImport('P', imp.sheet.id, env).sheet.sheets[0].guess.map.name, 0);
  assert.ok(removeSheet('P', imp.sheet.id, {}, env).ok);
  assert.equal(loadProgress('P', env).sheets.length, 0);
  assert.equal(
    saveQueueItem({ title: 'Release checklist', kind: 'checklist', project: 'example-org' }, {}, env).item.project,
    'example-org'
  );
});

// ----- Round 11: modules are tied to the file they came from; remove and start again ----------------------------
import { groupKey, removeGroup, resetProgress } from '../dashboard/tracker.mjs';
test('removing an imported file removes its modules; groups and reset', () => {
  const env = { ...process.env, AI_KIT_HOME: path.join(tmp, 'r11-prog') };
  const csv = (rows) => ({ name: 'plan.csv', data: Buffer.from(rows).toString('base64') });
  const a = importSheet('P', csv('Module,Total,Passed\nLogin,10,8\nSearch,5,5\n'), env);
  assert.equal(applySheet('P', { sheetId: a.sheet.id, map: { name: 0, total: 1, passed: 2 } }, env).added, 2);
  const b = importSheet(
    'P',
    { name: 'other.csv', data: Buffer.from('Module,Total\nBilling,4\n').toString('base64') },
    env
  );
  applySheet('P', { sheetId: b.sheet.id, map: { name: 0, total: 1 } }, env);
  saveModule('P', { name: 'Manual one' }, env);
  let d = loadProgress('P', env);
  assert.deepEqual([...new Set(d.modules.map(groupKey))].sort(), ['file:other.csv', 'file:plan.csv', 'manual']);
  // the same file again keeps its id, so its modules stay tied to it
  assert.equal(importSheet('P', csv('Module\nLogin\n'), env).sheet.id, a.sheet.id);
  const r = removeSheet('P', a.sheet.id, {}, env);
  assert.equal(r.removed, 2);
  d = loadProgress('P', env);
  assert.deepEqual(d.modules.map((m) => m.name).sort(), ['Billing', 'Manual one']);
  assert.equal(removeSheet('P', b.sheet.id, { keepModules: true }, env).removed, 0);
  assert.equal(loadProgress('P', env).modules.length, 2);
  assert.equal(removeGroup('P', 'file:other.csv', env).removed, 1);
  assert.equal(removeGroup('P', 'nope', env).error, 'unknown group');
  assert.ok(resetProgress('P', env).ok);
  d = loadProgress('P', env);
  assert.equal(d.modules.length + d.sheets.length, 0);
  assert.equal(d.log.length, 1);
  assert.ok(fs.existsSync(path.join(env.AI_KIT_HOME, 'tracker', 'p.json.bak')));
});

// ----- Round 12: saved answers; Browse never hangs on a slow folder ------------------------------------------------
import { clearSaved, listSaved, removeSaved, saveResult } from '../dashboard/saved.mjs';
test('saved answers: same key replaces, remove and clear (with a backup)', () => {
  const env = { ...process.env, AI_KIT_HOME: path.join(tmp, 'r12-saved') };
  assert.match(saveResult({ key: 'point:1', text: '   ' }, env).error, /nothing to save/);
  saveResult({ key: 'point:1', title: 'check', text: 'VERDICT: STALE' }, env);
  const b = saveResult({ key: 'point:1', title: 'check', text: 'VERDICT: VALID' }, env);
  saveResult({ title: 'other', text: 'a run result' }, env);
  assert.equal(listSaved(env).length, 2, 'the same point keeps one answer');
  assert.equal(listSaved(env).find((x) => x.key === 'point:1').text, 'VERDICT: VALID');
  assert.ok(removeSaved(b.item.id, env).ok);
  assert.equal(removeSaved('nope', env).error, 'not found');
  assert.ok(clearSaved(env).ok);
  assert.equal(listSaved(env).length, 0);
  assert.ok(fs.existsSync(path.join(env.AI_KIT_HOME, 'saved.json.bak')));
});
test('browse answers for a missing folder without throwing', async () => {
  assert.match((await browse(path.join(tmp, 'no-such-folder'))).error, /not found/);
  const r = await browse(tmp);
  assert.ok(Array.isArray(r.entries));
});

// ----- Round 13: run flow, re-review fallback, commands in sync -----------------------------------------------------
import { flowSummary, READ_SHELL, rereviewFallback, trackSteps } from '../dashboard/server.mjs';
import { commandSync } from '../dashboard/extras.mjs';
test('flow: steps with timings, sub-agent parents, blocked steps and a summary', () => {
  const job = { startedAt: new Date(1000).toISOString(), redact: (s) => s };
  trackSteps(job, { type: 'system', subtype: 'init' }, 3000);
  trackSteps(
    job,
    {
      type: 'assistant',
      message: {
        content: [
          { type: 'tool_use', id: 'a', name: 'Task', input: { subagent_type: 'pr-reviewer', description: 'review' } }
        ]
      }
    },
    4000
  );
  trackSteps(
    job,
    {
      type: 'assistant',
      parent_tool_use_id: 'a',
      message: { content: [{ type: 'tool_use', id: 'b', name: 'Read', input: { file_path: '/k/rules/ui.md' } }] }
    },
    5000
  );
  trackSteps(
    job,
    {
      type: 'user',
      parent_tool_use_id: 'a',
      message: { content: [{ type: 'tool_result', tool_use_id: 'b', content: 'ok' }] }
    },
    6000
  );
  trackSteps(
    job,
    {
      type: 'assistant',
      parent_tool_use_id: 'a',
      message: { content: [{ type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'rm -rf x' } }] }
    },
    6500
  );
  trackSteps(
    job,
    {
      type: 'user',
      parent_tool_use_id: 'a',
      message: {
        content: [
          { type: 'tool_result', tool_use_id: 'c', is_error: true, content: 'Permission to use Bash has been denied' }
        ]
      }
    },
    7000
  );
  trackSteps(
    job,
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: 'done' }] } },
    9000
  );
  trackSteps(
    job,
    { type: 'result', permission_denials: [{ tool_name: 'Write', tool_input: { file_path: '/r/x.json' } }] },
    10000
  );
  const s = flowSummary(job, 10000);
  assert.equal(job.flow.steps.find((x) => x.id === 'b').parent, 'a');
  assert.equal(s.startupMs, 2000);
  assert.equal(s.agents, 1);
  assert.equal(s.mdReads, 1);
  assert.equal(s.blocked, 2, 'one blocked step plus one denial');
  assert.equal(s.totalMs, 9000);
});
test('re-review without an earlier review of the PR runs the full review instead', () => {
  const repo = { name: 'kc-app-testing', path: path.join(tmp, 'no-repo') };
  const fb = rereviewFallback(
    'ai-rereview',
    { repo, prUrl: 'https://github.com/o/kc-app-testing/pull/987' },
    path.join(tmp, 'empty-reports')
  );
  assert.equal(fb.action, 'ai-review');
  assert.match(fb.note, /PR #987/);
  assert.equal(
    rereviewFallback('ai-command', { repo, command: 're-review', args: '#987' }, path.join(tmp, 'empty-reports')).params
      .command,
    'pr-code-review'
  );
  assert.equal(rereviewFallback('ai-review', { repo, prUrl: 'x' }, null), null);
  const dir = path.join(tmp, 'r13-reports', 'kc-app-testing', 'pr-5', 'run-1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'pr-5-run-1-findings.json'), JSON.stringify({ findings: [] }));
  assert.equal(
    rereviewFallback(
      'ai-rereview',
      { repo, prUrl: 'https://github.com/o/kc-app-testing/pull/5' },
      path.join(tmp, 'r13-reports')
    ),
    null
  );
});
test('dashboard runs may take plain read-only shell steps; commands in sync are compared without folder paths', () => {
  const s = resolveSettings({ root: ROOT, reports: REPORTS }, ENV);
  for (const t of READ_SHELL) assert.ok(toolsFor(s, false).split(',').includes(t));
  assert.ok(!READ_SHELL.some((t) => /rm|mv|cp|git|>/.test(t)));
  const kit = path.join(tmp, 'r13-kit');
  const home = path.join(tmp, 'r13-claude');
  fs.mkdirSync(path.join(kit, 'commands'), { recursive: true });
  fs.mkdirSync(path.join(home, 'commands'), { recursive: true });
  fs.writeFileSync(path.join(kit, 'commands', 'a.md'), 'Run node <ai-kit>/scripts/a.mjs now');
  fs.writeFileSync(path.join(home, 'commands', 'a.md'), 'Run node C:/Users/me/.ai-kit/scripts/a.mjs now');
  fs.writeFileSync(path.join(kit, 'commands', 'b.md'), 'new text');
  fs.writeFileSync(path.join(home, 'commands', 'b.md'), 'old text');
  fs.writeFileSync(path.join(kit, 'commands', 'c.md'), 'x');
  const r = commandSync({ kit, claudeHome: home });
  const st = Object.fromEntries(r.rows.map((x) => [x.name, x.status]));
  assert.deepEqual(st, { a: 'same', b: 'different', c: 'missing' });
});

// ----- Round 14: the PR's own repo, no repeat reviews, verdict worked out, live tokens ------------------------------
import { repeatedReview } from '../dashboard/server.mjs';
test('a PR is reviewed in its own repo, whatever repo was picked', () => {
  const ctx = { repos: listRepos(ROOT) };
  const p = checkParams(
    'ai-review',
    { repo: 'kc-api-testing', prUrl: 'https://github.com/example-org-in/kc-app-testing/pull/22' },
    ctx
  ).params;
  assert.equal(p.repo.name, 'kc-app-testing');
  assert.match(p.repoNote, /instead of kc-api-testing/);
  const c = checkParams(
    'ai-command',
    {
      repo: 'kc-api-testing',
      command: 'pr-code-review',
      args: 'https://github.com/example-org-in/kc-app-testing/pull/22'
    },
    ctx
  ).params;
  assert.equal(c.repo.name, 'kc-app-testing');
  assert.equal(
    checkParams(
      'ai-ask',
      { repo: 'kc-api-testing', task: 'look at https://github.com/example-org-in/kc-app-testing/pull/22' },
      ctx
    ).params.repo.name,
    'kc-api-testing',
    'only review commands move'
  );
});
test('the same PR on the same commit asks before reviewing again', () => {
  const repo = { name: 'rr-repo' };
  const dir = path.join(tmp, 'r14-reports', 'rr-repo', 'pr-3', 'run-1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'pr-3-run-1-findings.json'),
    JSON.stringify({ headCommit: '1fcd374e', mergeRecommendation: 'OK TO MERGE', score: { total: 88 }, findings: [] })
  );
  const reports = path.join(tmp, 'r14-reports');
  const same = repeatedReview(
    'ai-review',
    {
      repo,
      prUrl: 'https://github.com/o/rr-repo/pull/3',
      prContext: { sha: '1fcd374eb5f0e0e51d4d83db41a1a871ded076bb' }
    },
    reports
  );
  assert.match(same.message, /already reviewed on this commit/);
  assert.equal(same.review.score, 88);
  assert.equal(
    repeatedReview(
      'ai-review',
      { repo, prUrl: 'https://github.com/o/rr-repo/pull/3', prContext: { sha: 'abcdef1234' } },
      reports
    ),
    null
  );
  assert.equal(
    repeatedReview('ai-review', { repo, prUrl: 'https://github.com/o/rr-repo/pull/3' }, reports),
    null,
    'no commit known: no question'
  );
});
test('a findings file without verdict or score gets them from the findings, marked as worked out', () => {
  const dir = path.join(tmp, 'r14b', 'x-repo', 'pr-4', 'run-1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'pr-4-run-1-findings.json'),
    JSON.stringify({ findings: [{ severity: 'Medium' }, { severity: 'Medium' }, { severity: 'Low' }] })
  );
  const r = listReviews(path.join(tmp, 'r14b'))[0].latest;
  assert.equal(r.merge, 'OK TO MERGE');
  assert.equal(r.score, 100 - 6 - 1);
  assert.ok(r.derived);
  assert.ok(r.missing.includes('summary'));
});
test('flow counts tokens live, one reply once', () => {
  const job = { startedAt: new Date(0).toISOString() };
  const msg = (id, out) => ({
    type: 'assistant',
    message: { id, usage: { input_tokens: 10, output_tokens: out, cache_read_input_tokens: 100 }, content: [] }
  });
  trackSteps(job, msg('m1', 5), 1);
  trackSteps(job, msg('m1', 50), 2);
  trackSteps(job, msg('m2', 20), 3);
  const t = flowSummary(job, 4).tokens;
  assert.equal(t.output, 70);
  assert.equal(t.input, 20);
  assert.equal(t.total, 20 + 70 + 200);
  assert.equal(t.replies, 2);
});

// ----- Round 15: everything in Claude (inventory, edit with backup, on / off, new) -------------------------------
import { capabilities, frontmatter, inventory } from '../scripts/claude-inventory.mjs';
import { newClaudeItem, readClaudeItem, saveClaudeItem, toggleClaudeItem } from '../dashboard/claude-items.mjs';
test('inventory: sources, who can change it, tools, checks', () => {
  const ch = path.join(tmp, 'r15-claude');
  const repo = path.join(tmp, 'r15-repos', 'web');
  fs.mkdirSync(path.join(ch, 'commands'), { recursive: true });
  fs.mkdirSync(path.join(ch, 'skills', 'notes'), { recursive: true });
  fs.mkdirSync(path.join(ch, 'plugins', 'm', 'p', 'commands'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.claude', 'commands'), { recursive: true });
  fs.writeFileSync(
    path.join(ch, 'commands', 'standup.md'),
    '---\ndescription: Standup summary from the board\nallowed-tools: Read, Grep\n---\nx'
  );
  fs.writeFileSync(path.join(ch, 'commands', 'help.md'), '---\nallowed-tools: Read\n---\nx');
  fs.writeFileSync(
    path.join(ch, 'commands', 'lint.md'),
    '---\ndescription: Review only, never edits\nallowed-tools: Read, Write\n---\nx'
  );
  fs.writeFileSync(
    path.join(ch, 'skills', 'notes', 'SKILL.md'),
    '---\nname: notes\ndescription: Release notes\n---\nx'
  );
  fs.writeFileSync(path.join(ch, 'plugins', 'm', 'p', 'commands', 'deploy.md'), '---\ndescription: Deploy\n---\nx');
  fs.writeFileSync(path.join(repo, '.claude', 'commands', 'seed.md'), '---\ndescription: Seed the test data\n---\nx');
  const inv = inventory({ claudeHome: ch, kit: path.join(tmp, 'no-kit'), repos: [{ name: 'web', path: repo }] });
  const by = (n) => inv.items.find((x) => x.name === n && x.source !== 'builtin');
  assert.equal(by('standup').access, 'editable');
  assert.deepEqual(
    ['read', 'write', 'shell'].map((k) => by('standup').caps[k]),
    [true, false, false]
  );
  assert.equal(by('seed').access, 'ask-first');
  assert.equal(by('seed').repo, 'web');
  assert.equal(by('deploy').access, 'read-only');
  assert.equal(by('notes').type, 'skill');
  assert.ok(by('help').issues.some((i) => /no description/.test(i)));
  assert.ok(by('help').issues.some((i) => /replaces Claude Code's own \/help/.test(i)));
  assert.ok(by('lint').issues.some((i) => /says read-only but its tools can write/.test(i)));
  assert.ok(inv.items.some((x) => x.source === 'builtin' && x.name === 'compact'));
  assert.equal(capabilities('').inherits, true);
  assert.equal(frontmatter('---\ndescription: "a b"\n---').description, 'a b');
});
test('claude items: only your files change, with a backup; repo files need a yes; on / off; new', () => {
  const ch = path.join(tmp, 'r15b-claude');
  const repo = path.join(tmp, 'r15b-repos', 'web');
  fs.mkdirSync(path.join(ch, 'commands'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.claude', 'commands'), { recursive: true });
  const env = { ...process.env, CLAUDE_HOME: ch, AI_KIT_HOME: path.join(tmp, 'r15b-home') };
  const opts = { repos: [{ name: 'web', path: repo }], kit: path.join(tmp, 'no-kit') };
  const mine = path.join(ch, 'commands', 'standup.md');
  fs.writeFileSync(mine, '---\ndescription: Standup summary\n---\nold');
  const theirs = path.join(repo, '.claude', 'commands', 'seed.md');
  fs.writeFileSync(theirs, '---\ndescription: Seed data\n---\nold');
  assert.match(readClaudeItem(path.join(tmp, 'elsewhere.md'), opts, env).error, /not one of the listed/);
  assert.match(saveClaudeItem({ path: mine, text: 'no header' }, opts, env).error, /--- header/);
  const s = saveClaudeItem({ path: mine, text: '---\ndescription: Standup summary\n---\nnew' }, opts, env);
  assert.ok(s.ok && fs.existsSync(s.backup));
  assert.equal(fs.readFileSync(s.backup, 'utf8').endsWith('old'), true);
  assert.ok(saveClaudeItem({ path: theirs, text: '---\nd: x\n---\nnew' }, opts, env).needsConfirm);
  assert.ok(saveClaudeItem({ path: theirs, text: '---\nd: x\n---\nnew', confirmedRepo: true }, opts, env).ok);
  const off = toggleClaudeItem({ path: mine, on: false }, opts, env);
  assert.ok(off.path.endsWith('.md.disabled'));
  assert.ok(toggleClaudeItem({ path: off.path, on: true }, opts, env).path.endsWith('standup.md'));
  assert.match(
    newClaudeItem({ type: 'command', name: 'Bad Name', description: 'long enough text' }, env).error,
    /lower-case/
  );
  const n = newClaudeItem({ type: 'skill', name: 'release-notes', description: 'Release notes from merged PRs' }, env);
  assert.ok(fs.existsSync(n.path) && n.path.endsWith(path.join('release-notes', 'SKILL.md')));
  assert.match(
    newClaudeItem({ type: 'skill', name: 'release-notes', description: 'Release notes from merged PRs' }, env).error,
    /already exists/
  );
});

test('gh accounts: test one account, test a token, add another account (token checked first)', async () => {
  const { ghTestAccount, tokenWhoAmI, ghAddAccount } = await import('../dashboard/github.mjs');
  assert.equal((await ghTestAccount('bad name!')).ok, false);
  const okFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ login: 'other-user', name: 'Other' }),
    headers: { get: (h) => (h === 'x-oauth-scopes' ? 'repo, read:org' : null) }
  });
  const who = await tokenWhoAmI('ghp_x', okFetch);
  assert.deepEqual(
    [who.ok, who.login, who.tokenKind, who.scopes],
    [true, 'other-user', 'classic', ['repo', 'read:org']]
  );
  const bad = await tokenWhoAmI('ghp_x', async () => ({
    ok: false,
    status: 401,
    json: async () => ({}),
    headers: { get: () => null }
  }));
  assert.match(bad.message, /not accepted/);
  assert.match((await ghAddAccount('not-a-token')).error, /paste a GitHub token/);
  assert.match(
    (
      await ghAddAccount(`ghp_${'a'.repeat(36)}`, async () => ({
        ok: false,
        status: 401,
        json: async () => ({}),
        headers: { get: () => null }
      }))
    ).error,
    /not accepted/,
    'a broken token never reaches gh'
  );
});

test('folders: load more local folders, list their repos with GitHub info, hide (−) a local-only repo', async () => {
  const { allRepos, folderList } = await import('../dashboard/server.mjs');
  const { spawnSync } = await import('node:child_process');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-folders-'));
  const main = path.join(base, 'main');
  const extra = path.join(base, 'extra');
  const mk = (dir, remote) => {
    fs.mkdirSync(dir, { recursive: true });
    spawnSync('git', ['init', '-q', dir]);
    if (remote) spawnSync('git', ['-C', dir, 'remote', 'add', 'origin', remote]);
  };
  mk(path.join(main, 'app-one'), 'https://github.com/acme/app-one.git');
  mk(path.join(extra, 'web-two'), 'git@github.com:acme/web-two.git');
  mk(path.join(extra, 'local-three'));
  mk(path.join(base, 'single-repo'));
  fs.mkdirSync(path.join(extra, 'not-a-repo'));
  const settings = { root: main, folders: [extra, path.join(base, 'single-repo')], hiddenRepos: [] };
  assert.deepEqual(
    allRepos(settings).map((r) => r.name),
    ['app-one', 'local-three', 'single-repo', 'web-two']
  );
  const list = folderList(settings);
  assert.equal(list.length, 3);
  assert.equal(list[0].root, true);
  const two = list[1].repos.find((r) => r.name === 'web-two');
  assert.equal(two.github, 'acme/web-two');
  assert.equal(list[1].repos.find((r) => r.name === 'local-three').github, null);
  settings.hiddenRepos = [path.join(extra, 'local-three')];
  assert.ok(!allRepos(settings).some((r) => r.name === 'local-three'), 'a hidden repo leaves every list');
  assert.equal(
    folderList(settings)[1].repos.find((r) => r.name === 'local-three').hidden,
    true,
    'and can be restored from the folder list'
  );
  assert.ok(fs.existsSync(path.join(extra, 'local-three')), 'the files stay on disk');
});

test('folders: picking one folder narrows every repo list to it; a folder no longer loaded is ignored', async () => {
  const { allRepos, folderList } = await import('../dashboard/server.mjs');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-active-'));
  for (const d of ['main/a-repo', 'extra/b-repo']) fs.mkdirSync(path.join(base, d, '.git'), { recursive: true });
  const settings = {
    root: path.join(base, 'main'),
    folders: [path.join(base, 'extra')],
    hiddenRepos: [],
    activeFolder: path.join(base, 'extra')
  };
  assert.deepEqual(
    allRepos(settings).map((r) => r.name),
    ['b-repo']
  );
  assert.deepEqual(
    folderList(settings).map((f) => f.active),
    [false, true]
  );
  settings.activeFolder = path.join(base, 'gone');
  assert.deepEqual(
    allRepos(settings).map((r) => r.name),
    ['a-repo', 'b-repo']
  );
});

test('github access check: one read per repo and access; a pasted token is tested without saving; no token in the answer', async () => {
  const { accessMatrix } = await import('../dashboard/github.mjs');
  const { spawnSync } = await import('node:child_process');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-access-'));
  const mk = (name, remote) => {
    const dir = path.join(base, name);
    spawnSync('git', ['init', '-q', dir]);
    if (remote) spawnSync('git', ['-C', dir, 'remote', 'add', 'origin', remote]);
    return { name, path: dir };
  };
  const repos = [
    mk('open-repo', 'https://github.com/acme/open-repo.git'),
    mk('locked-repo', 'https://github.com/acme/locked-repo.git'),
    mk('local-repo')
  ];
  const res = (status, body) => ({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    headers: { get: () => null }
  });
  const fetchImpl = async (url) =>
    /\/user$/.test(url)
      ? res(200, { login: 'tester' })
      : /open-repo$/.test(url)
        ? res(200, { private: true, permissions: { push: false } })
        : res(404, { message: 'Not Found' });
  const token = `ghp_${'b'.repeat(36)}`;
  const r = await accessMatrix({ repos, envFile: path.join(base, 'none.env'), token, fetchImpl });
  assert.equal(r.accesses.length, 1);
  const a = r.accesses[0];
  assert.deepEqual([a.source, a.login, a.id], ['pasted', 'tester', null]);
  assert.equal(a.repos['open-repo'].ok, true);
  assert.equal(a.repos['locked-repo'].ok, false);
  assert.equal(a.repos['local-repo'].skipped, true);
  assert.ok(!JSON.stringify(r).includes(token), 'the token never leaves the server');
  const bad = await accessMatrix({
    repos,
    envFile: path.join(base, 'none.env'),
    token,
    fetchImpl: async () => res(401, {})
  });
  assert.match(bad.accesses[0].repos['open-repo'].reason, /not accepted/);
});

test('github diagnose: remote first, then the access in use, GitHub answer, membership; cause and fix steps', async () => {
  const { diagnoseRepo } = await import('../dashboard/github.mjs');
  const { spawnSync } = await import('node:child_process');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-diag-'));
  const repo = path.join(base, 'locked-repo');
  spawnSync('git', ['init', '-q', repo]);
  const envFile = path.join(base, 'integrations.env');
  fs.writeFileSync(envFile, `GITHUB_TOKEN=github_pat_${'c'.repeat(40)}\n`);
  const noRemote = await diagnoseRepo({ name: 'locked-repo', repoPath: repo, envFile, env: {} });
  assert.match(noRemote.cause, /no GitHub origin remote/);
  spawnSync('git', ['-C', repo, 'remote', 'add', 'origin', 'https://github.com/acme/locked-repo.git']);
  const res = (status, body = {}, hdr = {}) => ({
    ok: status < 400,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
    headers: { get: (k) => hdr[k.toLowerCase()] ?? null }
  });
  const fetchImpl = async (url) =>
    /\/user$/.test(url) ? res(200, { login: 'tester' }) : res(404, { message: 'Not Found' });
  const r = await diagnoseRepo({ name: 'locked-repo', repoPath: repo, envFile, env: {}, fetchImpl });
  assert.equal(r.steps[0].ok, true, 'the remote is fine');
  assert.match(r.cause, /fine-grained token was not made for acme/);
  assert.ok(r.fix.some((f) => /Resource owner: acme/.test(f)));
  assert.ok(!JSON.stringify(r).includes('github_pat_'), 'no token in the answer');
  const sso = await diagnoseRepo({
    name: 'locked-repo',
    repoPath: repo,
    envFile,
    env: {},
    fetchImpl: async (url) =>
      /\/user$/.test(url)
        ? res(200, { login: 'tester2' })
        : res(403, {}, { 'x-github-sso': 'required; url=https://github.com/orgs/acme/sso?authorization_request=1' })
  });
  assert.match(sso.cause, /single sign-on/);
});

test('github mcp: handshake test reads JSON or SSE; add writes Cursor / asks Claude Code; an existing server needs Replace', async () => {
  const { testGithubMcp } = await import('../dashboard/github.mjs');
  const { addGithubMcp } = await import('../dashboard/integrations.mjs');
  const sse = {
    ok: true,
    status: 200,
    text: async () =>
      'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"serverInfo":{"name":"github-mcp-server","version":"1.2"}}}\n\n'
  };
  assert.match((await testGithubMcp('t', async () => sse)).message, /github-mcp-server 1\.2/);
  assert.equal((await testGithubMcp('t', async () => ({ ok: false, status: 403, text: async () => '' }))).ok, false);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'aikit-mcp-'));
  const paths = { claudeJson: path.join(base, '.claude.json'), cursorMcp: path.join(base, '.cursor', 'mcp.json') };
  const calls = [];
  const run = (args) => {
    calls.push(args);
    if (args[1] === 'add-json') {
      fs.writeFileSync(paths.claudeJson, JSON.stringify({ mcpServers: { github: JSON.parse(args[3]) } }));
    }
    return { ok: true };
  };
  const r = addGithubMcp(
    paths,
    { url: 'https://api.githubcopilot.com/mcp/', token: 'tok123', tools: ['claude', 'cursor'] },
    run
  );
  assert.deepEqual(r.done, ['Claude Code', 'Cursor']);
  assert.equal(
    JSON.parse(fs.readFileSync(paths.cursorMcp, 'utf8')).mcpServers.github.headers.Authorization,
    'Bearer tok123'
  );
  assert.match(addGithubMcp(paths, { url: 'u', tools: ['claude'] }, run).error, /already has a server named github/);
  const again = addGithubMcp(paths, { url: 'u', tools: ['claude'], replace: true }, run);
  assert.ok(again.ok && calls.some((c) => c[1] === 'remove'), 'replace removes the old one first');
  assert.equal(
    JSON.parse(fs.readFileSync(paths.claudeJson, 'utf8')).mcpServers.github.headers,
    undefined,
    'sign-in: no token stored'
  );
});
