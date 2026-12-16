import { describe, expect, it } from 'vitest';
import { appError, err, ok } from '@/shared/contracts';
import {
  hashRequest,
  parseIdempotencyKey,
  runIdempotent,
  stableStringify,
  type IdempotencyStore,
  type StoredIdempotency,
} from './index';

function memoryStore(): IdempotencyStore & { rows: Map<string, StoredIdempotency> } {
  const rows = new Map<string, StoredIdempotency>();
  const k = (a: { actorId: string; scope: string; key: string }): string =>
    `${a.actorId}|${a.scope}|${a.key}`;
  return {
    rows,
    reserve: (a) => {
      const existing = rows.get(k(a));
      if (existing) return Promise.resolve({ created: false as const, existing });
      rows.set(k(a), { requestHash: a.requestHash, responseStatus: null, responseBody: null });
      return Promise.resolve({ created: true as const });
    },
    finish: (a) => {
      const r = rows.get(k(a));
      if (r) {
        r.responseStatus = a.status;
        r.responseBody = a.body;
      }
      return Promise.resolve();
    },
    release: (a) => {
      rows.delete(k(a));
      return Promise.resolve();
    },
  };
}

const base = { actorId: 'u1', scope: 'POST /x', key: 'key-12345678' };

describe('hashing', () => {
  it('is independent of key order and stable', () => {
    expect(stableStringify({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}');
    expect(hashRequest({ a: 1, b: 2 })).toBe(hashRequest({ b: 2, a: 1 }));
    expect(hashRequest({ a: 1 })).not.toBe(hashRequest({ a: 2 }));
  });
  it('validates the Idempotency-Key header', () => {
    expect(parseIdempotencyKey('key-12345678').ok).toBe(true);
    expect(parseIdempotencyKey('short').ok).toBe(false);
    expect(parseIdempotencyKey(null).ok).toBe(false);
    expect(parseIdempotencyKey('has spaces in it').ok).toBe(false);
  });
});

describe('runIdempotent', () => {
  it('executes once and replays the stored result for the same key and body', async () => {
    const store = memoryStore();
    let calls = 0;
    const execute = () => {
      calls += 1;
      return Promise.resolve(ok({ status: 201, body: { id: 'r1' } }));
    };
    const first = await runIdempotent({ store, ...base, requestBody: { a: 1 }, execute });
    const second = await runIdempotent({ store, ...base, requestBody: { a: 1 }, execute });
    expect(calls).toBe(1);
    expect(first).toEqual({
      ok: true,
      value: { replayed: false, status: 201, body: { id: 'r1' } },
    });
    expect(second).toEqual({
      ok: true,
      value: { replayed: true, status: 201, body: { id: 'r1' } },
    });
  });
  it('rejects the same key with a different body', async () => {
    const store = memoryStore();
    const execute = () => Promise.resolve(ok({ status: 201, body: {} }));
    await runIdempotent({ store, ...base, requestBody: { a: 1 }, execute });
    const r = await runIdempotent({ store, ...base, requestBody: { a: 2 }, execute });
    expect(r.ok ? 'OK' : r.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });
  it('reports CONFLICT while the first request is still in flight', async () => {
    const store = memoryStore();
    store.rows.set(`${base.actorId}|${base.scope}|${base.key}`, {
      requestHash: hashRequest({ a: 1 }),
      responseStatus: null,
      responseBody: null,
    });
    const r = await runIdempotent({
      store,
      ...base,
      requestBody: { a: 1 },
      execute: () => Promise.resolve(ok({ status: 200, body: {} })),
    });
    expect(r.ok ? 'OK' : r.error.code).toBe('CONFLICT');
  });
  it('releases the key when execution fails so the client can retry', async () => {
    const store = memoryStore();
    const failing = await runIdempotent({
      store,
      ...base,
      requestBody: {},
      execute: () => Promise.resolve(err(appError('FORBIDDEN', 'x'))),
    });
    expect(failing.ok).toBe(false);
    expect(store.rows.size).toBe(0);
    let threw = false;
    try {
      await runIdempotent({
        store,
        ...base,
        requestBody: {},
        execute: () => Promise.reject(new Error('boom')),
      });
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
    expect(store.rows.size).toBe(0);
  });
  it('scopes keys per actor', async () => {
    const store = memoryStore();
    let calls = 0;
    const execute = () => {
      calls += 1;
      return Promise.resolve(ok({ status: 200, body: {} }));
    };
    await runIdempotent({ store, ...base, requestBody: {}, execute });
    await runIdempotent({ store, ...base, actorId: 'u2', requestBody: {}, execute });
    expect(calls).toBe(2);
  });
});
