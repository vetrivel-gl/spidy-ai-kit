---
description: Critical end-to-end path in the shared Playwright + TypeScript regression repo.
---

# Generate regression

**Rules:** follow `<ai-kit>/docs/command-rules.md` → _Rules_: the nearest repo `AGENTS.md` first, else `<ai-kit>/rules/core.md` plus `ui.md` or `api.md` for this repo kind.

## Script first

1. `node <ai-kit>/scripts/run-context.mjs` — read the context pack; do not re-read what it summarised. Missing prerequisite → report and **stop**.
2. Before writing: `node <ai-kit>/scripts/check-rules.mjs --before`. After writing: `--after` must exit 0 before you say "done".

**Model only for:** choosing the critical path and writing the page object and spec.

**One critical path** in the shared Playwright + TypeScript repo. Page object and spec in the team folder already used here. **Not** a single-screen check. **Not** a spec inside a developer repo.

**HARD GATE:** Preview (**Will apply** vs **Will ignore**) → **stop**. Write only the “Will apply” rows after **yes / apply / go**.

The nightly Excel report stays in the pipeline. Do not create or edit that file.

This command does **not** use `run-tests.mjs`. The preview prints the Playwright command already in this repo. Do not install Playwright.

## Before you write

1. Read only the **Regression** section of the repo's `docs/testing/qa-context.md` (optional; if it is missing, read `playwright.config.*`, `package.json` and `AGENTS.md` instead) (older repos: that section of `AGENTS.md`).
2. Confirm this repo already depends on `@playwright/test` and already has page objects and specs by team or module. Read `playwright.config.ts` and the fixtures file. Cite them.
3. If this is an application repo, **stop**. The spec belongs in the shared regression repo.
4. Reuse the page object. Add a method only when the path needs a step that is not there. A new module with no page object gets a new file next to the others, copying the nearest one's shape.
5. Name the spec the way the neighboring spec is named.

Read at most **2** specs and **2** page objects.

## Rules

Follow [`<ai-kit>/docs/testing/playwright-standards.md`](<ai-kit>/docs/testing/playwright-standards.md) — a test must fail when the feature is broken.

- Page objects hold locators and actions. The spec holds `expect`.
- `await` every `expect`; web-first assertions only, no truthy check on a locator, no `if` around an `expect`.
- Assert the outcome at each step of the path. Do not mock the backend.
- No `waitForTimeout`, no `test.only` / `describe.only` / `test.fixme`, no skip that hides a failure.
- A created record has a unique name and is removed in `finally` or `afterEach`.
- Secrets stay in env.
- The spec walks the critical path. It does not stop at one control.

## Turn 1 — Preview

| Section     | Content                                                                                                          |
| ----------- | ---------------------------------------------------------------------------------------------------------------- |
| Will apply  | spec path · page-object path · critical path · ≤ 5 expects                                                       |
| Fails when  | each expect → the broken behaviour that turns it red                                                             |
| Will ignore | path · why (single screen, other team, missing runner)                                                           |
| Run command | Playwright command already in this repo, plus `--retries=0 --repeat-each=3` for the new spec. 0 tests run = fail |

**Stop.**

## Turn 2 — Apply

Write only the Will apply spec and the page-object methods it needs.

## Do not

- Install packages or invent a second runner
- Add the spec to a developer repo
- Create the Excel report
- Treat this as the next step after `/qa <KEY>` scope is approved

Next: none. Run the printed command.

