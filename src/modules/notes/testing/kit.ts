import {
  AcademicYearId,
  SubjectId,
  appError,
  err,
  ok,
  type AcademicYear,
  type ClassroomPort,
  type Subject,
  type UserId,
} from '@/shared/contracts';
import { createRecordingAuditService, makeAuthContext } from '@/platform/testing';
import type { NoteDeps } from '../ports';
import { createNoteService } from '../services/notes';
import { createInMemoryNoteRepository } from './in-memory';

export const YEAR_ID = AcademicYearId.parse('22222222-2222-4222-8222-0000000000a1');
export const OLD_YEAR_ID = AcademicYearId.parse('22222222-2222-4222-8222-0000000000a2');
export const MATH_ID = SubjectId.parse('33333333-3333-4333-8333-0000000000a1');
export const OLD_MATH_ID = SubjectId.parse('33333333-3333-4333-8333-0000000000a2');

let counter = 0;
export function createNotesTestKit() {
  const years = new Map<string, AcademicYear>([
    [
      YEAR_ID,
      {
        id: YEAR_ID,
        label: '2026-27',
        startsOn: '2026-06-01',
        endsOn: '2027-03-31',
        status: 'active',
        archivedAt: null,
      },
    ],
    [
      OLD_YEAR_ID,
      {
        id: OLD_YEAR_ID,
        label: '2025-26',
        startsOn: '2025-06-01',
        endsOn: '2026-03-31',
        status: 'archived',
        archivedAt: '2026-04-01T00:00:00.000Z',
      },
    ],
  ]);
  const current = new Set<string>();
  const former = new Set<string>();
  const subjects = new Map<string, Subject>([
    [MATH_ID, { id: MATH_ID, academicYearId: YEAR_ID, name: 'Math', code: 'M', isActive: true }],
    [
      OLD_MATH_ID,
      { id: OLD_MATH_ID, academicYearId: OLD_YEAR_ID, name: 'Math', code: 'M', isActive: true },
    ],
  ]);
  const classroom: ClassroomPort = {
    getActiveYear: () =>
      Promise.resolve([...years.values()].find((y) => y.status === 'active') ?? null),
    getYear: (id) => Promise.resolve(years.get(id) ?? null),
    isCurrentMember: (u, y) => Promise.resolve(current.has(`${u}:${y}`)),
    wasMember: (u, y) => Promise.resolve(current.has(`${u}:${y}`) || former.has(`${u}:${y}`)),
    isYearWritable: (y) => Promise.resolve(years.get(y)?.status === 'active'),
    isEnrolled: () => Promise.resolve(false),
  };
  const audit = createRecordingAuditService();
  const deps: NoteDeps = {
    notes: createInMemoryNoteRepository(),
    classroom,
    subjects: { getSubject: (id) => Promise.resolve(subjects.get(id) ?? null) },
    authz: {
      assertYearWritable: (y) => {
        const year = years.get(y);
        if (year === undefined)
          return Promise.resolve(err(appError('NOT_FOUND', 'resource.not_found')));
        return Promise.resolve(
          year.status === 'active'
            ? ok(undefined)
            : err(appError('ARCHIVE_READ_ONLY', 'year.read_only')),
        );
      },
    },
    audit,
    now: () => new Date('2026-12-11T08:00:00.000Z'),
    newId: () => {
      counter += 1;
      return `88888888-8888-4888-8888-${counter.toString().padStart(12, '0')}`;
    },
  };
  const member = (role: 'member' | 'admin' | 'owner' | 'senior_admin' = 'member') => {
    const ctx = makeAuthContext({ role });
    current.add(`${ctx.userId}:${YEAR_ID}`);
    return ctx;
  };
  return {
    deps,
    service: createNoteService(deps),
    audit,
    years,
    current,
    former,
    member,
    userIdOf: (c: { userId: UserId }) => c.userId,
  };
}
