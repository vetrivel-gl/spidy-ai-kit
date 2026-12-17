/**
 * Shared merge + score rules for scan and HTML/PDF reports.
 *
 * Merge (confirmed remaining findings):
 *   Critical > 0  → DO NOT MERGE
 *   High > 0      → MERGE WITH WAIVERS (High may be left with a documented reason)
 *   else          → OK TO MERGE
 *
 * Score (always deducted, even when High is waived):
 *   100 − 40×Critical − 10×High − 3×Medium (at most −10 in total) − 1×Low (at most −5 in total)  (floor 0)
 *   Target 85/100. Critical remaining never meets target. Medium / Low are capped so many small issues cannot sink
 *   the score: with no Critical and no High the score is always 85 or more (meets the target, matches OK TO MERGE).
 */

export const SCORE_MAX = 100;
export const SCORE_TARGET = 85;
/** Yellow band starts here; below this is red. Green starts at SCORE_TARGET. */
export const SCORE_YELLOW = 75;

export function scoreBand(total) {
  const n = Number(total);
  const v = Number.isFinite(n) ? n : 0;
  if (v < SCORE_YELLOW) return 'red';
  if (v < SCORE_TARGET) return 'yellow';
  return 'green';
}

export function scoreBadgeClass(total) {
  const band = scoreBand(total);
  if (band === 'red') return 'warn';
  if (band === 'yellow') return 'mid';
  return 'ok';
}
export const SCORE_WEIGHTS = Object.freeze({
  Critical: 40,
  High: 10,
  Medium: 3,
  Low: 1
});

/** Most a severity can take off in total (Critical and High are never capped). */
export const SCORE_CAPS = Object.freeze({ Medium: 10, Low: 5 });

export function emptyCounts() {
  return { Critical: 0, High: 0, Medium: 0, Low: 0 };
}

export function normalizeCounts(counts) {
  const c = emptyCounts();
  if (!counts) return c;
  c.Critical = Number(counts.Critical) || 0;
  c.High = Number(counts.High) || 0;
  c.Medium = Number(counts.Medium) || 0;
  c.Low = Number(counts.Low) || 0;
  return c;
}

const SEVERITY_ALIASES = {
  critical: 'Critical',
  blocker: 'Critical',
  p0: 'Critical',
  high: 'High',
  major: 'High',
  p1: 'High',
  medium: 'Medium',
  moderate: 'Medium',
  p2: 'Medium',
  low: 'Low',
  minor: 'Low',
  trivial: 'Low',
  nit: 'Low',
  info: 'Low',
  p3: 'Low'
};

/**
 * Canonical severity (Critical / High / Medium / Low) for any spelling ("high", "HIGH", "P1", "Blocker").
 * Missing → `fallback`. An unrecognised value counts as High so it can never turn into OK TO MERGE.
 */
export function normalizeSeverity(severity, fallback = 'Medium') {
  const raw = String(severity ?? '').trim();
  if (!raw) return fallback;
  return SEVERITY_ALIASES[raw.toLowerCase()] || 'High';
}

export function countBySeverity(findings) {
  const c = emptyCounts();
  for (const f of findings || []) {
    c[normalizeSeverity(f?.severity)] += 1;
  }
  return c;
}

export function scoreFromCounts(counts) {
  const c = normalizeCounts(counts);
  const raw = {
    Critical: c.Critical * SCORE_WEIGHTS.Critical,
    High: c.High * SCORE_WEIGHTS.High,
    Medium: c.Medium * SCORE_WEIGHTS.Medium,
    Low: c.Low * SCORE_WEIGHTS.Low
  };
  const deductions = {
    ...raw,
    Medium: Math.min(raw.Medium, SCORE_CAPS.Medium),
    Low: Math.min(raw.Low, SCORE_CAPS.Low)
  };
  // Shown next to the score so a capped count is never hidden: "Medium: 8 found (−10, capped)".
  const capped = ['Medium', 'Low']
    .filter((s) => raw[s] > deductions[s])
    .map((s) => `${s}: ${c[s]} found (−${deductions[s]}, capped)`);
  const deducted = deductions.Critical + deductions.High + deductions.Medium + deductions.Low;
  const total = Math.max(0, SCORE_MAX - deducted);
  return {
    total,
    max: SCORE_MAX,
    target: SCORE_TARGET,
    yellowAt: SCORE_YELLOW,
    band: scoreBand(total),
    badgeClass: scoreBadgeClass(total),
    meetsTarget: total >= SCORE_TARGET && c.Critical === 0,
    weights: { ...SCORE_WEIGHTS },
    counts: c,
    deductions,
    uncappedDeductions: raw,
    caps: { ...SCORE_CAPS },
    capped,
    formula: `100 − ${SCORE_WEIGHTS.Critical}×C − ${SCORE_WEIGHTS.High}×H − ${SCORE_WEIGHTS.Medium}×M (max −${SCORE_CAPS.Medium}) − ${SCORE_WEIGHTS.Low}×L (max −${SCORE_CAPS.Low})`
  };
}

function waiverText(w) {
  if (!w) return '';
  if (typeof w === 'string') return w.trim();
  const owner = w.owner || w.by || '';
  const reason = w.reason || w.text || '';
  return [owner, reason].filter(Boolean).join(' — ');
}

/** Critical → DO NOT MERGE. High only → suggest fix; list waivers if present. */
export function mergeAdvice(counts, findings = []) {
  const c = normalizeCounts(counts);
  const waivers = (Array.isArray(findings) ? findings : [])
    .map((f) => ({
      severity: f.severity || '',
      location: f.location || '',
      title: f.title || f.problem || '',
      waiver: waiverText(f.waiver)
    }))
    .filter((w) => w.waiver);
  const highWaivers = waivers.filter((w) => /high/i.test(w.severity));
  if (c.Critical > 0) {
    return {
      mergeRecommendation: 'DO NOT MERGE',
      verdict: 'CHANGES REQUESTED',
      actionHint: 'DO NOT MERGE — remaining Critical must be fixed.',
      waivers
    };
  }
  if (c.High > 0) {
    const waiverNote = highWaivers.length
      ? ` Waiver recorded for ${highWaivers.length} High finding(s).`
      : ' If leaving High, add a waiver (reason + owner).';
    return {
      mergeRecommendation: 'MERGE WITH WAIVERS',
      verdict: 'COMMENT ONLY',
      actionHint: `Suggest fixing remaining High.${waiverNote}`,
      waivers
    };
  }
  return {
    mergeRecommendation: 'OK TO MERGE',
    verdict: 'APPROVE',
    actionHint: 'No Critical or High remaining.',
    waivers
  };
}

export function mergeFromCounts(counts) {
  const { mergeRecommendation, verdict } = mergeAdvice(counts);
  return { mergeRecommendation, verdict };
}

export function scoreAndMerge(findingsOrCounts) {
  const counts = Array.isArray(findingsOrCounts)
    ? countBySeverity(findingsOrCounts)
    : normalizeCounts(findingsOrCounts);
  const findings = Array.isArray(findingsOrCounts) ? findingsOrCounts : [];
  return { ...mergeAdvice(counts, findings), score: scoreFromCounts(counts) };
}
