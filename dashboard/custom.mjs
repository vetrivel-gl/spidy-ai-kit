/**
 * "My kit": the user's own agents, slash commands and rules, next to the kit's.
 *
 *   agents    ~/.claude/agents/<name>.md     Claude Code loads them in every project
 *   commands  ~/.claude/commands/<name>.md   /<name> in Claude Code and in the dashboard
 *   rules     ~/.ai-kit/my-rules/<name>.md   added to every dashboard AI run when switched on; optionally imported into
 *                                             Claude Code through a marked block in ~/.claude/CLAUDE.md
 * Kit files are never touched. Replacing a file of the user's keeps a copy in ~/.ai-kit/custom-backup/.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isPrivateFile } from './extras.mjs';

const NAME_RE = /^[a-z0-9][a-z0-9-]{0,60}$/;
const MAX = 64 * 1024;
const BLOCK_START = '<!-- ai-kit my-rules: start (managed by the AI kit dashboard) -->';
const BLOCK_END = '<!-- ai-kit my-rules: end -->';

/** Where a rule of the user's applies: every run, or only work of one kind. */
export const RULE_SCOPES = {
  all: 'every run',
  review: 'code reviews',
  tests: 'writing and fixing tests',
  ui: 'UI / end-to-end testing code',
  api: 'API testing code',
  frontend: 'frontend app code',
  backend: 'backend / service code'
};
const SCOPE_RE = /<!--\s*applies:\s*([a-z]+)\s*-->/;
export const ruleScopeOf = (text) => {
  const m = SCOPE_RE.exec(String(text || ''));
  return m && RULE_SCOPES[m[1]] ? m[1] : 'all';
};
/** Put (or change) the scope marker in a rule's text, right under its title. */
export function withRuleScope(text, scope) {
  const t = String(text || '')
    .replace(SCOPE_RE, '')
    .replace(/\n{3,}/g, '\n\n');
  if (!scope || scope === 'all' || !RULE_SCOPES[scope]) return t;
  const marker = `<!-- applies: ${scope} -->`;
  return /^#\s+.+$/m.test(t) ? t.replace(/^(#\s+.+)$/m, `$1\n${marker}`) : `${marker}\n${t}`;
}

export function customPaths(env = process.env) {
  const userHome = env.AI_KIT_USER_HOME || os.homedir();
  const kitHome = env.AI_KIT_HOME || path.join(userHome, '.ai-kit');
  return {
    agents: path.join(userHome, '.claude', 'agents'),
    commands: path.join(userHome, '.claude', 'commands'),
    rules: path.join(kitHome, 'my-rules'),
    backup: path.join(kitHome, 'custom-backup'),
    claudeMd: path.join(userHome, '.claude', 'CLAUDE.md')
  };
}

export function frontMatterOf(text) {
  const m = String(text)
    .replace(/\r\n/g, '\n')
    .match(/^---\n([\s\S]*?)\n---\n?/);
  const f = {};
  if (!m) return { fields: f, body: String(text) };
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_-]+):\s*(.*)$/.exec(line);
    if (kv) f[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return { fields: f, body: String(text).slice(m[0].length) };
}

const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/\.md$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);

/** Check a file's text for its kind. Returns { name, description, problems, text }. */
export function inspect(kind, text, fallbackName = '') {
  const problems = [];
  const t = String(text || '').replace(/\r\n/g, '\n');
  if (!t.trim()) problems.push('the file is empty');
  if (Buffer.byteLength(t) > MAX) problems.push('the file is larger than 64 KB');
  // eslint-disable-next-line no-control-regex -- a NUL byte means the upload is not text
  if (/\u0000/.test(t)) problems.push('this is not a text file');
  const { fields, body } = frontMatterOf(t);
  const name = slug(fields.name || fallbackName);
  if (!NAME_RE.test(name)) problems.push('it needs a name: letters, digits and dashes');
  if (kind === 'agent') {
    if (!fields.name) {
      problems.push('an agent file starts with front matter: name, description (and optionally model, tools)');
    }
    if (!fields.description) problems.push('add a description: Claude reads it to decide when to use the agent');
  }
  if (kind === 'command' && !fields.description) {
    problems.push('add a description in the front matter, so the command list can show what it does');
  }
  if (!body.trim()) problems.push('there are no instructions after the front matter');
  return {
    name,
    description: String(fields.description || '').slice(0, 300),
    model: fields.model || '',
    tools: fields.tools || '',
    problems,
    text: t
  };
}

function list(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => f.endsWith('.md'));
  } catch {
    return [];
  }
}

/** Everything the user added, with clashes against the kit's own names. */
export function listCustom(kitNames = { agents: [], commands: [] }, settings = {}, env = process.env) {
  const p = customPaths(env);
  const read = (dir, f) => {
    try {
      return fs.readFileSync(path.join(dir, f), 'utf8');
    } catch {
      return '';
    }
  };
  const agents = list(p.agents).map((f) => {
    const i = inspect('agent', read(p.agents, f), f);
    return {
      name: f.replace(/\.md$/, ''),
      description: i.description,
      model: i.model,
      file: path.join(p.agents, f),
      clash: kitNames.agents.includes(f.replace(/\.md$/, ''))
    };
  });
  const commands = list(p.commands).map((f) => {
    const i = inspect('command', read(p.commands, f), f);
    return {
      name: f.replace(/\.md$/, ''),
      description: i.description,
      file: path.join(p.commands, f),
      clash: kitNames.commands.includes(f.replace(/\.md$/, ''))
    };
  });
  const on = new Set(settings.myRules || []);
  const rules = list(p.rules).map((f) => {
    const text = read(p.rules, f);
    const title = (/^#\s+(.+)$/m.exec(text) || [])[1] || f.replace(/\.md$/, '');
    return {
      name: f.replace(/\.md$/, ''),
      title: title.slice(0, 120),
      file: path.join(p.rules, f),
      enabled: on.has(f.replace(/\.md$/, '')),
      size: text.length,
      scope: ruleScopeOf(text)
    };
  });
  // Files moved out by Remove, newest first: they can be put back.
  const removed = [];
  try {
    for (const f of fs.readdirSync(p.backup)) {
      const m = /^(agent|command|rule)-([a-z0-9-]+)-removed-(.+)\.md$/.exec(f);
      if (m) removed.push({ kind: m[1], name: m[2], file: f, at: m[3] });
    }
  } catch {
    /* no backups */
  }
  removed.sort((a, b) => (a.at < b.at ? 1 : -1));
  let claudeMdLinked = false;
  try {
    claudeMdLinked = fs.readFileSync(p.claudeMd, 'utf8').includes(BLOCK_START);
  } catch {
    claudeMdLinked = false;
  }
  return { agents, commands, rules, removed: removed.slice(0, 30), claudeMdLinked, paths: p, scopes: RULE_SCOPES };
}

/** Read a local file for import: checked, never a private one, text only. */
export function readForImport(file, env = process.env) {
  const p = path.resolve(String(file || ''));
  if (!/\.md$/i.test(p)) return { error: 'pick a Markdown (.md) file' };
  if (isPrivateFile(p, env)) return { error: 'that file holds tokens or private settings' };
  let st;
  try {
    st = fs.statSync(p);
  } catch {
    return { error: 'file not found' };
  }
  if (!st.isFile()) return { error: 'not a file' };
  if (st.size > MAX) return { error: 'the file is larger than 64 KB' };
  return { text: fs.readFileSync(p, 'utf8'), name: path.basename(p) };
}

function dirFor(kind, p) {
  return kind === 'agent' ? p.agents : kind === 'command' ? p.commands : kind === 'rule' ? p.rules : null;
}

/** Save one file. A file of the user's with the same name is kept in the backup folder first. */
export function saveCustom(
  kind,
  { name, text, overwrite = false },
  kitNames = { agents: [], commands: [] },
  env = process.env
) {
  const p = customPaths(env);
  const dir = dirFor(kind, p);
  if (!dir) return { error: 'unknown kind' };
  const i =
    kind === 'rule'
      ? { name: slug(name), problems: [], text: String(text || '').replace(/\r\n/g, '\n') }
      : inspect(kind, text, name);
  const n = slug(name || i.name);
  if (!NAME_RE.test(n)) return { error: 'give it a name: letters, digits and dashes' };
  if (kind === 'rule') {
    if (!i.text.trim()) return { error: 'the rule file is empty' };
    if (Buffer.byteLength(i.text) > MAX) return { error: 'the file is larger than 64 KB' };
  } else if (i.problems.length) return { error: i.problems.join('; ') };
  if (kind === 'agent' && kitNames.agents.includes(n)) {
    return { error: `the kit already has an agent called ${n}; pick another name so both keep working` };
  }
  if (kind === 'command' && kitNames.commands.includes(n)) {
    return { error: `the kit already has /${n}; pick another name so both keep working` };
  }
  const target = path.join(dir, `${n}.md`);
  if (fs.existsSync(target)) {
    if (!overwrite) {
      return {
        error: `you already have ${kind === 'command' ? '/' : ''}${n}; tick "replace" to update it (the old one is kept as a backup)`,
        exists: true
      };
    }
    fs.mkdirSync(p.backup, { recursive: true });
    fs.copyFileSync(target, path.join(p.backup, `${kind}-${n}-${new Date().toISOString().replace(/[:.]/g, '-')}.md`));
  }
  // Commands and agents get their front matter name in line with the file name.
  let out = i.text;
  if (kind === 'agent') out = out.replace(/^(---\n[\s\S]*?\n)name:\s*.*\n/, `$1name: ${n}\n`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(target, out.endsWith('\n') ? out : `${out}\n`);
  return { ok: true, name: n, file: target };
}

/** Remove one of the user's files: moved to the backup folder, never deleted. */
export function removeCustom(kind, name, env = process.env) {
  const p = customPaths(env);
  const dir = dirFor(kind, p);
  const n = slug(name);
  if (!dir || !NAME_RE.test(n)) return { error: 'unknown file' };
  const target = path.join(dir, `${n}.md`);
  if (!fs.existsSync(target)) return { error: 'not found' };
  fs.mkdirSync(p.backup, { recursive: true });
  fs.renameSync(
    target,
    path.join(p.backup, `${kind}-${n}-removed-${new Date().toISOString().replace(/[:.]/g, '-')}.md`)
  );
  return { ok: true };
}

/** Put a removed file back. Refuses when a file with that name exists again. */
export function restoreCustom(file, env = process.env) {
  const p = customPaths(env);
  const m = /^(agent|command|rule)-([a-z0-9-]+)-removed-[\w-]+\.md$/.exec(String(file || ''));
  if (!m) return { error: 'unknown backup' };
  const from = path.join(p.backup, file);
  if (!fs.existsSync(from)) return { error: 'not found' };
  const to = path.join(dirFor(m[1], p), `${m[2]}.md`);
  if (fs.existsSync(to)) return { error: `you have a ${m[1]} called ${m[2]} again; remove or rename it first` };
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.renameSync(from, to);
  return { ok: true, kind: m[1], name: m[2] };
}

/** Template for a new file written in the page. */
export function template(kind, { name, description, model, tools, body, scope }) {
  const n = slug(name);
  const d = String(description || '')
    .replace(/\n/g, ' ')
    .trim();
  if (kind === 'agent') {
    return `---\nname: ${n}\ndescription: ${d}\nmodel: ${model || 'inherit'}\n${tools ? `tools: ${tools}\n` : ''}---\n\n${String(body || '').trim()}\n`;
  }
  if (kind === 'command') return `---\ndescription: ${d}\n---\n\n${String(body || '').trim()}\n`;
  return withRuleScope(`# ${d || n}\n\n${String(body || '').trim()}\n`, scope);
}

/** The text the dashboard adds to a run for the rules that are switched on. */
export function rulesPrompt(settings = {}, env = process.env, kind = null) {
  const p = customPaths(env);
  const on = (settings.myRules || []).filter((n) => NAME_RE.test(n) && fs.existsSync(path.join(p.rules, `${n}.md`)));
  if (!on.length) return { text: '', dir: null };
  const scopeOf = (n) => {
    try {
      return ruleScopeOf(fs.readFileSync(path.join(p.rules, `${n}.md`), 'utf8'));
    } catch {
      return 'all';
    }
  };
  // A rule for reviews only is left out of a test run (and the other way round); the code-kind ones Claude matches itself.
  const fits = (sc) =>
    sc === 'all' ||
    !kind ||
    (sc === 'review' ? kind === 'review' : sc === 'tests' ? kind === 'tests' || kind === 'agents' : true);
  const use = on.map((n) => ({ n, sc: scopeOf(n) })).filter((x) => fits(x.sc));
  if (!use.length) return { text: '', dir: null };
  return {
    text: `The user's own rules apply on top of the kit rules. Read these files with the Read tool before you start and follow them; when one conflicts with a kit rule, say so instead of picking silently. A rule marked "only for" applies only when the code you work on is of that kind:\n${use.map(({ n, sc }) => `- ${path.join(p.rules, `${n}.md`)}${sc !== 'all' ? ` (only for ${RULE_SCOPES[sc]})` : ''}`).join('\n')}`,
    dir: p.rules
  };
}

/** Add or remove the managed import block in ~/.claude/CLAUDE.md, so Claude Code also reads the rules that are on. */
export function linkClaudeMd(link, settings = {}, env = process.env) {
  const p = customPaths(env);
  let text = '';
  try {
    text = fs.readFileSync(p.claudeMd, 'utf8');
  } catch {
    text = '';
  }
  if (text) {
    fs.mkdirSync(p.backup, { recursive: true });
    fs.copyFileSync(p.claudeMd, path.join(p.backup, `CLAUDE.md-${new Date().toISOString().replace(/[:.]/g, '-')}`));
  }
  const re = new RegExp(
    `\\n?${BLOCK_START.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[\\s\\S]*?${BLOCK_END.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n?`
  );
  text = text.replace(re, '\n');
  if (link) {
    const on = (settings.myRules || []).filter((n) => fs.existsSync(path.join(p.rules, `${n}.md`)));
    const lines = on.map((n) => `@${path.join(p.rules, `${n}.md`).replace(/\\/g, '/')}`);
    text = `${text.replace(/\s+$/, '')}\n\n${BLOCK_START}\n${lines.length ? lines.join('\n') : '(no rule is switched on)'}\n${BLOCK_END}\n`;
  }
  fs.mkdirSync(path.dirname(p.claudeMd), { recursive: true });
  fs.writeFileSync(p.claudeMd, text.replace(/^\n+/, ''));
  return { ok: true, linked: link };
}
