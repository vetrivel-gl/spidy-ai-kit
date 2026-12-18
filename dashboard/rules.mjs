/**
 * The review checklist as the dashboard shows it: every rule the kit checks (lens files, overlays, project
 * rulebooks), the review steps, and this machine's own approved rules ("local rules").
 *
 * Local rules live in ~/.ai-kit/local-rules/local-<lens>.md, one overlay per lens. The scan picks them up like any
 * overlay (code-review/scripts/review-project.mjs → localRulesDir), so a review uses them at once. They are outside the
 * folders install.mjs copies, so a kit update keeps them, and they are never written into a repo. Export copies them
 * to a folder of your choice so you can bring them into the ai-kit repo with a PR.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The lenses a local rule can belong to, and when the scan applies each one. */
export const LOCAL_LENSES = {
  general: { label: 'Every PR (general)', appliesTo: ['any'], prefix: 'LOC-GEN' },
  'ui-testing': {
    label: 'UI / end-to-end tests',
    appliesTo: ['ui-automation', 'e2e-regression', 'playwright'],
    prefix: 'LOC-UI'
  },
  'api-testing': { label: 'API tests', appliesTo: ['api-testing'], prefix: 'LOC-API' },
  frontend: { label: 'Frontend app code', appliesTo: ['frontend', 'frontend-react'], prefix: 'LOC-FE' },
  backend: { label: 'Backend / service code', appliesTo: ['backend', 'backend-laravel'], prefix: 'LOC-BE' }
};
export const GATES = ['Mandatory', 'Recommended', 'Optional'];

/** User-level project overlays (review-overlays/<reviewOverlay>.md), outside the kit. */
export function userOverlaysDir(env = process.env) {
  return (
    env.CODE_REVIEW_OVERLAYS || path.join(env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit'), 'review-overlays')
  );
}

export function localRulesDir(env = process.env) {
  return env.CODE_REVIEW_LOCAL_RULES || path.join(env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit'), 'local-rules');
}
const localFile = (lens, env) => path.join(localRulesDir(env), `local-${lens}.md`);

const read = (f) => {
  try {
    return fs.readFileSync(f, 'utf8');
  } catch {
    return '';
  }
};
const cell = (s) =>
  String(s || '')
    .replace(/\\\|/g, '|')
    .replace(/\*\*/g, '')
    .trim();
const splitRow = (line) =>
  line
    .replace(/^\s*\|/, '')
    .replace(/\|\s*$/, '')
    .split(/(?<!\\)\|/)
    .map(cell);
const esc = (s) =>
  String(s || '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();

/**
 * Rules in one markdown file: rows of tables whose first column is an id (| Id | Gate | Check | Flag when |, or
 * | Id | Rule | How |), and bullets like "- **U-1.1** text". Each with the section heading it sits under.
 */
export function parseRules(text) {
  const rows = [];
  const lines = String(text || '').split(/\r?\n/);
  let section = '';
  let header = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const h = /^(#{2,4})\s+(.+)$/.exec(l);
    if (h) {
      section = h[2].replace(/[*`]/g, '').trim();
      header = null;
      continue;
    }
    if (/^\s*\|/.test(l)) {
      const cells = splitRow(l);
      if (/^\s*\|?\s*:?-{2,}/.test(l)) continue; // the |---| line
      if (!header) {
        // A rule table: an id column, or a column that holds the rule itself (Check / Rule / Law / Area).
        const h = cells.map((c) => c.replace(/[*`]/g, '').toLowerCase());
        const ruleCol = h.findIndex((x) => /^(check|rule|law|area|what)/.test(x));
        if (/^\s*\|?\s*:?-{2,}/.test(lines[i + 1] || '') && (/^(id|#|rule id)$/.test(h[0]) || ruleCol >= 0)) {
          header = { cols: h, hasId: /^(id|#|rule id)$/.test(h[0]), n: 0 };
        }
        continue;
      }
      const rid = header.hasId ? cells[0].replace(/[*`]/g, '') : '';
      if (header.hasId && !/^[A-Za-z][\w.-]*\d/.test(rid)) continue;
      const at = (...names) =>
        header.cols.findIndex((x, j) => (!header.hasId || j > 0) && names.some((n) => x.startsWith(n)));
      const gi = at('gate', 'severity', 'level', 'priority');
      let ci = at('check', 'rule', 'law', 'area', 'what');
      if (ci < 0) ci = header.hasId ? -1 : 0;
      const check = ci >= 0 ? cells[ci] || '' : '';
      if (!check) continue;
      let fi = at('flag', 'how', 'when', 'fail', 'meaning', 'why', 'evidence');
      if (fi < 0 || fi === ci) {
        fi = header.cols.findIndex((x, j) => j !== ci && j !== gi && (!header.hasId || j > 0) && cells[j]);
      }
      rows.push({
        id: rid || `${section.split(/\s+/)[0].replace(/\W/g, '').slice(0, 6) || 'row'}·${++header.n}`,
        gate: gi >= 0 ? cells[gi] || '' : '',
        check,
        flag: fi >= 0 ? cells[fi] || '' : '',
        section
      });
      continue;
    }
    header = null;
    const b = /^\s*[-*]\s+\*\*([A-Z][\w.-]*\d[\w.]*)\*\*\s*(.+)$/.exec(l);
    if (b) rows.push({ id: b[1], gate: '', check: b[2].replace(/\s+/g, ' ').slice(0, 600), flag: '', section });
  }
  return rows;
}

const titleOf = (text, fallback) => (/^#\s+(.+)$/m.exec(text)?.[1] || fallback).replace(/[*`]/g, '').trim();

/** The steps of /pr-code-review, as short lines (from the command file). */
export function reviewSteps(kit) {
  const f = [
    path.join(kit, 'code-review', 'cursor', 'commands', 'pr-code-review.md'),
    path.join(kit, 'cursor', 'commands', 'pr-code-review.md')
  ].find((x) => fs.existsSync(x));
  const text = f ? read(f) : '';
  const block = /## Mandatory workflow\s*\n([\s\S]*?)(\n## |\n\$ARGUMENTS|$)/.exec(text)?.[1] || '';
  return block
    .split(/\n(?=\d+\.\s)/)
    .map((s) => s.trim())
    .filter((s) => /^\d+\./.test(s))
    .map((s) => {
      const body = s.replace(/^\d+\.\s*/, '');
      const head = (/^\*\*(.+?)\*\*/.exec(body)?.[1] || body.split(/(?<=[.:])\s/)[0]).replace(/[*`]/g, '');
      return {
        title: head.slice(0, 140),
        detail: body
          .replace(/```[\s\S]*?```/g, ' ')
          .replace(/\s+/g, ' ')
          .slice(0, 700)
      };
    });
}

/** Every rule source the review uses, with its rules. */
export function checklistCatalog({ kit, env = process.env, project = null }) {
  const skill = path.join(kit, 'code-review', 'cursor', 'skills', 'code-review');
  const sources = [];
  const add = (group, file, extra = {}) => {
    const text = read(file);
    if (!text) return;
    const rules = parseRules(text);
    if (!rules.length && !extra.keepEmpty) return;
    sources.push({
      group,
      id: `${group}:${path.basename(file, '.md')}`,
      name: path.basename(file, '.md'),
      title: titleOf(text, path.basename(file, '.md')),
      file,
      rules,
      ...extra
    });
  };
  const ls = (d) => {
    try {
      return fs
        .readdirSync(d)
        .filter((n) => n.endsWith('.md') && !n.startsWith('_') && !/^readme\.md$/i.test(n))
        .sort();
    } catch {
      return [];
    }
  };
  for (const n of ls(path.join(skill, 'references'))) add('lens', path.join(skill, 'references', n));
  for (const n of ls(path.join(skill, 'overlays'))) add('overlay', path.join(skill, 'overlays', n));
  for (const n of ls(userOverlaysDir(env))) add('overlay', path.join(userOverlaysDir(env), n));
  for (const n of ls(path.join(kit, 'rules'))) add('project', path.join(kit, 'rules', n));
  for (const lens of Object.keys(LOCAL_LENSES)) {
    add('local', localFile(lens, env), { lens, keepEmpty: fs.existsSync(localFile(lens, env)) });
  }
  return {
    sources,
    steps: reviewSteps(kit),
    lenses: Object.fromEntries(Object.entries(LOCAL_LENSES).map(([k, v]) => [k, v.label])),
    gates: GATES,
    localDir: localRulesDir(env),
    project: project?.name || null
  };
}

function header(lens) {
  const l = LOCAL_LENSES[lens];
  return `---
name: local-${lens}
appliesTo: [${l.appliesTo.join(', ')}]
---

# My local rules: ${l.label}

Rules approved on this machine (AI kit dashboard). The review reads this file like any overlay. A row that says
**Replaces <id>** is applied instead of that kit rule. Share them through the ai-kit repo: Rules → Export.

| Id | Gate | Check | Flag when |
|----|------|-------|-----------|
`;
}

function writeLocal(lens, rows, env) {
  const f = localFile(lens, env);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  // Keep the previous version, so a change can be undone by hand.
  if (fs.existsSync(f)) {
    const hist = path.join(path.dirname(f), '.history');
    fs.mkdirSync(hist, { recursive: true });
    fs.copyFileSync(f, path.join(hist, `local-${lens}-${new Date().toISOString().replace(/[:.]/g, '-')}.md`));
  }
  if (!rows.length) {
    fs.rmSync(f, { force: true });
    return;
  }
  fs.writeFileSync(
    f,
    header(lens) +
      rows.map((r) => `| ${esc(r.id)} | ${esc(r.gate)} | ${esc(r.check)} | ${esc(r.flag)} |`).join('\n') +
      '\n'
  );
}

const localRows = (lens, env) => parseRules(read(localFile(lens, env)));

function clean(input) {
  const lens = Object.hasOwn(LOCAL_LENSES, input.lens) ? input.lens : null;
  if (!lens) return { error: 'pick where the rule applies' };
  const gate = GATES.includes(input.gate) ? input.gate : 'Recommended';
  const check = String(input.check || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  const flag = String(input.flag || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
  const replaces = String(input.replaces || '').trim();
  if (replaces && !/^[A-Za-z][\w.-]{0,40}$/.test(replaces)) {
    return { error: 'the rule to replace has an unexpected id' };
  }
  if (check.length < 5) return { error: 'say what to check (a few words)' };
  if (flag.length < 5) return { error: 'say when it is a problem (a few words)' };
  return { lens, gate, check, flag: replaces ? `Replaces ${replaces}. ${flag}` : flag };
}

/** Add a local rule; the id is the lens prefix and the next free number. */
export function addLocalRule(input, env = process.env) {
  const c = clean(input);
  if (c.error) return c;
  const rows = localRows(c.lens, env);
  const { prefix } = LOCAL_LENSES[c.lens];
  if (rows.some((r) => r.check.toLowerCase() === c.check.toLowerCase())) {
    return { error: 'you already have a rule with that check' };
  }
  const n = Math.max(0, ...rows.map((r) => Number(new RegExp(`^${prefix}-(\\d+)$`).exec(r.id)?.[1] || 0))) + 1;
  const row = { id: `${prefix}-${n}`, gate: c.gate, check: c.check, flag: c.flag };
  writeLocal(c.lens, [...rows, row], env);
  return { ok: true, rule: row, lens: c.lens, file: localFile(c.lens, env) };
}

const lensOfId = (id) =>
  Object.entries(LOCAL_LENSES).find(([, v]) => String(id).startsWith(`${v.prefix}-`))?.[0] || null;

export function updateLocalRule(id, input, env = process.env) {
  const lens = lensOfId(id);
  if (!lens) return { error: 'only your local rules can be changed here' };
  const rows = localRows(lens, env);
  const i = rows.findIndex((r) => r.id === id);
  if (i < 0) return { error: 'rule not found' };
  const c = clean({ ...input, lens });
  if (c.error) return c;
  rows[i] = { id, gate: c.gate, check: c.check, flag: c.flag };
  writeLocal(lens, rows, env);
  return { ok: true, rule: rows[i] };
}

export function removeLocalRule(id, env = process.env) {
  const lens = lensOfId(id);
  if (!lens) return { error: 'only your local rules can be removed here' };
  const rows = localRows(lens, env);
  if (!rows.some((r) => r.id === id)) return { error: 'rule not found' };
  writeLocal(
    lens,
    rows.filter((r) => r.id !== id),
    env
  );
  return { ok: true };
}

/** Copy the local rules to a folder, with a note on where they go in the ai-kit repo. */
export function exportLocalRules(dest, env = process.env) {
  const files = Object.keys(LOCAL_LENSES)
    .map((l) => localFile(l, env))
    .filter((f) => fs.existsSync(f));
  if (!files.length) return { error: 'you have no local rules yet' };
  const out = path.join(dest, `ai-kit-local-rules-${new Date().toISOString().slice(0, 10)}`);
  fs.mkdirSync(out, { recursive: true });
  const listed = [];
  for (const f of files) {
    fs.copyFileSync(f, path.join(out, path.basename(f)));
    listed.push(`- \`${path.basename(f)}\`: ${parseRules(read(f)).length} rule(s)`);
  }
  fs.writeFileSync(
    path.join(out, 'HOW-TO-ADD.md'),
    `# Local rules to add to the ai-kit repo

Exported ${new Date().toISOString().slice(0, 16).replace('T', ' ')} from the AI kit dashboard.

${listed.join('\n')}

Two ways to bring them in (on a new branch of the ai-kit repo, then raise a PR):

1. **As an overlay (quickest):** copy the files to \`code-review/cursor/skills/code-review/overlays/\` and rename
   \`name: local-…\` in the front matter (for example \`name: team-frontend\`).
2. **Into the lens files:** move each row into the matching table of
   \`code-review/cursor/skills/code-review/references/<lens>.md\` with the next free id of that file
   (for example \`FE-21\`), then run \`node code-review/scripts/build-lens-index.mjs\`.

Then run \`npm test\`, commit, push the branch and open the PR. After it is merged and installed
(\`node install.mjs --update\`), remove the same rules from your local rules so they are not checked twice.
`
  );
  return { ok: true, folder: out, files: files.length };
}
