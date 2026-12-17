# Core test rules (UI + API)

Universal laws for every test-automation repo. Stack rules extend them: [ui.md](ui.md) (Playwright UI / e2e) and [api.md](api.md) (API). A repo's own `AGENTS.md` wins on a local detail. **A test that cannot fail is not a test.**

Rule ids (`C-n`) are cited by `/pr-code-review`, `/verify-code` and the review overlay.

## Four laws

| Id  | Law               | Meaning                                                                                                                |
| --- | ----------------- | ---------------------------------------------------------------------------------------------------------------------- |
| C-1 | Genuine assertion | Every test asserts an outcome that can fail. No tautology.                                                             |
| C-2 | State-driven sync | Wait on UI, URL, response or state. Never on time.                                                                     |
| C-3 | Encapsulation     | Helpers, page objects and clients never assert (UI: `expect`; API: no `expect` in `assert`). Specs own the assertions. |
| C-4 | Zero side-effects | Isolated tests, unique data, teardown restores what the test changed.                                                  |

## Rules

### Assertions (C-1)

- **C-1.1** Forbidden because they cannot fail: `expect(true).toBe(true)`, `expect(x || true)`, `length >= 0`, a test with no assertion, a placeholder-only `test()`.
- **C-1.2** No `if (cond) { assert... }` that passes when `cond` is false. Assert with a web-first / waiting assertion, or fail.
- **C-1.3** Assert a specific locator, text, URL, status, value, count or disabled state. Not "something loaded", not toast-only: after a save/update/cancel, reopen or re-read and assert the persisted value.
- **C-1.4** A negative case must fail when the product or account does not meet the expected state. Never skip it or rewrite it as a positive test.
- **C-1.5** Never weaken or remove an assertion to turn a run green. A real product bug stays a failing test.
- **C-1.6** `localeCompare(...) >= 0` is a real sort check; `length >= 0` is not.

### Waits (C-2)

- **C-2.1** `waitForTimeout`, `setTimeout` as a sleep, `page.pause()`: banned.
- **C-2.2** Wait on `toBeVisible/Enabled/Hidden`, `toHaveURL`, `waitFor({state})`, `waitForResponse` / `waitForURL`, spinner detach, or (API) the response itself.
- **C-2.3** Register a response listener **before** the action that triggers it. Then assert the status (and payload when the case claims it) **and** the visible/persisted outcome.
- **C-2.4** Do not raise timeouts, add `retries`, or add `{ force: true }` to hide a missing element, bad locator or missing data.

### Secrets and environment

- **C-3.1** Passwords, tokens, MFA / security answers and keys come only from the repo's env module (UI: `utils/env.ts`; API: `config/env.ts`). Missing required value: **throw a clear error naming the variable**. Never `process.env.X || 'fallback'`, never a personal answer committed in git.
- **C-3.2** No new `process.env` read in specs, pages or helpers.
- **C-3.3** Never commit `.env`, `auth/*.json`, evidence binaries, report output or result JSON. `.env.example` holds placeholders only; every new variable is documented there.
- **C-3.4** Never print or attach secrets (headers, tokens, `.env` values). Evidence is redacted.
- **C-3.5** Escape every RegExp metacharacter when building a pattern from a URL or input: `replace(/[.*+?^${}()|[\]\\]/g, '\\$&')`. A partial escape (`replace(/\//g, '\\/')`) is a finding.

### Isolation and cleanup (C-4)

- **C-4.1** Each test runs alone, in any order, in parallel. No dependence on another test's rows, filters, writes or landing page.
- **C-4.2** New entities get unique runtime names (UI: tagged `Automation`, e.g. `runtimeName('Note')`; never a static `Test Note`). Test data lives in the data files, not in specs.
- **C-4.3** Capture the original value **before** mutating. Restore **that** value in `finally` / `afterEach` / `cleanup.register`, also when the assertion fails. Never hard-code the end state. Post-restore asserts compare against the captured original only.
- **C-4.4** Mutating preferences, restrictions and shared settings are restored before the test ends.
- **C-4.5** Information-gap checks (screen vs list payload) never write to the stage database.
- **C-4.6** Request interception (`page.route`, blocked URLs) is wrapped so the handler is always removed (`withBlockedUrl()` or `try`/`finally`).

### Skips and product mismatches

- **C-5.1** Never use `test.skip` / `fixme` to hide a missing role, missing control, missing data or an unmet product check. Missing role / env / fixture: **throw** a clear `[Account gap]` or `[Security Error]` naming what is missing. (Documented API exceptions: [api.md](api.md) §Data, writes and cleanup.)
- **C-5.2** Stage behaviour differs from the Excel / RCA sheet or TC: **record the mismatch and fail** (UI: `recordSettingsProductRca` + `throw`; API: `known-defects.ts` entry). Never turn it into a pass.
- **C-5.3** Do not mark the known stage mismatches as passes unless the product or account actually changed: settings TC-SET-005, 032, 042, 044, 045–049, 051; location LOC-024, 025, 034, 035; plus logout session, tooltip, payload vs table, narrow alignment, CSV vs on-screen sort.

### Suite and PR gates

- **C-6.1** One Playwright process at a time, `workers: 1` for suite runs (API: one run per checkout, `.run.lock`). Clear `STLC_ONE_CASE` and `STLC_CASE_GREP` before a full run. On PowerShell pass `cmd /c` a single-quoted command so `|` in `--grep` is not a pipe.
- **C-6.2** Do not edit repo-wide configuration (`playwright.config.ts`, env module, `package.json`, `.env.example`, lint/CI scripts, hooks) to work around one failing test, a local quirk or a one-off timeout. Config changes are in scope only when the task needs them, and are called out in the PR.
- **C-6.3** Before a PR: the repo's gate passes (UI: `npm run lint:changed`, `check:locators`; API: `npm run check`, `npm run test:unit`), no `.only`, no unused imports/locals, Prettier-formatted, no secrets, no tautology, no conditional skip, no oversized fixture (fixtures are 20–50 line stubs).
- **C-6.4** Dismiss tool findings with evidence; never weaken hooks or skip checks to green a PR.

