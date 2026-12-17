#!/usr/bin/env node
/**
 * Doctor: one table that says whether this machine + repo are ready to run the default kit.
 * Read-only, no network (only `gh auth status`, which reads local login state). Env NAMES only, never values.
 *
 *   node scripts/run-doctor.mjs [--repo <path>] [--json]
 *
 * Exit: 0 no FAIL (WARN allowed) · 1 at least one FAIL · 2 usage/path error. AI_KIT_HOME overrides ~/.ai-kit.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isMain, parseArgs, usageError } from './lib/args.mjs';
import { checkDrift } from './check-rule-drift.mjs';
import {
  KIT_ROOT,
  aiKitHome,
  baseUrlHost,
  classifyHost,
  detectKind,
  envNames,
  exists,
  gitRoot,
  isDir,
  kitVersion,
  norm,
  readJson,
  resolveRulesDir,
  ruleFilesFor
} from './lib/repo.mjs';
import { loadProject } from './lib/project.mjs';

const USAGE = 'usage: run-doctor.mjs [--repo <path>] [--json]';

const row = (check, status, detail, fix = '') => ({ check, status, detail, fix });

function nodeCheck(version = process.versions.node) {
  const major = Number(String(version).split('.')[0]);
  return major >= 18
    ? row('Node', 'PASS', `v${version}`)
    : row('Node', 'FAIL', `v${version} is too old`, 'Install Node 18 or newer');
}

export function manifestCheck(env = process.env) {
  const home = aiKitHome(env);
  const file = path.join(home, '.install-manifest.json');
  const sourceVersion = kitVersion();
  if (!exists(file)) {
    return row(
      'Kit install',
      'FAIL',
      `no install manifest in ${norm(home)}`,
      'Run: node install.mjs (from the ai-kit folder)'
    );
  }
  const m = readJson(file);
  if (!m) return row('Kit install', 'FAIL', 'install manifest is not valid JSON', 'Run: node install.mjs --update');
  const installed = m.version || m.kitVersion || m.kit?.version || null;
  const src = m.source || m.sourceDir || m.kitRoot || m.sourcePath || null;
  const srcVersion =
    (src && exists(path.join(src, 'package.json')) && readJson(path.join(src, 'package.json'))?.version) ||
    sourceVersion;
  if (!installed) return row('Kit install', 'WARN', 'manifest has no version', 'Run: node install.mjs --update');
  if (srcVersion && installed !== srcVersion) {
    return row(
      'Kit install',
      'WARN',
      `installed ${installed}, kit source is ${srcVersion}`,
      'git pull, then node install.mjs --update'
    );
  }
  return row('Kit install', 'PASS', `version ${installed}`);
}

const MANDATORY_GUARDS = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'];

/** Guardrail hook present in Claude Code settings, its script installed, and no mandatory rule switched off. */
export function guardrailsCheck(env = process.env) {
  const home = aiKitHome(env);
  const claudeHome = env.CLAUDE_HOME || path.join(env.AI_KIT_USER_HOME || os.homedir(), '.claude');
  const settings = readJson(path.join(claudeHome, 'settings.json'));
  const entries = Array.isArray(settings?.hooks?.PreToolUse) ? settings.hooks.PreToolUse : [];
  const on = entries.some((e) => JSON.stringify(e).includes('hooks/guardrails.mjs'));
  if (!on) {
    return row(
      'Guardrails',
      'WARN',
      'guardrail hook is not in Claude Code settings',
      'Run: node install.mjs --update (from the ai-kit folder)'
    );
  }
  if (!exists(path.join(home, 'hooks', 'guardrails.mjs'))) {
    return row(
      'Guardrails',
      'FAIL',
      'hook is configured but hooks/guardrails.mjs is missing',
      'Run: node install.mjs --update'
    );
  }
  const user = readJson(env.AI_KIT_GUARDRAILS_CONFIG || path.join(home, 'guardrails.json'));
  const off = MANDATORY_GUARDS.filter((r) => user?.rules?.[r] === 'off');
  if (off.length) {
    return row(
      'Guardrails',
      'WARN',
      `mandatory rule(s) switched off: ${off.join(', ')}`,
      `Remove them from ${norm(path.join(home, 'guardrails.json'))}`
    );
  }
  return row('Guardrails', 'PASS', 'on (Claude Code)');
}

/** Token meter: the measure-only hook in Claude Code settings, and how many turns it has logged. */
export function tokenMeterCheck(env = process.env) {
  const home = aiKitHome(env);
  const claudeHome = env.CLAUDE_HOME || path.join(env.AI_KIT_USER_HOME || os.homedir(), '.claude');
  const settings = readJson(path.join(claudeHome, 'settings.json'));
  const hooks = settings?.hooks || {};
  const on = ['UserPromptSubmit', 'Stop'].every((ev) =>
    JSON.stringify(hooks[ev] || []).includes('hooks/token-meter.mjs')
  );
  if (!on) {
    return row(
      'Token meter',
      'WARN',
      'token meter is not in Claude Code settings',
      'Run: node install.mjs --update (from the ai-kit folder)'
    );
  }
  let turns = 0;
  try {
    turns = fs
      .readFileSync(env.AI_KIT_TOKEN_LOG || path.join(home, 'token-usage', 'log.jsonl'), 'utf8')
      .split(/\r?\n/)
      .filter(Boolean).length;
  } catch {
    /* no log yet */
  }
  return row(
    'Token meter',
    'PASS',
    `on — ${turns} turn(s) logged`,
    turns ? `See usage: node ${norm(path.join(home, 'hooks', 'token-meter.mjs'))} --report` : ''
  );
}

function ghCheck() {
  const r = spawnSync('gh', ['auth', 'status'], { encoding: 'utf8', timeout: 8000, windowsHide: true });
  if (r.error && r.error.code === 'ENOENT') {
    return row('GitHub CLI', 'WARN', 'gh is not installed', 'Install GitHub CLI (needed for /ship PRs and PR reviews)');
  }
  if (r.error) {
    return row('GitHub CLI', 'WARN', `gh did not answer (${r.error.code || 'error'})`, 'Run: gh auth status');
  }
  if (r.status !== 0) return row('GitHub CLI', 'WARN', 'gh is not logged in', 'Run: gh auth login');
  return row('GitHub CLI', 'PASS', 'logged in');
}

export function runDoctor({ repo = process.cwd(), env = process.env } = {}) {
  const given = path.resolve(repo);
  if (!isDir(given)) return { error: `repo path not found: ${repo}` };
  const rows = [nodeCheck(), manifestCheck(env), guardrailsCheck(env), tokenMeterCheck(env), ghCheck()];
  const top = gitRoot(given);
  rows.push(
    top
      ? row('Git repo', 'PASS', norm(top))
      : row('Git repo', 'WARN', 'not inside a git repository', 'Open the repo folder (changed-file checks need git)')
  );

  const { kind, evidence } = detectKind(given);
  const project = loadProject(env);
  rows.push(
    row('Project', 'PASS', `${project.name} (${project.source === 'default' ? 'built-in default' : project.source})`)
  );
  const rules = resolveRulesDir(env);
  if (!rules) rows.push(row('Rules', 'FAIL', 'global rules not found', 'Run: node install.mjs'));
  else {
    const { files } = ruleFilesFor(kind, rules.dir, project);
    rows.push(
      row(
        'Rules',
        files.length ? 'PASS' : 'FAIL',
        `${kind} → ${files.map((f) => path.basename(f)).join(' + ') || 'no rule files'} (${rules.source})`,
        files.length ? '' : 'Reinstall the kit: node install.mjs --update'
      )
    );
  }
  rows.push(
    row(
      'Repo kind',
      kind === 'generic' ? 'WARN' : 'PASS',
      `${kind} — ${evidence.join(', ')}`,
      kind === 'generic' ? `Not a ${project.name} UI/API layout: only the core rules apply` : ''
    )
  );

  const example = envNames(path.join(given, '.env.example'));
  const local = envNames(path.join(given, '.env'));
  if (!Object.keys(example).length) rows.push(row('Env names', 'PASS', 'no .env.example to compare'));
  else {
    const missing = Object.keys(example).filter((n) => !(n in local));
    rows.push(
      !exists(path.join(given, '.env'))
        ? row(
            'Env names',
            'WARN',
            `no .env (${Object.keys(example).length} names in .env.example)`,
            'Copy .env.example to .env and fill the values'
          )
        : missing.length
          ? row(
              'Env names',
              'WARN',
              `${missing.length} missing in .env: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', …' : ''}`,
              'Add the missing names to .env (values stay local)'
            )
          : row('Env names', 'PASS', `${Object.keys(example).length} names present`)
    );
  }

  const host = baseUrlHost(given);
  if (!host) rows.push(row('Target host', 'PASS', 'no baseURL found'));
  else {
    const cls = classifyHost(host.host, env);
    rows.push(
      cls === 'prod'
        ? row(
            'Target host',
            'FAIL',
            `${host.host} looks like production`,
            'Point baseURL at stage/test; the kit never runs against production'
          )
        : cls === 'unknown'
          ? row(
              'Target host',
              'WARN',
              `${host.host} has no stage/test/qa marker`,
              'Confirm it is not production (or set KC_NONPROD_HOSTS)'
            )
          : row('Target host', 'PASS', `${host.host} (non-production)`)
    );
  }

  const drift = checkDrift({ repo: given, env });
  if (drift.error) rows.push(row('Rule drift', 'WARN', drift.error, 'Run: node install.mjs'));
  else if (drift.notes?.length && !drift.findings.length) {
    rows.push(row('Rule drift', 'PASS', 'no repo AGENTS.md: global rules apply'));
  } else if (drift.findings.some((f) => f.severity === 'fail')) {
    const n = drift.findings.filter((f) => f.severity === 'fail').length;
    rows.push(
      row(
        'Rule drift',
        'FAIL',
        `${n} repo rule(s) contradict the global rules`,
        'Run: node scripts/check-rule-drift.mjs and fix AGENTS.md'
      )
    );
  } else if (drift.findings.length) {
    rows.push(
      row('Rule drift', 'WARN', drift.findings.map((f) => f.type).join(', '), 'Run: node scripts/check-rule-drift.mjs')
    );
  } else rows.push(row('Rule drift', 'PASS', 'AGENTS.md agrees with the global rules'));

  const totals = { pass: 0, warn: 0, fail: 0 };
  for (const r of rows) totals[r.status.toLowerCase()]++;
  return {
    tool: 'run-doctor',
    version: 1,
    repo: norm(given),
    kind,
    kit: { root: norm(KIT_ROOT), version: kitVersion() },
    rows,
    totals,
    ok: totals.fail === 0
  };
}

function render(res) {
  const lines = ['| Check | Status | Detail | Fix |', '|---|---|---|---|'];
  for (const r of res.rows) lines.push(`| ${r.check} | ${r.status} | ${r.detail} | ${r.fix || '-'} |`);
  lines.push('', `${res.totals.pass} pass · ${res.totals.warn} warn · ${res.totals.fail} fail`);
  return lines.join('\n');
}

function main() {
  const { flags, errors } = parseArgs(process.argv.slice(2), { bool: ['json', 'help'], string: ['repo'] });
  if (flags.help) {
    console.log(USAGE);
    return;
  }
  if (errors.length) {
    process.exitCode = usageError('run-doctor', errors, USAGE);
    return;
  }
  const res = runDoctor({ repo: flags.repo || process.cwd() });
  if (res.error) {
    process.stderr.write(`run-doctor: ${res.error}\n`);
    process.exitCode = 2;
    return;
  }
  console.log(flags.json ? JSON.stringify(res, null, 2) : render(res));
  process.exitCode = res.ok ? 0 : 1;
}

if (isMain(import.meta.url)) main();
