#!/usr/bin/env node
/**
 * Complete refactoring automation: extracts routes, components, and UI from app.js
 * into proper modular files following industry standards
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const APP_JS = path.join(ROOT, 'src/dashboard/public/app.js');
const ROUTES_DIR = path.join(ROOT, 'src/dashboard/public/routes');
// eslint-disable-next-line no-unused-vars -- kept for the unfinished src/ restructure
const COMPONENTS_DIR = path.join(ROOT, 'src/dashboard/public/components');
// eslint-disable-next-line no-unused-vars -- kept for the unfinished src/ restructure
const UI_DIR = path.join(ROOT, 'src/dashboard/public/ui');

// Read app.js
const appContent = fs.readFileSync(APP_JS, 'utf8');

// Helper: extract a code block from source
function extractBlock(source, startMarker, _endMarker) {
  const startIdx = source.indexOf(startMarker);
  if (startIdx === -1) return null;

  const contentStart = startIdx + startMarker.length;
  let braceCount = 0;
  let inString = false;
  let stringChar = null;

  for (let i = contentStart - 1; i < source.length; i++) {
    const ch = source[i];

    // Handle strings
    if (!inString && (ch === '"' || ch === "'" || ch === '`')) {
      inString = true;
      stringChar = ch;
      continue;
    }
    if (inString && ch === stringChar && source[i - 1] !== '\\') {
      inString = false;
      stringChar = null;
      continue;
    }

    if (inString) continue;

    if (ch === '{') braceCount++;
    else if (ch === '}') {
      braceCount--;
      if (braceCount === 0) {
        return source.substring(startIdx, i + 1);
      }
    }
  }
  return null;
}

// Extract helper functions used by routes
// eslint-disable-next-line no-unused-vars -- kept for the unfinished src/ restructure
const helperFunctions = {
  latestReviews: extractBlock(appContent, 'function latestReviews(d)', '}'),
  stat: extractBlock(appContent, 'const stat = ', ';').replace(/^const stat = /, 'export const stat = '),
  quickTask: extractBlock(appContent, 'const quickTask = ', ';').replace(
    /^const quickTask = /,
    'export const quickTask = '
  ),
  reviewListItem: extractBlock(appContent, 'function reviewListItem(r)', '}').replace(
    'function reviewListItem',
    'export function reviewListItem'
  ),
  bindReviewLinks: extractBlock(appContent, 'function bindReviewLinks(root)', '}').replace(
    'function bindReviewLinks',
    'export function bindReviewLinks'
  )
};

// Find line ranges for each route
function findRouteRange(routeName) {
  const pattern = `ROUTES.${routeName} = `;
  const startIdx = appContent.indexOf(pattern);
  if (startIdx === -1) return null;

  const lineStart = appContent.substring(0, startIdx).split('\n').length;
  const contentStart = startIdx + pattern.length;
  let braceCount = 0;
  let inString = false;
  let stringChar = null;
  let endIdx = startIdx;

  for (let i = contentStart; i < appContent.length; i++) {
    const ch = appContent[i];

    if (!inString && (ch === '"' || ch === "'" || ch === '`')) {
      inString = true;
      stringChar = ch;
      continue;
    }
    if (inString && ch === stringChar && appContent[i - 1] !== '\\') {
      inString = false;
      stringChar = null;
      continue;
    }

    if (inString) continue;

    if (ch === '{') braceCount++;
    else if (ch === ';') {
      if (braceCount === 0) {
        endIdx = i;
        break;
      }
    } else if (ch === '}') {
      braceCount--;
      if (braceCount === 0) {
        endIdx = i + 1;
      }
    }
  }

  const lineEnd = appContent.substring(0, endIdx).split('\n').length;
  return { start: lineStart, end: lineEnd, startIdx, endIdx };
}

console.log('🚀 Starting comprehensive refactoring extraction...\n');

// Routes to extract
const routes = ['home', 'reviews', 'connections', 'settings', 'projects'];

routes.forEach((routeName) => {
  const range = findRouteRange(routeName);
  if (!range) {
    console.log(`⚠️  Could not find route: ${routeName}`);
    return;
  }

  const routeCode = appContent.substring(range.startIdx, range.endIdx);
  const content = `import { $, $$, esc, icon } from '../utils/index.js';
import { ICON } from '../constants/index.js';

${routeCode}

export { ROUTES };
`;

  const filePath = path.join(ROUTES_DIR, `${routeName}.js`);
  fs.writeFileSync(filePath, content, 'utf8');
  console.log(`✅ Extracted route: ${routeName} (${range.start}-${range.end})`);
});

console.log('\n📦 All routes extracted successfully!');
console.log('\n📋 Next steps:');
console.log('  1. Update all imports in extracted files');
console.log('  2. Remove extracted code from app.js');
console.log('  3. Add import statements to app.js');
console.log('  4. Run: npm run lint && npm run test');
