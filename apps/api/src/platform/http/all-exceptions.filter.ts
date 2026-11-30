import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ApiErrorBody } from '@gym-saas/types';

type RequestWithId = Request & { requestId?: string };

export const defaultErrorCode = (status: number): string => {
  const codes: Record<number, string> = {
    400: 'VALIDATION_ERROR',
    401: 'UNAUTHENTICATED',
    403: 'PERMISSION_DENIED',
    404: 'NOT_FOUND',
    423: 'ACCOUNT_LOCKED',
    409: 'CONFLICT',
    422: 'BUSINESS_RULE_FAILED',
    429: 'RATE_LIMITED',
    503: 'SERVICE_UNAVAILABLE',
  };
  return codes[status] ?? 'INTERNAL_ERROR';
};

const flattenMessage = (value: unknown): string => {
  if (Array.isArray(value)) return value.map((item) => String(item)).join('; ');
  return typeof value === 'string' ? value : 'Request failed';
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<RequestWithId>();
    const requestId = request.requestId ?? 'unknown';

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Unexpected error';
    let code = 'INTERNAL_ERROR';
    let details: Record<string, unknown> | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      code = defaultErrorCode(status);
      const body = exception.getResponse();
      if (typeof body === 'string') {
        message = body;
      } else if (body !== null && typeof body === 'object') {
        const object = body as Record<string, unknown>;
        message = flattenMessage(object.message ?? object.error ?? 'Request failed');
        if (typeof object.code === 'string' && object.code.length > 0) code = object.code;
        if (object.details !== undefined && typeof object.details === 'object') {
          details = object.details as Record<string, unknown>;
        }
      }
    } else {
      this.logger.error(
        requestId,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }

    const payload: ApiErrorBody = {
      error: {
        code,
        message,
        ...(details === undefined ? {} : { details }),
        requestId,
      },
    };
    response.status(status).json(payload);
  }
}
