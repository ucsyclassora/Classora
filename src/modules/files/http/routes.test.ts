import { describe, expect, it } from 'vitest';
import { appError, err, ok, type AuthContext } from '@/shared/contracts';
import { parseIdempotencyKey, runIdempotent } from '@/platform/idempotency';
import { contentDisposition, parseRange } from './download-headers';
import { createFilesRoutes, type FilesRoutes } from './routes';
import { PDF_BYTES, createFilesKit, type FilesKit } from '../testing/kit';
import { createInMemoryIdempotencyStore } from '../testing/idempotency';

async function setup(): Promise<{
  k: FilesKit;
  routes: FilesRoutes;
  as: (ctx: AuthContext | null) => void;
}> {
  const k = await createFilesKit();
  let current: AuthContext | null = null;
  const routes = createFilesRoutes({
    authenticate: () =>
      Promise.resolve(
        current === null ? err(appError('UNAUTHENTICATED', 'auth.unauthenticated')) : ok(current),
      ),
    files: k.service,
    folders: k.folders,
    idempotency: {
      parseKey: parseIdempotencyKey,
      run: runIdempotent,
      store: createInMemoryIdempotencyStore(),
    },
  });
  return { k, routes, as: (c) => void (current = c) };
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}): Request =>
  new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const ctxOf = (id: string) => ({ params: Promise.resolve({ id, uploadId: id }) });
const initBody = {
  displayName: 'notes.pdf',
  mimeType: 'application/pdf',
  sizeBytes: PDF_BYTES.byteLength,
  purpose: 'note_attachment',
  sharing: 'class',
};

async function uploadVia(
  k: FilesKit,
  routes: FilesRoutes,
  bytes: Uint8Array = PDF_BYTES,
  body: Record<string, unknown> = initBody,
) {
  const res = await routes.initUpload(
    post(
      '/api/v1/files/uploads',
      { ...body, sizeBytes: bytes.byteLength },
      { 'idempotency-key': crypto.randomUUID() },
    ),
    { params: {} },
  );
  const json = (await res.json()) as {
    data: { fileId: string; uploadId: string; resumableUploadUrl: string };
  };
  k.drive.simulateUpload(json.data.resumableUploadUrl, bytes);
  const done = await routes.completeUpload(
    post(`/api/v1/files/uploads/${json.data.uploadId}/complete`, {}),
    ctxOf(json.data.uploadId),
  );
  return { json, done };
}

describe('F-1 initUpload route', () => {
  it('requires authentication and an Idempotency-Key, validates strictly', async () => {
    const { k, routes, as } = await setup();
    expect(
      (
        await routes.initUpload(post('/x', initBody, { 'idempotency-key': 'key-12345678' }), {
          params: {},
        })
      ).status,
    ).toBe(401);
    as(k.user());
    expect((await routes.initUpload(post('/x', initBody), { params: {} })).status).toBe(422);
    expect(
      (
        await routes.initUpload(
          post('/x', { ...initBody, extra: 1 }, { 'idempotency-key': 'key-12345678' }),
          { params: {} },
        )
      ).status,
    ).toBe(422);
    expect(
      (
        await routes.initUpload(
          post(
            '/x',
            { ...initBody, mimeType: 'text/html', displayName: 'a.html' },
            { 'idempotency-key': 'key-12345678' },
          ),
          { params: {} },
        )
      ).status,
    ).toBe(415);
  });

  it('is idempotent: same key+body replays the SAME session; same key+different body is rejected', async () => {
    const { k, routes, as } = await setup();
    as(k.user());
    const h = { 'idempotency-key': 'key-abcdefgh-1' };
    const a = await routes.initUpload(post('/x', initBody, h), { params: {} });
    const b = await routes.initUpload(post('/x', initBody, h), { params: {} });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    const ja = (await a.json()) as { data: { uploadId: string; resumableUploadUrl: string } };
    const jb = (await b.json()) as { data: { uploadId: string; resumableUploadUrl: string } };
    expect(jb.data).toEqual(ja.data);
    expect(k.drive.sessions.size).toBe(1);
    expect(k.repos.state.files.size).toBe(1);
    const c = await routes.initUpload(post('/x', { ...initBody, displayName: 'other.pdf' }, h), {
      params: {},
    });
    expect(c.status).toBe(422);
    expect(((await c.json()) as { error: { code: string } }).error.code).toBe(
      'IDEMPOTENCY_KEY_REUSED',
    );
  });

  it('never stores the upload URL in the idempotency record (only the resource id)', async () => {
    const k = await createFilesKit();
    const store = createInMemoryIdempotencyStore();
    const seen: unknown[] = [];
    const spy = {
      ...store,
      finish: (a: Parameters<typeof store.finish>[0]) => (seen.push(a.body), store.finish(a)),
    };
    const routes = createFilesRoutes({
      authenticate: () => Promise.resolve(ok(k.user())),
      files: k.service,
      folders: k.folders,
      idempotency: { parseKey: parseIdempotencyKey, run: runIdempotent, store: spy },
    });
    await routes.initUpload(post('/x', initBody, { 'idempotency-key': 'key-abcdefgh-2' }), {
      params: {},
    });
    expect(JSON.stringify(seen)).not.toContain('googleapis');
  });
});

describe('F-2 / F-3 / F-4 routes', () => {
  it('complete returns the FileRecord; cancel is 204; malformed ids are 404', async () => {
    const { k, routes, as } = await setup();
    as(k.user());
    const { done } = await uploadVia(k, routes);
    expect(done.status).toBe(200);
    const body = (await done.json()) as { data: { uploadState: string; downloadPath: string } };
    expect(body.data.uploadState).toBe('complete');
    expect((await routes.completeUpload(post('/x', {}), ctxOf('not-a-uuid'))).status).toBe(404);
    const init = await routes.initUpload(
      post('/x', initBody, { 'idempotency-key': 'key-abcdefgh-3' }),
      { params: {} },
    );
    const { data } = (await init.json()) as { data: { uploadId: string } };
    expect(
      (
        await routes.cancelUpload(
          new Request('http://localhost/x', { method: 'DELETE' }),
          ctxOf(data.uploadId),
        )
      ).status,
    ).toBe(204);
  });

  it('lists with pagination meta and validates the query', async () => {
    const { k, routes, as } = await setup();
    as(k.user());
    await uploadVia(k, routes);
    const ok1 = await routes.listFiles(new Request('http://localhost/api/v1/files?limit=10'), {
      params: {},
    });
    const j = (await ok1.json()) as { data: unknown[]; meta: { nextCursor: string | null } };
    expect([ok1.status, j.data.length, j.meta.nextCursor]).toEqual([200, 1, null]);
    expect(
      (
        await routes.listFiles(new Request('http://localhost/api/v1/files?limit=9999'), {
          params: {},
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await routes.listFiles(new Request('http://localhost/api/v1/files?scope=everyone'), {
          params: {},
        })
      ).status,
    ).toBe(422);
  });
});

describe('F-5 download route', () => {
  it('streams bytes with hardened headers and attachment disposition', async () => {
    const { k, routes, as } = await setup();
    const owner = k.user();
    as(owner);
    const { json } = await uploadVia(k, routes, PDF_BYTES, {
      ...initBody,
      displayName: 'မြန်မာ သင်ခန်းစာ.pdf',
    });
    const res = await routes.download(new Request('http://localhost/x'), ctxOf(json.data.fileId));
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-security-policy')).toContain('sandbox');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    const cd = res.headers.get('content-disposition') ?? '';
    expect(cd).toMatch(/^attachment; filename="[A-Za-z0-9._-]+"; filename\*=UTF-8''%E1%80%99/);
    expect(Array.from(new Uint8Array(await res.arrayBuffer()))).toEqual(Array.from(PDF_BYTES));
    expect(JSON.stringify([...res.headers])).not.toMatch(/drv_|googleapis/);
  });

  it('serves a single byte range as 206 and 416 for an unsatisfiable one', async () => {
    const { k, routes, as } = await setup();
    as(k.user());
    const { json } = await uploadVia(k, routes);
    const part = await routes.download(
      new Request('http://localhost/x', { headers: { range: 'bytes=1-3' } }),
      ctxOf(json.data.fileId),
    );
    expect(part.status).toBe(206);
    expect(part.headers.get('content-range')).toBe(`bytes 1-3/${String(PDF_BYTES.byteLength)}`);
    expect((await part.arrayBuffer()).byteLength).toBe(3);
    const bad = await routes.download(
      new Request('http://localhost/x', { headers: { range: 'bytes=500-600' } }),
      ctxOf(json.data.fileId),
    );
    expect(bad.status).toBe(416);
    expect(bad.headers.get('content-range')).toBe(`bytes */${String(PDF_BYTES.byteLength)}`);
  });

  it('is 404 for strangers and 401 when unauthenticated, with no body hints', async () => {
    const { k, routes, as } = await setup();
    const owner = k.user();
    as(owner);
    const { json } = await uploadVia(k, routes);
    as(k.user());
    const res = await routes.download(new Request('http://localhost/x'), ctxOf(json.data.fileId));
    expect(res.status).toBe(404);
    as(null);
    expect(
      (await routes.download(new Request('http://localhost/x'), ctxOf(json.data.fileId))).status,
    ).toBe(401);
  });

  it('images may be inline; everything else is an attachment', async () => {
    const { k, routes, as } = await setup();
    as(k.user());
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]);
    const { json } = await uploadVia(k, routes, png, {
      displayName: 'p.png',
      mimeType: 'image/png',
      purpose: 'note_attachment',
      sharing: 'class',
    });
    const res = await routes.download(new Request('http://localhost/x'), ctxOf(json.data.fileId));
    expect(res.headers.get('content-disposition')).toMatch(/^inline;/);
  });
});

describe('download helpers', () => {
  it('parseRange handles suffix, open-ended, malformed and multi ranges', () => {
    expect(parseRange(null, 100)).toEqual({ kind: 'none' });
    expect(parseRange('bytes=0-9', 100)).toEqual({ kind: 'range', range: { start: 0, end: 9 } });
    expect(parseRange('bytes=90-', 100)).toEqual({ kind: 'range', range: { start: 90, end: 99 } });
    expect(parseRange('bytes=-10', 100)).toEqual({ kind: 'range', range: { start: 90, end: 99 } });
    expect(parseRange('bytes=0-1,5-6', 100)).toEqual({ kind: 'none' });
    expect(parseRange('items=0-1', 100)).toEqual({ kind: 'none' });
    expect(parseRange('bytes=100-', 100)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRange('bytes=5-2', 100)).toEqual({ kind: 'unsatisfiable' });
    expect(parseRange('bytes=0-1000', 100)).toEqual({
      kind: 'range',
      range: { start: 0, end: 99 },
    });
  });
  it('contentDisposition neutralizes header injection and keeps a UTF-8 name', () => {
    const v = contentDisposition('a"\r\nSet-Cookie: x=1.pdf', false);
    expect(v).not.toMatch(/[\r\n]/);
    expect(v.split('"').length).toBe(3); // exactly one quoted ASCII fallback
    expect(contentDisposition("it's.pdf", false)).toContain("filename*=UTF-8''it%27s.pdf");
  });
});

describe('metadata routes', () => {
  it('patch/delete/shares/folders round-trip through the envelope', async () => {
    const { k, routes, as } = await setup();
    const owner = k.user();
    const friend = k.user();
    as(owner);
    const { json } = await uploadVia(k, routes);
    const id = json.data.fileId;
    const patched = await routes.patchFile(
      new Request('http://localhost/x', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ displayName: 'renamed.pdf' }),
      }),
      ctxOf(id),
    );
    expect(((await patched.json()) as { data: { displayName: string } }).data.displayName).toBe(
      'renamed.pdf',
    );
    expect(
      (
        await routes.patchFile(
          new Request('http://localhost/x', {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          }),
          ctxOf(id),
        )
      ).status,
    ).toBe(422);
    const shared = await routes.putFileShares(
      new Request('http://localhost/x', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ grants: [{ granteeUserId: friend.userId, access: 'read' }] }),
      }),
      ctxOf(id),
    );
    expect(shared.status).toBe(200);
    const listed = await routes.getFileShares(new Request('http://localhost/x'), ctxOf(id));
    expect(((await listed.json()) as { data: unknown[] }).data).toHaveLength(1);
    const folder = await routes.createFolder(post('/api/v1/folders', { name: 'Week 1' }), {
      params: {},
    });
    expect(folder.status).toBe(201);
    const fid = ((await folder.json()) as { data: { id: string } }).data.id;
    expect(
      (
        await routes.deleteFolder(
          new Request('http://localhost/x', { method: 'DELETE' }),
          ctxOf(fid),
        )
      ).status,
    ).toBe(204);
    expect(
      (await routes.deleteFile(new Request('http://localhost/x', { method: 'DELETE' }), ctxOf(id)))
        .status,
    ).toBe(204);
    expect((await routes.getFile(new Request('http://localhost/x'), ctxOf(id))).status).toBe(404);
  });
});
