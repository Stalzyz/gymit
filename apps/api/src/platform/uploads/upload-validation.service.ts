import { BadRequestException, Injectable } from '@nestjs/common';

/** SECURITY.md §6: presigned uploads are capped at 10 MB. */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export interface UploadInput {
  data: Buffer;
  contentType?: string;
  filename?: string;
}

export interface ValidatedUpload {
  contentType: string;
  filename: string;
  size: number;
}

interface AllowedType {
  contentType: string;
  extensions: string[];
  hasMagicBytes(bytes: Buffer): boolean;
}

const startsWith = (bytes: Buffer, signature: readonly number[]): boolean =>
  bytes.length >= signature.length && signature.every((byte, index) => bytes[index] === byte);

const asciiAt = (bytes: Buffer, offset: number, text: string): boolean =>
  bytes.length >= offset + text.length && bytes.toString('ascii', offset, offset + text.length) === text;

/**
 * MIME type alone is client-controlled. Every accepted file must match the
 * magic bytes of its declared type, plus the filename extension when supplied.
 */
export const ALLOWED_UPLOAD_TYPES: readonly AllowedType[] = [
  {
    contentType: 'image/png',
    extensions: ['png'],
    hasMagicBytes: (bytes) => startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  },
  {
    contentType: 'image/jpeg',
    extensions: ['jpg', 'jpeg'],
    hasMagicBytes: (bytes) => startsWith(bytes, [0xff, 0xd8, 0xff]),
  },
  {
    contentType: 'image/webp',
    extensions: ['webp'],
    hasMagicBytes: (bytes) => asciiAt(bytes, 0, 'RIFF') && asciiAt(bytes, 8, 'WEBP'),
  },
  {
    contentType: 'application/pdf',
    extensions: ['pdf'],
    hasMagicBytes: (bytes) => asciiAt(bytes, 0, '%PDF-'),
  },
];

const safeFilename = (filename: string | undefined, extension: string): string => {
  const base = (filename ?? '')
    .split(/[\\/]/)
    .pop()
    ?.replace(/[^A-Za-z0-9._-]/g, '_');
  return base && base !== '.' && base !== '..' ? base : `upload.${extension}`;
};

const rejection = (code: string, message: string): BadRequestException =>
  new BadRequestException({ code, message });

@Injectable()
export class UploadValidationService {
  validate(input: UploadInput): ValidatedUpload {
    const bytes = input.data;
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
      throw rejection('UPLOAD_EMPTY', 'Upload must contain data');
    }
    // Size is checked before any parsing so an oversized body is cheap to reject.
    if (bytes.length > MAX_UPLOAD_BYTES) {
      throw rejection('UPLOAD_TOO_LARGE', 'Upload exceeds the 10 MB limit');
    }

    const contentType = (input.contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    const type = ALLOWED_UPLOAD_TYPES.find(
      (candidate) => candidate.contentType === contentType && candidate.hasMagicBytes(bytes),
    );
    if (!type) {
      throw rejection('UPLOAD_TYPE_NOT_ALLOWED', 'Upload type or content does not match the allowlist');
    }

    const filename = safeFilename(input.filename, type.extensions[0] ?? 'bin');
    const extension = filename.includes('.') ? filename.split('.').pop()?.toLowerCase() : undefined;
    if (extension && !type.extensions.includes(extension)) {
      throw rejection('UPLOAD_TYPE_NOT_ALLOWED', 'Upload filename extension does not match its content');
    }
    return { contentType: type.contentType, filename, size: bytes.length };
  }
}
