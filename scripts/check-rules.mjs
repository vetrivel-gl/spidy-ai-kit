#!/usr/bin/env node
/**
 * Mechanical test automation rule checks on changed files. Run BEFORE and AFTER a model writes code; the step fails when a
 * banned pattern is introduced. Read-only, no network, snippets are redacted. Rule ids: C-* core, U-* UI, A-* API
 * (see rules/*.md). Heuristic scanner: `blocker` = banned pattern, `review` = a person confirms.
 *
 *   node scripts/check-rules.mjs [--repo <path>] [--files a.ts,b.ts | --staged] [--kind ui|api|generic|auto]
 *        [--baseline <file> [--before | --after]] [--strict] [--json] [--max-findings 150]
 *
 * Baseline: `--before --baseline f.json` records the current findings; `--after --baseline f.json` reports only NEW
 * findings (line moves are tolerated). Exit: 0 clean (or only review findings) · 1 blocker found (--strict: any) ·
 * 2 usage/path error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isMain, parseArgs, usageError } from './lib/args.mjs';
import { redactLine } from './lib/redact.mjs';
import {
  changedFiles,
  defaultBase,
  detectKind,
  exists,
  gitRoot,
  isCodeFile,
  isDir,
  norm,
  readText,
  walk
} from './lib/repo.mjs';
import { findCalls, lineIndex, maskSource, matchBracket } from './lib/scan.mjs';

const USAGE =
  'usage: check-rules.mjs [--repo <path>] [--files a,b | --staged] [--kind ui|api|generic|auto] ' +
  '[--baseline <file> [--before|--after]] [--strict] [--json] [--max-findings <n>]';
const LIMITS = { files: 400, perFile: 25, findings: 150 };

const isSpec = (r) => /\.(spec|test)\.[cm]?[jt]sx?$/.test(r);
const isPage = (r) => /(^|\/)pages\//.test(r) && !isSpec(r);
const isHelper = (r) => /(^|\/)helpers\//.test(r) || /(^|\/)src\/modules\/[^/]+\/helper\.[cm]?[jt]s$/.test(r);
const isEnvModule = (r) =>
  /(^|\/)(utils|config|src\/config)\/env(-[\w-]+)?\.[cm]?[jt]s$/.test(r) || /(^|\/)env\.[cm]?[jt]s$/.test(r);
const isConfigish = (r) =>
  /(^|\/)scripts\//.test(r) ||
  /\.config\.[cm]?[jt]s$/.test(r) ||
  /global-(setup|teardown)\./.test(r) ||
  /\.setup\.[cm]?[jt]s$/.test(r) ||
  /(^|\/)\.github\//.test(r);
const isTestScoped = (r) => isSpec(r) || isPage(r) || isHelper(r) || /(^|\/)(tests?|specs?|e2e)\//.test(r);
const isApiSpec = (r) => isSpec(r) && /(^|\/)tests\//.test(r);
const isSettings = (r) => /(^|\/)tests\/settings\//.test(r);
const SKIP_PATH = /(^|\/)(node_modules|dist|build|coverage|code-review|\.cursor|\.claude)\//;

const FORBIDDEN_PATHS = [
  [/(^|\/)\.env(\.(?!example$)[\w.-]+)?$/, 'secret file committed (.env)'],
  [/(^|\/)auth\/[^/]+\.json$/, 'storage-state file committed (auth/*.json)'],
  [/(^|\/)(stlc-evidence|playwright-report|test-results|allure-results)\//, 'evidence/report output committed']
];

const ENV_ALLOWED = /process\.env\.(CI|NODE_ENV|DEBUG|PWDEBUG|HOME|USERPROFILE|PATH)\b/;

/** Per-file context shared by the checks. */
function makeCtx(rel, text, repo) {
  const { code, blank } = maskSource(text);
  return { rel, text, code, blank, lineOf: lineIndex(text), kind: repo.kind, repo, lines: text.split('\n') };
}

function checkFile(ctx) {
  const { rel, code, blank, lineOf, kind, repo } = ctx;
  const out = [];
  const add = (rule, severity, idx, message) => out.push({ rule, severity, line: lineOf(idx), message });
  const ui = kind === 'ui';
  const api = kind === 'api';

  // C-2.1 sleeps
  for (const m of code.matchAll(/\bwaitForTimeout\s*\(/g)) {
    add('C-2.1', 'blocker', m.index, 'waitForTimeout: wait on a state, URL or response');
  }
  for (const m of code.matchAll(/\bpage\.pause\s*\(/g)) add('C-2.1', 'blocker', m.index, 'page.pause() left in code');
  for (const m of code.matchAll(/new Promise\s*\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*setTimeout\s*\(\s*\1\b/g)) {
    add('C-2.1', 'blocker', m.index, 'setTimeout used as a sleep');
  }
  if (isTestScoped(rel) && !isConfigish(rel)) {
    for (const m of code.matchAll(/(?<![.\w$])setTimeout\s*\(/g)) {
      if (!out.some((f) => f.line === lineOf(m.index) && f.rule === 'C-2.1')) {
        add('C-2.1', 'review', m.index, 'setTimeout in test code: confirm it is not a sleep');
      }
    }
  }

  // C-1.1 tautologies
  const taut = [
    /\bexpect\s*\(\s*true\s*\)\s*\.\s*(?:toBe\(\s*true\s*\)|toBeTruthy\(\s*\))/g,
    /\bexpect\s*\([^;\n]*\|\|\s*true\s*\)/g,
    /\.length\s*\)\s*\.\s*toBeGreaterThanOrEqual\s*\(\s*0\s*\)/g,
    /\bassert\.(?:ok|isTrue)\s*\(\s*true\s*\)/g
  ];
  for (const re of taut) {
    for (const m of code.matchAll(re)) add('C-1.1', 'blocker', m.index, 'assertion that cannot fail');
  }

  // C-1.2 conditional assert
  for (const m of blank.matchAll(/\bif\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(blank, open);
    if (close === -1) continue;
    const cond = code.slice(open + 1, close);
    if (!/\.(?:isVisible|isEnabled|isChecked|isDisabled|isHidden|isEditable)\s*\(|\.count\s*\(\s*\)/.test(cond)) {
      continue;
    }
    let p = close + 1;
    while (/\s/.test(blank[p] || '')) p++;
    let body;
    let end;
    if (blank[p] === '{') {
      end = matchBracket(blank, p);
      body = end === -1 ? '' : code.slice(p, end + 1);
    } else {
      end = blank.indexOf(';', p);
      body = end === -1 ? '' : code.slice(p, end + 1);
    }
    if (!/\bexpect\w*\s*[.(]|\bassert\w*\s*[.(]/.test(body)) continue;
    const after = blank.slice(end + 1).match(/^\s*else\b/);
    if (after) {
      let q = end + 1 + after[0].length;
      while (/\s/.test(blank[q] || '')) q++;
      const eEnd = blank[q] === '{' ? matchBracket(blank, q) : blank.indexOf(';', q);
      if (eEnd !== -1 && /\bthrow\b|\bfail\s*\(|\bexpect\w*\s*[.(]|\bassert\w*\s*[.(]/.test(code.slice(q, eEnd + 1))) {
        continue;
      }
    }
    add('C-1.2', 'blocker', m.index, 'assertion only runs when a condition holds: passes when the control is missing');
  }

  // U-8.2 required control skipped silently
  for (const m of code.matchAll(
    /if\s*\(\s*!\s*\(\s*await\s+[^)]*?\.isVisible\s*\([^)]*\)\s*\.catch\s*\(\s*\(\s*\)\s*=>\s*false\s*\)\s*\)\s*\)\s*(?:\{\s*)?return\b/g
  )) {
    if (ui) add('U-8.2', 'blocker', m.index, 'required control: wait for it or throw, never return silently');
    else if (!api) add('C-1.2', 'review', m.index, 'silent return when a control is missing');
  }

  // C-3.1 fallbacks / env outside the env module
  const fallbackLines = new Set();
  for (const m of code.matchAll(
    /process\.env(?:\.[A-Za-z_]\w*|\[\s*(['"`])[^'"`\]]+\1\s*\])\s*(?:\|\||\?\?)\s*(['"`])/g
  )) {
    fallbackLines.add(lineOf(m.index));
    const soft = isEnvModule(rel) || isConfigish(rel);
    add(
      'C-3.1',
      soft ? 'review' : 'blocker',
      m.index,
      soft
        ? 'string fallback for an env value: never for a secret'
        : "process.env.X || 'fallback': a missing value must throw"
    );
  }
  if (isTestScoped(rel) && !isEnvModule(rel) && !isConfigish(rel)) {
    for (const m of code.matchAll(/\bprocess\.env\b/g)) {
      const line = lineOf(m.index);
      if (fallbackLines.has(line) || ENV_ALLOWED.test(code.slice(m.index, m.index + 40))) continue;
      const rule = ui ? 'U-4.1' : api ? 'A-5.3' : 'C-3.2';
      add(
        rule,
        ui || api ? 'blocker' : 'review',
        m.index,
        'process.env read outside the env module: read it through env'
      );
    }
  }
  if (ui) {
    for (const m of code.matchAll(/localStorage\.setItem\s*\(\s*(['"`])k1\1/g)) {
      add('U-10.2', 'blocker', m.index, 'raw k1 write: sign in through LoginPage so the app encrypts it');
    }
  }

  // C-6.3 .only
  for (const m of code.matchAll(/\b(?:test|it|describe|test\.describe(?:\.\w+)?)\.only\s*\(/g)) {
    add('C-6.3', 'blocker', m.index, '.only left in code');
  }

  // C-5.1 skip / fixme hiding a failure
  for (const m of blank.matchAll(/\btest\.(?:describe\.)?(skip|fixme)\s*\(/g)) {
    const snippet = code.slice(m.index, m.index + 240);
    if (api) {
      if (/allowWrites|pending\b|credential|missing/i.test(snippet)) continue;
      add(
        'C-5.1',
        'review',
        m.index,
        `test.${m[1]} outside the sanctioned API cases (writes gate, pending route, missing credentials)`
      );
    } else {
      add(
        'C-5.1',
        'blocker',
        m.index,
        `test.${m[1]} hides a missing role/control/data: throw a clear error or record the product mismatch`
      );
    }
  }
  for (const m of code.matchAll(/\btest\.fail\s*\(/g)) {
    if (api && isApiSpec(rel)) {
      add('A-3.5', 'blocker', m.index, 'test.fail marks a known defect in a spec: use known-defects.ts');
    } else add('C-5.2', 'review', m.index, 'test.fail: record the mismatch and let the test fail');
  }

  // C-3.5 RegExp escaping
  for (const m of code.matchAll(/\.replace\(\s*\/\\\/\/g\s*,\s*(['"`])\\\\\/\1\s*\)/g)) {
    add('C-3.5', 'blocker', m.index, 'partial RegExp escape: escape every metacharacter');
  }
  const dynRegExp = [];
  for (const c of findCalls(blank, /\bnew\s+RegExp\s*\(/)) {
    const inner = code.slice(c.open + 1, c.close);
    if (/^\s*(['"])(?:(?!\1)[^\\\n])*\1\s*(,|$)/.test(inner) || /^\s*`[^`$]*`\s*(,|$)/.test(inner)) continue;
    const near = code.slice(Math.max(0, c.index - 500), c.close);
    if (/escape\w*|seedRegex|\\\\\$&/i.test(near)) continue;
    dynRegExp.push(c.index);
  }
  if (dynRegExp.length) {
    const more = dynRegExp.length > 1 ? ` (+${dynRegExp.length - 1} more in this file)` : '';
    add('C-3.5', 'review', dynRegExp[0], `RegExp built from a variable${more}: confirm every metacharacter is escaped`);
  }

  // C-4.6 interception without cleanup
  const route = code.match(/\bpage\.route\s*\(/);
  if (route && isTestScoped(rel) && !/unroute|withBlockedUrl|finally/.test(code)) {
    add('C-4.6', 'review', route.index, 'page.route without unroute / withBlockedUrl / finally');
  }

  // spec-level: tests with no assertion, API spec shape
  if (isSpec(rel)) {
    for (const c of findCalls(blank, /(?<![.\w$])(?:test|it)\s*\(/)) {
      if (!/^\s*['"`]/.test(c.header) && !api) continue;
      const body = code.slice(c.open, c.close);
      if (/\btest\.(?:skip|fixme)\s*\(\s*true/.test(body)) continue;
      if (api) {
        if (!/\bassert\s*\./.test(body)) add('A-2.7', 'blocker', c.index, 'test with no assert.* call');
        if (isApiSpec(rel) && !/\btcMeta\s*\(/.test(c.header)) {
          add('A-7.2', 'blocker', c.index, 'test without tcMeta({ id, endpoint, tags })');
        }
      } else if (!/\bexpect\w*\s*[.(]|\bassert\w*\s*[.(]|\bok\s*\(/.test(body)) {
        add('C-1.1', 'review', c.index, 'test with no visible assertion: confirm it asserts an outcome');
      }
    }
  }
  if (api && isApiSpec(rel)) {
    for (const c of findCalls(blank, /\btest\.describe\s*\(/)) {
      if (!/\bsuiteMeta\s*\(/.test(c.header)) {
        add('A-7.1', 'blocker', c.index, 'test.describe without suiteMeta(Modules.x, ...)');
      }
    }
    const raw = code.match(/(?<![.\w$])expect\s*[.(]/);
    if (raw) add('A-2.1', 'blocker', raw.index, 'raw expect in an API spec: use assert.*');
    for (const m of code.matchAll(/\bconsole\.(?:log|info|warn|error|debug)\s*\(|\blogger\s*\./g)) {
      add('A-7.6', 'blocker', m.index, 'specs never call console or logger (the _testLog fixture owns the log)');
    }
    for (const m of code.matchAll(
      /\b(?:get|post|put|patch|delete|request|call)\s*\(\s*(['"`])\/[A-Za-z0-9_\-./{}$]+/g
    )) {
      add('A-1.7', 'blocker', m.index, 'literal path in a spec: use the module endpoints constants');
    }
    for (const m of code.matchAll(/known[-_ ]?defect|@known\b/gi)) {
      if (/^\s*import\b/.test(ctx.lines[lineOf(m.index) - 1])) continue;
      add('A-3.5', 'blocker', m.index, 'known defect referenced in a spec: it belongs in known-defects.ts only');
    }
  }
  if (api) {
    for (const re of [
      /async\s*\(\s*\{[^})]*\b(?:request|playwright)\b[^}]*\}\s*[,)]/g,
      /import\s*\{[^}]*\brequest\b[^}]*\}\s*from\s*['"]@playwright\/test['"]/g,
      /\brequest\.newContext\s*\(|\bplaywright\.request\b/g
    ]) {
      for (const m of code.matchAll(re)) {
        add(
          'A-5.3',
          'blocker',
          m.index,
          'Playwright request fixture records headers: call through the framework clients'
        );
      }
    }
  }

  // UI specifics
  if (ui) {
    if (isPage(rel)) {
      const asserts = [...code.matchAll(/\bexpect\s*[.(]|import\s*\{[^}]*\bexpect\b[^}]*\}/g)];
      if (asserts.length) {
        const more = asserts.length > 1 ? ` (${asserts.length} uses in this file)` : '';
        add(
          'U-8.1',
          'blocker',
          asserts[0].index,
          `page objects never assert${more}: return a Locator and assert in the spec`
        );
      }
    }
    if (isSettings(rel) && isSpec(rel)) {
      for (const m of code.matchAll(/\bconsole\.(?:log|info|warn|error|debug)\s*\(|\blogger\s*\./g)) {
        add('U-2.1', 'blocker', m.index, 'use step / ok / testData from tests/settings/log.ts');
      }
      for (const m of code.matchAll(/from\s+(['"])(?:\.\.\/)+utils\/fixtures\1/g)) {
        add('U-2.2', 'blocker', m.index, "import test from './fixtures' so settingsLog runs");
      }
    }
    if (isSettings(rel) && (isSpec(rel) || isHelper(rel)) && !/notifications\.[jt]s$/.test(rel)) {
      for (const m of code.matchAll(/\.ant-notification\b/g)) {
        add('U-2.6', 'blocker', m.index, 'toasts go through helpers/notifications.ts');
      }
    }
    if (isSettings(rel) && isSpec(rel)) {
      for (const m of code.matchAll(
        /import\s*\{[^}]*\b(?:adminBenchmark|adminCountryNotes|adminObservation|adminEmailTemplate)\b[^}]*\}\s*from\s*['"][^'"]*elements\/admin['"]/g
      )) {
        add('U-6.2', 'review', m.index, 'settings spec imports admin DOM tokens: API regexes only');
      }
      for (const m of code.matchAll(/\.(?:first|nth)\s*\(/g)) {
        const ln = lineOf(m.index);
        if (/\/\/|\/\*/.test(ctx.lines[ln - 1] || '') || /\/\/|\*\//.test(ctx.lines[ln - 2] || '')) continue;
        add('U-3.7', 'review', m.index, 'unexplained .first()/.nth(): scope by country/text/row key or comment why');
      }
    }
    if (
      repo.migratedDirs.some((d) => rel.startsWith(`${d}/`)) &&
      (isSpec(rel) || isHelper(rel)) &&
      !/emailTable\.[jt]s$/.test(rel)
    ) {
      for (const m of code.matchAll(
        /\b(?:page|[A-Za-z_]*[pP]age|context|popup)\.(?:locator|getByRole|getByText|getByLabel|getByTestId|getByPlaceholder)\s*\(/g
      )) {
        add(
          'U-5.6',
          'blocker',
          m.index,
          'raw Playwright locator in a migrated module: use <module>UiLocators or a page object'
        );
      }
    }
    if (isSpec(rel) && repo.seeds.size) {
      let n = 0;
      for (let i = 0; i < ctx.lines.length && n < 5; i++) {
        const l = ctx.lines[i];
        if (/^\s*(import|\/\/|\*)/.test(l)) continue;
        for (const seed of repo.seeds) {
          if (new RegExp(`(['"\`/])${seed}\\1`).test(l)) {
            out.push({
              rule: 'U-7.4',
              severity: 'review',
              line: i + 1,
              message: `literal "${seed}" also lives in utils/test-data: read it from test-data`
            });
            n++;
            break;
          }
        }
      }
    }
  }
  return out;
}

function repoContext(root, kind) {
  let migratedDirs = [];
  const reg = readText(path.join(root, 'scripts', 'locator-modules.mjs'));
  if (reg) migratedDirs = [...new Set([...reg.matchAll(/['"`](tests\/[\w-]+)(?:\/[^'"`]*)?['"`]/g)].map((m) => m[1]))];
  if (!migratedDirs.length && exists(path.join(root, 'locators', 'modernization'))) migratedDirs = ['tests/settings'];
  const seeds = new Set();
  if (kind === 'ui') {
    for (const f of walk(root, 'utils/test-data', { max: 30 })) {
      for (const m of readText(path.join(root, f)).matchAll(/(['"`])([A-Z][a-z]+(?: [A-Z][a-z]+)?)\1/g)) {
        if (
          m[2].length >= 5 &&
          m[2].length <= 30 &&
          !/^(Success|Failed|Error|Warning|Update|Delete|Create|Active|Inactive|Status|Cancel|Submit)$/.test(m[2])
        ) {
          seeds.add(m[2]);
        }
      }
    }
  }
  return { kind, migratedDirs, seeds };
}

const keyOf = (f) => `${f.rule}|${f.file}|${f.snippet.toLowerCase().replace(/\s+/g, ' ')}`;

export function runChecks({ root, files, kind }) {
  const repo = repoContext(root, kind);
  const findings = [];
  const skipped = [];
  const list = files.slice(0, LIMITS.files);
  for (const rel of list) {
    for (const [re, message] of FORBIDDEN_PATHS) {
      if (re.test(rel)) {
        findings.push({ rule: 'C-3.3', severity: 'blocker', file: rel, line: 0, snippet: rel, message });
      }
    }
    if (!isCodeFile(rel) || SKIP_PATH.test(rel) || /\.d\.ts$/.test(rel)) continue;
    const abs = path.join(root, rel);
    if (!exists(abs)) continue;
    const text = readText(abs);
    if (!text) {
      skipped.push(rel);
      continue;
    }
    const ctx = makeCtx(rel, text, repo);
    const seen = new Set();
    let n = 0;
    for (const f of checkFile(ctx)) {
      const dk = `${f.rule}:${f.line}`;
      if (seen.has(dk)) continue;
      seen.add(dk);
      if (n++ >= LIMITS.perFile) break;
      findings.push({ ...f, file: rel, snippet: redactLine(ctx.lines[f.line - 1] || '') });
    }
  }
  findings.sort(
    (a, b) =>
      (a.severity === b.severity ? 0 : a.severity === 'blocker' ? -1 : 1) ||
      a.file.localeCompare(b.file) ||
      a.line - b.line
  );
  return { findings, filesChecked: list.length, filesCut: Math.max(0, files.length - list.length), skipped };
}

/** Multiset diff: only findings not present (by rule + file + snippet) in the baseline. */
export function newFindings(findings, baseline) {
  const counts = new Map();
  for (const k of baseline.keys || []) counts.set(k, (counts.get(k) || 0) + 1);
  return findings.filter((f) => {
    const k = keyOf(f);
    const left = counts.get(k) || 0;
    if (left > 0) {
      counts.set(k, left - 1);
      return false;
    }
    return true;
  });
}

function toRel(root, f) {
  const abs = path.isAbsolute(f) ? f : path.join(root, f);
  return norm(path.relative(root, abs));
}

function main() {
  const { flags, errors } = parseArgs(process.argv.slice(2), {
    bool: ['json', 'staged', 'strict', 'before', 'after', 'help'],
    string: ['repo', 'files', 'kind', 'baseline', 'max-findings']
  });
  if (flags.help) {
    console.log(USAGE);
    return;
  }
  if (flags.before && flags.after) errors.push('use --before or --after, not both');
  if ((flags.before || flags.after) && !flags.baseline) errors.push('--before/--after need --baseline <file>');
  if (flags.kind && !['ui', 'api', 'generic', 'auto'].includes(flags.kind)) {
    errors.push('--kind must be ui, api, generic or auto');
  }
  if (errors.length) {
    process.exitCode = usageError('check-rules', errors, USAGE);
    return;
  }
  const given = path.resolve(flags.repo || process.cwd());
  if (!isDir(given)) {
    process.stderr.write(`check-rules: repo path not found: ${given}\n`);
    process.exitCode = 2;
    return;
  }
  const top = gitRoot(given);
  let root = given;
  if (top && top !== given && detectKind(given).kind === 'generic' && detectKind(top).kind !== 'generic') root = top;
  const kind = !flags.kind || flags.kind === 'auto' ? detectKind(root).kind : flags.kind;
  let files;
  if (flags.files) {
    files = flags.files
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((f) => toRel(root, f));
  } else if (top) {
    const ch = changedFiles(root, flags.staged ? null : defaultBase(root));
    files = flags.staged ? ch.staged : ch.all;
  } else files = [];

  const res = runChecks({ root, files, kind });
  const mode = flags.before
    ? 'record'
    : flags.after
      ? 'compare'
      : flags.baseline
        ? exists(flags.baseline)
          ? 'compare'
          : 'record'
        : 'plain';
  let shown = res.findings;
  let baselineNote = null;
  if (mode === 'record') {
    try {
      fs.mkdirSync(path.dirname(path.resolve(flags.baseline)), { recursive: true });
      fs.writeFileSync(
        flags.baseline,
        JSON.stringify(
          { tool: 'check-rules', kind, recordedAt: new Date().toISOString(), keys: res.findings.map(keyOf) },
          null,
          2
        )
      );
      baselineNote = `baseline recorded: ${res.findings.length} existing finding(s) in ${flags.baseline}`;
    } catch (e) {
      process.stderr.write(`check-rules: cannot write baseline: ${e.message}\n`);
      process.exitCode = 2;
      return;
    }
    shown = [];
  } else if (mode === 'compare') {
    let base;
    try {
      base = JSON.parse(fs.readFileSync(flags.baseline, 'utf8'));
    } catch (e) {
      process.stderr.write(`check-rules: cannot read baseline: ${e.message}\n`);
      process.exitCode = 2;
      return;
    }
    shown = newFindings(res.findings, base);
    baselineNote = `compared with baseline: ${shown.length} NEW of ${res.findings.length} finding(s)`;
  }
  const totals = {
    blocker: shown.filter((f) => f.severity === 'blocker').length,
    review: shown.filter((f) => f.severity === 'review').length
  };
  const max = Number(flags['max-findings']) || LIMITS.findings;
  const result = {
    tool: 'check-rules',
    version: 1,
    root: norm(root),
    kind,
    mode,
    filesChecked: res.filesChecked,
    filesCut: res.filesCut,
    totals,
    findings: shown.slice(0, max),
    truncated: Math.max(0, shown.length - max),
    baseline: baselineNote,
    pass: mode === 'record' ? true : flags.strict ? shown.length === 0 : totals.blocker === 0
  };
  if (flags.json) console.log(JSON.stringify(result, null, 2));
  else {
    console.log(
      `check-rules · kind ${kind} · ${res.filesChecked} file(s)${res.filesCut ? ` (+${res.filesCut} not checked)` : ''} · ${totals.blocker} blocker, ${totals.review} review`
    );
    if (baselineNote) console.log(baselineNote);
    for (const f of result.findings) {
      console.log(
        `${f.severity === 'blocker' ? 'BLOCKER' : 'review '} ${f.rule.padEnd(6)} ${f.file}${f.line ? `:${f.line}` : ''}  ${f.message}${f.snippet ? `\n         > ${f.snippet}` : ''}`
      );
    }
    if (result.truncated) console.log(`… ${result.truncated} more not shown (use --json or --max-findings)`);
    if (!shown.length && mode !== 'record') console.log('no findings');
    if (res.skipped.length) console.log(`skipped (binary/oversized): ${res.skipped.slice(0, 5).join(', ')}`);
  }
  process.exitCode = result.pass ? 0 : 1;
}

if (isMain(import.meta.url)) main();
