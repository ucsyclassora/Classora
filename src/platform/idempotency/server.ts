import 'server-only';
import { getServiceClient } from '../supabase/service-client';
import type { IdempotencyStore, StoredIdempotency } from './index';

const toBytea = (hex: string): string => `\\x${hex}`;
const fromBytea = (value: unknown): string =>
  typeof value === 'string' ? value.replace(/^\\x/, '') : '';

interface Row {
  request_hash: unknown;
  response_status: number | null;
  response_body: unknown;
  expires_at: string;
}

/** `idempotency_keys` store (service role; table is server-only, RLS deny-all for clients). */
export function createSupabaseIdempotencyStore(): IdempotencyStore {
  const table = () => getServiceClient().from('idempotency_keys');

  const load = async (actorId: string, scope: string, key: string): Promise<Row | null> => {
    const { data, error } = await table()
      .select('request_hash,response_status,response_body,expires_at')
      .eq('actor_id', actorId)
      .eq('scope', scope)
      .eq('key', key)
      .maybeSingle();
    if (error !== null) throw new Error('idempotency lookup failed');
    return data;
  };

  const store: IdempotencyStore = {
    async reserve({ actorId, scope, key, requestHash, ttlSeconds }) {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const { error } = await table().insert({
          actor_id: actorId,
          scope,
          key,
          request_hash: toBytea(requestHash),
          expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString(),
        });
        if (error === null) return { created: true };
        if (error.code !== '23505') throw new Error('idempotency reserve failed');
        const row = await load(actorId, scope, key);
        if (row === null) continue; // deleted concurrently: retry once
        if (new Date(row.expires_at).getTime() < Date.now()) {
          await table().delete().eq('actor_id', actorId).eq('scope', scope).eq('key', key);
          continue;
        }
        const existing: StoredIdempotency = {
          requestHash: fromBytea(row.request_hash),
          responseStatus: row.response_status,
          responseBody: row.response_body,
        };
        return { created: false, existing };
      }
      throw new Error('idempotency reserve contention');
    },
    async finish({ actorId, scope, key, status, body }) {
      const { error } = await table()
        .update({ response_status: status, response_body: body })
        .eq('actor_id', actorId)
        .eq('scope', scope)
        .eq('key', key);
      if (error !== null) throw new Error('idempotency finish failed');
    },
    async release({ actorId, scope, key }) {
      await table().delete().eq('actor_id', actorId).eq('scope', scope).eq('key', key);
    },
  };
  return store;
}
