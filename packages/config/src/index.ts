import { z } from 'zod';

const nonEmpty = z.string().min(1);
const optionalSecret = z.preprocess(
  (value) => (value === '' || value === undefined ? undefined : value),
  z.string().min(1).optional(),
);
/** Boolean env flags must fail closed: only explicit true/1 enables a feature. */
const booleanFlag = z
  .enum(['true', 'false', '1', '0'])
  .default('false')
  .transform((value) => value === 'true' || value === '1');

/** Fail-fast configuration contract. Every app parses this at boot. */
export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  DATABASE_URL: nonEmpty,
  APP_DATABASE_URL: nonEmpty,
  PLATFORM_DATABASE_URL: nonEmpty,
  REDIS_URL: nonEmpty,
  API_BASE_URL: nonEmpty,
  WEB_BASE_URL: nonEmpty,
  /** Member PWA origin; allowed to send same-origin cookies through its BFF. */
  MEMBER_WEB_BASE_URL: nonEmpty.default('http://localhost:3100'),
  SMTP_URL: nonEmpty.default('smtp://localhost:1025'),
  MAIL_FROM: z.string().email().default('no-reply@example.invalid'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  APP_COOKIE_DOMAIN: nonEmpty.default('localhost'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  SESSION_SECRET: z.string().min(16),
  ENCRYPTION_MASTER_KEY: z.string().min(16),
  /** Platform Razorpay account. Per-org credentials are reserved, not in use. */
  RAZORPAY_KEY_ID: optionalSecret,
  RAZORPAY_KEY_SECRET: optionalSecret,
  RAZORPAY_WEBHOOK_SECRET: optionalSecret,
  /** Meta app secret signs X-Hub-Signature-256; webhook fails closed without it. */
  META_APP_SECRET: optionalSecret,
  META_WEBHOOK_VERIFY_TOKEN: optionalSecret,
  WHATSAPP_API_BASE_URL: nonEmpty.default('https://graph.facebook.com/v21.0'),
  /** `mock` is the local default; production must explicitly opt into `live`. */
  WHATSAPP_PROVIDER_MODE: z.enum(['mock', 'live']).default('mock'),
  /** Password sign-in stays paused until production readiness is explicitly signed off. */
  AUTH_PASSWORD_LOGIN_ENABLED: booleanFlag,
  /** Email OTP is the primary second factor. Absent secret derives one from SESSION_SECRET. */
  OTP_SECRET: optionalSecret,
  OTP_TTL_SECONDS: z.coerce.number().int().min(1).max(3600).default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
  /** Optional WhatsApp OTP via Meta Cloud API. Missing credentials fail closed. */
  WHATSAPP_AUTH_TEMPLATE_NAME: optionalSecret,
  WHATSAPP_ACCESS_TOKEN: optionalSecret,
  WHATSAPP_PHONE_NUMBER_ID: optionalSecret,
  /** Optional Google sign-in. Missing credentials fail closed. */
  GOOGLE_CLIENT_ID: optionalSecret,
  GOOGLE_CLIENT_SECRET: optionalSecret,
  GOOGLE_REDIRECT_URI: optionalSecret,
  /** Member portal check-in QR lifetime. Short by default; smokes may shorten it further. */
  MEMBER_QR_TTL_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
  /** Signed provider-to-app email events; webhook fails closed without it. */
  EMAIL_WEBHOOK_SECRET: optionalSecret,
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'root'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}

export const isProduction = (config: AppConfig): boolean => config.NODE_ENV === 'production';
