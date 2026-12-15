import type { AppError, Instant, Result, UserId } from '@/shared/contracts';

/**
 * SERVER-SIDE types only. Drive identifiers, session URIs and tokens live here and in server-only stores;
 * they must never be copied into a `FileRecord`, an API response, an audit row or a log line.
 */

/** Least-privilege scope: the app can only see files it created (ADR / D-002 option A). */
export const DRIVE_REQUIRED_SCOPE = 'https://www.googleapis.com/auth/drive.file' as const;
/** Scopes the app will accept being granted. Anything broader is refused at connect time. */
export const DRIVE_ALLOWED_SCOPES: readonly string[] = [DRIVE_REQUIRED_SCOPE];

/** App property key stamped on every object the app creates so the server can find it itself. */
export const UPLOAD_MARKER_KEY = 'classoraUploadId' as const;

export interface DriveObject {
  readonly driveFileId: string;
  readonly name: string;
  readonly sizeBytes: number;
  /** Drive-reported MD5 (binary files only); null when Drive does not report one. */
  readonly md5: string | null;
  readonly mimeType: string | null;
  readonly trashed: boolean;
  readonly parents: readonly string[];
  /** Value of the `classoraUploadId` app property, when present. */
  readonly uploadMarker: string | null;
}

export interface CreateSessionInput {
  /** Opaque object name — never the user's file name (that lives in metadata only). */
  readonly objectName: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly uploadMarker: string;
  /** Drive folder to create the object in; defaults to the connection's root folder. */
  readonly parentDriveId?: string;
}

export interface ResumableSession {
  /** Short-lived bearer capability. Handed ONLY to the authenticated uploader; never logged. */
  readonly sessionUri: string;
  readonly expiresAt: Instant;
}

export interface ByteRange {
  /** Inclusive start offset. */
  readonly start: number;
  /** Inclusive end offset; undefined = to the end. */
  readonly end?: number | undefined;
}

export interface DriveStream {
  readonly status: 200 | 206;
  readonly contentLength: number | null;
  readonly contentRange: string | null;
  readonly body: ReadableStream<Uint8Array>;
}

export interface CopyObjectInput {
  readonly objectName: string;
  readonly parentDriveId?: string;
}

/** Everything the app does against Google Drive. Implementations never throw for provider errors. */
export interface DriveGateway {
  createResumableSession(input: CreateSessionInput): Promise<Result<ResumableSession, AppError>>;
  /** Close an unfinished session at Drive (best effort; sessions also expire on their own). */
  cancelSession(sessionUri: string): Promise<Result<void, AppError>>;
  findByUploadMarker(marker: string): Promise<Result<readonly DriveObject[], AppError>>;
  getObject(driveFileId: string): Promise<Result<DriveObject, AppError>>;
  /** First `maxBytes` bytes (magic-byte sniffing). */
  readHead(driveFileId: string, maxBytes: number): Promise<Result<Uint8Array, AppError>>;
  openStream(driveFileId: string, range?: ByteRange): Promise<Result<DriveStream, AppError>>;
  /** Move to Drive trash (recoverable). Never a permanent delete. */
  trashObject(driveFileId: string): Promise<Result<void, AppError>>;
  copyObject(driveFileId: string, input: CopyObjectInput): Promise<Result<DriveObject, AppError>>;
}

export const DRIVE_CONNECTION_STATUSES = ['active', 'revoked', 'error'] as const;
export type DriveConnectionStatus = (typeof DRIVE_CONNECTION_STATUSES)[number];

/** Server-only row (proposed table `drive_connections`; NOT in migrations 001–008). */
export interface DriveConnectionRecord {
  readonly id: string;
  readonly provider: 'google_drive';
  readonly accountLabel: string;
  readonly rootFolderDriveId: string;
  readonly scopes: readonly string[];
  /** Ciphertext only; plaintext refresh tokens are never stored or returned. */
  readonly refreshTokenCiphertext: string;
  readonly keyId: string;
  readonly status: DriveConnectionStatus;
  readonly connectedBy: UserId;
  readonly connectedAt: Instant;
  readonly revokedAt: Instant | null;
}

/** Persistence port. The Supabase adapter is NOT implemented until Member 1 locks the schema. */
export interface DriveConnectionStore {
  getActive(): Promise<DriveConnectionRecord | null>;
  /** Make `record` the one active connection (any previous active connection becomes revoked). */
  saveActive(record: DriveConnectionRecord): Promise<void>;
  setStatus(id: string, status: DriveConnectionStatus, at: Instant): Promise<void>;
}

/** Browser-safe status DTO (module-local; see proposals/member-4/CONTRACT_PROPOSALS.md). */
export interface DriveStatusDto {
  readonly configuration: 'disabled' | 'configured';
  readonly connection: 'none' | DriveConnectionStatus;
  readonly accountLabel: string | null;
  readonly connectedAt: Instant | null;
}

export type Clock = () => Date;

/** Server-only row of a user's own Google Drive connection (table `personal_drive_connections`). */
export interface PersonalDriveRecord {
  readonly userId: UserId;
  /** Google display name (not necessarily an e-mail). */
  readonly accountLabel: string;
  readonly rootFolderDriveId: string | null;
  readonly scopes: readonly string[];
  /** Ciphertext only; null once the connection is revoked (disconnect wipes it). */
  readonly refreshTokenCiphertext: string | null;
  readonly keyId: string;
  readonly status: DriveConnectionStatus;
  readonly connectedAt: Instant;
  readonly revokedAt: Instant | null;
}

export interface PersonalDriveStore {
  get(userId: UserId): Promise<PersonalDriveRecord | null>;
  /** Connect / re-connect: replaces any previous row of the user. */
  save(record: PersonalDriveRecord): Promise<void>;
  /** `revoked` wipes the ciphertext. `active` is never reachable this way (needs a new consent). */
  setStatus(userId: UserId, status: 'error' | 'revoked', at: Instant): Promise<void>;
}
