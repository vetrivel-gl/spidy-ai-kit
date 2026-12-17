/**
 * Tech-stack, surface, overlay and external-skill detection for code-review-scan.mjs.
 *
 * - detectTechStack(): languages, frameworks, test tools, CI, infra, package managers, and the
 *   test-suite kind (ui-automation / api-testing / mobile-testing / performance-testing) when the repo
 *   is a non-Playwright suite (Selenium, Cypress, WebdriverIO, RestAssured, Karate, Postman, Appium, k6 …).
 * - detectSurfaces(): what the diff touches (ci, dependencies, docker, iac, migrations, unit-tests …).
 *   Checklist rows and extra lenses switch on from these, so a row only shows when its surface changed.
 * - extraLensesFor(): reference files to read for this diff on top of the primary lens.
 * - findOverlays(): team / project rule files (frontmatter `appliesTo`, optional `paths`) that extend
 *   the kit without editing it.
 * - findExternalSkills(): other installed skills (.cursor/.claude/.agents skills) the reviewer may load.
 * - newDependencies(): packages added or bumped in manifests, for the open-review CVE / licence check.
 *
 * Heuristics only. Nothing here throws: a missing or unreadable file means "not detected".
 */

import fs from 'node:fs';
import path from 'node:path';

const read = (p, max = 200_000) => {
  try {
    return fs.readFileSync(p, 'utf8').slice(0, max);
  } catch {
    return '';
  }
};
const exists = (p) => {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
};
const listDir = (p) => {
  try {
    return fs.readdirSync(p);
  } catch {
    return [];
  }
};
const norm = (p) => String(p || '').replace(/\\/g, '/');

const LANG_BY_EXT = {
  '.ts': 'TypeScript',
  '.tsx': 'TypeScript',
  '.mts': 'TypeScript',
  '.cts': 'TypeScript',
  '.js': 'JavaScript',
  '.jsx': 'JavaScript',
  '.mjs': 'JavaScript',
  '.cjs': 'JavaScript',
  '.vue': 'Vue',
  '.svelte': 'Svelte',
  '.php': 'PHP',
  '.py': 'Python',
  '.java': 'Java',
  '.kt': 'Kotlin',
  '.scala': 'Scala',
  '.go': 'Go',
  '.rb': 'Ruby',
  '.cs': 'C#',
  '.rs': 'Rust',
  '.swift': 'Swift',
  '.dart': 'Dart',
  '.sql': 'SQL',
  '.sh': 'Shell',
  '.ps1': 'PowerShell',
  '.tf': 'Terraform',
  '.feature': 'Gherkin',
  '.robot': 'Robot Framework'
};

/** [tool, test] — test runs against manifest text (package.json deps, pom/gradle, python, composer, csproj, Gemfile, go.mod). */
const TOOL_PATTERNS = [
  // UI automation
  [
    'playwright',
    /"@playwright\/test"|"playwright"\s*:|com\.microsoft\.playwright|Microsoft\.Playwright|^\s*playwright\b/im
  ],
  ['selenium', /selenium-java|selenium-webdriver|org\.seleniumhq|Selenium\.WebDriver|^\s*selenium\b/im],
  ['cypress', /"cypress"\s*:/],
  ['webdriverio', /"@wdio\/|"webdriverio"\s*:/],
  ['testcafe', /"testcafe"\s*:/],
  ['puppeteer', /"puppeteer(?:-core)?"\s*:/],
  ['robot-framework', /robotframework/i],
  ['cucumber', /io\.cucumber|"@cucumber\/|"cucumber"\s*:|^\s*behave\b|pytest-bdd|SpecFlow|Reqnroll/im],
  ['testng', /org\.testng|<artifactId>testng</i],
  ['junit', /junit-jupiter|org\.junit|<artifactId>junit</i],
  // API testing
  ['rest-assured', /rest-assured|io\.rest-assured/i],
  ['karate', /com\.intuit\.karate|karate-junit/i],
  ['newman', /"newman"\s*:/],
  ['supertest', /"supertest"\s*:/],
  ['pytest', /^\s*pytest\b|"pytest"/im],
  ['requests', /^\s*(?:requests|httpx)\b/im],
  // Mobile
  ['appium', /io\.appium|"appium"|"webdriverio".*appium|Appium-Python-Client|Appium\.WebDriver/i],
  ['detox', /"detox"\s*:/],
  ['espresso', /androidx\.test\.espresso/i],
  ['xcuitest', /XCUITest/],
  // Performance
  ['k6', /"k6"\s*:|grafana\/k6|"@types\/k6"/i],
  ['jmeter', /jmeter/i],
  ['gatling', /io\.gatling|gatling-/i],
  ['locust', /^\s*locust\b/im],
  ['artillery', /"artillery"\s*:/],
  // Contract / a11y / unit
  ['pact', /@pact-foundation|au\.com\.dius\.pact|pact-python|PactNet/i],
  ['axe', /@axe-core|"axe-core"|jest-axe|pa11y|axe-selenium|com\.deque/i],
  ['lighthouse', /"lighthouse"|@lhci\//i],
  ['jest', /"jest"\s*:|"@jest\//],
  ['vitest', /"vitest"\s*:/],
  ['mocha', /"mocha"\s*:/],
  ['jasmine', /"jasmine(?:-core)?"\s*:|"karma"\s*:/],
  ['phpunit', /phpunit\/phpunit|"pestphp\/pest"/i],
  ['dotnet-test', /\bNUnit\b|\bxunit\b|MSTest\.TestFramework/i],
  ['rspec', /rspec/i],
  ['testing-library', /"@testing-library\//],
  ['storybook', /"@storybook\//]
];

const FRAMEWORK_PATTERNS = [
  ['react', /"react"\s*:/],
  ['next.js', /"next"\s*:/],
  ['vue', /"vue"\s*:/],
  ['nuxt', /"nuxt"\s*:/],
  ['angular', /"@angular\/core"\s*:/],
  ['svelte', /"svelte"\s*:/],
  ['solid', /"solid-js"\s*:/],
  ['react-native', /"react-native"\s*:/],
  ['electron', /"electron"\s*:/],
  ['redux', /"@reduxjs\/toolkit"|"redux"\s*:/],
  ['react-query', /"@tanstack\/react-query"/],
  ['ant-design', /"antd"\s*:/],
  ['mui', /"@mui\/material"/],
  ['tailwind', /"tailwindcss"\s*:/],
  ['express', /"express"\s*:/],
  ['nestjs', /"@nestjs\/core"/],
  ['fastify', /"fastify"\s*:/],
  ['koa', /"koa"\s*:/],
  ['hono', /"hono"\s*:/],
  ['prisma', /"prisma"\s*:|"@prisma\/client"/],
  ['typeorm', /"typeorm"\s*:/],
  ['sequelize', /"sequelize"\s*:/],
  ['mongoose', /"mongoose"\s*:/],
  ['graphql', /"graphql"\s*:|graphql-java|graphene/i],
  ['laravel', /laravel\/framework/],
  ['symfony', /symfony\/framework-bundle/],
  ['spring-boot', /spring-boot/],
  ['quarkus', /io\.quarkus/],
  ['micronaut', /io\.micronaut/],
  ['django', /^\s*django\b|"django"/im],
  ['fastapi', /^\s*fastapi\b/im],
  ['flask', /^\s*flask\b/im],
  ['rails', /gem ['"]rails['"]/],
  ['asp.net', /Microsoft\.AspNetCore/],
  ['gin', /gin-gonic\/gin/],
  ['echo', /labstack\/echo/],
  ['flutter', /^\s*flutter:/m]
];

const APP_FRAMEWORKS = new Set([
  'react',
  'next.js',
  'vue',
  'nuxt',
  'angular',
  'svelte',
  'solid',
  'react-native',
  'electron',
  'express',
  'nestjs',
  'fastify',
  'koa',
  'hono',
  'laravel',
  'symfony',
  'spring-boot',
  'quarkus',
  'micronaut',
  'django',
  'fastapi',
  'flask',
  'rails',
  'asp.net',
  'gin',
  'echo',
  'flutter'
]);

function manifestText(repo, pkg) {
  const parts = [];
  if (pkg && Object.keys(pkg).length) {
    parts.push(
      JSON.stringify({
        dependencies: pkg.dependencies,
        devDependencies: pkg.devDependencies,
        peerDependencies: pkg.peerDependencies
      })
    );
  }
  for (const f of [
    'pom.xml',
    'build.gradle',
    'build.gradle.kts',
    'composer.json',
    'requirements.txt',
    'requirements-dev.txt',
    'requirements-test.txt',
    'pyproject.toml',
    'Pipfile',
    'setup.py',
    'setup.cfg',
    'Gemfile',
    'go.mod',
    'Cargo.toml',
    'pubspec.yaml'
  ]) {
    parts.push(read(path.join(repo, f), 60_000));
  }
  for (const n of listDir(repo)) {
    if (/\.(?:csproj|fsproj)$/i.test(n)) parts.push(read(path.join(repo, n), 40_000));
  }
  return parts.join('\n');
}

/**
 * @param {string} repo
 * @param {object} pkg root package.json (or {})
 * @param {string[]} pathList changed, non-deleted paths (repo-relative, forward slashes)
 */
export function detectTechStack(repo, pkg = {}, pathList = []) {
  const text = manifestText(repo, pkg);
  const rootNames = listDir(repo);
  const has = (rel) => exists(path.join(repo, rel));
  const anyRoot = (re) => rootNames.some((n) => re.test(n));

  const languages = new Set();
  for (const p of pathList) {
    const lang = LANG_BY_EXT[path.extname(p).toLowerCase()];
    if (lang) languages.add(lang);
  }
  if (pkg && Object.keys(pkg).length) languages.add(has('tsconfig.json') ? 'TypeScript' : 'JavaScript');
  if (has('composer.json')) languages.add('PHP');
  if (has('pom.xml') || has('build.gradle') || has('build.gradle.kts')) languages.add('Java');
  if (has('pyproject.toml') || has('requirements.txt') || has('setup.py') || has('Pipfile')) languages.add('Python');
  if (has('go.mod')) languages.add('Go');
  if (has('Gemfile')) languages.add('Ruby');
  if (anyRoot(/\.(?:csproj|sln)$/i)) languages.add('C#');
  if (has('Cargo.toml')) languages.add('Rust');

  const frameworks = FRAMEWORK_PATTERNS.filter(([, re]) => re.test(text)).map(([n]) => n);
  const testTools = TOOL_PATTERNS.filter(([, re]) => re.test(text)).map(([n]) => n);
  // File-based signals the manifests miss.
  const addTool = (t) => !testTools.includes(t) && testTools.push(t);
  if (anyRoot(/^cypress\.config\./) || has('cypress')) addTool('cypress');
  if (anyRoot(/^wdio\..*conf/)) addTool('webdriverio');
  if (anyRoot(/^playwright\.config\./)) addTool('playwright');
  if (anyRoot(/^testng.*\.xml$/i) || pathList.some((p) => /testng[^/]*\.xml$/i.test(p))) addTool('testng');
  if (pathList.some((p) => /\.jmx$/i.test(p)) || anyRoot(/\.jmx$/i)) addTool('jmeter');
  if (has('locustfile.py') || pathList.some((p) => /locustfile\.py$/i.test(p))) addTool('locust');
  if (pathList.some((p) => /\.postman_collection\.json$/i.test(p))) addTool('newman');
  if (pathList.some((p) => /\.feature$/i.test(p))) addTool('cucumber');
  if (pathList.some((p) => /\.robot$/i.test(p))) addTool('robot-framework');
  if (pathList.some((p) => /(?:^|\/)k6\/|\.k6\.[jt]s$/i.test(p))) addTool('k6');
  if (pathList.some((p) => /\.cy\.[jt]sx?$/i.test(p))) addTool('cypress');

  const ci = [];
  if (has('.github/workflows')) ci.push('github-actions');
  if (has('.gitlab-ci.yml')) ci.push('gitlab-ci');
  if (has('Jenkinsfile')) ci.push('jenkins');
  if (has('azure-pipelines.yml')) ci.push('azure-pipelines');
  if (has('bitbucket-pipelines.yml')) ci.push('bitbucket-pipelines');
  if (has('.circleci')) ci.push('circleci');

  const infra = [];
  if (anyRoot(/^Dockerfile/i) || anyRoot(/^docker-compose/i) || anyRoot(/^compose\.ya?ml$/i)) infra.push('docker');
  if (anyRoot(/\.tf$/) || has('terraform')) infra.push('terraform');
  if (has('k8s') || has('kubernetes') || has('helm') || has('charts') || anyRoot(/^Chart\.yaml$/)) {
    infra.push('kubernetes');
  }
  if (has('serverless.yml')) infra.push('serverless');
  if (has('sonar-project.properties')) infra.push('sonarqube');

  const packageManagers = [];
  if (has('package-lock.json')) packageManagers.push('npm');
  if (has('yarn.lock')) packageManagers.push('yarn');
  if (has('pnpm-lock.yaml')) packageManagers.push('pnpm');
  if (has('composer.lock')) packageManagers.push('composer');
  if (has('pom.xml')) packageManagers.push('maven');
  if (has('build.gradle') || has('build.gradle.kts')) packageManagers.push('gradle');
  if (has('poetry.lock')) packageManagers.push('poetry');
  if (has('requirements.txt') || has('Pipfile')) packageManagers.push('pip');
  if (has('go.sum')) packageManagers.push('go-modules');

  const appFramework = frameworks.some((f) => APP_FRAMEWORKS.has(f));
  const t = (n) => testTools.includes(n);
  // Test-suite kind for repos that are only a test suite (no app framework). Playwright stays with the
  // existing classifier; this covers every other UI / API / mobile / performance tool.
  let suiteKind = null;
  let suiteStack = null;
  if (!appFramework) {
    if (t('appium') || t('detox') || t('espresso') || t('xcuitest')) {
      suiteKind = 'mobile-testing';
      suiteStack = ['appium', 'detox', 'espresso', 'xcuitest'].find(t);
    } else if (
      t('selenium') ||
      t('cypress') ||
      t('webdriverio') ||
      t('testcafe') ||
      t('robot-framework') ||
      t('puppeteer')
    ) {
      suiteKind = 'ui-automation';
      suiteStack = ['selenium', 'cypress', 'webdriverio', 'testcafe', 'robot-framework', 'puppeteer'].find(t);
    } else if (
      t('rest-assured') ||
      t('karate') ||
      t('newman') ||
      (t('pytest') && t('requests')) ||
      (t('supertest') && !t('playwright'))
    ) {
      suiteKind = 'api-testing';
      suiteStack = ['rest-assured', 'karate', 'newman', 'pytest', 'supertest'].find(t);
    } else if ((t('k6') || t('jmeter') || t('gatling') || t('locust') || t('artillery')) && !t('playwright')) {
      suiteKind = 'performance-testing';
      suiteStack = ['k6', 'jmeter', 'gatling', 'locust', 'artillery'].find(t);
    }
  }

  const summary = [
    [...languages].slice(0, 4).join(' / '),
    frameworks.slice(0, 4).join(', '),
    testTools.slice(0, 5).join(', '),
    ci.join(', ')
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    languages: [...languages],
    frameworks,
    testTools,
    ci,
    infra,
    packageManagers,
    appFramework,
    suiteKind,
    suiteStack,
    summary: summary || 'unknown'
  };
}

const SURFACE_TESTS = [
  [
    'ci',
    /(?:^|\/)(?:\.github\/workflows\/|\.github\/actions\/|\.gitlab-ci\.ya?ml$|Jenkinsfile|azure-pipelines\.ya?ml$|bitbucket-pipelines\.ya?ml$|\.circleci\/)/i
  ],
  [
    'dependencies',
    /(?:^|\/)(?:package(?:-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|composer\.(?:json|lock)|pom\.xml|build\.gradle(?:\.kts)?|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|Pipfile(?:\.lock)?|go\.(?:mod|sum)|Gemfile(?:\.lock)?|[^/]+\.csproj|Cargo\.(?:toml|lock)|pubspec\.yaml)$/i
  ],
  ['docker', /(?:^|\/)(?:Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|compose\.ya?ml|\.dockerignore)$/i],
  [
    'iac',
    /\.(?:tf|tfvars|hcl)$|(?:^|\/)(?:k8s|kubernetes|helm|charts|deploy|manifests)\/.*\.ya?ml$|(?:^|\/)(?:Chart\.yaml|serverless\.ya?ml)$/i
  ],
  [
    'migrations',
    /(?:^|\/)(?:migrations?|db\/migrate|database\/migrations|alembic\/versions|flyway|liquibase)\/|\.sql$/i
  ],
  [
    'unit-tests',
    /(?:^|\/)(?:__tests__\/|tests?\/unit\/|tests?\/Unit\/|spec\/)|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|\/)test_[^/]+\.py$|_test\.(?:py|go)$|Test\.(?:php|cs|kt)$|(?:^|\/)src\/test\/java\/.*Test\.java$/i
  ],
  [
    'performance-tests',
    /\.jmx$|(?:^|\/)(?:k6|perf|performance|load-?tests?|gatling|locust)\/|locustfile\.py$|Simulation\.(?:scala|java|kt)$|\.k6\.[jt]s$/i
  ],
  ['contract-tests', /(?:^|\/)(?:pacts?|contract-tests?)\/|\.pact\.[jt]s$|Pact[^/]*\.(?:java|kt|cs|py)$/i],
  ['a11y-tests', /(?:^|\/)(?:a11y|accessibility)\/|\.a11y\.[jt]sx?$/i],
  ['mobile-tests', /(?:^|\/)(?:appium|detox|mobile)\/|\.e2e\.[jt]s$/i],
  ['bdd', /\.feature$|(?:^|\/)step[_-]?definitions?\//i],
  ['docs', /\.(?:md|mdx|rst|adoc)$|(?:^|\/)docs\//i],
  ['i18n', /(?:^|\/)(?:locales?|i18n|translations?)\/|\.(?:po|pot|xliff)$/i],
  [
    'config',
    /(?:^|\/)(?:[^/]+\.config\.[cm]?[jt]s|tsconfig[^/]*\.json|\.env\.example|\.eslintrc[^/]*|eslint\.config\.[cm]?js|\.prettierrc[^/]*|sonar-project\.properties)$|(?:^|\/)config\//i
  ],
  ['routes', /(?:^|\/)[^/]*(?:routes?|route-?map|endpoints?|urls|router)[^/]*\.[a-z]+$/i],
  ['api-contract', /(?:^|\/)(?:openapi|swagger)[^/]*\.(?:ya?ml|json)$|\.graphql$|\.proto$|(?:^|\/)schemas?\//i],
  ['auth', /(?:^|\/)[^/]*(?:auth|login|session|token|jwt|oauth|sso|mfa|permission|policy|guard|middleware)[^/]*$/i],
  ['frontend-ui', /\.(?:tsx|jsx|vue|svelte|html|css|scss|less)$/i]
];

const SOURCE_EXT = /\.(?:[cm]?[jt]sx?|php|py|java|kt|go|rb|cs|rs|swift|dart|vue|svelte|scala)$/i;
const TEST_DIR = /(?:^|\/)(?:tests?|spec|__tests__|e2e|cypress|playwright|src\/test)\//i;
const TEST_FILE = /\.(?:test|spec|cy)\.[a-z]+$/i;

/** What the diff touches. A checklist row / extra lens with `surfaces` shows only when one of them is here. */
export function detectSurfaces(pathList = []) {
  const out = new Set();
  for (const p of pathList.map(norm)) {
    for (const [name, re] of SURFACE_TESTS) if (re.test(p)) out.add(name);
    const isTest = TEST_DIR.test(p) || TEST_FILE.test(p);
    if (SOURCE_EXT.test(p) && !isTest) out.add('app-code');
    if (isTest) out.add('tests');
  }
  return [...out];
}

/** Reference files to read on top of the primary lens. `general.md` and `open-review.md` are read on every review. */
export function extraLensesFor({ primaryKind, tech, surfaces, existing = [] }) {
  const s = new Set(surfaces);
  const tools = new Set(tech.testTools);
  const testKind = ['ui-automation', 'e2e-regression', 'api-testing', 'mobile-testing', 'performance-testing'].includes(
    primaryKind
  );
  const out = ['general.md (every PR: correctness, security, hygiene, dependencies, compatibility)'];
  if (s.has('ci')) out.push('ci-cd.md (pipeline files changed)');
  if (s.has('docker') || s.has('iac')) out.push('infrastructure.md (Docker / IaC changed)');
  if (s.has('migrations')) out.push('database.md (migrations / SQL changed)');
  if (s.has('unit-tests')) {
    out.push(
      testKind
        ? 'unit-testing.md (only for unit-test files in this diff)'
        : 'unit-testing.md (unit / component tests changed)'
    );
  }
  if (tools.has('selenium') || tech.suiteStack === 'selenium') {
    out.push('selenium-java.md (Selenium / TestNG / JUnit UI suite)');
  }
  if (s.has('bdd') || tools.has('cucumber')) out.push('selenium-java.md §6 BDD (Gherkin / step definitions)');
  if (['cypress', 'webdriverio', 'testcafe', 'robot-framework', 'puppeteer', 'selenium'].includes(tech.suiteStack)) {
    out.push('ui-testing.md (tool-neutral UI rules; translate Playwright examples to this tool)');
  }
  if (primaryKind === 'performance-testing' || s.has('performance-tests')) out.push('performance-testing.md');
  if (s.has('contract-tests') || tools.has('pact')) out.push('contract-testing.md');
  if (
    s.has('a11y-tests') ||
    ((primaryKind === 'frontend-react' || primaryKind === 'frontend') && s.has('frontend-ui'))
  ) {
    out.push('accessibility-testing.md');
  }
  if (primaryKind === 'mobile-testing' || s.has('mobile-tests')) out.push('mobile-testing.md');
  out.push('open-review.md (beyond the checklist: open pass + external research)');
  // One entry per lens file: skip a file the primary classification already listed.
  const fileOf = (entry) => String(entry).split(/[\s(]/)[0].toLowerCase();
  const seen = new Set(existing.map(fileOf));
  return out.filter((entry) => {
    const f = fileOf(entry);
    if (seen.has(f)) return false;
    seen.add(f);
    return true;
  });
}

/**
 * Drop surfaces that the suite kind already explains: in a Selenium / RestAssured / Appium suite the
 * `src/test/java/**Test.java` files are the suite itself, not unit tests of an application.
 */
const UNIT_TOOLS = [
  'jest',
  'vitest',
  'mocha',
  'jasmine',
  'phpunit',
  'pytest',
  'dotnet-test',
  'rspec',
  'testing-library'
];
export function refineSurfaces(surfaces, tech) {
  const hasUnitTool =
    (tech?.testTools || []).some((t) => UNIT_TOOLS.includes(t)) ||
    ((tech?.testTools || []).includes('junit') && !(tech?.testTools || []).includes('selenium'));
  const suiteOnly = tech?.suiteKind && !tech.appFramework;
  // `*.spec.ts` in a Playwright repo, or `*Test.java` in a Selenium suite, are the suite itself.
  if (suiteOnly || !hasUnitTool) return surfaces.filter((x) => x !== 'unit-tests');
  return surfaces;
}

// --- Overlays and external skills -------------------------------------------------------------

function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const out = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^\s*([\w-]+)\s*:\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^\[.*\]$/.test(v)) {
      v = v
        .slice(1, -1)
        .split(',')
        .map((x) => x.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
    } else {
      v = v.replace(/^['"]|['"]$/g, '');
    }
    out[kv[1]] = v;
  }
  return out;
}

const toList = (v) =>
  (Array.isArray(v) ? v : v ? String(v).split(/\s*,\s*/) : []).map((x) => String(x).toLowerCase()).filter(Boolean);

function globToRe(glob) {
  const g = norm(glob).replace(/^\.\//, '');
  const re = g
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\/\*\*$/g, '\u0001')
    .replace(/\*\*\//g, '\u0000')
    .replace(/\*\*/g, '\u0002')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    // eslint-disable-next-line no-control-regex -- placeholder characters of the glob conversion, on purpose
    .replace(/\u0001/g, '(?:/.*)?')
    // eslint-disable-next-line no-control-regex -- placeholder characters of the glob conversion, on purpose
    .replace(/\u0000/g, '(?:.*/)?')
    // eslint-disable-next-line no-control-regex -- placeholder characters of the glob conversion, on purpose
    .replace(/\u0002/g, '.*');
  return new RegExp(`^${re}$`, 'i');
}

/**
 * Overlay rule files. Frontmatter:
 *   name: payments-rules
 *   appliesTo: [backend, api-testing]   # primaryKind, checklistKinds, stacks, test tools, frameworks, surfaces, or any
 *   paths: [src/payments/**]            # optional: only when the diff touches these paths
 * Searched in: <repo>/.review/overlays, <repo>/review-rules, <repo|workspace>/.cursor|.claude/skills/code-review/overlays,
 * the user-level folders in userDirs (project overlays, approved local rules), and the kit's own
 * cursor/skills/code-review/overlays (next to this script). Files starting with `_` and README.md are skipped.
 */
export function findOverlays({ repo, workspaceRoot, userDirs = [], kitDir, tags, pathList }) {
  const dirs = [
    path.join(repo, '.review', 'overlays'),
    path.join(repo, 'review-rules'),
    path.join(repo, '.cursor', 'skills', 'code-review', 'overlays'),
    path.join(repo, '.claude', 'skills', 'code-review', 'overlays'),
    path.join(repo, '.github', 'code-review', 'overlays'),
    path.join(workspaceRoot, '.review', 'overlays'),
    path.join(workspaceRoot, '.cursor', 'skills', 'code-review', 'overlays'),
    path.join(workspaceRoot, '.claude', 'skills', 'code-review', 'overlays')
  ];
  dirs.push(...userDirs.filter(Boolean));
  if (kitDir) dirs.push(path.join(kitDir, 'cursor', 'skills', 'code-review', 'overlays'));
  const tagSet = new Set(tags.map((x) => String(x).toLowerCase()));
  const seenDirs = new Set();
  const seen = new Set();
  const out = [];
  for (const dir of dirs) {
    const key = path.resolve(dir).toLowerCase();
    if (seenDirs.has(key)) continue;
    seenDirs.add(key);
    for (const n of listDir(dir)) {
      if (!/\.md$/i.test(n) || n.startsWith('_') || /^readme\.md$/i.test(n)) continue;
      const full = path.join(dir, n);
      const fm = parseFrontmatter(read(full, 4000));
      const name = String(fm.name || n.replace(/\.md$/i, ''));
      if (seen.has(name)) continue; // first location wins: repo, then workspace, then user folders, then kit
      const applies = toList(fm.appliesTo || fm.applies_to || 'any');
      const paths = toList(fm.paths);
      const tagHit = applies.includes('any') || applies.some((a) => tagSet.has(a));
      const pathHit = !paths.length || pathList.some((p) => paths.some((g) => globToRe(g).test(norm(p))));
      if (!tagHit || !pathHit) continue;
      seen.add(name);
      out.push({
        name,
        path: norm(path.relative(workspaceRoot, full)) || norm(full),
        appliesTo: applies,
        reason: applies.includes('any')
          ? 'appliesTo: any'
          : `matches ${applies.filter((a) => tagSet.has(a)).join(', ')}`
      });
    }
  }
  return out;
}

/** Other installed skills a reviewer may load when their description fits this PR. */
export function findExternalSkills({ repo, workspaceRoot }) {
  const roots = [];
  for (const base of [repo, workspaceRoot]) {
    for (const d of ['.cursor/skills', '.claude/skills', '.agents/skills']) roots.push(path.join(base, d));
  }
  const out = [];
  const seen = new Set();
  for (const root of roots) {
    for (const n of listDir(root)) {
      if (n === 'code-review' || seen.has(n)) continue;
      const skill = path.join(root, n, 'SKILL.md');
      if (!exists(skill)) continue;
      const fm = parseFrontmatter(read(skill, 4000));
      seen.add(n);
      out.push({
        name: String(fm.name || n),
        description: String(fm.description || '').slice(0, 240),
        path: norm(path.relative(workspaceRoot, skill)) || norm(skill)
      });
    }
  }
  return out;
}

// --- New / bumped dependencies ---------------------------------------------------------------

const DEP_LINE_RES = [
  // package.json / composer.json:  "name": "^1.2.3"
  { file: /(?:^|\/)(?:package|composer)\.json$/i, re: /^\s*"(@?[\w./-]+)"\s*:\s*"([~^<>=*\d][^"]*)"/ },
  // requirements.txt: name==1.2.3 / name>=1.2
  { file: /requirements[^/]*\.txt$/i, re: /^\s*([A-Za-z0-9_.-]+)\s*(?:==|>=|~=|<=|>)\s*([\w.*-]+)/ },
  // pyproject (poetry): name = "^1.2"
  { file: /pyproject\.toml$/i, re: /^\s*["']?([A-Za-z0-9_.-]+)["']?\s*=\s*["']([~^<>=\d][^"']*)["']/ },
  // pom.xml on one line: <artifactId>x</artifactId><version>1</version>; multi-line poms show as <version> lines
  { file: /pom\.xml$/i, re: /<artifactId>([\w.-]+)<\/artifactId>\s*<version>([^<]+)<\/version>/ },
  // gradle: implementation 'group:name:1.2.3'
  {
    file: /build\.gradle(?:\.kts)?$/i,
    re: /(?:implementation|api|testImplementation|compileOnly|runtimeOnly)\s*\(?\s*['"]([\w.-]+:[\w.-]+):([\w.-]+)['"]/
  },
  // go.mod: require x v1.2.3
  { file: /go\.mod$/i, re: /^\s*(?:require\s+)?([\w./-]+\.[\w./-]+)\s+(v[\w.+-]+)/ },
  // Gemfile: gem 'x', '~> 1.2'
  { file: /Gemfile$/i, re: /^\s*gem\s+['"]([\w-]+)['"]\s*,\s*['"]([^'"]+)['"]/ },
  // csproj: <PackageReference Include="x" Version="1.2.3" />
  { file: /\.csproj$/i, re: /PackageReference\s+Include="([^"]+)"\s+Version="([^"]+)"/ }
];
const NOT_DEP_KEYS = new Set([
  'name',
  'version',
  'description',
  'main',
  'type',
  'license',
  'author',
  'private',
  'node',
  'npm',
  'php',
  'python'
]);

export function newDependencies(files = []) {
  const out = [];
  for (const f of files) {
    if (f.status === 'deleted') continue;
    const p = norm(f.path);
    const spec = DEP_LINE_RES.find((d) => d.file.test(p));
    if (!spec) continue;
    const removed = new Map();
    for (const l of f.removedLines || []) {
      const m = spec.re.exec(l.text);
      if (m) removed.set(m[1], m[2]);
    }
    for (const l of f.addedLines || []) {
      const m = spec.re.exec(l.text);
      if (!m || NOT_DEP_KEYS.has(m[1])) continue;
      const before = removed.get(m[1]);
      if (before === m[2]) continue;
      out.push({
        name: m[1],
        version: m[2],
        from: before || null,
        change: before ? 'bumped' : 'added',
        file: p,
        line: l.line
      });
      if (out.length >= 40) return out;
    }
  }
  return out;
}
