#!/usr/bin/env node
/**
 * Terminal-first quality gate — run real scripts; print markdown for chat.
 *
 * Usage:
 *   node <ai-kit>/scripts/run-quality-gate.mjs
 *   node <ai-kit>/scripts/run-quality-gate.mjs --base master
 *   node <ai-kit>/scripts/run-quality-gate.mjs --skip-audit
 *   node <ai-kit>/scripts/run-quality-gate.mjs --json
 *
 * Exit 0 = all in-scope checks passed (or skipped). Exit 1 = at least one fail.
 * AI slash command should run this in the terminal and paste the output — not re-judge.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';
import { executeTask, planChecks, taskApplies, usesTypeScript } from './detect-checks.mjs';
import { defaultBase, gitRef, runMeta } from './run-meta.mjs';

function parseArgs(argv) {
  const opts = { base: null, skipAudit: false, json: false, help: false, timeoutMs: 600_000 };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--skip-audit') opts.skipAudit = true;
    else if (a === '--base') opts.base = argv[++i];
    else if (a === '--timeout-ms') opts.timeoutMs = Number(argv[++i]) || opts.timeoutMs;
  }
  return opts;
}

function run(cmd, args, { timeoutMs, cwd } = {}) {
  const started = Date.now();
  const r = spawnSync(cmd, args, {
    cwd: cwd || process.cwd(),
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    env: process.env
  });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  return {
    cmd: [cmd, ...args].join(' '),
    code: r.status === null ? (r.signal ? 124 : 1) : r.status,
    ms: Date.now() - started,
    out,
    timedOut: r.signal === 'SIGTERM' && Date.now() - started >= (timeoutMs || 0) - 50
  };
}

function git(args) {
  const r = run('git', args, { timeoutMs: 30_000 });
  return r.code === 0 ? r.out || '' : '';
}

function savedBase() {
  const root = process.cwd();
  for (const rel of ['.ai-kit.json']) {
    try {
      const json = JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
      const value = String(json.prBase || json.baseBranch || '').trim();
      if (value && !value.includes('CONFIRM')) return value;
    } catch {
      /* try the next file */
    }
  }
  return null;
}

function detectBase(explicit) {
  if (explicit) return explicit;
  const saved = savedBase();
  if (saved) return saved;
  return defaultBase();
}

function changedFiles(base) {
  const parts = [
    git(['diff', '--name-only', `${gitRef(base)}...HEAD`]),
    git(['diff', '--name-only', '@{u}...HEAD']),
    // Working tree: staged + unstaged (ticket work often uncommitted)
    git(['diff', '--name-only', '--cached']),
    git(['diff', '--name-only']),
    git(['ls-files', '--others', '--exclude-standard'])
  ];
  const set = new Set();
  for (const block of parts) {
    for (const line of block
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      set.add(line);
    }
  }
  return [...set];
}

function installCommand(pm) {
  if (pm === 'yarn') return 'yarn add -D eslint prettier';
  if (pm === 'pnpm') return 'pnpm add -D eslint prettier';
  return 'npm install -D eslint prettier';
}

function modulesFromOutput(text) {
  const names = new Set();
  for (const match of String(text || '').matchAll(/Cannot find (?:module|package) ['"]([^'"]+)['"]/g)) {
    if (/^[@a-z0-9/_.-]+$/i.test(match[1])) names.add(match[1]);
  }
  for (const match of String(text || '').matchAll(
    /(?:eslint|prettier|tsc|vitest|jest)(?=: not found|\s+is not recognized)/g
  )) {
    names.add(match[0].startsWith('tsc') ? 'typescript' : match[0].split(/[:\s]/)[0]);
  }
  return [...names];
}

function addCommand(pm, names, dev) {
  if (!names.length) return '';
  const list = names.join(' ');
  if (pm === 'yarn') return `yarn add ${dev ? '-D ' : ''}${list}`;
  if (pm === 'pnpm') return `pnpm add ${dev ? '-D ' : ''}${list}`;
  return `npm install ${dev ? '--save-dev ' : ''}${list}`;
}

function auditPackages(text) {
  const names = new Set();
  for (const match of String(text || '').matchAll(/Package\s+(?:│\s*)?([@a-z0-9/_.-]+)/gi)) {
    if (!/^(name|version|severity|high|critical|moderate|low)$/i.test(match[1])) names.add(match[1]);
  }
  return [...names];
}

function upgradeCommand(pm, names, root) {
  if (!names.length) return '';
  const list = names.join(' ');
  if (pm === 'pnpm') return `pnpm update ${list}`;
  if (pm === 'npm') return `npm update ${list}`;
  let classic = false;
  try {
    const fd = fs.openSync(path.join(root, 'yarn.lock'), 'r');
    const buf = Buffer.alloc(64);
    fs.readSync(fd, buf, 0, 64, 0);
    fs.closeSync(fd);
    classic = buf.toString('utf8').includes('lockfile v1');
  } catch {
    /* yarn up is the current default */
  }
  return classic ? `yarn upgrade ${list}` : `yarn up ${list}`;
}

function typecheckInstallCommand(pm) {
  if (pm === 'yarn') return 'yarn add -D typescript';
  if (pm === 'pnpm') return 'pnpm add -D typescript';
  return 'npm install -D typescript';
}

function typecheckName(scripts) {
  return (
    ['typecheck', 'type-check', 'check-types'].find((name) => scripts[name]) ||
    Object.keys(scripts).find((name) => /\btsc\b[^&|;]*--noEmit/.test(String(scripts[name]))) ||
    null
  );
}

/** The repo's lint for changed code when it has one (what CI runs), else `lint`. */
export function lintName(scripts) {
  return ['lint:changed', 'lint:diff', 'lint:ci'].find((name) => scripts[name]) || (scripts.lint ? 'lint' : null);
}

/** A `test` script that runs a UI suite (Playwright, Cypress, WebdriverIO) is not a gate step. */
export function testRunsUiSuite(scripts) {
  return /\b(playwright\s+test|cypress\s+run|wdio)\b/.test(String(scripts.test || ''));
}

/**
 * Read-only checks the repo defines as `<name>:check` (generated files, registries, types…), except the
 * format check already run and anything that writes (`--write`, `--fix`).
 */
export function repoCheckScripts(scripts, used = []) {
  return Object.keys(scripts)
    .filter((name) => /:check$/.test(name) && !used.includes(name))
    .filter((name) => !/^(format|prettier|lint|type|types|typecheck)(:|$)/.test(name))
    .filter((name) => !/--write\b|--fix\b/.test(String(scripts[name])));
}

/** Check-only script the repo already defined. A write script is not the gate. */
function formatCheckScript(scripts) {
  const named = ['format:check', 'prettier:check', 'check-format', 'lint:prettier'].find((name) => scripts[name]);
  if (named) return named;
  for (const name of ['format', 'prettier']) {
    const body = String(scripts[name] || '');
    if (body && /--check\b/.test(body) && !/--write\b/.test(body)) return name;
  }
  return null;
}

function isTypeScript(f) {
  return /\.(tsx?|mts|cts)$/i.test(f) || /tsconfig/i.test(f);
}

function detectPm(root) {
  if (fs.existsSync(path.join(root, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(root, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(root, 'package-lock.json'))) return 'npm';
  if (fs.existsSync(path.join(root, 'package.json'))) return 'npm';
  return null;
}

function readPkg(root) {
  const p = path.join(root, 'package.json');
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
}

function isLintable(f) {
  return /\.(js|jsx|ts|tsx|mjs|cjs|vue|css|scss|sass|json|md)$/i.test(f);
}
function isTestRelevant(f) {
  return (
    /\.(js|jsx|ts|tsx|mjs|cjs)$/i.test(f) || /(?:^|\/)(__tests__|tests?|spec)\//i.test(f) || /\.(test|spec)\./i.test(f)
  );
}
function isBuildInput(f) {
  return (
    isTestRelevant(f) || /(?:^|\/)(package\.json|tsconfig.*|vite\.config|webpack|babel\.config|Dockerfile)/i.test(f)
  );
}
function isLockfile(f) {
  return /(?:^|\/)(package\.json|package-lock\.json|yarn\.lock|pnpm-lock\.yaml)$/i.test(f);
}

function pmRun(pm, script) {
  if (pm === 'yarn') return { cmd: 'yarn', args: [script] };
  if (pm === 'pnpm') return { cmd: 'pnpm', args: ['run', script] };
  return { cmd: 'npm', args: ['run', script] };
}

function auditCmd(pm) {
  if (pm === 'pnpm') return { cmd: 'pnpm', args: ['audit', '--audit-level', 'high', '--prod'] };
  if (pm === 'npm') return { cmd: 'npm', args: ['audit', '--omit=dev', '--audit-level=high'] };
  // Yarn Berry preferred; Yarn 1 may fail — caller can note
  return { cmd: 'yarn', args: ['npm', 'audit', '--environment', 'production', '--severity', 'high'] };
}

function clip(text, max = 2500) {
  if (!text) return '(no output)';
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… (truncated ${text.length - max} chars)`;
}

/** Best-effort persist so `/quality-gate address` can read this run without a chat re-paste. */
function persistLastRun(entry) {
  try {
    const dir = lastRunDir(process.cwd());
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${entry.check}.json`), JSON.stringify({ ...entry, ...runMeta() }, null, 2));
  } catch {
    // never fail the real run because logging failed
  }
}

function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log(`run-quality-gate.mjs — terminal quality gate

  --base <branch>   PR base (default: detect master/main/develop)
  --skip-audit      Skip dependency advisories
  --json            Machine-readable summary
  --timeout-ms <n>  Per-check timeout (default 600000)
`);
    process.exit(0);
  }

  const gateStarted = Date.now();
  const root = process.cwd();
  const base = detectBase(opts.base);
  const files = changedFiles(base);
  const rows = [];
  let failed = false;

  const push = (check, command, result, evidence, install) => {
    rows.push({ check, command, result, evidence, install: install || '' });
    if (result === 'fail') failed = true;
  };

  if (files.length === 0) {
    const msg = `# Quality gate\n\n**nothing to gate** — no changed files (committed, staged, unstaged, or untracked) vs \`${base}\`.\n`;
    if (opts.json) console.log(JSON.stringify({ ok: true, files: [], rows: [], base }, null, 2));
    else console.log(msg);
    process.exit(0);
  }

  let pm = detectPm(root);
  const pkg = readPkg(root);
  const scripts = (pkg && pkg.scripts) || {};
  const extra = planChecks(root, { gate: true });

  const runExtra = () => {
    for (const item of extra) {
      const label = `${item.check} (${item.ecosystem})`;
      if (!taskApplies(item, files)) {
        push(label, '—', 'skipped', 'no matching files in diff');
        continue;
      }
      if (item.skip) {
        push(label, '—', 'skipped', item.detail, item.install || '');
        continue;
      }
      const ran = executeTask(item, opts.timeoutMs);
      if (ran.planned) {
        push(label, ran.cmd, 'skipped', `planned: ${ran.cmd}`);
        continue;
      }
      if (ran.missing) {
        push(label, ran.cmd, 'skipped', `${item.cmd} is not on PATH`, item.install || '');
        continue;
      }
      push(label, ran.cmd, ran.code === 0 ? 'pass' : 'fail', `exit ${ran.code} · ${ran.ms}ms`);
      rows[rows.length - 1].output = ran.out;
    }
  };

  if (!pm || !pkg) {
    if (extra.length === 0) {
      console.log(
        `# Quality gate\n\nNo build manifest in ${root}.\nLooked for package.json, pom.xml, build.gradle, go.mod, Cargo.toml, pyproject.toml, a .csproj, composer.json, Gemfile, and Makefile.\n`
      );
      process.exit(0);
    }
    runExtra();
    pm = [...new Set(extra.map((item) => item.ecosystem))].join(', ');
  } else {
    const needLint = files.some(isLintable);
    const needTest = files.some(isTestRelevant);
    const needBuild = files.some(isBuildInput);
    const needAudit = !opts.skipAudit && files.some(isLockfile);

    // lint — only the repo's own script. A missing script is a skip, not a failure.
    const lintScript = lintName(scripts);
    if (!needLint) push('lint', '—', 'skipped', 'no lintable files in diff');
    else if (!lintScript) push('lint', '—', 'skipped', 'no lint script in package.json', installCommand(pm));
    else {
      const { cmd, args } = pmRun(pm, lintScript);
      const r = run(cmd, args, { timeoutMs: opts.timeoutMs });
      push('lint', r.cmd, r.code === 0 ? 'pass' : 'fail', `exit ${r.code} · ${r.ms}ms`);
      rows[rows.length - 1].output = r.out;
    }

    // format — only a check script the repo defined. Do not invent eslint or prettier --check.
    const formatScript = formatCheckScript(scripts);
    if (!needLint) push('format', '—', 'skipped', 'no lintable files in diff');
    else if (!formatScript) {
      push('format', '—', 'skipped', 'no format check script in package.json', installCommand(pm));
    } else {
      const { cmd, args } = pmRun(pm, formatScript);
      const r = run(cmd, args, { timeoutMs: opts.timeoutMs });
      push('format', r.cmd, r.code === 0 ? 'pass' : 'fail', `exit ${r.code} · ${r.ms}ms`);
      rows[rows.length - 1].output = r.out;
    }

    // typecheck — any language that already has this script, not only TypeScript files
    const typeName = typecheckName(scripts);
    const typeScriptRepo = usesTypeScript(root) || files.some(isTypeScript);
    if (!needLint) push('typecheck', '—', 'skipped', 'no lintable files in diff');
    else if (!typeName) {
      push(
        'typecheck',
        '—',
        'skipped',
        'no typecheck script in package.json',
        typeScriptRepo ? typecheckInstallCommand(pm) : ''
      );
    } else {
      const { cmd, args } = pmRun(pm, typeName);
      const r = run(cmd, args, { timeoutMs: opts.timeoutMs });
      push('typecheck', r.cmd, r.code === 0 ? 'pass' : 'fail', `exit ${r.code} · ${r.ms}ms (${typeName})`);
      rows[rows.length - 1].output = r.out;
    }

    // the repo's own `*:check` scripts (e.g. generated files or a page registry up to date)
    for (const name of repoCheckScripts(scripts, [formatScript])) {
      const { cmd, args } = pmRun(pm, name);
      const r = run(cmd, args, { timeoutMs: Math.min(opts.timeoutMs, 180_000) });
      // Whole-repo checks can already fail on the base branch, so they warn instead of failing the gate.
      push(
        name,
        r.cmd,
        r.code === 0 ? 'pass' : 'warn',
        r.code === 0
          ? `exit 0 · ${r.ms}ms`
          : `exit ${r.code} · ${r.ms}ms — repo check; fix before the PR if your change caused it`
      );
      rows[rows.length - 1].output = r.out;
    }

    runExtra();

    // test
    if (!needTest) push('test', '—', 'skipped', 'no test-relevant files in diff');
    else if (!scripts.test) push('test', '—', 'skipped', 'no test script in package.json');
    else if (testRunsUiSuite(scripts)) {
      push(
        'test',
        '—',
        'skipped',
        'the test script runs the UI suite — use /qa impact, then /qa rerun or your suite command'
      );
    } else {
      const { cmd, args } = pmRun(pm, 'test');
      const r = run(cmd, args, { timeoutMs: opts.timeoutMs });
      push('test', r.cmd, r.code === 0 ? 'pass' : 'fail', `exit ${r.code} · ${r.ms}ms`);
      rows[rows.length - 1].output = r.out;
    }

    // build
    if (!needBuild) push('build', '—', 'skipped', 'no build inputs in diff');
    else if (!scripts.build) push('build', '—', 'skipped', 'no build script in package.json');
    else {
      const { cmd, args } = pmRun(pm, 'build');
      const r = run(cmd, args, { timeoutMs: opts.timeoutMs });
      push('build', r.cmd, r.code === 0 ? 'pass' : 'fail', `exit ${r.code} · ${r.ms}ms`);
      rows[rows.length - 1].output = r.out;
    }

    // audit (60s max)
    if (!needAudit) push('dependency advisories', '—', 'skipped', 'lockfile unchanged');
    else {
      const custom = ['audit', 'security', 'veracode'].find((s) => scripts[s]);
      const spec = custom ? pmRun(pm, custom) : auditCmd(pm);
      const r = run(spec.cmd, spec.args, { timeoutMs: 60_000 });
      if (r.timedOut || r.code === 124) {
        push('dependency advisories', r.cmd, 'skipped', 'timeout / registry (60s) — not fail');
      } else {
        const names = auditPackages(r.out);
        push(
          'dependency advisories',
          r.cmd,
          r.code === 0 ? 'pass' : 'fail',
          names.length ? `high/critical: ${names.join(', ')}` : `exit ${r.code} · high/critical`,
          r.code === 0 ? '' : upgradeCommand(pm, names, root)
        );
        rows[rows.length - 1].output = r.out;
      }
    }
  }

  push('Sonar', 'CI', 'skipped', 'not pushed yet');

  const devTools = new Set(['eslint', 'prettier', 'typescript', 'vitest', 'jest']);
  for (const row of rows) {
    if (row.install || row.result !== 'fail') continue;
    const names = modulesFromOutput(row.output);
    const dev = names.filter((name) => devTools.has(name));
    const prod = names.filter((name) => !devTools.has(name));
    row.install = [addCommand(pm, dev, true), addCommand(pm, prod, false)].filter(Boolean).join('\n');
  }

  persistLastRun({
    check: 'quality-gate',
    command: `node <ai-kit>/scripts/run-quality-gate.mjs --base ${base}`,
    code: failed ? 1 : 0,
    ms: Date.now() - gateStarted,
    ts: new Date().toISOString(),
    base,
    files,
    rows: rows.map((r) => ({
      check: r.check,
      command: r.command,
      result: r.result,
      evidence: r.evidence,
      output: (r.result === 'fail' || r.result === 'warn') && r.output ? clip(r.output, 8000) : undefined
    }))
  });

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          ok: !failed,
          base,
          files,
          rows: rows.map(({ check, command, result, evidence }) => ({
            check,
            command,
            result,
            evidence
          }))
        },
        null,
        2
      )
    );
  } else {
    console.log('# Quality gate');
    console.log('');
    console.log('## Changed files');
    console.log('');
    for (const f of files) console.log(`- \`${f}\``);
    console.log('');
    console.log('| Check | Result | Why |');
    console.log('|---|---|---|');
    for (const r of rows) {
      console.log(`| ${r.check} | **${r.result}** | ${r.evidence} |`);
    }
    const installs = [...new Set(rows.map((r) => r.install).filter(Boolean))];
    if (installs.length) {
      console.log('');
      console.log('## Install');
      console.log('');
      console.log('Copy and run only if you want to. This script does not install them.');
      console.log('');
      console.log('```');
      console.log(installs.join('\n'));
      console.log('```');
    }
    console.log('');
    console.log('Next: /quality-gate address or /code-review');
  }

  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
