#!/usr/bin/env node
/**
 * Install the shareable code-review kit into a project.
 *
 *   node code-review/install.mjs
 *   node code-review/install.mjs --target /path/to/project
 *   node code-review/install.mjs --tool claude   (cursor | claude | copilot | both | all; default both = cursor + claude)
 *   node code-review/install.mjs --tool all --with-ci   (also copies the GitHub Actions AI reviewer)
 *   node code-review/install.mjs --hook <repo|folder>   (pre-push check: fast scan, blocks Critical; --unhook removes it)
 *   node code-review/install.mjs --global              (once per machine: commands, agent and rulebook in your
 *                                                       user folder; every repo can use them, nothing is copied into repos)
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KIT_ROOT = __dirname;

const args = parseArgs(process.argv.slice(2));
if (args.hook || args.unhook) {
  installHooks(
    String(
      args.hook && args.hook !== true ? args.hook : args.unhook && args.unhook !== true ? args.unhook : process.cwd()
    ),
    Boolean(args.unhook)
  );
  process.exit(0);
}
if (args.global) {
  installGlobal();
  process.exit(0);
}
const targetRoot = path.resolve(String(args.target || path.resolve(KIT_ROOT, '..')));

const tool = String(args.tool || 'both');
if (!['cursor', 'claude', 'copilot', 'both', 'all'].includes(tool)) {
  console.error(`Unknown --tool "${tool}" (use cursor | claude | copilot | both | all)`);
  process.exit(1);
}
const wants = {
  cursor: ['cursor', 'both', 'all'].includes(tool),
  claude: ['claude', 'both', 'all'].includes(tool),
  copilot: ['copilot', 'all'].includes(tool)
};
const withCi = Boolean(args['with-ci']);

// Cursor and Claude Code share one rulebook (cursor/ is the source of truth).
// For Claude, commands/skill are copied to .claude/ with .cursor/ paths rewritten.
const rewriteForClaude = (text) => text.replace(/\.cursor\//g, '.claude/');
// For GitHub Copilot (VS Code / Visual Studio / JetBrains): the skill goes to .github/code-review/ and each
// command becomes a prompt file .github/prompts/<name>.prompt.md (agent mode; $ARGUMENTS → an input variable).
const rewriteSkillForCopilot = (text) =>
  text.replace(/\.cursor\/skills\/code-review\//g, '.github/code-review/').replace(/\.cursor\//g, '.github/');
const rewritePromptForCopilot = (text) => {
  let t = rewriteSkillForCopilot(text).replace(/\$ARGUMENTS/g, '${input:target:PR URL or number, branch, or local}');
  t = t.replace(/^---\r?\n([\s\S]*?)\r?\n---/, (m, body) =>
    /^\s*mode\s*:/m.test(body) ? m : `---\n${body}\nmode: 'agent'\n---`
  );
  return t;
};

const copies = [
  {
    from: path.join(KIT_ROOT, 'scripts', 'code-review-scan.mjs'),
    to: path.join(targetRoot, 'scripts', 'code-review-scan.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'code-review-report.mjs'),
    to: path.join(targetRoot, 'scripts', 'code-review-report.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'code-review-redact.mjs'),
    to: path.join(targetRoot, 'scripts', 'code-review-redact.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'functional-review-rules.mjs'),
    to: path.join(targetRoot, 'scripts', 'functional-review-rules.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'core-changes.mjs'),
    to: path.join(targetRoot, 'scripts', 'core-changes.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'shared-config-gates.mjs'),
    to: path.join(targetRoot, 'scripts', 'shared-config-gates.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'functional-review.mjs'),
    to: path.join(targetRoot, 'scripts', 'functional-review.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'code-review-score.mjs'),
    to: path.join(targetRoot, 'scripts', 'code-review-score.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'review-folder.mjs'),
    to: path.join(targetRoot, 'scripts', 'review-folder.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'review-project.mjs'),
    to: path.join(targetRoot, 'scripts', 'review-project.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'stack-detect.mjs'),
    to: path.join(targetRoot, 'scripts', 'stack-detect.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'extended-rules.mjs'),
    to: path.join(targetRoot, 'scripts', 'extended-rules.mjs')
  },
  {
    from: path.join(KIT_ROOT, 'scripts', 'write-findings.mjs'),
    to: path.join(targetRoot, 'scripts', 'write-findings.mjs')
  }
];

// Every other kit script (filters, tool checks, inline comments, trends, lens index …).
for (const n of fs.readdirSync(path.join(KIT_ROOT, 'scripts'))) {
  if (!n.endsWith('.mjs') || copies.some((c) => path.basename(c.from) === n)) continue;
  copies.push({ from: path.join(KIT_ROOT, 'scripts', n), to: path.join(targetRoot, 'scripts', n) });
}

if (wants.cursor) {
  copies.push(
    {
      from: path.join(KIT_ROOT, 'cursor', 'commands'),
      to: path.join(targetRoot, '.cursor', 'commands')
    },
    {
      from: path.join(KIT_ROOT, 'cursor', 'skills', 'code-review'),
      to: path.join(targetRoot, '.cursor', 'skills', 'code-review')
    }
  );
}
if (wants.claude) {
  copies.push(
    {
      from: path.join(KIT_ROOT, 'cursor', 'commands'),
      to: path.join(targetRoot, '.claude', 'commands'),
      transform: rewriteForClaude
    },
    {
      // Read-only reviewer subagent (Claude Code CLI and the Claude Code VS Code / JetBrains extensions).
      from: path.join(KIT_ROOT, 'claude', 'agents', 'pr-reviewer.md'),
      to: path.join(targetRoot, '.claude', 'agents', 'pr-reviewer.md')
    },
    {
      from: path.join(KIT_ROOT, 'cursor', 'skills', 'code-review'),
      to: path.join(targetRoot, '.claude', 'skills', 'code-review'),
      transform: rewriteForClaude
    }
  );
}

if (wants.copilot) {
  copies.push(
    {
      from: path.join(KIT_ROOT, 'cursor', 'skills', 'code-review'),
      to: path.join(targetRoot, '.github', 'code-review'),
      transform: rewriteSkillForCopilot
    },
    {
      from: path.join(KIT_ROOT, 'copilot', 'code-review.instructions.md'),
      to: path.join(targetRoot, '.github', 'instructions', 'code-review.instructions.md')
    }
  );
  for (const n of fs.readdirSync(path.join(KIT_ROOT, 'cursor', 'commands'))) {
    if (!/\.md$/i.test(n)) continue;
    copies.push({
      from: path.join(KIT_ROOT, 'cursor', 'commands', n),
      to: path.join(targetRoot, '.github', 'prompts', n.replace(/\.md$/i, '.prompt.md')),
      transform: rewritePromptForCopilot
    });
  }
}
if (withCi) {
  copies.push({
    from: path.join(KIT_ROOT, 'ci', 'github-actions', 'ai-pr-review.yml'),
    to: path.join(targetRoot, '.github', 'workflows', 'ai-pr-review.yml')
  });
}

console.log(`Installing code-review kit (${tool}${withCi ? ' + CI' : ''}) → ${targetRoot}`);

for (const { from, to, transform } of copies) {
  if (!fs.existsSync(from)) {
    console.error(`Missing kit file: ${from}`);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  if (fs.statSync(from).isDirectory()) {
    copyDir(from, to, transform);
  } else {
    copyFile(from, to, transform);
  }
  console.log(`  ✓ ${path.relative(targetRoot, to)}`);
}

console.log(`
Done. Next steps:
  1. Reload Cursor / restart Claude Code / reload VS Code so the commands appear
     Claude Code: the read-only reviewer agent is .claude/agents/pr-reviewer.md (the review commands delegate to it)
     Copilot:     prompt files are in .github/prompts/ (type / in Copilot Chat, agent mode)
     CI:          --with-ci copies .github/workflows/ai-pr-review.yml; add the repo secret ANTHROPIC_API_KEY
  2. Authors (before push):     /verify-code
  3. Reviewers (on PR):         /pr-code-review <pr-url>
  4. After fixes (attach PDF):  /re-review <pr-url>
  5. Final attachable report:   /review-report <pr-url>
  6. Authors (after comments):  /address-review <pr-url>
     List every kit command:      /review-help
  7. UI automation check:       /verify-functional [pr-url]   (always writes MD + PDF)
  8. Optional: append code-review/AGENTS.snippet.md into AGENTS.md (Cursor) or CLAUDE.md (Claude Code)
  9. Optional: team rules as overlays in .review/overlays/*.md (see .cursor/skills/code-review/overlays/README.md)

Fast scan (no LLM):
  node scripts/code-review-scan.mjs --repo . --local --base origin/main --markdown
  node scripts/code-review-scan.mjs --repo <git-root> --pr <n> --markdown

Functional verification, no LLM (scan + MD/HTML/PDF):
  node scripts/functional-review.mjs --repo . [--pr <n> | --base <branch>]

PDF/HTML report (after review, or manually):
  node scripts/code-review-report.mjs --scan scan.json --findings findings.json --out reports/review-reports/pr-<n>/pr-<n>-review
`);

function copyFile(src, dest, transform) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (transform && /\.md$/i.test(src)) {
    fs.writeFileSync(dest, transform(fs.readFileSync(src, 'utf8')));
  } else {
    fs.copyFileSync(src, dest);
  }
}

function copyDir(src, dest, transform) {
  fs.mkdirSync(dest, { recursive: true });
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dest, ent.name);
    if (ent.isDirectory()) copyDir(s, d, transform);
    else copyFile(s, d, transform);
  }
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

/**
 * --global: install once per machine into the user folder (~/.claude, and ~/.cursor for Cursor).
 * Commands, the pr-reviewer agent and the rulebook point at the kit scripts by absolute path, so no repo gets
 * kit files (nothing to stage or push). Reports still go to <repo>/reports/review-reports/, which is added to
 * the global git ignore file so it never shows up in `git status`. Re-run after updating the kit.
 */
function installGlobal() {
  // The AI kit installer always passes these, also on a normal install: the user folder is moved (tests) only when it
  // is not the OS home. The real home and git configuration are never touched then.
  const home = process.env.AI_KIT_USER_HOME || os.homedir();
  const samePath = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
  const movedHome = samePath(home) !== samePath(os.homedir());
  const dotHome = {
    '.claude': process.env.CLAUDE_HOME || path.join(home, '.claude'),
    '.cursor': process.env.CURSOR_HOME || path.join(home, '.cursor')
  };
  const fwd = (p) => p.replace(/\\/g, '/');
  const kit = fwd(KIT_ROOT);
  const quote = (p) => (/\s/.test(p) ? `"${p}"` : p);
  const gTool = String(args.tool || 'both');
  // Every kit script by name (not a repo's own scripts/*.mjs mentioned in the rulebook).
  const kitScripts = fs.readdirSync(path.join(KIT_ROOT, 'scripts')).filter((n) => n.endsWith('.mjs'));
  const SCRIPT_RE = new RegExp(
    `(?<![\\w./-])scripts/(${kitScripts.map((n) => n.replace(/[.]/g, '\\.')).join('|')})`,
    'g'
  );
  const toGlobal = (dot) => {
    const base = fwd(dotHome[dot]);
    const claudeBase = fwd(dotHome['.claude']);
    return (text) =>
      text
        .replace(SCRIPT_RE, (m, f) => quote(`${kit}/scripts/${f}`))
        .replace(/(?<![\w/])\.cursor\/skills\/code-review\//g, `${base}/skills/code-review/`)
        .replace(/(?<![\w/])\.cursor\/commands\//g, `${base}/commands/`)
        .replace(/(?<![\w/])\.claude\/agents\//g, `${claudeBase}/agents/`)
        .replace(/(?<![\w/])\.claude\/skills\/code-review\//g, `${claudeBase}/skills/code-review/`)
        .replace(/(?<![\w/])\.claude\/commands\//g, `${claudeBase}/commands/`);
  };

  const jobs = [];
  if (['claude', 'both', 'all'].includes(gTool)) {
    const t = toGlobal('.claude');
    jobs.push(
      { from: path.join(KIT_ROOT, 'cursor', 'commands'), to: path.join(dotHome['.claude'], 'commands'), transform: t },
      {
        from: path.join(KIT_ROOT, 'cursor', 'skills', 'code-review'),
        to: path.join(dotHome['.claude'], 'skills', 'code-review'),
        transform: t
      },
      {
        from: path.join(KIT_ROOT, 'claude', 'agents', 'pr-reviewer.md'),
        to: path.join(dotHome['.claude'], 'agents', 'pr-reviewer.md'),
        transform: t
      }
    );
  }
  if (['cursor', 'both', 'all'].includes(gTool)) {
    const t = toGlobal('.cursor');
    jobs.push(
      { from: path.join(KIT_ROOT, 'cursor', 'commands'), to: path.join(dotHome['.cursor'], 'commands'), transform: t },
      {
        from: path.join(KIT_ROOT, 'cursor', 'skills', 'code-review'),
        to: path.join(dotHome['.cursor'], 'skills', 'code-review'),
        transform: t
      }
    );
  }

  console.log(`Installing code-review kit globally (${gTool}) → ${home}`);
  console.log(`  Scripts stay in the kit: ${kit}/scripts`);
  for (const { from, to, transform } of jobs) {
    if (!fs.existsSync(from)) {
      console.error(`Missing kit file: ${from}`);
      process.exit(1);
    }
    if (fs.statSync(from).isDirectory()) copyDir(from, to, transform);
    else copyFile(from, to, transform);
    console.log(`  ✓ ${to}`);
  }
  for (const dot of ['.claude', '.cursor']) {
    if (fs.existsSync(path.join(dotHome[dot], 'commands', 'code-review.md'))) {
      console.log(
        `  ! Old command ${path.join(dotHome[dot], 'commands', 'code-review.md')} still exists — delete it (now /pr-code-review).`
      );
    }
  }

  // Central reports folder: review output goes to <reportsDir>/<repo>/<pr-n>/ instead of inside each repo.
  const configFile = path.join(home, '.code-review-kit.json');
  let config = {};
  try {
    config = JSON.parse(fs.readFileSync(configFile, 'utf8'));
  } catch {
    /* new */
  }
  if (args['reports-in-repo']) {
    config.reportsDir = null;
  } else {
    const dir =
      args['reports-dir'] && args['reports-dir'] !== true
        ? path.resolve(String(args['reports-dir']))
        : config.reportsDir || path.join(path.dirname(KIT_ROOT), 'review-reports');
    config.reportsDir = fwd(dir);
    fs.mkdirSync(dir, { recursive: true });
  }
  config.kit = kit;
  try {
    config.version = fs.readFileSync(path.join(KIT_ROOT, 'cursor', 'skills', 'code-review', 'VERSION'), 'utf8').trim();
  } catch {
    /* no version file */
  }
  fs.writeFileSync(configFile, JSON.stringify(config, null, 2) + '\n');
  console.log(
    config.reportsDir
      ? `  ✓ reports folder: ${config.reportsDir}/<repo>/<pr-n>/ (settings in ${configFile}; --reports-in-repo to keep them in each repo)`
      : `  ✓ reports stay inside each repo (reports/review-reports/) — ${configFile}`
  );

  // Keep review output out of every repo's `git status` (in-repo layout, and older reports).
  if (!args['no-git-ignore']) {
    let ignoreFile = '';
    // A moved user folder never reads or changes the real git configuration.
    if (!movedHome) {
      try {
        ignoreFile = execFileSync('git', ['config', '--global', '--get', 'core.excludesFile'], {
          encoding: 'utf8'
        }).trim();
      } catch {
        /* not set */
      }
    }
    if (ignoreFile.startsWith('~')) ignoreFile = path.join(home, ignoreFile.slice(1));
    if (!ignoreFile) {
      const configHome = movedHome
        ? path.join(home, '.config')
        : process.env.XDG_CONFIG_HOME || path.join(home, '.config');
      ignoreFile = path.join(configHome, 'git', 'ignore');
    }
    const entry = 'reports/review-reports/';
    let current = '';
    try {
      current = fs.readFileSync(ignoreFile, 'utf8');
    } catch {
      /* new file */
    }
    if (!current.split(/\r?\n/).includes(entry)) {
      fs.mkdirSync(path.dirname(ignoreFile), { recursive: true });
      fs.appendFileSync(
        ignoreFile,
        `${current && !current.endsWith('\n') ? '\n' : ''}# code-review kit output\n${entry}\n`
      );
      console.log(`  ✓ added ${entry} to your global git ignore (${ignoreFile})`);
    } else {
      console.log(`  ✓ ${entry} already in your global git ignore (${ignoreFile})`);
    }
  }

  console.log(`
Done. Restart Claude Code (and reload Cursor). In any repo:
  /review-help                     list the commands
  /verify-code                     before push
  /pr-code-review <pr-url>         review a PR (Claude Code runs it in the read-only pr-reviewer agent)

Nothing was copied into your repos. Open Claude Code in the repo you review (or pass its path).
Re-run this command after you update the kit. Per-repo installs (without --global) still work for CI and teammates.
Cursor: if your Cursor version does not read ~/.cursor/commands, use a per-repo install (--tool cursor) for Cursor.
Copilot: global prompt files live in the VS Code user profile; use a per-repo install (--tool copilot) for Copilot.`);
}

/**
 * --hook <repo|folder>: write a pre-push hook that runs scripts/pre-push.mjs (fast scan, no AI) before every push.
 * A folder that is not a repo gets the hook in each child repo. Never overwrites a hook the kit did not write, and never
 * writes into a hooks folder inside the work tree (husky etc.) — it prints how to call the check instead.
 */
function installHooks(target, remove) {
  const MARK = '# review-kit pre-push hook';
  const root = path.resolve(target);
  const isRepo = (d) => fs.existsSync(path.join(d, '.git'));
  const repos = isRepo(root)
    ? [root]
    : fs.existsSync(root)
      ? fs
          .readdirSync(root, { withFileTypes: true })
          .filter((e) => e.isDirectory() && isRepo(path.join(root, e.name)))
          .map((e) => path.join(root, e.name))
      : [];
  if (!repos.length) {
    console.error(`No git repo at ${root} (or in its sub-folders).`);
    process.exit(1);
  }
  const script = path.join(KIT_ROOT, 'scripts', 'pre-push.mjs').replace(/\\/g, '/');
  const body = `#!/bin/sh\n${MARK} (install.mjs --hook). Skip once: git push --no-verify, or SKIP_REVIEW_HOOK=1\n[ "$SKIP_REVIEW_HOOK" = "1" ] && exit 0\nexec node "${script}" "$@"\n`;
  for (const repo of repos) {
    let hooksDir = path.join(repo, '.git', 'hooks');
    try {
      const out = execFileSync('git', ['-C', repo, 'rev-parse', '--git-path', 'hooks'], { encoding: 'utf8' }).trim();
      hooksDir = path.resolve(repo, out);
    } catch {
      /* default */
    }
    const file = path.join(hooksDir, 'pre-push');
    const ours = fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes(MARK);
    const name = path.basename(repo);
    if (remove) {
      if (ours) {
        fs.unlinkSync(file);
        console.log(`  ✓ ${name}: pre-push hook removed`);
      } else console.log(`  - ${name}: no kit hook`);
      continue;
    }
    const inside = (dir) => {
      const rel = path.relative(dir, hooksDir);
      return !rel.startsWith('..') && !path.isAbsolute(rel);
    };
    const inWorkTree = inside(repo) && !inside(path.join(repo, '.git'));
    if (inWorkTree) {
      console.log(
        `  ! ${name}: hooks live in the repo (${path.relative(repo, hooksDir)}) — add this line to its pre-push hook instead:\n      node "${script}"`
      );
      continue;
    }
    if (fs.existsSync(file) && !ours) {
      console.log(
        `  ! ${name}: a pre-push hook already exists (${file}) — not replaced. Add this line to it:\n      node "${script}"`
      );
      continue;
    }
    fs.mkdirSync(hooksDir, { recursive: true });
    fs.writeFileSync(file, body);
    try {
      fs.chmodSync(file, 0o755);
    } catch {
      /* Windows */
    }
    console.log(`  ✓ ${name}: pre-push hook ${ours ? 'updated' : 'installed'}`);
  }
  if (!remove) {
    console.log(
      '\nBefore every push the fast scan runs on the pushed commits. Critical issues block the push (REVIEW_HOOK_STRICT=1 also blocks Mandatory Highs).\nSkip once: git push --no-verify. Remove: node install.mjs --unhook <repo|folder>.'
    );
  }
}
