import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClamAvService } from './clamav.service';

const DATA = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from('bytes'),
]);
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const previous = {
  url: process.env.CLAMAV_URL,
  scanUrl: process.env.CLAMAV_SCAN_URL,
};

const stubScan = (payload: unknown, ok = true) => {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    json: async () => payload,
  } as unknown as Response);
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const errorCode = (error: unknown): string | undefined => {
  if (error instanceof BadRequestException || error instanceof ServiceUnavailableException) {
    return (error.getResponse() as { code?: string }).code;
  }
  return undefined;
};

describe('ClamAvService scan hook', () => {
  beforeEach(() => {
    delete process.env.CLAMAV_URL;
    process.env.CLAMAV_SCAN_URL = 'http://127.0.0.1:8080/v2/scan';
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    if (previous.url === undefined) delete process.env.CLAMAV_URL;
    else process.env.CLAMAV_URL = previous.url;
    if (previous.scanUrl === undefined) delete process.env.CLAMAV_SCAN_URL;
    else process.env.CLAMAV_SCAN_URL = previous.scanUrl;
  });

  it('passes a clean REST verdict and sends the file bytes to the configured endpoint', async () => {
    const fetchMock = stubScan({ malware: false, verdict: 'CLEAN' });
    const service = new ClamAvService();

    await expect(service.assertClean(DATA, 'member.png')).resolves.toBeUndefined();
    expect(await service.scan(DATA, 'member.png')).toBe('CLEAN');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
  });

  it('rejects an INFECTED REST verdict before presign', async () => {
    stubScan({ malware: true, verdict: 'INFECTED' });
    const service = new ClamAvService();

    expect(await service.scan(DATA, 'member.png')).toBe('INFECTED');
    try {
      await service.assertClean(DATA, 'member.png');
      expect.unreachable('an infected upload must be rejected');
    } catch (error) {
      expect(errorCode(error)).toBe('UPLOAD_INFECTED');
    }
  });

  it('fails closed when the REST scanner is unavailable or returns an unknown verdict', async () => {
    stubScan({ malware: false }, false);
    expect(await new ClamAvService().scan(DATA, 'member.png')).toBe('ERROR');

    stubScan({ unexpected: true });
    const service = new ClamAvService();
    try {
      await service.assertClean(DATA, 'member.png');
      expect.unreachable('an unknown verdict must fail closed');
    } catch (error) {
      expect(errorCode(error)).toBe('UPLOAD_SCAN_UNAVAILABLE');
    }
  });

  it('uses clamd INSTREAM over tcp:// and rejects a FOUND verdict', async () => {
    // Local ephemeral socket stands in for the ClamAV sidecar; no service is started externally.
    const server = createServer((socket) => {
      socket.setEncoding('utf8');
      socket.on('data', (chunk: string) => {
        if (!chunk.includes('zINSTREAM')) return;
        socket.end(
          chunk.includes('EICAR')
            ? '1 stream: Eicar-Test-Signature FOUND\0'
            : '1 stream: OK\0',
        );
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const port = (server.address() as AddressInfo).port;
    process.env.CLAMAV_URL = `tcp://127.0.0.1:${port}`;
    delete process.env.CLAMAV_SCAN_URL;
    const service = new ClamAvService();

    try {
      expect(await service.scan(DATA, 'member.png')).toBe('CLEAN');
      try {
        await service.assertClean(Buffer.from(EICAR), 'eicar.txt');
        expect.unreachable('a FOUND verdict must be rejected');
      } catch (error) {
        expect(errorCode(error)).toBe('UPLOAD_INFECTED');
      }
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it('fails closed when the scanner request throws', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('scanner offline')));
    expect(await new ClamAvService().scan(DATA, 'member.png')).toBe('ERROR');
  });
});
