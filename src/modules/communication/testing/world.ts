/** Synthetic two-year classroom with fake ports. Test support only: never imported by app code. */
import {
  AcademicYearId,
  FileId,
  SubjectId,
  appError,
  err,
  ok,
  type AcademicYear,
  type AuthContext,
  type AuthorizationService,
  type ClassroomPort,
  type FileRecord,
  type FilesPort,
  type Subject,
  type UserId,
} from '@/shared/contracts';
import { outranks, requireApproved, requirePermission } from '@/platform/authz';
import { createInMemoryRateLimiter } from '@/platform/rate-limit';
import {
  createRecordingAuditService,
  createRecordingEventBus,
  makeAuthContext,
} from '@/platform/testing';
import type { ConversationDirectory, MembershipWindow } from '../ports';
import { createChatService } from '../service';
import { createMemoryChatRepository } from './memory-chat-repository';

export const uuid = (n: number): string =>
  `10000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
export const YEAR = AcademicYearId.parse(uuid(1));
export const OLD_YEAR = AcademicYearId.parse(uuid(2));
export const MATHS = SubjectId.parse(uuid(3));

export function createChatWorld() {
  let clock = Date.parse('2026-12-11T03:00:00.000Z');
  let seq = 1000;
  const years = new Map<string, AcademicYear>([
    [YEAR, year(YEAR, 'active')],
    [OLD_YEAR, year(OLD_YEAR, 'archived')],
  ]);
  const memberships = new Map<string, MembershipWindow>();
  const enrollments = new Map<string, MembershipWindow>();
  const unapproved = new Set<string>();
  const files = new Map<string, { owner: UserId; name: string }>();
  const readers = new Set<string>();
  const subjects: Subject[] = [
    { id: MATHS, academicYearId: YEAR, name: 'Maths', code: null, isActive: true },
  ];
  const open: MembershipWindow = { joinedAt: '2026-01-01T00:00:00.000Z', endedAt: null };

  const classroom: ClassroomPort = {
    getActiveYear: () =>
      Promise.resolve([...years.values()].find((y) => y.status === 'active') ?? null),
    getYear: (id) => Promise.resolve(years.get(id) ?? null),
    isCurrentMember: (u, y) => Promise.resolve(memberships.get(`${u}:${y}`)?.endedAt === null),
    wasMember: (u, y) => Promise.resolve(memberships.has(`${u}:${y}`)),
    isYearWritable: (y) => Promise.resolve(years.get(y)?.status === 'active'),
    isEnrolled: (u, s) => Promise.resolve(enrollments.get(`${u}:${s}`)?.endedAt === null),
  };
  const directory: ConversationDirectory = {
    isApproved: (u) => Promise.resolve(!unapproved.has(u)),
    getProfileSummaries: (ids) =>
      Promise.resolve(
        ids.map((id) => ({ id, displayName: `User ${id.slice(-3)}`, avatarUrl: null })),
      ),
    getMembershipWindow: (u, y) => Promise.resolve(memberships.get(`${u}:${y}`) ?? null),
    getEnrollmentWindow: (u, s) => Promise.resolve(enrollments.get(`${u}:${s}`) ?? null),
    listSubjects: (y) => Promise.resolve(subjects.filter((s) => s.academicYearId === y)),
  };
  const authz: Pick<
    AuthorizationService,
    'requireApproved' | 'requirePermission' | 'assertYearWritable' | 'outranks'
  > = {
    requireApproved,
    requirePermission,
    outranks,
    assertYearWritable: (y) =>
      Promise.resolve(
        years.get(y)?.status === 'active'
          ? ok(undefined)
          : err(appError('ARCHIVE_READ_ONLY', 'year.read_only')),
      ),
  };
  const filesPort: FilesPort = {
    assertAttachable: (ctx, id) =>
      Promise.resolve(
        files.get(id)?.owner === ctx.userId
          ? ok(undefined)
          : err(appError('NOT_FOUND', 'resource.not_found')),
      ),
    canRead: (ctx, id) => Promise.resolve(files.get(id)?.owner === ctx.userId),
    describe: (ctx, id) => {
      const file = files.get(id);
      if (
        file === undefined ||
        !(file.owner === ctx.userId || readers.has(`${ctx.userId}:${id}`))
      ) {
        return Promise.resolve(err(appError('NOT_FOUND', 'resource.not_found')));
      }
      const record: FileRecord = {
        id,
        ownerId: file.owner,
        folderId: null,
        academicYearId: YEAR,
        purpose: 'message_attachment',
        displayName: file.name,
        visibility: 'private',
        uploadState: 'complete',
        mimeType: 'application/pdf',
        sizeBytes: 10,
        versionNo: 1,
        storageTarget: 'owner_drive',
        createdAt: new Date(clock).toISOString(),
        downloadPath: `/api/v1/files/${id}/download`,
      };
      return Promise.resolve(ok(record));
    },
  };

  const repo = createMemoryChatRepository();
  const audit = createRecordingAuditService();
  const events = createRecordingEventBus();
  const chat = createChatService({
    repo,
    classroom,
    directory,
    authz,
    files: filesPort,
    audit,
    events,
    rateLimiter: createInMemoryRateLimiter(() => clock),
    now: () => new Date(clock),
    newId: () => uuid((seq += 1)),
  });

  return {
    chat,
    repo,
    classroom,
    directory,
    authz,
    audit,
    events,
    now: () => new Date(clock),
    advance(ms: number) {
      clock += ms;
    },
    /** An approved member of the active year, enrolled in Maths unless told otherwise. */
    member(
      overrides: Parameters<typeof makeAuthContext>[0] = {},
      options: { enrolled?: boolean; inYear?: boolean } = {},
    ): AuthContext {
      const ctx = makeAuthContext(overrides);
      if (options.inYear !== false) memberships.set(`${ctx.userId}:${YEAR}`, { ...open });
      if (options.enrolled !== false) enrollments.set(`${ctx.userId}:${MATHS}`, { ...open });
      if (ctx.accountStatus !== 'approved') unapproved.add(ctx.userId);
      return ctx;
    },
    suspend(user: UserId) {
      unapproved.add(user);
    },
    endMembership(user: UserId, yearId = YEAR) {
      const current = memberships.get(`${user}:${yearId}`) ?? { ...open };
      memberships.set(`${user}:${yearId}`, { ...current, endedAt: new Date(clock).toISOString() });
    },
    archiveYear() {
      years.set(YEAR, year(YEAR, 'archived'));
    },
    addFile(owner: UserId, name = 'worksheet.pdf') {
      const id = FileId.parse(uuid((seq += 1)));
      files.set(id, { owner, name });
      return id;
    },
    allowFileRead(user: UserId, file: FileId) {
      readers.add(`${user}:${file}`);
    },
    async groupIds(ctx: AuthContext) {
      await chat.provisionYearConversations(YEAR);
      const list = await chat.listConversations(ctx);
      if (!list.ok) throw new Error(list.error.code);
      const find = (type: string) => {
        const found = list.value.find((c) => c.type === type);
        if (found === undefined) throw new Error(`no ${type} conversation`);
        return found.id;
      };
      return { classId: find('class'), subjectId: find('subject') };
    },
  };
}

function year(id: AcademicYearId, status: AcademicYear['status']): AcademicYear {
  return {
    id,
    label: status,
    startsOn: '2026-01-01',
    endsOn: '2026-12-31',
    status,
    archivedAt: status === 'archived' ? '2026-12-01T00:00:00.000Z' : null,
  };
}
