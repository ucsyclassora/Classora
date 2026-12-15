import { describe, expect, it } from 'vitest';
import { AcademicYearId, ArchiveRunId, UserId, appError, err, ok } from '@/shared/contracts';
import { createRecordingEventBus, makeAuthContext } from '@/platform/testing';
import { archiveAcademicYear, type YearArchiveDeps } from './year-archive';

const YEAR = AcademicYearId.parse('00000000-0000-4000-8000-000000000100');
const RUN = ArchiveRunId.parse('00000000-0000-4000-8000-000000000005');
const NOW = new Date('2027-07-01T10:00:00.000Z');
const fresh = new Date(NOW.getTime() - 60_000);

function setup(archiveYear?: YearArchiveDeps['archiveYear']) {
  const events = createRecordingEventBus();
  const calls: unknown[][] = [];
  const deps: YearArchiveDeps = {
    authz: {
      requirePermission: (ctx, key) =>
        ctx.permissions.has(key) ? ok(undefined) : err(appError('FORBIDDEN', 'auth.forbidden')),
    },
    archiveYear:
      archiveYear ??
      ((...args) => {
        calls.push(args);
        return Promise.resolve(ok({ academicYearId: YEAR, archiveRunId: RUN }));
      }),
    events,
    now: () => NOW,
  };
  return { deps, events, calls };
}
const owner = makeAuthContext({
  role: 'owner',
  userId: UserId.parse('00000000-0000-4000-8000-000000000001'),
  requestId: 'req-9',
});

describe('archiveAcademicYear (C-4)', () => {
  it('the Owner with a fresh login archives: ids returned, request id forwarded, year.archived published', async () => {
    const { deps, events, calls } = setup();
    const r = await archiveAcademicYear(deps, owner, YEAR, { lastAuthenticatedAt: fresh });
    expect(r.ok && r.value).toEqual({ academicYearId: YEAR, archiveRunId: RUN });
    expect(calls[0]).toEqual([owner.userId, YEAR, 'req-9']);
    expect(events.published).toEqual([{ type: 'year.archived', academicYearId: YEAR }]);
  });

  it('refuses without recent re-authentication and does nothing', async () => {
    const { deps, events, calls } = setup();
    for (const at of [null, new Date(NOW.getTime() - 11 * 60_000)]) {
      const r = await archiveAcademicYear(deps, owner, YEAR, { lastAuthenticatedAt: at });
      expect(!r.ok && r.error.code).toBe('REAUTH_REQUIRED');
    }
    expect(calls).toHaveLength(0);
    expect(events.published).toHaveLength(0);
  });

  it('refuses every non-Owner, even one holding years.archive', async () => {
    const { deps, events, calls } = setup();
    const staff = makeAuthContext({
      role: 'senior_admin',
      permissions: ['archive.view', 'archive.operate'],
    });
    const forced = makeAuthContext({ role: 'senior_admin', permissions: ['years.archive'] });
    for (const ctx of [staff, forced, makeAuthContext({ role: 'member' })]) {
      const r = await archiveAcademicYear(deps, ctx, YEAR, { lastAuthenticatedAt: fresh });
      expect(!r.ok && r.error.code).toBe('FORBIDDEN');
    }
    expect(calls).toHaveLength(0);
    expect(events.published).toHaveLength(0);
  });

  it('refuses a non-approved account', async () => {
    const { deps } = setup();
    const pending = makeAuthContext({ role: 'owner', accountStatus: 'pending' });
    const r = await archiveAcademicYear(deps, pending, YEAR, { lastAuthenticatedAt: fresh });
    expect(r.ok).toBe(false);
  });

  it('a refused database call publishes nothing and passes the error through', async () => {
    const { deps, events } = setup(() =>
      Promise.resolve(err(appError('ARCHIVE_READ_ONLY', 'archive.year_already_archived'))),
    );
    const r = await archiveAcademicYear(deps, owner, YEAR, { lastAuthenticatedAt: fresh });
    expect(!r.ok && r.error.code).toBe('ARCHIVE_READ_ONLY');
    expect(events.published).toHaveLength(0);
  });
});
