import { z } from 'zod';
import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';
import { DRIVE_MESSAGES, mapDriveHttpError } from '../errors';
import {
  UPLOAD_MARKER_KEY,
  type ByteRange,
  type Clock,
  type CopyObjectInput,
  type CreateSessionInput,
  type DriveGateway,
  type DriveObject,
  type DriveStream,
} from '../types';

const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const OBJECT_FIELDS = 'id,name,size,md5Checksum,mimeType,trashed,parents,appProperties';
/** Drive resumable sessions live one week; the app imposes its own (shorter) TTL on top. */
const SESSION_LIFETIME_MS = 7 * 24 * 3600 * 1000;
const MAX_HEAD_BYTES = 64 * 1024;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Supplies short-lived access tokens; refresh tokens never leave the token provider. */
export interface AccessTokenProvider {
  getAccessToken(): Promise<Result<string, AppError>>;
  /** Drop the cached token (after a 401) so the next call refreshes. */
  invalidate(): void;
}

export interface GoogleGatewayConfig {
  /** Drive folder id that holds the app's objects. */
  readonly rootFolderId: string;
  /** App origin sent as `Origin` on session init so the browser may PUT bytes cross-origin. */
  readonly appOrigin: string;
}

const RawObject = z.object({
  id: z.string().min(1),
  name: z.string().default(''),
  size: z.string().regex(/^\d+$/).optional(),
  md5Checksum: z.string().optional(),
  mimeType: z.string().optional(),
  trashed: z.boolean().optional(),
  parents: z.array(z.string()).optional(),
  appProperties: z.record(z.string(), z.string()).optional(),
});
const RawList = z.object({ files: z.array(RawObject).default([]) });

const toObject = (raw: z.infer<typeof RawObject>): DriveObject => ({
  driveFileId: raw.id,
  name: raw.name,
  sizeBytes: raw.size === undefined ? 0 : Number(raw.size),
  md5: raw.md5Checksum ?? null,
  mimeType: raw.mimeType ?? null,
  trashed: raw.trashed ?? false,
  parents: raw.parents ?? [],
  uploadMarker: raw.appProperties?.[UPLOAD_MARKER_KEY] ?? null,
});

const unavailable = (): AppError => appError('SERVICE_UNAVAILABLE', DRIVE_MESSAGES.unavailable);
const rejected = (): AppError => appError('UPSTREAM_ERROR', DRIVE_MESSAGES.rejected);

/** Escape a value for a Drive `q` string literal. */
export const escapeDriveQueryValue = (v: string): string =>
  v.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

const rangeHeader = (r: ByteRange): string =>
  `bytes=${String(r.start)}-${r.end === undefined ? '' : String(r.end)}`;

async function errorFrom(res: Response): Promise<AppError> {
  let reason: string | undefined;
  try {
    const body = (await res.json()) as {
      error?: { errors?: { reason?: unknown }[]; status?: unknown };
    };
    const first = body.error?.errors?.[0]?.reason;
    reason = typeof first === 'string' ? first : undefined;
  } catch {
    reason = undefined;
  }
  const retry = Number(res.headers.get('retry-after'));
  return mapDriveHttpError(
    res.status,
    reason,
    Number.isFinite(retry) && retry > 0 ? retry : undefined,
  );
}

/**
 * Google Drive v3 gateway over an injected `fetch` and token provider. It never logs, throws or returns
 * tokens, provider bodies, Drive ids or URLs in error messages — only safe message keys.
 */
export function createGoogleDriveGateway(deps: {
  fetch: FetchLike;
  tokens: AccessTokenProvider;
  config: GoogleGatewayConfig;
  clock?: Clock;
}): DriveGateway {
  const clock = deps.clock ?? (() => new Date());

  /** Authorized call with one transparent retry after a 401 (stale cached token). */
  async function call(url: string, init: RequestInit = {}): Promise<Result<Response, AppError>> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const token = await deps.tokens.getAccessToken();
      if (!token.ok) return token;
      let res: Response;
      try {
        res = await deps.fetch(url, {
          ...init,
          headers: {
            ...(init.headers as Record<string, string> | undefined),
            Authorization: `Bearer ${token.value}`,
          },
        });
      } catch {
        return err(unavailable());
      }
      if (res.status === 401 && attempt === 0) {
        deps.tokens.invalidate();
        continue;
      }
      return ok(res);
    }
    return err(mapDriveHttpError(401));
  }

  async function json<S extends z.ZodTypeAny>(
    res: Response,
    schema: S,
  ): Promise<Result<z.infer<S>, AppError>> {
    if (!res.ok) return err(await errorFrom(res));
    try {
      const parsed = schema.safeParse(await res.json());
      return parsed.success ? ok(parsed.data as z.infer<S>) : err(rejected());
    } catch {
      return err(rejected());
    }
  }

  const gateway: DriveGateway = {
    async createResumableSession(input: CreateSessionInput) {
      const metadata = {
        name: input.objectName,
        parents: [input.parentDriveId ?? deps.config.rootFolderId],
        appProperties: { [UPLOAD_MARKER_KEY]: input.uploadMarker },
      };
      const res = await call(`${UPLOAD_API}/files?uploadType=resumable&fields=id`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': input.mimeType,
          'X-Upload-Content-Length': String(input.sizeBytes),
          Origin: deps.config.appOrigin,
        },
        body: JSON.stringify(metadata),
      });
      if (!res.ok) return res;
      if (!res.value.ok) return err(await errorFrom(res.value));
      const location = res.value.headers.get('location');
      if (location === null) return err(rejected());
      // Defense in depth: only ever hand the browser a Google upload URL.
      let host: string;
      try {
        const u = new URL(location);
        if (u.protocol !== 'https:') return err(rejected());
        host = u.hostname;
      } catch {
        return err(rejected());
      }
      if (host !== 'googleapis.com' && !host.endsWith('.googleapis.com')) return err(rejected());
      return ok({
        sessionUri: location,
        expiresAt: new Date(clock().getTime() + SESSION_LIFETIME_MS).toISOString(),
      });
    },

    async cancelSession(sessionUri) {
      try {
        const res = await deps.fetch(sessionUri, {
          method: 'DELETE',
          headers: { 'Content-Length': '0' },
        });
        // Drive answers 499 on a successful cancel; an already-gone session (404/410) is also fine.
        if (res.status === 499 || res.status === 404 || res.status === 410 || res.ok)
          return ok(undefined);
        return err(await errorFrom(res));
      } catch {
        return err(unavailable());
      }
    },

    async findByUploadMarker(marker) {
      const q = `appProperties has { key='${UPLOAD_MARKER_KEY}' and value='${escapeDriveQueryValue(marker)}' } and trashed=false`;
      const url = `${API}/files?q=${encodeURIComponent(q)}&fields=${encodeURIComponent(`files(${OBJECT_FIELDS})`)}&pageSize=10&spaces=drive`;
      const res = await call(url);
      if (!res.ok) return res;
      const parsed = await json(res.value, RawList);
      return parsed.ok ? ok(parsed.value.files.map(toObject)) : parsed;
    },

    async getObject(driveFileId) {
      const res = await call(
        `${API}/files/${encodeURIComponent(driveFileId)}?fields=${encodeURIComponent(OBJECT_FIELDS)}`,
      );
      if (!res.ok) return res;
      const parsed = await json(res.value, RawObject);
      return parsed.ok ? ok(toObject(parsed.value)) : parsed;
    },

    async readHead(driveFileId, maxBytes) {
      const n = Math.min(Math.max(1, Math.floor(maxBytes)), MAX_HEAD_BYTES);
      const res = await call(`${API}/files/${encodeURIComponent(driveFileId)}?alt=media`, {
        headers: { Range: `bytes=0-${String(n - 1)}` },
      });
      if (!res.ok) return res;
      if (!(res.value.status === 200 || res.value.status === 206))
        return err(await errorFrom(res.value));
      const bytes = new Uint8Array(await res.value.arrayBuffer());
      return ok(bytes.subarray(0, n));
    },

    async openStream(driveFileId, range) {
      const headers: Record<string, string> =
        range === undefined ? {} : { Range: rangeHeader(range) };
      const res = await call(`${API}/files/${encodeURIComponent(driveFileId)}?alt=media`, {
        headers,
      });
      if (!res.ok) return res;
      const r = res.value;
      if (!(r.status === 200 || r.status === 206) || r.body === null) {
        if (r.status === 416)
          return err(
            appError('VALIDATION_FAILED', 'validation.failed', {
              details: [{ path: 'Range', issue: 'unsatisfiable' }],
            }),
          );
        return err(await errorFrom(r));
      }
      const length = Number(r.headers.get('content-length'));
      const stream: DriveStream = {
        status: r.status === 206 ? 206 : 200,
        contentLength: Number.isFinite(length) && r.headers.has('content-length') ? length : null,
        contentRange: r.headers.get('content-range'),
        body: r.body,
      };
      return ok(stream);
    },

    async trashObject(driveFileId) {
      const res = await call(`${API}/files/${encodeURIComponent(driveFileId)}?fields=id`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true }),
      });
      if (!res.ok) return res;
      return res.value.ok ? ok(undefined) : err(await errorFrom(res.value));
    },

    async copyObject(driveFileId, input: CopyObjectInput) {
      const res = await call(
        `${API}/files/${encodeURIComponent(driveFileId)}/copy?fields=${encodeURIComponent(OBJECT_FIELDS)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: input.objectName,
            parents: [input.parentDriveId ?? deps.config.rootFolderId],
          }),
        },
      );
      if (!res.ok) return res;
      const parsed = await json(res.value, RawObject);
      return parsed.ok ? ok(toObject(parsed.value)) : parsed;
    },
  };
  return gateway;
}
