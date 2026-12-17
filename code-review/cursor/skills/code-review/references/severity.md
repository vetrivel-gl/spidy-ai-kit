# Severity + fix gate

## Severity (≡ P0–P3)

| Level        | P#  | Use when                                                | Examples                                                                               |
| ------------ | --- | ------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **Critical** | P0  | Exploit, secret leak, data loss, auth bypass            | Credentials/MFA in git; raw `k1`; injection                                            |
| **High**     | P1  | False-green tests, wrong action/data, isolation breaks  | Soft-pass visibility; missing `await`; missing assert after action; magic env defaults |
| **Medium**   | P2  | Flaky waits, brittle locators, poor TS, hardcoding, DRY | `force: true`; `networkidle`; XPath; hardcoded stage URLs; `any`/`@ts-ignore`          |
| **Low**      | P3  | Naming, minor readability, optional refactor            | Locator preference nits; unused import                                                 |

## Fix gate (required on every finding)

| Gate            | Meaning                                                                                | Default severity map                   |
| --------------- | -------------------------------------------------------------------------------------- | -------------------------------------- |
| **Mandatory**   | Expected fix. **Critical** blocks merge. **High** may be left with a documented reason | All **Critical**; almost all **High**  |
| **Recommended** | Should fix soon; does not block merge                                                  | Most **Medium**                        |
| **Optional**    | Non-blocking review comment                                                            | **Low**; nitpicks; follow-up refactors |

### Mapping tips

- Security + secrets → **Critical** + **Mandatory**; downgrade only with proof it is docs/example/false positive.
- Tests that can pass without verifying → **High** + **Mandatory**.
- Soft-pass / early `return` when UI missing → **High** + **Mandatory**.
- Env config fallbacks for company/user (not secrets) → **High** + **Mandatory** (fail closed), not Critical.
- `.env.example` / AGENTS.md _examples_ of bans → dismiss, not Critical.
- Injection, SSRF, path traversal, unsafe deserialisation, TLS off, secret echoed in CI, `pull_request_target` running fork code → **High** (Critical when exploitable without login or it leaks production secrets) + **Mandatory**.
- Reference to an undefined route / endpoint / config key that breaks the suite or a consistency gate → **Critical**; otherwise **High** + **Mandatory**.
- `cancel-in-progress` on jobs whose tests change shared data, gates that can no longer fail, committed binaries / drivers → **High** + **Mandatory**.
- Missing lockfile, unpinned third-party action, `:latest` image, PR too large → **Medium** + **Recommended**.
- TODO without ticket, commented-out code, missing PR description → **Low** + **Optional**.
- Open-review findings use the same scale. A known CVE in a new dependency: severity of the advisory (Critical / High → Mandatory).
- Style-only → **Optional** or omit.
- Pre-existing outside diff → residual risk, not a blocker unless the PR worsens it.

## Merge / push to main

- **DO NOT MERGE** only when remaining **Critical** > 0.
- Remaining **High** → **MERGE WITH WAIVERS** (intentional leave is allowed; write reason + owner on the finding). Score still deducts (`100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)`, target 85).
- No Critical and no High → **OK TO MERGE** / **APPROVE**.
- **COMMENT ONLY** when High/Medium/Low remain and there is no Critical.
