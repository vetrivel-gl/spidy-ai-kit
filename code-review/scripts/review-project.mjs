/**
 * The project a reviewed repo belongs to, and that project's own review rules, kept outside the kit.
 *
 * Project settings come from the AI kit's project file (AI_KIT_PROJECT_CONFIG, else AI_KIT_HOME/project.json, else
 * ~/.ai-kit/project.json): `repoMatch` says which repos are the project's, `reviewOverlay` names its review rules.
 * With no project file, or no `reviewOverlay`, the review stays generic.
 *
 * A project's rules live in the user-level overlays folder (CODE_REVIEW_OVERLAYS, else AI_KIT_HOME/review-overlays,
 * else ~/.ai-kit/review-overlays):
 *   <reviewOverlay>.md          overlay the reviewer reads (front matter `appliesTo: [<reviewOverlay>]`)
 *   <reviewOverlay>.rules.mjs   optional scan rules, as ES module exports:
 *     scanRules              [{ id, severity, stacks, test, pathTest?, skip?, hint, functionalCategory? }]
 *     functionalRules        [{ id, category, severity, stacks, test, ... }] (functional profile only)
 *     fixGates               { [ruleId]: 'mandatory' | 'recommended' | 'optional' }
 *     functionalFileChecks   (file, lines) => findings, run on each reviewable file of the project's repos
 * Every rule from that file runs only on the project's repos.
 *
 * Approved local rules (the dashboard's Rules → local rules) are overlays too: CODE_REVIEW_LOCAL_RULES, else
 * AI_KIT_HOME/local-rules, else ~/.ai-kit/local-rules.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const aiHome = (env) => env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit');
const OVERLAY_NAME = /^[A-Za-z0-9_-]+$/;

/** User-level folder with project overlays and project rules. */
export function userOverlaysDir(env = process.env) {
  return env.CODE_REVIEW_OVERLAYS || path.join(aiHome(env), 'review-overlays');
}

/** Folder with this machine's approved local rules (one overlay file per lens). */
export function localRulesDir(env = process.env) {
  return env.CODE_REVIEW_LOCAL_RULES || path.join(aiHome(env), 'local-rules');
}

const strList = (v) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []);

/**
 * The project settings the review needs. Never throws: a missing or broken file means no project.
 * @returns {{ name: string, overlay: string|null, repoMatch: { prefixes: string[], names: string[], keywords: string[] } }}
 */
export function loadReviewProject(env = process.env) {
  const none = { name: '', overlay: null, repoMatch: { prefixes: [], names: [], keywords: [] } };
  let user;
  try {
    user = JSON.parse(fs.readFileSync(env.AI_KIT_PROJECT_CONFIG || path.join(aiHome(env), 'project.json'), 'utf8'));
  } catch {
    return none;
  }
  if (!user || typeof user !== 'object' || Array.isArray(user)) return none;
  const m = user.repoMatch && typeof user.repoMatch === 'object' ? user.repoMatch : {};
  const overlay =
    typeof user.reviewOverlay === 'string' && OVERLAY_NAME.test(user.reviewOverlay) ? user.reviewOverlay : null;
  return {
    name: typeof user.name === 'string' ? user.name : '',
    overlay,
    repoMatch: {
      prefixes: strList(m.prefixes),
      names: strList(m.names),
      keywords: strList(m.keywords).map((k) => k.toLowerCase())
    }
  };
}

/** True when the repo is the project's: name prefix, exact name, or a keyword in package.json / AGENTS.md. */
export function isProjectRepo(name, pkg = {}, agentsText = '', project = loadReviewProject()) {
  const n = String(name || '');
  const { prefixes, names, keywords } = project.repoMatch;
  if (prefixes.some((p) => n.startsWith(p)) || names.includes(n)) return true;
  const blob = `${pkg?.name || ''} ${pkg?.description || ''} ${agentsText || ''}`.toLowerCase();
  return keywords.some((k) => blob.includes(k));
}

const NO_RULES = Object.freeze({ scanRules: [], functionalRules: [], fixGates: {}, functionalFileChecks: null });

/**
 * The project's scan rules from <overlays>/<overlay>.rules.mjs. A missing file means none; a broken one is reported on
 * stderr and skipped, so a review still runs.
 */
export async function loadProjectRules(overlay, env = process.env) {
  if (!overlay) return NO_RULES;
  const file = path.join(userOverlaysDir(env), `${overlay}.rules.mjs`);
  if (!fs.existsSync(file)) return NO_RULES;
  try {
    const mod = await import(pathToFileURL(file).href);
    const tag = (r) => ({ ...r, project: overlay });
    return {
      scanRules: (Array.isArray(mod.scanRules) ? mod.scanRules : []).map(tag),
      functionalRules: (Array.isArray(mod.functionalRules) ? mod.functionalRules : []).map(tag),
      fixGates: mod.fixGates && typeof mod.fixGates === 'object' ? mod.fixGates : {},
      functionalFileChecks: typeof mod.functionalFileChecks === 'function' ? mod.functionalFileChecks : null
    };
  } catch (e) {
    console.error(`code-review: project rules not loaded from ${file}: ${e.message}`);
    return NO_RULES;
  }
}
