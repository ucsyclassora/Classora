import { describe, expect, it } from 'vitest';
import { ok, err, appError } from '@/shared/contracts';
import {
  createGoogleDriveGateway,
  escapeDriveQueryValue,
  type AccessTokenProvider,
  type FetchLike,
} from './gateway/google';
import { UPLOAD_MARKER_KEY } from './types';

const bodyOf = (init: RequestInit | undefined): string =>
  typeof init?.body === 'string' ? init.body : '';
interface Call {
  url: string;
  init: RequestInit | undefined;
}
const json = (body: unknown, init: ResponseInit = {}): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
    ...init,
  });

function setup(
  handler: (call: Call, n: number) => Response | Promise<Response>,
  tokens?: Partial<AccessTokenProvider>,
) {
  const calls: Call[] = [];
  let invalidated = 0;
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return handler({ url, init }, calls.length);
  };
  const provider: AccessTokenProvider = {
    getAccessToken: () => Promise.resolve(ok('ACCESS-TOKEN-SECRET')),
    invalidate: () => void (invalidated += 1),
    ...tokens,
  };
  const gateway = createGoogleDriveGateway({
    fetch,
    tokens: provider,
    config: { rootFolderId: 'ROOT', appOrigin: 'https://app.example.test' },
    clock: () => new Date('2026-09-01T00:00:00.000Z'),
  });
  return { gateway, calls, invalidated: () => invalidated };
}

describe('GoogleDriveGateway', () => {
  it('opens a resumable session with the right metadata, marker and Origin', async () => {
    const { gateway, calls } = setup(
      () =>
        new Response(null, {
          status: 200,
          headers: { location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=abc' },
        }),
    );
    const r = await gateway.createResumableSession({
      objectName: 'cls_1',
      mimeType: 'application/pdf',
      sizeBytes: 1234,
      uploadMarker: 'marker-1',
    });
    expect(r.ok && r.value.sessionUri).toBe(
      'https://www.googleapis.com/upload/drive/v3/files?upload_id=abc',
    );
    const call = calls[0];
    expect(call?.url).toContain('uploadType=resumable');
    const headers = call?.init?.headers as Record<string, string>;
    expect(headers['X-Upload-Content-Length']).toBe('1234');
    expect(headers['X-Upload-Content-Type']).toBe('application/pdf');
    expect(headers.Origin).toBe('https://app.example.test');
    expect(headers.Authorization).toBe('Bearer ACCESS-TOKEN-SECRET');
    const body = JSON.parse(bodyOf(call?.init)) as {
      name: string;
      parents: string[];
      appProperties: Record<string, string>;
    };
    expect(body).toEqual({
      name: 'cls_1',
      parents: ['ROOT'],
      appProperties: { [UPLOAD_MARKER_KEY]: 'marker-1' },
    });
  });

  it('never hands the browser a non-Google upload URL', async () => {
    for (const location of [
      'https://evil.example.com/upload',
      'http://www.googleapis.com/x',
      'not a url',
    ]) {
      const { gateway } = setup(() => new Response(null, { status: 200, headers: { location } }));
      const r = await gateway.createResumableSession({
        objectName: 'a',
        mimeType: 'application/pdf',
        sizeBytes: 1,
        uploadMarker: 'm',
      });
      expect(r.ok).toBe(false);
    }
  });

  it('escapes the marker in the Drive query', async () => {
    expect(escapeDriveQueryValue("a'b\\c")).toBe("a\\'b\\\\c");
    const { gateway, calls } = setup(() =>
      json({
        files: [
          {
            id: 'f1',
            name: 'cls_1',
            size: '10',
            md5Checksum: 'abc',
            mimeType: 'application/pdf',
            parents: ['ROOT'],
            appProperties: { [UPLOAD_MARKER_KEY]: "x' or '1'='1" },
          },
        ],
      }),
    );
    const r = await gateway.findByUploadMarker("x' or '1'='1");
    expect(decodeURIComponent(calls[0]?.url ?? '')).toContain("value='x\\' or \\'1\\'=\\'1'");
    expect(r.ok && r.value[0]).toMatchObject({
      driveFileId: 'f1',
      sizeBytes: 10,
      md5: 'abc',
      trashed: false,
    });
  });

  it('retries once after a 401 with a fresh token, then maps a second 401 to a reconnect error', async () => {
    const a = setup((_c, n) =>
      n === 1 ? json({ error: {} }, { status: 401 }) : json({ id: 'f', name: 'n' }),
    );
    expect((await a.gateway.getObject('f')).ok).toBe(true);
    expect(a.invalidated()).toBe(1);
    const b = setup(() => json({ error: {} }, { status: 401 }));
    const r = await b.gateway.getObject('f');
    expect(!r.ok && r.error.message).toBe('drive.reauth_required');
  });

  it('maps provider failures to safe keys that never echo provider text, ids or tokens', async () => {
    const cases: [number, string | undefined, string, string][] = [
      [403, 'storageQuotaExceeded', 'UPSTREAM_ERROR', 'drive.storage_full'],
      [403, 'userRateLimitExceeded', 'RATE_LIMITED', 'drive.rate_limited'],
      [404, undefined, 'UPSTREAM_ERROR', 'drive.object_missing'],
      [429, undefined, 'RATE_LIMITED', 'drive.rate_limited'],
      [503, undefined, 'SERVICE_UNAVAILABLE', 'drive.unavailable'],
    ];
    for (const [status, reason, code, message] of cases) {
      const { gateway } = setup(() =>
        json(
          {
            error: {
              message: 'LEAK secret-file-id ACCESS-TOKEN-SECRET',
              errors: reason === undefined ? [] : [{ reason }],
            },
          },
          { status },
        ),
      );
      const r = await gateway.getObject('secret-file-id');
      expect(!r.ok && [r.error.code, r.error.message]).toEqual([code, message]);
      expect(JSON.stringify(r)).not.toMatch(/secret|LEAK|TOKEN/);
    }
  });

  it('turns a network exception into SERVICE_UNAVAILABLE', async () => {
    const { gateway } = setup(() => {
      throw new Error('boom ACCESS-TOKEN-SECRET');
    });
    const r = await gateway.getObject('x');
    expect(!r.ok && r.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(r)).not.toContain('boom');
  });

  it('propagates a token-provider failure without calling Drive', async () => {
    const { gateway, calls } = setup(() => json({}), {
      getAccessToken: () =>
        Promise.resolve(err(appError('SERVICE_UNAVAILABLE', 'drive.not_connected'))),
    });
    expect((await gateway.getObject('x')).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });

  it('streams ranges with a Range header and reads only the head for sniffing', async () => {
    const { gateway, calls } = setup(
      () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 206,
          headers: { 'content-length': '3', 'content-range': 'bytes 0-2/10' },
        }),
    );
    const s = await gateway.openStream('f', { start: 0, end: 2 });
    expect(s.ok && [s.value.status, s.value.contentLength, s.value.contentRange]).toEqual([
      206,
      3,
      'bytes 0-2/10',
    ]);
    expect((calls[0]?.init?.headers as Record<string, string>).Range).toBe('bytes=0-2');
    const h = await gateway.readHead('f', 99_999_999);
    expect(h.ok && h.value.byteLength).toBe(3);
    expect((calls[1]?.init?.headers as Record<string, string>).Range).toBe('bytes=0-65535');
  });

  it('trashes (never permanently deletes) and copies', async () => {
    const { gateway, calls } = setup((c) =>
      c.url.includes('/copy') ? json({ id: 'copy1', name: 'bk' }) : json({ id: 'f' }),
    );
    expect((await gateway.trashObject('f')).ok).toBe(true);
    expect(calls[0]?.init?.method).toBe('PATCH');
    expect(JSON.parse(bodyOf(calls[0]?.init))).toEqual({ trashed: true });
    expect(calls.some((c) => c.init?.method === 'DELETE')).toBe(false);
    const c = await gateway.copyObject('f', { objectName: 'bk', parentDriveId: 'BACKUP' });
    expect(c.ok && c.value.driveFileId).toBe('copy1');
    expect(JSON.parse(bodyOf(calls[1]?.init)).parents).toEqual(['BACKUP']);
  });
});
