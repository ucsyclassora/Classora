import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createClassoraApi } from './api';
import { apiRequest, type FetchFn } from './client';

const reply =
  (status: number, body: unknown): FetchFn =>
  () =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
    );

describe('api client', () => {
  it('unwraps the envelope and keeps the cursor', async () => {
    const r = await apiRequest(
      reply(200, { ok: true, data: 3, meta: { nextCursor: 'n' } }),
      '/x',
      z.number(),
    );
    expect(r).toEqual({ ok: true, data: 3, nextCursor: 'n' });
  });
  it('maps server errors to a message key and never passes raw text on', async () => {
    const r = await apiRequest(
      reply(409, {
        ok: false,
        error: { code: 'NOTEPAD_VERSION_CONFLICT', message: 'SQL detail', requestId: 'r1' },
      }),
      '/x',
      z.number(),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.messageKey).toBe('error.notepadConflict');
    expect(r.error.requestId).toBe('r1');
    expect(JSON.stringify(r.error).includes('SQL detail')).toBe(false);
  });
  it('reports a network failure and a bad shape without throwing', async () => {
    const down = await apiRequest(() => Promise.reject(new Error('offline')), '/x', z.number());
    expect(down.ok === false && down.error.code).toBe('NETWORK');
    const bad = await apiRequest(reply(200, { ok: true, data: 'text' }), '/x', z.number());
    expect(bad.ok === false && bad.error.code).toBe('BAD_RESPONSE');
  });
  it('sends the Idempotency-Key on creating requests', async () => {
    let sent: RequestInit | undefined;
    const api = createClassoraApi((_url, init) => {
      sent = init;
      return reply(200, { ok: true, data: {} })('');
    });
    await api.createAnnouncement(
      { title: 't', body: 'b', audience: 'class', tags: [], pinned: false, notifyMembers: true },
      'key-1',
    );
    expect((sent?.headers as Record<string, string>)['Idempotency-Key']).toBe('key-1');
  });
});
