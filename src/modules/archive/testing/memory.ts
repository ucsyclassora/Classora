import { appError, err, ok, type ArchiveRunId } from '@/shared/contracts';
import { sha256Hex } from '@/modules/drive';
import type { RestoreEvidence } from '../domain/restore';
import type { BackupManifest } from '../domain/manifest';
import type {
  ArchiveRepository,
  BackupSource,
  DatabaseExporter,
  DeletionExecutor,
  RestoreExecutor,
  SourceFileRef,
} from '../ports';
import type {
  ArchiveRetention,
  ArchiveRun,
  BackupRun,
  BackupVerification,
  DeletionApproval,
  RestoreTest,
} from '../types';

/** Deterministic in-memory repository (stand-in for the unapproved archive tables). Never wire in production. */
export interface InMemoryArchiveRepository extends ArchiveRepository {
  readonly state: {
    runs: Map<string, ArchiveRun>;
    backups: BackupRun[];
    manifests: Map<string, BackupManifest>;
    verifications: BackupVerification[];
    restoreTests: RestoreTest[];
    retention: Map<string, ArchiveRetention>;
    deletions: Map<string, DeletionApproval>;
  };
  seedRun(run: ArchiveRun): void;
}

export function createInMemoryArchiveRepository(): InMemoryArchiveRepository {
  const state: InMemoryArchiveRepository['state'] = {
    runs: new Map(),
    backups: [],
    manifests: new Map(),
    verifications: [],
    restoreTests: [],
    retention: new Map(),
    deletions: new Map(),
  };
  const mk = (r: string, a: number): string => `${r}:${String(a)}`;
  const latest = <T extends { archiveRunId: string; verifiedAt?: string; testedAt?: string }>(
    rows: T[],
    runId: string,
  ): T | null =>
    [...rows]
      .filter((r) => r.archiveRunId === runId)
      .sort((a, b) =>
        (a.verifiedAt ?? a.testedAt ?? '') < (b.verifiedAt ?? b.testedAt ?? '') ? 1 : -1,
      )[0] ?? null;
  return {
    state,
    seedRun: (run) => void state.runs.set(run.id, run),
    listRuns: ({ limit, before }) =>
      Promise.resolve(
        [...state.runs.values()]
          .sort((a, b) =>
            a.createdAt === b.createdAt
              ? a.id < b.id
                ? 1
                : -1
              : a.createdAt < b.createdAt
                ? 1
                : -1,
          )
          .filter(
            (r) =>
              before === undefined ||
              r.createdAt < before.createdAt ||
              (r.createdAt === before.createdAt && r.id < before.id),
          )
          .slice(0, limit),
      ),
    listRunsByState: (s, limit) =>
      Promise.resolve([...state.runs.values()].filter((r) => r.state === s).slice(0, limit)),
    getRun: (id) => Promise.resolve(state.runs.get(id) ?? null),
    transitionRun({ id, from, to, at, failureReason }) {
      const r = state.runs.get(id);
      if (r?.state !== from) return Promise.resolve(false);
      state.runs.set(id, {
        ...r,
        state: to,
        stateChangedAt: at,
        failureReason: failureReason ?? null,
      });
      return Promise.resolve(true);
    },
    latestAttempt: (runId) =>
      Promise.resolve(
        state.backups
          .filter((b) => b.archiveRunId === runId)
          .reduce<number | null>((m, b) => (m === null || b.attempt > m ? b.attempt : m), null),
      ),
    insertBackupRun: (b) => (state.backups.push(b), Promise.resolve()),
    updateBackupRun(id, patch) {
      state.backups = state.backups.map((b) => (b.id === id ? { ...b, ...patch } : b));
      return Promise.resolve();
    },
    listBackupRuns: (runId, attempt) =>
      Promise.resolve(
        state.backups.filter((b) => b.archiveRunId === runId && b.attempt === attempt),
      ),
    saveManifest: (runId, attempt, m) => (
      state.manifests.set(mk(runId, attempt), m),
      Promise.resolve()
    ),
    getManifest: (runId, attempt) =>
      Promise.resolve(state.manifests.get(mk(runId, attempt)) ?? null),
    insertVerification: (v) => (state.verifications.push(v), Promise.resolve()),
    latestVerification: (runId) => Promise.resolve(latest(state.verifications, runId)),
    insertRestoreTest: (t) => (state.restoreTests.push(t), Promise.resolve()),
    latestRestoreTest: (runId) => Promise.resolve(latest(state.restoreTests, runId)),
    getRetention: (runId) => Promise.resolve(state.retention.get(runId) ?? null),
    insertRetention: (r) => (state.retention.set(r.archiveRunId, r), Promise.resolve()),
    updateRetention(runId, patch) {
      const r = state.retention.get(runId);
      if (r !== undefined) state.retention.set(runId, { ...r, ...patch });
      return Promise.resolve();
    },
    insertDeletion: (d) => (state.deletions.set(d.id, d), Promise.resolve()),
    getDeletion: (id) => Promise.resolve(state.deletions.get(id) ?? null),
    updateDeletion(id, patch) {
      const d = state.deletions.get(id);
      if (d !== undefined) state.deletions.set(id, { ...d, ...patch });
      return Promise.resolve();
    },
    findOpenDeletion: (runId) =>
      Promise.resolve(
        [...state.deletions.values()].find(
          (d) => d.archiveRunId === runId && (d.state === 'requested' || d.state === 'approved'),
        ) ?? null,
      ),
  };
}

export interface FakeArchiveWorld {
  source: BackupSource & {
    files: SourceFileRef[];
    rowCounts: Record<string, number>;
    failNext(op: 'counts' | 'files'): void;
  };
  exporter: DatabaseExporter & {
    artifacts: Map<string, string>;
    failNext(): void;
    corruptArtifacts(): void;
  };
  restorer: RestoreExecutor & { evidence: RestoreEvidence; failNext(): void };
  deleter: DeletionExecutor & { scope: unknown; executed: ArchiveRunId[]; failNext(): void };
}

export const goodEvidence = (rowCounts: Record<string, number>, samples = 20): RestoreEvidence => ({
  restoredRowCounts: { ...rowCounts },
  integrityViolations: 0,
  sampledFiles: Array.from({ length: samples }, (_, i) => ({
    fileVersionId: `v${String(i)}`,
    matches: true,
  })),
  probes: { historicalMemberCanRead: true, nonMemberDenied: true, writesBlocked: true },
  scratchWiped: true,
});

export function createFakeArchiveWorld(
  init: { files?: SourceFileRef[]; rowCounts?: Record<string, number> } = {},
): FakeArchiveWorld {
  const fails = new Set<string>();
  const take = (k: string): boolean => fails.delete(k);
  const rowCounts = init.rowCounts ?? { lessons: 12, messages: 340, submissions: 25 };
  const artifacts = new Map<string, string>();
  const source: FakeArchiveWorld['source'] = {
    files: init.files ?? [],
    rowCounts,
    failNext: (op) => void fails.add(op),
    liveRowCounts: () =>
      Promise.resolve(
        take('counts')
          ? err(appError('SERVICE_UNAVAILABLE', 'archive.source_unavailable'))
          : ok({ ...source.rowCounts }),
      ),
    listDriveFiles: () =>
      Promise.resolve(
        take('files')
          ? err(appError('SERVICE_UNAVAILABLE', 'archive.source_unavailable'))
          : ok([...source.files]),
      ),
  };
  const exporter: FakeArchiveWorld['exporter'] = {
    artifacts,
    failNext: () => void fails.add('export'),
    corruptArtifacts: () => void [...artifacts.keys()].forEach((k) => artifacts.set(k, 'tampered')),
    async exportYear({ archiveRunId, attempt }) {
      if (take('export')) return err(appError('SERVICE_UNAVAILABLE', 'archive.export_unavailable'));
      const content = JSON.stringify(source.rowCounts);
      const ref = `loc_${archiveRunId}_${String(attempt)}`;
      artifacts.set(ref, content);
      return ok({
        locationRef: ref,
        rowCounts: { ...source.rowCounts },
        sha256: await sha256Hex(content),
        bytes: content.length,
      });
    },
    async readBack(ref) {
      const c = artifacts.get(ref);
      return c === undefined
        ? err(appError('UPSTREAM_ERROR', 'archive.artifact_missing'))
        : ok({ sha256: await sha256Hex(c) });
    },
  };
  const restorer: FakeArchiveWorld['restorer'] = {
    evidence: goodEvidence(rowCounts),
    failNext: () => void fails.add('restore'),
    restoreToScratch: () =>
      Promise.resolve(
        take('restore')
          ? err(appError('SERVICE_UNAVAILABLE', 'archive.restore_unavailable'))
          : ok(restorer.evidence),
      ),
  };
  const deleter: FakeArchiveWorld['deleter'] = {
    scope: { tables: Object.keys(rowCounts), files: 0 },
    executed: [],
    failNext: () => void fails.add('delete'),
    describeScope: () => Promise.resolve(ok(deleter.scope)),
    execute: ({ archiveRunId }) => {
      if (take('delete'))
        return Promise.resolve(err(appError('SERVICE_UNAVAILABLE', 'archive.delete_unavailable')));
      deleter.executed.push(archiveRunId);
      return Promise.resolve(ok({ deleted: 1 }));
    },
  };
  return { source, exporter, restorer, deleter };
}
