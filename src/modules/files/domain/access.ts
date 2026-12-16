import type {
  AuthContext,
  ClassroomPort,
  FileReferenceResolver,
  PermissionKey,
} from '@/shared/contracts';
import type { FileId, FolderId } from '../shared-types';
import type { FolderStore, ShareStore } from '../ports';
import type { StoredFile, StoredFileVersion, StoredFolder } from '../types';
import { isServable } from './upload-state';

export type FileAction = 'view' | 'download' | 'write' | 'manage';
export type FolderAction = 'view' | 'write' | 'manage';
export type AccessVia =
  'owner' | 'grant' | 'folder_grant' | 'class' | 'admin_only' | 'reference' | 'library_manager';
export interface AccessDecision {
  readonly allowed: boolean;
  readonly via: AccessVia | null;
}

const DENY: AccessDecision = { allowed: false, via: null };
const allow = (via: AccessVia): AccessDecision => ({ allowed: true, via });

export interface AccessDeps {
  readonly classroom: ClassroomPort;
  readonly folders: Pick<FolderStore, 'getFolder'>;
  readonly shares: Pick<ShareStore, 'getActiveGrant'>;
  readonly references: readonly FileReferenceResolver[];
  readonly now: () => Date;
  /** Hard cap on folder-chain walks (also protects against a corrupted, cyclic store). */
  readonly maxFolderDepth: number;
}

const has = (ctx: AuthContext, key: PermissionKey): boolean => ctx.permissions.has(key);
const MANAGED_PURPOSES: readonly StoredFile['purpose'][] = [
  'library',
  'lesson_resource',
  'assignment_resource',
];

/**
 * The single decision function for file/folder access. Every server path (list, get, download, attach,
 * share, edit) calls it; UI hiding is never authorization. Denials are indistinguishable from "not found".
 *
 * Invariants enforced here (PERMISSION_MATRIX INV-09/INV-10, D-019, D-028):
 *  - no blanket admin/Owner read of someone else's private file;
 *  - folder shares never reach `private` files and only descend through folders with inheritance on;
 *  - archived-year reads need HISTORICAL membership and a currently approved account; writes never;
 *  - only `complete` versions are ever served.
 */
export function createAccessPolicy(deps: AccessDeps) {
  type YearGate =
    { bound: false } | { bound: true; archived: boolean; active: boolean } | 'missing';

  async function yearGate(yearId: StoredFile['academicYearId']): Promise<YearGate> {
    if (yearId === null) return { bound: false };
    const year = await deps.classroom.getYear(yearId);
    if (year === null) return 'missing';
    return { bound: true, archived: year.status === 'archived', active: year.status === 'active' };
  }

  async function isEligibleMember(
    ctx: AuthContext,
    yearId: StoredFile['academicYearId'],
    gate: Exclude<YearGate, 'missing'>,
  ) {
    if (!gate.bound || yearId === null) return true; // year-independent content: any approved user
    return gate.archived
      ? deps.classroom.wasMember(ctx.userId, yearId)
      : deps.classroom.isCurrentMember(ctx.userId, yearId);
  }

  /** D-019: does an active grant on this folder or an inheriting ancestor reach a file in `folderId`? */
  async function folderChainGrant(
    ctx: AuthContext,
    folderId: FolderId,
    needWrite: boolean,
  ): Promise<boolean> {
    let cursor: FolderId | null = folderId;
    let inheritOk = true; // the file's own folder always counts; ancestors only through inheriting folders
    const seen = new Set<FolderId>();
    let depth = 0;
    while (cursor !== null && depth <= deps.maxFolderDepth) {
      if (seen.has(cursor)) return false;
      seen.add(cursor);
      const folder: StoredFolder | null = await deps.folders.getFolder(cursor);
      if (folder === null || folder.deletedAt !== null) return false;
      if (inheritOk) {
        const grant = await deps.shares.getActiveGrant(
          { kind: 'folder', id: folder.id },
          ctx.userId,
          deps.now().toISOString(),
        );
        if (grant !== null && (!needWrite || grant.access === 'write')) return true;
      }
      inheritOk = inheritOk && folder.inheritPermissions;
      cursor = folder.parentId;
      depth += 1;
    }
    return false;
  }

  async function decideFile(
    ctx: AuthContext,
    file: StoredFile,
    version: StoredFileVersion | null,
    action: FileAction,
  ): Promise<AccessDecision> {
    if (ctx.accountStatus !== 'approved' || file.deletedAt !== null) return DENY;
    const servable = version !== null && isServable(version.uploadState);
    const reads = action === 'view' || action === 'download';
    if (action === 'download' && !servable) return DENY;

    const gate = await yearGate(file.academicYearId);
    if (gate === 'missing') return DENY;
    const mutating = action === 'write' || action === 'manage';
    if (mutating && gate.bound && !gate.active) return DENY; // archived/planned years are read-only

    const isOwner = file.ownerId === ctx.userId;
    if (isOwner) {
      // An owner may always see their own metadata; archive reads still require having been a member.
      if (reads && gate.bound && gate.archived && file.academicYearId !== null) {
        if (!(await deps.classroom.wasMember(ctx.userId, file.academicYearId))) return DENY;
      }
      return allow('owner');
    }
    if (reads && !servable) return DENY; // others never see pending/failed/quarantined uploads

    if (reads) {
      for (const resolver of deps.references) {
        if (await resolver.canReadViaReference(ctx.userId, file.id)) return allow('reference');
      }
    }

    if (file.visibility === 'admin_only') {
      return reads && has(ctx, 'files.view_admin_only') ? allow('admin_only') : DENY;
    }

    const eligible = await isEligibleMember(ctx, file.academicYearId, gate);

    // Explicit shares work for private/shared/class files alike (D-019: private needs explicit sharing).
    const grant = await deps.shares.getActiveGrant(
      { kind: 'file', id: file.id },
      ctx.userId,
      deps.now().toISOString(),
    );
    if (grant !== null && eligible) {
      if (reads) return allow('grant');
      if (action === 'write' && grant.access === 'write') return allow('grant');
    }

    if (reads && eligible && file.visibility === 'shared' && file.folderId !== null) {
      if (await folderChainGrant(ctx, file.folderId, false)) return allow('folder_grant');
    }
    if (action === 'write' && eligible && file.visibility === 'shared' && file.folderId !== null) {
      if (await folderChainGrant(ctx, file.folderId, true)) return allow('folder_grant');
    }

    if (reads && eligible && file.visibility === 'class') return allow('class');

    if (
      mutating &&
      file.visibility === 'class' &&
      MANAGED_PURPOSES.includes(file.purpose) &&
      has(ctx, 'files.manage_library')
    ) {
      return allow('library_manager');
    }
    return DENY;
  }

  async function decideFolder(
    ctx: AuthContext,
    folder: StoredFolder,
    action: FolderAction,
  ): Promise<AccessDecision> {
    if (ctx.accountStatus !== 'approved' || folder.deletedAt !== null) return DENY;
    const gate = await yearGate(folder.academicYearId);
    if (gate === 'missing') return DENY;
    if (action !== 'view' && gate.bound && !gate.active) return DENY;

    if (folder.ownerId === ctx.userId) return allow('owner');
    if (folder.visibility === 'admin_only')
      return action === 'view' && has(ctx, 'files.view_admin_only') ? allow('admin_only') : DENY;
    if (folder.visibility === 'private') return DENY;

    const eligible = await isEligibleMember(ctx, folder.academicYearId, gate);
    if (!eligible) return DENY;
    if (folder.visibility === 'class') {
      if (action === 'view') return allow('class');
      return has(ctx, 'files.manage_library') ? allow('library_manager') : DENY;
    }
    // shared: explicit grant on this folder or an inheriting ancestor
    if (await folderChainGrant(ctx, folder.id, action !== 'view')) return allow('folder_grant');
    return DENY;
  }

  /** `files.moderate`: remove OTHER users' class-visible files only; never reads, never private. */
  function canModerateRemove(ctx: AuthContext, file: StoredFile): boolean {
    return (
      ctx.accountStatus === 'approved' &&
      has(ctx, 'files.moderate') &&
      file.visibility === 'class' &&
      file.ownerId !== ctx.userId
    );
  }

  return { decideFile, decideFolder, canModerateRemove };
}

export type AccessPolicy = ReturnType<typeof createAccessPolicy>;
export type { FileId };
