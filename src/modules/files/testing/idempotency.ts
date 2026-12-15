import type { IdempotencyStore, StoredIdempotency } from '@/platform/idempotency';

/** In-memory IdempotencyStore for tests/dev (mirrors the reserve/finish/release contract). */
export function createInMemoryIdempotencyStore(): IdempotencyStore {
  const rows = new Map<string, StoredIdempotency>();
  const k = (a: { actorId: string; scope: string; key: string }): string =>
    `${a.actorId}|${a.scope}|${a.key}`;
  return {
    reserve(args) {
      const existing = rows.get(k(args));
      if (existing !== undefined) return Promise.resolve({ created: false as const, existing });
      rows.set(k(args), {
        requestHash: args.requestHash,
        responseStatus: null,
        responseBody: null,
      });
      return Promise.resolve({ created: true as const });
    },
    finish(args) {
      const row = rows.get(k(args));
      if (row !== undefined)
        rows.set(k(args), { ...row, responseStatus: args.status, responseBody: args.body });
      return Promise.resolve();
    },
    release(args) {
      rows.delete(k(args));
      return Promise.resolve();
    },
  };
}
