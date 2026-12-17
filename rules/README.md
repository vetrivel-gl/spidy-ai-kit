# Test Automation Rules

The global standard for test automation repos. Commands (`/qa`, `/check`, `/verify-code`, `/pr-code-review`, ...) load these files at run time; nothing is copied into a repo.

| File                                 | Applies to                                                          |
| ------------------------------------ | ------------------------------------------------------------------- |
| [core.md](core.md) | Every test automation repo (ids `C-n.m`)                              |
| [ui.md](ui.md)     | Playwright UI / e2e (ids `U-n.m`) |
| [api.md](api.md)   | API testing (ids `A-n.m`)                        |

## Which rules apply

1. **The nearest repo `AGENTS.md` wins** on a local detail. Read it first; these files fill the rest.
2. Otherwise detect the repo kind from the files present:
   - **UI**: `pages/` + `playwright.config.*` + `locators/` → core + UI.
   - **API**: `src/modules/` + `src/schemas/` + `framework-tests/` → core + API.
   - Neither: core only. Do not apply UI rules to an API repo or API rules to a UI repo.
3. Reviews take the kind from the code-review scan (`meta.primaryKind`) and the default overlay, which cites these ids.

Edit these files (not the repo copies) when a rule changes; then update the review overlay `code-review/cursor/skills/code-review/overlays/default.md` if a check is added or removed.

