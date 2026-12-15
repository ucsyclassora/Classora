import { describe, expect, it } from 'vitest';
import { createSupabaseClassroomRepository } from './supabase-classroom-repository';

type Response = { data: unknown; error: { message: string; code?: string } | null };
function fakeClient(responses: Record<string, Response>) {
  const log: { table: string; calls: [string, unknown[]][] }[] = [];
  const rpcs: { fn: string; args: unknown }[] = [];
  const client = {
    from(table: string) {
      const entry = { table, calls: [] as [string, unknown[]][] };
      log.push(entry);
      const b: unknown = new Proxy(
        {},
        {
          get(_t, prop) {
            if (prop === 'then')
              return (resolve: (r: Response) => unknown) =>
                resolve(responses[table] ?? { data: [], error: null });
            return (...args: unknown[]) => {
              entry.calls.push([String(prop), args]);
              return b;
            };
          },
        },
      );
      return b;
    },
    rpc(fn: string, args: unknown) {
      rpcs.push({ fn, args });
      return Promise.resolve(responses[`rpc:${fn}`] ?? { data: [], error: null });
    },
  };
  return { client, log, rpcs };
}
const Y = '11111111-1111-4111-8111-111111111111';
const U = '22222222-2222-4222-8222-222222222222';
const M = '33333333-3333-4333-8333-333333333333';
const S = '44444444-4444-4444-8444-444444444444';

describe('supabase classroom repository', () => {
  it('maps classroom, year and subject rows to the shared contract shapes', async () => {
    const { client } = fakeClient({
      classroom: {
        data: {
          name: 'C',
          description: null,
          default_timezone: 'Asia/Yangon',
          default_locale: 'my',
        },
        error: null,
      },
      academic_years: {
        data: {
          id: Y,
          label: '2026',
          starts_on: '2026-06-01',
          ends_on: '2027-03-31',
          status: 'active',
          archived_at: null,
        },
        error: null,
      },
      subjects: {
        data: {
          id: S,
          academic_year_id: Y,
          name: 'Math',
          code: null,
          description: 'd',
          is_active: true,
        },
        error: null,
      },
    });
    const repo = createSupabaseClassroomRepository(client as never);
    expect(await repo.getClassroom()).toEqual({
      ok: true,
      value: { name: 'C', description: null, defaultTimezone: 'Asia/Yangon', defaultLocale: 'my' },
    });
    const y = await repo.getYear(Y as never);
    expect(y.ok && y.value).toEqual({
      id: Y,
      label: '2026',
      startsOn: '2026-06-01',
      endsOn: '2027-03-31',
      status: 'active',
      archivedAt: null,
    });
    const s = await repo.getSubject(S as never);
    expect(s.ok && s.value).toMatchObject({
      id: S,
      academicYearId: Y,
      name: 'Math',
      isActive: true,
    });
  });

  it('resolves member names through get_profile_summaries and never shows a missing name as blank', async () => {
    const { client, rpcs } = fakeClient({
      academic_year_memberships: {
        data: [
          {
            id: M,
            academic_year_id: Y,
            user_id: U,
            joined_at: '2026-06-01T00:00:00+00:00',
            ended_at: null,
          },
        ],
        error: null,
      },
      'rpc:get_profile_summaries': { data: [], error: null },
    });
    const r = await createSupabaseClassroomRepository(client as never).listMemberships(Y as never);
    expect(rpcs[0]?.fn).toBe('get_profile_summaries');
    expect(r.ok && r.value[0]).toMatchObject({
      id: M,
      userId: U,
      displayName: 'Former member',
      joinedAt: '2026-06-01T00:00:00.000Z',
    });
  });

  it('inserts subjects with the caller as creator and only whitelisted columns', async () => {
    const { client, log } = fakeClient({
      subjects: {
        data: {
          id: S,
          academic_year_id: Y,
          name: 'Math',
          code: 'M',
          description: null,
          is_active: true,
        },
        error: null,
      },
    });
    await createSupabaseClassroomRepository(client as never).createSubject(
      Y as never,
      { name: 'Math', code: 'M', isActive: true },
      U as never,
    );
    const insert = log[0]?.calls.find(([n]) => n === 'insert');
    expect(insert?.[1][0]).toEqual({
      academic_year_id: Y,
      name: 'Math',
      code: 'M',
      description: null,
      is_active: true,
      created_by: U,
    });
  });

  it('maps database failures to safe errors (conflict, forbidden) without leaking text', async () => {
    const dup = fakeClient({
      subjects: {
        data: null,
        error: {
          message: 'duplicate key value violates unique constraint "subjects_year_name_uniq"',
          code: '23505',
        },
      },
    });
    const a = await createSupabaseClassroomRepository(dup.client as never).createSubject(
      Y as never,
      { name: 'Math', isActive: true },
      U as never,
    );
    expect(!a.ok && a.error.code).toBe('CONFLICT');
    expect(JSON.stringify(a)).not.toContain('subjects_year_name_uniq');
    const rls = fakeClient({
      subjects: {
        data: null,
        error: { message: 'new row violates row-level security policy', code: '42501' },
      },
    });
    const b = await createSupabaseClassroomRepository(rls.client as never).updateSubject(
      S as never,
      { name: 'x' },
    );
    expect(!b.ok && b.error.code).toBe('FORBIDDEN');
  });

  it('answers membership facts from the caller-visible rows (fails closed on errors)', async () => {
    const yes = fakeClient({ academic_year_memberships: { data: [{ id: M }], error: null } });
    expect(
      await createSupabaseClassroomRepository(yes.client as never).hasCurrentMembership(
        U as never,
        Y as never,
      ),
    ).toEqual({ ok: true, value: true });
    const none = fakeClient({ academic_year_memberships: { data: [], error: null } });
    expect(
      await createSupabaseClassroomRepository(none.client as never).hasAnyMembership(
        U as never,
        Y as never,
      ),
    ).toEqual({ ok: true, value: false });
    const broken = fakeClient({
      academic_year_memberships: { data: null, error: { message: 'x', code: 'PGRST301' } },
    });
    const r = await createSupabaseClassroomRepository(broken.client as never).hasCurrentMembership(
      U as never,
      Y as never,
    );
    expect(r.ok).toBe(false);
  });

  it('ending an enrollment only touches the active row of that user and subject', async () => {
    const { client, log } = fakeClient({});
    await createSupabaseClassroomRepository(client as never).endEnrollment(S as never, U as never);
    const calls = log[0]?.calls ?? [];
    expect(calls).toContainEqual(['eq', ['subject_id', S]]);
    expect(calls).toContainEqual(['eq', ['user_id', U]]);
    expect(calls).toContainEqual(['is', ['ended_at', null]]);
  });
});
