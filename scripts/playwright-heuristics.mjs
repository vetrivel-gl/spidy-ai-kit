#!/usr/bin/env node
/**
 * Playwright heuristics shared by /qa locators and the test-impact scripts.
 * Extracted from the old built-in review scan; the full code review now lives in code-review/.
 */
import fs from 'node:fs';
import path from 'node:path';
import { readAliases } from './run-qa-impact.mjs';

export const PW_FRAGILE_LOCATOR =
  /:nth-(?:child|of-type)\(|\.nth\(\s*\d+\s*\)|(?:locator|\$\$?)\(\s*['"`](?:xpath=|\/\/|\(\/\/)|(?:locator|\$\$?)\(\s*['"`][^'"`]*(?:\s*>\s*[^'"`>]+){3,}['"`]|(?:locator|\$\$?)\(\s*['"`][^'"`]*(?:#|\[id=['"]?)[A-Za-z_-]*(?:\d{4,}|[a-f0-9]{8,}|:r[0-9a-z]+:)|(?:locator|\$\$?)\(\s*['"`][^'"`]*\.(?:css|sc|jss|makeStyles|emotion)-[a-z0-9]{4,}/i;
export const PW_FILE = /['"]@playwright\/test['"]|['"]playwright['"]|\bpage\.(?:goto|getBy\w+|locator)\(/;

export function readText(file) {
  const abs = path.join(process.cwd(), file);
  if (!fs.existsSync(abs)) return '';
  const stat = fs.statSync(abs);
  if (!stat.isFile() || stat.size > 200_000) return '';
  const buf = fs.readFileSync(abs);
  if (buf.includes(0)) return '';
  return buf.toString('utf8');
}

let ALIASES = null;
/** tsconfig `paths` of this repo (read once), e.g. `@tests/*` → `tests/`. */
function repoAliases() {
  if (!ALIASES) ALIASES = readAliases(process.cwd());
  return ALIASES;
}

export function resolveImport(
  fromFile,
  spec,
  exists = (f) => fs.existsSync(path.join(process.cwd(), f)),
  aliases = repoAliases()
) {
  let base;
  if (spec.startsWith('.')) {
    base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile.replace(/\\/g, '/')), spec));
  } else {
    const a = aliases.find((x) => spec.startsWith(x.prefix));
    if (!a) return null;
    base = path.posix.normalize(path.posix.join(a.target, spec.slice(a.prefix.length)));
  }
  for (const c of [
    base,
    ...['.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx'].map((e) => base + e),
    ...['ts', 'js'].map((e) => `${base}/index.${e}`)
  ]) {
    if (exists(c)) return c;
  }
  return null;
}

/**
 * Playwright code: imports Playwright or drives a page — directly, or through a fixture / page object it
 * imports (two levels), e.g. `import { test } from '../fixtures'` where the fixture extends @playwright/test.
 */
export function usesPlaywright(file, read = readText, depth = 2, seen = new Set(), aliases) {
  if (seen.has(file)) return false;
  seen.add(file);
  const text = read(file) || '';
  if (PW_FILE.test(text)) return true;
  if (depth <= 0) return false;
  // With a custom reader (tests, in-memory sources) a file exists when the reader returns text for it.
  const exists = read === readText ? undefined : (f) => Boolean(read(f));
  for (const m of text.matchAll(
    /(?:import|export)\s[^'"`]*?from\s*['"`]([^'"`]+)['"`]|require\(\s*['"`]([^'"`]+)['"`]\s*\)/g
  )) {
    const target = resolveImport(file, m[1] || m[2], exists, aliases ?? (read === readText ? repoAliases() : []));
    if (target && usesPlaywright(target, read, depth - 1, seen, aliases)) return true;
  }
  return false;
}
