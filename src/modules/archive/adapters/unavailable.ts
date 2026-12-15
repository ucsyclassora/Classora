import { appError, err, ok } from '@/shared/contracts';
import type {
  ArchiveRepository,
  BackupSource,
  DatabaseExporter,
  DeletionExecutor,
  RestoreExecutor,
} from '../ports';

/**
 * MERGE(Part A): fail-closed stand-ins for the parts that need real storage (D-009 backup destination, D-010 deletion).
 * Every call answers SERVICE_UNAVAILABLE `drive.not_connected`; nothing is exported, restored or deleted, and nothing
 * claims otherwise. Replace them in `../server.ts`.
 */
export const storageUnavailable = () => appError('SERVICE_UNAVAILABLE', 'drive.not_connected');
const fail = () => Promise.resolve(err(storageUnavailable()));

export const unavailableExporter: DatabaseExporter = { exportYear: fail, readBack: fail };
export const unavailableRestorer: RestoreExecutor = { restoreToScratch: fail };

/**
 * The SCOPE of a permanent deletion is computed from the database (ids and counts only), so it can be requested and
 * reviewed. EXECUTION is not implemented.
 */
export function createDeletionExecutor(
  repository: Pick<ArchiveRepository, 'getRun'>,
  source: BackupSource,
): DeletionExecutor {
  return {
    async describeScope(archiveRunId) {
      const run = await repository.getRun(archiveRunId);
      if (run === null) return err(appError('NOT_FOUND', 'error.not_found'));
      const [counts, files] = await Promise.all([
        source.liveRowCounts(run.academicYearId),
        source.listDriveFiles(run.academicYearId),
      ]);
      if (!counts.ok) return counts;
      if (!files.ok) return files;
      return ok({
        academicYearId: run.academicYearId,
        rowCounts: counts.value,
        fileVersionIds: files.value.map((f) => f.fileVersionId).sort(),
      });
    },
    execute: fail,
  };
}
