import type { AppError, AuthContext, Result } from '@/shared/contracts';
import type { UserId, AcademicYearId, FileId, FolderId, Instant } from './shared-types';
import type {
  FileVersionId,
  ShareTarget,
  StoredDriveObject,
  StoredFile,
  StoredFileVersion,
  StoredFolder,
  StoredGrant,
  StoredUploadSession,
  UploadSessionState,
} from './types';

/**
 * Persistence ports (module-owned). The Supabase adapter is NOT implemented: the tables they would query
 * (`files`, `file_versions`, `drive_objects`, `upload_sessions`, `folders`, `file_permissions`) do not exist
 * in migrations 001–008. See docs/proposals/member-4/SCHEMA_PROPOSAL.md. In-memory fakes live in `testing/`.
 */

export interface FileListFilter {
  readonly ownerId?: UserId;
  readonly folderId?: FolderId | null;
  readonly academicYearId?: AcademicYearId;
  readonly purpose?: StoredFile['purpose'];
  /** Keyset cursor: (createdAt, id) strictly before this pair, newest first. */
  readonly before?: { readonly createdAt: Instant; readonly id: FileId };
  readonly limit: number;
}

export interface FileStore {
  insertFile(file: StoredFile): Promise<void>;
  getFile(id: FileId): Promise<StoredFile | null>;
  /** Candidate rows only; the service filters each row through the access policy. */
  listFiles(filter: FileListFilter): Promise<StoredFile[]>;
  updateFile(
    id: FileId,
    patch: Partial<
      Pick<
        StoredFile,
        'displayName' | 'folderId' | 'visibility' | 'updatedAt' | 'deletedAt' | 'deletedBy'
      >
    >,
  ): Promise<void>;
  countFilesInFolder(folderId: FolderId): Promise<number>;

  insertVersion(version: StoredFileVersion): Promise<void>;
  getVersion(id: FileVersionId): Promise<StoredFileVersion | null>;
  listVersions(fileId: FileId): Promise<StoredFileVersion[]>;
  updateVersion(
    id: FileVersionId,
    patch: Partial<Pick<StoredFileVersion, 'uploadState' | 'mimeType' | 'sizeBytes'>>,
  ): Promise<void>;

  getDriveObject(versionId: FileVersionId): Promise<StoredDriveObject | null>;
  /** Sum of `complete` version sizes owned by the user (quota). */
  sumCompleteBytes(userId: UserId): Promise<number>;
  /**
   * Atomically: version -> complete (+ detected mime/size), drive object stored. In SQL this is ONE
   * transaction; nothing is trusted unless it all commits.
   */
  commitVerifiedUpload(args: {
    versionId: FileVersionId;
    sessionId: string;
    detectedMimeType: string;
    sizeBytes: number;
    driveObject: StoredDriveObject;
    updatedAt: Instant;
  }): Promise<void>;
}

export interface UploadStore {
  insertSession(session: StoredUploadSession): Promise<void>;
  getSession(id: string): Promise<StoredUploadSession | null>;
  findOpenSessionForVersion(versionId: FileVersionId): Promise<StoredUploadSession | null>;
  setSessionState(id: string, state: UploadSessionState): Promise<void>;
  countOpenSessions(userId: UserId, now: Instant): Promise<number>;
  /** Sessions open or terminal for cleanup jobs. */
  listExpiredOpenSessions(now: Instant, limit: number): Promise<StoredUploadSession[]>;
}

export interface FolderStore {
  insertFolder(folder: StoredFolder): Promise<void>;
  getFolder(id: FolderId): Promise<StoredFolder | null>;
  listFolders(filter: {
    parentId: FolderId | null;
    academicYearId?: AcademicYearId | undefined;
    limit: number;
  }): Promise<StoredFolder[]>;
  /** Every non-deleted folder (depth/cycle validation on small hierarchies; SQL uses a recursive CTE). */
  listChildren(parentId: FolderId): Promise<StoredFolder[]>;
  updateFolder(
    id: FolderId,
    patch: Partial<
      Pick<StoredFolder, 'name' | 'parentId' | 'visibility' | 'inheritPermissions' | 'deletedAt'>
    >,
  ): Promise<void>;
  /** Sibling-name uniqueness (case-insensitive, same parent+year, not deleted). */
  siblingNameExists(args: {
    parentId: FolderId | null;
    academicYearId: AcademicYearId | null;
    name: string;
    excludeId?: FolderId;
  }): Promise<boolean>;
}

export interface ShareStore {
  /** Active (not revoked, not expired at `now`) grants on a target. */
  listActiveGrants(target: ShareTarget, now: Instant): Promise<StoredGrant[]>;
  /** Active grant of one user on a target, if any. */
  getActiveGrant(target: ShareTarget, userId: UserId, now: Instant): Promise<StoredGrant | null>;
  /** Targets with an active grant for this user (reverse lookup for the "shared with me" list). */
  listGrantedTargets(userId: UserId, now: Instant): Promise<ShareTarget[]>;
  /** Replace the active grant set of a target (revokes removed grants). One transaction in SQL. */
  replaceGrants(
    target: ShareTarget,
    next: readonly StoredGrant[],
    revokedAt: Instant,
  ): Promise<{ added: number; revoked: number }>;
}

export interface FilesRepositories {
  readonly files: FileStore;
  readonly uploads: UploadStore;
  readonly folders: FolderStore;
  readonly shares: ShareStore;
}

/**
 * Who a share may target. The shared contracts have no profile lookup port yet; Member 2's identity module
 * should provide one (proposal: `UserDirectoryPort`). Only status + existence are needed — never email.
 */
export interface GranteeDirectory {
  getAccountStatus(
    userId: UserId,
  ): Promise<'pending' | 'approved' | 'rejected' | 'suspended' | 'disabled' | null>;
}

/** Cooperative, non-secret clock + id seams so tests are deterministic. */
export interface Seams {
  now(): Date;
  newId(): string;
}

export type Authenticate = (request: Request) => Promise<Result<AuthContext, AppError>>;
