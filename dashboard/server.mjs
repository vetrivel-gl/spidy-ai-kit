#!/usr/bin/env node
/**
 * Spidy AI Kit dashboard: a local web page for the kit's reviews, findings, trends, health, tests and token usage,
 * with buttons that run the kit's own scripts and commands.
 *
 *   node <ai-kit>/dashboard/server.mjs                 start on http://127.0.0.1:4477 and print the link
 *   node <ai-kit>/dashboard/server.mjs --open          also open it in the browser
 *   options: --port <n>  --root <folder with your repos>  --reports <review-reports folder>
 *
 * Safety:
 *   - Listens on 127.0.0.1 only. The link carries a one-time key; the page keeps it in a same-site cookie.
 *   - Requests from other sites are refused (Host / Origin checks, a custom header on every change).
 *   - Buttons run only the actions listed in ACTIONS below, with checked inputs and no shell.
 *     The review logic stays in the kit: the dashboard only shows files and starts commands.
 *   - AI actions run Claude Code headless (`claude -p "/<command> …"`), with the tools in Settings
 *     (read-only plus node / git / gh by default). The kit's guardrail hook still applies.
 * Zero dependencies. Settings: ~/.ai-kit/dashboard.json (AI_KIT_HOME).
 */
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isProjectRepo, loadProject } from '../scripts/lib/project.mjs';
import { detectKind, kitVersion } from '../scripts/lib/repo.mjs';
import { centralReportsDir } from '../code-review/scripts/report-paths.mjs';
import {
  SERVICES,
  disconnectService,
  ghLoginWithSavedToken,
  ghStatus,
  integrationEnv,
  integrationPaths,
  listMcp,
  mcpOff,
  mcpOn,
  addGithubMcp,
  resolveInput,
  saveService,
  serviceStatus,
  setTransport,
  testConnection
} from './integrations.mjs';
import {
  accessMatrix,
  accessToken,
  checkRepoAccess,
  diagnoseRepo,
  GITHUB_MCP_URL,
  testGithubMcp,
  clearGithubCache,
  prComments,
  ghAccounts,
  ghAddAccount,
  ghSwitch,
  ghTestAccount,
  githubAuthInfo,
  githubPreference,
  githubToken,
  listPRs,
  people,
  prDetails,
  remoteOf,
  setGithubPreference
} from './github.mjs';
import {
  activateProfile,
  addIdea,
  browse,
  commandSync,
  evalsView,
  guardrailsView,
  removeCustomGuardrail,
  removeEvalCase,
  saveCustomGuardrail,
  saveEvalCase,
  isPrivateFile,
  listProjects,
  makeRedactor,
  pruneUploads,
  pulse,
  rejectIdeas,
  resolveAttachments,
  saveProfile,
  saveUpload,
  secretValues
} from './extras.mjs';
import {
  inspect as inspectCustom,
  linkClaudeMd,
  listCustom,
  readForImport,
  removeCustom,
  restoreCustom,
  ruleScopeOf,
  RULE_SCOPES,
  rulesPrompt,
  saveCustom,
  template as customTemplate,
  withRuleScope
} from './custom.mjs';
import { nativePickerAvailable, pickNative } from './picker.mjs';
import { clearSaved, listSaved, removeSaved, saveResult } from './saved.mjs';
import { listClaudeItems, newClaudeItem, readClaudeItem, saveClaudeItem, toggleClaudeItem } from './claude-items.mjs';
import {
  addLocalRule,
  checklistCatalog,
  exportLocalRules,
  LOCAL_LENSES,
  localRulesDir,
  removeLocalRule,
  updateLocalRule
} from './rules.mjs';
import {
  addComment,
  applySheet,
  attachFile,
  attachmentPath,
  docPath,
  dueWorkflows,
  FIELDS,
  importSheet,
  KINDS,
  listDocs,
  loadProgress,
  loadQueue,
  markRan,
  progressHtml,
  progressSummary,
  removeAttachment,
  removeModule,
  removeQueueItem,
  removeSheet,
  removeGroup,
  resetProgress,
  sheetForImport,
  REPEATS,
  saveModule,
  saveQueueItem,
  STATUSES,
  syncFromTests,
  refreshFromTests,
  trackerDir
} from './tracker.mjs';
import {
  aiCategoryPlan,
  aiTriagePlan,
  clearRunLock,
  compareRuns,
  hasRunHistory,
  importRunSheet,
  moduleResults,
  rcaSheet,
  rerunPlan,
  runDetail,
  runLock,
  runLockFile,
  runHistoryReport,
  runHistoryView,
  saveAiCategories,
  setCategory,
  setFolder,
  setInclude,
  setIncludeMany,
  setLabel
} from './run-history.mjs';
import {
  allureZip,
  deleteReport,
  keepAllure,
  listReports,
  pinReport,
  reportFile,
  reportIds,
  reportZip,
  setReportKeep,
  syncReportsAsync,
  withReports
} from './run-reports.mjs';
import { cleanOptions, cleanPlan, forgetList, loadSweepers, spawnText } from './run-clean.mjs';
import {
  deletePreset,
  progressSnapshot,
  readProgress,
  runModulePlan,
  runOptions,
  runStartedSince,
  savePreset,
  stopPlan
} from './run-module.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const KIT = path.resolve(HERE, '..');
const PUBLIC = path.join(HERE, 'public');
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;
const PR_URL_RE = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/pull\/\d{1,7}\/?$/;
const MAX_LOG = 2 * 1024 * 1024;
const READ_GIT = [
  'status',
  'diff',
  'log',
  'show',
  'fetch',
  'rev-parse',
  'branch',
  'ls-files',
  'merge-base',
  'remote',
  'blame'
].map((c) => `Bash(git ${c}:*)`);
const READ_GH = ['pr view', 'pr diff', 'pr checks', 'pr list', 'api', 'auth status', 'run view', 'run list'].map(
  (c) => `Bash(gh ${c}:*)`
);
/** Read, search, the kit's node scripts, read-only git / gh. No file edits, no commit or push. */
const DEFAULT_TOOLS = [
  'Read',
  'Grep',
  'Glob',
  'Task',
  'Agent',
  'TodoWrite',
  'Bash(node:*)',
  ...READ_GIT,
  ...READ_GH
].join(',');
/** Commands that commit, push, post or change kit files: the page asks before running them. */
export const CHANGING_COMMANDS = new Set([
  'ship',
  'address-review',
  'update-context',
  'update-rules',
  'dismiss-finding',
  'setup'
]);
/** Commands that publish (commit, push, open a PR): never started from the page. */
export const TERMINAL_ONLY = new Set(['ship']);
/** What a scheduled workflow in My queue may run: the kit's script actions only (no AI, so nothing costs tokens unattended). */
export const WORKFLOW_ACTIONS = [
  'doctor',
  'check',
  'qa-triage',
  'qa-history',
  'qa-locators',
  'qa-coverage',
  'qa-preflight',
  'review-trends'
];
const FOCUS = {
  auto: '',
  ui: 'UI / end-to-end testing code',
  api: 'API testing code',
  frontend: 'frontend application code',
  backend: 'backend / service code',
  fullstack: 'both frontend and backend code'
};

// ---------------------------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------------------------

const aiHome = (env = process.env) => env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit');
export const settingsFile = (env = process.env) => path.join(aiHome(env), 'dashboard.json');

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const readLines = (f) => {
  try {
    return fs
      .readFileSync(f, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
};

/** A reports folder that holds something: review history, or <repo>/<tag>/run-<n> folders. */
function hasReports(dir) {
  if (!isDir(dir)) return false;
  if (fs.existsSync(path.join(dir, 'review-history.jsonl'))) return true;
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .some(
        (r) =>
          r.isDirectory() &&
          fs
            .readdirSync(path.join(dir, r.name), { withFileTypes: true })
            .some((t) => t.isDirectory() && fs.existsSync(path.join(dir, r.name, t.name, 'latest.txt')))
      );
  } catch {
    return false;
  }
}

/** Where things are. Flags win, then the settings file, then the kit's own defaults. */
export function resolveSettings(flags = {}, env = process.env) {
  const saved = readJson(settingsFile(env)) || {};
  let reports = flags.reports || saved.reportsDir || null;
  if (!reports) {
    // The kit's own setting first; if that folder is empty, the usual review-reports folder next to the kit.
    let central = null;
    try {
      central = centralReportsDir();
    } catch {
      central = null;
    }
    const candidates = [central, path.join(path.dirname(KIT), 'review-reports')]
      .filter(Boolean)
      .map((p) => path.resolve(p));
    reports = candidates.find(hasReports) || candidates.find(isDir) || central;
  }
  if (!reports && saved.root && hasReports(path.join(saved.root, 'review-reports'))) {
    reports = path.join(saved.root, 'review-reports');
  }
  const guessedRoot = reports && isDir(reports) ? path.dirname(path.resolve(reports)) : path.dirname(KIT);
  const root = flags.root || saved.root || guessedRoot;
  const str = (v, d = '') => (typeof v === 'string' ? v : d);
  const models = saved.models && typeof saved.models === 'object' ? saved.models : {};
  const instr = saved.instructions && typeof saved.instructions === 'object' ? saved.instructions : {};
  return {
    root: path.resolve(root),
    reportsDir: reports ? path.resolve(reports) : null,
    claudePath: str(saved.claudePath),
    allowedTools: cleanTools(str(saved.allowedTools)) || DEFAULT_TOOLS,
    // Claude model per kind of task ('' = Claude Code's own default).
    models: Object.fromEntries(MODEL_TASKS.map((t) => [t, MODEL_RE.test(str(models[t])) ? str(models[t]) : ''])),
    // Script-only commands (/doctor, /check, /qa triage …) run the script itself: no model, no tokens.
    scriptsFirst: saved.scriptsFirst !== false,
    gapPass: saved.gapPass === true,
    // Stop a run after this many Claude turns (0 = no limit). A guard against a run that goes in circles.
    maxTurns: Number.isInteger(saved.maxTurns) && saved.maxTurns >= 0 && saved.maxTurns <= 500 ? saved.maxTurns : 0,
    instructions: Object.fromEntries(['all', 'review', 'tests'].map((k) => [k, str(instr[k]).slice(0, 4000)])),
    defaultRepo: str(saved.defaultRepo),
    // Which GitHub access goes first: 'auto', 'saved' or 'gh:<user>'.
    githubPreference: /^(auto|saved|gh:[A-Za-z0-9-]{1,39})$/.test(str(saved.githubPreference))
      ? saved.githubPreference
      : 'auto',
    // Repos the Pull requests screen shows ([] = the project's repos).
    // The user's own rules (~/.ai-kit/my-rules) that are switched on.
    myRules: Array.isArray(saved.myRules)
      ? saved.myRules.filter((n) => typeof n === 'string' && /^[a-z0-9][a-z0-9-]{0,60}$/.test(n)).slice(0, 30)
      : [],
    myRulesInClaude: saved.myRulesInClaude === true,
    // Off: no AI run started here may change files in a repo (the guardrails enforce it too).
    allowEdits: saved.allowEdits === true,
    // The welcome and project picker when the dashboard opens.
    welcome: saved.welcome !== false,
    // Refresh the page's data (GitHub lists included) every N minutes while it is open.
    autoRefresh: saved.autoRefresh !== false,
    refreshMinutes: [1, 2, 5, 10, 15, 30, 60].includes(saved.refreshMinutes) ? saved.refreshMinutes : 5,
    prRepos: Array.isArray(saved.prRepos)
      ? saved.prRepos.filter((n) => typeof n === 'string' && NAME_RE.test(n)).slice(0, 50)
      : [],
    // More local folders with repos (Projects → Load folder), next to the main repos folder.
    // The folder the whole dashboard works in ('' = every folder). Picked on Home or Projects.
    activeFolder:
      typeof saved.activeFolder === 'string' && path.isAbsolute(saved.activeFolder)
        ? path.resolve(saved.activeFolder)
        : '',
    folders: Array.isArray(saved.folders)
      ? saved.folders
          .filter((f) => typeof f === 'string' && path.isAbsolute(f))
          .map((f) => path.resolve(f))
          .slice(0, 20)
      : [],
    // Repos removed from the lists with (−). Only hidden here: the files stay on disk.
    hiddenRepos: Array.isArray(saved.hiddenRepos)
      ? saved.hiddenRepos.filter((f) => typeof f === 'string' && path.isAbsolute(f)).slice(0, 500)
      : [],
    // True until folders were confirmed once (first-run setup).
    needsSetup: !flags.root && !saved.root && !saved.setupDone
  };
}

/**
 * The tool list as Claude Code expects it. Older pages saved it with every space removed ("Bash(gitstatus:*)"),
 * which silently blocked all git and gh commands: such a list is repaired here.
 */
export function cleanTools(v) {
  const list = String(v || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const fixed = list.map((t) =>
    t.replace(
      /^Bash\((git|gh)(?=[a-z])((?:pr|run|auth)(?=[a-z]))?/,
      (m, tool, sub) => `Bash(${tool} ${sub ? `${sub} ` : ''}`
    )
  );
  return fixed.join(',');
}

export const MODEL_TASKS = ['review', 'tests', 'agents', 'ask'];
const MODEL_RE = /^$|^[a-z0-9][a-z0-9.\-[\]]{1,60}$/i;
export const MODEL_CHOICES = [
  { id: '', label: 'Claude Code default' },
  { id: 'opus', label: 'Opus (deepest, slowest)' },
  { id: 'sonnet', label: 'Sonnet (balanced)' },
  { id: 'haiku', label: 'Haiku (fast, cheap)' }
];
export const RECOMMENDED_MODELS = { review: 'opus', tests: 'sonnet', agents: 'sonnet', ask: 'sonnet' };

function saveSettings(patch, env = process.env) {
  const file = settingsFile(env);
  const cur = readJson(file) || {};
  const next = { ...cur, ...patch };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
  return next;
}

// ---------------------------------------------------------------------------------------------------------------
// Data: repos, reviews, history, rule ideas
// ---------------------------------------------------------------------------------------------------------------

export function listRepos(root) {
  if (!isDir(root)) return [];
  const out = [];
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (!e.isDirectory() || !NAME_RE.test(e.name)) continue;
    const dir = path.join(root, e.name);
    if (!fs.existsSync(path.join(dir, '.git'))) continue;
    out.push({ name: e.name, path: dir, ...repoFacts(e.name, dir) });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

// Paths compare without case on Windows.
const samePath = (a, b) =>
  process.platform === 'win32'
    ? path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase()
    : path.resolve(a) === path.resolve(b);

/** The git repos of a loaded folder: the folder itself when it is a repo, else the repos one level down. */
function reposIn(dir) {
  if (!isDir(dir)) return [];
  if (fs.existsSync(path.join(dir, '.git'))) {
    const name = path.basename(dir);
    return NAME_RE.test(name) ? [{ name, path: dir, ...repoFacts(name, dir) }] : [];
  }
  return listRepos(dir);
}
const foldersOf = (settings) => [settings.root, ...(settings.folders || []).filter((f) => !samePath(f, settings.root))];

/** Every repo the dashboard works with: the main repos folder plus the loaded folders, without the hidden ones. One repo per name. */
export function allRepos(settings) {
  const hidden = settings.hiddenRepos || [];
  const seen = new Set();
  const out = [];
  const active = settings.activeFolder || '';
  foldersOf(settings).forEach((dir, i) => {
    // A picked folder narrows every list to its repos (a folder that is no longer loaded is ignored).
    if (active && foldersOf(settings).some((f) => samePath(f, active)) && !samePath(dir, active)) return;
    for (const r of i === 0 ? listRepos(dir) : reposIn(dir)) {
      if (seen.has(r.name) || hidden.some((h) => samePath(h, r.path))) continue;
      seen.add(r.name);
      out.push(r);
    }
  });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** A repo by name in any loaded folder (the folder picked in the header narrows lists, not lookups). */
export const findRepo = (settings, name) =>
  allRepos({ ...settings, activeFolder: '' }).find((r) => r.name === String(name ?? ''));

/**
 * The repos the PR lists and Home use by default: the ones chosen for the Pull requests screen, else the active
 * project's. With one folder picked, or when no repo matches the project, every repo in view.
 */
function repoPicker(settings, all) {
  if (settings.prRepos.length && all.some((r) => settings.prRepos.includes(r.name))) {
    return (r) => settings.prRepos.includes(r.name);
  }
  if (settings.activeFolder || !all.some((r) => r.project)) return () => true;
  return (r) => r.project;
}

/** The folders with their repos for the Projects page: GitHub ones carry owner/repo, the others can be hidden. */
export function folderList(settings) {
  const hidden = settings.hiddenRepos || [];
  const used = new Map();
  return foldersOf(settings).map((dir, i) => ({
    path: dir,
    root: i === 0,
    active: !!settings.activeFolder && samePath(settings.activeFolder, dir),
    missing: !isDir(dir),
    repos: (i === 0 ? listRepos(dir) : reposIn(dir)).map((r) => {
      const isHidden = hidden.some((h) => samePath(h, r.path));
      let duplicate = false;
      if (!isHidden) {
        if (used.has(r.name) && !samePath(used.get(r.name), r.path)) duplicate = true;
        else used.set(r.name, r.path);
      }
      const rem = remoteOf(r.path);
      return {
        name: r.name,
        path: r.path,
        kind: r.kind,
        hidden: isHidden,
        duplicate,
        github: rem ? `${rem.owner}/${rem.repo}` : null,
        host: rem?.host || null
      };
    })
  }));
}

// The repo kind and project match are read again only when the repo's package.json / AGENTS.md or the project change.
const repoCache = new Map();
const mtimeOf = (f) => {
  try {
    return fs.statSync(f).mtimeMs;
  } catch {
    return 0;
  }
};
function repoFacts(name, dir) {
  const key = `${mtimeOf(dir)}#${mtimeOf(path.join(dir, 'package.json'))}#${mtimeOf(path.join(dir, 'AGENTS.md'))}#${mtimeOf(path.join(dir, '.git', 'config'))}#${JSON.stringify(loadProject())}`;
  const hit = repoCache.get(dir);
  if (hit && hit.key === key) return hit.value;
  let kind = 'generic';
  try {
    ({ kind } = detectKind(dir));
  } catch {
    /* unknown layout */
  }
  let github = null;
  try {
    const rem = remoteOf(dir);
    github = rem ? `${rem.owner}/${rem.repo}` : null;
  } catch {
    /* no remote */
  }
  const value = { kind, project: repoIsProject(name, dir), github };
  repoCache.set(dir, { key, value });
  return value;
}

/** True when the repo belongs to the active project (name prefix, package.json or AGENTS.md keywords). */
function repoIsProject(name, dir) {
  try {
    const pkg = readJson(path.join(dir, 'package.json')) || {};
    let agents = '';
    try {
      agents = fs.readFileSync(path.join(dir, 'AGENTS.md'), 'utf8').slice(0, 5000);
    } catch {
      agents = '';
    }
    return isProjectRepo(name, pkg, agents, loadProject());
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Restart banner: the page says so when the dashboard's files changed after this server started
// ---------------------------------------------------------------------------------------------------------------

const STARTED_AT = Date.now();
/** Bumped when the page needs new server endpoints; the page asks for a restart on a mismatch. */
export const API_VERSION = 18;
export function serverIsStale() {
  const files = [
    ...[
      'server.mjs',
      'github.mjs',
      'extras.mjs',
      'integrations.mjs',
      'custom.mjs',
      'picker.mjs',
      'rules.mjs',
      'tracker.mjs',
      'run-history.mjs',
      'run-module.mjs',
      'run-clean.mjs',
      'run-reports.mjs',
      'html-report.mjs'
    ].map((f) => path.join(HERE, f)),
    path.join(KIT, 'scripts', 'lib', 'project.mjs'),
    path.join(KIT, 'scripts', 'run-cd-tests.mjs'),
    path.join(KIT, 'hooks', 'guardrails.mjs'),
    path.join(KIT, 'recorder', 'lib.cjs') // Run history folder rule, TC pattern, test modules
  ];
  return files.some((f) => {
    try {
      return fs.statSync(f).mtimeMs > STARTED_AT + 1000;
    } catch {
      return false;
    }
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Token use of runs started here (Claude reports it at the end of every turn)
// ---------------------------------------------------------------------------------------------------------------

export const usageFile = (env = process.env) => path.join(aiHome(env), 'dashboard-usage.jsonl');

/**
 * Tokens of one turn, from Claude Code's result event. `usage` covers the main conversation only; `modelUsage` has
 * every model of the turn, sub-agents included (a review hands work to the pr-reviewer agent), so it wins when larger.
 */
export function turnTokens(ev) {
  const u = ev.usage || {};
  const main = {
    input: u.input_tokens || 0,
    output: u.output_tokens || 0,
    cacheRead: u.cache_read_input_tokens || 0,
    cacheWrite: u.cache_creation_input_tokens || 0
  };
  const mu = ev.modelUsage && typeof ev.modelUsage === 'object' ? Object.entries(ev.modelUsage) : [];
  if (!mu.length) return { ...main, models: [] };
  const all = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const [, m] of mu) {
    all.input += m.inputTokens || 0;
    all.output += m.outputTokens || 0;
    all.cacheRead += m.cacheReadInputTokens || 0;
    all.cacheWrite += m.cacheCreationInputTokens || 0;
  }
  const t = Object.fromEntries(Object.keys(main).map((k) => [k, Math.max(main[k], all[k])]));
  return { ...t, models: mu.map(([name]) => name) };
}

export function recordUsage(job, ev, env = process.env) {
  const tk = turnTokens(ev);
  const row = {
    at: new Date().toISOString(),
    label: job.label,
    action: job.action,
    kind: job.kind,
    model: job.model || tk.models.join(', ') || ev.model || '',
    repo: job.repo,
    ai: true,
    input: tk.input,
    output: tk.output,
    cacheRead: tk.cacheRead,
    cacheWrite: tk.cacheWrite,
    cost: Number.isFinite(ev.total_cost_usd) ? ev.total_cost_usd : null,
    ms: ev.duration_ms || null,
    turns: ev.num_turns || null,
    ok: !ev.is_error
  };
  job.usage = job.usage || { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
  for (const k of ['input', 'output', 'cacheRead', 'cacheWrite']) job.usage[k] += row[k];
  job.usage.cost += row.cost || 0;
  try {
    fs.mkdirSync(path.dirname(usageFile(env)), { recursive: true });
    fs.appendFileSync(usageFile(env), `${JSON.stringify(row)}\n`);
  } catch {
    /* measuring never breaks a run */
  }
  return row;
}

export function usageSummary(days = 30, env = process.env) {
  const since = Date.now() - Math.max(1, Math.min(365, Number(days) || 30)) * 86_400_000;
  const rows = readLines(usageFile(env)).filter((r) => Date.parse(r.at) >= since && r.ai !== false);
  const by = new Map();
  for (const r of rows) {
    const k = r.label || r.action;
    const o = by.get(k) || {
      command: k,
      runs: 0,
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      cost: 0,
      models: new Set()
    };
    o.runs++;
    for (const f of ['input', 'output', 'cacheRead', 'cacheWrite']) o[f] += r[f] || 0;
    o.cost += r.cost || 0;
    if (r.model) o.models.add(r.model);
    by.set(k, o);
  }
  const list = [...by.values()]
    .map((o) => ({
      ...o,
      models: [...o.models],
      processed: o.input + o.output + o.cacheRead + o.cacheWrite,
      perRun: Math.round((o.input + o.output + o.cacheRead + o.cacheWrite) / o.runs)
    }))
    .sort((a, b) => b.processed - a.processed);
  const total = list.reduce(
    (t, o) => ({
      runs: t.runs + o.runs,
      processed: t.processed + o.processed,
      cost: t.cost + o.cost,
      fresh: t.fresh + o.input + o.output
    }),
    { runs: 0, processed: 0, cost: 0, fresh: 0 }
  );
  return { days: Number(days) || 30, rows: list, total, recent: rows.slice(-15).reverse() };
}

function countSeverities(findings) {
  const counts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
  for (const f of Array.isArray(findings) ? findings : []) if (counts[f?.severity] !== undefined) counts[f.severity]++;
  return counts;
}

/** The findings file that best describes a run: final, then re-review, then the review. */
function mainFindingsFile(files) {
  const f = files.filter((n) => n.endsWith('findings.json'));
  return (
    f.find((n) => /-final-findings\.json$/.test(n)) ||
    f.find((n) => /-rereview-findings\.json$/.test(n)) ||
    f[0] ||
    null
  );
}

function fileKind(name) {
  if (name.endsWith('.pdf')) return 'pdf';
  if (name.endsWith('.html')) return 'html';
  if (name.endsWith('-pr-summary.md') || name.endsWith('.md')) return 'summary';
  if (name.endsWith('findings.json')) return 'findings';
  if (name.endsWith('scan.json')) return 'scan';
  return 'other';
}

// Reading every findings file on each page load made big reports folders slow: a run is read again only when its
// file list or its findings file changed.
const runCache = new Map();
function runSummary(runDir) {
  const files = fs.readdirSync(runDir).filter((n) => !n.startsWith('.'));
  const main = mainFindingsFile(files);
  const stat = fs.statSync(main ? path.join(runDir, main) : runDir);
  const key = `${files.join('|')}#${stat.mtimeMs}#${stat.size}`;
  const hit = runCache.get(runDir);
  if (hit && hit.key === key) return hit.value;
  const value = readRunSummary(runDir, files, main, stat);
  runCache.set(runDir, { key, value });
  return value;
}
function readRunSummary(runDir, files, main, stat) {
  const doc = main ? readJson(path.join(runDir, main)) : null;
  const s = {
    run: path.basename(runDir),
    updated: stat.mtime.toISOString(),
    files: files.map((n) => ({ name: n, kind: fileKind(n) })),
    hasFindings: !!doc
  };
  if (doc) {
    const score = typeof doc.score === 'object' && doc.score ? doc.score : { total: doc.score };
    Object.assign(s, {
      title: doc.title || null,
      prUrl: doc.prUrl || null,
      head: doc.headCommit || doc.head || null,
      merge: doc.mergeRecommendation || null,
      verdict: doc.verdict || null,
      score: Number.isFinite(score.total) ? score.total : null,
      target: Number.isFinite(score.target) ? score.target : null,
      counts: countSeverities(doc.findings),
      total: Array.isArray(doc.findings) ? doc.findings.length : 0,
      rereview: /rereview/.test(main)
    });
    // A findings file without a verdict or score (a run that did not follow the report format) used to show as
    // "Scan only". Work them out from the findings with the kit's own rule, and say so.
    const c = s.counts || {};
    s.missing = ['summary', 'mergeRecommendation', 'score', 'prUrl', 'title'].filter(
      (k) => doc[k] === undefined || doc[k] === null || doc[k] === ''
    );
    if (!s.merge && s.total >= 0) {
      s.merge = c.Critical ? 'DO NOT MERGE' : c.High ? 'MERGE WITH WAIVERS' : 'OK TO MERGE';
      s.derived = true;
    }
    if (s.score === null) {
      s.score = Math.max(
        0,
        100 - 40 * (c.Critical || 0) - 10 * (c.High || 0) - Math.min(10, 3 * (c.Medium || 0)) - Math.min(5, c.Low || 0)
      );
      s.derived = true;
    }
  }
  return s;
}

const runNo = (n) => Number(String(n).replace(/^run-/, '')) || 0;

/** Every reviewed PR in the reports folder: <reports>/<repo>/<tag>/run-<n>/… */
export function listReviews(reportsDir) {
  if (!reportsDir || !isDir(reportsDir)) return [];
  const out = [];
  for (const r of fs.readdirSync(reportsDir, { withFileTypes: true })) {
    if (!r.isDirectory() || !NAME_RE.test(r.name) || r.name === 'evals') continue;
    const repoDir = path.join(reportsDir, r.name);
    for (const t of fs.readdirSync(repoDir, { withFileTypes: true })) {
      if (!t.isDirectory() || !NAME_RE.test(t.name)) continue;
      const tagDir = path.join(repoDir, t.name);
      const runs = fs
        .readdirSync(tagDir, { withFileTypes: true })
        .filter((d) => d.isDirectory() && /^run-\d+$/.test(d.name))
        .map((d) => runSummary(path.join(tagDir, d.name)))
        .sort((a, b) => runNo(a.run) - runNo(b.run));
      if (!runs.length) continue;
      const reviewed = runs.filter((x) => x.hasFindings);
      const latest = reviewed[reviewed.length - 1] || runs[runs.length - 1];
      const pr = /^pr-(\d+)$/.exec(t.name);
      out.push({
        repo: r.name,
        tag: t.name,
        pr: pr ? Number(pr[1]) : null,
        title:
          latest.title ||
          reviewed
            .map((x) => x.title)
            .filter(Boolean)
            .pop() ||
          t.name,
        prUrl:
          reviewed
            .map((x) => x.prUrl)
            .filter(Boolean)
            .pop() || null,
        latest,
        runs: runs.map(({ files, ...rest }) => rest),
        updated: runs
          .map((x) => x.updated)
          .sort()
          .pop()
      });
    }
  }
  return out.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}

/** Resolve <reports>/<repo>/<tag>/<run>[/<file>] and refuse anything outside the reports folder. */
function safeReportPath(reportsDir, parts) {
  if (!reportsDir || parts.some((p) => !NAME_RE.test(String(p || '')))) return null;
  const base = path.resolve(reportsDir);
  const p = path.resolve(base, ...parts);
  return p.startsWith(base + path.sep) ? p : null;
}

export function getRun(reportsDir, repo, tag, run) {
  const dir = safeReportPath(reportsDir, [repo, tag, run]);
  if (!dir || !isDir(dir)) return null;
  const files = fs.readdirSync(dir).filter((n) => !n.startsWith('.'));
  const docs = files
    .filter((n) => n.endsWith('findings.json'))
    .map((n) => ({ name: n, doc: readJson(path.join(dir, n)) }))
    .filter((d) => d.doc);
  const main = mainFindingsFile(files);
  const summaryFile =
    files.find((n) => n === (main || '').replace(/-findings\.json$/, '-pr-summary.md')) ||
    files.find((n) => n.endsWith('-pr-summary.md'));
  let summaryMd = null;
  if (summaryFile) {
    try {
      summaryMd = fs.readFileSync(path.join(dir, summaryFile), 'utf8').slice(0, 200_000);
    } catch {
      summaryMd = null;
    }
  }
  let scan = null;
  if (!docs.length) {
    const sf = files.find((n) => n.endsWith('-scan.json'));
    const sd = sf ? readJson(path.join(dir, sf)) : null;
    if (sd) {
      const hits = Array.isArray(sd.mechanical) ? sd.mechanical : [];
      const counts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
      for (const h of hits) if (counts[h.severity] !== undefined) counts[h.severity]++;
      scan = {
        file: sf,
        counts,
        hits: hits.slice(0, 20).map((h) => ({
          severity: h.severity,
          rule: h.rule,
          file: h.file,
          line: h.line,
          hint: h.hint,
          snippet: String(h.snippet || '').slice(0, 200)
        })),
        total: hits.length,
        files: Array.isArray(sd.fileIndex) ? sd.fileIndex.length : null,
        diffLines: sd.diffStats?.lines ?? null,
        kind: sd.meta?.primaryKind || null,
        at: fs.statSync(path.join(dir, sf)).mtime.toISOString()
      };
    }
  }
  // The dashboard task that wrote this run, if it ran here: its output and the conversation are still open.
  const job = [...jobs.values()]
    .reverse()
    .find((j) => (j.files || []).some((f) => f.parts[0] === repo && f.parts[1] === tag && f.parts[2] === run));
  return {
    repo,
    tag,
    run,
    scan,
    job: job ? publicJob(job) : null,
    files: files.map((n) => {
      const st = fs.statSync(path.join(dir, n));
      return {
        name: n,
        kind: fileKind(n),
        size: st.size,
        at: new Date(st.mtimeMs).toISOString(),
        path: path.join(dir, n),
        parts: [repo, tag, run, n]
      };
    }),
    main,
    findings: docs,
    summaryMd
  };
}

export function history(reportsDir) {
  if (!reportsDir) return [];
  return readLines(path.join(reportsDir, 'review-history.jsonl')).sort((a, b) =>
    String(a.at).localeCompare(String(b.at))
  );
}

export function ruleIdeas(reportsDir) {
  if (!reportsDir) return [];
  return readLines(path.join(reportsDir, 'rule-candidates.jsonl'));
}

function suppressions(reportsDir, repo) {
  const f = safeReportPath(reportsDir, [repo, 'learned-suppressions.yml']);
  try {
    return f ? fs.readFileSync(f, 'utf8').slice(0, 100_000) : '';
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Agents and commands the kit ships (and agents the user added to Claude Code)
// ---------------------------------------------------------------------------------------------------------------

function frontMatter(text) {
  const m = String(text)
    .replace(/\r\n/g, '\n')
    .match(/^---\n([\s\S]*?)\n---/);
  const f = {};
  if (!m) return f;
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (kv) f[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return f;
}

let catalogCache = null;
export function catalog(env = process.env) {
  if (catalogCache && Date.now() - catalogCache.at < 30_000) return catalogCache.data;
  const userClaude = path.join(env.AI_KIT_USER_HOME || os.homedir(), '.claude');
  const sources = [
    { dir: path.join(KIT, 'agents'), kind: 'agent', source: 'kit' },
    { dir: path.join(KIT, 'code-review', 'claude', 'agents'), kind: 'agent', source: 'review kit' },
    { dir: path.join(userClaude, 'agents'), kind: 'agent', source: 'yours' },
    { dir: path.join(KIT, 'commands'), kind: 'command', source: 'kit' },
    { dir: path.join(KIT, 'code-review', 'cursor', 'commands'), kind: 'command', source: 'review kit' },
    { dir: path.join(userClaude, 'commands'), kind: 'command', source: 'yours' }
  ];
  const agents = [];
  const commands = [];
  for (const src of sources) {
    let files = [];
    try {
      files = fs.readdirSync(src.dir).filter((f) => f.endsWith('.md'));
    } catch {
      continue;
    }
    for (const f of files) {
      let text = '';
      try {
        text = fs.readFileSync(path.join(src.dir, f), 'utf8');
      } catch {
        continue;
      }
      const fm = frontMatter(text);
      const name = (fm.name || f.replace(/\.md$/, '')).trim();
      if (!NAME_RE.test(name)) continue;
      const description = String(fm.description || '').slice(0, 400);
      const list = src.kind === 'agent' ? agents : commands;
      if (list.some((x) => x.name === name)) continue; // the kit's copy wins over an installed copy
      const item = { name, description, source: src.source };
      if (src.kind === 'agent') {
        item.model = fm.model || 'inherit';
        item.tools = fm.tools || '';
        // Read-only first (the reviewer "writes the findings JSON" but never edits code); then anything that writes or applies.
        item.writes = /read-only|review-only|no file-editing/i.test(description)
          ? false
          : /\b(writes?|edits?|apply|fix(es)?)\b/i.test(description)
            ? true
            : null;
      } else {
        item.script = /\bno model\b/i.test(description);
        item.reviewOnly = /review-only|read-only|never edits/i.test(description);
        item.changes = CHANGING_COMMANDS.has(name);
        item.terminalOnly = TERMINAL_ONLY.has(name);
        if (name === 'dashboard') continue;
      }
      list.push(item);
    }
  }
  const data = { agents, commands };
  catalogCache = { at: Date.now(), data };
  return data;
}

// ---------------------------------------------------------------------------------------------------------------
// Actions: the only things the buttons can run
// ---------------------------------------------------------------------------------------------------------------

const kitScript = (rel) => path.join(KIT, ...rel.split('/'));
const nodeRun = (rel, args = []) => ({ cmd: process.execPath, args: [kitScript(rel), ...args] });

/**
 * need: inputs to check (repo = one of the listed repos, prUrl = a GitHub PR link).
 * writes: true when the action changes a file (the page asks first).
 * ai: runs Claude Code (takes minutes, uses tokens).
 */
/** Script-only kit commands: the token saver runs these scripts directly instead of asking Claude. */
export const SCRIPT_COMMANDS = {
  check: 'scripts/run-check.mjs',
  doctor: 'scripts/run-doctor.mjs',
  help: 'scripts/run-help.mjs',
  'kit-help': 'scripts/run-help.mjs',
  'qa triage': 'scripts/run-qa-triage.mjs',
  'qa history': 'scripts/run-qa-history.mjs',
  'qa locators': 'scripts/run-qa-locators.mjs',
  'qa coverage': 'scripts/run-qa-coverage.mjs',
  'qa preflight': 'scripts/run-qa-preflight.mjs',
  'qa impact': 'scripts/run-qa-impact.mjs',
  'qa defects': 'scripts/run-qa-defects.mjs',
  'qa report': 'scripts/run-qa-report.mjs',
  'qa rerun': 'scripts/run-qa-rerun.mjs'
};

/** "/qa triage --top 10" → { name: 'qa triage', script, args } when it is a script-only command. */
export function scriptCommandOf(line) {
  const t = String(line || '')
    .trim()
    .replace(/^\//, '');
  const words = t.split(/\s+/).filter(Boolean);
  for (const n of [2, 1]) {
    const name = words.slice(0, n).join(' ').toLowerCase();
    if (SCRIPT_COMMANDS[name] && fs.existsSync(kitScript(SCRIPT_COMMANDS[name]))) {
      const args = words.slice(n);
      if (args.some((a) => !/^[\w@#:/.,=+%-]{1,200}$/.test(a))) {
        return { error: 'the arguments have unexpected characters' };
      }
      return { name, script: SCRIPT_COMMANDS[name], args };
    }
  }
  return null;
}

const REVIEW_COMMANDS = new Set([
  'pr-code-review',
  're-review',
  'review-report',
  'address-review',
  'verify-code',
  'verify-functional',
  'dismiss-finding',
  'update-rules',
  'review-help'
]);
/** Which model setting a run uses. */
function taskKind(action, params) {
  if (['ai-review', 'ai-rereview', 'ai-verify'].includes(action)) return 'review';
  if (action === 'ai-triage') return 'tests';
  if (action === 'ai-agent') return params.agent === 'pr-reviewer' ? 'review' : 'agents';
  if (action === 'ai-command') return REVIEW_COMMANDS.has(params.command) ? 'review' : 'tests';
  return 'ask';
}

export const ACTIONS = {
  doctor: {
    label: 'Health check',
    group: 'health',
    need: ['repo'],
    run: (p) => nodeRun('scripts/run-doctor.mjs', ['--repo', p.repo.path])
  },
  check: {
    label: 'Quality check (/check)',
    group: 'tests',
    need: ['repo'],
    writes: 'writes the scan report',
    cwd: 'repo',
    run: () => nodeRun('scripts/run-check.mjs')
  },
  'qa-triage': {
    label: 'Triage last test run',
    group: 'tests',
    need: ['repo'],
    cwd: 'repo',
    run: () => nodeRun('scripts/run-qa-triage.mjs')
  },
  'qa-history': {
    label: 'Test run history',
    group: 'tests',
    need: ['repo'],
    cwd: 'repo',
    run: () => nodeRun('scripts/run-qa-history.mjs')
  },
  'qa-locators': {
    label: 'Fragile locators',
    group: 'tests',
    need: ['repo'],
    cwd: 'repo',
    run: () => nodeRun('scripts/run-qa-locators.mjs')
  },
  'qa-coverage': {
    label: 'Test coverage',
    group: 'tests',
    need: ['repo'],
    cwd: 'repo',
    run: () => nodeRun('scripts/run-qa-coverage.mjs')
  },
  'qa-preflight': {
    label: 'Pre-run check',
    group: 'tests',
    need: ['repo'],
    cwd: 'repo',
    run: () => nodeRun('scripts/run-qa-preflight.mjs')
  },
  'review-trends': {
    label: 'Review trends report',
    group: 'reviews',
    need: [],
    run: (p, s) => nodeRun('code-review/scripts/review-trends.mjs', ['--root', s.root])
  },
  dismiss: {
    label: 'Mark finding as false positive',
    group: 'reviews',
    need: ['repo', 'rule', 'file', 'reason'],
    writes: 'adds the finding to the learned false positives, so the next scan skips it',
    run: (p) =>
      nodeRun('code-review/scripts/dismiss-finding.mjs', [
        '--rule',
        p.rule,
        '--path',
        p.file,
        '--reason',
        p.reason,
        '--days',
        String(p.days || 180),
        '--repo',
        p.repo.path
      ])
  },
  'ai-review': {
    label: 'AI review of a PR',
    group: 'reviews',
    ai: true,
    need: ['repo', 'prUrl'],
    cwd: 'repo',
    prompt: (p) => `/pr-code-review ${p.prUrl}`
  },
  'ai-rereview': {
    label: 'AI re-review of a PR',
    group: 'reviews',
    ai: true,
    need: ['repo', 'prUrl'],
    cwd: 'repo',
    prompt: (p) => `/re-review ${p.prUrl}`
  },
  'ai-verify': {
    label: 'AI self-review before push',
    group: 'reviews',
    ai: true,
    need: ['repo'],
    cwd: 'repo',
    prompt: () => '/verify-code'
  },
  'ai-triage': {
    label: 'AI triage of failed tests',
    group: 'tests',
    ai: true,
    need: ['repo'],
    cwd: 'repo',
    prompt: () => '/qa triage'
  },
  'ai-agent': {
    label: 'Run an agent',
    group: 'agents',
    ai: true,
    need: ['repo', 'agent', 'task'],
    cwd: 'repo',
    prompt: (p) => `Use the ${p.agent} subagent for this task. ${p.task}`
  },
  'ai-command': {
    label: 'Run a kit command',
    group: 'agents',
    ai: true,
    need: ['repo', 'command'],
    cwd: 'repo',
    prompt: (p) => `/${p.command}${p.args ? ` ${p.args}` : ''}`
  },
  'ai-ask': {
    label: 'Ask Claude',
    group: 'agents',
    ai: true,
    need: ['repo', 'task'],
    cwd: 'repo',
    prompt: (p) => p.task
  },
  'run-eval': {
    label: 'Score a review (eval)',
    group: 'health',
    need: [],
    run: (p) => nodeRun('scripts/run-evals.mjs', ['--case', p.caseId, '--run-dir', p.runDir, '--cases-dir', p.casesDir])
  },
  'script-command': {
    label: 'Kit script',
    group: 'agents',
    need: ['repo', 'line'],
    cwd: 'repo',
    run: (p) => nodeRun(p.script.script, p.script.args)
  }
};

const cleanText = (v, max) =>
  String(v ?? '')
    // eslint-disable-next-line no-control-regex -- strips control characters on purpose
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim()
    .slice(0, max);

/** Check the inputs for an action. Returns { params } or { error }. */
export function checkParams(action, input, ctx) {
  const def = ACTIONS[action];
  if (!def) return { error: 'unknown action' };
  const p = {};
  for (const k of def.need) {
    if (k === 'repo') {
      const repo = ctx.repos.find((r) => r.name === input.repo);
      if (!repo) return { error: 'pick one of the listed repos' };
      p.repo = repo;
    } else if (k === 'prUrl') {
      const u = cleanText(input.prUrl, 300);
      if (!PR_URL_RE.test(u)) {
        return { error: 'paste a GitHub pull request link, like https://github.com/org/repo/pull/12' };
      }
      p.prUrl = u.replace(/\/$/, '');
    } else if (k === 'rule') {
      const v = cleanText(input.rule, 200);
      if (!/^[A-Za-z0-9 _./*:-]+$/.test(v)) return { error: 'rule id has unexpected characters' };
      p.rule = v.split('/')[0].trim();
    } else if (k === 'file') {
      const v = cleanText(input.file, 300).replace(/:\d+(-\d+)?$/, '');
      if (!v || /(^|[\\/])\.\.([\\/]|$)/.test(v) || path.isAbsolute(v) || !/^[A-Za-z0-9 _./*@()[\]{}+-]+$/.test(v)) {
        return { error: 'file must be a path inside the repo' };
      }
      p.file = v;
    } else if (k === 'agent') {
      const a = catalog().agents.find((x) => x.name === input.agent);
      if (!a) return { error: 'pick one of the listed agents' };
      p.agent = a.name;
    } else if (k === 'command') {
      const c = catalog().commands.find((x) => x.name === input.command);
      if (!c) return { error: 'pick one of the listed commands' };
      if (TERMINAL_ONLY.has(c.name)) {
        return {
          error: `/${c.name} commits and pushes, and the dashboard never does that: run it yourself in a terminal (Terminal button)`
        };
      }
      p.command = c.name;
      p.changes = CHANGING_COMMANDS.has(c.name);
      const args = cleanText(input.args, 500);
      if (args && !/^[\w\s@#:/.,=+()'"?!&%-]*$/u.test(args)) {
        return { error: 'the arguments have unexpected characters' };
      }
      p.args = args;
    } else if (k === 'line') {
      const sc = scriptCommandOf(input.line);
      if (!sc) return { error: 'not a script-only kit command' };
      if (sc.error) return sc;
      p.script = sc;
    } else if (k === 'task') {
      const v = cleanText(input.task, 4000);
      if (v.length < 3) return { error: 'say what you want done' };
      p.task = v;
    } else if (k === 'reason') {
      const v = cleanText(input.reason, 400);
      if (v.length < 5) return { error: 'say why it is not a problem (a few words)' };
      p.reason = v;
    }
  }
  if (def.ai) {
    p.allowEdits = input.allowEdits === true;
    // /update-rules needs the edit tools; the guardrails keep its changes inside the kit (and the reports folder).
    if (p.command === 'update-rules') p.allowEdits = true;
    else if (p.allowEdits && ctx.settings && !ctx.settings.allowEdits) {
      return {
        error:
          'file edits from the dashboard are off (Settings → Safety). Turn them on there first, or make the change yourself'
      };
    }
    p.focus = Object.hasOwn(FOCUS, input.focus) ? input.focus : 'auto';
    p.depth = input.depth === 'quick' ? 'quick' : 'full';
    p.useLocal = input.useLocal !== false;
    p.useMine = input.useMine !== false;
    const m = cleanText(input.model, 60);
    if (m && !MODEL_RE.test(m)) return { error: 'unknown model name' };
    p.model = m || null;
    p.instructions = cleanText(input.instructions, 4000);
    p.gapPass = input.gapPass === true;
    const pc = input.prContext;
    if (pc && typeof pc === 'object') {
      const br = (v) => (typeof v === 'string' && /^[\w./-]{1,200}$/.test(v) ? v : null);
      const n = Number(pc.number);
      if (Number.isInteger(n) && n > 0) {
        p.prContext = {
          number: n,
          head: br(pc.head),
          base: br(pc.base),
          sha: /^[0-9a-f]{7,40}$/i.test(pc.sha || '') ? pc.sha : null
        };
      }
    }
    const att = resolveAttachments(input.attachments, ctx.env);
    if (att.error) return att;
    p.attachments = att.files;
  }
  if (action === 'dismiss') {
    const d = Number(input.days);
    p.days = Number.isInteger(d) && d >= 1 && d <= 730 ? d : 180;
  }
  // A PR is reviewed in its own repo. Checked here with git (no tokens): a run started in another repo searched the
  // other folders for the right one and wrote its report into the wrong repo's folder.
  const prRef = p.prUrl || (p.command && REVIEW_COMMANDS.has(p.command) ? p.args : '');
  const pm = /https?:\/\/[^/\s]+\/([^/\s]+)\/([^/\s]+?)(?:\.git)?\/pull\/(\d+)/i.exec(prRef || '');
  if (pm && p.repo) {
    const want = pm[2].toLowerCase();
    const remoteName = (r) => {
      try {
        return (remoteOf(r.path)?.repo || '').replace(/\.git$/, '').toLowerCase();
      } catch {
        return '';
      }
    };
    if (p.repo.name.toLowerCase() !== want) {
      const own = remoteName(p.repo);
      if (own !== want) {
        const match =
          ctx.repos.find((r) => r.name.toLowerCase() === want) ||
          ctx.repos.find((r) => r !== p.repo && remoteName(r) === want);
        if (match) {
          p.repoNote = `This pull request is in ${match.name}, so the run uses ${match.name} instead of ${p.repo.name}.`;
          p.repo = match;
        } else if (own) {
          return {
            error: `This pull request belongs to ${pm[1]}/${pm[2]}, and ${p.repo.name} is ${own}. Clone ${pm[2]} into your repos folder, or pick a PR of ${p.repo.name}.`
          };
        }
      }
    }
  }
  return { params: p };
}

let claudeCache = null;
function findClaude(settings) {
  if (settings.claudePath) return settings.claudePath;
  if (claudeCache) return claudeCache;
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8' });
  const lines = String(r.stdout || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  claudeCache = lines.find((l) => /\.exe$/i.test(l)) || lines.find((l) => /\.(cmd|bat)$/i.test(l)) || lines[0] || null;
  return claudeCache;
}

const winQuote = (a) => (/^[A-Za-z0-9_\-.:/\\=,@]+$/.test(a) ? a : `"${String(a).replace(/"/g, '""')}"`);

/** How to start Claude Code with these arguments on this machine (a .cmd shim on Windows needs cmd.exe). */
function claudeCommand(settings, args) {
  const claude = findClaude(settings);
  if (!claude) return { error: 'Claude Code was not found. Install it, or set its path in Settings.' };
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(claude)) {
    return {
      cmd: 'cmd.exe',
      args: ['/d', '/s', '/c', `"${[claude, ...args].map(winQuote).join(' ')}"`],
      verbatim: true
    };
  }
  return { cmd: claude, args };
}

const EDIT_TOOLS = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'];
export const PUBLISH_TOOLS = [
  'git push',
  'git commit',
  'git reset',
  'git merge',
  'git rebase',
  'git tag',
  'gh pr merge',
  'gh pr create',
  'gh pr comment',
  'gh pr review',
  'gh pr close',
  'gh issue create',
  'gh issue comment'
].map((c) => `Bash(${c}:*)`);
/** The tools an AI run may use: the Settings list, plus the file-editing tools when the user allowed edits. */
// Plain read-only shell steps Claude takes on its own (cd into the repo, list a folder, count lines). In the terminal
// you approve them once; a dashboard run cannot ask, so without these each one was refused and Claude tried again
// another way, which made dashboard runs slower than the same command in the terminal.
export const READ_SHELL = [
  'Bash(cd:*)',
  'Bash(ls:*)',
  'Bash(pwd:*)',
  'Bash(wc:*)',
  'Bash(head:*)',
  'Bash(tail:*)',
  'Bash(echo:*)'
];
// The pr-reviewer agent has no Write tool: it saves the findings file with `cat > file <<EOF`. Allowed only when the
// guardrail hook is installed, because the hook is what keeps that write inside the reports and temp folders (and
// stops cat from reading secret files).
export const GUARDED_SHELL = ['Bash(cat:*)'];
let hookSeen = { at: 0, on: false };
export function guardHookInstalled(env = process.env) {
  if (Date.now() - hookSeen.at < 60_000) return hookSeen.on;
  const claudeHome = env.CLAUDE_HOME || path.join(env.AI_KIT_USER_HOME || os.homedir(), '.claude');
  let on = false;
  try {
    on = /guardrails\.mjs/.test(
      JSON.stringify(JSON.parse(fs.readFileSync(path.join(claudeHome, 'settings.json'), 'utf8')).hooks || {})
    );
  } catch {
    on = false;
  }
  hookSeen = { at: Date.now(), on };
  return on;
}
export function toolsFor(settings, allowEdits) {
  const list = String(settings.allowedTools || DEFAULT_TOOLS)
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  for (const t of READ_SHELL) if (!list.includes(t)) list.push(t);
  if (guardHookInstalled()) for (const t of GUARDED_SHELL) if (!list.includes(t)) list.push(t);
  if (allowEdits) for (const t of EDIT_TOOLS) if (!list.includes(t)) list.push(t);
  return list.join(',');
}

/** Through a Windows .cmd shim the prompt passes cmd.exe: drop the characters it would expand or treat as quotes. */
function safePrompt(text, settings) {
  const claude = findClaude(settings) || '';
  return process.platform === 'win32' && /\.(cmd|bat)$/i.test(claude)
    ? String(text).replace(/["%^!\r\n]/g, ' ')
    : String(text);
}

const GAP_PASS =
  'After the kit checklist and the open review, do one more pass as a second reviewer: look for what the checklist and rules did not cover ' +
  '(logic errors, missing cases, risky assumptions, security, test gaps). Report each new finding with file:line evidence, source "open-review"; ' +
  'if you cannot prove it, list it as a question, not a finding.';

/** Extra text for Claude's system prompt: standing instructions, this run's notes, attachments, the gap pass. */
const GROUNDING =
  'Started from the AI kit dashboard. Work only from what you can check: repository files, kit script output, git and gh. ' +
  'Never invent file paths, line numbers, PR details, test results or rule ids; if something cannot be checked, say so and ask instead of guessing. ' +
  'Prefer the kit scripts for mechanical steps and keep tool output short (grep, ranges) to save tokens. ' +
  'Stay in the repo you were started in (the working folder): do not list or search other repos or parent folders unless the user asks. ' +
  'When the repo, the PR or the scope is unclear, or a step would be slow or costly (installing packages, running a whole test suite, reading many files), ' +
  'stop and ask one short question with numbered options instead of guessing or exploring; the user answers in the chat and the run continues from there. ' +
  'Run sub-agents in the foreground and wait for their result before you finish: this run ends when you stop, so a background agent would be cut off and its result lost. ' +
  'Find files with the Glob and Grep tools (find and dir are not available here). ' +
  'Finish with the result in a few lines (for a review: verdict, score as a percentage, counts, report paths) and then 2 to 4 numbered next steps the user can reply with.';

export function extraSystemPrompt(kind, params, settings) {
  const parts = [GROUNDING];
  const si = settings.instructions || {};
  if (si.all) parts.push(`Standing instructions from the user:\n${si.all}`);
  const group = kind === 'review' ? 'review' : kind === 'tests' || kind === 'agents' ? 'tests' : null;
  if (group && si[group]) {
    parts.push(`Standing instructions for ${group === 'review' ? 'reviews' : 'testing'}:\n${si[group]}`);
  }
  if (params.instructions) {
    parts.push(
      `Extra instructions for this run, from the user (apply them in addition to the kit rules and checklist):\n${params.instructions}`
    );
  }
  if (params.attachments?.length) {
    parts.push(
      `The user attached these files for this work. Read them with the Read tool and use them (test cases, scripts, specs):\n${params.attachments.map((f) => `- ${f}`).join('\n')}`
    );
  }
  if (params.prContext?.head) {
    const c = params.prContext;
    parts.push(
      `GitHub says pull request #${c.number} has head branch "${c.head}"${c.base ? ` and base "${c.base}"` : ''}${c.sha ? ` (head commit ${c.sha})` : ''}. ` +
        'Review that branch (fetch it from origin); the branch checked out locally may be a different one. Do not switch the gh account or change auth settings.'
    );
  }
  if (params.gapPass) parts.push(GAP_PASS);
  if (kind === 'review' && params.focus && FOCUS[params.focus]) {
    parts.push(
      `The user says this change is ${FOCUS[params.focus]}. Use that as the primary kind (and its lens) even if the scan guesses another; ` +
        'if the scan clearly disagrees, say so in one line. Still apply the surface lenses the scan lists for the other changed files.'
    );
  }
  if (kind === 'review' && params.depth === 'quick') {
    parts.push(
      'Quick review: run the scan, read the brief, confirm or dismiss the scan hits and review the Critical / High risk hunks it slices. ' +
        'Skip the open-review research and the gap pass, do not walk every lens row. Still write the findings JSON and the report (last step), and say at the top that this was a quick review.'
    );
  }
  if (params.command === 'update-rules') {
    const dir = localRulesDir();
    parts.push(
      "Started from the dashboard: put accepted rules into this machine's LOCAL rules, not into the kit files. " +
        `They are overlays in ${dir}: local-general.md, local-ui-testing.md, local-api-testing.md, local-frontend.md, local-backend.md (one per lens; the review reads them like any overlay). ` +
        'Append one table row per rule (| Id | Gate | Check | Flag when |) with the next free id of that file (LOC-GEN-n, LOC-UI-n, LOC-API-n, LOC-FE-n, LOC-BE-n); create the file with the same front matter and header as the others if it is missing ' +
        `(front matter: name: local-<lens>, appliesTo: ${Object.entries(LOCAL_LENSES)
          .map(([k, v]) => `${k} → [${v.appliesTo.join(', ')}]`)
          .join('; ')}). ` +
        'A scan-rule (regex) proposal becomes a lens row here too. Do not edit the kit, do not run the kit tests or install, do not commit. ' +
        `Record decisions with node "${path.join(KIT, 'code-review', 'scripts', 'rule-candidates.mjs')}" decide … as usual. Tell the user the rules are active on this machine now and that Rules → Export shares them.`
    );
  }
  // Reviews follow the command exactly as in the terminal, including handing the work to the pr-reviewer agent: an
  // earlier "do it yourself" note made dashboard reviews skip the agent and its report format (no summary, no score).
  if (kind === 'review' && params.useLocal === false) {
    parts.push(
      'For this review the user switched off their local rules: skip the overlays whose name starts with local- even if the scan lists them.'
    );
  }
  const mine = params.useMine === false ? {} : rulesPrompt(settings, process.env, kind);
  if (mine.text) parts.push(mine.text);
  return parts.join('\n\n');
}

export function claudeArgs(prompt, params, settings, kind, { resume } = {}) {
  const args = ['-p', safePrompt(prompt, settings)];
  if (resume) args.push('--resume', resume);
  args.push('--output-format', 'stream-json', '--verbose', '--allowedTools', toolsFor(settings, params.allowEdits));
  // Never from the dashboard: commit, push, merge, rebase or post to GitHub (the M8 guardrail blocks the rest).
  const blocked = ['WebFetch', 'WebSearch', ...PUBLISH_TOOLS];
  if (!params.allowEdits) blocked.push(...EDIT_TOOLS);
  args.push('--disallowedTools', blocked.join(','));
  const model = params.model || settings.models?.[kind] || '';
  if (model) args.push('--model', model);
  if (Number.isInteger(settings.maxTurns) && settings.maxTurns > 0) args.push('--max-turns', String(settings.maxTurns));
  const extra = extraSystemPrompt(kind, params, settings);
  if (extra) args.push('--append-system-prompt', safePrompt(extra, settings));
  const dirs = new Set((params.attachments || []).map((f) => path.dirname(f)));
  // /update-rules reads the kit and writes this machine's local rules (both outside the repo).
  if (params.command === 'update-rules') {
    dirs.add(KIT);
    const lr = localRulesDir();
    fs.mkdirSync(lr, { recursive: true });
    dirs.add(lr);
  }
  const mine = rulesPrompt(settings, process.env, kind);
  if (mine.dir) dirs.add(mine.dir);
  for (const d of dirs) args.push('--add-dir', d);
  return args;
}

function commandFor(def, params, settings, action) {
  if (!def.ai) return def.run(params, settings);
  return claudeCommand(settings, claudeArgs(def.prompt(params), params, settings, taskKind(action, params)));
}

/** Run a short Claude Code command (claude mcp …) and wait for it. */
function runClaudeSync(settings, args, cwd) {
  const c = claudeCommand(settings, args);
  if (c.error) return { error: c.error };
  const r = spawnSync(c.cmd, c.args, {
    cwd: cwd && isDir(cwd) ? cwd : os.homedir(),
    encoding: 'utf8',
    timeout: 60_000,
    windowsHide: true,
    windowsVerbatimArguments: !!c.verbatim
  });
  if (r.error) return { error: r.error.message };
  if (r.status !== 0) {
    return {
      error: String(r.stderr || r.stdout || `exit ${r.status}`)
        .trim()
        .slice(0, 400)
    };
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------------------------------------------

const jobs = new Map();
let jobSeq = 0;

function pushLog(job, kind, raw) {
  if (!raw) return;
  const text = job.redact ? job.redact(raw) : raw;
  const entry = { t: Date.now(), kind, text };
  job.size += text.length;
  if (job.size > MAX_LOG) {
    if (!job.truncated) {
      job.truncated = true;
      job.log.push({ t: Date.now(), kind: 'info', text: '… output is very long; the rest is not kept here.' });
    }
  } else job.log.push(entry);
  for (const l of job.listeners) l({ type: 'log', entry });
}

/** Claude stream-json events → short readable lines. */
export function describeClaudeEvent(ev) {
  if (!ev || typeof ev !== 'object') return [];
  if (ev.type === 'system' && ev.subtype === 'init') {
    return [{ kind: 'info', text: `Claude ${ev.session_id ? 'session ready' : 'started'} (${ev.model || 'model'})` }];
  }
  if (ev.type === 'assistant' && Array.isArray(ev.message?.content)) {
    const out = [];
    for (const c of ev.message.content) {
      if (c.type === 'text' && c.text?.trim()) out.push({ kind: 'text', text: c.text.trim() });
      if (c.type === 'tool_use') {
        const i = c.input || {};
        const what = i.command || i.file_path || i.pattern || i.description || i.path || '';
        out.push({ kind: 'tool', text: `${c.name}${what ? `: ${String(what).slice(0, 240)}` : ''}` });
      }
    }
    return out;
  }
  if (ev.type === 'result') {
    const secs = ev.duration_ms ? ` in ${Math.round(ev.duration_ms / 1000)} s` : '';
    const cost = Number.isFinite(ev.total_cost_usd) ? ` · about $${ev.total_cost_usd.toFixed(2)}` : '';
    const out = [
      {
        kind: ev.is_error ? 'error' : 'done',
        text: `${ev.is_error ? 'Claude stopped with an error' : 'Claude finished'}${secs}${cost}`
      }
    ];
    if (ev.result && typeof ev.result === 'string') out.push({ kind: 'result', text: ev.result });
    return out;
  }
  return [];
}

/** Files written under the reports folder since a run started: the PDF, summary and findings it produced. */
function filesSince(reportsDir, sinceMs) {
  if (!reportsDir || !isDir(reportsDir)) return [];
  const out = [];
  const walk = (dir, parts) => {
    if (parts.length > 3 || out.length >= 40) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (!NAME_RE.test(e.name) || e.name === 'evals') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, [...parts, e.name]);
      else if (parts.length === 3 && /\.(pdf|html|md|json)$/.test(e.name)) {
        try {
          const st = fs.statSync(p);
          if (st.mtimeMs >= sinceMs - 1000) {
            out.push({
              parts: [...parts, e.name],
              name: e.name,
              kind: fileKind(e.name),
              at: new Date(st.mtimeMs).toISOString(),
              size: st.size,
              path: p
            });
          }
        } catch {
          /* gone */
        }
      }
    }
  };
  walk(reportsDir, []);
  const order = { pdf: 0, summary: 1, html: 2, findings: 3, scan: 4, other: 5 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

/** Choices a reply can take, read from Claude's last message: `yes pdf`, (yes/no), "Reply: yes" … */
export function replyOptions(text) {
  const t = String(text || '');
  const found = [];
  const add = (v) => {
    const s = String(v || '')
      .trim()
      .replace(/[.:;,]+$/, '');
    if (
      s &&
      s.length <= 40 &&
      /^[a-z0-9][a-z0-9 _/-]*$/i.test(s) &&
      !found.some((x) => x.toLowerCase() === s.toLowerCase())
    ) {
      found.push(s);
    }
  };
  for (const m of t.matchAll(/\breply(?:\s+with)?\s*[:-]?\s*\**\s*[`"“]([^`"”\n]{1,40})[`"”]/gi)) add(m[1]);
  for (const m of t.matchAll(/`((?:yes|no|ok|apply|skip|fix|preview|post|all|none)(?: [a-z0-9-]{1,20}){0,3})`/gi)) {
    add(m[1]);
  }
  for (const m of t.matchAll(
    /^\s*[-*]\s*`?((?:yes|no|ok|reject|skip|apply|all|none)(?: [a-z0-9,-]{1,20}){0,3})`?\s*(?:→|->|—|:)/gim
  )) {
    add(m[1].replace(/\s*,\s*/g, ','));
  }
  if (/\((?:yes|y)\s*\/\s*(?:no|n)\)|\byes or no\b/i.test(t)) ['yes', 'no'].forEach(add);
  return found.slice(0, 6);
}

// The environment of the server that started the jobs: usage rows go to its kit home (a test's temp home, not ~/.ai-kit).
let serverEnv = process.env;

function newJob(action, label, params, extra = {}) {
  const id = `j${++jobSeq}-${crypto.randomBytes(3).toString('hex')}`;
  const job = {
    id,
    action,
    label,
    ai: false,
    target: params.prUrl || params.agent || params.command || params.repo?.name || '',
    repo: params.repo?.name || null,
    status: 'running',
    startedAt: new Date().toISOString(),
    endedAt: null,
    exitCode: null,
    log: [],
    size: 0,
    listeners: new Set(),
    proc: null,
    sessionId: null,
    turns: 0,
    options: [],
    files: [],
    lastResult: '',
    allowEdits: false,
    redact: makeRedactor(secretValues(integrationPaths().envFile)),
    usageEnv: serverEnv,
    ...extra
  };
  jobs.set(id, job);
  return job;
}

/** Start one process for a job (the first run, or a reply that resumes the Claude session). */
function runTurn(job, c, cwd, reportsDir) {
  const extraEnv = { ...(reportsDir ? { CODE_REVIEW_REPORTS_DIR: reportsDir } : {}), ...(job.envOverride || {}) };
  const turnStart = Date.now();
  job.status = 'running';
  job.endedAt = null;
  job.exitCode = null;
  job.stopped = false;
  job.options = [];
  job.turns++;
  job.cwd = cwd;
  job.shownCommand = displayCommand(c);
  for (const l of job.listeners) l({ type: 'turn', job: publicJob(job) });
  const proc = spawn(c.cmd, c.args, {
    cwd,
    // Reviews started here write to the reports folder this dashboard shows.
    env: {
      ...(job.plainEnv ? process.env : integrationEnv(integrationPaths())),
      ...extraEnv,
      ...guardEnv(job, reportsDir),
      FORCE_COLOR: '0',
      NO_COLOR: '1',
      AI_KIT_DASHBOARD: '1'
    },
    windowsHide: true,
    windowsVerbatimArguments: !!c.verbatim,
    detached: process.platform !== 'win32',
    stdio: ['ignore', 'pipe', 'pipe']
  });
  job.proc = proc;
  let buf = '';
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (d) => {
    if (!job.ai) return pushLog(job, 'out', d);
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let ev = null;
      try {
        ev = JSON.parse(line);
      } catch {
        pushLog(job, 'out', `${line}\n`);
        continue;
      }
      if (typeof ev.session_id === 'string' && /^[A-Za-z0-9-]{8,80}$/.test(ev.session_id)) {
        job.sessionId = ev.session_id;
      }
      if (ev.type === 'result' && typeof ev.result === 'string') job.lastResult = job.redact(ev.result);
      if (ev.type === 'result') recordUsage(job, ev, job.usageEnv);
      trackSteps(job, ev);
      for (const e of describeClaudeEvent(ev)) pushLog(job, e.kind, e.text);
    }
  });
  proc.stderr.setEncoding('utf8');
  proc.stderr.on('data', (d) => pushLog(job, 'err', d));
  proc.on('error', (e) => {
    pushLog(job, 'error', `Could not start: ${e.message}`);
    finish(job, -1, reportsDir, turnStart);
  });
  proc.on('close', (code) => finish(job, code, reportsDir, turnStart));
}

// The run's flow: every tool call with its start, end, parent (a sub-agent's steps hang under its Task / Agent call)
// and whether it was blocked. Drawn as the Flow graph and used to explain where the time went.
const MAX_STEPS = 600;
const BLOCKED_RE = /permission|not allowed|denied|blocked by|guardrail|requires approval|was blocked/i;
export function trackSteps(job, ev, now = Date.now()) {
  if (!ev || typeof ev !== 'object') return;
  job.flow ||= {
    steps: [],
    startedAt: Date.parse(job.startedAt) || now,
    firstEventAt: null,
    turnStarts: [],
    denials: [],
    usage: {}
  };
  const f = job.flow;
  f.usage ||= {};
  // Live tokens: every API reply carries its usage; a reply streams in pieces with the same id, so keep the largest.
  const u = ev.type === 'assistant' ? ev.message?.usage : null;
  if (u && typeof u === 'object') {
    const key = String(ev.message?.id || `m${Object.keys(f.usage).length}`);
    const old = f.usage[key] || {};
    const pick = (k) => Math.max(Number(old[k]) || 0, Number(u[k]) || 0);
    f.usage[key] = {
      input_tokens: pick('input_tokens'),
      output_tokens: pick('output_tokens'),
      cache_read_input_tokens: pick('cache_read_input_tokens'),
      cache_creation_input_tokens: pick('cache_creation_input_tokens')
    };
  }
  if (f.firstEventAt === null) f.firstEventAt = now;
  if (ev.type === 'system' && ev.subtype === 'init') f.turnStarts.push(now);
  const parent = typeof ev.parent_tool_use_id === 'string' ? ev.parent_tool_use_id : null;
  const content = Array.isArray(ev.message?.content) ? ev.message.content : [];
  if (ev.type === 'assistant') {
    for (const c of content) {
      if (c.type === 'text' && c.text?.trim() && f.steps.length < MAX_STEPS) {
        f.steps.push({
          id: `t${f.steps.length}`,
          name: 'Text',
          what: String(c.text).trim().slice(0, 140),
          start: now,
          end: now,
          parent
        });
      }
      if (c.type !== 'tool_use' || f.steps.length >= MAX_STEPS) continue;
      const i = c.input || {};
      const what = String(
        i.command || i.file_path || i.pattern || i.description || i.path || i.subagent_type || ''
      ).slice(0, 300);
      f.steps.push({
        id: String(c.id || `s${f.steps.length}`),
        name: String(c.name || 'tool'),
        what: job.redact ? job.redact(what) : what,
        agent: i.subagent_type ? String(i.subagent_type).slice(0, 60) : undefined,
        start: now,
        end: null,
        parent
      });
    }
  }
  if (ev.type === 'user') {
    for (const c of content) {
      if (c.type !== 'tool_result') continue;
      const st = f.steps.find((x) => x.id === c.tool_use_id);
      if (!st) continue;
      st.end = now;
      const text =
        typeof c.content === 'string'
          ? c.content
          : Array.isArray(c.content)
            ? c.content.map((x) => x.text || '').join(' ')
            : '';
      if (c.is_error) {
        st.error = true;
        if (BLOCKED_RE.test(text)) st.blocked = true;
        st.note = text.replace(/\s+/g, ' ').slice(0, 200);
      }
    }
  }
  if (ev.type === 'result') {
    f.endedAt = now;
    for (const st of f.steps) if (!st.end) st.end = now;
    if (Array.isArray(ev.permission_denials)) {
      for (const d of ev.permission_denials.slice(0, 50)) {
        f.denials.push({
          tool: String(d.tool_name || ''),
          what: String(d.tool_input?.command || d.tool_input?.file_path || '').slice(0, 200)
        });
      }
    }
  }
}

/**
 * What a review run produced, read from its files by script (no tokens): verdict, score, counts, summary and every
 * file of the run folder with its location. Also finds the run folder when the files were written after the run.
 */
export function jobOutcome(job, reportsDir) {
  const n = prNumberOf(job.params?.prUrl || job.params?.args || job.target);
  let runDir = null;
  const fj = (job.files || []).filter((f) => f.kind === 'findings' && f.path).pop();
  if (fj) runDir = path.dirname(fj.path);
  if (!runDir && job.repo && n && reportsDir) {
    const r = listReviews(reportsDir).find((x) => x.repo === job.repo && x.tag === `pr-${n}`);
    const last = r?.runs?.[r.runs.length - 1];
    if (last && Date.parse(last.updated) >= Date.parse(job.startedAt) - 1000) {
      runDir = path.join(reportsDir, r.repo, r.tag, last.run);
    }
  }
  if (!runDir || !isDir(runDir)) return { found: false, kind: job.kind || null };
  const parts = path.relative(reportsDir || '', runDir).split(path.sep);
  const s = runSummary(runDir);
  const main = mainFindingsFile(fs.readdirSync(runDir));
  const doc = main ? readJson(path.join(runDir, main)) : null;
  const files = fs
    .readdirSync(runDir)
    .filter((x) => !x.startsWith('.'))
    .map((x) => {
      const st = fs.statSync(path.join(runDir, x));
      return {
        name: x,
        kind: fileKind(x),
        size: st.size,
        at: new Date(st.mtimeMs).toISOString(),
        path: path.join(runDir, x),
        parts: [...parts, x]
      };
    });
  return {
    found: true,
    review: parts.length === 3 ? { repo: parts[0], tag: parts[1], run: parts[2] } : null,
    folder: runDir,
    title: s.title || doc?.title || null,
    prUrl: s.prUrl || null,
    merge: s.merge || null,
    verdict: s.verdict || null,
    score: s.score,
    target: s.target || 85,
    counts: s.counts || null,
    total: s.total || 0,
    derived: !!s.derived,
    missing: s.missing || [],
    summary: typeof doc?.summary === 'string' ? doc.summary.slice(0, 1200) : null,
    pdf: files.some((f) => f.kind === 'pdf'),
    pdfOlder: (() => {
      const pdf = files.filter((f) => f.kind === 'pdf').pop();
      const fd = files.find((f) => f.name === main);
      return !!(pdf && fd && Date.parse(fd.at) - Date.parse(pdf.at) > 60_000);
    })(),
    files
  };
}

/** A short "where the time went" for a finished or running run. */
export function flowSummary(job, now = Date.now()) {
  const f = job.flow;
  if (!f) return null;
  const tools = f.steps.filter((x) => x.name !== 'Text');
  const dur = (x) => (x.end || now) - x.start;
  const reads = tools.filter((x) => x.name === 'Read');
  const longest = [...tools]
    .sort((a, b) => dur(b) - dur(a))
    .slice(0, 5)
    .map((x) => ({ name: x.name, what: x.what, ms: dur(x) }));
  const toolMs = tools.filter((x) => !x.parent).reduce((n, x) => n + dur(x), 0);
  const total = (f.endedAt || now) - f.startedAt;
  const tk = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const x of Object.values(f.usage || {})) {
    tk.input += x.input_tokens || 0;
    tk.output += x.output_tokens || 0;
    tk.cacheRead += x.cache_read_input_tokens || 0;
    tk.cacheWrite += x.cache_creation_input_tokens || 0;
  }
  tk.total = tk.input + tk.output + tk.cacheRead + tk.cacheWrite;
  tk.fresh = tk.input + tk.output + tk.cacheWrite;
  tk.replies = Object.keys(f.usage || {}).length;
  return {
    tokens: tk,
    totalMs: total,
    startupMs: f.firstEventAt ? f.firstEventAt - f.startedAt : null,
    tools: tools.length,
    reads: reads.length,
    mdReads: reads.filter((x) => /\.md$/i.test(x.what)).length,
    agents: tools.filter((x) => ['Task', 'Agent'].includes(x.name)).length,
    blocked: tools.filter((x) => x.blocked).length + f.denials.length,
    errors: tools.filter((x) => x.error && !x.blocked).length,
    toolMs,
    thinkMs: Math.max(0, total - toolMs - (f.firstEventAt ? f.firstEventAt - f.startedAt : 0)),
    longest,
    denials: f.denials
  };
}

/** What the guardrails hook enforces for this run: never publish; without "edit files", change nothing outside the reports (and, for /update-rules, the kit). */
export function guardEnv(job, reportsDir) {
  if (!job.ai) return {};
  const confined = !job.allowEdits || job.params?.command === 'update-rules';
  const roots = [reportsDir, job.params?.command === 'update-rules' ? localRulesDir() : null].filter(Boolean);
  return {
    AI_KIT_NO_PUSH: '1',
    ...(confined ? { AI_KIT_READ_ONLY: '1', AI_KIT_WRITE_ROOTS: roots.join(path.delimiter) } : {})
  };
}

function displayCommand(c) {
  const q = (a) => (/^[\w\-.:/\\=,@*()]+$/.test(a) ? a : `"${String(a).replace(/"/g, '\\"')}"`);
  if (c.verbatim) return c.args.slice(3).join(' ').replace(/^"|"$/g, '');
  return [c.cmd === process.execPath ? 'node' : c.cmd, ...c.args].map(q).join(' ');
}

/** Env for a run: the GitHub token that works on this machine, so an expired GH_TOKEN never wins over a good login. */
async function githubEnv(envFile) {
  const t = await githubToken(envFile, process.env).catch(() => null);
  if (!t) return { env: {}, note: null, token: '' };
  const note = t.token
    ? `GitHub: using ${t.label}${t.login ? ` (${t.login})` : ''}${t.problems.length ? ` — skipped ${t.problems.map((p) => `${p.label}, rejected ${p.status}`).join('; ')}` : ''}`
    : t.problems.length
      ? `GitHub: no working token. ${t.problems.map((p) => `${p.label} was rejected (${p.status})`).join('; ')}. ${t.problems[0].hint}`
      : null;
  return {
    env: t.token ? { GH_TOKEN: t.token, GITHUB_TOKEN: t.token, GITHUB_PERSONAL_ACCESS_TOKEN: t.token } : {},
    note,
    token: t.token,
    bad: !t.token && t.problems.length > 0
  };
}

/** The PR number in a PR link or "#12" / "12". */
const prNumberOf = (s) =>
  Number((/\/pull\/(\d+)/.exec(String(s || '')) || /^#?(\d+)\b/.exec(String(s || '').trim()) || [])[1]) || null;

/** True when this machine holds an earlier kit review (findings JSON) of the PR: in the reports folder or the repo's own reports. */
export function hasEarlierReview(reportsDir, repo, n) {
  if (!n) return false;
  const tag = `pr-${n}`;
  if (
    listReviews(reportsDir).some((r) => r.repo === repo?.name && r.tag === tag && r.runs.some((x) => x.hasFindings))
  ) {
    return true;
  }
  const local = repo?.path ? path.join(repo.path, 'reports', 'review-reports', tag) : null;
  try {
    if (local && isDir(local)) {
      const walk = (d, depth) =>
        fs
          .readdirSync(d, { withFileTypes: true })
          .some(
            (e) =>
              (e.isFile() && /findings\.json$/.test(e.name)) ||
              (e.isDirectory() && depth < 2 && walk(path.join(d, e.name), depth + 1))
          );
      return walk(local, 0);
    }
  } catch {
    /* unreadable: treat as none */
  }
  return false;
}

/** The latest kit review of this PR when it was made on the commit GitHub has now (nothing changed since). */
export function repeatedReview(action, params, reportsDir) {
  const isReview =
    ['ai-review', 'ai-rereview'].includes(action) ||
    (action === 'ai-command' && ['pr-code-review', 're-review'].includes(params.command));
  const sha = params.prContext?.sha;
  const n = prNumberOf(params.prUrl || params.args);
  if (!isReview || !sha || !n) return null;
  const r = listReviews(reportsDir).find((x) => x.repo === params.repo?.name && x.tag === `pr-${n}`);
  const head = String(r?.latest?.head || '');
  if (!r?.latest?.hasFindings || head.length < 7 || !(sha.startsWith(head) || head.startsWith(sha))) return null;
  const l = r.latest;
  return {
    message: `PR #${n} was already reviewed on this commit (${head.slice(0, 8)}, ${l.run}${Number.isFinite(l.score) ? `, score ${l.score}` : ''}${l.merge ? `, ${l.merge}` : ''}). Nothing changed since, so a new review spends tokens on the same result. Open the last review, or review again anyway.`,
    review: { repo: r.repo, tag: r.tag, run: l.run, score: l.score, merge: l.merge }
  };
}

/** /re-review without an earlier review → the full /pr-code-review, with a note why. Null when the re-review can run. */
export function rereviewFallback(action, params, reportsDir) {
  const isRe = action === 'ai-rereview' || (action === 'ai-command' && params.command === 're-review');
  if (!isRe) return null;
  const n = prNumberOf(params.prUrl || params.args);
  if (!n || hasEarlierReview(reportsDir, params.repo, n)) return null;
  const note = `No earlier review of PR #${n} was found on this machine, so the full first review (/pr-code-review) runs instead of /re-review.`;
  return action === 'ai-rereview'
    ? { action: 'ai-review', params: {}, note }
    : { action, params: { command: 'pr-code-review' }, note };
}

/** Two runs with the same signature would do the same work twice. */
export function jobSignature(action, p = {}) {
  return [
    action,
    p.repo?.name || p.repo || '',
    p.command || p.agent || p.script?.name || '',
    (p.args || p.prUrl || p.task || p.script?.args?.join(' ') || '').trim().toLowerCase()
  ].join('|');
}

function startJob(action, params, settings, auth = { env: {} }) {
  const def = ACTIONS[action];
  const c = commandFor(def, params, settings, action);
  if (c.error) return { error: c.error };
  const kind = def.ai ? taskKind(action, params) : null;
  const label =
    action === 'script-command'
      ? `/${params.script.name}`
      : action === 'ai-command'
        ? `/${params.command}`
        : action === 'ai-agent'
          ? `Agent: ${params.agent}`
          : def.label;
  const job = newJob(action, label, params, {
    ai: !!def.ai,
    allowEdits: !!params.allowEdits,
    kind,
    model: def.ai ? params.model || settings.models?.[kind] || '' : '',
    params: { ...params, repo: undefined, script: undefined },
    startParams: params,
    envOverride: auth.env
  });
  if (auth.token) job.redact = makeRedactor([...secretValues(integrationPaths().envFile), auth.token]);
  const cwd = def.cwd === 'repo' ? params.repo.path : KIT;
  const notes = [
    path.basename(cwd),
    job.model && `model ${job.model}`,
    params.allowEdits ? 'file edits allowed' : def.ai && 'read-only',
    params.focus && params.focus !== 'auto' && `focus ${params.focus}`,
    params.depth === 'quick' && 'quick review',
    params.attachments?.length && `${params.attachments.length} attachment(s)`,
    params.instructions && 'extra instructions',
    params.gapPass && 'gap pass'
  ].filter(Boolean);
  pushLog(
    job,
    'info',
    def.ai
      ? `Asking Claude Code: ${def.prompt(params)}  (${notes.join(', ')})`
      : `Running ${label} in ${path.basename(cwd)} — script only, no AI, no tokens`
  );
  if (auth.note) pushLog(job, auth.bad ? 'error' : 'info', auth.note);
  if (params.repoNote) pushLog(job, 'info', params.repoNote);
  runTurn(job, c, cwd, settings.reportsDir);
  return { job: publicJob(job) };
}

/** Answer Claude: a new run that resumes the same session, so "yes pdf" continues where it stopped. */
function replyJob(job, text, allowEdits, settings, model) {
  if (!job.ai) return { error: 'only AI tasks take a reply' };
  if (job.status === 'running') return { error: 'Claude is still working; reply when it stops' };
  if (!job.sessionId) return { error: 'this run has no Claude session to continue' };
  const msg = cleanText(text, 4000);
  if (!msg) return { error: 'type a reply' };
  if (allowEdits && !settings.allowEdits && job.params?.command !== 'update-rules') {
    return { error: 'file edits from the dashboard are off (Settings → Safety)' };
  }
  job.allowEdits = !!allowEdits || job.params?.command === 'update-rules';
  const m = cleanText(model, 60);
  if (m && !MODEL_RE.test(m)) return { error: 'unknown model name' };
  if (m) job.model = m;
  const params = {
    ...(job.params || {}),
    allowEdits: job.allowEdits,
    model: job.model || null,
    instructions: '',
    gapPass: false,
    attachments: job.params?.attachments || []
  };
  const c = claudeCommand(settings, claudeArgs(msg, params, settings, job.kind || 'ask', { resume: job.sessionId }));
  if (c.error) return { error: c.error };
  pushLog(job, 'user', msg);
  runTurn(job, c, job.cwd || KIT, settings.reportsDir);
  return { job: publicJob(job) };
}

function finish(job, code, reportsDir, turnStart) {
  if (job.status !== 'running') return;
  job.exitCode = code;
  job.endedAt = new Date().toISOString();
  // A script that ran but reported problems (doctor FAIL rows, failed tests) exits non-zero: that is a result, not a crash.
  job.status = job.stopped ? 'stopped' : code === 0 ? 'done' : !job.ai && code > 0 ? 'issues' : 'failed';
  job.proc = null;
  if (job.ai) job.options = replyOptions(job.lastResult);
  const fresh = filesSince(reportsDir, turnStart || Date.parse(job.startedAt));
  for (const f of fresh) if (!job.files.some((x) => x.parts.join('/') === f.parts.join('/'))) job.files.push(f);
  // Check the review's own output with a script (no tokens): a findings file without its summary, verdict or score
  // gives a thin PDF. Say what is missing so it can be completed in the chat instead of re-running everything.
  if (job.ai && job.kind === 'review') {
    const fj = job.files.filter((f) => f.kind === 'findings' && f.path).pop();
    if (fj) {
      const doc = readJson(fj.path);
      const missing = doc
        ? ['summary', 'mergeRecommendation', 'score', 'prUrl', 'title'].filter(
            (k) => doc[k] === undefined || doc[k] === null || doc[k] === ''
          )
        : [];
      if (missing.length) {
        job.reportGaps = missing;
        pushLog(
          job,
          'error',
          `The findings file ${fj.name} has no ${missing.join(', ')}, so the report shows less than it should. Reply "complete the findings file and regenerate the report" to fix it in this session (no new review).`
        );
      }
    }
  }
  if (!job.ai) {
    try {
      fs.mkdirSync(path.dirname(usageFile(job.usageEnv)), { recursive: true });
      fs.appendFileSync(
        usageFile(job.usageEnv),
        `${JSON.stringify({ at: job.endedAt, label: job.label, action: job.action, kind: 'script', repo: job.repo, ai: false, ms: Date.parse(job.endedAt) - Date.parse(job.startedAt), ok: job.status === 'done' || job.status === 'issues', status: job.status })}\n`
      );
    } catch {
      /* measuring never breaks a run */
    }
  }
  // A stopped recorder left its lock: remove it now that every process of the run has ended (only while the lock still
  // names the stopped process).
  if (job.stopped && job.rh?.lockFile && job.rh.stoppedPid && clearRunLock(job.rh.lockFile, job.rh.stoppedPid)) {
    pushLog(job, 'info', 'Removed the recorder lock this run left.');
  }
  // A screen that started the job reads its answer (Run history stores AI category suggestions).
  if (typeof job.onDone === 'function') {
    try {
      job.onDone(job);
    } catch (e) {
      pushLog(job, 'error', `Could not read the answer: ${e.message}`);
    }
  }
  for (const l of job.listeners) l({ type: 'end', job: publicJob(job) });
}

/** Everything run from the dashboard in a period: per day, task, model and repo, with time and tokens. */
export function activityReport(days = 30, env = process.env) {
  const since = Date.now() - Math.max(1, Math.min(365, Number(days) || 30)) * 86_400_000;
  const rows = readLines(usageFile(env)).filter((r) => Date.parse(r.at) >= since);
  const tokens = (r) => (r.input || 0) + (r.output || 0) + (r.cacheRead || 0) + (r.cacheWrite || 0);
  const group = (key) => {
    const m = new Map();
    for (const r of rows) {
      const k = key(r) || '–';
      const o = m.get(k) || { key: k, runs: 0, ai: 0, failed: 0, ms: 0, tokens: 0, fresh: 0, cost: 0 };
      o.runs++;
      if (r.ai !== false) o.ai++;
      if (r.ok === false) o.failed++;
      o.ms += r.ms || 0;
      o.tokens += tokens(r);
      o.fresh += (r.input || 0) + (r.output || 0);
      o.cost += r.cost || 0;
      m.set(k, o);
    }
    return [...m.values()].map((o) => ({ ...o, avgMs: o.runs ? Math.round(o.ms / o.runs) : 0 }));
  };
  const byDay = group((r) => String(r.at).slice(0, 10)).sort((a, b) => a.key.localeCompare(b.key));
  const total = byDay.reduce(
    (t, d) => ({
      runs: t.runs + d.runs,
      ai: t.ai + d.ai,
      failed: t.failed + d.failed,
      ms: t.ms + d.ms,
      tokens: t.tokens + d.tokens,
      fresh: t.fresh + d.fresh,
      cost: t.cost + d.cost
    }),
    { runs: 0, ai: 0, failed: 0, ms: 0, tokens: 0, fresh: 0, cost: 0 }
  );
  return {
    days: Number(days) || 30,
    total,
    byDay,
    byTask: group((r) => r.label || r.action).sort((a, b) => b.runs - a.runs),
    byModel: group((r) => (r.ai === false ? 'no AI (script)' : r.model || 'default')).sort((a, b) => b.runs - a.runs),
    byRepo: group((r) => r.repo).sort((a, b) => b.runs - a.runs),
    slowest: rows
      .filter((r) => r.ms)
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 8)
      .map((r) => ({
        at: r.at,
        label: r.label,
        repo: r.repo,
        ms: r.ms,
        ai: r.ai !== false,
        tokens: tokens(r),
        cost: r.cost || 0,
        ok: r.ok !== false
      })),
    recent: rows
      .slice(-40)
      .reverse()
      .map((r) => ({
        at: r.at,
        label: r.label,
        repo: r.repo,
        ms: r.ms || 0,
        ai: r.ai !== false,
        tokens: tokens(r),
        fresh: (r.input || 0) + (r.output || 0),
        cost: r.cost || 0,
        model: r.model || '',
        ok: r.ok !== false,
        turns: r.turns || null
      }))
  };
}

function stopJob(job) {
  // A dashboard test run (Run history) between two of its steps: no process to end, but the next step must not start.
  if (job.rh) job.rh.cancel = true;
  if (!job.proc || job.status !== 'running') return !!job.rh?.next;
  // stopNow: processes are being ended, so the live card says so (not that the running tests finish). Between steps,
  // or while the report is kept, there is none: only later steps are cancelled.
  if (job.rh) job.rh.stopNow = true;
  job.stopped = true;
  const { pid } = job.proc;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { windowsHide: true });
    else process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      job.proc.kill();
    } catch {
      /* already gone */
    }
  }
  pushLog(job, 'info', 'Stopped by you.');
  // A force-ended recorder cannot remove its lock. finish() removes it once the process tree has closed (not here: its
  // test workers may still be ending, and a new run must not start before they have).
  if (job.rh?.lockFile) job.rh.stoppedPid = pid;
  return true;
}

const publicJob = (j) => ({
  id: j.id,
  action: j.action,
  label: j.label,
  ai: j.ai,
  target: j.target,
  repo: j.repo,
  status: j.status,
  startedAt: j.startedAt,
  endedAt: j.endedAt,
  exitCode: j.exitCode,
  turns: j.turns,
  canReply: !!(j.ai && j.sessionId && j.status !== 'running'),
  options: j.options,
  files: j.files,
  allowEdits: j.allowEdits,
  command: j.redact ? j.redact(j.shownCommand || '') : j.shownCommand || '',
  cwd: j.cwd || '',
  model: j.model || '',
  kind: j.kind || null,
  usage: j.usage || null,
  saveKey: j.saveKey || null
});

/** Run a script to the end and return its stdout as JSON (for read-only screens). */
function runJson(cmd, args, cwd = KIT, timeout = 60_000) {
  const r = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    env: { ...process.env, NO_COLOR: '1' }
  });
  try {
    return JSON.parse(r.stdout);
  } catch {
    // The useful part of an error is its first lines, not a stack trace.
    const text = String(r.stderr || r.stdout || 'no output').trim();
    const first = text
      .split(/\r?\n/)
      .filter((l) => l.trim() && !/^\s+at /.test(l) && !/^node:internal/.test(l))
      .slice(0, 3)
      .join(' ');
    return { error: first.slice(0, 400) || 'the script failed' };
  }
}

// ---------------------------------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------------------------------

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.yml': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.zip': 'application/zip'
};

/** Stand-ins for localStorage and sessionStorage in a sandboxed page, where reading the real ones throws. */
const MEMORY_STORAGE =
  "(()=>{try{window.localStorage;return}catch{}const mk=()=>{const m=new Map();return{getItem:(k)=>(m.has(String(k))?m.get(String(k)):null),setItem:(k,v)=>void m.set(String(k),String(v)),removeItem:(k)=>void m.delete(String(k)),clear:()=>m.clear(),key:(i)=>[...m.keys()][i]??null,get length(){return m.size}}};for(const n of['localStorage','sessionStorage'])Object.defineProperty(window,n,{value:mk(),configurable:true})})();";

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store'
};

function send(res, status, body, type = 'application/json; charset=utf-8', extra = {}) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type, ...SECURITY_HEADERS, ...extra });
  res.end(data);
}

function readBody(req, max = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) {
        reject(new Error('too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('bad json'));
      }
    });
    req.on('error', reject);
  });
}

const cookieOf = (req, name) => {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return null;
};

const sameKey = (a, b) => {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export function createServer({
  flags: startFlags = {},
  env = process.env,
  key = crypto.randomBytes(18).toString('base64url')
} = {}) {
  serverEnv = env;
  // The start flags; saving Settings drops --root / --reports from them (see below).
  let flags = startFlags;
  let settings = resolveSettings(flags, env);
  const ipaths = integrationPaths(env);
  setGithubPreference(settings.githubPreference);
  const COOKIE = 'aikit_dash';
  const ctx = () => ({ settings, repos: allRepos(settings), env });
  pruneUploads(7, env);

  const server = http.createServer(async (req, res) => {
    try {
      const port = server.address()?.port;
      const host = String(req.headers.host || '');
      if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return send(res, 403, { error: 'wrong host' });
      const { origin } = req.headers;
      if (origin && origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) {
        return send(res, 403, { error: 'wrong origin' });
      }

      const url = new URL(req.url, `http://${host}`);
      const authed = sameKey(cookieOf(req, COOKIE), key);

      // First visit with the key from the terminal: set the cookie and drop the key from the address bar.
      if (url.pathname === '/' && url.searchParams.has('k')) {
        if (!sameKey(url.searchParams.get('k'), key)) return send(res, 403, lockedPage(), TYPES['.html']);
        return send(res, 302, '', 'text/plain', {
          Location: '/',
          'Set-Cookie': `${COOKIE}=${key}; HttpOnly; SameSite=Strict; Path=/`
        });
      }
      if (!authed) {
        if (
          url.pathname.startsWith('/api/') ||
          url.pathname.startsWith('/files/') ||
          url.pathname.startsWith('/rh-report/')
        ) {
          return send(res, 401, { error: 'open the link printed in the terminal' });
        }
        return send(res, 200, lockedPage(), TYPES['.html']);
      }

      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (url.pathname.startsWith('/files/')) return serveReportFile(res, url);
      if (url.pathname.startsWith('/rh-report/')) return serveRunReport(res, url);
      return servePublic(res, url.pathname);
    } catch (e) {
      send(res, 500, { error: e.message });
    }
  });

  function servePublic(res, pathname) {
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const file = path.resolve(PUBLIC, rel);
    if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'index.html')), TYPES['.html']);
    }
    send(res, 200, fs.readFileSync(file), TYPES[path.extname(file)] || 'application/octet-stream', {
      'Content-Security-Policy':
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; object-src 'self'"
    });
  }

  function serveReportFile(res, url) {
    const parts = url.pathname
      .replace(/^\/files\//, '')
      .split('/')
      .map(decodeURIComponent);
    if (parts.length !== 4) return send(res, 404, { error: 'not found' });
    const file = safeReportPath(settings.reportsDir, parts);
    if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, { error: 'not found' });
    const ext = path.extname(file).toLowerCase();
    const type = TYPES[ext] || 'application/octet-stream';
    // Report HTML is shown without scripts.
    const extra =
      ext === '.html'
        ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" }
        : {};
    if (url.searchParams.get('download') === '1') {
      extra['Content-Disposition'] = `attachment; filename="${path.basename(file).replace(/"/g, '')}"`;
    }
    send(res, 200, fs.readFileSync(file), type, extra);
  }

  /** A dashboard test run (module run or rerun) that is running or about to start its next step. */
  function testRunBusy() {
    return [...jobs.values()].find(
      (j) =>
        (j.action === 'run-history-rerun' || j.action === 'run-history-run' || j.action === 'run-history-clean') &&
        (j.status === 'running' || j.rh?.next)
    );
  }

  /** The newest clean-up of a repo as the Clean up tab shows it. */
  function cleanJobView(repoName) {
    const j = [...jobs.values()].filter((x) => x.action === 'run-history-clean' && x.repo === repoName).pop();
    return j
      ? {
          ...publicJob(j),
          dryRun: !!j.rh?.dryRun,
          modules: j.rh?.modules || [],
          account: j.rh?.account || 1,
          minAge: j.rh?.minAge ?? null
        }
      : null;
  }

  /** The module run as Run history shows it: the job, its step, the run it recorded. */
  function runJobView(j) {
    const rh = j.rh || {};
    return {
      ...publicJob(j),
      module: rh.module,
      mode: rh.mode,
      runLabel: rh.label,
      step: rh.current ? { kind: rh.current.kind, label: rh.current.label } : null,
      steps: (rh.steps || []).map((x) => x.label),
      reruns: rh.reruns || 0,
      rerunNo: rh.rerunNo || 0,
      runId: rh.runId || '',
      continuing: !!rh.next,
      keeping: !!rh.keeping,
      stopAsked: !!rh.cancel && !rh.stopNow,
      stopNow: !!rh.stopNow,
      lastFull: rh.lastFull || null,
      // A parallel run whose runner has no hooks: no live counts, and Stop after current tests cannot end it early.
      hooks: rh.hooks || null,
      allure: rh.allureKept || null,
      // Live TC counts of the recorded run (not of a step before it), from the files the recorder writes.
      progress:
        rh.progressDir && rh.current && rh.current.kind !== 'before'
          ? readProgress(rh.progressDir, rh.stepStartedMs || 0, rh.progressBefore || null)
          : null
    };
  }

  /**
   * Start a module run as one dashboard job: the steps before it, the recorded run, then up to N automatic reruns of
   * what still fails (each as a recorded rerun). Each step is a new turn of the job; a failing step before the run,
   * Stop, or Stop after current tests ends the chain. When the run (and each rerun) ends its report is kept, and its
   * Allure results when asked.
   */
  function startModuleRun(repo, plan) {
    const job = newJob(
      'run-history-run',
      `Run ${plan.title}${plan.mode === 'parallel' ? ' · parallel' : ''}`,
      { repo },
      {
        target: `${plan.module} · ${plan.mode}`,
        plainEnv: true,
        envOverride: plan.env,
        rh: {
          module: plan.module,
          mode: plan.mode,
          label: plan.label,
          lockFile: runLockFile(repo, env),
          steps: plan.steps,
          reruns: plan.reruns,
          rerunsLeft: plan.reruns,
          rerunNo: 0,
          allure: plan.allure,
          allureDir: plan.allureDir,
          startedMs: Date.now(),
          lastFull: plan.lastFull,
          hooks: plan.hooks || null,
          progressDir: plan.progressDir || '',
          stepStartedMs: 0,
          runId: '',
          current: null,
          next: false,
          cancel: false
        }
      }
    );
    pushLog(
      job,
      'info',
      `Running in ${repo.name}: ${plan.steps.map((x) => x.label).join(', then ')}${plan.reruns ? `, then up to ${plan.reruns} automatic rerun(s) of what still fails` : ''}.${plan.shownEnv ? `\nFor this run only (.env is not changed): ${plan.shownEnv}` : ''}\nThe recorder checks the base URL host first and refuses one that does not look like a test environment. No AI, no tokens.`
    );
    const go = (step) => {
      job.rh.current = step;
      job.rh.stepStartedMs = Date.now();
      // The progress files of earlier steps, as they are now: the live counts leave exactly these out.
      job.rh.progressBefore = progressSnapshot(job.rh.progressDir);
      pushLog(job, 'info', `▶ ${step.label}\n${step.shown}`);
      runTurn(job, { cmd: step.cmd, args: step.args }, repo.path, settings.reportsDir);
    };
    const next = (step) => {
      job.rh.next = true;
      setTimeout(() => {
        job.rh.next = false;
        if (job.rh.cancel || job.stopped) return pushLog(job, 'info', 'Stopped: the next step did not start.');
        go(step);
      }, 500);
    };
    job.onDone = (j) => {
      const { rh } = j;
      const step = rh.current;
      if (step.kind === 'before') {
        if (j.stopped || rh.cancel) return;
        if (j.exitCode !== 0) {
          return pushLog(j, 'error', `"${step.label}" failed, so the run did not start. Its output is above.`);
        }
        const i = rh.steps.indexOf(step);
        return next(rh.steps[i + 1]);
      }
      // The run this step recorded: one that started after the step did (not an earlier run of the module).
      if (step.kind === 'run') {
        rh.runId = runStartedSince(repo, rh.module, new Date(rh.stepStartedMs).toISOString(), env)?.id || '';
      }
      // The report is kept off the request thread; until then the job still counts as a test run going on.
      rh.next = true;
      rh.keeping = true;
      syncReportsAsync(repo, env)
        .then((kept) => {
          if (kept.added?.length) {
            pushLog(j, 'info', `Kept the HTML report of ${kept.added.length} run(s) under Run history → Reports.`);
          }
        })
        .catch((e) => pushLog(j, 'error', `Could not keep the report: ${e.message}`))
        // The Allure results go into the kept report's folder: also one change of the store at a time.
        .then(() =>
          step.kind === 'run' && rh.allure && rh.runId
            ? withReports(repo, env, () => keepAllure(repo, rh.runId, rh.allureDir, rh.startedMs, env))
            : null
        )
        .then((a) => {
          if (a) {
            rh.allureKept = a.error ? null : a;
            pushLog(
              j,
              a.error ? 'error' : 'info',
              a.error
                ? `Allure results not kept: ${a.error}.`
                : `Kept ${a.files} Allure result file(s) with the report${a.dropped ? ` (${a.dropped} screenshot / video / trace file(s) left out)` : ''}.`
            );
          }
          rh.next = false;
          rh.keeping = false;
          afterReport(j, step);
        })
        .catch((e) => {
          rh.next = false;
          rh.keeping = false;
          pushLog(j, 'error', e.message);
        });
    };
    const afterReport = (j, step) => {
      const { rh } = j;
      if (step.kind === 'run' && !rh.runId) {
        return pushLog(
          j,
          'error',
          'No recorded run of this module started after the job: nothing was recorded (see the output above).'
        );
      }
      if (j.stopped || rh.cancel || !rh.rerunsLeft) return;
      const rp = rerunPlan(repo, { module: rh.module, runId: rh.runId }, env);
      if (rp.error) return pushLog(j, 'info', `No automatic rerun: ${rp.error}.`);
      rh.rerunsLeft--;
      rh.rerunNo = rh.reruns - rh.rerunsLeft;
      next({
        kind: 'rerun',
        label: `Automatic rerun ${rh.rerunNo} of ${rh.reruns} (${rp.count} TC(s))`,
        cmd: rp.cmd,
        args: rp.args,
        shown: rp.shown
      });
    };
    go(plan.steps[0]);
    return job;
  }

  /**
   * A kept run report (Run history → Reports): /rh-report/<repo>/<runId>/<file>. The Playwright report page needs its
   * own scripts, so it runs sandboxed: an opaque origin with no access to the dashboard, its cookie or its API, and
   * no network (its data is in the page).
   */
  function serveRunReport(res, url) {
    const [repoName, id, ...rest] = url.pathname
      .replace(/^\/rh-report\//, '')
      .split('/')
      .map(decodeURIComponent);
    if (!findRepo(settings, repoName)) return send(res, 404, { error: 'not found' });
    // Without the trailing slash the page's relative links would point one folder up.
    if (!rest.length) {
      return send(res, 302, '', 'text/plain', {
        Location: `/rh-report/${encodeURIComponent(repoName)}/${encodeURIComponent(id)}/`
      });
    }
    const file = reportFile(repoName, id, rest.join('/'), env);
    if (!file) return send(res, 404, { error: 'not found' });
    let body = fs.readFileSync(file);
    // A sandboxed page has no localStorage (the report keeps its settings there): give it one that lives in memory.
    // It goes first in <head> (before the report's own scripts; after the doctype, which must stay first).
    if (path.basename(file) === 'index.html') {
      const html = body.toString('utf8');
      const shim = `<script>${MEMORY_STORAGE}</script>`;
      body = /<head[^>]*>/i.test(html)
        ? html.replace(/<head[^>]*>/i, (h) => h + shim)
        : html.replace(/^(\s*<!doctype[^>]*>)?/i, (d) => d + shim);
    }
    send(res, 200, body, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', {
      'Content-Security-Policy':
        "sandbox allow-scripts allow-popups allow-downloads; default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src data: blob:; frame-ancestors 'self'"
    });
  }

  async function api(req, res, url) {
    const p = url.pathname.replace(/^\/api\//, '');
    const q = (k) => url.searchParams.get(k);
    if (req.method === 'POST' && req.headers['x-aikit'] !== '1') return send(res, 403, { error: 'missing header' });

    if (req.method === 'GET') {
      if (p === 'overview') {
        const project = loadProject(env);
        const inRepos = allRepos(settings);
        // One folder picked: reviews and history of its repos only (by folder name or GitHub name).
        const inView = settings.activeFolder
          ? new Set(inRepos.flatMap((r) => [r.name, r.github ? r.github.split('/').pop() : null].filter(Boolean)))
          : null;
        const keep = (x) => !inView || !x?.repo || inView.has(x.repo);
        const reviews = listReviews(settings.reportsDir).filter(keep);
        return send(res, 200, {
          project: {
            name: project.name,
            source: project.source,
            rules: project.rules,
            ticketSystem: project.ticketSystem,
            overlay: project.reviewOverlay
          },
          kitVersion: kitVersion(),
          kitDir: KIT,
          settings: { ...settings, settingsFile: settingsFile(env), defaultTools: DEFAULT_TOOLS },
          reportsFound: !!settings.reportsDir && isDir(settings.reportsDir),
          repos: inRepos,
          reviews,
          history: history(settings.reportsDir).filter(keep),
          ideas: ruleIdeas(settings.reportsDir).filter((i) => i.status === 'pending').length,
          integrations: serviceStatus(ipaths),
          catalog: catalog(env),
          models: { choices: MODEL_CHOICES, recommended: RECOMMENDED_MODELS, tasks: MODEL_TASKS },
          scriptCommands: Object.keys(SCRIPT_COMMANDS),
          nativePicker: nativePickerAvailable(),
          kit: { dir: KIT, installed: fs.existsSync(path.join(KIT, '.git')) === false },
          terminalOnly: [...TERMINAL_ONLY],
          ruleScopes: RULE_SCOPES,
          pulse: pulse(settings.reportsDir),
          stale: serverIsStale(),
          apiVersion: API_VERSION,
          startedAt: new Date(STARTED_AT).toISOString(),
          claude: !!findClaude(settings),
          actions: Object.fromEntries(
            Object.entries(ACTIONS).map(([k, a]) => [
              k,
              { label: a.label, group: a.group, ai: !!a.ai, need: a.need, writes: a.writes || null }
            ])
          ),
          jobs: [...jobs.values()].map(publicJob).reverse()
        });
      }
      if (p === 'reviews') return send(res, 200, listReviews(settings.reportsDir));
      if (p === 'run') {
        const r = getRun(settings.reportsDir, q('repo'), q('tag'), q('run'));
        return r ? send(res, 200, r) : send(res, 404, { error: 'run not found' });
      }
      if (p === 'history') return send(res, 200, history(settings.reportsDir));
      if (p === 'ideas') return send(res, 200, ruleIdeas(settings.reportsDir));
      if (p === 'suppressions') {
        return send(res, 200, {
          text: NAME_RE.test(q('repo') || '') ? suppressions(settings.reportsDir, q('repo')) : ''
        });
      }
      if (p === 'doctor') {
        const repo = allRepos(settings).find((r) => r.name === q('repo'));
        const args = [kitScript('scripts/run-doctor.mjs'), '--json'];
        if (repo) args.push('--repo', repo.path);
        return send(res, 200, runJson(process.execPath, args));
      }
      if (p === 'tokens') {
        const days = Math.min(Math.max(Number(q('days')) || 30, 1), 365);
        return send(
          res,
          200,
          runJson(process.execPath, [kitScript('hooks/token-meter.mjs'), '--report', '--json', '--days', String(days)])
        );
      }
      if (p === 'jobs') return send(res, 200, [...jobs.values()].map(publicJob).reverse());
      if (p === 'catalog') return send(res, 200, catalog(env));
      if (p === 'pulse') {
        return send(res, 200, {
          pulse: pulse(settings.reportsDir),
          running: [...jobs.values()].filter((j) => j.status === 'running').length,
          stale: serverIsStale()
        });
      }
      if (p === 'usage-runs') return send(res, 200, usageSummary(Number(q('days')) || 30, env));
      if (p === 'saved') return send(res, 200, { items: listSaved(env) });
      // Everything in Claude: commands, agents and skills from every source (read by script, no AI).
      const itemOpts = () => ({ repos: allRepos(settings).map((r) => ({ name: r.name, path: r.path })), kit: KIT });
      if (p === 'claude-items') {
        return send(res, 200, listClaudeItems({ ...itemOpts(), usage: q('usage') === '1' }, env));
      }
      if (p === 'claude-items/file') {
        const r = readClaudeItem(q('path'), itemOpts(), env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'command-sync') {
        return send(
          res,
          200,
          commandSync({
            kit: KIT,
            claudeHome: env.CLAUDE_HOME || path.join(env.AI_KIT_USER_HOME || os.homedir(), '.claude')
          })
        );
      }
      if (p === 'activity-report') return send(res, 200, activityReport(Number(q('days')) || 30, env));
      if (p === 'checklist') return send(res, 200, checklistCatalog({ kit: KIT, env, project: loadProject(env) }));
      if (p === 'checklist/file') {
        const src = checklistCatalog({ kit: KIT, env, project: loadProject(env) }).sources.find(
          (x) => x.id === q('id')
        );
        if (!src) return send(res, 404, { error: 'not found' });
        return send(res, 200, { file: src.file, text: fs.readFileSync(src.file, 'utf8').slice(0, 400_000) });
      }
      if (p === 'run-history/run-options') {
        const repo = findRepo(settings, q('repo'));
        if (!repo) return send(res, 400, { error: 'pick one of the listed repos' });
        return send(res, 200, runOptions(repo, env, { counts: true }));
      }
      if (p === 'run-history/clean') {
        // The Clean up tab: modules with a sweeper, accounts, the last clean-up and the removals, the clean-up running.
        const repo = findRepo(settings, q('repo'));
        if (!repo) return send(res, 400, { error: 'pick one of the listed repos' });
        const busy = testRunBusy();
        const held = runLock(repo, env);
        // The list command runs in the background (the server keeps answering); cleanOptions then reads its cached answer.
        await loadSweepers(repo, env, { force: q('force') === '1' });
        return send(res, 200, {
          ...cleanOptions(repo, env),
          job: cleanJobView(repo.name),
          busy:
            busy && busy.action !== 'run-history-clean'
              ? { target: busy.target, id: busy.id }
              : held && !(busy && busy.action === 'run-history-clean')
                ? { target: `a recorded run started ${held.startedAt || 'earlier'} (process ${held.pid})` }
                : null
        });
      }
      if (p === 'run-history/run/progress') {
        // Polled while a module run goes on: the job and its live counts, without reading the run history again.
        const repo = findRepo(settings, q('repo'));
        if (!repo) return send(res, 400, { error: 'pick one of the listed repos' });
        const mj = [...jobs.values()].filter((j) => j.action === 'run-history-run' && j.repo === repo.name).pop();
        return send(res, 200, { runJob: mj ? runJobView(mj) : null });
      }
      if (p === 'run-history/reports/allure') {
        const repo = findRepo(settings, q('repo'));
        if (!repo) return send(res, 400, { error: 'pick one of the listed repos' });
        const z = allureZip(repo, String(q('id') || ''), env);
        if (z.error) return send(res, 404, z);
        return send(res, 200, z.data, TYPES['.zip'], {
          'Content-Disposition': `attachment; filename="${z.name.replace(/"/g, '')}"`
        });
      }
      if (p === 'run-history/reports' || p === 'run-history/reports/zip') {
        const repo = findRepo(settings, q('repo'));
        if (!repo) return send(res, 400, { error: 'pick one of the listed repos' });
        if (p === 'run-history/reports') return send(res, 200, listReports(repo, env));
        const z = reportZip(repo, String(q('id') || ''), env);
        if (z.error) return send(res, 404, z);
        return send(res, 200, z.data, TYPES['.zip'], {
          'Content-Disposition': `attachment; filename="${z.name.replace(/"/g, '')}"`
        });
      }
      if (
        p === 'run-history' ||
        p === 'run-history/report' ||
        p === 'run-history/run' ||
        p === 'run-history/compare' ||
        p === 'run-history/rca'
      ) {
        const repo = findRepo(settings, q('repo'));
        if (!repo) return send(res, 400, { error: 'pick one of the listed repos' });
        if (p === 'run-history/run') {
          const d = runDetail(repo, String(q('module') || ''), String(q('run') || ''), env);
          return d.error ? send(res, 400, d) : send(res, 200, d);
        }
        if (p === 'run-history/compare') {
          const d = compareRuns(repo, String(q('module') || ''), String(q('a') || ''), String(q('b') || ''), env);
          return d.error ? send(res, 400, d) : send(res, 200, d);
        }
        if (p === 'run-history/rca') {
          const d = rcaSheet(repo, String(q('module') || ''), String(q('run') || ''), env);
          return d.error ? send(res, 400, d) : send(res, 200, d);
        }
        const v = runHistoryView(repo, String(q('module') || ''), env);
        if (p === 'run-history') {
          // The newest dashboard rerun of this module, so the screen can show it running and reload when it ends.
          const rj = [...jobs.values()]
            .filter((j) => j.action === 'run-history-rerun' && j.repo === repo.name && j.rh?.module === v.module)
            .pop();
          // The newest AI category job of this module: the screen loads its suggestions when it ends.
          const aj = [...jobs.values()]
            .filter((j) => j.rh?.aiCategories && j.repo === repo.name && j.rh.module === v.module)
            .pop();
          const mj = [...jobs.values()].filter((j) => j.action === 'run-history-run' && j.repo === repo.name).pop();
          return send(res, 200, {
            ...v,
            cleanJob: cleanJobView(repo.name),
            runJob: mj ? runJobView(mj) : null,
            rerunJob: rj ? { ...publicJob(rj), module: rj.rh.module, runId: rj.rh.runId, count: rj.rh.count } : null,
            aiJob: aj ? publicJob(aj) : null,
            withHistory: allRepos(settings)
              .filter((r) => hasRunHistory(r, env))
              .map((r) => r.name),
            reportIds: v.configFound ? reportIds(repo, env) : []
          });
        }
        return send(res, 200, runHistoryReport(v), TYPES['.html'], {
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'"
        });
      }
      if (p === 'progress') {
        const project = loadProject(env).name;
        const d = loadProgress(project, env);
        return send(res, 200, {
          project,
          ...d,
          summary: progressSummary(d),
          statuses: STATUSES,
          fields: Object.keys(FIELDS)
        });
      }
      if (p === 'progress/file') {
        const f = attachmentPath(q('m'), q('n'), env);
        if (!f) return send(res, 404, { error: 'not found' });
        const ext = path.extname(f).toLowerCase();
        return send(res, 200, fs.readFileSync(f), TYPES[ext] || 'application/octet-stream', {
          'Content-Disposition': `${q('download') === '1' || !TYPES[ext] ? 'attachment' : 'inline'}; filename="${path.basename(f).replace(/"/g, '')}"`,
          ...(ext === '.html'
            ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" }
            : {})
        });
      }
      if (p === 'queue') {
        const q2 = loadQueue(env);
        return send(res, 200, {
          items: q2.items,
          kinds: KINDS,
          repeats: REPEATS,
          workflows: WORKFLOW_ACTIONS.map((a) => ({
            action: a,
            label: ACTIONS[a].label,
            needsRepo: ACTIONS[a].need.includes('repo')
          }))
        });
      }
      if (p === 'folders') return send(res, 200, { folders: folderList(settings) });
      if (p === 'docs') {
        return send(res, 200, {
          items: listDocs({
            reportsDir: settings.reportsDir,
            repos: allRepos(settings),
            trackerExports: path.join(trackerDir(env), 'exports')
          })
        });
      }
      if (p === 'doc') {
        const f = docPath(
          {
            reportsDir: settings.reportsDir,
            repos: allRepos(settings),
            trackerExports: path.join(trackerDir(env), 'exports')
          },
          q('source'),
          String(q('p') || '').split('/')
        );
        if (!f) return send(res, 404, { error: 'not found' });
        const ext = path.extname(f).toLowerCase();
        const type =
          ext === '.md' || ext === '.txt' || ext === '.csv'
            ? 'text/plain; charset=utf-8'
            : TYPES[ext] || 'application/octet-stream';
        const extra =
          ext === '.html'
            ? { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" }
            : {};
        if (q('download') === '1' || type === 'application/octet-stream') {
          extra['Content-Disposition'] = `attachment; filename="${path.basename(f).replace(/"/g, '')}"`;
        }
        return send(res, 200, fs.readFileSync(f), type, extra);
      }
      if (p === 'pr-comments') {
        const repo = allRepos(settings).find((r) => r.name === q('repo'));
        const n = Number(q('n'));
        if (!repo || !Number.isInteger(n) || n < 1) return send(res, 400, { error: 'pick a repo and PR number' });
        try {
          return send(
            res,
            200,
            await prComments({ repoPath: repo.path, repoName: repo.name, number: n, envFile: ipaths.envFile })
          );
        } catch (e) {
          return send(res, 502, { error: e.message, points: [] });
        }
      }
      if (p === 'points') {
        // Feedback points of the newest open PRs (12 at most), people and review bots, ranked by priority.
        const all = allRepos(settings);
        const chosen = repoPicker(settings, all);
        const repos = all.filter((r) => (q('repo') ? r.name === q('repo') : chosen(r)));
        if (q('fresh') === '1') clearGithubCache();
        // Which PRs: open (default), merged, closed without merge, or all; the newest 12 of them.
        const want = ['open', 'merged', 'closed', 'all'].includes(q('state')) ? q('state') : 'open';
        const list = await listPRs({
          repos,
          state: want === 'open' ? 'open' : want === 'all' ? 'all' : 'closed',
          envFile: ipaths.envFile
        });
        if (list.error) return send(res, 200, { error: list.error, points: [], prs: [] });
        const prs = list.items
          .filter((x) => !x.bot && (want === 'merged' ? !!x.merged : want === 'closed' ? !x.merged : true))
          .slice(0, 12);
        const points = [];
        const problems = [];
        await Promise.all(
          prs.map(async (pr) => {
            const repo = all.find((r) => r.name === pr.repo);
            try {
              const r = await prComments({
                repoPath: repo.path,
                repoName: repo.name,
                number: pr.number,
                envFile: ipaths.envFile
              });
              for (const pt of r.points || []) {
                points.push({ ...pt, prTitle: pr.title, prAuthor: pr.author, prUrl: pr.url });
              }
            } catch (e) {
              problems.push(`${pr.repo} #${pr.number}: ${e.message}`);
            }
          })
        );
        const rank = { High: 0, Medium: 1, Low: 2 };
        points.sort((a, b) => rank[a.priority] - rank[b.priority] || String(b.at).localeCompare(String(a.at)));
        return send(res, 200, {
          points,
          prs: prs.map((x) => ({
            repo: x.repo,
            number: x.number,
            title: x.title,
            url: x.url,
            author: x.author,
            state: x.merged ? 'merged' : x.state
          })),
          state: want,
          problems,
          at: new Date().toISOString()
        });
      }
      if (p === 'prs') {
        const all = allRepos(settings);
        const chosen = repoPicker(settings, all);
        const repos = all.filter((r) => (q('repo') ? r.name === q('repo') : q('all') === '1' || chosen(r)));
        const hidden = q('repo') || q('all') === '1' ? [] : all.filter((r) => !chosen(r)).map((r) => r.name);
        if (q('fresh') === '1') clearGithubCache();
        const r = await listPRs({ repos, state: q('state') || 'open', envFile: ipaths.envFile });
        // Link each PR to the kit's own review of it.
        const reviews = listReviews(settings.reportsDir);
        for (const it of r.items || []) {
          const rv = reviews.find((x) => x.repo === it.repo && x.pr === it.number);
          if (rv) {
            it.review = {
              tag: rv.tag,
              score: rv.latest?.score ?? null,
              merge: rv.latest?.merge || null,
              runs: rv.runs.length,
              updated: rv.updated
            };
          }
        }
        return send(res, 200, { ...r, hidden });
      }
      if (p === 'pr') {
        const repo = allRepos(settings).find((r) => r.name === q('repo'));
        const n = Number(q('n'));
        if (!repo || !Number.isInteger(n) || n < 1) return send(res, 400, { error: 'pick a repo and PR number' });
        try {
          return send(
            res,
            200,
            await prDetails({ repoPath: repo.path, repoName: repo.name, number: n, envFile: ipaths.envFile })
          );
        } catch (e) {
          return send(res, 502, { error: e.message });
        }
      }
      if (p === 'people') {
        try {
          const all = allRepos(settings);
          const mine = all.filter(repoPicker(settings, all));
          const one = q('repo') ? all.filter((r) => r.name === q('repo')) : [];
          const repos = one.length ? one : q('all') === '1' || !mine.length ? all : mine;
          const r = await people({ repos, days: Number(q('days')) || 90, envFile: ipaths.envFile });
          return send(res, 200, { ...r, choices: { project: mine.map((x) => x.name), all: all.map((x) => x.name) } });
        } catch (e) {
          return send(res, 502, { error: e.message });
        }
      }
      if (p === 'github/access') {
        if (q('fresh') === '1') clearGithubCache();
        const auth = await githubAuthInfo(ipaths.envFile).catch(() => null);
        const st = serviceStatus(ipaths).github;
        const repos = allRepos(settings).map((r) => {
          const rem = remoteOf(r.path);
          return { name: r.name, project: r.project, github: rem ? `${rem.owner}/${rem.repo}` : null };
        });
        return send(res, 200, {
          preference: githubPreference(),
          auth,
          saved: { connected: st.connected, token: st.token, host: st.host },
          gh: ghAccounts(),
          repos,
          prRepos: settings.prRepos
        });
      }
      if (p === 'github/repo-check') {
        const all = allRepos(settings);
        const pick = all.filter(repoPicker(settings, all));
        clearGithubCache();
        return send(res, 200, await checkRepoAccess({ repos: pick.length ? pick : all, envFile: ipaths.envFile }));
      }
      if (p === 'custom') {
        const cat = catalog(env);
        const kitNames = {
          agents: cat.agents.filter((a) => a.source !== 'yours').map((a) => a.name),
          commands: cat.commands.filter((c) => c.source !== 'yours').map((c) => c.name)
        };
        return send(res, 200, { ...listCustom(kitNames, settings, env), myRulesInClaude: settings.myRulesInClaude });
      }
      if (p === 'guardrails') return send(res, 200, guardrailsView(KIT, env));
      if (p === 'evals') return send(res, 200, evalsView(KIT, env));
      if (p === 'projects') return send(res, 200, listProjects(env));
      if (p === 'browse') return send(res, 200, await browse(q('path') || '', { files: q('files') === '1' }));
      const oc = /^jobs\/([\w-]+)\/outcome$/.exec(p);
      if (oc) {
        const job = jobs.get(oc[1]);
        if (!job) return send(res, 404, { error: 'no such job' });
        return send(res, 200, jobOutcome(job, settings.reportsDir));
      }
      const fl = /^jobs\/([\w-]+)\/flow$/.exec(p);
      if (fl) {
        const job = jobs.get(fl[1]);
        if (!job) return send(res, 404, { error: 'no such job' });
        return send(res, 200, {
          steps: job.flow?.steps || [],
          startedAt: job.flow?.startedAt || Date.parse(job.startedAt),
          summary: flowSummary(job),
          status: job.status,
          ai: job.ai,
          model: job.model || '',
          label: job.label
        });
      }
      const dl = /^jobs\/([\w-]+)\/download$/.exec(p);
      if (dl) {
        const job = jobs.get(dl[1]);
        if (!job) return send(res, 404, { error: 'no such job' });
        const what = q('what') === 'result' ? 'result' : 'log';
        const stamp = job.startedAt.slice(0, 16).replace(/[:T]/g, '-');
        const base = `${job.action}-${(job.repo || 'kit').replace(/[^\w.-]/g, '')}-${stamp}`;
        const body =
          what === 'result'
            ? job.lastResult ||
              job.log
                .filter((e) => e.kind === 'out')
                .map((e) => e.text)
                .join('') ||
              '(no result)'
            : job.log
                .map((e) =>
                  e.kind === 'user'
                    ? `\n> you: ${e.text}\n`
                    : e.kind === 'tool'
                      ? `  › ${e.text}\n`
                      : /\n$/.test(e.text)
                        ? e.text
                        : `${e.text}\n`
                )
                .join('');
        return send(res, 200, body, 'text/plain; charset=utf-8', {
          'Content-Disposition': `attachment; filename="${base}-${what}.${what === 'result' ? 'md' : 'txt'}"`
        });
      }
      if (p === 'integrations') {
        const defs = Object.fromEntries(
          Object.entries(SERVICES).map(([k, d]) => [
            k,
            { label: d.label, used: d.used, tokenHelp: d.tokenHelp, tokenUrl: d.tokenUrl }
          ])
        );
        if (q('fresh') === '1') clearGithubCache();
        const githubAuth = await githubAuthInfo(ipaths.envFile).catch(() => null);
        return send(res, 200, {
          defs,
          services: serviceStatus(ipaths),
          gh: ghStatus(),
          githubAuth,
          mcp: listMcp(ipaths, allRepos(settings)),
          envFile: ipaths.envFile
        });
      }
      const m = /^jobs\/([\w-]+)$/.exec(p);
      if (m) {
        const job = jobs.get(m[1]);
        return job ? send(res, 200, { ...publicJob(job), log: job.log }) : send(res, 404, { error: 'no such job' });
      }
      const s = /^jobs\/([\w-]+)\/stream$/.exec(p);
      if (s) return streamJob(req, res, jobs.get(s[1]));
    }

    if (req.method === 'POST') {
      // Uploads carry the file (base64): up to 8 MB attachments, 15 MB module files and sheets. Everything else is small.
      const big = ['uploads', 'progress/attach', 'progress/import', 'run-history/sheet'].includes(p);
      let body = await readBody(req, big ? 22 * 1024 * 1024 : 64 * 1024).catch((e) => ({ __error: e.message }));
      if (body.__error) {
        return send(res, 413, {
          error: body.__error === 'too large' ? 'the file is too large' : 'the request could not be read'
        });
      }
      if (p === 'jobs') {
        const c = ctx();
        // Token saver: a script-only command (/doctor, /check, /qa triage …) runs its script, not Claude.
        if (body.action === 'ai-command' && settings.scriptsFirst && body.params && !body.params.forceAi) {
          const line = `${body.params.command || ''} ${body.params.args || ''}`;
          const sc = scriptCommandOf(line);
          if (sc && !sc.error) body = { ...body, action: 'script-command', params: { repo: body.params.repo, line } };
        }
        const checked = checkParams(String(body.action || ''), body.params || {}, c);
        if (checked.error) return send(res, 400, { error: checked.error });
        const def = ACTIONS[body.action];
        if ((def.writes || checked.params.allowEdits || checked.params.changes) && body.confirmed !== true) {
          return send(res, 400, { error: 'please confirm first' });
        }
        const running = [...jobs.values()].filter((j) => j.status === 'running');
        const sig = jobSignature(body.action, checked.params);
        const twin = running.find((j) => j.sig === sig);
        if (twin) {
          return send(res, 409, {
            error: `"${twin.label}" is already running for ${twin.target || 'this repo'}; open it from the dock instead of starting it twice`,
            jobId: twin.id
          });
        }
        if (def.ai && running.some((j) => j.ai)) {
          return send(res, 409, {
            error:
              'an AI task is already running; wait for it, stop it, or reply in it (one at a time, so runs never touch the same files or waste tokens in parallel)'
          });
        }
        if (running.length >= 4) return send(res, 409, { error: 'four jobs are running; wait for one to finish' });
        // /re-review needs an earlier review of the PR. With none on this machine, the full first review runs instead.
        let { action } = body;
        // Same PR, same commit, already reviewed: ask before spending tokens on the same result again.
        const again = repeatedReview(action, checked.params, c.settings.reportsDir);
        if (again && body.confirmedRepeat !== true) {
          return send(res, 409, { error: again.message, confirm: 'repeat', review: again.review });
        }
        const fb = rereviewFallback(action, checked.params, c.settings.reportsDir);
        if (fb) {
          ({ action } = fb);
          Object.assign(checked.params, fb.params);
        }
        const r = startJob(action, checked.params, c.settings, await githubEnv(ipaths.envFile));
        if (!r.error) {
          jobs.get(r.job.id).sig = sig;
          if (fb) pushLog(jobs.get(r.job.id), 'info', fb.note);
        }
        return r.error ? send(res, 400, r) : send(res, 200, r.job);
      }
      const rp = /^jobs\/([\w-]+)\/reply$/.exec(p);
      if (rp) {
        const job = jobs.get(rp[1]);
        if (!job) return send(res, 404, { error: 'no such job' });
        if (body.allowEdits === true && body.confirmed !== true) {
          return send(res, 400, { error: 'please confirm file edits first' });
        }
        if (job.ai && [...jobs.values()].some((j) => j !== job && j.ai && j.status === 'running')) {
          return send(res, 409, { error: 'another AI task is running; wait for it or stop it' });
        }
        const auth = await githubEnv(ipaths.envFile);
        job.envOverride = auth.env;
        const r = replyJob(job, body.text, body.allowEdits === true, settings, body.model);
        return r.error ? send(res, 400, r) : send(res, 200, r.job);
      }
      if (p === 'open-terminal') {
        const c = ctx();
        const repo = c.repos.find((r) => r.name === body.repo);
        const dir = repo ? repo.path : body.repo === '' || body.repo === undefined ? KIT : null;
        if (!dir) return send(res, 400, { error: 'pick one of the listed repos' });
        const r = openTerminal(dir);
        return r.error ? send(res, 400, r) : send(res, 200, { ok: true, dir });
      }
      const rt = /^jobs\/([\w-]+)\/retry$/.exec(p);
      if (rt) {
        // Retry: the old run is stopped and forgotten, and the same task starts again from the beginning.
        const old = jobs.get(rt[1]);
        if (!old) return send(res, 404, { error: 'no such job' });
        if (!old.startParams) {
          return send(res, 400, { error: 'this run cannot be started again; start it from its screen' });
        }
        if (
          body.confirmed !== true &&
          (ACTIONS[old.action]?.writes || old.startParams.allowEdits || old.startParams.changes)
        ) {
          return send(res, 400, { error: 'please confirm first' });
        }
        if (old.status === 'running') {
          stopJob(old);
          await new Promise((r) => {
            const t = setInterval(() => old.status !== 'running' && (clearInterval(t), r()), 100);
            setTimeout(() => (clearInterval(t), r()), 8000);
          });
        }
        if (old.ai && [...jobs.values()].some((j) => j !== old && j.ai && j.status === 'running')) {
          return send(res, 409, { error: 'another AI task is running; wait for it or stop it' });
        }
        for (const l of old.listeners) l({ type: 'gone', next: null });
        jobs.delete(old.id);
        const c = ctx();
        const repo = old.startParams.repo && c.repos.find((r) => r.name === old.startParams.repo.name);
        const params = { ...old.startParams, ...(repo ? { repo } : {}) };
        const r = startJob(old.action, params, c.settings, old.ai ? await githubEnv(ipaths.envFile) : { env: {} });
        if (!r.error) jobs.get(r.job.id).sig = old.sig;
        return r.error ? send(res, 400, r) : send(res, 200, { ...r.job, replaced: old.id });
      }
      if (p === 'pick-native') {
        const kind = body.kind === 'file' ? 'file' : 'folder';
        const r = await pickNative({
          kind,
          title: String(body.title || (kind === 'file' ? 'Pick a file' : 'Pick a folder')),
          start: typeof body.start === 'string' ? body.start : '',
          md: body.md === true
        });
        if (r.path && isPrivateFile(r.path, env)) {
          return send(res, 400, { error: 'that file or folder holds tokens or private settings' });
        }
        return r.error ? send(res, r.unsupported ? 501 : 400, r) : send(res, 200, r);
      }
      const st = /^jobs\/([\w-]+)\/stop$/.exec(p);
      if (st) {
        const job = jobs.get(st[1]);
        if (!job) return send(res, 404, { error: 'no such job' });
        return send(res, 200, { stopped: stopJob(job) });
      }
      const cl = /^jobs\/([\w-]+)\/close$/.exec(p);
      if (cl) {
        // Take a finished run off the list (its reports stay in the reports folder).
        const job = jobs.get(cl[1]);
        if (!job) return send(res, 404, { error: 'no such job' });
        if (job.status === 'running') return send(res, 400, { error: 'pause or stop it first' });
        jobs.delete(cl[1]);
        return send(res, 200, { ok: true });
      }
      if (p.startsWith('integrations/') || p.startsWith('mcp/')) return await integrationsApi(res, p, body);
      // GitHub access per repo, folder or project: the access in use, every access on this machine, or a pasted token (not saved).
      if (p === 'github/diagnose') {
        const repo = allRepos({ ...settings, activeFolder: '' }).find((r) => r.name === String(body.repo || ''));
        if (!repo) return send(res, 400, { error: 'repo not found' });
        return send(res, 200, await diagnoseRepo({ name: repo.name, repoPath: repo.path, envFile: ipaths.envFile }));
      }
      if (p === 'github/access-check') {
        const all = allRepos({ ...settings, activeFolder: '' });
        const scope = String(body.scope || 'project');
        let repos;
        if (scope.startsWith('repo:')) repos = all.filter((r) => r.name === scope.slice(5));
        else if (scope.startsWith('folder:')) {
          repos = (folderList(settings).find((f) => samePath(f.path, scope.slice(7)))?.repos || []).filter(
            (r) => !r.hidden
          );
        } else if (scope === 'all') repos = all;
        else if (scope === 'view') repos = allRepos(settings);
        else {
          const mine = allRepos(settings).filter((r) => r.project);
          repos = mine.length ? mine : allRepos(settings);
        }
        if (!repos.length) return send(res, 400, { error: 'No repos in this choice' });
        const tok = body.token ? cleanText(body.token, 400) : '';
        if (tok && !/^(gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]{20,})$/.test(tok)) {
          return send(res, 400, { error: 'This does not look like a GitHub token (ghp_… or github_pat_…)' });
        }
        const r = await accessMatrix({
          repos: repos.slice(0, 60),
          envFile: ipaths.envFile,
          token: tok,
          current: body.current === true
        });
        return send(res, 200, { scope, ...r });
      }
      if (p === 'github/prefer') {
        const v = String(body.source || 'auto');
        if (!/^(auto|saved|gh:[A-Za-z0-9-]{1,39})$/.test(v)) {
          return send(res, 400, { error: 'pick one of the listed accounts' });
        }
        saveSettings({ githubPreference: v }, env);
        settings = resolveSettings(flags, env);
        setGithubPreference(v);
        const auth = await githubAuthInfo(ipaths.envFile).catch(() => null);
        return send(res, 200, { ok: true, auth });
      }
      if (p === 'github/switch') {
        if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
        const r = ghSwitch(String(body.user || ''));
        if (r.error) return send(res, 400, r);
        clearGithubCache();
        return send(res, 200, { ok: true, gh: ghAccounts() });
      }
      if (p === 'github/test-account') return send(res, 200, await ghTestAccount(String(body.user || '')));
      if (p === 'github/add-account') {
        if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
        const r = await ghAddAccount(body.token);
        clearGithubCache();
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'github/repos') {
        const names = Array.isArray(body.repos)
          ? body.repos.filter((n) => typeof n === 'string' && NAME_RE.test(n)).slice(0, 50)
          : [];
        saveSettings({ prRepos: names }, env);
        settings = resolveSettings(flags, env);
        clearGithubCache();
        return send(res, 200, { ok: true, prRepos: settings.prRepos });
      }
      if (p === 'points/check') {
        // Is a reviewer's comment valid? Script first: an outdated comment (its line changed since) is reported as
        // such without AI. Otherwise one short, read-only Claude run on the comment and its diff lines.
        if (body.outdated && body.force !== true) {
          return send(res, 200, {
            stale: true,
            note: 'GitHub marks this comment outdated: the lines it was on changed after it was written, so it is probably fixed or moved. Check it with AI only if you want to be sure.'
          });
        }
        const c = ctx();
        const where = body.path
          ? `${String(body.path).slice(0, 200)}${body.line ? `:${Number(body.line) || ''}` : ''}`
          : 'the PR as a whole';
        const fence = '```';
        const task =
          `Check one review comment on pull request ${String(body.url || '').replace(/#.*$/, '') || `#${Number(body.pr) || ''}`} (repo ${String(body.repo || '')}), at ${where}.\n` +
          `Comment by ${String(body.author || 'a reviewer').slice(0, 60)}:\n> ${String(body.body || '')
            .slice(0, 1500)
            .replace(/\n/g, '\n> ')}\n` +
          (body.hunk
            ? `Diff lines GitHub shows with it:\n${fence}diff\n${String(body.hunk).slice(0, 1600)}\n${fence}\n`
            : '') +
          'Decide from these lines first; read at most that one file around that line at the PR head if you must, nothing else. ' +
          'Reply in at most 6 short lines: VERDICT: VALID | STALE | WRONG | FALSE POSITIVE, the evidence (quote the line), the fix in one line if valid, and "Kit rule: <id> covers it" or "New rule worth adding: <one line>". No report, no PDF, do not post anything.';
        const checked = checkParams(
          'ai-ask',
          { repo: body.repo, task: 'check a review comment', model: c.settings.models?.ask || 'sonnet' },
          c
        );
        if (checked.error) return send(res, 400, checked);
        // eslint-disable-next-line no-control-regex -- strips control characters on purpose
        checked.params.task = task.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').slice(0, 5000); // keep the line breaks of the diff
        const r = startJob('ai-ask', checked.params, c.settings, await githubEnv(ipaths.envFile));
        if (r.error) return send(res, 400, r);
        const live = jobs.get(r.job.id);
        if (live && body.id) {
          live.saveKey = `point:${String(body.id).slice(0, 120)}`;
          live.saveMeta = { repo: String(body.repo || '').slice(0, 100), pr: Number(body.pr) || null };
        }
        return send(res, 200, { ...r.job, saveKey: live?.saveKey || null });
      }
      if (p === 'guardrails/custom/save') {
        const r = saveCustomGuardrail(body, env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'guardrails/custom/remove') {
        const r = removeCustomGuardrail(String(body.id || ''), env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'guardrails/test') {
        // What the hook would say about one command or file, with the settings as they are now (no model).
        const { evaluate, message } = await import(
          `${pathToFileURL(kitScript('hooks/guardrails.mjs')).href}?t=${Date.now()}`
        );
        const cwd = allRepos(settings).find((r) => r.name === body.repo)?.path || settings.root;
        const input = body.file
          ? {
              tool_name: ['Edit', 'Write', 'Read'].includes(body.tool) ? body.tool : 'Write',
              tool_input: { file_path: String(body.file).slice(0, 400) },
              cwd
            }
          : { tool_name: 'Bash', tool_input: { command: String(body.command || '').slice(0, 2000) }, cwd };
        const r = evaluate(input, {
          ...process.env,
          ...(body.dashboard ? { AI_KIT_NO_PUSH: '1', AI_KIT_READ_ONLY: '1' } : {})
        });
        return send(res, 200, {
          decision: r.decision,
          message: r.hits.length ? message(r) : '',
          rules: r.hits.map((h) => h.rule)
        });
      }
      if (p === 'evals/case/save') {
        const r = saveEvalCase(body, env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'evals/case/remove') {
        const r = removeEvalCase(String(body.id || ''), env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'evals/run') {
        const caseId = String(body.caseId || '');
        const dirOf = evalsView(KIT, env).cases.find((c) => c.id === caseId && !c.template);
        const runDir = path.resolve(String(body.runDir || ''));
        if (!dirOf) return send(res, 400, { error: 'pick one of your cases' });
        if (
          !settings.reportsDir ||
          !runDir.startsWith(path.resolve(settings.reportsDir) + path.sep) ||
          !isDir(runDir)
        ) {
          return send(res, 400, { error: 'pick a review run from the reports folder' });
        }
        const r = startJob('run-eval', { caseId, runDir, casesDir: dirOf.dir }, settings, { env: {} });
        return r.error ? send(res, 400, r) : send(res, 200, r.job);
      }
      if (p === 'rules/local/add') {
        const r = addLocalRule(body, env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'rules/local/update') {
        const r = updateLocalRule(String(body.id || ''), body, env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'rules/local/remove') {
        if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
        const r = removeLocalRule(String(body.id || ''), env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'rules/local/export') {
        const dest = String(body.dest || '');
        if (!dest || !path.isAbsolute(dest) || !isDir(dest)) {
          return send(res, 400, { error: 'pick a folder to export to' });
        }
        if (isPrivateFile(path.join(dest, 'x.md'), env)) {
          return send(res, 400, { error: 'pick a folder outside the kit settings' });
        }
        const r = exportLocalRules(dest, env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p.startsWith('run-history/')) {
        const repo = findRepo(settings, body.repo);
        if (!repo) return send(res, 400, { error: 'pick one of the listed repos' });
        if (p === 'run-history/rerun') {
          // Runs the tests again: asked first on the page, one at a time (a new login ends the other run's sessions).
          if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
          const busy = testRunBusy();
          if (busy) {
            return send(res, 409, {
              error: `a test run is already running (${busy.target}); test runs go one at a time, so wait for it or stop it`,
              jobId: busy.id
            });
          }
          // A recorded run started from a terminal (or anywhere) holds the recorder's lock in the repo.
          const held = runLock(repo, env);
          if (held) {
            return send(res, 409, {
              error: `a recorded test run is already running in ${repo.name} (started ${held.startedAt || 'earlier'}, process ${held.pid}); test runs go one at a time. If no run is going on, delete ${held.file}`
            });
          }
          const plan = rerunPlan(repo, { module: body.module, runId: body.runId, tcs: body.tcs }, env);
          if (plan.error) return send(res, 400, plan);
          // plainEnv: the test process gets the dashboard's own environment, without the kit's Jira / GitHub tokens.
          const job = newJob(
            'run-history-rerun',
            plan.label,
            { repo },
            {
              target: plan.target,
              plainEnv: true,
              rh: { module: plan.module, runId: plan.runId, count: plan.count, lockFile: runLockFile(repo, env) }
            }
          );
          pushLog(
            job,
            'info',
            `Running in ${repo.name}: ${plan.shown}\nThe tests run against the environment set in the repo (the recorder checks it is a test host); no AI, no tokens. Stop ends the run at once: it is not recorded, and the tests' own clean-up does not run.`
          );
          // When the rerun ends, its report is kept with the others (Reports tab).
          job.onDone = (j) => {
            // Kept off the request thread; until then it still counts as a test run (the next run would overwrite it).
            j.rh.next = true;
            syncReportsAsync(repo, env)
              .then((r) => {
                if (r.added?.length) {
                  pushLog(j, 'info', `Kept the HTML report of ${r.added.length} run(s) under Run history → Reports.`);
                }
              })
              .catch((e) => pushLog(j, 'error', `Could not keep the report: ${e.message}`))
              .finally(() => {
                j.rh.next = false;
              });
          };
          runTurn(job, { cmd: plan.cmd, args: plan.args }, plan.cwd, settings.reportsDir);
          return send(res, 200, publicJob(job));
        }
        if (p === 'run-history/ai-triage' || p === 'run-history/ai-categories') {
          // Opt-in AI help: asked first on the page, one AI task at a time, read-only in the repo.
          if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
          const running = [...jobs.values()].filter((j) => j.status === 'running');
          if (running.some((j) => j.ai)) {
            return send(res, 409, {
              error: 'an AI task is already running; wait for it, stop it, or reply in it (one at a time)'
            });
          }
          if (running.length >= 4) return send(res, 409, { error: 'four jobs are running; wait for one to finish' });
          const ask = {
            module: String(body.module || ''),
            runId: String(body.runId || ''),
            key: String(body.key || '')
          };
          const plan = p === 'run-history/ai-triage' ? aiTriagePlan(repo, ask, env) : aiCategoryPlan(repo, ask, env);
          if (plan.error) return send(res, 400, plan);
          const c = ctx();
          const checked = checkParams(
            'ai-ask',
            { repo: repo.name, task: 'run history', model: c.settings.models?.tests || '' },
            c
          );
          if (checked.error) return send(res, 400, { error: checked.error });
          checked.params.task = plan.prompt;
          const started = startJob('ai-ask', checked.params, c.settings);
          if (started.error) return send(res, 400, started);
          const job = jobs.get(started.job.id);
          job.label = plan.label;
          if (plan.request) {
            job.rh = { aiCategories: true, module: plan.request.module };
            job.onDone = (j) => {
              if (j.status !== 'done') return;
              const s = saveAiCategories(repo, plan.request, j.lastResult, env);
              pushLog(
                j,
                'info',
                s.saved
                  ? `Saved ${s.saved} AI category suggestion(s) for ${s.of} error group(s). Run history shows them marked AI until a person sets the category.`
                  : 'No usable category suggestion in the answer; nothing saved.'
              );
            };
          }
          return send(res, 200, publicJob(job));
        }
        if (p === 'run-history/run') {
          // Run a module, recorded. preview: the checked plan only. Otherwise asked first on the page, one test run at
          // a time (a new login ends the other run's sessions).
          const plan = runModulePlan(repo, body, env);
          if (plan.error) return send(res, 400, plan);
          if (body.preview === true) {
            return send(res, 200, {
              steps: plan.steps.map((x) => ({ kind: x.kind, label: x.label, shown: x.shown })),
              shownEnv: plan.shownEnv,
              filtered: plan.filtered,
              reruns: plan.reruns,
              allure: plan.allure,
              lastFull: plan.lastFull
            });
          }
          if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
          const busy = testRunBusy();
          if (busy) {
            return send(res, 409, {
              error: `a test run is already running (${busy.target}); test runs go one at a time, so wait for it or stop it`,
              jobId: busy.id
            });
          }
          const held = runLock(repo, env);
          if (held) {
            return send(res, 409, {
              error: `a recorded test run is already running in ${repo.name} (started ${held.startedAt || 'earlier'}, process ${held.pid}); test runs go one at a time. If no run is going on, delete ${held.file}`
            });
          }
          return send(res, 200, runJobView(startModuleRun(repo, plan)));
        }
        if (p === 'run-history/clean') {
          // Clean up leftover test data with the repo's sweepers: a dry run first; removing needs that preview (recent,
          // same choices) and a confirm. It signs in like a test run, so it is one of the test runs: one at a time.
          await loadSweepers(repo, env);
          const plan = cleanPlan(
            repo,
            {
              modules: body.modules,
              minAge: body.minAge,
              account: body.account,
              dryRun: body.dryRun !== false,
              skipPreview: body.skipPreview === true
            },
            env
          );
          if (plan.error) return send(res, 400, plan);
          if (!plan.dryRun && body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
          const busy = testRunBusy();
          if (busy) {
            return send(res, 409, {
              error: `a test run is already running (${busy.target}); clean up after it ends`,
              jobId: busy.id
            });
          }
          const held = runLock(repo, env);
          if (held) {
            return send(res, 409, {
              error: `a recorded test run is already running in ${repo.name} (started ${held.startedAt || 'earlier'}, process ${held.pid}); clean up after it ends. If no run is going on, delete ${held.file}`
            });
          }
          const what = plan.dryRun ? 'Preview clean-up' : 'Clean up';
          const job = newJob(
            'run-history-clean',
            `${what}: ${plan.modules.join(', ')}`,
            { repo },
            {
              target: `clean-up · ${plan.modules.join(', ')}`,
              plainEnv: true,
              envOverride: plan.env,
              rh: {
                clean: true,
                dryRun: plan.dryRun,
                modules: plan.modules,
                account: plan.account,
                minAge: plan.minAge,
                lockFile: runLockFile(repo, env)
              }
            }
          );
          pushLog(
            job,
            'info',
            `Running in ${repo.name}: ${plan.shown}\n${plan.dryRun ? 'Dry run: lists what would be removed, touches nothing.' : plan.skipPreview ? 'Removes without a preview: every record of these modules with the runtime tag and older than the age limit.' : 'Runs the sweepers again with the same rules (runtime tag, older than the age limit): they remove what matches now, which can be more than the preview listed (records that crossed the age limit since).'} It signs in with account ${plan.account}, which ends that account's other sessions. The repo's script checks the base URL host first${plan.expectHost ? ` (it must still be ${plan.expectHost}, the preview's host)` : ''}. No AI, no tokens.`
          );
          job.onDone = () => forgetList(repo);
          runTurn(job, { cmd: plan.cmd, args: plan.args }, repo.path, settings.reportsDir);
          return send(res, 200, cleanJobView(repo.name));
        }
        if (p === 'run-history/run/stop-after') {
          // Stop after current tests: the recorder lets the running TCs finish, interrupts any that start meanwhile and records a partial
          // run; the dashboard starts no further step (reruns) of its own run either.
          const job = [...jobs.values()]
            .filter(
              (j) =>
                (j.action === 'run-history-run' || j.action === 'run-history-rerun') &&
                j.repo === repo.name &&
                (j.status === 'running' || j.rh?.next)
            )
            .pop();
          // Between steps, or in a step before the run: nothing is recording, so no later step starting is enough.
          if (job?.rh && (job.rh.current?.kind === 'before' || (job.rh.next && job.status !== 'running'))) {
            job.rh.cancel = true;
            return send(res, 200, {
              message:
                job.rh.current?.kind === 'before'
                  ? `The run will not start after "${job.rh.current.label}".`
                  : 'No further step starts.'
            });
          }
          // The recorded run itself: only the repo's stop command can end it gently. Later steps are cancelled only
          // when that worked, so a failed stop leaves the run as it was.
          const sp = stopPlan(repo, env);
          if (sp.error) return send(res, 400, sp);
          // Awaited without blocking: the server keeps answering (and the run's progress keeps showing) while it asks.
          const out = await spawnText(sp.cmd, sp.args, {
            cwd: sp.cwd,
            env: { ...process.env, AI_KIT_DASHBOARD: '1', NO_COLOR: '1' }
          });
          const line =
            String(out.stdout || out.stderr || '')
              .trim()
              .split(/\r?\n/)
              .filter(Boolean)
              .pop() || '';
          if (out.status === 0 && job?.rh) job.rh.cancel = true;
          if (job) {
            pushLog(
              job,
              'info',
              `Stop after current tests asked${out.status === 0 ? '' : ' (it did not work)'}. ${line}`
            );
          }
          return send(
            res,
            out.status === 0 ? 200 : 409,
            out.status === 0
              ? { message: line || 'Stop asked.' }
              : { error: line || 'no recorded run is going on in this repo' }
          );
        }
        let r;
        if (p === 'run-history/presets/save') r = savePreset(repo, body.name, body.options, env);
        else if (p === 'run-history/presets/delete') r = deletePreset(repo, String(body.name || ''), env);
        else if (p === 'run-history/reports/sync') {
          r = await syncReportsAsync(repo, env).catch((e) => ({
            error: `could not read the report folders: ${e.message}`
          }));
        }
        // Changes of the kept reports wait for a sync going on in its worker (one change of the store at a time).
        else if (p === 'run-history/reports/keep') {
          r = await withReports(repo, env, () => setReportKeep(repo, body.keep, env));
        } else if (p === 'run-history/reports/pin') {
          r = await withReports(repo, env, () => pinReport(repo, String(body.id || ''), body.pinned === true, env));
        } else if (p === 'run-history/reports/delete') {
          r =
            body.confirmed === true
              ? await withReports(repo, env, () => deleteReport(repo, String(body.id || ''), env))
              : { error: 'please confirm first' };
        } else if (p === 'run-history/include') {
          r = setInclude(repo.name, String(body.runId || ''), body.include === true, env);
        } else if (p === 'run-history/include-many') {
          r = setIncludeMany(repo.name, body.runIds, body.include === true, env);
        } else if (p === 'run-history/label') r = setLabel(repo.name, String(body.runId || ''), body.label, env);
        else if (p === 'run-history/folder') r = setFolder(repo.name, repo.path, body.folder, env);
        else if (p === 'run-history/sheet') r = importRunSheet(repo.name, body, env);
        else if (p === 'run-history/category') r = setCategory(repo, body, env);
        else r = { error: 'unknown run-history action' };
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p.startsWith('progress/')) {
        const project = loadProject(env).name;
        let r;
        if (p === 'progress/module') r = saveModule(project, body, env);
        else if (p === 'progress/module/remove') {
          r =
            body.confirmed === true
              ? removeModule(project, String(body.id || ''), env)
              : { error: 'please confirm first' };
        } else if (p === 'progress/comment') {
          r = addComment(project, String(body.id || ''), body.text, body.by || '', env);
        } else if (p === 'progress/attach') r = attachFile(project, String(body.id || ''), body, env);
        else if (p === 'progress/attach/remove') {
          r = removeAttachment(project, String(body.id || ''), String(body.name || ''), env);
        } else if (p === 'progress/import') r = importSheet(project, body, env);
        else if (p === 'progress/import/apply') r = applySheet(project, body, env);
        else if (p === 'progress/sheet/remove') {
          r =
            body.confirmed === true
              ? removeSheet(project, String(body.id || ''), { keepModules: body.keepModules === true }, env)
              : { error: 'please confirm first' };
        } else if (p === 'progress/group/remove') {
          r =
            body.confirmed === true
              ? removeGroup(project, String(body.key || ''), env)
              : { error: 'please confirm first' };
        } else if (p === 'progress/reset') {
          r = body.confirmed === true ? resetProgress(project, env) : { error: 'please confirm first' };
        } else if (p === 'progress/sheet') r = sheetForImport(project, String(body.id || ''), env);
        else if (p === 'progress/sync-tests') {
          const repo = findRepo(settings, body.repo);
          let recorded = null;
          try {
            recorded = repo ? moduleResults(repo, env) : null;
          } catch {
            recorded = null; // a broken run-history folder must not stop the sync
          }
          r = repo ? syncFromTests(project, repo, env, recorded) : { error: 'pick one of the listed repos' };
        } else if (p === 'progress/refresh') {
          // Module progress opened: refresh the results of modules already read from test folders (no new modules).
          r = refreshFromTests(project, allRepos({ ...settings, activeFolder: '' }), env, (repo) =>
            moduleResults(repo, env)
          );
        } else if (p === 'progress/pdf') {
          const d = loadProgress(project, env);
          if (!d.modules.length) return send(res, 400, { error: 'add or import modules first' });
          const dir = path.join(trackerDir(env), 'exports');
          fs.mkdirSync(dir, { recursive: true });
          const base = `progress-${project.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`;
          const html = path.join(dir, `${base}.html`);
          fs.writeFileSync(html, progressHtml(project, d));
          let pdf = false;
          try {
            const { tryWritePdf } = await import(
              pathToFileURL(path.join(KIT, 'code-review', 'scripts', 'pdf-print.mjs')).href
            );
            pdf = await tryWritePdf(
              html,
              path.join(dir, `${base}.pdf`),
              allRepos(settings).map((x) => x.path)
            );
          } catch {
            pdf = false;
          }
          r = { ok: true, html: `${base}.html`, pdf: pdf ? `${base}.pdf` : null };
        } else r = { error: 'unknown progress action' };
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'queue/save') {
        const r = saveQueueItem(body, { allowedActions: WORKFLOW_ACTIONS }, env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'saved/job') {
        // Keep a finished run's answer. The text comes from the run itself, not from the page.
        const job = jobs.get(String(body.id || ''));
        if (!job) return send(res, 404, { error: 'this run is no longer in memory (the dashboard restarted)' });
        if (job.status === 'running') return send(res, 400, { error: 'wait for the run to finish' });
        const text =
          job.lastResult ||
          job.log
            .filter((e) => e.kind === 'out')
            .map((e) => e.text)
            .join('')
            .slice(-40_000);
        const r = saveResult(
          {
            key: job.saveKey || `job:${job.id}`,
            kind: job.action,
            title: job.label,
            target: job.target,
            text,
            meta: job.saveMeta
          },
          env
        );
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (['claude-items/save', 'claude-items/toggle', 'claude-items/new'].includes(p)) {
        const opts = { repos: allRepos(settings).map((r) => ({ name: r.name, path: r.path })), kit: KIT };
        const r =
          p === 'claude-items/new'
            ? newClaudeItem(body, env)
            : p === 'claude-items/save'
              ? saveClaudeItem(
                  { path: body.path, text: body.text, confirmedRepo: body.confirmedRepo === true },
                  opts,
                  env
                )
              : toggleClaudeItem(
                  { path: body.path, on: body.on === true, confirmedRepo: body.confirmedRepo === true },
                  opts,
                  env
                );
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'saved/remove') {
        const r = removeSaved(String(body.id || ''), env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'saved/clear') {
        return body.confirmed === true
          ? send(res, 200, clearSaved(env))
          : send(res, 400, { error: 'please confirm first' });
      }
      if (p === 'queue/remove') {
        const r = removeQueueItem(String(body.id || ''), env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'queue/run') {
        const it = loadQueue(env).items.find((x) => x.id === body.id);
        if (!it?.workflow) return send(res, 400, { error: 'not a workflow' });
        const r = runWorkflow(it, false);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p.startsWith('custom/')) {
        const cat = catalog(env);
        const kitNames = {
          agents: cat.agents.filter((a) => a.source !== 'yours').map((a) => a.name),
          commands: cat.commands.filter((c) => c.source !== 'yours').map((c) => c.name)
        };
        const kind = ['agent', 'command', 'rule'].includes(body.kind) ? body.kind : null;
        const relink = () => settings.myRulesInClaude && linkClaudeMd(true, settings, env);
        if (p === 'custom/preview') {
          if (!kind) return send(res, 400, { error: 'unknown kind' });
          const f = readForImport(body.path, env);
          if (f.error) return send(res, 400, f);
          const i =
            kind === 'rule'
              ? {
                  name: f.name
                    .replace(/\.md$/i, '')
                    .toLowerCase()
                    .replace(/[^a-z0-9]+/g, '-'),
                  problems: [],
                  description: (/^#\s+(.+)$/m.exec(f.text) || [])[1] || ''
                }
              : inspectCustom(kind, f.text, f.name);
          const clash =
            kind === 'agent'
              ? kitNames.agents.includes(i.name)
              : kind === 'command'
                ? kitNames.commands.includes(i.name)
                : false;
          return send(res, 200, {
            name: i.name,
            description: i.description,
            problems: i.problems,
            clash,
            excerpt: f.text.slice(0, 1500),
            size: f.text.length
          });
        }
        if (p === 'custom/save') {
          if (!kind) return send(res, 400, { error: 'unknown kind' });
          let text = typeof body.text === 'string' ? body.text : null;
          if (body.path) {
            const f = readForImport(body.path, env);
            if (f.error) return send(res, 400, f);
            ({ text } = f);
          } else if (body.form) text = customTemplate(kind, body.form);
          if (!text) return send(res, 400, { error: 'pick a file or fill in the form' });
          if (kind === 'rule' && body.scope) {
            text = withRuleScope(text, Object.hasOwn(RULE_SCOPES, body.scope) ? body.scope : 'all');
          }
          const r = saveCustom(
            kind,
            { name: body.name || body.form?.name, text, overwrite: body.overwrite === true },
            kitNames,
            env
          );
          if (r.error) return send(res, 400, r);
          catalogCache = null;
          if (kind === 'rule' && body.enable !== false) {
            saveSettings({ myRules: [...new Set([...settings.myRules, r.name])] }, env);
            settings = resolveSettings(flags, env);
            relink();
          }
          return send(res, 200, r);
        }
        if (p === 'custom/remove') {
          if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
          const r = removeCustom(kind, body.name, env);
          if (r.error) return send(res, 400, r);
          catalogCache = null;
          if (kind === 'rule') {
            saveSettings({ myRules: settings.myRules.filter((n) => n !== body.name) }, env);
            settings = resolveSettings(flags, env);
            relink();
          }
          return send(res, 200, r);
        }
        if (p === 'custom/restore') {
          const r = restoreCustom(String(body.file || ''), env);
          if (r.error) return send(res, 400, r);
          catalogCache = null;
          return send(res, 200, r);
        }
        if (p === 'custom/scope') {
          // Change where one of the user's rules applies (the marker is kept in the rule file itself).
          const name = String(body.name || '');
          const scope = Object.hasOwn(RULE_SCOPES, body.scope) ? body.scope : 'all';
          const file = /^[a-z0-9][a-z0-9-]{0,60}$/.test(name)
            ? path.join(listCustom({ agents: [], commands: [] }, settings, env).paths.rules, `${name}.md`)
            : null;
          if (!file || !fs.existsSync(file)) return send(res, 400, { error: 'unknown rule' });
          fs.writeFileSync(file, withRuleScope(fs.readFileSync(file, 'utf8'), scope));
          return send(res, 200, { ok: true, scope: ruleScopeOf(fs.readFileSync(file, 'utf8')) });
        }
        if (p === 'custom/rules') {
          const names = Array.isArray(body.enabled)
            ? body.enabled.filter((n) => typeof n === 'string' && /^[a-z0-9][a-z0-9-]{0,60}$/.test(n)).slice(0, 30)
            : [];
          saveSettings({ myRules: names }, env);
          settings = resolveSettings(flags, env);
          relink();
          return send(res, 200, { ok: true, myRules: settings.myRules });
        }
        if (p === 'custom/claude-md') {
          if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
          const link = body.link === true;
          saveSettings({ myRulesInClaude: link }, env);
          settings = resolveSettings(flags, env);
          return send(res, 200, linkClaudeMd(link, settings, env));
        }
        return send(res, 404, { error: 'not found' });
      }
      if (p === 'uploads') {
        const r = saveUpload(body, env);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'ideas/add') {
        const r = addIdea(settings.reportsDir, body);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'ideas/reject') {
        if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
        const r = rejectIdeas(settings.reportsDir, body.ids, body.note);
        return r.error ? send(res, 400, r) : send(res, 200, r);
      }
      if (p === 'projects/save') {
        const r = saveProfile(body, env);
        return r.error ? send(res, 400, r) : send(res, 200, { ...r, ...listProjects(env) });
      }
      if (p === 'projects/activate') {
        if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
        const r = activateProfile(String(body.slug || ''), env);
        if (r.error) return send(res, 400, r);
        const patch = { setupDone: true };
        if (r.folders?.root && isDir(r.folders.root) && !samePath(r.folders.root, settings.root)) {
          patch.root = path.resolve(r.folders.root);
          patch.folders = [settings.root, ...settings.folders]
            .filter((f, i, a) => !samePath(f, patch.root) && a.findIndex((x) => samePath(x, f)) === i)
            .slice(0, 20);
          patch.activeFolder = patch.root;
        }
        if (r.folders?.reportsDir && isDir(r.folders.reportsDir)) patch.reportsDir = r.folders.reportsDir;
        saveSettings(patch, env);
        flags = { ...flags, root: undefined, reports: undefined };
        settings = resolveSettings(flags, env);
        catalogCache = null;
        return send(res, 200, { ok: true, name: r.name, settings });
      }
      // Projects → Load folder: more local folders with repos, and repos hidden with (−). Nothing on disk changes.
      if (p === 'folders/add') {
        const v = cleanText(body.path, 500);
        if (!v || !isDir(v)) return send(res, 400, { error: `Folder not found: ${v || '(empty)'}` });
        const dir = path.resolve(v);
        if (samePath(dir, settings.root) || settings.folders.some((f) => samePath(f, dir))) {
          return send(res, 400, { error: 'This folder is already loaded' });
        }
        if (settings.folders.length >= 20) return send(res, 400, { error: 'At most 20 folders. Remove one first.' });
        saveSettings({ folders: [...settings.folders, dir], ...(body.use === true ? { activeFolder: dir } : {}) }, env);
        settings = resolveSettings(flags, env);
        return send(res, 200, { ok: true, path: dir, repos: reposIn(dir).length });
      }
      if (p === 'folders/remove') {
        const v = String(body.path || '');
        if (!v || !settings.folders.some((f) => samePath(f, v))) {
          return send(res, 400, {
            error:
              v && samePath(v, settings.root)
                ? 'The main repos folder is changed in Settings'
                : 'This folder is not loaded'
          });
        }
        saveSettings(
          {
            folders: settings.folders.filter((f) => !samePath(f, v)),
            ...(settings.activeFolder && samePath(settings.activeFolder, v) ? { activeFolder: '' } : {})
          },
          env
        );
        settings = resolveSettings(flags, env);
        return send(res, 200, { ok: true });
      }
      if (p === 'folders/active') {
        const v = cleanText(body.path, 500);
        if (v && !foldersOf(settings).some((f) => samePath(f, v))) {
          return send(res, 400, { error: 'Load this folder first' });
        }
        saveSettings({ activeFolder: v ? path.resolve(v) : '' }, env);
        settings = resolveSettings(flags, env);
        return send(res, 200, { ok: true, activeFolder: settings.activeFolder, repos: allRepos(settings).length });
      }
      if (p === 'repos/hide' || p === 'repos/unhide') {
        const v = cleanText(body.path, 500);
        if (!v || !path.isAbsolute(v)) return send(res, 400, { error: 'repo path needed' });
        const rest = settings.hiddenRepos.filter((h) => !samePath(h, v));
        saveSettings({ hiddenRepos: p === 'repos/hide' ? [...rest, path.resolve(v)] : rest }, env);
        settings = resolveSettings(flags, env);
        return send(res, 200, { ok: true, hidden: p === 'repos/hide' });
      }
      if (p === 'settings') {
        const patch = {};
        for (const k of ['root', 'reportsDir']) {
          if (body[k] === undefined) continue;
          const v = cleanText(body[k], 500);
          if (v && !isDir(v)) {
            return send(res, 400, { error: `${k === 'root' ? 'Repos folder' : 'Reports folder'} not found: ${v}` });
          }
          patch[k] = v ? path.resolve(v) : undefined;
        }
        if (body.claudePath !== undefined) {
          const v = cleanText(body.claudePath, 500);
          if (v && !fs.existsSync(v)) return send(res, 400, { error: `Claude Code not found at ${v}` });
          patch.claudePath = v;
          claudeCache = null;
        }
        if (body.allowedTools !== undefined) {
          const v = cleanText(body.allowedTools, 1000);
          if (v && !/^[A-Za-z0-9_,:*() ./-]+$/.test(v)) {
            return send(res, 400, { error: 'allowed tools: use names like Read,Grep,Bash(git diff:*)' });
          }
          patch.allowedTools = cleanTools(v);
        }
        if (body.models && typeof body.models === 'object') {
          const m = {};
          for (const t of MODEL_TASKS) {
            const v = cleanText(body.models[t], 60);
            if (v && !MODEL_RE.test(v)) {
              return send(res, 400, { error: `model for ${t}: use opus, sonnet, haiku or a model id` });
            }
            m[t] = v;
          }
          patch.models = m;
        }
        if (typeof body.scriptsFirst === 'boolean') patch.scriptsFirst = body.scriptsFirst;
        if (typeof body.gapPass === 'boolean') patch.gapPass = body.gapPass;
        if (typeof body.allowEdits === 'boolean') patch.allowEdits = body.allowEdits;
        if (typeof body.welcome === 'boolean') patch.welcome = body.welcome;
        if (typeof body.autoRefresh === 'boolean') patch.autoRefresh = body.autoRefresh;
        if (body.refreshMinutes !== undefined) {
          const n = Number(body.refreshMinutes);
          if (![1, 2, 5, 10, 15, 30, 60].includes(n)) {
            return send(res, 400, { error: 'refresh every 1, 2, 5, 10, 15, 30 or 60 minutes' });
          }
          patch.refreshMinutes = n;
        }
        if (body.maxTurns !== undefined) {
          const n = Number(body.maxTurns);
          if (!Number.isInteger(n) || n < 0 || n > 500) {
            return send(res, 400, { error: 'stop after: a whole number from 0 (no limit) to 500' });
          }
          patch.maxTurns = n;
        }
        if (body.instructions && typeof body.instructions === 'object') {
          patch.instructions = Object.fromEntries(
            ['all', 'review', 'tests'].map((k) => [
              k,
              String(body.instructions[k] ?? '')
                // eslint-disable-next-line no-control-regex -- strips control characters on purpose
                .replace(/\u0000/g, '')
                .slice(0, 4000)
            ])
          );
        }
        if (body.defaultRepo !== undefined) {
          const v = cleanText(body.defaultRepo, 120);
          if (v && !NAME_RE.test(v)) return send(res, 400, { error: 'unknown repo' });
          patch.defaultRepo = v;
        }
        if (body.setupDone === true) patch.setupDone = true;
        saveSettings(patch, env);
        // What was saved on the Settings page now wins over --root / --reports from the start command.
        flags = { ...flags, root: undefined, reports: undefined };
        settings = resolveSettings(flags, env);
        return send(res, 200, { ok: true, settings });
      }
    }
    return send(res, 404, { error: 'not found' });
  }

  async function integrationsApi(res, p, body) {
    const service = String(body.service || '');
    const known = Object.prototype.hasOwnProperty.call(SERVICES, service);
    if (p === 'integrations/test' || p === 'integrations/save') {
      if (!known) return send(res, 400, { error: 'unknown service' });
      const r = resolveInput(service, body, ipaths);
      if (r.error) return send(res, 400, { error: r.error });
      const t = await testConnection(service, r.cfg);
      if (p === 'integrations/test' || !t.ok) return send(res, t.ok ? 200 : 400, t.ok ? t : { ...t, error: t.message });
      saveService(service, r.cfg, ipaths);
      clearGithubCache();
      return send(res, 200, { ...t, saved: true, services: serviceStatus(ipaths) });
    }
    if (p === 'integrations/disconnect') {
      if (!known) return send(res, 400, { error: 'unknown service' });
      if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
      disconnectService(service, ipaths);
      clearGithubCache();
      return send(res, 200, { ok: true, services: serviceStatus(ipaths) });
    }
    if (p === 'integrations/transport') {
      const r = setTransport(service, body.transport, ipaths);
      return r.error ? send(res, 400, r) : send(res, 200, { ok: true, services: serviceStatus(ipaths) });
    }
    if (p === 'integrations/gh-login') {
      if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
      const r = ghLoginWithSavedToken(ipaths);
      clearGithubCache();
      return r.error ? send(res, 400, r) : send(res, 200, r);
    }
    // GitHub MCP: check an access (project repos over REST + an MCP handshake), then add the server with it.
    if (p === 'mcp/github-check' || p === 'mcp/github-add') {
      const access = String(body.access || '');
      const oauth = access === 'oauth';
      const token = oauth ? '' : accessToken(access, ipaths.envFile);
      if (!oauth && !token) {
        return send(res, 400, { error: 'This access has no token (connect it first, or log the gh account in)' });
      }
      let repoCheck = null;
      if (!oauth) {
        const view = allRepos(settings);
        const mine = view.filter((r) => r.project);
        const repos = (mine.length ? mine : view).filter((r) => r.github).slice(0, 30);
        if (repos.length) {
          const mx = await accessMatrix({ repos, envFile: ipaths.envFile, token });
          const a = mx.accesses[0];
          repoCheck = {
            seen: repos.filter((r) => a?.repos[r.name]?.ok).length,
            of: repos.length,
            login: a?.login || null,
            refused: repos.filter((r) => a && !a.repos[r.name]?.ok).map((r) => r.name)
          };
        }
      }
      if (p === 'mcp/github-check') {
        const mcpTest = oauth
          ? { ok: null, message: 'Sign-in happens in Claude Code or Cursor, so it cannot be tested here.' }
          : await testGithubMcp(token);
        return send(res, 200, { repoCheck, mcp: mcpTest });
      }
      if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
      if (repoCheck && !repoCheck.seen && body.force !== true) {
        return send(res, 400, {
          error: `This access cannot see any of the project repos (${repoCheck.refused.join(', ')}), so the MCP server could not either. Pick another access, or press Diagnose in GitHub access → Repos.`,
          repoCheck
        });
      }
      const tools = (Array.isArray(body.tools) ? body.tools : ['claude']).filter(
        (x) => x === 'claude' || x === 'cursor'
      );
      if (!tools.length) return send(res, 400, { error: 'pick Claude Code and/or Cursor' });
      const run = (args, cwd) => runClaudeSync(settings, args, cwd);
      const r = addGithubMcp(ipaths, { url: GITHUB_MCP_URL, token, tools, replace: body.replace === true }, run);
      if (r.error) return send(res, 400, r);
      return send(res, 200, { ...r, oauth, repoCheck, mcp: listMcp(ipaths, allRepos(settings)) });
    }
    if (p === 'mcp/off' || p === 'mcp/on') {
      if (body.confirmed !== true) return send(res, 400, { error: 'please confirm first' });
      const run = (args, cwd) => runClaudeSync(settings, args, cwd);
      const r = p === 'mcp/off' ? mcpOff(ipaths, body.id, run) : mcpOn(ipaths, body.id, run);
      return r.error ? send(res, 400, r) : send(res, 200, { ...r, mcp: listMcp(ipaths, allRepos(settings)) });
    }
    return send(res, 404, { error: 'not found' });
  }

  function streamJob(req, res, job) {
    if (!job) return send(res, 404, { error: 'no such job' });
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      ...SECURITY_HEADERS
    });
    const write = (ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`);
    write({ type: 'snapshot', job: publicJob(job), log: job.log });
    // The stream stays open after a run ends: a reply starts the next turn of the same task.
    const listener = (ev) => write(ev);
    job.listeners.add(listener);
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
    req.on('close', () => {
      clearInterval(ping);
      job.listeners.delete(listener);
    });
  }

  /** Start one queued workflow (a script action: no AI, no tokens). */
  function runWorkflow(it, scheduled) {
    const c = ctx();
    const { action } = it.workflow;
    const checked = checkParams(
      action,
      { repo: it.workflow.repo || settings.defaultRepo || c.repos.find((r) => r.project)?.name },
      c
    );
    if (checked.error) {
      if (scheduled) markRan(it.id, { error: checked.error }, env);
      return checked;
    }
    const r = startJob(action, checked.params, c.settings, { env: {} });
    if (scheduled || !r.error) markRan(it.id, r.error ? { error: r.error } : { job: r.job.id, scheduled }, env);
    return r.error ? r : { ok: true, job: r.job };
  }
  // Scheduled workflows run while the dashboard runs; one look a minute.
  const scheduler = setInterval(() => {
    try {
      for (const it of dueWorkflows(env)) runWorkflow(it, true);
    } catch {
      /* a broken queue file must not stop the server */
    }
  }, 60_000);
  scheduler.unref?.();
  server.on('close', () => clearInterval(scheduler));

  server.dashboardKey = key;
  return server;
}

/** Open a terminal window in a folder (the dashboard never runs typed shell commands itself). */
function openTerminal(dir) {
  try {
    if (process.platform === 'win32') {
      const wt = spawnSync('where', ['wt'], { encoding: 'utf8', windowsHide: true }).status === 0;
      const line = wt ? `/c start "" wt -d "${dir}"` : `/c start "" /D "${dir}" cmd.exe`;
      spawn('cmd.exe', [line], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', ['-a', 'Terminal', dir], { detached: true, stdio: 'ignore' }).unref();
    } else {
      const term = ['x-terminal-emulator', 'gnome-terminal', 'konsole', 'xterm'].find(
        (t) => spawnSync('which', [t]).status === 0
      );
      if (!term) return { error: 'no terminal app found on this machine' };
      spawn(term, [], { cwd: dir, detached: true, stdio: 'ignore' }).unref();
    }
    return { ok: true };
  } catch (e) {
    return { error: e.message };
  }
}

function lockedPage() {
  return `<!doctype html><meta charset="utf-8"><title>Spidy AI Kit</title>
<body style="font:16px system-ui;display:grid;place-items:center;height:90vh;color:#334">
<div style="max-width:420px;text-align:center"><h2>Open the link from the terminal</h2>
<p>For safety the dashboard opens only from the link it printed when it started (it contains a one-time key).</p>
<p style="color:#778">Run <code>npm run dashboard</code> in the ai-kit folder, or <code>/dashboard</code> in Claude Code.</p></div></body>`;
}

function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['cmd.exe', ['/c', 'start', '""', `"${url}"`]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  try {
    spawn(cmd, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: process.platform === 'win32'
    }).unref();
  } catch {
    /* the link is printed anyway */
  }
}

function parseFlags(argv) {
  const f = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--open') f.open = true;
    else if (a === '--port') f.port = Number(argv[++i]);
    else if (a === '--root') f.root = argv[++i];
    else if (a === '--reports') f.reports = argv[++i];
    else if (a === '--help' || a === '-h') f.help = true;
  }
  return f;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const flags = parseFlags(process.argv.slice(2));
  if (flags.help) {
    console.log(
      'usage: node dashboard/server.mjs [--open] [--port 4477] [--root <repos folder>] [--reports <review-reports folder>]'
    );
    process.exit(0);
  }
  const server = createServer({ flags });
  const want = Number.isInteger(flags.port) && flags.port > 0 ? flags.port : 4477;
  let tries = 0;
  server.on('error', (e) => {
    if (e.code === 'EADDRINUSE' && !flags.port && tries++ < 10) return server.listen(want + tries, '127.0.0.1');
    console.error(`dashboard: ${e.message}`);
    process.exit(1);
  });
  server.on('listening', () => {
    const url = `http://127.0.0.1:${server.address().port}/?k=${server.dashboardKey}`;
    const s = resolveSettings(flags);
    console.log(
      `\n  Spidy AI Kit dashboard is running.\n\n  Open: ${url}\n\n  Repos:   ${s.root}\n  Reports: ${s.reportsDir || '(none found)'}\n\n  Keep this window open. Press Ctrl+C to stop.\n`
    );
    if (flags.open) openBrowser(url);
  });
  server.listen(want, '127.0.0.1');
  const stopAll = () => {
    for (const j of jobs.values()) stopJob(j);
    process.exit(0);
  };
  process.on('SIGINT', stopAll);
  process.on('SIGTERM', stopAll);
}
