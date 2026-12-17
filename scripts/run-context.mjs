#!/usr/bin/env node
/**
 * Context pack: the ONE script every test automation command runs FIRST. It replaces the many exploratory file reads a
 * model would otherwise make. Read-only on the target repo, no network, no env VALUES printed (names only).
 *
 *   node scripts/run-context.mjs [--repo <path>] [--json] [--no-cache] [--base <ref>] [--max-bytes 3000]
 *
 * Exit: 0 ok · 2 usage / path error. Cached per git HEAD + working-tree hash under <AI_KIT_HOME|~/.ai-kit>/cache.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isMain, parseArgs, usageError } from './lib/args.mjs';
import {
  aiKitHome,
  baseUrlHost,
  cap,
  changedFiles,
  classifyHost,
  currentBranch,
  defaultBase,
  detectKind,
  dirtyKey,
  envNames,
  exists,
  gitRoot,
  isDir,
  kitVersion,
  nearestAgents,
  norm,
  readJson,
  resolveRulesDir,
  ruleFilesFor,
  sha1,
  walk
} from './lib/repo.mjs';
import { loadProject } from './lib/project.mjs';

const USAGE = 'usage: run-context.mjs [--repo <path>] [--json] [--no-cache] [--base <ref>] [--max-bytes <n>]';
const SCRIPT_RE = /^(lint|check|test|typecheck|tsc|format|prettier|eslint|verify|env)\b/i;
const CAPS = { changed: 200, inventory: 25, scripts: 14 };

function runnerInfo(root, pkg) {
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  const configs = [];
  for (const n of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    if (/^(playwright|cypress|vitest|jest|wdio)\.config\.\w+$/.test(n)) configs.push(n);
  }
  let name = 'unknown';
  if (deps['@playwright/test'] || configs.some((c) => c.startsWith('playwright'))) name = 'playwright';
  else if (deps.cypress || configs.some((c) => c.startsWith('cypress'))) name = 'cypress';
  else if (deps.vitest) name = 'vitest';
  else if (deps.jest) name = 'jest';
  return { name, configs };
}

function inventory(root, kind) {
  const names = (rels) => rels.map((p) => ({ name: path.basename(p).replace(/\.[^.]+$/, ''), path: p }));
  const ts = new Set(['.ts', '.js', '.mjs']);
  const inv = {};
  if (kind === 'api') {
    const modDir = path.join(root, 'src', 'modules');
    inv.modules = isDir(modDir)
      ? fs
          .readdirSync(modDir, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => ({ name: d.name, path: `src/modules/${d.name}` }))
      : [];
    inv.helpers = names(walk(root, 'src/helpers', { exts: ts, max: 60 }));
    inv.fixtures = names(['fixtures/index.ts', 'fixtures/index.js'].filter((f) => exists(path.join(root, f))));
    inv.frameworkTests = names(walk(root, 'framework-tests', { exts: ts, max: 40 }));
  } else {
    inv.pages = names(walk(root, 'pages', { exts: ts, max: 80 }));
    inv.fixtures = names([
      ...walk(root, 'utils', { exts: ts, max: 80 }).filter((f) => /fixtures|env|mfa|logger/.test(f))
    ]);
    inv.helpers = names(walk(root, 'tests', { exts: ts, max: 400 }).filter((f) => /\/helpers\//.test(f)));
    inv.locators = names(
      walk(root, 'locators', { exts: ts, max: 80 }).filter(
        (f) => /Ui\.[tj]s$/.test(f) && !/\/(pre|post)modernization\//.test(f)
      )
    );
    inv.testData = names(walk(root, 'utils/test-data', { exts: ts, max: 20 }));
  }
  for (const k of Object.keys(inv)) {
    const c = cap(inv[k], CAPS.inventory);
    inv[k] = { total: inv[k].length, items: c.items, more: c.more };
    if (!inv[k].total) delete inv[k];
  }
  return inv;
}

export function buildContext(
  repoArg = process.cwd(),
  { noCache = false, base: baseArg = null, env = process.env } = {}
) {
  const given = path.resolve(repoArg);
  if (!isDir(given)) return { error: `repo path not found: ${repoArg}` };
  const top = gitRoot(given);
  let root = given;
  let kindInfo = detectKind(root);
  if (kindInfo.kind === 'generic' && top && top !== given) {
    const up = detectKind(top);
    if (up.kind !== 'generic') {
      root = top;
      kindInfo = up;
    }
  }
  const project = loadProject(env);
  const rulesDir = resolveRulesDir(env);
  const stamp = rulesDir
    ? `${project.name}:${rulesDir.dir}:${fs.statSync(path.join(rulesDir.dir, project.rules.core)).mtimeMs}`
    : 'norules';
  const dirty = top ? dirtyKey(root) : null;
  const key = sha1(
    [dirty || sha1(`${root}:${fs.statSync(root).mtimeMs}`), stamp, baseArg || '', kitVersion() || ''].join('|')
  );
  const cacheFile = path.join(aiKitHome(env), 'cache', `context-${sha1(norm(root)).slice(0, 12)}.json`);
  if (!noCache) {
    const hit = readJson(cacheFile);
    if (hit && hit.cache?.key === key) return { ...hit, cache: { hit: true, key } };
  }

  const pkg = readJson(path.join(root, 'package.json'));
  const base = baseArg || (top ? defaultBase(root) : null);
  const ch = top ? changedFiles(root, base) : { staged: [], unstaged: [], untracked: [], committed: [], all: [] };
  const rf = ruleFilesFor(kindInfo.kind, rulesDir?.dir, project);
  const hostInfo = baseUrlHost(root);
  const example = envNames(path.join(root, '.env.example'));
  const local = envNames(path.join(root, '.env'));
  const missing = Object.keys(example).filter((n) => !(n in local));
  const emptyInEnv = Object.keys(example).filter((n) => n in local && !local[n]);
  const scripts = {};
  for (const [n, cmd] of Object.entries(pkg?.scripts || {})) {
    if (SCRIPT_RE.test(n)) scripts[n] = String(cmd).slice(0, 110);
  }
  const scriptNames = Object.keys(scripts);
  const scriptCap = cap(scriptNames, CAPS.scripts);

  const ctx = {
    tool: 'run-context',
    version: 1,
    root: norm(root),
    kind: kindInfo.kind,
    evidence: kindInfo.evidence,
    git: top
      ? {
          root: norm(top),
          branch: currentBranch(root),
          base,
          counts: {
            staged: ch.staged.length,
            unstaged: ch.unstaged.length,
            untracked: ch.untracked.length,
            committed: ch.committed.length,
            total: ch.all.length
          },
          changed: cap(ch.all, CAPS.changed)
        }
      : null,
    agentsMd: nearestAgents(root, top),
    rules: {
      dir: rulesDir?.dir || null,
      source: rulesDir?.source || null,
      files: rf.files,
      fallback: rf.fallback,
      note: rulesDir
        ? 'repo AGENTS.md wins on a local detail; read these for the rest'
        : 'global rules not found — run: node install.mjs'
    },
    runner: runnerInfo(root, pkg),
    baseUrl: hostInfo
      ? { host: hostInfo.host, source: hostInfo.source, class: classifyHost(hostInfo.host, env) }
      : null,
    scripts: Object.fromEntries(scriptCap.items.map((n) => [n, scripts[n]])),
    inventory: inventory(root, kindInfo.kind),
    env: {
      exampleFile: exists(path.join(root, '.env.example')),
      localFile: exists(path.join(root, '.env')),
      declared: Object.keys(example).length,
      missingInEnv: cap(missing, 30),
      emptyInEnv: cap(emptyInEnv, 30)
    },
    cache: { hit: false, key }
  };
  if (!noCache) {
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(ctx));
    } catch {
      /* cache is optional */
    }
  }
  return ctx;
}

const list = (items, more, n) =>
  `${items.slice(0, n).join(', ')}${items.length > n || more ? ` (+${Math.max(0, items.length - n) + (more || 0)})` : ''}`;

export function renderMarkdown(ctx, maxBytes = 3000) {
  const build = (n) => {
    const out = ['# Context pack', `repo: ${ctx.root}`, `kind: ${ctx.kind} — ${ctx.evidence.join(', ')}`];
    if (ctx.git) {
      const c = ctx.git.counts;
      out.push(
        `git: ${ctx.git.branch || '?'} · base ${ctx.git.base || '?'} · changed ${c.total} (staged ${c.staged}, unstaged ${c.unstaged}, new ${c.untracked}, committed ${c.committed})`
      );
    } else out.push('git: not a git repo (no changed-file list)');
    out.push(
      `AGENTS.md: ${ctx.agentsMd || 'none — global rules apply'}${ctx.agentsMd ? ' (wins on local detail)' : ''}`
    );
    out.push(
      `rules (${ctx.rules.source || 'missing'}): ${ctx.rules.files.length ? ctx.rules.files.join(' · ') : 'NOT FOUND — run node install.mjs'}`
    );
    if (ctx.rules.fallback) out.push(`generic fallback: ${ctx.rules.fallback}`);
    out.push(
      `runner: ${ctx.runner.name}${ctx.runner.configs.length ? ` (${ctx.runner.configs.join(', ')})` : ''}` +
        `${ctx.baseUrl ? ` · baseURL host: ${ctx.baseUrl.host} [${ctx.baseUrl.class}${ctx.baseUrl.class === 'prod' ? ' — BLOCK: never run against production' : ''}]` : ' · baseURL: not found'}`
    );
    const sn = Object.keys(ctx.scripts);
    if (sn.length) out.push(`scripts: ${sn.join(', ')}`);
    for (const [k, v] of Object.entries(ctx.inventory)) {
      if (n > 0) {
        out.push(
          `${k} (${v.total}): ${list(
            v.items.map((i) => i.name),
            v.more,
            n
          )}`
        );
      }
    }
    const e = ctx.env;
    if (e.exampleFile) {
      out.push(
        `env: ${e.declared} declared${e.localFile ? '' : ' · no .env'}${e.missingInEnv.items.length ? ` · missing in .env: ${list(e.missingInEnv.items, e.missingInEnv.more, 8)}` : ''}${e.emptyInEnv.items.length ? ` · empty: ${list(e.emptyInEnv.items, e.emptyInEnv.more, 8)}` : ''}`
      );
    }
    if (ctx.git?.changed.items.length) {
      out.push(`changed: ${list(ctx.git.changed.items, ctx.git.changed.more, Math.max(4, n + 4))}`);
    }
    out.push(`cache: ${ctx.cache.hit ? 'hit' : 'miss'}`);
    return out.join('\n');
  };
  for (const n of [10, 6, 4, 2, 0]) {
    const md = build(n);
    if (md.length <= maxBytes) return md;
  }
  return `${build(0).slice(0, maxBytes - 1)}…`;
}

function main() {
  const { flags, errors } = parseArgs(process.argv.slice(2), {
    bool: ['json', 'no-cache', 'help'],
    string: ['repo', 'base', 'max-bytes']
  });
  if (errors.length || flags.help) {
    process.exitCode = flags.help ? 0 : usageError('run-context', errors, USAGE);
    if (flags.help) console.log(USAGE);
    return;
  }
  const ctx = buildContext(flags.repo || process.cwd(), {
    noCache: Boolean(flags['no-cache']),
    base: flags.base || null
  });
  if (ctx.error) {
    process.stderr.write(`run-context: ${ctx.error}\n`);
    process.exitCode = 2;
    return;
  }
  console.log(flags.json ? JSON.stringify(ctx, null, 2) : renderMarkdown(ctx, Number(flags['max-bytes']) || 3000));
}

if (isMain(import.meta.url)) main();
