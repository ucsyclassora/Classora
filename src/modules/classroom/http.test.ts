import { describe, expect, it } from 'vitest';
import { ok } from '@/shared/contracts';
import { createClassroomHandlers } from './http';
import type { ClassroomRuntime } from './runtime-types';
import { createClassroomTestKit } from './testing';

function setup(role: 'senior_admin' | 'member' = 'senior_admin') {
  const kit = createClassroomTestKit();
  const ctx = kit.makeAuthContext({ role });
  const rt: ClassroomRuntime = {
    service: kit.service,
    authContext: () => Promise.resolve(ok(ctx)),
  };
  return { kit, ctx, handlers: createClassroomHandlers(() => Promise.resolve(rt)) };
}
const json = (body: unknown, method = 'POST'): Request =>
  new Request('http://x/', {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('classroom HTTP handlers', () => {
  it('POST /academic-years answers 201; members get 403; invalid ranges 422', async () => {
    const { handlers } = setup();
    const valid = { label: '2027', startsOn: '2027-06-01', endsOn: '2028-03-31' };
    expect((await handlers.years.create(json(valid))).status).toBe(201);
    expect((await handlers.years.create(json({ ...valid, endsOn: '2027-01-01' }))).status).toBe(
      422,
    );
    expect((await setup('member').handlers.years.create(json(valid))).status).toBe(403);
  });

  it('subjects: created with 201 in the active year, 409 on duplicates, 409-class read-only error for archived years', async () => {
    const { kit, handlers } = setup();
    const active = kit.repo.seedYear('active');
    const archived = kit.repo.seedYear('archived');
    const at = (id: string) => ({ params: Promise.resolve({ yearId: id }) });
    expect(
      (await handlers.years.subjects.create(json({ name: 'Math' }), at(active.id))).status,
    ).toBe(201);
    expect(
      (await handlers.years.subjects.create(json({ name: 'Math' }), at(active.id))).status,
    ).toBe(409);
    const ro = await handlers.years.subjects.create(json({ name: 'Math' }), at(archived.id));
    expect(((await ro.json()) as { error: { code: string } }).error.code).toBe('ARCHIVE_READ_ONLY');
  });

  it('PUT /subjects/{id}/enrollments applies the desired set and rejects strangers', async () => {
    const { kit, handlers } = setup();
    const y = kit.repo.seedYear('active');
    const sub = kit.repo.seedSubject(y.id);
    const m = kit.repo.seedMember(y.id);
    const at = { params: Promise.resolve({ subjectId: sub.id }) };
    const good = await handlers.subjects.enrollments.put(json({ userIds: [m.userId] }, 'PUT'), at);
    expect(good.status).toBe(200);
    const bad = await handlers.subjects.enrollments.put(
      json({ userIds: ['00000000-0000-4000-8000-0000000000cc'] }, 'PUT'),
      at,
    );
    expect(bad.status).toBe(412);
  });

  it('GET /classroom works for any approved member', async () => {
    const { handlers } = setup('member');
    const res = await handlers.classroom.GET(new Request('http://x/'));
    expect(res.status).toBe(200);
  });
});
