import { describe, expect, it } from 'vitest';
import type { AppError, Result } from '@/shared/contracts';
import { createClassroomPort } from './service';
import { createClassroomTestKit } from './testing';

const codeOf = <T>(r: Result<T, AppError>): string => (r.ok ? 'OK' : r.error.code);
const BAD_ID = '00000000-0000-4000-8000-00000000ffff';

const kitWithManager = () => {
  const kit = createClassroomTestKit();
  const ctx = kit.makeAuthContext({ role: 'senior_admin' });
  return { kit, ctx };
};

describe('classroom settings (C-1)', () => {
  it('any approved member reads; pending users do not', async () => {
    const { kit } = kitWithManager();
    expect((await kit.service.getClassroom(kit.makeAuthContext({ role: 'member' }))).ok).toBe(true);
    expect(
      codeOf(
        await kit.service.getClassroom(
          kit.makeAuthContext({ role: 'member', accountStatus: 'pending' }),
        ),
      ),
    ).toBe('ACCOUNT_PENDING');
  });

  it('only classroom.manage holders update, with validation and an audit row naming the changed fields only', async () => {
    const { kit, ctx } = kitWithManager();
    const member = kit.makeAuthContext({ role: 'member' });
    expect(codeOf(await kit.service.updateClassroom(member, { name: 'X' }))).toBe('FORBIDDEN');
    const admin = kit.makeAuthContext({ role: 'admin', permissions: ['accounts.view'] });
    expect(codeOf(await kit.service.updateClassroom(admin, { name: 'X' }))).toBe('FORBIDDEN');

    expect(codeOf(await kit.service.updateClassroom(ctx, {}))).toBe('VALIDATION_FAILED');
    expect(
      codeOf(await kit.service.updateClassroom(ctx, { defaultTimezone: 'Mars/Olympus' })),
    ).toBe('VALIDATION_FAILED');
    expect(codeOf(await kit.service.updateClassroom(ctx, { defaultLocale: 'fr' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(codeOf(await kit.service.updateClassroom(ctx, { name: '   ' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(codeOf(await kit.service.updateClassroom(ctx, { id: 2 }))).toBe('VALIDATION_FAILED');
    expect(kit.audit.events).toHaveLength(0);

    const r = await kit.service.updateClassroom(ctx, {
      name: ' Room A ',
      defaultTimezone: 'Asia/Yangon',
      defaultLocale: 'my',
    });
    expect(r.ok && r.value.name).toBe('Room A');
    expect(kit.audit.events).toHaveLength(1);
    expect(kit.audit.events[0]?.event).toMatchObject({
      action: 'classroom.settings.updated',
      metadata: { changed: ['defaultLocale', 'defaultTimezone', 'name'] },
    });
  });
});

describe('academic years (C-2, C-3)', () => {
  it('requires years.manage; validates the date range and calendar dates', async () => {
    const { kit, ctx } = kitWithManager();
    const valid = { label: '2027', startsOn: '2027-06-01', endsOn: '2028-03-31' };
    expect(
      codeOf(await kit.service.createYear(kit.makeAuthContext({ role: 'member' }), valid)),
    ).toBe('FORBIDDEN');
    expect(codeOf(await kit.service.createYear(ctx, { ...valid, endsOn: '2027-05-31' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(codeOf(await kit.service.createYear(ctx, { ...valid, startsOn: '2027-02-30' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(codeOf(await kit.service.createYear(ctx, { ...valid, status: 'active' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(kit.ops.calls).toHaveLength(0);
    expect((await kit.service.createYear(ctx, valid)).ok).toBe(true);
    expect(kit.ops.calls).toHaveLength(1);
  });

  it('edits planned years only, and re-validates the merged date range', async () => {
    const { kit, ctx } = kitWithManager();
    const planned = kit.repo.seedYear('planned');
    const active = kit.repo.seedYear('active');
    const archived = kit.repo.seedYear('archived');
    expect(codeOf(await kit.service.updateYear(ctx, archived.id, { label: 'x' }))).toBe(
      'ARCHIVE_READ_ONLY',
    );
    expect(codeOf(await kit.service.updateYear(ctx, active.id, { label: 'x' }))).toBe('CONFLICT');
    expect(codeOf(await kit.service.updateYear(ctx, BAD_ID, { label: 'x' }))).toBe('NOT_FOUND');
    expect(codeOf(await kit.service.updateYear(ctx, 'not-a-uuid', { label: 'x' }))).toBe(
      'NOT_FOUND',
    );
    expect(codeOf(await kit.service.updateYear(ctx, planned.id, { endsOn: '1999-01-01' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(kit.ops.calls).toHaveLength(0);
    expect((await kit.service.updateYear(ctx, planned.id, { label: 'Renamed' })).ok).toBe(true);
  });

  it('activates a planned year only when no other year is active', async () => {
    const { kit, ctx } = kitWithManager();
    const planned = kit.repo.seedYear('planned');
    const active = kit.repo.seedYear('active');
    expect(codeOf(await kit.service.activateYear(ctx, planned.id))).toBe('CONFLICT');
    expect(codeOf(await kit.service.activateYear(ctx, active.id))).toBe('CONFLICT');
    kit.repo.years.set(active.id, { ...active, status: 'archived' });
    expect(codeOf(await kit.service.activateYear(ctx, active.id))).toBe('ARCHIVE_READ_ONLY');
    expect((await kit.service.activateYear(ctx, planned.id)).ok).toBe(true);
    expect(kit.ops.calls.map((c) => c.fn)).toEqual(['activateYear']);
  });

  it('passes database refusals through untouched', async () => {
    const { kit, ctx } = kitWithManager();
    const planned = kit.repo.seedYear('planned');
    kit.ops.failWith = { code: 'CONFLICT', message: 'conflict' };
    expect(codeOf(await kit.service.activateYear(ctx, planned.id))).toBe('CONFLICT');
  });

  it("lists years for any approved user and the caller's own history (C-8)", async () => {
    const { kit } = kitWithManager();
    const me = kit.makeAuthContext({ role: 'member' });
    const old = kit.repo.seedYear('archived');
    const cur = kit.repo.seedYear('active');
    kit.repo.seedYear('planned');
    kit.repo.seedMember(old.id, me.userId, true);
    kit.repo.seedMember(cur.id, me.userId);
    const all = await kit.service.listYears(me);
    expect(all.ok && all.value).toHaveLength(3);
    const mine = await kit.service.listMyYears(me);
    expect(mine.ok && mine.value.map((y) => y.id).sort()).toEqual([old.id, cur.id].sort());
  });
});

describe('memberships (C-5)', () => {
  it('requires memberships.manage and a non-archived year', async () => {
    const { kit, ctx } = kitWithManager();
    const active = kit.repo.seedYear('active');
    const archived = kit.repo.seedYear('archived');
    const target = { userId: '00000000-0000-4000-8000-0000000000aa' };
    expect(
      codeOf(
        await kit.service.addMembership(kit.makeAuthContext({ role: 'member' }), active.id, target),
      ),
    ).toBe('FORBIDDEN');
    expect(codeOf(await kit.service.addMembership(ctx, archived.id, target))).toBe(
      'ARCHIVE_READ_ONLY',
    );
    expect(codeOf(await kit.service.addMembership(ctx, active.id, { userId: 'nope' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(kit.ops.calls).toHaveLength(0);
    expect((await kit.service.addMembership(ctx, active.id, target)).ok).toBe(true);
    expect(kit.ops.calls[0]?.fn).toBe('addMembership');
  });

  it('lists a roster for managers only, and ends a membership once', async () => {
    const { kit, ctx } = kitWithManager();
    const y = kit.repo.seedYear('active');
    const m = kit.repo.seedMember(y.id);
    const roster = await kit.service.listMemberships(ctx, y.id);
    expect(roster.ok && roster.value[0]?.displayName).toBeTruthy();
    expect(
      codeOf(await kit.service.listMemberships(kit.makeAuthContext({ role: 'member' }), y.id)),
    ).toBe('FORBIDDEN');
    expect((await kit.service.endMembership(ctx, m.id, { reason: 'Left' })).ok).toBe(true);
    kit.repo.memberships.set(m.id, { ...m, endedAt: '2026-12-01T00:00:00.000Z' });
    expect(codeOf(await kit.service.endMembership(ctx, m.id, {}))).toBe('CONFLICT');
    expect(codeOf(await kit.service.endMembership(ctx, BAD_ID, {}))).toBe('NOT_FOUND');
  });

  it('cannot end memberships of archived years', async () => {
    const { kit, ctx } = kitWithManager();
    const y = kit.repo.seedYear('archived');
    const m = kit.repo.seedMember(y.id);
    expect(codeOf(await kit.service.endMembership(ctx, m.id, {}))).toBe('ARCHIVE_READ_ONLY');
  });
});

describe('subjects (C-6)', () => {
  it('creates subjects in the active year only, audited; rejects duplicates and unknown fields', async () => {
    const { kit, ctx } = kitWithManager();
    const active = kit.repo.seedYear('active');
    const planned = kit.repo.seedYear('planned');
    const archived = kit.repo.seedYear('archived');
    expect(
      codeOf(
        await kit.service.createSubject(kit.makeAuthContext({ role: 'member' }), active.id, {
          name: 'Math',
        }),
      ),
    ).toBe('FORBIDDEN');
    expect(codeOf(await kit.service.createSubject(ctx, planned.id, { name: 'Math' }))).toBe(
      'ARCHIVE_READ_ONLY',
    );
    expect(codeOf(await kit.service.createSubject(ctx, archived.id, { name: 'Math' }))).toBe(
      'ARCHIVE_READ_ONLY',
    );
    expect(codeOf(await kit.service.createSubject(ctx, active.id, { name: '' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      codeOf(
        await kit.service.createSubject(ctx, active.id, {
          name: 'Math',
          academicYearId: planned.id,
        }),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(kit.audit.events).toHaveLength(0);

    const created = await kit.service.createSubject(ctx, active.id, { name: ' Math ', code: 'M1' });
    expect(created.ok && created.value).toMatchObject({ name: 'Math', code: 'M1', isActive: true });
    expect(kit.audit.events[0]?.event).toMatchObject({
      action: 'subject.created',
      targetType: 'subject',
      academicYearId: active.id,
    });
    expect(codeOf(await kit.service.createSubject(ctx, active.id, { name: 'math' }))).toBe(
      'CONFLICT',
    );
  });

  it('updates and deactivates a subject, audited, but never in a read-only year', async () => {
    const { kit, ctx } = kitWithManager();
    const active = kit.repo.seedYear('active');
    const archived = kit.repo.seedYear('archived');
    const s = kit.repo.seedSubject(active.id, 'Physics');
    const old = kit.repo.seedSubject(archived.id, 'History');
    const r = await kit.service.updateSubject(ctx, s.id, { isActive: false });
    expect(r.ok && r.value.isActive).toBe(false);
    expect(kit.audit.events[0]?.event).toMatchObject({
      action: 'subject.updated',
      metadata: { changed: ['isActive'] },
    });
    expect(codeOf(await kit.service.updateSubject(ctx, old.id, { name: 'x' }))).toBe(
      'ARCHIVE_READ_ONLY',
    );
    expect(codeOf(await kit.service.updateSubject(ctx, s.id, {}))).toBe('VALIDATION_FAILED');
    expect(codeOf(await kit.service.updateSubject(ctx, BAD_ID, { name: 'x' }))).toBe('NOT_FOUND');
  });

  it('archive-aware visibility: current members see the active year; historical members see archived years; outsiders get 404', async () => {
    const { kit } = kitWithManager();
    const active = kit.repo.seedYear('active');
    const archived = kit.repo.seedYear('archived');
    kit.repo.seedSubject(active.id);
    kit.repo.seedSubject(archived.id);
    const current = kit.makeAuthContext({ role: 'member' });
    const former = kit.makeAuthContext({ role: 'member' });
    const outsider = kit.makeAuthContext({ role: 'member' });
    kit.repo.seedMember(active.id, current.userId);
    kit.repo.seedMember(archived.id, former.userId, true);
    kit.repo.seedMember(active.id, former.userId, true);

    expect((await kit.service.listSubjects(current, active.id)).ok).toBe(true);
    expect(codeOf(await kit.service.listSubjects(current, archived.id))).toBe('NOT_FOUND');
    expect((await kit.service.listSubjects(former, archived.id)).ok).toBe(true);
    expect(codeOf(await kit.service.listSubjects(former, active.id))).toBe('NOT_FOUND');
    expect(codeOf(await kit.service.listSubjects(outsider, active.id))).toBe('NOT_FOUND');
    expect(
      (await kit.service.listSubjects(kit.makeAuthContext({ role: 'senior_admin' }), archived.id))
        .ok,
    ).toBe(true);
    expect(
      codeOf(
        await kit.service.listSubjects(
          kit.makeAuthContext({ role: 'member', accountStatus: 'suspended' }),
          active.id,
        ),
      ),
    ).toBe('ACCOUNT_SUSPENDED');
  });
});

describe('enrollments (C-7)', () => {
  const setup = () => {
    const { kit, ctx } = kitWithManager();
    const year = kit.repo.seedYear('active');
    const subject = kit.repo.seedSubject(year.id);
    const a = kit.repo.seedMember(year.id);
    const b = kit.repo.seedMember(year.id);
    const gone = kit.repo.seedMember(year.id, undefined, true);
    return { kit, ctx, year, subject, a, b, gone };
  };

  it('diffs the desired set: enrols the new, ends the removed, audits once', async () => {
    const { kit, ctx, subject, a, b } = setup();
    const first = await kit.service.setEnrollments(ctx, subject.id, { userIds: [a.userId] });
    expect(first.ok && first.value).toEqual({ added: 1, removed: 0 });
    const second = await kit.service.setEnrollments(ctx, subject.id, { userIds: [b.userId] });
    expect(second.ok && second.value).toEqual({ added: 1, removed: 1 });
    const active = await kit.service.listEnrollments(ctx, subject.id);
    expect(active.ok && active.value.map((e) => e.userId)).toEqual([b.userId]);
    expect(kit.audit.events.map((e) => e.event.action)).toEqual([
      'enrollment.changed',
      'enrollment.changed',
    ]);
    const noop = await kit.service.setEnrollments(ctx, subject.id, { userIds: [b.userId] });
    expect(noop.ok && noop.value).toEqual({ added: 0, removed: 0 });
    expect(kit.audit.events).toHaveLength(2);
  });

  it("only current members of the subject's own year qualify (not ended members, not strangers, not other years)", async () => {
    const { kit, ctx, subject, gone } = setup();
    const otherYear = kit.repo.seedYear('planned');
    const elsewhere = kit.repo.seedMember(otherYear.id);
    for (const ids of [
      [gone.userId],
      [elsewhere.userId],
      ['00000000-0000-4000-8000-0000000000bb'],
    ]) {
      expect(codeOf(await kit.service.setEnrollments(ctx, subject.id, { userIds: ids }))).toBe(
        'PRECONDITION_FAILED',
      );
    }
    expect(kit.repo.enrollments).toHaveLength(0);
  });

  it('requires enrollments.manage, an active year, and a valid unique list', async () => {
    const { kit, ctx, subject, a } = setup();
    expect(
      codeOf(
        await kit.service.setEnrollments(kit.makeAuthContext({ role: 'member' }), subject.id, {
          userIds: [],
        }),
      ),
    ).toBe('FORBIDDEN');
    expect(
      codeOf(await kit.service.setEnrollments(ctx, subject.id, { userIds: [a.userId, a.userId] })),
    ).toBe('VALIDATION_FAILED');
    expect(codeOf(await kit.service.setEnrollments(ctx, subject.id, { userIds: 'all' }))).toBe(
      'VALIDATION_FAILED',
    );
    const archived = kit.repo.seedYear('archived');
    const old = kit.repo.seedSubject(archived.id);
    expect(codeOf(await kit.service.setEnrollments(ctx, old.id, { userIds: [] }))).toBe(
      'ARCHIVE_READ_ONLY',
    );
  });

  it('enroll-all delegates to the audited database function', async () => {
    const { kit, ctx, subject } = setup();
    const r = await kit.service.enrollAllMembers(ctx, subject.id);
    expect(r.ok && r.value.enrolled).toBe(3);
    expect(kit.ops.calls[0]?.fn).toBe('enrollAllMembers');
    expect(
      codeOf(
        await kit.service.enrollAllMembers(kit.makeAuthContext({ role: 'member' }), subject.id),
      ),
    ).toBe('FORBIDDEN');
  });
});

describe('ClassroomPort', () => {
  it('answers membership, enrollment and writability facts; unknown ids fail closed', async () => {
    const { kit } = kitWithManager();
    const port = createClassroomPort(kit.repo);
    const active = kit.repo.seedYear('active');
    const archived = kit.repo.seedYear('archived');
    const m = kit.repo.seedMember(active.id);
    const gone = kit.repo.seedMember(archived.id, undefined, true);
    const s = kit.repo.seedSubject(active.id);
    await kit.service.setEnrollments(kit.makeAuthContext({ role: 'senior_admin' }), s.id, {
      userIds: [m.userId],
    });

    expect((await port.getActiveYear())?.id).toBe(active.id);
    expect(await port.isCurrentMember(m.userId, active.id)).toBe(true);
    expect(await port.isCurrentMember(gone.userId, archived.id)).toBe(false);
    expect(await port.wasMember(gone.userId, archived.id)).toBe(true);
    expect(await port.isYearWritable(active.id)).toBe(true);
    expect(await port.isYearWritable(archived.id)).toBe(false);
    expect(await port.isYearWritable(BAD_ID as never)).toBe(false);
    expect(await port.isEnrolled(m.userId, s.id)).toBe(true);
    expect(await port.isEnrolled(gone.userId, s.id)).toBe(false);
  });
});
