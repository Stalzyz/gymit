#!/usr/bin/env node
// Production-readiness guard: interactive auth must stay fail-closed in every
// shipped template and compose default. CI and test harnesses deliberately opt
// in with AUTH_PASSWORD_LOGIN_ENABLED=true and are not inspected here.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const checks = [];

function assert(condition, label) {
  checks.push({ label, ok: Boolean(condition) });
  if (!condition) failures.push(label);
}

function envValue(file, key) {
  const text = readFileSync(join(root, file), 'utf8');
  const match = text.match(new RegExp(`^${key}=(.*)$`, 'm'));
  return match?.[1]?.trim() ?? null;
}

for (const file of ['.env.example', '.env.production.example']) {
  assert(envValue(file, 'AUTH_PASSWORD_LOGIN_ENABLED') === 'false', `${file}: AUTH_PASSWORD_LOGIN_ENABLED=false`);
}

const compose = readFileSync(join(root, 'docker-compose.yml'), 'utf8');
const hardcodedTrue = /AUTH_PASSWORD_LOGIN_ENABLED:\s*['"]?true['"]?/i.test(compose);
assert(!hardcodedTrue, 'docker-compose.yml: no hardcoded AUTH_PASSWORD_LOGIN_ENABLED=true');

const config = readFileSync(join(root, 'packages/config/src/index.ts'), 'utf8');
assert(/AUTH_PASSWORD_LOGIN_ENABLED:\s*booleanFlag/.test(config), 'packages/config: flag uses fail-closed booleanFlag');

for (const check of checks) {
  console.log(`  ${check.ok ? 'PASS' : 'FAIL'} ${check.label}`);
}

if (failures.length) {
  console.error(`\nFail-closed guard failed: ${failures.length} problem(s).`);
  process.exit(1);
}
console.log('\nFail-closed guard passed: shipped templates stay paused until sign-off.');
