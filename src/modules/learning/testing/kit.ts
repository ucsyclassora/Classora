/**
 * Test kit: wires the in-memory repositories to fake Classroom / Files / Subject ports and the platform's recording
 * audit service + event bus. Import from tests only (never from production code).
 */
import {
  AcademicYearId,
  AssignmentId,
  type FileId,
  SubjectId,
  appError,
  err,
  ok,
  type AcademicYear,
  type AuthContext,
  type ClassroomPort,
  type FilesPort,
  type Role,
  type Subject,
  type UserId,
} from '@/shared/contracts';
import {
  createRecordingAuditService,
  createRecordingEventBus,
  makeAuthContext,
} from '@/platform/testing';
import {
  DEFAULT_LEARNING_POLICY,
  type LearningDeps,
  type LearningPolicy,
  type SubjectDirectoryPort,
} from '../ports/deps';
import { createLearningServices, type LearningServices } from '../services';
import {
  createInMemoryAssignmentRepository,
  createInMemoryGradeRepository,
  createInMemoryLessonRepository,
  createInMemoryStatsReader,
  createInMemorySubmissionRepository,
} from './in-memory';

let idCounter = 0;
export const nextUuid = (): string => {
  idCounter += 1;
  return `11111111-1111-4111-8111-${idCounter.toString().padStart(12, '0')}`;
};

export const YEAR_ID = AcademicYearId.parse('22222222-2222-4222-8222-000000000001');
export const ARCHIVED_YEAR_ID = AcademicYearId.parse('22222222-2222-4222-8222-000000000002');
export const MATH_ID = SubjectId.parse('33333333-3333-4333-8333-000000000001');
export const ART_ID = SubjectId.parse('33333333-3333-4333-8333-000000000002');
export const OLD_MATH_ID = SubjectId.parse('33333333-3333-4333-8333-000000000003');

export class FakeClassroom implements ClassroomPort {
  readonly years = new Map<string, AcademicYear>();
  readonly current = new Set<string>(); // `${user}:${year}`
  readonly former = new Set<string>();
  readonly enrollments = new Set<string>(); // `${user}:${subject}`

  getActiveYear(): Promise<AcademicYear | null> {
    return Promise.resolve([...this.years.values()].find((y) => y.status === 'active') ?? null);
  }
  getYear(id: AcademicYearId): Promise<AcademicYear | null> {
    return Promise.resolve(this.years.get(id) ?? null);
  }
  isCurrentMember(user: UserId, year: AcademicYearId): Promise<boolean> {
    return Promise.resolve(this.current.has(`${user}:${year}`));
  }
  wasMember(user: UserId, year: AcademicYearId): Promise<boolean> {
    return Promise.resolve(
      this.former.has(`${user}:${year}`) || this.current.has(`${user}:${year}`),
    );
  }
  isYearWritable(year: AcademicYearId): Promise<boolean> {
    return Promise.resolve(this.years.get(year)?.status === 'active');
  }
  isEnrolled(user: UserId, subject: SubjectId): Promise<boolean> {
    return Promise.resolve(this.enrollments.has(`${user}:${subject}`));
  }
}

export class FakeSubjects implements SubjectDirectoryPort {
  readonly subjects = new Map<string, Subject>();
  getSubject(id: SubjectId): Promise<Subject | null> {
    return Promise.resolve(this.subjects.get(id) ?? null);
  }
  listSubjects(year: AcademicYearId): Promise<readonly Subject[]> {
    return Promise.resolve([...this.subjects.values()].filter((s) => s.academicYearId === year));
  }
}

export class FakeFiles implements FilesPort {
  /** `${userId}:${fileId}` pairs the user may attach. */
  readonly attachable = new Set<string>();
  assertAttachable(ctx: AuthContext, fileId: FileId) {
    return Promise.resolve(
      this.attachable.has(`${ctx.userId}:${fileId}`)
        ? ok(undefined)
        : err(appError('FORBIDDEN', 'auth.forbidden')),
    );
  }
  canRead(): Promise<boolean> {
    return Promise.resolve(false);
  }
  describe() {
    return Promise.resolve(err(appError('NOT_FOUND', 'resource.not_found')));
  }
  allow(user: UserId, file: FileId): void {
    this.attachable.add(`${user}:${file}`);
  }
}

export function createLearningTestKit(options: { policy?: Partial<LearningPolicy> } = {}) {
  const classroom = new FakeClassroom();
  const subjects = new FakeSubjects();
  const files = new FakeFiles();
  const audit = createRecordingAuditService();
  const events = createRecordingEventBus();
  const lessons = createInMemoryLessonRepository();
  const assignments = createInMemoryAssignmentRepository();
  const submissions = createInMemorySubmissionRepository();
  const grades = createInMemoryGradeRepository();
  const stats = createInMemoryStatsReader({ lessons, assignments, submissions, grades });

  let nowMs = Date.parse('2026-12-11T08:00:00.000Z');
  const clock = {
    now: () => new Date(nowMs),
    set: (iso: string) => {
      nowMs = Date.parse(iso);
    },
    advanceMinutes: (m: number) => {
      nowMs += m * 60_000;
    },
  };

  classroom.years.set(YEAR_ID, {
    id: YEAR_ID,
    label: '2026-27',
    startsOn: '2026-06-01',
    endsOn: '2027-03-31',
    status: 'active',
    archivedAt: null,
  });
  classroom.years.set(ARCHIVED_YEAR_ID, {
    id: ARCHIVED_YEAR_ID,
    label: '2025-26',
    startsOn: '2025-06-01',
    endsOn: '2026-03-31',
    status: 'archived',
    archivedAt: '2026-04-01T00:00:00.000Z',
  });
  subjects.subjects.set(MATH_ID, {
    id: MATH_ID,
    academicYearId: YEAR_ID,
    name: 'Mathematics',
    code: 'MATH',
    isActive: true,
  });
  subjects.subjects.set(ART_ID, {
    id: ART_ID,
    academicYearId: YEAR_ID,
    name: 'Art',
    code: 'ART',
    isActive: true,
  });
  subjects.subjects.set(OLD_MATH_ID, {
    id: OLD_MATH_ID,
    academicYearId: ARCHIVED_YEAR_ID,
    name: 'Mathematics',
    code: 'MATH',
    isActive: true,
  });

  const deps: LearningDeps = {
    lessons,
    assignments,
    submissions,
    grades,
    stats,
    classroom,
    subjects,
    files,
    authz: {
      async assertYearWritable(year) {
        const y = await classroom.getYear(year);
        if (y === null) return err(appError('NOT_FOUND', 'resource.not_found'));
        return y.status === 'active'
          ? ok(undefined)
          : err(appError('ARCHIVE_READ_ONLY', 'year.read_only'));
      },
    },
    audit,
    events,
    policy: { ...DEFAULT_LEARNING_POLICY, ...options.policy },
    now: clock.now,
    newId: nextUuid,
  };
  const services: LearningServices = createLearningServices(deps);

  /** A current member of the active year, enrolled in Mathematics (and optionally Art). */
  function student(extra: { art?: boolean } = {}): AuthContext {
    const ctx = makeAuthContext({ role: 'member' });
    classroom.current.add(`${ctx.userId}:${YEAR_ID}`);
    classroom.enrollments.add(`${ctx.userId}:${MATH_ID}`);
    if (extra.art === true) classroom.enrollments.add(`${ctx.userId}:${ART_ID}`);
    return ctx;
  }
  const staff = (role: Role = 'senior_admin'): AuthContext => makeAuthContext({ role });

  return {
    deps,
    services,
    classroom,
    subjects,
    files,
    audit,
    events,
    clock,
    student,
    staff,
    repos: { lessons, assignments, submissions, grades },
  };
}
export type LearningTestKit = ReturnType<typeof createLearningTestKit>;
export const asAssignmentId = (v: string): AssignmentId => AssignmentId.parse(v);
