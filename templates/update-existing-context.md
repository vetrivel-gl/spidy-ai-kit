# Update prompt — existing AI context

Use when a convention changes or context drifted in a example-org QA repo. Paste into Cursor, Claude Code or Copilot with the **repo root** as workspace.

---

## Prompt (copy from here)

Update AI context files in this repo to reflect the following change(s):

```
<PASTE: what changed — e.g. new test-data file, new module registered in locators/modernization, new env var, new Settings helper>
```

### Rules

1. **Read current** `AGENTS.md` (or `docs/ai-kit-agents.md`), `.github/copilot-instructions.md` and `docs/testing/qa-context.md` first.
2. **Update `AGENTS.md` first** (canonical), then reconcile:
   - `.github/copilot-instructions.md`
   - `docs/testing/playwright-standards.md` when a test rule changed
   - `docs/testing/qa-context.md` when a suite, environment, user or run command changed
3. **Minimal diff** — only files affected by this change. Keep `AGENTS.md` ≤ 10 KB; put detail in a linked doc.
4. **Do not** weaken a example-org rule (assertions, waits, env, cleanup) to make a change fit.
5. Output a short **changelog** table: File | Change.

### If the change is a new module or helper

Also update the module list in `qa-context.md` and, for a migrated module, note the `scripts/locator-modules.mjs` registration.

### Verification

- No contradictions between `AGENTS.md` and the Copilot mirror

Plan first. List files. **Stop.** Implement only after approval.

---

## Examples of good change descriptions

**Good:** "Settings specs must import `test` from `./fixtures` — document in AGENTS and playwright-standards."

**Good:** "New module `reports` registered for `check:locators` — add it to qa-context."

**Bad:** "Update AI stuff" (too vague)

