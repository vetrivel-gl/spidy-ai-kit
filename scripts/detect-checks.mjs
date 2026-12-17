/**
 * Lint, format, and typecheck commands from whatever manifest this repo has.
 * Does not install tools. A missing command is a skip plus a copy-paste install line.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const SOURCE =
  /\.(js|jsx|mjs|cjs|ts|tsx|vue|css|scss|sass|py|pyi|go|java|kt|kts|scala|rs|cs|fs|vb|rb|php|c|cc|cpp|h|hpp|swift)$/i;

export function usesTypeScript(root) {
  if (fs.existsSync(path.join(root, 'tsconfig.json'))) return true;
  const pkgPath = path.join(root, 'package.json');
  if (fs.existsSync(pkgPath) && /"typescript"\s*:/.test(fs.readFileSync(pkgPath, 'utf8'))) return true;
  return shallowHas(root, /\.tsx?$/i);
}

export function planChecks(root, { gate = false } = {}) {
  const tasks = [];
  if (fs.existsSync(path.join(root, 'pom.xml'))) tasks.push(...mavenTasks(root, gate));
  if (fs.existsSync(path.join(root, 'build.gradle')) || fs.existsSync(path.join(root, 'build.gradle.kts'))) {
    tasks.push(...gradleTasks(root, gate));
  }
  if (fs.existsSync(path.join(root, 'go.mod'))) tasks.push(...goTasks(root, gate));
  if (fs.existsSync(path.join(root, 'Cargo.toml'))) tasks.push(...rustTasks(root, gate));
  if (pythonManifest(root)) tasks.push(...pythonTasks(root, gate));
  if (dotnetManifest(root)) tasks.push(...dotnetTasks(gate));
  if (fs.existsSync(path.join(root, 'composer.json'))) tasks.push(...phpTasks(root, gate));
  if (fs.existsSync(path.join(root, 'Gemfile'))) tasks.push(...rubyTasks(root));
  if (fs.existsSync(path.join(root, 'Makefile'))) tasks.push(...makeTasks(root, gate));
  return tasks;
}

export function taskApplies(task, files) {
  if (!files || files.length === 0) return true;
  const paths = files.map((file) => file.replace(/\\/g, '/'));
  if (task.pattern) return paths.some((file) => task.pattern.test(file));
  return paths.some((file) => SOURCE.test(file));
}

export function executeTask(task, timeoutMs = 180_000) {
  if (process.env.AI_KIT_PLAN_ONLY === '1') {
    return { planned: true, code: 0, ms: 0, out: '', cmd: task.display };
  }
  const started = Date.now();
  const result = spawnSync(task.cmd, task.args, {
    cwd: process.cwd(),
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: timeoutMs
  });
  const out = `${result.stdout || ''}${result.stderr || ''}`.trim();
  const missing =
    result.error?.code === 'ENOENT' ||
    /is not recognized as an internal or external command|command not found/i.test(out);
  if (missing) return { missing: true, code: 127, ms: Date.now() - started, out, cmd: task.display };
  const failedOutput = task.failIfStdout && (result.stdout || '').trim().length > 0;
  const code = result.status === null ? 1 : result.status;
  return { code: failedOutput ? 1 : code, ms: Date.now() - started, out, cmd: task.display };
}

function task(fields) {
  return {
    ecosystem: fields.ecosystem,
    check: fields.check,
    cmd: fields.cmd || '',
    args: fields.args || [],
    display: fields.display || '',
    skip: Boolean(fields.skip),
    detail: fields.detail || '',
    install: fields.install || '',
    pattern: fields.pattern || null,
    failIfStdout: Boolean(fields.failIfStdout)
  };
}

function readText(root, name) {
  const file = path.join(root, name);
  if (!fs.existsSync(file)) return '';
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

function shallowHas(root, re) {
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    if (re.test(entry.name)) return true;
    if (!entry.isDirectory()) continue;
    let nested = [];
    try {
      nested = fs.readdirSync(path.join(root, entry.name));
    } catch {
      continue;
    }
    if (nested.some((name) => re.test(name))) return true;
  }
  return false;
}

function mavenBin(root) {
  if (process.platform === 'win32' && fs.existsSync(path.join(root, 'mvnw.cmd'))) return 'mvnw.cmd';
  if (fs.existsSync(path.join(root, 'mvnw'))) return process.platform === 'win32' ? 'mvnw.cmd' : './mvnw';
  return 'mvn';
}

function gradleBin(root) {
  if (process.platform === 'win32' && fs.existsSync(path.join(root, 'gradlew.bat'))) return 'gradlew.bat';
  if (fs.existsSync(path.join(root, 'gradlew'))) return process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
  return 'gradle';
}

function mavenTasks(root, gate) {
  const bin = mavenBin(root);
  const pom = readText(root, 'pom.xml');
  const pattern = /\.(java|kt|kts|scala|xml|gradle)$|pom\.xml$/i;
  const tasks = [];
  const lintGoal = ['checkstyle', 'pmd', 'spotbugs'].find((name) => new RegExp(name, 'i').test(pom));
  if (lintGoal) {
    tasks.push(
      task({
        ecosystem: 'maven',
        check: 'lint',
        cmd: bin,
        args: ['-q', `${lintGoal}:check`],
        display: `${bin} -q ${lintGoal}:check`,
        pattern
      })
    );
  } else {
    tasks.push(
      task({
        ecosystem: 'maven',
        check: 'lint',
        skip: true,
        detail: 'no Checkstyle, PMD, or SpotBugs in pom.xml',
        pattern
      })
    );
  }
  if (/spotless/i.test(pom)) {
    tasks.push(
      task({
        ecosystem: 'maven',
        check: 'format',
        cmd: bin,
        args: ['-q', 'spotless:check'],
        display: `${bin} -q spotless:check`,
        pattern
      })
    );
  } else {
    tasks.push(
      task({
        ecosystem: 'maven',
        check: 'format',
        skip: true,
        detail: 'no Spotless in pom.xml',
        pattern
      })
    );
  }
  tasks.push(
    task({
      ecosystem: 'maven',
      check: 'typecheck',
      cmd: bin,
      args: ['-q', '-DskipTests', 'compile'],
      display: `${bin} -q -DskipTests compile`,
      pattern
    })
  );
  if (gate) {
    tasks.push(
      task({
        ecosystem: 'maven',
        check: 'test',
        cmd: bin,
        args: ['-q', 'test'],
        display: `${bin} -q test`,
        pattern
      })
    );
    tasks.push(
      task({
        ecosystem: 'maven',
        check: 'build',
        cmd: bin,
        args: ['-q', '-DskipTests', 'package'],
        display: `${bin} -q -DskipTests package`,
        pattern
      })
    );
  }
  return tasks;
}

function gradleTasks(root, gate) {
  const bin = gradleBin(root);
  const text = `${readText(root, 'build.gradle')}\n${readText(root, 'build.gradle.kts')}`;
  const pattern = /\.(java|kt|kts|scala|gradle)$|build\.gradle/i;
  const compile = /kotlin/i.test(text) ? 'compileKotlin' : 'compileJava';
  const tasks = [
    task({
      ecosystem: 'gradle',
      check: 'lint',
      skip: !/checkstyle|pmd|spotbugs/i.test(text),
      detail: 'no Checkstyle, PMD, or SpotBugs in the Gradle build',
      cmd: bin,
      args: ['checkstyleMain'],
      display: `${bin} checkstyleMain`,
      pattern
    }),
    task({
      ecosystem: 'gradle',
      check: 'format',
      skip: !/spotless/i.test(text),
      detail: 'no Spotless in the Gradle build',
      cmd: bin,
      args: ['spotlessCheck'],
      display: `${bin} spotlessCheck`,
      pattern
    }),
    task({
      ecosystem: 'gradle',
      check: 'typecheck',
      cmd: bin,
      args: [compile],
      display: `${bin} ${compile}`,
      pattern
    })
  ];
  if (/checkstyle|pmd|spotbugs/i.test(text)) tasks[0].skip = false;
  if (/spotless/i.test(text)) tasks[1].skip = false;
  if (gate) {
    tasks.push(task({ ecosystem: 'gradle', check: 'test', cmd: bin, args: ['test'], display: `${bin} test`, pattern }));
    tasks.push(
      task({ ecosystem: 'gradle', check: 'build', cmd: bin, args: ['assemble'], display: `${bin} assemble`, pattern })
    );
  }
  return tasks;
}

function goTasks(root, gate) {
  const pattern = /\.go$|go\.mod$/i;
  const lintConfig = ['.golangci.yml', '.golangci.yaml', '.golangci.toml'].some((name) =>
    fs.existsSync(path.join(root, name))
  );
  const tasks = [
    lintConfig
      ? task({
          ecosystem: 'go',
          check: 'lint',
          cmd: 'golangci-lint',
          args: ['run'],
          display: 'golangci-lint run',
          pattern
        })
      : task({
          ecosystem: 'go',
          check: 'lint',
          skip: true,
          detail: 'no golangci-lint config',
          install: 'go install github.com/golangci/golangci-lint/cmd/golangci-lint@latest',
          pattern
        }),
    task({
      ecosystem: 'go',
      check: 'format',
      cmd: 'gofmt',
      args: ['-l', '.'],
      display: 'gofmt -l .',
      pattern,
      failIfStdout: true
    }),
    task({ ecosystem: 'go', check: 'typecheck', cmd: 'go', args: ['vet', './...'], display: 'go vet ./...', pattern })
  ];
  if (gate) {
    tasks.push(
      task({ ecosystem: 'go', check: 'test', cmd: 'go', args: ['test', './...'], display: 'go test ./...', pattern })
    );
  }
  return tasks;
}

function rustTasks(root, gate) {
  const text = readText(root, 'Cargo.toml');
  const pattern = /\.rs$|Cargo\.toml$/i;
  const tasks = [
    /clippy/i.test(text) || fs.existsSync(path.join(root, 'clippy.toml'))
      ? task({
          ecosystem: 'rust',
          check: 'lint',
          cmd: 'cargo',
          args: ['clippy', '--', '-D', 'warnings'],
          display: 'cargo clippy -- -D warnings',
          pattern
        })
      : task({
          ecosystem: 'rust',
          check: 'lint',
          skip: true,
          detail: 'clippy is not declared',
          install: 'rustup component add clippy',
          pattern
        }),
    task({
      ecosystem: 'rust',
      check: 'format',
      cmd: 'cargo',
      args: ['fmt', '--check'],
      display: 'cargo fmt --check',
      pattern
    }),
    task({ ecosystem: 'rust', check: 'typecheck', cmd: 'cargo', args: ['check'], display: 'cargo check', pattern })
  ];
  if (gate) {
    tasks.push(
      task({ ecosystem: 'rust', check: 'test', cmd: 'cargo', args: ['test'], display: 'cargo test', pattern })
    );
  }
  return tasks;
}

function pythonManifest(root) {
  return ['pyproject.toml', 'requirements.txt', 'Pipfile', 'setup.py', 'setup.cfg'].some((name) =>
    fs.existsSync(path.join(root, name))
  );
}

function pythonText(root) {
  return ['pyproject.toml', 'requirements.txt', 'Pipfile', 'setup.py', 'setup.cfg']
    .map((name) => readText(root, name))
    .join('\n');
}

function pythonTasks(root, gate) {
  const text = pythonText(root);
  const pattern = /\.py$|pyproject\.toml$|requirements.*\.txt$|Pipfile$/i;
  const has = (name) => new RegExp(`\\b${name}\\b`, 'i').test(text);
  const tasks = [];
  if (has('ruff')) {
    tasks.push(
      task({ ecosystem: 'python', check: 'lint', cmd: 'ruff', args: ['check', '.'], display: 'ruff check .', pattern })
    );
  } else if (has('flake8')) {
    tasks.push(task({ ecosystem: 'python', check: 'lint', cmd: 'flake8', args: ['.'], display: 'flake8 .', pattern }));
  } else if (has('pylint')) {
    tasks.push(task({ ecosystem: 'python', check: 'lint', cmd: 'pylint', args: ['.'], display: 'pylint .', pattern }));
  } else {
    tasks.push(
      task({
        ecosystem: 'python',
        check: 'lint',
        skip: true,
        detail: 'no ruff, flake8, or pylint declared',
        install: 'pip install ruff',
        pattern
      })
    );
  }
  if (has('ruff')) {
    tasks.push(
      task({
        ecosystem: 'python',
        check: 'format',
        cmd: 'ruff',
        args: ['format', '--check', '.'],
        display: 'ruff format --check .',
        pattern
      })
    );
  } else if (has('black')) {
    tasks.push(
      task({
        ecosystem: 'python',
        check: 'format',
        cmd: 'black',
        args: ['--check', '.'],
        display: 'black --check .',
        pattern
      })
    );
  } else {
    tasks.push(
      task({
        ecosystem: 'python',
        check: 'format',
        skip: true,
        detail: 'no ruff or black declared',
        install: 'pip install ruff',
        pattern
      })
    );
  }
  if (has('mypy')) {
    tasks.push(task({ ecosystem: 'python', check: 'typecheck', cmd: 'mypy', args: ['.'], display: 'mypy .', pattern }));
  } else if (has('pyright')) {
    tasks.push(
      task({ ecosystem: 'python', check: 'typecheck', cmd: 'pyright', args: ['.'], display: 'pyright .', pattern })
    );
  } else {
    tasks.push(
      task({
        ecosystem: 'python',
        check: 'typecheck',
        skip: true,
        detail: 'no mypy or pyright declared',
        install: 'pip install mypy',
        pattern
      })
    );
  }
  if (gate) {
    tasks.push(
      has('pytest')
        ? task({ ecosystem: 'python', check: 'test', cmd: 'pytest', args: [], display: 'pytest', pattern })
        : task({
            ecosystem: 'python',
            check: 'test',
            skip: true,
            detail: 'no pytest declared',
            install: 'pip install pytest',
            pattern
          })
    );
  }
  return tasks;
}

function dotnetManifest(root) {
  try {
    return fs.readdirSync(root).some((name) => /\.(csproj|sln)$/i.test(name));
  } catch {
    return false;
  }
}

function dotnetTasks(gate) {
  const pattern = /\.(cs|fs|vb|csproj|sln)$/i;
  const tasks = [
    task({
      ecosystem: 'dotnet',
      check: 'format',
      cmd: 'dotnet',
      args: ['format', '--verify-no-changes'],
      display: 'dotnet format --verify-no-changes',
      pattern
    }),
    task({
      ecosystem: 'dotnet',
      check: 'typecheck',
      cmd: 'dotnet',
      args: ['build', '--nologo'],
      display: 'dotnet build --nologo',
      pattern
    }),
    task({
      ecosystem: 'dotnet',
      check: 'lint',
      skip: true,
      detail: 'no separate lint command; format covers analyzers',
      pattern
    })
  ];
  if (gate) {
    tasks.push(
      task({
        ecosystem: 'dotnet',
        check: 'test',
        cmd: 'dotnet',
        args: ['test', '--nologo'],
        display: 'dotnet test --nologo',
        pattern
      })
    );
  }
  return tasks;
}

function phpTasks(root, gate) {
  let scripts = {};
  try {
    scripts = JSON.parse(readText(root, 'composer.json')).scripts || {};
  } catch {
    scripts = {};
  }
  const pattern = /\.php$|composer\.json$/i;
  const fromScript = (check, names, install) => {
    const name = names.find((item) => scripts[item]);
    if (!name) {
      return task({
        ecosystem: 'php',
        check,
        skip: true,
        detail: `no ${names.join(' or ')} script in composer.json`,
        install,
        pattern
      });
    }
    return task({
      ecosystem: 'php',
      check,
      cmd: 'composer',
      args: ['run', name],
      display: `composer run ${name}`,
      pattern
    });
  };
  const tasks = [
    fromScript('lint', ['lint', 'phpcs'], 'composer require --dev squizlabs/php_codesniffer'),
    fromScript('format', ['format', 'format:check'], 'composer require --dev friendsofphp/php-cs-fixer'),
    fromScript('typecheck', ['typecheck', 'phpstan', 'psalm'], 'composer require --dev phpstan/phpstan')
  ];
  if (gate) tasks.push(fromScript('test', ['test'], 'composer require --dev phpunit/phpunit'));
  return tasks;
}

function rubyTasks(root) {
  const gemfile = readText(root, 'Gemfile');
  const pattern = /\.rb$|Gemfile$/i;
  if (/\brubocop\b/i.test(gemfile)) {
    return [
      task({
        ecosystem: 'ruby',
        check: 'lint',
        cmd: 'bundle',
        args: ['exec', 'rubocop'],
        display: 'bundle exec rubocop',
        pattern
      })
    ];
  }
  return [
    task({
      ecosystem: 'ruby',
      check: 'lint',
      skip: true,
      detail: 'rubocop is not in the Gemfile',
      install: 'gem install rubocop',
      pattern
    })
  ];
}

function makeTargets(root) {
  const text = readText(root, 'Makefile');
  const names = new Set();
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z0-9_.-]+)\s*:/);
    if (match) names.add(match[1]);
  }
  return names;
}

function makeTasks(root, gate) {
  const names = makeTargets(root);
  const pattern = null;
  const pick = (check, candidates) => {
    const name = candidates.find((item) => names.has(item));
    if (!name) {
      return task({ ecosystem: 'make', check, skip: true, detail: `no ${candidates[0]} target in Makefile`, pattern });
    }
    return task({ ecosystem: 'make', check, cmd: 'make', args: [name], display: `make ${name}`, pattern });
  };
  const tasks = [
    pick('lint', ['lint']),
    pick('format', ['format-check', 'format', 'fmt']),
    pick('typecheck', ['typecheck', 'check'])
  ];
  if (gate) {
    tasks.push(pick('test', ['test']));
    tasks.push(pick('build', ['build']));
  }
  return tasks;
}
