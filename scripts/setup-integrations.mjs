#!/usr/bin/env node
/**
 * setup-integrations.mjs — PAT setup for Jira / Confluence / GitHub
 * with per-service REST vs MCP transport (~/.ai-kit/integrations.config.json).
 *
 * Usage (any repo — IDE-neutral):
 *   node <ai-kit>/scripts/setup-integrations.mjs --all --interactive --verify
 *
 * Modes (default without flags = --api + --mcp using saved transport):
 *   --api     Write ~/.ai-kit/integrations.env (+ load scripts)
 *   --mcp     Merge ~/.cursor/mcp.json when transport includes mcp/both
 *   --cli     Configure GitHub CLI `gh auth` when GitHub token set
 *   --all     api + mcp (conditional) + cli
 *   --verify  REST smoke tests
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
  AI_KIT_DIR,
  CONFIG_FILE,
  ENV_FILE,
  basicAuth,
  isAtlassianCloud,
  loadConfig,
  loadEnvFile,
  looksLikeEmail,
  normalizeTransports,
  parseTransport,
  looksLikeSecretCredential,
  atlassianMcpSkipReason,
  recoverJiraEmailFromMisstored,
  sanitizeJiraEmail,
  shouldWriteAtlassianMcp,
  shouldWriteGithubMcp,
  githubApiBase
} from './integration-lib.mjs';
import { ensureIntegrationGitignore } from './ensure-integration-gitignore.mjs';

const PS1_FILE = path.join(AI_KIT_DIR, 'load-integrations.ps1');
const SH_FILE = path.join(AI_KIT_DIR, 'load-integrations.sh');
const CURSOR_MCP = path.join(os.homedir(), '.cursor', 'mcp.json');

const HELP = `
setup-integrations.mjs — PAT-based API / MCP / CLI for Jira, Confluence, GitHub

  --interactive          Prompt transport (rest/mcp/both) + PATs (recommended)
  --api                  Write ~/.ai-kit/integrations.env (+ load scripts)
  --mcp                  Merge Cursor ~/.cursor/mcp.json (respects transport)
  --cli                  Run gh auth login --with-token when GitHub token set
  --all                  api + mcp + cli
  --persist-user-env     Also set Windows User env via setx (new shells only)
  --verify               GET /myself or /user against each configured host
  --dry-run              Print actions; do not write files
  --no-gitignore         Skip merging secret patterns into repo .gitignore

Transport (rest | mcp | both — both = REST first in slash commands):
  --jira-transport       default: both (Cloud) / rest (Server)
  --confluence-transport
  --github-transport

Jira / Confluence:
  --jira-host URL
  --jira-email EMAIL     Cloud API token (Basic auth)
  --jira-token TOKEN
  --confluence-host URL
  --confluence-token TOK

GitHub (/commit pr):
  --github-token PAT     stored as GITHUB_TOKEN
  --github-host URL      default https://api.github.com

Kit commands read JIRA_TRANSPORT / integrations.config.json — see README-integrations.md.
Never commit integrations.env or token-bearing mcp.json.
`;

function parseArgs(argv) {
  const opts = {
    interactive: false,
    api: false,
    mcp: false,
    cli: false,
    all: false,
    persistUserEnv: false,
    verify: false,
    dryRun: false,
    noGitignore: false,
    help: false,
    jiraHost: null,
    jiraEmail: null,
    jiraToken: null,
    confluenceHost: null,
    confluenceToken: null,
    githubToken: null,
    githubHost: null,
    jiraTransport: null,
    confluenceTransport: null,
    githubTransport: null
  };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i] || null;
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--interactive' || a === '-i') opts.interactive = true;
    else if (a === '--api') opts.api = true;
    else if (a === '--mcp') opts.mcp = true;
    else if (a === '--cli') opts.cli = true;
    else if (a === '--all') opts.all = true;
    else if (a === '--persist-user-env') opts.persistUserEnv = true;
    else if (a === '--verify') opts.verify = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--no-gitignore') opts.noGitignore = true;
    else if (a === '--jira-host') opts.jiraHost = next();
    else if (a === '--jira-email') opts.jiraEmail = next();
    else if (a === '--jira-token') opts.jiraToken = next();
    else if (a === '--confluence-host') opts.confluenceHost = next();
    else if (a === '--confluence-token') opts.confluenceToken = next();
    else if (a === '--github-token') opts.githubToken = next();
    else if (a === '--github-host') opts.githubHost = next();
    else if (a === '--jira-transport') opts.jiraTransport = next();
    else if (a === '--confluence-transport') opts.confluenceTransport = next();
    else if (a === '--github-transport') opts.githubTransport = next();
    else {
      console.error(`Unknown arg: ${a}`);
      opts.help = true;
    }
  }
  if (opts.all) {
    opts.api = true;
    opts.mcp = true;
    opts.cli = true;
  }
  if (!opts.api && !opts.mcp && !opts.cli && !opts.verify) {
    opts.api = true;
    opts.mcp = true;
  }
  return opts;
}

function mask(value) {
  if (!value) return '(empty)';
  if (value.length <= 8) return '********';
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

function pick(opts, fileEnv, envKey, optKey) {
  return opts[optKey] || process.env[envKey] || fileEnv[envKey] || null;
}

function buildTransport(opts, fileEnv, savedConfig) {
  return {
    jira: parseTransport(opts.jiraTransport || fileEnv.JIRA_TRANSPORT || savedConfig.transport.jira),
    confluence: parseTransport(
      opts.confluenceTransport || fileEnv.CONFLUENCE_TRANSPORT || savedConfig.transport.confluence
    ),
    github: parseTransport(opts.githubTransport || fileEnv.GITHUB_TRANSPORT || savedConfig.transport.github)
  };
}

async function askTransport(rl, label, current) {
  const hint = current ? ` [${current}]` : '';
  const answer = (await rl.question(`${label} (rest / mcp / both)${hint}: `)).trim();
  if (!answer) return parseTransport(current);
  return parseTransport(answer, parseTransport(current));
}

async function promptTransportInteractive(transport) {
  const rl = readline.createInterface({ input, output });
  try {
    console.log('');
    console.log(
      'Transport: rest = terminal scripts (lower LLM tokens); mcp = Cursor MCP; both = REST first, MCP if REST fails.'
    );
    console.log(
      'Note: Atlassian Rovo MCP only works for Cloud (*.atlassian.net). Server/DC Jira/Confluence → REST only (a self-hosted Jira URL).'
    );
    transport.jira = await askTransport(rl, 'Jira', transport.jira);
    transport.confluence = await askTransport(rl, 'Confluence', transport.confluence);
    transport.github = await askTransport(rl, 'GitHub', transport.github);
  } finally {
    rl.close();
  }
  return transport;
}

async function promptMissing(cfg) {
  const rl = readline.createInterface({ input, output });
  const ask = async (label, current, { secret = false, email = false } = {}) => {
    let hint = '';
    if (current) {
      if (email && !looksLikeEmail(current)) {
        hint = looksLikeSecretCredential(current)
          ? ' [saved value looks like a token — type you@company.com]'
          : ' [invalid stored value — type your @email.com]';
      } else if (secret || looksLikeSecretCredential(current)) {
        hint = ` [saved: ${mask(current)} — Enter to keep]`;
      } else {
        hint = ` [saved: ${current} — Enter to keep]`;
      }
    }
    const answer = (await rl.question(`${label}${hint}: `)).trim();
    if (!answer) {
      if (email && current && !looksLikeEmail(current)) return null;
      return current;
    }
    if (email && !looksLikeEmail(answer)) {
      console.error(
        '  That does not look like an email. Use you@company.com — not the API token or Basic auth string.'
      );
      return ask(label, null, { secret, email });
    }
    return answer;
  };
  try {
    console.log('');
    console.log('Brackets […] = value already on disk or in env — press Enter to keep. Not an IDE token suggestion.');
    console.log('Leave blank to keep existing / skip.');
    cfg.jiraHost = await ask('Jira host (Cloud or Server URL)', cfg.jiraHost);
    cfg.jiraEmail = await ask('Jira / Atlassian account email (Cloud only — not the API token)', cfg.jiraEmail, {
      email: true
    });
    cfg.jiraToken = await ask('Jira / Atlassian API token or Server PAT (secret — paste token here)', cfg.jiraToken, {
      secret: true
    });
    cfg.confluenceHost = await ask(
      'Confluence host (Server/DC URL — blank skips; Cloud can match Jira)',
      cfg.confluenceHost
    );
    cfg.confluenceToken = await ask('Confluence PAT (optional — blank reuses Jira token)', cfg.confluenceToken, {
      secret: true
    });
    cfg.githubToken = await ask('GitHub PAT', cfg.githubToken, { secret: true });
    cfg.githubHost = await ask('GitHub API host', cfg.githubHost || 'https://api.github.com');
  } finally {
    rl.close();
  }
  return cfg;
}

function writeConfigFile(transport, dryRun) {
  const body = {
    version: 1,
    prefer: 'rest',
    transport,
    notes:
      'Generated by setup-integrations.mjs. Slash commands: REST when transport is rest/both; MCP when mcp/both (fallback after REST if both).'
  };
  console.log(`Config file → ${CONFIG_FILE}`);
  if (dryRun) {
    console.log('(dry-run) skip write');
    console.log(JSON.stringify(body, null, 2));
    return;
  }
  fs.mkdirSync(AI_KIT_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, `${JSON.stringify(body, null, 2)}\n`, { mode: 0o600 });
}

function writeApiFiles(cfg, transport, dryRun) {
  const lines = [
    '# Generated by the your project AI kit (setup-integrations.mjs)',
    '# Load:  . ~/.ai-kit/load-integrations.sh   OR   . ~/.ai-kit/load-integrations.ps1',
    '# Do not commit this file.',
    ''
  ];
  const set = (key, val) => {
    if (val) lines.push(`${key}=${val}`);
  };
  set('INTEGRATIONS_PREFER', 'rest');
  set('JIRA_TRANSPORT', transport.jira);
  set('CONFLUENCE_TRANSPORT', transport.confluence);
  set('GITHUB_TRANSPORT', transport.github);
  set('JIRA_HOST', cfg.jiraHost?.replace(/\/$/, ''));
  set('JIRA_EMAIL', cfg.jiraEmail);
  set('JIRA_TOKEN', cfg.jiraToken);
  set('ATLASSIAN_EMAIL', cfg.jiraEmail);
  set('ATLASSIAN_API_TOKEN', cfg.jiraToken);
  set(
    'CONFLUENCE_HOST',
    cfg.confluenceHost?.replace(/\/$/, '') || (isAtlassianCloud(cfg.jiraHost) ? cfg.jiraHost?.replace(/\/$/, '') : '')
  );
  set('CONFLUENCE_TOKEN', cfg.confluenceToken || cfg.jiraToken);
  set('GITHUB_TOKEN', cfg.githubToken);
  set('GITHUB_PERSONAL_ACCESS_TOKEN', cfg.githubToken);
  set('GH_TOKEN', cfg.githubToken);
  set('GITHUB_API_URL', githubApiBase(cfg.githubHost)); // saved as the REST API base, never the website

  const body = `${lines.join('\n')}\n`;
  const ps1 = [
    '# Generated by setup-integrations.mjs — dot-source in PowerShell:',
    '#   . $HOME\\.ai-kit\\load-integrations.ps1',
    `$envFile = Join-Path $HOME '.ai-kit\\integrations.env'`,
    `if (-not (Test-Path $envFile)) { Write-Error "Missing $envFile"; return }`,
    `Get-Content $envFile | ForEach-Object {`,
    `  $line = $_.Trim()`,
    `  if (-not $line -or $line.StartsWith('#')) { return }`,
    `  $i = $line.IndexOf('=')`,
    `  if ($i -lt 1) { return }`,
    `  $k = $line.Substring(0, $i).Trim()`,
    `  $v = $line.Substring($i + 1).Trim()`,
    `  Set-Item -Path "Env:$k" -Value $v`,
    `}`,
    `Write-Host "Loaded AI kit integrations from $envFile"`,
    ''
  ].join('\n');

  const sh = [
    '# Generated by setup-integrations.mjs — source in bash/zsh:',
    '#   source ~/.ai-kit/load-integrations.sh',
    `ENV_FILE="$HOME/.ai-kit/integrations.env"`,
    `if [ ! -f "$ENV_FILE" ]; then echo "Missing $ENV_FILE" >&2; return 1 2>/dev/null || exit 1; fi`,
    `set -a`,
    `# shellcheck disable=SC1090`,
    `. "$ENV_FILE"`,
    `set +a`,
    `echo "Loaded AI kit integrations from $ENV_FILE"`,
    ''
  ].join('\n');

  console.log(`API env file → ${ENV_FILE}`);
  if (dryRun) {
    console.log('(dry-run) skip write');
    return;
  }
  fs.mkdirSync(AI_KIT_DIR, { recursive: true });
  fs.writeFileSync(ENV_FILE, body, { mode: 0o600 });
  try {
    fs.chmodSync(ENV_FILE, 0o600);
  } catch {
    /* windows */
  }
  fs.writeFileSync(PS1_FILE, ps1);
  fs.writeFileSync(SH_FILE, sh);
  console.log(`Load scripts → ${PS1_FILE}`);
  console.log(`               ${SH_FILE}`);
}

function persistWindowsUserEnv(cfg, dryRun) {
  if (process.platform !== 'win32') {
    console.log('skip --persist-user-env (not Windows)');
    return;
  }
  const pairs = [
    ['JIRA_HOST', cfg.jiraHost?.replace(/\/$/, '')],
    ['JIRA_EMAIL', cfg.jiraEmail],
    ['JIRA_TOKEN', cfg.jiraToken],
    ['GITHUB_TOKEN', cfg.githubToken],
    ['GITHUB_PERSONAL_ACCESS_TOKEN', cfg.githubToken]
  ];
  for (const [k, v] of pairs) {
    if (!v) continue;
    console.log(`setx ${k} ${mask(v)}`);
    if (dryRun) continue;
    const r = spawnSync('setx', [k, v], { encoding: 'utf8' });
    if (r.status !== 0) {
      console.error(`setx ${k} failed: ${(r.stderr || r.stdout || '').trim()}`);
    }
  }
  console.log('Note: setx applies to NEW terminals only. Restart Cursor after persist.');
}

function mergeMcp(cfg, transport, dryRun) {
  let data = { mcpServers: {} };
  if (fs.existsSync(CURSOR_MCP)) {
    try {
      data = JSON.parse(fs.readFileSync(CURSOR_MCP, 'utf8'));
    } catch (e) {
      console.error(`Could not parse ${CURSOR_MCP}: ${e.message}`);
      process.exit(1);
    }
  }
  if (!data.mcpServers || typeof data.mcpServers !== 'object') data.mcpServers = {};

  const backup = `${CURSOR_MCP}.bak.${Date.now()}`;
  if (fs.existsSync(CURSOR_MCP) && !dryRun) {
    fs.copyFileSync(CURSOR_MCP, backup);
    console.log(`MCP backup → ${backup}`);
  }

  if (shouldWriteAtlassianMcp(cfg, transport)) {
    data.mcpServers['atlassian'] = {
      url: 'https://mcp.atlassian.com/v2/mcp',
      headers: {
        Authorization: `Basic ${basicAuth(cfg.jiraEmail, cfg.jiraToken)}`
      }
    };
    console.log('MCP: atlassian → https://mcp.atlassian.com/v2/mcp (transport includes mcp/both)');
  } else {
    delete data.mcpServers['atlassian'];
    const reason = atlassianMcpSkipReason(cfg, transport);
    console.log(`MCP: atlassian not configured — ${reason}`);
  }

  if (shouldWriteGithubMcp(cfg, transport)) {
    // GitHub's official remote MCP server (the old npm package @modelcontextprotocol/server-github is archived).
    data.mcpServers['github'] = {
      url: 'https://api.githubcopilot.com/mcp/',
      headers: {
        Authorization: `Bearer ${cfg.githubToken}`
      }
    };
    console.log('MCP: github → https://api.githubcopilot.com/mcp/ (official GitHub MCP server)');
  } else if (cfg.githubToken) {
    delete data.mcpServers['github'];
    console.log('MCP: github skipped (GITHUB_TRANSPORT=rest).');
  }

  console.log(`MCP file → ${CURSOR_MCP}`);
  if (dryRun) {
    console.log('(dry-run) skip write');
    console.log(JSON.stringify({ mcpServers: Object.keys(data.mcpServers) }, null, 2));
    return;
  }
  fs.mkdirSync(path.dirname(CURSOR_MCP), { recursive: true });
  fs.writeFileSync(CURSOR_MCP, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  console.log('Restart Cursor (or reload MCP) after this write.');
}

function configureGhCli(cfg, dryRun) {
  if (!cfg.githubToken) {
    console.log('CLI: skip gh (no GitHub token)');
    return;
  }
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['gh'], {
    encoding: 'utf8'
  });
  if (which.status !== 0) {
    console.log('CLI: `gh` not found — install GitHub CLI, then re-run with --cli');
    return;
  }
  console.log('CLI: gh auth login --with-token');
  if (dryRun) return;
  const r = spawnSync('gh', ['auth', 'login', '--with-token'], {
    encoding: 'utf8',
    input: `${cfg.githubToken}\n`
  });
  if (r.status !== 0) {
    console.error(`gh auth failed: ${(r.stderr || r.stdout || '').trim()}`);
  } else {
    console.log('CLI: gh authenticated');
  }
}

async function httpGet(url, headers) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text: text.slice(0, 200) };
  } catch (e) {
    return { ok: false, status: 0, text: e.message };
  }
}

async function verify(cfg) {
  console.log('');
  console.log('## Verify (REST)');
  if (cfg.jiraHost && cfg.jiraToken) {
    const host = cfg.jiraHost.replace(/\/$/, '');
    const headers = { Accept: 'application/json' };
    if (isAtlassianCloud(host) && cfg.jiraEmail) {
      headers.Authorization = `Basic ${basicAuth(cfg.jiraEmail, cfg.jiraToken)}`;
    } else {
      headers.Authorization = `Bearer ${cfg.jiraToken}`;
    }
    const pathSuffix = isAtlassianCloud(host) ? '/rest/api/3/myself' : '/rest/api/2/myself';
    const r = await httpGet(`${host}${pathSuffix}`, headers);
    console.log(`Jira ${r.status} ${r.ok ? 'OK' : 'FAIL'} ${host}${pathSuffix}`);
  } else {
    console.log('Jira: skipped');
  }

  const confHostRaw = cfg.confluenceHost || (isAtlassianCloud(cfg.jiraHost) ? cfg.jiraHost : null);
  const confToken = cfg.confluenceToken || cfg.jiraToken;
  if (confHostRaw && confToken) {
    const host = confHostRaw.replace(/\/$/, '');
    const headers = { Accept: 'application/json' };
    if (isAtlassianCloud(host) && cfg.jiraEmail) {
      headers.Authorization = `Basic ${basicAuth(cfg.jiraEmail, confToken)}`;
    } else {
      headers.Authorization = `Bearer ${confToken}`;
    }
    const pathSuffix = isAtlassianCloud(host) ? '/wiki/rest/api/user/current' : '/rest/api/user/current';
    const r = await httpGet(`${host}${pathSuffix}`, headers);
    console.log(`Confluence ${r.status} ${r.ok ? 'OK' : 'FAIL'} ${host}${pathSuffix}`);
    if (!r.ok && !isAtlassianCloud(host)) {
      const r2 = await httpGet(`${host}/rest/api/space?limit=1`, headers);
      console.log(`Confluence (space) ${r2.status} ${r2.ok ? 'OK' : 'FAIL'} ${host}/rest/api/space?limit=1`);
    }
  } else if (cfg.jiraHost && !isAtlassianCloud(cfg.jiraHost) && !cfg.confluenceHost) {
    console.log('Confluence: skipped — set --confluence-host. Server Jira URL is not Confluence.');
  } else {
    console.log('Confluence: skipped');
  }

  if (cfg.githubToken) {
    const api = githubApiBase(cfg.githubHost);
    const r = await httpGet(`${api}/user`, {
      Authorization: `Bearer ${cfg.githubToken}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'your project-ai-kit-setup-integrations'
    });
    console.log(`GitHub ${r.status} ${r.ok ? 'OK' : 'FAIL'} ${api}/user`);
  } else {
    console.log('GitHub: skipped');
  }
}

function printSummary(cfg, transport, opts) {
  console.log('');
  console.log('## Summary');
  console.log(
    `Transport  jira=${transport.jira} confluence=${transport.confluence} github=${transport.github} (prefer REST when both)`
  );
  console.log(`Jira:      ${cfg.jiraHost || '—'} email=${cfg.jiraEmail || '—'} token=${mask(cfg.jiraToken)}`);
  console.log(
    `Confluence: ${cfg.confluenceHost || (isAtlassianCloud(cfg.jiraHost) ? cfg.jiraHost : '(set --confluence-host)')} token=${mask(cfg.confluenceToken || cfg.jiraToken)}`
  );
  console.log(`GitHub:    ${cfg.githubHost || 'https://api.github.com'} token=${mask(cfg.githubToken)}`);
  console.log(`Modes:     api=${opts.api} mcp=${opts.mcp} cli=${opts.cli} verify=${opts.verify}`);
  console.log('');
  console.log('Next:');
  if (opts.api) {
    console.log(
      process.platform === 'win32'
        ? '  . $HOME\\.ai-kit\\load-integrations.ps1'
        : '  source ~/.ai-kit/load-integrations.sh'
    );
  }
  if (opts.mcp) console.log('  Cursor → Settings → MCP → confirm atlassian / github');
  console.log('  Commands use transport from integrations.env — see README-integrations.md');
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log(HELP);
    process.exit(0);
  }

  const fileEnv = loadEnvFile();
  const savedConfig = loadConfig();
  let transport = buildTransport(opts, fileEnv, savedConfig);

  let cfg = {
    jiraHost: pick(opts, fileEnv, 'JIRA_HOST', 'jiraHost'),
    jiraEmail: pick(opts, fileEnv, 'JIRA_EMAIL', 'jiraEmail') || pick(opts, fileEnv, 'ATLASSIAN_EMAIL', 'jiraEmail'),
    jiraToken:
      pick(opts, fileEnv, 'JIRA_TOKEN', 'jiraToken') || pick(opts, fileEnv, 'ATLASSIAN_API_TOKEN', 'jiraToken'),
    confluenceHost: pick(opts, fileEnv, 'CONFLUENCE_HOST', 'confluenceHost'),
    confluenceToken: pick(opts, fileEnv, 'CONFLUENCE_TOKEN', 'confluenceToken'),
    githubToken:
      pick(opts, fileEnv, 'GITHUB_TOKEN', 'githubToken') ||
      pick(opts, fileEnv, 'GITHUB_PERSONAL_ACCESS_TOKEN', 'githubToken'),
    githubHost: pick(opts, fileEnv, 'GITHUB_API_URL', 'githubHost') || 'https://api.github.com'
  };
  if (!cfg.confluenceToken) cfg.confluenceToken = cfg.jiraToken;

  const rawEmail = cfg.jiraEmail;
  const recovered = recoverJiraEmailFromMisstored(rawEmail);
  if (recovered.recovered) {
    cfg.jiraEmail = recovered.email;
    if (!cfg.jiraToken && recovered.token) cfg.jiraToken = recovered.token;
    console.warn(
      'Note: JIRA_EMAIL/ATLASSIAN_EMAIL held a Basic-auth blob (base64), not your @email.com — split into email + token.'
    );
  } else {
    const clean = sanitizeJiraEmail(cfg.jiraEmail);
    if (cfg.jiraEmail && !clean && looksLikeSecretCredential(cfg.jiraEmail)) {
      console.warn(
        'Note: Stored Jira "email" looks like a token or base64 — enter you@company.com at the email prompt (token goes on the next line).'
      );
      cfg.jiraEmail = null;
    } else {
      cfg.jiraEmail = clean;
    }
  }

  if (opts.interactive) {
    transport = await promptTransportInteractive(transport);
    cfg = await promptMissing(cfg);
  }

  const before = { ...transport };
  transport = normalizeTransports(cfg, transport);
  if (
    (before.jira === 'mcp' || before.jira === 'both') &&
    transport.jira === 'rest' &&
    cfg.jiraHost &&
    !isAtlassianCloud(cfg.jiraHost)
  ) {
    console.log(
      'Note: Jira Server/DC — mcp/both downgraded to rest (Rovo MCP is Cloud-only). REST + JIRA_* env is correct for your host.'
    );
  }
  if (
    (before.confluence === 'mcp' || before.confluence === 'both') &&
    transport.confluence === 'rest' &&
    cfg.confluenceHost &&
    !isAtlassianCloud(cfg.confluenceHost)
  ) {
    console.log(
      'Note: Confluence Server/DC — mcp/both downgraded to rest. Use fetch-confluence-page.mjs + CONFLUENCE_* env.'
    );
  }
  printSummary(cfg, transport, opts);

  if (opts.api) {
    writeConfigFile(transport, opts.dryRun);
    writeApiFiles(cfg, transport, opts.dryRun);
  }
  if (opts.persistUserEnv) persistWindowsUserEnv(cfg, opts.dryRun);
  if (opts.mcp) mergeMcp(cfg, transport, opts.dryRun);
  if (opts.cli) configureGhCli(cfg, opts.dryRun);
  if (opts.verify) await verify(cfg);

  console.log('');
  const runGitignore = !opts.noGitignore && !opts.dryRun && (opts.api || opts.verify);
  if (runGitignore) {
    const ig = ensureIntegrationGitignore(process.cwd(), { dryRun: false });
    if (ig.changed) {
      console.log(`Updated ${ig.gitignorePath} — integration secret paths ignored by git.`);
    } else if (ig.gitRoot) {
      console.log(`Gitignore OK (${ig.message}). Profile secrets remain in ~/.ai-kit/ (outside this repo).`);
    } else {
      console.log(ig.message);
    }
  } else if (opts.dryRun) {
    console.log(
      'Done (dry-run). Secrets: ~/.ai-kit/integrations.env and ~/.cursor/mcp.json — never commit copies into a repo.'
    );
  } else {
    console.log('Done. Secrets live in ~/.ai-kit/ and ~/.cursor/mcp.json (outside git).');
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

