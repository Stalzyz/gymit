import { Injectable } from '@nestjs/common';
import { loadConfig, type AppConfig } from '@gym-saas/config';

/** Parsed once at boot. Invalid or missing configuration stops the process. */
@Injectable()
export class AppConfigService {
  readonly values: AppConfig;

  constructor() {
    this.values = loadConfig();
  }

  get port(): number {
    return this.values.PORT;
  }

  get isProduction(): boolean {
    return this.values.NODE_ENV === 'production';
  }

  get passwordLoginEnabled(): boolean {
    return this.values.AUTH_PASSWORD_LOGIN_ENABLED;
  }
}
