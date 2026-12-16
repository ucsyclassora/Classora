import { describe, expect, it } from 'vitest';
import { appError, err, ok } from '@/shared/contracts';
import { createClassroomController } from './controller';
import type { ClassroomRuntime } from './runtime-types';
import { createClassroomTestKit } from './testing';

const form = (fields: Record<string, string | string[]>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields))
    for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};

function setup(role: 'senior_admin' | 'member' = 'senior_admin') {
  const kit = createClassroomTestKit();
  const ctx = kit.makeAuthContext({ role });
  const rt: ClassroomRuntime = {
    service: kit.service,
    authContext: () => Promise.resolve(ok(ctx)),
  };
  return { kit, ctx, controller: createClassroomController(rt) };
}

describe('classroom controller (form -> service)', () => {
  it('createSubject takes the year from the trusted argument and ignores smuggled fields', async () => {
    const { kit, controller } = setup();
    const active = kit.repo.seedYear('active');
    const other = kit.repo.seedYear('planned');
    const r = await controller.createSubject(
      active.id,
      form({ name: 'Math', academicYearId: other.id, isActive: 'false' }),
    );
    expect(r).toEqual({ ok: true, message: 'cr.subjects.created' });
    const created = [...kit.repo.subjects.values()][0];
    expect(created?.academicYearId).toBe(active.id);
    expect(created?.isActive).toBe(true);
  });

  it('blank optional text clears the column (null); a missing field is left alone', async () => {
    const { kit, controller } = setup();
    const y = kit.repo.seedYear('active');
    const s = kit.repo.seedSubject(y.id, 'Physics');
    kit.repo.subjects.set(s.id, { ...s, code: 'P1', description: 'old' });
    await controller.updateSubject(
      s.id,
      form({ name: 'Physics', code: '  ', isActiveSubmitted: '1' }),
    );
    const saved = kit.repo.subjects.get(s.id);
    expect(saved?.code).toBeNull();
    expect(saved?.description).toBe('old');
    expect(saved?.isActive).toBe(false);
  });

  it('setEnrollments collects every checked box and no more', async () => {
    const { kit, controller } = setup();
    const y = kit.repo.seedYear('active');
    const sub = kit.repo.seedSubject(y.id);
    const a = kit.repo.seedMember(y.id);
    const b = kit.repo.seedMember(y.id);
    const r = await controller.setEnrollments(sub.id, form({ userIds: [a.userId, b.userId] }));
    expect(r).toEqual({ ok: true, message: 'cr.enrollments.saved' });
    expect(kit.repo.enrollments).toHaveLength(2);
    const cleared = await controller.setEnrollments(sub.id, form({}));
    expect(cleared.ok).toBe(true);
    expect(kit.repo.enrollments.every((e) => e.endedAt !== null)).toBe(true);
  });

  it('permission failures and database text become stable message keys', async () => {
    const { kit, controller } = setup('member');
    const denied = await controller.createYear(
      form({ label: '2027', startsOn: '2027-06-01', endsOn: '2028-03-31' }),
    );
    expect(denied).toMatchObject({ ok: false, code: 'FORBIDDEN', messageKey: 'auth.forbidden' });

    const mgr = setup('senior_admin');
    mgr.kit.ops.failWith = appError(
      'CONFLICT',
      'duplicate key value violates unique constraint "x"',
    );
    const p = mgr.kit.repo.seedYear('planned');
    const r = await mgr.controller.activateYear(p.id, form({}));
    expect(r).toMatchObject({ ok: false, code: 'CONFLICT', messageKey: 'code.CONFLICT' });
    void kit;
  });

  it('a missing session never reaches the service', async () => {
    const kit = createClassroomTestKit();
    const rt: ClassroomRuntime = {
      service: kit.service,
      authContext: () => Promise.resolve(err(appError('UNAUTHENTICATED', 'auth.unauthenticated'))),
    };
    const r = await createClassroomController(rt).updateClassroom(form({ name: 'X' }));
    expect(r).toMatchObject({ ok: false, code: 'UNAUTHENTICATED' });
  });
});
