import { FileId, FolderId, UserId, type FileRecord, type Folder } from '@/shared/contracts';
import type { StoredFile, StoredFileVersion, StoredFolder, StoredGrant } from '../types';
import type { GrantAccess } from '../types';

export const downloadPathFor = (id: string): string => `/api/v1/files/${id}/download`;

/** Latest complete version, else the newest version (owner-visible pending/failed states). */
export function currentVersion(versions: readonly StoredFileVersion[]): StoredFileVersion | null {
  const sorted = [...versions].sort((a, b) => b.versionNo - a.versionNo);
  return sorted.find((v) => v.uploadState === 'complete') ?? sorted[0] ?? null;
}

/** The ONLY browser-visible file shape. Built field by field so no server-only column can leak. */
export function toFileRecord(file: StoredFile, version: StoredFileVersion): FileRecord {
  return {
    id: FileId.parse(file.id),
    ownerId: UserId.parse(file.ownerId),
    folderId: file.folderId === null ? null : FolderId.parse(file.folderId),
    academicYearId: file.academicYearId,
    purpose: file.purpose,
    displayName: file.displayName,
    visibility: file.visibility,
    uploadState: version.uploadState,
    mimeType: version.mimeType,
    sizeBytes: version.sizeBytes,
    versionNo: version.versionNo,
    storageTarget: file.storageTarget ?? 'owner_drive',
    createdAt: file.createdAt,
    downloadPath: downloadPathFor(file.id),
  };
}

export const toFolderView = (f: StoredFolder): Folder => ({
  id: f.id,
  parentId: f.parentId,
  name: f.name,
  visibility: f.visibility,
});

/** Module-local response shape for share lists (proposal; not a shared contract). */
export interface GrantView {
  readonly id: string;
  readonly granteeUserId: UserId;
  readonly access: GrantAccess;
  readonly grantedAt: string;
  readonly expiresAt: string | null;
}

export const toGrantView = (g: StoredGrant): GrantView => ({
  id: g.id,
  granteeUserId: g.granteeUserId,
  access: g.access,
  grantedAt: g.grantedAt,
  expiresAt: g.expiresAt,
});
