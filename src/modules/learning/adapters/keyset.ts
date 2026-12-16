import { appError, err, ok, type AppError, type PageQuery, type Result } from '@/shared/contracts';
import { decodeCursor, encodeCursor, type KeysetPosition, type Page } from '../domain/pagination';
import { issueMessageKey } from '../domain/errors';

export interface DbResponse {
  readonly data: unknown;
  readonly error: { message: string; code?: string | undefined } | null;
  readonly count?: number | null;
}

/** The part of a PostgREST filter builder the pager needs. */
export interface KeysetQuery extends PromiseLike<DbResponse> {
  eq(column: string, value: unknown): KeysetQuery;
  lt(column: string, value: unknown): KeysetQuery;
  order(column: string, options: { ascending: boolean }): KeysetQuery;
  limit(count: number): KeysetQuery;
}

/** Repositories throw on persistence faults; `withApi` turns that into a generic INTERNAL (no SQL leaks). */
export function rows(res: DbResponse, what: string): unknown[] {
  if (res.error !== null || !Array.isArray(res.data)) throw new Error(`learning: ${what} failed`);
  return res.data as unknown[];
}

const isUuid = (v: string): boolean =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Decode + validate a cursor before any part of it reaches a query. */
export function cursorPosition(
  cursor: string | undefined,
): Result<KeysetPosition | null, AppError> {
  const decoded = decodeCursor(cursor);
  if (!decoded.ok || decoded.value === null) return decoded;
  const { k, i } = decoded.value;
  if (Number.isNaN(Date.parse(k)) || !isUuid(i)) {
    return err(
      appError('VALIDATION_FAILED', issueMessageKey('invalid_cursor'), {
        details: [{ path: 'cursor', issue: 'invalid_cursor' }],
      }),
    );
  }
  return decoded;
}

/**
 * Keyset page ordered by (column desc, id desc), expressed as TWO plain filters (same instant + smaller id, then older
 * instants) rather than `.or()` with timestamps. `column` must be millisecond precision in the schema.
 */
export async function keysetPage<T>(
  build: () => KeysetQuery,
  column: string,
  page: PageQuery,
  map: (row: unknown) => T,
  keyOf: (item: T) => KeysetPosition,
): Promise<Result<Page<T>, AppError>> {
  const position = cursorPosition(page.cursor);
  if (!position.ok) return position;
  const want = page.limit + 1;
  const newestFirst = (q: KeysetQuery) =>
    q.order(column, { ascending: false }).order('id', { ascending: false }).limit(want);
  let found: unknown[];
  if (position.value === null) {
    found = rows(await newestFirst(build()), 'list');
  } else {
    const { k, i } = position.value;
    const [same, older] = await Promise.all([
      newestFirst(build().eq(column, k).lt('id', i)),
      newestFirst(build().lt(column, k)),
    ]);
    found = [...rows(same, 'list'), ...rows(older, 'list')].slice(0, want);
  }
  const items = found.slice(0, page.limit).map(map);
  const last = items[items.length - 1];
  return ok({
    items,
    nextCursor: found.length > page.limit && last !== undefined ? encodeCursor(keyOf(last)) : null,
  });
}
