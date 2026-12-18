#!/usr/bin/env node
/**
 * HTML-only copy of a Playwright HTML report: every test, result, error, step and text attachment (stdout, error
 * context, JSON), without screenshots, videos and traces (most of a report's size; a 1 GB report becomes a few MB).
 * The original report is not changed. No model, no dependencies. The dashboard uses the same code
 * (dashboard/html-report.mjs) for the reports it keeps.
 *
 *   node <ai-kit>/scripts/strip-html-report.mjs <report folder> <copy folder>
 *   node <ai-kit>/scripts/strip-html-report.mjs playwright-report reports/light --force
 *
 * Options:
 *   --force   replace the copy folder when it is not empty
 *   --json    print the summary as JSON
 */
import { stripHtmlReport } from '../dashboard/html-report.mjs';
import { isMain, parseArgs, usageError } from './lib/args.mjs';

const TOOL = 'strip-html-report';
const USAGE = 'Usage: node <ai-kit>/scripts/strip-html-report.mjs <report folder> <copy folder> [--force] [--json]';
const mb = (n) => `${(n / 1048576).toFixed(n < 10 * 1048576 ? 1 : 0)} MB`;

export function main(argv = process.argv.slice(2)) {
  const { flags, rest, errors } = parseArgs(argv, { bool: ['force', 'json', 'help'] });
  if (flags.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (errors.length) return usageError(TOOL, errors, USAGE);
  if (rest.length !== 2) return usageError(TOOL, ['give the report folder and the folder for the copy'], USAGE);
  let r;
  try {
    r = stripHtmlReport(rest[0], rest[1], { force: !!flags.force });
  } catch (e) {
    if (flags.json) process.stdout.write(`${JSON.stringify({ error: e.message }, null, 2)}\n`);
    else process.stderr.write(`${TOOL}: ${e.message}\n`);
    return 1;
  }
  if (flags.json) {
    process.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
    return 0;
  }
  const d = r.dropped;
  process.stdout.write(
    `HTML-only copy written: ${rest[1]} (${mb(r.bytesBefore)} → ${mb(r.bytesAfter)}).\n` +
      `${r.tests} tests; left out ${d.screenshots} screenshot(s), ${d.videos} video(s), ${d.traces} trace(s)${d.other ? `, ${d.other} other file(s)` : ''}; kept ${r.kept} text attachment(s).\n`
  );
  return 0;
}

if (isMain(import.meta.url)) process.exitCode = main();
