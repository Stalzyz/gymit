#!/usr/bin/env node
// Bounded HTTP load test for Phase 9. Uses only Node 22 built-ins (no new dependencies).
//
// Usage:
//   node scripts/load-test.mjs --url http://127.0.0.1:3001 --duration 1 --concurrency 2 --path /health --rps 10
//   pnpm load:test -- --url http://127.0.0.1:3001 --duration 30 --concurrency 20 --path /health
//   node scripts/load-test.mjs --url http://127.0.0.1:8080 --path /health --expect-status 2xx --max-error-rate 0.01
//
// Point it at the local API (default http://127.0.0.1:3001, /health) or at Nginx in
// front of it (for example --url http://127.0.0.1:8080, the host/port your compose
// file publishes). --url may include a base path (e.g. http://host/api); --path is
// appended to it. This tool never starts servers; something must already be listening.
//
// Options:
//   --url BASE           Base URL (default: http://127.0.0.1:3001, also LOAD_TEST_URL/API_BASE_URL)
//   --duration SECONDS   Test length in seconds (default: 10)
//   --concurrency N      Max simultaneous in-flight requests (default: 10)
//   --path PATH          Request path appended to --url (default: /health)
//   --rps N              Target requests/second across all workers (default: 0 = unlimited)
//   --expect-status SPEC Assert status codes: 200, 2xx, 200-299, comma-separated (default: none)
//   --max-error-rate N   Fail if error ratio exceeds N, 0..1 (default: 0.01)
//   --help               Show this help
//
// Exit codes: 0 = pass, 1 = assertion failure / excessive errors, 2 = invalid arguments.

import { performance } from 'node:perf_hooks';

const HELP = `Usage: node scripts/load-test.mjs [options]

Options:
  --url BASE           Base URL (default: http://127.0.0.1:3001)
  --duration SECONDS   Test length in seconds (default: 10)
  --concurrency N      Max simultaneous in-flight requests (default: 10)
  --path PATH          Request path appended to --url (default: /health)
  --rps N              Target requests/second across all workers (0 = unlimited)
  --expect-status SPEC Assert statuses: 200, 2xx, 200-299, comma-separated
  --max-error-rate N   Fail if error ratio exceeds N (default: 0.01)
  --help               Show this help
`;

const REQUEST_TIMEOUT_MS = 5_000;
const MAX_SAMPLES = 8;

function failUsage(message) {
  console.error(`load-test: ${message}`);
  console.error(HELP);
  process.exit(2);
}

function parseArgs(argv) {
  const values = {
    url: process.env.LOAD_TEST_URL ?? process.env.API_BASE_URL ?? 'http://127.0.0.1:3001',
    duration: '10',
    concurrency: '10',
    path: '/health',
    rps: '0',
    expectStatus: '',
    maxErrorRate: '0.01',
    help: false,
  };
  const aliases = {
    '--url': 'url',
    '--duration': 'duration',
    '--concurrency': 'concurrency',
    '--path': 'path',
    '--rps': 'rps',
    '--expect-status': 'expectStatus',
    '--max-error-rate': 'maxErrorRate',
    '--help': 'help',
    '-h': 'help',
  };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const key = aliases[flag];
    if (!key) failUsage(`unknown argument: ${flag}`);
    if (key === 'help') {
      values.help = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith('--')) failUsage(`${flag} requires a value`);
    values[key] = value;
    i += 1;
  }
  if (values.help) return { help: true };

  const duration = Number(values.duration);
  const concurrency = Number(values.concurrency);
  const rps = Number(values.rps);
  const maxErrorRate = Number(values.maxErrorRate);
  if (!Number.isFinite(duration) || duration <= 0) failUsage('--duration must be a positive number of seconds');
  if (!Number.isInteger(concurrency) || concurrency < 1) failUsage('--concurrency must be a positive integer');
  if (!Number.isFinite(rps) || rps < 0) failUsage('--rps must be a non-negative number');
  if (!Number.isFinite(maxErrorRate) || maxErrorRate < 0 || maxErrorRate > 1) {
    failUsage('--max-error-rate must be between 0 and 1');
  }

  let target;
  try {
    target = buildTargetUrl(values.url, values.path);
  } catch (error) {
    failUsage(`invalid --url/--path: ${error.message}`);
  }
  const expectStatus = parseStatusMatcher(values.expectStatus);
  return { duration, concurrency, rps, maxErrorRate, target, expectStatus };
}

function buildTargetUrl(base, path) {
  const url = new URL(base);
  if (!url.hostname) throw new Error('missing hostname');
  const suffix = path.startsWith('/') ? path : `/${path}`;
  const [pathname, query] = suffix.split('?');
  const basePath = url.pathname.replace(/\/+$/, '');
  url.pathname = `${basePath}${pathname}`;
  if (query !== undefined) url.search = query;
  return url.toString();
}

function parseStatusMatcher(spec) {
  const tokens = spec.split(',').map((token) => token.trim()).filter(Boolean);
  if (tokens.length === 0) return null;
  const tests = tokens.map((token) => {
    if (/^\d{3}$/.test(token)) {
      const expected = Number(token);
      return (status) => status === expected;
    }
    const range = token.match(/^(\d{3})-(\d{3})$/);
    if (range) {
      const low = Number(range[1]);
      const high = Number(range[2]);
      if (low <= high) return (status) => status >= low && status <= high;
    }
    const family = token.match(/^([1-5])xx$/i);
    if (family) {
      const hundreds = Number(family[1]);
      return (status) => Math.floor(status / 100) === hundreds;
    }
    throw new Error(`invalid status spec "${token}" (use 200, 2xx or 200-299)`);
  });
  return { label: spec, matches: (status) => tests.some((test) => test(status)) };
}

function percentile(sorted, fraction) {
  if (sorted.length === 0) return 0;
  const rank = Math.max(1, Math.ceil(fraction * sorted.length));
  return sorted[Math.min(rank - 1, sorted.length - 1)];
}

function delay(ms, signal) {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}

async function runLoad({ duration, concurrency, rps, target, expectStatus }) {
  const durationMs = duration * 1_000;
  const deadline = Date.now() + durationMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), durationMs);

  const latencies = [];
  const samples = [];
  const stats = {
    requests: 0,
    successes: 0,
    clientErrors: 0,
    serverErrors: 0,
    networkErrors: 0,
    assertionFailures: 0,
  };
  const addSample = (sample) => {
    if (samples.length < MAX_SAMPLES) samples.push(sample);
  };

  const intervalMs = rps > 0 ? 1_000 / rps : 0;
  let nextSlot = performance.now();
  let pacing = Promise.resolve();
  const takeSlot = () => {
    if (intervalMs === 0) return Promise.resolve();
    pacing = pacing.then(async () => {
      const now = performance.now();
      await delay(Math.max(0, nextSlot - now), controller.signal);
      nextSlot = Math.max(nextSlot, performance.now()) + intervalMs;
    });
    return pacing;
  };

  const started = performance.now();
  const workers = Array.from({ length: concurrency }, async () => {
    while (!controller.signal.aborted && Date.now() < deadline) {
      await takeSlot();
      if (controller.signal.aborted || Date.now() >= deadline) break;
      const startTime = performance.now();
      try {
        const response = await fetch(target, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
          headers: { 'user-agent': 'gymit-load-test/1.0' },
        });
        await response.arrayBuffer();
        const latencyMs = performance.now() - startTime;
        const status = response.status;
        stats.requests += 1;
        latencies.push(latencyMs);
        if (status >= 400 && status < 500) stats.clientErrors += 1;
        if (status >= 500) stats.serverErrors += 1;
        const matched = expectStatus ? expectStatus.matches(status) : status < 400;
        if (matched) {
          stats.successes += 1;
        } else {
          if (expectStatus) stats.assertionFailures += 1;
          addSample({ kind: expectStatus ? 'status assertion failed' : 'http error', status });
        }
      } catch (error) {
        if (controller.signal.aborted) break;
        stats.requests += 1;
        stats.networkErrors += 1;
        addSample({
          kind: 'network error',
          message: error?.name === 'TimeoutError' ? `timeout after ${REQUEST_TIMEOUT_MS}ms` : String(error?.message ?? error),
        });
      }
    }
  });
  await Promise.all(workers);
  clearTimeout(timer);
  const elapsedMs = Math.max(performance.now() - started, 1);
  latencies.sort((a, b) => a - b);

  const errors = stats.requests - stats.successes;
  const errorRate = stats.requests === 0 ? 0 : errors / stats.requests;
  return {
    ...stats,
    elapsedSeconds: elapsedMs / 1_000,
    throughput: stats.requests / (elapsedMs / 1_000),
    errorRate,
    latencies: {
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
      p99: percentile(latencies, 0.99),
      max: latencies.length === 0 ? 0 : latencies[latencies.length - 1],
    },
    samples,
  };
}

function printSummary(options, result) {
  const pct = (value, total) => (total === 0 ? '0.0%' : `${((value / total) * 100).toFixed(1)}%`);
  const ms = (value) => `${value.toFixed(2)}ms`;
  console.log('\nLoad test summary');
  console.log(`  Target              ${options.target}`);
  console.log(`  Duration            ${options.duration}s requested, ${result.elapsedSeconds.toFixed(2)}s actual`);
  console.log(`  Concurrency         ${options.concurrency}`);
  console.log(`  Target RPS          ${options.rps || 'unlimited'}`);
  console.log(`  Expected status     ${options.expectStatus?.label ?? '2xx/3xx (default)'}`);
  console.log(`  Requests            ${result.requests}`);
  console.log(`  Successes           ${result.successes} (${pct(result.successes, result.requests)})`);
  console.log(`  4xx / 5xx           ${result.clientErrors} / ${result.serverErrors}`);
  console.log(`  Network errors      ${result.networkErrors}`);
  console.log(`  Assertion failures  ${result.assertionFailures}`);
  console.log(`  Latency             p50 ${ms(result.latencies.p50)}  p95 ${ms(result.latencies.p95)}  p99 ${ms(result.latencies.p99)}  max ${ms(result.latencies.max)}`);
  console.log(`  Throughput          ${result.throughput.toFixed(2)} req/s`);
  console.log(`  Error rate          ${(result.errorRate * 100).toFixed(2)}% (limit ${(options.maxErrorRate * 100).toFixed(2)}%)`);
  if (result.samples.length === 0) {
    console.log('  Error samples       none');
  } else {
    console.log('  Error samples:');
    for (const sample of result.samples) {
      console.log(`    - ${sample.kind}${sample.status === undefined ? '' : `: HTTP ${sample.status}`}${sample.message ? `: ${sample.message}` : ''}`);
    }
  }
}

const options = parseArgs(process.argv.slice(2));
if (options.help) {
  process.stdout.write(HELP);
} else {
  console.log(`Running load test: ${options.target} (${options.duration}s, concurrency ${options.concurrency}, rps ${options.rps || 'unlimited'})`);
  const result = await runLoad(options);
  printSummary(options, result);

  const reasons = [];
  if (result.assertionFailures > 0) {
    reasons.push(`${result.assertionFailures} status assertion failure(s) (expected ${options.expectStatus?.label})`);
  }
  if (result.errorRate > options.maxErrorRate) {
    reasons.push(`error rate ${(result.errorRate * 100).toFixed(2)}% exceeds ${(options.maxErrorRate * 100).toFixed(2)}%`);
  }
  if (result.requests === 0) reasons.push('no requests completed');
  if (reasons.length === 0) {
    console.log('RESULT: PASS');
  } else {
    console.error(`RESULT: FAIL — ${reasons.join('; ')}`);
    process.exitCode = 1;
  }
}
