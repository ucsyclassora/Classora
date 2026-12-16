import { describe, expect, it } from 'vitest';
import { AcademicYearId, ok, type AcademicYear } from '@/shared/contracts';
import { makeAuthContext } from '@/platform/testing';
import { createAdminLearningService } from './dashboard';

const YEAR = AcademicYearId.parse('22222222-2222-4222-8222-0000000000b1');
const ARCHIVED = AcademicYearId.parse('22222222-2222-4222-8222-0000000000b2');
const year = (id: typeof YEAR, status: AcademicYear['status']): AcademicYear => ({
  id,
  label: 'y',
  startsOn: '2026-06-01',
  endsOn: '2027-03-31',
  status,
  archivedAt: null,
});

function makeService() {
  const calls: string[] = [];
  const service = createAdminLearningService({
    classroom: {
      getYear: (id) =>
        Promise.resolve(
          id === YEAR ? year(YEAR, 'active') : id === ARCHIVED ? year(ARCHIVED, 'archived') : null,
        ),
    },
    stats: {
      countLessonsByStatus: () => {
        calls.push('lessons');
        return Promise.resolve({ draft: 2, published: 5 });
      },
      countAssignmentsByStatus: () => {
        calls.push('assignments');
        return Promise.resolve({ draft: 1, published: 3, closed: 4 });
      },
      assignmentProgress: () => {
        calls.push('progress');
        return Promise.resolve([]);
      },
      gradingQueueCounts: () => {
        calls.push('grading');
        return Promise.resolve({ ungraded: 6, unreleased: 2, stale: 1 });
      },
      gradingQueue: () => {
        calls.push('queue');
        return Promise.resolve(ok({ items: [], nextCursor: null }));
      },
    },
  });
  return { service, calls };
}

describe('learning administration dashboard', () => {
  it('members and admins without any learning permission are FORBIDDEN and no query runs', async () => {
    const { service, calls } = makeService();
    for (const ctx of [makeAuthContext({ role: 'member' }), makeAuthContext({ role: 'admin' })]) {
      const r = await service.dashboard(ctx, YEAR);
      expect(!r.ok && r.error.code).toBe('FORBIDDEN');
    }
    expect(calls).toEqual([]);
  });

  it('pending accounts are denied with ACCOUNT_PENDING', async () => {
    const { service } = makeService();
    const r = await service.dashboard(
      makeAuthContext({ role: 'senior_admin', accountStatus: 'pending' }),
      YEAR,
    );
    expect(!r.ok && r.error.code).toBe('ACCOUNT_PENDING');
  });

  it('a delegated admin receives ONLY the cards their permissions allow', async () => {
    const { service, calls } = makeService();
    const ctx = makeAuthContext({ role: 'admin', permissions: ['grades.manage'] });
    const r = await service.dashboard(ctx, YEAR);
    expect(r.ok && r.value).toMatchObject({
      lessons: null,
      assignments: null,
      progress: null,
      grading: { ungraded: 6, unreleased: 2, stale: 1 },
    });
    expect(calls).toEqual(['grading']);
  });

  it('a senior admin sees every card; archived years are flagged read-only; unknown years are NOT_FOUND', async () => {
    const { service } = makeService();
    const senior = makeAuthContext({ role: 'senior_admin' });
    const full = await service.dashboard(senior, YEAR);
    expect(full.ok && full.value).toMatchObject({
      readOnly: false,
      lessons: { published: 5 },
      assignments: { closed: 4 },
    });
    const old = await service.dashboard(senior, ARCHIVED);
    expect(old.ok && old.value.readOnly).toBe(true);
    const missing = await service.dashboard(
      senior,
      AcademicYearId.parse('22222222-2222-4222-8222-0000000000ff'),
    );
    expect(!missing.ok && missing.error.code).toBe('NOT_FOUND');
  });

  it('the grading queue requires grades.manage', async () => {
    const { service, calls } = makeService();
    const viewer = makeAuthContext({ role: 'admin', permissions: ['submissions.view_all'] });
    const denied = await service.gradingQueue(viewer, YEAR, { page: { limit: 20 } });
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    expect(calls).toEqual([]);
    const grader = makeAuthContext({ role: 'admin', permissions: ['grades.manage'] });
    expect((await service.gradingQueue(grader, YEAR, { page: { limit: 20 } })).ok).toBe(true);
  });
});
