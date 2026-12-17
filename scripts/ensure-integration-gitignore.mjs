#!/usr/bin/env node
/**
 * Merge PAT / integration secret patterns into a repo .gitignore.
 *
 *   node <ai-kit>/scripts/ensure-integration-gitignore.mjs
 *   node <ai-kit>/scripts/ensure-integration-gitignore.mjs --repo C:\path\to\product-repo
 *   node <ai-kit>/scripts/ensure-integration-gitignore.mjs --dry-run
 *
 * Called automatically at end of setup-integrations.mjs (use --no-gitignore to skip).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MARKER_START = '# --- ai-context-kit integration secrets (PAT / MCP) ---';
export const MARKER_END = '# --- end ai-context-kit integration secrets ---';

export const IGNORE_BLOCK = `
${MARKER_START}
# Added by the your project AI kit (ensure-integration-gitignore.mjs) — do not commit tokens.
integrations.env
integrations.config.json
**/.ai-kit/
.env.integrations
*.integrations.env
.cursor/mcp.json
mcp.json.bak.*
**/mcp.json.bak.*
${MARKER_END}
`.trim();

function parseArgs(argv) {
  const opts = { repo: null, dryRun: false, help: false, quiet: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--quiet' || a === '-q') opts.quiet = true;
    else if (a === '--repo') opts.repo = argv[++i] || null;
    else {
      console.error(`Unknown arg: ${a}`);
      opts.help = true;
    }
  }
  return opts;
}

/** Walk up from startDir until .git directory exists. */
export function findGitRoot(startDir) {
  let dir = path.resolve(startDir);
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** @returns {{ changed: boolean, path: string, message: string }} */
export function mergeIgnoreBlock(existingContent, block = IGNORE_BLOCK) {
  if (existingContent.includes(MARKER_START)) {
    return { changed: false, path: '', message: 'already present' };
  }
  const trimmed = existingContent.replace(/\s*$/, '');
  const sep = trimmed.length ? '\n\n' : '';
  return {
    changed: true,
    path: '',
    message: 'appended block',
    content: `${trimmed}${sep}${block}\n`
  };
}

/** @returns {{ ok: boolean, gitRoot: string|null, gitignorePath: string, changed: boolean, message: string }} */
export function ensureIntegrationGitignore(repoRoot, { dryRun = false } = {}) {
  const gitRoot = findGitRoot(repoRoot);
  if (!gitRoot) {
    return {
      ok: false,
      gitRoot: null,
      gitignorePath: '',
      changed: false,
      message: 'not a git repo — skipped .gitignore (secrets stay in ~/.ai-kit/ outside git)'
    };
  }

  const gitignorePath = path.join(gitRoot, '.gitignore');
  const prior = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf8') : '';
  const merged = mergeIgnoreBlock(prior);
  if (!merged.changed) {
    return {
      ok: true,
      gitRoot,
      gitignorePath,
      changed: false,
      message: 'patterns already in .gitignore'
    };
  }

  if (!dryRun) {
    fs.writeFileSync(gitignorePath, merged.content, 'utf8');
  }

  return {
    ok: true,
    gitRoot,
    gitignorePath,
    changed: true,
    message: dryRun ? 'would append integration secret patterns' : 'appended integration secret patterns'
  };
}

function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log(`Usage: node ensure-integration-gitignore.mjs [--repo PATH] [--dry-run] [--quiet]
Updates .gitignore in a git repo so copied PAT/MCP files are not committed.
Home profile paths (~/.ai-kit/, ~/.cursor/mcp.json) are outside git — this guards accidental copies into the repo.`);
    process.exit(0);
  }

  const start = opts.repo ? path.resolve(opts.repo) : process.cwd();
  const result = ensureIntegrationGitignore(start, { dryRun: opts.dryRun });
  if (!opts.quiet) {
    if (result.gitRoot) {
      console.log(`Git root: ${result.gitRoot}`);
      console.log(`.gitignore: ${result.gitignorePath}`);
    }
    console.log(result.message);
  }
  process.exit(result.ok ? 0 : 0);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) main();

