---
name: default
appliesTo: [ui-automation, api-testing, e2e-regression, mobile-testing]
paths: []
---

# AI kit rulebook (default overlay)

Links review findings in test-automation repos to the AI kit's rule ids, so a finding says which rule it breaks and the author can read the rule.

**Where the rules are:** the AI kit's `rules/` folder: `~/.ai-kit/rules/` (or `$AI_KIT_HOME/rules/`). The project file (`~/.ai-kit/project.json`, key `rules`) can point `core`, `ui` and `api` at other file names in that folder; use those files when it does. Read the matching rule before citing it. A repo's own `AGENTS.md` wins on a local detail.

| Rules file   | Ids   | Applies to                                |
| ------------ | ----- | ----------------------------------------- |
| `core.md`    | `C-n` | Every test-automation repo (UI and API)   |
| `ui.md`      | `U-n` | Playwright UI / e2e repos                 |
| `api.md`     | `A-n` | API test repos                            |
| `generic.md` | `G-n` | Any other repo with tests (short version) |

## Map from review checks to rule ids

| Review check                                                         | Gate        | Cite                                        |
| -------------------------------------------------------------------- | ----------- | ------------------------------------------- |
| Assertion that cannot fail, `if (cond) { expect }`, toast-only check | Mandatory   | `C-1.1` – `C-1.6`, `A-2.x`, `G-1`           |
| Fixed sleep (`waitForTimeout`, `setTimeout` as a wait, `page.pause`) | Mandatory   | `C-2.1` – `C-2.4`, `U-8.x`, `G-2`           |
| Hard-coded secret, token or password; printing a secret value        | Mandatory   | `C-3.1` – `C-3.5`, `U-10.x`, `A-5.x`, `G-3` |
| Shared or leftover test data, no teardown, test depends on another   | Mandatory   | `C-4.1` – `C-4.6`, `A-4.x`                  |
| Skip or soft-pass that hides a product failure                       | Mandatory   | `C-5.1` – `C-5.3`, `U-9.1`                  |
| Assertion in a helper, page object or API client                     | Recommended | `C-3` (law), `U-1.x`, `A-1.x`               |
| Code in the wrong place (spec vs page object vs helper vs data file) | Recommended | `U-1.x`, `A-1.x`, `A-7.x`                   |
| Locator style, raw selectors, patterns the repo has retired          | Recommended | `U-5.x`, `U-7.x`, `U-11.x`, `U-13`, `A-6.x` |
| Negative or security case missing or turned into a positive test     | Recommended | `C-1.4`, `U-12.x`, `A-3.x`                  |
| Step logging missing                                                 | Optional    | `U-2.x`, `A-8.x`                            |
| PR gates (lint, type check, suite run) not met                       | Recommended | `C-6.x`, `U-14.x`, `A-9.x`                  |

The gate in the rule text wins over this table. Cite the most specific id (`C-1.2`, not `C-1`) in the finding's `rule` field, next to the scan rule id when there is one.

## Do not invent

- Do not cite an id that is not in the rules file; if no rule fits, leave the rule id out.
- Do not apply `U-` rules to an API repo or `A-` rules to a UI repo.
- Do not apply this overlay to repos that are not test automation (application code, libraries, infra): it lists `appliesTo` for that reason.
