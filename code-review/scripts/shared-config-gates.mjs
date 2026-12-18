/**
 * Shared-configuration gates for `--profile functional` (/verify-functional only).
 *
 * Module branches must not change the framework's common configuration on the side. These gates turn the
 * policy in references/ui-automation-functional.md §5 ("Shared configuration") into mechanical hits:
 *
 *   gate-weakened                       hook / script / CI / gate check removed or made non-failing
 *   env-check-loosened                  a key dropped from check-env / sync-env
 *   lint-rule-disabled                  eslint rule turned off, ignores added, eslint-disable added
 *   tsconfig-loosened                   strict flags turned off, exclude added
 *   format-ignore-added                 .prettierignore / .eslintignore ignores a non-generated path
 *   gitignore-secret-unignored          .env / auth / secrets no longer ignored (env templates such as .env.example allowed)
 *   harness-setting-changed             playwright.config timeout / workers / retries / grep / projects / skip
 *   env-example-account-key-off-pattern a second copy of an existing account in .env.example
 *   env-example-new-key                 any other new .env.example key (team decision, reuse first)
 *   env-example-key-removed-still-read  a key removed from .env.example that code still reads
 *   env-requirements-shared-block       BASE / WEBSITE / ADMIN / NON_SUPER_ADMIN / ALTERNATIVES edited or removed, or the file deleted
 *   env-requirements-other-module       another module's MODULE_ENV entry edited or removed
 *   runner-slot-rule-changed            SINGLE_SLOT_PERSONA_RE / KEEP_TOGETHER edited
 *   cleanup-safety-weakened             sweep age guard / own-mailbox / dry-run removed, or emails logged
 *   shared-change-in-module-pr          a module PR also changes shared files (split into its own PR)
 *
 * Heuristics only — the reviewer confirms or dismisses every hit. Paths are repo conventions;
 * a repo without these files gets no hits.
 */

export const SHARED_CONFIG_CATEGORY = 'shared-config';

/** Files the default core-change list misses; checked first in the functional profile. */
export const SHARED_EXTRA_AREAS = [
  {
    area: 'env',
    label: 'Environment / settings',
    risk: 'high',
    noImporters: true,
    test: /(?:^|\/)scripts\/(?:check-env[^/]*|sync-env[^/]*)\.[cm]?[jt]s$/i,
    check:
      'Env tooling changed — confirm env:check / env:sync still fail on a missing required key and print key names only.'
  },
  {
    area: 'tooling',
    label: 'Tooling / gates',
    risk: 'high',
    noImporters: true,
    test: /(?:^|\/)(?:\.husky\/[^/_][^/]*|\.github\/actions\/.+|scripts\/(?:lint-changed|check-[^/]+|npm-audit-ci|locator-modules|archive-reports)\.[cm]?[jt]s|scripts\/lib\/check-[^/]+|\.prettierignore|\.eslintignore|\.editorconfig|\.gitignore|\.lintstagedrc[^/]*|lint-staged\.config\.[cm]?js)$/i,
    check:
      'Gate / hook / repo tooling changed — confirm every check still runs and still fails the build; no hook skipped, no file newly ignored.'
  }
];

/** Default fix gate per shared-config rule id. */
export const SHARED_CONFIG_FIX_GATES = {
  'gate-weakened': 'mandatory',
  'env-check-loosened': 'mandatory',
  'lint-rule-disabled': 'mandatory',
  'tsconfig-loosened': 'mandatory',
  'format-ignore-added': 'mandatory',
  'gitignore-secret-unignored': 'mandatory',
  'harness-setting-changed': 'mandatory',
  'env-example-account-key-off-pattern': 'mandatory',
  'env-example-new-key': 'recommended',
  'env-example-key-removed-still-read': 'mandatory',
  'env-requirements-shared-block': 'mandatory',
  'env-requirements-other-module': 'mandatory',
  'runner-slot-rule-changed': 'recommended',
  'cleanup-safety-weakened': 'mandatory',
  'shared-change-in-module-pr': 'recommended'
};

const SEVERITY = {
  'env-example-new-key': 'Medium',
  'runner-slot-rule-changed': 'Medium',
  'shared-change-in-module-pr': 'Medium'
};

/** tests/<module>/ — setup and maintenance serve every module. */
const MODULE_DIR_RE = /^tests\/(?!setup\/|maintenance\/)([^/]+)\//;

const HOOK_RE = /(?:^|\/)\.husky\/[^/_][^/]*$/;
const CI_RE = /(?:^|\/)\.github\/(?:workflows|actions)\//;
const GATE_SCRIPT_RE = /(?:^|\/)scripts\/(?:lint-changed|check-[^/]+|npm-audit-ci|lib\/check-[^/]+)\.[cm]?[jt]s$/i;
const ENV_TOOL_RE = /(?:^|\/)scripts\/(?:check-env[^/]*|sync-env[^/]*)\.[cm]?[jt]s$/i;
const PACKAGE_RE = /(?:^|\/)package\.json$/;
const ESLINT_RE = /(?:^|\/)eslint\.config\.[cm]?[jt]s$|(?:^|\/)\.eslintrc[^/]*$/i;
const TSCONFIG_RE = /(?:^|\/)tsconfig[^/]*\.json$/i;
const IGNORE_FILE_RE = /(?:^|\/)\.(?:prettier|eslint)ignore$/;
const GITIGNORE_RE = /(?:^|\/)\.gitignore$/;
const PW_CONFIG_RE = /(?:^|\/)playwright\.config\.[cm]?[jt]s$/i;
const ENV_EXAMPLE_RE = /(?:^|\/)\.env\.example$/;
const ENV_REQ_RE = /(?:^|\/)utils\/env-requirements\.[cm]?[jt]s$/;
const RUNNER_RE = /(?:^|\/)scripts\/run-parallel\.[cm]?[jt]s$/;
const CLEANUP_RE = /(?:^|\/)utils\/cleanup\//;

/** Tokens that make a gate pass whatever happens. */
const WEAKEN_RE =
  /\|\|\s*(?:true|exit\s+0|echo\b)|--no-verify\b|\bexit\s+0\b|continue-on-error:\s*true|\bif:\s*(?:false\b|\$\{\{\s*false\s*\}\})|\bHUSKY=0\b|process\.exit\(\s*0\s*\)|process\.exitCode\s*=\s*0\b/i;
/** A step that runs a gate in CI. */
const CI_GATE_STEP_RE =
  /\b(?:npm\s+run|npx|node)\s+[\w:./-]*(?:lint|check|tsc|eslint|prettier|audit|playwright|verify)/i;
/** package.json script keys that are gates. */
const GATE_KEY_RE =
  /^\s*"((?:lint|check|typecheck|format:check|precommit|prepush|pre-commit|pre-push|prepare|test:ci)[\w:-]*)"\s*:/;
const LINT_STAGED_CMD_RE = /^\s*"(?:eslint|prettier|tsc)\b[^"]*",?\s*$/;
/** Lines in a gate script that make it fail. */
const FAIL_RE =
  /process\.exit\(\s*(?:[1-9]|code\b|status\b|failed\b)|process\.exitCode\s*=\s*(?:[1-9]|code\b|status\b)|\bthrow\s+new\b|\bfailed\s*=\s*true|\b(?:errors|problems|failures|missing)\.push\(/;
const ENV_NAME_RE = /['"`]((?:QA|FTS)_[A-Z0-9_]+|BASE_URL)['"`]/g;
const ESLINT_OFF_RE = /:\s*(?:['"]off['"]|0)\s*[,}\]]|\bignores\s*:|eslint-disable/;
const TS_LOOSE_RE =
  /"(?:strict|noImplicitAny|strictNullChecks|strictFunctionTypes|noUnused\w+|noImplicitReturns|noFallthroughCasesInSwitch|noUncheckedIndexedAccess)"\s*:\s*false|"exclude"\s*:/;
const GENERATED_RE =
  /^\/?(?:node_modules|dist|build|coverage|reports|playwright-report|test-results|allure-results|allure-report|blob-report|stlc-evidence|auth|\.tmp|\.parallel-run|\.cache)(?:\/|$)|\.(?:log|zip|png|jpe?g|webm|mp4|pdf|html)$|(?:^|\/)package-lock\.json$/i;
const SECRET_IGNORE_RE = /\.env\b|(?:^|\/)auth\b|storage[-_]?state|\.pem\b|\.key\b|secret|credential/i;
/** Env templates are meant to be committed; `!.env.example` is not a secret un-ignored. */
const ENV_TEMPLATE_RE = /\.env\.(?:example|sample|template)\b/gi;
const secretIgnoreLine = (text) => SECRET_IGNORE_RE.test(text.replace(ENV_TEMPLATE_RE, ''));
const HARNESS_RE =
  /\b(?:timeout|workers|retries|fullyParallel|grep|grepInvert|testIgnore|testMatch|forbidOnly|maxFailures|projects)\b|STLC_|\.skip\s*\(|\bskip\s*:/;
const ENV_KEY_LINE_RE = /^\s*#?\s*([A-Z][A-Z0-9_]*)\s*=/;
const ACCOUNT_KEY_RE = /EMAIL|PASSWORD|_MFA_|_USER(?:NAME)?(?:_|$)|DISPLAY_NAME|TOKEN|SECRET/;
/** QA_<PORTAL>_<PERSONA>_<FIELD>_<SLOT>, persona MFA answers, shared MFA defaults. */
const CANONICAL_ACCOUNT_RE =
  /^QA_(?:WEB|ADMIN)_[A-Z0-9_]+_(?:EMAIL|PASSWORD|DISPLAY_NAME|USER_ID)_\d+$|^QA_(?:WEB|ADMIN)_[A-Z0-9_]+_MFA_[A-Z0-9_]+$|^QA_MFA_[A-Z0-9_]+$/;
/**
 * Numbered or tool-specific copies of an account that already exists: QA_ADMIN2_*, FTS_USER2_*, QA_TAM_MFA_*,
 * a slot number in the middle (QA_ADMIN_SUPER_2_MFA_*: slot 2 reuses the shared MFA answers), _ALT / _COPY.
 */
const ACCOUNT_COPY_RE = /^(?:QA|FTS)_[A-Z]+\d+_|^QA_[A-Z]+_MFA_|_\d+_[A-Z]|_(?:ALT|COPY|OLD|NEW|BACKUP)(?:_|$)/;
/** Shared const blocks in utils/env-requirements.ts (every module uses them). */
const ENV_REQ_SHARED = new Set(['BASE', 'WEBSITE', 'ADMIN', 'NON_SUPER_ADMIN', 'ALTERNATIVES']);
const RUNNER_SLOT_NAMES = ['SINGLE_SLOT_PERSONA_RE', 'KEEP_TOGETHER'];
const CLEANUP_SAFETY_RE = /MIN_AGE|minAge|inWindow|ownMailbox|OWN_MAILBOX|DRY_RUN|dryRun|createdAt|olderThan|ageHours/;
const LOG_EMAIL_RE = /\b(?:log|logger|console|info|warn|step)\w*\.?\w*\([^)]*\bemail\b/i;
/** Shared areas a module PR should not touch (the core-change areas plus tooling). */
const SHARED_AREAS = new Set([
  'dependencies',
  'config',
  'env',
  'auth-login',
  'framework-core',
  'shared-helpers',
  'tooling'
]);
/** Readers searched for a removed .env.example key. */
const READER_RE = /^(?:utils|tests|pages|scripts|fixtures|locators)\//;

/**
 * @param {string} repo
 * @param {{ path: string, status: string, addedLines?: { line: number, text: string }[], removedLines?: { line: number, at?: number, text: string }[] }[]} files
 * @param {{ files: { path: string, area: string, deletions: number }[] }} core result of analyzeCoreChanges (module-owned files already split out)
 * @param {{ loadSources: (repo: string) => Map<string, string>, readFile: (repo: string, p: string) => string | null }} io
 */
export function sharedConfigGates(repo, files, core, io) {
  const out = [];
  const prModules = new Set(files.map((f) => norm(f.path).match(MODULE_DIR_RE)?.[1]).filter(Boolean));
  let sources = null;
  const getSources = () => (sources ??= io.loadSources(repo));
  /** Files with a rule hit of their own: explained already, not repeated in shared-change-in-module-pr. */
  const explained = new Set();
  /** env-requirements files whose every change sits in the PR's own module entry (allowed). */
  const envReqOwnOnly = new Set();

  const hit = (rule, file, l, hint, { removed = false, extra = '' } = {}) => {
    explained.add(norm(file.path));
    out.push({
      severity: SEVERITY[rule] || 'High',
      rule,
      category: SHARED_CONFIG_CATEGORY,
      fixGate: SHARED_CONFIG_FIX_GATES[rule],
      file: norm(file.path),
      line: l?.line ?? 1,
      status: file.status,
      scope: removed ? 'removed-lines' : 'added-lines-only',
      snippet: truncate(`${removed ? '- ' : ''}${(l?.text ?? '').trim()}${extra}`, 160),
      hint
    });
  };

  for (const file of files) {
    const p = norm(file.path);
    const added = (file.addedLines || []).filter((l) => !isComment(l.text, p));
    const removed = (file.removedLines || []).filter((l) => !isComment(l.text, p));
    const addedSet = new Set(added.map((l) => l.text.trim()));
    const dropped = (re) => removed.filter((l) => re.test(l.text) && !addedSet.has(l.text.trim()));
    const weakened = added.filter((l) => WEAKEN_RE.test(l.text));

    // --- Hooks ---------------------------------------------------------------
    if (HOOK_RE.test(p)) {
      if (file.status === 'deleted') {
        hit(
          'gate-weakened',
          file,
          null,
          'Git hook deleted — every author loses this pre-commit / pre-push check. Keep the hook; change the gate it runs in its own PR.'
        );
        continue;
      }
      const gone = dropped(/\S/);
      if (gone.length) {
        hit(
          'gate-weakened',
          file,
          gone[0],
          `Hook command removed (${gone.length} line(s)) — the check no longer runs before commit / push. Restore it, or move the change to an agreed tooling PR.`,
          { removed: true }
        );
      }
      if (weakened.length) {
        hit(
          'gate-weakened',
          file,
          weakened[0],
          'Hook made non-failing (|| true / exit 0 / --no-verify / HUSKY=0) — a failing check would no longer stop the commit or push.'
        );
      }
      continue;
    }

    // --- package.json scripts and lint-staged --------------------------------
    if (PACKAGE_RE.test(p)) {
      const addedKeys = new Set(added.map((l) => l.text.match(GATE_KEY_RE)?.[1]).filter(Boolean));
      const goneKeys = removed.filter((l) => {
        const key = l.text.match(GATE_KEY_RE)?.[1];
        return key && !addedKeys.has(key);
      });
      if (goneKeys.length) {
        hit(
          'gate-weakened',
          file,
          goneKeys[0],
          `Gate script removed from package.json (${goneKeys.map((l) => l.text.match(GATE_KEY_RE)[1]).join(', ')}) — hooks / CI that call it stop checking. Keep the script.`,
          { removed: true }
        );
      }
      const weakKeys = added.filter((l) => GATE_KEY_RE.test(l.text) && WEAKEN_RE.test(l.text));
      if (weakKeys.length) {
        hit(
          'gate-weakened',
          file,
          weakKeys[0],
          'Gate script made non-failing (|| true / exit 0 / --no-verify) — it now passes whatever the result.'
        );
      }
      const goneStaged = dropped(LINT_STAGED_CMD_RE);
      if (goneStaged.length) {
        hit(
          'gate-weakened',
          file,
          goneStaged[0],
          'lint-staged command removed — staged files are no longer linted / formatted on commit.',
          { removed: true }
        );
      }
      continue;
    }

    // --- CI workflows and actions --------------------------------------------
    if (CI_RE.test(p)) {
      const goneSteps = dropped(CI_GATE_STEP_RE);
      if (file.status === 'deleted' || goneSteps.length) {
        hit(
          'gate-weakened',
          file,
          goneSteps[0] ?? null,
          file.status === 'deleted'
            ? 'CI workflow / action deleted — confirm the gates it ran still run elsewhere.'
            : `CI gate step removed (${goneSteps.length}) — Quality / regression CI stops running it.`,
          { removed: Boolean(goneSteps.length) }
        );
      }
      if (weakened.length) {
        hit(
          'gate-weakened',
          file,
          weakened[0],
          'CI step made non-failing (continue-on-error / || true / if: false) — a failing gate turns green.'
        );
      }
      continue;
    }

    // --- Env tooling (check-env / sync-env) ----------------------------------
    if (ENV_TOOL_RE.test(p)) {
      const addedNames = new Set(added.flatMap((l) => [...l.text.matchAll(ENV_NAME_RE)].map((m) => m[1])));
      const goneNames = removed.filter((l) => [...l.text.matchAll(ENV_NAME_RE)].some((m) => !addedNames.has(m[1])));
      if (goneNames.length) {
        hit(
          'env-check-loosened',
          file,
          goneNames[0],
          'Key dropped from the env check / sync list — a missing value is no longer reported before the run. Keep the key unless the team retired it.',
          { removed: true }
        );
      }
    }

    // --- Gate scripts (lint-changed, check-*, npm-audit-ci) -------------------
    if (GATE_SCRIPT_RE.test(p) || ENV_TOOL_RE.test(p)) {
      if (file.status === 'deleted') {
        hit(
          'gate-weakened',
          file,
          null,
          'Gate script deleted — confirm nothing (package.json, hooks, CI) still relies on it.'
        );
        continue;
      }
      const goneFail = dropped(FAIL_RE);
      if (goneFail.length) {
        hit(
          'gate-weakened',
          file,
          goneFail[0],
          `Failure path removed from a gate script (${goneFail.length} line(s)) — it may now pass when it should fail. Confirm with the author.`,
          { removed: true }
        );
      }
      if (weakened.length) {
        hit(
          'gate-weakened',
          file,
          weakened[0],
          'Gate script now exits 0 / swallows failure — the check passes whatever it finds.'
        );
      }
      continue;
    }

    // --- Lint / type / format configuration ----------------------------------
    if (ESLINT_RE.test(p)) {
      const off = added.filter((l) => ESLINT_OFF_RE.test(l.text));
      if (off.length) {
        hit(
          'lint-rule-disabled',
          file,
          off[0],
          `ESLint rule turned off / files ignored (${off.length} line(s)) — applies to every module. Fix the code instead, or agree the rule change in its own PR.`
        );
      }
      continue;
    }
    if (TSCONFIG_RE.test(p)) {
      const loose = added.filter((l) => TS_LOOSE_RE.test(l.text));
      if (loose.length) {
        hit(
          'tsconfig-loosened',
          file,
          loose[0],
          'TypeScript check loosened (strict flag false / exclude added) — `tsc --noEmit` stops catching errors for the whole repo.'
        );
      }
      continue;
    }
    if (IGNORE_FILE_RE.test(p)) {
      const ignored = added.filter((l) => l.text.trim() && !GENERATED_RE.test(l.text.trim()));
      if (ignored.length) {
        hit(
          'format-ignore-added',
          file,
          ignored[0],
          `Non-generated path added to ${p.split('/').pop()} — those files skip Prettier / ESLint in lint:changed. Format the files instead.`
        );
      }
      continue;
    }
    if (GITIGNORE_RE.test(p)) {
      const unignored = [
        ...dropped(SECRET_IGNORE_RE)
          .filter((l) => secretIgnoreLine(l.text))
          .map((l) => ({ l, removed: true })),
        ...added.filter((l) => /^\s*!/.test(l.text) && secretIgnoreLine(l.text)).map((l) => ({ l, removed: false }))
      ];
      if (unignored.length) {
        hit(
          'gitignore-secret-unignored',
          file,
          unignored[0].l,
          '.env / auth / secret files are no longer ignored — they can be committed. Restore the ignore rule.',
          { removed: unignored[0].removed }
        );
      }
      continue;
    }

    // --- Playwright harness ----------------------------------------------------
    if (PW_CONFIG_RE.test(p)) {
      const changed = [
        ...added.map((l) => ({ l, removed: false })),
        ...dropped(HARNESS_RE).map((l) => ({ l, removed: true }))
      ].filter(({ l }) => HARNESS_RE.test(l.text));
      if (changed.length) {
        hit(
          'harness-setting-changed',
          file,
          changed[0].l,
          `playwright.config harness setting changed (${changed.length} line(s): timeout / workers / retries / grep / projects / skip / STLC_*) — allowed only for a new top-level test area or an agreed harness change, in its own PR.`,
          { removed: changed[0].removed, extra: changed.length > 1 ? ` (+${changed.length - 1} more)` : '' }
        );
      }
      continue;
    }

    // --- .env.example ------------------------------------------------------------
    if (ENV_EXAMPLE_RE.test(p)) {
      const key = (l) => l.text.match(ENV_KEY_LINE_RE)?.[1];
      const addedKeys = new Map();
      for (const l of file.addedLines || []) if (key(l) && !addedKeys.has(key(l))) addedKeys.set(key(l), l);
      const removedKeys = new Map();
      for (const l of file.removedLines || []) if (key(l) && !removedKeys.has(key(l))) removedKeys.set(key(l), l);

      for (const [name, l] of addedKeys) {
        if (removedKeys.has(name)) continue; // edited comment / placeholder, same key
        // QA_RUNTIME_* configure runtime-created users (not an account), so they are only a new key.
        const account = ACCOUNT_KEY_RE.test(name) && !/^QA_RUNTIME_/.test(name);
        if (account && (!CANONICAL_ACCOUNT_RE.test(name) || ACCOUNT_COPY_RE.test(name))) {
          hit(
            'env-example-account-key-off-pattern',
            file,
            l,
            `\`${name}\` looks like a second copy of an account that already exists. Reuse a documented slot (QA_<PORTAL>_<PERSONA>_<FIELD>_<N>, shared QA_MFA_DEFAULT_*) through utils/env.ts instead of a new key.`
          );
        } else {
          hit(
            'env-example-new-key',
            file,
            l,
            `New key \`${name}\` — confirm the team agreed it and no documented key already holds this value; add it to the module entry in utils/env-requirements.ts.`
          );
        }
      }
      const gone = [...removedKeys].filter(([name]) => !addedKeys.has(name));
      if (gone.length) {
        const src = getSources();
        for (const [name, l] of gone) {
          const re = new RegExp(`\\b${name}\\b`);
          const readers = [...src.entries()]
            .filter(([f, text]) => READER_RE.test(f) && !/env-renames\./.test(f) && re.test(text))
            .map(([f]) => f);
          if (readers.length) {
            hit(
              'env-example-key-removed-still-read',
              file,
              l,
              `\`${name}\` removed from .env.example but still read in ${readers.length} file(s) (${readers.slice(0, 3).join(', ')}) — other branches / people lose the documentation. Keep the line until no branch reads it.`,
              { removed: true }
            );
          }
        }
      }
      continue;
    }

    // --- utils/env-requirements.ts -------------------------------------------------
    if (ENV_REQ_RE.test(p)) {
      if (file.status === 'deleted') {
        hit(
          'env-requirements-shared-block',
          file,
          null,
          'utils/env-requirements.ts deleted — every module loses its env check (env:check / env:sync --module). Keep the file.'
        );
        continue;
      }
      const lines = io.readFile(repo, p)?.split(/\r?\n/);
      if (!lines) continue;
      const shared = new Map();
      const others = new Map();
      // Every changed line must sit in the PR's own MODULE_ENV entry for the file to count as allowed.
      let ownOnly = Boolean(prModules.size);
      const place = (where, l, isRemoved) => {
        if (!where) {
          ownOnly = false;
          return;
        }
        if (ENV_REQ_SHARED.has(where.name)) {
          if (!shared.has(where.name)) shared.set(where.name, { l, removed: isRemoved });
          ownOnly = false;
        } else if (where.name === 'MODULE_ENV' && where.member) {
          if (prModules.size && !prModules.has(where.member)) {
            if (!others.has(where.member)) others.set(where.member, { l, removed: isRemoved });
            ownOnly = false;
          }
        } else {
          ownOnly = false;
        }
      };
      for (const l of added) {
        if (!l.text.trim()) continue;
        if (lines[l.line - 1]?.trim() !== l.text.trim()) {
          ownOnly = false; // stale tree: cannot place the line
          continue;
        }
        place(enclosing(lines, l.line - 1), l, false);
      }
      // Removed lines carry old-file numbers; `at` is where the deletion sits in the new file.
      // A removed member key (`  'mod': {`) names its entry itself; other lines take the block above them.
      // Within one run of removed lines, a removed declaration or member key owns the lines after it.
      // `at` only means something when the local tree is the PR head: it must be in range and the
      // line before it must match the diff. Otherwise only the removed text itself can be used.
      const fits = (l) =>
        l.at > 1 &&
        l.at - 1 <= lines.length &&
        (l.prev === null || l.prev === undefined || lines[l.at - 2]?.trim() === l.prev.trim());
      let owner = null;
      let prevLine = -2;
      for (const l of removed) {
        if (l.line !== prevLine + 1) owner = null;
        prevLine = l.line;
        if (!l.text.trim()) continue;
        const decl = l.text.match(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/)?.[1];
        const key = l.text.match(/^ {2}['"]?([\w-]+)['"]?\s*:/)?.[1];
        const above = fits(l) ? enclosing(lines, l.at - 2) : null;
        if (l.at > 1 && !fits(l)) ownOnly = false; // stale tree: cannot place the line
        if (decl) owner = { name: decl, member: null };
        else if (key && (owner?.name ?? above?.name) === 'MODULE_ENV') owner = { name: 'MODULE_ENV', member: key };
        else if (key && owner) owner = { ...owner, member: null };
        place(owner ?? above, l, true);
      }
      for (const [name, { l, removed: r }] of shared) {
        hit(
          'env-requirements-shared-block',
          file,
          l,
          `Shared block \`${name}\` changed — every module's env check uses it. Change it only with team agreement, in its own PR to the default branch.`,
          { removed: r }
        );
      }
      for (const [mod, { l, removed: r }] of others) {
        hit(
          'env-requirements-other-module',
          file,
          l,
          `Entry of module \`${mod}\` changed by a PR for ${[...prModules].join(', ')} — each module edits only its own entry.`,
          { removed: r }
        );
      }
      if (ownOnly) envReqOwnOnly.add(p);
      continue;
    }

    // --- scripts/run-parallel.mts slot rules ----------------------------------------
    if (RUNNER_RE.test(p)) {
      const lines = io.readFile(repo, p)?.split(/\r?\n/) ?? [];
      const touched = [
        ...added.filter((l) => {
          if (RUNNER_SLOT_NAMES.some((n) => l.text.includes(n))) return true;
          if (lines[l.line - 1]?.trim() !== l.text.trim()) return false;
          return RUNNER_SLOT_NAMES.includes(enclosing(lines, l.line - 1)?.name);
        }),
        ...removed.filter((l) => RUNNER_SLOT_NAMES.some((n) => l.text.includes(n)))
      ];
      if (touched.length) {
        hit(
          'runner-slot-rule-changed',
          file,
          touched[0],
          'SINGLE_SLOT_PERSONA_RE / KEEP_TOGETHER changed — it decides which specs share a worker or run solo for every module. Confirm the team agreed it (a spec using a _2 slot or a shared throw-away account needs it).'
        );
      }
      continue;
    }

    // --- utils/cleanup/** safety rules ----------------------------------------------
    if (CLEANUP_RE.test(p)) {
      const gone = dropped(CLEANUP_SAFETY_RE);
      if (gone.length) {
        hit(
          'cleanup-safety-weakened',
          file,
          gone[0],
          'Sweep safety rule removed (age guard / own-mailbox check / dry run) — the sweeper could delete records another run still uses. Keep the guard.',
          { removed: true }
        );
      }
      const logsEmail = added.filter((l) => LOG_EMAIL_RE.test(l.text));
      if (logsEmail.length) {
        hit('cleanup-safety-weakened', file, logsEmail[0], 'Sweep now logs emails — log ids and names only.');
      }
    }
  }

  // --- A module PR that also changes shared files ---------------------------------------
  if (prModules.size) {
    const sharedFiles = (core?.files || []).filter((f) => {
      if (!SHARED_AREAS.has(f.area) || explained.has(f.path)) return false;
      if (ENV_REQ_RE.test(f.path) && envReqOwnOnly.has(f.path)) return false; // own module entry only: allowed
      const file = files.find((x) => norm(x.path) === f.path);
      // Registering a module / exporting its test data: allowed when nothing existing is removed.
      if (/(?:^|\/)utils\/test-modules\.[cm]?[jt]s$/.test(f.path) && onlyAdds(file)) return false;
      if (/(?:^|\/)utils\/test-data\/index\.[cm]?[jt]s$/.test(f.path) && onlyAdds(file)) {
        if ((file?.addedLines || []).every((l) => !l.text.trim() || /^\s*export\b/.test(l.text))) return false;
      }
      return true;
    });
    if (sharedFiles.length) {
      const first = files.find((x) => norm(x.path) === sharedFiles[0].path) || {
        path: sharedFiles[0].path,
        status: 'modified'
      };
      const list = sharedFiles.map((f) => f.path);
      out.push({
        severity: 'Medium',
        rule: 'shared-change-in-module-pr',
        category: SHARED_CONFIG_CATEGORY,
        fixGate: SHARED_CONFIG_FIX_GATES['shared-change-in-module-pr'],
        file: sharedFiles[0].path,
        line: first.addedLines?.[0]?.line ?? 1,
        status: first.status,
        scope: 'file',
        snippet: truncate(list.slice(0, 8).join(', ') + (list.length > 8 ? ` (+${list.length - 8} more)` : ''), 160),
        hint: `Module PR (${[...prModules].join(', ')}) also changes ${list.length} shared file(s). Move shared changes to their own small PR to the default branch, say why in its description, and let branches merge that branch — or confirm each one is required here.`
      });
    }
  }

  return out;
}

/** Every removed line comes back unchanged, or its quoted values all still appear in the added lines. */
function onlyAdds(file) {
  if (!file) return false;
  const addedText = (file.addedLines || []).map((l) => l.text).join('\n');
  const addedSet = new Set((file.addedLines || []).map((l) => l.text.trim()));
  return (file.removedLines || []).every((l) => {
    const t = l.text.trim();
    if (!t || addedSet.has(t)) return true;
    const quoted = [...t.matchAll(/(['"`])([^'"`]+)\1/g)].map((m) => m[2]);
    return quoted.length > 0 && quoted.every((q) => addedText.includes(q));
  });
}

/** Nearest top-level declaration above line idx, and the 2-space-indented member key inside it. */
function enclosing(lines, idx) {
  let member = null;
  for (let i = Math.min(idx, lines.length - 1); i >= 0; i--) {
    const t = lines[i] ?? '';
    if (member === null) {
      const m = t.match(/^ {2}['"]?([\w-]+)['"]?\s*:\s*\{/);
      if (m) member = m[1];
    }
    const d = t.match(/^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/);
    if (d) return { name: d[1], member };
    if (/^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type)\b/.test(t)) return null;
  }
  return null;
}

function isComment(text, p) {
  const t = text.trim();
  if (!t) return true;
  if (/\.(?:ya?ml|sh)$|(?:^|\/)\.husky\/|ignore$|\.env\.example$/.test(p) || !/\.[a-z]+$/i.test(p)) {
    return t.startsWith('#') && !/^#\s*[A-Z][A-Z0-9_]*\s*=/.test(t); // `# KEY=` documents a key
  }
  return /^(?:\/\/|\/\*|\*)/.test(t);
}

function norm(p) {
  return p.replace(/\\/g, '/');
}

function truncate(s, n) {
  return s.length <= n ? s : s.slice(0, n - 1) + '…';
}
