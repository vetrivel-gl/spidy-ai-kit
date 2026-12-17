# API test rules

Extends [core.md](core.md). Source: the repo's `AGENTS.md` (the repo file wins on a local detail). Read before changing specs, helpers, fixtures or the framework. `npm run check` (ESLint, `scripts/check-spec-rules.mjs`, Prettier, `tsc`) and `npm run test:unit` (framework tests) enforce the mechanical rules; the rest are on the author and reviewer. Rule ids (`A-n.m`) are cited by reviews.

## A-1 Where code lives

| Id     | Concern                           | Location                                                                        | Rule                                                                                                                                                  |
| ------ | --------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-1.1  | Specs                             | `tests/<module>/*.spec.ts`                                                      | Orchestrate calls and assertions. Import from `../../fixtures` and the module barrel `../../src/modules/<module>`.                                    |
| A-1.2  | Data-changing specs               | `tests/<module>/*.writes.spec.ts`                                               | The only place a test may change shared data (A-4).                                                                                                   |
| A-1.3  | Module code                       | `src/modules/<module>/`                                                         | `endpoints`, `schemas`, `data`, `test-data.json`, `helper`, `routes`, `known-defects`, `index` (manifest). Registered once in `src/modules/index.ts`. |
| A-1.4  | Calls                             | `src/modules/<module>/helper.ts`                                                | One function per API call; builds the body from a payload template. No assertions. Helpers that read lists throw on a failed call.                    |
| A-1.5  | Request bodies                    | `src/payloads/<module>/*.json`                                                  | Structure only, with `{{placeholders}}`; values come from helpers, `test-data.json` or `dataGenerator` at run time.                                   |
| A-1.6  | Response contracts                | `src/schemas/<module>/*.schema.json`                                            | One per response shape; `additionalProperties: false` unless documented.                                                                              |
| A-1.7  | Routes                            | `src/modules/<module>/endpoints.ts`                                             | Legacy and modern constants. Never a literal path in a spec.                                                                                          |
| A-1.8  | Legacy → modern map, write routes | `src/modules/<module>/routes.ts`                                                | Every modernised route (`mutating` required) and `writeRoutes` (every route that changes data). Startup fails if they disagree.                       |
| A-1.9  | Known defects                     | `src/modules/<module>/known-defects.ts`                                         | One entry per defect/risk: id, kind, title, affected TC ids, **signature**, ticket. Never referenced from specs.                                      |
| A-1.10 | Settings                          | `config/env.ts`                                                                 | The only reader of settings.                                                                                                                          |
| A-1.11 | Console step log                  | `utils/logger.ts`                                                               | Specs never call it. The `_testLog` fixture prints the tree and the verdict (A-8).                                                                    |
| A-1.12 | Framework                         | `src/{auth,client,assertions,compare,known-defects,security,reporting,helpers}` | Module-agnostic: no module names or paths. Covered by `framework-tests/`.                                                                             |

## A-2 Assertions

- **A-2.1** Assert only through `assert.*` (`src/assertions/assert.ts`). Raw `expect` is not allowed in specs.
- **A-2.2** Every JSON response is checked with `assert.response(res, HttpStatus.X, <Module>Schemas.y)` or an envelope check (`tokenError`, `checkAuthError`, `portalStatusError`, `portalStatusSuccess`, ...). A status code alone is not enough.
- **A-2.3** Assert a response before reading values from its body.
- **A-2.4** Assert specific values: exact messages, reference rows (`containsItem`), uniqueness, order, counts against another source.
- **A-2.5** Variants of one rule are one TC: send every variant, then `assert.eachCase` (lists every failing variant by name).
- **A-2.6** List checks report offending rows (`uniqueBy`, `sortedAscBy`, `everyMatches`, `noOffenders`). Never `expect(list.every(...)).toBe(true)`.
- **A-2.7** Forbidden (cannot fail): a test with no `assert.*` call; `length >= 0`; `if (cond) { assert... }` that passes when `cond` is false.
- **A-2.8** Use constants (`HttpStatus`, `StatusMessage`, `Tags`, `Modules`), not literals.

## A-3 Negative and security cases

- **A-3.1** Every endpoint has negative coverage: missing or invalid auth (no token, never-issued, truncated, wrong surface); malformed JSON; wrong HTTP method; validation of each rule (data-driven from `*-invalid-cases.json`, each with its exact message).
- **A-3.2** An "invalid" input is invalid **by construction**. A rejected write with a real record would change it: an unknown country is an ISO user-assigned code, never random letters; an out-of-range value is computed from the rule.
- **A-3.3** Access control asserts the real refusal envelope, not "not 200".
- **A-3.4** A negative case fails when the product accepts the bad input. Never skip it or rewrite it as positive.
- **A-3.5** Known product defects are **not marked in specs**: no tag, no annotation, no `test.fail`. The test keeps asserting correct behaviour and fails. Add the defect to `known-defects.ts` with the TC ids and a `signature` that matches its failure message **and pins the offenders** (their values or count) so a new offender is a new failure. The reporter lists a failure as known only while **every** error of the test matches; a different failure of the same TC, or a failed restore on it, is new. When the reporter lists a defect under "now passing", verify the fix and remove the entry.

## A-4 Data, writes and cleanup

- **A-4.1** No hard-coded environment data in specs. Reference rows and write prefixes live in `src/modules/<module>/test-data.json` (loaded by `data.ts`); unique values come from `dataGenerator`. Retarget an environment by editing the JSON, not the spec.
- **A-4.2** Platform-wide writes live only in `*.writes.spec.ts`, tagged `Tags.write`; run in the `writes` project (after all reads, one at a time); start with `test.skip(!env.allowWrites, ...)` with the documented eslint-disable reason (the sanctioned skip: C-5.1). `ALLOW_WRITES=yes` comes from `.env` (or shell / CI, which win). Outside the writes project, `_writeGuard` fails any test whose call to a mutating route is accepted.
- **A-4.3** For every write, in order: (1) read and assert the current value; (2) `cleanup.register('<what>: restore <original>', restore)` **before** writing (the restore reads the current value: no-op if original; refuses and reports a conflict if it is neither the original nor what this test wrote; otherwise writes the original back; pass the written value to the restore helper); (3) write a valid new value and assert the response; (4) read back and assert the new value.
- **A-4.4** Pick a record that can be restored exactly (e.g. a row whose current values pass validation; null scores cannot be written back).
- **A-4.5** A **read** test that probes a write route with invalid input first registers a snapshot restore of the record it targets (`guardedBenchmarkTarget`, `guardNote`) on a record that can be restored exactly. Never send invalid values for a record you have not snapshotted.
- **A-4.6** One run per checkout (`.run.lock`). CI serialises its runs and uses its own FTS users. Never log the test users in elsewhere during a run.
- **A-4.7** Tests are independent and run in parallel: no shared state, no ordering, no reliance on another test's writes.

## A-5 Auth and secrets

- **A-5.1** Portal and admin sessions come only from the `clientApi` / `adminApi` fixtures (one API login per run, in global setup). Never log in from a spec: a login ends the user's other sessions, including the run's.
- **A-5.2** Specs never read credentials or keys. Missing credentials skip with the variable names; a failed login fails with its real error.
- **A-5.3** Never print, attach or commit secrets. Calls go through the framework clients (Node `fetch`); **never Playwright's `request` / `playwright` fixtures** (their call logs and steps record request headers). The spec rules also reject `process.env` in specs.
- **A-5.4** `assert` never calls `expect` (its report steps record raw values); add checks there in plain code with `fail()`. Traces stay off.
- **A-5.5** Evidence, assertion messages, labels, diffs and the defect report are masked by `src/security/redact.ts`. A new kind of secret (header, body field) must be covered there with a unit test in `framework-tests/redaction.test.ts`.
- **A-5.6** Never commit `.env`; `.env.example` holds placeholders only.

## A-6 Modernisation

- **A-6.1** Every modern route the backend adds gets an entry in `src/modules/<module>/routes.ts` **and** a direct parity test in `tests/<module>/modernisation.spec.ts`.
- **A-6.2** Replay hosts (`COMPARE_BASE_URL` / `COMPARE_PORTAL_URL`) receive the run's auth headers: https only, listed in `COMPARE_TRUSTED_HOSTS` (empty = this host).
- **A-6.3** Read routes are compared on full responses (`compareResponses`: status, content type, body), including when the path did not change (modernised controller, same URL).
- **A-6.4** Write routes: COMPARE_TO_TEST **replays rejected input** (portal `{status:0}`, 4xx, error envelope) against the modern path (LOC-API-029 / 033 style). An **accepted** write is never replayed (it would save twice). Positive writes are compared by writing through the modern route and reading back through the legacy route, in `*.writes.spec.ts` / modernisation specs.
- **A-6.5** `ignorePaths` (JSON paths) or `ignoreArrayOrder` only for a documented, intentional difference, named in the mapping comment.
- **A-6.6** A modern route not deployed yet gets `test.fixme(true, pending.description)` with `tcMeta({ pending: pendingDecision(...) })`; remove the fixme when it ships.

## A-7 Spec shape

- **A-7.1** Every `test.describe` passes `suiteMeta(Modules.x, 'Submodule', [extra tags])`.
- **A-7.2** Every `test` passes `tcMeta({ id, endpoint, tags, smoke?, pending? })`. The id comes from the module's TC sheet; **exactly one smoke TC per endpoint**.
- **A-7.3** Titles: `<TC-ID> [variant] Verify <behaviour>`.
- **A-7.4** Split specs by surface or concern (lists, token validation, request handling, client, admin, modernisation, writes). No one large file.
- **A-7.5** No sleeps (`waitForTimeout`, `setTimeout`), no `.only`, no conditionals deciding whether to assert.
- **A-7.6** Specs never call `logger` or `console.*`.

## A-8 Console step log

- **A-8.1** Import `test` from `fixtures` so the auto fixture `_testLog` prints, per spec: `[INFO] Starting` → `[STEP n] METHOD /path` → `├─ status ...` → `├─ [SUCCESS]` / `[ERROR]` → `[PASSED|FAILED|SKIPPED <TC-ID>]`. The tree is how a run is read; Playwright's `✓` / `✘` is not the verdict.
- **A-8.2** A passing test prints `[PASSED <TC-ID>] All steps completed successfully ✓` as the **last line of that test**. A `✓` without that line is a logger bug, not a pass. Flush the tree, then print the verdict (`[SUCCESS]` after `[PASSED]` is wrong).
- **A-8.3** HTTP status is a fact (`logger.addDetail` in the HTTP client), not a check: `400` / `401` on a passing negative test is `├─ status 400`, never `[ERROR]`. Only a failed `assert.*` prints `[ERROR]`.
- **A-8.4** The tree is written unbuffered (`writeSync` on stdout in `utils/logger.ts`). Do not switch the logger back to `console.log` (buffered worker pipe; the list reporter's cursor-up overwrites `[PASSED]`). Covered by `framework-tests/logger.test.ts`.
- **A-8.5** Specs and helpers never print their own PASSED/FAILED lines (no `logger.logPassed()` at the end of each TC, the UI-repo pattern). The fixture owns the verdict so it prints even when a test throws.

## A-9 Before a PR

- **A-9.1** `npm run check` and `npm run test:unit` pass.
- **A-9.2** `npm test` passes locally against stage with no **new** failures (`reports/known-defects.md`). Touching writes: run with `ALLOW_WRITES=yes` in `.env`. Touching mapped routes: also `COMPARE_TO_TEST=true`.
- **A-9.3** New endpoints have a schema and payloads; positive and negative TCs plus a smoke TC; a route mapping and parity test where a modern route exists.
- **A-9.4** Known defects are register entries with signatures, never tags, `test.fail` or weakened assertions.
- **A-9.5** No secrets, no `.env`, no report output in the diff.

