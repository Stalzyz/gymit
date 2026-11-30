import { Injectable } from '@nestjs/common';
import { generateSecret, generateURI, verify } from 'otplib';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { AppConfigService } from '../config/config.service';
import { randomToken } from '../auth/auth.tokens';

@Injectable()
export class MfaService {
  private readonly key: Buffer;

  constructor(config: AppConfigService) {
    this.key = createHash('sha256').update(config.values.ENCRYPTION_MASTER_KEY).digest();
  }

  generateSecret(): string {
    return generateSecret();
  }

  provisioningUri(email: string, secret: string, issuer = 'GYMIT Platform'): string {
    return generateURI({ issuer, label: email, secret });
  }

  async verify(secret: string, code: string): Promise<boolean> {
    try {
      const result = await verify({
        secret,
        token: code.trim(),
        epochTolerance: 30,
      });
      return result.valid;
    } catch {
      return false;
    }
  }

  encrypt(secret: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
    return `v1:${iv.toString('base64url')}:${cipher.getAuthTag().toString('base64url')}:${ciphertext.toString('base64url')}`;
  }

  decrypt(payload: string): string {
    const [version, ivPart, tagPart, cipherPart] = payload.split(':');
    if (version !== 'v1' || !ivPart || !tagPart || !cipherPart) {
      throw new Error('Invalid MFA secret ciphertext');
    }
    const decipher = createDecipheriv('aes-256-gcm', this.key, Buffer.from(ivPart, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(cipherPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  generateRecoveryCodes(count = 10): string[] {
    return Array.from({ length: count }, () => randomToken(12));
  }

  hashRecoveryCode(code: string): string {
    return createHash('sha256').update(code.trim(), 'utf8').digest('hex');
  }
}
