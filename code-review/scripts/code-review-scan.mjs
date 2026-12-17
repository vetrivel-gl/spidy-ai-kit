#!/usr/bin/env node
/**
 * Token-saving PR / local-diff scanner for /code-review.
 * Emits compact JSON: mechanical hits, file index, AGENTS.md paths, stack hints.
 *
 * Usage:
 *   node scripts/code-review-scan.mjs --repo <git-root> --pr <url|number>
 *   node scripts/code-review-scan.mjs --repo <git-root> --local --base origin/main
 *   node scripts/code-review-scan.mjs --repo <git-root> --local
 *   node scripts/code-review-scan.mjs --repo <git-root> --base main
 *   node scripts/code-review-scan.mjs --repo <git-root> --diff path/to.diff
 *
 * Optional: --json-out path, --markdown-out path, --workspace <project-root>
 *           --profile functional  (helper reuse / data cleanup / hardcoded data / UI standards;
 *                                  adds helperInventory + categoryCounts — see functional-review-rules.mjs)
 * Lives in scripts/ (installed) or code-review/scripts/ (kit).
 *
 * Findings include fixGate: mandatory | recommended | optional
 * Markdown report uses separate Critical/High/Medium/Low tables.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactSnippet } from './code-review-redact.mjs';
import {
  CATEGORY_LABELS,
  FUNCTIONAL_FIX_GATES,
  FUNCTIONAL_RULES,
  FUNCTIONAL_SHARED_RULES,
  buildHelperInventory,
  findDuplicateBlocks,
  findExistingHelperHits,
  functionalFileChecks
} from './functional-review-rules.mjs';
import { analyzeCoreChanges, loadSources } from './core-changes.mjs';
import { SHARED_CONFIG_CATEGORY, SHARED_EXTRA_AREAS, sharedConfigGates } from './shared-config-gates.mjs';
import { mergeFromCounts, scoreFromCounts } from './code-review-score.mjs';
import { EXTENDED_RULES, EXTENDED_FIX_GATES, fileLevelChecks } from './extended-rules.mjs';
import {
  isProjectRepo,
  loadProjectRules,
  loadReviewProject,
  localRulesDir,
  userOverlaysDir
} from './review-project.mjs';
import {
  detectTechStack,
  detectSurfaces,
  extraLensesFor,
  findOverlays,
  findExternalSkills,
  newDependencies,
  refineSurfaces
} from './stack-detect.mjs';
import {
  groupRepeatedHits,
  loadSuppressions,
  applySuppressions,
  changedSince,
  loadToolFindings,
  toSarif,
  kitVersionInfo
} from './review-filters.mjs';
import { resolveReportPath, reportsDirForRepo, runInfo, tagFrom } from './report-paths.mjs';
import { prepareReviewFolder } from './review-folder.mjs';

/** meta.reportRun / reportRunDir / previousRunDir for a central-folder run (empty for the in-repo layout). */
function reportRun(jsonOut) {
  const { run, runDir, previousRunDir } = runInfo(jsonOut);
  return run ? { reportRun: run, reportRunDir: runDir, previousRunDir } : {};
}

/** stderr, so stdout stays pure JSON / Markdown. */
function logRemoved(names) {
  if (names.length) console.error(`Cleared previous reviews from review-reports/: ${names.join(', ')}`);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARGS = parseArgs(process.argv.slice(2));
const WORKSPACE_ROOT = resolveWorkspaceRoot();
const PROFILE = ARGS.profile === 'functional' ? 'functional' : 'standard';

/** A literal fallback on a QA_* env var (test accounts) or on any secret-named env var. */
const SECRET_ENV_FALLBACK_RE =
  /process\.env\.(?:QA_[A-Z0-9_]+|[A-Z0-9_]*(?:PASSWORD|SECRET|TOKEN|MFA|API_KEY|CREDENTIAL)[A-Z0-9_]*)\s*\|\|\s*['"`][^'"`]+['"`]/i;
/** Env vars that are config, not secrets — a literal default is fine. */
const NON_SECRET_ENV_RE =
  /process\.env\.(?:CI|NODE_ENV|PORT|HOST|HEADLESS|WORKERS|RETRIES|DEBUG|LOG_LEVEL|TZ|LANG|BROWSER|TIMEOUT|[A-Z0-9_]*(?:_TIMEOUT|_RETRIES|_WORKERS))\s*\|\|/;
/** Literal defaults that cannot be secrets: booleans, numbers, env names. */
const HARMLESS_LITERAL_FALLBACK_RE =
  /\|\|\s*(['"`])(?:true|false|\d+|development|production|test|local|staging|stage|dev|info|warn|error|debug)\1/i;
/** Web-first matchers on a locator/page/response — these return a Promise and need await. */
const ASYNC_MATCHER_RE =
  /\.\s*(?:not\s*\.\s*)?(?:toBe(?:Visible|Hidden|Enabled|Disabled|Checked|Attached|Editable|Empty|Focused|InViewport|OK)|toHave(?:Text|URL|Title|Count|Value|Values|Attribute|Class|CSS|Id|JSProperty|Screenshot|AccessibleName|AccessibleDescription|Role)|toContainText)\s*\(|expect\s*\.\s*poll|\.\s*(?:resolves|rejects)\b/;
const ANY_MATCHER_RE = /\)\s*\.\s*(?:not\s*\.\s*)?to[A-Z]\w*\s*\(/;
/** Email inside log text; image extensions keep retina asset names (`logo@2x.png`) out. */
const EMAIL_IN_LOG = String.raw`[\w.+-]+@[\w-]+\.(?!(?:png|jpe?g|gif|svg|webp|avif|ico|bmp)\b)[a-z]{2,}`;
/**
 * Secret-looking value name in log text / data (`data.newAnswer`, `adminPassword`). Names read from a UI-copy
 * or route catalogue (`messages.invalidPassword`, `errorMessages.x.wrongOldPassword`, `paths.forgotPassword`)
 * are labels, not values.
 */
const SECRET_NAME_IN_LOG = String.raw`(?<!\b(?:messages|errorMessages|errors|labels|texts|strings|copy|i18n|titles|headings|paths|routes|urls)(?:\.\w+)*\.\w*)[a-z](?:Password|Token|Secret|ApiKey|Answer)\b`;
/** Playwright fixture definition: `name: async ({ page }, use) => {` (body may continue on later lines). */
const FIXTURE_START_RE = /^\s*\w+\s*:\s*(?:async\s*)?\(\s*\{[^}]*\}\s*(?:,\s*\w+\s*)*\)\s*=>\s*\{?/;
/** Blocked-style throws are the documented way to fail a fixture with no account. */
const TAGGED_THROW_RE = /throw new Error\(\s*['"`]\[(?:Account gap|Security Error|Blocked)\]/;

/**
 * Fixtures whose body throws and never calls use(): their cases can never run.
 * Reads the fixture body across lines (brace depth); skips [Account gap] / [Security Error] / [Blocked] throws.
 * @param {{ line: number, text: string }[]} lines
 */
function alwaysThrowingFixtureHits(lines, rule) {
  const hits = [];
  for (let i = 0; i < lines.length; i++) {
    const { text } = lines[i];
    if (/^\s*(?:\/\/|\/\*|\*)/.test(text)) continue;
    if (rule.test.test(text)) {
      hits.push(lines[i]);
      continue;
    }
    if (!FIXTURE_START_RE.test(text)) continue;
    let depth = 0;
    let started = false;
    const body = [];
    for (let j = i; j < lines.length && j < i + 40; j++) {
      // Gap in added line numbers = the rest of the body is not in the diff; stop there.
      if (j > i && lines[j].line !== lines[j - 1].line + 1) break;
      const code = lines[j].text.replace(/(['"`])(?:\\.|(?!\1).)*\1/g, "''");
      body.push(lines[j].text);
      for (const ch of code) {
        if (ch === '{') {
          depth++;
          started = true;
        } else if (ch === '}') depth--;
      }
      if (started && depth <= 0) break;
      if (!started && j > i) break; // expression-bodied fixture that ended on its first line
    }
    const joined = body.join('\n');
    if (/throw new Error\(/.test(joined) && !/\buse\s*\(/.test(joined) && !TAGGED_THROW_RE.test(joined)) {
      hits.push(lines[i]);
    }
  }
  return hits;
}

/** @type {{ id: string, severity: string, stacks: string[], test: RegExp, pathTest?: RegExp, skip?: (text: string) => boolean, hint: string }[]} */
const RULES = [
  {
    id: 'secret-fallback',
    severity: 'Critical',
    stacks: ['any'],
    test: /process\.env\.[A-Z0-9_]+\s*\|\|\s*['"`][^'"`]+['"`]/,
    // QA_* and secret-named lines are reported once by mfa-literal-fallback; config defaults are not secrets.
    skip: (text) =>
      SECRET_ENV_FALLBACK_RE.test(text) || NON_SECRET_ENV_RE.test(text) || HARMLESS_LITERAL_FALLBACK_RE.test(text),
    hint: 'Missing secrets must throw; do not fall back to a string in git.'
  },
  {
    id: 'hardcoded-credential',
    severity: 'Critical',
    stacks: ['any'],
    test: /(?:password|passwd|secret|api[_-]?key|private[_-]?key|access[_-]?token)\s*[:=]\s*(['"`])(?:(?!\1).){8,}\1/i,
    skip: (text, filePath = '') => {
      const m = text.match(/['"`]([^'"`]{8,})['"`]/);
      if (m && /\s/.test(m[1])) return true;
      const p = String(filePath).replace(/\\/g, '/');
      if (/\b(?:dummy|example|placeholder|test-secret|mask-me)\b/i.test(text)) return true;
      if (
        /\bSECRET\b/.test(text) &&
        /(?:^|\/)(?:framework-tests\/|.*redaction\.test|src\/security\/redact\.ts)/i.test(p)
      ) {
        return true;
      }
      return false;
    },
    hint: 'Possible hardcoded credential — move to env/secret store.'
  },
  {
    id: 'wait-for-timeout',
    severity: 'High',
    stacks: ['playwright-ui', 'playwright-api'],
    test: /\.waitForTimeout\s*\(|new\s+Promise\s*\(\s*(?:\w+)\s*\)\s*=>\s*setTimeout/,
    hint: 'Banned sleep wait — wait on visibility, URL, response, or spinner detach.'
  },
  {
    id: 'tautology-expect-true',
    severity: 'High',
    stacks: ['playwright'],
    test: /expect\s*\(\s*true\s*\)\s*\.\s*toBe\s*\(\s*true\s*\)/,
    hint: 'Tautology assertion — assert a real locator/text/URL/status.'
  },
  {
    id: 'tautology-or-true',
    severity: 'High',
    stacks: ['playwright'],
    test: /expect\s*\([^;]*\|\|\s*true\s*\)/,
    hint: 'Assertion cannot fail — remove `|| true` and assert real state.'
  },
  {
    id: 'weak-length-assert',
    severity: 'High',
    stacks: ['playwright'],
    test: /expect\s*\([^)]*\.length\s*\)\s*\.\s*toBeGreaterThanOrEqual\s*\(\s*0\s*\)/,
    hint: 'Length >= 0 always passes — assert count > 0 or a specific row.'
  },
  {
    id: 'expect-in-pages',
    severity: 'High',
    stacks: ['playwright-ui'],
    pathTest: /(?:^|[/\\])pages[/\\].*\.tsx?$/i,
    test: /\bexpect\s*(?:\.poll)?\s*\(|\bimport\s*\{[^}]*\bexpect\b/,
    hint: 'Page objects must not assert — return locators; assert in the spec.'
  },
  {
    id: 'partial-regexp-escape',
    severity: 'High',
    stacks: ['any'],
    // Detect `.replace(/\//g, ...)` style partial escaping (cannot use a /.../ literal easily).
    test: new RegExp(String.raw`\.replace\(\s*/\\//g\s*,`),
    skip: (text, filePath = '') =>
      /JSON\.stringify|encodeURIComponent/.test(text) ||
      /(?:^|\/)src\/security\/redact\.ts$/i.test(String(filePath).replace(/\\/g, '/')) ||
      /redaction\.test/.test(String(filePath)),
    hint: 'Partial RegExp escape — escape all metacharacters including backslash.'
  },
  {
    id: 'dangerously-set-html',
    severity: 'High',
    stacks: ['frontend'],
    test: /dangerouslySetInnerHTML/,
    hint: 'Ensure HTML is sanitized; untrusted input is XSS.'
  },
  {
    id: 'eval-usage',
    severity: 'Critical',
    stacks: ['any'],
    test: /\beval\s*\(|new\s+Function\s*\(/,
    hint: 'Dynamic code execution is usually unsafe — remove or strongly justify.'
  },
  {
    id: 'php-debug',
    severity: 'Medium',
    stacks: ['laravel'],
    pathTest: /\.php$/i,
    test: /\b(?:dd|dump|var_dump|print_r)\s*\(/,
    hint: 'Debug leftover — remove before merge.'
  },
  {
    id: 'console-debug',
    severity: 'Low',
    stacks: ['frontend', 'playwright-ui'],
    test: /console\.(log|debug|info)\s*\(/,
    hint: 'Debug logging left in changed code — remove or gate behind a logger.'
  },
  {
    id: 'skip-hide-failure',
    severity: 'High',
    stacks: ['playwright'],
    test: /\btest\.(?:describe\.)?(?:skip|fixme)\s*\(/,
    skip: (text, filePath = '') =>
      /\.(?:md)$/i.test(filePath) ||
      /^\s*(?:\/[/*]|\*)/.test(text) ||
      /allowWrites|ALLOW_WRITES|needsWrites|pendingDecision|V4_PENDING|pending\.description/.test(text),
    hint: 'Verify skip is not hiding a missing role/control or known product bug.'
  },
  {
    id: 'test-only',
    severity: 'High',
    stacks: ['playwright'],
    test: /\b(?:test|it|describe)(?:\.describe)?\.only\s*\(/,
    hint: 'Focused test left in — the suite runs only this case; remove .only.'
  },
  {
    id: 'weak-toBeTruthy',
    severity: 'Medium',
    stacks: ['playwright'],
    test: /\.toBeTruthy\s*\(|\.toBeFalsy\s*\(/,
    hint: 'Weak assert — prefer a specific value, text, URL, or locator state.'
  },
  {
    id: 'conditional-visibility-assert',
    severity: 'High',
    stacks: ['playwright-ui'],
    test: /if\s*\([^{;]*(?:isVisible|isHidden|isEnabled|isDisabled)\s*\(/,
    hint: 'Conditional assert often passes when the control is missing — use web-first expect().'
  },
  {
    id: 'isVisible-catch-false',
    severity: 'High',
    stacks: ['playwright-ui'],
    test: /\.isVisible\s*\([^)]*\)\s*\.catch\s*\(\s*\(\s*\)\s*=>\s*false\s*\)/,
    hint: 'isVisible().catch(() => false) then if/expect skips failures — use await expect(locator).toBeVisible().'
  },
  {
    id: 'mfa-literal-fallback',
    severity: 'Critical',
    stacks: ['playwright', 'any'],
    test: SECRET_ENV_FALLBACK_RE,
    hint: 'QA_* or password / token / MFA / secret env fallback string in git is a secret leak — require the env value and throw if it is missing.'
  },
  {
    id: 'empty-catch',
    severity: 'Medium',
    stacks: ['any'],
    test: /catch\s*\([^)]*\)\s*\{\s*\}/,
    hint: 'Empty catch swallows failures — handle or rethrow.'
  },
  {
    id: 'ts-ignore',
    severity: 'Medium',
    stacks: ['frontend', 'playwright', 'node'],
    test: /@ts-(?:ignore|nocheck)\b|eslint-disable(?:-next-line)?\b/,
    hint: 'Suppression on new code needs a concrete reason — prefer fixing the type/lint issue.'
  },
  {
    id: 'any-type',
    severity: 'Low',
    stacks: ['frontend', 'playwright', 'node'],
    test: /:\s*any\b|as\s+any\b/,
    hint: 'Avoid `any` on new code — use a precise type or unknown + narrow.'
  },
  {
    id: 'phpunit-assert-true-literal',
    severity: 'High',
    stacks: ['laravel'],
    test: /\$this->assert(?:True|False)\s*\(\s*true\s*\)|\$this->assertTrue\s*\(\s*false\s*\)/,
    hint: 'Tautology/assert-true literal — assert real domain state.'
  },
  {
    id: 'jest-assert-true-literal',
    severity: 'High',
    stacks: ['frontend', 'node'],
    test: /expect\s*\(\s*true\s*\)\s*\.\s*toBe|assert\.(?:ok|equal)\s*\(\s*true\s*\)/,
    hint: 'Tautology assertion — assert a real outcome.'
  },
  {
    id: 'git-secret-paths',
    severity: 'Critical',
    stacks: ['any'],
    // .env.example / .sample / .template are documentation, not secrets.
    pathTest: /(?:^|[/\\])\.env(?!\.(?:example|sample|template|dist)$)(?:\..+)?$|^(?:auth[/\\][^/\\]+\.json)$/i,
    test: /.*/,
    hint: 'Do not commit .env or auth storage-state JSON.'
  },
  {
    id: 'force-true-click',
    severity: 'Medium',
    stacks: ['playwright-ui'],
    test: /\{\s*[^}]*\bforce\s*:\s*true\b/,
    skip: (text) => /\b(?:rmSync|rmdir|unlink|mkdir)\b/.test(text),
    hint: 'Avoid { force: true } unless documented — it can hide real UI blockers.'
  },
  {
    id: 'networkidle-sync',
    severity: 'Medium',
    stacks: ['playwright-ui'],
    test: /waitForLoadState\s*\(\s*['"]networkidle['"]/,
    hint: 'networkidle is a weak default sync for apps with background traffic — wait on UI/URL/response.'
  },
  {
    id: 'xpath-locator',
    severity: 'Medium',
    stacks: ['playwright-ui'],
    test: /\.locator\s*\(\s*['"`]\/\/|locator\s*\(\s*['"`]xpath=/i,
    hint: 'Brittle XPath — prefer getByRole / getByLabel / getByTestId.'
  },
  {
    id: 'body-textcontent-assert',
    severity: 'Medium',
    stacks: ['playwright-ui'],
    test: /locator\s*\(\s*['"`]body['"`]\s*\)\s*\.\s*(?:textContent|innerText)|page\.content\s*\(/,
    hint: 'Overly broad body/page text checks — assert a specific locator/role/text.'
  },
  {
    id: 'hardcoded-url',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: /(?:^|[/\\])(?:tests|pages|utils|auth)[/\\].*\.(?:ts|tsx|js|mjs)$/i,
    test: /https?:\/\/(?!localhost\b|127\.0\.0\.1\b|example\.com\b)[^\s'"`]+/i,
    hint: 'Hardcoded environment URL — use baseURL / env config instead.'
  },
  {
    id: 'missing-await-pw',
    severity: 'High',
    stacks: ['playwright-ui'],
    // Line starts a Playwright action/expect without await (heuristic).
    test: /^(?!\s*(?:await|return|void|\*|\/\/))\s*(?:(?:this\.)?(?:page|rootPage)|page|[a-z][\w]*)\.(?:click|fill|goto|press|check|uncheck|hover|dblclick|type|selectOption|setInputFiles|waitForURL|waitForResponse|waitForSelector)\s*\(|^(?!\s*(?:await|return|void|\*|\/\/))\s*expect\s*\(/,
    skip: (text) => {
      const t = text.trim();
      // Array/argument item, e.g. inside `await Promise.all([page.waitForResponse(...), page.click(...)])`.
      if (t.endsWith(',')) return true;
      // Plain value assert (`expect(count).toBe(2)`) is synchronous; keep flagging web-first or unknown matchers.
      if (/^expect\s*\(/.test(t) && ANY_MATCHER_RE.test(t) && !ASYNC_MATCHER_RE.test(t)) return true;
      return false;
    },
    hint: 'Possible missing await on Playwright action/expect — always await async calls.'
  },
  {
    id: 'sync-isVisible-expect',
    severity: 'High',
    stacks: ['playwright-ui'],
    test: /expect\s*\(\s*await\s+[^)]*\.isVisible\s*\([^)]*\)\s*\)\s*\.\s*toBe/,
    hint: 'Use await expect(locator).toBeVisible() instead of expect(await isVisible()).toBe(...).'
  },
  {
    id: 'ts-expect-error',
    severity: 'Medium',
    stacks: ['frontend', 'playwright', 'node'],
    test: /@ts-expect-error\b/,
    hint: '@ts-expect-error needs a clear intentional reason — prefer fixing the type error.'
  },
  {
    id: 'hardcoded-restore-literal',
    severity: 'High',
    stacks: ['playwright'],
    pathTest: /(?:^|[/\\])tests[/\\].*\.(?:ts|tsx)$/i,
    // Single-line heuristic: restore/set calls with a string literal (not a captured var).
    test: /(?:restore|reset|setPreference|setLanding|setCountry|setCompany|updateEmail|restrict|unrestrict)\w*\s*\(\s*['"`][^'"`]+['"`]/i,
    hint: 'Possible hard-coded restore — capture the pre-test value and restore that original, not a fixed literal.'
  },
  {
    id: 'narrow-case-id-regex',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: /(?:reporter|stlc|catalog|mapping|count).*\.(?:ts|js|mjs)$/i,
    test: /\/\^?[A-Z]{2,}-[A-Z]+-\d+\$?\/|(?:RegExp|match|test)\s*\(\s*['"`][^'"`]*[A-Z]{2,}-[A-Z]+-\\d/,
    hint: 'Case-ID regex may miss journey forms (LOC-J01 / TC-SET-J01) — confirm parser accepts catalog IDs in use.'
  },
  // Step logging (ui-testing.md §10). Only log-helper calls match.
  {
    id: 'log-sensitive-data',
    severity: 'High',
    stacks: ['playwright'],
    pathTest: /(?:^|[/\\])tests[/\\].*\.(?:ts|tsx)$/i,
    // Message text of ok()/step() (not the action's arguments), or the data of testData()/logger.log*().
    // `(?<![.\w])` keeps Playwright's test.step( out: only the bare ./log helpers match.
    test: new RegExp(
      [
        String.raw`(?<![.\w])(?:ok|step)\s*\(\s*(['"\x60])(?:(?!\1).)*?(?:\$\{[^}]*(?:process\.env|\benv\.|${SECRET_NAME_IN_LOG})|${EMAIL_IN_LOG})`,
        String.raw`\b(?:testData|logger\.log(?:TestData|Step|Success|Error|Warning))\s*\((?=[^;]*(?:process\.env|\benv\.\w|${SECRET_NAME_IN_LOG}|${EMAIL_IN_LOG}))`
      ].join('|'),
      'i'
    ),
    hint: 'Possible secret / email / .env value in a step log — the logger filters data keys only, never message text or values.'
  },
  {
    id: 'log-ok-missing-await',
    severity: 'High',
    stacks: ['playwright'],
    pathTest: /(?:^|[/\\])tests[/\\].*\.(?:ts|tsx)$/i,
    test: /^\s*ok\s*\(/,
    // Array/argument item (`ok(...),`) is awaited by its container, as in missing-await-pw; `return ok(...)` never matches.
    skip: (text) => text.trim().endsWith(','),
    hint: 'ok(...) not awaited — its action/assertion can finish after the test; use `await ok(...)`.'
  },
  // False results (ui-testing.md §2.3, §5.1, §7).
  {
    id: 'test-fail-reports-pass',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: /(?:^|[/\\])tests[/\\].*\.(?:ts|tsx)$/i,
    test: /\btest\.fail\s*\(/,
    skip: (text) => /^\s*(?:\/\/|\/\*|\*)/.test(text),
    hint: 'Playwright reports an expected failure as passed — confirm the open defect is named and visible; a test.fail switched on mid-test is High/Mandatory.'
  },
  {
    id: 'always-throwing-fixture',
    severity: 'High',
    stacks: ['playwright'],
    pathTest: /(?:^|[/\\])(?:tests|utils|fixtures)[/\\].*\.(?:ts|tsx)$/i,
    test: /^\s*\w+:\s*unavailable\w*\(/,
    scanLines: alwaysThrowingFixtureHits,
    hint: 'Fixture that only throws — its cases can never run; sign the role in from its own .env credentials or throw [Account gap].'
  },
  {
    id: 'untagged-blocked-error',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: /(?:^|[/\\])(?:tests|utils|fixtures)[/\\].*\.(?:ts|tsx)$/i,
    test: /(?:throw new Error\(\s*|^\s*)['"`](?!\[(?:Account gap|Security Error|Blocked)\])(?:\$\{[^}]*\})?[^'"`]*\b(?:is not configured|not configured\.|Missing required (?:env|environment))/i,
    hint: 'Missing account/env error without an [Account gap] / [Security Error] / [Blocked] tag — reports cannot tell Blocked from a product failure.'
  },
  {
    id: 'isvisible-timeout-ignored',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: /(?:^|[/\\])(?:tests|pages)[/\\].*\.(?:ts|tsx)$/i,
    test: /\.isVisible\(\s*\{[^}]*timeout/,
    hint: 'Playwright ignores the timeout of isVisible() and answers at once — use waitFor({ state: "visible", timeout }) or a web-first expect.'
  },
  {
    id: 'hardcoded-date-literal',
    severity: 'Medium',
    stacks: ['playwright'],
    pathTest: /(?:^|[/\\])tests[/\\].*\.(?:ts|tsx)$/i,
    test: /['"`]20\d\d[-/](?:0[1-9]|1[0-2])[-/](?:0[1-9]|[12]\d|3[01])['"`]/,
    skip: (text) => /^\s*(?:\/\/|\/\*|\*)/.test(text),
    hint: 'Literal date in a test — confirm it cannot expire (derive picker/contract dates from today); dismiss fixed historical ranges.'
  },
  // Cross-stack rules (general.md, ci-cd.md, frontend / backend security, Selenium, unit, performance): extended-rules.mjs
  ...EXTENDED_RULES
];

/** Mutating helpers often used without teardown — file-level check pairs with missing finally. */
const MUTATION_HINT_RE =
  /(?:saveNote|deleteNote|updateNote|setPreference|setLanding|setCountry|setCompany|restrict|unrestrict|updateEmail|createUser|deactivateUser|saveObservation)\s*\(/i;
const TEARDOWN_HINT_RE = /\bfinally\b|\bafterEach\b|\bafterAll\b/;

/** Decision keywords used for a rough cyclomatic hint on added lines. */
const DECISION_RE =
  /\b(?:if|else if|elif|else|for|while|foreach|switch|case|catch|unless|match)\b|(?<!\?)\?(?!\?)|&&|\|\|/;

/** Default fix gate by rule id (LLM may reclassify after dismissing false positives). */
const FIX_GATE_BY_RULE = {
  ...EXTENDED_FIX_GATES,
  'secret-fallback': 'mandatory',
  'mfa-literal-fallback': 'mandatory',
  'hardcoded-credential': 'mandatory',
  'git-secret-paths': 'mandatory',
  'eval-usage': 'mandatory',
  'wait-for-timeout': 'mandatory',
  'tautology-expect-true': 'mandatory',
  'tautology-or-true': 'mandatory',
  'weak-length-assert': 'mandatory',
  'expect-in-pages': 'mandatory',
  'conditional-visibility-assert': 'mandatory',
  'isVisible-catch-false': 'mandatory',
  'skip-hide-failure': 'recommended',
  'test-only': 'mandatory',
  'partial-regexp-escape': 'mandatory',
  'dangerously-set-html': 'mandatory',
  'php-debug': 'mandatory',
  'phpunit-assert-true-literal': 'mandatory',
  'jest-assert-true-literal': 'mandatory',
  'empty-catch': 'recommended',
  'weak-toBeTruthy': 'recommended',
  'ts-ignore': 'recommended',
  'console-debug': 'optional',
  'any-type': 'optional',
  'high-decision-density': 'recommended',
  'large-hunk': 'recommended',
  'force-true-click': 'recommended',
  'networkidle-sync': 'recommended',
  'xpath-locator': 'recommended',
  'body-textcontent-assert': 'recommended',
  'hardcoded-url': 'recommended',
  'missing-await-pw': 'mandatory',
  'sync-isVisible-expect': 'mandatory',
  'ts-expect-error': 'recommended',
  'hardcoded-restore-literal': 'mandatory',
  'missing-teardown-finally': 'mandatory',
  'narrow-case-id-regex': 'recommended',
  'log-sensitive-data': 'mandatory',
  'log-ok-missing-await': 'mandatory',
  'test-fail-reports-pass': 'recommended',
  'always-throwing-fixture': 'mandatory',
  'untagged-blocked-error': 'recommended',
  'isvisible-timeout-ignored': 'recommended',
  'hardcoded-date-literal': 'recommended'
};

function fixGateFor(severity, rule) {
  if (FIX_GATE_BY_RULE[rule]) return FIX_GATE_BY_RULE[rule];
  if (PROJECT_RULES.fixGates[rule]) return PROJECT_RULES.fixGates[rule];
  if (FUNCTIONAL_FIX_GATES[rule]) return FUNCTIONAL_FIX_GATES[rule];
  if (severity === 'Critical' || severity === 'High') return 'mandatory';
  if (severity === 'Medium') return 'recommended';
  return 'optional';
}

function enrichFinding(f) {
  const snippet = redactSnippet(f.snippet || '');
  return {
    ...f,
    snippet,
    fixGate: f.fixGate || fixGateFor(f.severity, f.rule)
  };
}

/** Rules for the active profile; functional = its own rules + the shared subset, each with a category. */
function activeRules() {
  if (PROFILE !== 'functional') return [...RULES, ...PROJECT_RULES.scanRules];
  return [
    ...RULES.filter((r) => FUNCTIONAL_SHARED_RULES[r.id]).map((r) => ({
      ...r,
      category: FUNCTIONAL_SHARED_RULES[r.id]
    })),
    ...PROJECT_RULES.scanRules
      .filter((r) => r.functionalCategory)
      .map((r) => ({ ...r, category: r.functionalCategory })),
    ...FUNCTIONAL_RULES,
    ...PROJECT_RULES.functionalRules,
    ...EXTENDED_RULES.map((r) => ({ ...r, category: 'standards' }))
  ];
}

// The project of the reviewed repos (AI kit project file) and its own rules from the user-level overlays folder.
const REVIEW_PROJECT = loadReviewProject();
const PROJECT_RULES = await loadProjectRules(REVIEW_PROJECT.overlay);

main();

function main() {
  if (ARGS.profile && !['functional', 'standard'].includes(String(ARGS.profile))) {
    fail(`Unknown --profile ${ARGS.profile} (use standard or functional).`);
  }
  const repo = resolveRepo(ARGS.repo);
  // Central reports folder (install.mjs --global): map <repo>/reports/review-reports/… outside the repo.
  // The scan output starts a new numbered run (run-<n>/); the other outputs go into that same run.
  for (const k of ['json-out', 'markdown-out', 'sarif-out']) {
    if (ARGS[k] && ARGS[k] !== true) {
      ARGS[k] = resolveReportPath(String(ARGS[k]), {
        newRun: k === 'json-out',
        repo,
        tag: tagFrom({ pr: ARGS.pr, file: ARGS[k] })
      });
    }
  }
  if (!repo) {
    fail('Pass --repo <git-root> (the package directory that contains .git).');
  }

  const agentsPaths = findAgentsFiles(repo);
  const loaded = loadChangedFiles(repo);
  const { unifiedDiff, scope } = loaded;
  let { files } = loaded;
  // Classify on the whole change, so an incremental run still applies the right lenses.
  const classification = classifyReview(repo, files);
  const kitInfo = kitVersionInfo(__dirname, repo);
  scope.warnings = [...(scope.warnings || []), ...kitInfo.warnings];

  // --since <sha>: incremental review — keep only lines changed after the last reviewed commit.
  let sinceInfo = null;
  if (ARGS.since && ARGS.since !== true) {
    const changed = changedSince(repo, String(ARGS.since), scope.head || 'HEAD');
    if (!changed) {
      scope.warnings.push(
        `--since ${ARGS.since}: that commit or the head is not in the local clone (git fetch first) — reviewed the whole diff instead.`
      );
    } else {
      const before = files.length;
      files = files
        .filter((f) => f.status === 'deleted' || changed.has(String(f.path).replace(/\\/g, '/')))
        .map((f) => {
          const set = changed.get(String(f.path).replace(/\\/g, '/'));
          return set && Array.isArray(f.addedLines)
            ? { ...f, addedLines: f.addedLines.filter((l) => set.has(l.line)) }
            : f;
        });
      sinceInfo = { since: String(ARGS.since), filesBefore: before, filesAfter: files.length };
    }
  }
  const { stacks } = classification;
  const mechanical = [];
  const complexity = [];
  const rules = activeRules();

  // Review targets = added/modified/renamed with new lines only.
  // Deleted files are listed for awareness but NEVER content-scanned.
  const reviewFiles = [];
  const deletedFiles = [];
  const deletionOnlyModified = [];

  for (const file of files) {
    if (file.status === 'deleted') {
      deletedFiles.push(file);
      continue;
    }

    /** @type {{ line: number, text: string }[]} */
    let linesToScan = Array.isArray(file.addedLines) ? [...file.addedLines] : [];

    // Untracked local adds may ship full content; never read deleted/missing paths.
    if (!linesToScan.length && file.newContent) {
      linesToScan = String(file.newContent)
        .split(/\r?\n/)
        .map((text, i) => ({ line: i + 1, text }));
    }

    // Do NOT fall back to reading the whole on-disk file for modified paths —
    // that mixes unchanged legacy code into the review and causes confusion.
    if (!linesToScan.length) {
      if ((file.deletions ?? 0) > 0) {
        deletionOnlyModified.push(file);
      }
      continue;
    }

    reviewFiles.push({ ...file, addedLines: linesToScan });

    for (const rule of rules) {
      if (!ruleMatchesStack(rule, stacks)) continue;
      // Project rules (from the project's rules file) run only on that project's repos.
      if (rule.project && rule.project !== classification.projectOverlay) continue;
      if (rule.pathTest && !rule.pathTest.test(file.path)) continue;

      if (rule.id === 'git-secret-paths') {
        // Only when the secret path is being added/kept with new content — not deletions.
        mechanical.push(
          enrichFinding({
            severity: rule.severity,
            rule: rule.id,
            file: file.path,
            line: 1,
            status: file.status,
            scope: 'added-path',
            snippet: file.path,
            hint: rule.hint,
            category: rule.category
          })
        );
        continue;
      }

      if (rule.scanLines) {
        for (const { line, text } of rule.scanLines(linesToScan, rule)) {
          mechanical.push(
            enrichFinding({
              severity: rule.severity,
              rule: rule.id,
              file: file.path,
              line,
              status: file.status,
              scope: 'added-lines-only',
              snippet: truncate(text.trim(), 160),
              hint: rule.hint,
              category: rule.category
            })
          );
        }
        continue;
      }

      if (rule.aggregate) {
        const hits = linesToScan.filter(({ text }) => rule.test.test(text) && !rule.skip?.(text, file.path));
        if (hits.length) {
          const shown = hits.slice(0, 15).map((h) => h.line);
          mechanical.push(
            enrichFinding({
              severity: rule.severity,
              rule: rule.id,
              file: file.path,
              line: hits[0].line,
              status: file.status,
              scope: 'added-lines-only',
              snippet: truncate(hits[0].text.trim(), 160),
              count: hits.length,
              lines: shown,
              hint: `${rule.hint} (${hits.length} in this file: lines ${shown.join(', ')}${hits.length > shown.length ? ', …' : ''})`,
              category: rule.category
            })
          );
        }
        continue;
      }

      for (const { line, text } of linesToScan) {
        if (!rule.test.test(text)) continue;
        if (rule.skip?.(text, file.path)) continue;
        mechanical.push(
          enrichFinding({
            severity: rule.severity,
            rule: rule.id,
            file: file.path,
            line,
            status: file.status,
            scope: 'added-lines-only',
            snippet: truncate(text.trim(), 160),
            hint: rule.hint,
            category: rule.category
          })
        );
      }
    }

    // Rough complexity / size hints on added lines only (LLM confirms nesting/DRY).
    if (/\.(?:ts|tsx|js|jsx|php)$/i.test(file.path) && linesToScan.length >= 8) {
      let decisions = 0;
      let firstDecisionLine = null;
      for (const { line, text } of linesToScan) {
        const trimmed = text.trim();
        if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('#')) continue;
        const hits = trimmed.match(new RegExp(DECISION_RE.source, 'g'));
        if (hits?.length) {
          decisions += hits.length;
          if (firstDecisionLine === null || firstDecisionLine === undefined) firstDecisionLine = line;
        }
      }
      const additions = file.additions ?? linesToScan.length;
      if (decisions >= 10) {
        complexity.push(
          enrichFinding({
            severity: decisions >= 18 ? 'High' : 'Medium',
            rule: 'high-decision-density',
            file: file.path,
            line: firstDecisionLine ?? 1,
            status: file.status,
            scope: 'added-lines-only',
            decisions,
            additions,
            hint: 'High decision density in added lines — check cyclomatic complexity / nesting; suggest extract helpers or early returns.'
          })
        );
      }
      if (additions >= 80) {
        complexity.push(
          enrichFinding({
            severity: additions >= 150 ? 'High' : 'Medium',
            rule: 'large-hunk',
            file: file.path,
            line: 1,
            status: file.status,
            scope: 'added-lines-only',
            decisions,
            additions,
            hint: 'Large added surface in one file — check for god-function / DRY opportunities; do not demand unrelated refactors.'
          })
        );
      }
    }

    // File-level: mutating Playwright specs with no finally/afterEach in the added surface.
    if (
      /(?:^|[/\\])tests[/\\].*\.(?:ts|tsx)$/i.test(file.path) &&
      ruleMatchesStack({ stacks: ['playwright'] }, stacks)
    ) {
      const joined = linesToScan.map((l) => l.text).join('\n');
      if (MUTATION_HINT_RE.test(joined) && !TEARDOWN_HINT_RE.test(joined)) {
        const mutLine = linesToScan.find((l) => MUTATION_HINT_RE.test(l.text))?.line ?? linesToScan[0]?.line ?? 1;
        mechanical.push(
          enrichFinding({
            severity: 'High',
            rule: 'missing-teardown-finally',
            file: file.path,
            line: mutLine,
            status: file.status,
            scope: 'added-lines-only',
            snippet: truncate(linesToScan.find((l) => MUTATION_HINT_RE.test(l.text))?.text?.trim() || '', 160),
            hint: 'Mutating test helpers appear without finally/afterEach in added lines — capture original and restore; confirm teardown exists outside the hunk before dismissing.',
            category: PROFILE === 'functional' ? 'cleanup' : undefined
          })
        );
      }
    }

    if (PROFILE === 'functional' && ruleMatchesStack({ stacks: ['playwright'] }, stacks)) {
      mechanical.push(
        ...functionalFileChecks(file, linesToScan).map(enrichFinding),
        ...(classification.projectOverlay && PROJECT_RULES.functionalFileChecks
          ? PROJECT_RULES.functionalFileChecks(file, linesToScan).map(enrichFinding)
          : [])
      );
    }
  }

  // Whole-file / whole-diff checks: committed binaries, manifest without lockfile, cancel-in-progress beside
  // data-changing tests, tests without asserts, behaviour change without tests, PR size / description, route keys.
  const readHeadFile = (p) => {
    if (scope.headMatchesLocal === false) return null; // stale checkout: do not read disk as the PR
    try {
      return fs.readFileSync(path.join(repo, p), 'utf8');
    } catch {
      return null;
    }
  };
  // A cancel-in-progress line that also got the stronger "beside data-changing tests" hit is reported once.
  const dropGenericCancel = (hits) => {
    const strong = new Set(
      hits.filter((h) => h.rule === 'ci-cancel-with-mutating-tests').map((h) => `${h.file}:${h.line}`)
    );
    if (!strong.size) return;
    for (let i = mechanical.length - 1; i >= 0; i--) {
      const m = mechanical[i];
      if (m.rule === 'ci-cancel-in-progress' && strong.has(`${m.file}:${m.line}`)) mechanical.splice(i, 1);
    }
  };
  const wholeDiffHits = fileLevelChecks(files, {
    prBody: scope.prBody,
    mode: ARGS.pr ? 'pr' : 'local',
    readFile: readHeadFile,
    sources: (() => {
      let cache = null;
      return () => (cache ??= loadSources(repo));
    })(),
    surfaces: classification.surfaces
  });
  dropGenericCancel(wholeDiffHits);
  mechanical.push(
    ...wholeDiffHits.map((f) => enrichFinding(PROFILE === 'functional' ? { ...f, category: 'standards' } : f))
  );

  // Core / config / auth / shared files: listed for the author to confirm; broken callers become findings.
  // Functional profile also lists tooling / gate files and moves module-owned helpers out of the table.
  const core = analyzeCoreChanges(
    repo,
    files,
    PROFILE === 'functional' ? { extraAreas: SHARED_EXTRA_AREAS, moduleOwned: true } : {}
  );
  mechanical.push(
    ...core.findings.map((f) =>
      enrichFinding(PROFILE === 'functional' ? { ...f, category: SHARED_CONFIG_CATEGORY } : f)
    )
  );
  // Shared-configuration gates (/verify-functional only): weakened gates, .env.example copies, other modules' entries.
  if (PROFILE === 'functional') {
    mechanical.push(
      ...sharedConfigGates(repo, files, core.result, {
        loadSources,
        readFile: (root, p) => {
          try {
            return fs.readFileSync(path.join(root, p), 'utf8');
          } catch {
            return null;
          }
        }
      }).map(enrichFinding)
    );
  }

  let helperInventory = null;
  if (PROFILE === 'functional') {
    helperInventory = buildHelperInventory(repo);
    mechanical.push(
      ...findDuplicateBlocks(reviewFiles).map(enrichFinding),
      ...findExistingHelperHits(reviewFiles, helperInventory).map(enrichFinding)
    );
  }

  // Real tool results (scripts/tool-checks.mjs), kept only on the files / lines this diff changes.
  let toolSummary = [];
  if (ARGS.tools && ARGS.tools !== true) {
    const added = new Map(
      reviewFiles.map((f) => [String(f.path).replace(/\\/g, '/'), new Set((f.addedLines || []).map((l) => l.line))])
    );
    const t = loadToolFindings(String(ARGS.tools), added);
    toolSummary = t.summary;
    scope.warnings.push(...t.warnings);
    mechanical.push(...t.findings.map(enrichFinding));
  }

  // Accepted exceptions from .review/suppressions.yml, then one finding per rule + file for repeated hits.
  const sup = loadSuppressions(repo);
  scope.warnings.push(...sup.warnings);
  const afterSup = applySuppressions(mechanical, sup.entries);
  const groupedOut = groupRepeatedHits(afterSup.hits, {
    perFile: Number(ARGS['group-per-file']) || 4,
    perRule: Number(ARGS['max-files-per-rule']) || 25
  });
  mechanical.length = 0;
  mechanical.push(...groupedOut.hits);

  mechanical.sort(
    (a, b) => severityRank(a.severity) - severityRank(b.severity) || a.file.localeCompare(b.file) || a.line - b.line
  );

  const toIndex = (f, reviewable) => ({
    path: f.path,
    status: f.status,
    language: languageOf(f.path),
    additions: f.additions ?? 0,
    deletions: f.deletions ?? 0,
    addedLineRanges: reviewable ? compactLineRanges(f.addedLines) : [],
    reviewable: Boolean(reviewable),
    priority: reviewable ? prioritizeFile(f.path, f.additions ?? 0) : 9
  });

  const reviewIndex = reviewFiles.map((f) => toIndex(f, true));
  reviewIndex.sort((a, b) => a.priority - b.priority || b.additions - a.additions);

  const deletedIndex = [
    ...deletedFiles.map((f) => toIndex(f, false)),
    ...deletionOnlyModified.map((f) => ({
      ...toIndex(f, false),
      status: 'modified-deletions-only',
      note: 'Lines removed only — no new code to review in this file'
    }))
  ];

  // Backward-compatible flat list: reviewable first, then deletions.
  const fileIndex = [...reviewIndex, ...deletedIndex];

  complexity.sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || a.file.localeCompare(b.file));

  const readFirst = [
    ...new Set([
      ...mechanical.slice(0, 40).map((m) => m.file),
      ...complexity.slice(0, 15).map((c) => c.file),
      ...reviewIndex
        .filter((f) => f.priority <= 2)
        .map((f) => f.path)
        .slice(0, 25)
    ])
  ];

  const bySeverity = {
    Critical: mechanical.filter((m) => m.severity === 'Critical'),
    High: mechanical.filter((m) => m.severity === 'High'),
    Medium: mechanical.filter((m) => m.severity === 'Medium'),
    Low: mechanical.filter((m) => m.severity === 'Low')
  };
  const allFindings = [...mechanical, ...complexity];
  const fixGateCounts = {
    mandatory: allFindings.filter((m) => m.fixGate === 'mandatory').length,
    recommended: allFindings.filter((m) => m.fixGate === 'recommended').length,
    optional: allFindings.filter((m) => m.fixGate === 'optional').length
  };
  const categoryCounts =
    PROFILE === 'functional'
      ? Object.fromEntries(
          Object.keys(CATEGORY_LABELS).map((c) => [c, mechanical.filter((m) => m.category === c).length])
        )
      : undefined;
  const score = scoreFromCounts({
    Critical: bySeverity.Critical.length,
    High: bySeverity.High.length,
    Medium: bySeverity.Medium.length,
    Low: bySeverity.Low.length
  });
  const mergeHint = mergeFromCounts({
    Critical: bySeverity.Critical.length,
    High: bySeverity.High.length
  }).mergeRecommendation;

  const out = {
    meta: {
      repo,
      primaryKind: classification.primaryKind,
      kinds: classification.kinds,
      checklistKinds: classification.checklistKinds || [classification.primaryKind],
      stacks,
      techStack: classification.tech,
      surfaces: classification.surfaces,
      overlays: classification.overlays,
      externalSkills: classification.externalSkills,
      newDependencies: newDependencies(files),
      openReview: {
        required: true,
        lens: 'open-review.md',
        research:
          'If a web-search / docs tool is available, check new or bumped dependencies (CVE, licence, deprecation), framework-version pitfalls for meta.techStack, and any API the diff calls for the first time. Cite the source.',
        tag: 'Report open-review findings with rule "open-review/<topic>" and source "open-review"; same evidence bar (path:line in addedLineRanges).'
      },
      applyLenses: classification.applyLenses,
      projectOverlay: classification.projectOverlay || null,
      skipLenses: classification.skipLenses,
      reviewFocus: classification.reviewFocus,
      doNotInvent: classification.doNotInvent,
      kindConfidence: classification.kindConfidence,
      askBeforeReview: classification.askBeforeReview,
      pauseReasons: classification.pauseReasons,
      clarifyQuestions: classification.clarifyQuestions,
      profile: PROFILE,
      mode: ARGS.pr ? 'pr' : ARGS.local ? 'local' : ARGS.diff ? 'diff-file' : 'base',
      pr: ARGS.pr || null,
      base: ARGS.base || null,
      // --diff input; the report removes it with the other intermediates when it sits in the report folder.
      diffFile: ARGS.diff && ARGS.diff !== true ? path.resolve(String(ARGS.diff)) : null,
      head: scope.head || null,
      baseSha: scope.baseSha || null,
      localHead: scope.localHead || null,
      headMatchesLocal: scope.headMatchesLocal !== false,
      prUrl: scope.prUrl || null,
      commitCount: scope.commitCount ?? null,
      warnings: scope.warnings || [],
      kitVersion: kitInfo.version,
      reportsDir: repo ? reportsDirForRepo(repo) : null,
      ciChecks: scope.ciChecks ?? null,
      ...(ARGS['json-out'] && ARGS['json-out'] !== true ? reportRun(String(ARGS['json-out'])) : {}),
      incremental: sinceInfo,
      suppressed: afterSup.suppressed,
      suppressionsFile: sup.file,
      groupedHits: groupedOut.grouped,
      truncatedRules: groupedOut.truncated,
      toolChecks: toolSummary,
      scoreBasis:
        'Scan score from UNCONFIRMED mechanical hits — a triage hint, not the review score. The review score comes from the confirmed findings JSON.',
      filesChanged: files.length,
      reviewableFiles: reviewFiles.length,
      deletedFiles: deletedFiles.length,
      deletionOnlyModifiedFiles: deletionOnlyModified.length,
      mechanicalCount: mechanical.length,
      complexityCount: complexity.length,
      criticalCount: bySeverity.Critical.length,
      highCount: bySeverity.High.length,
      mediumCount: bySeverity.Medium.length,
      lowCount: bySeverity.Low.length,
      fixGateCounts,
      ...(categoryCounts ? { categoryCounts } : {}),
      mergeHint,
      score,
      reviewOnly: true,
      scope: 'added-and-modified-lines-only',
      scopeNote:
        'Review only reviewIndex addedLineRanges (new/changed lines on the latest head). Ignore deletedIndex, removed (-) lines, and unchanged file body. When --pr, the diff is GitHub latest head — do not treat a stale local checkout as the PR.',
      generatedAt: new Date().toISOString()
    },
    agentsPaths: agentsPaths.map((p) => path.relative(WORKSPACE_ROOT, p).replace(/\\/g, '/')),
    standardsRef:
      PROFILE === 'functional'
        ? fs.existsSync(path.join(WORKSPACE_ROOT, '.claude', 'skills', 'code-review'))
          ? '.claude/skills/code-review/references/ui-automation-functional.md'
          : '.cursor/skills/code-review/references/ui-automation-functional.md'
        : fs.existsSync(path.join(WORKSPACE_ROOT, '.claude', 'skills', 'code-review'))
          ? '.claude/skills/code-review/references/standards.md'
          : '.cursor/skills/code-review/references/standards.md',
    reviewIndex,
    deletedIndex,
    fileIndex,
    bySeverity,
    mechanical,
    complexity,
    tokenHints: {
      readFirst,
      doNotReviewAsLiveCode: deletedIndex.map((f) => f.path),
      confirmCoreChanges: core.result.files.map((f) => f.path),
      skipUnlessNeeded: reviewIndex.filter((f) => f.priority >= 4).map((f) => f.path),
      note:
        `CLASSIFY FIRST: primaryKind=${classification.primaryKind} confidence=${classification.kindConfidence}. ` +
        (classification.askBeforeReview
          ? `STOP AND ASK before findings: ${classification.clarifyQuestions.join(' ')} `
          : '') +
        `Apply only meta.applyLenses. Never use meta.skipLenses. ${classification.doNotInvent.join(' ')} ` +
        `Stack: ${classification.tech?.summary || 'unknown'}. Surfaces: ${(classification.surfaces || []).join(', ') || 'none'}. ` +
        `Reports folder for this repo: ${repo ? reportsDirForRepo(repo).replace(/\\/g, '/') : 'reports/review-reports'} (paths written as reports/review-reports/<tag>/<tag>-… map there automatically, into a new numbered run folder; nothing is replaced). ` +
        (ARGS['json-out'] && ARGS['json-out'] !== true && runInfo(String(ARGS['json-out'])).previousRunDir
          ? `Previous run (earlier findings for /re-review): ${runInfo(String(ARGS['json-out'])).previousRunDir.replace(/\\/g, '/')}. `
          : '') +
        (classification.overlays?.length
          ? `Read overlays: ${classification.overlays.map((o) => o.path).join(', ')}. `
          : '') +
        (classification.externalSkills?.length
          ? `Other installed skills (load only if the description fits this PR): ${classification.externalSkills.map((s) => s.name).join(', ')}. `
          : '') +
        'After the checklist, run the open-review pass (open-review.md): correctness and risk beyond the checklist, with external research when a search tool exists. ' +
        'Review-only. Scope = NEW/CHANGED lines in reviewIndex.addedLineRanges on meta.head only. ' +
        'Do not open whole files. Do not open deletedIndex paths as live code; do not flag removed lines as current defects. ' +
        'Do not review unchanged / pre-existing file body. If meta.headMatchesLocal is false, do not Read on-disk files — use this JSON + gh pr diff. ' +
        'HUMAN REVIEW: only added/changed lines. Never flag deleted or pre-existing unchanged code. ' +
        'Dismiss false positives (docs, dummy SECRET in tests, UI rules on API). One finding per root cause; skip N/A checklist rows. ' +
        'Then emit separate Critical/High/Medium/Low tables (Critical: 0 — no critical findings. when empty). Tag Mandatory/Recommended/Optional. ' +
        'Each finding: path:line inside addedLineRanges, Current code fence, Suggested change fence (redact secrets). ' +
        (PROFILE === 'functional'
          ? 'Functional profile: check helper reuse against helperInventory, cleanup of every created/changed record, ' +
            'hardcoded data (users/companies/ids/emails from .env; test values from utils/test-data), UI standards.'
          : classification.primaryKind === 'api-testing'
            ? 'API only: status+schema, restore, CI fail-closed, BOLA/tenant when IDs exist. No locators.'
            : classification.primaryKind === 'frontend-react' || classification.primaryKind === 'frontend'
              ? 'Frontend: secrets, unsafe HTML, authz, effect cleanup, visible errors, persisted save. No Playwright locators.'
              : classification.primaryKind === 'backend-laravel' || classification.primaryKind === 'backend'
                ? 'Backend: authz, validation, mass assignment, no debug leaks, contract test, no partial write. No UI locators.'
                : 'Also check (UI): wrong role fixture, missing/hard-coded restore, soft-passed known failures.')
    },
    diffStats: summarizeDiff(unifiedDiff),
    coreChanges: core.result,
    ...(helperInventory ? { helperInventory } : {})
  };

  const json = JSON.stringify(out, null, 2);
  if (ARGS['json-out']) {
    // reports/review-reports/<tag>/: create it, and drop earlier reviews of other targets.
    logRemoved(prepareReviewFolder(String(ARGS['json-out'])));
    fs.writeFileSync(ARGS['json-out'], json, 'utf8');
  }
  if (ARGS['sarif-out'] && ARGS['sarif-out'] !== true) {
    const sarifPath = String(ARGS['sarif-out']);
    fs.mkdirSync(path.dirname(path.resolve(sarifPath)), { recursive: true });
    fs.writeFileSync(
      sarifPath,
      JSON.stringify(toSarif(mechanical, { version: kitInfo.version || '0.0.0' }), null, 2),
      'utf8'
    );
  }
  if (ARGS['markdown-out'] && ARGS['markdown-out'] !== true) {
    logRemoved(prepareReviewFolder(String(ARGS['markdown-out'])));
    fs.writeFileSync(String(ARGS['markdown-out']), buildMarkdownReport(out), 'utf8');
  }
  if (ARGS.markdown === true || ARGS['markdown-stdout'] === true) {
    process.stdout.write(buildMarkdownReport(out) + '\n');
  } else {
    process.stdout.write(json + '\n');
  }
}

function buildMarkdownReport(out) {
  const { meta, bySeverity, complexity } = out;
  const lines = [];
  lines.push(
    meta.profile === 'functional' ? '# Functional verification scan (mechanical)' : '# Code review scan (mechanical)'
  );
  lines.push('');
  lines.push(
    `Repo: \`${meta.repo}\` · mode: \`${meta.mode}\` · PR: \`${meta.pr ?? 'n/a'}\` · head: \`${shortSha(meta.head)}\` · merge hint: **${meta.mergeHint}**`
  );
  if (meta.warnings?.length) {
    for (const w of meta.warnings) lines.push(`Warning: ${w}`);
  }
  lines.push(
    `Kind: \`${meta.primaryKind}\` (${meta.kindConfidence}) · checklist kinds: ${(meta.checklistKinds || []).join(', ')} · stack: ${meta.techStack?.summary || 'unknown'}`
  );
  if (meta.surfaces?.length) lines.push(`Surfaces: ${meta.surfaces.join(', ')}`);
  lines.push(`Lenses: ${(meta.applyLenses || []).join(' · ')}`);
  if (meta.overlays?.length) {
    lines.push(`Overlays: ${meta.overlays.map((o) => `\`${o.path}\` (${o.reason})`).join(' · ')}`);
  }
  if (meta.externalSkills?.length) {
    lines.push(`Other skills: ${meta.externalSkills.map((s) => `${s.name}`).join(', ')}`);
  }
  if (meta.newDependencies?.length) {
    lines.push(
      `New / bumped dependencies (open-review: CVE, licence, need): ${meta.newDependencies.map((d) => `${d.name}@${d.version}${d.from ? ` (from ${d.from})` : ''}`).join(', ')}`
    );
  }
  lines.push(
    `Reviewable: ${meta.reviewableFiles} · Deleted: ${meta.deletedFiles} · Deletion-only: ${meta.deletionOnlyModifiedFiles}`
  );
  lines.push(
    `Counts — Critical: ${meta.criticalCount} · High: ${meta.highCount} · Medium: ${meta.mediumCount} · Low: ${meta.lowCount}`
  );
  lines.push(
    `Fix gates — Mandatory: ${meta.fixGateCounts.mandatory} · Recommended: ${meta.fixGateCounts.recommended} · Optional: ${meta.fixGateCounts.optional}`
  );
  lines.push(
    `Scan score (unconfirmed hits, not the review score): **${meta.score?.total ?? '—'}/${meta.score?.max ?? 100}** (target ${meta.score?.target ?? 85}) · ${meta.score?.formula || '100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)'} · DO NOT MERGE only if a confirmed Critical remains`
  );
  if (meta.kitVersion) lines.push(`Kit version: ${meta.kitVersion}`);
  if (meta.ciChecks) {
    lines.push(
      `CI checks on head: ${meta.ciChecks.passed} passed · ${meta.ciChecks.failed} failing${meta.ciChecks.failing.length ? ` (${meta.ciChecks.failing.slice(0, 5).join(', ')})` : ''} · ${meta.ciChecks.pending} pending`
    );
  }
  if (meta.reportsDir) lines.push(`Reports folder: \`${String(meta.reportsDir).replace(/\\/g, '/')}\``);
  if (meta.reportRunDir) {
    lines.push(
      `This run: \`${String(meta.reportRunDir).replace(/\\/g, '/')}\`${meta.previousRunDir ? ` (previous run: \`${String(meta.previousRunDir).replace(/\\/g, '/')}\`)` : ''}`
    );
  }
  if (meta.incremental) {
    lines.push(
      `Incremental: changes since \`${meta.incremental.since}\` (${meta.incremental.filesAfter} of ${meta.incremental.filesBefore} files)`
    );
  }
  if (meta.suppressed?.length) {
    lines.push(
      `Suppressed (${meta.suppressionsFile}): ${meta.suppressed.map((x) => `${x.rule} on ${x.path} ×${x.hits} — ${x.reason}`).join(' · ')}`
    );
  }
  if (meta.truncatedRules?.length) {
    lines.push(
      `Capped rules: ${meta.truncatedRules.map((t) => `${t.rule} (${t.files} files, ${t.hits} more hits not listed)`).join(' · ')}`
    );
  }
  if (meta.toolChecks?.length) {
    lines.push(
      `Tools: ${meta.toolChecks.map((t) => `${t.tool} ${t.ran ? `${t.kept} on changed lines` : `not run (${t.reason || 'unavailable'})`}`).join(' · ')}`
    );
  }
  lines.push('');
  lines.push(
    '_Mechanical only — LLM must dismiss false positives (e.g. AGENTS.md examples, `.env.example`) before final review._'
  );
  lines.push('');

  if (meta.categoryCounts) {
    lines.push('## By area');
    lines.push('');
    lines.push('| Area | Hits |');
    lines.push('|:-----|-----:|');
    for (const [key, label] of Object.entries(CATEGORY_LABELS)) {
      lines.push(`| ${label} | ${meta.categoryCounts[key] ?? 0} |`);
    }
    if (out.helperInventory) {
      lines.push('');
      lines.push(
        `Helper inventory: ${out.helperInventory.count} existing helpers / page methods (scan JSON \`helperInventory\`).`
      );
    }
    lines.push('');
  }

  for (const sev of ['Critical', 'High', 'Medium', 'Low']) {
    const rows = bySeverity[sev] || [];
    lines.push(`## ${sev}`);
    lines.push('');
    if (rows.length === 0) {
      lines.push(`**${sev}: 0 — no ${sev.toLowerCase()} findings.**`);
    } else {
      lines.push('| Fix gate | Location | Rule | Snippet |');
      lines.push('|:---------|:---------|:-----|:--------|');
      for (const m of rows) {
        const loc = `${m.file}:${m.line}`;
        const snip = String(m.snippet || '')
          .replace(/\|/g, '\\|')
          .slice(0, 80);
        const rule = m.category ? `${m.rule} (${CATEGORY_LABELS[m.category] || m.category})` : m.rule;
        lines.push(`| ${m.fixGate} | \`${loc}\` | ${rule} | ${snip} |`);
      }
    }
    lines.push('');
  }

  if (complexity?.length) {
    lines.push('## Complexity hints');
    lines.push('');
    lines.push('| Fix gate | Location | Rule | Detail |');
    lines.push('|:---------|:---------|:-----|:-------|');
    for (const c of complexity) {
      lines.push(
        `| ${c.fixGate} | \`${c.file}:${c.line}\` | ${c.rule} | decisions=${c.decisions ?? '-'} additions=${c.additions ?? '-'} |`
      );
    }
    lines.push('');
  }

  const core = out.coreChanges;
  lines.push('## Core & shared changes — author to confirm');
  lines.push('');
  if (!core?.count) {
    lines.push(`_${core?.note || 'No core, config, env, auth or shared-helper files changed.'}_`);
  } else {
    lines.push('| Risk | File | Area | +/- | Imported by | Removed / changed exports | Confirm |');
    lines.push('|:-----|:-----|:-----|:----|:------------|:--------------------------|:--------|');
    for (const f of core.files) {
      const api = [
        ...f.removedExports.map((e) => `removed \`${e.name}\` (${e.referencedIn} refs)`),
        ...f.changedSignatures.map((e) => `changed \`${e.name}\` (${e.referencedIn} refs)`)
      ].join(', ');
      lines.push(
        `| ${f.risk} | \`${f.path}\` | ${f.areaLabel} | +${f.additions}/-${f.deletions} | ${f.importedBy ?? '—'} | ${api || '—'} | ${f.check.replace(/\|/g, '\\|')} |`
      );
    }
  }
  if (core?.moduleOwned?.length) {
    lines.push('');
    lines.push(
      `Module-owned (not shared): ${core.moduleOwned.map((f) => `\`${f.path}\` (${f.module}, ${f.importedBy})`).join(', ')}`
    );
  }
  lines.push('');

  lines.push('## Fix-gate rollup');
  lines.push('');
  lines.push('| Gate | Count | Action |');
  lines.push('|:-----|------:|:-------|');
  lines.push(`| Mandatory | ${meta.fixGateCounts.mandatory} | Must fix before merge / push to main |`);
  lines.push(`| Recommended | ${meta.fixGateCounts.recommended} | Fix soon; merge only with explicit waiver |`);
  lines.push(`| Optional | ${meta.fixGateCounts.optional} | Non-blocking review comments |`);
  lines.push('');
  return lines.join('\n');
}

function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      out[key] = true;
    } else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

/** Project root: --workspace, or parent of scripts/, or parent of code-review/scripts/. */
function resolveWorkspaceRoot() {
  if (ARGS.workspace && ARGS.workspace !== true) {
    return path.resolve(String(ARGS.workspace));
  }
  const parent = path.resolve(__dirname, '..');
  if (path.basename(parent).toLowerCase() === 'code-review') {
    return path.resolve(parent, '..');
  }
  return parent;
}

function resolveRepo(input) {
  if (!input || input === true) {
    // Heuristic: cwd if it is a git root, else fail.
    if (fs.existsSync(path.join(process.cwd(), '.git'))) return path.resolve(process.cwd());
    return null;
  }
  const candidates = [
    path.resolve(String(input)),
    path.resolve(WORKSPACE_ROOT, String(input)),
    path.resolve(process.cwd(), String(input))
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, '.git'))) return c;
  }
  return null;
}

function dirHasPlaywright(dir) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    return !!(deps['@playwright/test'] || deps.playwright);
  } catch {
    return false;
  }
}

/** Playwright suite folder under this repo, seen from the changed files. Not the repo root. */
function childSuiteHasPlaywright(repo, pathList) {
  const seen = new Set();
  for (const rel of pathList) {
    const parts = String(rel).split('/');
    parts.pop();
    const depth = Math.min(parts.length, 4);
    for (let i = depth; i >= 1; i--) {
      const dir = path.join(repo, ...parts.slice(0, i));
      if (seen.has(dir)) continue;
      seen.add(dir);
      if (dirHasPlaywright(dir)) return true;
    }
  }
  return false;
}

function isApiTestPath(rel) {
  const n = String(rel).replace(/\\/g, '/');
  if (!/\.(py|java|kt)$/i.test(n)) return false;
  return (
    /(?:^|\/)(?:tests?\/api|api[-_]tests?)\//i.test(n) ||
    /(?:^|\/)[^/]*(?:ApiTest|ApiIT|api[-_]test|test[-_]api)\.(?:py|java|kt)$/i.test(n)
  );
}

function readPkgJson(repo) {
  try {
    return JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8'));
  } catch {
    return {};
  }
}

function classifyReview(repo, files = []) {
  const name = path.basename(repo).toLowerCase();
  const pkg = readPkgJson(repo);
  const desc = `${pkg.name || ''} ${pkg.description || ''}`.toLowerCase();
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const pathList = files.filter((f) => f.status !== 'deleted').map((f) => String(f.path || '').replace(/\\/g, '/'));
  let agentsText = '';
  for (const rel of ['AGENTS.md', 'README.md']) {
    try {
      agentsText += `\n${fs.readFileSync(path.join(repo, rel), 'utf8').slice(0, 5000).toLowerCase()}`;
    } catch {
      /* ignore */
    }
  }
  const has = (rel) => fs.existsSync(path.join(repo, rel));
  const hasPlaywright = !!(deps['@playwright/test'] || deps.playwright);
  const tech = detectTechStack(repo, pkg, pathList);
  const surfaces = refineSurfaces(detectSurfaces(pathList), tech);
  const frontendKind = detectFrontendKind(repo, deps, name, has);
  // A Java / Python / .NET test-suite repo (Selenium, TestNG, RestAssured, Appium …) is not a backend service.
  const backendKind = tech.suiteKind && !tech.appFramework ? null : detectBackendKind(repo, deps, name, has);
  const projectRepo = !!REVIEW_PROJECT.overlay && isProjectRepo(name, pkg, agentsText, REVIEW_PROJECT);
  const namedApi =
    /api-test/.test(name) ||
    desc.includes('api testing') ||
    desc.includes('playwright request') ||
    /does not drive the ui|playwright \*\*request\*\*|request tests for/.test(agentsText);
  const namedE2e =
    name.includes('app-testing') ||
    name.includes('e2e') ||
    desc.includes('web ui testing') ||
    desc.includes('ui testing and automation');
  const hasPages = pathList.some((p) => /(^|\/)pages\//.test(p)) || (!namedApi && has('pages'));
  const hasLocators = pathList.some((p) => /(^|\/)locators\//.test(p)) || (!namedApi && has('locators'));
  const hasApiLayout =
    has('src/client/http-client.ts') ||
    has('utils/apiClient.ts') ||
    pathList.some((p) => /(http-client|apiClient|payloads\/|schemas\/)/.test(p));

  const kinds = [];
  const stacks = new Set();
  const applyLenses = [];
  const skipLenses = [];

  if (backendKind) {
    kinds.push(backendKind);
    stacks.add(backendKind === 'backend-laravel' ? 'laravel' : 'backend');
    applyLenses.push('backend.md', 'stacks.md (Backend)', 'package AGENTS.md', 'standards.md');
  }
  if (frontendKind) {
    kinds.push(frontendKind);
    stacks.add('frontend');
    applyLenses.push('frontend.md', 'stacks.md (Frontend)', 'package AGENTS.md', 'standards.md');
  }

  if (hasPlaywright || namedApi || namedE2e) {
    const apiTesting = namedApi || (hasApiLayout && !hasPages && !hasLocators && !namedE2e);
    const uiE2e = namedE2e || (!namedApi && (hasPages || hasLocators));

    if (apiTesting && !uiE2e) {
      kinds.push('api-testing');
      stacks.add('playwright-api');
      applyLenses.push('api-testing.md', 'standards.md (assertions, secrets, restore)', 'package AGENTS.md');
      skipLenses.push(
        'ui-testing.md (UI locators, page objects, component widgets)',
        'playwright-typescript.md locator / force-click / networkidle rules',
        'frontend.md',
        'backend.md'
      );
    } else if (uiE2e) {
      kinds.push(name.includes('e2e') ? 'e2e-regression' : 'ui-automation');
      stacks.add('playwright-ui');
      applyLenses.push('ui-testing.md', 'playwright-typescript.md', 'package AGENTS.md');
      skipLenses.push('api-testing.md', 'frontend.md', 'backend.md');
    } else {
      kinds.push('playwright-tests');
      stacks.add('playwright-ui');
      applyLenses.push('playwright-typescript.md', 'standards.md');
    }
  }

  // Non-Playwright test suites: Selenium / Cypress / WebdriverIO (UI), RestAssured / Karate / Postman (API),
  // Appium / Detox (mobile), k6 / JMeter / Gatling / Locust (performance).
  if (
    tech.suiteKind &&
    !kinds.some((k) => ['api-testing', 'ui-automation', 'e2e-regression', 'playwright-tests'].includes(k))
  ) {
    const k =
      tech.suiteKind === 'ui-automation' && (name.includes('e2e') || name.includes('regression'))
        ? 'e2e-regression'
        : tech.suiteKind;
    kinds.push(k);
    if (tech.suiteStack) stacks.add(tech.suiteStack);
    if (k === 'api-testing') {
      applyLenses.push('api-testing.md', 'standards.md (assertions, secrets, restore)', 'package AGENTS.md');
      skipLenses.push('ui-testing.md', 'playwright-typescript.md', 'frontend.md', 'backend.md');
    } else if (k === 'ui-automation' || k === 'e2e-regression') {
      applyLenses.push('ui-testing.md (tool-neutral rules)', 'package AGENTS.md', 'standards.md');
      if (tech.suiteStack === 'selenium') applyLenses.push('selenium-java.md');
      skipLenses.push('playwright-typescript.md (Playwright-only APIs)', 'api-testing.md', 'frontend.md', 'backend.md');
    } else if (k === 'mobile-testing') {
      applyLenses.push('mobile-testing.md', 'ui-testing.md (tool-neutral rules)', 'package AGENTS.md', 'standards.md');
      skipLenses.push('playwright-typescript.md', 'frontend.md', 'backend.md');
    } else if (k === 'performance-testing') {
      applyLenses.push('performance-testing.md', 'package AGENTS.md', 'standards.md');
      skipLenses.push('ui-testing.md', 'playwright-typescript.md', 'frontend.md', 'backend.md');
    }
  }

  if (!hasPlaywright && !frontendKind && !backendKind && !tech.suiteKind && Object.keys(pkg).length) {
    kinds.push('node-service');
    stacks.add('node');
    applyLenses.push('standards.md');
  }
  if (
    !kinds.length &&
    tech.languages.some((l) => !['SQL', 'Shell', 'PowerShell', 'Terraform', 'Gherkin'].includes(l))
  ) {
    kinds.push('library');
    stacks.add('any');
    applyLenses.push('standards.md');
  }
  if (!kinds.length && (surfaces.includes('ci') || surfaces.includes('docker') || surfaces.includes('iac'))) {
    kinds.push('infra-config');
    stacks.add('any');
    applyLenses.push('standards.md');
  }

  if (!kinds.length) {
    kinds.push('general');
    stacks.add('any');
    applyLenses.push('standards.md');
  }
  if (!stacks.size) stacks.add('any');

  // Project rules come from the project's overlay (<reviewOverlay>.md, appliesTo: [<reviewOverlay>]), see review-project.mjs.

  const primaryKind = kinds.includes('api-testing')
    ? 'api-testing'
    : kinds.includes('ui-automation')
      ? 'ui-automation'
      : kinds.includes('e2e-regression')
        ? 'e2e-regression'
        : kinds.includes('mobile-testing')
          ? 'mobile-testing'
          : kinds.includes('performance-testing')
            ? 'performance-testing'
            : kinds[0];

  // Cross-cutting lenses chosen from what the diff touches (general.md + open-review.md always).
  applyLenses.push(...extraLensesFor({ primaryKind, tech, surfaces, existing: applyLenses }));

  // Test checklist rows also apply when the diff touches an API-test folder or a nested Playwright suite.
  const checklistKinds = new Set([primaryKind]);
  if (pathList.some(isApiTestPath)) checklistKinds.add('api-testing');
  if (childSuiteHasPlaywright(repo, pathList)) {
    checklistKinds.add(!frontendKind && !backendKind ? 'e2e-regression' : 'ui-automation');
  }
  if (tech.suiteKind) checklistKinds.add(tech.suiteKind);
  if (surfaces.includes('performance-tests')) checklistKinds.add('performance-testing');
  if (surfaces.includes('mobile-tests')) checklistKinds.add('mobile-testing');

  // Team / project overlays and other installed skills (see overlays/README.md).
  const tags = [
    primaryKind,
    ...kinds,
    ...checklistKinds,
    ...stacks,
    ...surfaces,
    ...tech.testTools,
    ...tech.frameworks,
    ...tech.languages.map((l) => l.toLowerCase()),
    projectRepo ? REVIEW_PROJECT.overlay : ''
  ].filter(Boolean);
  const overlays = findOverlays({
    repo,
    workspaceRoot: WORKSPACE_ROOT,
    userDirs: [userOverlaysDir(), localRulesDir()],
    kitDir: path.resolve(__dirname, '..'),
    tags,
    pathList
  });
  for (const o of overlays) applyLenses.push(`overlay: ${o.path} (${o.reason})`);
  const externalSkills = findExternalSkills({ repo, workspaceRoot: WORKSPACE_ROOT });

  return attachReviewGate(
    {
      primaryKind,
      kinds: [...new Set(kinds)],
      checklistKinds: [...checklistKinds],
      stacks: [...stacks],
      applyLenses: [...new Set(applyLenses)],
      skipLenses: [...new Set(skipLenses)],
      reviewFocus: reviewFocusFor(primaryKind),
      doNotInvent: doNotInventFor(primaryKind),
      projectOverlay: projectRepo ? REVIEW_PROJECT.overlay : null,
      tech,
      surfaces,
      overlays,
      externalSkills
    },
    { namedApi, namedE2e, frontendKind, backendKind, suiteKind: tech.suiteKind }
  );
}

function detectFrontendKind(repo, deps, name, has) {
  if (deps.react || deps['react-dom'] || deps.next || deps['@tanstack/react-query']) return 'frontend-react';
  if (
    deps.vue ||
    deps['@angular/core'] ||
    deps.svelte ||
    deps['solid-js'] ||
    deps['@sveltejs/kit'] ||
    has('angular.json')
  ) {
    return 'frontend';
  }
  if (/frontend|web-ui|web-front/.test(name)) return 'frontend';
  return null;
}

function detectBackendKind(repo, deps, name, has) {
  if (has('composer.json')) {
    try {
      const raw = fs.readFileSync(path.join(repo, 'composer.json'), 'utf8');
      if (raw.includes('laravel/framework')) return 'backend-laravel';
    } catch {
      /* ignore */
    }
    return 'backend';
  }
  let rootNames = [];
  try {
    rootNames = fs.readdirSync(repo);
  } catch {
    rootNames = [];
  }
  const hasDotnet = rootNames.some((n) => /\.(csproj|sln)$/i.test(n));
  if (
    has('go.mod') ||
    has('pom.xml') ||
    has('build.gradle') ||
    has('build.gradle.kts') ||
    has('Gemfile') ||
    has('manage.py') ||
    hasDotnet
  ) {
    return 'backend';
  }
  if (
    deps['@nestjs/core'] ||
    deps.express ||
    deps.fastify ||
    deps.koa ||
    deps.hono ||
    deps.django ||
    deps.fastapi ||
    deps.flask
  ) {
    return 'backend';
  }
  return null;
}

function reviewFocusFor(kind) {
  const map = {
    'api-testing':
      'Diff-scoped API checklist: happy/negative/auth/method/list, exact status+schema+fields, restore, env/CI fail-closed, timeouts/retries, no UI locators.',
    'ui-automation':
      'Page objects, locators, waits, Ant Design, fixtures, restore. A screen spec stays on that screen.',
    'e2e-regression':
      'Critical paths, journeys, isolation, locators, waits, genuine asserts. Not a single-control check.',
    'frontend-react': 'Secrets, unsafe HTML, authz, effect cleanup, visible errors, persisted save, a11y, cache keys.',
    frontend: 'Secrets, unsafe HTML, authz, effect cleanup, visible errors, persisted save, a11y, cache keys.',
    'backend-laravel': 'Authz, validation, mass assignment, debug leaks, contract tests, partial writes.',
    backend: 'Authz, validation, mass assignment, debug leaks, contract tests, partial writes.',
    'playwright-tests': 'Playwright tests — confirm UI vs API from files before applying locators.',
    'node-service': 'Contracts, errors, secrets, tests.',
    'mobile-testing':
      'Capabilities from config, real waits, device/session cleanup, locator strategy, platform parity, no hardcoded device ids.',
    'performance-testing':
      'Non-production target from env, thresholds (p95 / error rate) that fail the run, ramp-up, think time, unique data, result artifacts.',
    library: 'Public API compatibility, correctness, errors, tests for changed behaviour, docs.',
    'infra-config':
      'CI / Docker / IaC safety: least privilege, pinned versions, no secrets, gates still fail the build.',
    general: 'standards.md only — do not invent stack-specific findings.'
  };
  return map[kind] || map.general;
}

function doNotInventFor(kind) {
  if (kind === 'api-testing') {
    return [
      'Do not flag locators, getByRole, page objects, session-storage keys, or login pages.',
      'Do not invent frontend behaviour that is not in this repo.'
    ];
  }
  if (kind === 'ui-automation' || kind === 'e2e-regression') {
    return ['Do not invent REST schema/API-client findings unless those files are in the diff.'];
  }
  if (kind === 'frontend-react' || kind === 'frontend') {
    return ['Do not invent Playwright locators, page objects, or server code that is not in this diff.'];
  }
  if (kind === 'backend-laravel' || kind === 'backend') {
    return ['Do not invent UI locators, page objects, or client accessibility findings.'];
  }
  if (kind === 'mobile-testing') {
    return [
      'Do not apply browser-only rules (page.route, storage state, networkidle). Do not invent backend or frontend app findings.'
    ];
  }
  if (kind === 'performance-testing') {
    return [
      'Do not apply UI locator or page-object rules. Do not demand functional asserts beyond status / checks the script claims.'
    ];
  }
  return ['Do not invent findings outside the detected stack and the changed lines.'];
}

function attachReviewGate(result, { namedApi, namedE2e, frontendKind, backendKind, suiteKind }) {
  const pauseReasons = [];
  const clarifyQuestions = [];
  const { primaryKind, kinds } = result;

  if (primaryKind === 'playwright-tests') {
    pauseReasons.push('Playwright is present but UI vs API is not classified.');
    clarifyQuestions.push('Is this PR Playwright API (request) testing, UI automation, or e2e regression?');
  }
  if (primaryKind === 'general') {
    pauseReasons.push('No tech stack detected.');
    clarifyQuestions.push('Confirm the stack: api-testing, ui-automation, e2e-regression, frontend, or backend.');
  }
  if (kinds.includes('api-testing') && (kinds.includes('ui-automation') || kinds.includes('e2e-regression'))) {
    pauseReasons.push('Mixed API-testing and UI e2e signals in one review.');
    clarifyQuestions.push('Which files are API tests vs UI tests? Apply only the matching lens to each.');
  }
  if (frontendKind && backendKind) {
    pauseReasons.push('Both a frontend app and a backend service were detected.');
    clarifyQuestions.push('Is this PR frontend, backend, or both? Apply only the matching lens to each file.');
  }
  if (
    (frontendKind || backendKind) &&
    (kinds.includes('ui-automation') || kinds.includes('e2e-regression') || kinds.includes('api-testing')) &&
    !namedApi &&
    !namedE2e
  ) {
    pauseReasons.push('App source and test suite were both detected.');
    clarifyQuestions.push('Is this PR the application (frontend/backend) or the test suite? Apply only that lens.');
  }

  const namedStrong =
    (primaryKind === 'api-testing' && namedApi) ||
    ((primaryKind === 'ui-automation' || primaryKind === 'e2e-regression') && namedE2e) ||
    ((primaryKind === 'frontend-react' || primaryKind === 'frontend') && !!frontendKind) ||
    ((primaryKind === 'backend-laravel' || primaryKind === 'backend') && !!backendKind) ||
    (!!suiteKind && primaryKind === suiteKind);

  const kindConfidence = pauseReasons.length ? 'low' : namedStrong ? 'high' : 'medium';
  return {
    ...result,
    kindConfidence,
    askBeforeReview: kindConfidence === 'low',
    pauseReasons,
    clarifyQuestions
  };
}

function findAgentsFiles(repo) {
  const found = [];
  const walk = (dir, depth = 0) => {
    if (depth > 4) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === 'node_modules' || ent.name === 'vendor' || ent.name === '.git' || ent.name === 'dist') continue;
      const full = path.join(dir, ent.name);
      if (ent.isFile() && (ent.name === 'AGENTS.md' || ent.name === 'CLAUDE.md')) found.push(full);
      else if (ent.isDirectory()) walk(full, depth + 1);
    }
  };
  walk(repo);
  for (const name of ['CLAUDE.md', 'AGENTS.md']) {
    const rootFile = path.join(WORKSPACE_ROOT, name);
    if (fs.existsSync(rootFile) && !found.includes(rootFile)) found.unshift(rootFile);
  }
  return found;
}

function shortSha(sha) {
  if (!sha || sha === true) return 'n/a';
  const s = String(sha);
  return s.length > 12 ? s.slice(0, 12) : s;
}

function compactLineRanges(addedLines) {
  const nums = [
    ...new Set((addedLines || []).map((l) => Number(l.line)).filter((n) => Number.isFinite(n) && n > 0))
  ].sort((a, b) => a - b);
  /** @type {{ start: number, end: number }[]} */
  const ranges = [];
  for (const n of nums) {
    const last = ranges[ranges.length - 1];
    if (last && n === last.end + 1) last.end = n;
    else ranges.push({ start: n, end: n });
  }
  return ranges.map((r) => (r.start === r.end ? `${r.start}` : `${r.start}-${r.end}`));
}

function localHeadSha(repo) {
  const r = run('git', ['rev-parse', 'HEAD'], repo);
  return r.ok ? r.stdout.trim() : null;
}

function loadPrMeta(repo, prRef) {
  const slug = ghRepoFromRemote(repo);
  const viewWith = (fields) => {
    const args = ['pr', 'view', ...ghPrArgs(prRef), '--json', fields];
    let v = slug ? run('gh', [...args, '--repo', slug], repo) : { ok: false, stdout: '' };
    if (!v.ok) v = run('gh', args, repo);
    return v;
  };
  // statusCheckRollup = CI checks on the head; older gh versions without it fall back to the base fields.
  let view = viewWith('headRefOid,baseRefOid,url,title,commits,body,statusCheckRollup');
  if (!view.ok) view = viewWith('headRefOid,baseRefOid,url,title,commits,body');
  if (!view.ok || !String(view.stdout || '').trim()) return {};
  try {
    const meta = JSON.parse(view.stdout);
    return {
      head: meta.headRefOid || null,
      baseSha: meta.baseRefOid || null,
      url: meta.url || null,
      title: meta.title || null,
      commitCount: Array.isArray(meta.commits) ? meta.commits.length : null,
      body: typeof meta.body === 'string' ? meta.body : null,
      ciChecks: summarizeChecks(meta.statusCheckRollup)
    };
  } catch {
    return {};
  }
}

/** CI checks on the PR head: passed / failed / pending counts and the names of failing ones (null = unknown). */
function summarizeChecks(rollup) {
  if (!Array.isArray(rollup)) return null;
  const out = { total: rollup.length, passed: 0, failed: 0, pending: 0, skipped: 0, failing: [] };
  for (const c of rollup) {
    const state = String(c.conclusion || c.state || c.status || '').toUpperCase();
    const name = c.name || c.context || c.workflowName || 'check';
    if (['SUCCESS', 'NEUTRAL'].includes(state)) out.passed++;
    else if (['SKIPPED', 'STALE'].includes(state)) out.skipped++;
    else if (['FAILURE', 'ERROR', 'TIMED_OUT', 'CANCELLED', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(state)) {
      out.failed++;
      out.failing.push(name);
    } else out.pending++;
  }
  return out;
}

function loadChangedFiles(repo) {
  const local = localHeadSha(repo);
  const scope = {
    head: local,
    baseSha: null,
    localHead: local,
    headMatchesLocal: true,
    prUrl: null,
    commitCount: null,
    warnings: []
  };

  if (ARGS.diff && ARGS.diff !== true) {
    const unifiedDiff = fs.readFileSync(String(ARGS.diff), 'utf8');
    scope.warnings.push('Diff-file mode — head SHA is local HEAD, not necessarily the PR tip.');
    return { files: parseUnifiedDiff(unifiedDiff), unifiedDiff, scope };
  }

  if (ARGS.pr && ARGS.pr !== true) {
    const prRef = String(ARGS.pr);
    const prMeta = loadPrMeta(repo, prRef);
    const slug = ghRepoFromRemote(repo);
    const diffArgs = ['pr', 'diff', ...ghPrArgs(prRef)];
    if (slug) diffArgs.push('--repo', slug);
    const gh = run('gh', diffArgs, repo);
    // gh --repo may fail if remote parse fails; retry without --repo from inside package.
    const unifiedDiff = gh.ok ? gh.stdout : run('gh', ['pr', 'diff', ...ghPrArgs(prRef)], repo).stdout;
    if (!unifiedDiff) {
      fail(`Could not fetch PR diff via gh for ${prRef}. Ensure gh is authenticated, or use --local / --base.`);
    }
    scope.head = prMeta.head || scope.head;
    scope.baseSha = prMeta.baseSha || null;
    scope.prUrl = prMeta.url || null;
    scope.commitCount = prMeta.commitCount ?? null;
    scope.prBody = prMeta.body ?? null;
    scope.ciChecks = prMeta.ciChecks ?? null;
    scope.headMatchesLocal = Boolean(scope.head && local && scope.head === local);
    if (scope.head && local && scope.head !== local) {
      scope.warnings.push(
        `Local HEAD ${shortSha(local)} != GitHub PR head ${shortSha(scope.head)}. Scan uses GitHub latest commit only — do not Read on-disk files as the PR.`
      );
    }
    return { files: parseUnifiedDiff(unifiedDiff), unifiedDiff, scope };
  }

  const base = resolveBase(repo, ARGS.base);
  scope.baseSha = base;

  if (ARGS.local) {
    // With --base: working tree vs the merge base (committed-on-branch + dirty), like `base...HEAD`
    // plus uncommitted work. Diffing against the base tip would show commits merged into the base
    // after the branch started as reversed changes in files the branch never touched.
    // Without --base: uncommitted vs HEAD only.
    let from = 'HEAD';
    if (ARGS.base) {
      const mb = run('git', ['merge-base', String(base), 'HEAD'], repo);
      const mergeBase = mb.ok ? mb.stdout.trim() : '';
      from = mergeBase || String(base);
      if (!mergeBase) scope.warnings.push(`No merge base with ${base} — diffing against ${base} itself.`);
    }
    const vs = run('git', ['diff', from], repo);
    // `git diff HEAD` already covers staged + unstaged; adding `--cached` would double-count staged hunks.
    // Fresh repo with no commits has no HEAD — fall back to the staged diff.
    const unifiedDiff = vs.ok ? vs.stdout : run('git', ['diff', '--cached'], repo).stdout;
    // Include untracked as full-file additions (capped).
    const untracked = run('git', ['ls-files', '--others', '--exclude-standard'], repo)
      .stdout.split(/\r?\n/)
      .filter(Boolean);
    const files = parseUnifiedDiff(unifiedDiff);
    for (const u of untracked) {
      const abs = path.join(repo, u);
      let text = '';
      try {
        const st = fs.statSync(abs);
        if (st.size > 400_000) continue;
        text = fs.readFileSync(abs, 'utf8');
      } catch {
        continue;
      }
      const lines = text.split(/\r?\n/);
      files.push({
        path: u.replace(/\\/g, '/'),
        status: 'added',
        additions: lines.length,
        deletions: 0,
        addedLines: lines.map((t, i) => ({ line: i + 1, text: t })),
        newContent: text
      });
    }
    if (ARGS.base) {
      scope.warnings.push(`Local mode vs ${base} (committed branch + uncommitted + untracked).`);
    } else {
      scope.warnings.push(
        'Local mode vs HEAD only (uncommitted + untracked). Pass --base <main> to include committed-on-branch files.'
      );
    }
    return { files, unifiedDiff, scope };
  }

  const unifiedDiff = run('git', ['diff', `${base}...HEAD`], repo).stdout;
  return { files: parseUnifiedDiff(unifiedDiff), unifiedDiff, scope };
}

function ghPrArgs(prRef) {
  const urlMatch = prRef.match(/github\.com[/:][^/]+\/[^/]+\/pull\/(\d+)/i);
  if (urlMatch) return [urlMatch[1]];
  if (/^\d+$/.test(prRef)) return [prRef];
  return [prRef];
}

function ghRepoFromRemote(repo) {
  const remote = run('git', ['remote', 'get-url', 'origin'], repo).stdout.trim();
  const m = remote.match(/github\.com[:/](.+?)(?:\.git)?$/i);
  return m ? m[1] : '';
}

function resolveBase(repo, requested) {
  if (requested && requested !== true) return String(requested);
  for (const b of ['origin/main', 'main', 'origin/master', 'master']) {
    const r = run('git', ['rev-parse', '--verify', b], repo);
    if (r.ok) return b;
  }
  return 'HEAD~1';
}

/**
 * @param {string} unifiedDiff
 */
function parseUnifiedDiff(unifiedDiff) {
  /** @type {Map<string, any>} */
  const map = new Map();
  let current = null;
  let pendingOldPath = null;
  let newLine = 0;
  let oldLine = 0;
  let renameFrom = null;
  // Lines left in the current hunk (from the @@ header). While > 0, a line is content even if it
  // starts with `+++` / `---` (e.g. added `++i;`), so it must not be parsed as a file header.
  let oldLeft = 0;
  let newLeft = 0;
  // Last new-side line seen in the hunk — stored on removed lines so callers can check the tree matches.
  let lastNew = null;

  const ensure = (p, status = 'modified') => {
    const key = p.replace(/\\/g, '/');
    current = map.get(key) || {
      path: key,
      status,
      additions: 0,
      deletions: 0,
      addedLines: [],
      // Removed text (old-side line numbers; `at` = new-side position, `prev` = new-side line before it) — context only, never reviewed as live code.
      removedLines: []
    };
    if (status === 'added' || status === 'deleted') current.status = status;
    map.set(key, current);
    return current;
  };

  for (const raw of unifiedDiff.split(/\r?\n/)) {
    if (oldLeft > 0 || newLeft > 0) {
      if (raw.startsWith('\\')) continue; // "\ No newline at end of file"
      if (raw.startsWith('+')) {
        newLeft--;
        if (current && current.status !== 'deleted') {
          current.additions++;
          current.addedLines.push({ line: newLine, text: raw.slice(1) });
        }
        lastNew = raw.slice(1);
        newLine++;
        continue;
      }
      if (raw.startsWith('-')) {
        oldLeft--;
        if (current) {
          current.deletions++;
          if (current.removedLines.length < 5000) {
            current.removedLines.push({ line: oldLine, at: newLine, prev: lastNew, text: raw.slice(1) });
          }
        }
        oldLine++;
        continue;
      }
      if (raw.startsWith(' ') || raw === '') {
        oldLeft--;
        newLeft--;
        lastNew = raw.slice(1);
        newLine++;
        oldLine++;
        continue;
      }
      // Unexpected line — hunk counts were off; fall through to header parsing.
      oldLeft = 0;
      newLeft = 0;
    }

    if (raw.startsWith('diff --git ')) {
      current = null;
      pendingOldPath = null;
      renameFrom = null;
      const m = raw.match(/^diff --git a\/(.+) b\/(.+)$/);
      if (m && m[1] !== m[2]) {
        // Likely rename; final status set when rename headers appear.
        renameFrom = m[1];
      }
      continue;
    }
    if (raw.startsWith('rename from ')) {
      renameFrom = raw.slice('rename from '.length).trim();
      continue;
    }
    if (raw.startsWith('rename to ')) {
      const to = raw.slice('rename to '.length).trim();
      ensure(to, 'renamed');
      current.renameFrom = renameFrom || pendingOldPath || null;
      continue;
    }
    if (raw.startsWith('deleted file mode')) {
      // Path comes from --- a/... or diff --git
      if (pendingOldPath) ensure(pendingOldPath, 'deleted');
      else if (current) current.status = 'deleted';
      continue;
    }
    if (raw.startsWith('new file mode')) {
      if (current) current.status = 'added';
      continue;
    }

    if (raw.startsWith('--- ')) {
      if (raw === '--- /dev/null') {
        pendingOldPath = null;
      } else {
        const m = raw.match(/^---\s+[ab]\/(.+)$/);
        pendingOldPath = m ? m[1] : null;
      }
      continue;
    }

    if (raw.startsWith('+++ ')) {
      if (raw === '+++ /dev/null') {
        // File deleted: path is pendingOldPath
        if (pendingOldPath) ensure(pendingOldPath, 'deleted');
        current = map.get((pendingOldPath || '').replace(/\\/g, '/')) || current;
        continue;
      }
      const m = raw.match(/^\+\+\+\s+[ab]\/(.+)$/);
      if (!m) continue;
      const p = m[1];
      ensure(p, pendingOldPath === null || pendingOldPath === undefined ? 'added' : 'modified');
      if (pendingOldPath === null || pendingOldPath === undefined) current.status = 'added';
      continue;
    }

    const hunk = raw.match(/^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/);
    if (hunk) {
      oldLeft = hunk[2] === null || hunk[2] === undefined ? 1 : Number(hunk[2]);
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[3]);
      newLeft = hunk[4] === null || hunk[4] === undefined ? 1 : Number(hunk[4]);
      lastNew = null;
      continue;
    }
    if (!current || current.status === 'deleted') {
      // Still count deletions for deleted files for stats.
      if (current?.status === 'deleted' && raw.startsWith('-') && !raw.startsWith('---')) {
        current.deletions++;
      }
      continue;
    }
    if (raw.startsWith('+') && !raw.startsWith('+++')) {
      current.additions++;
      current.addedLines.push({ line: newLine, text: raw.slice(1) });
      newLine++;
    } else if (raw.startsWith('-') && !raw.startsWith('---')) {
      current.deletions++;
    } else if (raw.startsWith(' ') || raw === '') {
      newLine++;
    }
  }

  return [...map.values()];
}

function ruleMatchesStack(rule, stacks) {
  if (rule.stacks.includes('any')) return true;
  if (
    rule.stacks.includes('playwright') &&
    (stacks.includes('playwright') || stacks.includes('playwright-ui') || stacks.includes('playwright-api'))
  ) {
    return true;
  }
  return rule.stacks.some((s) => stacks.includes(s));
}

function severityRank(s) {
  return { Critical: 0, High: 1, Medium: 2, Low: 3 }[s] ?? 9;
}

function languageOf(p) {
  const ext = path.extname(p).toLowerCase();
  return (
    {
      '.ts': 'typescript',
      '.tsx': 'tsx',
      '.js': 'javascript',
      '.jsx': 'jsx',
      '.php': 'php',
      '.py': 'python',
      '.md': 'markdown',
      '.json': 'json',
      '.yml': 'yaml',
      '.yaml': 'yaml',
      '.css': 'css',
      '.scss': 'scss'
    }[ext] || 'other'
  );
}

function prioritizeFile(p, additions) {
  const n = p.replace(/\\/g, '/').toLowerCase();
  if (/(^|\/)package-lock\.json$|(^|\/)yarn\.lock$|(^|\/)composer\.lock$/.test(n)) return 5;
  if (/\.(png|jpg|jpeg|gif|webp|mp4|pdf|snap)$/i.test(n)) return 5;
  if (n.includes('node_modules/') || n.includes('vendor/')) return 5;
  if (n.endsWith('.md') && !n.endsWith('agents.md')) return 4;
  if (additions > 2000) return 4;
  if (/(^|\/)(pages|tests|spec|app\/http|app\/services|src\/)\//.test(n)) return 1;
  if (/\.(ts|tsx|php|js|jsx)$/.test(n)) return 2;
  return 3;
}

function summarizeDiff(diff) {
  if (!diff) return { chars: 0, lines: 0 };
  return { chars: diff.length, lines: diff.split(/\r?\n/).length };
}

function truncate(s, n) {
  return s.length <= n ? s : s.slice(0, n - 1) + '…';
}

/** Args safe to pass through a Windows shell unquoted (no &, |, <, >, ^, %, spaces, quotes). */
const SHELL_SAFE_ARG_RE = /^[\w./:@~=+-]+$/;

function run(cmd, args, cwd) {
  const opts = { cwd, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 };
  // No shell: arguments (PR ref, base) are passed verbatim, never interpreted by cmd.exe.
  let r = spawnSync(cmd, args, opts);
  // Windows: tools installed only as .cmd/.bat shims need a shell; allow it only for plain args.
  if (r.error?.code === 'ENOENT' && process.platform === 'win32' && args.every((a) => SHELL_SAFE_ARG_RE.test(a))) {
    r = spawnSync([cmd, ...args].join(' '), { ...opts, shell: true });
  }
  return {
    ok: r.status === 0,
    stdout: r.stdout || '',
    stderr: r.stderr || '',
    status: r.status
  };
}

function fail(msg) {
  console.error(JSON.stringify({ error: msg }, null, 2));
  process.exit(1);
}
