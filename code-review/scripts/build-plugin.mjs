#!/usr/bin/env node
/**
 * EXPERIMENTAL — package the kit as a Claude Code plugin (plus a one-plugin marketplace) so teammates can install it
 * with `/plugin marketplace add <repo-or-folder>` and `/plugin install code-review-kit@code-review-kit`.
 *
 *   node scripts/build-plugin.mjs                 # → dist/claude-plugin/
 *   node scripts/build-plugin.mjs --out <dir>
 *
 * Layout: <out>/.claude-plugin/marketplace.json and <out>/code-review-kit/{.claude-plugin/plugin.json, commands/,
 * agents/, skills/code-review/, scripts/}. Paths in commands and the skill use ${CLAUDE_PLUGIN_ROOT}. Check on your
 * Claude Code version that the variable is set in Bash for plugin commands; if not, keep using `install.mjs --global`.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argOut = process.argv.indexOf('--out');
const out = path.resolve(argOut > 0 ? process.argv[argOut + 1] : path.join(KIT, 'dist', 'claude-plugin'));
const NAME = 'code-review-kit';
const pluginDir = path.join(out, NAME);
const version = fs.readFileSync(path.join(KIT, 'cursor', 'skills', 'code-review', 'VERSION'), 'utf8').trim();
const ROOT = '${CLAUDE_PLUGIN_ROOT}';

const kitScripts = fs.readdirSync(path.join(KIT, 'scripts')).filter((n) => n.endsWith('.mjs'));
const SCRIPT_RE = new RegExp(
  `(?<![\\w./-])scripts/(${kitScripts.map((n) => n.replace(/[.]/g, '\\.')).join('|')})`,
  'g'
);
const rewrite = (t) =>
  t
    .replace(SCRIPT_RE, (m, f) => `${ROOT}/scripts/${f}`)
    .replace(/(?<![\w/])\.(?:cursor|claude)\/skills\/code-review\//g, `${ROOT}/skills/code-review/`)
    .replace(/(?<![\w/])\.claude\/agents\/pr-reviewer\.md/g, `${ROOT}/agents/pr-reviewer.md`)
    .replace(/(?<![\w/])\.claude\/commands\//g, `${ROOT}/commands/`)
    .replace(/(?<![\w/])\.cursor\/commands\//g, `${ROOT}/commands/`);

const copy = (src, dest, transform) => {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (fs.statSync(src).isDirectory()) {
    for (const n of fs.readdirSync(src)) copy(path.join(src, n), path.join(dest, n), transform);
  } else if (transform && /\.md$/i.test(src)) {
    fs.writeFileSync(dest, transform(fs.readFileSync(src, 'utf8')));
  } else {
    fs.copyFileSync(src, dest);
  }
};

fs.rmSync(out, { recursive: true, force: true });
copy(path.join(KIT, 'cursor', 'commands'), path.join(pluginDir, 'commands'), rewrite);
copy(path.join(KIT, 'claude', 'agents'), path.join(pluginDir, 'agents'), rewrite);
copy(path.join(KIT, 'cursor', 'skills', 'code-review'), path.join(pluginDir, 'skills', 'code-review'), rewrite);
for (const n of kitScripts) copy(path.join(KIT, 'scripts', n), path.join(pluginDir, 'scripts', n));

const meta = {
  name: NAME,
  version,
  description:
    'Review-only PR / diff review kit: stack-aware scan, lenses, open review, read-only reviewer agent, PDF report.',
  author: { name: 'AI kit' },
  keywords: ['code-review', 'pull-request', 'qa', 'playwright', 'selenium']
};
fs.mkdirSync(path.join(pluginDir, '.claude-plugin'), { recursive: true });
fs.writeFileSync(path.join(pluginDir, '.claude-plugin', 'plugin.json'), JSON.stringify(meta, null, 2) + '\n');
fs.mkdirSync(path.join(out, '.claude-plugin'), { recursive: true });
fs.writeFileSync(
  path.join(out, '.claude-plugin', 'marketplace.json'),
  JSON.stringify(
    {
      name: NAME,
      owner: { name: 'AI kit' },
      plugins: [{ name: NAME, source: `./${NAME}`, description: meta.description, version }]
    },
    null,
    2
  ) + '\n'
);
console.log(`Plugin ${NAME}@${version} → ${path.relative(process.cwd(), out) || out}`);
console.log(
  'Try it: /plugin marketplace add <that folder or its git repo>, then /plugin install code-review-kit@code-review-kit'
);
