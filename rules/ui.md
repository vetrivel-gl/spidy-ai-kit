# UI / app test rules (Playwright)

Extends [core.md](core.md). Source: the repo's `AGENTS.md` (the repo file wins on a local detail). Read before changing Playwright tests, page objects, fixtures, locators or auth helpers. Rule ids (`U-n.m`) are cited by reviews.

## U-1 Where code lives

- **U-1.1** `pages/*.ts` model the screen and expose user actions. They return `Promise<void>`, a primitive or a `Locator`. Every page object extends `BasePage` (Settings screens: `SettingsBasePage`) and implements `open()` and, when the screen has a heading, `pageTitle()`. `BasePage` provides `waitForUiIdle()`, `notificationNotice`, `notificationSuccess`, `notificationError`.
- **U-1.2** `tests/**/*.spec.ts` orchestrate the scenario and own every `expect()`.
- **U-1.3** `utils/fixtures.ts` provides `websiteUser`, `adminUser` (and role fixtures). Do not bounce between admin URLs to prove a session.
- **U-1.4** `auth/` holds storage-state files only; one file per role (`admin`, `client_admin`, `client_user`, `test_analyst`, website). Never mix storage states across portals; never commit `auth/*.json`.
- **U-1.5** `fixtures/` holds small XML/JSON stubs (about 20–50 lines). No multi-thousand-line fixtures.
- **U-1.6** `utils/test-data/` holds stage and Excel seed data (`settings.ts`, `location.ts`, exported via `utils/test-data/index.ts`). Specs **read** data from here; they never hardcode countries, messages, MOS values or URLs. To re-target a case, edit test-data only, not the spec, page object or script.
- **U-1.7** `elements/admin.ts` / `elements/client.ts` hold API URL regexes (and legacy DOM tokens for unmigrated areas). Specs of migrated modules import only the API regexes from them (for `waitForResponse`), never DOM tokens.

## U-2 Step logging and toast assertions (Settings specs: `tests/settings/**`)

- **U-2.1** Use the shared logger only through existing files: `utils/logger.ts` (core), `tests/settings/log.ts` (facade: `testData`, `step`, `ok`), `tests/settings/fixtures.ts` (extends `utils/fixtures`, auto `settingsLog`), `tests/settings/helpers/notifications.ts` (toast locators/assertions via `settingsUiLocators`). No ad-hoc `console.log`, no duplicate logging helpers, no raw `logger` in settings specs.
- **U-2.2** Import `test` and `expect` from `./fixtures` (not `../../utils/fixtures`) so `settingsLog` runs; import `step`, `ok`, `testData` from `./log`.
- **U-2.3** Call `testData('label', { ... })` once near the start with the Excel seeds (country, codes, MOS numbers, note text, valid and invalid). Never credentials. Values come from `settingsData`.
- **U-2.4** Call `step('...')` once per Excel step, in sheet order. Do not merge several sheet steps into one log line.
- **U-2.5** Put real checks inside `await ok('human-readable success message', async () => { ... })`. The callback must `expect` something that can fail. `ok` prints `├─ [SUCCESS] message`; on throw prints `├─ [ERROR]` and rethrows.
- **U-2.6** Toasts: never raw `page.getByText` / `.locator` on `.ant-notification` in settings specs. Use `notifications.ts`: `expectSuccessNotice(page, body?)`, `expectFailNotice(page, body?)`, `expectSuccessNoticeWithText(page, body?)` (asserts then returns the notice text; return it from `ok` as `{ toast }` so the SUCCESS line carries the body), `successNotice` / `failNotice` / `noticeMatching` (locator only), `dismissNotices(page)` (optional close; still assert the outcome). Build `body` from `settingsData.messages` with `seedRegex(...)`.
- **U-2.7** Register `Promise.all([expectSuccessNotice(...), pageObject.save()])` (or equivalent) inside the `ok` callback when the sheet step is "click Save and see Success toast". Fail toasts: prefer `expectFailNotice(page, seedRegex(messages.x))` inside `ok`; a `failNotice` + `isVisible` branch is allowed only when the test still throws on product mismatch (see U-9).
- **U-2.8** `tests/location-localisation/**` may call `utils/logger` directly (`initTest`, `beginStep`, `addAssertion`, `logTestData`) until it gets a module `log.ts`. New settings work never goes back to raw `logger`.

## U-3 STLC quality checklist (every Settings TC)

| Id    | Rule                                                                     | How                                                                                                                                                                                                                          |
| ----- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| U-3.1 | Confirmation, error and notification messages are **asserted**           | `expectSuccessNotice` / `expectFailNotice` / `expectSuccessNoticeWithText` (or field-validation `expect`) with `seedRegex(settingsData.messages...)`. Never "toast appeared" without the body when the sheet names the text. |
| U-3.2 | Those messages are **printed in the console and captured in the report** | Assert inside `ok`; return `{ toast }` for success toasts; fail paths still log via `ok` / `logFailed`.                                                                                                                      |
| U-3.3 | Every user step is **named in the console log**                          | One `step('...')` per sheet step, in order; material outcomes in `ok('...')`.                                                                                                                                                |
| U-3.4 | Input data (valid and invalid) is **visible in console and report**      | `testData('...', { ... })` with the seeds used; values from `settingsData`.                                                                                                                                                  |
| U-3.5 | Spec matches the **Excel / RCA sheet**: every step executed and asserted | `step` lines map 1:1 to sheet steps; messages/outcomes come from test-data. Stage disagrees: `recordSettingsProductRca` + throw (U-9); never skip steps or green-wash.                                                       |
| U-3.6 | The TC **passes consistently** re-run alone on Chromium                  | `npx playwright test ... --project=chromium-admin --workers=1 --grep "TC-SET-xxx"`. A pass that fails on the next single re-run is not done; fix flake (waits, locators, isolation), never add `retries` or sleeps.          |
| U-3.7 | Locators identify the **correct** field, table, row or dialog            | Role/label/test-id factories on `settingsUiLocators`. No unexplained `.first()`, `.nth(n)` or hardcoded row index; scope by country/text/filter/row key. A required `.first()` ("any row after filter") carries a comment.   |
| U-3.8 | Actions and assertions use `await`; wait for the **expected result**     | No `waitForTimeout` / sleeps; web-first `expect`, `waitFor`, `waitForResponse`, `waitForUiIdle`.                                                                                                                             |

## U-4 Configuration and environment (restrict changes)

- **U-4.1** Runtime env: `utils/env.ts` and `.env.example`. All `QA_*` / URL / storage-state paths read through `env` from `utils/env.ts` using `read`, `readBool` or `readAny`. No new scattered `process.env` in specs, pages or helpers. Document every new name in `.env.example` (comment + placeholder, never a real secret). Never commit `.env`.
- **U-4.2** Playwright (`playwright.config.ts`, `utils/browser-window.ts`, `utils/fixtures.ts`): do not change `timeout`, `workers`, `retries`, `projects`, or `grep` / `STLC_*` behaviour for a locator or assertion fix. Project splits (website vs admin vs settings) stay unless a new top-level test area is added.
- **U-4.3** Tooling / CI (`package.json` scripts, `scripts/lint-changed.mjs`, `scripts/check-*.mjs`, `tsconfig.json`, eslint/prettier config, husky, lint-staged): change only to add or fix a shared gate or when Quality CI requires it. Never weaken hooks or skip checks.
- **U-4.4** Locator mode registry (`scripts/locator-modules.mjs`, `locators/modernization/modules.ts`): update together, only when **registering** a migrated module.
- **U-4.5** Reports / evidence (`stlc-evidence-reporter.cjs`, `scripts/run-with-allure.mjs`, `scripts/archive-reports.mjs`): do not change output paths or toggles unless the reporting task is in scope.
- **U-4.6** When config **is** in scope: export the new value on `env` in `utils/env.ts` (missing required secrets throw; optional flags use `readBool` with a safe default); document it in `.env.example`; import `env` at call sites (no duplicate string literals of env names); list the key under its module in `utils/env-requirements.ts` so `npm run env:sync -- --module <name>` shows it; state why in the PR description.
- **U-4.7** Forbidden without explicit approval: committing `.env`, `auth/*.json` or personal storage-state paths into `env.ts` defaults; defaulting `QA_POST_MODERNIZATION=true`; lowering `workers` below 1 or setting `retries` in config to hide flakes; adding `test.skip`, `grep` or `STLC_*` defaults in `playwright.config.ts` to limit CI without documenting it; `process.env.X || 'fallback'` for secrets.

## U-5 Locator modernization (baseline for all modules)

- **U-5.1** Env toggle: `QA_POST_MODERNIZATION=false` (default; use for all suite runs until FE fills test ids) resolves `locators/premodernization/<module>/` (CSS, role, label, Ant tokens from `elements/common`, `elements/premodernization/<module>.ts`). `true` resolves `locators/postmodernization/<module>/` using `scope.getByTestId(...)` only, ids from `elements/postmodernization/<module>.ts`. Empty post registry values **must throw** at runtime (e.g. `resolveSettingsTestId`); do not disable the throw or fall back to pre mode. With pre/post parity kept, flipping the env needs no spec or page-object change.
- **U-5.2** Per module layout: `locators/<module>Ui.ts` is the **only** import for specs and page objects (built with `createModuleUiLocators(preUi, postUi)`); pre/post `Ui`, `Common` (optional in pre), `Extensions`, `Metadata` files; `elements/premodernization/<module>.ts` (DOM tokens, not imported in specs); `elements/postmodernization/<module>.ts` (`export const <module>TestIds = { key: '' } as const`, the FE contract; every post `resolve*TestId('key')` needs the key); resolver via `createModuleTestIdResolver(registry, '<module>.ts')` from `locators/modernization/testId.ts`.
- **U-5.3** Layering: Common (Ant/table/spinner/dialog/pagination) → Extensions (module-wide helpers: filter OK/Reset, `tableDataCell`, toasts) → Metadata (per-screen factories) → Ui entry spreading `{ ...common, ...extensions, ...metadata }`.
- **U-5.4** Parity: every factory on extensions and metadata (and common when post defines its own) exists in **both** pre and post with the same name and compatible parameters. Post factories never use raw CSS for product controls; use `getByTestId(resolveModuleTestId('key'))`. API URL regexes stay in `elements/admin.ts` / `elements/client.ts`.
- **U-5.5** Register a migrated module in `locators/modernization/modules.ts`, `scripts/locator-modules.mjs`, and export `<module>UiLocators` from `locators/index.ts`.
- **U-5.6** Banned in `tests/<module>/**/*.spec.ts` of a migrated module: raw `.locator(`, `.getByRole(`, `.getByText(`, `.getByLabel(`, `.getByTestId(`, `.getByPlaceholder(` on `page`, fixtures or context pages. Banned in the module's page objects: the same plus hardcoded `.locator('...')`, `querySelector`, `document.querySelector`. Banned in `tests/<module>/helpers/**/*.ts`: the same Playwright raw APIs (helpers are not a loophole). Controls go through `<module>UiLocators` or named page methods.
- **U-5.7** Exception (Settings Email Template only): `tests/settings/helpers/emailTable.ts` may use `page.evaluate` + DOM queries only when every selector string comes from `settingsPreDom` and every click goes through `settingsUiLocators.emailTemplateEditByQa`.
- **U-5.8** Submodule navigation matches `BasePage.clickSubMenu`: open the parent menu **only when the child item is not already visible** (clicking Setting/Company while open collapses the submenu and unmounts the table).
- **U-5.9** CI gates: `npm run check:locators` (all entries in `scripts/locator-modules.mjs`: pre/post parity, test-id registry, spec / page-object / helper bans); `npm run check:settings-locators` is the settings-only alias.
- **U-5.10** Migrating a module: add pre/post element files (empty test-id values OK) → add pre/post Common/Extensions/Metadata/Ui and `locators/<module>Ui.ts` → move DOM out of specs into page objects and selectors into pre factories → add post factories + registry keys for every `getByTestId` → register in `locator-modules.mjs` → run `check:locators` and `lint:changed`.
- **U-5.11** Legacy until migrated: `locators/common.ts`, `locators/admin.ts`, `locators/client.ts`, `VerifyProPageLocators.ts`. Never mix legacy locators with `<module>UiLocators` for the same screen.
- **U-5.12** Locator order inside factories (not specs): `getByRole`, `getByLabel`, `getByTestId`, then stable CSS/text.

## U-6 Settings & Global Metadata (reference module)

- **U-6.1** Scope: `tests/settings/**`, `AdminBenchmarkPage`, `AdminCountryNotesPage`, `AdminObservationPage`, `AdminEmailTemplatePage`, `pages/SettingsBasePage.ts`, helpers under `tests/settings/helpers/`. Company restriction, admin login and location specs keep `adminLocators` / `commonLocators` until migrated.
- **U-6.2** Entry point: `settingsUiLocators` from `locators/settingsUi.ts` (or `locators/index.ts`). Settings specs and pages never import `commonLocators` or settings DOM from `adminLocators` (and never `adminBenchmark`, `adminCountryNotes`, `adminObservation`, `adminEmailTemplate` from `elements/admin` for DOM; API regex imports like `listApi` / `adminSettingsApi` are allowed). Resolver: `resolveSettingsTestId` (`locators/postmodernization/settings/resolveTestId.ts`).
- **U-6.3** Helpers (use before adding new utils; all resolve controls through `settingsUiLocators`): `notifications.ts` (toasts), `requestCapture.ts` (POST body / response capture), `productRca.ts` (RCA markdown), `divrScheduler.ts`, `settingsTable.ts`, `noteRestore.ts`, `excelSeeds.ts`, `networkBlock.ts`, `alertObservations.ts`, `websiteSession.ts` (website QA-WEB session), `rivrAlertPrecondition.ts`, `vpRegressionPrecondition.ts`, `emailTable.ts`; plus `tests/settings/adminSession.ts` (admin re-login when the session is lost).
- **U-6.4** Before a Settings PR: `npm run check:settings-locators` (or `check:locators`) and `npm run lint:changed`. When FE delivers test ids: `QA_POST_MODERNIZATION=true`, fill `elements/postmodernization/settingsMetadata.ts`, fix post-only gaps, no spec changes if parity was kept.

## U-7 Standard patterns

- **U-7.1** Case id in the title: `test('TC-SET-067: ...')` (or `LOC-024`). `utils/logger` and STLC evidence derive the id from `testInfo.titlePath`.
- **U-7.2** Admin settings UI uses `adminUser`; `restrictedAdminUser` only for non-super-admin cases (e.g. TC-SET-103). Do not reuse `adminUser` where the sheet requires TAM / restricted.
- **U-7.3** Session: rely on `setup-admin` + saved storage state. Page `open()` / `openFromMenu()` call `assertLiveAdminSession`; never probe random admin URLs to check login. `ensureAdminSettingAccess` / `loginPrimaryAdmin` (`tests/settings/adminSession.ts`) are optional recovery, not on every happy path.
- **U-7.4** Test data is single-source: stage countries, companies, messages, MOS seeds, URLs in `utils/test-data/settings.ts` → `settingsData`; location seeds in `utils/test-data/location.ts` → `locationData` / `loc.countries.*`. Message asserts use `seedRegex(settingsData.messages.x)` (handles extra spaces in toasts). Do not duplicate `/Australia/i` or other country literals in filters/asserts when test-data holds the seed.
- **U-7.5** Dynamic entities: `runtimeName('Note')` (`utils/cleanup/runtime-tag.ts` → `Automation_<ts> Note`) or an `Automation`-tagged name such as `` `QA_Automation_Note_${Date.now()}` ``; never a static name. A bare `` `QA_${Date.now()}` `` or faker name is a finding. Destructive actions target the created record or a dedicated seed record, never the first list row.
- **U-7.6** Test-data-driven scenarios: specs destructure once (`const { benchmarkScenarios, messages, mos } = settingsData`) and use scenario getters (`benchmarkScenarios.testData`, `testDataSecond`, `countryNotesScenarios`, `observationScenarios`; `get testData()` points at another country object in `settings.ts` to re-target a case). Do not paste `'Australia'`, `'3.8'`, toast strings or URLs into specs; do not edit `filterCountry('...')` / `toContainText('...')` when only the seed changed; do not add `process.env.QA_COUNTRY` or spec-level constants for data that belongs in test-data; do not change specs only to swap country/company/MOS/message/URL.
- **U-7.7** Settings spec layout: `testData(...)` → `step(...)` per sheet step → page actions on `Admin*Page` (constructed in `beforeEach` from `adminUser`) → `await ok('...', async () => { expect... })` for every material check → `try` / `finally`: capture original before mutating, restore in `finally`, post-`finally` asserts match the captured original only. Long flows: `test.describe.configure({ timeout: 180_000 })` (or higher) on the describe block when sheet steps exceed the default 60 s.
- **U-7.8** Network and API checks: `captureLastPostBody(page, pattern)` (register **before** the triggering click/navigation; assert `getBody()` in `ok`), `capturePostBodies`, `captureLastResponseJson` (`requestCapture.ts`); `utils/networkBody.ts` reads POST bodies (Blob/buffer) and distinguishes Observation list **data** vs `isTotalRecords` requests. Register `waitForResponse` / capture listeners before the action.
- **U-7.9** Observation / Benchmark list and edit waits (page objects): prefer path regexes already on `adminSettingsApi` / `adminObservation.listApi` (kebab **or** underscore, e.g. `observation[-_]list`, `country[-_]benchmark[-_]edit`). Observation pager, page-size, filter OK, Refresh, Reset wait on the **data** list POST via `AdminObservationPage.waitForListData()` (exclude total-count), then assert rows/empty, not only UI idle. Benchmark pager/page-size wait on the `country/benchmark` list POST; Benchmark save waits on `countryBenchmarkEditRequest`. `showRowsWithStatus` skips re-ticking Status when Applied Filters already shows it and bounces page size only after a filter was just applied (filter OK can drop back to 20/page). Ant Yes/No column filters: click the visible menu item, not the opacity-0 checkbox input.
- **U-7.10** Evidence: `stlc-evidence-reporter.cjs` and `storePageEvidence` write under `stlc-evidence/`. Never commit `stlc-evidence/**`, `playwright-report/`, `test-results/`, `auth/*.json`.

## U-8 Page objects and waits

- **U-8.1** `pages/*.ts` never import or call `expect()` (including `expect.poll`). Synchronise with `waitFor`, `waitForURL`, `waitForResponse`, `waitForFunction`; the spec asserts the outcome.
- **U-8.2** Required controls (Reset Filter, Cancel, Save, Edit, primary toolbar icons) must `waitFor({ state: 'visible' })` or throw. Never `if (!(await locator.isVisible().catch(() => false))) return;` on a required control. `isVisible().catch(() => false)` is allowed only for **documented optional** UI (e.g. close `×` vs Escape), and the outcome the user must see (dialog hidden, row visible) is still waited for or thrown. A soft probe followed by continuing as success when empty/error/row UI was required is a finding: wait for empty **or** row, then branch; throw when the required outcome is missing.
- **U-8.3** Multi-step UI interactions in `finally` cleanup that depend on prior test state are guarded with a visibility check or state probe; non-fatal errors are swallowed so teardown never masks the real test result.
- **U-8.4** Session-invalidation tests assert the positive precondition (session existed) before the negative outcome (session cleared).

## U-9 Product mismatch (RCA)

- **U-9.1** When stage differs from the Excel / RCA sheet and the test must fail: call `recordSettingsProductRca({ testCaseId, expected, actual, defectTag?, notes? })` (`tests/settings/helpers/productRca.ts`, appends `stlc-evidence/settings-metadata-product-rca.md`), then `throw new Error('[Product] TC-SET-xxx: ... RCA recorded.')`. No `test.skip`, no dropped sheet steps, no weakened assert. RCA without a failing `throw` is a finding.

## U-10 Sessions and secrets (UI specifics)

- **U-10.1** Admin MFA answers come from `adminMfaAnswers()` in `utils/mfa.ts` (`QA_MFA_DEFAULT_*`); read other values through `env` from `utils/env.ts` (e.g. `env.adminMfaMathsTeacher`), in setup / `adminSession` helpers only. Missing: throw `[Security Error] Missing required MFA answer. Set QA_ADMIN_MFA_MATHS_TEACHER in the local .env file.` `LoginPage.loginAsAdmin()` names the missing variable. Do not print `.env` values. Register new module keys in `utils/env-requirements.ts` and keep `npm run check:env-requirements` passing.
- **U-10.2** Auth state lives in `localStorage` key `k1` (AES-encrypted: `a1` token, `m1` user type, `m2` super-admin). Never `localStorage.setItem('k1', JSON.stringify(...))` (breaks `CommonFunction.decryptLocalStorageData('k1')`, "Malformed UTF-8"). Sign in through `LoginPage.loginAsAdmin()` / `loginAsWebsiteUser()` so the app encrypts `k1`.
- **U-10.3** Admin login is `/admin/userlogin` + MFA. A saved `auth/admin.json` that bounces to website `/login` is logged out: re-login; do not `test.skip` a lost admin session; do not inject a stale admin storage state onto the website page.
- **U-10.4** Check the session by waiting for the **target** admin page's shell (menu or table). Do not open `/admin/fax_reporting`, sleep, then open `/admin/country-benchmark`.

## U-11 Ant Design v6

- **U-11.1** Native `selectOption()` only works on a real `<select>`. Ant selects render options in a portal on `document.body`: click the select, wait for the last `.ant-select-dropdown:not(.ant-select-dropdown-hidden)`, click the matching `.ant-select-item-option`, wait for it to hide.
- **U-11.2** Tables: wait for `.ant-table-tbody > tr.ant-table-row` or for `.ant-spin-spinning` to detach. Filter dropdowns stay mounted: use the last visible `.ant-table-filter-dropdown`. Column Search is often submitted with Enter; a follow-up click on Search can hang.
- **U-11.3** Modals: wait for the `.ant-modal-content` containing the title, click the footer button, wait until hidden. A confirm such as "Sure to cancel?" may be `.ant-popconfirm` / `.ant-popover`, not `role="dialog"`.
- **U-11.4** Disabled Ant links may use `ant-typography-disabled` with no `aria-disabled`; assert the class when that is what the DOM shows.

## U-12 Negative checks

- **U-12.1** Invalid input shows the validation text **and** leaves the submit control disabled: `toHaveText(/MOS must be between 1 and 4.4/i)` + `toBeDisabled()`.
- **U-12.2** Access-control cases assert the real refusal: the forbidden control is absent and the URL is not the protected page. If the account can still see the control, the test fails and that failure stays.

## U-13 Patterns that must not return

Search touched specs, pages, fixtures and auth helpers for these and fix every hit, including copies the task did not set out to edit:

- `process.env.X || 'personal answer'`; new `process.env.QA_*` / `BASE_URL` / storage paths outside `env`.
- `expect(value || true)`, `expect(true).toBe(true)`, `expect(list.length).toBeGreaterThanOrEqual(0)`.
- `if (await locator.isVisible()) { expect(...) }`; soft `isVisible().catch(() => false)` on required controls (U-8.2).
- `localStorage.setItem('k1', ...)` with plain JSON.
- `waitForTimeout` / `setTimeout` to "let the page settle"; opening one admin URL, pausing, opening another to see whether the session is alive.
- A fixture file of thousands of lines.
- Partial RegExp escape (`replace(/\//g, '\\/')`).
- Cancel / save / update that only checks a toast (reopen and assert the value).
- `expect()` inside `pages/*.ts`.
- Post-`finally` asserts assuming a hardcoded restored state (always unrestricted / always empty).
- `/Australia/i` or other country literals duplicated when `loc.countries.*` holds the seed.
- `page.route()` / `blockUrlPattern` without lifecycle cleanup (C-4.6).
- Missing role/env/fixture handled by `test.skip()` instead of throwing `[Account gap]` / `[Security Error]`.
- Unused imports, locals or parameters (Quality eslint fails the PR); hand-wrapped chains Prettier will collapse (`printWidth` 100).
- Raw Playwright locator APIs in `tests/settings/**/*.spec.ts` or `tests/settings/helpers/**/*.ts`; settings specs importing `test` from `utils/fixtures`; toast checks via raw notification CSS/text; `console.log` / custom loggers in settings specs; settings DOM imports from `elements/admin`.
- Hardcoded stage strings or toast regexes where `settingsData` / `seedRegex` exist; changing specs only to swap seed data.
- `recordSettingsProductRca` without a failing `throw`.
- Skipping sheet steps or merging several sheet steps into one `step`; unexplained `.first()` / `.nth(n)` / hardcoded row indexes; declaring a Settings TC done when a single Chromium re-run still flakes.
- Drive-by edits to `playwright.config.ts`, `utils/env.ts`, `package.json`, `.env.example` not required by the task.
- Session-invalidation tests with no positive precondition assertion.

## U-14 Before a PR

- **U-14.1** Quality CI is `npm run lint:changed` (eslint → `prettier --check` → `tsc --noEmit` on files changed vs `kc-main`). Local `npm run lint` alone is not enough. If slow: `npx prettier --write` every touched file, then `npm run lint` and `npx tsc --noEmit`. Prettier: `.prettierrc.json` (`singleQuote`, trailing commas, `printWidth` 100); do not re-break a chain that fits on one line.
- **U-14.2** Migrated modules: `npm run check:locators` passes.
- **U-14.3** Remove unused imports/locals. A CI Quality fail for `@typescript-eslint/no-unused-vars` is a script issue, not a product RCA.
- **U-14.4** No plaintext secrets, raw `k1` writes, `expect()` in `pages/`, `waitForTimeout()`, tautology, conditional skip or oversized fixture. Dynamic names and cleanup in place. No `.env`, `auth/*.json`, evidence binaries or result JSON committed.
- **U-14.5** `utils/env.ts` / `.env.example` change: every new `env` field documented and consumed only through `env`. A module that starts reading a key, or a new `tests/<module>` folder, updates `utils/env-requirements.ts` in the same PR and `npm run check:env-requirements` passes.
- **U-14.6** Config-only diffs (`playwright.config.ts`, `package.json` scripts, CI scripts) are called out in the PR; no config change purely to mask a flaky or failing test.
- **U-14.7** Known stage mismatches are not marked as passes (see C-5.3). LOC-024 hides Info from the menu via Hide Menus; LOC-025 product-confirmed that `/info_coverage` still opens for that user.
- **U-14.8** A module that creates stage records adds `tests/maintenance/sweep-<module>.spec.ts` on `utils/cleanup/sweep-engine.ts` (see `utils/cleanup/README.md`); cleanup is registered via the `cleanup` fixture (`utils/cleanup/fixture.ts`) or `finally`. Existing `` `QA_Note_${Date.now()}` `` names stay valid for the sweeper (`decodeMsSuffix`).
- **U-14.9** Quality commands before push: `npm run check:locators`, `npm run lint:changed`, `npx playwright test ... --workers=1`. Clear `STLC_ONE_CASE` and `STLC_CASE_GREP` before a full suite run.

