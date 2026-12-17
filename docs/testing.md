# Testing

| Layer    | Tool                    | Where                                                | Run                                |
| -------- | ----------------------- | ---------------------------------------------------- | ---------------------------------- |
| UI / e2e | Playwright + TypeScript | the repo's `tests/` (see its `playwright.config.ts`) | the suite script in `package.json` |
| API      | Playwright API suite    | `tests/<module>/`                                    | the suite script in `package.json` |

**Standards (your project rules):** [testing/playwright-standards.md](./testing/playwright-standards.md)  
**Validation gate (before PR):** [testing/validation-gate.md](./testing/validation-gate.md)  
**Quality report (after test commands / `/qa report`):** [testing/quality-report.md](./testing/quality-report.md)  
**Token usage (per command):** [testing/token-usage.md](./testing/token-usage.md)

## Which command? (do not mix)

| Type                 | Means                                                 | Command                  |
| -------------------- | ----------------------------------------------------- | ------------------------ |
| **E2e / automation** | Browser user flow                                     | `/generate-ui-tests`     |
| **UI tests**         | One screen, Playwright + TypeScript, own suite folder | `/generate-ui-tests`     |
| **API tests**        | One endpoint, runner already in this repo             | `/generate-api-tests`    |
| **Regression**       | One critical path in the shared Playwright repo       | `/generate-regression`   |
| **Failing run**      | Group, confirm, fix test-side causes                  | `/qa triage` → `/qa fix` |

