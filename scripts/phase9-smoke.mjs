// Live HTTP/ops smoke for Phase 9. Does not start servers or Docker services:
// live-only checks are SKIP when their dependency is absent. Config artifacts
// are repo files and are FAIL when missing.
// Usage: pnpm smoke:phase9 (loads .env via scripts/with-env.mjs).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { connect } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = process.env.API_BASE_URL ?? 'http://localhost:3001';
const METRICS_URL = process.env.METRICS_URL ?? `${BASE}/metrics`;
const TIMEOUT_MS = 2_000;

// Direct `node scripts/phase9-smoke.mjs` runs should see the same .env as pnpm.
const envFile = join(root, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = line.trim().match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (match?.[1] && process.env[match[1]] === undefined) {
      process.env[match[1]] = (match[2] ?? '').replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}

const results = [];
const record = (status, label, detail) => {
  if (!['PASS', 'FAIL', 'SKIP'].includes(status)) throw new Error(`bad status ${status}`);
  results.push({ status, label, detail });
  console.log(`  ${status.padEnd(4)} ${label}${detail ? ` — ${detail}` : ''}`);
};

const walk = (directory, predicate, remainingDepth = 5) => {
  if (remainingDepth < 0 || !existsSync(directory)) return [];
  const found = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (['node_modules', '.git', '.next', 'dist', 'coverage'].includes(entry.name)) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...walk(path, predicate, remainingDepth - 1));
    else if (entry.isFile() && predicate(path)) found.push(path);
  }
  return found;
};

const relative = (path) => path.replace(`${root}/`, '');

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function databaseReachable(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname || '127.0.0.1';
    const port = Number(parsed.port || 5432);
    return await new Promise((done) => {
      const socket = connect({ host, port });
      const finish = (ok) => {
        socket.destroy();
        done(ok);
      };
      socket.setTimeout(TIMEOUT_MS);
      socket.once('connect', () => finish(true));
      socket.once('timeout', () => finish(false));
      socket.once('error', () => finish(false));
    });
  } catch {
    return false;
  }
}

console.log(`Phase 9 live/ops smoke (API ${BASE})`);

// --- Live API checks -------------------------------------------------------
let apiUp = false;
try {
  const health = await fetchWithTimeout(`${BASE}/health`);
  apiUp = health.status > 0;
  const body = await health.json();
  const report = body?.data ?? body;
  const ok = health.status === 200 && report?.status === 'ok';
  record(ok ? 'PASS' : 'FAIL', 'GET /health', `HTTP ${health.status}, status=${report?.status ?? 'unknown'}`);
} catch (error) {
  record('SKIP', 'GET /health', `API not running at ${BASE} (${error?.name ?? 'unreachable'})`);
}

if (!apiUp) {
  record('SKIP', 'GET /metrics', 'no running API to scrape');
} else {
  try {
    const metrics = await fetchWithTimeout(METRICS_URL);
    const text = await metrics.text();
    const prometheus = /#\s*(HELP|TYPE)\s+\w+|^[\w:]+(\{[^}]*\})?\s+\d+(\.\d+)?/m.test(text);
    const ok = metrics.status === 200 && prometheus && text.trim().length > 0;
    record(ok ? 'PASS' : 'FAIL', 'GET /metrics', `HTTP ${metrics.status}, prometheus=${prometheus}`);
  } catch (error) {
    record('FAIL', 'GET /metrics', `API is up but scrape failed (${error?.message ?? 'error'})`);
  }
}

// --- Deployment artifact checks (read-only) --------------------------------
const nginxConfigs = walk(join(root, 'infrastructure'), (path) => /nginx.*\.conf$/i.test(path))
  .concat(walk(root, (path) => /(^|\/)nginx\.conf$/i.test(path)));
record(nginxConfigs.length > 0 ? 'PASS' : 'FAIL', 'Nginx config present',
  nginxConfigs.length > 0 ? relative(nginxConfigs[0]) : 'no nginx *.conf found');

const clamavConfigs = walk(join(root, 'infrastructure'), (path) =>
  /(^|\/)clamd\.conf$/i.test(path) || /(^|\/)clamav\.conf$/i.test(path));
const composePath = join(root, 'docker-compose.yml');
const compose = existsSync(composePath) ? readFileSync(composePath, 'utf8') : '';
const clamavService = /^\s{2}clamav\s*:/m.test(compose) || /^\s{2}clamav-[a-z]+\s*:/m.test(compose);
const clamavOk = clamavConfigs.length > 0 || clamavService;
record(clamavOk ? 'PASS' : 'FAIL', 'ClamAV service config present',
  clamavConfigs.length > 0 ? relative(clamavConfigs[0]) : clamavService ? 'docker-compose service' : 'no clamd.conf or clamav service found');

const grafanaProvisioning = walk(root, (path) =>
  /(^|\/)grafana[\\/]provisioning[\\/].+\.ya?ml$/i.test(path));
record(grafanaProvisioning.length > 0 ? 'PASS' : 'FAIL', 'Grafana provisioning present',
  grafanaProvisioning.length > 0 ? relative(grafanaProvisioning[0]) : 'no grafana/provisioning *.yml found');

// --- Database verification -------------------------------------------------
if (!(await databaseReachable(process.env.DATABASE_URL))) {
  record('SKIP', 'db:verify', 'database not reachable');
} else {
  const pnpm = spawnSync('corepack', ['pnpm', 'db:verify'], {
    cwd: root,
    env: process.env,
    encoding: 'utf8',
  });
  const output = `${pnpm.stdout ?? ''}${pnpm.stderr ?? ''}`.trim();
  if (pnpm.status === 0) {
    record('PASS', 'db:verify', 'tenant isolation SQL passed');
  } else {
    record('FAIL', 'db:verify', `exit=${pnpm.status ?? 'error'} ${output.split('\n').slice(-3).join(' | ')}`);
  }
}

const failed = results.filter((result) => result.status === 'FAIL');
const skipped = results.filter((result) => result.status === 'SKIP');
const passed = results.filter((result) => result.status === 'PASS');
console.log(
  `\nPhase 9 smoke summary: PASS ${passed.length}, FAIL ${failed.length}, SKIP ${skipped.length}`,
);
if (failed.length > 0) {
  console.log(`Failed checks: ${failed.map((result) => result.label).join(', ')}`);
  process.exitCode = 1;
}
