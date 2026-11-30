import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { finalize, tap, type Observable } from 'rxjs';
import { MetricsService } from './metrics.service';

const HEALTH_ROUTES = new Set(['/health', '/api/v1/health']);

/** Requests that do not match a Nest route get a fixed label, never the raw URL. */
export const normalizeRoute = (request: Request): string => {
  const path = request.route?.path;
  if (typeof path !== 'string' || path.length === 0) return 'unmatched';
  const withoutQuery = path.split('?', 1)[0] ?? path;
  return withoutQuery.replace(/\/+$/, '') || '/';
};

const statusFromError = (error: unknown): number => {
  if (error instanceof HttpException) return error.getStatus();
  if (error !== null && typeof error === 'object') {
    const candidate = error as { status?: unknown; statusCode?: unknown };
    for (const value of [candidate.status, candidate.statusCode]) {
      if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value);
    }
  }
  return 500;
};

interface HealthLike {
  status?: unknown;
  checks?: Record<string, { ok?: unknown }>;
}

/** Unwraps the standard API envelope without trusting arbitrary payload shapes. */
const healthReportFrom = (value: unknown): HealthLike | undefined => {
  const candidate =
    value !== null && typeof value === 'object' && 'data' in value
      ? (value as { data: unknown }).data
      : value;
  if (candidate === null || typeof candidate !== 'object') return undefined;
  const report = candidate as HealthLike;
  if (report.status !== 'ok' && report.status !== 'degraded') return undefined;
  if (report.checks === null || typeof report.checks !== 'object') return undefined;
  return report;
};

/**
 * Global HTTP instrumentation. The route label comes from Express's matched
 * route template (e.g. /api/v1/members/:id), so identifiers and query strings
 * never enter the metric labels.
 */
@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  constructor(private readonly metrics: MetricsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();

    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const method = typeof request.method === 'string' ? request.method.toUpperCase() : 'UNKNOWN';
    const route = normalizeRoute(request);

    let errorStatus: number | undefined;
    let result: unknown;
    this.metrics.incrementInFlight();

    return next.handle().pipe(
      tap({
        next: (value: unknown) => {
          result = value;
        },
        error: (error: unknown) => {
          errorStatus = statusFromError(error);
        },
      }),
      finalize(() => {
        this.metrics.decrementInFlight();
        const status = errorStatus ?? response.statusCode ?? 200;
        this.metrics.recordHttpRequest(method, route, status);
        if (errorStatus === undefined && HEALTH_ROUTES.has(route)) {
          this.recordHealth(result);
        }
      }),
    );
  }

  private recordHealth(value: unknown): void {
    const report = healthReportFrom(value);
    if (!report?.checks) return;
    this.metrics.recordHealthCheck('overall', report.status === 'ok');
    for (const [dependency, check] of Object.entries(report.checks)) {
      this.metrics.recordHealthCheck(dependency, check?.ok === true);
    }
  }
}
