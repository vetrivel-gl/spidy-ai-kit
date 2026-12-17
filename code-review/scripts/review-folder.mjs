/**
 * Report folder housekeeping shared by code-review-scan.mjs and code-review-report.mjs.
 *
 * Layout: <git-root>/reports/review-reports/<tag>/<tag>-*. When a run writes into one <tag> folder,
 * every other entry in review-reports/ is removed so the folder only holds the latest review.
 * The current <tag> folder is kept: /re-review and /review-report read the findings an earlier
 * /pr-code-review left there.
 */

import fs from 'node:fs';
import path from 'node:path';
import { isCentral } from './report-paths.mjs';

export const REVIEW_REPORTS_DIR = 'review-reports';

/**
 * For an output file <...>/review-reports/<tag>/<file>: create <tag>/ if missing and remove the other
 * entries of review-reports/. Does nothing for any other layout, so a custom --out is never touched.
 * Runs once per process (scan and report call it; the second call is a no-op).
 * @param {string} outputFile
 * @returns {string[]} removed entry names
 */
export function prepareReviewFolder(outputFile) {
  const tagDir = path.dirname(path.resolve(String(outputFile)));
  fs.mkdirSync(tagDir, { recursive: true });
  // Central reports folder (install.mjs --global): every PR folder is kept, nothing is cleared.
  if (isCentral(tagDir)) return [];
  const parent = path.dirname(tagDir);
  if (path.basename(parent).toLowerCase() !== REVIEW_REPORTS_DIR || prepared.has(parent)) return [];
  prepared.add(parent);
  const keep = path.basename(tagDir).toLowerCase();
  const removed = [];
  for (const ent of fs.readdirSync(parent, { withFileTypes: true })) {
    if (ent.name.toLowerCase() === keep) continue;
    try {
      fs.rmSync(path.join(parent, ent.name), { recursive: true, force: true });
      removed.push(ent.name);
    } catch {
      /* locked (open in a viewer) — leave it */
    }
  }
  return removed;
}

const prepared = new Set();
