import { describe, expect, it } from 'vitest';
import { encodeCursor } from '../domain/cursor';
import {
  mapAuthError,
  createSupabaseAuthGateway,
  type SessionPolicy,
} from './supabase-auth-gateway';
import { createSupabaseIdentityRepository } from './supabase-identity-repository';

type Response = { data: unknown; error: { message: string; code?: string } | null };
/** Chainable, awaitable fake of the PostgREST builder that records every call. */
function fakeClient(response: Response) {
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
            if (prop === 'then') return (resolve: (r: Response) => unknown) => resolve(response);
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
      return Promise.resolve(response);
    },
  };
  return { client, log, rpcs };
}

const ROW = {
  id: '11111111-1111-4111-8111-111111111111',
  display_name: 'Aye',
  preferred_locale: 'my',
  theme_preference: 'dark',
  role: 'member',
  account_status: 'pending',
  status_reason: null,
  status_changed_at: '2026-12-10T09:05:08.440799+00:00',
  approved_at: null,
  created_at: '2026-12-09T08:00:00.123456+00:00',
};

describe('supabase identity repository', () => {
  it('maps rows to the shared Profile contract (Z timestamps, no avatar URL, no email)', async () => {
    const { client } = fakeClient({ data: ROW, error: null });
    const r = await createSupabaseIdentityRepository(client as never).getProfile(ROW.id as never);
    expect(r.ok && r.value).toMatchObject({
      id: ROW.id,
      displayName: 'Aye',
      avatarUrl: null,
      createdAt: '2026-12-09T08:00:00.123Z',
      approvedAt: null,
    });
    expect(JSON.stringify(r)).not.toContain('email');
  });

  it('builds a filtered, keyset-paginated, LIKE-escaped query and returns a cursor only when more rows exist', async () => {
    const rows = [
      ROW,
      { ...ROW, id: '22222222-2222-4222-8222-222222222222' },
      { ...ROW, id: '33333333-3333-4333-8333-333333333333' },
    ];
    const { client, log } = fakeClient({ data: rows, error: null });
    const repo = createSupabaseIdentityRepository(client as never);
    const cursor = encodeCursor({ createdAt: '2026-12-09T08:00:00.123456+00:00', id: ROW.id });
    const r = await repo.listAccounts({
      limit: 2,
      status: 'pending',
      role: 'member',
      q: '50%_off',
      cursor,
    });
    expect(r.ok && r.value.items).toHaveLength(2);
    expect(r.ok && r.value.nextCursor).not.toBeNull();
    const calls = log[0]?.calls ?? [];
    expect(calls).toContainEqual(['limit', [3]]);
    expect(calls).toContainEqual(['eq', ['account_status', 'pending']]);
    expect(calls).toContainEqual(['ilike', ['display_name', '%50\\%\\_off%']]);
    expect(
      calls.some(
        ([n, a]) =>
          n === 'or' && String(a[0]).includes('created_at.lt.2026-12-09T08:00:00.123456+00:00'),
      ),
    ).toBe(true);
  });

  it('rejects a forged cursor before touching the database', async () => {
    const { client, log } = fakeClient({ data: [], error: null });
    const r = await createSupabaseIdentityRepository(client as never).listAccounts({
      limit: 10,
      cursor: 'forged',
    });
    expect(r.ok).toBe(false);
    expect(log).toHaveLength(0);
  });

  it('never leaks database error text and flags malformed rows as INTERNAL', async () => {
    const down = fakeClient({
      data: null,
      error: { message: 'relation "profiles" does not exist', code: '42P01' },
    });
    const a = await createSupabaseIdentityRepository(down.client as never).getAccount(
      ROW.id as never,
    );
    expect(a.ok).toBe(false);
    expect(JSON.stringify(a)).not.toContain('relation');
    const bad = fakeClient({ data: { ...ROW, role: 'god' }, error: null });
    const b = await createSupabaseIdentityRepository(bad.client as never).getAccount(
      ROW.id as never,
    );
    expect(!b.ok && b.error.code).toBe('INTERNAL');
  });

  it('own-profile update sends only the three editable columns', async () => {
    const { client, log } = fakeClient({ data: ROW, error: null });
    await createSupabaseIdentityRepository(client as never).updateProfile(ROW.id as never, {
      displayName: 'N',
      themePreference: 'light',
    });
    const update = log[0]?.calls.find(([n]) => n === 'update');
    expect(update?.[1][0]).toEqual({ display_name: 'N', theme_preference: 'light' });
  });

  it('directory goes through the member_directory function and returns safe summaries only', async () => {
    const { client, rpcs } = fakeClient({
      data: [
        { id: ROW.id, display_name: 'Zed', avatar_file_id: 'f' },
        { id: '22222222-2222-4222-8222-222222222222', display_name: 'Amy', avatar_file_id: null },
      ],
      error: null,
    });
    const r = await createSupabaseIdentityRepository(client as never).listDirectory({ limit: 10 });
    expect(rpcs[0]?.fn).toBe('member_directory');
    expect(r.ok && r.value.map((p) => p.displayName)).toEqual(['Amy', 'Zed']);
    expect(r.ok && Object.keys(r.value[0] ?? {}).sort()).toEqual([
      'avatarUrl',
      'displayName',
      'id',
    ]);
  });
});

describe('mapAuthError', () => {
  it('maps provider codes to safe app errors', () => {
    const code = (c: string, status?: number) =>
      mapAuthError({ code: c, ...(status ? { status } : {}), message: 'secret provider text' });
    expect(code('invalid_credentials')).toMatchObject({
      code: 'UNAUTHENTICATED',
      message: 'identity.error.invalid_credentials',
    });
    expect(code('email_not_confirmed').message).toBe('identity.error.email_not_confirmed');
    expect(code('user_already_exists').code).toBe('CONFLICT');
    expect(code('weak_password').code).toBe('VALIDATION_FAILED');
    expect(code('over_email_send_rate_limit').code).toBe('RATE_LIMITED');
    expect(code('otp_expired').message).toBe('identity.error.link_expired');
    expect(code('unexpected', 503).code).toBe('UPSTREAM_ERROR');
    expect(code('unexpected').code).toBe('INTERNAL');
    for (const c of ['invalid_credentials', 'weak_password', 'unexpected'])
      expect(JSON.stringify(code(c))).not.toContain('secret provider text');
  });
});

describe('supabase auth gateway', () => {
  it('signs up with display_name only and a same-origin callback; never sends role or status', async () => {
    const seen: unknown[] = [];
    const supabase = {
      auth: {
        signUp: (a: unknown) => {
          seen.push(a);
          return Promise.resolve({ data: { session: null }, error: null });
        },
      },
    };
    const gw = createSupabaseAuthGateway(supabase as never, {
      appUrl: 'https://app.example/',
      policy: { persistent: true },
    });
    const r = await gw.signUp({
      email: 'a@example.com',
      password: 'long enough pw',
      displayName: 'Aye',
    });
    expect(r).toEqual({ ok: true, value: { confirmationRequired: true } });
    expect(seen[0]).toEqual({
      email: 'a@example.com',
      password: 'long enough pw',
      options: {
        data: { display_name: 'Aye' },
        emailRedirectTo: 'https://app.example/auth/callback?next=/auth/login',
      },
    });
  });

  it('sets the cookie policy BEFORE signing in, so the first Set-Cookie honours "Remember me"', async () => {
    const policy: SessionPolicy = { persistent: true };
    let policyAtCall: boolean | null = null;
    const supabase = {
      auth: {
        signInWithPassword: () => {
          policyAtCall = policy.persistent;
          return Promise.resolve({ data: { user: { id: ROW.id } }, error: null });
        },
      },
    };
    const gw = createSupabaseAuthGateway(supabase as never, {
      appUrl: 'https://app.example',
      policy,
    });
    const r = await gw.signIn({ email: 'a@example.com', password: 'x', rememberMe: false });
    expect(r.ok).toBe(true);
    expect(policyAtCall).toBe(false);
  });

  it('turns thrown transport errors into SERVICE_UNAVAILABLE', async () => {
    const supabase = { auth: { signOut: () => Promise.reject(new Error('socket hang up')) } };
    const gw = createSupabaseAuthGateway(supabase as never, {
      appUrl: 'https://app.example',
      policy: { persistent: true },
    });
    const r = await gw.signOut('global');
    expect(!r.ok && r.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('uses the right scopes and redirect targets for reset and resend', async () => {
    const calls: unknown[] = [];
    const supabase = {
      auth: {
        resetPasswordForEmail: (e: string, o: unknown) => {
          calls.push(['reset', e, o]);
          return Promise.resolve({ error: null });
        },
        resend: (a: unknown) => {
          calls.push(['resend', a]);
          return Promise.resolve({ error: null });
        },
        signOut: (a: unknown) => {
          calls.push(['signOut', a]);
          return Promise.resolve({ error: null });
        },
      },
    };
    const gw = createSupabaseAuthGateway(supabase as never, {
      appUrl: 'https://app.example',
      policy: { persistent: true },
    });
    await gw.requestPasswordReset('a@example.com');
    await gw.resendConfirmation('a@example.com');
    await gw.signOut('global');
    expect(calls).toEqual([
      [
        'reset',
        'a@example.com',
        { redirectTo: 'https://app.example/auth/callback?next=/auth/reset-password' },
      ],
      [
        'resend',
        {
          type: 'signup',
          email: 'a@example.com',
          options: { emailRedirectTo: 'https://app.example/auth/callback?next=/auth/login' },
        },
      ],
      ['signOut', { scope: 'global' }],
    ]);
  });
});
