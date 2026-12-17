/**
 * Project settings: the few names and values that tie the kit to one project (default test automation project by default).
 *
 * Built-in defaults are for a generic test automation project, so nothing changes when no project file exists.
 * Override with ~/.ai-kit/project.json (or AI_KIT_HOME/project.json, or the file in AI_KIT_PROJECT_CONFIG).
 * Example: templates/project.example.json. Only the keys you set are changed; the rest keep the defaults.
 * Zero dependencies, never throws: a missing or broken file falls back to the defaults.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_PROJECT = Object.freeze({
  name: 'Default',
  rules: Object.freeze({
    core: 'core.md',
    ui: 'ui.md',
    api: 'api.md',
    generic: 'generic.md'
  }),
  /** Project review rules for repos of this project: ~/.ai-kit/review-overlays/<name>.md (+ <name>.rules.mjs). */
  reviewOverlay: 'default',
  /** How a repo is recognised as this project's: name prefix, exact names, or a keyword in package.json / AGENTS.md. */
  repoMatch: Object.freeze({
    prefixes: Object.freeze([]),
    names: Object.freeze([]),
    keywords: Object.freeze([])
  }),
  /** Extra hosts for the guardrails. Added to hooks/guardrails.default.json, never replacing it. */
  productionHosts: Object.freeze([]),
  nonProductionHosts: Object.freeze([]),
  /** Shown when a command is blocked for reaching production. Empty: built from the non-production hosts. */
  stageHint: '',
  /** Ticket system used by /qa <KEY> and /setup. Only 'jira' is supported today. */
  ticketSystem: 'jira'
});

export function projectConfigFile(env = process.env) {
  if (env.AI_KIT_PROJECT_CONFIG) return env.AI_KIT_PROJECT_CONFIG;
  return path.join(env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit'), 'project.json');
}

const strList = (v, d) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : [...d]);
const str = (v, d) => (typeof v === 'string' && v.trim() ? v.trim() : d);
const file = (v, d) => {
  const s = str(v, d);
  return /^[A-Za-z0-9._-]+\.md$/.test(s) ? s : d; // a plain file name inside rules/, nothing else
};

/** The merged project settings. Always returns a full object. */
export function loadProject(env = process.env) {
  const d = DEFAULT_PROJECT;
  let user = null;
  try {
    user = JSON.parse(fs.readFileSync(projectConfigFile(env), 'utf8'));
  } catch {
    user = null;
  }
  if (!user || typeof user !== 'object' || Array.isArray(user)) user = {};
  const r = user.rules && typeof user.rules === 'object' ? user.rules : {};
  const m = user.repoMatch && typeof user.repoMatch === 'object' ? user.repoMatch : {};
  return {
    name: str(user.name, d.name),
    rules: {
      core: file(r.core, d.rules.core),
      ui: file(r.ui, d.rules.ui),
      api: file(r.api, d.rules.api),
      generic: file(r.generic, d.rules.generic)
    },
    reviewOverlay: user.reviewOverlay === null ? null : str(user.reviewOverlay, d.reviewOverlay),
    repoMatch: {
      prefixes: strList(m.prefixes, d.repoMatch.prefixes),
      names: strList(m.names, d.repoMatch.names),
      keywords: strList(m.keywords, d.repoMatch.keywords).map((k) => k.toLowerCase())
    },
    productionHosts: strList(user.productionHosts, d.productionHosts),
    nonProductionHosts: strList(user.nonProductionHosts, d.nonProductionHosts),
    stageHint: str(user.stageHint, d.stageHint),
    ticketSystem: str(user.ticketSystem, d.ticketSystem).toLowerCase(),
    source: Object.keys(user).length ? projectConfigFile(env) : 'default'
  };
}

/** True when a repo belongs to the project, by its folder name, package.json and AGENTS.md text. */
export function isProjectRepo(name, pkg = {}, agentsText = '', project = loadProject()) {
  const n = String(name || '');
  const { prefixes, names, keywords } = project.repoMatch;
  if (prefixes.some((p) => n.startsWith(p)) || names.includes(n)) return true;
  const blob = `${pkg?.name || ''} ${pkg?.description || ''} ${agentsText || ''}`.toLowerCase();
  return keywords.some((k) => blob.includes(k));
}
