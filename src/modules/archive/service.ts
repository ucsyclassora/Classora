import {
  appError,
  err,
  ok,
  type AppError,
  type ArchiveRunId,
  type AuditService,
  type AuthContext,
  type AuthorizationService,
  type ClassroomPort,
  type Result,
} from '@/shared/contracts';
import { notFound, requireRecentReauth } from '@/platform/authz';
import { randomUuid, sha256OfJson, type DriveGateway } from '@/modules/drive';
import {
  assertApprovalExecutable,
  assertDeletionEligible,
  confirmationMatches,
} from './domain/deletion';
import {
  buildManifest,
  manifestSha256,
  manifestTotals,
  type ManifestEntry,
} from './domain/manifest';
import {
  DEFAULT_RETENTION_POLICY,
  computeRetentionWindow,
  isRetentionElapsed,
  type RetentionPolicy,
} from './domain/retention';
import { evaluateRestore } from './domain/restore';
import { canTransitionRun } from './domain/states';
import { evaluateVerification } from './domain/verification';
import type {
  ArchiveRepository,
  BackupSource,
  DatabaseExporter,
  DeletionExecutor,
  RestoreExecutor,
} from './ports';
import type {
  ArchiveRun,
  ArchiveRunState,
  ArchiveRunView,
  BackupRun,
  DeletionApproval,
} from './types';

export interface ArchiveServiceDeps {
  readonly repo: ArchiveRepository;
  readonly classroom: ClassroomPort;
  readonly authz: Pick<AuthorizationService, 'requirePermission'>;
  readonly audit: AuditService;
  readonly drive: DriveGateway;
  readonly source: BackupSource;
  readonly exporter: DatabaseExporter;
  readonly restorer: RestoreExecutor;
  readonly deleter: DeletionExecutor;
  /** Drive folder (outside the live tree, ideally another Google account — D-009) that receives file copies. */
  readonly backupParentDriveId: string;
  readonly policy?: Partial<RetentionPolicy>;
  readonly restoreSampleSize?: number;
  readonly now?: () => Date;
  readonly newId?: () => string;
  /** Checked BEFORE a backup changes anything; an error keeps the run where it is (storage not connected). */
  readonly backupReadiness?: () => Result<void, AppError>;
  /** Schedules the label-only jobs of `./jobs.ts`. Best effort: the guards read the clock, never the label. */
  readonly enqueue?: (job: { jobType: string; dedupeKey: string; runAt: string }) => Promise<void>;
}

export interface ArchiveService {
  listRuns(
    ctx: AuthContext,
    query: { limit: number; cursor?: string | undefined },
  ): Promise<Result<{ items: ArchiveRunView[]; nextCursor: string | null }, AppError>>;
  getRun(ctx: AuthContext, id: ArchiveRunId): Promise<Result<ArchiveRunView, AppError>>;
  startBackup(ctx: AuthContext, id: ArchiveRunId): Promise<Result<ArchiveRunView, AppError>>;
  verify(ctx: AuthContext, id: ArchiveRunId): Promise<Result<ArchiveRunView, AppError>>;
  restoreTest(ctx: AuthContext, id: ArchiveRunId): Promise<Result<ArchiveRunView, AppError>>;
  startRetention(ctx: AuthContext, id: ArchiveRunId): Promise<Result<ArchiveRunView, AppError>>;
  requestDeletion(ctx: AuthContext, id: ArchiveRunId): Promise<Result<DeletionView, AppError>>;
  approveDeletion(
    ctx: AuthContext,
    requestId: string,
    input: SensitiveInput & { confirmation: string },
  ): Promise<Result<DeletionView, AppError>>;
  executeDeletion(
    ctx: AuthContext,
    requestId: string,
    input: SensitiveInput,
  ): Promise<Result<DeletionView, AppError>>;
  /** Job entry points (no user context; `system` actor). Never delete anything. */
  sweepRetention(limit?: number): Promise<number>;
  expireStaleApprovals(limit?: number): Promise<number>;
}

/** Fresh-login evidence for the Owner-only, re-authentication-protected steps. */
export interface SensitiveInput {
  readonly lastAuthenticatedAt: Date | null;
}

export interface DeletionView {
  readonly id: string;
  readonly archiveRunId: ArchiveRunId;
  readonly state: DeletionApproval['state'];
  readonly requestedAt: string;
  readonly approvalValidUntil: string | null;
  /** The phrase the Owner must type to approve (so the UI can show it); contains only the year label. */
  readonly confirmationPhrase: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pre = (key: string): AppError => appError('PRECONDITION_FAILED', key);
const conflict = (key: string): AppError => appError('CONFLICT', key);
const encodeCursor = (createdAt: string, id: string): string =>
  btoa(JSON.stringify([createdAt, id])).replace(/=+$/, '');
function decodeCursor(c: string | undefined): { createdAt: string; id: ArchiveRunId } | null {
  if (c === undefined) return null;
  try {
    const [createdAt, id] = JSON.parse(atob(c)) as [unknown, unknown];
    return typeof createdAt === 'string' &&
      !Number.isNaN(Date.parse(createdAt)) &&
      typeof id === 'string' &&
      UUID.test(id)
      ? { createdAt, id: id as ArchiveRunId }
      : null;
  } catch {
    return null;
  }
}
/** Transient provider/network problems must not be recorded as evidence of failure. */
const isTransient = (e: AppError): boolean =>
  e.code === 'SERVICE_UNAVAILABLE' ||
  e.code === 'RATE_LIMITED' ||
  e.code === 'DRIVE_NOT_CONNECTED' ||
  e.code === 'OWNER_DRIVE_UNAVAILABLE';

export function createArchiveService(deps: ArchiveServiceDeps): ArchiveService {
  const policy: RetentionPolicy = { ...DEFAULT_RETENTION_POLICY, ...deps.policy };
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? randomUuid;
  const sampleSize = deps.restoreSampleSize ?? 20;
  const { repo } = deps;

  const requireView = (ctx: AuthContext): Result<void, AppError> => {
    const a =
      ctx.accountStatus === 'approved'
        ? ok(undefined)
        : err(appError('ACCOUNT_PENDING', 'auth.account_not_approved'));
    return a.ok ? deps.authz.requirePermission(ctx, 'archive.view') : a;
  };
  const requireOperate = (ctx: AuthContext): Result<void, AppError> => {
    const a =
      ctx.accountStatus === 'approved'
        ? ok(undefined)
        : err(appError('ACCOUNT_PENDING', 'auth.account_not_approved'));
    return a.ok ? deps.authz.requirePermission(ctx, 'archive.operate') : a;
  };
  /** Permanent deletion: the single Owner, with the explicit permission AND a fresh login. */
  const requireDeletionAuthority = (
    ctx: AuthContext,
    input: SensitiveInput,
  ): Result<Date, AppError> => {
    if (ctx.accountStatus !== 'approved')
      return err(appError('ACCOUNT_PENDING', 'auth.account_not_approved'));
    const p = deps.authz.requirePermission(ctx, 'archive.approve_deletion');
    if (!p.ok) return p;
    if (ctx.role !== 'owner') return err(appError('FORBIDDEN', 'auth.forbidden'));
    return requireRecentReauth(input.lastAuthenticatedAt, now(), policy.reauthMaxAgeSeconds);
  };

  async function transition(
    run: ArchiveRun,
    to: ArchiveRunState,
    failureReason: string | null = null,
  ): Promise<boolean> {
    if (!canTransitionRun(run.state, to)) return false;
    return repo.transitionRun({
      id: run.id,
      from: run.state,
      to,
      at: now().toISOString(),
      failureReason,
    });
  }

  async function view(run: ArchiveRun): Promise<ArchiveRunView> {
    const attempt = await repo.latestAttempt(run.id);
    const backups = attempt === null ? [] : await repo.listBackupRuns(run.id, attempt);
    const db = backups.find((b) => b.kind === 'database');
    const dr = backups.find((b) => b.kind === 'drive');
    const year = await deps.classroom.getYear(run.academicYearId);
    const [verification, restore, retention, deletion] = await Promise.all([
      repo.latestVerification(run.id),
      repo.latestRestoreTest(run.id),
      repo.getRetention(run.id),
      repo.findOpenDeletion(run.id),
    ]);
    return {
      id: run.id,
      academicYearId: run.academicYearId,
      yearLabel: year?.label ?? '',
      state: run.state,
      createdAt: run.createdAt,
      stateChangedAt: run.stateChangedAt,
      failureReason: run.failureReason,
      backup:
        attempt === null
          ? null
          : {
              attempt,
              database: db === undefined ? null : { state: db.state, finishedAt: db.finishedAt },
              drive:
                dr === undefined
                  ? null
                  : {
                      state: dr.state,
                      finishedAt: dr.finishedAt,
                      fileCount: dr.fileCount,
                      totalBytes: dr.totalBytes,
                    },
            },
      verification:
        verification === null
          ? null
          : { state: verification.state, verifiedAt: verification.verifiedAt },
      restoreTest: restore === null ? null : { state: restore.state, testedAt: restore.testedAt },
      retention:
        retention === null
          ? null
          : {
              startedAt: retention.startedAt,
              expiresAt: retention.expiresAt,
              state: retention.state,
              eligibleForDeletionRequest:
                isRetentionElapsed(retention, now()) &&
                verification?.state === 'passed' &&
                restore?.state === 'passed',
            },
      deletion:
        deletion === null
          ? null
          : {
              id: deletion.id,
              state: deletion.state,
              approvalValidUntil: deletion.approvalValidUntil,
            },
    };
  }

  const deletionView = (d: DeletionApproval, label: string): DeletionView => ({
    id: d.id,
    archiveRunId: d.archiveRunId,
    state: d.state,
    requestedAt: d.requestedAt,
    approvalValidUntil: d.approvalValidUntil,
    confirmationPhrase: `DELETE ${label.normalize('NFC').trim()}`,
  });

  async function loadRun(id: ArchiveRunId): Promise<Result<ArchiveRun, AppError>> {
    const run = await repo.getRun(id);
    return run === null ? err(notFound()) : ok(run);
  }

  async function schedule(jobType: string, id: string, runAt: string): Promise<void> {
    try {
      await deps.enqueue?.({ jobType, dedupeKey: `${jobType}:${id}`, runAt });
    } catch {
      // Labels lag until the next user action; eligibility is always decided from the clock.
    }
  }

  /** Failure path for the backup step: mark the runs failed, the archive run failed, audit. */
  async function failBackup(
    run: ArchiveRun,
    runs: readonly BackupRun[],
    reasonKey: string,
    ctx: AuthContext,
  ): Promise<AppError> {
    for (const b of runs)
      if (b.state === 'running')
        await repo.updateBackupRun(b.id, {
          state: 'failed',
          finishedAt: now().toISOString(),
          error: reasonKey,
        });
    await transition({ ...run, state: 'backing_up' }, 'failed', reasonKey);
    await deps.audit.record(ctx, {
      action: 'archive.backup.failed',
      targetType: 'archive_run',
      targetId: run.id,
      academicYearId: run.academicYearId,
      outcome: 'failed',
      reason: reasonKey,
    });
    return pre(reasonKey);
  }

  /** Both backup kinds of the verified/tested attempt completed, and verification + restore share that attempt. */
  async function evidenceFor(runId: ArchiveRunId) {
    const [verification, restore] = await Promise.all([
      repo.latestVerification(runId),
      repo.latestRestoreTest(runId),
    ]);
    const sameAttempt =
      verification !== null && restore !== null && verification.attempt === restore.attempt;
    const backups = sameAttempt ? await repo.listBackupRuns(runId, verification.attempt) : [];
    const complete = ['database', 'drive'].every((k) =>
      backups.some((b) => b.kind === k && b.state === 'completed'),
    );
    return { verification, restore, sameAttempt, complete };
  }

  const service: ArchiveService = {
    async listRuns(ctx, query) {
      const g = requireView(ctx);
      if (!g.ok) return g;
      const before = decodeCursor(query.cursor);
      if (query.cursor !== undefined && before === null)
        return err(
          appError('VALIDATION_FAILED', 'validation.failed', {
            details: [{ path: 'cursor', issue: 'invalid' }],
          }),
        );
      const rows = await repo.listRuns({
        limit: query.limit + 1,
        ...(before === null ? {} : { before }),
      });
      const page = rows.slice(0, query.limit);
      const last = page[page.length - 1];
      return ok({
        items: await Promise.all(page.map(view)),
        nextCursor:
          rows.length > query.limit && last !== undefined
            ? encodeCursor(last.createdAt, last.id)
            : null,
      });
    },

    async getRun(ctx, id) {
      const g = requireView(ctx);
      if (!g.ok) return g;
      const run = await loadRun(id);
      return run.ok ? ok(await view(run.value)) : run;
    },

    async startBackup(ctx, id) {
      const g = requireOperate(ctx);
      if (!g.ok) return g;
      const loaded = await loadRun(id);
      if (!loaded.ok) return loaded;
      const run = loaded.value;
      if (run.state !== 'frozen' && run.state !== 'failed')
        return err(conflict('archive.invalid_state'));
      const year = await deps.classroom.getYear(run.academicYearId);
      if (year === null || year.status !== 'archived') return err(pre('archive.year_not_archived'));
      const ready = deps.backupReadiness?.();
      if (ready !== undefined && !ready.ok) return ready;
      if (!(await transition(run, 'backing_up'))) return err(conflict('archive.invalid_state')); // lost a race: one backup at a time
      const attempt = ((await repo.latestAttempt(run.id)) ?? 0) + 1;
      const started = now().toISOString();
      const mk = (kind: BackupRun['kind']): BackupRun => ({
        id: newId(),
        archiveRunId: run.id,
        attempt,
        kind,
        state: 'running',
        startedAt: started,
        finishedAt: null,
        manifestSha256: null,
        rowCounts: null,
        fileCount: null,
        totalBytes: null,
        locationRef: null,
        error: null,
      });
      const dbRun = mk('database');
      const driveRun = mk('drive');
      await repo.insertBackupRun(dbRun);
      await repo.insertBackupRun(driveRun);
      await deps.audit.record(ctx, {
        action: 'archive.backup.started',
        targetType: 'archive_run',
        targetId: run.id,
        academicYearId: run.academicYearId,
        metadata: { attempt },
      });
      const both = [dbRun, driveRun];
      const backingUp: ArchiveRun = { ...run, state: 'backing_up' };
      try {
        const exported = await deps.exporter.exportYear({
          archiveRunId: run.id,
          yearId: run.academicYearId,
          attempt,
        });
        if (!exported.ok)
          return err(await failBackup(backingUp, both, 'archive.database_export_failed', ctx));
        const files = await deps.source.listDriveFiles(run.academicYearId);
        if (!files.ok)
          return err(await failBackup(backingUp, both, 'archive.inventory_failed', ctx));

        const entries: ManifestEntry[] = [];
        for (const f of files.value) {
          const copy = await deps.drive.copyObject(f.driveFileId, {
            objectName: `bk_${run.id}_${String(attempt)}_${f.fileVersionId}`,
            parentDriveId: deps.backupParentDriveId,
          });
          if (!copy.ok)
            return err(await failBackup(backingUp, both, 'archive.file_copy_failed', ctx));
          entries.push({
            fileVersionId: f.fileVersionId,
            sourceSizeBytes: f.sizeBytes,
            sourceMd5: f.md5,
            backupSizeBytes: copy.value.sizeBytes,
            backupMd5: copy.value.md5,
            backupRef: copy.value.driveFileId,
          });
        }
        const manifest = buildManifest({ archiveRunId: run.id, attempt, entries });
        const hash = await manifestSha256(manifest);
        const totals = manifestTotals(manifest);
        await repo.saveManifest(run.id, attempt, manifest);
        const finished = now().toISOString();
        await repo.updateBackupRun(driveRun.id, {
          state: 'completed',
          finishedAt: finished,
          manifestSha256: hash,
          fileCount: totals.fileCount,
          totalBytes: totals.totalBytes,
        });
        await repo.updateBackupRun(dbRun.id, {
          state: 'completed',
          finishedAt: finished,
          manifestSha256: exported.value.sha256,
          rowCounts: exported.value.rowCounts,
          locationRef: exported.value.locationRef,
          totalBytes: exported.value.bytes,
        });
        await transition(backingUp, 'verifying');
        await deps.audit.record(ctx, {
          action: 'archive.backup.completed',
          targetType: 'archive_run',
          targetId: run.id,
          academicYearId: run.academicYearId,
          metadata: { attempt, files: totals.fileCount, bytes: totals.totalBytes },
        });
      } catch {
        return err(await failBackup(backingUp, both, 'archive.internal', ctx));
      }
      const fresh = await repo.getRun(run.id);
      return ok(await view(fresh ?? run));
    },

    async verify(ctx, id) {
      const g = requireOperate(ctx);
      if (!g.ok) return g;
      const loaded = await loadRun(id);
      if (!loaded.ok) return loaded;
      const run = loaded.value;
      if (run.state !== 'verifying') return err(conflict('archive.invalid_state'));
      const attempt = await repo.latestAttempt(run.id);
      if (attempt === null) return err(pre('archive.no_backup'));
      const backups = await repo.listBackupRuns(run.id, attempt);
      const db = backups.find((b) => b.kind === 'database');
      const drv = backups.find((b) => b.kind === 'drive');
      const manifest = await repo.getManifest(run.id, attempt);
      if (
        db?.state !== 'completed' ||
        drv?.state !== 'completed' ||
        manifest === null ||
        db.locationRef === null
      )
        return err(pre('archive.backup_incomplete'));

      const [liveCounts, inventory] = await Promise.all([
        deps.source.liveRowCounts(run.academicYearId),
        deps.source.listDriveFiles(run.academicYearId),
      ]);
      if (!liveCounts.ok) return liveCounts;
      if (!inventory.ok) return inventory;
      const readBack = await deps.exporter.readBack(db.locationRef);
      if (!readBack.ok && isTransient(readBack.error)) return readBack;

      const facts = new Map<string, { sizeBytes: number; md5: string | null } | null>();
      for (const e of manifest.entries) {
        const o = await deps.drive.getObject(e.backupRef);
        if (!o.ok && isTransient(o.error)) return o; // do not record an outage as a failed verification
        facts.set(
          e.backupRef,
          o.ok && !o.value.trashed ? { sizeBytes: o.value.sizeBytes, md5: o.value.md5 } : null,
        );
      }
      const result = evaluateVerification({
        manifest,
        storedManifestSha256: drv.manifestSha256 ?? '',
        recomputedManifestSha256: await manifestSha256(manifest),
        sourceInventory: inventory.value.map((f) => ({
          fileVersionId: f.fileVersionId,
          sizeBytes: f.sizeBytes,
          md5: f.md5,
        })),
        backupFacts: facts,
        liveRowCounts: liveCounts.value,
        exportedRowCounts: db.rowCounts ?? {},
        storedDbSha256: db.manifestSha256 ?? '',
        readBackDbSha256: readBack.ok ? readBack.value.sha256 : null,
      });
      await repo.insertVerification({
        id: newId(),
        archiveRunId: run.id,
        attempt,
        state: result.state,
        checks: result.checks,
        verifiedAt: now().toISOString(),
        verifiedBy: ctx.userId,
      });
      const passed = result.state === 'passed';
      await deps.audit.record(ctx, {
        action: passed ? 'archive.verification.passed' : 'archive.verification.failed',
        targetType: 'archive_run',
        targetId: run.id,
        academicYearId: run.academicYearId,
        outcome: passed ? 'success' : 'failed',
        metadata: {
          attempt,
          failedChecks: result.checks.filter((c) => !c.passed).map((c) => c.id),
        },
      });
      await transition(
        run,
        passed ? 'restore_testing' : 'failed',
        passed ? null : 'archive.verification_failed',
      );
      return ok(await view((await repo.getRun(run.id)) ?? run));
    },

    async restoreTest(ctx, id) {
      const g = requireOperate(ctx);
      if (!g.ok) return g;
      const loaded = await loadRun(id);
      if (!loaded.ok) return loaded;
      const run = loaded.value;
      if (run.state !== 'restore_testing') return err(conflict('archive.invalid_state'));
      const verification = await repo.latestVerification(run.id);
      if (verification?.state !== 'passed') return err(pre('archive.evidence_not_passed'));
      const backups = await repo.listBackupRuns(run.id, verification.attempt);
      const db = backups.find((b) => b.kind === 'database');
      const restored = await deps.restorer.restoreToScratch({
        archiveRunId: run.id,
        attempt: verification.attempt,
        sampleSize,
      });
      if (!restored.ok) return restored; // infrastructure problem: nothing recorded, safe to retry
      const result = evaluateRestore({
        evidence: restored.value,
        expectedRowCounts: db?.rowCounts ?? {},
        minSampleSize: sampleSize,
      });
      await repo.insertRestoreTest({
        id: newId(),
        archiveRunId: run.id,
        attempt: verification.attempt,
        state: result.state,
        checks: result.checks,
        evidenceSha256: await sha256OfJson(restored.value),
        testedAt: now().toISOString(),
        testedBy: ctx.userId,
      });
      const passed = result.state === 'passed';
      await deps.audit.record(ctx, {
        action: passed ? 'archive.restore_test.passed' : 'archive.restore_test.failed',
        targetType: 'archive_run',
        targetId: run.id,
        academicYearId: run.academicYearId,
        outcome: passed ? 'success' : 'failed',
        metadata: {
          attempt: verification.attempt,
          failedChecks: result.checks.filter((c) => !c.passed).map((c) => c.id),
        },
      });
      await transition(
        run,
        passed ? 'retention_pending' : 'failed',
        passed ? null : 'archive.restore_test_failed',
      );
      return ok(await view((await repo.getRun(run.id)) ?? run));
    },

    async startRetention(ctx, id) {
      const g = requireOperate(ctx);
      if (!g.ok) return g;
      const loaded = await loadRun(id);
      if (!loaded.ok) return loaded;
      const run = loaded.value;
      if (run.state !== 'retention_pending') return err(conflict('archive.invalid_state'));
      if ((await repo.getRetention(run.id)) !== null)
        return err(conflict('archive.retention_exists'));
      const ev = await evidenceFor(run.id);
      if (
        ev.verification?.state !== 'passed' ||
        ev.restore?.state !== 'passed' ||
        !ev.sameAttempt ||
        !ev.complete
      )
        return err(pre('archive.evidence_not_passed'));
      const window = computeRetentionWindow({
        verifiedAt: new Date(ev.verification.verifiedAt),
        testedAt: new Date(ev.restore.testedAt),
        months: policy.months,
      });
      await repo.insertRetention({
        archiveRunId: run.id,
        verificationId: ev.verification.id,
        restoreTestId: ev.restore.id,
        startedAt: window.startedAt.toISOString(),
        expiresAt: window.expiresAt.toISOString(),
        state: 'running',
      });
      await transition(run, 'retention_running');
      await schedule('archive.sweep_retention', run.id, window.expiresAt.toISOString());
      await deps.audit.record(ctx, {
        action: 'archive.retention.started',
        targetType: 'archive_run',
        targetId: run.id,
        academicYearId: run.academicYearId,
        metadata: {
          startedAt: window.startedAt.toISOString(),
          expiresAt: window.expiresAt.toISOString(),
        },
      });
      return ok(await view((await repo.getRun(run.id)) ?? run));
    },

    async requestDeletion(ctx, id) {
      const g = requireOperate(ctx);
      if (!g.ok) return g;
      const loaded = await loadRun(id);
      if (!loaded.ok) return loaded;
      let run = loaded.value;
      if (run.state !== 'retention_running' && run.state !== 'retention_expired')
        return err(conflict('archive.invalid_state'));
      const retention = await repo.getRetention(run.id);
      const ev = await evidenceFor(run.id);
      const eligible = assertDeletionEligible({
        retention,
        verificationPassed: ev.verification?.state === 'passed' && ev.complete && ev.sameAttempt,
        restorePassed: ev.restore?.state === 'passed',
        now: now(),
      });
      if (!eligible.ok) return eligible;
      if (run.state === 'retention_running') {
        // The stored label lagged the clock: bring it in line before moving on.
        if (!(await transition(run, 'retention_expired')))
          return err(conflict('archive.invalid_state'));
        await repo.updateRetention(run.id, { state: 'expired' });
        run = { ...run, state: 'retention_expired' };
      }
      if ((await repo.findOpenDeletion(run.id)) !== null)
        return err(conflict('archive.deletion_already_requested'));
      const scope = await deps.deleter.describeScope(run.id);
      if (!scope.ok) return scope;
      const d: DeletionApproval = {
        id: newId(),
        archiveRunId: run.id,
        requestedBy: ctx.userId,
        requestedAt: now().toISOString(),
        scopeSha256: await sha256OfJson(scope.value),
        state: 'requested',
        approvedBy: null,
        approvedAt: null,
        approvalEvidence: null,
        approvalValidUntil: null,
        executedAt: null,
        executedBy: null,
      };
      await repo.insertDeletion(d);
      await deps.audit.record(ctx, {
        action: 'archive.deletion.requested',
        targetType: 'archive_run',
        targetId: run.id,
        academicYearId: run.academicYearId,
        metadata: { requestId: d.id, scopeSha256: d.scopeSha256 },
      });
      const year = await deps.classroom.getYear(run.academicYearId);
      return ok(deletionView(d, year?.label ?? ''));
    },

    async approveDeletion(ctx, requestId, input) {
      const auth = requireDeletionAuthority(ctx, input);
      if (!auth.ok) return auth;
      const d = await repo.getDeletion(requestId);
      if (d === null) return err(notFound());
      if (d.state !== 'requested') return err(conflict('archive.invalid_state'));
      const loaded = await loadRun(d.archiveRunId);
      if (!loaded.ok) return loaded;
      const run = loaded.value;
      if (run.state !== 'retention_expired') return err(conflict('archive.invalid_state'));
      const ev = await evidenceFor(run.id);
      const eligible = assertDeletionEligible({
        retention: await repo.getRetention(run.id),
        verificationPassed: ev.verification?.state === 'passed' && ev.complete && ev.sameAttempt,
        restorePassed: ev.restore?.state === 'passed',
        now: now(),
      });
      if (!eligible.ok) return eligible;
      const year = await deps.classroom.getYear(run.academicYearId);
      if (year === null || !(await confirmationMatches(input.confirmation, year.label))) {
        return err(
          appError('VALIDATION_FAILED', 'validation.failed', {
            details: [{ path: 'confirmation', issue: 'mismatch' }],
          }),
        );
      }
      const scope = await deps.deleter.describeScope(run.id);
      if (!scope.ok) return scope;
      if ((await sha256OfJson(scope.value)) !== d.scopeSha256) {
        // What would be deleted changed since the request: the request is void; a new one is required.
        await repo.updateDeletion(d.id, { state: 'cancelled' });
        await deps.audit.record(ctx, {
          action: 'archive.deletion.cancelled',
          targetType: 'archive_run',
          targetId: run.id,
          academicYearId: run.academicYearId,
          reason: 'scope_changed',
          metadata: { requestId: d.id },
        });
        return err(conflict('archive.scope_changed'));
      }
      const at = now();
      const validUntil = new Date(
        at.getTime() + policy.approvalValidDays * 86_400_000,
      ).toISOString();
      const updated = {
        state: 'approved' as const,
        approvedBy: ctx.userId,
        approvedAt: at.toISOString(),
        approvalValidUntil: validUntil,
        approvalEvidence: {
          reauthAt: auth.value.toISOString(),
          confirmationSha256: await sha256OfJson(input.confirmation.normalize('NFC').trim()),
          requestId: ctx.requestId,
        },
      };
      if (!(await transition(run, 'deletion_approved')))
        return err(conflict('archive.invalid_state'));
      await repo.updateDeletion(d.id, updated);
      await schedule('archive.expire_approvals', d.id, validUntil);
      await deps.audit.record(ctx, {
        action: 'archive.deletion.approved',
        targetType: 'archive_run',
        targetId: run.id,
        academicYearId: run.academicYearId,
        metadata: { requestId: d.id, validUntil },
      });
      return ok(deletionView({ ...d, ...updated }, year.label));
    },

    async executeDeletion(ctx, requestId, input) {
      const auth = requireDeletionAuthority(ctx, input);
      if (!auth.ok) return auth;
      const d = await repo.getDeletion(requestId);
      if (d === null) return err(notFound());
      const loaded = await loadRun(d.archiveRunId);
      if (!loaded.ok) return loaded;
      const run = loaded.value;
      const retention = await repo.getRetention(run.id);
      if (retention === null || run.state !== 'deletion_approved')
        return err(conflict('archive.invalid_state'));
      const executable = assertApprovalExecutable({ approval: d, retention, now: now() });
      if (!executable.ok) {
        if (executable.error.message === 'archive.approval_expired') {
          await repo.updateDeletion(d.id, { state: 'expired' });
          await transition(run, 'retention_expired');
          await deps.audit.record('system', {
            action: 'archive.deletion.expired',
            targetType: 'archive_run',
            targetId: run.id,
            academicYearId: run.academicYearId,
            metadata: { requestId: d.id },
          });
        }
        return executable;
      }
      // Defense in depth: everything is re-verified at execution time, not trusted from approval time.
      const ev = await evidenceFor(run.id);
      const eligible = assertDeletionEligible({
        retention,
        verificationPassed: ev.verification?.state === 'passed' && ev.complete && ev.sameAttempt,
        restorePassed: ev.restore?.state === 'passed',
        now: now(),
      });
      if (!eligible.ok) return eligible;
      const scope = await deps.deleter.describeScope(run.id);
      if (!scope.ok) return scope;
      if ((await sha256OfJson(scope.value)) !== d.scopeSha256)
        return err(conflict('archive.scope_changed'));
      const done = await deps.deleter.execute({ archiveRunId: run.id, scope: scope.value });
      if (!done.ok) return done; // approval stays valid; the Owner may retry within its window
      const at = now().toISOString();
      await repo.updateDeletion(d.id, {
        state: 'executed',
        executedAt: at,
        executedBy: ctx.userId,
      });
      await transition(run, 'deleted');
      await deps.audit.record(ctx, {
        action: 'archive.deletion.executed',
        targetType: 'archive_run',
        targetId: run.id,
        academicYearId: run.academicYearId,
        metadata: { requestId: d.id, deleted: done.value.deleted },
      });
      const year = await deps.classroom.getYear(run.academicYearId);
      return ok(
        deletionView(
          { ...d, state: 'executed', executedAt: at, executedBy: ctx.userId },
          year?.label ?? '',
        ),
      );
    },

    async sweepRetention(limit = 100) {
      let n = 0;
      for (const run of await repo.listRunsByState('retention_running', limit)) {
        const retention = await repo.getRetention(run.id);
        if (retention === null || !isRetentionElapsed(retention, now())) continue;
        if (await transition(run, 'retention_expired')) {
          await repo.updateRetention(run.id, { state: 'expired' });
          await deps.audit.record('system', {
            action: 'archive.retention.expired',
            targetType: 'archive_run',
            targetId: run.id,
            academicYearId: run.academicYearId,
          });
          n += 1;
        }
      }
      return n;
    },

    async expireStaleApprovals(limit = 100) {
      let n = 0;
      for (const run of await repo.listRunsByState('deletion_approved', limit)) {
        const d = await repo.findOpenDeletion(run.id);
        if (
          d?.approvalValidUntil == null ||
          now().getTime() <= new Date(d.approvalValidUntil).getTime()
        )
          continue;
        await repo.updateDeletion(d.id, { state: 'expired' });
        await transition(run, 'retention_expired');
        await deps.audit.record('system', {
          action: 'archive.deletion.expired',
          targetType: 'archive_run',
          targetId: run.id,
          academicYearId: run.academicYearId,
          metadata: { requestId: d.id },
        });
        n += 1;
      }
      return n;
    },
  };
  return service;
}
