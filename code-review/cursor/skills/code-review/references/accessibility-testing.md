# Accessibility lens (app code and a11y tests)

Read when `meta.surfaces` contains **`a11y-tests`**, or a frontend PR changes UI (`frontend-ui`). Target: WCAG 2.2 AA unless `AGENTS.md` says otherwise.

## App code (frontend PRs)

| Id      | Gate        | Check               | Flag when                                                                                                                                                          |
| ------- | ----------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A11Y-C1 | Recommended | Names               | A new button, link, icon button, input or image has no accessible name / label / `alt` (decorative images use `alt=""`).                                           |
| A11Y-C2 | Recommended | Keyboard            | A new control only works with a mouse (`onClick` on a `div` with no role / `tabIndex` / key handler); focus trap in a dialog missing; focus not returned on close. |
| A11Y-C3 | Recommended | Semantics           | Headings skipped or used for styling; lists / tables built from `div`s; ARIA roles that contradict the element.                                                    |
| A11Y-C4 | Recommended | Forms               | Errors shown only by colour, not linked with `aria-describedby`; required state not exposed.                                                                       |
| A11Y-C5 | Recommended | Contrast and motion | New colours below 4.5:1 for text; animation with no `prefers-reduced-motion` handling.                                                                             |
| A11Y-C6 | Optional    | Live updates        | Toasts / async results not announced (`aria-live`).                                                                                                                |

## Automated a11y tests (axe, jest-axe, pa11y, Lighthouse)

| Id      | Gate        | Check                   | Flag when                                                                                                                                         |
| ------- | ----------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| A11Y-T1 | Mandatory   | Violations not silenced | Rules disabled globally, `exclude` on the area the PR changed, or the test asserts a violation count instead of zero for the agreed impact level. |
| A11Y-T2 | Recommended | Changed screens scanned | A new page / dialog / state has no scan, or the scan runs before the content loads.                                                               |
| A11Y-T3 | Recommended | Beyond axe              | Keyboard path and focus order for the new flow are not checked (automated tools find ~30–40% of issues).                                          |

## Do not invent

- WCAG findings on backend or API-only PRs.
- Contrast numbers you did not measure — say "check contrast" instead.
