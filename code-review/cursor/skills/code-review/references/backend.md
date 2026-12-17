# Backend lens

Use when scan `meta.primaryKind` is **`backend-laravel`** or **`backend`** (PHP, Node, Go, Java, .NET, Python, Ruby, or another server). **Do not** apply Playwright or frontend accessibility rules unless those files are in the diff.

Framework patterns (service layer, ORM, middleware) live in the package `AGENTS.md`. This list is the generic gate. Mark a row **N/A** when the diff does not touch that surface. Product status codes win over a textbook default (`200` vs `201`).

## Checklist

| Id    | Gate        | Check                            | Flag when                                                                                                                                                                                                        |
| ----- | ----------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| BE-1  | Mandatory   | Authn and authz on the server    | A new or changed route, job, or handler performs a privileged read or write with no authentication or authorization check. A UI-only check does not count.                                                       |
| BE-2  | Mandatory   | Input is validated               | Request body, query, or path is trusted as-is, or a mass-assignment / bind allows a sensitive field (role, tenant, owner, price, flags) to be set by the client.                                                 |
| BE-3  | Mandatory   | No secrets or debug leaks        | Hardcoded secret, committed `.env`, debug dump left in (`dd`, `dump`, `var_dump`, `console.log` of a token), or an error response that returns a stack trace, SQL, or internal path.                             |
| BE-4  | Mandatory   | Contract is tested               | A changed status, field, or error shape has no test that asserts that status and the fields the change claims.                                                                                                   |
| BE-5  | Mandatory   | Failure does not half-write      | A failed step still persists part of the change, or a transaction / cleanup is missing around a multi-step write.                                                                                                |
| BE-6  | Mandatory   | Wrong caller is rejected         | The diff touches resource ids, tenants, or roles, and there is no check that another user or tenant cannot read or change that resource.                                                                         |
| BE-7  | Recommended | Retries do not duplicate         | A create or charge that clients retry can insert or charge twice, with no idempotency key or unique guard.                                                                                                       |
| BE-8  | Recommended | Lists stay bounded               | A new list or relation loads an unbounded set, or adds an obvious per-row query on the changed path.                                                                                                             |
| BE-9  | Recommended | Data changes are safe            | A migration or script drops, rewrites, or backfills existing data with no backward-compatible step or explicit gate.                                                                                             |
| BE-10 | Optional    | Logs stay clean                  | Logs include tokens, passwords, or full request bodies.                                                                                                                                                          |
| BE-11 | Mandatory   | No injection                     | SQL / NoSQL / ORM raw query, shell command, file path, template or LDAP built from input (scan: `sql-string-concat`, `shell-command-injection`, `path-traversal`). Use bound parameters and allow-lists.         |
| BE-12 | Mandatory   | No SSRF                          | The server fetches a URL from the request with no host allow-list and no block on internal / metadata addresses (scan: `ssrf-user-url`).                                                                         |
| BE-13 | Mandatory   | Crypto and passwords             | md5 / sha1 / unsalted hashes for passwords or tokens, homemade crypto, `Math.random` / `rand()` for secrets (scan: `weak-hash-crypto`). Use bcrypt / argon2 / scrypt and a CSPRNG.                               |
| BE-14 | Mandatory   | Token verification               | JWT decoded without verifying signature, `alg: none` accepted, expiry ignored, audience / issuer not checked (scan: `jwt-not-verified`).                                                                         |
| BE-15 | Mandatory   | CORS and cookies                 | `Access-Control-Allow-Origin: *` (or reflect-any-origin) with credentials (scan: `cors-wildcard`); session cookies without `HttpOnly` / `Secure` / `SameSite`.                                                   |
| BE-16 | Mandatory   | Safe deserialisation and uploads | `pickle` / `yaml.load` / `unserialize` / `ObjectInputStream` on outside data (scan: `unsafe-deserialization`); uploads without type / size checks, stored under a user-chosen name, or served from the web root. |
| BE-17 | Mandatory   | TLS on outbound calls            | Certificate verification turned off (scan: `tls-verification-disabled`).                                                                                                                                         |
| BE-18 | Recommended | Rate limits                      | Login, OTP, password reset, signup, search or export endpoints added with no rate limit / lockout.                                                                                                               |
| BE-19 | Recommended | Jobs and queues                  | A new job is not idempotent, retries without a limit or back-off, has no dead-letter / failure handling, or is dispatched inside a transaction that may roll back.                                               |
| BE-20 | Recommended | Outbound calls                   | No timeout, no retry limit, no circuit breaker / fallback on a new call to another service; secrets passed in query strings.                                                                                     |
| BE-21 | Recommended | Caching                          | A cache written by the change is not invalidated after the write that changes it; cache keys miss the tenant / user / locale.                                                                                    |
| BE-22 | Recommended | Error contract                   | New errors do not follow the repo's error envelope / status codes; internal exception messages returned to the client.                                                                                           |
| BE-23 | Recommended | Config                           | New config read without validation at startup; defaults that are unsafe in production (debug on, permissive CORS, test keys).                                                                                    |
| BE-24 | Recommended | Database                         | Apply [database.md](database.md) when the diff has migrations or raw SQL.                                                                                                                                        |

## Severity

- Missing authn/authz, mass assignment of a sensitive field, hardcoded secret, or debug/stack trace returned to the client → **Critical** or **High Mandatory** (BE-1–BE-3)
- Changed contract with no test of status and claimed fields → **High Mandatory** (BE-4)
- Partial write on failure → **High Mandatory** (BE-5)
- Resource id or tenant in the diff with no wrong-caller check → **High Mandatory** (BE-6)
- Retry can duplicate a create/charge; unbounded list or new N+1; destructive data change with no gate → **Medium Recommended** (BE-7–BE-9)
- Tokens or full bodies in logs → **Low** unless a secret is logged, then **Critical** (BE-10)

## Do not invent

- UI locators, page objects, or component accessibility
- Pagination, webhooks, or CORS for endpoints this PR does not change
- A framework helper this repo does not use (name the pattern, not a foreign ORM)
