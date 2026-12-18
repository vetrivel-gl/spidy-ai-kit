/**
 * One shape for review findings, used by write-findings.mjs (rejects bad JSON before the report) and
 * code-review-report.mjs (normalises and flags what is still missing).
 *
 * - normalizeFinding(): accepts common aliases (issue / description → problem, fix / suggestion → recommendation,
 *   file + line → location, gate → fixGate) and derives the fix gate from the severity when it is missing
 *   (Critical / High → mandatory, Medium → recommended, Low → optional). A Critical is always Mandatory.
 * - validateFinding(): lists what makes a finding unusable — no problem / recommendation, no line number, a placeholder
 *   instead of quoted code, Critical / High without high confidence, a line outside the PR's changed lines.
 */

const SEV = {
  critical: 'Critical',
  p0: 'Critical',
  high: 'High',
  p1: 'High',
  medium: 'Medium',
  p2: 'Medium',
  low: 'Low',
  p3: 'Low'
};
const GATE = {
  mandatory: 'mandatory',
  must: 'mandatory',
  required: 'mandatory',
  recommended: 'recommended',
  should: 'recommended',
  optional: 'optional',
  nit: 'optional'
};
const DEFAULT_GATE = { Critical: 'mandatory', High: 'mandatory', Medium: 'recommended', Low: 'optional' };

const first = (...vals) =>
  vals.find((v) => (typeof v === 'string' ? v.trim() : v !== null && v !== undefined && v !== '')) ?? '';
const text = (v) => (v === null || v === undefined ? '' : String(v));

/** Placeholder text instead of real code: "expect( ... ) without await", "expect() call in page object", "/* no expect() *\/". */
const PLACEHOLDER_CODE_RE =
  /^\s*$|\(\s*\.\.\.\s*\)|\bwithout await\b|\bcall in page object\b|\bin POM\b|\/\*\s*no\s+\w+|^<[^>]+>$|^\.\.\.$|^n\/?a$/i;

export function normalizeFinding(f = {}) {
  const severity =
    SEV[
      String(f.severity || f.level || '')
        .trim()
        .toLowerCase()
    ] || (f.severity ? 'High' : 'High');
  const gateRaw = String(f.fixGate || f.fix_gate || f.gate || f.tag || '')
    .trim()
    .toLowerCase();
  // `mandatory: true / false` (boolean) is a common shorthand for the fix gate.
  const fromBool =
    f.mandatory === true ? 'mandatory' : f.mandatory === false ? (severity === 'Low' ? 'optional' : 'recommended') : '';
  let fixGate = GATE[gateRaw] || fromBool || DEFAULT_GATE[severity];
  if (severity === 'Critical') fixGate = 'mandatory';
  let location = text(
    first(
      f.location,
      f.path && f.line ? `${f.path}:${f.line}` : '',
      f.file && f.line ? `${f.file}:${f.line}` : '',
      f.file,
      f.path
    )
  );
  if (location && f.line && !/:\d+/.test(location)) location = `${location}:${f.line}`;
  return {
    ...f,
    severity,
    fixGate,
    location,
    rule: text(first(f.rule, f.ruleId, f.id)),
    title: text(first(f.title, f.summary, f.heading)),
    problem: text(first(f.problem, f.issue, f.description, f.details, f.message, f.finding)),
    recommendation: text(first(f.recommendation, f.fix, f.suggestion, f.remedy, f.action, f.howToFix)),
    whyItMatters: text(first(f.whyItMatters, f.why, f.impact)),
    currentCode: text(first(f.currentCode, f.current, f.code, f.evidence, f.snippet)),
    suggestedChange: text(first(f.suggestedChange, f.suggested, f.patch, f.after)),
    confidence: text(first(f.confidence)).toLowerCase() || 'medium'
  };
}

/**
 * @param {object} f normalised finding
 * @param {{ ranges?: Map<string, string[]> }} [ctx] reviewIndex addedLineRanges per path (from the scan JSON)
 * @returns {{ errors: string[], warnings: string[] }}
 */
export function validateFinding(f, ctx = {}) {
  const errors = [];
  const warnings = [];
  const m = /^(.+?):(\d+)(?:-(\d+))?$/.exec(f.location || '');
  if (!f.location) errors.push('no location (path:line)');
  else if (!m && !/^(?:repo|PR|pull request)$/i.test(f.location)) {
    errors.push(`location "${f.location}" has no line number`);
  }
  if (!f.rule) errors.push('no rule');
  if (!f.problem) errors.push('no problem (what is wrong and when it fails)');
  if (!f.recommendation && !f.suggestedChange) errors.push('no recommendation or suggestedChange');
  if ((f.severity === 'Critical' || f.severity === 'High') && f.confidence !== 'high') {
    errors.push(
      `${f.severity} with confidence "${f.confidence}" — Critical / High need high confidence (confirm it, ask, or lower the severity)`
    );
  }
  if (f.currentCode && PLACEHOLDER_CODE_RE.test(f.currentCode.trim())) {
    errors.push('currentCode is a placeholder — quote the real changed line(s) from the diff');
  } else if (!f.currentCode && (f.severity === 'Critical' || f.severity === 'High')) {
    warnings.push('no currentCode quoted');
  }
  if (f.fixGate === 'recommended' && f.severity === 'High' && !f.waiver) {
    warnings.push('High marked Recommended — use Mandatory, or add a waiver (reason + owner)');
  }
  if (m && ctx.ranges?.size) {
    const r = ctx.ranges.get(m[1]);
    const line = Number(m[2]);
    if (!r) warnings.push(`${m[1]} is not in the scan's reviewIndex (deleted, unchanged, or a different head?)`);
    else if (
      !r.some((x) => {
        const [a, b] = String(x).split('-').map(Number);
        return line >= a && line <= (b || a);
      })
    ) {
      warnings.push(`line ${line} is outside the changed lines of ${m[1]}`);
    }
  }
  return { errors, warnings };
}

export function rangesFromScan(scan) {
  const map = new Map();
  for (const f of scan?.reviewIndex || []) map.set(f.path, f.addedLineRanges || []);
  return map;
}
