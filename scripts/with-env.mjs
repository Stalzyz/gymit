// Runs a command from apps/api with the root .env loaded. Prisma and Nest do not
// auto-discover a .env above their app directory, and CI supplies real env vars
// that must take precedence over the example values.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const api = join(root, 'apps', 'api');
const [command, ...args] = process.argv.slice(2);

if (!command) {
  process.stderr.write('Usage: node scripts/with-env.mjs <command> [args...]\n');
  process.exit(1);
}

const env = { ...process.env };
const envFile = join(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const [, key, rawValue] = match;
    const value = rawValue.replace(/^(['"])(.*)\1$/, '$2');
    if (env[key] === undefined) env[key] = value; // real env / CI wins
  }
}

const result = spawnSync(command, args, { cwd: api, env, stdio: 'inherit' });
if (result.error) throw result.error;
process.exit(result.status ?? 1);
