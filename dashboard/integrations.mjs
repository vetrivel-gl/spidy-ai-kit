/**
 * Integrations for the dashboard: REST tokens for GitHub / Jira / Confluence, the GitHub CLI login,
 * and on / off switches for MCP servers in Claude Code and Cursor.
 *
 * Tokens are stored where the kit already keeps them (scripts/setup-integrations.mjs):
 *   ~/.ai-kit/integrations.env          KEY=VALUE, mode 600, read by the kit's REST scripts
 *   ~/.ai-kit/integrations.config.json  REST / MCP / both per service
 * A token is never sent back to the page: only its last four characters.
 *
 * MCP servers:
 *   Claude Code  user and local scope from ~/.claude.json; changed only through `claude mcp remove` / `add-json`
 *   Cursor       ~/.cursor/mcp.json (backup before every change)
 *   Repo         <repo>/.mcp.json is shared in git: listed, never changed here
 * "Off" keeps the server's settings in ~/.ai-kit/mcp-parked.json (mode 600) so "On" can put it back as it was.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  basicAuth,
  githubApiBase,
  isAtlassianCloud,
  loadEnvFile,
  parseTransport
} from '../scripts/integration-lib.mjs';

// ---------------------------------------------------------------------------------------------------------------
// Paths (overridable for tests)
// ---------------------------------------------------------------------------------------------------------------

export function integrationPaths(env = process.env) {
  const home = env.AI_KIT_INTEGRATIONS_HOME || path.join(env.AI_KIT_USER_HOME || os.homedir(), '.ai-kit');
  const userHome = env.AI_KIT_USER_HOME || os.homedir();
  return {
    envFile: path.join(home, 'integrations.env'),
    configFile: path.join(home, 'integrations.config.json'),
    parkedFile: path.join(home, 'mcp-parked.json'),
    claudeJson: env.CLAUDE_CONFIG_DIR
      ? path.join(env.CLAUDE_CONFIG_DIR, '.claude.json')
      : path.join(userHome, '.claude.json'),
    cursorMcp: path.join(userHome, '.cursor', 'mcp.json')
  };
}

const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};

function writePrivate(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, text, { mode: 0o600 });
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    /* Windows */
  }
}

export const hint = (v) => (v ? (String(v).length > 8 ? `…${String(v).slice(-4)}` : '…set') : null);

// ---------------------------------------------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------------------------------------------

/** keys: every env key the service owns (removed on disconnect). */
export const SERVICES = {
  github: {
    label: 'GitHub',
    keys: ['GITHUB_TOKEN', 'GITHUB_PERSONAL_ACCESS_TOKEN', 'GH_TOKEN', 'GITHUB_API_URL', 'GITHUB_TRANSPORT'],
    used: 'PR reviews (diff, comments, CI), /ship, posting review comments',
    tokenHelp:
      'Fine-grained token for your repos: Contents, Pull requests and Metadata read-only. Add Pull requests write only if you post review comments.',
    tokenUrl: 'https://github.com/settings/personal-access-tokens/new'
  },
  jira: {
    label: 'Jira',
    keys: ['JIRA_HOST', 'JIRA_EMAIL', 'JIRA_TOKEN', 'ATLASSIAN_EMAIL', 'ATLASSIAN_API_TOKEN', 'JIRA_TRANSPORT'],
    used: '/qa <KEY>: read the ticket and its test cases',
    tokenHelp:
      'Jira Cloud: an Atlassian API token plus your login email. Jira Server / Data Center: a personal access token (no email).',
    tokenUrl: 'https://id.atlassian.com/manage-profile/security/api-tokens'
  },
  confluence: {
    label: 'Confluence',
    keys: ['CONFLUENCE_HOST', 'CONFLUENCE_TOKEN', 'CONFLUENCE_TRANSPORT'],
    used: 'Reading linked Confluence pages for a ticket',
    tokenHelp:
      'On Atlassian Cloud the Jira token and email also work for Confluence: leave the token empty to reuse it.',
    tokenUrl: 'https://id.atlassian.com/manage-profile/security/api-tokens'
  }
};

const TOKEN_RE = /^[A-Za-z0-9_\-.:=+/]{8,2048}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function cleanHost(v, { optional = false } = {}) {
  const s = String(v ?? '')
    .trim()
    .replace(/\/+$/, '');
  if (!s) return optional ? { value: '' } : { error: 'enter the address, like https://yourcompany.atlassian.net' };
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return { error: 'that address is not a valid URL' };
  }
  const local = ['127.0.0.1', 'localhost'].includes(u.hostname);
  if (u.protocol !== 'https:' && !local) {
    return { error: 'use an https:// address, so the token is not sent in clear text' };
  }
  if (u.username || u.password) return { error: 'put the token in the token field, not in the address' };
  return { value: `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, '')}` };
}

function cleanToken(v) {
  const s = String(v ?? '').trim();
  if (!s) return { value: '' };
  if (!TOKEN_RE.test(s)) return { error: 'the token has spaces or unexpected characters; paste it again' };
  return { value: s };
}

function readEnv(paths) {
  try {
    return loadEnvFile(paths.envFile);
  } catch {
    return {};
  }
}

function readTransport(paths) {
  const cfg = readJson(paths.configFile) || {};
  const env = readEnv(paths);
  const t = cfg.transport || {};
  return {
    github: parseTransport(env.GITHUB_TRANSPORT || t.github || 'both'),
    jira: parseTransport(env.JIRA_TRANSPORT || t.jira || 'both'),
    confluence: parseTransport(env.CONFLUENCE_TRANSPORT || t.confluence || 'both')
  };
}

/** What each service has saved, with secrets reduced to a hint. */
export function serviceStatus(paths) {
  const e = readEnv(paths);
  const transport = readTransport(paths);
  const ghToken = e.GITHUB_TOKEN || e.GH_TOKEN || e.GITHUB_PERSONAL_ACCESS_TOKEN || '';
  const jiraToken = e.JIRA_TOKEN || e.ATLASSIAN_API_TOKEN || '';
  const confHost = e.CONFLUENCE_HOST || (isAtlassianCloud(e.JIRA_HOST) ? e.JIRA_HOST : '');
  const confToken = e.CONFLUENCE_TOKEN || (isAtlassianCloud(confHost) ? jiraToken : '');
  return {
    github: {
      connected: !!ghToken,
      host: e.GITHUB_API_URL || 'https://api.github.com',
      token: hint(ghToken),
      transport: transport.github
    },
    jira: {
      connected: !!(e.JIRA_HOST && jiraToken),
      host: e.JIRA_HOST || '',
      email: e.JIRA_EMAIL || e.ATLASSIAN_EMAIL || '',
      token: hint(jiraToken),
      cloud: isAtlassianCloud(e.JIRA_HOST),
      transport: transport.jira
    },
    confluence: {
      connected: !!(confHost && confToken),
      host: confHost || '',
      token: hint(confToken),
      sharedToken: !e.CONFLUENCE_TOKEN && !!confToken,
      transport: transport.confluence
    }
  };
}

/** The values to test and save: what the form sent, with blanks filled from what is saved. */
export function resolveInput(service, input, paths) {
  const e = readEnv(paths);
  if (service === 'github') {
    const host = cleanHost(input.host, { optional: true });
    if (host.error) return host;
    const token = cleanToken(input.token);
    if (token.error) return token;
    const t = token.value || e.GITHUB_TOKEN || e.GH_TOKEN || '';
    if (!t) return { error: 'paste a GitHub token' };
    return { cfg: { token: t, api: githubApiBase(host.value || e.GITHUB_API_URL || '') } };
  }
  if (service === 'jira') {
    const host = cleanHost(input.host || e.JIRA_HOST);
    if (host.error) return host;
    const token = cleanToken(input.token);
    if (token.error) return token;
    const t = token.value || e.JIRA_TOKEN || e.ATLASSIAN_API_TOKEN || '';
    if (!t) return { error: 'paste a Jira token' };
    const email = String(input.email ?? e.JIRA_EMAIL ?? '').trim();
    const cloud = isAtlassianCloud(host.value);
    if (cloud && !EMAIL_RE.test(email)) return { error: 'Jira Cloud needs the email you sign in with' };
    if (email && !EMAIL_RE.test(email)) return { error: 'that email does not look right' };
    return { cfg: { host: host.value, email: cloud ? email : email || '', token: t, cloud } };
  }
  if (service === 'confluence') {
    const fallbackHost = isAtlassianCloud(e.JIRA_HOST) ? e.JIRA_HOST : '';
    const host = cleanHost(input.host || e.CONFLUENCE_HOST || fallbackHost);
    if (host.error) return host;
    const token = cleanToken(input.token);
    if (token.error) return token;
    const cloud = isAtlassianCloud(host.value);
    const t = token.value || e.CONFLUENCE_TOKEN || (cloud ? e.JIRA_TOKEN || e.ATLASSIAN_API_TOKEN : '') || '';
    if (!t) return { error: cloud ? 'connect Jira first, or paste a Confluence token' : 'paste a Confluence token' };
    const email = e.JIRA_EMAIL || e.ATLASSIAN_EMAIL || '';
    if (cloud && !email) return { error: 'Confluence Cloud uses the Jira email: connect Jira first' };
    return { cfg: { host: host.value, token: t, email, cloud, ownToken: !!token.value } };
  }
  return { error: 'unknown service' };
}

/** One small read-only call that proves the token works. Never returns the token. */
export async function testConnection(service, cfg, fetchImpl = fetch) {
  let url;
  const headers = { Accept: 'application/json', 'User-Agent': 'ai-kit-dashboard' };
  if (service === 'github') {
    url = `${cfg.api}/user`;
    headers.Authorization = `Bearer ${cfg.token}`;
    headers.Accept = 'application/vnd.github+json';
  } else if (service === 'jira') {
    url = `${cfg.host}${cfg.cloud ? '/rest/api/3/myself' : '/rest/api/2/myself'}`;
    headers.Authorization = cfg.cloud ? `Basic ${basicAuth(cfg.email, cfg.token)}` : `Bearer ${cfg.token}`;
  } else if (service === 'confluence') {
    url = `${cfg.host}${cfg.cloud ? '/wiki/rest/api/user/current' : '/rest/api/user/current'}`;
    headers.Authorization = cfg.cloud ? `Basic ${basicAuth(cfg.email, cfg.token)}` : `Bearer ${cfg.token}`;
  } else return { ok: false, message: 'unknown service' };
  try {
    const res = await fetchImpl(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15_000) });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    if (!res.ok) {
      const why =
        res.status === 401
          ? 'the token was not accepted'
          : res.status === 403
            ? 'the token has no access'
            : res.status === 404
              ? 'that address has no API here'
              : `the server answered ${res.status}`;
      return { ok: false, status: res.status, message: `Not connected: ${why}.` };
    }
    const account =
      body?.login || body?.displayName || body?.emailAddress || body?.username || body?.name || 'connected';
    const scopes = res.headers?.get?.('x-oauth-scopes');
    const out = { ok: true, status: res.status, account, message: `Connected as ${account}.` };
    if (service === 'github') {
      out.tokenKind = scopes !== null && scopes !== undefined ? 'classic' : 'fine-grained';
      if (scopes) {
        out.scopes = scopes;
        if (/\b(delete_repo|admin:org|admin:repo_hook|write:packages)\b/.test(scopes)) {
          out.warning = 'This token can do much more than the kit needs. A fine-grained, read-only token is safer.';
        }
      }
    }
    return out;
  } catch (e) {
    const m = e?.name === 'TimeoutError' ? 'no answer in 15 s (VPN or proxy?)' : e?.message || 'network error';
    return { ok: false, status: 0, message: `Not connected: ${m}.` };
  }
}

/** Update only the keys given (value null = remove), keep every other line of integrations.env. */
export function updateEnvFile(file, changes) {
  let lines = [];
  try {
    lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  } catch {
    lines = ['# Written by the AI kit (dashboard / setup-integrations.mjs). Do not commit this file.', ''];
  }
  const done = new Set();
  const out = [];
  for (const line of lines) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (m && Object.prototype.hasOwnProperty.call(changes, m[1])) {
      const v = changes[m[1]];
      if (v !== null && v !== undefined && v !== '' && !done.has(m[1])) out.push(`${m[1]}=${v}`);
      done.add(m[1]);
      continue;
    }
    out.push(line);
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  for (const [k, v] of Object.entries(changes)) {
    if (!done.has(k) && v !== null && v !== undefined && v !== '') out.push(`${k}=${v}`);
  }
  writePrivate(file, `${out.join('\n')}\n`);
}

function writeTransport(paths, service, transport) {
  const cfg = readJson(paths.configFile) || { version: 1, prefer: 'rest' };
  cfg.transport = { github: 'both', jira: 'both', confluence: 'both', ...(cfg.transport || {}), [service]: transport };
  cfg.notes = cfg.notes || 'REST when transport is rest/both; MCP when mcp/both (fallback after REST if both).';
  writePrivate(paths.configFile, `${JSON.stringify(cfg, null, 2)}\n`);
}

export function saveService(service, cfg, paths) {
  if (service === 'github') {
    updateEnvFile(paths.envFile, {
      GITHUB_TOKEN: cfg.token,
      GITHUB_PERSONAL_ACCESS_TOKEN: cfg.token,
      GH_TOKEN: cfg.token,
      GITHUB_API_URL: cfg.api
    });
  } else if (service === 'jira') {
    updateEnvFile(paths.envFile, {
      JIRA_HOST: cfg.host,
      JIRA_EMAIL: cfg.email || null,
      ATLASSIAN_EMAIL: cfg.email || null,
      JIRA_TOKEN: cfg.token,
      ATLASSIAN_API_TOKEN: cfg.token
    });
  } else if (service === 'confluence') {
    updateEnvFile(paths.envFile, { CONFLUENCE_HOST: cfg.host, CONFLUENCE_TOKEN: cfg.ownToken ? cfg.token : null });
  }
}

export function disconnectService(service, paths) {
  const def = SERVICES[service];
  if (!def) return false;
  updateEnvFile(
    paths.envFile,
    Object.fromEntries(def.keys.filter((k) => !k.endsWith('_TRANSPORT')).map((k) => [k, null]))
  );
  return true;
}

export function setTransport(service, transport, paths) {
  if (!SERVICES[service]) return { error: 'unknown service' };
  const t = String(transport || '').toLowerCase();
  if (!['rest', 'mcp', 'both'].includes(t)) return { error: 'choose rest, mcp or both' };
  writeTransport(paths, service, t);
  updateEnvFile(paths.envFile, { [`${service.toUpperCase()}_TRANSPORT`]: t });
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------------
// GitHub CLI
// ---------------------------------------------------------------------------------------------------------------

export function ghStatus() {
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['gh'], {
    encoding: 'utf8',
    windowsHide: true
  });
  if (which.status !== 0) return { installed: false };
  const r = spawnSync('gh', ['auth', 'status'], {
    encoding: 'utf8',
    timeout: 15_000,
    windowsHide: true,
    env: { ...process.env, GH_TOKEN: '', GITHUB_TOKEN: '' }
  });
  const text = `${r.stdout || ''}\n${r.stderr || ''}`;
  const acc = /Logged in to (\S+) (?:account|as) (\S+)/.exec(text);
  return {
    installed: true,
    loggedIn: r.status === 0 && !!acc,
    host: acc?.[1] || null,
    account: acc?.[2]?.replace(/[()]/g, '') || null
  };
}

/** gh auth login --with-token, the token on stdin (never on the command line). */
export function ghLoginWithSavedToken(paths) {
  const e = readEnv(paths);
  const token = e.GITHUB_TOKEN || e.GH_TOKEN;
  if (!token) return { error: 'connect GitHub with a token first' };
  const st = ghStatus();
  if (!st.installed) return { error: 'GitHub CLI (gh) is not installed' };
  const r = spawnSync('gh', ['auth', 'login', '--with-token'], {
    input: `${token}\n`,
    encoding: 'utf8',
    timeout: 30_000,
    windowsHide: true,
    env: { ...process.env, GH_TOKEN: '', GITHUB_TOKEN: '' }
  });
  if (r.status !== 0) {
    return {
      error: `gh did not accept the token: ${String(r.stderr || r.stdout || '')
        .trim()
        .slice(0, 300)}`
    };
  }
  return { ok: true, status: ghStatus() };
}

// ---------------------------------------------------------------------------------------------------------------
// MCP servers
// ---------------------------------------------------------------------------------------------------------------

const MCP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;
const SECRETISH = /(token|secret|key|password|authorization|bearer|pat)/i;

/** What the page may see of a server's settings: kind, where it points, whether it carries a secret. */
export function describeServer(cfg = {}) {
  const kind = cfg.url ? (cfg.type === 'sse' ? 'sse' : 'http') : cfg.command ? 'stdio' : cfg.type || 'unknown';
  let target = '';
  if (cfg.url) {
    try {
      target = new URL(cfg.url).host;
    } catch {
      target = 'url';
    }
  } else if (cfg.command) {
    const pkg = (cfg.args || []).find(
      (a) => /^@?[a-z0-9][\w.-]*(\/[\w.-]+)?(@[\w.-]+)?$/i.test(String(a)) && !String(a).startsWith('-')
    );
    target = [path.basename(String(cfg.command)), pkg].filter(Boolean).join(' ');
  }
  const blob = JSON.stringify({ headers: cfg.headers || {}, env: cfg.env || {} });
  const hasSecret =
    Object.keys({ ...(cfg.headers || {}), ...(cfg.env || {}) }).some((k) => SECRETISH.test(k)) ||
    /Bearer |Basic |gh[pousr]_|github_pat_/.test(blob);
  return { kind, target, hasSecret };
}

const idOf = (s) => [s.tool, s.scope, s.project || '', s.name].join('|');

function parked(paths) {
  const p = readJson(paths.parkedFile);
  return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
}

/** Every MCP server the page knows: on (in the tool's config) and off (parked by the dashboard). */
export function listMcp(paths, repos = []) {
  const out = [];
  const claude = readJson(paths.claudeJson) || {};
  for (const [name, cfg] of Object.entries(claude.mcpServers || {})) {
    out.push({ tool: 'claude', scope: 'user', name, on: true, ...describeServer(cfg) });
  }
  for (const [proj, data] of Object.entries(claude.projects || {})) {
    for (const [name, cfg] of Object.entries(data?.mcpServers || {})) {
      out.push({ tool: 'claude', scope: 'local', project: proj, name, on: true, ...describeServer(cfg) });
    }
  }
  const cursor = readJson(paths.cursorMcp) || {};
  for (const [name, cfg] of Object.entries(cursor.mcpServers || {})) {
    out.push({ tool: 'cursor', scope: 'user', name, on: true, ...describeServer(cfg) });
  }
  for (const r of repos) {
    const shared = readJson(path.join(r.path, '.mcp.json'));
    for (const [name, cfg] of Object.entries(shared?.mcpServers || {})) {
      out.push({
        tool: 'claude',
        scope: 'project',
        project: r.path,
        repo: r.name,
        name,
        on: true,
        readOnly: true,
        ...describeServer(cfg)
      });
    }
  }
  for (const p of Object.values(parked(paths))) {
    if (out.some((s) => idOf(s) === idOf(p))) continue;
    out.push({
      tool: p.tool,
      scope: p.scope,
      project: p.project,
      name: p.name,
      on: false,
      parkedAt: p.parkedAt,
      ...describeServer(p.config)
    });
  }
  return out.map((s) => ({ ...s, id: idOf(s), github: /github/i.test(`${s.name} ${s.target}`) }));
}

function findServer(paths, id) {
  const [tool, scope, project, name] = String(id || '').split('|');
  if (!['claude', 'cursor'].includes(tool) || !['user', 'local'].includes(scope) || !MCP_NAME_RE.test(name || '')) {
    return null;
  }
  if (scope === 'local' && !project) return null;
  return { tool, scope, project: project || '', name };
}

/** Turn a server off: keep its settings in the parked file, then remove it from the tool. */
export function mcpOff(paths, id, runClaude) {
  const s = findServer(paths, id);
  if (!s) return { error: 'unknown server' };
  let config;
  if (s.tool === 'claude') {
    const data = readJson(paths.claudeJson) || {};
    config = s.scope === 'user' ? data.mcpServers?.[s.name] : data.projects?.[s.project]?.mcpServers?.[s.name];
  } else {
    config = (readJson(paths.cursorMcp) || {}).mcpServers?.[s.name];
  }
  if (!config) return { error: 'that server is not on' };
  const p = parked(paths);
  p[idOf(s)] = { ...s, config, parkedAt: new Date().toISOString() };
  writePrivate(paths.parkedFile, `${JSON.stringify(p, null, 2)}\n`);
  if (s.tool === 'claude') {
    const r = runClaude(['mcp', 'remove', s.name, '-s', s.scope], s.scope === 'local' ? s.project : undefined);
    if (r.error) return { error: `Claude Code could not remove it: ${r.error}` };
    const still = readJson(paths.claudeJson) || {};
    const left = s.scope === 'user' ? still.mcpServers?.[s.name] : still.projects?.[s.project]?.mcpServers?.[s.name];
    if (left) return { error: 'Claude Code still lists the server; nothing was changed' };
  } else {
    const data = readJson(paths.cursorMcp) || {};
    if (fs.existsSync(paths.cursorMcp)) fs.copyFileSync(paths.cursorMcp, `${paths.cursorMcp}.bak.${Date.now()}`);
    delete data.mcpServers[s.name];
    writePrivate(paths.cursorMcp, `${JSON.stringify(data, null, 2)}\n`);
  }
  return {
    ok: true,
    restart:
      s.tool === 'claude'
        ? 'Start a new Claude Code session to use it.'
        : 'Reload Cursor (or its MCP settings) to apply.'
  };
}

/** Turn a parked server back on, with the settings it had. */
export function mcpOn(paths, id, runClaude) {
  const s = findServer(paths, id);
  if (!s) return { error: 'unknown server' };
  const p = parked(paths);
  const item = p[idOf(s)];
  if (!item) return { error: 'that server was not turned off here' };
  if (s.tool === 'claude') {
    const r = runClaude(
      ['mcp', 'add-json', s.name, JSON.stringify(item.config), '-s', s.scope],
      s.scope === 'local' ? s.project : undefined
    );
    if (r.error) return { error: `Claude Code could not add it: ${r.error}` };
    const now = readJson(paths.claudeJson) || {};
    const back = s.scope === 'user' ? now.mcpServers?.[s.name] : now.projects?.[s.project]?.mcpServers?.[s.name];
    if (!back) return { error: 'Claude Code did not add the server; its settings are still kept' };
  } else {
    const data = readJson(paths.cursorMcp) || { mcpServers: {} };
    if (fs.existsSync(paths.cursorMcp)) fs.copyFileSync(paths.cursorMcp, `${paths.cursorMcp}.bak.${Date.now()}`);
    data.mcpServers = { ...(data.mcpServers || {}), [s.name]: item.config };
    writePrivate(paths.cursorMcp, `${JSON.stringify(data, null, 2)}\n`);
  }
  delete p[idOf(s)];
  writePrivate(paths.parkedFile, `${JSON.stringify(p, null, 2)}\n`);
  return {
    ok: true,
    restart:
      s.tool === 'claude'
        ? 'Start a new Claude Code session to use it.'
        : 'Reload Cursor (or its MCP settings) to apply.'
  };
}

/**
 * Add GitHub's hosted MCP server as "github" (user level) to Claude Code and/or Cursor. With a token the server gets an
 * Authorization header (kept in that tool's own settings file on this computer, never in the kit or a repo); without
 * one (sign-in) the tool asks you to sign in to GitHub the first time.
 */
export function addGithubMcp(paths, { url, token = '', tools = ['claude'], replace = false }, runClaude) {
  const cfg = token ? { type: 'http', url, headers: { Authorization: `Bearer ${token}` } } : { type: 'http', url };
  const done = [];
  for (const tool of tools) {
    if (tool === 'claude') {
      const has = !!(readJson(paths.claudeJson) || {}).mcpServers?.github;
      if (has && !replace) {
        return { error: 'Claude Code already has a server named github. Tick "Replace" or turn it off first.', done };
      }
      if (has) {
        const r = runClaude(['mcp', 'remove', 'github', '-s', 'user']);
        if (r.error) return { error: `Claude Code could not remove the old server: ${r.error}`, done };
      }
      const r = runClaude(['mcp', 'add-json', 'github', JSON.stringify(cfg), '-s', 'user']);
      if (r.error) return { error: `Claude Code could not add it: ${r.error}`, done };
      if (!(readJson(paths.claudeJson) || {}).mcpServers?.github) {
        return { error: 'Claude Code did not add the server', done };
      }
      done.push('Claude Code');
    } else if (tool === 'cursor') {
      const data = readJson(paths.cursorMcp) || { mcpServers: {} };
      if (data.mcpServers?.github && !replace) {
        return { error: 'Cursor already has a server named github. Tick "Replace" or turn it off first.', done };
      }
      if (fs.existsSync(paths.cursorMcp)) fs.copyFileSync(paths.cursorMcp, `${paths.cursorMcp}.bak.${Date.now()}`);
      const { type, ...rest } = cfg;
      data.mcpServers = { ...(data.mcpServers || {}), github: rest };
      fs.mkdirSync(path.dirname(paths.cursorMcp), { recursive: true });
      writePrivate(paths.cursorMcp, `${JSON.stringify(data, null, 2)}\n`);
      done.push('Cursor');
    }
  }
  return { ok: true, done };
}

/** Environment for kit scripts started from the dashboard: saved tokens fill in what the shell does not have. */
export function integrationEnv(paths, base = process.env) {
  const e = readEnv(paths);
  const out = { ...base };
  for (const [k, v] of Object.entries(e)) if (!out[k] && v) out[k] = v;
  return out;
}
