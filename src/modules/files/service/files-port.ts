import {
  appError,
  err,
  ok,
  type AppError,
  type AuthContext,
  type FileId,
  type FilePurpose,
  type FileRecord,
  type FilesPort,
  type Result,
} from '@/shared/contracts';
import { notFound } from '@/platform/authz';
import type { FilesRepositories } from '../ports';
import type { FilesService } from './files-service';
import { currentVersion, toFileRecord } from './view';

/**
 * Implementation of the shared `FilesPort` consumed by learning / communication / notes.
 * `assertAttachable` is the attachment guard: the CALLER must own a complete, non-deleted file whose purpose
 * matches the intended use, and (for year-bound files) the year must still be writable.
 */
export function createFilesPort(deps: {
  repos: Pick<FilesRepositories, 'files'>;
  service: Pick<FilesService, 'getFile'> & { access: FilesService['access'] };
  assertYearWritable: (
    yearId: NonNullable<FileRecord['academicYearId']>,
  ) => Promise<Result<void, AppError>>;
}): FilesPort & {
  describe(ctx: AuthContext, fileId: FileId): Promise<Result<FileRecord, AppError>>;
} {
  return {
    async assertAttachable(ctx: AuthContext, fileId: FileId, purpose: FilePurpose) {
      if (ctx.accountStatus !== 'approved')
        return err(appError('ACCOUNT_PENDING', 'auth.account_not_approved'));
      const file = await deps.repos.files.getFile(fileId);
      if (file === null || file.deletedAt !== null || file.ownerId !== ctx.userId)
        return err(notFound());
      const version = currentVersion(await deps.repos.files.listVersions(fileId));
      if (version === null || version.uploadState !== 'complete')
        return err(appError('CONFLICT', 'files.upload_not_complete'));
      if (file.purpose !== purpose)
        return err(
          appError('VALIDATION_FAILED', 'validation.failed', {
            details: [{ path: 'purpose', issue: 'mismatch' }],
          }),
        );
      if (file.academicYearId !== null) {
        const w = await deps.assertYearWritable(file.academicYearId);
        if (!w.ok) return w;
      }
      return ok(undefined);
    },
    async canRead(ctx: AuthContext, fileId: FileId) {
      const file = await deps.repos.files.getFile(fileId);
      if (file === null) return false;
      const version = currentVersion(await deps.repos.files.listVersions(fileId));
      return (await deps.service.access.decideFile(ctx, file, version, 'view')).allowed;
    },
    async describe(ctx, fileId) {
      const file = await deps.repos.files.getFile(fileId);
      const version =
        file === null ? null : currentVersion(await deps.repos.files.listVersions(fileId));
      if (file === null || version === null) return err(notFound());
      const d = await deps.service.access.decideFile(ctx, file, version, 'view');
      return d.allowed ? ok(toFileRecord(file, version)) : err(notFound());
    },
  };
}
