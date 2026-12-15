import type { AcademicYearId, ArchiveRunId, Instant, UserId } from '@/shared/contracts';

/**
 * Module-local persistence types (SERVER-SIDE). They back the proposed tables `archive_runs`, `backup_runs`,
 * `backup_verifications`, `restore_tests`, `archive_retention` and `deletion_approvals` (Account-1
 * DATABASE_SCHEMA.md §6) — NONE exists in migrations 001–008, so only in-memory adapters exist today.
 */

/** Run lifecycle exactly as the proposed `archive_runs.state` CHECK list. */
export const ARCHIVE_RUN_STATES = [
  'frozen',
  'backing_up',
  'verifying',
  'restore_testing',
  'retention_pending',
  'retention_running',
  'retention_expired',
  'deletion_approved',
  'deleted',
  'failed',
] as const;
export type ArchiveRunState = (typeof ARCHIVE_RUN_STATES)[number];

export interface ArchiveRun {
  readonly id: ArchiveRunId;
  readonly academicYearId: AcademicYearId;
  readonly state: ArchiveRunState;
  readonly initiatedBy: UserId;
  readonly createdAt: Instant;
  readonly stateChangedAt: Instant;
  /** Safe message key only (never provider text). */
  readonly failureReason: string | null;
}

export type BackupKind = 'database' | 'drive';
export type BackupRunState = 'running' | 'completed' | 'failed';

/**
 * One kind of one backup ATTEMPT. A "complete backup" is a completed `database` run plus a completed
 * `drive` run with the same `attempt`. (The schema proposal's single `backup_run_id` per verification cannot
 * express this; see SCHEMA_PROPOSAL.md — an `attempt`/`backup_set_id` column is proposed.)
 */
export interface BackupRun {
  readonly id: string;
  readonly archiveRunId: ArchiveRunId;
  readonly attempt: number;
  readonly kind: BackupKind;
  readonly state: BackupRunState;
  readonly startedAt: Instant;
  readonly finishedAt: Instant | null;
  readonly manifestSha256: string | null;
  readonly rowCounts: Readonly<Record<string, number>> | null;
  readonly fileCount: number | null;
  readonly totalBytes: number | null;
  /** Opaque, SERVER-ONLY. Never returned by any API. */
  readonly locationRef: string | null;
  readonly error: string | null;
}

export interface CheckResult {
  readonly id: string;
  readonly passed: boolean;
  /** Counts / ids only — no file names, no Drive ids. */
  readonly detail: Readonly<Record<string, number | string | boolean>>;
}

export interface BackupVerification {
  readonly id: string;
  readonly archiveRunId: ArchiveRunId;
  readonly attempt: number;
  readonly state: 'passed' | 'failed';
  readonly checks: readonly CheckResult[];
  readonly verifiedAt: Instant;
  readonly verifiedBy: UserId | null;
}

export interface RestoreTest {
  readonly id: string;
  readonly archiveRunId: ArchiveRunId;
  readonly attempt: number;
  readonly state: 'passed' | 'failed';
  readonly checks: readonly CheckResult[];
  readonly evidenceSha256: string;
  readonly testedAt: Instant;
  readonly testedBy: UserId | null;
}

export type RetentionState = 'running' | 'expired' | 'held' | 'closed';

export interface ArchiveRetention {
  readonly archiveRunId: ArchiveRunId;
  readonly verificationId: string;
  readonly restoreTestId: string;
  readonly startedAt: Instant;
  readonly expiresAt: Instant;
  readonly state: RetentionState;
}

export type DeletionState = 'requested' | 'approved' | 'executed' | 'cancelled' | 'expired';

export interface DeletionApproval {
  readonly id: string;
  readonly archiveRunId: ArchiveRunId;
  readonly requestedBy: UserId;
  readonly requestedAt: Instant;
  /** Hash of the exact scope that would be deleted; re-checked at approval and at execution. */
  readonly scopeSha256: string;
  readonly state: DeletionState;
  readonly approvedBy: UserId | null;
  readonly approvedAt: Instant | null;
  readonly approvalEvidence: {
    readonly reauthAt: Instant;
    readonly confirmationSha256: string;
    readonly requestId: string;
  } | null;
  readonly approvalValidUntil: Instant | null;
  readonly executedAt: Instant | null;
  readonly executedBy: UserId | null;
}

/** Browser-safe view of a run (metadata only: no locations, ids of Drive objects, manifests or paths). */
export interface ArchiveRunView {
  readonly id: ArchiveRunId;
  readonly academicYearId: AcademicYearId;
  /** Display label of the year (also the text of the typed deletion confirmation). */
  readonly yearLabel: string;
  readonly state: ArchiveRunState;
  readonly createdAt: Instant;
  readonly stateChangedAt: Instant;
  readonly failureReason: string | null;
  readonly backup: {
    readonly attempt: number;
    readonly database: {
      readonly state: BackupRunState;
      readonly finishedAt: Instant | null;
    } | null;
    readonly drive: {
      readonly state: BackupRunState;
      readonly finishedAt: Instant | null;
      readonly fileCount: number | null;
      readonly totalBytes: number | null;
    } | null;
  } | null;
  readonly verification: {
    readonly state: 'passed' | 'failed';
    readonly verifiedAt: Instant;
  } | null;
  readonly restoreTest: { readonly state: 'passed' | 'failed'; readonly testedAt: Instant } | null;
  readonly retention: {
    readonly startedAt: Instant;
    readonly expiresAt: Instant;
    readonly state: RetentionState;
    readonly eligibleForDeletionRequest: boolean;
  } | null;
  readonly deletion: {
    readonly id: string;
    readonly state: DeletionState;
    readonly approvalValidUntil: Instant | null;
  } | null;
}
