# Playwright + TypeScript standards

Read by `/generate-ui-tests`, `/generate-regression` (Playwright repos) and their agents. Goal: **a test that passes only when the feature works.** A green run that would also be green with the feature broken is a false positive and counts as a failure.

## 1. Read before writing (cite each path in the preview)

| Read                                               | Take from it                                                                                                                 |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `playwright.config.ts` (or `.js`)                  | `testDir`, `use.baseURL`, `use.storageState`, `projects`, `timeout`, `expect.timeout`, `retries`, `webServer`, `globalSetup` |
| Fixtures file (`test.extend`, often `fixtures.ts`) | Which `test` / `expect` to import, ready-made pages, users, API clients                                                      |
| 2 nearest specs · 2 page objects                   | Naming, tags, mocking style, data setup and cleanup                                                                          |

Import `test` and `expect` from the repo's fixtures file when one exists, otherwise from `@playwright/test`. Never edit the config or fixtures unless the preview lists that file and the user says yes.

## 2. Assertions that can fail

- **Always `await` a web-first assertion:** `await expect(locator).toBeVisible()`, `toHaveText`, `toHaveURL`, `toHaveCount`, `toHaveValue`. An un-awaited `expect` passes silently.
- **Never** `expect(await locator.isVisible()).toBe(true)` — it does not retry and races the page. Use `await expect(locator).toBeVisible()`.
- **Never** `expect(locator).toBeTruthy()` / `toBeDefined()` — a locator object is always truthy.
- **No conditional checks:** no `if (await x.isVisible()) { expect(...) }`. The test must know the state it expects.
- **Assert the outcome, not the click.** After the action, check the result the ticket asks for (saved row, new URL, message text, changed value). "Page loaded" is not an outcome.
- Each test has at least one `expect` after its last action. ≤ 5 expects per test.
- When the result comes from the server, wait for it: `const res = page.waitForResponse(...)`, act, then `expect((await res).status()).toBe(200)` before the UI check.
- No `try / catch` around an action or `expect`. No `expect.soft` unless nearby specs use it.

## 3. Locators

- Prefer `getByRole` (with `name`), `getByLabel`, `getByPlaceholder`, `getByTestId` — whichever the nearby page objects use.
- No XPath, no `nth()` / index chains, no long CSS paths, no generated class names.
- Locators live in page objects. Specs hold the `expect`.

## 4. Waiting and timing

- No `waitForTimeout`, no fixed sleeps, no `page.pause()`.
- Do not raise `timeout` or `expect.timeout` to make a test pass.
- Do not use `{ force: true }` on a click unless a nearby spec does and the reason is written in the preview.
- Use `page.goto('/path')` with the config's `baseURL`. Never hard-code a host.

## 5. Isolation and data

- Each test runs alone and in any order. No shared mutable state between tests.
- Create data with a unique name (`Date.now()` or the repo's helper), preferably through the `request` fixture or an existing API helper, and remove it in `afterEach` or `finally`.
- Log in through `storageState` or the existing login helper. No credentials in the spec; secrets come from env.
- `test.describe.serial` only when nearby specs already use it.

## 6. Mocks

- Subsystem UI tests may mock with `page.route` the way the nearest spec does.
- **Never mock the thing under test.** If the ticket changes the save API, do not fulfil that call with a fake success.
- Regression tests do not mock the backend.

## 7. Clean suite

- No `test.only`, `describe.only`, `test.skip`, `test.fixme` left in.
- Tags (`@smoke`, `@regression`) follow the repo's existing tags.

## 8. Prove it (in the preview and after writing)

- Preview table includes **Fails when** for each expect — the broken behaviour that would turn it red. No answer = drop the expect.
- Run command: the suite's own script, with `--retries=0 --repeat-each=3` added for the new spec only. Example: `npx playwright test ui-tests/orders.spec.ts --retries=0 --repeat-each=3`.
- The run must show the new tests **ran**: "0 tests" / "No tests found" / skipped > 0 is a failure, not a pass.
- `/verify-code` flags un-awaited, always-true, non-retrying and conditional assertions as findings.

## 9. Config and test data shared between modules

One site runs many modules. A setting one test needs can break another.

- **Set the precondition inside the test (or a fixture) and restore it after.** A test that makes a field mandatory, or changes a sort, grouping or saved template, puts the old value back in `afterEach` / fixture teardown — even when the test fails.
- Prefer **dedicated test data**: its own record, saved view, template, or user, created by the test or a setup script, instead of the site's default.
- Never assume order (grouping, list sort, "first row"). Set it, or find the row by a unique value.
- Before changing a shared page object, fixture, helper or setup file, run `/qa impact` and re-run every module it lists with `--retries=0`.
- A config change on the test site itself (not in code) is written down in the fix preview and in the PR, so other module owners know.

## 10. Keeping the suite green (`/qa triage` → `/qa fix`)

- Check setup first when many tests fail at once: `/qa preflight` (URL, login file, env names, installs).
- Triage groups are **suspected** causes. `/qa rerun group <n> yes` confirms them with no retries; fix only **reproducible** failures.
- Fix the **highest-priority group first** — one locator or config fix often clears several tests.
- Fix only **test-side** causes: locator / UI change, config / test data, timing. **Flaky** (passes on re-run) and **environment** failures are reported, not patched. An **assertion** failure with the element found may be a real product bug: the expected value stays, a person decides.
- A fix is done only when the failing tests **and** every spec from `/qa impact` pass with `--retries=0`.
- Between releases: `/qa history` shows flaky candidates and recurring failures; `/qa locators` lists fragile locators to replace before the next UI change breaks them.
- Put the test-case ID in the test title or a `{ type: 'issue', description: '<ID>' }` annotation, so `/qa coverage` can match it exactly.

## 11. test automation rules (kc-app-testing)

These come from `kc-app-testing/AGENTS.md`. When a rule above and a rule here differ, this section wins.

**Four laws:** (1) a test that cannot fail is not a test; (2) wait on UI, URL or response, never `waitForTimeout`; (3) page objects never `expect()` — specs own every assertion; (4) every test is isolated, uses timestamped data, and restores what it changed.

| Area             | Rule                                                                                                                                                                                                                                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Page objects     | `pages/*.ts` extend `BasePage`, return `Promise<void>`, a primitive or a `Locator`. No `expect()` and no `expect.poll`. A required control (Reset, Cancel, Save) is waited for or throws — never `if (!visible) return`.                                                                                           |
| Specs            | `tests/**/*.spec.ts` orchestrate the scenario and own every `expect()`. Case id in the title (`TC-SET-067: …`).                                                                                                                                                                                                    |
| Secrets and env  | Read only through `env` from `utils/env.ts`; a missing required value throws a clear error. No `process.env.X \|\| 'fallback'`. New names go in `.env.example` and `utils/env-requirements.ts`. Never commit `.env` or `auth/*.json`.                                                                              |
| Auth             | Sign in through `LoginPage.loginAsAdmin()` / `loginAsWebsiteUser()`. Never write plain JSON to `localStorage` key `k1` (it is AES-encrypted by the app). A lost admin session is re-login, not `test.skip`.                                                                                                        |
| Ant Design v6    | Options render in a portal on `document.body` — use the last visible `.ant-select-dropdown`, not `selectOption()`. Tables: wait for `tr.ant-table-row` or the spinner to detach. Modals: wait for the `.ant-modal-content` with the title, then hidden after the footer click.                                     |
| Settings specs   | Import `test` / `expect` from `./fixtures`; log with `step()` (one per sheet step), `ok()` (every material check) and `testData()` from `./log` — no `console.log`. Toasts through `helpers/notifications.ts` (`expectSuccessNotice`, `expectFailNotice`), with the text from `seedRegex(settingsData.messages…)`. |
| Locators         | Migrated modules: specs, pages and helpers use only `<module>UiLocators` (no raw `.locator` / `getByRole` / `getByText`). Pre and post modernization factories keep the same names. `QA_POST_MODERNIZATION=false` until the FE ids exist. `npm run check:locators` must pass.                                      |
| Test data        | Countries, companies, messages, MOS and URLs come from `utils/test-data/` (`settingsData`, `locationData`) — to re-target a case, change test-data, not the spec. Dynamic entities carry `runtimeName('…')` or a `Date.now()` suffix.                                                                              |
| Cleanup          | Capture the original value before mutating; restore **that** value in `finally` / `afterEach`; assert after `finally` only against the captured original. Register cleanup for every record the test creates.                                                                                                      |
| Product mismatch | The stage disagrees with the sheet: call `recordSettingsProductRca(…)` then `throw` (`[Product] TC-…`). Never `test.skip`, drop steps, or weaken the assert. A missing role or env throws `[Account gap]` / `[Security Error]`.                                                                                    |
| Config           | Do not edit `playwright.config.ts`, `utils/env.ts`, `package.json` scripts or `.env.example` to fix one failing test. No `retries`, no `workers` above 1, no default `QA_POST_MODERNIZATION=true`.                                                                                                                 |
| Before a PR      | `npm run lint:changed` (eslint, then `prettier --check`, then `tsc --noEmit` vs the base branch) and `npm run check:locators` pass. Re-run a fixed case alone: `npx playwright test … --project=chromium-admin --workers=1 --grep "TC-…"`. Clear `STLC_ONE_CASE` and `STLC_CASE_GREP` before a full run.           |

