import { Injectable } from '@nestjs/common';

/**
 * Prometheus text exposition content type. The metrics route is raw (not
 * wrapped in the API envelope), so the content type must be exact.
 */
export const METRICS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';

/**
 * `prom-client` is not a dependency of this API. To avoid adding a runtime
 * package we keep a deliberately small, aggregate-only in-memory registry.
 * It stores counters and gauges keyed by low-cardinality labels; it never
 * stores request bodies, headers, secrets or tenant identifiers.
 */
const MAX_SERIES_PER_METRIC = 500;
const MAX_LABEL_VALUE_LENGTH = 128;
const METRIC_NAME_PATTERN = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
const LABEL_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

type Labels = Record<string, string>;
type MetricType = 'counter' | 'gauge';
interface Series {
  labels: Labels;
  value: number;
}
interface Family {
  help: string;
  type: MetricType;
  series: Map<string, Series>;
}

const escapeLabelValue = (value: string): string =>
  value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');

const safeLabelValue = (value: string, fallback: string): string => {
  const cleaned = value.replace(/[\r\n\t]/g, ' ').trim().slice(0, MAX_LABEL_VALUE_LENGTH);
  return cleaned.length > 0 ? cleaned : fallback;
};

const seriesKey = (labels: Labels): string =>
  Object.keys(labels)
    .sort()
    .map((name) => `${name}="${escapeLabelValue(labels[name] ?? '')}"`)
    .join(',');

const formatLabels = (labels: Labels): string => {
  const body = seriesKey(labels);
  return body.length > 0 ? `{${body}}` : '';
};

const formatValue = (value: number): string =>
  Number.isFinite(value) ? String(value) : '0';

@Injectable()
export class MetricsService {
  private readonly families = new Map<string, Family>();

  constructor() {
    this.register('process_uptime_seconds', 'Process uptime in seconds.', 'gauge');
    this.register(
      'process_info',
      'Process metadata. Always 1; labels describe the running Node process.',
      'gauge',
    );
    this.register('http_requests_total', 'Total HTTP requests handled by the API.', 'counter');
    this.register(
      'http_errors_total',
      'Total HTTP responses with a 4xx or 5xx status, grouped by status class.',
      'counter',
    );
    this.register('http_requests_in_flight', 'HTTP requests currently being handled.', 'gauge');
    this.register(
      'health_checks_total',
      'Health checks performed, grouped by dependency and result.',
      'counter',
    );
    this.register(
      'health_check_status',
      'Result of the most recent health check for a dependency (1 ok, 0 degraded).',
      'gauge',
    );
    this.register(
      'metrics_series_dropped_total',
      'Series rejected because the in-memory registry series limit was reached.',
      'counter',
    );
  }

  /** Sets or replaces a gauge value. */
  setGauge(name: string, value: number, labels: Labels = {}): void {
    const family = this.family(name);
    if (family.type !== 'gauge') {
      throw new Error(`Metric ${name} is a ${family.type}, not a gauge`);
    }
    this.write(family, labels, value);
  }

  /** Adjusts a gauge by a delta (used for the in-flight request gauge). */
  addGauge(name: string, delta: number, labels: Labels = {}): void {
    const family = this.family(name);
    if (family.type !== 'gauge') {
      throw new Error(`Metric ${name} is a ${family.type}, not a gauge`);
    }
    const key = seriesKey(this.sanitizeLabels(labels));
    const existing = family.series.get(key);
    this.write(family, labels, (existing?.value ?? 0) + delta);
  }

  /** Increments a counter. Counter values are aggregate only. */
  incrementCounter(name: string, labels: Labels = {}, value = 1): void {
    const family = this.family(name);
    if (family.type !== 'counter') {
      throw new Error(`Metric ${name} is a ${family.type}, not a counter`);
    }
    const key = seriesKey(this.sanitizeLabels(labels));
    this.write(family, labels, (family.series.get(key)?.value ?? 0) + value);
  }

  /** Records one completed HTTP request using low-cardinality labels. */
  recordHttpRequest(method: string, route: string, status: number): void {
    const safeMethod = safeLabelValue(method.toUpperCase(), 'UNKNOWN');
    const safeRoute = safeLabelValue(route, 'unmatched');
    const safeStatus = Number.isFinite(status) ? String(Math.trunc(status)) : '500';
    this.incrementCounter('http_requests_total', {
      method: safeMethod,
      route: safeRoute,
      status: safeStatus,
    });
    if (status >= 400 && status < 600) {
      this.incrementCounter('http_errors_total', {
        status_class: `${Math.floor(status / 100)}xx`,
      });
    }
  }

  /** Records an aggregate health result; `ok` maps to 1, anything else to 0. */
  recordHealthCheck(dependency: string, ok: boolean): void {
    const safeDependency = safeLabelValue(dependency, 'unknown');
    const status = ok ? 'ok' : 'degraded';
    this.incrementCounter('health_checks_total', { dependency: safeDependency, status });
    this.setGauge('health_check_status', ok ? 1 : 0, { dependency: safeDependency });
  }

  incrementInFlight(): void {
    this.addGauge('http_requests_in_flight', 1);
  }

  decrementInFlight(): void {
    this.addGauge('http_requests_in_flight', -1);
  }

  /** Renders a Prometheus text exposition body ending with a newline. */
  render(): string {
    this.setGauge('process_uptime_seconds', process.uptime());
    this.setGauge('process_info', 1, {
      node_version: process.version,
      platform: process.platform,
      arch: process.arch,
    });

    const lines: string[] = [];
    const names = [...this.families.keys()].sort((a, b) => a.localeCompare(b));
    for (const name of names) {
      const family = this.families.get(name);
      if (!family) continue;
      lines.push(`# HELP ${name} ${family.help}`);
      lines.push(`# TYPE ${name} ${family.type}`);
      const series = [...family.series.values()].sort((a, b) =>
        seriesKey(a.labels).localeCompare(seriesKey(b.labels)),
      );
      for (const item of series) {
        lines.push(`${name}${formatLabels(item.labels)} ${formatValue(item.value)}`);
      }
    }
    return `${lines.join('\n')}\n`;
  }

  private register(name: string, help: string, type: MetricType): void {
    if (!METRIC_NAME_PATTERN.test(name)) throw new Error(`Invalid metric name: ${name}`);
    this.families.set(name, { help, type, series: new Map() });
  }

  private family(name: string): Family {
    const family = this.families.get(name);
    if (!family) throw new Error(`Unknown metric: ${name}`);
    return family;
  }

  private sanitizeLabels(labels: Labels): Labels {
    const sanitized: Labels = {};
    for (const [name, value] of Object.entries(labels)) {
      if (!LABEL_NAME_PATTERN.test(name)) {
        throw new Error(`Invalid label name: ${name}`);
      }
      sanitized[name] = safeLabelValue(value, 'unknown');
    }
    return sanitized;
  }

  private write(family: Family, labels: Labels, value: number): void {
    const sanitized = this.sanitizeLabels(labels);
    const key = seriesKey(sanitized);
    const existing = family.series.get(key);
    if (!existing && family.series.size >= MAX_SERIES_PER_METRIC) {
      this.incrementCounter('metrics_series_dropped_total');
      return;
    }
    family.series.set(key, { labels: sanitized, value });
  }
}
