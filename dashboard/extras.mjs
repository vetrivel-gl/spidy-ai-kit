/**
 * Smaller dashboard features: attachments, the folder browser, guardrails / evals views, project profiles,
 * rule ideas, hiding saved secrets in output, and a cheap "did anything change" pulse.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RULE_TITLES, isSecretPath, loadConfig as loadGuardrails } from '../hooks/guardrails.mjs';
import { loadEnvFile } from '../scripts/integration-lib.mjs';
import { DEFAULT_PROJECT, loadProject, projectConfigFile } from '../scripts/lib/project.mjs';
import { addCandidates, decideCandidates } from '../code-review/scripts/rule-candidates.mjs';

const aiHome = (env = process.env) => env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit');
const readJson = (f) => {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------------------------------------------------------
// Secrets never shown: saved token values are blanked in every line the page receives
// ---------------------------------------------------------------------------------------------------------------

const SECRET_KEY = /(TOKEN|SECRET|PASSWORD|API_KEY|_KEY$|PAT$)/i;

export function secretValues(envFile, env = process.env) {
  const vals = new Set();
  let saved = {};
  try {
    saved = loadEnvFile(envFile);
  } catch {
    saved = {};
  }
  for (const src of [saved, env]) {
    for (const [k, v] of Object.entries(src || {})) {
      if (SECRET_KEY.test(k) && typeof v === 'string' && v.length >= 8) vals.add(v);
    }
  }
  return [...vals].sort((a, b) => b.length - a.length);
}

/** text → text with every known secret value, and anything that looks like a GitHub / Atlassian token, hidden. */
export function makeRedactor(secrets) {
  return (text) => {
    let t = String(text ?? '');
    for (const s of secrets) if (t.includes(s)) t = t.split(s).join('••••(hidden)');
    return t
      .replace(
        /\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|ATATT[A-Za-z0-9_\-=]{20,})\b/g,
        '••••(hidden)'
      )
      .replace(/(Authorization:\s*(?:Bearer|Basic|token)\s+)[^\s"']+/gi, '$1••••(hidden)');
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Attachments: uploaded copies, or files picked on this computer
// ---------------------------------------------------------------------------------------------------------------

const UPLOAD_EXT =
  /\.(txt|md|csv|tsv|json|ya?ml|xml|ts|tsx|js|jsx|mjs|cjs|py|java|cs|kt|go|rb|php|feature|gherkin|html|css|scss|sql|log|pdf|png|jpe?g|gif|webp|xlsx|xls|docx)$/i;
const UPLOAD_MAX = 8 * 1024 * 1024;
const LOCAL_MAX = 25 * 1024 * 1024;

export const uploadsDir = (env = process.env) => path.join(aiHome(env), 'dashboard-uploads');

function cleanName(name) {
  const base = path
    .basename(String(name || ''))
    .replace(/[^\w.\- ()]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120);
  return base || 'file.txt';
}

/** Save one uploaded file (base64) in its own folder. Returns { id, name, size }. */
export function saveUpload({ name, data }, env = process.env) {
  const n = cleanName(name);
  if (!UPLOAD_EXT.test(n)) {
    return { error: `${n}: this file type is not accepted (text, code, CSV, JSON, PDF, images, Excel, Word)` };
  }
  if (isSecretPath(n) || PRIVATE_NAME.test(n)) return { error: `${n} looks like a secret file and is not accepted` };
  let buf;
  try {
    buf = Buffer.from(String(data || ''), 'base64');
  } catch {
    return { error: 'could not read the file' };
  }
  if (!buf.length) return { error: `${n} is empty` };
  if (buf.length > UPLOAD_MAX) return { error: `${n} is larger than 8 MB` };
  const id = `u${Date.now().toString(36)}${crypto.randomBytes(4).toString('hex')}`;
  const dir = path.join(uploadsDir(env), id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, n), buf, { mode: 0o600 });
  return { id, name: n, size: buf.length };
}

/** Attachments → absolute file paths, each checked. [{ upload, name } | { path }] */
/** Folders that hold tokens or tool settings: nothing in them can be attached (uploads excepted). */
function privateDirs(env = process.env) {
  const userHome = env.AI_KIT_USER_HOME || os.homedir();
  return [
    aiHome(env),
    path.join(userHome, '.ai-kit'),
    path.join(os.homedir(), '.ai-kit'),
    path.join(userHome, '.claude'),
    path.join(userHome, '.cursor'),
    path.join(userHome, '.config', 'gh')
  ].map((d) => path.resolve(d).toLowerCase());
}
const PRIVATE_NAME =
  /(^|\.)env$|^integrations\.env$|^mcp-parked\.json$|^\.claude\.json$|^dashboard\.json$|^hosts\.yml$|^\.git-credentials$|^\.npmrc$/i;

/** True when a file must never be handed to the model: secret-looking, or inside a token / settings folder. */
export function isPrivateFile(p, env = process.env) {
  const full = path.resolve(p);
  const low = full.toLowerCase();
  if (isSecretPath(full) || PRIVATE_NAME.test(path.basename(full))) return true;
  const uploads = path.resolve(uploadsDir(env)).toLowerCase();
  if (low.startsWith(uploads + path.sep)) return false;
  return privateDirs(env).some((d) => low === d || low.startsWith(d + path.sep));
}

export function resolveAttachments(list, env = process.env) {
  const out = [];
  for (const a of (Array.isArray(list) ? list : []).slice(0, 10)) {
    let p;
    if (a && typeof a.upload === 'string') {
      if (!/^u[a-z0-9]{6,40}$/.test(a.upload)) return { error: 'unknown upload' };
      p = path.join(uploadsDir(env), a.upload, cleanName(a.name));
    } else if (a && typeof a.path === 'string') {
      p = path.resolve(a.path);
    } else return { error: 'bad attachment' };
    if (isPrivateFile(p, env)) {
      return { error: `${path.basename(p)} holds tokens or private settings and cannot be attached` };
    }
    let st;
    try {
      st = fs.statSync(p);
    } catch {
      return { error: `${path.basename(p)} was not found` };
    }
    if (!st.isFile()) return { error: `${path.basename(p)} is not a file` };
    if (st.size > LOCAL_MAX) return { error: `${path.basename(p)} is larger than 25 MB` };
    out.push(p);
  }
  return { files: out };
}

export function pruneUploads(days = 7, env = process.env) {
  const dir = uploadsDir(env);
  let n = 0;
  try {
    for (const d of fs.readdirSync(dir)) {
      const p = path.join(dir, d);
      if (Date.now() - fs.statSync(p).mtimeMs > days * 86_400_000) {
        fs.rmSync(p, { recursive: true, force: true });
        n++;
      }
    }
  } catch {
    /* nothing to prune */
  }
  return n;
}

// ---------------------------------------------------------------------------------------------------------------
// Folder browser (names only), for picking folders and files on this computer
// ---------------------------------------------------------------------------------------------------------------

/** Resolves to fallback when a file-system call takes too long (a mapped network drive that is offline). */
const within = (promise, ms, fallback) =>
  Promise.race([promise.catch(() => fallback), new Promise((r) => setTimeout(() => r(fallback), ms).unref?.())]);
const dirP = (p) =>
  fs.promises.stat(p).then(
    (st) => st.isDirectory(),
    () => false
  );

/**
 * One folder for the Browse window. Async so a slow drive cannot freeze the dashboard: the drive letters are probed
 * in parallel with a short timeout (offline network drives used to take seconds each), and entries are read in parallel.
 */
export async function browse(p, { files = false } = {}) {
  if (!p) {
    if (process.platform === 'win32') {
      const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
      const ok = await Promise.all(letters.map((l) => within(dirP(`${l}:\\`), 600, false)));
      const drives = letters.filter((_, i) => ok[i]).map((l) => ({ name: `${l}:\\`, path: `${l}:\\`, dir: true }));
      return {
        path: '',
        parent: null,
        home: os.homedir(),
        entries: [{ name: 'Home', path: os.homedir(), dir: true }, ...drives]
      };
    }
    return browse(os.homedir(), { files });
  }
  const dir = path.resolve(String(p));
  if (!(await within(dirP(dir), 3000, false))) return { error: 'folder not found or not reachable' };
  let entries = [];
  try {
    entries = await within(fs.promises.readdir(dir, { withFileTypes: true }), 8000, null);
    if (!entries) return { error: 'this folder took too long to read' };
  } catch {
    return { error: 'this folder cannot be read' };
  }
  const picked = [];
  for (const e of entries) {
    if (picked.length >= 600) break;
    if (['node_modules', '.git', '$Recycle.Bin', 'System Volume Information'].includes(e.name)) continue;
    if (!files && !e.isDirectory() && !e.isSymbolicLink()) continue;
    picked.push(e);
  }
  const list = (
    await Promise.all(
      picked.map(async (e) => {
        const full = path.join(dir, e.name);
        const st = await within(fs.promises.stat(full), 1500, null);
        const isD = e.isDirectory() || (e.isSymbolicLink() && !!st?.isDirectory());
        if (!isD && !files) return null;
        // Folders that only hold keys or tool settings are not shown at all.
        if (
          isD &&
          (isSecretPath(`${full}/x`) ||
            isPrivateFile(full) ||
            /^\.(ssh|aws|gnupg|ai-kit|claude|cursor|azure|kube|docker)$/i.test(e.name))
        ) {
          return null;
        }
        const item = { name: e.name, path: full, dir: isD, mtime: st?.mtimeMs || 0 };
        if (!isD) {
          item.size = st?.size || 0;
          item.secret = isPrivateFile(full);
        }
        return item;
      })
    )
  ).filter(Boolean);
  list.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
  const parent = path.dirname(dir) !== dir ? path.dirname(dir) : '';
  return {
    path: dir,
    parent,
    home: os.homedir(),
    entries: list,
    markers: {
      git: fs.existsSync(path.join(dir, '.git')),
      reports: fs.existsSync(path.join(dir, 'review-history.jsonl'))
    }
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Guardrails and evals (read-only views)
// ---------------------------------------------------------------------------------------------------------------

export function guardrailsView(kit, env = process.env) {
  const cfg = loadGuardrails(env);
  const docs = {};
  try {
    for (const line of fs.readFileSync(path.join(kit, 'docs', 'guardrails.md'), 'utf8').split(/\r?\n/)) {
      // Cells are split on | that is not escaped as \|.
      const cells = line
        .trim()
        .replace(/^\||\|$/g, '')
        .split(/(?<!\\)\|/)
        .map((c) => c.trim().replace(/\\\|/g, '|'));
      if (cells.length >= 4 && /^[MRT]\d$/.test(cells[0])) {
        docs[cells[0]] = { what: cells[2].replace(/\*\*/g, ''), instead: cells[3] };
      }
    }
  } catch {
    /* docs missing */
  }
  const rules = Object.entries(RULE_TITLES).map(([id, title]) => ({
    id,
    title,
    level: cfg.rules?.[id] || 'deny',
    ...(docs[id] || {})
  }));
  const logFile = env.AI_KIT_GUARDRAILS_LOG || path.join(aiHome(env), 'guardrails-audit.jsonl');
  let audit = [];
  try {
    audit = fs
      .readFileSync(logFile, 'utf8')
      .trim()
      .split(/\r?\n/)
      .slice(-200)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .reverse();
  } catch {
    audit = [];
  }
  const counts = {};
  for (const a of audit) for (const r of a.rules || []) counts[r] = (counts[r] || 0) + 1;
  return {
    rules,
    audit: audit.slice(0, 100),
    counts,
    productionHosts: cfg.productionHosts || [],
    nonProductionHosts: cfg.nonProductionHosts || [],
    protectedBranches: cfg.protectedBranches || [],
    customRules: Array.isArray(cfg.customRules) ? cfg.customRules : [],
    userFile: guardrailsFile(env)
  };
}

export const guardrailsFile = (env = process.env) =>
  env.AI_KIT_GUARDRAILS_CONFIG || path.join(aiHome(env), 'guardrails.json');

/** Add or change one of your own guardrails in ~/.ai-kit/guardrails.json (the other settings there are kept). */
export function saveCustomGuardrail(input = {}, env = process.env) {
  const f = guardrailsFile(env);
  const cfg = readJson(f) || {};
  const rules = Array.isArray(cfg.customRules) ? cfg.customRules : [];
  const on = input.on === 'file' ? 'file' : 'command';
  const plain = input.plain === true;
  const raw = String(input.match || '')
    .trim()
    .slice(0, 300);
  if (raw.length < 2) return { error: 'say what to match (a few characters)' };
  const match = plain ? raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : raw;
  try {
    new RegExp(match, 'i');
  } catch (e) {
    return { error: `that pattern is not a valid regular expression: ${e.message}` };
  }
  const title = String(input.title || '')
    .trim()
    .slice(0, 80);
  if (title.length < 3) return { error: 'give it a short title' };
  const i = input.id ? rules.findIndex((r) => r.id === input.id) : -1;
  const id = i >= 0 ? rules[i].id : `U${Math.max(0, ...rules.map((r) => Number(/^U(\d+)$/.exec(r.id)?.[1] || 0))) + 1}`;
  const rule = {
    id,
    title,
    on,
    match,
    level: input.level === 'ask' ? 'ask' : 'deny',
    reason: String(input.reason || '')
      .trim()
      .slice(0, 200),
    fix: String(input.fix || '')
      .trim()
      .slice(0, 200),
    ...(on === 'file' ? { tools: ['read', 'write'].includes(input.tools) ? input.tools : 'any' } : {}),
    enabled: input.enabled !== false
  };
  if (i >= 0) rules[i] = rule;
  else rules.push(rule);
  cfg.customRules = rules;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (fs.existsSync(f)) fs.copyFileSync(f, `${f}.bak`);
  fs.writeFileSync(f, `${JSON.stringify(cfg, null, 2)}\n`);
  return { ok: true, rule };
}

export function removeCustomGuardrail(id, env = process.env) {
  const f = guardrailsFile(env);
  const cfg = readJson(f) || {};
  const rules = Array.isArray(cfg.customRules) ? cfg.customRules : [];
  if (!rules.some((r) => r.id === id)) return { error: 'not found' };
  cfg.customRules = rules.filter((r) => r.id !== id);
  fs.copyFileSync(f, `${f}.bak`);
  fs.writeFileSync(f, `${JSON.stringify(cfg, null, 2)}\n`);
  return { ok: true };
}

/** Your own eval cases live in ~/.ai-kit/evals (AI_KIT_EVALS_DIR wins). */
export const localEvalsDir = (env = process.env) => env.AI_KIT_EVALS_DIR || path.join(aiHome(env), 'evals');

export function saveEvalCase(input = {}, env = process.env) {
  const id = String(input.id || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  if (id.length < 3) return { error: 'give the case a short id (letters, digits, -)' };
  const prUrl = String(input.prUrl || '').trim();
  if (prUrl && !/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(prUrl)) {
    return { error: 'the PR link should look like https://github.com/org/repo/pull/12' };
  }
  const SEV = ['Critical', 'High', 'Medium', 'Low'];
  const expect = (Array.isArray(input.expect) ? input.expect : [])
    .map((e, k) => {
      const lines =
        String(e.lines || '')
          .match(/\d+/g)
          ?.map(Number) || [];
      return {
        id: String(e.id || `defect-${k + 1}`)
          .replace(/[^\w-]/g, '-')
          .slice(0, 40),
        file: String(e.file || '')
          .trim()
          .slice(0, 200),
        lines: lines.length ? [lines[0], lines[1] ?? lines[0]] : [],
        severity: SEV.includes(e.severity) ? e.severity : 'High'
      };
    })
    .filter((e) => e.file);
  const merge = ['OK TO MERGE', 'MERGE WITH WAIVERS', 'DO NOT MERGE'].includes(input.expectMerge)
    ? input.expectMerge
    : undefined;
  const c = {
    id,
    status: input.status === 'confirmed' ? 'confirmed' : 'seed',
    prUrl,
    ...(merge ? { expectMerge: merge } : {}),
    minRecall: Math.max(0, Math.min(1, Number(input.minRecall) || 0.8)),
    lineSlack: 15,
    expect,
    ...(expect.length ? {} : { maxFindings: Math.max(0, Number(input.maxFindings) || 3) }),
    note: String(input.note || '').slice(0, 300)
  };
  const dir = localEvalsDir(env);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), `${JSON.stringify(c, null, 2)}\n`);
  return { ok: true, case: c, file: path.join(dir, `${id}.json`) };
}

export function removeEvalCase(id, env = process.env) {
  const f = path.join(localEvalsDir(env), `${String(id).replace(/[^a-z0-9-]/g, '')}.json`);
  if (!fs.existsSync(f)) return { error: 'only your own cases can be removed' };
  fs.rmSync(f);
  return { ok: true };
}

export function evalsView(kit, env = process.env) {
  const dirs = [...new Set([path.join(kit, 'evals', 'golden'), localEvalsDir(env)])];
  const cases = [];
  for (const d of dirs) {
    let files = [];
    try {
      files = fs.readdirSync(d).filter((f) => f.endsWith('.json'));
    } catch {
      continue;
    }
    for (const f of files) {
      const c = readJson(path.join(d, f));
      if (!c) continue;
      cases.push({
        id: c.id || f.replace(/\.json$/, ''),
        file: path.join(d, f),
        local: d === localEvalsDir(env),
        dir: d,
        defects: c.expect || [],
        template: !!c.template,
        prUrl: c.prUrl || '',
        expect: (c.expect || []).length,
        expectMerge: c.expectMerge || '',
        minRecall: c.minRecall ?? null,
        status: c.status || ''
      });
    }
  }
  return {
    cases,
    localDir: localEvalsDir(env),
    command: 'node <ai-kit>/scripts/run-evals.mjs --case <id> --run-dir <run folder>',
    doc: 'evals/README.md'
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Project profiles: ~/.ai-kit/projects/<slug>.json; the active one is ~/.ai-kit/project.json
// ---------------------------------------------------------------------------------------------------------------

const projectsDir = (env = process.env) => path.join(aiHome(env), 'projects');
const slug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
const list = (v) =>
  (Array.isArray(v) ? v : String(v || '').split(','))
    .map((x) => String(x).trim())
    .filter(Boolean)
    .slice(0, 30);
const hostRe = /^[a-z0-9.-]+$/i;

/** A profile from the form: project fields plus the folders to use with it. */
export function cleanProfile(input = {}) {
  const name = String(input.name || '')
    .trim()
    .slice(0, 60);
  if (!name) return { error: 'give the project a name' };
  const r = input.rules || {};
  const fileOk = (f, d) => (/^[A-Za-z0-9._-]+\.md$/.test(String(f || '').trim()) ? String(f).trim() : d);
  const hosts = (v) =>
    list(v).map((h) =>
      h
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .toLowerCase()
    );
  const ph = hosts(input.productionHosts);
  const nh = hosts(input.nonProductionHosts);
  if ([...ph, ...nh].some((h) => !hostRe.test(h))) {
    return { error: 'hosts: names like app.example.com, separated by commas' };
  }
  const folder = (v) => {
    const s = String(v || '').trim();
    return s && isDir(s) ? path.resolve(s) : s ? null : '';
  };
  const root = folder(input.root);
  const reportsDir = folder(input.reportsDir);
  if (root === null) return { error: 'repos folder not found' };
  if (reportsDir === null) return { error: 'reports folder not found' };
  return {
    profile: {
      name,
      rules: {
        core: fileOk(r.core, DEFAULT_PROJECT.rules.core),
        ui: fileOk(r.ui, DEFAULT_PROJECT.rules.ui),
        api: fileOk(r.api, DEFAULT_PROJECT.rules.api),
        generic: fileOk(r.generic, 'generic.md')
      },
      reviewOverlay:
        input.reviewOverlay === null || input.reviewOverlay === ''
          ? null
          : /^[A-Za-z0-9_-]+$/.test(String(input.reviewOverlay || ''))
            ? String(input.reviewOverlay)
            : DEFAULT_PROJECT.reviewOverlay,
      repoMatch: {
        prefixes: list(input.repoMatch?.prefixes),
        names: list(input.repoMatch?.names),
        keywords: list(input.repoMatch?.keywords).map((k) => k.toLowerCase())
      },
      productionHosts: ph,
      nonProductionHosts: nh,
      stageHint: String(input.stageHint || '').slice(0, 200),
      ticketSystem: 'jira',
      folders: { root, reportsDir }
    }
  };
}

export function listProjects(env = process.env) {
  const active = loadProject(env);
  const out = [];
  try {
    for (const f of fs.readdirSync(projectsDir(env)).filter((x) => x.endsWith('.json'))) {
      const p = readJson(path.join(projectsDir(env), f));
      if (p?.name) out.push({ ...p, slug: f.replace(/\.json$/, ''), builtIn: false });
    }
  } catch {
    /* no profiles yet */
  }
  if (!out.some((p) => p.slug === 'default')) {
    out.unshift({
      ...JSON.parse(JSON.stringify(DEFAULT_PROJECT)),
      slug: 'default',
      builtIn: true,
      folders: { root: '', reportsDir: '' }
    });
  }
  return { active: { ...active }, activeSlug: slug(active.name), profiles: out, file: projectConfigFile(env) };
}

export function saveProfile(input, env = process.env) {
  const c = cleanProfile(input);
  if (c.error) return c;
  const s = slug(c.profile.name);
  if (!s) return { error: 'the name needs letters or digits' };
  fs.mkdirSync(projectsDir(env), { recursive: true });
  fs.writeFileSync(path.join(projectsDir(env), `${s}.json`), `${JSON.stringify(c.profile, null, 2)}\n`);
  return { ok: true, slug: s, profile: c.profile };
}

/** Make a profile the active project. Returns its folders so the dashboard can switch to them. */
export function activateProfile(s, env = process.env) {
  const all = listProjects(env).profiles;
  const p = all.find((x) => x.slug === s);
  if (!p) return { error: 'unknown project' };
  const { folders = {}, slug: _s, builtIn, ...project } = p;
  fs.mkdirSync(path.dirname(projectConfigFile(env)), { recursive: true });
  fs.writeFileSync(projectConfigFile(env), builtIn ? '{}\n' : `${JSON.stringify(project, null, 2)}\n`);
  return { ok: true, folders, name: p.name };
}

// ---------------------------------------------------------------------------------------------------------------
// Rule ideas (rule-candidates.jsonl in the reports folder)
// ---------------------------------------------------------------------------------------------------------------

export function addIdea(reportsDir, input) {
  if (!reportsDir) return { error: 'set the reports folder first' };
  const t = (v, n) =>
    String(v ?? '')
      .trim()
      .slice(0, n);
  const item = {
    title: t(input.title, 200),
    problem: t(input.problem, 1200),
    fix: t(input.fix, 1200),
    badCode: t(input.badCode, 2000),
    goodCode: t(input.goodCode, 2000),
    file: t(input.file, 300),
    url: /^https:\/\//.test(input.url || '') ? t(input.url, 300) : '',
    scope: input.scope === 'generic' ? 'generic' : 'project',
    type: 'lens-row'
  };
  if (item.title.length < 5 || item.problem.length < 10) return { error: 'give a title and say what the problem is' };
  const r = addCandidates([item], {
    source: input.source === 'review-comment' ? 'human' : 'dashboard',
    repo: t(input.repo, 120),
    pr: t(input.pr, 10),
    file: path.join(reportsDir, 'rule-candidates.jsonl')
  });
  return { ok: true, added: r.added, merged: r.merged };
}

export function rejectIdeas(reportsDir, ids, note = '') {
  if (!reportsDir) return { error: 'set the reports folder first' };
  const clean = (Array.isArray(ids) ? ids : []).filter((x) => /^RC-[a-z0-9]{4,20}$/i.test(String(x))).slice(0, 50);
  if (!clean.length) return { error: 'pick at least one idea' };
  const n = decideCandidates(clean, 'rejected', {
    note: String(note || 'rejected in the dashboard').slice(0, 300),
    file: path.join(reportsDir, 'rule-candidates.jsonl')
  });
  return { ok: true, rejected: n };
}

// ---------------------------------------------------------------------------------------------------------------
// Pulse: a small fingerprint of the reports folder, so the page refreshes only when something changed
// ---------------------------------------------------------------------------------------------------------------

export function pulse(reportsDir) {
  if (!reportsDir || !isDir(reportsDir)) return 'none';
  const parts = [];
  for (const f of ['review-history.jsonl', 'rule-candidates.jsonl']) {
    try {
      const s = fs.statSync(path.join(reportsDir, f));
      parts.push(`${f}:${s.mtimeMs}:${s.size}`);
    } catch {
      parts.push(`${f}:-`);
    }
  }
  try {
    for (const r of fs.readdirSync(reportsDir, { withFileTypes: true })) {
      if (!r.isDirectory()) continue;
      for (const t of fs.readdirSync(path.join(reportsDir, r.name), { withFileTypes: true })) {
        if (!t.isDirectory()) continue;
        try {
          parts.push(`${r.name}/${t.name}:${fs.statSync(path.join(reportsDir, r.name, t.name, 'latest.txt')).mtimeMs}`);
        } catch {
          /* no run yet */
        }
      }
    }
  } catch {
    /* unreadable */
  }
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex').slice(0, 16);
}

// ---------------------------------------------------------------------------------------------------------------
// Commands and agents in sync: is what Claude Code runs (~/.claude) the same as the kit source?
// ---------------------------------------------------------------------------------------------------------------

/** Text without the folder paths the installer writes in (they differ per machine), so only real changes count. */
const syncText = (t) =>
  String(t || '')
    .replace(/\r\n/g, '\n')
    // [-]: the installer replaces the literal token in .mjs files, which would break this regex in ~/.ai-kit.
    .replace(/<ai[-]kit>/g, 'P')
    .replace(/"[^"\n]*[\\/][^"\n]*"/g, 'P')
    .replace(/[\w.:~$%-]*[\\/][\w./\\:$%*-]*/g, 'P')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Compare the kit's commands and agents with the copies Claude Code uses. A missing or older copy explains a command
 * that behaves differently in the terminal and here, or one that is not found at all. Read-only: it only reports.
 */
export function commandSync({ kit, claudeHome }) {
  const pairs = [];
  const add = (kind, srcDir, dest) => {
    let names = [];
    try {
      names = fs.readdirSync(srcDir).filter((n) => n.endsWith('.md'));
    } catch {
      return;
    }
    for (const n of names) {
      pairs.push({
        kind,
        name: n.replace(/\.md$/, ''),
        source: path.join(srcDir, n),
        installed: path.join(claudeHome, dest, n)
      });
    }
  };
  add('command', path.join(kit, 'commands'), 'commands');
  add('command', path.join(kit, 'code-review', 'cursor', 'commands'), 'commands');
  add('agent', path.join(kit, 'agents'), 'agents');
  add('agent', path.join(kit, 'code-review', 'claude', 'agents'), 'agents');
  const rows = pairs.map((p) => {
    const src = (() => {
      try {
        return fs.readFileSync(p.source, 'utf8');
      } catch {
        return null;
      }
    })();
    let inst = null;
    let mtime = null;
    try {
      inst = fs.readFileSync(p.installed, 'utf8');
      mtime = fs.statSync(p.installed).mtimeMs;
    } catch {
      inst = null;
    }
    const status = inst === null ? 'missing' : syncText(inst) === syncText(src) ? 'same' : 'different';
    return {
      ...p,
      status,
      installedAt: mtime,
      sourceAt: (() => {
        try {
          return fs.statSync(p.source).mtimeMs;
        } catch {
          return null;
        }
      })()
    };
  });
  const count = (s) => rows.filter((r) => r.status === s).length;
  return {
    claudeHome,
    rows,
    same: count('same'),
    different: count('different'),
    missing: count('missing'),
    fix: `cd "${kit}" && node install.mjs --update`
  };
}
