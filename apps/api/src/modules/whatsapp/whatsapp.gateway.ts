import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { AppConfigService } from '../../platform/config/config.service';

export interface WhatsAppSendInput {
  phoneNumberId: string;
  accessToken: string;
  recipient: string;
  templateName?: string;
  templateVariables?: Record<string, string>;
  language?: string;
  sessionText?: string;
}

export interface WhatsAppSendResult {
  providerMessageId: string;
  cost?: string;
}

export interface WhatsAppGateway {
  readonly mode: 'mock' | 'live';
  verify(input: Pick<WhatsAppSendInput, 'phoneNumberId' | 'accessToken'>): Promise<boolean>;
  send(input: WhatsAppSendInput): Promise<WhatsAppSendResult>;
}

/** Deterministic local adapter for tests. It never reports real delivery. */
@Injectable()
export class MockWhatsAppGateway implements WhatsAppGateway {
  readonly mode = 'mock' as const;
  readonly sent: WhatsAppSendInput[] = [];

  async verify(): Promise<boolean> {
    return true;
  }

  async send(input: WhatsAppSendInput): Promise<WhatsAppSendResult> {
    this.sent.push({ ...input, accessToken: '[redacted]' });
    return { providerMessageId: `mock_${this.sent.length.toString().padStart(12, '0')}` };
  }
}

/** Real Meta Cloud API adapter. No simulated success path exists here. */
@Injectable()
export class LiveWhatsAppGateway implements WhatsAppGateway {
  readonly mode = 'live' as const;
  private readonly logger = new Logger('LiveWhatsAppGateway');
  private readonly baseUrl: string;

  constructor(config: AppConfigService) {
    this.baseUrl = config.values.WHATSAPP_API_BASE_URL.replace(/\/$/, '');
  }

  async verify(input: Pick<WhatsAppSendInput, 'phoneNumberId' | 'accessToken'>): Promise<boolean> {
    const response = await this.request(input.phoneNumberId, input.accessToken, '');
    return response.ok;
  }

  async send(input: WhatsAppSendInput): Promise<WhatsAppSendResult> {
    const payload: Record<string, unknown> = {
      messaging_product: 'whatsapp',
      to: input.recipient,
      ...(input.templateName
        ? {
            type: 'template',
            template: {
              name: input.templateName,
              language: { code: input.language ?? 'en' },
              components: input.templateVariables
                ? [
                    {
                      type: 'body',
                      parameters: Object.values(input.templateVariables).map((text) => ({
                        type: 'text',
                        text,
                      })),
                    },
                  ]
                : undefined,
            },
          }
        : { type: 'text', text: { body: input.sessionText } }),
    };
    const response = await this.request(input.phoneNumberId, input.accessToken, '', {
      method: 'POST',
      body: JSON.stringify(payload),
      headers: { 'content-type': 'application/json' },
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      this.logger.warn(`WhatsApp provider rejected a message (${response.status})`);
      throw new ServiceUnavailableException({
        code: 'WHATSAPP_PROVIDER_ERROR',
        message: `WhatsApp provider returned ${response.status}`,
        detail,
      });
    }
    const body = (await response.json()) as {
      messages?: Array<{ id?: string }>;
      contacts?: Array<{ wa_id?: string }>;
    };
    const providerMessageId = body.messages?.[0]?.id;
    if (!providerMessageId) {
      throw new ServiceUnavailableException({
        code: 'WHATSAPP_PROVIDER_ERROR',
        message: 'WhatsApp provider response did not contain a message id',
      });
    }
    return { providerMessageId };
  }

  private async request(
    phoneNumberId: string,
    accessToken: string,
    suffix: string,
    init?: RequestInit,
  ): Promise<Response> {
    return fetch(`${this.baseUrl}/${encodeURIComponent(phoneNumberId)}${suffix}`, {
      ...init,
      headers: {
        authorization: `Bearer ${accessToken}`,
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(10_000),
    });
  }
}
