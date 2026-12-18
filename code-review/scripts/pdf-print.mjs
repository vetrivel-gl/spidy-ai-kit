/**
 * Print an HTML file to PDF with Playwright (Chrome, Edge or bundled Chromium), shared by every kit report.
 * Returns false (and keeps the HTML) when no Playwright install or browser is found.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export async function tryWritePdf(htmlPath, pdfPath) {
  // Prefer playwright from nearby node_modules.
  const roots = [process.cwd(), path.resolve(__dirname, '..')];
  const candidates = [];
  for (const root of roots) {
    candidates.push(path.join(root, 'node_modules/playwright'));
    candidates.push(path.join(root, 'node_modules/@playwright/test'));
  }
  let playwrightPath = null;
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'package.json')) || fs.existsSync(c)) {
      playwrightPath = c;
      break;
    }
  }
  if (!playwrightPath) {
    return false;
  }

  try {
    // Resolve package entry via createRequire-friendly dynamic import from file URL of package root.
    const pkgJson = path.join(playwrightPath, 'package.json');
    let entry = path.join(playwrightPath, 'index.mjs');
    if (fs.existsSync(pkgJson)) {
      const pkg = JSON.parse(fs.readFileSync(pkgJson, 'utf8'));
      const exp = pkg.exports?.['.'] || pkg.main || 'index.js';
      const rel = typeof exp === 'string' ? exp : exp.import || exp.default || exp.require || 'index.js';
      entry = path.join(playwrightPath, rel);
    } else if (!fs.existsSync(entry)) {
      entry = path.join(playwrightPath, 'index.js');
    }
    const pw = await import(pathToFileURL(entry).href);
    const chromium = pw.chromium || pw.default?.chromium;
    if (!chromium) throw new Error('chromium export not found in ' + playwrightPath);
    const launchOpts = [{ channel: 'chrome' }, { channel: 'msedge' }, {}];
    let browser = null;
    let lastErr = null;
    for (const opts of launchOpts) {
      try {
        browser = await chromium.launch({ headless: true, ...opts });
        break;
      } catch (e) {
        lastErr = e;
      }
    }
    if (!browser) throw lastErr || new Error('Could not launch Chromium/Chrome/Edge');
    const page = await browser.newPage();
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });
    await page.pdf({
      path: pdfPath,
      format: 'A4',
      landscape: true,
      printBackground: true,
      preferCSSPageSize: true,
      margin: { top: '10mm', right: '8mm', bottom: '10mm', left: '8mm' }
    });
    await browser.close();
    return true;
  } catch (e) {
    console.error('PDF generation failed:', e?.message || e);
    console.error('HTML is ready — open it and use Print → Save as PDF, or run: npx playwright install chromium');
    return false;
  }
}
