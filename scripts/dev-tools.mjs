// Workspace task runner. Avoids recursive `pnpm` invocations inside pnpm scripts
// (corepack disables project version resolution for child processes).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bin = (name) => join(root, 'node_modules', '.bin', name);
const packageBin = (directory, name) => join(directory, 'node_modules', '.bin', name);
const projectDirs = ['packages', 'apps'].flatMap((group) =>
  readdirSync(join(root, group))
    .map((name) => join(root, group, name))
    .filter((directory) => existsSync(join(directory, 'package.json'))),
);

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function runInEachProject(argsFactory) {
  for (const directory of projectDirs) {
    const args = argsFactory(directory);
    if (!args) continue;
    process.stdout.write(`\n→ ${directory.slice(root.length + 1)}\n`);
    run(bin('tsc'), args, directory);
  }
}

function runTests() {
  for (const directory of projectDirs) {
    const vitest = existsSync(packageBin(directory, 'vitest'))
      ? packageBin(directory, 'vitest')
      : bin('vitest');
    if (!existsSync(vitest)) continue;
    process.stdout.write(`\n→ ${directory.slice(root.length + 1)}\n`);
    // Vitest 4 no longer excludes compiled output by default in every layout;
    // built `dist/*.spec.js` files are duplicates of the TypeScript sources.
    run(vitest, ['run', '--passWithNoTests', '--exclude', '**/dist/**'], directory);
  }
}

const command = process.argv[2];

switch (command) {
  case 'build:packages':
    // Dependency order matters: api-client imports the generated types from @gym-saas/types.
    for (const name of ['types', 'config', 'validation', 'ui', 'permissions', 'api-client']) {
      const directory = join(root, 'packages', name);
      process.stdout.write(`\n→ ${directory.slice(root.length + 1)}\n`);
      run(bin('tsc'), ['-p', 'tsconfig.json'], directory);
    }
    break;
  case 'typecheck':
    runInEachProject((directory) =>
      existsSync(join(directory, 'tsconfig.json')) ? ['-p', 'tsconfig.json', '--noEmit'] : null,
    );
    break;
  case 'test':
    runTests();
    break;
  case 'lint':
    run(bin('eslint'), ['.'], root);
    break;
  case 'check':
    for (const step of ['build:packages', 'lint', 'typecheck', 'test']) {
      run(process.execPath, [fileURLToPath(import.meta.url), step], root);
    }
    break;
  default:
    process.stderr.write(`Unknown task: ${command ?? '(none)'}\n`);
    process.exit(1);
}
