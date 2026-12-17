/**
 * GitHub for the dashboard: pull requests of the local repos, one PR's people and history, and who opens,
 * merges and reviews. REST GET only. The token is the one saved in Connections, else the shell's, else `gh`.
 * Answers are kept for a few minutes so moving between screens does not call GitHub again.
 */
import { spawnSync } from 'node:child_process';
import { githubApiBase, loadEnvFile } from '../scripts/integration-lib.mjs';

const cache = new Map();
const MINUTES = 60_000;

function cached(key, ttl, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.value;
  const value = fn();
  cache.set(key, { at: Date.now(), value });
  // A failed call is not kept: the next visit tries again.
  Promise.resolve(value).catch(() => cache.delete(key));
  return value;
}

export function clearGithubCache() {
  cache.clear();
}

/** owner / repo / API base from the repo's origin remote. Null when it is not on GitHub. */
export function remoteOf(repoPath, savedApi = '') {
  const r = spawnSync('git', ['-C', repoPath, 'remote', 'get-url', 'origin'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10_000
  });
  const url = String(r.stdout || '').trim();
  const m = /^(?:git@([^:]+):|https?:\/\/(?:[^@/]+@)?([^/]+)\/)([^/]+)\/(.+?)(?:\.git)?\/?$/.exec(url);
  if (!m) return null;
  const host = (m[1] || m[2] || '').toLowerCase();
  if (!/github/.test(host) && !savedApi) return null;
  return {
    owner: m[3],
    repo: m[4],
    host,
    api: host === 'github.com' ? 'https://api.github.com' : githubApiBase(savedApi || `https://${host}`)
  };
}

const HINT = {
  saved: 'Change or disconnect the GitHub token on the Connections page.',
  GH_TOKEN:
    'GH_TOKEN is set in your environment variables and overrides your gh login. Remove it (Windows: Start → "Edit environment variables for your account"), then restart the terminal and the dashboard.',
  GITHUB_TOKEN:
    'GITHUB_TOKEN is set in your environment variables. Remove or renew it (Windows: Start → "Edit environment variables for your account"), then restart the terminal and the dashboard.',
  gh: 'Run gh auth login (or gh auth refresh) in a terminal.'
};

/** The gh login's own token, read with the env tokens switched off (gh prefers GH_TOKEN over its login). */
const NO_ENV_TOKENS = { GH_TOKEN: '', GITHUB_TOKEN: '', GH_ENTERPRISE_TOKEN: '' };

function ghLoginToken(user = null) {
  const args = ['auth', 'token'];
  if (user) args.push('--hostname', 'github.com', '--user', user);
  const r = spawnSync('gh', args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10_000,
    env: { ...process.env, ...NO_ENV_TOKENS }
  });
  const tok = String(r.stdout || '').trim();
  return r.status === 0 && tok ? tok : '';
}

/** Every account gh is logged in with (gh auth status), which one is active. Env tokens are switched off. */
export function ghAccounts() {
  const r = spawnSync('gh', ['auth', 'status'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15_000,
    env: { ...process.env, ...NO_ENV_TOKENS }
  });
  if (r.error) return { installed: false, accounts: [] };
  return { installed: true, accounts: parseGhStatus(`${r.stdout || ''}\n${r.stderr || ''}`) };
}

/** The accounts in `gh auth status` output. */
export function parseGhStatus(text) {
  const accounts = [];
  let cur = null;
  for (const line of text.split(/\r?\n/)) {
    const m = /Logged in to (\S+) (?:account|as) (\S+)/.exec(line);
    if (m) {
      cur = { host: m[1], user: m[2].replace(/[()]/g, ''), active: false };
      accounts.push(cur);
      continue;
    }
    const a = /Active account:\s*(true|false)/i.exec(line);
    if (a && cur) cur.active = a[1].toLowerCase() === 'true';
  }
  // Older gh has no "Active account" line: the only account is the active one.
  if (accounts.length === 1 && !/Active account/i.test(text)) accounts[0].active = true;
  return accounts;
}

/** gh auth switch: make another logged-in account the active one. */
export function ghSwitch(user, host = 'github.com') {
  if (!/^[A-Za-z0-9-]{1,39}$/.test(String(user || ''))) return { error: 'not a GitHub user name' };
  const r = spawnSync('gh', ['auth', 'switch', '--hostname', host, '--user', user], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20_000,
    env: { ...process.env, ...NO_ENV_TOKENS }
  });
  if (r.error) return { error: 'GitHub CLI (gh) is not installed' };
  if (r.status !== 0) {
    return {
      error: String(r.stderr || r.stdout || 'gh auth switch failed')
        .trim()
        .slice(0, 300)
    };
  }
  cache.clear();
  return { ok: true };
}

/**
 * Test one gh account without switching: reads that account's own token (gh auth token --user) and asks GitHub
 * who it is. The token never leaves this process and is never printed.
 */
export async function ghTestAccount(user, fetchImpl = fetch) {
  if (!/^[A-Za-z0-9-]{1,39}$/.test(String(user || ''))) return { ok: false, message: 'not a GitHub user name' };
  const token = ghLoginToken(user);
  if (!token) {
    return { ok: false, user, message: `gh has no usable token for ${user}: run gh auth refresh --user ${user}` };
  }
  return { user, ...(await tokenWhoAmI(token, fetchImpl)) };
}

/** GET /user with a token: the login it belongs to, its kind and scopes. */
export async function tokenWhoAmI(token, fetchImpl = fetch) {
  try {
    const res = await fetchImpl('https://api.github.com/user', {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'ai-kit-dashboard'
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) {
      const why =
        res.status === 401
          ? 'the token was not accepted (expired or revoked)'
          : res.status === 403
            ? 'the token has no access (SSO not authorised?)'
            : `GitHub answered ${res.status}`;
      return { ok: false, status: res.status, message: `Not working: ${why}.` };
    }
    const body = await res.json().catch(() => ({}));
    const scopes = res.headers?.get?.('x-oauth-scopes');
    return {
      ok: true,
      login: body.login || null,
      name: body.name || null,
      tokenKind: scopes !== null && scopes !== undefined ? 'classic' : 'fine-grained',
      scopes: scopes
        ? scopes
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean)
        : [],
      message: `Works: GitHub says this is ${body.login || 'an account'}.`
    };
  } catch (e) {
    return {
      ok: false,
      message: `Could not reach GitHub (${e.name === 'TimeoutError' ? 'no answer in 15 s' : 'network'}). Check VPN or proxy.`
    };
  }
}

/**
 * Add another account to gh (or log the same one in again): the token is tested first, then given to
 * `gh auth login --with-token` on stdin. gh makes the new account the active one; the old one stays and can be
 * switched back with gh auth switch.
 */
export async function ghAddAccount(token, fetchImpl = fetch) {
  const t = String(token || '').trim();
  if (!/^(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})$/.test(t)) {
    return { error: 'paste a GitHub token (starts with ghp_ or github_pat_)' };
  }
  const who = await tokenWhoAmI(t, fetchImpl);
  if (!who.ok) return { error: who.message };
  const r = spawnSync('gh', ['auth', 'login', '--hostname', 'github.com', '--with-token'], {
    input: `${t}\n`,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
    env: { ...process.env, ...NO_ENV_TOKENS }
  });
  if (r.error) return { error: 'GitHub CLI (gh) is not installed' };
  if (r.status !== 0) {
    return {
      error: `gh did not accept the token: ${String(r.stderr || r.stdout || '')
        .trim()
        .slice(0, 300)}`
    };
  }
  cache.clear();
  return { ok: true, login: who.login, gh: ghAccounts() };
}

// Which GitHub access kit commands should try first: 'auto', 'saved' or 'gh:<user>' (Settings).
let preference = 'auto';
export function setGithubPreference(p) {
  const v = String(p || 'auto');
  preference = v === 'saved' || /^gh:[A-Za-z0-9-]{1,39}$/.test(v) ? v : 'auto';
  cache.clear();
}
export const githubPreference = () => preference;

async function checkToken(api, token, fetchImpl) {
  try {
    const res = await fetchImpl(`${api}/user`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'ai-kit-dashboard'
      },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000)
    });
    if (!res.ok) return { ok: false, status: res.status };
    let body = {};
    try {
      body = await res.json();
    } catch {
      body = {};
    }
    return { ok: true, login: body?.login || null };
  } catch (e) {
    // No answer: ask gh instead (it follows the proxy). Still no answer: not proof the token is bad, keep it as a fallback.
    const g = viaGh(api, '/user', token);
    if (g.body) return { ok: true, login: g.body.login || null };
    if (g.status === 401) return { ok: false, status: 401 };
    return { ok: null, error: e.message };
  }
}

/**
 * The GitHub token to use, and where it came from. Every token this machine offers is tried in turn — the one saved
 * in Connections, GH_TOKEN, GITHUB_TOKEN, the gh login — and the first that GitHub accepts wins. Tokens it rejects
 * are reported (by source, never by value) so the page can say which one is expired.
 */
export function githubToken(envFile, env = process.env, fetchImpl = fetch) {
  let saved = {};
  try {
    saved = loadEnvFile(envFile);
  } catch {
    saved = {};
  }
  const api = githubApiBase(saved.GITHUB_API_URL || env.GITHUB_API_URL || '');
  let candidates = [
    {
      source: 'saved',
      label: 'the token saved in Connections',
      token: saved.GITHUB_TOKEN || saved.GH_TOKEN || saved.GITHUB_PERSONAL_ACCESS_TOKEN
    },
    { source: 'GH_TOKEN', label: 'the GH_TOKEN environment variable', token: env.GH_TOKEN },
    { source: 'GITHUB_TOKEN', label: 'the GITHUB_TOKEN environment variable', token: env.GITHUB_TOKEN },
    { source: 'gh', label: 'your gh login', token: null }
  ];
  // The account picked in "GitHub access" goes first; the rest stay as fallbacks.
  if (preference === 'saved') candidates = [candidates[0], ...candidates.slice(1)];
  else if (preference.startsWith('gh:')) {
    const user = preference.slice(3);
    candidates = [{ source: 'gh', user, label: `gh account ${user}`, token: null }, ...candidates];
  }
  const key = `auth:${preference}:${candidates.map((c) => (c.token ? c.token.slice(-6) : '-')).join(',')}`;
  return cached(key, 10 * MINUTES, async () => {
    const problems = [];
    let fallback = null;
    const seen = new Set();
    for (const c of candidates) {
      const token = c.source === 'gh' ? ghLoginToken(c.user || null) : c.token;
      if (!token || seen.has(token)) continue;
      seen.add(token);
      const r = await checkToken(api, token, fetchImpl);
      if (r.ok) {
        return { token, source: c.source, label: c.label, login: r.login, api: saved.GITHUB_API_URL || '', problems };
      }
      if (r.ok === null) {
        fallback = fallback || {
          token,
          source: c.source,
          label: c.label,
          login: null,
          api: saved.GITHUB_API_URL || '',
          problems,
          unverified: true
        };
      } else problems.push({ source: c.source, label: c.label, status: r.status, hint: HINT[c.source] });
    }
    return (
      fallback || {
        token: '',
        source: 'none',
        label: 'no working token',
        login: null,
        api: saved.GITHUB_API_URL || '',
        problems
      }
    );
  });
}

/** What the page may know about GitHub auth: the source and account, never a token. */
export async function githubAuthInfo(envFile, env = process.env, fetchImpl = fetch) {
  const t = await githubToken(envFile, env, fetchImpl);
  return {
    source: t.source,
    label: t.label,
    login: t.login,
    unverified: !!t.unverified,
    problems: t.problems,
    ok: !!t.token
  };
}

/**
 * The same GET through the gh CLI. Node's own fetch ignores the system proxy, so on an office network or VPN it can
 * fail where gh (which follows HTTPS_PROXY and the system settings) works. Token on the environment, never the command line.
 */
export function viaGh(api, p, token) {
  const host = /^https:\/\/api\.github\.com/i.test(api) ? null : new URL(api).host;
  const args = ['api', '-H', 'Accept: application/vnd.github+json', p.replace(/^\//, '')];
  if (host) args.splice(1, 0, '--hostname', host);
  const r = spawnSync('gh', args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
    maxBuffer: 20 * 1024 * 1024,
    env: { ...process.env, GH_TOKEN: token, GITHUB_TOKEN: '', ...(host ? { GH_ENTERPRISE_TOKEN: token } : {}) }
  });
  if (r.error) return { error: r.error.code === 'ENOENT' ? 'nogh' : r.error.message };
  if (r.status !== 0) {
    const m = /HTTP (\d{3})/.exec(r.stderr || '');
    return {
      status: m ? Number(m[1]) : 0,
      error: String(r.stderr || '')
        .trim()
        .slice(0, 200)
    };
  }
  try {
    return { body: JSON.parse(r.stdout || 'null') };
  } catch {
    return { error: 'gh gave an answer that is not JSON' };
  }
}

const NET_HINT = 'could not reach GitHub from this computer (network, VPN or proxy)';

async function call(api, p, token, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(`${api}${p}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'ai-kit-dashboard',
        'X-GitHub-Api-Version': '2022-11-28'
      },
      redirect: 'error',
      signal: AbortSignal.timeout(20_000)
    });
  } catch (e) {
    // No answer at all: try the same request through gh, which uses the proxy settings.
    const g = viaGh(api, p, token);
    if (g.body !== undefined) return g.body;
    if (g.status) throw new Error(accessReason(g.status, g.error));
    throw new Error(
      `${NET_HINT}${g.error === 'nogh' ? '. Installing GitHub CLI (gh) lets the dashboard go through the proxy' : ''}`
    );
  }
  if (!res.ok) {
    const left = res.headers?.get?.('x-ratelimit-remaining');
    let msg = '';
    try {
      msg = String((await res.json())?.message || '');
    } catch {
      msg = '';
    }
    throw new Error(accessReason(res.status, msg, left, res.headers?.get?.('x-github-sso')));
  }
  return res.json();
}

/** Why GitHub refused, in words a person can act on. */
export function accessReason(status, message = '', rateLeft = null, sso = null) {
  const m = String(message || '');
  if (status === 401) return 'the GitHub token was not accepted (expired or wrong)';
  if (status === 403 && (sso || /SAML|SSO/i.test(m))) {
    return 'the organisation uses SSO: on GitHub open Settings → Developer settings → your token → Configure SSO → Authorize for the organisation';
  }
  if (status === 403 && rateLeft === '0') return 'GitHub rate limit reached; try again in a few minutes';
  if (status === 403 && /fine-grained|not been approved|pending|policy/i.test(m)) {
    return 'the organisation has not approved this fine-grained token yet (an org owner approves it under Settings → Personal access tokens → Pending requests)';
  }
  if (status === 403) {
    return `the token has no permission here${m ? ` (${m})` : ''}: give it Contents and Pull requests read access`;
  }
  if (status === 404) {
    return 'the token cannot see this repo: for a fine-grained token set Resource owner = the organisation and include this repo under Repository access (or use your gh login)';
  }
  return `GitHub answered ${status}${m ? `: ${m}` : ''}`;
}

/** Can the chosen access see each repo? One GET /repos/<owner>/<repo> each. */
export async function checkRepoAccess({ repos, envFile, fetchImpl = fetch }) {
  const tok = await githubToken(envFile, process.env, fetchImpl);
  if (!tok.token) return { error: 'no working GitHub access', auth: { label: tok.label, problems: tok.problems } };
  const out = [];
  await Promise.all(
    repos.map(async (r) => {
      const rem = remoteOf(r.path, tok.api);
      if (!rem) {
        return out.push({ repo: r.name, ok: false, skipped: true, reason: 'no GitHub origin remote in this clone' });
      }
      try {
        const d = await call(rem.api, `/repos/${rem.owner}/${rem.repo}`, tok.token, fetchImpl);
        out.push({
          repo: r.name,
          full: `${rem.owner}/${rem.repo}`,
          ok: true,
          private: !!d.private,
          canPush: !!d.permissions?.push
        });
      } catch (e) {
        out.push({ repo: r.name, full: `${rem.owner}/${rem.repo}`, ok: false, reason: e.message });
      }
    })
  );
  return {
    auth: { label: tok.label, login: tok.login, source: tok.source },
    repos: out.sort((a, b) => a.repo.localeCompare(b.repo))
  };
}

/**
 * Which GitHub access can see which repo. Every access on this machine is tried (the token saved in Connections,
 * GH_TOKEN, GITHUB_TOKEN, each gh account), or only the one in use (current), or only a pasted token that is not
 * saved. One read per repo and access. Tokens never leave the server: the answer carries labels and logins only.
 */
export async function accessMatrix({
  repos,
  envFile,
  token = '',
  current = false,
  env = process.env,
  fetchImpl = fetch
}) {
  let saved = {};
  try {
    saved = loadEnvFile(envFile);
  } catch {
    saved = {};
  }
  const savedApi = saved.GITHUB_API_URL || '';
  const api = githubApiBase(savedApi || env.GITHUB_API_URL || '');
  let cands;
  if (token) {
    cands = [{ id: null, source: 'pasted', label: 'the pasted token (not saved)', token: String(token).trim() }];
  } else if (current) {
    const t = await githubToken(envFile, env, fetchImpl);
    cands = t.token
      ? [{ id: t.source === 'saved' ? 'saved' : null, source: t.source, label: t.label, token: t.token }]
      : [];
  } else {
    cands = [
      {
        id: 'saved',
        source: 'saved',
        label: 'the token saved in Connections',
        token: saved.GITHUB_TOKEN || saved.GH_TOKEN || saved.GITHUB_PERSONAL_ACCESS_TOKEN
      },
      { id: null, source: 'GH_TOKEN', label: 'the GH_TOKEN environment variable', token: env.GH_TOKEN },
      { id: null, source: 'GITHUB_TOKEN', label: 'the GITHUB_TOKEN environment variable', token: env.GITHUB_TOKEN },
      ...ghAccounts().accounts.map((a) => ({
        id: `gh:${a.user}`,
        source: 'gh',
        label: `gh account ${a.user}`,
        token: ghLoginToken(a.user)
      }))
    ];
  }
  const seen = new Set();
  cands = cands.filter((c) => c.token && !seen.has(c.token) && seen.add(c.token));
  const list = repos.map((r) => ({ name: r.name, rem: remoteOf(r.path, savedApi) }));
  const accesses = await Promise.all(
    cands.map(async (c) => {
      const who = await checkToken(api, c.token, fetchImpl);
      const out = {
        id: c.id,
        source: c.source,
        label: c.label,
        login: who.login || null,
        works: who.ok !== false,
        repos: {}
      };
      if (who.ok === false) {
        const reason =
          who.status === 401 ? 'token not accepted (expired or revoked)' : `token refused (HTTP ${who.status})`;
        for (const r of list) {
          out.repos[r.name] = r.rem
            ? { ok: false, reason }
            : { ok: false, skipped: true, reason: 'no GitHub origin remote in this clone' };
        }
        return out;
      }
      await Promise.all(
        list.map(async (r) => {
          if (!r.rem) {
            return (out.repos[r.name] = { ok: false, skipped: true, reason: 'no GitHub origin remote in this clone' });
          }
          try {
            const d = await call(r.rem.api, `/repos/${r.rem.owner}/${r.rem.repo}`, c.token, fetchImpl);
            out.repos[r.name] = { ok: true, private: !!d.private, canPush: !!d.permissions?.push };
          } catch (e) {
            out.repos[r.name] = { ok: false, reason: e.message };
          }
        })
      );
      return out;
    })
  );
  const onGh = list.filter((r) => r.rem);
  const best = accesses
    .filter((a) => a.id)
    .map((a) => ({ id: a.id, label: a.label, n: onGh.filter((r) => a.repos[r.name]?.ok).length }))
    .sort((x, y) => y.n - x.n)[0];
  return {
    repos: list.map((r) => ({ name: r.name, full: r.rem ? `${r.rem.owner}/${r.rem.repo}` : null })),
    accesses,
    best: best && best.n ? { ...best, of: onGh.length } : null,
    preference
  };
}

/**
 * Why the kit cannot see one repo, step by step: the git remote, the access in use (login, token kind, scopes),
 * GitHub's answer for the repo (SSO header included), organisation membership, and which other access on this
 * machine can see it. Ends with the likely cause and the steps to fix it. No token is returned.
 */
export async function diagnoseRepo({ name, repoPath, envFile, env = process.env, fetchImpl = fetch }) {
  const steps = [];
  const add = (step, ok, detail) => steps.push({ step, ok, detail });
  const rv = spawnSync('git', ['-C', repoPath, 'remote', '-v'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10_000
  });
  const remotes = String(rv.stdout || '').trim();
  const rem = remoteOf(repoPath);
  if (!rem) {
    add(
      'Git remote',
      false,
      remotes ? `origin is not a GitHub address: ${remotes.split(/\r?\n/)[0]}` : 'this clone has no origin remote'
    );
    return {
      name,
      remotes,
      steps,
      cause: 'The repo has no GitHub origin remote',
      fix: [
        'In the repo folder run: git remote -v',
        'Set it: git remote set-url origin https://github.com/<org>/<repo>.git (or git remote add origin … when there is none)',
        'Press Retry.'
      ]
    };
  }
  add(
    'Git remote',
    true,
    `origin → ${rem.owner}/${rem.repo} on ${rem.host}. The remote is right; branches do not affect access.`
  );
  const tok = await githubToken(envFile, env, fetchImpl);
  if (!tok.token) {
    add('GitHub access', false, 'no working token and no gh login');
    return {
      name,
      repo: `${rem.owner}/${rem.repo}`,
      remotes,
      steps,
      cause: 'No working GitHub access on this machine',
      fix: ['Paste a token (Paste a token tab) or run gh auth login in a terminal.', 'Press Retry.']
    };
  }
  const who = await tokenWhoAmI(tok.token, fetchImpl);
  add(
    'Access in use',
    !!who.ok,
    `${tok.label}${who.login ? ` · login ${who.login}` : ''}${who.tokenKind ? ` · ${who.tokenKind} token` : ''}${who.scopes?.length ? ` · scopes: ${who.scopes.join(', ')}` : ''}${who.ok ? '' : ` · ${who.message || 'not accepted'}`}`
  );
  const h = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${tok.token}`,
    'User-Agent': 'ai-kit-dashboard'
  };
  let status = 0;
  let sso = '';
  try {
    const res = await fetchImpl(`${rem.api}/repos/${rem.owner}/${rem.repo}`, {
      headers: h,
      redirect: 'error',
      signal: AbortSignal.timeout(15_000)
    });
    ({ status } = res);
    sso = res.headers?.get?.('x-github-sso') || '';
  } catch (e) {
    add('Read the repo', false, `no answer from GitHub (${e.message})`);
  }
  if (status) {
    add(
      'Read the repo',
      status === 200,
      status === 200
        ? 'the access in use can see it'
        : `GitHub answered HTTP ${status}${status === 404 ? ' (GitHub says "not found" when a token is not allowed to see a private repo)' : ''}${sso ? ' · SSO required' : ''}`
    );
  }
  let member = null;
  if (who.login && status !== 200) {
    try {
      const m = await fetchImpl(`${rem.api}/orgs/${rem.owner}/members/${who.login}`, {
        headers: h,
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000)
      });
      member = m.status === 204 ? true : m.status === 404 ? false : null;
    } catch {
      member = null;
    }
    add(
      'Organisation member',
      member !== false,
      member === true
        ? `${who.login} is a member of ${rem.owner}`
        : member === false
          ? `${who.login} is not a member of ${rem.owner} that this token can see`
          : 'could not tell'
    );
  }
  const mx = await accessMatrix({ repos: [{ name, path: repoPath }], envFile, env, fetchImpl });
  const works = mx.accesses.filter((a) => a.repos[name]?.ok);
  add(
    'Other access on this machine',
    works.length > 0,
    works.length
      ? `can see it: ${works.map((w) => `${w.label}${w.login ? ` (${w.login})` : ''}`).join(', ')}`
      : 'none of the saved token, GH_TOKEN, GITHUB_TOKEN or gh accounts can see it'
  );
  const ssoUrl = (/url=(\S+)/.exec(sso) || [])[1] || '';
  let cause;
  let fix;
  if (status === 200) {
    cause = 'No problem now: the access in use can see this repo';
    fix = ['Press Retry or Check the access in use.'];
  } else if (status === 401 || who.ok === false) {
    cause = 'The token in use is expired or revoked';
    fix = ['Create a new token, paste it here, press Test this token, then Save and use.'];
  } else if (sso) {
    cause = `${rem.owner} uses single sign-on (SSO) and this token is not authorized for it`;
    fix = [
      ssoUrl
        ? `Open ${ssoUrl} and authorize the token.`
        : `github.com → Settings → Developer settings → Tokens → Configure SSO → Authorize ${rem.owner}.`,
      'Press Retry.'
    ];
  } else if (who.tokenKind === 'fine-grained') {
    cause = `The fine-grained token was not made for ${rem.owner}, does not list ${rem.repo}, or ${rem.owner} has not approved it yet`;
    fix = [
      'github.com → Settings → Developer settings → Fine-grained tokens → Generate new token.',
      `Resource owner: ${rem.owner} (not your own account).`,
      `Repository access: Only select repositories → ${rem.repo} and your other repos.`,
      'Permissions → Repository: Contents Read, Metadata Read, Pull requests Read (Read and write to post review comments).',
      `If ${rem.owner} asks for approval, wait until an organisation owner approves it (the token shows "pending").`,
      'Paste it here → Test this token → Save and use.'
    ];
  } else if (who.tokenKind === 'classic' && !(who.scopes || []).includes('repo')) {
    cause = 'The classic token has no "repo" scope, so it cannot see private repos';
    fix = ['github.com/settings/tokens → the token → tick repo (and read:org) → Update.', 'Press Retry.'];
  } else if (member === false) {
    cause = `${who.login} has no access to ${rem.owner}/${rem.repo}`;
    fix = [
      `Ask a ${rem.owner} admin to add ${who.login} to the repo or a team that has it.`,
      'Or use an account that already has access.'
    ];
  } else {
    cause = `${who.login || 'This account'} cannot see ${rem.owner}/${rem.repo}`;
    fix = [
      'Open the repo in a browser while logged in as that account: if GitHub shows 404 there too, ask for access.',
      'Otherwise make a new token for the organisation (Paste a token tab).'
    ];
  }
  if (status !== 200 && works.length) {
    fix.unshift(
      `Quickest fix: use ${works[0].label}${works[0].login ? ` (${works[0].login})` : ''}, it can see this repo.`
    );
  }
  return {
    name,
    repo: `${rem.owner}/${rem.repo}`,
    remotes,
    steps,
    cause,
    fix,
    use: works.find((w) => w.id)?.id || null,
    useLabel: works.find((w) => w.id)?.label || null
  };
}

// GitHub's own hosted MCP server.
export const GITHUB_MCP_URL = 'https://api.githubcopilot.com/mcp/';

/** The token of one access ('saved' or 'gh:<user>'). Server side only: never sent to the page. */
export function accessToken(id, envFile) {
  if (id === 'saved') {
    let saved = {};
    try {
      saved = loadEnvFile(envFile);
    } catch {
      saved = {};
    }
    return saved.GITHUB_TOKEN || saved.GH_TOKEN || saved.GITHUB_PERSONAL_ACCESS_TOKEN || '';
  }
  const m = /^gh:([A-Za-z0-9-]{1,39})$/.exec(String(id || ''));
  return m ? ghLoginToken(m[1]) : '';
}

/** Does GitHub's MCP server accept this access? One MCP "initialize" call, nothing else. */
export async function testGithubMcp(token, fetchImpl = fetch, url = GITHUB_MCP_URL) {
  try {
    const res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'ai-kit-dashboard'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'ai-kit-dashboard', version: '1' }
        }
      }),
      signal: AbortSignal.timeout(20_000)
    });
    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        message: 'GitHub MCP did not accept this access (401: expired, revoked, or the token type is not allowed)'
      };
    }
    if (res.status === 403) {
      return {
        ok: false,
        status: 403,
        message:
          'GitHub MCP refused this access (403): the organisation may block MCP / Copilot access for tokens, or SSO is needed'
      };
    }
    if (!res.ok) return { ok: false, status: res.status, message: `GitHub MCP answered HTTP ${res.status}` };
    const text = await res.text();
    let body = null;
    try {
      body = JSON.parse(text.trim().startsWith('{') ? text : (/^data:\s*(\{.*\})\s*$/m.exec(text) || [])[1] || 'null');
    } catch {
      body = null;
    }
    const name = body?.result?.serverInfo?.name || 'github';
    return {
      ok: true,
      message: `GitHub MCP answered (${name}${body?.result?.serverInfo?.version ? ` ${body.result.serverInfo.version}` : ''})`
    };
  } catch (e) {
    return {
      ok: null,
      message: `no answer from GitHub MCP (${e.message}). On a VPN or proxy this test can fail while Claude Code still connects.`
    };
  }
}

const login = (u) => u?.login || 'unknown';
const isBot = (u) => /\[bot\]$/i.test(u?.login || '') || u?.type === 'Bot';

function shapePr(repo, p) {
  return {
    repo,
    number: p.number,
    title: p.title,
    author: login(p.user),
    bot: isBot(p.user),
    state: p.merged_at ? 'merged' : p.state,
    draft: !!p.draft,
    created: p.created_at,
    updated: p.updated_at,
    closed: p.closed_at,
    merged: p.merged_at,
    url: p.html_url,
    head: p.head?.ref,
    sha: typeof p.head?.sha === 'string' ? p.head.sha.slice(0, 40) : null,
    base: p.base?.ref,
    reviewers: (p.requested_reviewers || []).map(login),
    labels: (p.labels || []).map((l) => l.name).slice(0, 6)
  };
}

/** Pull requests of every local repo that lives on GitHub. state: open | closed | all. */
export async function listPRs({ repos, state = 'open', envFile, fetchImpl = fetch }) {
  const tok = await githubToken(envFile, process.env, fetchImpl);
  if (!tok.token) {
    return {
      error: tok.problems.length
        ? `No working GitHub token: ${tok.problems.map((p) => `${p.label} was rejected (${p.status})`).join('; ')}. ${tok.problems[0].hint}`
        : 'Connect GitHub first (Connections), or log in with gh auth login.',
      items: [],
      repos: []
    };
  }
  const st = ['open', 'closed', 'all'].includes(state) ? state : 'open';
  const out = [];
  const status = [];
  await Promise.all(
    repos.map(async (r) => {
      const rem = remoteOf(r.path, tok.api);
      if (!rem) return status.push({ repo: r.name, skipped: 'not a GitHub repo' });
      try {
        const list = await cached(`prs:${rem.owner}/${rem.repo}:${st}`, 3 * MINUTES, () =>
          call(
            rem.api,
            `/repos/${rem.owner}/${rem.repo}/pulls?state=${st}&per_page=50&sort=updated&direction=desc`,
            tok.token,
            fetchImpl
          )
        );
        for (const p of list) out.push({ ...shapePr(r.name, p), owner: rem.owner, ghRepo: rem.repo });
        status.push({ repo: r.name, owner: rem.owner, count: list.length });
      } catch (e) {
        status.push({ repo: r.name, error: e.message });
      }
    })
  );
  out.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
  return {
    items: out,
    repos: status.sort((a, b) => a.repo.localeCompare(b.repo)),
    source: tok.label,
    login: tok.login,
    problems: tok.problems
  };
}

/** One PR: size, commits, last committer, every reviewer's latest decision. */
export async function prDetails({ repoPath, repoName, number, envFile, fetchImpl = fetch }) {
  const tok = await githubToken(envFile, process.env, fetchImpl);
  if (!tok.token) return { error: 'Connect GitHub first (Connections).' };
  const rem = remoteOf(repoPath, tok.api);
  if (!rem) return { error: 'not a GitHub repo' };
  const base = `/repos/${rem.owner}/${rem.repo}/pulls/${number}`;
  return cached(`pr:${rem.owner}/${rem.repo}#${number}`, 2 * MINUTES, async () => {
    const [p, reviews, commits] = await Promise.all([
      call(rem.api, base, tok.token, fetchImpl),
      call(rem.api, `${base}/reviews?per_page=100`, tok.token, fetchImpl),
      call(rem.api, `${base}/commits?per_page=100`, tok.token, fetchImpl)
    ]);
    const latest = new Map();
    for (const rv of reviews) {
      if (!rv.user || rv.state === 'PENDING') continue;
      const prev = latest.get(rv.user.login);
      // A comment after an approval does not undo the approval.
      if (!prev || rv.state !== 'COMMENTED' || prev.state === 'COMMENTED') {
        latest.set(rv.user.login, { user: rv.user.login, state: rv.state, at: rv.submitted_at, bot: isBot(rv.user) });
      }
    }
    const last = commits[commits.length - 1];
    const committers = [...new Set(commits.map((c) => c.author?.login || c.commit?.author?.name).filter(Boolean))];
    return {
      ...shapePr(repoName, p),
      commits: p.commits,
      additions: p.additions,
      deletions: p.deletions,
      changedFiles: p.changed_files,
      mergedBy: p.merged_by ? login(p.merged_by) : null,
      mergeable: p.mergeable_state || null,
      lastCommit: last
        ? {
            sha: last.sha.slice(0, 8),
            author: last.author?.login || last.commit?.author?.name || 'unknown',
            date: last.commit?.committer?.date || last.commit?.author?.date,
            message: String(last.commit?.message || '')
              .split('\n')[0]
              .slice(0, 160)
          }
        : null,
      committers,
      reviews: [...latest.values()].sort((a, b) => String(a.at).localeCompare(String(b.at))),
      approvedBy: [...latest.values()].filter((r) => r.state === 'APPROVED').map((r) => r.user),
      changesRequestedBy: [...latest.values()].filter((r) => r.state === 'CHANGES_REQUESTED').map((r) => r.user)
    };
  });
}

/** Who opens, merges and reviews: the last 100 PRs per repo, reviews of the newest 25 of them. */
export async function people({ repos, days = 90, envFile, fetchImpl = fetch }) {
  const tok = await githubToken(envFile, process.env, fetchImpl);
  if (!tok.token) return { error: 'Connect GitHub first (Connections).' };
  const since = Date.now() - Math.max(1, Math.min(365, Number(days) || 90)) * 86_400_000;
  const week = Date.now() - 7 * 86_400_000;
  return cached(`people:${days}:${repos.map((r) => r.name).join(',')}`, 10 * MINUTES, async () => {
    const authors = new Map();
    const reviewers = new Map();
    const perRepo = [];
    let scanned = 0;
    const bump = (map, who, k, n = 1) => {
      const o = map.get(who) || {
        who,
        opened: 0,
        open: 0,
        merged: 0,
        closed: 0,
        reviews: 0,
        approvals: 0,
        changes: 0,
        week: 0,
        repos: new Set()
      };
      o[k] += n;
      map.set(who, o);
      return o;
    };
    for (const r of repos) {
      const rem = remoteOf(r.path, tok.api);
      if (!rem) continue;
      let list = [];
      try {
        list = await call(
          rem.api,
          `/repos/${rem.owner}/${rem.repo}/pulls?state=all&per_page=100&sort=created&direction=desc`,
          tok.token,
          fetchImpl
        );
      } catch (e) {
        perRepo.push({ repo: r.name, error: e.message });
        continue;
      }
      const recent = list.filter((p) => Date.parse(p.created_at) >= since && !isBot(p.user));
      scanned += recent.length;
      perRepo.push({
        repo: r.name,
        prs: recent.length,
        merged: recent.filter((p) => p.merged_at).length,
        open: recent.filter((p) => p.state === 'open').length,
        week: recent.filter((p) => Date.parse(p.created_at) >= week).length
      });
      for (const p of recent) {
        const a = bump(authors, login(p.user), 'opened');
        a.repos.add(r.name);
        if (Date.parse(p.created_at) >= week) a.week++;
        if (p.merged_at) a.merged++;
        else if (p.state === 'open') a.open++;
        else a.closed++;
      }
      // Reviews: a few PRs at a time, newest first.
      const pick = recent.slice(0, 25);
      for (let i = 0; i < pick.length; i += 5) {
        const batch = await Promise.all(
          pick
            .slice(i, i + 5)
            .map((p) =>
              call(
                rem.api,
                `/repos/${rem.owner}/${rem.repo}/pulls/${p.number}/reviews?per_page=100`,
                tok.token,
                fetchImpl
              ).catch(() => [])
            )
        );
        batch.forEach((rvs, j) => {
          const seen = new Set();
          for (const rv of rvs) {
            if (!rv.user || isBot(rv.user) || rv.user.login === login(pick[i + j].user)) continue;
            const o = bump(reviewers, rv.user.login, 'reviews', seen.has(rv.user.login) ? 0 : 1);
            if (!seen.has(rv.user.login) && Date.parse(rv.submitted_at || 0) >= week) o.week++;
            seen.add(rv.user.login);
            o.repos.add(r.name);
            if (rv.state === 'APPROVED') o.approvals++;
            if (rv.state === 'CHANGES_REQUESTED') o.changes++;
          }
        });
      }
    }
    const flat = (m) => [...m.values()].map((o) => ({ ...o, repos: [...o.repos] }));
    return {
      days: Number(days) || 90,
      scanned,
      authors: flat(authors).sort((a, b) => b.opened - a.opened),
      reviewers: flat(reviewers).sort((a, b) => b.reviews - a.reviews),
      repos: perRepo,
      note: 'Based on the newest 100 PRs of each repo; reviews from the newest 25. Bots are left out.'
    };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Feedback points: every review comment on a PR (people and review bots), with a priority read from its words
// ---------------------------------------------------------------------------------------------------------------

const SOURCES = [
  ['codeant', /codeant/i],
  ['copilot', /copilot/i],
  ['coderabbit', /coderabbit/i],
  ['sonar', /sonar/i],
  ['codacy', /codacy/i],
  ['github-actions', /github-actions/i]
];
export function commentSource(user) {
  const l = login(user);
  for (const [name, re] of SOURCES) if (re.test(l)) return name;
  return isBot(user) ? 'bot' : 'person';
}

/** High / Medium / Low from the words a reviewer used (labels like "Critical", "nit", 🔴 …); people default to Medium. */
export function commentPriority(body, source = 'person') {
  const t = String(body || '');
  if (
    /\b(critical|blocker|blocking|security|vulnerab\w*|injection|leak\w*|data loss|severity:\s*(critical|high)|high severity|p0|p1)\b|🔴|🚨/i.test(
      t
    )
  ) {
    return 'High';
  }
  if (
    /\b(nit|nitpick|minor|optional|style|typo|cosmetic|low|consider|could|maybe|suggestion)\b|🟡|🔵|💡/i.test(t) &&
    !/\b(must|bug|wrong|broken|fails?)\b/i.test(t)
  ) {
    return 'Low';
  }
  if (/\b(major|bug|must|incorrect|wrong|broken|fails?|error|medium|race|missing|should not)\b|🟠|⚠/i.test(t)) {
    return 'Medium';
  }
  return source === 'person' ? 'Medium' : 'Low';
}

const summaryLike = (body, source) =>
  source !== 'person' &&
  (String(body).length > 1800 || /^#{1,3}\s*(summary|walkthrough|overview|pr summary)/im.test(String(body)));
const clip = (s, n) => {
  const t = String(s || '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<details>[\s\S]*?<\/details>/g, '')
    .trim();
  return t.length > n ? `${t.slice(0, n)}…` : t;
};

/** All feedback on one PR: inline review comments (threads), review bodies and conversation comments. */
export async function prComments({ repoPath, repoName, number, envFile, fetchImpl = fetch }) {
  const tok = await githubToken(envFile, process.env, fetchImpl);
  if (!tok.token) return { error: 'Connect GitHub first (Connections).', points: [] };
  const rem = remoteOf(repoPath, tok.api);
  if (!rem) return { error: 'not a GitHub repo', points: [] };
  const base = `/repos/${rem.owner}/${rem.repo}`;
  return cached(`comments:${rem.owner}/${rem.repo}#${number}`, 3 * MINUTES, async () => {
    const [inline, reviews, issue] = await Promise.all([
      call(rem.api, `${base}/pulls/${number}/comments?per_page=100`, tok.token, fetchImpl),
      call(rem.api, `${base}/pulls/${number}/reviews?per_page=100`, tok.token, fetchImpl),
      call(rem.api, `${base}/issues/${number}/comments?per_page=100`, tok.token, fetchImpl)
    ]);
    const points = [];
    const replies = new Map();
    for (const c of inline) {
      if (c.in_reply_to_id) replies.set(c.in_reply_to_id, [...(replies.get(c.in_reply_to_id) || []), c]);
    }
    for (const c of inline) {
      if (c.in_reply_to_id) continue;
      const source = commentSource(c.user);
      const thread = replies.get(c.id) || [];
      points.push({
        id: `c${c.id}`,
        kind: 'inline',
        repo: repoName,
        pr: number,
        author: login(c.user),
        source,
        priority: commentPriority(c.body, source),
        path: c.path,
        line: c.line || c.original_line || null,
        outdated: c.position === null && c.line === null,
        body: clip(c.body, 1500),
        // The few diff lines GitHub shows with the comment: enough to judge most comments without reading files.
        hunk: String(c.diff_hunk || '')
          .split('\n')
          .slice(-14)
          .join('\n')
          .slice(0, 1600),
        commit: c.commit_id || null,
        replies: thread.length,
        thread: thread.slice(0, 6).map((t) => ({ author: login(t.user), body: clip(t.body, 500), at: t.created_at })),
        lastReplyBy: thread.length ? login(thread[thread.length - 1].user) : null,
        at: c.created_at,
        url: c.html_url
      });
    }
    for (const r of reviews) {
      if (!r.body || !r.body.trim()) continue;
      const source = commentSource(r.user);
      points.push({
        id: `r${r.id}`,
        kind: summaryLike(r.body, source) ? 'summary' : 'review',
        repo: repoName,
        pr: number,
        author: login(r.user),
        source,
        priority: r.state === 'CHANGES_REQUESTED' ? 'High' : commentPriority(r.body, source),
        state: r.state,
        body: clip(r.body, 1500),
        at: r.submitted_at,
        url: r.html_url
      });
    }
    for (const c of issue) {
      const source = commentSource(c.user);
      points.push({
        id: `i${c.id}`,
        kind: summaryLike(c.body, source) ? 'summary' : 'conversation',
        repo: repoName,
        pr: number,
        author: login(c.user),
        source,
        priority: commentPriority(c.body, source),
        body: clip(c.body, 1500),
        at: c.created_at,
        url: c.html_url
      });
    }
    const rank = { High: 0, Medium: 1, Low: 2 };
    points.sort((a, b) => rank[a.priority] - rank[b.priority] || String(b.at).localeCompare(String(a.at)));
    return {
      points,
      counts: {
        High: points.filter((p) => p.priority === 'High').length,
        Medium: points.filter((p) => p.priority === 'Medium').length,
        Low: points.filter((p) => p.priority === 'Low').length
      }
    };
  });
}
