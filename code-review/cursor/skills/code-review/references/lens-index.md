# Lens index (generated — do not edit)

Read this first. Each line is a **Mandatory** check of a lens. Open the full lens file only for the rows that apply to the
files in this diff (`meta.applyLenses`, `meta.surfaces`), then walk its Recommended / Optional rows for those files.
Regenerate with `node scripts/build-lens-index.mjs` after editing a lens.

## Every PR — [general.md](general.md)

- `GEN-C1` Null / undefined safety
- `GEN-C2` Boundaries
- `GEN-C3` Wrong operator / condition
- `GEN-C4` Async handled
- `GEN-C5` Races and shared state
- `GEN-C6` Error paths
- `GEN-C7` Reference integrity
- `GEN-C11` Calls that do not exist (AI-generated code)
- `GEN-S1` Secrets
- `GEN-S2` Injection
- `GEN-S3` SSRF / open redirect
- `GEN-S4` Crypto
- `GEN-S5` Transport
- `GEN-S6` Deserialisation
- `GEN-S7` Sensitive data in logs / errors
- `GEN-S8` AuthN / AuthZ
- `GEN-S10` Prompt injection aimed at AI tools
- `GEN-K1` Breaking change
- `GEN-T2` Tests can fail
- `GEN-D1` Lockfile
- `GEN-D2` Known vulnerabilities
- `GEN-D6` Typosquatting
- `GEN-M3` Leftovers

## API testing — [api-testing.md](api-testing.md)

- Authn/z, secrets, BOLA/tenant when resource IDs or tenants exist, data exposure
- Happy/negative coverage, business rules, persistence
- Test independence and restore
- Contract/schema, HTTP status/header semantics on changed routes
- Error envelopes, client timeouts, bounded retries
- CI fail-closed, redacted evidence, readable reports
- Route-map integrity
- Map and endpoints agree
- CI cancellation vs restore
- Parallel runs on one environment
- Specs never handle secrets
- No secret in the URL
- Redirects keep auth on the same origin
- HTTPS wherever credentials go
- Masking is complete
- Restore is registered before the write
- Writes are gated on shared environments
- Known defects pin a case

## UI automation / e2e — [ui-testing.md](ui-testing.md)

- Role must drive the test
- Role fixtures must be real
- Do not weaken a known product bug into a pass
- False greens — Blocked vs Pass
- Tests that claim more than they check
- Unblock network stubs
- Runtime records use a unique name
- Tests are independent
- Destructive actions only on the test's own records
- Seed and protected records are not mutated
- Restore the captured original, not a hard-coded end state
- Missing restore entirely
- `L1` Logging never changes behaviour. Same actions, order, assertions, awaits and cleanup as before the logs were a
- `L2` `ok(message, action)` is awaited (`await ok(…)` or returned). An un-awaited `ok` can let the assertion finish 
- `L3` Never swallow `ok`. No `try/catch` (or wrapper) around `ok` that continues after `[ERROR]`; `ok` must rethrow 
- `L4` No secrets or personal data in logs. No passwords, tokens, API keys, MFA answers, `process.env` / `.env` value
- `L5` Logging in `finally` must not stop restore. A throwing `ok(…)` in cleanup skips the remaining restore steps. C
- Missing creds/data Pass/skip; CSV-header/any-row fallback; timeout used to hide missing data or bad locator
- Wrong fixture; hard-coded or missing restore/teardown; soft-pass known mismatch
- Test depends on another test's data or run order
- PII / payload in logs; un-awaited or swallowed `ok`; logging diff that changes asserts or cleanup
- `test.fail` switched on mid-test; title claims more than asserted; isolation assert that cannot fail
- Always-throwing role fixture; role signed in on another role's page; destructive action on an arbitrary record

## Playwright + TypeScript — [playwright-typescript.md](playwright-typescript.md)

- Passwords, tokens, API keys, MFA answers in source
- Magic company/user defaults (`// 'A'`) that hide missing env
- Restore captured original prefs/restrictions/notes (not a hard-coded end state)
- Mutating test with no `finally` / `afterEach` teardown
- Restricted-role / TAM cases must use that role’s fixture/storage state
- Soft-pass / skip on known stage product mismatches
- Missing creds/data Pass or skip instead of fail/Blocked
- Assert CSV header / any row / any toast instead of the claimed record
- Fixed sleeps
- Missing assert after action

## Frontend app — [frontend.md](frontend.md)

- `FE-1` No secrets in the client
- `FE-2` No unsafe HTML
- `FE-3` Authz is not only a hidden button
- `FE-4` Effects clean up
- `FE-5` Failure is visible
- `FE-6` Save is persisted on screen
- `FE-12` Tokens stay out of web storage
- `FE-13` No raw HTML sinks
- `FE-14` Safe navigation
- `FE-15` CSRF and cookies

## Backend service — [backend.md](backend.md)

- `BE-1` Authn and authz on the server
- `BE-2` Input is validated
- `BE-3` No secrets or debug leaks
- `BE-4` Contract is tested
- `BE-5` Failure does not half-write
- `BE-6` Wrong caller is rejected
- `BE-11` No injection
- `BE-12` No SSRF
- `BE-13` Crypto and passwords
- `BE-14` Token verification
- `BE-15` CORS and cookies
- `BE-16` Safe deserialisation and uploads
- `BE-17` TLS on outbound calls

## CI / CD (surface ci) — [ci-cd.md](ci-cd.md)

- `CI-S1` Fork code with secrets
- `CI-S2` Least privilege
- `CI-S3` Secrets stay secret
- `CI-S4` Script injection
- `CI-G1` Gates still gate
- `CI-G2` Cancel vs cleanup
- `CI-D1` Deploy safety

## Docker / IaC (surfaces docker, iac) — [infrastructure.md](infrastructure.md)

- `INF-D1` No secrets in images
- `INF-K1` Secrets
- `INF-T1` Public by default
- `INF-T2` Secrets in state or code
- `INF-T3` Least privilege IAM

## Database (surface migrations) — [database.md](database.md)

- `DB-1a` Backward compatible
- `DB-1b` Reversible
- `DB-1c` Data safety
- `DB-1d` Parameterised SQL

## Unit tests (surface unit-tests) — [unit-testing.md](unit-testing.md)

- `UT-1` Nothing focused or skipped
- `UT-2` Every test asserts
- `UT-3` Asserts can fail
- `UT-4` Deterministic
- `UT-5` Async awaited
- `UT-6` Isolation

## Selenium / TestNG / BDD — [selenium-java.md](selenium-java.md)

- `SEL-W1` No fixed sleeps
- `SEL-W2` Explicit waits only
- `SEL-D1` Driver always quits
- `SEL-D2` No committed drivers or local paths
- `SEL-D3` Thread-safe parallel runs
- `SEL-L2` Page objects hold locators
- `SEL-A1` Failures fail
- `SEL-A2` Assert the outcome
- `SEL-S1` No secrets in suite files
- `SEL-S2` Independent tests
- `BDD-1d` Steps assert

## Performance tests — [performance-testing.md](performance-testing.md)

- `PERF-T1` Never production by accident
- `PERF-T2` Pass / fail thresholds
- `PERF-T3` Response checks
- `PERF-T4` No secrets

## Contract tests — [contract-testing.md](contract-testing.md)

- `CON-1a` Matchers, not exact values
- `CON-1b` Provider verification runs
- `CON-1c` Deploy gate
- `CON-1f` Schema change is compatible

## Mobile tests — [mobile-testing.md](mobile-testing.md)

- `MOB-1a` No fixed sleeps
- `MOB-1b` Session always ends
- `MOB-1c` Capabilities from config

## Accessibility — [accessibility-testing.md](accessibility-testing.md)

- `A11Y-T1` Violations not silenced
