import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';
import { randomUuid } from '../crypto';
import type {
  ByteRange,
  CopyObjectInput,
  CreateSessionInput,
  DriveConnectionRecord,
  DriveConnectionStatus,
  DriveConnectionStore,
  DriveGateway,
  DriveObject,
  DriveStream,
  PersonalDriveRecord,
  PersonalDriveStore,
  ResumableSession,
} from '../types';

/** Deterministic in-memory connection store (stand-in for the unapproved `drive_connections` table). */
export function createInMemoryDriveConnectionStore(): DriveConnectionStore & {
  readonly records: DriveConnectionRecord[];
} {
  const records: DriveConnectionRecord[] = [];
  return {
    records,
    getActive() {
      return Promise.resolve(records.find((r) => r.status !== 'revoked') ?? null);
    },
    saveActive(record) {
      for (let i = 0; i < records.length; i += 1) {
        const r = records[i];
        if (r !== undefined && r.status !== 'revoked')
          records[i] = { ...r, status: 'revoked', revokedAt: record.connectedAt };
      }
      records.push(record);
      return Promise.resolve();
    },
    setStatus(id, status: DriveConnectionStatus, at) {
      const i = records.findIndex((r) => r.id === id);
      const r = records[i];
      if (r !== undefined)
        records[i] = { ...r, status, revokedAt: status === 'revoked' ? at : r.revokedAt };
      return Promise.resolve();
    },
  };
}

/** Deterministic in-memory personal-Drive store (tests/dev only). Mirrors ops.personal_drive_*: revoke wipes the token. */
export function createInMemoryPersonalDriveStore(): PersonalDriveStore & {
  readonly rows: Map<string, PersonalDriveRecord>;
} {
  const rows = new Map<string, PersonalDriveRecord>();
  return {
    rows,
    get: (userId) => Promise.resolve(rows.get(userId) ?? null),
    save(record) {
      rows.set(record.userId, record);
      return Promise.resolve();
    },
    setStatus(userId, status, at) {
      const r = rows.get(userId);
      if (r !== undefined && r.status !== 'revoked') {
        rows.set(userId, {
          ...r,
          status,
          refreshTokenCiphertext: status === 'revoked' ? null : r.refreshTokenCiphertext,
          revokedAt: status === 'revoked' ? at : r.revokedAt,
        });
      }
      return Promise.resolve();
    },
  };
}

export type FakeDriveOp =
  'createSession' | 'find' | 'get' | 'head' | 'stream' | 'trash' | 'copy' | 'cancel';

interface StoredObject extends DriveObject {
  bytes: Uint8Array;
}

export interface FakeDrive extends DriveGateway {
  /** Simulates the browser PUTting bytes to a session URI; returns the created Drive object. */
  simulateUpload(sessionUri: string, bytes: Uint8Array, opts?: { mimeType?: string }): DriveObject;
  /** Seeds an object directly (backup tests). */
  seed(input: {
    name: string;
    bytes: Uint8Array;
    mimeType?: string;
    marker?: string | null;
  }): DriveObject;
  failNext(op: FakeDriveOp, error?: AppError): void;
  readonly objects: ReadonlyMap<string, StoredObject>;
  readonly sessions: ReadonlyMap<string, { input: CreateSessionInput; cancelled: boolean }>;
  readonly calls: string[];
}

const md5Like = (bytes: Uint8Array): string => {
  // Deterministic, NOT a real MD5: tests only need equal bytes => equal value.
  let h = 2166136261;
  for (const b of bytes) h = Math.imul(h ^ b, 16777619) >>> 0;
  return h.toString(16).padStart(8, '0').repeat(4);
};

export function createFakeDrive(clock: () => Date = () => new Date()): FakeDrive {
  const objects = new Map<string, StoredObject>();
  const sessions = new Map<string, { input: CreateSessionInput; cancelled: boolean }>();
  const failures = new Map<FakeDriveOp, AppError>();
  const calls: string[] = [];

  const maybeFail = (op: FakeDriveOp): AppError | null => {
    calls.push(op);
    const f = failures.get(op);
    if (f === undefined) return null;
    failures.delete(op);
    return f;
  };
  const strip = ({ bytes: _bytes, ...rest }: StoredObject): DriveObject => rest;

  const create = (
    name: string,
    bytes: Uint8Array,
    mimeType: string | null,
    marker: string | null,
    parents: string[],
  ): StoredObject => {
    const obj: StoredObject = {
      driveFileId: `drv_${randomUuid()}`,
      name,
      sizeBytes: bytes.byteLength,
      md5: md5Like(bytes),
      mimeType,
      trashed: false,
      parents,
      uploadMarker: marker,
      bytes,
    };
    objects.set(obj.driveFileId, obj);
    return obj;
  };

  return {
    objects,
    sessions,
    calls,
    failNext(op, error = appError('SERVICE_UNAVAILABLE', 'drive.unavailable')) {
      failures.set(op, error);
    },
    createResumableSession(input): Promise<Result<ResumableSession, AppError>> {
      const f = maybeFail('createSession');
      if (f !== null) return Promise.resolve(err(f));
      const sessionUri = `https://www.googleapis.com/upload/drive/v3/files?upload_id=fake-${randomUuid()}`;
      sessions.set(sessionUri, { input, cancelled: false });
      return Promise.resolve(
        ok({ sessionUri, expiresAt: new Date(clock().getTime() + 7 * 86400_000).toISOString() }),
      );
    },
    cancelSession(sessionUri) {
      const f = maybeFail('cancel');
      if (f !== null) return Promise.resolve(err(f));
      const s = sessions.get(sessionUri);
      if (s !== undefined) s.cancelled = true;
      return Promise.resolve(ok(undefined));
    },
    simulateUpload(sessionUri, bytes, opts = {}) {
      const s = sessions.get(sessionUri);
      if (s === undefined || s.cancelled) throw new Error('unknown or cancelled session');
      return strip(
        create(s.input.objectName, bytes, opts.mimeType ?? s.input.mimeType, s.input.uploadMarker, [
          s.input.parentDriveId ?? 'root',
        ]),
      );
    },
    seed(input) {
      return strip(
        create(
          input.name,
          input.bytes,
          input.mimeType ?? 'application/octet-stream',
          input.marker ?? null,
          ['root'],
        ),
      );
    },
    findByUploadMarker(marker) {
      const f = maybeFail('find');
      if (f !== null) return Promise.resolve(err(f));
      return Promise.resolve(
        ok([...objects.values()].filter((o) => o.uploadMarker === marker && !o.trashed).map(strip)),
      );
    },
    getObject(id) {
      const f = maybeFail('get');
      if (f !== null) return Promise.resolve(err(f));
      const o = objects.get(id);
      return Promise.resolve(
        o === undefined ? err(appError('UPSTREAM_ERROR', 'drive.object_missing')) : ok(strip(o)),
      );
    },
    readHead(id, maxBytes) {
      const f = maybeFail('head');
      if (f !== null) return Promise.resolve(err(f));
      const o = objects.get(id);
      return Promise.resolve(
        o === undefined
          ? err(appError('UPSTREAM_ERROR', 'drive.object_missing'))
          : ok(o.bytes.slice(0, maxBytes)),
      );
    },
    openStream(id, range?: ByteRange): Promise<Result<DriveStream, AppError>> {
      const f = maybeFail('stream');
      if (f !== null) return Promise.resolve(err(f));
      const o = objects.get(id);
      if (o === undefined)
        return Promise.resolve(err(appError('UPSTREAM_ERROR', 'drive.object_missing')));
      const total = o.bytes.byteLength;
      const start = range?.start ?? 0;
      const end = Math.min(range?.end ?? total - 1, total - 1);
      if (start > end || start >= total) {
        return Promise.resolve(
          err(
            appError('VALIDATION_FAILED', 'validation.failed', {
              details: [{ path: 'Range', issue: 'unsatisfiable' }],
            }),
          ),
        );
      }
      const slice = o.bytes.slice(start, end + 1);
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(slice);
          controller.close();
        },
      });
      return Promise.resolve(
        ok({
          status: range === undefined ? 200 : 206,
          contentLength: slice.byteLength,
          contentRange:
            range === undefined ? null : `bytes ${String(start)}-${String(end)}/${String(total)}`,
          body,
        }),
      );
    },
    trashObject(id) {
      const f = maybeFail('trash');
      if (f !== null) return Promise.resolve(err(f));
      const o = objects.get(id);
      if (o !== undefined) objects.set(id, { ...o, trashed: true });
      return Promise.resolve(ok(undefined));
    },
    copyObject(id, input: CopyObjectInput) {
      const f = maybeFail('copy');
      if (f !== null) return Promise.resolve(err(f));
      const o = objects.get(id);
      if (o === undefined)
        return Promise.resolve(err(appError('UPSTREAM_ERROR', 'drive.object_missing')));
      return Promise.resolve(
        ok(
          strip(
            create(input.objectName, o.bytes.slice(), o.mimeType, null, [
              input.parentDriveId ?? 'backup-root',
            ]),
          ),
        ),
      );
    },
  };
}
