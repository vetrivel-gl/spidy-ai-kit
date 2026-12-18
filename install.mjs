#!/usr/bin/env node
/**
 * AI kit — global installer. Run once per machine; every repo can then use the commands.
 *
 *   node install.mjs                       install / refresh (same as --update)
 *   node install.mjs --tool claude|cursor|both   which editors get commands + agents (default both)
 *   node install.mjs --dry-run             print what would happen, write nothing
 *   node install.mjs --force               replace same-named files this installer did not create
 *   node install.mjs --copilot <repo>      also write .github/prompts, .github/agents and copilot-instructions.md in <repo>
 *   node install.mjs --update              refresh an existing install (the default run does the same)
 *   node install.mjs --with-hooks          also print the token-usage hook JSON to merge into your settings (never edits them)
 *   node install.mjs --with-hook <repo>    install the code-review pre-push hook (blocks Critical findings) in a repo, or every repo in a folder
 *   node install.mjs --unhook <repo>       remove that pre-push hook
 *   node install.mjs --with-ci <repo>      copy the GitHub Action that reviews every PR into <repo>/.github/workflows (opt-in)
 *   node install.mjs --no-git-ignore       do not add .cursor/last-run and .cursor/token-usage to your global git ignore
 *   node install.mjs --reports-dir <dir>   central folder for review reports (code-review kit)
 *   node install.mjs --uninstall           remove only the files this installer wrote (tracked in the manifest) and the guardrail hook
 *   node install.mjs --no-guardrails       install without the guardrail hook (and remove it if it is there)
 *   node install.mjs --guardrails-cursor   also add the guardrail hook to ~/.cursor/hooks.json (opt-in: Cursor's hook format is not verified)
 *   node install.mjs --no-token-meter      install without the token meter (and remove it if it is there)
 *
 * Guardrails (on by default): hooks/guardrails.mjs runs before every Bash / PowerShell / Read / Edit / Write / Grep /
 * WebFetch call in Claude Code and blocks or asks on protected-branch pushes, skipped hooks, secrets, production hosts
 * and repo changes by the read-only review agent. Only its own entry in ~/.claude/settings.json is added or removed;
 * the first change keeps a copy as settings.json.ai-kit-backup. Rules and levels: docs/guardrails.md.
 *
 * Where things go (each folder can be moved with an env var, which the tests use):
 *   ~/.ai-kit/            scripts, hooks, docs, rules, templates, commands, agents, code-review, dashboard, recorder (AI_KIT_HOME)
 *   ~/.claude/commands    one file per command, <ai-kit> rendered to the absolute path              (CLAUDE_HOME)
 *   ~/.claude/agents      one file per agent
 *   ~/.cursor/commands    same commands for Cursor                                                  (CURSOR_HOME)
 *   ~/.cursor/agents      same agents for Cursor
 *   ~/.ai-kit/.install-manifest.json   every file written, so --uninstall removes only those
 * The user folder itself (~) is AI_KIT_USER_HOME, else the OS home.
 *
 * Sources use the token <ai-kit> for the installed kit folder; the installer renders it to an absolute path
 * (forward slashes, Windows and POSIX). Repo-local output (.cursor/last-run, docs/reports, reports/) stays in the repo.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validate } from './scripts/validate-kit.mjs';

const KIT = path.dirname(fileURLToPath(import.meta.url));
const COPY_DIRS = [
  'scripts',
  'hooks',
  'docs',
  'rules',
  'templates',
  'commands',
  'agents',
  'code-review',
  'dashboard',
  'recorder'
];
const SKIP_NAMES = new Set(['.git', 'node_modules', '.DS_Store', 'Thumbs.db']);
const SKIP_EXT = /\.(swp|swo|log)$/i;
const RENDER_EXT = /\.(md|json|mjs)$/i;
const GIT_IGNORE_ENTRIES = ['.cursor/last-run/', '.cursor/token-usage/'];
const MANIFEST_NAME = '.install-manifest.json';

export function parseArgs(argv) {
  const out = { tool: 'both' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    if (['tool', 'copilot', 'reports-dir', 'with-hook', 'unhook', 'with-ci'].includes(key)) {
      out[key] = argv[++i];
    } else {
      out[key] = true;
    }
  }
  return out;
}

const fwd = (p) => String(p).split(path.sep).join('/');

export function resolveHomes(env = process.env) {
  const userHome = env.AI_KIT_USER_HOME || os.homedir();
  return {
    userHome,
    aiHome: env.AI_KIT_HOME || path.join(userHome, '.ai-kit'),
    claudeHome: env.CLAUDE_HOME || path.join(userHome, '.claude'),
    cursorHome: env.CURSOR_HOME || path.join(userHome, '.cursor')
  };
}

/** Replace <ai-kit> with the installed kit folder. A path with spaces is quoted as one token. */
export function renderKitPath(text, aiHome) {
  const base = fwd(aiHome);
  if (!/\s/.test(base)) return text.split('<ai-kit>').join(base);
  return text.replace(/<ai-kit>(\/[A-Za-z0-9_./*-]*)?/g, (m, rest) => `"${base}${rest || ''}"`);
}

function listFiles(dir, skip = () => false) {
  const out = [];
  (function walk(p) {
    for (const e of fs.readdirSync(p, { withFileTypes: true })) {
      if (SKIP_NAMES.has(e.name) || SKIP_EXT.test(e.name)) continue;
      const f = path.join(p, e.name);
      if (skip(f)) continue;
      if (e.isDirectory()) walk(f);
      else out.push(f);
    }
  })(dir);
  return out;
}

function kitVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(KIT, 'package.json'), 'utf8')).version;
  } catch {
    return 'unknown';
  }
}

function readManifest(aiHome) {
  try {
    return JSON.parse(fs.readFileSync(path.join(aiHome, MANIFEST_NAME), 'utf8'));
  } catch {
    return null;
  }
}

function frontMatterDescription(text) {
  const m = String(text)
    .replace(/\r\n/g, '\n')
    .match(/^---\n([\s\S]*?)\n---\n/);
  return m ? m[1] : null;
}

/** Plan every file the installer writes: [{ to, content | from, kind }]. */
export function plan(opts, homes) {
  const jobs = [];
  const { aiHome, claudeHome, cursorHome } = homes;
  const tools = [];
  if (['claude', 'both'].includes(opts.tool)) tools.push(['claude', claudeHome]);
  if (['cursor', 'both'].includes(opts.tool)) tools.push(['cursor', cursorHome]);

  // 1. The kit folder (~/.ai-kit). Owned by the installer: overwritten on every run.
  for (const dir of COPY_DIRS) {
    const root = path.join(KIT, dir);
    if (!fs.existsSync(root)) continue;
    const isReviewKit = dir === 'code-review';
    for (const file of listFiles(root)) {
      const relPath = path.relative(KIT, file);
      const to = path.join(aiHome, relPath);
      const render = !isReviewKit && RENDER_EXT.test(file) && path.basename(file) !== 'validate-kit.mjs';
      jobs.push({ kind: 'kit', to, from: file, render });
    }
  }
  jobs.push({ kind: 'kit', to: path.join(aiHome, 'VERSION'), content: `${kitVersion()}\n` });

  // 2. Commands and agents for each editor. Never replace a file the installer did not write (unless --force).
  for (const [tool, home] of tools) {
    for (const [dir, sub] of [
      ['commands', 'commands'],
      ['agents', 'agents']
    ]) {
      const root = path.join(KIT, dir);
      for (const file of fs.readdirSync(root).filter((n) => n.endsWith('.md'))) {
        jobs.push({ kind: 'tool', tool, to: path.join(home, sub, file), from: path.join(root, file), render: true });
      }
    }
  }

  // 3. Optional per-repo Copilot files (Copilot has no global folder).
  if (opts.copilot) {
    const repo = path.resolve(opts.copilot);
    for (const file of fs.readdirSync(path.join(KIT, 'commands')).filter((n) => n.endsWith('.md'))) {
      jobs.push({
        kind: 'copilot',
        to: path.join(repo, '.github', 'prompts', file.replace(/\.md$/, '.prompt.md')),
        from: path.join(KIT, 'commands', file),
        render: true,
        copilot: 'prompt'
      });
    }
    for (const file of fs.readdirSync(path.join(KIT, 'agents')).filter((n) => n.endsWith('.md'))) {
      jobs.push({
        kind: 'copilot',
        to: path.join(repo, '.github', 'agents', file.replace(/\.md$/, '.agent.md')),
        from: path.join(KIT, 'agents', file),
        render: true
      });
    }
    jobs.push({
      kind: 'copilot',
      to: path.join(repo, '.github', 'copilot-instructions.md'),
      from: path.join(KIT, 'templates', 'copilot-instructions.md'),
      render: true
    });
  }
  return jobs;
}

const ASCII = [
  [/[—–]/g, '-'],
  [/→/g, '->'],
  [/[“”]/g, '"'],
  [/[‘’]/g, "'"]
];

function contentFor(job, homes) {
  if (job.content !== undefined) return job.content;
  let text = fs.readFileSync(job.from, 'utf8');
  if (job.render) text = renderKitPath(text, homes.aiHome);
  if (job.copilot === 'prompt') {
    for (const [re, s] of ASCII) text = text.replace(re, s);
    text = text.replace(/\r\n/g, '\n');
    const fm = frontMatterDescription(text);
    if (fm && !/^\s*mode\s*:/m.test(fm)) {
      text = text.replace(/^---\n([\s\S]*?)\n---\n/, (m, body) => `---\n${body}\nmode: 'agent'\n---\n`);
    }
  }
  return text;
}

function hooksSnippet(homes) {
  const hooks = path.join(homes.aiHome, 'hooks').split(path.sep).join('/');
  const q = (f) => `node "${hooks}/${f}"`;
  return {
    claude: {
      hooks: {
        UserPromptSubmit: [{ hooks: [{ type: 'command', command: q('token-usage-host-prompt.mjs'), timeout: 900 }] }],
        Stop: [{ hooks: [{ type: 'command', command: q('token-usage-host-stop.mjs'), timeout: 30 }] }]
      }
    },
    cursor: {
      version: 1,
      hooks: {
        beforeSubmitPrompt: [{ command: q('token-usage-before-prompt.mjs') }],
        stop: [{ command: q('token-usage-stop.mjs') }]
      }
    }
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Guardrails: a PreToolUse hook in ~/.claude/settings.json (and, opt-in, ~/.cursor/hooks.json). Only entries whose
// command runs hooks/guardrails.mjs are ever added or removed; every other setting is left exactly as it was.
// ---------------------------------------------------------------------------------------------------------------

const GUARD_MARK = 'hooks/guardrails.mjs';
export const GUARD_MATCHER = 'Bash|PowerShell|Read|Edit|Write|MultiEdit|NotebookEdit|Grep|WebFetch';
const CURSOR_EVENTS = ['beforeShellExecution', 'beforeReadFile'];

export function guardrailCommand(homes, host = 'claude') {
  return `node "${fwd(path.join(homes.aiHome, 'hooks', 'guardrails.mjs'))}"${host === 'cursor' ? ' --host cursor' : ''}`;
}

function readSettings(file) {
  if (!fs.existsSync(file)) return { exists: false, data: {} };
  try {
    const text = fs.readFileSync(file, 'utf8');
    return { exists: true, data: text.trim() ? JSON.parse(text) : {} };
  } catch {
    return { exists: true, data: null };
  }
}

const isOurs = (entry) => JSON.stringify(entry || {}).includes(GUARD_MARK);

function writeSettings(file, data, existed) {
  if (existed && !fs.existsSync(`${file}.ai-kit-backup`)) fs.copyFileSync(file, `${file}.ai-kit-backup`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

/** Add (or refresh) the guardrail hook. Returns the settings files it changed. */
export function applyGuardrails(homes, opts, say = console.log) {
  const changed = [];
  const dry = Boolean(opts['dry-run']);
  if (['claude', 'both'].includes(opts.tool)) {
    const file = path.join(homes.claudeHome, 'settings.json');
    const { exists, data } = readSettings(file);
    if (!data) say(`  ! guardrails not added: ${file} is not valid JSON (fix it, then re-run)`);
    else {
      data.hooks = data.hooks && typeof data.hooks === 'object' ? data.hooks : {};
      const list = (Array.isArray(data.hooks.PreToolUse) ? data.hooks.PreToolUse : []).filter((e) => !isOurs(e));
      list.push({
        matcher: GUARD_MATCHER,
        hooks: [{ type: 'command', command: guardrailCommand(homes), timeout: 15 }]
      });
      data.hooks.PreToolUse = list;
      if (!dry) writeSettings(file, data, exists);
      changed.push(file);
      say(`  ✓ guardrails ${dry ? 'would be ' : ''}on for Claude Code (${file})`);
    }
  }
  if (opts['guardrails-cursor'] && ['cursor', 'both'].includes(opts.tool)) {
    const file = path.join(homes.cursorHome, 'hooks.json');
    const { exists, data } = readSettings(file);
    if (!data) say(`  ! Cursor guardrails not added: ${file} is not valid JSON`);
    else {
      data.version = data.version || 1;
      data.hooks = data.hooks && typeof data.hooks === 'object' ? data.hooks : {};
      for (const ev of CURSOR_EVENTS) {
        const list = (Array.isArray(data.hooks[ev]) ? data.hooks[ev] : []).filter((e) => !isOurs(e));
        list.push({ command: guardrailCommand(homes, 'cursor') });
        data.hooks[ev] = list;
      }
      if (!dry) writeSettings(file, data, exists);
      changed.push(file);
      say(
        `  ✓ guardrails ${dry ? 'would be ' : ''}on for Cursor (${file}) — Cursor's hook format is not verified yet; check the first block`
      );
    }
  }
  return changed;
}

/** Remove only the guardrail entries; drop containers this left empty. */
export function removeGuardrails(homes, say = console.log, dry = false) {
  const removed = [];
  for (const [file, events] of [
    [path.join(homes.claudeHome, 'settings.json'), ['PreToolUse']],
    [path.join(homes.cursorHome, 'hooks.json'), CURSOR_EVENTS]
  ]) {
    const { exists, data } = readSettings(file);
    if (!exists || !data || !data.hooks) continue;
    let touched = false;
    for (const ev of events) {
      if (!Array.isArray(data.hooks[ev])) continue;
      const keep = data.hooks[ev].filter((e) => !isOurs(e));
      if (keep.length === data.hooks[ev].length) continue;
      touched = true;
      if (keep.length) data.hooks[ev] = keep;
      else delete data.hooks[ev];
    }
    if (!touched) continue;
    if (!Object.keys(data.hooks).length) delete data.hooks;
    removed.push(file);
    if (dry) {
      say(`  would remove the guardrail hook from ${file}`);
      continue;
    }
    const onlyVersion = Object.keys(data).every((k) => k === 'version');
    if (file.endsWith('hooks.json') && onlyVersion) fs.rmSync(file, { force: true });
    else fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
    say(`  ✓ guardrail hook removed from ${file}`);
  }
  return removed;
}

// ---------------------------------------------------------------------------------------------------------------
// Token meter: UserPromptSubmit + Stop hooks in ~/.claude/settings.json that only measure (never block). Only entries
// whose command runs hooks/token-meter.mjs are ever added or removed.
// ---------------------------------------------------------------------------------------------------------------

const METER_MARK = 'hooks/token-meter.mjs';
const METER_EVENTS = { UserPromptSubmit: 'prompt', Stop: 'stop' };
const isMeter = (entry) => JSON.stringify(entry || {}).includes(METER_MARK);

export function meterCommand(homes, event) {
  return `node "${fwd(path.join(homes.aiHome, 'hooks', 'token-meter.mjs'))}" --event ${event}`;
}

/** Add (or refresh) the token meter. Returns the settings files it changed. */
export function applyTokenMeter(homes, opts, say = console.log) {
  if (!['claude', 'both'].includes(opts.tool)) return [];
  const dry = Boolean(opts['dry-run']);
  const file = path.join(homes.claudeHome, 'settings.json');
  const { exists, data } = readSettings(file);
  if (!data) {
    say(`  ! token meter not added: ${file} is not valid JSON (fix it, then re-run)`);
    return [];
  }
  data.hooks = data.hooks && typeof data.hooks === 'object' ? data.hooks : {};
  for (const [ev, arg] of Object.entries(METER_EVENTS)) {
    const list = (Array.isArray(data.hooks[ev]) ? data.hooks[ev] : []).filter((e) => !isMeter(e));
    list.push({ hooks: [{ type: 'command', command: meterCommand(homes, arg), timeout: 30 }] });
    data.hooks[ev] = list;
  }
  if (!dry) writeSettings(file, data, exists);
  say(
    `  ✓ token meter ${dry ? 'would be ' : ''}on for Claude Code — see usage: node "${fwd(path.join(homes.aiHome, 'hooks', 'token-meter.mjs'))}" --report`
  );
  return [file];
}

/** Remove only the token-meter entries; drop containers this left empty. */
export function removeTokenMeter(homes, say = console.log, dry = false) {
  const file = path.join(homes.claudeHome, 'settings.json');
  const { exists, data } = readSettings(file);
  if (!exists || !data || !data.hooks) return [];
  let touched = false;
  for (const ev of Object.keys(METER_EVENTS)) {
    if (!Array.isArray(data.hooks[ev])) continue;
    const keep = data.hooks[ev].filter((e) => !isMeter(e));
    if (keep.length === data.hooks[ev].length) continue;
    touched = true;
    if (keep.length) data.hooks[ev] = keep;
    else delete data.hooks[ev];
  }
  if (!touched) return [];
  if (!Object.keys(data.hooks).length) delete data.hooks;
  if (dry) say(`  would remove the token meter from ${file}`);
  else {
    fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
    say(`  ✓ token meter removed from ${file}`);
  }
  return [file];
}

function globalIgnoreFile(userHome) {
  // A moved user folder (tests, AI_KIT_USER_HOME) never touches the real git configuration.
  if (process.env.AI_KIT_USER_HOME) return path.join(userHome, '.config', 'git', 'ignore');
  let file = '';
  try {
    file = spawnSync('git', ['config', '--global', '--get', 'core.excludesFile'], { encoding: 'utf8' }).stdout.trim();
  } catch {
    /* git missing */
  }
  if (file.startsWith('~')) file = path.join(userHome, file.slice(1));
  return file || path.join(process.env.XDG_CONFIG_HOME || path.join(userHome, '.config'), 'git', 'ignore');
}

function addGlobalIgnore(homes, say) {
  const file = globalIgnoreFile(homes.userHome);
  let current = '';
  try {
    current = fs.readFileSync(file, 'utf8');
  } catch {
    /* new file */
  }
  const have = new Set(current.split(/\r?\n/));
  const missing = GIT_IGNORE_ENTRIES.filter((e) => !have.has(e));
  if (!missing.length) return say(`  ✓ global git ignore already lists ${GIT_IGNORE_ENTRIES.join(', ')}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${current && !current.endsWith('\n') ? '\n' : ''}# AI kit output\n${missing.join('\n')}\n`);
  say(`  ✓ added ${missing.join(', ')} to your global git ignore (${file})`);
}

function removeEmptyDirs(files, stopAt) {
  const dirs = new Set(files.map((f) => path.dirname(f)));
  for (const d of [...dirs].sort((a, b) => b.length - a.length)) {
    let cur = d;
    while (cur.length > stopAt.length && fs.existsSync(cur)) {
      try {
        if (fs.readdirSync(cur).length) break;
        fs.rmdirSync(cur);
      } catch {
        break;
      }
      cur = path.dirname(cur);
    }
  }
}

export function uninstall(homes, opts, say = console.log) {
  removeGuardrails(homes, say, Boolean(opts['dry-run']));
  removeTokenMeter(homes, say, Boolean(opts['dry-run']));
  const manifest = readManifest(homes.aiHome);
  if (!manifest) {
    say(`No manifest at ${path.join(homes.aiHome, MANIFEST_NAME)} — nothing to uninstall.`);
    return { removed: [] };
  }
  const removed = [];
  for (const f of manifest.files) {
    if (!fs.existsSync(f)) continue;
    if (opts['dry-run']) {
      say(`  would remove ${f}`);
    } else {
      fs.rmSync(f, { force: true });
    }
    removed.push(f);
  }
  if (!opts['dry-run']) {
    removeEmptyDirs(removed, homes.userHome);
    fs.rmSync(path.join(homes.aiHome, MANIFEST_NAME), { force: true });
    removeEmptyDirs([path.join(homes.aiHome, MANIFEST_NAME)], homes.userHome);
  }
  say(
    `${opts['dry-run'] ? 'Would remove' : 'Removed'} ${removed.length} file(s). Files this installer did not write were left alone.`
  );
  return { removed };
}

function writeManifest(homes, written, extra = {}) {
  const manifest = {
    schema: 1,
    version: kitVersion(),
    installedAt: new Date().toISOString(),
    kit: fwd(KIT),
    source: fwd(KIT),
    aiHome: fwd(homes.aiHome),
    files: [...new Set(written)].sort(),
    ...extra
  };
  fs.mkdirSync(homes.aiHome, { recursive: true });
  fs.writeFileSync(path.join(homes.aiHome, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
}

export function install(opts, homes, say = console.log) {
  const problems = validate();
  if (problems.length) {
    say(`Kit validation failed (${problems.length}). Fix the kit before installing:`);
    for (const p of problems.slice(0, 10)) say(`  - ${p}`);
    return { ok: false, written: [], skipped: [] };
  }
  if (!opts['dry-run']) fs.mkdirSync(homes.userHome, { recursive: true });
  const previous = readManifest(homes.aiHome);
  const ours = new Set((previous?.files || []).map((f) => path.resolve(f)));
  const jobs = plan(opts, homes);
  const written = [];
  const skipped = [];
  const dry = Boolean(opts['dry-run']);

  say(`${dry ? 'Dry run — ' : ''}Installing AI kit ${kitVersion()} (${opts.tool}) → ${homes.aiHome}`);
  for (const job of jobs) {
    const to = path.resolve(job.to);
    const exists = fs.existsSync(to);
    const guarded = job.kind !== 'kit';
    if (guarded && exists && !ours.has(to) && !opts.force) {
      skipped.push(to);
      say(`  ! skipped ${to} — exists and was not installed by this kit (use --force to replace)`);
      continue;
    }
    const content = contentFor(job, homes);
    if (!dry) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to, content);
    }
    written.push(to);
  }
  say(
    `  ✓ ${written.length} file(s) ${dry ? 'would be ' : ''}written${skipped.length ? `, ${skipped.length} skipped` : ''}`
  );

  // Remove files an older install wrote that the kit no longer ships. The code-review kit's own files are not
  // stale: its installer below writes them again.
  const reviewFiles = reviewKitTargets(opts, homes);
  const keep = new Set([...written, ...reviewFiles.map((f) => path.resolve(f))]);
  const stale = [...ours].filter((f) => !keep.has(f) && !skipped.includes(f) && fs.existsSync(f));
  for (const f of stale) {
    if (!dry) fs.rmSync(f, { force: true });
  }
  if (stale.length) {
    if (!dry) removeEmptyDirs(stale, homes.userHome);
    say(`  ✓ ${stale.length} stale file(s) from an older install ${dry ? 'would be ' : ''}removed`);
  }

  // Record what we wrote now, so a failure below never leaves untracked files behind. Review kit files an earlier
  // install wrote stay on the list until its installer runs.
  const ownedReview = reviewFiles.map((f) => path.resolve(f)).filter((f) => ours.has(f) && fs.existsSync(f));
  if (!dry) writeManifest(homes, [...written, ...ownedReview]);

  // The code-review kit installs its own commands / agent / skill from the copy in ~/.ai-kit.
  const reviewConflicts = reviewFiles.filter((f) => fs.existsSync(f) && !ours.has(path.resolve(f)));
  if (reviewConflicts.length && !opts.force) {
    written.push(...ownedReview);
    say(
      `  ! code-review kit skipped — ${reviewConflicts.length} same-named file(s) already exist and were not installed by this kit (for example ${reviewConflicts[0]}). Re-run with --force to take them over.`
    );
  } else if (dry) {
    say('  would run the code-review kit installer (--global)');
    written.push(...reviewFiles.map((f) => path.resolve(f)));
  } else {
    const args = [path.join(homes.aiHome, 'code-review', 'install.mjs'), '--global', '--tool', opts.tool];
    if (opts['no-git-ignore']) args.push('--no-git-ignore');
    if (opts['reports-dir']) args.push('--reports-dir', opts['reports-dir']);
    const r = spawnSync(process.execPath, args, {
      encoding: 'utf8',
      env: {
        ...process.env,
        AI_KIT_USER_HOME: homes.userHome,
        CLAUDE_HOME: homes.claudeHome,
        CURSOR_HOME: homes.cursorHome
      }
    });
    if (r.status !== 0) {
      say(`  ! code-review kit installer failed:\n${(r.stderr || r.stdout || '').trim()}`);
      return { ok: false, written, skipped };
    }
    say(
      '  ✓ code-review kit installed (/verify-code, /pr-code-review, /re-review, /review-report, /address-review, /verify-functional, /review-help)'
    );
    for (const f of reviewFiles) if (fs.existsSync(f)) written.push(path.resolve(f));
  }

  // Guardrails: on by default; --no-guardrails takes them out again.
  let guardrails = [];
  if (opts['no-guardrails']) removeGuardrails(homes, say, dry);
  else guardrails = applyGuardrails(homes, opts, say).map(fwd);

  // Token meter: on by default (measures only); --no-token-meter takes it out again.
  let tokenMeter = [];
  if (opts['no-token-meter']) removeTokenMeter(homes, say, dry);
  else tokenMeter = applyTokenMeter(homes, opts, say).map(fwd);

  if (!dry) writeManifest(homes, written, { guardrails, tokenMeter });
  return { ok: true, written, skipped };
}

/** Files the code-review kit's own global installer writes for the chosen editors. */
export function reviewKitTargets(opts, homes) {
  const out = [];
  const cmds = path.join(KIT, 'code-review', 'cursor', 'commands');
  const names = fs.existsSync(cmds) ? fs.readdirSync(cmds).filter((n) => n.endsWith('.md')) : [];
  if (['claude', 'both'].includes(opts.tool)) {
    for (const n of names) out.push(path.join(homes.claudeHome, 'commands', n));
    out.push(path.join(homes.claudeHome, 'agents', 'pr-reviewer.md'));
    out.push(...skillFiles(path.join(homes.claudeHome, 'skills', 'code-review'), homes));
  }
  if (['cursor', 'both'].includes(opts.tool)) {
    for (const n of names) out.push(path.join(homes.cursorHome, 'commands', n));
    out.push(...skillFiles(path.join(homes.cursorHome, 'skills', 'code-review'), homes));
  }
  return out;
}

function skillFiles(destDir) {
  const src = path.join(KIT, 'code-review', 'cursor', 'skills', 'code-review');
  if (!fs.existsSync(src)) return [];
  return listFiles(src).map((f) => path.join(destDir, path.relative(src, f)));
}

/** Pre-push review hook: the code-review kit installs it; this only calls that installer from ~/.ai-kit. */
function runReviewHook(homes, repo, remove) {
  const installer = path.join(homes.aiHome, 'code-review', 'install.mjs');
  if (!fs.existsSync(installer)) {
    console.error('code-review kit is not installed yet. Run: node install.mjs');
    process.exit(1);
  }
  const r = spawnSync(process.execPath, [installer, remove ? '--unhook' : '--hook', path.resolve(String(repo))], {
    stdio: 'inherit'
  });
  if (r.status !== 0) process.exit(r.status || 1);
}

/** Opt-in CI: copy the AI PR review workflow into a repo. Never replaces a file that is already there unless --force. */
export function copyCi(homes, repo, opts, say = console.log) {
  const from = path.join(KIT, 'code-review', 'ci', 'github-actions', 'ai-pr-review.yml');
  const to = path.join(path.resolve(String(repo)), '.github', 'workflows', 'ai-pr-review.yml');
  if (!fs.existsSync(from)) {
    say('  ! the CI workflow is missing from the kit (code-review/ci/github-actions/ai-pr-review.yml)');
    return false;
  }
  if (fs.existsSync(to) && !opts.force) {
    say(`  ! skipped ${to} — already exists (use --force to replace)`);
    return false;
  }
  if (opts['dry-run']) {
    say(`  would copy the AI PR review workflow to ${to}`);
    return true;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  say(`  ✓ AI PR review workflow copied to ${to}. Add the secret it names in your repo settings, then commit it.`);
  return true;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help || opts.h) {
    console.log(
      fs
        .readFileSync(fileURLToPath(import.meta.url), 'utf8')
        .split('*/')[0]
        .replace(/^#!.*\n\/\*\*\n/, '')
        .replace(/^ \* ?/gm, '')
    );
    return;
  }
  if (!['claude', 'cursor', 'both'].includes(opts.tool)) {
    console.error(`Unknown --tool "${opts.tool}" (use claude | cursor | both)`);
    process.exit(1);
  }
  const homes = resolveHomes();
  if (opts.uninstall) {
    uninstall(homes, opts);
    return;
  }
  if (opts.unhook) {
    runReviewHook(homes, opts.unhook, true);
    return;
  }
  const result = install(opts, homes);
  if (!result.ok) process.exit(1);
  if (opts['with-hook'] && !opts['dry-run']) runReviewHook(homes, opts['with-hook'], false);
  if (opts['with-ci']) copyCi(homes, opts['with-ci'], opts);
  if (!opts['dry-run'] && !opts['no-git-ignore']) addGlobalIgnore(homes, console.log);
  if (opts['with-hooks']) {
    const h = hooksSnippet(homes);
    console.log('\nOptional token-usage hooks (not applied — merge by hand):');
    console.log(
      `\nClaude Code (${path.join(homes.claudeHome, 'settings.json')}):\n${JSON.stringify(h.claude, null, 2)}`
    );
    console.log(`\nCursor (${path.join(homes.cursorHome, 'hooks.json')}):\n${JSON.stringify(h.cursor, null, 2)}`);
  }
  if (!opts['dry-run']) {
    console.log(`
Done. Restart Claude Code and reload Cursor, then in any repo:
  /help            command list (Claude Code: /kit-help)
  /qa <KEY>        tests for a ticket        /check    gate + review scan        /ship   commit, push, PR
  /verify-code     before push               /pr-code-review <pr-url>   review a PR
Update: git pull in the ai-kit repo, then node install.mjs --update.   Remove: node install.mjs --uninstall.`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
