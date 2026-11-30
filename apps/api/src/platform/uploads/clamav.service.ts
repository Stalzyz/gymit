import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { connect as netConnect } from 'node:net';

export type ScanVerdict = 'CLEAN' | 'INFECTED' | 'ERROR';

/** REST adapter endpoint used by local/dev scanners and the fetch-based tests. */
export const DEFAULT_CLAMAV_SCAN_URL = 'http://127.0.0.1:8080/v2/scan';
/** Production clamd sidecar endpoint (native INSTREAM protocol, no HTTP layer). */
export const DEFAULT_CLAMD_URL = 'tcp://127.0.0.1:3310';

interface ClamAvResponse {
  malware?: boolean;
  verdict?: string;
  status?: string;
}

const parseClamdVerdict = (response: string): ScanVerdict => {
  if (/\bFOUND\b/i.test(response)) return 'INFECTED';
  if (/\bOK\b/i.test(response)) return 'CLEAN';
  return 'ERROR';
};

/**
 * S5 malware scan hook. The presign flow must call `assertClean` on the exact
 * bytes that will be uploaded; a missing, errored or unhealthy scanner always
 * fails closed. `CLAMAV_URL=tcp://...` uses clamd INSTREAM as documented in
 * docs/runbooks/SECURITY_OPERATIONS.md; an http(s) URL uses a REST adapter.
 */
@Injectable()
export class ClamAvService {
  private readonly endpoint =
    process.env.CLAMAV_URL ?? process.env.CLAMAV_SCAN_URL ?? DEFAULT_CLAMD_URL;
  private readonly timeoutMs = Number(process.env.CLAMAV_SCAN_TIMEOUT_MS ?? '5000');

  async scan(data: Buffer, filename: string): Promise<ScanVerdict> {
    return this.endpoint.startsWith('tcp://')
      ? this.scanClamd(data)
      : this.scanHttp(data, filename);
  }

  async assertClean(data: Buffer, filename: string): Promise<void> {
    const verdict = await this.scan(data, filename);
    if (verdict === 'INFECTED') {
      throw new BadRequestException({
        code: 'UPLOAD_INFECTED',
        message: 'Upload was rejected by the malware scan',
      });
    }
    if (verdict !== 'CLEAN') {
      throw new ServiceUnavailableException({
        code: 'UPLOAD_SCAN_UNAVAILABLE',
        message: 'Malware scan is unavailable; upload was not presigned',
      });
    }
  }

  /** Native clamd protocol: zINSTREAM\0 + length-prefixed chunks + zero chunk. */
  private scanClamd(data: Buffer): Promise<ScanVerdict> {
    let target: URL;
    try {
      target = new URL(this.endpoint);
    } catch {
      return Promise.resolve('ERROR');
    }
    const timeout = Number.isFinite(this.timeoutMs) && this.timeoutMs > 0 ? this.timeoutMs : 5_000;

    return new Promise((resolve) => {
      const socket = netConnect({ host: target.hostname, port: Number(target.port || 3310) });
      let settled = false;
      let response = '';
      const finish = (verdict: ScanVerdict): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        resolve(verdict);
      };
      const timer = setTimeout(() => finish('ERROR'), timeout);

      socket.setEncoding('utf8');
      socket.on('connect', () => {
        try {
          const length = Buffer.alloc(4);
          length.writeUInt32BE(data.length, 0);
          socket.write(Buffer.concat([Buffer.from('zINSTREAM\0'), length, data, Buffer.alloc(4)]));
        } catch {
          finish('ERROR');
        }
      });
      socket.on('data', (chunk: string) => {
        response += chunk;
        const verdict = parseClamdVerdict(response);
        if (verdict !== 'ERROR') finish(verdict);
      });
      socket.on('end', () => finish(parseClamdVerdict(response)));
      socket.on('error', () => finish('ERROR'));
      socket.on('close', () => finish(parseClamdVerdict(response)));
    });
  }

  private async scanHttp(data: Buffer, filename: string): Promise<ScanVerdict> {
    const form = new FormData();
    form.append('file', new Blob([data]), filename || 'upload.bin');

    let response: Response;
    try {
      response = await fetch(this.endpoint, { method: 'POST', body: form });
    } catch {
      return 'ERROR';
    }
    if (!response.ok) return 'ERROR';

    const payload = await response.json().catch(() => undefined) as ClamAvResponse | undefined;
    if (!payload) return 'ERROR';
    const label = `${payload.verdict ?? ''} ${payload.status ?? ''}`.toUpperCase();
    if (payload.malware === true || /\b(INFECTED|FOUND)\b/.test(label)) return 'INFECTED';
    if (payload.malware === false || /\b(CLEAN|OK|PASSED)\b/.test(label)) return 'CLEAN';
    return 'ERROR';
  }
}
