// Vitest does not inherit the root .env the way scripts/with-env.mjs does.
// Real environment variables (CI) always win; this only fills local gaps.
// Integration specs exercise password endpoints, so tests opt in explicitly;
// the application itself stays fail-closed by default.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

process.env.AUTH_PASSWORD_LOGIN_ENABLED ??= 'true';

const envFile = resolve(process.cwd(), '../..', '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const key = match[1];
    const rawValue = match[2] ?? '';
    if (key && process.env[key] === undefined) {
      process.env[key] = rawValue.replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}
