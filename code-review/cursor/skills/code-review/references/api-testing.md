# API testing lens (HTTP / Playwright request)

Use when scan `meta.primaryKind` is **`api-testing`**. **Do not** apply UI e2e rules.

This repo drives **HTTP APIs**, not the browser. There are no page objects, Ant Design locators, `k1`, or `LoginPage`.

## Do not invent

| Do **not** flag                                                                     | Why                           |
| ----------------------------------------------------------------------------------- | ----------------------------- |
| `getByRole` / locators / POM / `pages/`                                             | Not this stack                |
| Ant Design `selectOption`, `force: true` click, `networkidle`                       | UI-only                       |
| Encrypted `k1` / storage-state `auth/*.json` as session                             | API uses tokens / HMAC login  |
| Toast / visibility / spinner waits                                                  | No UI                         |
| “Missing locator” or frontend behaviour                                             | Not in the diff               |
| Pagination / 403 / PATCH / CORS / webhooks / load tests for APIs **not** in this PR | Diff-scoped + when-applicable |

If a mechanical hit is a UI rule, **dismiss** it. If you are not sure whether a payload/auth JSON is a real secret, **ask** — do not invent a Critical.

**Scope:** Walk this checklist only for **endpoints, specs, helpers, CI, and clients this PR adds or changes**. Do not fail a location PR for missing billing pagination. Product status codes win (e.g. create may be `200`, not `201`). Nearest package `AGENTS.md` wins. Do not review deleted files or unchanged pre-existing code. Dismiss scan false positives. One finding per root cause.

**Enforcement (do not make every row Mandatory on every PR):**

| Priority        | Area                                                                                | Gate                                          |
| --------------- | ----------------------------------------------------------------------------------- | --------------------------------------------- |
| Critical        | Authn/z, secrets, BOLA/tenant **when resource IDs or tenants exist**, data exposure | Mandatory                                     |
| Critical        | Happy/negative coverage, business rules, persistence                                | Mandatory                                     |
| Critical        | Test independence and restore                                                       | Mandatory                                     |
| High            | Contract/schema, HTTP status/header semantics on **changed** routes                 | Mandatory                                     |
| High            | Error envelopes, client timeouts, bounded retries                                   | Mandatory                                     |
| High            | CI fail-closed, redacted evidence, readable reports                                 | Mandatory                                     |
| When applicable | 202/webhooks/events, multi-tenant, DB asserts, CORS, circuit breaker, 3rd-party     | Ask if the PR does not show that architecture |
| Separate        | Load / stress / SLA baselines                                                       | Residual — not a functional-PR blocker        |

## 1. Coverage (changed endpoints only)

| Check                           | When to flag                                                                                                                              |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **Happy path**                  | Spec claims success but does not assert the **exact** status the API uses (`200` / `201` / `204` / product equivalent)                    |
| **Negative — missing required** | New/changed write or validated input with no case for missing header, query, or body field (expect `400` / `422` or the product envelope) |
| **Negative — types / boundary** | New validated fields with no invalid-type or min/max/special-char case when the PR adds that validation surface                           |
| **Auth 401**                    | Token/session surface in the diff with no missing / invalid / truncated / expired (or never-issued) token case                            |
| **Authz 403**                   | Only if the PR adds a role/permission claim. Do **not** invent RBAC for public or single-token APIs                                       |
| **404**                         | Only if the PR adds get-by-id / mutate-by-id. Flag if a real id is never tested as unknown                                                |
| **HTTP method**                 | Wrong-verb case (`405`) when the PR adds method handling; **GET/HEAD must not write**; PUT vs PATCH only if the PR claims both            |
| **List query**                  | List/search endpoint in the diff with no coverage of limit/offset/page, sort, or filter **the case or OpenAPI claims**                    |

## 2. Assertions & validation depth

Already required: exact status (not `status < 400`), schema/contract, claimed business fields, re-GET after write.

Also check on changed specs:

| Check              | When to flag                                                                                                                                            |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Error envelope** | Negative case asserts “not 200” only — must use the product error schema (code, message, field errors if the API has them)                              |
| **Headers**        | Assert `Content-Type` when comparing/modernising; `Location` when the case is create-with-URI; rate-limit headers only if the PR tests 429 / throttling |

No tautology (`expect(true)`, `|| true`, length `>= 0`). `utils/` must not import `expect()`; a dedicated `assert` helper that never leaks secrets is OK.

## 3. Data, isolation, parallel

| Check            | When to flag                                                                                                                                                          |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Independence** | Test depends on another test’s rows or order                                                                                                                          |
| **Dynamic data** | Hardcoded emails, names, or IDs for **new** entities (timestamps / UUID / `dataGenerator` / Faker-style helpers). Fixed **reference** rows in module `data.ts` are OK |
| **Teardown**     | Mutating calls without restore/delete in `finally` / registry **even on failure**. Restore **before** write; conflict-aware; do not overwrite another run             |
| **Parallel**     | Shared static id/account with `workers > 1` and no lock/unique key — race on stage data                                                                               |

`ALLOW_WRITES` opt-in skip of mutating tests is **not** a false-green of reads.

## 4. Security & env

- Tokens, passwords, API keys from env only. **Throw** if required vars are missing. Never `process.env.X || 'fallback'`.
- Do not commit `.env` or **repo-root** `auth/*.json`. JSON under `src/payloads/` / `src/schemas/` is a fixture unless it embeds a real key.
- Base URL, hosts, tenant ids from env/config — not hardcoded stage URLs in specs.
- Redact tokens and PII from reports, traces, logs, assertion messages, Allure/HTML.

CI: missing `BASE_URL` / token → **fail/Blocked**, not `exit 0`. `KNOWN_DEFECTS_PASS` greens GitHub while tests fail in reports — call out; waive only with owner + report path. `test.skip` / `test.fixme(true)` must not hide an undeployed route as a green suite unless package `AGENTS.md` documents pending + a register.

## 5. Timeouts & stability

- No `waitForTimeout` / `setTimeout` / sleep to “let the API finish”. Poll status, retry-until, or a real response. Client **429 Retry-After** backoff is allowed.
- HTTP client must have an explicit timeout (config or per-call). Flag new `fetch`/`request` with no timeout.
- Retries: bound them. Prefer GET/PUT/idempotent and **429/network** only. Unbounded or default retry on **POST create** that can duplicate a resource → High.

## 6. Structure & maintainability

- Paths, verbs, headers live in a client / module helper — not copy-pasted across new specs.
- Assertions have diagnostic messages (case name, field, expected vs received). Mask secrets in those messages.
- Titles state intent: TC id + condition + expected outcome (e.g. `LOC-API-018 Verify missing token returns the token error envelope`).

## 7. Contract & HTTP standards

Flag on **changed** routes only. Do not invent a full OpenAPI audit.

| Check                       | When to flag                                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| **Status semantics**        | Claimed success/error code does not match the contract (product contract wins over textbook `201`)                           |
| **Headers**                 | Required request header missing from the case; response `Content-Type` / `Location` / rate-limit when the case is about them |
| **Content negotiation**     | PR adds media-type handling and has no unsupported-type case (`415` or product equivalent)                                   |
| **Versioning**              | Versioned path (`/v1` vs `/v4`) in the diff with no parity or deprecation behaviour the spec claims                          |
| **Backward compatibility**  | Schema/`additionalProperties`/field removal in the diff that would break existing consumers without a compare/parity test    |
| **Method/path conventions** | New helpers duplicate inconsistent verbs/paths vs the module barrel                                                          |
| **CORS**                    | **Only** if the PR tests browser origins. Skip for server-to-server REST                                                     |

## 8. Advanced security (when the surface exists)

| Check                        | When to flag                                                                                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **BOLA**                     | Get/mutate-by-id in the diff and the suite has **more than one identity** (client vs admin, or two companies) with no “other user’s / other company’s id” refusal    |
| **Function-level authz**     | Restricted operation in the diff with no insufficient-privilege case (**403** or product envelope)                                                                   |
| **Tenant isolation**         | `company_id` / tenant in payloads or client helpers and no cross-tenant case                                                                                         |
| **Mass assignment**          | Write body in the diff with extra/privileged fields never sent as a negative                                                                                         |
| **Injection / sanitization** | New string fields accepted from clients with no malicious/special-char case **when the PR adds that validation**. Do not demand a full OWASP suite on a health check |
| **Rate limit**               | Only if the PR claims 429 / throttling                                                                                                                               |
| **Sensitive data in body**   | Response schema or assert allows password, token, or secret fields through; logs print them                                                                          |
| **HTTPS**                    | Replay/compare host not `https` (already required for trusted replay). Do not nitpick `http://localhost`                                                             |

Missing/invalid token remains §1 **401**. Secrets in git remain §4.

## 9. Business logic & data integrity

| Check                   | When to flag                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------- |
| **Business rules**      | Spec only checks HTTP 200 while the case title claims a business outcome (scores, notes, flags)         |
| **State transitions**   | Status/workflow field in the diff with no invalid-transition case                                       |
| **Persistence**         | Write without re-GET/list of the same resource (already §2)                                             |
| **Related resources**   | PR updates two endpoints that must agree and never compares them                                        |
| **DB side effects**     | **Only** if the test strategy in the PR reads the DB. Prefer HTTP re-GET; do not invent SQL fixtures    |
| **Duplicate submit**    | Create in the diff with no replay/idempotency case when the product claims idempotency                  |
| **Transactions**        | Multi-step write in the diff with no partial-failure/rollback case **when the PR claims a transaction** |
| **Soft vs hard delete** | Delete in the diff; follow-up GET not asserted                                                          |
| **Concurrent update**   | **When applicable** (etag/lock in the contract). Do not invent a race test for every list GET           |

## 10. Integration & dependencies (when applicable)

Only if the PR adds mocks, 3rd-party clients, or documented downstreams.

- Downstream down / timeout → product error envelope, **no stack traces** in asserted body
- Partial failure of two dependencies if the PR claims that behaviour
- Mocks must not be the only coverage for a critical stage path the CI already hits
- Circuit breaker: only if implemented in this repo’s client

**Ask** if you cannot see a downstream in the diff. Do not invent Kafka/circuit-breaker findings.

## 11. Async & events (when applicable)

Only if the PR adds `202`, jobs, webhooks, or event payloads.

- 202 + job status queued/running/completed/failed
- Webhook signature, failure, retry/backoff **when those files change**
- Eventual consistency: poll a real status (no sleep)
- Duplicate / out-of-order events only if the PR claims ordering

## 12. Performance (not a functional merge blocker)

Record under **residual risk** unless the PR itself adds SLA asserts.

- `maxResponseMs` / duration asserts are OK when already in the framework
- Large payload / pagination-at-scale / load / stress → separate performance work, not High on a functional API PR
- Rate-limit **recovery** only if §8 rate-limit applies

## 13. Documentation & contract sync

- New endpoint/field in the diff without a schema (and OpenAPI/README if the repo keeps one)
- Enum / required / nullable: null vs missing vs empty as **separate** cases when the PR adds that field
- Breaking schema change without compare/parity or a documented version bump

Do not require a new Swagger file if the repo’s contract is JSON Schema under `src/schemas/`.

## 14. Framework quality

Already: reusable client, central `config/env.ts`, no order dependency, bounded retries, tags, parallel + lock, shared `assert`, no path duplication.

Also: skipped/disabled tests need a **reason + tracking id** (pending decision, defect id, ticket). Retries must not turn a real product bug into a pass.

## 15. CI, reporting, traceability

Already: pipeline, fail-closed credentials, redacted evidence, HTML/JUnit/Allure.

Also:

- Health/smoke before (or as) the first stage hit
- Failure evidence = redacted request/response, never raw tokens
- Traceability = TC id on every test (Jira/ticket **when the team uses it**; TC sheet ids satisfy this)
- `KNOWN_DEFECTS_PASS` / retries / skip must not be a quality gate that hides new failures
- Flaky = investigate or quarantine with a defect id — not silent `retries: 99`

## 16. Coverage governance

- New acceptance criteria in the PR description/module sheet without a matching TC
- Risk: auth, writes, and money/permission flows in the diff without negative + persist coverage
- Coverage **percentage** alone is not a pass
- Findings stay Critical / High / Medium / Low with Mandatory / Recommended / Optional

## 17. Route maps, endpoint registries and CI safety

| Check                                  | When to flag                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Default                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| **Route-map integrity**                | A route map / endpoint registry / client wrapper reads a key that does not exist on the endpoints object (for example a route map using `ModernEndpoints.admin.<missing>`). The path resolves to `undefined`, requests go to `/undefined`, and any route-map consistency check crashes. Scan: `route-key-not-defined`.                                                                                                                                                    | Critical when it breaks the suite or a consistency gate; else High · Mandatory |
| **Map and endpoints agree**            | A key is added to the endpoints object but not to the route map (or the reverse), or a consistency test is weakened / skipped to make it pass.                                                                                                                                                                                                                                                                                                                            | High · Mandatory                                                               |
| **CI cancellation vs restore**         | The workflow runs write tests with `concurrency.cancel-in-progress: true` (GitLab `interruptible: true`). A cancelled run never runs `finally` / `afterAll` / `cleanup.register()` restore callbacks, so shared reference data stays altered for the next run. Scan: `ci-cancel-in-progress`, `ci-cancel-with-mutating-tests`. Fix: `cancel-in-progress: false` on test jobs, a separate concurrency group per environment, or a pre-run sweep that restores known state. | High · Mandatory                                                               |
| **Parallel runs on one environment**   | Two workflows / branches / matrix legs can write to the same stage data at once with no concurrency group or lock.                                                                                                                                                                                                                                                                                                                                                        | High · Mandatory                                                               |
| **Token lifecycle**                    | Auth code in the diff, but no case for an expired / revoked / refreshed token, or the suite caches one token for longer than its lifetime.                                                                                                                                                                                                                                                                                                                                | Medium · Recommended                                                           |
| **Schema source**                      | Response schemas in tests drift from the OpenAPI / contract file in the repo, or are copied instead of generated / imported.                                                                                                                                                                                                                                                                                                                                              | Medium · Recommended                                                           |
| **Idempotency and concurrency claims** | The PR claims idempotency keys, optimistic locking or conflict handling, and no test sends the duplicate / concurrent request.                                                                                                                                                                                                                                                                                                                                            | Medium · Recommended                                                           |

## 18. Secrets, transport and the HTTP client (framework)

| Check                                          | When to flag                                                                                                                                                                                                                                                                                             | Default              |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| **Specs never handle secrets**                 | A spec reads an API key, token or password from env / config itself instead of getting an authenticated client or header from a fixture / auth helper.                                                                                                                                                   | High · Mandatory     |
| **No secret in the URL**                       | A key, token or password goes into a path or query string (`?key=`, `&token=`) — it lands in server logs, proxies, reports and step trees. Send it in a header; a negative test that does not need a key sends none (scan: `secret-in-query-string`).                                                    | High · Mandatory     |
| **Redirects keep auth on the same origin**     | The client follows redirects (`redirect: 'follow'`, `maxRedirects` > 0) while sending custom auth headers (`X-Api-Token`, `X-Api-Key` …). Fetch strips only `Authorization` across origins. Use manual redirects and fail on 3xx, or refuse a different origin (scan: `redirect-follow-custom-headers`). | Medium · Mandatory   |
| **HTTPS wherever credentials go**              | Any base / portal / replay host that receives a key, token or password may be `http:` (config does not require `https:` when credentials are set). `http://localhost` and an explicit, named opt-out are fine.                                                                                           | Medium · Mandatory   |
| **Masking is complete**                        | The redaction helper skips short secrets (a minimum length), masks only string values under secret keys (not numbers, booleans, null), or misses JSON-escaped / URL-encoded forms. Register every configured secret; mask by key and by value.                                                           | Medium · Mandatory   |
| **Every request has a timeout**                | A new client or request without a timeout (or with an unbounded one) — a hung host hangs the whole run.                                                                                                                                                                                                  | Medium · Recommended |
| **Validated numbers from responses / cookies** | `Number()` / `parseInt()` on a field that is not checked first; a missing value becomes `NaN` and is sent on as `null` silently. Require a finite integer and fail with the field name.                                                                                                                  | Medium · Recommended |
| **Errors name the cause**                      | A config or auth error surfaces as a bare library message ("Invalid URL", "URI malformed", "login failed") without the setting, cookie or field it came from.                                                                                                                                            | Low · Optional       |
| **Framework does not import modules**          | Shared framework code (client, auth, reporting, known defects) imports a module's endpoints, registry or test code. Pass paths / data in; keep module imports at the composition root.                                                                                                                   | Medium · Recommended |
| **Logs tell facts from checks**                | An HTTP fact (retry, 429 backoff, redirect) is logged as a passing assertion; or code, docs and their unit test disagree on how logs are written (sync vs async ordering).                                                                                                                               | Low · Optional       |

## 19. Test integrity and suite governance

| Check                                        | When to flag                                                                                                                                                                                                                   | Default              |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------- |
| **One smoke test per endpoint**              | Two or more tests marked smoke for the same endpoint across suites (health suite + module suite). Keep one; tag the others regression.                                                                                         | Medium · Recommended |
| **Write parity for a modernised route**      | A new / modern write route has only negative cases. Add a positive write through the new route, read it back through the old (or the reverse), and register the restore **before** writing.                                    | Medium · Recommended |
| **Restore is registered before the write**   | The cleanup / restore callback is added after the mutating call, so a failure between them leaves changed data behind.                                                                                                         | High · Mandatory     |
| **Writes are gated on shared environments**  | Write tests can run on PR CI against a shared stage or production without an explicit opt-in flag (for example `ALLOW_WRITES`).                                                                                                | High · Mandatory     |
| **"Rejected without saving" proves it**      | A test titled "rejects … without saving" asserts the error but never reads the record back to prove nothing changed.                                                                                                           | Medium · Recommended |
| **Title and tags match the assertion**       | Title says "4xx" but asserts only 401; a `positive` tag on a test that asserts a rejection; a smoke tag on a write.                                                                                                            | Low · Optional       |
| **Assertion helpers are strict**             | `Number('')` (= 0) passes an empty numeric header / field; a global or sticky regex (`/g`, `/y`) reused in `.test()` keeps `lastIndex` and fails every other call (scan: `regex-global-test`).                                 | Low · Optional       |
| **Known defects pin a case**                 | A known-defect / expected-failure entry matches a broad pattern (any 500 on an endpoint) instead of one case and one symptom, so new failures are counted as known.                                                            | Medium · Mandatory   |
| **Tests do not bless a known risk**          | A test asserts that risky behaviour is accepted (case-insensitive keys, keys in the query string, missing auth tolerated) while it is still an open product question. Flag it and list it as a decision for the product owner. | Medium · Recommended |
| **Schemas agree with each other**            | The same field has different patterns / formats in different schemas (ISO country code `^[A-Za-z]{2}$` in one, `^[A-Z]{2}$` in another).                                                                                       | Low · Optional       |
| **No hard-coded config in specs or helpers** | Rate limits, sizes, retry counts or literal status codes (`200`, `1`) in a spec or helper instead of config / test data / named constants.                                                                                     | Low · Optional       |
| **Every changed route has negatives**        | A changed route has no malformed-body / wrong-method / missing-auth case while sibling routes do.                                                                                                                              | Medium · Recommended |

## Modernisation / compare

- Compare status, content-type, and body paths. Do not replay writes onto production.
- Replay hosts must be explicit/trusted. Do not invent UI “locator adapt” findings.
