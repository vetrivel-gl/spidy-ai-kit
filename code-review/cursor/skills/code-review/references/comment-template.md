# GitHub review comment templates

Always include **File:line**, **Current code**, and **Suggested change** (fenced). Redact secrets/URLs.

## Single finding (cleanup / restore)

````text
### [High][Mandatory] Missing restore after Country Notes mutation
**File:** `tests/location/country-notes.spec.ts:88-96`
**Rule:** isolation-cleanup
**Confidence:** high

**Issue:** The test changes persistent Country Notes data and leaves the changed/deleted value behind.
**Why it matters:** Shared stage data; later runs become order-dependent.

**Current code:**
```ts
await notesPage.saveNote(editedText);
await expect(notesPage.noteCell).toHaveText(editedText);
```

**Suggested change:**
```ts
const original = await notesPage.readNote();
try {
  await notesPage.saveNote(editedText);
  await expect(notesPage.noteCell).toHaveText(editedText);
} finally {
  await notesPage.saveNote(original);
}
```
````

## Security

````text
### [Critical][Mandatory] Hardcoded MFA/secret fallback
**File:** `utils/auth.ts:21`
**Rule:** secret-fallback
**Confidence:** high

**Issue:** `process.env.QA_ADMIN_MFA_MATHS_TEACHER || '…'` embeds a secret fallback in git.
**Why it matters:** Repo readers get the fallback; missing env no longer fails closed.

**Current code:**
```ts
const answer = process.env.QA_ADMIN_MFA_MATHS_TEACHER || '[REDACTED]';
```

**Suggested change:**
```ts
const answer = process.env.QA_ADMIN_MFA_MATHS_TEACHER;
if (!answer) {
  throw new Error(
    '[Security Error] Missing QA_ADMIN_MFA_MATHS_TEACHER in the local .env file.',
  );
}
```
````

## Wrong role fixture

````text
### [High][Mandatory] Restricted-role case still uses default admin fixture
**File:** `tests/settings/access.spec.ts:40`
**Rule:** role-fixture
**Confidence:** high

**Issue:** Env checks for a TAM / restricted account, but the test still runs on `adminUser`.
**Why it matters:** Access-control coverage is claimed but never exercised.

**Current code:**
```ts
test('TAM cannot open …', async ({ adminUser }) => {
```

**Suggested change:**
```ts
test('TAM cannot open …', async ({ testAnalystUser }) => {
```
````

## Verdict line (PR summary comment)

```text
## Code review summary
**Verdict:** CHANGES REQUESTED
**Critical:** 1 · **High:** 2 · **Medium:** 1 · **Low:** 0

Please address Critical/High before approval. Medium/Low can land in follow-ups if agreed.
```
