import {
  FolderId,
  appError,
  err,
  ok,
  type AcademicYearId,
  type AppError,
  type AuditService,
  type AuthContext,
  type AuthorizationService,
  type ClassroomPort,
  type Folder,
  type Result,
} from '@/shared/contracts';
import { notFound } from '@/platform/authz';
import { randomUuid } from '@/modules/drive';
import type { AccessPolicy } from '../domain/access';
import { normalizeFolderName, validateFolderPlacement } from '../domain/folders';
import { DEFAULT_UPLOAD_POLICY, type UploadPolicy } from '../domain/policy';
import type { FilesRepositories, GranteeDirectory, Seams } from '../ports';
import type {
  CreateFolderRequest,
  ListFoldersQuery,
  SetSharesRequest,
  UpdateFolderRequest,
} from '../schemas';
import type { StoredFolder } from '../types';
import { replaceGrants, type GrantDeps } from './grants';
import { toFolderView, toGrantView, type GrantView } from './view';

export interface FolderServiceDeps {
  readonly repos: FilesRepositories;
  readonly classroom: ClassroomPort;
  readonly authz: Pick<AuthorizationService, 'assertYearWritable'>;
  readonly access: AccessPolicy;
  readonly audit: AuditService;
  readonly directory: GranteeDirectory;
  readonly policy?: Partial<UploadPolicy>;
  readonly seams?: Partial<Seams>;
}

export interface FolderService {
  listFolders(
    ctx: AuthContext,
    query: ListFoldersQuery,
  ): Promise<Result<{ items: Folder[]; nextCursor: null }, AppError>>;
  createFolder(ctx: AuthContext, req: CreateFolderRequest): Promise<Result<Folder, AppError>>;
  updateFolder(
    ctx: AuthContext,
    id: FolderId,
    patch: UpdateFolderRequest,
  ): Promise<Result<Folder, AppError>>;
  deleteFolder(ctx: AuthContext, id: FolderId): Promise<Result<void, AppError>>;
  listShares(ctx: AuthContext, id: FolderId): Promise<Result<GrantView[], AppError>>;
  setShares(
    ctx: AuthContext,
    id: FolderId,
    req: SetSharesRequest,
  ): Promise<Result<GrantView[], AppError>>;
}

const conflict = (key: string): AppError => appError('CONFLICT', key);
const forbidden = (): AppError => appError('FORBIDDEN', 'auth.forbidden');
const approved = (ctx: AuthContext): Result<void, AppError> =>
  ctx.accountStatus === 'approved'
    ? ok(undefined)
    : err(appError('ACCOUNT_PENDING', 'auth.account_not_approved'));

export function createFolderService(deps: FolderServiceDeps): FolderService {
  const policy: UploadPolicy = { ...DEFAULT_UPLOAD_POLICY, ...deps.policy };
  const now = deps.seams?.now ?? (() => new Date());
  const newId = deps.seams?.newId ?? randomUuid;
  const { repos, access } = deps;
  const grantDeps: GrantDeps = {
    classroom: deps.classroom,
    directory: deps.directory,
    shares: repos.shares,
    now,
    newId,
    maxGrants: policy.maxGrantsPerTarget,
  };

  /** Load `start` and its ancestors into a parent map so placement checks can stay synchronous. */
  async function parentMap(start: FolderId | null): Promise<Map<FolderId, FolderId | null>> {
    const map = new Map<FolderId, FolderId | null>();
    let cursor = start;
    while (cursor !== null && !map.has(cursor) && map.size <= policy.maxFolderDepth + 1) {
      const f = await repos.folders.getFolder(cursor);
      if (f === null) break;
      map.set(f.id, f.parentId);
      cursor = f.parentId;
    }
    return map;
  }

  /** Height of the subtree below `id` (0 for a leaf), bounded to defend against corrupted data. */
  async function subtreeHeight(id: FolderId, depth = 0): Promise<number> {
    if (depth > policy.maxFolderDepth) return depth;
    let height = 0;
    for (const child of await repos.folders.listChildren(id))
      height = Math.max(height, 1 + (await subtreeHeight(child.id, depth + 1)));
    return height;
  }

  const visibilityAllowed = (ctx: AuthContext, v: StoredFolder['visibility']): boolean =>
    v === 'class'
      ? ctx.permissions.has('files.manage_library')
      : v === 'admin_only'
        ? ctx.permissions.has('files.view_admin_only')
        : true;

  async function writable(yearId: AcademicYearId | null): Promise<Result<void, AppError>> {
    return yearId === null ? ok(undefined) : deps.authz.assertYearWritable(yearId);
  }

  async function loadManageable(
    ctx: AuthContext,
    id: FolderId,
  ): Promise<Result<StoredFolder, AppError>> {
    const folder = await repos.folders.getFolder(id);
    if (folder === null) return err(notFound());
    const d = await access.decideFolder(ctx, folder, 'manage');
    // Distinguish "can see but not manage" only for users who can already see it.
    if (!d.allowed) {
      if (!(await access.decideFolder(ctx, folder, 'view')).allowed) return err(notFound());
      // Visible but not manageable: an archived/planned year is the more useful answer than a bare 403.
      const w = await writable(folder.academicYearId);
      return w.ok ? err(forbidden()) : w;
    }
    return ok(folder);
  }

  return {
    async listFolders(ctx, query) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const rows = await repos.folders.listFolders({
        parentId: query.parentId ?? null,
        academicYearId: query.academicYearId,
        limit: query.limit,
      });
      const items: Folder[] = [];
      for (const f of rows)
        if ((await access.decideFolder(ctx, f, 'view')).allowed) items.push(toFolderView(f));
      return ok({ items, nextCursor: null });
    },

    async createFolder(ctx, req) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const name = normalizeFolderName(req.name);
      if (!name.ok) return name;
      const parentId = req.parentId ?? null;
      const parent = parentId === null ? null : await repos.folders.getFolder(parentId);
      if (parentId !== null) {
        if (parent === null) return err(notFound());
        if (!(await access.decideFolder(ctx, parent, 'write')).allowed) return err(notFound());
      }
      let yearId: AcademicYearId | null;
      if (parent !== null) {
        if (req.academicYearId !== undefined && req.academicYearId !== parent.academicYearId) {
          return err(
            appError('VALIDATION_FAILED', 'validation.failed', {
              details: [{ path: 'academicYearId', issue: 'parent_year_mismatch' }],
            }),
          );
        }
        yearId = parent.academicYearId;
      } else {
        yearId = req.academicYearId ?? (await deps.classroom.getActiveYear())?.id ?? null;
      }
      const w = await writable(yearId);
      if (!w.ok) return w;
      if (
        yearId !== null &&
        !ctx.permissions.has('files.manage_library') &&
        !(await deps.classroom.isCurrentMember(ctx.userId, yearId))
      ) {
        return err(forbidden());
      }
      const visibility = req.visibility ?? 'private';
      if (!visibilityAllowed(ctx, visibility)) return err(forbidden());

      const map = await parentMap(parentId);
      const placement = validateFolderPlacement({
        movingId: null,
        newParentId: parentId,
        parentOf: (id) => map.get(id) ?? null,
        subtreeHeight: 0,
        maxDepth: policy.maxFolderDepth,
      });
      if (!placement.ok) return placement;
      if (
        await repos.folders.siblingNameExists({
          parentId,
          academicYearId: yearId,
          name: name.value,
        })
      )
        return err(conflict('folders.name_taken'));

      const folder: StoredFolder = {
        id: FolderId.parse(newId()),
        parentId,
        academicYearId: yearId,
        ownerId: ctx.userId,
        name: name.value,
        visibility,
        inheritPermissions: req.inheritPermissions ?? true,
        createdAt: now().toISOString(),
        deletedAt: null,
      };
      await repos.folders.insertFolder(folder);
      return ok(toFolderView(folder));
    },

    async updateFolder(ctx, id, patch) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const loaded = await loadManageable(ctx, id);
      if (!loaded.ok) return loaded;
      const folder = loaded.value;
      const w = await writable(folder.academicYearId);
      if (!w.ok) return w;

      const next: {
        name?: string;
        parentId?: FolderId | null;
        visibility?: StoredFolder['visibility'];
        inheritPermissions?: boolean;
      } = {};
      if (patch.name !== undefined) {
        const n = normalizeFolderName(patch.name);
        if (!n.ok) return n;
        next.name = n.value;
      }
      if (patch.visibility !== undefined && patch.visibility !== folder.visibility) {
        if (!visibilityAllowed(ctx, patch.visibility)) return err(forbidden());
        next.visibility = patch.visibility;
      }
      if (patch.inheritPermissions !== undefined)
        next.inheritPermissions = patch.inheritPermissions;
      if (patch.parentId !== undefined && patch.parentId !== folder.parentId) {
        if (patch.parentId !== null) {
          const parent = await repos.folders.getFolder(patch.parentId);
          if (parent === null) return err(notFound());
          if (!(await access.decideFolder(ctx, parent, 'write')).allowed) return err(notFound());
          if (parent.academicYearId !== folder.academicYearId) {
            return err(
              appError('VALIDATION_FAILED', 'validation.failed', {
                details: [{ path: 'parentId', issue: 'folder_year_mismatch' }],
              }),
            );
          }
        }
        const map = await parentMap(patch.parentId);
        const placement = validateFolderPlacement({
          movingId: folder.id,
          newParentId: patch.parentId,
          parentOf: (x) => map.get(x) ?? null,
          subtreeHeight: await subtreeHeight(folder.id),
          maxDepth: policy.maxFolderDepth,
        });
        if (!placement.ok) return placement;
        next.parentId = patch.parentId;
      }
      const finalName = next.name ?? folder.name;
      const finalParent = next.parentId === undefined ? folder.parentId : next.parentId;
      if (
        (next.name !== undefined || next.parentId !== undefined) &&
        (await repos.folders.siblingNameExists({
          parentId: finalParent,
          academicYearId: folder.academicYearId,
          name: finalName,
          excludeId: folder.id,
        }))
      ) {
        return err(conflict('folders.name_taken'));
      }
      await repos.folders.updateFolder(id, next);
      return ok(toFolderView({ ...folder, ...next, name: finalName, parentId: finalParent }));
    },

    async deleteFolder(ctx, id) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const loaded = await loadManageable(ctx, id);
      if (!loaded.ok) return loaded;
      const w = await writable(loaded.value.academicYearId);
      if (!w.ok) return w;
      if (
        (await repos.folders.listChildren(id)).length > 0 ||
        (await repos.files.countFilesInFolder(id)) > 0
      ) {
        return err(conflict('folders.not_empty'));
      }
      await repos.folders.updateFolder(id, { deletedAt: now().toISOString() });
      return ok(undefined);
    },

    async listShares(ctx, id) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const folder = await repos.folders.getFolder(id);
      if (folder === null || folder.deletedAt !== null || folder.ownerId !== ctx.userId)
        return err(notFound());
      return ok(
        (await repos.shares.listActiveGrants({ kind: 'folder', id }, now().toISOString())).map(
          toGrantView,
        ),
      );
    },

    async setShares(ctx, id, req) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const folder = await repos.folders.getFolder(id);
      if (folder === null || folder.deletedAt !== null || folder.ownerId !== ctx.userId)
        return err(notFound());
      if (folder.visibility !== 'shared') return err(conflict('folders.not_shared'));
      const w = await writable(folder.academicYearId);
      if (!w.ok) return w;
      const result = await replaceGrants(
        grantDeps,
        ctx,
        { kind: 'folder', id },
        folder.academicYearId,
        req,
      );
      if (!result.ok) return result;
      await deps.audit.record(ctx, {
        action: result.value.added > 0 ? 'file.shared' : 'file.unshared',
        targetType: 'folder',
        targetId: id,
        metadata: { added: result.value.added, revoked: result.value.revoked },
      });
      return ok(result.value.grants);
    },
  };
}
