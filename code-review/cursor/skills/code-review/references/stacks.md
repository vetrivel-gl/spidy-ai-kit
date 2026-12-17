# Stack lenses

**Classify first.** Use scan `meta.primaryKind` / `meta.applyLenses`. Do **not** apply `meta.skipLenses`. Do **not** invent findings from another stack.

If `meta.askBeforeReview` or kind is unclear: **ask**, wait, then review. Do not guess the stack.

Read the nearest package `AGENTS.md` when listed.

## api-testing (HTTP / Playwright **request**)

Scan stacks: `playwright-api`. Any repo whose tests call APIs and do not drive a browser.

- Apply [api-testing.md](api-testing.md) + `standards.md`. **When applicable** only for webhooks, tenants, CORS, circuit breakers, load.
- Assert HTTP status **and** schema/body fields the case claims; re-GET after writes.
- Env fail-closed; mutating tests restore; CI must not `exit 0` when credentials are missing.
- Coverage gaps only for **endpoints this PR changes**. Do not invent pagination/RBAC for other APIs.
- **Do not** flag locators, POM, component libraries, session-storage keys, login pages, toasts, or UI waits.

## ui-automation / e2e-regression (Playwright UI)

Scan stacks: `playwright-ui`.

- Specs own `expect()`; page objects never assert (return locators).
- No `waitForTimeout` / sleep-based sync; wait on UI, URL, or response.
- No tautology asserts; no conditional `if (visible) expect(...)`.
- Secrets from env only; throw if missing.
- Mutating tests: unique names + restore in `finally` / `afterEach`.
- Prefer role/label/test-id locators.
- Apply [playwright-typescript.md](playwright-typescript.md) and [ui-testing.md](ui-testing.md).
- **Do not** invent REST client/schema findings unless those files are in the diff.

## Frontend (`frontend-react`, `frontend`)

Any UI app: React, Next, Vue, Angular, Svelte, or another client. Scan stacks: `frontend`.

- Walk [frontend.md](frontend.md): secrets, unsafe HTML, server-side authz, effect cleanup, visible errors, persisted save, a11y, cache keys.
- Prefer the patterns already in the repo. Do not require a library this package does not use.
- **Do not** apply Playwright UI or API-test rules unless those files changed.

## Backend (`backend-laravel`, `backend`)

Any server: Laravel/PHP, Node, Go, Java, .NET, Python, Ruby. Scan stacks: `laravel` or `backend`.

- Walk [backend.md](backend.md): authn/authz, validation and mass assignment, secret/debug leaks, contract tests, partial writes, wrong-caller checks, retries, bounded queries, safe data changes.
- Behavior-preserving unless the ticket asks otherwise.
- Prefer existing service/repository patterns in that repo.
- **Do not** apply Playwright locator or frontend a11y rules unless those files changed.

## Other test suites

The scan reads manifests (`package.json`, `pom.xml`, `build.gradle`, `requirements*.txt`, `pyproject.toml`, `composer.json`, `*.csproj`, `Gemfile`, `go.mod`) and files to fill `meta.techStack` (languages, frameworks, test tools, CI, infra) and picks the suite kind when the repo is only a test suite:

| Detected                                                                                                          | `primaryKind`                                                                  | Lenses                                                                                                                 |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| Selenium (Java / Python / C# / JS), TestNG / JUnit UI, Cypress, WebdriverIO, TestCafe, Robot Framework, Puppeteer | `ui-automation` (or `e2e-regression` when the repo name says e2e / regression) | [ui-testing.md](ui-testing.md) (tool-neutral rules) + [selenium-java.md](selenium-java.md) for Selenium / TestNG / BDD |
| RestAssured, Karate, Postman / Newman, pytest + requests, supertest                                               | `api-testing`                                                                  | [api-testing.md](api-testing.md)                                                                                       |
| Appium, Detox, Espresso, XCUITest                                                                                 | `mobile-testing`                                                               | [mobile-testing.md](mobile-testing.md) + tool-neutral [ui-testing.md](ui-testing.md)                                   |
| k6, JMeter, Gatling, Locust, Artillery                                                                            | `performance-testing`                                                          | [performance-testing.md](performance-testing.md)                                                                       |

A Maven / Gradle / Python project that is only a test suite is **not** classified as a backend.

## Surface lenses (any kind)

`meta.surfaces` says what the diff touches. These lenses load on top of the primary lens:

| Surface                          | Lens                                                              |
| -------------------------------- | ----------------------------------------------------------------- |
| every PR                         | [general.md](general.md) and [open-review.md](open-review.md)     |
| `ci`                             | [ci-cd.md](ci-cd.md)                                              |
| `docker`, `iac`                  | [infrastructure.md](infrastructure.md)                            |
| `migrations`                     | [database.md](database.md)                                        |
| `unit-tests`                     | [unit-testing.md](unit-testing.md)                                |
| `performance-tests`              | [performance-testing.md](performance-testing.md)                  |
| `contract-tests`, `api-contract` | [contract-testing.md](contract-testing.md)                        |
| `a11y-tests`, frontend UI        | [accessibility-testing.md](accessibility-testing.md)              |
| `mobile-tests`                   | [mobile-testing.md](mobile-testing.md)                            |
| `bdd`                            | [selenium-java.md](selenium-java.md) §6                           |
| overlays in `meta.overlays`      | the overlay file ([../overlays/README.md](../overlays/README.md)) |

## Cross-cutting (every stack)

- Diff-scoped review; do not nitpick untouched legacy unless the PR expands the blast radius.
- No committed `.env`, repo-root `auth/*.json` storage-state, tokens, or private keys (payload JSON under `src/payloads/` is not automatically a secret).
- Escape user/URL input before `RegExp`.
- Error paths and empty states, not only happy path.
- Apply [standards.md](standards.md): genuine test verification, DRY, complexity, swallowed errors, weak asserts.

## Which lens

| Kind                                  | Lens                                                                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| api-testing                           | [api-testing.md](api-testing.md)                                                             |
| ui-automation / e2e-regression        | [ui-testing.md](ui-testing.md)                                                               |
| frontend-react / frontend             | [frontend.md](frontend.md)                                                                   |
| backend-laravel / backend             | [backend.md](backend.md)                                                                     |
| mobile-testing                        | [mobile-testing.md](mobile-testing.md)                                                       |
| performance-testing                   | [performance-testing.md](performance-testing.md)                                             |
| library / node-service / infra-config | [general.md](general.md) + [standards.md](standards.md) (+ surface lenses)                   |
| every kind                            | [general.md](general.md), [open-review.md](open-review.md), surface lenses above             |
| project repo only                     | the project overlay from the user-level overlays folder — only the section for `primaryKind` |

Project-only rules stay in that package's `AGENTS.md`. A project's overlay and scan rules (user-level overlays folder, named by `reviewOverlay` in the AI kit's project file) apply only to the repos its `repoMatch` names. Other repos do not get them.
