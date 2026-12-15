import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { appError, err, ok, RegisterRequest } from '@/shared/contracts';
import { createLogger } from '../logging';
import {
  jsonError,
  jsonOk,
  noContent,
  parseJsonBody,
  parseQuery,
  resolveRequestId,
  withApi,
} from './index';

const silent = createLogger({ sink: () => undefined });
const post = (
  body: string,
  headers: Record<string, string> = { 'content-type': 'application/json' },
): Request => new Request('http://localhost/api/v1/x', { method: 'POST', body, headers });

describe('request id', () => {
  it('keeps a safe incoming id and replaces unsafe ones', () => {
    expect(resolveRequestId(new Headers({ 'x-request-id': 'abc12345-def' }))).toBe('abc12345-def');
    const minted = resolveRequestId(new Headers({ 'x-request-id': 'bad id with spaces!' }));
    expect(minted).toMatch(/^[0-9a-f-]{36}$/);
    expect(resolveRequestId(new Headers())).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('envelope', () => {
  it('success is no-store, nosniff and carries the request id', async () => {
    const res = jsonOk({ a: 1 }, { requestId: 'req-12345', meta: { nextCursor: null } });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-request-id')).toBe('req-12345');
    expect(await res.json()).toEqual({ ok: true, data: { a: 1 }, meta: { nextCursor: null } });
  });
  it('errors map to the documented HTTP status and include the request id', async () => {
    const res = jsonError(appError('ACCOUNT_PENDING', 'account.pending'), 'req-12345');
    expect(res.status).toBe(403);
    const body = (await res.json()) as { ok: boolean; error: { code: string; requestId: string } };
    expect(body.ok).toBe(false);
    expect(body.error).toEqual({
      code: 'ACCOUNT_PENDING',
      message: 'account.pending',
      requestId: 'req-12345',
    });
  });
  it('RATE_LIMITED sets Retry-After', () => {
    const res = jsonError(appError('RATE_LIMITED', 'x', { retryAfterSeconds: 12 }), 'req-12345');
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('12');
  });
  it('204 has no body', () => {
    const res = noContent('req-12345');
    expect(res.status).toBe(204);
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('body and query validation', () => {
  it('rejects non-JSON content types', async () => {
    const r = await parseJsonBody(post('{}', { 'content-type': 'text/plain' }), z.object({}));
    expect(r.ok ? 'ok' : r.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
  });
  it('only accepts application/json (optionally with parameters)', async () => {
    for (const ok of ['application/json', 'application/json; charset=utf-8', 'Application/JSON']) {
      expect((await parseJsonBody(post('{}', { 'content-type': ok }), z.object({}))).ok).toBe(true);
    }
    for (const bad of ['application/jsonp', 'application/json-patch+json', 'text/json']) {
      const r = await parseJsonBody(post('{}', { 'content-type': bad }), z.object({}));
      expect(r.ok ? 'ok' : r.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    }
  });
  it('rejects oversized bodies', async () => {
    const r = await parseJsonBody(
      post(JSON.stringify({ x: 'a'.repeat(200) })),
      z.object({}).passthrough(),
      { maxBytes: 64 },
    );
    expect(r.ok ? 'ok' : r.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
  it('rejects malformed JSON', async () => {
    const r = await parseJsonBody(post('{not json'), z.object({}));
    expect(r.ok ? 'ok' : r.error.code).toBe('VALIDATION_FAILED');
  });
  it('unknown keys fail with path+issue only, never echoing values', async () => {
    const r = await parseJsonBody(
      post(
        JSON.stringify({
          email: 'a@example.test',
          password: 'super-secret-password',
          displayName: 'A',
          role: 'owner',
        }),
      ),
      RegisterRequest,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('VALIDATION_FAILED');
      const text = JSON.stringify(r.error);
      expect(text.includes('super-secret-password')).toBe(false);
      expect(text.includes('owner')).toBe(false);
      expect(r.error.details?.[0]?.issue).toBe('unrecognized_keys');
    }
  });
  it('accepts valid bodies', async () => {
    const r = await parseJsonBody(
      post(JSON.stringify({ a: 1 })),
      z.object({ a: z.number() }).strict(),
    );
    expect(r).toEqual({ ok: true, value: { a: 1 } });
  });
  it('validates and coerces query strings', () => {
    const q = parseQuery(
      'http://localhost/x?limit=5',
      z.object({ limit: z.coerce.number().int().max(100) }),
    );
    expect(q).toEqual({ ok: true, value: { limit: 5 } });
    const bad = parseQuery(
      'http://localhost/x?limit=500',
      z.object({ limit: z.coerce.number().int().max(100) }),
    );
    expect(bad.ok).toBe(false);
  });
});

describe('withApi', () => {
  const req = new Request('http://localhost/api/v1/x', {
    headers: { 'x-request-id': 'req-abcdef12' },
  });
  it('wraps data in the envelope', async () => {
    const res = await withApi(() => Promise.resolve(ok({ data: { hi: true }, status: 201 })), {
      logger: silent,
    })(req);
    expect(res.status).toBe(201);
    expect(res.headers.get('x-request-id')).toBe('req-abcdef12');
    expect(await res.json()).toEqual({ ok: true, data: { hi: true } });
  });
  it('maps AppError results', async () => {
    const res = await withApi(() => Promise.resolve(err(appError('FORBIDDEN', 'auth.forbidden'))), {
      logger: silent,
    })(req);
    expect(res.status).toBe(403);
  });
  it('supports 204', async () => {
    const res = await withApi(() => Promise.resolve(ok({ noContent: true as const })), {
      logger: silent,
    })(req);
    expect(res.status).toBe(204);
  });
  it('converts exceptions to a generic INTERNAL error without leaking the message', async () => {
    const res = await withApi(
      () => Promise.reject(new Error('SELECT * FROM secret_table failed')),
      { logger: silent },
    )(req);
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text.includes('secret_table')).toBe(false);
    expect(text).toContain('req-abcdef12');
  });
});
