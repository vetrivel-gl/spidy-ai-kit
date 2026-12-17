#!/usr/bin/env node
/**
 * Everything Claude Code can run on this machine: slash commands, agents and skills, grouped by where they come
 * from (built into Claude Code, the kit, your own, a repo, a plugin), with who may change each one, the tools it is
 * allowed (read, write, shell, GitHub, web) and simple checks. Read-only and no AI: it only reads files.
 *
 *   node scripts/claude-inventory.mjs [--repos <folder>] [--usage] [--json]
 *
 *   --repos   folder that holds your repos (each sub-folder with .git); their .claude/ commands, agents, skills
 *   --usage   also count how often each was used in the last 30 days (reads Claude Code's local transcripts)
 *   --json    machine-readable output (the dashboard uses the same function)
 *
 * Exit: 0 · 2 usage error. CLAUDE_HOME overrides ~/.claude.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain, parseArgs, usageError } from './lib/args.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const USAGE = 'usage: claude-inventory.mjs [--repos <folder>] [--usage] [--json]';
const MAX_READ = 400_000;
const BIG = 30_000;

// Claude Code's own commands and agents. Claude Code has no command that lists them, so this list is kept here;
// your version may have a few more or fewer (type /help in Claude Code to see yours).
export const BUILTIN_VERSION = 'Claude Code 2.x';
export const BUILTIN_COMMANDS = [
  ['add-dir', 'Add another working folder to the session'],
  ['agents', 'List, create and edit sub-agents'],
  ['bug', 'Report a bug to Anthropic'],
  ['clear', 'Clear the conversation (start fresh)'],
  ['compact', 'Shrink the conversation to save tokens, keeping a summary'],
  ['config', 'Open the settings'],
  ['context', 'Show what fills the context window'],
  ['cost', 'Tokens and cost of this session'],
  ['doctor', "Check Claude Code's own installation"],
  ['exit', 'Leave Claude Code'],
  ['export', 'Save the conversation to a file'],
  ['help', 'List the commands'],
  ['hooks', 'Show and edit hooks'],
  ['init', 'Write a CLAUDE.md for this repo'],
  ['login', 'Sign in'],
  ['logout', 'Sign out'],
  ['mcp', 'Manage MCP servers'],
  ['memory', 'Edit CLAUDE.md memory files'],
  ['model', 'Pick the model'],
  ['permissions', 'Allowed and denied tools'],
  ['plugin', 'Manage plugins'],
  ['pr-comments', "Show a PR's comments"],
  ['release-notes', 'What changed in Claude Code'],
  ['resume', 'Continue an earlier conversation'],
  ['review', 'Ask for a code review (Claude Code’s own, not the kit’s /pr-code-review)'],
  ['rewind', 'Go back to an earlier point'],
  ['security-review', 'Security review of the pending changes'],
  ['status', 'Version, model, account'],
  ['statusline', 'Set up the status line'],
  ['terminal-setup', 'Key bindings for your terminal'],
  ['todos', 'Show the to-do list'],
  ['usage', 'Plan usage and limits'],
  ['vim', 'Vim key mode']
];
export const BUILTIN_AGENTS = [
  ['general-purpose', 'Researches and does multi-step work for the main session'],
  ['Explore', 'Fast read-only search across the code'],
  ['Plan', 'Plans an implementation before any change']
];

const fwd = (p) => String(p).replace(/\\/g, '/');
const readText = (f) => {
  try {
    const st = fs.statSync(f);
    return {
      text: st.size > MAX_READ ? fs.readFileSync(f, 'utf8').slice(0, MAX_READ) : fs.readFileSync(f, 'utf8'),
      size: st.size,
      mtime: st.mtimeMs
    };
  } catch {
    return null;
  }
};
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
const list = (d) => {
  try {
    return fs.readdirSync(d, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** The YAML-ish header between the first two --- lines: simple key: value pairs (enough for these files). */
export function frontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text || ''));
  const out = {};
  if (!m) return out;
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line);
    if (kv) out[kv[1].toLowerCase()] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

/** What a tool list lets it do. No list: a command or agent inherits every tool of the session. */
export function capabilities(tools) {
  if (!tools) return { inherits: true, read: true, write: true, shell: true, github: true, web: true };
  const t = String(tools);
  return {
    inherits: false,
    read: /\b(Read|Grep|Glob|LS)\b/.test(t),
    write: /\b(Edit|Write|MultiEdit|NotebookEdit)\b/.test(t) || /Bash\((rm|mv|cp|git (commit|push|merge))/.test(t),
    shell: /\bBash\b/.test(t),
    github: /\bgh\b|github|Bash\(git/i.test(t),
    web: /\bWeb(Fetch|Search)\b/.test(t)
  };
}

const RISKY = [
  [/\bgit\s+push\b/i, 'pushes to git'],
  [/\bgit\s+commit\b/i, 'commits'],
  [/\bgh\s+pr\s+(merge|comment|review|create)\b/i, 'writes to GitHub'],
  [/\brm\s+-rf\b/i, 'deletes folders (rm -rf)'],
  [/--force\b|--no-verify\b/i, 'forces or skips checks'],
  [/\.env\b|secret|token/i, 'mentions secrets or tokens']
];

/** Simple checks that need no AI. */
function check(item, text, all) {
  const issues = [];
  if (!item.description) issues.push('no description: Claude cannot tell when to use it');
  if (item.size > BIG) issues.push(`large (${Math.round(item.size / 1000)} kB): costs tokens every time it is used`);
  if (item.type === 'skill' && !item.declaredName) issues.push('the SKILL.md has no name');
  const body = String(text || '').replace(/^---[\s\S]*?---/, '');
  const says = /read-only|review only|never edits|no edits|does not edit/i.test(
    `${item.description} ${body.slice(0, 1500)}`
  );
  if (says && item.caps.write && !item.caps.inherits) issues.push('says read-only but its tools can write');
  const risky = RISKY.filter(([re]) => re.test(body)).map(([, w]) => w);
  if (risky.length && !says) item.mentions = risky;
  const same = all.filter(
    (x) => x !== item && x.type === item.type && x.name.toLowerCase() === item.name.toLowerCase()
  );
  const builtin = same.filter((x) => x.source === 'builtin');
  const others = same.filter((x) => x.source !== 'builtin');
  if (builtin.length) {
    issues.push(
      `replaces Claude Code's own ${item.type === 'command' ? '/' : ''}${item.name}: typing it runs this one`
    );
  }
  if (others.length) {
    issues.push(
      `same name as ${others.map((x) => SOURCE_LABEL[x.source] + (x.repo ? ` (${x.repo})` : '')).join(', ')}: only one of them runs`
    );
  }
  return issues;
}

export const SOURCE_LABEL = {
  builtin: 'Built into Claude Code',
  kit: 'Spidy AI Kit',
  yours: 'Yours (this computer)',
  repo: 'In a repo',
  plugin: 'Plugin'
};
export const ACCESS = {
  builtin: ['read-only', 'Part of Claude Code: cannot be changed'],
  kit: ['kit', 'Change it in the kit, then run node install.mjs --update'],
  yours: ['editable', 'Your file: edit here (a backup is kept)'],
  repo: ['ask-first', "Inside a repo: editing changes the repo's files (asks first, never commits)"],
  plugin: ['read-only', 'Belongs to a plugin: change the plugin instead']
};

function readItem({ type, source, file, name, repo = null, plugin = null, disabled = false, installed = null }) {
  const r = readText(file);
  if (!r) return null;
  const fm = frontmatter(r.text);
  const tools = fm['allowed-tools'] || fm.tools || '';
  return {
    type,
    source,
    name,
    declaredName: fm.name || null,
    description: fm.description || '',
    model: fm.model || null,
    tools,
    caps: capabilities(tools),
    path: file,
    installed,
    repo,
    plugin,
    disabled,
    size: r.size,
    mtime: r.mtime,
    access: ACCESS[source][0],
    accessNote: ACCESS[source][1],
    _text: r.text
  };
}

/** Commands (*.md, sub-folders become folder:name), agents (*.md) and skills (<name>/SKILL.md) under one .claude-like folder. */
function scanFolder(base, source, extra = {}) {
  const out = [];
  const walkCmd = (d, prefix) => {
    for (const e of list(d)) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) walkCmd(f, `${prefix}${e.name}:`);
      else if (/\.md(\.disabled)?$/i.test(e.name)) {
        out.push(
          readItem({
            type: 'command',
            source,
            file: f,
            name: prefix + e.name.replace(/\.md(\.disabled)?$/i, ''),
            disabled: /\.disabled$/i.test(e.name),
            ...extra
          })
        );
      }
    }
  };
  walkCmd(path.join(base, 'commands'), '');
  for (const e of list(path.join(base, 'agents'))) {
    if (e.isFile() && /\.md(\.disabled)?$/i.test(e.name)) {
      out.push(
        readItem({
          type: 'agent',
          source,
          file: path.join(base, 'agents', e.name),
          name: e.name.replace(/\.md(\.disabled)?$/i, ''),
          disabled: /\.disabled$/i.test(e.name),
          ...extra
        })
      );
    }
  }
  for (const e of list(path.join(base, 'skills'))) {
    if (!e.isDirectory()) continue;
    const dir = path.join(base, 'skills', e.name);
    const on = path.join(dir, 'SKILL.md');
    const off = path.join(dir, 'SKILL.md.disabled');
    const f = fs.existsSync(on) ? on : fs.existsSync(off) ? off : null;
    if (f) out.push(readItem({ type: 'skill', source, file: f, name: e.name, disabled: f === off, ...extra }));
  }
  return out.filter(Boolean);
}

/** Plugin folders hold commands/, agents/ and skills/ a few levels down (marketplaces, versions). */
function pluginItems(claudeHome) {
  const root = path.join(claudeHome, 'plugins');
  const out = [];
  const seen = new Set();
  const walk = (d, depth) => {
    if (depth > 6) return;
    const kids = list(d);
    if (kids.some((k) => k.isDirectory() && ['commands', 'agents', 'skills'].includes(k.name)) && !seen.has(d)) {
      seen.add(d);
      out.push(...scanFolder(d, 'plugin', { plugin: path.basename(d) }));
    }
    for (const k of kids) {
      if (k.isDirectory() && !['commands', 'agents', 'skills', 'node_modules', '.git'].includes(k.name)) {
        walk(path.join(d, k.name), depth + 1);
      }
    }
  };
  if (isDir(root)) walk(root, 0);
  return out;
}

/** The kit's own source files: commands, agents, and the code-review kit's commands and pr-reviewer agent. */
function kitSources(kit) {
  const out = new Map();
  const add = (type, dir) => {
    for (const e of list(dir)) {
      if (e.isFile() && e.name.endsWith('.md')) {
        out.set(`${type}:${e.name.replace(/\.md$/, '')}`, path.join(dir, e.name));
      }
    }
  };
  add('command', path.join(kit, 'commands'));
  add('command', path.join(kit, 'code-review', 'cursor', 'commands'));
  add('agent', path.join(kit, 'agents'));
  add('agent', path.join(kit, 'code-review', 'claude', 'agents'));
  return out;
}

/** Repos: sub-folders of the repos folder that hold .git. */
export function reposIn(folder) {
  if (!folder || !isDir(folder)) return [];
  return list(folder)
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && fs.existsSync(path.join(folder, e.name, '.git')))
    .map((e) => ({ name: e.name, path: path.join(folder, e.name) }));
}

/** How often each command, agent and skill was used in the last N days, from Claude Code's transcripts. */
export function usageCounts(claudeHome, days = 30) {
  const since = Date.now() - days * 86_400_000;
  const counts = {};
  const bump = (k) => (counts[k] = (counts[k] || 0) + 1);
  const root = path.join(claudeHome, 'projects');
  let files = 0;
  for (const p of list(root)) {
    if (!p.isDirectory()) continue;
    for (const f of list(path.join(root, p.name))) {
      if (!f.isFile() || !f.name.endsWith('.jsonl')) continue;
      const full = path.join(root, p.name, f.name);
      let st;
      try {
        st = fs.statSync(full);
      } catch {
        continue;
      }
      if (st.mtimeMs < since || files++ > 400) continue;
      let text = '';
      try {
        text = fs.readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      for (const m of text.matchAll(/<command-name>\/?([\w:.-]+)<\/command-name>/g)) bump(`command:${m[1]}`);
      for (const m of text.matchAll(/"subagent_type"\s*:\s*"([\w:.-]+)"/g)) bump(`agent:${m[1]}`);
      for (const m of text.matchAll(
        /"name"\s*:\s*"Skill"\s*,\s*"input"\s*:\s*\{\s*"(?:skill|command)"\s*:\s*"([\w:.-]+)"/g
      )) {
        bump(`skill:${m[1]}`);
      }
    }
  }
  return { counts, days, transcripts: Math.min(files, 401) };
}

/**
 * The whole list. Kit commands installed in ~/.claude count as the kit (with their sync state); every other file there
 * is yours. Read-only.
 */
export function inventory({
  claudeHome = process.env.CLAUDE_HOME || path.join(os.homedir(), '.claude'),
  kit = KIT,
  repos = [],
  usage = false
} = {}) {
  const items = [];
  for (const [name, description] of BUILTIN_COMMANDS) {
    items.push({
      type: 'command',
      source: 'builtin',
      name,
      description,
      caps: { builtin: true },
      access: ACCESS.builtin[0],
      accessNote: ACCESS.builtin[1]
    });
  }
  for (const [name, description] of BUILTIN_AGENTS) {
    items.push({
      type: 'agent',
      source: 'builtin',
      name,
      description,
      caps: { builtin: true },
      access: ACCESS.builtin[0],
      accessNote: ACCESS.builtin[1]
    });
  }

  const kitSrc = kitSources(kit);
  const mine = scanFolder(claudeHome, 'yours');
  const installedKit = new Map();
  for (const it of mine) {
    const key = `${it.type}:${it.name}`;
    if (kitSrc.has(key)) installedKit.set(key, it);
    else items.push(it);
  }
  for (const [key, file] of kitSrc) {
    const [type, name] = key.split(':');
    const it = readItem({ type, source: 'kit', file, name });
    if (!it) continue;
    const inst = installedKit.get(key);
    it.installed = inst ? inst.path : null;
    it.disabled = inst ? inst.disabled : false;
    it.installState = inst ? 'installed' : 'not installed';
    items.push(it);
  }
  for (const r of repos) {
    const base = path.join(r.path, '.claude');
    if (isDir(base)) items.push(...scanFolder(base, 'repo', { repo: r.name }));
  }
  items.push(...pluginItems(claudeHome));

  for (const it of items) {
    if (it.source === 'builtin') {
      it.issues = [];
      const shadow = items.filter(
        (x) => x !== it && x.type === it.type && x.name.toLowerCase() === it.name.toLowerCase()
      );
      if (shadow.length) {
        it.issues.push(`replaced by ${shadow.map((x) => SOURCE_LABEL[x.source]).join(', ')} /${it.name}`);
      }
    } else it.issues = check(it, it._text, items);
  }
  let used = null;
  if (usage) {
    used = usageCounts(claudeHome);
    for (const it of items) it.used = used.counts[`${it.type}:${it.name}`] || 0;
  }
  for (const it of items) delete it._text;
  const count = (fn) => items.filter(fn).length;
  return {
    claudeHome,
    kit,
    builtinVersion: BUILTIN_VERSION,
    usage: used ? { days: used.days, transcripts: used.transcripts } : null,
    totals: {
      commands: count((x) => x.type === 'command'),
      agents: count((x) => x.type === 'agent'),
      skills: count((x) => x.type === 'skill'),
      issues: count((x) => x.issues.length),
      bySource: Object.fromEntries(Object.keys(SOURCE_LABEL).map((s) => [s, count((x) => x.source === s)]))
    },
    items
  };
}

function printTable(inv) {
  const lines = [];
  lines.push(`Claude Code inventory  (${fwd(inv.claudeHome)})`);
  lines.push(
    `${inv.totals.commands} commands · ${inv.totals.agents} agents · ${inv.totals.skills} skills · ${inv.totals.issues} with something to check\n`
  );
  for (const src of Object.keys(SOURCE_LABEL)) {
    const rows = inv.items.filter((x) => x.source === src);
    if (!rows.length) continue;
    lines.push(`== ${SOURCE_LABEL[src]} (${rows.length}) · ${ACCESS[src][1]}`);
    for (const type of ['command', 'agent', 'skill']) {
      const r = rows.filter((x) => x.type === type);
      if (!r.length) continue;
      lines.push(`  ${type}s:`);
      for (const x of r.sort((a, b) => a.name.localeCompare(b.name))) {
        const caps = x.caps.builtin
          ? ''
          : x.caps.inherits
            ? ' [all tools]'
            : ` [${['read', 'write', 'shell', 'github', 'web'].filter((k) => x.caps[k]).join(', ') || 'no tools'}]`;
        const flags = [
          x.disabled ? 'OFF' : '',
          x.repo ? `repo ${x.repo}` : '',
          x.used !== undefined ? `used ${x.used}×` : '',
          x.installState === 'not installed' ? 'not installed' : ''
        ]
          .filter(Boolean)
          .join(' · ');
        lines.push(
          `    ${type === 'command' ? '/' : ''}${x.name}${caps}${flags ? `  (${flags})` : ''}  ${String(x.description).slice(0, 90)}`
        );
        for (const i of x.issues) lines.push(`        ! ${i}`);
      }
    }
    lines.push('');
  }
  if (inv.items.some((x) => x.source === 'builtin')) {
    lines.push(`Built-in list as of ${inv.builtinVersion}; type /help in Claude Code for your version.`);
  }
  return lines.join('\n');
}

async function main() {
  const { flags, errors, rest } = parseArgs(process.argv.slice(2), {
    bool: ['json', 'usage'],
    string: ['repos', 'claude-home']
  });
  if (errors.length || rest.length) {
    return usageError('claude-inventory', errors.length ? errors : [`unexpected ${rest[0]}`], USAGE);
  }
  const inv = inventory({
    claudeHome: flags['claude-home'] || undefined,
    repos: reposIn(flags.repos),
    usage: !!flags.usage
  });
  process.stdout.write(flags.json ? `${JSON.stringify(inv, null, 2)}\n` : `${printTable(inv)}\n`);
  return 0;
}

if (isMain(import.meta.url)) main().then((c) => process.exit(c));
