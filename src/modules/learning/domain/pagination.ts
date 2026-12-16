import { appError, err, ok, type AppError, type PageQuery, type Result } from '@/shared/contracts';
import { issueMessageKey } from './errors';

export interface Page<T> {
  readonly items: readonly T[];
  readonly nextCursor: string | null;
}

export interface KeysetPosition {
  /** Primary sort key (ISO instant), descending. */
  readonly k: string;
  /** Tie-breaker (record id), descending. */
  readonly i: string;
}

const toBase64Url = (s: string): string =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

const fromBase64Url = (s: string): string => {
  const padded = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  return new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)));
};

/** Opaque keyset cursor (API_CONTRACTS §1: no offset pagination on growing tables). */
export const encodeCursor = (pos: KeysetPosition): string => toBase64Url(JSON.stringify(pos));

export function decodeCursor(cursor: string | undefined): Result<KeysetPosition | null, AppError> {
  if (cursor === undefined) return ok(null);
  try {
    const raw: unknown = JSON.parse(fromBase64Url(cursor));
    if (
      typeof raw === 'object' &&
      raw !== null &&
      typeof (raw as { k?: unknown }).k === 'string' &&
      typeof (raw as { i?: unknown }).i === 'string'
    ) {
      return ok({ k: (raw as KeysetPosition).k, i: (raw as KeysetPosition).i });
    }
  } catch {
    /* fall through */
  }
  return err(
    appError('VALIDATION_FAILED', issueMessageKey('invalid_cursor'), {
      details: [{ path: 'cursor', issue: 'invalid_cursor' }],
    }),
  );
}

/**
 * Keyset-paginate an already filtered array ordered by (key desc, id desc). Used by the in-memory test adapters
 * and as the reference semantics for real repositories.
 */
export function paginateDescending<T>(
  items: readonly T[],
  keyOf: (item: T) => KeysetPosition,
  page: PageQuery,
): Result<Page<T>, AppError> {
  const position = decodeCursor(page.cursor);
  if (!position.ok) return position;
  const sorted = [...items].sort((a, b) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (ka.k !== kb.k) return ka.k < kb.k ? 1 : -1;
    if (ka.i !== kb.i) return ka.i < kb.i ? 1 : -1;
    return 0;
  });
  const after = position.value;
  const remaining =
    after === null
      ? sorted
      : sorted.filter((item) => {
          const k = keyOf(item);
          return k.k < after.k || (k.k === after.k && k.i < after.i);
        });
  const slice = remaining.slice(0, page.limit);
  const last = slice[slice.length - 1];
  const hasMore = remaining.length > slice.length;
  return ok({
    items: slice,
    nextCursor: hasMore && last !== undefined ? encodeCursor(keyOf(last)) : null,
  });
}
