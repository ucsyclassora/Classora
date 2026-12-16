import type { AcademicYearId, AppError, ArchiveRunId, Instant, Result } from '@/shared/contracts';
import type { BackupManifest } from './domain/manifest';
import type { RestoreEvidence } from './domain/restore';
import type {
  ArchiveRetention,
  ArchiveRun,
  ArchiveRunState,
  BackupRun,
  BackupVerification,
  DeletionApproval,
  RestoreTest,
} from './types';

/**
 * Ports for everything the archive workflow needs from the outside world. Real adapters are NOT implemented:
 *  - persistence tables are not in migrations 001–008 (Member 1 owns schema + the `ops.*` transition functions);
 *  - the database export / restore / permanent-delete mechanics depend on D-009 (backup destination) and D-010.
 * In-memory fakes in `testing/` make the orchestration and every guard testable.
 */

export interface ArchiveRepository {
  listRuns(filter: {
    limit: number;
    before?: { createdAt: Instant; id: ArchiveRunId };
  }): Promise<ArchiveRun[]>;
  listRunsByState(state: ArchiveRunState, limit: number): Promise<ArchiveRun[]>;
  getRun(id: ArchiveRunId): Promise<ArchiveRun | null>;
  /** Compare-and-set: returns false (and changes nothing) unless the run is currently in `from`. */
  transitionRun(args: {
    id: ArchiveRunId;
    from: ArchiveRunState;
    to: ArchiveRunState;
    at: Instant;
    failureReason?: string | null;
  }): Promise<boolean>;

  latestAttempt(runId: ArchiveRunId): Promise<number | null>;
  insertBackupRun(run: BackupRun): Promise<void>;
  updateBackupRun(
    id: string,
    patch: Partial<
      Pick<
        BackupRun,
        | 'state'
        | 'finishedAt'
        | 'manifestSha256'
        | 'rowCounts'
        | 'fileCount'
        | 'totalBytes'
        | 'locationRef'
        | 'error'
      >
    >,
  ): Promise<void>;
  listBackupRuns(runId: ArchiveRunId, attempt: number): Promise<BackupRun[]>;
  saveManifest(runId: ArchiveRunId, attempt: number, manifest: BackupManifest): Promise<void>;
  getManifest(runId: ArchiveRunId, attempt: number): Promise<BackupManifest | null>;

  /** Immutable evidence rows (insert-only). */
  insertVerification(v: BackupVerification): Promise<void>;
  latestVerification(runId: ArchiveRunId): Promise<BackupVerification | null>;
  insertRestoreTest(t: RestoreTest): Promise<void>;
  latestRestoreTest(runId: ArchiveRunId): Promise<RestoreTest | null>;

  getRetention(runId: ArchiveRunId): Promise<ArchiveRetention | null>;
  insertRetention(r: ArchiveRetention): Promise<void>;
  updateRetention(
    runId: ArchiveRunId,
    patch: Partial<Pick<ArchiveRetention, 'state'>>,
  ): Promise<void>;

  insertDeletion(d: DeletionApproval): Promise<void>;
  getDeletion(id: string): Promise<DeletionApproval | null>;
  updateDeletion(
    id: string,
    patch: Partial<
      Omit<DeletionApproval, 'id' | 'archiveRunId' | 'requestedBy' | 'requestedAt' | 'scopeSha256'>
    >,
  ): Promise<void>;
  findOpenDeletion(runId: ArchiveRunId): Promise<DeletionApproval | null>;
}

export interface SourceFileRef {
  readonly fileVersionId: string;
  readonly driveFileId: string;
  readonly sizeBytes: number;
  readonly md5: string | null;
}

/** Read-only view of the frozen year's live data (supplied by the composition root). */
export interface BackupSource {
  liveRowCounts(
    yearId: AcademicYearId,
  ): Promise<Result<Readonly<Record<string, number>>, AppError>>;
  listDriveFiles(yearId: AcademicYearId): Promise<Result<readonly SourceFileRef[], AppError>>;
}

export interface DatabaseExporter {
  exportYear(args: {
    archiveRunId: ArchiveRunId;
    yearId: AcademicYearId;
    attempt: number;
  }): Promise<
    Result<
      {
        locationRef: string;
        rowCounts: Readonly<Record<string, number>>;
        sha256: string;
        bytes: number;
      },
      AppError
    >
  >;
  /** Re-read the stored export from its destination and hash it. */
  readBack(locationRef: string): Promise<Result<{ sha256: string }, AppError>>;
}

export interface RestoreExecutor {
  /** Restore into a SCRATCH target only — never into the live database. */
  restoreToScratch(args: {
    archiveRunId: ArchiveRunId;
    attempt: number;
    sampleSize: number;
  }): Promise<Result<RestoreEvidence, AppError>>;
}

export interface DeletionExecutor {
  /** JSON-serializable description of exactly what would be permanently deleted. */
  describeScope(archiveRunId: ArchiveRunId): Promise<Result<unknown, AppError>>;
  execute(args: {
    archiveRunId: ArchiveRunId;
    scope: unknown;
  }): Promise<Result<{ deleted: number }, AppError>>;
}
