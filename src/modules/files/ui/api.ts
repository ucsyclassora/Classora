import type { FileRecord, Folder, InitUploadRequest, InitUploadResponse } from '@/shared/contracts';
import type { GrantView } from '../service/view';

/** Result of a call to the module's HTTP API. `message` is a safe i18n key, never raw server text. */
export type ApiResult<T> =
  | { readonly ok: true; readonly data: T; readonly nextCursor: string | null }
  | {
      readonly ok: false;
      readonly status: number;
      readonly code: string;
      readonly message: string;
      readonly requestId: string | null;
    };

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

async function parse<T>(res: Response): Promise<ApiResult<T>> {
  if (res.status === 204) return { ok: true, data: undefined as T, nextCursor: null };
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  const b = (body ?? {}) as {
    data?: T;
    meta?: { nextCursor?: string | null };
    error?: { code?: string; message?: string; requestId?: string };
  };
  if (res.ok && b.data !== undefined)
    return { ok: true, data: b.data, nextCursor: b.meta?.nextCursor ?? null };
  return {
    ok: false,
    status: res.status,
    code: b.error?.code ?? 'INTERNAL',
    message: b.error?.message ?? 'error.internal',
    requestId: b.error?.requestId ?? res.headers.get('x-request-id'),
  };
}

const NETWORK_FAILURE: ApiResult<never> = {
  ok: false,
  status: 0,
  code: 'NETWORK',
  message: 'network',
  requestId: null,
};

/** `POST /files/uploads` body. `sharing` is required by the contract (D-V2-003 R3); the server derives the Drive from it. */
export type InitUploadBody = InitUploadRequest;

export interface FilesApi {
  listFiles(query: {
    scope: 'mine' | 'library' | 'shared';
    folderId?: string | undefined;
    cursor?: string | null | undefined;
    limit?: number;
  }): Promise<ApiResult<FileRecord[]>>;
  listFolders(query: { parentId?: string | undefined }): Promise<ApiResult<Folder[]>>;
  createFolder(body: { name: string; parentId?: string | null }): Promise<ApiResult<Folder>>;
  initUpload(body: InitUploadBody, idempotencyKey: string): Promise<ApiResult<InitUploadResponse>>;
  completeUpload(uploadId: string): Promise<ApiResult<FileRecord>>;
  cancelUpload(uploadId: string): Promise<ApiResult<void>>;
  renameFile(id: string, displayName: string): Promise<ApiResult<FileRecord>>;
  setVisibility(id: string, visibility: FileRecord['visibility']): Promise<ApiResult<FileRecord>>;
  deleteFile(id: string): Promise<ApiResult<void>>;
  /** PROPOSED endpoint (not in the Account-1 catalog): GET /files/{id}/shares. */
  getFileShares(id: string): Promise<ApiResult<GrantView[]>>;
  putFileShares(
    id: string,
    grants: { granteeUserId: string; access: 'read' | 'write' }[],
  ): Promise<ApiResult<GrantView[]>>;
}

/** Same-origin API client. Credentials are the session cookie; no tokens are handled in the browser. */
export function createFilesApi(fetchFn: FetchFn = (i, o) => fetch(i, o)): FilesApi {
  const call = async <T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> => {
    try {
      return await parse<T>(
        await fetchFn(`/api/v1${path}`, { credentials: 'same-origin', ...init }),
      );
    } catch {
      return NETWORK_FAILURE;
    }
  };
  const json = (
    method: string,
    body: unknown,
    headers: Record<string, string> = {},
  ): RequestInit => ({
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
  const qs = (o: Record<string, string | number | null | undefined>): string => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null) p.set(k, String(v));
    const s = p.toString();
    return s === '' ? '' : `?${s}`;
  };
  return {
    listFiles: (q) =>
      call(
        `/files${qs({ scope: q.scope, folderId: q.folderId, cursor: q.cursor, limit: q.limit ?? 50 })}`,
      ),
    listFolders: (q) => call(`/folders${qs({ parentId: q.parentId, limit: 100 })}`),
    createFolder: (body) => call('/folders', json('POST', body)),
    initUpload: (body, key) =>
      call('/files/uploads', json('POST', body, { 'Idempotency-Key': key })),
    completeUpload: (id) => call(`/files/uploads/${id}/complete`, { method: 'POST' }),
    cancelUpload: (id) => call(`/files/uploads/${id}`, { method: 'DELETE' }),
    renameFile: (id, displayName) => call(`/files/${id}`, json('PATCH', { displayName })),
    setVisibility: (id, visibility) => call(`/files/${id}`, json('PATCH', { visibility })),
    deleteFile: (id) => call(`/files/${id}`, { method: 'DELETE' }),
    getFileShares: (id) => call(`/files/${id}/shares`),
    putFileShares: (id, grants) => call(`/files/${id}/shares`, json('PUT', { grants })),
  };
}
