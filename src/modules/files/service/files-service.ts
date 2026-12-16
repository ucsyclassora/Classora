import {
  FileId,
  InitUploadResponse,
  appError,
  err,
  ok,
  type AcademicYearId,
  type AppError,
  type AuditService,
  type AuthContext,
  type AuthorizationService,
  type ClassroomPort,
  type FileRecord,
  type FileReferenceResolver,
  type InitUploadRequest,
  type Result,
} from '@/shared/contracts';
import { notFound } from '@/platform/authz';
import { RATE_LIMIT_RULES, type RateLimiter, type RateLimitRule } from '@/platform/rate-limit';
import type { Logger } from '@/platform/logging';
import {
  randomUuid,
  type DriveGateway,
  type DriveStream,
  type SecretBox,
  type ByteRange,
} from '@/modules/drive';
import { createAccessPolicy, type AccessPolicy } from '../domain/access';
import {
  ALLOWED_TYPES,
  DEFAULT_UPLOAD_POLICY,
  PURPOSE_RULES,
  checkDeclaredSize,
  checkDeclaredType,
  isInlineAllowed,
  normalizeDisplayName,
  safeContentType,
  type UploadPolicy,
} from '../domain/policy';
import { sniffContent } from '../domain/sniff';
import { canTransitionVersion } from '../domain/upload-state';
import type { FilesRepositories, GranteeDirectory, Seams } from '../ports';
import type {
  InitVersionRequest,
  ListFilesQuery,
  SetSharesRequest,
  UpdateFileRequest,
} from '../schemas';
import {
  FileVersionId,
  type StoredFile,
  type StoredFileVersion,
  type StoredUploadSession,
} from '../types';
import { replaceGrants, type GrantDeps } from './grants';
import { currentVersion, toFileRecord, toGrantView, type GrantView } from './view';

export const DOWNLOAD_RATE_RULE: RateLimitRule = {
  name: 'file_download',
  limit: 300,
  windowSeconds: 600,
};
const SNIFF_BYTES = 4096;

export interface DownloadPlan {
  readonly stream: DriveStream;
  readonly fileName: string;
  readonly contentType: string;
  readonly inline: boolean;
  readonly etag: string;
  readonly sizeBytes: number;
}

export interface FilePage {
  readonly items: FileRecord[];
  readonly nextCursor: string | null;
}

export interface FilesServiceDeps {
  readonly repos: FilesRepositories;
  readonly drive: DriveGateway;
  readonly vault: SecretBox;
  readonly classroom: ClassroomPort;
  readonly authz: Pick<AuthorizationService, 'requirePermission' | 'assertYearWritable'>;
  readonly audit: AuditService;
  readonly directory: GranteeDirectory;
  readonly references?: readonly FileReferenceResolver[];
  readonly rateLimiter: RateLimiter;
  readonly policy?: Partial<UploadPolicy>;
  readonly seams?: Partial<Seams>;
  readonly logger?: Pick<Logger, 'warn' | 'info'>;
}

export interface FilesService {
  initUpload(
    ctx: AuthContext,
    req: InitUploadRequest,
  ): Promise<Result<InitUploadResponse, AppError>>;
  initVersion(
    ctx: AuthContext,
    fileId: FileId,
    req: InitVersionRequest,
  ): Promise<Result<InitUploadResponse, AppError>>;
  /** Re-derive the init response of a still-open upload (idempotent replay). */
  resumeUpload(ctx: AuthContext, uploadId: string): Promise<Result<InitUploadResponse, AppError>>;
  completeUpload(ctx: AuthContext, uploadId: string): Promise<Result<FileRecord, AppError>>;
  cancelUpload(ctx: AuthContext, uploadId: string): Promise<Result<void, AppError>>;
  listFiles(ctx: AuthContext, query: ListFilesQuery): Promise<Result<FilePage, AppError>>;
  getFile(ctx: AuthContext, id: FileId): Promise<Result<FileRecord, AppError>>;
  openDownload(
    ctx: AuthContext,
    id: FileId,
    range?: ByteRange,
  ): Promise<Result<DownloadPlan, AppError>>;
  updateFile(
    ctx: AuthContext,
    id: FileId,
    patch: UpdateFileRequest,
  ): Promise<Result<FileRecord, AppError>>;
  deleteFile(ctx: AuthContext, id: FileId): Promise<Result<void, AppError>>;
  listShares(ctx: AuthContext, id: FileId): Promise<Result<GrantView[], AppError>>;
  setShares(
    ctx: AuthContext,
    id: FileId,
    req: SetSharesRequest,
  ): Promise<Result<GrantView[], AppError>>;
  /** Sweep expired open sessions (job entry point; no user context). */
  expireStaleUploads(limit?: number): Promise<number>;
  readonly access: AccessPolicy;
}

const validation = (path: string, issue: string): AppError =>
  appError('VALIDATION_FAILED', 'validation.failed', { details: [{ path, issue }] });

const encodeCursor = (createdAt: string, id: string): string =>
  btoa(JSON.stringify([createdAt, id])).replace(/=+$/, '');
function decodeCursor(cursor: string | undefined): { createdAt: string; id: FileId } | null {
  if (cursor === undefined) return null;
  try {
    const [createdAt, id] = JSON.parse(atob(cursor)) as [unknown, unknown];
    if (typeof createdAt !== 'string' || typeof id !== 'string') return null;
    const parsed = FileId.safeParse(id);
    return parsed.success ? { createdAt, id: parsed.data } : null;
  } catch {
    return null;
  }
}

export function createFilesService(deps: FilesServiceDeps): FilesService {
  const policy: UploadPolicy = { ...DEFAULT_UPLOAD_POLICY, ...deps.policy };
  const now = deps.seams?.now ?? (() => new Date());
  const newId = deps.seams?.newId ?? randomUuid;
  const { repos } = deps;
  const references = deps.references ?? [];
  const access = createAccessPolicy({
    classroom: deps.classroom,
    folders: repos.folders,
    shares: repos.shares,
    references,
    now,
    maxFolderDepth: policy.maxFolderDepth,
  });

  const approved = (ctx: AuthContext): Result<void, AppError> =>
    ctx.accountStatus === 'approved'
      ? ok(undefined)
      : err(appError('ACCOUNT_PENDING', 'auth.account_not_approved'));
  const hasAny = (
    ctx: AuthContext,
    keys: readonly Parameters<AuthContext['permissions']['has']>[0][],
  ): boolean => keys.some((k) => ctx.permissions.has(k));

  async function versionsOf(fileId: FileId): Promise<StoredFileVersion[]> {
    return repos.files.listVersions(fileId);
  }

  async function writableYear(yearId: AcademicYearId | null): Promise<Result<void, AppError>> {
    return yearId === null ? ok(undefined) : deps.authz.assertYearWritable(yearId);
  }

  async function failUpload(
    session: StoredUploadSession,
    version: StoredFileVersion,
    state: 'failed' | 'quarantined',
    reason: string,
    driveIds: readonly string[],
  ): Promise<void> {
    if (canTransitionVersion(version.uploadState, state))
      await repos.files.updateVersion(version.id, { uploadState: state });
    else if (version.uploadState === 'pending' || version.uploadState === 'uploading')
      await repos.files.updateVersion(version.id, { uploadState: 'failed' });
    await repos.uploads.setSessionState(session.id, 'failed');
    for (const id of driveIds) await deps.drive.trashObject(id); // best effort; Drive trash is recoverable
    // Structured, redacted log only (no ids of Drive objects, no names). Uncatalogued audit actions are proposed.
    deps.logger?.warn('files.upload_rejected', { reason, state, uploadId: session.id });
  }

  async function buildInitResponse(
    session: StoredUploadSession,
  ): Promise<Result<InitUploadResponse, AppError>> {
    let uri: string;
    try {
      uri = await deps.vault.decrypt(session.sessionUriCiphertext);
    } catch {
      return err(appError('INTERNAL', 'error.internal'));
    }
    return ok(
      InitUploadResponse.parse({
        fileId: session.fileId,
        uploadId: session.id,
        resumableUploadUrl: uri,
        expiresAt: session.expiresAt,
      }),
    );
  }

  /** Shared by initUpload / initVersion once all checks passed. */
  async function openSession(args: {
    ctx: AuthContext;
    file: StoredFile;
    isNewFile: boolean;
    versionNo: number;
    mimeType: string;
    sizeBytes: number;
  }): Promise<Result<InitUploadResponse, AppError>> {
    const { ctx, file } = args;
    const versionId = FileVersionId.parse(newId());
    const uploadId = newId();
    const created = await deps.drive.createResumableSession({
      objectName: `cls_${versionId}`,
      mimeType: args.mimeType,
      sizeBytes: args.sizeBytes,
      uploadMarker: uploadId,
    });
    if (!created.ok) return created;
    const nowIso = now().toISOString();
    const expiresAtMs = Math.min(
      now().getTime() + policy.sessionTtlSeconds * 1000,
      new Date(created.value.expiresAt).getTime(),
    );
    const session: StoredUploadSession = {
      id: uploadId,
      fileVersionId: versionId,
      fileId: file.id,
      createdBy: ctx.userId,
      sessionUriCiphertext: await deps.vault.encrypt(created.value.sessionUri),
      keyId: deps.vault.keyId,
      expectedSizeBytes: args.sizeBytes,
      expectedMimeType: args.mimeType,
      state: 'open',
      expiresAt: new Date(expiresAtMs).toISOString(),
      createdAt: nowIso,
    };
    try {
      if (args.isNewFile) await repos.files.insertFile(file);
      await repos.files.insertVersion({
        id: versionId,
        fileId: file.id,
        versionNo: args.versionNo,
        mimeType: args.mimeType,
        sizeBytes: args.sizeBytes,
        uploadState: 'pending',
        createdBy: ctx.userId,
        createdAt: nowIso,
      });
      await repos.uploads.insertSession(session);
    } catch {
      await deps.drive.cancelSession(created.value.sessionUri);
      return err(appError('INTERNAL', 'error.internal'));
    }
    return buildInitResponse(session);
  }

  async function quotaOk(
    userId: StoredFile['ownerId'],
    addBytes: number,
  ): Promise<Result<void, AppError>> {
    const used = await repos.files.sumCompleteBytes(userId);
    return used + addBytes > policy.perUserQuotaBytes
      ? err(appError('PAYLOAD_TOO_LARGE', 'files.quota_exceeded'))
      : ok(undefined);
  }

  /** 404 for missing AND unauthorized; the caller can never learn which. */
  async function loadReadable(
    ctx: AuthContext,
    id: FileId,
    action: 'view' | 'download' | 'write' | 'manage',
  ) {
    const file = await repos.files.getFile(id);
    if (file === null) return err(notFound());
    const version = currentVersion(await versionsOf(id));
    const decision = await access.decideFile(ctx, file, version, action);
    if (!decision.allowed || version === null) return err(notFound());
    return ok({ file, version, via: decision.via });
  }

  const grantDeps: GrantDeps = {
    classroom: deps.classroom,
    directory: deps.directory,
    shares: repos.shares,
    now,
    newId,
    maxGrants: policy.maxGrantsPerTarget,
  };

  /** A denied mutation: 404 if the caller cannot even see the file, ARCHIVE_READ_ONLY if the year is the reason. */
  async function mutationDenied(
    ctx: AuthContext,
    id: FileId,
    fallback: AppError,
  ): Promise<AppError> {
    const file = await repos.files.getFile(id);
    if (file === null) return notFound();
    const version = currentVersion(await versionsOf(id));
    if (!(await access.decideFile(ctx, file, version, 'view')).allowed) return notFound();
    const w = await writableYear(file.academicYearId);
    return w.ok ? fallback : w.error;
  }

  const service: FilesService = {
    access,

    async initUpload(ctx, req) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const limited = await deps.rateLimiter.hit(RATE_LIMIT_RULES.uploadInit, ctx.userId);
      if (!limited.ok) return limited;

      const name = normalizeDisplayName(req.displayName);
      if (!name.ok) return name;
      const mimeType = req.mimeType.toLowerCase();
      const type = checkDeclaredType(name.value, mimeType);
      if (!type.ok) return type;
      const size = checkDeclaredSize(req.sizeBytes, policy);
      if (!size.ok) return size;

      const rule = PURPOSE_RULES[req.purpose];
      const isManager = rule.uploadPermissions.length > 0 && hasAny(ctx, rule.uploadPermissions);
      if (rule.uploadPermissions.length > 0 && !isManager)
        return err(appError('FORBIDDEN', 'auth.forbidden'));

      let yearId: AcademicYearId | null = null;
      if (rule.yearIndependent) {
        if (req.academicYearId !== undefined)
          return err(validation('academicYearId', 'not_allowed_for_purpose'));
      } else {
        yearId = req.academicYearId ?? (await deps.classroom.getActiveYear())?.id ?? null;
        if (yearId === null) return err(appError('PRECONDITION_FAILED', 'files.no_active_year'));
        const writable = await deps.authz.assertYearWritable(yearId);
        if (!writable.ok) return writable;
        if (!isManager && !(await deps.classroom.isCurrentMember(ctx.userId, yearId)))
          return err(appError('FORBIDDEN', 'auth.forbidden'));
      }

      let defaultVisibility = rule.defaultVisibility;
      if (req.folderId !== undefined) {
        const folder = await repos.folders.getFolder(req.folderId);
        if (folder === null) return err(notFound());
        const decision = await access.decideFolder(ctx, folder, 'write');
        if (!decision.allowed) return err(notFound());
        if (folder.academicYearId !== yearId)
          return err(validation('folderId', 'folder_year_mismatch'));
        if (rule.visibilities.includes(folder.visibility)) defaultVisibility = folder.visibility;
      }

      if (
        (await repos.uploads.countOpenSessions(ctx.userId, now().toISOString())) >=
        policy.maxOpenUploadsPerUser
      ) {
        return err(appError('RATE_LIMITED', 'files.too_many_uploads', { retryAfterSeconds: 60 }));
      }
      const quota = await quotaOk(ctx.userId, req.sizeBytes);
      if (!quota.ok) return quota;

      const nowIso = now().toISOString();
      const file: StoredFile = {
        id: FileId.parse(newId()),
        ownerId: ctx.userId,
        folderId: req.folderId ?? null,
        academicYearId: yearId,
        purpose: req.purpose,
        displayName: name.value,
        visibility: defaultVisibility,
        createdAt: nowIso,
        updatedAt: nowIso,
        deletedAt: null,
        deletedBy: null,
      };
      return openSession({
        ctx,
        file,
        isNewFile: true,
        versionNo: 1,
        mimeType,
        sizeBytes: req.sizeBytes,
      });
    },

    async initVersion(ctx, fileId, req) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const limited = await deps.rateLimiter.hit(RATE_LIMIT_RULES.uploadInit, ctx.userId);
      if (!limited.ok) return limited;
      const loaded = await loadReadable(ctx, fileId, 'write');
      if (!loaded.ok) return err(await mutationDenied(ctx, fileId, loaded.error));
      const { file, version } = loaded.value;
      if (!PURPOSE_RULES[file.purpose].versionable)
        return err(appError('CONFLICT', 'files.not_versionable'));
      if (version.uploadState !== 'complete')
        return err(appError('CONFLICT', 'files.upload_not_complete'));
      const mimeType = req.mimeType.toLowerCase();
      const type = checkDeclaredType(file.displayName, mimeType);
      if (!type.ok) return type;
      const size = checkDeclaredSize(req.sizeBytes, policy);
      if (!size.ok) return size;
      const writable = await writableYear(file.academicYearId);
      if (!writable.ok) return writable;
      if (
        (await repos.uploads.countOpenSessions(ctx.userId, now().toISOString())) >=
        policy.maxOpenUploadsPerUser
      ) {
        return err(appError('RATE_LIMITED', 'files.too_many_uploads', { retryAfterSeconds: 60 }));
      }
      const quota = await quotaOk(ctx.userId, req.sizeBytes);
      if (!quota.ok) return quota;
      const all = await versionsOf(file.id);
      const next = Math.max(...all.map((v) => v.versionNo)) + 1;
      return openSession({
        ctx,
        file,
        isNewFile: false,
        versionNo: next,
        mimeType,
        sizeBytes: req.sizeBytes,
      });
    },

    async resumeUpload(ctx, uploadId) {
      const session = await repos.uploads.getSession(uploadId);
      if (session === null || session.createdBy !== ctx.userId || session.state !== 'open')
        return err(notFound());
      if (new Date(session.expiresAt).getTime() <= now().getTime())
        return err(appError('CONFLICT', 'files.upload_expired'));
      return buildInitResponse(session);
    },

    async completeUpload(ctx, uploadId) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const session = await repos.uploads.getSession(uploadId);
      if (session === null || session.createdBy !== ctx.userId) return err(notFound());
      const file = await repos.files.getFile(session.fileId);
      const version = await repos.files.getVersion(session.fileVersionId);
      if (file === null || version === null || file.deletedAt !== null) return err(notFound());

      if (session.state === 'completed') return ok(toFileRecord(file, version)); // idempotent replay
      if (session.state !== 'open') return err(appError('CONFLICT', 'files.upload_not_open'));
      if (new Date(session.expiresAt).getTime() <= now().getTime()) {
        await repos.uploads.setSessionState(session.id, 'expired');
        if (canTransitionVersion(version.uploadState, 'failed'))
          await repos.files.updateVersion(version.id, { uploadState: 'failed' });
        return err(appError('CONFLICT', 'files.upload_expired'));
      }
      const writable = await writableYear(file.academicYearId);
      if (!writable.ok) return writable;

      if (version.uploadState === 'pending')
        await repos.files.updateVersion(version.id, { uploadState: 'uploading' });
      const found = await deps.drive.findByUploadMarker(session.id);
      if (!found.ok) return found; // transient: state stays `uploading`, the client may retry
      if (found.value.length === 0)
        return err(appError('UPLOAD_NOT_VERIFIED', 'files.upload_incomplete'));
      const ids = found.value.map((o) => o.driveFileId);
      const object = found.value[0];
      if (found.value.length > 1 || object === undefined) {
        await failUpload(
          session,
          { ...version, uploadState: 'uploading' },
          'failed',
          'duplicate_marker',
          ids,
        );
        return err(appError('UPLOAD_NOT_VERIFIED', 'files.upload_invalid'));
      }

      const uploading = { ...version, uploadState: 'verifying' as const };
      if (canTransitionVersion('uploading', 'verifying'))
        await repos.files.updateVersion(version.id, { uploadState: 'verifying' });
      if (
        object.trashed ||
        object.uploadMarker !== session.id ||
        object.sizeBytes !== session.expectedSizeBytes ||
        object.sizeBytes > policy.maxFileBytes
      ) {
        await failUpload(session, uploading, 'failed', 'size_or_state_mismatch', ids);
        return err(appError('UPLOAD_NOT_VERIFIED', 'files.upload_invalid'));
      }

      const head = await deps.drive.readHead(object.driveFileId, SNIFF_BYTES);
      if (!head.ok) {
        // Could not verify: keep it retryable rather than guessing.
        await repos.files
          .updateVersion(version.id, { uploadState: 'uploading' })
          .catch(() => undefined);
        return head;
      }
      const sniffed = sniffContent(head.value);
      const expectedKind = ALLOWED_TYPES[session.expectedMimeType]?.kind;
      if (
        sniffed === 'executable' ||
        sniffed === 'markup' ||
        sniffed === 'unknown' ||
        sniffed !== expectedKind
      ) {
        await failUpload(session, uploading, 'quarantined', 'content_type_mismatch', ids);
        return err(appError('UNSUPPORTED_MEDIA_TYPE', 'files.type_not_allowed'));
      }
      const quota = await quotaOk(file.ownerId, object.sizeBytes);
      if (!quota.ok) {
        await failUpload(session, uploading, 'failed', 'quota_exceeded', ids);
        return quota;
      }

      await repos.files.commitVerifiedUpload({
        versionId: version.id,
        sessionId: session.id,
        detectedMimeType: session.expectedMimeType,
        sizeBytes: object.sizeBytes,
        driveObject: {
          fileVersionId: version.id,
          driveFileId: object.driveFileId,
          driveMd5: object.md5,
          driveSizeBytes: object.sizeBytes,
          verifiedAt: now().toISOString(),
        },
        updatedAt: now().toISOString(),
      });
      const done = await repos.files.getVersion(version.id);
      return ok(
        toFileRecord(
          file,
          done ?? { ...version, uploadState: 'complete', mimeType: session.expectedMimeType },
        ),
      );
    },

    async cancelUpload(ctx, uploadId) {
      const session = await repos.uploads.getSession(uploadId);
      if (session === null || session.createdBy !== ctx.userId) return err(notFound());
      if (session.state !== 'open') return ok(undefined); // idempotent
      try {
        await deps.drive.cancelSession(await deps.vault.decrypt(session.sessionUriCiphertext));
      } catch {
        /* best effort; the session expires on its own */
      }
      const found = await deps.drive.findByUploadMarker(session.id);
      if (found.ok) for (const o of found.value) await deps.drive.trashObject(o.driveFileId);
      await repos.uploads.setSessionState(session.id, 'cancelled');
      const version = await repos.files.getVersion(session.fileVersionId);
      if (version !== null && canTransitionVersion(version.uploadState, 'failed'))
        await repos.files.updateVersion(version.id, { uploadState: 'failed' });
      return ok(undefined);
    },

    async listFiles(ctx, query) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const before = decodeCursor(query.cursor);
      if (query.cursor !== undefined && before === null)
        return err(validation('cursor', 'invalid'));
      const items: FileRecord[] = [];
      let candidates: StoredFile[];

      if (query.scope === 'shared') {
        const grants = await repos.shares.listGrantedTargets(ctx.userId, now().toISOString());
        const byId = new Map<string, StoredFile>();
        for (const g of grants) {
          if (g.kind === 'file') {
            const f = await repos.files.getFile(g.id);
            if (f !== null) byId.set(f.id, f);
          } else {
            for (const f of await repos.files.listFiles({ folderId: g.id, limit: 500 }))
              byId.set(f.id, f);
          }
        }
        candidates = [...byId.values()]
          .sort((x, y) =>
            x.createdAt === y.createdAt
              ? x.id < y.id
                ? 1
                : -1
              : x.createdAt < y.createdAt
                ? 1
                : -1,
          )
          .filter(
            (f) =>
              before === null ||
              f.createdAt < before.createdAt ||
              (f.createdAt === before.createdAt && f.id < before.id),
          );
      } else {
        candidates = [];
      }

      const fetchBatch = async (cursor: typeof before): Promise<StoredFile[]> => {
        if (query.scope === 'shared') return [];
        return repos.files.listFiles({
          ...(query.scope === 'mine' && query.folderId === undefined
            ? { ownerId: ctx.userId }
            : {}),
          ...(query.scope === 'library'
            ? { purpose: 'library' as const }
            : query.purpose !== undefined
              ? { purpose: query.purpose }
              : {}),
          ...(query.folderId !== undefined ? { folderId: query.folderId } : {}),
          ...(query.academicYearId !== undefined ? { academicYearId: query.academicYearId } : {}),
          ...(cursor !== null ? { before: cursor } : {}),
          limit: query.limit * 3,
        });
      };

      let cursor = before;
      let exhausted = false;
      let lastSeen: StoredFile | undefined;
      for (let round = 0; round < 5 && items.length <= query.limit && !exhausted; round += 1) {
        const batch = query.scope === 'shared' ? candidates : await fetchBatch(cursor);
        if (query.scope === 'shared') exhausted = true;
        if (batch.length < query.limit * 3) exhausted = true;
        for (const f of batch) {
          lastSeen = f;
          if (
            query.scope === 'shared' &&
            query.purpose !== undefined &&
            f.purpose !== query.purpose
          )
            continue;
          const version = currentVersion(await versionsOf(f.id));
          if (version === null) continue;
          const decision = await access.decideFile(ctx, f, version, 'view');
          if (decision.allowed && (query.scope !== 'library' || f.visibility === 'class'))
            items.push(toFileRecord(f, version));
          if (items.length > query.limit) break;
        }
        if (lastSeen !== undefined) cursor = { createdAt: lastSeen.createdAt, id: lastSeen.id };
      }
      const page = items.slice(0, query.limit);
      const more = items.length > query.limit;
      const lastItem = page[page.length - 1];
      return ok({
        items: page,
        nextCursor:
          more && lastItem !== undefined ? encodeCursor(lastItem.createdAt, lastItem.id) : null,
      });
    },

    async getFile(ctx, id) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const loaded = await loadReadable(ctx, id, 'view');
      return loaded.ok ? ok(toFileRecord(loaded.value.file, loaded.value.version)) : loaded;
    },

    async openDownload(ctx, id, range) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const limited = await deps.rateLimiter.hit(DOWNLOAD_RATE_RULE, ctx.userId);
      if (!limited.ok) return limited;
      const loaded = await loadReadable(ctx, id, 'download');
      if (!loaded.ok) return loaded;
      const { file, version, via } = loaded.value;
      const drive = await repos.files.getDriveObject(version.id);
      if (drive === null) return err(appError('INTERNAL', 'error.internal'));
      const stream = await deps.drive.openStream(drive.driveFileId, range);
      if (!stream.ok) return stream;
      if (via === 'admin_only' && policy.auditAdminOnlyReads) {
        await deps.audit.record(ctx, {
          action: 'file.admin_only_read',
          targetType: 'file',
          targetId: file.id,
        });
      }
      return ok({
        stream: stream.value,
        fileName: file.displayName,
        contentType: safeContentType(version.mimeType),
        inline: isInlineAllowed(version.mimeType, policy),
        etag: `"${version.id}"`,
        sizeBytes: version.sizeBytes,
      });
    },

    async updateFile(ctx, id, patch) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const loaded = await loadReadable(ctx, id, 'manage');
      if (!loaded.ok) return err(await mutationDenied(ctx, id, loaded.error));
      const { file, version, via } = loaded.value;
      const writable = await writableYear(file.academicYearId);
      if (!writable.ok) return writable;
      const rule = PURPOSE_RULES[file.purpose];

      const next: {
        displayName?: string;
        folderId?: StoredFile['folderId'];
        visibility?: StoredFile['visibility'];
      } = {};
      if (patch.displayName !== undefined) {
        const n = normalizeDisplayName(patch.displayName);
        if (!n.ok) return n;
        const t = checkDeclaredType(n.value, version.mimeType);
        if (!t.ok) return t; // renaming may not change the file's type
        next.displayName = n.value;
      }
      if (patch.folderId !== undefined) {
        if (patch.folderId !== null) {
          const folder = await repos.folders.getFolder(patch.folderId);
          if (folder === null) return err(notFound());
          if (!(await access.decideFolder(ctx, folder, 'write')).allowed) return err(notFound());
          if (folder.academicYearId !== file.academicYearId)
            return err(validation('folderId', 'folder_year_mismatch'));
        }
        next.folderId = patch.folderId;
      }
      if (patch.visibility !== undefined && patch.visibility !== file.visibility) {
        const ownerOrManager = via === 'owner' || via === 'library_manager';
        if (!ownerOrManager) return err(notFound());
        if (!rule.visibilities.includes(patch.visibility))
          return err(validation('visibility', 'not_allowed_for_purpose'));
        if (patch.visibility === 'admin_only' && !ctx.permissions.has('files.view_admin_only'))
          return err(appError('FORBIDDEN', 'auth.forbidden'));
        if (
          patch.visibility === 'class' &&
          rule.uploadPermissions.length > 0 &&
          !hasAny(ctx, rule.uploadPermissions)
        ) {
          return err(appError('FORBIDDEN', 'auth.forbidden'));
        }
        next.visibility = patch.visibility;
      }
      const nowIso = now().toISOString();
      await repos.files.updateFile(id, { ...next, updatedAt: nowIso });
      if (next.visibility !== undefined) {
        await deps.audit.record(ctx, {
          action: 'file.visibility_changed',
          targetType: 'file',
          targetId: id,
          metadata: { from: file.visibility, to: next.visibility },
        });
      }
      return ok(toFileRecord({ ...file, ...next, updatedAt: nowIso }, version));
    },

    async deleteFile(ctx, id) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const file = await repos.files.getFile(id);
      if (file === null || file.deletedAt !== null) return err(notFound());
      const version = currentVersion(await versionsOf(id));
      const manage = await access.decideFile(ctx, file, version, 'manage');
      const isOwner = file.ownerId === ctx.userId;
      const moderate = access.canModerateRemove(ctx, file);
      if (!(isOwner || moderate || manage.via === 'library_manager')) return err(notFound());
      const writable = await writableYear(file.academicYearId);
      if (!writable.ok) return writable;
      const nowIso = now().toISOString();
      await repos.files.updateFile(id, {
        deletedAt: nowIso,
        deletedBy: ctx.userId,
        updatedAt: nowIso,
      });
      // Drive objects stay in Drive (recoverable): permanent deletion is only ever the archive workflow.
      await deps.audit.record(ctx, {
        action: !isOwner && moderate ? 'file.moderated_removed' : 'file.deleted',
        targetType: 'file',
        targetId: id,
      });
      return ok(undefined);
    },

    async listShares(ctx, id) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const file = await repos.files.getFile(id);
      if (file === null || file.deletedAt !== null || file.ownerId !== ctx.userId)
        return err(notFound());
      return ok(
        (await repos.shares.listActiveGrants({ kind: 'file', id }, now().toISOString())).map(
          toGrantView,
        ),
      );
    },

    async setShares(ctx, id, req) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const file = await repos.files.getFile(id);
      if (file === null || file.deletedAt !== null || file.ownerId !== ctx.userId)
        return err(notFound());
      if (file.visibility === 'admin_only')
        return err(appError('CONFLICT', 'files.cannot_share_admin_only'));
      const writable = await writableYear(file.academicYearId);
      if (!writable.ok) return writable;
      const result = await replaceGrants(
        grantDeps,
        ctx,
        { kind: 'file', id },
        file.academicYearId,
        req,
      );
      if (!result.ok) return result;
      await deps.audit.record(ctx, {
        action: result.value.added > 0 ? 'file.shared' : 'file.unshared',
        targetType: 'file',
        targetId: id,
        metadata: { added: result.value.added, revoked: result.value.revoked },
      });
      return ok(result.value.grants);
    },

    async expireStaleUploads(limit = 100) {
      const stale = await repos.uploads.listExpiredOpenSessions(now().toISOString(), limit);
      for (const s of stale) {
        await repos.uploads.setSessionState(s.id, 'expired');
        const v = await repos.files.getVersion(s.fileVersionId);
        if (v !== null && canTransitionVersion(v.uploadState, 'failed'))
          await repos.files.updateVersion(v.id, { uploadState: 'failed' });
        const found = await deps.drive.findByUploadMarker(s.id);
        if (found.ok) for (const o of found.value) await deps.drive.trashObject(o.driveFileId);
      }
      return stale.length;
    },
  };

  return service;
}
