// Everything in Claude: list (scripts/claude-inventory.mjs), view, edit, switch on / off and add commands, agents and
// skills. Only your own files (~/.claude) and, after a yes, a repo's .claude files can change; built-in, kit and plugin
// ones are read-only here. Every change keeps a backup in ~/.ai-kit/backups/claude. No AI, no git.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inventory } from '../scripts/claude-inventory.mjs';

const MAX_TEXT = 200_000;
const NAME_RE = /^[a-z0-9][a-z0-9-]{1,48}$/;

export const claudeHomeOf = (env = process.env) =>
  env.CLAUDE_HOME || path.join(env.AI_KIT_USER_HOME || os.homedir(), '.claude');
const backupRoot = (env) => path.join(env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit'), 'backups', 'claude');

export function listClaudeItems({ repos = [], usage = false, kit }, env = process.env) {
  return inventory({ claudeHome: claudeHomeOf(env), repos, usage, ...(kit ? { kit } : {}) });
}

/** The listed item for a path, so only files the inventory found can be read or changed. */
function findItem(file, opts, env) {
  const want = path.resolve(String(file || ''));
  const inv = listClaudeItems(opts, env);
  return inv.items.find((x) => x.path && path.resolve(x.path) === want) || null;
}

export function readClaudeItem(file, opts, env = process.env) {
  const it = findItem(file, opts, env);
  if (!it) return { error: 'not one of the listed commands, agents or skills' };
  try {
    return { item: it, text: fs.readFileSync(it.path, 'utf8').slice(0, MAX_TEXT) };
  } catch (e) {
    return { error: `cannot read it: ${e.message}` };
  }
}

function backup(file, env) {
  const dir = backupRoot(env);
  fs.mkdirSync(dir, { recursive: true });
  const to = path.join(
    dir,
    `${new Date().toISOString().replace(/[:.]/g, '-')}-${path.basename(path.dirname(file))}-${path.basename(file)}`
  );
  fs.copyFileSync(file, to);
  return to;
}

const editable = (it, confirmedRepo) => {
  if (it.source === 'yours') return null;
  if (it.source === 'repo') {
    return confirmedRepo
      ? null
      : `This file is inside ${it.repo}: confirm to change the repo's file (nothing is committed).`;
  }
  return `${it.accessNote}.`;
};

/** Save new text for one of your files (or a repo's, after a yes). The old text goes to the backups folder. */
export function saveClaudeItem({ path: file, text, confirmedRepo = false }, opts, env = process.env) {
  const it = findItem(file, opts, env);
  if (!it) return { error: 'not one of the listed commands, agents or skills' };
  const no = editable(it, confirmedRepo);
  if (no) return { error: no, needsConfirm: it.source === 'repo' };
  const body = String(text ?? '');
  if (!body.trim()) return { error: 'the file would be empty: switch it off instead' };
  if (body.length > MAX_TEXT) return { error: 'too long' };
  if (!/^---\r?\n[\s\S]*?\r?\n---/.test(body)) return { error: 'keep the --- header at the top (description, tools)' };
  const bak = backup(it.path, env);
  const tmp = `${it.path}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, body);
  fs.renameSync(tmp, it.path);
  return { ok: true, backup: bak };
}

/** Switch off (rename to .disabled: Claude Code no longer loads it) or back on. */
export function toggleClaudeItem({ path: file, on, confirmedRepo = false }, opts, env = process.env) {
  const it = findItem(file, opts, env);
  if (!it) return { error: 'not one of the listed commands, agents or skills' };
  const no = editable(it, confirmedRepo);
  if (no) return { error: no, needsConfirm: it.source === 'repo' };
  const isOff = /\.disabled$/i.test(it.path);
  if (!!on === !isOff) return { ok: true, path: it.path };
  const to = on ? it.path.replace(/\.disabled$/i, '') : `${it.path}.disabled`;
  if (fs.existsSync(to)) return { error: `${path.basename(to)} already exists next to it` };
  fs.renameSync(it.path, to);
  return { ok: true, path: to };
}

const TEMPLATES = {
  command: (name, d) =>
    `---\ndescription: ${d}\nallowed-tools: Read, Grep, Glob\n---\n\n# /${name}\n\nWhat this command does, step by step:\n\n1. …\n2. …\n\nKeep it read-only unless the user asks for changes. Stay in the current repo.\n`,
  agent: (name, d) =>
    `---\nname: ${name}\ndescription: ${d}\ntools: Read, Grep, Glob\nmodel: inherit\n---\n\nYou are the **${name}** agent.\n\n## What you do\n\n- …\n\n## Limits\n\n- Read-only: report, do not change files.\n`,
  skill: (name, d) => `---\nname: ${name}\ndescription: ${d}\n---\n\n# ${name}\n\nWhen to use: …\n\n## Steps\n\n1. …\n`
};

/** A new command, agent or skill in your own folder (~/.claude), from a short template. */
export function newClaudeItem({ type, name, description }, env = process.env) {
  if (!TEMPLATES[type]) return { error: 'pick command, agent or skill' };
  const n = String(name || '')
    .trim()
    .toLowerCase();
  if (!NAME_RE.test(n)) return { error: 'name: lower-case letters, digits and -, 2 to 49 characters' };
  const d = String(description || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  if (d.length < 10) {
    return { error: 'add a description of at least 10 characters: Claude uses it to decide when to run it' };
  }
  const home = claudeHomeOf(env);
  const file = type === 'skill' ? path.join(home, 'skills', n, 'SKILL.md') : path.join(home, `${type}s`, `${n}.md`);
  if (fs.existsSync(file) || fs.existsSync(`${file}.disabled`)) return { error: `${n} already exists` };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, TEMPLATES[type](n, d));
  return { ok: true, path: file };
}
