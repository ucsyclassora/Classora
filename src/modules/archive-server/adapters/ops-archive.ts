import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  AcademicYearId,
  ArchiveRunId,
  UserId,
  appError,
  err,
  ok,
  type AppError,
  type Result,
} from '@/shared/contracts';
import { getServiceClient } from '@/platform/supabase/service-client';
import {
  ARCHIVE_RUN_STATES,
  type ArchiveRepository,
  type BackupManifest,
  type BackupSource,
  type ArchiveRetention,
  type ArchiveRun,
  type BackupRun,
  type BackupVerification,
  type DeletionApproval,
  type RestoreTest,
} from '@/modules/archive';

/**
 * Service-role persistence of the archive module (IR-6: allow-listed `ops-*.ts` file). The tables are server-only; every
 * access goes through `ops.archive_*` (migration 0020). Timestamps are normalised to `toISOString()` form.
 */
const Ts = z.string().transform((s) => new Date(s).toISOString());
const NullTs = z
  .string()
  .nullable()
  .transform((s) => (s === null ? null : new Date(s).toISOString()));
const Id = z.string().uuid();

const RunRow = z.object({
  id: Id,
  academic_year_id: Id,
  state: z.enum(ARCHIVE_RUN_STATES),
  initiated_by: Id,
  created_at: Ts,
  state_changed_at: Ts,
  failure_reason: z.string().nullable(),
});
const toRun = (v: unknown): ArchiveRun => {
  const r = RunRow.parse(v);
  return {
    id: ArchiveRunId.parse(r.id),
    academicYearId: AcademicYearId.parse(r.academic_year_id),
    state: r.state,
    initiatedBy: UserId.parse(r.initiated_by),
    createdAt: r.created_at,
    stateChangedAt: r.state_changed_at,
    failureReason: r.failure_reason,
  };
};

const BackupRow = z.object({
  id: Id,
  archive_run_id: Id,
  attempt: z.number().int(),
  kind: z.enum(['database', 'drive']),
  state: z.enum(['running', 'completed', 'failed']),
  started_at: Ts,
  finished_at: NullTs,
  manifest_sha256: z.string().nullable(),
  row_counts: z.record(z.string(), z.number()).nullable(),
  file_count: z.number().nullable(),
  total_bytes: z.number().nullable(),
  location_ref: z.string().nullable(),
  error: z.string().nullable(),
});
const toBackupRun = (v: unknown): BackupRun => {
  const r = BackupRow.parse(v);
  return {
    id: r.id,
    archiveRunId: ArchiveRunId.parse(r.archive_run_id),
    attempt: r.attempt,
    kind: r.kind,
    state: r.state,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    manifestSha256: r.manifest_sha256,
    rowCounts: r.row_counts,
    fileCount: r.file_count,
    totalBytes: r.total_bytes,
    locationRef: r.location_ref,
    error: r.error,
  };
};

const Checks = z.array(
  z.object({
    id: z.string(),
    passed: z.boolean(),
    detail: z.record(z.string(), z.union([z.number(), z.string(), z.boolean()])),
  }),
);
const VerificationRow = z.object({
  id: Id,
  archive_run_id: Id,
  attempt: z.number().int(),
  state: z.enum(['passed', 'failed']),
  checks: Checks,
  verified_at: Ts,
  verified_by: Id.nullable(),
});
const toVerification = (v: unknown): BackupVerification => {
  const r = VerificationRow.parse(v);
  return {
    id: r.id,
    archiveRunId: ArchiveRunId.parse(r.archive_run_id),
    attempt: r.attempt,
    state: r.state,
    checks: r.checks,
    verifiedAt: r.verified_at,
    verifiedBy: r.verified_by === null ? null : UserId.parse(r.verified_by),
  };
};

const RestoreRow = z.object({
  id: Id,
  archive_run_id: Id,
  attempt: z.number().int(),
  state: z.enum(['passed', 'failed']),
  checks: Checks,
  evidence_sha256: z.string(),
  tested_at: Ts,
  tested_by: Id.nullable(),
});
const toRestoreTest = (v: unknown): RestoreTest => {
  const r = RestoreRow.parse(v);
  return {
    id: r.id,
    archiveRunId: ArchiveRunId.parse(r.archive_run_id),
    attempt: r.attempt,
    state: r.state,
    checks: r.checks,
    evidenceSha256: r.evidence_sha256,
    testedAt: r.tested_at,
    testedBy: r.tested_by === null ? null : UserId.parse(r.tested_by),
  };
};

const RetentionRow = z.object({
  archive_run_id: Id,
  verification_id: Id,
  restore_test_id: Id,
  started_at: Ts,
  expires_at: Ts,
  state: z.enum(['running', 'expired', 'held', 'closed']),
});
const toRetention = (v: unknown): ArchiveRetention => {
  const r = RetentionRow.parse(v);
  return {
    archiveRunId: ArchiveRunId.parse(r.archive_run_id),
    verificationId: r.verification_id,
    restoreTestId: r.restore_test_id,
    startedAt: r.started_at,
    expiresAt: r.expires_at,
    state: r.state,
  };
};

const DeletionRow = z.object({
  id: Id,
  archive_run_id: Id,
  requested_by: Id,
  requested_at: Ts,
  scope_sha256: z.string(),
  state: z.enum(['requested', 'approved', 'executed', 'cancelled', 'expired']),
  approved_by: Id.nullable(),
  approved_at: NullTs,
  approval_reauth_at: NullTs,
  approval_confirmation_sha256: z.string().nullable(),
  approval_request_id: z.string().nullable(),
  approval_valid_until: NullTs,
  executed_at: NullTs,
  executed_by: Id.nullable(),
});
const toDeletion = (v: unknown): DeletionApproval => {
  const r = DeletionRow.parse(v);
  return {
    id: r.id,
    archiveRunId: ArchiveRunId.parse(r.archive_run_id),
    requestedBy: UserId.parse(r.requested_by),
    requestedAt: r.requested_at,
    scopeSha256: r.scope_sha256,
    state: r.state,
    approvedBy: r.approved_by === null ? null : UserId.parse(r.approved_by),
    approvedAt: r.approved_at,
    approvalEvidence:
      r.approval_reauth_at === null ||
      r.approval_confirmation_sha256 === null ||
      r.approval_request_id === null
        ? null
        : {
            reauthAt: r.approval_reauth_at,
            confirmationSha256: r.approval_confirmation_sha256,
            requestId: r.approval_request_id,
          },
    approvalValidUntil: r.approval_valid_until,
    executedAt: r.executed_at,
    executedBy: r.executed_by === null ? null : UserId.parse(r.executed_by),
  };
};

const Manifest = z.object({
  version: z.literal(1),
  archiveRunId: z.string(),
  attempt: z.number().int(),
  entries: z.array(
    z.object({
      fileVersionId: z.string(),
      sourceSizeBytes: z.number(),
      sourceMd5: z.string().nullable(),
      backupSizeBytes: z.number(),
      backupMd5: z.string().nullable(),
      backupRef: z.string(),
    }),
  ),
});

const Envelope = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    data: z.object({ academicYearId: Id, archiveRunId: Id }),
  }),
  z.object({ ok: z.literal(false), code: z.string(), message: z.string() }),
]);
const YEAR_ERRORS = {
  FORBIDDEN: ['FORBIDDEN', 'auth.forbidden'],
  NOT_FOUND: ['NOT_FOUND', 'error.not_found'],
  ARCHIVE_READ_ONLY: ['ARCHIVE_READ_ONLY', 'archive.year_already_archived'],
  CONFLICT: ['CONFLICT', 'archive.year_not_active'],
} as const;

const DriveFileRow = z.object({
  file_version_id: Id,
  drive_file_id: z.string(),
  size_bytes: z.number(),
  md5: z.string().nullable(),
});

export interface ArchivedYear {
  readonly academicYearId: AcademicYearId;
  readonly archiveRunId: ArchiveRunId;
}

export function createArchiveServerOps(client: () => SupabaseClient = getServiceClient) {
  const rpc = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
    const res = await client().schema('ops').rpc(fn, args);
    // Provider text is never propagated; the function name is enough to find the cause in database logs.
    if (res.error !== null) throw new Error(`archive: ${fn} failed`);
    return res.data as unknown;
  };
  const one = async <T>(
    fn: string,
    args: Record<string, unknown>,
    map: (v: unknown) => T,
  ): Promise<T | null> => {
    const v = await rpc(fn, args);
    return v === null || v === undefined ? null : map(v);
  };
  const many = async <T>(
    fn: string,
    args: Record<string, unknown>,
    map: (v: unknown) => T,
  ): Promise<T[]> =>
    z
      .array(z.unknown())
      .parse(await rpc(fn, args))
      .map(map);
  const write = async (fn: string, args: Record<string, unknown>): Promise<void> => {
    await rpc(fn, args);
  };
  const listRuns = (args: Record<string, unknown>) => many('archive_list_runs', args, toRun);

  const repository: ArchiveRepository = {
    listRuns: ({ limit, before }) =>
      listRuns({
        p_limit: limit,
        p_before_at: before?.createdAt ?? null,
        p_before_id: before?.id ?? null,
      }),
    listRunsByState: (state, limit) => listRuns({ p_limit: limit, p_state: state }),
    getRun: (id) => one('archive_get_run', { p_id: id }, toRun),
    // `at` is not sent: the database stamps state changes with its own clock.
    async transitionRun({ id, from, to, failureReason }) {
      return (
        (await rpc('archive_transition_run', {
          p_id: id,
          p_from: from,
          p_to: to,
          p_reason: failureReason ?? null,
        })) === true
      );
    },

    async latestAttempt(runId) {
      return z
        .number()
        .int()
        .nullable()
        .parse(await rpc('archive_latest_attempt', { p_run: runId }));
    },
    insertBackupRun: (run) =>
      write('archive_insert_backup_run', {
        p_row: {
          id: run.id,
          archive_run_id: run.archiveRunId,
          attempt: run.attempt,
          kind: run.kind,
          state: run.state,
          started_at: run.startedAt,
        },
      }),
    updateBackupRun: (id, patch) =>
      write('archive_update_backup_run', {
        p_id: id,
        // `undefined` keys disappear in JSON and `null` means "keep" in SQL.
        p_patch: {
          state: patch.state,
          finished_at: patch.finishedAt,
          manifest_sha256: patch.manifestSha256,
          row_counts: patch.rowCounts ?? undefined,
          file_count: patch.fileCount,
          total_bytes: patch.totalBytes,
          location_ref: patch.locationRef,
          error: patch.error,
        },
      }),
    listBackupRuns: (runId, attempt) =>
      many('archive_list_backup_runs', { p_run: runId, p_attempt: attempt }, toBackupRun),
    saveManifest: (runId, attempt, manifest) =>
      write('archive_save_manifest', { p_run: runId, p_attempt: attempt, p_manifest: manifest }),
    getManifest: (runId, attempt) =>
      one('archive_get_manifest', { p_run: runId, p_attempt: attempt }, (v): BackupManifest =>
        Manifest.parse(v),
      ),

    insertVerification: (v) =>
      write('archive_insert_verification', {
        p_row: {
          id: v.id,
          archive_run_id: v.archiveRunId,
          attempt: v.attempt,
          state: v.state,
          checks: v.checks,
          verified_by: v.verifiedBy,
        },
      }),
    latestVerification: (runId) =>
      one('archive_latest_verification', { p_run: runId }, toVerification),
    insertRestoreTest: (t) =>
      write('archive_insert_restore_test', {
        p_row: {
          id: t.id,
          archive_run_id: t.archiveRunId,
          attempt: t.attempt,
          state: t.state,
          checks: t.checks,
          evidence_sha256: t.evidenceSha256,
          tested_by: t.testedBy,
        },
      }),
    latestRestoreTest: (runId) =>
      one('archive_latest_restore_test', { p_run: runId }, toRestoreTest),

    getRetention: (runId) => one('archive_get_retention', { p_run: runId }, toRetention),
    insertRetention: (r) =>
      write('archive_insert_retention', {
        p_row: {
          archive_run_id: r.archiveRunId,
          verification_id: r.verificationId,
          restore_test_id: r.restoreTestId,
          started_at: r.startedAt,
          expires_at: r.expiresAt,
          state: r.state,
        },
      }),
    async updateRetention(runId, patch) {
      if (patch.state !== undefined)
        await write('archive_set_retention_state', { p_run: runId, p_state: patch.state });
    },

    insertDeletion: (d) =>
      write('archive_insert_deletion', {
        p_row: {
          id: d.id,
          archive_run_id: d.archiveRunId,
          requested_by: d.requestedBy,
          requested_at: d.requestedAt,
          scope_sha256: d.scopeSha256,
          state: d.state,
        },
      }),
    getDeletion: (id) => one('archive_get_deletion', { p_id: id }, toDeletion),
    updateDeletion: (id, patch) =>
      write('archive_update_deletion', {
        p_id: id,
        p_patch: {
          state: patch.state,
          approved_by: patch.approvedBy,
          approved_at: patch.approvedAt,
          approval_reauth_at: patch.approvalEvidence?.reauthAt,
          approval_confirmation_sha256: patch.approvalEvidence?.confirmationSha256,
          approval_request_id: patch.approvalEvidence?.requestId,
          approval_valid_until: patch.approvalValidUntil,
          executed_at: patch.executedAt,
          executed_by: patch.executedBy,
        },
      }),
    findOpenDeletion: (runId) => one('archive_find_open_deletion', { p_run: runId }, toDeletion),
  };

  const source: BackupSource = {
    async liveRowCounts(yearId) {
      return ok(
        z
          .record(z.string(), z.number())
          .parse(await rpc('archive_live_row_counts', { p_year: yearId })),
      );
    },
    async listDriveFiles(yearId) {
      const rows = z
        .array(DriveFileRow)
        .parse(await rpc('archive_list_drive_files', { p_year: yearId }));
      return ok(
        rows.map((r) => ({
          fileVersionId: r.file_version_id,
          driveFileId: r.drive_file_id,
          sizeBytes: r.size_bytes,
          md5: r.md5,
        })),
      );
    },
  };

  /** C-4: snapshot + freeze + run + audit in ONE database transaction. The function re-checks the actor. */
  async function archiveYear(
    actor: UserId,
    yearId: AcademicYearId,
    requestId: string,
  ): Promise<Result<ArchivedYear, AppError>> {
    const e = Envelope.parse(
      await rpc('archive_year', { p_actor: actor, p_year: yearId, p_request_id: requestId }),
    );
    if (!e.ok) {
      const known = YEAR_ERRORS[e.code as keyof typeof YEAR_ERRORS] as
        (typeof YEAR_ERRORS)[keyof typeof YEAR_ERRORS] | undefined;
      return err(
        known === undefined ? appError('INTERNAL', 'error.internal') : appError(known[0], known[1]),
      );
    }
    return ok({
      academicYearId: AcademicYearId.parse(e.data.academicYearId),
      archiveRunId: ArchiveRunId.parse(e.data.archiveRunId),
    });
  }

  /** `ops.enqueue_job`: a duplicate (jobType, dedupeKey) is a no-op. */
  const enqueueJob = (job: { jobType: string; dedupeKey: string; runAt: string }): Promise<void> =>
    write('enqueue_job', {
      p_job_type: job.jobType,
      p_dedupe_key: job.dedupeKey,
      p_payload: {},
      p_run_at: job.runAt,
    });

  return { repository, source, archiveYear, enqueueJob };
}

export type ArchiveServerOps = ReturnType<typeof createArchiveServerOps>;
