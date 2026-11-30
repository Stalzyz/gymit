import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import {
  MAX_UPLOAD_BYTES,
  UploadValidationService,
} from './upload-validation.service';

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const errorCode = (error: unknown): string | undefined =>
  error instanceof BadRequestException
    ? (error.getResponse() as { code?: string }).code
    : undefined;

describe('UploadValidationService', () => {
  const service = new UploadValidationService();

  it('accepts a file whose magic bytes, MIME type and extension agree', () => {
    const data = Buffer.concat([PNG_MAGIC, Buffer.from('rest-of-image')]);
    expect(service.validate({ data, contentType: 'image/png', filename: 'member.png' })).toEqual({
      contentType: 'image/png',
      filename: 'member.png',
      size: data.length,
    });
  });

  it('rejects wrong magic bytes even when the declared MIME type is allowed', () => {
    const data = Buffer.from('this is not a png');
    expect(() => service.validate({ data, contentType: 'image/png', filename: 'member.png' })).toThrow(
      BadRequestException,
    );
    try {
      service.validate({ data, contentType: 'image/png', filename: 'member.png' });
      expect.unreachable('wrong magic bytes must be rejected');
    } catch (error) {
      expect(errorCode(error)).toBe('UPLOAD_TYPE_NOT_ALLOWED');
    }
  });

  it('rejects an extension that contradicts the content', () => {
    const data = Buffer.concat([PNG_MAGIC, Buffer.from('x')]);
    expect(() => service.validate({ data, contentType: 'image/png', filename: 'member.exe' })).toThrow(
      BadRequestException,
    );
  });

  it('rejects an oversized upload before inspecting its content', () => {
    const data = Buffer.alloc(MAX_UPLOAD_BYTES + 1);
    PNG_MAGIC.copy(data);
    try {
      service.validate({ data, contentType: 'image/png', filename: 'huge.png' });
      expect.unreachable('oversized upload must be rejected');
    } catch (error) {
      expect(errorCode(error)).toBe('UPLOAD_TOO_LARGE');
    }
  });

  it('accepts a file exactly at the size limit', () => {
    const data = Buffer.alloc(MAX_UPLOAD_BYTES);
    PNG_MAGIC.copy(data);
    expect(service.validate({ data, contentType: 'image/png', filename: 'limit.png' }).size).toBe(
      MAX_UPLOAD_BYTES,
    );
  });
});
