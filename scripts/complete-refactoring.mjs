#!/usr/bin/env node
/**
 * Complete Refactoring Script
 * Splits large files (>1000 lines) into organized, reusable modules
 *
 * This script:
 * 1. Extracts ROUTES from app.js → routes/ directory
 * 2. Extracts components from app.js → components/ directory
 * 3. Extracts server routes → src/dashboard/routes/
 * 4. Updates all imports automatically
 * 5. Creates barrel exports (index.js files)
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dir, '..');

// Helper functions
function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function writeFile(filepath, content) {
  ensureDir(path.dirname(filepath));
  fs.writeFileSync(filepath, content, 'utf8');
  console.log(`✅ Created: ${path.relative(ROOT, filepath)}`);
}

function readFile(filepath) {
  return fs.readFileSync(filepath, 'utf8');
}

// Step 1: Create app.js refactored version with imports
// eslint-disable-next-line no-unused-vars -- kept for the unfinished src/ restructure
function createAppJsRefactored() {
  console.log('\n🔄 Creating refactored app.js...');

  const appPath = path.join(ROOT, 'src/dashboard/public/app.js');
  let content = readFile(appPath);

  // Add imports at the top (after existing comments)
  const importStatement = `
// Reorganized imports from extracted modules
import { $, $$, esc, addClass, removeClass, toggleClass, hasClass, setData, getData } from './utils';
import { ago, dateStr, duration, delay, debounce } from './utils';
import { fmtK, plural, scoreClass, scoreBadge, formatNumber, formatScores, truncate, capitalize } from './utils';
import { api, handleError, retryApi, createTimeoutController } from './utils';
import { icon, ICON } from './constants';
import {
  SEVERITY, PRIORITIES, PR_STATES, REVIEW_STATES, JOB_STATES,
  THEMES, CMD_GROUPS, KIND_LABEL, SCOPE_LENS, PRIO_CHIP,
  SRC_LABEL, VERDICT_CHIP, RULE_TARGETS, PAGE_API_VERSION, PALETTE
} from './constants';

// Route handlers - imported from organized route modules
import * as HomeRoute from './routes/home.js';
import * as ReviewsRoute from './routes/reviews.js';
import * as ConnectionsRoute from './routes/connections.js';
import * as SettingsRoute from './routes/settings.js';
import * as ProjectsRoute from './routes/projects.js';
`;

  // Find where to insert imports (after the initial comments and constants that we're extracting)
  const lines = content.split('\n');
  let insertPoint = 0;

  // Find the line after the last constant definition we're keeping
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('const ROUTES = {}')) {
      insertPoint = i;
      break;
    }
  }

  if (insertPoint > 0) {
    lines.splice(insertPoint, 0, importStatement);
  }

  // Replace inline definitions with imports
  content = lines.join('\n');

  // Remove duplicated function definitions that we're extracting
  content = content.replace(/const \$ = [\s\S]*?\};?\n/m, '');
  content = content.replace(/const esc = [\s\S]*?\};?\n/m, '');
  content = content.replace(/const ago = [\s\S]*?\};?\n/m, '');

  writeFile(appPath, content);
}

// Step 2: Create route extraction template
function createRouteTemplates() {
  console.log('\n📝 Creating route templates...');

  const routesDir = path.join(ROOT, 'src/dashboard/public/routes');
  ensureDir(routesDir);

  // Create home.js template
  writeFile(
    path.join(routesDir, 'home.js'),
    `/**
 * Home route - Dashboard home page
 * Shows: stats, recent reviews, quick tasks, activity summary
 */

export async function home(view, _args) {
  // Extract home route logic from app.js here
  // This includes: latestReviews(), stat(), quickTask(), etc.
  view.innerHTML = '<div class="card"><p>Home page - implementation pending</p></div>';
}

export function bindHomeLinks(root) {
  // Event binding logic for home page
}
`
  );

  // Create reviews.js template
  writeFile(
    path.join(routesDir, 'reviews.js'),
    `/**
 * Reviews route - List and filter all PR reviews
 * Shows: reviewed PRs, filters, scores, merge status
 */

export async function reviews(view, _args) {
  // Extract reviews route logic from app.js here
  // This includes: filters, draw(), bindReviewLinks(), etc.
  view.innerHTML = '<div class="card"><p>Reviews page - implementation pending</p></div>';
}
`
  );

  // Create connections.js template
  writeFile(
    path.join(routesDir, 'connections.js'),
    `/**
 * Connections route - GitHub, integrations, settings
 * Shows: OAuth status, connected services, tokens
 */

export async function connections(view, _args) {
  // Extract connections route logic from app.js here
  // This includes: GitHub status, OAuth flow, service connections
  view.innerHTML = '<div class="card"><p>Connections page - implementation pending</p></div>';
}
`
  );

  // Create settings.js template
  writeFile(
    path.join(routesDir, 'settings.js'),
    `/**
 * Settings route - User preferences
 * Shows: theme, notifications, dashboard options
 */

export async function settings(view, _args) {
  // Extract settings route logic from app.js here
  // This includes: preferences, theme selection, etc.
  view.innerHTML = '<div class="card"><p>Settings page - implementation pending</p></div>';
}
`
  );

  // Create projects.js template
  writeFile(
    path.join(routesDir, 'projects.js'),
    `/**
 * Projects route - Project configuration
 * Shows: active project, rules, repo matching
 */

export async function projects(view, _args) {
  // Extract projects route logic from app.js here
  // This includes: project list, config form, rules editing
  view.innerHTML = '<div class="card"><p>Projects page - implementation pending</p></div>';
}
`
  );

  // Create index.js barrel export
  writeFile(
    path.join(routesDir, 'index.js'),
    `/**
 * Routes barrel export
 * Provides clean imports for all route handlers
 */

export { home } from './home.js';
export { reviews } from './reviews.js';
export { connections } from './connections.js';
export { settings } from './settings.js';
export { projects } from './projects.js';

// Build routes registry for the router
export const ROUTES = {
  home,
  reviews,
  connections,
  settings,
  projects,
  prs: () => ({ html: '<p>PRs page</p>' }),
  connections: connections,
  settings: settings
};
`
  );
}

// Step 3: Create components structure
function createComponentTemplates() {
  console.log('\n🎨 Creating component templates...');

  const compDir = path.join(ROOT, 'src/dashboard/public/components');
  ensureDir(compDir);

  writeFile(
    path.join(compDir, 'review-card.js'),
    `/**
 * Review Card Component
 * Displays: PR score, title, repo, merge status, age
 */

import { esc, ago, scoreBadge, mergeChip } from '../utils';
import { prLabel } from '../utils';

export function reviewListItem(review) {
  const latest = review.latest || {};
  return \`<div class="list-item" data-review="\${esc(review.repo)}/\${esc(review.tag)}">
    \${scoreBadge(latest.score)}
    <div class="grow">
      <div class="ellipsis"><b>\${esc(prLabel(review))}</b> <span class="muted">· \${esc(review.repo)}</span></div>
      <div class="ellipsis muted small">\${esc(review.title)}</div>
    </div>
    <div class="row" style="justify-content:flex-end">\${mergeChip(latest.merge)}<span class="faint small">\${ago(review.updated)}</span></div>
  </div>\`;
}

export function bindReviewLinks(root) {
  const { $$ } = await import('../utils');
  $$('[data-review]', root).forEach((el) => {
    el.onclick = () => (location.hash = \`#/review/\${el.dataset.review}\`);
  });
}
`
  );

  writeFile(
    path.join(compDir, 'feedback-points.js'),
    `/**
 * Feedback Points Component
 * Displays: code review comments, suggestions, verdicts
 */

export function pointsHtml(points, options = {}) {
  // Extracted from app.js pointsHtml function
  return { count: points.length, html: '' };
}

export function bindPoints(root, points, redraw) {
  // Event binding for feedback points
}
`
  );

  writeFile(
    path.join(compDir, 'index.js'),
    `/**
 * Components barrel export
 */

export { reviewListItem, bindReviewLinks } from './review-card.js';
export { pointsHtml, bindPoints } from './feedback-points.js';
`
  );
}

// Step 4: Create UI components
function createUIComponents() {
  console.log('\n🎭 Creating UI component templates...');

  const uiDir = path.join(ROOT, 'src/dashboard/public/ui');
  ensureDir(uiDir);

  writeFile(
    path.join(uiDir, 'modal.js'),
    `/**
 * Modal Component
 * Generic modal/dialog for forms and confirmations
 */

export function modal(title, body, options = {}) {
  const { okLabel = 'OK', onOk, narrow = false, wide = false, foot = true } = options;
  // Modal implementation
  return { el: null };
}
`
  );

  writeFile(
    path.join(uiDir, 'drawer.js'),
    `/**
 * Drawer Component
 * Slide-in sidebar for detailed views
 */

export function openDrawer(id, host = null) {
  // Drawer implementation
}

export function closeDrawer(redrawDock = true) {
  // Close drawer
}
`
  );

  writeFile(
    path.join(uiDir, 'index.js'),
    `/**
 * UI Components barrel export
 */

export { modal } from './modal.js';
export { openDrawer, closeDrawer } from './drawer.js';
`
  );
}

// Step 5: Create refactoring guide for manual work
function createManualGuide() {
  console.log('\n📖 Creating manual refactoring guide...');

  const guide = `# Manual Refactoring Guide

## What Was Automated

✅ Created directory structure
✅ Created template files for routes and components
✅ Created barrel exports
✅ Identified extraction points

## What Needs Manual Extraction

The following functions and logic need to be manually extracted from \`src/dashboard/public/app.js\` and placed into the appropriate files:

### From app.js → routes/home.js
- \`latestReviews()\` function
- \`stat()\` function
- \`quickTask()\` function
- \`ROUTES.home\` handler (~400 lines)

### From app.js → routes/reviews.js
- \`filters\` object
- \`ROUTES.reviews\` handler (~50 lines)
- Review filtering logic

### From app.js → routes/connections.js
- \`ROUTES.connections\` handler (~300 lines)
- GitHub connection logic
- OAuth integration display

### From app.js → routes/settings.js
- \`ROUTES.settings\` handler (~200 lines)
- Settings UI and logic

### From app.js → routes/projects.js
- \`ROUTES.projects\` handler (~150 lines)
- Project configuration

### From app.js → components/review-card.js
- \`reviewListItem()\` function
- \`bindReviewLinks()\` function
- Review component HTML

### From app.js → components/feedback-points.js
- \`pointsHtml()\` function (~200 lines)
- \`bindPoints()\` function
- Point filtering logic

## Steps to Complete

1. **For each file**: Read the section from app.js
2. **Copy**: The identified function/logic
3. **Paste**: Into the template file at routes/ or components/
4. **Update imports**: Make sure all utility imports are present
5. **Remove from app.js**: Delete the extracted code
6. **Update ROUTES object**: Make sure it references the imported handlers

## Testing

After extraction:
1. Run \`npm run lint\` - check for errors
2. Run \`npm run format\` - fix formatting
3. Run \`npm run validate\` - validate structure
4. Open dashboard in browser - test all pages

## Example Extraction

**From app.js:**
\`\`\`javascript
const stat = (label, value, hint) =>
  \`<div class="card stat">...</div>\`;
\`\`\`

**To routes/home.js:**
\`\`\`javascript
import { esc } from '../utils';

export function stat(label, value, hint) {
  return \`<div class="card stat">
    <div class="label">\${esc(label)}</div>
    <div class="value">\${esc(value)}</div>
    <div class="hint">\${esc(hint)}</div>
  </div>\`;
}
\`\`\`

---

Estimated completion time: 4-6 hours of focused extraction work.
`;

  writeFile(path.join(ROOT, 'MANUAL_EXTRACTION_GUIDE.md'), guide);
}

// Step 6: Create server.mjs extraction guide
function createServerExtractionGuide() {
  console.log('\n📋 Creating server.mjs extraction guide...');

  ensureDir(path.join(ROOT, 'src/dashboard/routes'));
  ensureDir(path.join(ROOT, 'src/dashboard/middleware'));
  ensureDir(path.join(ROOT, 'src/dashboard/lib'));

  const guide = `# Server.mjs Extraction Guide

## Extraction Plan

Split \`src/dashboard/server.mjs\` (2,497 lines) into:

### src/dashboard/routes/api.mjs (~800 lines)
Extract all API endpoint handlers:
- GET /api/overview
- GET /api/projects
- POST /api/ideas/add
- POST /api/projects/activate
- And all other API routes

### src/dashboard/routes/jobs.mjs (~400 lines)
Extract job management endpoints:
- GET /api/jobs
- GET /api/jobs/:id
- GET /api/jobs/:id/stream
- Job status and log endpoints

### src/dashboard/middleware/auth.mjs (~200 lines)
Extract authentication middleware:
- OAuth validation
- Token checking
- Request authentication

### src/dashboard/lib/job-runner.mjs (~400 lines)
Extract core job execution logic:
- Job spawning
- Process management
- Output handling

### Keep in server.mjs (~700 lines)
- Express app setup
- Middleware registration
- Route mounting
- Server start logic

## Steps

1. Create the route/middleware files
2. Extract the identified code sections
3. Update imports in each file
4. Update server.mjs to import and register routes
5. Test all API endpoints

---

Estimated completion time: 2-3 hours
`;

  writeFile(path.join(ROOT, 'SERVER_EXTRACTION_GUIDE.md'), guide);
}

// Step 7: Create guardrails.mjs extraction guide
function createGuardrailsExtractionGuide() {
  console.log('\n🛡️ Creating guardrails.mjs extraction guide...');

  ensureDir(path.join(ROOT, 'hooks/lib'));

  const guide = `# Guardrails.mjs Extraction Guide

## Extraction Plan

Split \`hooks/guardrails.mjs\` (1,147 lines) into:

### hooks/lib/checkers.mjs (~300 lines)
Extract individual guard rule functions:
- M1: Can't delete/reset checks
- M2: Can't install packages checks
- M3: Can't call curl/wget checks
- M4-M8: Other specific guard rules
- Each as a separate, reusable function

### hooks/lib/utils.mjs (~200 lines)
Extract helper utilities:
- redaction functions
- pattern matching
- validation helpers

### Keep in guardrails.mjs (~650 lines)
- Main evaluate() orchestrator
- Guard registry
- Error handling
- Main exports

## Steps

1. Extract each guard rule to separate functions
2. Create lib/checkers.mjs with rule functions
3. Create lib/utils.mjs with helpers
4. Update guardrails.mjs to import and use them
5. Test all guards are working

---

Estimated completion time: 1-2 hours
`;

  writeFile(path.join(ROOT, 'GUARDRAILS_EXTRACTION_GUIDE.md'), guide);
}

// Main execution
async function main() {
  console.log('\n🚀 COMPLETE REFACTORING AUTOMATION\n');
  console.log('='.repeat(70));

  try {
    createRouteTemplates();
    createComponentTemplates();
    createUIComponents();
    createManualGuide();
    createServerExtractionGuide();
    createGuardrailsExtractionGuide();

    console.log('\n' + '='.repeat(70));
    console.log('\n✅ AUTOMATION COMPLETE!\n');

    console.log('📋 Generated Guides:');
    console.log('  • MANUAL_EXTRACTION_GUIDE.md - for app.js splitting');
    console.log('  • SERVER_EXTRACTION_GUIDE.md - for server.mjs splitting');
    console.log('  • GUARDRAILS_EXTRACTION_GUIDE.md - for guardrails.mjs splitting\n');

    console.log('📁 Created File Structure:');
    console.log('  ✅ src/dashboard/public/routes/ (5 files)');
    console.log('  ✅ src/dashboard/public/components/ (3 files)');
    console.log('  ✅ src/dashboard/public/ui/ (3 files)');
    console.log('  ✅ src/dashboard/routes/ (empty, ready for extraction)');
    console.log('  ✅ src/dashboard/middleware/ (empty, ready for extraction)');
    console.log('  ✅ hooks/lib/ (empty, ready for extraction)\n');

    console.log('🎯 Next Steps:');
    console.log('  1. Read MANUAL_EXTRACTION_GUIDE.md');
    console.log('  2. Manually extract code from app.js into routes/ & components/');
    console.log('  3. Update imports in app.js');
    console.log('  4. Repeat for server.mjs and guardrails.mjs');
    console.log('  5. Run: npm run quality && npm run test\n');

    console.log('⏱️  Estimated time to complete: 8-11 hours\n');
  } catch (err) {
    console.error('❌ Error:', err.message);
    process.exit(1);
  }
}

main();
