import type { ArchiveRunView } from '../types';
import type { DeletionView } from '../service';

export type ApiResult<T> =
  | { readonly ok: true; readonly data: T; readonly nextCursor: string | null }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: string;
      readonly message: string;
    };

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface ArchiveApi {
  listRuns(cursor?: string | null): Promise<ApiResult<ArchiveRunView[]>>;
  getRun(id: string): Promise<ApiResult<ArchiveRunView>>;
  backup(id: string, idempotencyKey: string): Promise<ApiResult<ArchiveRunView>>;
  verify(id: string): Promise<ApiResult<ArchiveRunView>>;
  restoreTest(id: string): Promise<ApiResult<ArchiveRunView>>;
  startRetention(id: string): Promise<ApiResult<ArchiveRunView>>;
  requestDeletion(id: string): Promise<ApiResult<DeletionView>>;
  approveDeletion(requestId: string, confirmation: string): Promise<ApiResult<DeletionView>>;
  executeDeletion(requestId: string): Promise<ApiResult<DeletionView>>;
}

export function createArchiveApi(fetchFn: FetchFn = (i, o) => fetch(i, o)): ArchiveApi {
  const call = async <T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> => {
    try {
      const res = await fetchFn(`/api/v1/archive${path}`, { credentials: 'same-origin', ...init });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      const b = (body ?? {}) as {
        data?: T;
        meta?: { nextCursor?: string | null };
        error?: { code?: string; message?: string };
      };
      if (res.ok && b.data !== undefined)
        return { ok: true, data: b.data, nextCursor: b.meta?.nextCursor ?? null };
      return {
        ok: false,
        status: res.status,
        code: b.error?.code ?? 'INTERNAL',
        message: b.error?.message ?? 'error.internal',
      };
    } catch {
      return { ok: false, status: 0, code: 'NETWORK', message: 'network' };
    }
  };
  const post = (
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ): RequestInit => ({
    method: 'POST',
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return {
    listRuns: (cursor) =>
      call(
        `/runs${cursor === undefined || cursor === null ? '' : `?cursor=${encodeURIComponent(cursor)}`}`,
      ),
    getRun: (id) => call(`/runs/${id}`),
    backup: (id, key) =>
      call(`/runs/${id}/backup`, post(id, undefined, { 'Idempotency-Key': key })),
    verify: (id) => call(`/runs/${id}/verify`, post(id)),
    restoreTest: (id) => call(`/runs/${id}/restore-test`, post(id)),
    startRetention: (id) => call(`/runs/${id}/retention/start`, post(id)),
    requestDeletion: (id) => call(`/runs/${id}/deletion-requests`, post(id)),
    approveDeletion: (rid, confirmation) =>
      call(`/deletion-requests/${rid}/approve`, post(rid, { confirmation })),
    executeDeletion: (rid) => call(`/deletion-requests/${rid}/execute`, post(rid)),
  };
}
