/**
 * Row shapes and mapping shared by the files adapters (user-scoped reads + service-role ops).
 * `ops.files_*` return `to_jsonb(row)`: snake_case columns, timestamps like `2026-…+00:00`.
 * Everything is normalised to ISO-8601 with milliseconds ('Z'), the format every API cursor uses.
 */
import { z } from 'zod';
import {
  AcademicYearId,
  FILE_PURPOSES,
  FILE_VISIBILITIES,
  FileId,
  FolderId,
  UPLOAD_STATES,
  UserId,
} from '@/shared/contracts';
import {
  FileVersionId,
  UPLOAD_SESSION_STATES,
  type FileStore,
  type FolderStore,
  type GranteeDirectory,
  type ShareStore,
  type StoredDriveObject,
  type StoredFile,
  type StoredFileVersion,
  type StoredFolder,
  type StoredGrant,
  type StoredUploadSession,
  type UploadStore,
} from '@/modules/files';

export const iso = (v: string): string => new Date(v).toISOString();
const isoOrNull = (v: string | null): string | null => (v === null ? null : iso(v));

const uuid = z.string().uuid();
const ts = z.string().min(1);

/** Error carrying only a function name + SQLSTATE: never row data, never ciphertext. */
export class FilesStoreError extends Error {
  constructor(
    readonly fn: string,
    readonly code: string | null,
  ) {
    super(`files: ${fn} failed${code === null ? '' : ` (${code})`}`);
    this.name = 'FilesStoreError';
  }
}

export const FileRow = z.object({
  id: uuid,
  owner_id: uuid,
  folder_id: uuid.nullable(),
  academic_year_id: uuid.nullable(),
  purpose: z.enum(FILE_PURPOSES),
  display_name: z.string(),
  visibility: z.enum(FILE_VISIBILITIES),
  storage_target: z.enum(['owner_drive', 'personal_drive']),
  created_at: ts,
  updated_at: ts,
  deleted_at: ts.nullable(),
  deleted_by: uuid.nullable(),
});
/** Columns a CLIENT may select from `files` (no Drive ids exist on this table). */
export const FILE_COLUMNS =
  'id,owner_id,folder_id,academic_year_id,purpose,display_name,visibility,storage_target,created_at,updated_at,deleted_at,deleted_by';

export const toStoredFile = (r: z.infer<typeof FileRow>): StoredFile => ({
  id: FileId.parse(r.id),
  ownerId: UserId.parse(r.owner_id),
  folderId: r.folder_id === null ? null : FolderId.parse(r.folder_id),
  academicYearId: r.academic_year_id === null ? null : AcademicYearId.parse(r.academic_year_id),
  purpose: r.purpose,
  displayName: r.display_name,
  visibility: r.visibility,
  storageTarget: r.storage_target,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
  deletedAt: isoOrNull(r.deleted_at),
  deletedBy: r.deleted_by === null ? null : UserId.parse(r.deleted_by),
});

export const VersionRow = z.object({
  id: uuid,
  file_id: uuid,
  version_no: z.number().int(),
  mime_type: z.string(),
  size_bytes: z.number().int().nonnegative(),
  upload_state: z.enum(UPLOAD_STATES),
  created_by: uuid,
  created_at: ts,
});
export const toStoredVersion = (r: z.infer<typeof VersionRow>): StoredFileVersion => ({
  id: FileVersionId.parse(r.id),
  fileId: FileId.parse(r.file_id),
  versionNo: r.version_no,
  mimeType: r.mime_type,
  sizeBytes: r.size_bytes,
  uploadState: r.upload_state,
  createdBy: UserId.parse(r.created_by),
  createdAt: iso(r.created_at),
});

export const DriveObjectRow = z.object({
  file_version_id: uuid,
  drive_file_id: z.string(),
  drive_md5: z.string().nullable(),
  drive_size_bytes: z.number().int().nonnegative(),
  verified_at: ts,
});
export const toDriveObject = (r: z.infer<typeof DriveObjectRow>): StoredDriveObject => ({
  fileVersionId: FileVersionId.parse(r.file_version_id),
  driveFileId: r.drive_file_id,
  driveMd5: r.drive_md5,
  driveSizeBytes: r.drive_size_bytes,
  verifiedAt: iso(r.verified_at),
});

export const SessionRow = z.object({
  id: uuid,
  file_version_id: uuid,
  file_id: uuid,
  created_by: uuid,
  session_uri_ciphertext: z.string(),
  key_id: z.string(),
  expected_size_bytes: z.number().int().nonnegative(),
  expected_mime_type: z.string(),
  state: z.enum(UPLOAD_SESSION_STATES),
  expires_at: ts,
  created_at: ts,
});
export const toStoredSession = (r: z.infer<typeof SessionRow>): StoredUploadSession => ({
  id: r.id,
  fileVersionId: FileVersionId.parse(r.file_version_id),
  fileId: FileId.parse(r.file_id),
  createdBy: UserId.parse(r.created_by),
  sessionUriCiphertext: r.session_uri_ciphertext,
  keyId: r.key_id,
  expectedSizeBytes: r.expected_size_bytes,
  expectedMimeType: r.expected_mime_type,
  state: r.state,
  expiresAt: iso(r.expires_at),
  createdAt: iso(r.created_at),
});

export const FolderRow = z.object({
  id: uuid,
  parent_id: uuid.nullable(),
  academic_year_id: uuid.nullable(),
  owner_id: uuid,
  name: z.string(),
  visibility: z.enum(FILE_VISIBILITIES),
  inherit_permissions: z.boolean(),
  created_at: ts,
  deleted_at: ts.nullable(),
});
export const FOLDER_COLUMNS =
  'id,parent_id,academic_year_id,owner_id,name,visibility,inherit_permissions,created_at,deleted_at';
export const toStoredFolder = (r: z.infer<typeof FolderRow>): StoredFolder => ({
  id: FolderId.parse(r.id),
  parentId: r.parent_id === null ? null : FolderId.parse(r.parent_id),
  academicYearId: r.academic_year_id === null ? null : AcademicYearId.parse(r.academic_year_id),
  ownerId: UserId.parse(r.owner_id),
  name: r.name,
  visibility: r.visibility,
  inheritPermissions: r.inherit_permissions,
  createdAt: iso(r.created_at),
  deletedAt: isoOrNull(r.deleted_at),
});

export const GrantRow = z.object({
  id: uuid,
  kind: z.enum(['file', 'folder']),
  target_id: uuid,
  grantee_user_id: uuid,
  access: z.enum(['read', 'write']),
  granted_by: uuid,
  granted_at: ts,
  expires_at: ts.nullable(),
  revoked_at: ts.nullable(),
});
export const toStoredGrant = (r: z.infer<typeof GrantRow>): StoredGrant => ({
  id: r.id,
  target:
    r.kind === 'file'
      ? { kind: 'file', id: FileId.parse(r.target_id) }
      : { kind: 'folder', id: FolderId.parse(r.target_id) },
  granteeUserId: UserId.parse(r.grantee_user_id),
  access: r.access,
  grantedBy: UserId.parse(r.granted_by),
  grantedAt: iso(r.granted_at),
  expiresAt: isoOrNull(r.expires_at),
  revokedAt: isoOrNull(r.revoked_at),
});
export const TargetRow = z.object({ kind: z.enum(['file', 'folder']), id: uuid });

/** Everything the service needs that is NOT a user-scoped list read (implemented by ops-files.ts). */
export interface FilesServerOps
  extends Omit<FileStore, 'listFiles'>, UploadStore, Omit<FolderStore, 'listFolders'>, ShareStore {
  getAccountStatus: GranteeDirectory['getAccountStatus'];
}
