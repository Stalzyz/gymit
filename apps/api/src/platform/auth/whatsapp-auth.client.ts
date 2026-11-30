import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { AppConfigService } from '../config/config.service';

/**
 * Platform-owned Meta Cloud API client for authentication codes only.
 * Tenant WhatsApp marketing accounts, credentials and templates are deliberately
 * not used here; missing platform credentials make this provider fail closed.
 */
@Injectable()
export class WhatsAppAuthClient {
  private readonly logger = new Logger('WhatsAppAuthClient');
  private readonly baseUrl: string;
  private readonly accessToken?: string;
  private readonly phoneNumberId?: string;
  private readonly templateName?: string;

  constructor(config: AppConfigService) {
    this.baseUrl = config.values.WHATSAPP_API_BASE_URL.replace(/\/+$/, '');
    this.accessToken = config.values.WHATSAPP_ACCESS_TOKEN;
    this.phoneNumberId = config.values.WHATSAPP_PHONE_NUMBER_ID;
    this.templateName = config.values.WHATSAPP_AUTH_TEMPLATE_NAME;
  }

  isConfigured(): boolean {
    return Boolean(this.accessToken && this.phoneNumberId && this.templateName);
  }

  async sendOtp(phone: string, code: string): Promise<void> {
    if (!this.isConfigured()) {
      throw new ServiceUnavailableException({
        code: 'PROVIDER_NOT_CONFIGURED',
        message: 'WhatsApp authentication is not configured',
      });
    }
    const to = normalizeWhatsappNumber(phone);
    if (!/^[0-9]{6}$/.test(code)) {
      throw new BadRequestException('Invalid one-time code');
    }

    const response = await fetch(`${this.baseUrl}/${encodeURIComponent(this.phoneNumberId!)}/messages`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${this.accessToken!}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: this.templateName!,
          language: { code: 'en' },
          // The approved authentication template must expose code and lifetime.
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: code },
                { type: 'text', text: '5' },
              ],
            },
          ],
        },
      }),
    });

    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      this.logger.warn(`WhatsApp auth provider rejected a request (${response.status})`);
      throw new ServiceUnavailableException({
        code: 'WHATSAPP_AUTH_PROVIDER_ERROR',
        message: `WhatsApp provider returned ${response.status}`,
        detail,
      });
    }
    const body = (await response.json()) as { messages?: Array<{ id?: string }> };
    if (!body.messages?.[0]?.id) {
      throw new ServiceUnavailableException({
        code: 'WHATSAPP_AUTH_PROVIDER_ERROR',
        message: 'WhatsApp provider response did not contain a message id',
      });
    }
    // No code, full token or full number in logs.
    this.logger.debug(`WhatsApp auth code accepted for ${maskWhatsappNumber(to)}`);
  }
}

/** Accepts + and digits only (8–15 digits) and returns canonical E.164. */
export function normalizeWhatsappNumber(input: string): string {
  const trimmed = input.trim();
  if (!/^\+?[0-9]+$/.test(trimmed)) {
    throw new BadRequestException('Invalid WhatsApp number');
  }
  const digits = trimmed.replace(/[^0-9]/g, '');
  if (digits.length < 8 || digits.length > 15) {
    throw new BadRequestException('Invalid WhatsApp number');
  }
  return `+${digits}`;
}

const maskWhatsappNumber = (value: string): string =>
  `${value.slice(0, 3)}${'*'.repeat(Math.max(0, value.length - 7))}${value.slice(-4)}`;
