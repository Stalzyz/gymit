import { NotFoundException, type CallHandler, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import { lastValueFrom, of, throwError } from 'rxjs';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  PUBLIC_KEY,
} from '../access-control/access-control.decorators';
import { RAW_RESPONSE_KEY } from '../http/raw-response.decorator';
import { MetricsController } from './metrics.controller';
import { MetricsInterceptor, normalizeRoute } from './metrics.interceptor';
import { MetricsModule } from './metrics.module';
import { MetricsService } from './metrics.service';

describe('MetricsService', () => {
  it('renders aggregate process, HTTP and health metrics in Prometheus format', () => {
    const metrics = new MetricsService();
    metrics.recordHttpRequest('get', '/api/v1/members/:id', 200);
    metrics.recordHttpRequest('GET', '/api/v1/members/:id', 404);
    metrics.recordHttpRequest('post', '/api/v1/auth/login', 500);
    metrics.incrementInFlight();
    metrics.recordHealthCheck('database', true);
    metrics.recordHealthCheck('redis', false);

    const text = metrics.render();

    expect(text).toContain('# HELP process_uptime_seconds Process uptime in seconds.');
    expect(text).toContain('# TYPE process_uptime_seconds gauge');
    expect(text).toMatch(/process_uptime_seconds \d+(\.\d+)?\n/);
    expect(text).toContain('process_info{');
    expect(text).toContain('node_version="v');
    expect(text).toContain('# TYPE http_requests_total counter');
    expect(text).toContain(
      'http_requests_total{method="GET",route="/api/v1/members/:id",status="200"} 1',
    );
    expect(text).toContain(
      'http_requests_total{method="GET",route="/api/v1/members/:id",status="404"} 1',
    );
    expect(text).toContain(
      'http_requests_total{method="POST",route="/api/v1/auth/login",status="500"} 1',
    );
    expect(text).toContain('# TYPE http_errors_total counter');
    expect(text).toContain('http_errors_total{status_class="4xx"} 1');
    expect(text).toContain('http_errors_total{status_class="5xx"} 1');
    expect(text).toContain('http_requests_in_flight 1');
    expect(text).toContain('health_checks_total{dependency="database",status="ok"} 1');
    expect(text).toContain('health_checks_total{dependency="redis",status="degraded"} 1');
    expect(text).toContain('health_check_status{dependency="database"} 1');
    expect(text).toContain('health_check_status{dependency="redis"} 0');
    expect(text.endsWith('\n')).toBe(true);
  });

  it('escapes label values and never accepts request bodies or URLs', () => {
    const metrics = new MetricsService();
    metrics.recordHttpRequest('GET', '/api/v1/foo"bar', 200);

    const text = metrics.render();

    expect(text).toContain('route="/api/v1/foo\\"bar"');
    expect(text).not.toContain('token=secret');
    expect(text).not.toContain('password');
  });

  it('drops excess series instead of growing without bound', () => {
    const metrics = new MetricsService();
    for (let index = 0; index < 600; index += 1) {
      metrics.recordHttpRequest('GET', `/api/v1/route-${index}`, 200);
    }

    const text = metrics.render();
    const samples = text.match(/^http_requests_total\{/gm) ?? [];

    expect(samples.length).toBeLessThanOrEqual(500);
    expect(text).toContain('metrics_series_dropped_total 100');
  });
});

describe('normalizeRoute', () => {
  it('uses the matched route template instead of the raw URL', () => {
    const request = {
      route: { path: '/api/v1/members/:id' },
      originalUrl: '/api/v1/members/tenant-secret-123?token=secret',
    } as unknown as Request;

    expect(normalizeRoute(request)).toBe('/api/v1/members/:id');
  });

  it('uses a fixed label when no route matched', () => {
    const request = {
      originalUrl: '/api/v1/members/tenant-secret-123',
    } as unknown as Request;

    expect(normalizeRoute(request)).toBe('unmatched');
  });
});

describe('MetricsInterceptor', () => {
  const contextFor = (route: string): ExecutionContext => {
    const request = { method: 'GET', route: { path: route }, originalUrl: route };
    const response = { statusCode: 200 };
    return {
      getType: () => 'http',
      switchToHttp: () => ({ getRequest: () => request, getResponse: () => response }),
    } as unknown as ExecutionContext;
  };

  it('records successful requests, health checks and in-flight cleanup', async () => {
    const metrics = new MetricsService();
    const interceptor = new MetricsInterceptor(metrics);
    const handler: CallHandler = {
      handle: () => of({ data: { status: 'ok', checks: { database: { ok: true } } } }),
    };

    await lastValueFrom(interceptor.intercept(contextFor('/health'), handler));
    const text = metrics.render();

    expect(text).toContain(
      'http_requests_total{method="GET",route="/health",status="200"} 1',
    );
    expect(text).toContain('health_checks_total{dependency="overall",status="ok"} 1');
    expect(text).toContain('health_checks_total{dependency="database",status="ok"} 1');
    expect(text).toContain('http_requests_in_flight 0');
  });

  it('records the exception status without leaving a request in flight', async () => {
    const metrics = new MetricsService();
    const interceptor = new MetricsInterceptor(metrics);
    const handler: CallHandler = { handle: () => throwError(() => new NotFoundException()) };

    await expect(
      lastValueFrom(interceptor.intercept(contextFor('/api/v1/members/:id'), handler)),
    ).rejects.toBeInstanceOf(NotFoundException);
    const text = metrics.render();

    expect(text).toContain(
      'http_requests_total{method="GET",route="/api/v1/members/:id",status="404"} 1',
    );
    expect(text).toContain('http_errors_total{status_class="4xx"} 1');
    expect(text).toContain('http_requests_in_flight 0');
  });
});

describe('MetricsController', () => {
  it('returns the raw Prometheus text body', () => {
    const controller = new MetricsController(new MetricsService());
    const body = controller.getMetrics();

    expect(body).toContain('# HELP http_requests_total');
    expect(body).not.toContain('"data":');
    expect(body.endsWith('\n')).toBe(true);
  });

  it('is explicitly public and bypasses the response envelope', () => {
    const reflector = new Reflector();
    const handler = MetricsController.prototype.getMetrics;

    expect(reflector.get(PUBLIC_KEY, handler)).toBe(true);
    expect(reflector.get(RAW_RESPONSE_KEY, handler)).toBe(true);
  });
});

describe('GET /metrics', () => {
  it('serves raw Prometheus text outside the /api/v1 prefix', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [MetricsModule] }).compile();
    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1', { exclude: ['metrics'] });
    await app.init();

    try {
      const response = await request(app.getHttpServer()).get('/metrics');
      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain('text/plain');
      expect(response.text).toContain('# HELP process_uptime_seconds');
      expect(response.text).toContain('# TYPE http_requests_total counter');
      expect(response.text).not.toContain('"data"');
    } finally {
      await app.close();
    }
  });
});
