# Generic test repo rules

Used only when the repo has no `AGENTS.md` and is neither a UI nor API layout. Read `core.md` too; these are the minimum, and the repo's own conventions win.

- **G-1 Genuine assertions.** Every test asserts a specific value, text, URL, status or state. No tautologies, no `if (cond) { assert }` that passes when `cond` is false, no skip to hide a product failure.
- **G-2 State-driven waits.** Wait on the UI, URL or response. No fixed sleeps.
- **G-3 No secrets in code.** Credentials and tokens come from the environment; a missing one fails with the variable name. Never print values.
- **G-4 Isolation and cleanup.** Tests run alone, use unique data, and restore what they change, including when they fail.
- **G-5 Follow the repo.** Reuse existing helpers, fixtures and naming. Mark each assumption you make; do not invent a layout.
- **G-6 Verify.** Run the repo's own lint, typecheck and the affected tests before calling a change done.

