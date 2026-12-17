/**
 * Functional-verification rules for UI automation (`--profile functional` in code-review-scan.mjs).
 * Five areas: helper reuse, data cleanup, hardcoded data, UI automation standards, shared configuration
 * (the last one's rules live in shared-config-gates.mjs).
 * Rulebook: cursor/skills/code-review/references/ui-automation-functional.md (rule ids match).
 *
 * Heuristics only — the reviewer (LLM or human) confirms or dismisses every hit.
 */

import fs from 'node:fs';
import path from 'node:path';

export const CATEGORY_LABELS = {
  helpers: 'Helper reuse',
  cleanup: 'Data cleanup',
  'hardcoded-data': 'Hardcoded data',
  standards: 'UI automation standards',
  'shared-config': 'Shared configuration'
};

const TESTS = /(?:^|[/\\])tests[/\\].*\.(?:ts|tsx|js|mjs)$/i;
const SPEC = /\.spec\.(?:ts|tsx|js|mjs)$/i;
const CODE_AREAS = /(?:^|[/\\])(?:tests|pages|fixtures|locators|elements)[/\\].*\.(?:ts|tsx|js|mjs)$/i;
const CODE_AND_UTILS = /(?:^|[/\\])(?:tests|pages|fixtures|locators|elements|utils)[/\\].*\.(?:ts|tsx|js|mjs|json)$/i;
/** Specs that are not themselves about login / auth (those legitimately fill credentials). */
const NON_AUTH_SPEC = /^(?!.*(?:login|logout|auth|password|mfa|session)).*\.spec\.(?:ts|tsx|js|mjs)$/i;
const ANY_TS = /\.(?:ts|tsx|js|mjs|cjs)$/i;
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*)/;
const isComment = (text) => COMMENT_LINE.test(text);

/**
 * Existing standard-scan rules that also run in the functional profile, with their category.
 * @type {Record<string, keyof typeof CATEGORY_LABELS>}
 */
export const FUNCTIONAL_SHARED_RULES = {
  'secret-fallback': 'hardcoded-data',
  'mfa-literal-fallback': 'hardcoded-data',
  'hardcoded-credential': 'hardcoded-data',
  'hardcoded-url': 'hardcoded-data',
  'hardcoded-date-literal': 'hardcoded-data',
  'hardcoded-restore-literal': 'cleanup',
  'git-secret-paths': 'standards',
  'wait-for-timeout': 'standards',
  'expect-in-pages': 'standards',
  'conditional-visibility-assert': 'standards',
  'isVisible-catch-false': 'standards',
  'xpath-locator': 'standards',
  'force-true-click': 'standards',
  'networkidle-sync': 'standards',
  'skip-hide-failure': 'standards',
  'missing-await-pw': 'standards',
  'empty-catch': 'standards',
  'console-debug': 'standards'
};

/**
 * `aggregate: true` = one finding per file (count + line list) instead of one per line, for patterns
 * that repeat many times in a file and share one fix.
 * @type {{ id: string, category: string, severity: string, stacks: string[], test: RegExp, pathTest?: RegExp, skip?: (text: string) => boolean, aggregate?: boolean, hint: string }[]}
 */
export const FUNCTIONAL_RULES = [
  // --- Hardcoded data -------------------------------------------------------
  {
    id: 'hardcoded-email',
    category: 'hardcoded-data',
    severity: 'High',
    stacks: ['playwright'],
    pathTest: CODE_AND_UTILS,
    test: /[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/i,
    // UI placeholders (email@address.com) are labels, not account data.
    skip: (text) => isComment(text) || /@example\.(?:com|org|net)\b|placeholder/i.test(text),
    hint: 'Literal email — accounts come from .env through utils/env.ts (readPersonaAccount / env.*); runtime users from uniqueEmail() / newRuntimeUser().'
  },
  {
    id: 'hardcoded-company',
    category: 'hardcoded-data',
    severity: 'High',
    stacks: ['playwright'],
    pathTest: CODE_AREAS,
    test: new RegExp(
      [
        String.raw`\b(?:company|tenant|reseller|customer|account|org(?:anization)?)(?:_?name)?\s*[:=]\s*(['"\x60])[A-Za-z][^'"\x60$]+\1`,
        String.raw`\b(?:select|switch|search|open|filter|find|choose|pick)(?:To)?Company\w*\s*\(\s*['"\x60][A-Za-z]`,
        String.raw`['"\x60](?:Acme Test|Test Company|Alpha Telecom|COMP-B|SSO Co(?:mpany)?|Empty SSO Co|No VA Co|VP restricted)['"\x60]`
      ].join('|'),
      'i'
    ),
    // [Account gap] / requiredEnv messages name the sheet company next to its QA_COMPANY_* key.
    skip: (text) => isComment(text) || /QA_COMPANY_|\[Account gap\]|process\.env\./.test(text),
    hint: 'Literal company name — read it with readCompanyName(<KEY>) (QA_COMPANY_* in .env) so each environment supplies its own tenant.'
  },
  {
    id: 'hardcoded-user-literal',
    category: 'hardcoded-data',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: CODE_AREAS,
    test: /\b(?:user(?:_?name)?|display_?name|full_?name|first_?name|last_?name)\s*[:=]\s*(['"`])[A-Za-z][^'"`$]+\1/i,
    skip: isComment,
    hint: 'Literal user / persona value — account fields come from .env (QA_<PORTAL>_<PERSONA>_DISPLAY_NAME_<n>); generated users from utils/test-data helpers.'
  },
  {
    id: 'hardcoded-entity-id',
    category: 'hardcoded-data',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: CODE_AREAS,
    test: /\b(?:user|company|role|account|admin|tenant|customer|number|tag|group)_?id\s*[:=]\s*['"`]?\d+/i,
    skip: isComment,
    hint: 'Literal record id — ids differ per environment; resolve at runtime (identity.api, getCompanyIdByName, getRoleIdByName) or use the optional .env override.'
  },
  {
    id: 'hardcoded-phone-number',
    category: 'hardcoded-data',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: CODE_AREAS,
    test: /(['"`])\+?\d[\d ()-]{7,}\d\1/,
    skip: (text) => isComment(text) || /\d{4}-\d{2}-\d{2}/.test(text),
    hint: 'Literal phone number — numbers are protected stage records; keep them in utils/test-data (or .env) and reuse them, never create or delete them.'
  },
  {
    id: 'hardcoded-country-literal',
    category: 'hardcoded-data',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: TESTS,
    test: /(?:\/|['"`])(?:Australia|United Kingdom|United States|Germany|France|India|Canada|Japan|Spain|Italy|Brazil|Mexico|Netherlands|Ireland|Singapore|New Zealand|South Africa)(?:\/i?|['"`])/,
    skip: isComment,
    hint: 'Literal country — use the seed in utils/test-data (e.g. loc.countries.australia) and build RegExps from it.'
  },
  {
    id: 'inline-test-data',
    category: 'hardcoded-data',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: SPEC,
    test: /\.(?:fill|type|pressSequentially)\s*\(\s*(['"`])[^'"`$]{2,}\1|\bselectAntOption\s*\([^)]*,\s*(['"`])[^'"`$]{2,}\2\s*\)/,
    skip: isComment,
    hint: 'Literal input value in a spec — move it to the module data file in utils/test-data/ (or a unique*() generator) so specs stay data-free.'
  },
  {
    id: 'env-read-outside-env-ts',
    category: 'hardcoded-data',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: CODE_AREAS,
    test: /\bprocess\.env\.(?!CI\b|STLC_|PWDEBUG\b|DEBUG\b)[A-Z]/,
    skip: isComment,
    hint: 'Reads process.env directly — read settings through utils/env.ts (env, readPersonaAccount, readCompanyName) so each value has one name and fails fast when missing.'
  },

  // --- Helper reuse ---------------------------------------------------------
  {
    id: 'raw-locator-in-spec',
    category: 'helpers',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: SPEC,
    test: /\b(?:page|rootPage|this\.page)\s*\.\s*(?:locator|getByRole|getByText|getByLabel|getByPlaceholder|getByTestId|getByTitle|getByAltText)\s*\(/,
    skip: isComment,
    aggregate: true,
    hint: 'Locator built in the spec — expose it from the page object / locators file so a UI change is fixed in one place.'
  },
  {
    id: 'inline-login',
    category: 'helpers',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: NON_AUTH_SPEC,
    test: /goto\s*\(\s*['"`][^'"`]*(?:\/login|userlogin)|(?:email|username|password)(?:Input|Field)\w*\)?\s*\.(?:fill|type)\s*\(|getBy(?:Label|Placeholder)\s*\(\s*\/?['"`]?(?:e-?mail|password)/i,
    skip: isComment,
    hint: 'Signs in inside the spec — use the role fixture (adminUser / websiteUser / personas) or LoginPage.loginAs*() so login, MFA and session reuse stay in one helper.'
  },
  {
    id: 'goto-literal-in-spec',
    category: 'helpers',
    severity: 'Low',
    stacks: ['playwright'],
    pathTest: SPEC,
    test: /\.goto\s*\(\s*['"`]\//,
    skip: isComment,
    hint: 'Navigates by a literal path in the spec — call the page object open() so routes live in one place.'
  },
  {
    id: 'helper-in-spec',
    category: 'helpers',
    severity: 'Low',
    stacks: ['playwright'],
    pathTest: SPEC,
    test: /^\s*(?:export\s+)?(?:async\s+)?function\s+\w+\s*\(|^\s*(?:export\s+)?const\s+\w+\s*=\s*(?:async\s*)?\([^)]*\)\s*(?::[^=]+)?=>/,
    aggregate: true,
    hint: 'Helper declared inside a spec — if another spec could use it, move it to pages/, utils/ or the module support file.'
  },

  // --- Data cleanup ---------------------------------------------------------
  {
    id: 'restore-discarded',
    category: 'cleanup',
    severity: 'High',
    stacks: ['playwright'],
    pathTest: TESTS,
    test: /^\s*await\s+(?:set|change|assign|remove|enable|disable)[A-Z]\w*\s*\(\s*\w*[aA]pi\b/,
    hint: 'API helper that changes existing data returns a Restore — this call drops it; use cleanup.add(label, await setX(...)).'
  },
  {
    id: 'static-entity-name',
    category: 'cleanup',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: TESTS,
    test: /(?:\bcreate\w*|\badd\w*|\.fill)\s*\([^)]*(['"`])(?:QA|Test|Auto|Demo)[ _-]?[\w -]*\1/,
    skip: isComment,
    hint: 'Created record uses a fixed name — use a unique generator (e.g. QA_<entity>_${Date.now()}) so reruns and leftovers cannot collide.'
  },
  {
    id: 'download-not-cleaned',
    category: 'cleanup',
    severity: 'Low',
    stacks: ['playwright'],
    pathTest: TESTS,
    test: /\.saveAs\s*\(\s*(?!testInfo\.outputPath|test\.info\(\)\.outputPath)/,
    hint: 'Download saved outside the test output folder — use testInfo.outputPath(...) so Playwright removes it, or delete the file in finally.'
  },

  // --- UI automation standards ----------------------------------------------
  {
    id: 'test-only',
    category: 'standards',
    severity: 'High',
    stacks: ['playwright'],
    pathTest: TESTS,
    test: /\b(?:test|it|describe)(?:\.describe)?\.only\s*\(/,
    hint: 'Focused test left in — the suite runs only this case; remove .only.'
  },
  {
    id: 'page-pause',
    category: 'standards',
    severity: 'High',
    stacks: ['playwright'],
    pathTest: ANY_TS,
    test: /\.pause\s*\(\s*\)/,
    skip: isComment,
    hint: 'page.pause() left in — the run hangs waiting for the inspector.'
  },
  {
    id: 'parallel-mode',
    category: 'standards',
    severity: 'High',
    stacks: ['playwright'],
    pathTest: ANY_TS,
    test: /describe\.configure\s*\(\s*\{[^}]*mode\s*:\s*['"]parallel['"]|\bfullyParallel\s*:\s*true|\bworkers\s*:\s*(?:[2-9]|\d{2,})\b/,
    skip: isComment,
    hint: "Parallel execution — one login ends the account's other sessions; run with workers: 1 (or one account slot per worker)."
  },
  {
    id: 'timeout-inflation',
    category: 'standards',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: CODE_AREAS,
    test: /(?:\bsetTimeout\s*\(|\btimeout\s*:)\s*(?:[1-9]\d{5,}|[1-9]\d{2,}_\d{3})\b/,
    skip: isComment,
    aggregate: true,
    hint: 'Timeout of 100s or more — default is 60s; long timeouts are only for documented cross-portal journeys, never to hide missing data or a slow locator.'
  },
  {
    id: 'test-title-no-case-id',
    category: 'standards',
    severity: 'Low',
    stacks: ['playwright'],
    pathTest: SPEC,
    test: /^\s*test\s*\(\s*(['"`])(?!\$\{)(?![^'"`]*\b[A-Z]{2,}(?:-[A-Z0-9]+)*-[A-Z]?\d+)/,
    hint: 'Test title has no case id (TC-…, LOC-…, FTS-…) — reports and STLC mapping cannot link it to the catalogue.'
  }
];

/** Default fix gate per functional rule id. */
export const FUNCTIONAL_FIX_GATES = {
  'hardcoded-email': 'mandatory',
  'hardcoded-company': 'mandatory',
  'hardcoded-user-literal': 'recommended',
  'hardcoded-entity-id': 'recommended',
  'hardcoded-phone-number': 'recommended',
  'hardcoded-country-literal': 'recommended',
  'inline-test-data': 'recommended',
  'env-read-outside-env-ts': 'recommended',
  'raw-locator-in-spec': 'recommended',
  'inline-login': 'recommended',
  'goto-literal-in-spec': 'optional',
  'helper-in-spec': 'optional',
  'helper-already-exists': 'recommended',
  'duplicate-block': 'recommended',
  'restore-discarded': 'mandatory',
  'static-entity-name': 'recommended',
  'download-not-cleaned': 'optional',
  'created-data-no-cleanup': 'mandatory',
  'cleanup-not-queued-next': 'recommended',
  'route-not-unrouted': 'mandatory',
  'context-not-closed': 'recommended',
  'test-only': 'mandatory',
  'page-pause': 'mandatory',
  'parallel-mode': 'mandatory',
  'timeout-inflation': 'recommended',
  'test-title-no-case-id': 'optional'
};

const CREATE_CALL_RE = /\b(?:create|add|import|upload|ensure|register|invite|clone|duplicate)[A-Z]\w*\s*\(/;
const CLEANUP_RE =
  /\bcleanup\.add\b|\bfinally\b|\bafterEach\b|\bafterAll\b|\b(?:delete|remove|archive|deactivate|restore)[A-Z]\w*\s*\(/;
const CREATE_ASSIGN_RE = /=\s*await\s+(?:create|ensure|add)[A-Z]\w*\s*\(/;
const ROUTE_RE = /\b(?:page|context|this\.page)\.route\s*\(|\bblockUrlPattern\s*\(/;
const UNROUTE_RE = /\bunroute|\bunblock|\bwithBlockedUrl\b|\bfinally\b/;
const NEW_CONTEXT_RE = /\bbrowser\.newContext\s*\(|\.newPage\s*\(/;

/**
 * File-level checks on the added lines of one reviewable file.
 * @param {{ path: string, status: string }} file
 * @param {{ line: number, text: string }[]} lines
 */
export function functionalFileChecks(file, lines) {
  const out = [];
  if (!TESTS.test(file.path)) return out;
  const joined = lines.map((l) => l.text).join('\n');
  const hit = (rule, severity, l, hint) =>
    out.push({
      severity,
      rule,
      category: 'cleanup',
      file: file.path,
      line: l?.line ?? 1,
      status: file.status,
      scope: 'added-lines-only',
      snippet: truncate(l?.text?.trim() || '', 160),
      hint
    });

  if (SPEC.test(file.path) && CREATE_CALL_RE.test(joined) && !CLEANUP_RE.test(joined)) {
    hit(
      'created-data-no-cleanup',
      'High',
      lines.find((l) => CREATE_CALL_RE.test(l.text)),
      'Data is created in the added lines with no cleanup.add / finally / afterEach / delete — every record made at runtime must be removed, also when the test fails. Confirm no teardown exists outside the hunk before dismissing.'
    );
  }

  if (SPEC.test(file.path) && /\bcleanup\b/.test(joined)) {
    for (let i = 0; i < lines.length; i++) {
      if (!CREATE_ASSIGN_RE.test(lines[i].text)) continue;
      const end = callEndIndex(lines, i);
      const next = lines
        .slice(end + 1, end + 3)
        .map((l) => l.text)
        .join('\n');
      if (!/\bcleanup\.add\b/.test(next)) {
        hit(
          'cleanup-not-queued-next',
          'Medium',
          lines[i],
          'Cleanup is not queued on the line after the create — a failure in between leaves the record behind; call cleanup.add(...) straight after it.'
        );
      }
    }
  }

  if (ROUTE_RE.test(joined) && !UNROUTE_RE.test(joined)) {
    hit(
      'route-not-unrouted',
      'High',
      lines.find((l) => ROUTE_RE.test(l.text)),
      'Network route / URL block with no unroute in finally (or withBlockedUrl) — the stub leaks into later steps and tests.'
    );
  }

  if (NEW_CONTEXT_RE.test(joined) && !/\.close\s*\(/.test(joined)) {
    hit(
      'context-not-closed',
      'Medium',
      lines.find((l) => NEW_CONTEXT_RE.test(l.text)),
      'New browser context / page is never closed — close it in finally so sessions and memory do not leak between tests.'
    );
  }
  return out;
}

/** Index of the added line that closes the call opened on lines[start] (paren depth, strings ignored). */
function callEndIndex(lines, start) {
  let depth = 0;
  for (let i = start; i < lines.length && i < start + 40; i++) {
    const text = lines[i].text.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, '');
    for (const ch of text) {
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
    }
    if (depth <= 0) return i;
  }
  return start;
}

const DUP_WINDOW = 4;
const TRIVIAL_LINE_RE =
  /^(?:[{}()[\];,]+|\}\)?;?|\]\)?;?|\);?|import\b.*|export\s*\{.*|\/\/.*|\/\*.*|\*.*|try\s*\{|\}\s*(?:finally|else)\s*\{|\}\s*catch\b.*\{|else\s*\{|return;?|break;?)$/;

/**
 * Same block of DUP_WINDOW+ meaningful added lines appearing twice (within or across files).
 * @param {{ path: string, status: string, addedLines: { line: number, text: string }[] }[]} files
 */
export function findDuplicateBlocks(files) {
  const out = [];
  /** @type {Map<string, { file: string, line: number, idx: number }>} */
  const seen = new Map();
  for (const file of files) {
    if (!/\.(?:ts|tsx|js|jsx|mjs)$/i.test(file.path)) continue;
    const lines = file.addedLines
      .map((l) => ({ line: l.line, norm: l.text.trim().replace(/\s+/g, ' ') }))
      .filter((l) => l.norm.length >= 8 && !TRIVIAL_LINE_RE.test(l.norm));
    let skipUntil = -1;
    for (let i = 0; i + DUP_WINDOW <= lines.length; i++) {
      if (i < skipUntil) continue;
      const key = lines
        .slice(i, i + DUP_WINDOW)
        .map((l) => l.norm)
        .join('\n');
      const prev = seen.get(key);
      if (prev && !(prev.file === file.path && prev.idx + DUP_WINDOW > i)) {
        out.push({
          severity: 'Medium',
          rule: 'duplicate-block',
          category: 'helpers',
          file: file.path,
          line: lines[i].line,
          status: file.status,
          scope: 'added-lines-only',
          snippet: truncate(lines[i].norm, 160),
          firstSeen: `${prev.file}:${prev.line}`,
          hint: `Same ${DUP_WINDOW}+ line block is also added at ${prev.file}:${prev.line} — extract one helper (page-object method, utils/ or module support file) and call it from both.`
        });
        skipUntil = i + DUP_WINDOW;
        if (out.length >= 20) return out;
        continue;
      }
      if (!prev) seen.set(key, { file: file.path, line: lines[i].line, idx: i });
    }
  }
  return out;
}

const INVENTORY_DIRS = ['utils', 'pages', 'locators', 'elements', 'fixtures', 'tests'];
/** Under tests/ only shared support files count as helpers, not specs. */
const TESTS_HELPER_FILE_RE = /(?:^|[-_/\\])(?:support|fixtures?|personas|helpers?|log)\.(?:ts|js|mjs)$/i;
const EXPORT_DECL_RES = [
  { kind: 'function', re: /^\s*export\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_]\w*)/ },
  { kind: 'const', re: /^\s*export\s+const\s+([A-Za-z_]\w*)\s*=/ },
  { kind: 'class', re: /^\s*export\s+(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_]\w*)/ }
];
const METHOD_RE =
  /^\s{2,4}(?:public\s+|protected\s+|static\s+)*(?:async\s+)?([a-zA-Z_]\w*)\s*\([^)]*\)\s*(?::\s*[^{=]+)?\{\s*$/;
const NOT_METHOD = new Set(['if', 'for', 'while', 'switch', 'catch', 'constructor', 'function', 'return', 'with']);
/** Names every page/helper legitimately repeats — never reported as a copy. */
const GENERIC_NAMES = new Set([
  'open',
  'close',
  'click',
  'fill',
  'goto',
  'init',
  'setup',
  'run',
  'main',
  'get',
  'set',
  'test',
  'wait',
  'pagetitle',
  'load',
  'reset',
  'save',
  'cancel',
  'submit',
  'search',
  'step',
  'ok',
  'log',
  'default',
  'env',
  'config',
  'data',
  'expect',
  'selectors',
  'locators',
  'elements'
]);

/**
 * Exported helpers (and page-object methods) already in the repo — the reuse baseline.
 * @param {string} repo
 */
export function buildHelperInventory(repo) {
  /** @type {{ name: string, kind: string, file: string }[]} */
  const helpers = [];
  const walk = (dir, depth) => {
    if (depth > 6 || helpers.length >= 4000) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === 'node_modules' || ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full, depth + 1);
        continue;
      }
      if (!/\.(?:ts|tsx|js|mjs)$/i.test(ent.name) || /\.spec\.|\.setup\./i.test(ent.name)) continue;
      const rel = path.relative(repo, full).replace(/\\/g, '/');
      if (rel.startsWith('tests/') && !TESTS_HELPER_FILE_RE.test(rel)) continue;
      let text;
      try {
        text = fs.readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      const isPage = rel.startsWith('pages/');
      let className = null;
      for (const line of text.split(/\r?\n/)) {
        for (const { kind, re } of EXPORT_DECL_RES) {
          const m = line.match(re);
          if (m) {
            helpers.push({ name: m[1], kind, file: rel });
            if (kind === 'class') className = m[1];
          }
        }
        if (isPage) {
          const m = line.match(METHOD_RE);
          if (m && !NOT_METHOD.has(m[1])) {
            helpers.push({ name: m[1], kind: 'method', file: rel, ...(className ? { owner: className } : {}) });
          }
        }
      }
    }
  };
  for (const d of INVENTORY_DIRS) walk(path.join(repo, d), 0);
  return {
    note: 'Exported helpers / page-object methods in the working tree. Check here before accepting a new helper; README catalogues (e.g. utils/api/README.md) describe them.',
    count: helpers.length,
    helpers
  };
}

const NEW_DECL_RES = [
  /^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_]\w*)/,
  /^\s*(?:export\s+)?const\s+([A-Za-z_]\w*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*(?::[^=]+)?=>/
];

/**
 * New functions in the added lines whose name already exists elsewhere in the inventory.
 * @param {{ path: string, status: string, addedLines: { line: number, text: string }[] }[]} files
 * @param {{ helpers: { name: string, file: string }[] }} inventory
 */
export function findExistingHelperHits(files, inventory) {
  const byName = new Map();
  for (const h of inventory.helpers) {
    const key = h.name.toLowerCase();
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(h);
  }
  const out = [];
  for (const file of files) {
    if (!/\.(?:ts|tsx|js|mjs)$/i.test(file.path)) continue;
    const isPage = /(?:^|\/)pages\//.test(file.path);
    for (const { line, text } of file.addedLines) {
      let name = null;
      for (const re of NEW_DECL_RES) {
        const m = text.match(re);
        if (m) {
          name = m[1];
          break;
        }
      }
      if (!name && isPage) {
        const m = text.match(METHOD_RE);
        if (m && !NOT_METHOD.has(m[1])) name = m[1];
      }
      if (!name || name.length < 6 || GENERIC_NAMES.has(name.toLowerCase())) continue;
      // A page object repeating another page's method name is by design; only shared helpers count.
      const elsewhere = (byName.get(name.toLowerCase()) || []).filter(
        (h) => h.file !== file.path && !(isPage && h.file.startsWith('pages/'))
      );
      if (!elsewhere.length) continue;
      const where = [...new Set(elsewhere.map((h) => h.file))].slice(0, 3).join(', ');
      out.push({
        severity: 'Medium',
        rule: 'helper-already-exists',
        category: 'helpers',
        file: file.path,
        line,
        status: file.status,
        scope: 'added-lines-only',
        snippet: truncate(text.trim(), 160),
        existingIn: where,
        hint: `\`${name}\` already exists in ${where} — reuse or extend it instead of adding a copy (dismiss when it is a page-specific method by design).`
      });
    }
  }
  return out;
}

function truncate(s, n) {
  return s.length <= n ? s : s.slice(0, n - 1) + '…';
}
