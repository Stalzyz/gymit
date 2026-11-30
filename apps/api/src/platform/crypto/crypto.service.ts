import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { AppConfigService } from '../config/config.service';

export interface SealedSecret {
  ciphertext: string;
  encryptedDek: string;
  nonce: string;
  authTag: string;
  keyVersion: number;
}

const IV_BYTES = 12;

/**
 * Envelope encryption for provider credentials. The master key is derived from
 * ENCRYPTION_MASTER_KEY, a fresh DEK is generated per record, and both the
 * payload and the wrapped DEK use AES-256-GCM. No plaintext secret is logged or
 * returned by an API DTO.
 */
@Injectable()
export class CryptoService {
  private readonly masterKey: Buffer;
  private readonly keyVersion = 1;

  constructor(config: AppConfigService) {
    this.masterKey = createHash('sha256').update(config.values.ENCRYPTION_MASTER_KEY).digest();
  }

  seal(plaintext: string): SealedSecret {
    const dek = randomBytes(32);
    const nonce = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', dek, nonce);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);

    const wrapNonce = randomBytes(IV_BYTES);
    const wrapCipher = createCipheriv('aes-256-gcm', this.masterKey, wrapNonce);
    const wrappedDek = Buffer.concat([
      wrapCipher.update(dek),
      wrapCipher.final(),
      wrapCipher.getAuthTag(),
    ]);

    return {
      ciphertext: ciphertext.toString('base64'),
      encryptedDek: Buffer.concat([wrapNonce, wrappedDek]).toString('base64'),
      nonce: nonce.toString('base64'),
      authTag: cipher.getAuthTag().toString('base64'),
      keyVersion: this.keyVersion,
    };
  }

  open(sealed: SealedSecret): string {
    const wrapped = Buffer.from(sealed.encryptedDek, 'base64');
    const wrapNonce = wrapped.subarray(0, IV_BYTES);
    const wrapBody = wrapped.subarray(IV_BYTES);
    const unwrapper = createDecipheriv('aes-256-gcm', this.masterKey, wrapNonce);
    unwrapper.setAuthTag(wrapBody.subarray(wrapBody.length - 16));
    const dek = Buffer.concat([
      unwrapper.update(wrapBody.subarray(0, wrapBody.length - 16)),
      unwrapper.final(),
    ]);

    const decipher = createDecipheriv('aes-256-gcm', dek, Buffer.from(sealed.nonce, 'base64'));
    decipher.setAuthTag(Buffer.from(sealed.authTag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(sealed.ciphertext, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  }
}
