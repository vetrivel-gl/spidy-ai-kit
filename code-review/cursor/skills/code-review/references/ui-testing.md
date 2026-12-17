# UI testing lens (Playwright)

Use when scan `meta.primaryKind` is **`ui-automation`** or **`e2e-regression`**. Prefer the package `AGENTS.md` when it names roles, case ids, session keys, or data tags. **Review only — do not edit code.** Do not apply API-schema rules unless those files are in the diff.

## 1. Four foundational laws (P0/P1)

| Law               | Rule                                                                                                            | Severity if broken |
| ----------------- | --------------------------------------------------------------------------------------------------------------- | ------------------ |
| Genuine Assertion | A test that cannot fail is dead code. Ban tautologies (`expect(true)`, `\|\| true`, length `>= 0`).             | Critical/High      |
| State-Driven Sync | Ban `waitForTimeout` / sleep. Use web-first waits (`toBeVisible`, `toBeEnabled`, `waitForResponse`).            | High               |
| Encapsulation     | `pages/*.ts` = actions/locators only; `tests/**/*.spec.ts` owns every `expect()`.                               | High               |
| Zero Side-Effects | Isolated runs, unique timestamped names (use the tag `AGENTS.md` requires, if any), teardown/restore mutations. | High               |

## 2. Security & sessions

### 2.1 No plaintext credentials / MFA in git (Critical)

- Never `process.env.X || '<personal answer>'`-style personal MFA/password fallbacks.
- Require env; `throw` clear `[Security Error]` if missing.
- Never commit `.env` or `auth/*.json`.

### 2.2 Session storage (Critical)

- Do not write a raw session JSON into browser storage. Sign in through the project's login helper so the app stores the session the way production does.
- If `AGENTS.md` names the storage key, a raw `setItem` of that key is **Critical**.

### 2.3 Role matrix & session isolation (High)

Keep one storage state per role under `auth/` (local/CI artifacts — do not commit). Role names come from the package `AGENTS.md`. Do not mix two roles in one file.

**Zero ping-pong:** do not open unrelated admin URLs + sleep to “prove” session. Open the **target** page and wait for its shell (menu/table).

Lost admin session (bounce to website `/login`) → re-login; never `test.skip` and never inject stale admin state onto the website page.

**Role must drive the test (High / Mandatory):** if the case is TAM / restricted-admin / client-user access control, the fixture (or storage state) for that role must be what runs the steps. Checking `process.env.QA_*` then still using default `adminUser` / `websiteUser` is a miss — the named role is never exercised. Example: "Regular user cannot open Company Profile" run as `websiteUser`, the Company Admin that another case proves _can_ open it — it fails because of who is logged in, not because of the product.

**Role fixtures must be real (High / Mandatory):** a role fixture signs that role in from its own credentials, or throws `[Account gap] … Set QA_<ROLE>_* in the local .env file.` A fixture that always throws (stubs such as `unavailableRole(...)`), or env vars that are read but never wired to a fixture, means the case can never run in any environment. Never work around a missing fixture by signing one role in on another role's page (e.g. a super user on the `websiteUser` page) — that mixes sessions and ends the other role's login.

## 3. POM / BasePage

- Every page object extends `BasePage` (`open()`, `pageTitle`, `waitForUiIdle()`, notification locators).
- Locators: `getByRole` > `getByLabel` > `getByTestId` > stable CSS/text.
- Actions return `Promise<void>`, primitives, or `Locator` — never `expect` / `expect.poll`.

## 4. Ant Design v6

- **Select:** never native `selectOption` on `.ant-select`. Click trigger → visible `.ant-select-dropdown:not(.ant-select-dropdown-hidden).last()` → option → wait hidden.
- **Table:** wait `.ant-table-tbody > tr.ant-table-row` or spin detach. Filter: last visible `.ant-table-filter-dropdown`. Column Search often needs **Enter**; a second Search click can hang.
- **Modal:** `.ant-modal-content` with title → footer button → wait hidden. Confirms may be `.ant-popconfirm` / `.ant-popover`.
- Disabled links may use `ant-typography-disabled` without `aria-disabled` — assert the class when that is the DOM.

## 5. Assertions & negative tests

- No conditional `if (await x.isVisible()) { expect... }` or `isVisible().catch(() => false)`.
- Invalid input → validation text **and** disabled submit.
- Access control → forbidden control absent **and** URL not the protected page; if the account still sees it, the test **fails** (do not skip).
- **Do not weaken a known product bug into a pass (High / Mandatory):** if `AGENTS.md` lists the mismatch, keep the real failure. Do not soft-pass, skip, or assert a weaker value just to stay green — unless the product or the account actually changed.

### 5.1 False greens — Blocked vs Pass (High / Mandatory)

- Missing credentials, env, **role account**, or **required** seed/access data → **fail / Blocked**, never Pass. Throw (`[Security Error]`, `[Account gap]`) or fail the test. Do not `test.skip`, default literals, or continue into a weaker assert.
- If the case needs a precondition (account flag, seed row, import access, archived vs live record), **check it first**. Missing data is Blocked/fail — not a green run on whatever happens to be on screen.
- Do not “fix” missing data or a wrong locator by raising `timeout` / `test.setTimeout` / retries.
- Do not fall back to asserting only a **CSV header**, **any** table row, or any toast when the case claims a specific record or value.
- Known defects must stay **failed/visible** (not a clean Pass). Unconditional `test.fail(true)` is allowed only while that defect is open; **remove it when the defect is fixed** so the test asserts the product again.
  - Playwright reports an expected failure as **passed**, so every `test.fail` needs the open defect named in its reason, and the defect must stay visible in the run report (scan: `test-fail-reports-pass`, Recommended — confirm it).
  - A `test.fail(...)` switched on **inside** the test body after a runtime check (e.g. "the JPG preview appeared, so mark it expected-fail") is not the allowed case: it turns the bug green exactly when it reproduces → **High / Mandatory**. Let the assertion fail.

### 5.2 Tests that claim more than they check (High / Mandatory)

- **Title matches the assertions.** A test named for a behaviour (e.g. "30-minute admin session timeout") must assert that behaviour. A placeholder that checks something else must be renamed to what it checks, or fail (`[Blocked] …`) until the behaviour is really tested — never pass under the bigger claim.
- **An isolation / "unchanged" assert must be able to fail.** It targets an entity the action could have changed. Renaming a throwaway company and then asserting that an unrelated user's profile is unchanged can never fail — it is a tautology by construction. Assert the entity that is actually at risk (e.g. the change is visible where it must be, and absent from the other tenant).
- **The surface in the title is the surface used.** "Update … on Company Profile page" uses that page, not an admin form that reaches the same data.

## 6. Network & flakiness

1. Register `waitForResponse` **before** the click/save.
2. Perform action.
3. Assert response status (and payload when claimed).
4. Assert UI persistence (not toast-only) — reopen/row cell as needed.
5. **Unblock network stubs (High / Mandatory):** `blockUrlPattern` / `page.route` must be cleared in `finally` (prefer a `withBlockedUrl` helper). An unpaired block leaks into later tests.

## 7. Data hygiene

- Timestamped names; `finally` / `afterEach` cleanup **even when asserts fail**.
- **Runtime records use a unique name (High / Mandatory):** users, companies, notes, roles, tags and rows created by a test include a timestamp. If `AGENTS.md` requires a cleanup tag, the name includes that tag so leftovers can be found. A static name such as `Test Note` is a finding.
- **Tests are independent (High / Mandatory):** a test never reads data another test created or relies on run order. It creates its own timestamped data (or uses a stable, protected fixture record), so it passes alone, in any order, and in a parallel shard.
- **Destructive actions only on the test's own records (High / Mandatory):** delete / deactivate / reactivate / bulk-edit target a record the test created or a **dedicated** seed record named in test data — never "the first list row that passes a check". An arbitrary-row test can delete real shared data.
- **Seed and protected records are not mutated (High / Mandatory):** a case that must change a seed record (e.g. reactivate the seed deleted user) restores it in `finally`, or it only works once. Prefer creating a fresh record for the case.
- **Dates come from today (Medium / Recommended):** contract, picker and expiry dates are derived from the current date (test-data helpers such as `monthDay(...)`). A literal like `'2026-10-10'` expires — the picker blocks past months and the case breaks on a calendar date (scan: `hardcoded-date-literal`; dismiss fixed historical ranges that cannot expire).
- **`isVisible({ timeout })` does not wait (Medium / Recommended):** Playwright ignores that timeout and answers immediately. Use `locator.waitFor({ state: 'visible', timeout })` or a web-first `expect` (scan: `isvisible-timeout-ignored`).
- Fixtures ≈ 20–50 lines; no multi-thousand-line XML/JSON stubs.
- Info-gap checks: compare UI vs list payload; do not write stage DB.
- **Restore the captured original, not a hard-coded end state (High / Mandatory):** prefs, country/company restrictions, notes, users, observations, email subjects — read before mutate, restore that value in `finally`. Forcing e.g. “Australia unrestricted” or a fixed subject when that was not pre-test state pollutes shared stage and causes order-dependent flakes.
- Created entities (users/notes/rows) without teardown → High / Mandatory.
- **Missing restore entirely (High / Mandatory):** a test that edits Country Notes, prefs, restrictions, email subjects, users, or observations and has **no** `finally` / `afterEach` restore leaves shared stage dirty — same severity as a hard-coded restore.
- **`finally` must finish required restore:** if a teardown UI step fails (closed page, missing dialog), still run the rest of restore. Do not skip deactivate/unblock because an earlier click threw.

## 8. Suite / CI hygiene (when config or run scripts change)

- One Playwright process; prefer `workers: 1` unless `AGENTS.md` says otherwise.
- Clear any single-case filter env vars named in `AGENTS.md` before a full suite run.
- On PowerShell, wrap `--grep` with `|` via `cmd /c` and a single-quoted command so `|` is not a shell pipe.
- **Timeouts (Recommended, when config is in the diff):** default test timeout **60s**. Login/auth fixture may use a **separate** longer timeout. **180s / 300s** only for documented long-running cross-portal journeys — not a global bump to hide flakes.
- **Artifacts (Recommended, when `playwright.config` is in the diff):** screenshot / video / trace **retain-on-failure** (or equivalent), not `on` for every test.
- **CI (Recommended, when workflows are in the diff):** small smoke on PR; full suite nightly. Not a blocker on a test-only PR.

## 9. Pre-submission / review checklist

### 9.0 Pre-push gate (Mandatory)

**Mandatory before push. If any box fails, do not open the PR.** Each box maps to a rule above; a failing box is a **Mandatory** finding (verdict `DO NOT MERGE`).

Asserts

- [ ] Every test can fail for the right reason (no tautology, no `|| true`, no length `>= 0`, no empty test) — §1, §5
- [ ] No `if (visible) expect` / `isVisible().catch` skip that passes when the control is missing — §5
- [ ] Save/update/cancel is not toast-only — reopen and assert the persisted value — §6
- [ ] No CSV-header / any-row / any-toast fallback for a claimed record — §5.1
- [ ] Negatives: validation text **and** disabled submit; access control: control absent **and** wrong URL — §5
- [ ] Known product bugs stay failed — not skipped or weakened to green — §5, §5.1

Data / Blocked vs Pass

- [ ] Missing env, credentials, role, or required seed → throw / fail (Blocked), never Pass — §5.1
- [ ] No `test.skip` to hide a gap — §5.1
- [ ] No `process.env.X || 'secret fallback'` — §2.1
- [ ] Do not raise timeout/retries to hide missing data or a bad locator — §5.1

Waits / network

- [ ] No `waitForTimeout` / sleep — §1
- [ ] `waitForResponse` registered before the action; assert status and UI — §6
- [ ] `page.route` / `blockUrlPattern` unblocked in `finally` (`withBlockedUrl`) — §6

POM / isolation

- [ ] No `expect()` in `pages/` — §1, §3
- [ ] Unique timestamped names (plus the project tag from `AGENTS.md`, if any); tests do not depend on another test's data — §7
- [ ] Mutating tests restore the captured original in `finally` / `afterEach` (even on failure) — §7
- [ ] Access-control case uses that role's fixture — §2.3

Secrets

- [ ] No `.env`, `auth/*.json`, tokens, or MFA in git — §2.1
- [ ] No raw session JSON written into storage — §2.2
- [ ] RegExp from URL/input fully escaped — §9

Step logging (when the diff adds or changes step logs)

- [ ] Logs added without changing actions, asserts, awaits or cleanup; every `ok(...)` awaited and never swallowed — §10
- [ ] No secrets, emails, payloads or `.env` values in log text or data — §10

### Security

- [ ] No MFA/password/token fallbacks in git
- [ ] No `.env`, `auth/*.json`, tokens or MFA answers committed
- [ ] Env fail-fast; no raw session writes
- [ ] RegExp metacharacters fully escaped

### Assertions

- [ ] No tautologies / weak length / empty tests
- [ ] No conditional assert skips / soft-pass `isVisible().catch`
- [ ] Missing creds/data fail or Blocked — never Pass / skip / default
- [ ] No `test.skip` / `fixme` used to hide a missing role, control or data
- [ ] Save/update/cancel asserts the persisted value after reopening, not only the toast
- [ ] No timeout inflation to hide missing data or bad locators
- [ ] No CSV-header / any-row / any-toast fallback when a specific value is claimed
- [ ] Negatives assert error text / disabled / missing control
- [ ] Known stage mismatches not weakened into passes; leftover `test.fail(true)` removed after the defect is fixed
- [ ] No `test.fail(...)` switched on mid-test; every `test.fail` names its open defect
- [ ] Test titles match what is asserted; no placeholder passing under a bigger claim
- [ ] Isolation / "unchanged" asserts target an entity the action could change

### Reliability

- [ ] No `waitForTimeout`
- [ ] No `test.only` / `describe.only`
- [ ] `waitForResponse` registered before the action; status and UI both asserted
- [ ] `page.route` / `blockUrlPattern` unblocked in `finally`
- [ ] AntD select/table/modal patterns
- [ ] No ping-pong session checks (session proven on **target** page shell)
- [ ] Access-control cases use the matching role fixture / storage state
- [ ] Role fixtures sign the role in or throw `[Account gap]` — no always-throwing stubs, no role signed in on another role's page
- [ ] No `isVisible({ timeout })` used as a wait

### POM

- [ ] No `expect` in `pages/`
- [ ] Locator priority respected

### Data

- [ ] Unique names + teardown; small fixtures
- [ ] No test depends on another test's data or on run order
- [ ] Delete / deactivate / reactivate only on the test's own or a dedicated seed record; seed records restored if changed
- [ ] No hard-coded dates that expire
- [ ] Mutating flows have `finally` / `afterEach` restore of **captured** originals (not hard-coded, not omitted)

### Step logging (when the diff adds or changes step logs — §10)

- [ ] Logs added without changing actions, assertion order, awaits or cleanup
- [ ] Every `ok(...)` is awaited; no `try/catch` swallows it
- [ ] Each `[SUCCESS]` message matches what its action/assertion proves
- [ ] No secrets, emails, payloads, ids or `.env` values in log text or data
- [ ] Specs using `./log` do not call `logger.initTest` / `logPassed` / `logFailed`
- [ ] `utils/logger.ts` unchanged from the shared version

### Reporters / catalog

- [ ] Journey/case ID regex accepts the id forms this project uses

### Local verification

- [ ] `npm run lint` clean
- [ ] `npx tsc --noEmit` clean
- [ ] If `tools/pr_verifier_cli.py` exists: run it; treat **Critical/High** as blockers (team target ≥ 85/100 when that CLI reports a score)
- [ ] Suite config matches the project default; single-case filter env cleared for full runs

## 10. Step logging

Applies only when this repo has shared step-log helpers and the diff adds or changes those calls. Do not invent a logger the project does not use. Typical shape:

```text
[INFO TC-CO-013] Starting test: …
[DATA TC-CO-013] Create company | {"companyName":"QA_Create_1793…"}
[STEP 1] Open Create Company
  ├─ [SUCCESS] Create Company form opened
[PASSED TC-CO-013] All steps completed successfully ✓
```

| Line                                                                                      | Written by                                              |
| :---------------------------------------------------------------------------------------- | :------------------------------------------------------ |
| `[INFO …] Starting test`, `[PASSED …]`, `[ERROR …] Test failed \| ERROR: …`, `[FAILED …]` | Suite fixture (`companyLog`, auto) — never the spec     |
| `[DATA …]`                                                                                | `testData(label, data)`, once near the top of each test |
| `[STEP n]`                                                                                | `step(name)` — numbers itself per test                  |
| `├─ [SUCCESS]` / `├─ [ERROR]`                                                             | `ok(message, action)` — logs, then rethrows on failure  |

| #   | Rule                                                                                                                                                                                                                                                                                                     | Severity / gate                                     |
| :-- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------------------------------------- |
| L1  | **Logging never changes behaviour.** Same actions, order, assertions, awaits and cleanup as before the logs were added. A dropped/weakened assert or reordered cleanup inside a logging diff is a real regression — compare the call sequence, not only the added lines.                                 | High / Mandatory                                    |
| L2  | **`ok(message, action)` is awaited** (`await ok(…)` or returned). An un-awaited `ok` can let the assertion finish after the test, or surface as an unhandled rejection.                                                                                                                                  | High / Mandatory                                    |
| L3  | **Never swallow `ok`.** No `try/catch` (or wrapper) around `ok` that continues after `[ERROR]`; `ok` must rethrow so the test fails.                                                                                                                                                                     | High / Mandatory                                    |
| L4  | **No secrets or personal data in logs.** No passwords, tokens, API keys, MFA answers, `process.env` / `.env` values, email addresses, request/response payloads or user ids — in message text **or** data. The logger filters data **keys** only, never message text.                                    | Critical (secret) / High (PII, payload) — Mandatory |
| L5  | **Logging in `finally` must not stop restore.** A throwing `ok(…)` in cleanup skips the remaining restore steps. Collect the error and rethrow after cleanup (pattern: `failure` / `cleanupError` in the e2e journeys).                                                                                  | High / Mandatory                                    |
| L6  | **`[SUCCESS]` must be earned.** The message states what the wrapped action/assertion proves. `ok('message')` without an action only for something the lines just above proved (e.g. after the fills it names, after cleanup errors were rethrown).                                                       | Medium / Recommended                                |
| L7  | **Lifecycle lines belong to the fixture.** Specs using `./log` do not call `logger.initTest`, `logPassed`, `logFailed`, `beginStep` or `addAssertion`; a manual PASSED can print before a later failure. (location-localisation calls the logger directly by design — this rule is for `./log` modules.) | Medium / Recommended                                |
| L8  | **Shared logger stays shared.** `utils/logger.ts` stays identical to the version used by other modules; module-specific behaviour goes in the suite's `log.ts` / fixtures.                                                                                                                               | Medium / Recommended                                |
| L9  | **Every test logs its data and steps.** One `testData()` and at least one `step()`; data-creating and loop-generated tests include the created name / loop value in `testData` or the step messages.                                                                                                     | Low / Optional                                      |
| L10 | **Data keys survive the filter.** `testData` keys must contain `id`, `code`, `name`, `number`, `country`, `language`, `url`, `marker`, `search`, `subject` or `note`; other keys are silently dropped (use e.g. `minutesNumber`, `expiryDateNote`).                                                      | Low / Optional                                      |
| L11 | **Failure line is one clean line.** The fixture logs the error's first line with ANSI colour codes stripped — no stack, no payload.                                                                                                                                                                      | Low / Optional                                      |

**Dismiss as false positives** (do not report): `missing-await-pw` on an `expect(` line that is the body of `ok('…', () => expect(…))` or sits inside `ok('…', async () => { … })` — `ok` awaits the returned promise; synchronous matchers (`toEqual`, `toBe`) inside an `ok` block need no `await`.

## Severity quick map

| Topic                                                                                                                                        | Default              |
| -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Secret/MFA fallback, committed auth/.env, raw session write                                                                                  | Critical             |
| Tautology / conditional pass / `expect` in pages / sleep waits                                                                               | High                 |
| Missing creds/data Pass/skip; CSV-header/any-row fallback; timeout used to hide missing data or bad locator                                  | High (Mandatory)     |
| Wrong fixture; hard-coded or **missing** restore/teardown; soft-pass known mismatch                                                          | High (Mandatory)     |
| Missing network assert on claimed API mutation                                                                                               | High/Medium          |
| Reporter ID regex missing journey forms                                                                                                      | Medium               |
| AntD interaction smell, locator priority                                                                                                     | Medium/Low           |
| Test depends on another test's data or run order                                                                                             | High (Mandatory)     |
| Secret in log text/data                                                                                                                      | Critical             |
| PII / payload in logs; un-awaited or swallowed `ok`; logging diff that changes asserts or cleanup                                            | High (Mandatory)     |
| Unearned `[SUCCESS]`; lifecycle lines in specs; shared logger edited                                                                         | Medium               |
| Missing `testData`/steps; dropped data keys                                                                                                  | Low                  |
| `test.fail` switched on mid-test; title claims more than asserted; isolation assert that cannot fail                                         | High (Mandatory)     |
| Always-throwing role fixture; role signed in on another role's page; destructive action on an arbitrary record; seed changed without restore | High (Mandatory)     |
| `test.fail` on an open defect (confirm it is named and visible); untagged Blocked error; `isVisible({ timeout })`; expiring date literal     | Medium (Recommended) |

## 12. Severity quick list (Playwright + UI)

With [playwright-typescript.md](playwright-typescript.md) (P0–P3 ≡ Critical–Low):

- Missing `await` on Playwright actions / `expect` → **High Mandatory**
- `test.only` / `describe.only` left in → **High Mandatory** (scan: `test-only`)
- A screen spec that walks a full login-to-logout journey, or a regression spec that only checks one control → **High Mandatory**
- `{ force: true }` without justification → **Medium**
- `waitForLoadState('networkidle')` as default sync → **Medium**
- Brittle XPath / `locator('body').textContent()` as primary assert → **Medium**
- Hardcoded `https://` env URLs in tests → **Medium** (redact in evidence)
- Soft-pass / missing assert after action → **High Mandatory**

- MFA/`process.env || 'literal'` fallbacks → **Critical**
- Raw `k1` localStorage → **Critical**
- Mixed role storage states / ping-pong session checks → **High**
- Access-control case checks env for a role but still runs on default `adminUser` / wrong fixture → **High Mandatory**
- Mutating prefs/restrictions/notes restore a hard-coded end state instead of the captured original → **High Mandatory**
- Mutating test creates/edits entities with no `finally` / `afterEach` teardown → **High Mandatory**
- Soft-pass / skip / weaker assert on a known stage product mismatch (TC-SET-005/032/…, LOC-024/…) → **High Mandatory**
- Reporter/catalog ID regex that cannot parse journey IDs (`LOC-J01`, `TC-SET-J01`) → **Medium**
- Playwright config/CI changing away from `workers: 1` or leaving `STLC_ONE_CASE` set for suite runs → **Medium** (note residual risk)
- Native `selectOption` on Ant Design select → **High**
- API mutation without pre-registered `waitForResponse` + UI persist check → **High/Medium**
- Unpaired `blockUrlPattern` / `page.route` (no unblock in `finally`) → **High Mandatory**
- Test reads data another test created, or relies on run order → **High Mandatory**
- False results ([ui-testing.md §2.3, §5.1, §5.2, §7](ui-testing.md)): `test.fail` switched on mid-test, title claiming more than is asserted, isolation assert that cannot fail, always-throwing role fixture, destructive action on an arbitrary record, seed changed without restore → **High Mandatory**; `test.fail` on an open defect (confirm named + visible), untagged Blocked error, `isVisible({ timeout })`, expiring date literal → **Medium**
- Step logs ([ui-testing.md §10](ui-testing.md), only if this repo has them): secret in log text/data → **Critical**; PII/payload in logs, un-awaited or swallowed log helper, or a logging diff that changes asserts/cleanup → **High Mandatory**; unearned success line, lifecycle calls in specs, edited shared logger → **Medium**; missing step data → **Low**
- Pre-PR: lint, typecheck; if the repo has its own verifier CLI, Critical/High from it are blockers
