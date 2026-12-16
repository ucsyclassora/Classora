import {
  AcademicYearId,
  UserId,
  appError,
  err,
  ok,
  type AcademicYear,
  type AuthContext,
  type ClassroomPort,
  type FileReferenceResolver,
  type PermissionKey,
  type Role,
} from '@/shared/contracts';
import { createInMemoryRateLimiter } from '@/platform/rate-limit';
import { createRecordingAuditService, makeAuthContext } from '@/platform/testing';
import { createFakeDrive, createSecretBox, type FakeDrive, type SecretBox } from '@/modules/drive';
import type { GranteeDirectory } from '../ports';
import { createFilesPort } from '../service/files-port';
import {
  createFilesService,
  type FilesService,
  type FilesServiceDeps,
} from '../service/files-service';
import { createFolderService, type FolderService } from '../service/folder-service';
import type { UploadPolicy } from '../domain/policy';
import { createInMemoryFilesRepositories, type InMemoryFilesRepositories } from './memory';

let seq = 0;
const uuid = (): string => {
  seq += 1;
  return `10000000-0000-4000-8000-${seq.toString().padStart(12, '0')}`;
};

export interface FakeClassroom extends ClassroomPort {
  addYear(status: AcademicYear['status']): AcademicYearId;
  setStatus(id: AcademicYearId, status: AcademicYear['status']): void;
  addMember(user: UserId, year: AcademicYearId): void;
}

export function createFakeClassroom(): FakeClassroom {
  const years = new Map<string, AcademicYear>();
  const members = new Set<string>();
  const key = (u: string, y: string): string => `${u}:${y}`;
  return {
    addYear(status) {
      const id = AcademicYearId.parse(uuid());
      years.set(id, {
        id,
        label: `Year ${String(years.size + 1)}`,
        startsOn: '2026-01-01',
        endsOn: '2026-12-31',
        status,
        archivedAt: status === 'archived' ? '2026-12-31T00:00:00.000Z' : null,
      });
      return id;
    },
    setStatus(id, status) {
      const y = years.get(id);
      if (y !== undefined) years.set(id, { ...y, status });
    },
    addMember: (u, y) => void members.add(key(u, y)),
    getActiveYear: () =>
      Promise.resolve([...years.values()].find((y) => y.status === 'active') ?? null),
    getYear: (id) => Promise.resolve(years.get(id) ?? null),
    isCurrentMember: (u, y) =>
      Promise.resolve(years.get(y)?.status !== 'archived' && members.has(key(u, y))),
    wasMember: (u, y) => Promise.resolve(members.has(key(u, y))),
    isYearWritable: (y) => Promise.resolve(years.get(y)?.status === 'active'),
    isEnrolled: () => Promise.resolve(false),
  };
}

export interface FilesKit {
  repos: InMemoryFilesRepositories;
  drive: FakeDrive;
  vault: SecretBox;
  classroom: FakeClassroom;
  audit: ReturnType<typeof createRecordingAuditService>;
  service: FilesService;
  folders: FolderService;
  port: ReturnType<typeof createFilesPort>;
  clock: { now(): Date; advance(ms: number): void };
  accountStatuses: Map<string, Awaited<ReturnType<GranteeDirectory['getAccountStatus']>>>;
  references: FileReferenceResolver[];
  year: AcademicYearId;
  user(opts?: {
    role?: Role;
    permissions?: readonly PermissionKey[];
    member?: boolean;
    status?: AuthContext['accountStatus'];
  }): AuthContext;
}

export async function createFilesKit(
  opts: { policy?: Partial<UploadPolicy>; start?: Date } = {},
): Promise<FilesKit> {
  let t = (opts.start ?? new Date('2026-09-01T08:00:00.000Z')).getTime();
  const clock = { now: () => new Date(t), advance: (ms: number) => void (t += ms) };
  const repos = createInMemoryFilesRepositories();
  const drive = createFakeDrive(clock.now);
  const vault = await createSecretBox('test-only-key-material-0123456789abcdef');
  const classroom = createFakeClassroom();
  const year = classroom.addYear('active');
  const audit = createRecordingAuditService();
  const accountStatuses: FilesKit['accountStatuses'] = new Map();
  const references: FileReferenceResolver[] = [];
  const authz: FilesServiceDeps['authz'] = {
    requirePermission: (ctx, key) =>
      ctx.permissions.has(key) ? ok(undefined) : err(appError('FORBIDDEN', 'auth.forbidden')),
    assertYearWritable: async (y) =>
      (await classroom.isYearWritable(y))
        ? ok(undefined)
        : err(appError('ARCHIVE_READ_ONLY', 'archive.read_only')),
  };
  const deps: FilesServiceDeps = {
    repos,
    drive,
    vault,
    classroom,
    authz,
    audit,
    references,
    directory: { getAccountStatus: (u) => Promise.resolve(accountStatuses.get(u) ?? 'approved') },
    rateLimiter: createInMemoryRateLimiter(() => t),
    seams: { now: clock.now, newId: uuid },
    ...(opts.policy === undefined ? {} : { policy: opts.policy }),
  };
  const service = createFilesService(deps);
  const folders = createFolderService({
    repos,
    classroom,
    authz,
    access: service.access,
    audit,
    directory: deps.directory,
    seams: deps.seams ?? {},
    ...(opts.policy === undefined ? {} : { policy: opts.policy }),
  });
  const port = createFilesPort({ repos, service, assertYearWritable: authz.assertYearWritable });
  return {
    repos,
    drive,
    vault,
    classroom,
    audit,
    service,
    folders,
    port,
    clock,
    accountStatuses,
    references,
    year,
    user(o = {}) {
      const ctx = makeAuthContext({
        userId: UserId.parse(uuid()),
        role: o.role ?? 'member',
        ...(o.permissions === undefined ? {} : { permissions: o.permissions }),
        ...(o.status === undefined ? {} : { accountStatus: o.status }),
      });
      if (o.member !== false) classroom.addMember(ctx.userId, year);
      return ctx;
    },
  };
}

export const PDF_BYTES = new Uint8Array([
  0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a,
]);
export const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
]);
