# Playwright + TypeScript review rules

**UI e2e only** (`ui-automation` / `e2e-regression`). Do **not** apply this file to `api-testing` — use [api-testing.md](api-testing.md). Do **not** apply it to a frontend or backend app.

Shared checklist for `/pr-code-review` on Playwright **UI** PRs. Severity maps to our gates: **P0=Critical**, **P1=High**, **P2=Medium**, **P3=Low**. Also apply [ui-testing.md](ui-testing.md). Project-specific roles and case ids stay in `AGENTS.md`.

**Never paste real secrets, MFA answers, tokens, or full credentials into review comments or scan snippets** — use `[REDACTED]`.

## Already covered elsewhere (do not duplicate findings)

Genuine asserts, `waitForTimeout`, POM vs `expect`, isolation/cleanup, secrets, component widgets, soft-pass `isVisible().catch`, env fail-closed, network listener-before-action → `AGENTS.md` / `ui-testing.md` / `standards.md`.

## 1. Locators & interaction (P2 unless causes false green → P1)

- Prefer `getByRole` / `getByLabel` / `getByTestId` over brittle XPath and long CSS.
- Avoid ambiguous `.first()` / `.last()` / `.nth()` unless position is intentional.
- Avoid dynamic/generated CSS class or ID selectors when a role/label/testid exists.
- Prefer `fill()` for replacing input text; `press()` for keyboard.
- Avoid `{ force: true }` without a documented reason (**P2**).
- After click/submit/navigation, assert the expected result (**P1** if missing).

## 2. Waits & assertions (P1)

- No fixed sleeps; use web-first `expect(...).toBeVisible|toHaveText|toHaveValue|toHaveURL`.
- Await every async Playwright call (missing `await` on `click`/`goto`/`fill`/`expect` → **P1**).
- Do not `expect(await locator.isVisible()).toBe(true)` — use `await expect(locator).toBeVisible()`.
- Do not use `networkidle` as default sync for apps with background traffic (**P2**).
- Wait for the specific state next action needs — not arbitrary network activity.

## 3. Test design (P1–P2)

- One clear behavior per test; Arrange–Act–Assert; descriptive names.
- Positive / negative / boundary where the ticket needs them.
- No conditional logic that silently skips assertions (**P1**).
- Avoid huge multi-workflow tests when they can be split (**P2**).
- `test.describe` for related groups; `test.step` only when it helps.

## 4. POM & reuse (P1–P2)

- Page objects: interactions/locators only — **no** hidden assertions (**P1**).
- Prefer fixtures for shared setup; avoid god-utility files (**P2**).
- Do not over-abstract trivial one-off tests (**P3**).

## 5. TypeScript (P2–P3)

- Avoid `any`; prefer types / `unknown` + narrow (**P2/P3**).
- Avoid unnecessary `as` / non-null `!` (**P3**).
- No `@ts-ignore` / `@ts-nocheck` / unexplained `@ts-expect-error` (**P2**).
- Consistent `async`/`await`; no unused imports on touched lines (**P3**).

## 6. Test data & hardcoding (P0–P2)

| Pattern                                                                             | Severity                                       |
| ----------------------------------------------------------------------------------- | ---------------------------------------------- |
| Passwords, tokens, API keys, MFA answers in source                                  | **P0 Mandatory**                               |
| `process.env.SECRET \|\| 'literal'`                                                 | **P0 Mandatory**                               |
| Hardcoded env URLs in tests (`https://stage...`) instead of config/env              | **P2 Recommended**                             |
| Magic company/user defaults (`\|\| 'A'`) that hide missing env                      | **P1 Mandatory**                               |
| Shared mutable data across parallel tests / same account collisions                 | **P1**                                         |
| Unique timestamped entities + cleanup on failure                                    | Required (**P1** if missing on mutating tests) |
| Restore **captured** original prefs/restrictions/notes (not a hard-coded end state) | **P1 Mandatory**                               |
| Mutating test with no `finally` / `afterEach` teardown                              | **P1 Mandatory**                               |
| Restricted-role / TAM cases must use that role’s fixture/storage state              | **P1 Mandatory**                               |
| Soft-pass / skip on known stage product mismatches                                  | **P1 Mandatory**                               |
| Missing creds/data Pass or skip instead of fail/Blocked                             | **P1 Mandatory**                               |
| Assert CSV header / any row / any toast instead of the claimed record               | **P1 Mandatory**                               |
| Unconditional `test.fail(true)` left after the defect is fixed                      | **P2 Recommended**                             |
| Reporter ID regex must accept journey forms (`LOC-J01`) when used                   | **P2 Recommended**                             |

Review comments and scan output must **redact** secret-looking literals and full URLs when showing evidence.

## 7. Flake & parallel (P1–P2)

- Independent order; no shared browser globals.
- Do not raise timeouts/retries only to hide flakes (**P2**). Raising timeout to paper over **missing data or a wrong locator** is **P1 Mandatory**.
- Avoid unjustified `page.reload()` loops (**P2**).
- Cleanup in `finally` / `afterEach` even when asserts fail (**P1**).

## 8. API / network (P1)

- Register `waitForResponse` **before** the triggering action.
- Assert expected status (not only `toBeOK()` when a specific code is required).
- API success ≠ UI updated — assert UI too.
- No hardcoded delays waiting for APIs.
- `page.route` / URL blocks must unblock in `finally` (**P1 Mandatory**).

## 9. Config / a11y (P2–P3)

- Prefer accessible roles/labels; visible ≠ accessible (**P3** unless critical flow broken).
- Config: baseURL, traces on failure, lint/tsc in CI — note gaps as residual risk if out of diff.
- When `playwright.config` is in the diff: screenshot/video/trace **retain-on-failure** (**P2**). Default test timeout **60s**; separate login fixture timeout; 180s/300s only for documented long cross-portal journeys (**P2**).

## 10. Anti-patterns (quick flag)

| Anti-pattern                                   | Gate         |
| ---------------------------------------------- | ------------ |
| Fixed sleeps                                   | P1 Mandatory |
| `locator('body').textContent()` as main assert | P2           |
| Catch and continue                             | P1/P2        |
| Same account in parallel                       | P1           |
| Missing assert after action                    | P1 Mandatory |
| `{ force: true }` without reason               | P2           |
| Retries to hide failures                       | P2           |

## Finding fields (every issue)

Severity (Critical/High/Medium/Low ≡ P0–P3) · Fix gate · File:line · Rule · Issue · Recommendation · Evidence (**redacted**) · Confidence (high/medium/low)
