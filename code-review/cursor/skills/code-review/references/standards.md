# Quality standards checklist (review-only)

Use this on every `/pr-code-review`. Report gaps as findings with severity. **Never edit product code** to “fix” them — only suggest changes in review comments.

## A. Tests must verify real behavior

A test that cannot fail for the right reason is **High** (or **Critical** if it masks security/auth).

Flag when the diff introduces or worsens:

| Anti-pattern                                                               | Why                                 |
| -------------------------------------------------------------------------- | ----------------------------------- |
| `expect(true).toBe(true)` / `expect(x \|\| true)`                          | Always passes                       |
| `expect(arr.length).toBeGreaterThanOrEqual(0)`                             | Always passes                       |
| `expect(x).toBeTruthy()` / `toBeFalsy()` with no shape/value check         | Too weak for the claim              |
| `if (await loc.isVisible()) { expect(...) }`                               | Passes when control is missing      |
| Empty `test()` / placeholder body / only `console.log`                     | No verification                     |
| Assert only a toast after save/update/cancel                               | Re-open and assert persisted value  |
| `test.skip` / `fix` to hide missing role, control, or known product bug    | Hides failure                       |
| Missing credentials/data skipped or defaulted so the test Passes           | Must fail or Blocked                |
| Assert only CSV header, any row, or any toast instead of the claimed value | False green                         |
| Longer timeout / retries to hide missing data or a bad locator             | Not a fix                           |
| Unconditional `test.fail(true)` left after the defect is fixed             | Test no longer verifies the product |
| Sleep/`waitForTimeout` then assume success                                 | Flaky; does not prove state         |
| No assert after a click that should change UI/API                          | Action without outcome check        |
| Negative case that skips when product still allows access                  | Must fail if access is wrong        |

Required direction: assert a specific locator, text, URL, status, disabled state, or payload field the user cares about.

## B. Complexity (cyclomatic / cognitive)

Flag **Medium** (or **High** if unreadable and in a hot path) when a changed function/method roughly exceeds:

- **Decision density**: many `if` / `else` / `switch` / `case` / loops / `catch` / ternaries / `&&`/`||` short-circuits in one function (rule of thumb: **> 10** decision points in the changed function, or scan `complexity` hits).
- **Length**: new/edited function **> ~80 lines** or file **> ~500 lines** of new logic without extraction.
- **Nesting**: **> 3–4** nested levels of if/loop.
- **God function**: mixed I/O, validation, persistence, and UI in one block.

Suggested change: extract helpers, early returns, lookup tables, or strategy — do not ask for drive-by refactors outside the diff.

## C. DRY / duplication

Flag **Medium** when the PR copies the same block (same logic, same selectors, same API mapping) **2+ times** in the changed files, or reimplements a helper that already exists nearby (page object, util, shared query, Laravel concern).

Do **not** demand abstracting unrelated legacy code the PR did not touch.

## D. Correctness & contracts

- Wrong default, off-by-one, timezone/date, null vs empty, stringly types.
- Missing `await`; unhandled promise; race on double-submit.
- API request/response shape drift without test/client update.
- Feature flag / permission check missing on new route or control.

## E. Error handling & resilience

- Empty `catch` / swallowed errors.
- User-visible failure with no message or wrong success path.
- Missing cleanup for timers, listeners, subscriptions, query cancellation.
- Mutating e2e/admin prefs without `finally` / `afterEach` restore.

## F. Security & secrets & hardcoding

- Hardcoded secrets, secret env fallbacks, committed `.env` / auth JSON.
- Unnecessary hardcoding: env URLs, passwords, tokens, MFA, magic tenant/user literals that should be env/config.
- **Never expose** real secret values in review comments or scan snippets — redact to `[REDACTED]`.
- XSS (`dangerouslySetInnerHTML`), injection, mass assignment, missing authz.
- `eval` / `new Function`, insecure TLS bypass, logging tokens/PII.

## G. Maintainability (Low unless it blocks understanding of this PR)

- Dead code, unused imports left by the change.
- Magic numbers/strings that belong in constants/config.
- Misleading names; boolean names without `is`/`has`/`should` where that is the local convention.
- Broad `any` / `@ts-ignore` / blanket `eslint-disable` on new code.

## H. What not to nitpick

- Pure formatting/prettier-only noise.
- Style preference with no AGENTS.md or team standard.
- Pre-existing issues outside the blast radius of the diff (mention under residual risk only).

## I–L. Stack lenses

The stack-specific severity lists moved into the lenses, so a review loads only its own stack:

| Kind                               | Read                                                                                      |
| :--------------------------------- | :---------------------------------------------------------------------------------------- |
| `ui-automation` / `e2e-regression` | [ui-testing.md](ui-testing.md) §12 + [playwright-typescript.md](playwright-typescript.md) |
| `api-testing`                      | [api-testing.md](api-testing.md)                                                          |
| `frontend-react` / `frontend`      | [frontend.md](frontend.md) (FE rows + Severity)                                           |
| `backend-laravel` / `backend`      | [backend.md](backend.md) (BE rows + Severity)                                             |

## M. Every PR — general lens

Apply [general.md](general.md) on every review: correctness (null, boundaries, async, races, reference integrity), cross-stack security (injection, SSRF, crypto, TLS, deserialisation, secrets in logs), compatibility, tests for the change, dependencies and supply chain, performance on the changed path, observability, PR hygiene. Then run the open pass in [open-review.md](open-review.md).

## N. Surface lenses

Load the lens for each surface in scan `meta.surfaces`: [ci-cd.md](ci-cd.md), [infrastructure.md](infrastructure.md), [database.md](database.md), [unit-testing.md](unit-testing.md), [selenium-java.md](selenium-java.md), [performance-testing.md](performance-testing.md), [contract-testing.md](contract-testing.md), [mobile-testing.md](mobile-testing.md), [accessibility-testing.md](accessibility-testing.md). Team overlays listed in `meta.overlays` apply the same way.

## O. Standards these lenses follow

| Area               | Reference                                                                                                                  |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Web / API security | OWASP Top 10, OWASP ASVS, OWASP API Security Top 10, CWE Top 25                                                            |
| CI / supply chain  | GitHub Actions security hardening, OpenSSF Scorecard, SLSA                                                                 |
| Containers / IaC   | CIS Docker / Kubernetes benchmarks, cloud provider IAM least privilege                                                     |
| Accessibility      | WCAG 2.2 AA                                                                                                                |
| Testing            | ISTQB test design (boundaries, equivalence classes), test pyramid, Playwright / Selenium / Cypress official best practices |
| Code quality       | Clean Code / SOLID where the repo uses them, language style guides, the repo linter                                        |
