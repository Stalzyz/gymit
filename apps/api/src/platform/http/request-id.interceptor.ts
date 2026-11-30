import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { map, type Observable } from 'rxjs';
import { RAW_RESPONSE_KEY } from './raw-response.decorator';

type RequestWithId = Request & { requestId?: string };

/** Every response uses the standard envelope and carries a request id. */
@Injectable()
export class RequestIdInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithId>();
    const response = http.getResponse<Response>();
    const requestId = request.header('x-request-id') ?? randomUUID();

    request.requestId = requestId;
    response.setHeader('X-Request-Id', requestId);

    if (
      this.reflector.getAllAndOverride<boolean>(RAW_RESPONSE_KEY, [
        context.getHandler(),
        context.getClass(),
      ])
    ) {
      return next.handle();
    }

    return next.handle().pipe(
      map((data: unknown) => {
        if (data !== null && typeof data === 'object' && 'data' in data) {
          const envelope = data as { data: unknown; meta?: Record<string, unknown> };
          return { data: envelope.data, meta: { ...envelope.meta, requestId } };
        }
        return { data, meta: { requestId } };
      }),
    );
  }
}
