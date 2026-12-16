import { z } from 'zod';
import type {
  AcademicYearId,
  FileId,
  FilePurpose,
  FolderId,
  Instant,
  UploadStateValue,
  UserId,
  Visibility,
} from './shared-types';

/**
 * Module-local persistence types (SERVER-SIDE ONLY). They back the proposed tables `files`, `file_versions`,
 * `drive_objects`, `upload_sessions`, `folders` and `file_permissions` from Account-1 DATABASE_SCHEMA.md §6.
 * None of those tables exists in migrations 001–008, so only in-memory adapters exist today.
 * Browser-visible shapes are ONLY the shared `FileRecord` / `Folder` contracts.
 */

/** File versions have no shared branded id yet; this keeps them from being mixed with other uuids. */
export const FileVersionId = z.string().uuid().brand<'FileVersionId'>();
export type FileVersionId = z.infer<typeof FileVersionId>;

export interface StoredFile {
  readonly id: FileId;
  readonly ownerId: UserId;
  readonly folderId: FolderId | null;
  readonly academicYearId: AcademicYearId | null;
  readonly purpose: FilePurpose;
  readonly displayName: string;
  readonly visibility: Visibility;
  /** Where the bytes live (D-V2-003). Absent on pre-v2 rows/fixtures = 'owner_drive'; the Phase-3 adapters set it explicitly. */
  readonly storageTarget?: 'owner_drive' | 'personal_drive';
  readonly createdAt: Instant;
  readonly updatedAt: Instant;
  readonly deletedAt: Instant | null;
  readonly deletedBy: UserId | null;
}

export interface StoredFileVersion {
  readonly id: FileVersionId;
  readonly fileId: FileId;
  readonly versionNo: number;
  /** Declared at init; replaced by the server-detected type on completion. */
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly uploadState: UploadStateValue;
  readonly createdBy: UserId;
  readonly createdAt: Instant;
}

/** Server-only Drive reference (proposed `drive_objects`). Never serialized to clients. */
export interface StoredDriveObject {
  readonly fileVersionId: FileVersionId;
  readonly driveFileId: string;
  readonly driveMd5: string | null;
  readonly driveSizeBytes: number;
  readonly verifiedAt: Instant;
}

export const UPLOAD_SESSION_STATES = [
  'open',
  'completed',
  'cancelled',
  'expired',
  'failed',
] as const;
export type UploadSessionState = (typeof UPLOAD_SESSION_STATES)[number];

/** Server-only (proposed `upload_sessions`). The session URI is stored encrypted and never logged. */
export interface StoredUploadSession {
  readonly id: string;
  readonly fileVersionId: FileVersionId;
  readonly fileId: FileId;
  readonly createdBy: UserId;
  readonly sessionUriCiphertext: string;
  readonly keyId: string;
  readonly expectedSizeBytes: number;
  readonly expectedMimeType: string;
  readonly state: UploadSessionState;
  readonly expiresAt: Instant;
  readonly createdAt: Instant;
}

export const GRANT_ACCESS = ['read', 'write'] as const;
export type GrantAccess = (typeof GRANT_ACCESS)[number];

export type ShareTarget =
  | { readonly kind: 'file'; readonly id: FileId }
  | { readonly kind: 'folder'; readonly id: FolderId };

/** Proposed `file_permissions` row. */
export interface StoredGrant {
  readonly id: string;
  readonly target: ShareTarget;
  readonly granteeUserId: UserId;
  readonly access: GrantAccess;
  readonly grantedBy: UserId;
  readonly grantedAt: Instant;
  readonly expiresAt: Instant | null;
  readonly revokedAt: Instant | null;
}

export interface StoredFolder {
  readonly id: FolderId;
  readonly parentId: FolderId | null;
  readonly academicYearId: AcademicYearId | null;
  readonly ownerId: UserId;
  readonly name: string;
  readonly visibility: Visibility;
  /** D-019: folder shares reach descendants only where inheritance is on. */
  readonly inheritPermissions: boolean;
  readonly createdAt: Instant;
  readonly deletedAt: Instant | null;
}
