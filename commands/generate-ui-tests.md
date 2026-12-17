---
description: UI / e2e test for one screen or flow in this Playwright + TypeScript repo (alias /generate-e2e-tests). Context script first, model only to design and write.
---

# Generate UI tests

**Rules:** `<ai-kit>/docs/command-rules.md` → _Rules_ (nearest repo `AGENTS.md`, else `<ai-kit>/rules/core.md` + `ui.md`; generic repo → `<ai-kit>/rules/generic.md`).

One screen or one flow in this test repo — Playwright + TypeScript. A login-to-logout journey in the shared regression repo is `/generate-regression`; endpoints are `/generate-api-tests`. This command replaces `/generate-e2e-tests`; `/qa <KEY> ui` and `/qa <KEY> e2e` both start `ui-tester`.

## Script first

1. `node <ai-kit>/scripts/run-context.mjs` → read the context pack (kind, rule files, `AGENTS.md`, `playwright.config`, fixtures, page objects, locators, env names, prod guard). **Do not re-read files it summarised.** No suite, no `baseURL`, env names missing, or a production URL → report and **stop**.
2. Load the rule files the pack names and cite rule ids (`C-`/`U-`) in the preview.
3. `node <ai-kit>/scripts/check-rules.mjs --before`. After writing: `--after` must exit 0 before you say done.
4. Run specs: `node <ai-kit>/scripts/run-tests.mjs` (the hook runs it on `/generate-ui-tests run yes`); read `.cursor/last-run/tests.json`, never re-run to look.

## Model only for

Choosing the outcome each `expect` proves · writing the spec and page-object method · picking a stable locator · rating recorded locators. Limits: ≤ 2 specs and ≤ 2 page objects read beyond the pack, one question at a time.

**HARD GATE:** Preview (**Will apply** / **Will ignore**) → **stop** → write only after **yes / apply / go**.

## Before you write

1. The suite facts come from the pack (or the repo's `docs/testing/qa-context.md` when it exists). No `@playwright/test` in the repo → **stop**; never invent Playwright, Cypress or Selenium. Shared regression repo → **stop**, use `/generate-regression`.
2. Use the config's `baseURL` and `storageState`; mock the API the way the nearest spec does. **New module, no page object yet:** create one next to the others, copying the nearest one's shape (say which in the preview).
3. A spec that **fails against existing app code** stays failing in the report — never change production code or skip it to go green.

## From a recording (`from-recording`)

Input: Playwright recorder output (pasted or a path). Raw steps, not a test.

1. Map each step to an **existing** page-object method; add one only when none fits (locators live in the page object).
2. Rate each locator: **good** = `getByRole` + name, `getByLabel`, `getByTestId`; **weak** = CSS class, `nth()`, XPath, changing text, generated ids. Ask for a `data-testid` for weak ones; never guess.
3. Replace hard-coded URLs with `page.goto('/path')`, typed credentials with the login helper or `storageState`, typed data with unique data + cleanup.
4. Ask which outcome proves the screen works, then add awaited web-first `expect`s with a **Fails when**. Drop recorder noise.

The preview adds a **Locators** table: step · recorded locator · rating · proposal or question.

## Rules (the mechanical ones are enforced by `check-rules.mjs`)

Follow `<ai-kit>/docs/testing/playwright-standards.md` and the loaded rule files.

- Page objects hold locators and actions; the spec holds every `expect` (`U-8.1`). `await` every `expect`, web-first only; assert the outcome, not the click (`C-1.3`).
- No `waitForTimeout`, no `.only`, no skip that hides a failure (`C-2.1`, `C-5.1`, `C-6.3`).
- A created record has a unique name and is removed in `finally` / `afterEach`; restore the captured original (`C-4.2`, `C-4.3`).
- Secrets and URLs from the repo's env module only (`C-3.1`, `C-3.2`). Do not edit production `src/` or repo config for one test (`C-6.2`).

## Turn 1 — Preview

| Section     | Content                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------ |
| Will apply  | spec path · page-object path · screen · ≤ 5 expects · rule ids                             |
| Fails when  | each expect → the broken behaviour that turns it red                                       |
| Will ignore | path · why                                                                                 |
| Run command | the suite's script plus `--retries=0 --repeat-each=3` for the new spec; 0 tests run = fail |

**Stop.**

## Turn 2 — Apply

Write only the Will apply files, run `check-rules.mjs --after`, then print the run command. Do not install packages, cover a full journey, or create the nightly Excel report.

Next: none. Run the printed command.

