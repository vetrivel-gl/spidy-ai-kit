# Overlays — add rules without editing the kit

An overlay is a markdown file of extra review rules for one team, repo, product area or stack. The scan finds overlays, checks whether they apply to the PR, and lists the ones that do in `meta.overlays` and `meta.applyLenses` (`overlay: <path>`). The reviewer reads each listed overlay and applies it like a lens.

Use overlays for rules the generic kit should not carry: product names, case-id formats, account pools, domain rules (payments, telephony, healthcare), or a new framework the kit does not cover yet.

## Where to put them

The scan looks in these folders, in this order (the first file with a given `name` wins):

| Folder                                                                                         | Use for                                      |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `<repo>/.review/overlays/`                                                                     | Rules for one repo, committed with that repo |
| `<repo>/review-rules/`                                                                         | Same, if the team prefers a visible folder   |
| `<repo>/.cursor/skills/code-review/overlays/` or `<repo>/.claude/skills/code-review/overlays/` | Rules installed with the kit in that repo    |
| `<workspace>/.review/overlays/`, `<workspace>/.cursor                                          | .claude/skills/code-review/overlays/`        | Rules shared by every repo in a multi-repo workspace |
| this kit's `cursor/skills/code-review/overlays/`                                               | Rules shipped with the kit to every project  |

Files starting with `_` (templates) and `README.md` are ignored.

## Format

```markdown
---
name: payments-rules
appliesTo: [backend, api-testing]
paths: [src/payments/**, tests/payments/**]
---

# Payments rules

| Id    | Gate      | Check                  | Flag when                                   |
| ----- | --------- | ---------------------- | ------------------------------------------- |
| PAY-1 | Mandatory | Amounts in minor units | An amount is stored or compared as a float. |
```

| Field       | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `name`      | Unique overlay name.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `appliesTo` | When it applies. Any of: a `primaryKind` (`api-testing`, `ui-automation`, `e2e-regression`, `frontend-react`, `frontend`, `backend-laravel`, `backend`, `mobile-testing`, `performance-testing`, `library`, `infra-config`), a checklist kind, a stack / test tool (`playwright`, `selenium`, `cypress`, `k6`, `pact` …), a framework (`react`, `laravel`, `spring-boot` …), a language (`typescript`, `java`, `python` …), a surface (`ci`, `dependencies`, `docker`, `migrations`, `unit-tests` …), the project's overlay name (`reviewOverlay` in the AI kit's project file), or `any`. |
| `paths`     | Optional globs. The overlay applies only when the diff touches one of them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

Rules use the same columns, severities and fix gates as the kit lenses ([../references/severity.md](../references/severity.md)), so findings from overlays fit the same report.

## Check that an overlay is picked up

```bash
node scripts/code-review-scan.mjs --repo <git-root> --local --base origin/main --markdown
```

The markdown header lists `Overlays: …` with the reason each one matched.

See [_template.md](_template.md) for a starting file. The kit ships no project overlay. A project's own overlay and scan rules live in the user-level overlays folder (`~/.ai-kit/review-overlays/<reviewOverlay>.md` and `<reviewOverlay>.rules.mjs`, see `scripts/review-project.mjs`); the scan uses them for the repos the project's `repoMatch` names. Approved local rules (`~/.ai-kit/local-rules`) are read the same way.
