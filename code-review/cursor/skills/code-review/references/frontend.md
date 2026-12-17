# Frontend lens

Use when scan `meta.primaryKind` is **`frontend-react`** or **`frontend`** (React, Vue, Angular, Svelte, or another UI app). **Do not** apply Playwright locator, page-object, or API-test rules unless those files are in the diff.

Project conventions (folder layout, design system, state library) live in the package `AGENTS.md`. This list is the generic gate. Mark a row **N/A** when the diff does not touch that surface. Do not invent a finding for a library this repo does not use.

## Checklist

| Id    | Gate        | Check                             | Flag when                                                                                                                                                                                                                       |
| ----- | ----------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FE-1  | Mandatory   | No secrets in the client          | Token, password, API key, or private URL is hardcoded, committed in `.env`, or baked into the bundle. Missing config must fail closed, not fall back to a secret string.                                                        |
| FE-2  | Mandatory   | No unsafe HTML                    | New `dangerouslySetInnerHTML`, `innerHTML`, `v-html`, `bypassSecurityTrust*`, or equivalent renders unsanitized input.                                                                                                          |
| FE-3  | Mandatory   | Authz is not only a hidden button | A new route, page, or privileged action is reachable without the same permission check the product requires. Hiding a control is not authorization.                                                                             |
| FE-4  | Mandatory   | Effects clean up                  | A new effect, timer, subscription, socket, or in-flight request is not cancelled or cleared on unmount / dependency change.                                                                                                     |
| FE-5  | Mandatory   | Failure is visible                | Empty `catch`, a swallowed request error, or a success path that still runs when the load failed. Empty and error states are missing on a screen this PR changes.                                                               |
| FE-6  | Mandatory   | Save is persisted on screen       | After a create/update/delete, the UI still shows the old value, or success is only a toast. The cache, store, or refetch must show the saved value.                                                                             |
| FE-7  | Recommended | Accessible controls               | A new button, link, or input has no accessible name, or cannot be used from the keyboard.                                                                                                                                       |
| FE-8  | Recommended | Cache key is complete             | A query or cache key omits an input that changes the response (id, filter, tenant, locale).                                                                                                                                     |
| FE-9  | Recommended | Types stay narrow                 | New `any`, blanket `ts-ignore` / `eslint-disable`, or an untyped boundary where the surrounding code is typed.                                                                                                                  |
| FE-10 | Recommended | No stale overwrite                | A slow response can overwrite a newer one (missing request id, abort, or sequence check) on a screen the user can change quickly.                                                                                               |
| FE-11 | Optional    | Local checks                      | Project lint and typecheck (or the equivalent this repo uses) are clean for the change.                                                                                                                                         |
| FE-12 | Mandatory   | Tokens stay out of web storage    | A new auth token, refresh token or session id is written to `localStorage` / `sessionStorage` (scan: `token-in-web-storage`). Prefer httpOnly secure cookies; if the repo has accepted storage, say so and check XSS controls.  |
| FE-13 | Mandatory   | No raw HTML sinks                 | `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `v-html`, `bypassSecurityTrust*` with data that is not static or sanitised (scan: `inner-html-assignment`, `dangerously-set-html`).                           |
| FE-14 | Mandatory   | Safe navigation                   | `window.location` / router push to a URL taken from query string or API without an allow-list (scan: `open-redirect`); `target="_blank"` without `rel="noopener noreferrer"` (scan: `target-blank-no-rel`); `javascript:` URLs. |
| FE-15 | Mandatory   | CSRF and cookies                  | A new state-changing request relies on cookies with no CSRF token / SameSite protection the backend expects.                                                                                                                    |
| FE-16 | Recommended | Hooks are correct                 | `react-hooks/exhaustive-deps` disabled (scan: `exhaustive-deps-disabled`); state set during render; derived state copied into `useState`; effects used for what an event handler should do.                                     |
| FE-17 | Recommended | Stable keys and renders           | List `key` is the array index on a list that can reorder (scan: `array-index-key`); new object / function props on every render of a memoised child; render loops.                                                              |
| FE-18 | Recommended | Forms                             | No client validation for required / format rules the server enforces; submit button not disabled while submitting (double submit); server errors not shown next to the field.                                                   |
| FE-19 | Recommended | Error boundary and loading        | A new route / lazy chunk / data screen has no error boundary or loading state; a failed lazy import blanks the page.                                                                                                            |
| FE-20 | Recommended | i18n                              | New user-facing text hardcoded when the repo uses an i18n library; dates, numbers and currency formatted without the locale.                                                                                                    |
| FE-21 | Recommended | Responsive layout                 | Fixed pixel widths or overflow that breaks the changed screen on mobile / narrow widths when the product supports them.                                                                                                         |
| FE-22 | Recommended | Bundle and performance            | A heavy library imported for one helper, a whole icon / lodash set imported, a large page not lazy-loaded, images without size (layout shift).                                                                                  |
| FE-23 | Recommended | Client data handling              | Personal data cached in global state / storage longer than needed; secrets or internal URLs in source maps or `NEXT_PUBLIC_` / `VITE_` env vars.                                                                                |
| FE-24 | Recommended | Accessibility                     | Apply [accessibility-testing.md](accessibility-testing.md) to the changed screens.                                                                                                                                              |

## Severity

- Secret or token in client source / committed env → **Critical Mandatory** (FE-1)
- Unsanitized HTML injection → **Critical** or **High Mandatory** (FE-2)
- Privileged route or action with no permission check → **High Mandatory** (FE-3)
- Effect, timer, subscription, or request not cleaned up → **High Mandatory** (FE-4)
- Swallowed error, or success UI when the load failed → **High Mandatory** (FE-5)
- Mutation that only toasts and leaves stale data → **High Mandatory** (FE-6)
- Control with no accessible name; cache key missing an input; new `any` / blanket ignore; stale response overwrite → **Medium Recommended** (FE-7–FE-10)

## Do not invent

- Playwright locators, page objects, Ant Design test helpers, or storage-state files
- Server-side policy code that is not in this diff
- A specific framework API (React Query, Vuex, NgRx) when the repo uses something else
