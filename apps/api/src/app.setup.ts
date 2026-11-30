import { BadRequestException, ValidationPipe, type INestApplication } from '@nestjs/common';
import cookieParser from 'cookie-parser';
import type { ValidationError } from 'class-validator';
import { AuthGuard } from './platform/access-control/auth.guard';
import { CsrfGuard } from './platform/access-control/csrf.guard';
import { PasswordLoginGuard } from './platform/access-control/password-login.guard';
import { PlatformGuard } from './platform/access-control/platform.guard';
import {
  PermissionGuard,
  SubscriptionGuard,
  TenantGuard,
} from './platform/access-control/tenant.guard';
import { AppConfigService } from './platform/config/config.service';
import { AllExceptionsFilter } from './platform/http/all-exceptions.filter';
import { RequestIdInterceptor } from './platform/http/request-id.interceptor';
import { MetricsInterceptor } from './platform/metrics/metrics.interceptor';

const containsOrganizationId = (errors: ValidationError[]): boolean =>
  errors.some(
    (error) =>
      error.property === 'organizationId' || containsOrganizationId(error.children ?? []),
  );

const validationExceptionFactory = (errors: ValidationError[]): BadRequestException => {
  if (containsOrganizationId(errors)) {
    return new BadRequestException({
      code: 'ORGANIZATION_ID_NOT_ALLOWED',
      message: 'organizationId comes from the selected tenant and must not be sent in the request',
    });
  }
  return new BadRequestException(errors);
};

/**
 * The single source of truth for HTTP middleware and guard order. Tests import
 * this too, so they exercise the same authorization chain as production.
 */
export function configureApp(app: INestApplication): AppConfigService {
  const config = app.get(AppConfigService);

  app.use(cookieParser());
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'metrics'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }),
  );
  app.useGlobalInterceptors(app.get(RequestIdInterceptor), app.get(MetricsInterceptor));
  app.useGlobalFilters(app.get(AllExceptionsFilter));
  // Guard order is deliberate: password gate → auth → CSRF → tenant →
  // subscription → permission → platform. The gate runs first so a paused
  // password route never reaches credential verification.
  app.useGlobalGuards(
    app.get(PasswordLoginGuard),
    app.get(AuthGuard),
    app.get(CsrfGuard),
    app.get(TenantGuard),
    app.get(SubscriptionGuard),
    app.get(PermissionGuard),
    app.get(PlatformGuard),
  );
  return config;
}
