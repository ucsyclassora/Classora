import {
  AcademicYearId,
  ArchiveRunId,
  UserId,
  appError,
  err,
  ok,
  type AcademicYear,
  type AuthContext,
  type ClassroomPort,
} from '@/shared/contracts';
import { createRecordingAuditService, makeAuthContext } from '@/platform/testing';
import { createFakeDrive, type FakeDrive } from '@/modules/drive';
import { createArchiveService, type ArchiveService, type ArchiveServiceDeps } from '../service';
import type { ArchiveRun } from '../types';
import {
  createFakeArchiveWorld,
  createInMemoryArchiveRepository,
  type FakeArchiveWorld,
  type InMemoryArchiveRepository,
} from './memory';

let seq = 0;
const uuid = (): string => {
  seq += 1;
  return `30000000-0000-4000-8000-${seq.toString().padStart(12, '0')}`;
};

export interface ArchiveKit {
  service: ArchiveService;
  repo: InMemoryArchiveRepository;
  world: FakeArchiveWorld;
  drive: FakeDrive;
  audit: ReturnType<typeof createRecordingAuditService>;
  clock: { now(): Date; advance(ms: number): void; set(d: Date): void };
  runId: ArchiveRunId;
  yearId: AcademicYearId;
  yearLabel: string;
  owner: AuthContext;
  operator: AuthContext;
  viewer: AuthContext;
  member: AuthContext;
  /** Seed N source files (real bytes in the fake Drive) so backups have something to copy. */
  seedFiles(n: number): void;
  /** Drive the run to a given state through the REAL service calls. */
  advanceTo(
    state:
      | 'verifying'
      | 'restore_testing'
      | 'retention_pending'
      | 'retention_running'
      | 'retention_expired',
  ): Promise<void>;
}

export function createArchiveKit(
  opts: {
    policy?: ArchiveServiceDeps['policy'];
    files?: number;
    extra?: Partial<ArchiveServiceDeps>;
  } = {},
): Promise<ArchiveKit> {
  let t = new Date('2027-07-01T10:00:00.000Z').getTime();
  const clock = {
    now: () => new Date(t),
    advance: (ms: number) => void (t += ms),
    set: (d: Date) => void (t = d.getTime()),
  };
  const repo = createInMemoryArchiveRepository();
  const world = createFakeArchiveWorld();
  const drive = createFakeDrive(clock.now);
  const audit = createRecordingAuditService();
  const yearId = AcademicYearId.parse(uuid());
  const yearLabel = '၂၀၂၆-၂၀၂၇';
  const year: AcademicYear = {
    id: yearId,
    label: yearLabel,
    startsOn: '2026-09-01',
    endsOn: '2027-06-30',
    status: 'archived',
    archivedAt: '2027-07-01T00:00:00.000Z',
  };
  const classroom: ClassroomPort = {
    getActiveYear: () => Promise.resolve(null),
    getYear: (id) => Promise.resolve(id === yearId ? year : null),
    isCurrentMember: () => Promise.resolve(false),
    wasMember: () => Promise.resolve(false),
    isYearWritable: () => Promise.resolve(false),
    isEnrolled: () => Promise.resolve(false),
  };
  const authz: ArchiveServiceDeps['authz'] = {
    requirePermission: (ctx, key) =>
      ctx.permissions.has(key) ? ok(undefined) : err(appError('FORBIDDEN', 'auth.forbidden')),
  };
  const runId = ArchiveRunId.parse(uuid());
  const owner = makeAuthContext({ role: 'owner', userId: UserId.parse(uuid()) });
  const run: ArchiveRun = {
    id: runId,
    academicYearId: yearId,
    state: 'frozen',
    initiatedBy: owner.userId,
    createdAt: '2027-07-01T00:00:00.000Z',
    stateChangedAt: '2027-07-01T00:00:00.000Z',
    failureReason: null,
  };
  repo.seedRun(run);
  const service = createArchiveService({
    repo,
    classroom,
    authz,
    audit,
    drive,
    source: world.source,
    exporter: world.exporter,
    restorer: world.restorer,
    deleter: world.deleter,
    backupParentDriveId: 'BACKUP-FOLDER',
    now: clock.now,
    newId: uuid,
    restoreSampleSize: 3,
    ...(opts.policy === undefined ? {} : { policy: opts.policy }),
    ...(opts.extra ?? {}),
  });
  const seedFiles = (n: number): void => {
    world.source.files = Array.from({ length: n }, (_, i) => {
      const bytes = new TextEncoder().encode(`file-${String(i)}-content`);
      const o = drive.seed({ name: `cls_${String(i)}`, bytes });
      return {
        fileVersionId: `ver-${String(i)}`,
        driveFileId: o.driveFileId,
        sizeBytes: o.sizeBytes,
        md5: o.md5,
      };
    });
  };
  const kit: ArchiveKit = {
    service,
    repo,
    world,
    drive,
    audit,
    clock,
    runId,
    yearId,
    yearLabel,
    owner,
    operator: makeAuthContext({
      role: 'senior_admin',
      permissions: ['archive.view', 'archive.operate'],
      userId: UserId.parse(uuid()),
    }),
    viewer: makeAuthContext({
      role: 'senior_admin',
      permissions: ['archive.view'],
      userId: UserId.parse(uuid()),
    }),
    member: makeAuthContext({ role: 'member', userId: UserId.parse(uuid()) }),
    seedFiles,
    async advanceTo(target) {
      // Each step is the real service call; `reaches` is the state the run is in once it succeeds.
      const chain = [
        ['verifying', () => service.startBackup(owner, runId)],
        ['restore_testing', () => service.verify(owner, runId)],
        ['retention_pending', () => service.restoreTest(owner, runId)],
        ['retention_running', () => service.startRetention(owner, runId)],
      ] as const;
      for (const [reaches, step] of chain) {
        const r = await step();
        if (!r.ok) throw new Error(`advance to ${reaches} failed: ${r.error.message}`);
        if (reaches === target) return;
      }
      clock.advance(62 * 86_400_000);
      await service.sweepRetention();
    },
  };
  seedFiles(opts.files ?? 3);
  return Promise.resolve(kit);
}
