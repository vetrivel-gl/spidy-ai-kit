/**
 * Core / shared change impact for code-review-scan.mjs (every profile).
 *
 * Lists changed files in framework core, configuration, env, auth/login and shared helpers so the
 * author confirms each change is intended and existing behaviour is unchanged. Adds:
 *   - importedBy: how many files import the changed file (blast radius)
 *   - removedExports / changedSignatures: exported names or methods removed or re-signed, with the
 *     files that still reference them (a removed name that is still referenced is a mechanical finding)
 *   - keyLines: the removed / added lines (redacted) to confirm at a glance
 *
 * References are searched in the working tree; in --pr / --diff mode the tree may not match the PR head.
 *
 * Options (used by the functional profile only; the default call is unchanged):
 *   - extraAreas: more areas, checked before CORE_AREAS (tooling / gate files the default list misses)
 *   - moduleOwned: shared-helper files whose importers all sit in one tests/<module>/ folder move to
 *     result.moduleOwned, so the shared table lists only files other modules depend on
 */

import fs from 'node:fs';
import path from 'node:path';
import { redactSnippet } from './code-review-redact.mjs';

/** First match wins. Specs / tests themselves are never "core". */
const CORE_AREAS = [
  {
    area: 'dependencies',
    label: 'Dependencies',
    risk: 'medium',
    test: /(?:^|\/)(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock)$/i,
    check:
      'Lockfile changed — confirm every bump is intended (major versions, Playwright / browser versions) and matches package.json.'
  },
  {
    area: 'config',
    label: 'Configuration / CI',
    risk: 'high',
    test: /(?:^|\/)(?:playwright\.config\.[cm]?[jt]s|(?:vite|webpack|jest|vitest)\.config\.[cm]?[jt]s|tsconfig[^/]*\.json|eslint\.config\.[cm]?[jt]s|\.eslintrc[^/]*|\.prettierrc[^/]*|package\.json|composer\.json|sonar-project\.properties|Dockerfile|docker-compose[^/]*\.ya?ml|\.github\/workflows\/[^/]+\.ya?ml|config\/[^/]+\.php|phpunit\.xml(?:\.dist)?)$/i,
    check:
      'Framework / build / CI configuration changed — confirm workers, timeouts, retries, baseURL, projects, reporters, scripts, dependencies and lint rules still match what the whole suite expects.'
  },
  {
    area: 'env',
    label: 'Environment / settings',
    risk: 'high',
    test: /(?:^|\/)(?:utils\/env[^/]*\.[cm]?[jt]s|\.env(?:\.[\w-]+)?|config\/env[^/]*)$/i,
    check:
      'Environment variable names, defaults or fail-fast checks changed — confirm .env.example, CI secrets and every reader are updated and a missing value still throws.'
  },
  {
    area: 'auth-login',
    label: 'Auth / login / session',
    risk: 'high',
    test: /(?:^|\/)auth\/|(?:^|\/)tests\/setup\/|(?:^|\/)[^/]*(?:login|logout|auth|mfa|session|sso|password|credential)[^/]*\.(?:[cm]?[jt]sx?|php)$/i,
    check:
      'Login, MFA, session or saved-auth flow changed — confirm every role still signs in, storage states stay separate, one login does not end another suite session, and no secret is logged.'
  },
  {
    area: 'framework-core',
    label: 'Framework core',
    risk: 'high',
    test: /(?:^|\/)(?:utils\/(?:fixtures|logger|test-logger-helper|testUtils|report-teardown|browser-window|regexp)\.[cm]?[jt]s|pages\/(?:BasePage|index)\.[cm]?[jt]s|tests\/[^/]+\/fixtures\.[cm]?[jt]s|[^/]*reporter[^/]*\.[cm]?[jt]s|scripts\/run-[^/]+\.[cm]?[jt]s|global-(?:setup|teardown)\.[cm]?[jt]s|utils\/api\/(?:api-client|cleanup|index)\.[cm]?[jt]s|app\/Http\/Kernel\.php|app\/Http\/Middleware\/[^/]+\.php|app\/Providers\/[^/]+\.php|routes\/[^/]+\.php)$/i,
    check:
      'Core framework file (fixtures, base page, logger, reporter, runner, API client, middleware) changed — every test depends on it; confirm behaviour for existing callers is unchanged.'
  },
  {
    area: 'shared-helpers',
    label: 'Shared helpers / page objects',
    risk: 'medium',
    test: /(?:^|\/)(?:utils|pages|locators|elements|helpers?|lib|fixtures)\/|(?:^|\/)src\/(?:utils|hooks|services|api|lib|components\/common)\/|(?:^|\/)app\/(?:Services|Repositories|Helpers|Traits)\/|(?:^|\/)tests\/[^/]+\/[^/]*(?:support|personas|log)[^/]*\.[cm]?[jt]s$/i,
    check:
      'Shared helper / page object / locator / test data changed — confirm callers in other modules still get the same selectors, return values, waits, data and thrown errors.'
  }
];

const TEST_FILE_RE = /\.(?:spec|test)\.[cm]?[jt]sx?$|Test\.php$/;
const CODE_EXT_RE = /\.(?:[cm]?[jt]sx?|mts|php)$/i;
const SKIP_DIRS = new Set([
  'node_modules',
  'vendor',
  '.git',
  'dist',
  'build',
  'coverage',
  'reports',
  'playwright-report',
  'test-results',
  'allure-results',
  'allure-report',
  'blob-report',
  'stlc-evidence'
]);

const DECL_RES = [
  /^\s*export\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*(\([^)]*\)?)?/,
  /^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(\([^)]*\)?)?/,
  /^\s*export\s+(?:default\s+)?(?:abstract\s+)?(?:class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/,
  /^\s*(?:public\s+|protected\s+)?(?:static\s+)?function\s+([A-Za-z_]\w*)\s*(\([^)]*\)?)/, // PHP
  /^\s{2,4}(?:public\s+|protected\s+|static\s+|readonly\s+)*(?:async\s+)?([a-zA-Z_]\w*)\s*(\([^)]*\))\s*(?::\s*[^{=]+)?\{\s*$/ // class method
];
const NOT_A_NAME = new Set([
  'if',
  'for',
  'while',
  'switch',
  'catch',
  'constructor',
  'function',
  'return',
  'with',
  'else'
]);
/** Too common to count references for (every page has one). */
const GENERIC_NAMES = new Set([
  'open',
  'close',
  'click',
  'fill',
  'goto',
  'init',
  'setup',
  'run',
  'main',
  'get',
  'set',
  'test',
  'wait',
  'load',
  'save',
  'reset',
  'default',
  'handle'
]);

/**
 * @param {string} repo
 * @param {{ path: string, status: string, additions?: number, deletions?: number,
 *           addedLines?: { line: number, text: string }[], removedLines?: { line: number, text: string }[] }[]} files
 * @param {{ extraAreas?: { area: string, label: string, risk: string, test: RegExp, check: string, noImporters?: boolean }[],
 *           moduleOwned?: boolean }} [opts]
 */
export function analyzeCoreChanges(repo, files, opts = {}) {
  const areas = [...(opts.extraAreas || []), ...CORE_AREAS];
  let core = [];
  for (const file of files) {
    const p = file.path.replace(/\\/g, '/');
    if (TEST_FILE_RE.test(p)) continue;
    const hit = areas.find((a) => a.test.test(p));
    if (hit) core.push({ file, area: hit });
  }
  const owned = opts.moduleOwned ? { moduleOwned: [] } : {};
  if (!core.length) {
    return {
      result: { count: 0, files: [], ...owned, note: 'No core, config, env, auth or shared-helper files changed.' },
      findings: []
    };
  }

  const sources = loadSources(repo);
  if (opts.moduleOwned) {
    const shared = [];
    for (const c of core) {
      const p = c.file.path.replace(/\\/g, '/');
      const owner = ownerModule(p, c.area, sources);
      if (owner) {
        owned.moduleOwned.push({ path: p, module: owner.module, importedBy: owner.importers, areaLabel: c.area.label });
      } else shared.push(c);
    }
    core = shared;
  }
  const findings = [];
  const out = core.map(({ file, area }) => {
    const p = file.path.replace(/\\/g, '/');
    const added = file.addedLines || [];
    const removed = file.removedLines || [];
    const entry = {
      path: p,
      area: area.area,
      areaLabel: area.label,
      risk: area.risk,
      status: file.status,
      additions: file.additions ?? added.length,
      deletions: file.deletions ?? removed.length,
      // Config files are loaded by tools, not imported — an import count would read as "unused".
      importedBy:
        CODE_EXT_RE.test(p) && area.area !== 'config' && !area.noImporters ? importersOf(repo, p, sources) : null,
      check: area.check,
      removedExports: [],
      changedSignatures: [],
      keyLines: { removed: keyLines(removed), added: keyLines(added) }
    };

    if (CODE_EXT_RE.test(p)) {
      const before = declarations(removed);
      const after = declarations(added);
      for (const [name, decl] of before) {
        const now = after.get(name);
        if (now && now.text === decl.text) continue; // moved, not changed
        if (GENERIC_NAMES.has(name.toLowerCase()) || name.length < 4) continue;
        if (!now && file.status !== 'deleted' && stillDeclared(repo, p, name)) continue; // re-declared outside the hunk
        const refs = referencesTo(name, decl.method, p, sources);
        if (!now) {
          entry.removedExports.push({
            name,
            referencedIn: refs.length,
            files: refs.slice(0, 5).map((r) => `${r.file}:${r.line}`)
          });
          if (refs.length) {
            findings.push({
              severity: 'High',
              rule: 'removed-export-still-used',
              file: refs[0].file,
              line: refs[0].line,
              status: 'existing-caller',
              scope: 'caller-of-changed-core-file',
              snippet: refs[0].text,
              hint: `\`${name}\` was removed from ${p} but is still referenced in ${refs.length} file(s) — callers break unless they were updated in another change.`
            });
          }
        } else {
          entry.changedSignatures.push({
            name,
            before: truncate(redactSnippet(decl.text.trim()), 140),
            after: truncate(redactSnippet(now.text.trim()), 140),
            referencedIn: refs.length,
            files: refs.slice(0, 5).map((r) => `${r.file}:${r.line}`)
          });
          if (refs.length) {
            findings.push({
              severity: 'Medium',
              rule: 'core-signature-changed',
              file: p,
              line: now.line,
              status: file.status,
              scope: 'added-lines-only',
              snippet: now.text.trim(),
              hint: `Signature of \`${name}\` changed in a shared file used by ${refs.length} file(s) — confirm every caller still passes the right arguments and expects the same result.`
            });
          }
        }
      }
    }
    return entry;
  });

  const rank = { high: 0, medium: 1 };
  out.sort(
    (a, b) => rank[a.risk] - rank[b.risk] || (b.importedBy ?? 0) - (a.importedBy ?? 0) || a.path.localeCompare(b.path)
  );
  return {
    result: {
      count: out.length,
      byArea: Object.fromEntries(
        [...new Set(areas.map((a) => a.area))].map((a) => [a, out.filter((f) => f.area === a).length])
      ),
      files: out,
      ...owned,
      note: 'Author confirms each change is intended and existing behaviour is unchanged. References are searched in the working tree (may differ from the PR head).'
    },
    findings
  };
}

/** @returns {Map<string, string>} repo-relative path → file text (code files only). */
export function loadSources(repo) {
  const map = new Map();
  const walk = (dir, depth) => {
    if (depth > 8 || map.size >= 6000) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (SKIP_DIRS.has(ent.name) || ent.name.startsWith('.')) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, depth + 1);
      else if (CODE_EXT_RE.test(ent.name)) {
        try {
          const st = fs.statSync(full);
          if (st.size > 600_000) continue;
          map.set(path.relative(repo, full).replace(/\\/g, '/'), fs.readFileSync(full, 'utf8'));
        } catch {
          /* unreadable — skip */
        }
      }
    }
  };
  walk(repo, 0);
  return map;
}

const IMPORT_RE = /(?:\bfrom\s*|\brequire\s*\(\s*|\bimport\s*\(\s*|^\s*import\s+)['"]([^'"]+)['"]/gm;

function importersOf(repo, corePath, sources) {
  return importerFiles(corePath, sources).length;
}

/** Module folders; setup and maintenance serve every module, so they never count as one. */
const MODULE_DIR_RE = /^tests\/(?!setup\/|maintenance\/)([^/]+)\//;
const BARREL_RE = /(?:^|\/)index\.[cm]?[jt]s$/i;
/** Framework entry points outside tests/ that every module runs through. */
const SHARED_ENTRY_RE =
  /^(?:[^/]+\.config\.[cm]?[jt]s|global-(?:setup|teardown)\.[cm]?[jt]s|scripts\/(?:lib\/)?(?:run|check|sync|lint|archive|npm|env)[-_.][^/]*)$|(?:^|\/)[^/]*reporter[^/]*\.[cm]?[jt]s$/i;

/**
 * The one tests/<module>/ folder that uses this shared helper, or null when another module, a shared
 * test folder, or nothing uses it. Follows imports through other helpers (a locator used by a page used by
 * one module's specs belongs to that module); through a barrel (index.ts) only the files that also name
 * one of the helper's exports count. Only shared-helper files and a module's own tests/<module>/fixtures.ts
 * qualify; config, env, auth and other framework-core files always stay shared.
 */
function ownerModule(corePath, area, sources) {
  const ownFixture = area.area === 'framework-core' && MODULE_DIR_RE.test(corePath);
  // Session / SSO page objects and locators are "auth" by name only; one module's use still makes them its own.
  const authUi =
    area.area === 'auth-login' &&
    /^(?:pages|locators|elements)\//.test(corePath) &&
    !/(?:^|\/)(?:Base|Login|Logout)[^/]*$/i.test(corePath);
  if (area.area !== 'shared-helpers' && !ownFixture && !authUi) return null;
  if (!CODE_EXT_RE.test(corePath) || BARREL_RE.test(corePath)) return null;
  const own = corePath.match(MODULE_DIR_RE)?.[1];
  const leaves = new Set();
  if (!collectModules(corePath, reexportedNames(corePath, sources, 0), sources, leaves, new Set(), 0)) return null;
  const direct = importerFiles(corePath, sources).length;
  if (!leaves.size) return own ? { module: own, importers: direct } : null;
  const [module] = leaves;
  if (own && own !== module) return null;
  return { module, importers: direct };
}

/** Adds the module folders that depend on `p` to `leaves`; false as soon as a second module or a shared user appears. */
function collectModules(p, names, sources, leaves, seen, depth) {
  if (seen.has(p)) return true;
  seen.add(p);
  if (depth > 6 || seen.size > 500) return false;
  const addUser = (user, userNames) => {
    const mod = user.match(MODULE_DIR_RE)?.[1];
    if (mod) {
      leaves.add(mod);
      return leaves.size === 1;
    }
    if (/^tests\//.test(user)) return false; // setup / maintenance / root test files serve every module
    // Shared entry points (runner / check / sync scripts, *.config.*, global-setup, reporters) serve
    // every module. A module's own script (scripts/verify-company-ui.ts) does not make a helper shared.
    if (SHARED_ENTRY_RE.test(user)) return false;
    return collectModules(user, userNames, sources, leaves, seen, depth + 1);
  };
  // A file that re-exports with `export *` passes the helper's own names on to its users.
  const namesOf = (file) => {
    const text = sources.get(file) || '';
    const own = exportedNames(text);
    if (/^\s*export\s*\*\s*from/m.test(text)) for (const n of names) own.add(n);
    return own;
  };
  for (const imp of importerFiles(p, sources)) {
    if (!BARREL_RE.test(imp)) {
      if (!addUser(imp, namesOf(imp))) return false;
      continue;
    }
    if (!names.size) return false;
    const uses = [...names].map((n) => new RegExp(`\\b${escape(n)}\\b`));
    for (const user of importerFiles(imp, sources)) {
      if (!uses.some((re) => re.test(sources.get(user) || ''))) continue;
      if (!addUser(user, namesOf(user))) return false;
    }
  }
  return true;
}

const EXPORT_NAME_RES = [
  /^\s*export\s+(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/,
  /^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)/,
  /^\s*export\s+(?:default\s+)?(?:abstract\s+)?(?:class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/
];

/** Own exports plus the names a `export * from './x'` shim forwards (two levels). */
function reexportedNames(file, sources, depth) {
  const text = sources.get(file) || '';
  const names = exportedNames(text);
  if (depth >= 2) return names;
  for (const m of text.matchAll(/^\s*export\s*\*\s*from\s*['"](\.[^'"]+)['"]/gm)) {
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[1]));
    const target = [...sources.keys()].find((k) => stripExt(k) === base || stripExt(k) === `${base}/index`);
    if (target) for (const n of reexportedNames(target, sources, depth + 1)) names.add(n);
  }
  return names;
}

function exportedNames(text) {
  const names = new Set();
  for (const line of (text || '').split(/\r?\n/)) {
    for (const re of EXPORT_NAME_RES) {
      const m = line.match(re);
      if (m && m[1].length >= 4 && !GENERIC_NAMES.has(m[1].toLowerCase())) names.add(m[1]);
    }
    const list = line.match(/^\s*export\s*\{([^}]*)\}/);
    if (list) {
      for (const part of list[1].split(',')) {
        const n = part
          .trim()
          .split(/\s+as\s+/)
          .pop()
          ?.trim();
        if (n && n.length >= 4 && !GENERIC_NAMES.has(n.toLowerCase())) names.add(n);
      }
    }
  }
  return names;
}

/** Reverse import graph (resolved path without extension → importing files), built once per sources map. */
const GRAPHS = new WeakMap();

function importerFiles(corePath, sources) {
  let graph = GRAPHS.get(sources);
  if (!graph) {
    graph = new Map();
    for (const [file, text] of sources) {
      IMPORT_RE.lastIndex = 0;
      const seen = new Set();
      let m;
      while ((m = IMPORT_RE.exec(text))) {
        const spec = m[1];
        if (!spec.startsWith('.')) continue;
        const resolved = stripExt(path.posix.normalize(path.posix.join(path.posix.dirname(file), spec)));
        if (seen.has(resolved)) continue;
        seen.add(resolved);
        if (!graph.has(resolved)) graph.set(resolved, []);
        graph.get(resolved).push(file);
      }
    }
    GRAPHS.set(sources, graph);
  }
  const target = stripExt(corePath);
  const targetDir = path.posix.basename(target) === 'index' ? path.posix.dirname(target) : null;
  const out = new Set([...(graph.get(target) || []), ...((targetDir && graph.get(targetDir)) || [])]);
  out.delete(corePath);
  return [...out];
}

function declarations(lines) {
  const map = new Map();
  for (const { line, text } of lines) {
    for (let i = 0; i < DECL_RES.length; i++) {
      const m = text.match(DECL_RES[i]);
      if (m && !NOT_A_NAME.has(m[1])) {
        if (!map.has(m[1])) map.set(m[1], { line, text, method: i === DECL_RES.length - 1 });
        break;
      }
    }
  }
  return map;
}

function referencesTo(name, isMethod, corePath, sources) {
  const re = isMethod ? new RegExp(`\\.${escape(name)}\\s*\\(`) : new RegExp(`\\b${escape(name)}\\b`);
  const refs = [];
  for (const [file, text] of sources) {
    if (file === corePath) continue;
    if (!re.test(text)) continue;
    const lines = text.split(/\r?\n/);
    const idx = lines.findIndex((l) => re.test(l));
    refs.push({ file, line: idx + 1, text: truncate(lines[idx]?.trim() || '', 160) });
    if (refs.length >= 50) break;
  }
  return refs;
}

/** Name still declared in the current file (the declaration moved outside the diff hunk). */
function stillDeclared(repo, corePath, name) {
  let text = '';
  try {
    text = fs.readFileSync(path.join(repo, corePath), 'utf8');
  } catch {
    return false;
  }
  return declarations(text.split(/\r?\n/).map((t, i) => ({ line: i + 1, text: t }))).has(name);
}

function keyLines(lines) {
  return lines
    .filter(({ text }) => {
      const t = text.trim();
      return t.length > 2 && !/^(?:\/\/|\/\*|\*|#)/.test(t) && !/^[{}()[\];,]+$/.test(t);
    })
    .slice(0, 10)
    .map(({ line, text }) => `${line}: ${truncate(redactSnippet(text.trim()), 140)}`);
}

function stripExt(p) {
  return p.replace(/\.(?:[cm]?[jt]sx?|mts)$/i, '');
}

function escape(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function truncate(s, n) {
  return s.length <= n ? s : s.slice(0, n - 1) + '…';
}
