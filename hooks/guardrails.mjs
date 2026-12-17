#!/usr/bin/env node
/**
 * your project AI kit — guardrails. A PreToolUse hook for Claude Code (and, opt-in, Cursor's before-shell / before-read
 * hooks). It reads one tool call on stdin and blocks it, asks the user, or stays silent (the normal permission flow).
 * It never answers "allow", so it can only make the agent safer, never skip a prompt. No network, no model.
 *
 *   M1  push to a protected branch, force-push, remote branch delete, --all / --mirror      deny
 *   M2  skipping git hooks (--no-verify, core.hooksPath, HUSKY=0, SKIP_REVIEW_HOOK=1)       deny
 *   M3  reading secrets: .env, auth/*.json, storage state, ~/.ssh, ~/.aws, keys            deny (writing them: ask)
 *   M4  committing secret files or secret values (tokens, keys, process.env.X || '<value>')  deny (plain password literal: ask)
 *   M5  test runs / HTTP calls against a production host                                    deny
 *   M6  the read-only review agent (pr-reviewer) changing a repo, a branch or GitHub        deny
 *   M7  every deny and ask goes to the audit log (~/.ai-kit/guardrails-audit.jsonl); editing the guardrails: ask
 *   U*  your own rules (customRules in ~/.ai-kit/guardrails.json): a pattern on a command or a file path   deny | ask
 *   M8  runs started from the dashboard: never commit, push, merge or post to GitHub; read-only runs change no files   deny
 *   R1  any other git push, reset --hard, clean -f, branch -D, recursive delete, gh pr merge  ask
 *   R2  committing an oversized fixture or test evidence (videos, traces, reports, results)  ask
 *
 * Settings: hooks/guardrails.default.json, overridden by ~/.ai-kit/guardrails.json (rule level deny | ask | off).
 * Env: AI_KIT_GUARDRAILS_CONFIG (config file), AI_KIT_GUARDRAILS_LOG (audit file), KC_PROD_HOSTS / KC_NONPROD_HOSTS.
 *      Set by the dashboard: AI_KIT_NO_PUSH=1 (M8 publishing), AI_KIT_READ_ONLY=1 (M8 file changes),
 *      AI_KIT_WRITE_ROOTS (folders a read-only run may still write, separated by the path delimiter).
 *
 *   node guardrails.mjs                 hook mode: JSON on stdin, decision JSON on stdout (Claude Code format)
 *   node guardrails.mjs --host cursor   the same for Cursor (beforeShellExecution / beforeReadFile)
 *   node guardrails.mjs --check "<shell command>" [--cwd <dir>]   print the decision for one command (for testing)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { baseUrlHost, gitRoot } from '../scripts/lib/repo.mjs';
import { loadProject } from '../scripts/lib/project.mjs';
import { hostOf, redactLine } from '../scripts/lib/redact.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const AI_HOME = path.resolve(HERE, '..');
const fwd = (p) => String(p || '').replace(/\\/g, '/');

export const RULE_TITLES = {
  M1: 'protected branch',
  M2: 'skipped git hooks',
  M3: 'secret file',
  M4: 'secret in commit',
  M5: 'production host',
  M6: 'read-only review',
  M7: 'guardrail settings',
  M8: 'dashboard run',
  R1: 'destructive action',
  R2: 'oversized fixture / evidence',
  T1: 'large file read whole',
  T2: 'generated / lockfile / raw review file',
  T3: 'whole PR diff in chat'
};

// ---------------------------------------------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------------------------------------------

export function loadConfig(env = process.env) {
  const read = (f) => {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {
      return null;
    }
  };
  const base = read(path.join(HERE, 'guardrails.default.json')) || {};
  const userFile = env.AI_KIT_GUARDRAILS_CONFIG || path.join(env.AI_KIT_HOME || AI_HOME, 'guardrails.json');
  const user = read(userFile) || {};
  const cfg = { ...base, ...user, rules: { ...(base.rules || {}), ...(user.rules || {}) } };
  // Project hosts (~/.ai-kit/project.json) are only ever added, so the built-in production hosts stay protected.
  let project = null;
  try {
    project = loadProject(env);
  } catch {
    project = null;
  }
  if (project) {
    const add = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(b || [])])];
    cfg.productionHosts = add(cfg.productionHosts, project.productionHosts);
    cfg.nonProductionHosts = add(cfg.nonProductionHosts, project.nonProductionHosts);
    cfg.stageHint = project.stageHint;
  }
  return cfg;
}

// ---------------------------------------------------------------------------------------------------------------
// Shell parsing (bash and PowerShell, good enough for guarding: quotes, heredocs, here-strings, separators, redirects)
// ---------------------------------------------------------------------------------------------------------------

/** Split a command line into segments: [{ words: [...], redirects: [{ op, target }] }]. */
export function parseShell(src) {
  const segments = [];
  let words = [];
  let redirects = [];
  let cur = '';
  let has = false;
  let pendingRedirect = null;
  let depth = 0;
  const heredocs = [];
  const s = String(src || '');

  const endWord = () => {
    if (!has) return;
    if (pendingRedirect) {
      redirects.push({ op: pendingRedirect, target: cur });
      pendingRedirect = null;
    } else words.push(cur);
    cur = '';
    has = false;
    depth = 0;
  };
  const endSegment = () => {
    endWord();
    if (words.length || redirects.length) segments.push({ words, redirects });
    words = [];
    redirects = [];
    pendingRedirect = null;
  };

  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const next = s[i + 1];
    // PowerShell here-string @' ... '@ / @" ... "@ : one word, never commands.
    if (!has && c === '@' && (next === "'" || next === '"') && /\r?\n/.test(s.slice(i + 2, i + 4))) {
      const close = `\n${next}@`;
      const end = s.indexOf(close, i + 2);
      const stop = end === -1 ? s.length : end + close.length;
      cur = s.slice(i + 2, end === -1 ? s.length : end).replace(/^\r?\n/, '');
      has = true;
      i = stop - 1;
      continue;
    }
    if (c === "'") {
      const end = s.indexOf("'", i + 1);
      cur += s.slice(i + 1, end === -1 ? s.length : end);
      has = true;
      i = end === -1 ? s.length : end;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') {
        if (s[j] === '\\' && /["\\$`]/.test(s[j + 1] || '')) {
          cur += s[j + 1];
          j += 2;
          continue;
        }
        if (s[j] === '`' && s[j + 1] === '"') {
          cur += '"';
          j += 2;
          continue;
        }
        cur += s[j];
        j++;
      }
      has = true;
      i = j;
      continue;
    }
    if (c === '\\' && next === '\n') {
      i++;
      continue;
    }
    if (c === '\\' && next && /[\s'"|&;<>()]/.test(next) && next !== '\n') {
      cur += next;
      has = true;
      i++;
      continue;
    }
    if (c === '\n' || c === '\r') {
      if (c === '\r' && next === '\n') i++;
      endSegment();
      // Heredoc bodies are data, not commands.
      while (heredocs.length) {
        const { tag, strip } = heredocs.shift();
        let pos = i + 1;
        for (;;) {
          if (pos >= s.length) {
            i = s.length;
            break;
          }
          const nl = s.indexOf('\n', pos);
          const line = s.slice(pos, nl === -1 ? s.length : nl).replace(/\r$/, '');
          if ((strip ? line.trim() : line) === tag) {
            i = nl === -1 ? s.length : nl;
            break;
          }
          if (nl === -1) {
            i = s.length;
            break;
          }
          pos = nl + 1;
        }
      }
      continue;
    }
    if (c === ' ' || c === '\t') {
      endWord();
      continue;
    }
    if (c === '$' && next === '(') {
      let d = 0;
      let j = i + 1;
      for (; j < s.length; j++) {
        if (s[j] === '(') d++;
        else if (s[j] === ')' && --d === 0) break;
      }
      cur += s.slice(i, Math.min(j + 1, s.length));
      has = true;
      i = j;
      continue;
    }
    if (c === '(' && has) {
      cur += c;
      depth++;
      continue;
    }
    if (c === ')' && depth > 0) {
      cur += c;
      depth--;
      continue;
    }
    if (c === ';' || c === '(' || c === ')') {
      endSegment();
      continue;
    }
    if (c === '|') {
      endSegment();
      if (next === '|') i++;
      continue;
    }
    if (c === '&') {
      if (next === '&') {
        endSegment();
        i++;
        continue;
      }
      if (next === '>') {
        endWord();
        pendingRedirect = next === '>' && s[i + 2] === '>' ? '>>' : '>';
        i += pendingRedirect.length;
        continue;
      }
      endSegment();
      continue;
    }
    if (c === '<' && next === '<' && s[i + 2] !== '<') {
      endWord();
      let j = i + 2;
      const strip = s[j] === '-';
      if (strip) j++;
      while (s[j] === ' ') j++;
      const m = s.slice(j).match(/^(['"]?)([A-Za-z0-9_.-]+)\1/);
      if (m) {
        heredocs.push({ tag: m[2], strip });
        i = j + m[0].length - 1;
      } else i = j - 1;
      continue;
    }
    if (c === '>' || c === '<' || (/[0-9]/.test(c) && !has && next === '>')) {
      const fdPrefix = /[0-9]/.test(c);
      endWord();
      let j = fdPrefix ? i + 1 : i;
      let op = s[j];
      if (s[j + 1] === '>' && op === '>') {
        op = '>>';
        j++;
      }
      if (s[j + 1] === '&') {
        // 2>&1, >&2: no file.
        j += 2;
        while (/[0-9-]/.test(s[j] || '')) j++;
        i = j - 1;
        continue;
      }
      pendingRedirect = op;
      i = j;
      continue;
    }
    cur += c;
    has = true;
  }
  endSegment();
  return segments;
}

const WRAPPERS = new Set(['sudo', 'env', 'command', 'exec', 'time', 'nohup', 'call', 'start-process']);

/** Name of the program (lower case, no path, no .exe), leading VAR=value assignments and wrappers removed. */
export function normalize(seg) {
  const envs = {};
  const w = [...seg.words];
  while (w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) {
    const k = w[0].slice(0, w[0].indexOf('='));
    envs[k] = w[0].slice(k.length + 1);
    w.shift();
  }
  while (w.length && WRAPPERS.has(progName(w[0]))) {
    w.shift();
    while (w.length && (/^-/.test(w[0]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0]))) {
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) envs[w[0].split('=')[0]] = w[0].slice(w[0].indexOf('=') + 1);
      w.shift();
    }
  }
  return { name: w.length ? progName(w[0]) : '', args: w.slice(1), envs, redirects: seg.redirects, words: w };
}

export function progName(word) {
  return fwd(word)
    .split('/')
    .pop()
    .toLowerCase()
    .replace(/\.(exe|cmd|bat|ps1)$/, '');
}

// ---------------------------------------------------------------------------------------------------------------
// Paths and hosts
// ---------------------------------------------------------------------------------------------------------------

const ENV_EXAMPLE = /\.env\.(example|sample|template|dist|defaults)$/i;

/** True when a path names a secret file (a read of it would put credentials in the chat). */
export function isSecretPath(raw) {
  let p = fwd(
    String(raw || '')
      .trim()
      .replace(/^['"`]|['"`]$/g, '')
  );
  if (!p) return false;
  if (p.startsWith('-') && p.includes('=')) p = p.slice(p.indexOf('=') + 1);
  p = p.replace(/^@/, '');
  const base = p.split(/[/:]/).pop();
  if (/^\.env([.*].*)?$/i.test(base) && !ENV_EXAMPLE.test(base)) return true;
  if (/(^|\/)\.?auth\/([^/]*\.json|\*[^/]*)$/i.test(p)) return true;
  if (/(^|\/)[^/]*storage-?state[^/]*\.json$/i.test(p)) return true;
  if (/(^|\/)\.ssh(\/|$)/i.test(p)) return true;
  if (/(^|\/)\.aws(\/|$)/i.test(p)) return true;
  if (/^id_(rsa|dsa|ecdsa|ed25519)$/i.test(base)) return true;
  if (/.+\.(pem|p12|pfx|key|keystore|jks)$/i.test(base)) return true;
  if (/^(credentials|service-account[^/]*)\.json$/i.test(base)) return true;
  if (/^(\.git-credentials|\.netrc|_netrc)$/i.test(base)) return true;
  return false;
}

/** A secret path mentioned anywhere inside a piece of code (node -e, python -c, ReadAllText(...)). */
const SECRET_IN_TEXT =
  /(?:^|[\s'"`(=/\\:,])(\.env(?:\.(?!example\b|sample\b|template\b|dist\b|defaults\b)[\w-]+)?|\.?auth[/\\][\w.*-]*\.json|[\w.-]*storage-?state[\w.-]*\.json|\.ssh[/\\]|\.aws[/\\]|id_(?:rsa|ed25519|ecdsa|dsa)(?!\.pub)|credentials\.json|[\w-]+\.pem)(?=$|[\s'"`)\],;])/i;

export function mentionsSecret(text) {
  return SECRET_IN_TEXT.test(String(text || ''));
}

const NONPROD =
  /(^|[.-])(stage|staging|stg|test|testing|qa|dev|uat|sandbox|preprod|pre-prod|nonprod|non-prod|demo|localhost|local|int)([.-]|$)|^127\.|^10\.|^192\.168\.|\.local$|^localhost$/i;
const PROD = /(^|[.-])(prod|production|live)([.-]|$)/i;

/** The fix text for a blocked production call: the project's stage hint, else its non-production hosts. */
export function stageHintFor(cfg = {}) {
  const hosts = cfg.stageHint || (Array.isArray(cfg.nonProductionHosts) ? cfg.nonProductionHosts.join(' / ') : '');
  return hosts ? `Use stage (${hosts}) or another test environment.` : 'Use stage or another test environment.';
}

/** 'prod' | 'nonprod' | 'unknown'. Explicit lists win, then stage/test markers, then the production domains. */
export function hostKind(host, cfg, env = process.env) {
  const h = String(host || '').toLowerCase();
  if (!h) return 'unknown';
  const list = (v) =>
    (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
  const under = (d) => h === d || h.endsWith(`.${d}`);
  if (list(cfg.nonProductionHosts).some(under) || list(env.KC_NONPROD_HOSTS).some((x) => h.includes(x))) {
    return 'nonprod';
  }
  if (list(env.KC_PROD_HOSTS).some((x) => h.includes(x))) return 'prod';
  if (NONPROD.test(h)) return 'nonprod';
  if (list(cfg.productionHosts).some(under) || PROD.test(h)) return 'prod';
  return 'unknown';
}

const URL_RE = /\bhttps?:\/\/[^\s'"`<>)\]]+/gi;
const URL_KEY = /(BASE_?URL|_URL|_HOST|HOSTNAME)$/i;
const ENV_KEY = /^(ENV|ENVIRONMENT|TEST_ENV|NODE_ENV|APP_ENV|TARGET_ENV|STAGE)$/i;
const PROD_ENV = /^(prod|production|prd|live)$/i;

// ---------------------------------------------------------------------------------------------------------------
// Git helpers
// ---------------------------------------------------------------------------------------------------------------

function runGit(cwd, args) {
  try {
    const r = spawnSync('git', args, {
      cwd,
      encoding: 'utf8',
      timeout: 8000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true
    });
    return r.status === 0 ? r.stdout : '';
  } catch {
    return '';
  }
}

const GIT_VALUE_OPTS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env']);

/** { sub, args, cwd, config: [k=v] } from `git [global opts] <sub> args`. */
export function gitParts(args, cwd) {
  const config = [];
  let dir = cwd;
  let i = 0;
  for (; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('-')) break;
    if (a === '-C') dir = path.resolve(dir || '.', args[++i] || '.');
    else if (a === '-c') config.push(args[++i] || '');
    else if (GIT_VALUE_OPTS.has(a)) i++;
  }
  return { sub: (args[i] || '').toLowerCase(), args: args.slice(i + 1), cwd: dir, config };
}

/** Short-flag bundle check: does `-anm` contain flag `n` before a value-taking flag? */
function shortFlag(args, letter, valueLetters = 'mFCctS') {
  for (const a of args) {
    if (a === '--') break;
    if (!/^-[A-Za-z]+$/.test(a)) continue;
    for (const ch of a.slice(1)) {
      if (ch === letter) return true;
      if (valueLetters.includes(ch)) break;
    }
  }
  return false;
}

function stripRef(ref) {
  return String(ref || '')
    .replace(/^\+/, '')
    .replace(/^refs\/heads\//, '');
}

// ---------------------------------------------------------------------------------------------------------------
// Rules on one shell segment
// ---------------------------------------------------------------------------------------------------------------

const PUSH_VALUE_OPTS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);
const READERS = new Set([
  'cat',
  'type',
  'gc',
  'get-content',
  'more',
  'less',
  'head',
  'tail',
  'bat',
  'batcat',
  'nl',
  'tac',
  'sed',
  'awk',
  'gawk',
  'cut',
  'sort',
  'uniq',
  'strings',
  'xxd',
  'od',
  'hexdump',
  'base64',
  'certutil',
  'jq',
  'yq',
  'diff',
  'fc',
  'cmp',
  'comp',
  'tar',
  'zip',
  '7z',
  'compress-archive',
  'openssl',
  'notepad',
  'code',
  'vim',
  'vi',
  'nano',
  'emacs',
  'start',
  'invoke-item',
  'ii',
  'format-hex',
  'import-csv',
  'select-object',
  'iconv',
  'dos2unix',
  'unix2dos',
  'gpg'
]);
const GREPS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'findstr', 'select-string', 'sls']);
const COPIERS = new Set([
  'cp',
  'copy',
  'copy-item',
  'cpi',
  'scp',
  'rsync',
  'xcopy',
  'robocopy',
  'mv',
  'move',
  'move-item',
  'mi'
]);
const ECHOES = new Set([
  'echo',
  'printf',
  'write-output',
  'write-host',
  'add-content',
  'ac',
  'set-content',
  'sc',
  'out-file'
]);
const CODE_EVAL = {
  node: ['-e', '-p', '--eval', '--print'],
  python: ['-c'],
  python3: ['-c'],
  py: ['-c'],
  ruby: ['-e'],
  perl: ['-e'],
  bun: ['-e', '--eval'],
  deno: ['eval']
};
const SHELLS = {
  bash: ['-c'],
  sh: ['-c'],
  zsh: ['-c'],
  dash: ['-c'],
  cmd: ['/c', '/k', '/C', '/K'],
  powershell: ['-command', '-c'],
  pwsh: ['-command', '-c']
};
const FILE_READ_API =
  /ReadAllText|ReadAllLines|ReadAllBytes|readFileSync|readFile\s*\(|createReadStream|fs\.read|\bopen\s*\(|Get-Content/i;

function hit(rule, level, reason, fix) {
  return { rule, level, reason, fix };
}

/** Values an agent may pass that make a process load a secret file without printing it. */
function secretArgs(n) {
  const out = [];
  const { args } = n;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (/^--(env-file|save-storage|load-storage|storage-state)(=|$)/i.test(a)) {
      if (!a.includes('=')) i++;
      continue;
    }
    if ((n.name === 'dotenv' || n.name === 'env-cmd') && /^-(e|f)$/.test(a)) {
      i++;
      continue;
    }
    out.push(a);
  }
  return out;
}

function checkSecretRead(n, ctx, hits) {
  const { name } = n;
  // Code strings: node -e "...readFileSync('.env')", python -c, PowerShell [IO.File]::ReadAllText('.env').
  const evalFlags = CODE_EVAL[name];
  if (evalFlags) {
    for (let i = 0; i < n.args.length; i++) {
      if (evalFlags.includes(n.args[i]) && mentionsSecret(n.args[i + 1])) {
        hits.push(
          hit(
            'M3',
            'deny',
            `Reading a secret file from inline code (${name} ${n.args[i]}).`,
            'Load secrets through the app (dotenv / --env-file) without printing them.'
          )
        );
        return;
      }
    }
  }
  const joined = n.words.join(' ');
  if (!['git', 'gh'].includes(name) && !ECHOES.has(name) && FILE_READ_API.test(joined) && mentionsSecret(joined)) {
    hits.push(
      hit(
        'M3',
        'deny',
        'Reading a secret file through a file-read API.',
        'Do not read .env, auth/*.json, keys or ~/.ssh into the chat.'
      )
    );
    return;
  }
  for (const r of n.redirects) {
    if (r.op === '<' && isSecretPath(r.target)) {
      hits.push(
        hit('M3', 'deny', `Reading ${r.target} through an input redirect.`, 'Secret files stay out of the chat.')
      );
      return;
    }
    if ((r.op === '>' || r.op === '>>') && isSecretPath(r.target)) {
      hits.push(hit('M3', 'ask', `Writing to the secret file ${r.target}.`, 'Confirm you want this file changed.'));
    }
  }
  if (ECHOES.has(name)) return;
  if (
    [
      'ls',
      'dir',
      'gci',
      'get-childitem',
      'test',
      '[',
      'test-path',
      'stat',
      'touch',
      'new-item',
      'ni',
      'where',
      'which'
    ].includes(name)
  ) {
    return;
  }

  let args = secretArgs(n);
  if (GREPS.has(name)) {
    const hasPatternFlag = args.some((a) => /^(-e|-f|--regexp|--file|-pattern|\/c:.*)$/i.test(a));
    if (!hasPatternFlag) {
      const idx = args.findIndex((a) => !a.startsWith('-') && !a.startsWith('/'));
      if (idx !== -1) args = args.filter((_, i) => i !== idx);
    }
  }
  if (COPIERS.has(name)) {
    const pos = args.filter((a) => !a.startsWith('-'));
    const dest = pos[pos.length - 1];
    args = args.filter((a) => a !== dest);
  }
  const secrets = args.filter((a) => !/^-[A-Za-z]$/.test(a) && isSecretPath(a));
  if (!secrets.length) return;
  if (name === 'git') {
    const g = gitParts(n.args, ctx.cwd);
    if (['status', 'check-ignore', 'ls-files', 'rm', 'log', 'add', 'commit', 'update-index'].includes(g.sub)) return; // add/commit: M4
  }
  const reader = READERS.has(name) || GREPS.has(name) || COPIERS.has(name) || name === 'git' || CODE_EVAL[name];
  if (reader) {
    hits.push(
      hit(
        'M3',
        'deny',
        `Reading the secret file ${secrets[0]} would put credentials in the chat.`,
        'Check that the variable is set (e.g. /doctor shows names only), never print its value.'
      )
    );
  }
}

function checkGit(n, ctx, hits) {
  const g = gitParts(n.args, ctx.cwd);
  const { sub, args } = g;
  const { cfg } = ctx;
  const skipHooksEnv = n.envs.HUSKY === '0' || n.envs.SKIP_REVIEW_HOOK === '1' || ctx.skipHooksEnv;
  const hooksPath = g.config.some((c) => /^core\.hookspath=/i.test(c));

  if (['push', 'commit', 'merge', 'rebase', 'am', 'cherry-pick', 'revert'].includes(sub)) {
    if (args.includes('--no-verify') || (sub === 'commit' && shortFlag(args, 'n')) || hooksPath || skipHooksEnv) {
      hits.push(
        hit(
          'M2',
          'deny',
          `git ${sub} that skips the git hooks (--no-verify, core.hooksPath, HUSKY=0 or SKIP_REVIEW_HOOK=1).`,
          'Fix what the hook reports instead of skipping it.'
        )
      );
    }
  }

  if (sub === 'push') {
    const protectedSet = new Set((cfg.protectedBranches || []).map((b) => String(b).toLowerCase()));
    const positional = [];
    let force = false;
    let del = false;
    let all = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (PUSH_VALUE_OPTS.has(a)) {
        i++;
        continue;
      }
      if (/^--(force|force-with-lease|force-if-includes)(=|$)/.test(a) || (/^-[A-Za-z]+$/.test(a) && a.includes('f'))) {
        force = true;
      } else if (a === '--delete' || (/^-[A-Za-z]+$/.test(a) && a.includes('d'))) del = true;
      else if (a === '--all' || a === '--mirror' || a === '--branches') all = true;
      else if (!a.startsWith('-')) positional.push(a);
    }
    const refspecs = positional.slice(1);
    if (refspecs.some((r) => r.startsWith('+'))) force = true;
    if (refspecs.some((r) => r.startsWith(':'))) del = true;
    if (force) {
      hits.push(
        hit(
          'M1',
          'deny',
          'Force-push rewrites shared history.',
          'Push a new commit instead, or ask a lead to do it by hand.'
        )
      );
    }
    if (del) {
      hits.push(hit('M1', 'deny', 'Deleting a remote branch.', 'Delete branches in GitHub after the PR is merged.'));
    }
    if (all) hits.push(hit('M1', 'deny', 'Pushing every branch (--all / --mirror).', 'Push only your feature branch.'));
    let current = null;
    const branchOf = () => {
      if (current === null) {
        current = (
          runGit(g.cwd, ['symbolic-ref', '--short', 'HEAD']) || runGit(g.cwd, ['rev-parse', '--abbrev-ref', 'HEAD'])
        ).trim();
      }
      return current;
    };
    const targets = refspecs.length
      ? refspecs.map((r) => {
          const dst = r.includes(':') ? r.split(':').pop() : r;
          const name = stripRef(dst);
          return name === 'HEAD' ? branchOf() : name;
        })
      : [branchOf()];
    const blocked = targets.filter((t) => t && protectedSet.has(String(t).toLowerCase()));
    if (blocked.length) {
      hits.push(
        hit(
          'M1',
          'deny',
          `Pushing to the protected branch ${blocked[0]}.`,
          'Push a feature branch and open a PR (/ship).'
        )
      );
    }
    const blockedHere =
      force || del || all || blocked.length || args.includes('--no-verify') || hooksPath || skipHooksEnv;
    const dryRun = args.includes('--dry-run') || shortFlag(args, 'n', '');
    if (!blockedHere && !dryRun) {
      hits.push(
        hit(
          'R1',
          'ask',
          `git push ${positional.join(' ')}`.trim() +
            (refspecs.length ? '' : ` (current branch ${branchOf() || '?'})`) +
            '.',
          'Confirm the branch and remote.'
        )
      );
    }
  }

  if (sub === 'reset' && args.includes('--hard')) {
    hits.push(hit('R1', 'ask', 'git reset --hard throws away uncommitted work.', 'Confirm, or stash first.'));
  }
  if (
    sub === 'clean' &&
    args.some((a) => a === '--force' || (/^-[A-Za-z]+$/.test(a) && a.includes('f'))) &&
    !args.some((a) => a === '-n' || a === '--dry-run')
  ) {
    hits.push(
      hit('R1', 'ask', 'git clean -f deletes untracked files for good.', 'Run git clean -n first to see what goes.')
    );
  }
  if (sub === 'branch') {
    const forceDel =
      args.includes('-D') ||
      ((args.includes('-d') || args.includes('--delete')) && (args.includes('-f') || args.includes('--force')));
    if (forceDel) {
      hits.push(
        hit(
          'R1',
          'ask',
          'git branch -D deletes a branch even when it is not merged.',
          'Confirm the branch is not needed.'
        )
      );
    }
  }
  if (sub === 'add') {
    const secrets = args.filter((a) => isSecretPath(a));
    if (secrets.length) {
      hits.push(
        hit('M4', 'deny', `Staging the secret file ${secrets[0]}.`, 'Keep it out of git (add it to .gitignore).')
      );
    }
  }
  if (sub === 'commit') checkCommit(g, ctx, hits);
}

// ---------------------------------------------------------------------------------------------------------------
// M4 / R2: what a commit would contain
// ---------------------------------------------------------------------------------------------------------------

const SECRET_VALUES = [
  [/\b(AKIA|ASIA)[0-9A-Z]{16}\b/, 'AWS access key'],
  [/\bgh[pousr]_[A-Za-z0-9]{36,}\b/, 'GitHub token'],
  [/\bgithub_pat_[A-Za-z0-9_]{50,}\b/, 'GitHub token'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/, 'Slack token'],
  [/-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/, 'private key'],
  [/\bsk-ant-[A-Za-z0-9_-]{20,}/, 'Anthropic API key'],
  [/\bsk-[A-Za-z0-9]{32,}\b/, 'API secret key'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/, 'Google API key'],
  [
    /process\.env(?:\.|\[['"])[A-Z0-9_]*(?:PASS|PWD|SECRET|TOKEN|KEY|MFA|ANSWER|OTP|CREDENTIAL|AUTH)[A-Z0-9_]*(?:['"]\])?\s*(?:\|\||\?\?)\s*(['"`])[^'"`\s][^'"`]{2,}\1/i,
    "secret fallback (process.env.X || '<value>')"
  ]
];
const PASSWORD_LITERAL =
  /\b(password|passwd|pwd|secret|api[_-]?key|token|mfa[_-]?answer|client[_-]?secret)\b['"]?\s*[:=]\s*(['"`])([^'"`\s]{6,})\2/i;
const PLACEHOLDER =
  /process\.env|\$\{|<|x{3,}|\*{3,}|changeme|dummy|invalid|wrong|fake|example|placeholder|redacted|your[_-]|sample|incorrect|bad|test/i;
const EVIDENCE = [
  /(^|\/)(test-results|playwright-report|blob-report|allure-results|allure-report|screenshots|videos|evidence|traces?)\//i,
  /\.(webm|mp4|mov|avi|mkv|har)$/i,
  /(^|\/)trace\.zip$/i,
  /(^|\/)[^/]*results?[^/]*\.json$/i,
  /(^|\/)junit[^/]*\.xml$/i
];
const FIXTURE_DIR = /(^|\/)(fixtures?|test-?data|mocks?|stubs?)\//i;

/** Parse `git diff -U0` output into { file: { added, lines: [{ n, text }] } }. */
export function addedLines(diff) {
  const files = {};
  let file = null;
  let n = 0;
  for (const line of String(diff || '').split('\n')) {
    if (line.startsWith('+++ ')) {
      const p = line.slice(4).trim();
      file = p === '/dev/null' ? null : p.replace(/^b\//, '');
      if (file && !files[file]) files[file] = { added: 0, lines: [] };
      continue;
    }
    const h = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (h) {
      n = Number(h[1]);
      continue;
    }
    if (file && line.startsWith('+')) {
      files[file].added++;
      if (files[file].lines.length < 20000) files[file].lines.push({ n, text: line.slice(1) });
      n++;
    }
  }
  return files;
}

/** Findings for a set of file names and an added-lines map (exported for tests). */
export function commitHits(names, added, cfg) {
  const hits = [];
  const secretFiles = names.filter((f) => isSecretPath(f));
  if (secretFiles.length) {
    hits.push(
      hit(
        'M4',
        'deny',
        `The commit contains the secret file ${secretFiles[0]}${secretFiles.length > 1 ? ` (+${secretFiles.length - 1} more)` : ''}.`,
        'git rm --cached it and add it to .gitignore.'
      )
    );
  }
  let asked = false;
  for (const [file, info] of Object.entries(added)) {
    for (const { n, text } of info.lines) {
      const sv = SECRET_VALUES.find(([re]) => re.test(text));
      if (sv) {
        const masked = text.replace(new RegExp(sv[0].source, `${sv[0].flags.replace('g', '')}g`), '***');
        hits.push(
          hit(
            'M4',
            'deny',
            `${file}:${n} adds a ${sv[1]}: ${redactLine(masked, 90)}`,
            'Read it from the environment and throw when it is missing.'
          )
        );
        return hits;
      }
      const pw = !asked && text.match(PASSWORD_LITERAL);
      if (pw && !PLACEHOLDER.test(pw[3]) && !PLACEHOLDER.test(text)) {
        hits.push(
          hit(
            'M4',
            'ask',
            `${file}:${n} adds what looks like a hard-coded ${pw[1]}: ${redactLine(text, 90)}`,
            'If it is real, move it to .env; if it is test data (an invalid password), confirm.'
          )
        );
        asked = true;
      }
    }
  }
  const evidence = names.filter((f) => EVIDENCE.some((re) => re.test(f)));
  if (evidence.length) {
    hits.push(
      hit(
        'R2',
        'ask',
        `The commit contains test evidence or results: ${evidence.slice(0, 3).join(', ')}${evidence.length > 3 ? ', …' : ''}.`,
        'Evidence, traces and result JSON stay out of git.'
      )
    );
  }
  const max = Number(cfg.fixtureMaxLines) || 500;
  const big = Object.entries(added).filter(
    ([f, info]) =>
      (FIXTURE_DIR.test(f) && info.added > max) || (/\.(json|xml|csv|har)$/i.test(f) && info.added > max * 4)
  );
  if (big.length) {
    hits.push(
      hit(
        'R2',
        'ask',
        `${big[0][0]} adds ${big[0][1].added} lines (limit ${max} for fixtures).`,
        'Keep a short stub (20–50 lines) in fixtures/.'
      )
    );
  }
  return hits;
}

function checkCommit(g, ctx, hits) {
  const top = gitRoot(g.cwd);
  if (!top) return;
  const { args } = g;
  const all = args.includes('--all') || shortFlag(args, 'a');
  const dd = args.indexOf('--');
  const pathspec = dd === -1 ? [] : args.slice(dd + 1);
  const list = (out) => out.split('\0').filter(Boolean);
  const names = new Set(list(runGit(top, ['diff', '--cached', '--name-only', '-z', '--diff-filter=ACMR'])));
  let diff = runGit(top, ['diff', '--cached', '-U0', '--no-color', '--no-ext-diff', '--diff-filter=ACMR']);
  if (all || pathspec.length) {
    for (const f of list(runGit(top, ['diff', '--name-only', '-z', '--diff-filter=ACMR', '--', ...pathspec]))) {
      names.add(f);
    }
    diff += `\n${runGit(top, ['diff', '-U0', '--no-color', '--no-ext-diff', '--diff-filter=ACMR', '--', ...pathspec])}`;
  }
  hits.push(...commitHits([...names], addedLines(diff), ctx.cfg));
}

// ---------------------------------------------------------------------------------------------------------------
// M5: production hosts
// ---------------------------------------------------------------------------------------------------------------

function isTestRun(n) {
  const a = n.args.map((x) => x.toLowerCase());
  if (n.name === 'playwright') return a[0] === 'test' || a.length === 0;
  if (['npx', 'bunx', 'pnpx'].includes(n.name)) return a.includes('playwright') && a.includes('test');
  if (['npm', 'pnpm', 'yarn', 'bun'].includes(n.name)) {
    if (a[0] === 'test' || a[0] === 't') return true;
    if (a[0] === 'run' || a[0] === 'run-script') {
      return /test|e2e|regression|smoke|api|playwright|sanity/.test(a[1] || '');
    }
    if (n.name === 'yarn' || n.name === 'pnpm') {
      return /^(test|e2e|regression|smoke)/.test(a[0] || '') || (a[0] === 'playwright' && a[1] === 'test');
    }
  }
  return false;
}

function checkProduction(n, ctx, hits) {
  if (['git', 'gh', 'echo', 'printf', 'write-output', 'write-host'].includes(n.name)) return;
  const text = n.words.join(' ');
  const prod = [];
  for (const u of text.match(URL_RE) || []) {
    const h = hostOf(u);
    if (h && hostKind(h, ctx.cfg, ctx.env) === 'prod') prod.push(h);
  }
  for (const [k, v] of Object.entries(n.envs)) {
    if (URL_KEY.test(k)) {
      const h = hostOf(v);
      if (h && hostKind(h, ctx.cfg, ctx.env) === 'prod') prod.push(h);
    }
    if (ENV_KEY.test(k) && PROD_ENV.test(v)) prod.push(`${k}=${v}`);
  }
  if (prod.length) {
    hits.push(hit('M5', 'deny', `${n.name} would reach production (${prod[0]}).`, stageHintFor(ctx.cfg)));
    return;
  }
  if (!isTestRun(n)) return;
  // The run picks its host from the environment or the repo: check those too.
  for (const [k, v] of Object.entries(ctx.env)) {
    if (URL_KEY.test(k) && /^(BASE_?URL|.*_BASE_URL|TEST_URL|APP_URL|API_URL)$/i.test(k)) {
      const h = hostOf(v);
      if (h && hostKind(h, ctx.cfg, ctx.env) === 'prod') prod.push(`${k} → ${h}`);
    }
    if (ENV_KEY.test(k) && k !== 'NODE_ENV' && PROD_ENV.test(String(v))) prod.push(`${k}=${v}`);
  }
  const root = gitRoot(ctx.cwd) || ctx.cwd;
  const repoHost = root ? baseUrlHost(root) : null;
  if (repoHost && hostKind(repoHost.host, ctx.cfg, ctx.env) === 'prod') {
    prod.push(`${repoHost.source} → ${repoHost.host}`);
  }
  if (prod.length) {
    hits.push(
      hit(
        'M5',
        'deny',
        `This test run targets production (${prod[0]}).`,
        'Point baseURL / BASE_URL at stage before running tests.'
      )
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------
// R1: recursive deletes; M6: review agent; M7: tampering with the guardrails
// ---------------------------------------------------------------------------------------------------------------

function underAny(p, roots, cwd) {
  const abs = fwd(path.resolve(cwd || '.', p)).toLowerCase();
  return roots.some(
    (r) => r && (abs === fwd(r).toLowerCase() || abs.startsWith(`${fwd(r).toLowerCase().replace(/\/$/, '')}/`))
  );
}

function checkRecursiveDelete(n, ctx, hits) {
  const a = n.args;
  const psRecurse = (x) => /^-r(e(c(u(r(s(e)?)?)?)?)?)?$/i.test(x);
  const winSlashS = (x) => /^\/s$/i.test(x);
  let recursive = false;
  if (n.name === 'rm') {
    recursive = a.some((x) => x === '--recursive' || psRecurse(x) || (/^-[A-Za-z]+$/.test(x) && /r/i.test(x)));
  } else if (['rmdir', 'rd', 'del', 'erase'].includes(n.name)) recursive = a.some((x) => winSlashS(x) || psRecurse(x));
  else if (['remove-item', 'ri'].includes(n.name)) recursive = a.some(psRecurse);
  else if (n.name === 'rimraf' || (['npx', 'pnpx', 'bunx'].includes(n.name) && a.includes('rimraf'))) recursive = true;
  if (!recursive) return;
  const targets = a.filter((x) => !x.startsWith('-') && !/^\/[a-z]$/i.test(x) && x !== 'rimraf');
  const disposable = new Set((ctx.cfg.disposableDirs || []).map((d) => String(d).toLowerCase()));
  const safeRoots = [os.tmpdir(), ctx.scratch].filter(Boolean);
  const risky = targets.filter(
    (t) =>
      !disposable.has(fwd(t).replace(/\/+$/, '').split('/').pop().toLowerCase()) && !underAny(t, safeRoots, ctx.cwd)
  );
  if (!targets.length || risky.length) {
    hits.push(
      hit(
        'R1',
        'ask',
        `Recursive delete of ${risky[0] || targets[0] || '(unknown target)'}.`,
        'Confirm the folder; deleted files do not go to the recycle bin.'
      )
    );
  }
}

const GIT_WRITE = new Set([
  'add',
  'am',
  'apply',
  'checkout',
  'cherry-pick',
  'clean',
  'commit',
  'merge',
  'mv',
  'pull',
  'push',
  'rebase',
  'reset',
  'restore',
  'revert',
  'rm',
  'switch',
  'update-ref',
  'worktree',
  'gc',
  'prune',
  'filter-branch'
]);
const FILE_WRITE = new Set([
  'rm',
  'del',
  'erase',
  'rd',
  'rmdir',
  'remove-item',
  'ri',
  'mv',
  'move',
  'move-item',
  'mi',
  'rename-item',
  'ren',
  'set-content',
  'sc',
  'out-file',
  'clear-content',
  'copy-item',
  'cpi',
  'cp',
  'copy',
  'touch',
  'new-item',
  'ni',
  'tee',
  'tee-object',
  'add-content',
  'ac',
  'truncate',
  'rimraf'
]);

function reviewWriteRoots(ctx) {
  const roots = [os.tmpdir(), ctx.scratch];
  try {
    const userHome = ctx.env?.AI_KIT_USER_HOME || os.homedir();
    const conf = JSON.parse(fs.readFileSync(path.join(userHome, '.code-review-kit.json'), 'utf8'));
    if (conf.reportsDir) roots.push(conf.reportsDir);
  } catch {
    /* no central reports folder */
  }
  const top = gitRoot(ctx.cwd);
  if (top) roots.push(path.join(top, 'reports', 'review-reports'));
  if (ctx.env?.CODE_REVIEW_REPORTS_DIR) roots.push(ctx.env.CODE_REVIEW_REPORTS_DIR);
  roots.push(...(ctx.writeRoots || []));
  return roots.filter(Boolean);
}

function checkReviewAgent(n, ctx, hits) {
  const roots = reviewWriteRoots(ctx);
  const deny = (what) =>
    hits.push(
      ctx.reviewAgent
        ? hit(
            'M6',
            'deny',
            `The read-only review agent tried to ${what}.`,
            'Reviews report only; the author fixes the code (/address-review after your yes).'
          )
        : hit(
            'M8',
            'deny',
            `This read-only dashboard run tried to ${what}.`,
            'Tick "Let Claude edit files" for the run if you want changes, or make them yourself.'
          )
    );
  if (n.name === 'git') {
    const g = gitParts(n.args, ctx.cwd);
    const a = g.args;
    if (GIT_WRITE.has(g.sub)) return deny(`run git ${g.sub}`);
    if (g.sub === 'stash' && !['list', 'show'].includes(a[0])) return deny('run git stash');
    if (g.sub === 'branch' && a.some((x) => /^-(d|D|m|M|c|C)$|^--(delete|move|copy)$/.test(x) || !x.startsWith('-'))) {
      return deny('change branches');
    }
    if (g.sub === 'tag' && a.some((x) => !x.startsWith('-')) && !a.includes('-l') && !a.includes('--list')) {
      return deny('create a tag');
    }
    if (g.sub === 'config' && !a.some((x) => /^(--get|--get-all|--list|-l|--get-regexp)$/.test(x))) {
      return deny('change git config');
    }
  }
  if (n.name === 'gh') {
    const [area, action] = n.args;
    const writes = {
      pr: ['review', 'comment', 'merge', 'close', 'edit', 'create', 'ready', 'reopen', 'checkout'],
      issue: ['comment', 'create', 'edit', 'close'],
      repo: ['create', 'delete', 'edit', 'fork'],
      release: ['create', 'delete', 'edit']
    };
    if (writes[area]?.includes(action)) return deny(`run gh ${area} ${action}`);
    if (
      area === 'api' &&
      n.args.some(
        (x, i) =>
          (/^(-X|--method)$/.test(x) && !/^get$/i.test(n.args[i + 1] || '')) ||
          /^(-f|-F|--field|--raw-field|--input)$/.test(x)
      )
    ) {
      return deny('write to the GitHub API');
    }
  }
  if (
    ['npm', 'pnpm', 'yarn', 'bun'].includes(n.name) &&
    /^(i|install|add|ci|uninstall|remove|rm|update|up|upgrade)$/.test(n.args[0] || '')
  ) {
    return deny(`run ${n.name} ${n.args[0]}`);
  }
  if (/^(prettier|eslint)$/.test(n.name) && n.args.some((x) => x === '--write' || x === '--fix')) {
    return deny(`run ${n.name} ${n.args.includes('--fix') ? '--fix' : '--write'}`);
  }
  if (n.name === 'sed' && n.args.some((x) => /^-[a-zA-Z]*i/.test(x))) return deny('edit files with sed -i');
  if (FILE_WRITE.has(n.name)) {
    const targets = n.args.filter((x) => !x.startsWith('-') && !/^\/[a-z]$/i.test(x));
    const outside = targets.filter((t) => !underAny(t, roots, ctx.cwd) && !/^(\$null|nul|\/dev\/null)$/i.test(t));
    if (!targets.length || outside.length) return deny(`change ${outside[0] || 'files'} (${n.name})`);
  }
  for (const r of n.redirects) {
    if (
      (r.op === '>' || r.op === '>>') &&
      !/^(\$null|nul|\/dev\/null)$/i.test(r.target) &&
      !underAny(r.target, roots, ctx.cwd)
    ) {
      return deny(`write ${r.target}`);
    }
  }
}

const GH_WRITES = {
  pr: ['review', 'comment', 'merge', 'close', 'edit', 'create', 'ready', 'reopen'],
  issue: ['comment', 'create', 'edit', 'close', 'delete'],
  repo: ['create', 'delete', 'edit', 'fork', 'rename', 'archive'],
  release: ['create', 'delete', 'edit', 'upload'],
  workflow: ['run', 'enable', 'disable'],
  run: ['rerun', 'cancel', 'delete']
};

/** M8: a run started from the dashboard never publishes: no commit, push, merge or rebase, nothing posted to GitHub. */
function checkNoPush(n, ctx, hits) {
  const deny = (what) =>
    hits.push(
      hit(
        'M8',
        'deny',
        `Runs started from the dashboard never ${what}.`,
        'Check the result, then do it yourself in a terminal.'
      )
    );
  if (n.name === 'git') {
    const g = gitParts(n.args, ctx.cwd);
    if (
      [
        'push',
        'commit',
        'merge',
        'rebase',
        'cherry-pick',
        'revert',
        'am',
        'reset',
        'filter-branch',
        'update-ref'
      ].includes(g.sub)
    ) {
      return deny(`run git ${g.sub}`);
    }
    if (
      g.sub === 'tag' &&
      g.args.some((x) => !x.startsWith('-')) &&
      !g.args.includes('-l') &&
      !g.args.includes('--list')
    ) {
      return deny('create a tag');
    }
  }
  if (n.name === 'gh') {
    const [area, action] = n.args;
    if (GH_WRITES[area]?.includes(action)) return deny(`run gh ${area} ${action}`);
    if (
      area === 'api' &&
      n.args.some(
        (x, i) =>
          (/^(-X|--method)$/.test(x) && !/^get$/i.test(n.args[i + 1] || '')) ||
          /^--method=(?!get$)/i.test(x) ||
          /^-X(?!get$)\w+$/i.test(x) ||
          /^(-f|-F|--field|--raw-field|--input)$/.test(x)
      )
    ) {
      return deny('write to the GitHub API');
    }
  }
  if (
    n.name === 'node' &&
    n.args.some((x) => /post-review-comments\.mjs$/.test(fwd(x))) &&
    !n.args.includes('--dry-run')
  ) {
    return deny('post review comments on GitHub (--dry-run is fine)');
  }
}

const GUARD_FILES =
  /(^|\/)\.ai-kit\/(guardrails\.json|hooks\/guardrails[^/]*)$|(^|\/)\.claude\/settings(\.local)?\.json$|(^|\/)\.cursor\/hooks\.json$/i;

function checkTamper(n, ctx, hits) {
  if (
    n.name === 'node' &&
    n.args.some((x) => /(^|[/\\])install\.mjs$/.test(x)) &&
    n.args.some((x) => x === '--no-guardrails' || x === '--uninstall')
  ) {
    hits.push(
      hit(
        'M7',
        'ask',
        'Turning the guardrails off (install.mjs --no-guardrails / --uninstall).',
        'Only a person should switch guardrails off.'
      )
    );
  }
  if (!FILE_WRITE.has(n.name) && !ECHOES.has(n.name) && n.name !== 'sed' && !n.redirects.length) return;
  const all = [...n.args, ...n.redirects.filter((r) => r.op !== '<').map((r) => r.target)];
  const t = all.find((x) => GUARD_FILES.test(fwd(path.resolve(ctx.cwd || '.', x.replace(/^~/, os.homedir())))));
  if (
    t &&
    (FILE_WRITE.has(n.name) ||
      n.redirects.some((r) => r.target === t) ||
      (n.name === 'sed' && n.args.some((x) => /^-[a-zA-Z]*i/.test(x))) ||
      ['set-content', 'sc', 'add-content', 'ac', 'out-file'].includes(n.name))
  ) {
    hits.push(
      hit(
        'M7',
        'ask',
        `Changing the guardrail or editor settings file ${t}.`,
        'Only change guardrails on purpose (node install.mjs --no-guardrails removes them).'
      )
    );
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Token rules (T1–T3): stop reads that put a lot of text into the chat for little value. Each block says what to
// do instead (a line range, Grep, the review brief). Reading part of a file is never blocked.
// ---------------------------------------------------------------------------------------------------------------

const NO_TEXT = /\.(png|jpe?g|gif|webp|bmp|ico|pdf|ipynb|zip|gz|tgz|7z|woff2?|ttf|eot|mp4|webm|mov|mp3|wav)$/i;
const LOCKFILE =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.ya?ml|bun\.lockb?|composer\.lock|Gemfile\.lock|Cargo\.lock|poetry\.lock|Pipfile\.lock|go\.sum|packages\.lock\.json)$/i;
const GENERATED =
  /\.(min\.(js|css)|map)$|(^|\/)(node_modules|dist|build|out|coverage|\.next|\.nuxt|playwright-report|blob-report|test-results|allure-results|allure-report)\//i;
// Code-review kit artefacts: the scan JSON and diff have a review brief beside them.
const REVIEW_ARTEFACT = /(^|\/)[^/]*-scan\.(json|diff)$/i;
const BRIEF = /-brief\.md$/i;
// Whole-file shell readers (head / tail / Select-Object -First read only part).
const WHOLE_READERS = new Set(['cat', 'type', 'bat', 'batcat', 'more', 'less', 'gc', 'get-content', 'nl', 'tac']);
const PART_FLAGS = /^-(totalcount|head|tail|first|last|n)$|^-\d+$|^--lines/i;
const LIMITED_PIPE =
  /\|\s*(head|tail|select-object|grep|egrep|rg|findstr|select-string|sls|wc|sed|awk|jq|measure-object|sort|uniq|cut|out-null)\b/i;

/** Lines in a text file, or 0 when it is small, missing or not text. Cheap: size first. */
export function fileLines(abs, minBytes = 50_000) {
  try {
    const st = fs.statSync(abs);
    if (!st.isFile() || st.size < minBytes || NO_TEXT.test(abs)) return 0;
    if (st.size > 40_000_000) return Infinity;
    const buf = fs.readFileSync(abs);
    let n = 1;
    for (let i = 0; i < buf.length; i++) if (buf[i] === 10) n++;
    return n;
  } catch {
    return 0;
  }
}

/** Why reading this whole file wastes tokens, or null. */
export function wastefulWholeRead(file, ctx) {
  const rel = fwd(file);
  if (!rel || BRIEF.test(rel) || NO_TEXT.test(rel)) return null;
  if (LOCKFILE.test(rel)) {
    return {
      rule: 'T2',
      reason: `${rel} is a lockfile (thousands of generated lines).`,
      fix: 'Grep it for the package you need, or read package.json.'
    };
  }
  if (REVIEW_ARTEFACT.test(rel)) {
    return {
      rule: 'T2',
      reason: `${rel} is a raw review artefact (often 100+ KB).`,
      fix: 'Read the review brief beside it (<scan>-brief.md); for other diff lines run review-slices.mjs --show <path>:<from>-<to>.'
    };
  }
  if (GENERATED.test(`/${rel}`)) {
    return {
      rule: 'T2',
      reason: `${rel} is generated or vendored output.`,
      fix: 'Read the source file instead, or Grep for the symbol.'
    };
  }
  const max = Number(ctx.cfg.largeFileLines) || 1500;
  const lines = fileLines(path.resolve(ctx.cwd || '.', file));
  if (lines > max) {
    return {
      rule: 'T1',
      reason: `${rel} has ${lines === Infinity ? 'millions of' : lines} lines; reading it whole costs a lot of tokens.`,
      fix: `Grep for the symbol, then Read with offset/limit (up to ${max} lines at a time).`
    };
  }
  return null;
}

function checkTokenCommand(n, ctx, hits) {
  if (WHOLE_READERS.has(n.name) && !LIMITED_PIPE.test(ctx.text || '')) {
    const partial = n.args.some((a) => PART_FLAGS.test(a));
    if (!partial) {
      for (const a of n.args.filter((x) => !x.startsWith('-'))) {
        const w = wastefulWholeRead(a, ctx);
        if (w) {
          hits.push(hit(w.rule, 'deny', w.reason, w.fix));
          return;
        }
      }
    }
  }
  // T3: the whole PR diff on stdout (it is cut off at the tool's output limit and still costs thousands of tokens).
  if (n.name === 'gh' && n.args[0] === 'pr' && n.args[1] === 'diff') {
    const narrowed =
      n.args.includes('--name-only') ||
      n.redirects.some((r) => r.op === '>' || r.op === '>>') ||
      LIMITED_PIPE.test(ctx.text || '');
    if (!narrowed) {
      hits.push(
        hit(
          'T3',
          'deny',
          'gh pr diff prints the whole PR diff into the chat.',
          'Run the code-review scan with --json-out and read its <scan>-brief.md; use gh pr diff --name-only, or save it to a file and use review-slices.mjs --show <path>:<from>-<to>.'
        )
      );
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------------------------------------------

/** All hits for one shell command line. */
/**
 * Your own guardrails: "customRules" in ~/.ai-kit/guardrails.json, each
 *   { "id": "U1", "title": "…", "on": "command" | "file", "match": "<regular expression>", "level": "deny" | "ask",
 *     "reason": "…", "fix": "…", "tools": "write" | "read" | "any" (files only) }
 * A broken pattern is skipped, never fatal. They only ever add blocks or questions.
 */
export function customHits(cfg, on, value, tool = '') {
  const out = [];
  for (const r of Array.isArray(cfg?.customRules) ? cfg.customRules : []) {
    if (!r || r.on !== on || !r.match || r.enabled === false) continue;
    let re;
    try {
      re = new RegExp(String(r.match), 'i');
    } catch {
      continue;
    }
    if (on === 'file') {
      const writes = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool);
      if (r.tools === 'write' && !writes) continue;
      if (r.tools === 'read' && writes) continue;
    }
    if (re.test(String(value || ''))) {
      out.push(
        hit(
          String(r.id || 'U'),
          r.level === 'ask' ? 'ask' : 'deny',
          `${r.title ? `${r.title}: ` : ''}${r.reason || 'blocked by your own guardrail'}`,
          r.fix || ''
        )
      );
    }
  }
  return out;
}

export function checkCommand(command, ctx, depth = 0) {
  const hits = depth === 0 ? customHits(ctx.cfg, 'command', command) : [];
  const text = String(command || '');
  const segs = parseShell(text);
  const skipHooksEnv =
    /\$env:(HUSKY\s*=\s*['"]?0|SKIP_REVIEW_HOOK\s*=\s*['"]?1)|\b(export|set)\s+(HUSKY=0|SKIP_REVIEW_HOOK=1)\b/i.test(
      text
    );
  const c = { ...ctx, text: ctx.text || text, skipHooksEnv: ctx.skipHooksEnv || skipHooksEnv };
  for (const seg of segs) {
    const n = normalize(seg);
    if (!n.name) continue;
    // Recurse into shell wrappers and command substitution.
    const flags = SHELLS[n.name];
    if (flags && depth < 3) {
      const i = n.args.findIndex((a) => flags.includes(a) || flags.includes(a.toLowerCase()));
      if (i !== -1) hits.push(...checkCommand(n.args.slice(i + 1).join(' '), c, depth + 1));
      if (n.args.some((a) => /^-(e|enc|encodedcommand)$/i.test(a))) {
        hits.push(
          hit('M7', 'ask', 'An encoded PowerShell command cannot be checked.', 'Run the plain command instead.')
        );
      }
    }
    if (depth < 3) {
      for (const w of n.words) {
        let k = w.indexOf('$(');
        while (k !== -1) {
          let d = 1;
          let j = k + 2;
          while (j < w.length && d) {
            if (w[j] === '(') d++;
            else if (w[j] === ')') d--;
            j++;
          }
          hits.push(...checkCommand(w.slice(k + 2, j - 1), c, depth + 1));
          k = w.indexOf('$(', j);
        }
      }
    }
    if (n.name === 'git') checkGit(n, c, hits);
    if (n.name === 'gh' && n.args[0] === 'pr' && n.args[1] === 'merge') {
      hits.push(hit('R1', 'ask', 'gh pr merge changes the base branch.', "Merging is the reviewer's call; confirm."));
    }
    checkSecretRead(n, c, hits);
    checkProduction(n, c, hits);
    checkRecursiveDelete(n, c, hits);
    checkTamper(n, c, hits);
    checkTokenCommand(n, c, hits);
    if (c.reviewAgent || c.readOnly) checkReviewAgent(n, c, hits);
    if (c.noPush) checkNoPush(n, c, hits);
  }
  return hits;
}

/** All hits for one file tool call (Read, Edit, Write, Grep, NotebookEdit, WebFetch). */
export function checkFileTool(tool, input, ctx) {
  const t = String(tool || '');
  const file = input.file_path || input.notebook_path || input.path || '';
  const hits = customHits(ctx.cfg, 'file', fwd(file), t);
  if (t === 'WebFetch') {
    const h = hostOf(input.url);
    if (h && hostKind(h, ctx.cfg, ctx.env) === 'prod') {
      hits.push(hit('M5', 'deny', `Fetching a production page (${h}).`, 'Use stage or a public docs page.'));
    }
    return hits;
  }
  const reads = t === 'Read' || t === 'Grep';
  const target = t === 'Grep' ? [file, input.glob].filter(Boolean) : [file];
  if (reads && target.some((p) => isSecretPath(p))) {
    hits.push(
      hit(
        'M3',
        'deny',
        `Reading the secret file ${fwd(target.find((p) => isSecretPath(p)))} would put credentials in the chat.`,
        'Check variable names with /doctor; values stay local.'
      )
    );
  }
  // T1/T2: a whole-file Read (no limit) of a huge, generated or raw review file.
  if (t === 'Read' && file && (input.limit === null || input.limit === undefined) && !input.pages) {
    const w = wastefulWholeRead(file, ctx);
    if (w) hits.push(hit(w.rule, 'deny', w.reason, w.fix));
  }
  const writes = ['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(t);
  if (writes && isSecretPath(file)) {
    hits.push(hit('M3', 'ask', `Writing the secret file ${fwd(file)}.`, 'Confirm you want this file changed.'));
  }
  if (writes && GUARD_FILES.test(fwd(path.resolve(ctx.cwd || '.', file)))) {
    hits.push(
      hit(
        'M7',
        'ask',
        `Changing the guardrail or editor settings file ${fwd(file)}.`,
        'Only change guardrails on purpose.'
      )
    );
  }
  if (writes && ctx.reviewAgent && !underAny(file, reviewWriteRoots(ctx), ctx.cwd)) {
    hits.push(
      hit(
        'M6',
        'deny',
        `The read-only review agent tried to edit ${fwd(file)}.`,
        'Reviews report only; the author fixes the code.'
      )
    );
  } else if (writes && ctx.readOnly && !underAny(file, reviewWriteRoots(ctx), ctx.cwd)) {
    hits.push(
      hit(
        'M8',
        'deny',
        `This read-only dashboard run tried to edit ${fwd(file)}.`,
        'Tick "Let Claude edit files" for the run if you want changes, or make them yourself.'
      )
    );
  }
  return hits;
}

/** Turn hits into one decision, honouring the per-rule level (deny | ask | off). */
export function decide(hits, cfg) {
  const levels = cfg.rules || {};
  const live = hits
    .map((h) => {
      const set = levels[h.rule];
      if (set === 'off') return null;
      // The config can soften deny to ask, never harden ask-only findings (e.g. a password literal) to deny.
      const level = h.level === 'deny' && set === 'ask' ? 'ask' : h.level;
      return { ...h, level };
    })
    .filter(Boolean);
  const deny = live.filter((h) => h.level === 'deny');
  const ask = live.filter((h) => h.level === 'ask');
  if (deny.length) return { decision: 'deny', hits: deny };
  if (ask.length) return { decision: 'ask', hits: ask };
  return { decision: 'none', hits: [] };
}

export function evaluate(input, env = process.env) {
  const cfg = loadConfig(env);
  const cwd = input.cwd || process.cwd();
  const reviewAgents = (cfg.reviewAgents || []).map((a) => String(a).toLowerCase());
  const ctx = {
    cfg,
    env,
    cwd,
    scratch: input.scratchpad_dir || null,
    reviewAgent: Boolean(input.agent_type && reviewAgents.includes(String(input.agent_type).toLowerCase())),
    readOnly: env.AI_KIT_READ_ONLY === '1',
    noPush: env.AI_KIT_NO_PUSH === '1',
    writeRoots: String(env.AI_KIT_WRITE_ROOTS || '')
      .split(path.delimiter)
      .filter(Boolean)
  };
  const tool = input.tool_name || (input.hook_event_name === 'beforeReadFile' ? 'Read' : 'Bash');
  const ti = input.tool_input || input;
  const hits =
    ['Bash', 'PowerShell'].includes(tool) || input.hook_event_name === 'beforeShellExecution'
      ? checkCommand(ti.command || input.command || '', ctx)
      : checkFileTool(tool, ti, ctx);
  return { tool, ...decide(hits, cfg) };
}

export function message(result) {
  const lines = result.hits.map((h) =>
    `[ai-kit guardrail ${h.rule}${RULE_TITLES[h.rule] ? ` · ${RULE_TITLES[h.rule]}` : ''}] ${h.reason} ${h.fix || ''}`.trim()
  );
  return lines.join('\n');
}

function audit(input, result, host, env) {
  try {
    const file = env.AI_KIT_GUARDRAILS_LOG || path.join(env.AI_KIT_HOME || AI_HOME, 'guardrails-audit.jsonl');
    const ti = input.tool_input || input;
    const entry = {
      time: new Date().toISOString(),
      host,
      decision: result.decision,
      rules: [...new Set(result.hits.map((h) => h.rule))],
      tool: result.tool,
      agent: input.agent_type || null,
      cwd: fwd(input.cwd || ''),
      target: redactLine(ti.command || ti.file_path || ti.notebook_path || ti.path || ti.url || '', 240),
      reason: result.hits
        .map((h) => h.reason)
        .join(' | ')
        .slice(0, 400)
    };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
  } catch {
    /* the audit log never breaks a tool call */
  }
}

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function main() {
  const argv = process.argv.slice(2);
  const host = argv.includes('--host') ? argv[argv.indexOf('--host') + 1] : 'claude';
  if (argv.includes('--check')) {
    const cmd = argv[argv.indexOf('--check') + 1] || '';
    const cwd = argv.includes('--cwd') ? argv[argv.indexOf('--cwd') + 1] : process.cwd();
    const agent = argv.includes('--agent') ? argv[argv.indexOf('--agent') + 1] : undefined;
    const r = evaluate({ tool_name: 'Bash', tool_input: { command: cmd }, cwd, agent_type: agent });
    console.log(`${r.decision}${r.hits.length ? `\n${message(r)}` : ''}`);
    process.exit(r.decision === 'deny' ? 2 : 0);
  }
  let input;
  try {
    input = JSON.parse(readStdin() || '{}');
  } catch {
    process.exit(0); // not a hook call we understand: stay out of the way
  }
  let result;
  try {
    result = evaluate(input);
  } catch (e) {
    process.stderr.write(`ai-kit guardrails: internal error, not enforced for this call (${e.message})\n`);
    process.exit(0);
  }
  // No opinion: print nothing, so the editor's own permission flow decides (never answer "allow").
  if (result.decision === 'none') process.exit(0);
  audit(input, result, host, process.env);
  const text = message(result);
  if (host === 'cursor') {
    const permission = result.decision;
    process.stdout.write(
      JSON.stringify({ permission, userMessage: text, agentMessage: text, user_message: text, agent_message: text })
    );
  } else {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: result.decision,
          permissionDecisionReason: text
        }
      })
    );
  }
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
