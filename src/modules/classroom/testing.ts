/** Test doubles for the classroom module (TESTS ONLY). The fake ops records calls and applies changes without re-implementing SQL rules. */
import {
  appError,
  err,
  ok,
  type AcademicYear,
  type AcademicYearId,
  type AppError,
  type Classroom,
  type MembershipId,
  type SubjectEnrollment,
  type SubjectId,
  type UserId,
} from '@/shared/contracts';
import { createRecordingAuditService, makeAuthContext, newTestUserId } from '@/platform/testing';
import type { MembershipView, SubjectView } from './domain/types';
import type { ClassroomRepository } from './ports';
import { createClassroomService, type ClassroomServiceDeps } from './service';

/** Apply only the DEFINED keys of a patch (the services never send `undefined`, and exactOptionalPropertyTypes forbids it). */
function merge<T extends object>(base: T, patch: object): T {
  return {
    ...base,
    ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
  };
}

let seq = 0;
const uuid = (prefix: string): string => {
  seq += 1;
  return `${prefix.padEnd(8, '0').slice(0, 8)}-0000-4000-8000-${seq.toString().padStart(12, '0')}`;
};

export function createMemoryClassroomRepository() {
  let classroom: Classroom = {
    name: 'Classora Classroom',
    description: null,
    defaultTimezone: 'Asia/Yangon',
    defaultLocale: 'en',
  };
  const years = new Map<AcademicYearId, AcademicYear>();
  const memberships = new Map<MembershipId, MembershipView>();
  const subjects = new Map<SubjectId, SubjectView>();
  const enrollments: SubjectEnrollment[] = [];
  const names = new Map<UserId, string>();
  const failures = new Set<string>();
  const wrap = <T>(name: string, run: () => T) =>
    failures.has(name) ? err(appError('SERVICE_UNAVAILABLE', 'service.unavailable')) : ok(run());

  const repo: ClassroomRepository & {
    years: typeof years;
    memberships: typeof memberships;
    subjects: typeof subjects;
    enrollments: SubjectEnrollment[];
    failures: Set<string>;
    seedYear(status?: AcademicYear['status'], label?: string): AcademicYear;
    seedMember(year: AcademicYearId, userId?: UserId, ended?: boolean): MembershipView;
    seedSubject(year: AcademicYearId, name?: string): SubjectView;
  } = {
    years,
    memberships,
    subjects,
    enrollments,
    failures,
    seedYear(status = 'active', label) {
      const id = uuid('aaaaaaaa') as AcademicYearId;
      const n = years.size + 1;
      const y: AcademicYear = {
        id,
        label: label ?? `Year ${n}`,
        startsOn: `20${20 + n}-06-01`,
        endsOn: `20${21 + n}-03-31`,
        status,
        archivedAt: status === 'archived' ? '2026-01-01T00:00:00.000Z' : null,
      };
      years.set(id, y);
      return y;
    },
    seedMember(year, userId = newTestUserId(), ended = false) {
      const id = uuid('bbbbbbbb') as MembershipId;
      names.set(userId, `Member ${names.size + 1}`);
      const m: MembershipView = {
        id,
        academicYearId: year,
        userId,
        joinedAt: '2026-06-01T00:00:00.000Z',
        endedAt: ended ? '2026-07-01T00:00:00.000Z' : null,
        displayName: names.get(userId) ?? '',
      };
      memberships.set(id, m);
      return m;
    },
    seedSubject(year, name = `Subject ${subjects.size + 1}`) {
      const id = uuid('cccccccc') as SubjectId;
      const s: SubjectView = {
        id,
        academicYearId: year,
        name,
        code: null,
        description: null,
        isActive: true,
      };
      subjects.set(id, s);
      return s;
    },
    getClassroom: () => Promise.resolve(wrap('getClassroom', () => classroom)),
    updateClassroom(patch) {
      classroom = merge(classroom, patch);
      return Promise.resolve(ok(classroom));
    },
    listYears: () => Promise.resolve(ok([...years.values()])),
    getYear: (id) => Promise.resolve(ok(years.get(id) ?? null)),
    getActiveYear: () =>
      Promise.resolve(ok([...years.values()].find((y) => y.status === 'active') ?? null)),
    listYearsOfMember: (u) => {
      const ids = new Set(
        [...memberships.values()].filter((m) => m.userId === u).map((m) => m.academicYearId),
      );
      return Promise.resolve(ok([...years.values()].filter((y) => ids.has(y.id))));
    },
    listMemberships: (y) =>
      Promise.resolve(ok([...memberships.values()].filter((m) => m.academicYearId === y))),
    getMembership: (id) => Promise.resolve(ok(memberships.get(id) ?? null)),
    listSubjects: (y) =>
      Promise.resolve(ok([...subjects.values()].filter((s) => s.academicYearId === y))),
    getSubject: (id) => Promise.resolve(ok(subjects.get(id) ?? null)),
    createSubject(year, input) {
      const dup = [...subjects.values()].some(
        (s) => s.academicYearId === year && s.name.toLowerCase() === input.name.toLowerCase(),
      );
      if (dup) return Promise.resolve(err(appError('CONFLICT', 'conflict')));
      const s = repo.seedSubject(year, input.name);
      const next: SubjectView = {
        ...s,
        code: input.code ?? null,
        description: input.description ?? null,
        isActive: input.isActive,
      };
      subjects.set(s.id, next);
      return Promise.resolve(ok(next));
    },
    updateSubject(id, patch) {
      const cur = subjects.get(id);
      if (cur === undefined)
        return Promise.resolve(err(appError('NOT_FOUND', 'resource.not_found')));
      const next: SubjectView = merge(cur, patch);
      subjects.set(id, next);
      return Promise.resolve(ok(next));
    },
    listActiveEnrollments: (s) =>
      Promise.resolve(ok(enrollments.filter((e) => e.subjectId === s && e.endedAt === null))),
    enroll({ subject, membershipId, userId }) {
      enrollments.push({
        subjectId: subject.id,
        academicYearId: subject.academicYearId,
        userId,
        membershipId,
        endedAt: null,
      });
      return Promise.resolve(ok(undefined));
    },
    endEnrollment(s, u) {
      for (const [i, e] of enrollments.entries())
        if (e.subjectId === s && e.userId === u && e.endedAt === null)
          enrollments[i] = { ...e, endedAt: '2026-12-01T00:00:00.000Z' };
      return Promise.resolve(ok(undefined));
    },
    hasCurrentMembership: (u, y) =>
      Promise.resolve(
        ok(
          [...memberships.values()].some(
            (m) => m.userId === u && m.academicYearId === y && m.endedAt === null,
          ),
        ),
      ),
    hasAnyMembership: (u, y) =>
      Promise.resolve(
        ok([...memberships.values()].some((m) => m.userId === u && m.academicYearId === y)),
      ),
    isEnrolled: (u, s) =>
      Promise.resolve(
        ok(enrollments.some((e) => e.userId === u && e.subjectId === s && e.endedAt === null)),
      ),
  };
  return repo;
}

export type FakeClassroomOps = ClassroomServiceDeps['ops'] & {
  calls: { fn: string; args: unknown[] }[];
  failWith: AppError | null;
};

export function createFakeClassroomOps(): FakeClassroomOps {
  const ops: FakeClassroomOps = {
    calls: [],
    failWith: null,
    createYear(ctx, input) {
      ops.calls.push({ fn: 'createYear', args: [ctx.userId, input] });
      return Promise.resolve(
        ops.failWith
          ? err(ops.failWith)
          : ok({ academicYearId: uuid('aaaaaaaa') as AcademicYearId }),
      );
    },
    updateYear(ctx, id, input) {
      ops.calls.push({ fn: 'updateYear', args: [ctx.userId, id, input] });
      return Promise.resolve(ops.failWith ? err(ops.failWith) : ok({ academicYearId: id }));
    },
    activateYear(ctx, id) {
      ops.calls.push({ fn: 'activateYear', args: [ctx.userId, id] });
      return Promise.resolve(ops.failWith ? err(ops.failWith) : ok({ academicYearId: id }));
    },
    addMembership(ctx, year, user) {
      ops.calls.push({ fn: 'addMembership', args: [ctx.userId, year, user] });
      return Promise.resolve(
        ops.failWith ? err(ops.failWith) : ok({ membershipId: uuid('bbbbbbbb') as MembershipId }),
      );
    },
    endMembership(ctx, id, reason) {
      ops.calls.push({ fn: 'endMembership', args: [ctx.userId, id, reason] });
      return Promise.resolve(
        ops.failWith ? err(ops.failWith) : ok({ membershipId: id, enrollmentsEnded: 0 }),
      );
    },
    enrollAllMembers(ctx, subject) {
      ops.calls.push({ fn: 'enrollAllMembers', args: [ctx.userId, subject] });
      return Promise.resolve(
        ops.failWith ? err(ops.failWith) : ok({ subjectId: subject, enrolled: 3 }),
      );
    },
  };
  return ops;
}

export function createClassroomTestKit() {
  const repo = createMemoryClassroomRepository();
  const ops = createFakeClassroomOps();
  const audit = createRecordingAuditService();
  const service = createClassroomService({ repo, ops, audit });
  return { repo, ops, audit, service, makeAuthContext };
}
export type ClassroomTestKit = ReturnType<typeof createClassroomTestKit>;
export type { SubjectId };
