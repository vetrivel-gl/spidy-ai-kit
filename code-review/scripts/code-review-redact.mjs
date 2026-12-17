/**
 * Shared redaction for scan snippets and report code blocks.
 * Pattern-based only — never list real secret values here (this file ships in the kit).
 */

/** Never echo secrets / full URLs / credential literals in review output. */
export function redactSnippet(s) {
  let out = String(s ?? '');
  // Credential-ish names assigned a literal: password = '…', apiKey: "…", mfaAnswer = `…`
  out = out.replace(
    /((?:password|passwd|pwd|secret|api[_-]?key|private[_-]?key|access[_-]?token|auth[_-]?token|authorization|bearer|mfa\w*|otp\w*|answer\w*|security[_-]?question\w*)\s*[:=]\s*)(['"`])[^'"`]*\2/gi,
    '$1$2[REDACTED]$2'
  );
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._\-+=/]+/gi, '$1[REDACTED]');
  // Any env fallback literal: process.env.X || '…' / ?? '…'
  out = out.replace(/(process\.env\.[A-Za-z0-9_]+\s*(?:\|\||\?\?)\s*)(['"`])[^'"`]*\2/g, '$1$2[REDACTED]$2');
  // Literal passed to fill()/type() on a password / MFA / answer field
  out = out.replace(
    /((?:password|passwd|mfa|otp|answer|secret)\w*['"`]?\s*\)?\s*\.\s*(?:fill|type|pressSequentially)\s*\(\s*)(['"`])[^'"`]*\2/gi,
    '$1$2[REDACTED]$2'
  );
  out = out.replace(/https?:\/\/[^\s'"`]+/gi, '[REDACTED_URL]');
  // Account emails are personal data; keep the domain-free placeholder only.
  out = out.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}\b/gi, '[REDACTED_EMAIL]');
  // Literals that themselves mention password/token
  out = out.replace(/(['"`])[^'"`]{0,40}(?:password|passwd|token)[^'"`]*\1/gi, "'[REDACTED]'");
  return out;
}
