import { createHash } from 'node:crypto';
import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';

/** Deterministic JSON (sorted keys) so equal bodies hash equally regardless of key order. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export const hashRequest = (body: unknown): string =>
  createHash('sha256').update(stableStringify(body), 'utf8').digest('hex');

export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9-]{8,128}$/;

export function parseIdempotencyKey(header: string | null): Result<string, AppError> {
  if (header === null || !IDEMPOTENCY_KEY_PATTERN.test(header)) {
    return err(
      appError('VALIDATION_FAILED', 'validation.failed', {
        details: [{ path: 'Idempotency-Key', issue: 'invalid_key' }],
      }),
    );
  }
  return ok(header);
}

export interface StoredIdempotency {
  requestHash: string;
  responseStatus: number | null;
  responseBody: unknown;
}

export interface IdempotencyStore {
  /** Reserve (actor, scope, key). Returns the existing record when the key was already used. */
  reserve(args: {
    actorId: string;
    scope: string;
    key: string;
    requestHash: string;
    ttlSeconds: number;
  }): Promise<{ created: true } | { created: false; existing: StoredIdempotency }>;
  finish(args: {
    actorId: string;
    scope: string;
    key: string;
    status: number;
    body: unknown;
  }): Promise<void>;
  release(args: { actorId: string; scope: string; key: string }): Promise<void>;
}

export type IdempotentOutcome<T> = { replayed: boolean; status: number; body: T };

/**
 * Same key + same body => replay the stored result. Same key + different body => IDEMPOTENCY_KEY_REUSED.
 * Same key while the first request is still running => CONFLICT. Store the RESOURCE ID only in `body`
 * (never private bodies). A failed first execution releases the key so the client may retry.
 */
export async function runIdempotent<T>(args: {
  store: IdempotencyStore;
  actorId: string;
  scope: string;
  key: string;
  requestBody: unknown;
  ttlSeconds?: number;
  execute: () => Promise<Result<{ status: number; body: T }, AppError>>;
}): Promise<Result<IdempotentOutcome<T>, AppError>> {
  const requestHash = hashRequest(args.requestBody);
  const ref = { actorId: args.actorId, scope: args.scope, key: args.key };
  const reserved = await args.store.reserve({
    ...ref,
    requestHash,
    ttlSeconds: args.ttlSeconds ?? 24 * 3600,
  });
  if (!reserved.created) {
    if (reserved.existing.requestHash !== requestHash) {
      return err(appError('IDEMPOTENCY_KEY_REUSED', 'idempotency.key_reused'));
    }
    if (reserved.existing.responseStatus === null) {
      return err(appError('CONFLICT', 'idempotency.in_progress'));
    }
    return ok({
      replayed: true,
      status: reserved.existing.responseStatus,
      body: reserved.existing.responseBody as T,
    });
  }
  let result: Result<{ status: number; body: T }, AppError>;
  try {
    result = await args.execute();
  } catch (error) {
    await args.store.release(ref);
    throw error;
  }
  if (!result.ok) {
    await args.store.release(ref);
    return result;
  }
  await args.store.finish({ ...ref, status: result.value.status, body: result.value.body });
  return ok({ replayed: false, status: result.value.status, body: result.value.body });
}
