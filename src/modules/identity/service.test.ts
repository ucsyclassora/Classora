import { appError } from '@/shared/contracts';
import { describe, expect, it } from 'vitest';
import type { AppError, Result } from '@/shared/contracts';
import { createIdentityTestKit, type IdentityTestKit } from './testing';

const META = { ip: '203.0.113.7' };
const codeOf = <T>(r: Result<T, AppError>): string => (r.ok ? 'OK' : r.error.code);
const valid = {
  email: 'Student@Example.com ',
  password: 'correct horse battery',
  displayName: '  Aye Chan  ',
};

const actor = (
  kit: IdentityTestKit,
  role: 'owner' | 'senior_admin' | 'admin' | 'member',
  status: 'approved' | 'pending' | 'rejected' | 'suspended' | 'disabled' = 'approved',
  permissions?: Parameters<IdentityTestKit['ctxFor']>[1],
) => {
  const a = kit.repo.seed({ role, accountStatus: status });
  return { account: a, ctx: kit.ctxFor(a, permissions) };
};

describe('registration (I-1)', () => {
  it('creates the sign-up through the auth gateway with normalized values and NOTHING about role or status', async () => {
    const kit = createIdentityTestKit();
    const r = await kit.service.register(valid, META);
    expect(r.ok).toBe(true);
    expect(kit.auth.signedUp).toHaveLength(1);
    const sent = kit.auth.signedUp[0];
    expect(sent).toEqual({
      email: 'student@example.com',
      password: 'correct horse battery',
      displayName: 'Aye Chan',
      captchaToken: undefined,
    });
    expect(Object.keys(sent ?? {}).sort()).toEqual([
      'captchaToken',
      'displayName',
      'email',
      'password',
    ]);
  });

  it('a new user cannot choose their own role or approved status (mass assignment => 422, gateway never called)', async () => {
    const kit = createIdentityTestKit();
    for (const extra of [
      { role: 'owner' },
      { accountStatus: 'approved' },
      { account_status: 'approved' },
      { permissions: ['accounts.approve'] },
    ]) {
      const r = await kit.service.register({ ...valid, ...extra }, META);
      expect(codeOf(r)).toBe('VALIDATION_FAILED');
    }
    expect(kit.auth.signedUp).toHaveLength(0);
  });

  it('rejects short passwords and invalid emails', async () => {
    const kit = createIdentityTestKit();
    expect(codeOf(await kit.service.register({ ...valid, password: 'short' }, META))).toBe(
      'VALIDATION_FAILED',
    );
    expect(codeOf(await kit.service.register({ ...valid, email: 'nope' }, META))).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('tells the person when Supabase reports the address as already registered', async () => {
    const kit = createIdentityTestKit();
    kit.auth.signUp = () => Promise.resolve({ ok: false, error: appError('CONFLICT', 'conflict') });
    const r = await kit.service.register(valid, META);
    expect(codeOf(r)).toBe('CONFLICT');
  });

  it('is rate limited per client address (5 per hour)', async () => {
    const kit = createIdentityTestKit();
    for (let i = 0; i < 5; i += 1)
      expect((await kit.service.register({ ...valid, email: `u${i}@example.com` }, META)).ok).toBe(
        true,
      );
    const blocked = await kit.service.register({ ...valid, email: 'u9@example.com' }, META);
    expect(codeOf(blocked)).toBe('RATE_LIMITED');
    if (!blocked.ok) expect((blocked.error.retryAfterSeconds ?? 0) > 0).toBe(true);
  });

  it('surfaces infrastructure failures without leaking provider detail', async () => {
    const kit = createIdentityTestKit();
    kit.auth.failNext = { code: 'UPSTREAM_ERROR', message: 'service.unavailable' };
    const r = await kit.service.register(valid, META);
    expect(codeOf(r)).toBe('UPSTREAM_ERROR');
  });
});

describe('login and sessions (I-2)', () => {
  const setup = (status: 'approved' | 'pending' | 'rejected' | 'suspended' | 'disabled') => {
    const kit = createIdentityTestKit();
    const a = kit.repo.seed({ accountStatus: status });
    kit.auth.users.set('s@example.com', { password: 'pw-correct-1', userId: a.id });
    return kit;
  };
  const creds = { email: 's@example.com', password: 'pw-correct-1', rememberMe: false };

  it('approved users land on the home feed; pending/rejected/suspended land on the status page', async () => {
    const approved = await setup('approved').service.login(creds, META);
    expect(approved.ok && approved.value.nextPath).toBe('/');
    for (const s of ['pending', 'rejected', 'suspended'] as const) {
      const r = await setup(s).service.login(creds, META);
      expect(r.ok && r.value.nextPath).toBe('/accounts/status');
    }
  });

  it('disabled accounts are signed out immediately and told so', async () => {
    const kit = setup('disabled');
    const r = await kit.service.login(creds, META);
    expect(codeOf(r)).toBe('ACCOUNT_DISABLED');
    expect(kit.auth.calls).toContain('signOut:local');
  });

  it('wrong credentials give one generic UNAUTHENTICATED error', async () => {
    const kit = setup('approved');
    const wrongPw = await kit.service.login({ ...creds, password: 'nope-nope-nope' }, META);
    const unknown = await kit.service.login({ ...creds, email: 'ghost@example.com' }, META);
    expect(codeOf(wrongPw)).toBe('UNAUTHENTICATED');
    expect(wrongPw).toEqual(unknown);
  });

  it('forwards Remember Me as a boolean to the cookie layer (default is a session cookie)', async () => {
    const kit = setup('approved');
    await kit.service.login(creds, META);
    await kit.service.login({ email: creds.email, password: creds.password }, META);
    await kit.service.login({ ...creds, rememberMe: true }, META);
    expect(kit.auth.signedIn.map((s) => s.rememberMe)).toEqual([false, false, true]);
  });

  it('rejects unknown fields and throttles repeated attempts (10/min)', async () => {
    const kit = setup('approved');
    expect(codeOf(await kit.service.login({ ...creds, role: 'owner' }, META))).toBe(
      'VALIDATION_FAILED',
    );
    let last: Result<unknown, AppError> = { ok: true, value: null };
    for (let i = 0; i < 11; i += 1)
      last = await kit.service.login({ ...creds, password: 'wrong-wrong-1' }, META);
    expect(codeOf(last)).toBe('RATE_LIMITED');
  });

  it('logout-all revokes every session and is audited', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'member');
    expect((await kit.service.logoutAll(ctx)).ok).toBe(true);
    expect(kit.auth.calls).toContain('signOut:global');
    expect(kit.audit.events.map((e) => e.event.action)).toEqual(['auth.logout_all']);
    expect((await kit.service.logout()).ok).toBe(true);
    expect(kit.auth.calls).toContain('signOut:local');
  });
});

describe('password recovery (I-3)', () => {
  it('gives the same reply for known and unknown addresses', async () => {
    const kit = createIdentityTestKit();
    kit.auth.users.set('known@example.com', {
      password: 'x'.repeat(12),
      userId: kit.repo.seed().id,
    });
    const a = await kit.service.requestPasswordReset({ email: 'known@example.com' }, META);
    kit.auth.failNext = { code: 'NOT_FOUND', message: 'resource.not_found' };
    const b = await kit.service.requestPasswordReset({ email: 'ghost@example.com' }, META);
    expect(a).toEqual(b);
    expect(a.ok).toBe(true);
  });

  it('still reports infrastructure failures, and audits only successful requests (without the address)', async () => {
    const kit = createIdentityTestKit();
    kit.auth.failNext = { code: 'SERVICE_UNAVAILABLE', message: 'service.unavailable' };
    expect(codeOf(await kit.service.requestPasswordReset({ email: 'a@example.com' }, META))).toBe(
      'SERVICE_UNAVAILABLE',
    );
    expect(kit.audit.events).toHaveLength(0);
    await kit.service.requestPasswordReset({ email: 'a@example.com' }, META);
    expect(kit.audit.events).toHaveLength(1);
    expect(JSON.stringify(kit.audit.events[0])).not.toContain('a@example.com');
  });

  it('validates the new password and resend requests', async () => {
    const kit = createIdentityTestKit();
    expect(codeOf(await kit.service.resetPassword({ password: 'short' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect((await kit.service.resetPassword({ password: 'a-long-enough-password' })).ok).toBe(true);
    expect(codeOf(await kit.service.resendConfirmation({ email: 'bad' }, META))).toBe(
      'VALIDATION_FAILED',
    );
    expect((await kit.service.resendConfirmation({ email: 'a@example.com' }, META)).ok).toBe(true);
  });
});

describe('own profile (I-4, I-5) and pending-user limits', () => {
  it('a pending user can see their status and edit only the display name', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'member', 'pending');
    const me = await kit.service.getMe(ctx);
    expect(me.ok && me.value.accountStatus).toBe('pending');
    expect(me.ok && me.value.permissions).toEqual([]);

    const ok = await kit.service.updateOwnProfile(ctx, { displayName: '  New Name ' });
    expect(ok.ok && ok.value.displayName).toBe('New Name');
    const locale = await kit.service.updateOwnProfile(ctx, { preferredLocale: 'my' });
    expect(codeOf(locale)).toBe('FORBIDDEN');
  });

  it('role, status and unknown keys are rejected, not ignored', async () => {
    const kit = createIdentityTestKit();
    const { ctx, account } = actor(kit, 'member', 'approved');
    for (const body of [
      { role: 'owner' },
      { accountStatus: 'approved' },
      { id: 'x' },
      { displayName: 'ok', role: 'admin' },
    ]) {
      expect(codeOf(await kit.service.updateOwnProfile(ctx, body))).toBe('VALIDATION_FAILED');
    }
    expect(kit.repo.accounts.get(account.id)?.role).toBe('member');
  });

  it('empty or blank patches fail validation; approved users may change language and theme', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'member', 'approved');
    expect(codeOf(await kit.service.updateOwnProfile(ctx, {}))).toBe('VALIDATION_FAILED');
    expect(codeOf(await kit.service.updateOwnProfile(ctx, { displayName: '   ' }))).toBe(
      'VALIDATION_FAILED',
    );
    const r = await kit.service.updateOwnProfile(ctx, {
      preferredLocale: 'my',
      themePreference: 'dark',
    });
    expect(r.ok && r.value.preferredLocale).toBe('my');
  });

  it('rejected, suspended and disabled accounts cannot edit anything', async () => {
    const kit = createIdentityTestKit();
    for (const [s, c] of [
      ['rejected', 'ACCOUNT_REJECTED'],
      ['suspended', 'ACCOUNT_SUSPENDED'],
      ['disabled', 'ACCOUNT_DISABLED'],
    ] as const) {
      const { ctx } = actor(kit, 'member', s);
      expect(codeOf(await kit.service.updateOwnProfile(ctx, { displayName: 'x' }))).toBe(c);
    }
  });
});

describe('pending users cannot reach protected operations', () => {
  it('every protected service call answers ACCOUNT_PENDING', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'senior_admin', 'pending', [
      'accounts.view',
      'accounts.approve',
      'admins.manage_permissions',
    ]);
    const other = kit.repo.seed({ accountStatus: 'pending' });
    expect(codeOf(await kit.service.listAccounts(ctx, {}))).toBe('ACCOUNT_PENDING');
    expect(codeOf(await kit.service.getAccount(ctx, other.id))).toBe('ACCOUNT_PENDING');
    expect(codeOf(await kit.service.setAccountStatus(ctx, other.id, { to: 'approved' }))).toBe(
      'ACCOUNT_PENDING',
    );
    expect(codeOf(await kit.service.changeRole(ctx, other.id, { to: 'admin' }))).toBe(
      'ACCOUNT_PENDING',
    );
    expect(
      codeOf(
        await kit.service.setAdminPermission(ctx, other.id, {
          permission: 'lessons.manage',
          granted: true,
        }),
      ),
    ).toBe('ACCOUNT_PENDING');
    expect(codeOf(await kit.service.listDirectory(ctx, {}))).toBe('ACCOUNT_PENDING');
    expect(kit.ops.calls).toHaveLength(0);
  });

  it('a pending user cannot approve themselves', async () => {
    const kit = createIdentityTestKit();
    const { ctx, account } = actor(kit, 'member', 'pending');
    expect(codeOf(await kit.service.setAccountStatus(ctx, account.id, { to: 'approved' }))).toBe(
      'ACCOUNT_PENDING',
    );
    expect(kit.repo.accounts.get(account.id)?.accountStatus).toBe('pending');
  });
});

describe('account list and detail (I-6, I-7)', () => {
  it('requires accounts.view; others get FORBIDDEN on the list and NOT_FOUND on a record', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'admin', 'approved', []);
    const t = kit.repo.seed({ accountStatus: 'pending' });
    expect(codeOf(await kit.service.listAccounts(ctx, {}))).toBe('FORBIDDEN');
    expect(codeOf(await kit.service.getAccount(ctx, t.id))).toBe('NOT_FOUND');
  });

  it('filters by status, role and name, and pages with a stable keyset cursor (no duplicates, no gaps)', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'senior_admin');
    const ids: string[] = [];
    for (let i = 0; i < 7; i += 1)
      ids.push(kit.repo.seed({ accountStatus: 'pending', displayName: `Pending ${i}` }).id);
    kit.repo.seed({ accountStatus: 'approved', displayName: 'Approved One' });

    const filtered = await kit.service.listAccounts(ctx, { status: 'pending' });
    expect(filtered.ok && filtered.value.items.every((a) => a.accountStatus === 'pending')).toBe(
      true,
    );

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page += 1) {
      const r = await kit.service.listAccounts(ctx, {
        status: 'pending',
        limit: 3,
        ...(cursor ? { cursor } : {}),
      });
      if (!r.ok) throw new Error('page failed');
      seen.push(...r.value.items.map((a) => a.id));
      if (r.value.nextCursor === null) break;
      cursor = r.value.nextCursor;
    }
    expect([...seen].sort()).toEqual([...ids].sort());
    expect(new Set(seen).size).toBe(seen.length);

    const search = await kit.service.listAccounts(ctx, { q: 'approved one' });
    expect(search.ok && search.value.items).toHaveLength(1);
  });

  it('rejects malformed queries and forged cursors', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'senior_admin');
    expect(codeOf(await kit.service.listAccounts(ctx, { limit: 1000 }))).toBe('VALIDATION_FAILED');
    expect(codeOf(await kit.service.listAccounts(ctx, { status: 'owner' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(codeOf(await kit.service.listAccounts(ctx, { cursor: 'forged' }))).toBe(
      'VALIDATION_FAILED',
    );
  });
});

describe('approval workflow (I-8)', () => {
  it('a Senior Admin approves a pending account: one ops call and one domain event', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'senior_admin');
    const pending = kit.repo.seed({ accountStatus: 'pending' });
    const r = await kit.service.setAccountStatus(ctx, pending.id, {
      to: 'approved',
      reason: 'Enrolled',
    });
    expect(r.ok && r.value).toEqual({ from: 'pending', to: 'approved' });
    expect(kit.ops.calls).toEqual([
      { fn: 'setAccountStatus', args: [ctx.userId, pending.id, 'approved', 'Enrolled'] },
    ]);
    expect(kit.events.published).toEqual([
      { type: 'account.status_changed', userId: pending.id, from: 'pending', to: 'approved' },
    ]);
  });

  it('refuses without the permission: audited as denied, the database is never called', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'admin', 'approved', ['accounts.view']);
    const pending = kit.repo.seed({ accountStatus: 'pending' });
    expect(codeOf(await kit.service.setAccountStatus(ctx, pending.id, { to: 'approved' }))).toBe(
      'FORBIDDEN',
    );
    expect(kit.ops.calls).toHaveLength(0);
    expect(kit.events.published).toHaveLength(0);
    expect(kit.audit.events).toHaveLength(1);
    expect(kit.audit.events[0]?.event).toMatchObject({
      action: 'authz.denied.account_status',
      outcome: 'denied',
      targetId: pending.id,
    });
  });

  it('nobody approves themselves, and the Owner cannot be suspended by a Senior Admin', async () => {
    const kit = createIdentityTestKit();
    const { ctx, account } = actor(kit, 'senior_admin');
    expect(codeOf(await kit.service.setAccountStatus(ctx, account.id, { to: 'suspended' }))).toBe(
      'FORBIDDEN',
    );
    const owner = kit.repo.seed({ role: 'owner' });
    expect(codeOf(await kit.service.setAccountStatus(ctx, owner.id, { to: 'suspended' }))).toBe(
      'OWNER_PROTECTED',
    );
    expect(kit.audit.events.map((e) => e.event.action)).toEqual([
      'authz.denied.account_status',
      'authz.denied.owner_protection',
    ]);
    expect(kit.ops.calls).toHaveLength(0);
  });

  it('rejects out-of-range targets and unknown body fields', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'senior_admin');
    const t = kit.repo.seed({ accountStatus: 'pending' });
    expect(codeOf(await kit.service.setAccountStatus(ctx, t.id, { to: 'pending' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      codeOf(await kit.service.setAccountStatus(ctx, t.id, { to: 'approved', role: 'owner' })),
    ).toBe('VALIDATION_FAILED');
    expect(
      codeOf(
        await kit.service.setAccountStatus(ctx, t.id, { to: 'approved', reason: 'x'.repeat(501) }),
      ),
    ).toBe('VALIDATION_FAILED');
  });

  it('unknown or invisible targets are NOT_FOUND; a database refusal is passed through and publishes nothing', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'senior_admin');
    expect(
      codeOf(
        await kit.service.setAccountStatus(ctx, '00000000-0000-4000-8000-00000000ffff' as never, {
          to: 'approved',
        }),
      ),
    ).toBe('NOT_FOUND');
    const t = kit.repo.seed({ accountStatus: 'pending' });
    kit.ops.failWith = { code: 'FORBIDDEN', message: 'auth.forbidden' };
    expect(codeOf(await kit.service.setAccountStatus(ctx, t.id, { to: 'approved' }))).toBe(
      'FORBIDDEN',
    );
    expect(kit.events.published).toHaveLength(0);
  });

  it('covers suspend, reactivate and disable end to end', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'senior_admin');
    const m = kit.repo.seed({ accountStatus: 'approved' });
    expect(
      (await kit.service.setAccountStatus(ctx, m.id, { to: 'suspended', reason: 'Policy' })).ok,
    ).toBe(true);
    expect((await kit.service.setAccountStatus(ctx, m.id, { to: 'approved' })).ok).toBe(true);
    expect((await kit.service.setAccountStatus(ctx, m.id, { to: 'disabled' })).ok).toBe(true);
    expect(
      kit.events.published.map((e) => (e.type === 'account.status_changed' ? e.to : '')),
    ).toEqual(['suspended', 'approved', 'disabled']);
  });
});

describe('role changes and escalation (I-9)', () => {
  it('an Admin cannot promote themselves or anyone', async () => {
    const kit = createIdentityTestKit();
    const { ctx, account } = actor(kit, 'admin', 'approved', ['accounts.view']);
    expect(codeOf(await kit.service.changeRole(ctx, account.id, { to: 'senior_admin' }))).toBe(
      'FORBIDDEN',
    );
    const m = kit.repo.seed({ role: 'member' });
    expect(codeOf(await kit.service.changeRole(ctx, m.id, { to: 'admin' }))).toBe('FORBIDDEN');
    expect(kit.ops.calls).toHaveLength(0);
    expect(kit.audit.events.every((e) => e.event.action === 'authz.denied.role_change')).toBe(true);
  });

  it('a Senior Admin appoints Admins but cannot create Senior Admins or touch the Owner', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'senior_admin');
    const m = kit.repo.seed({ role: 'member' });
    expect((await kit.service.changeRole(ctx, m.id, { to: 'admin' })).ok).toBe(true);
    expect(codeOf(await kit.service.changeRole(ctx, m.id, { to: 'senior_admin' }))).toBe(
      'FORBIDDEN',
    );
    const owner = kit.repo.seed({ role: 'owner' });
    expect(codeOf(await kit.service.changeRole(ctx, owner.id, { to: 'member' }))).toBe(
      'OWNER_PROTECTED',
    );
  });

  it("the schema makes 'owner' unreachable", async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'owner');
    const m = kit.repo.seed({ role: 'member' });
    expect(codeOf(await kit.service.changeRole(ctx, m.id, { to: 'owner' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect((await kit.service.changeRole(ctx, m.id, { to: 'senior_admin' })).ok).toBe(true);
  });
});

describe('admin permissions (I-10)', () => {
  it('the editor view lists only delegable keys and marks what the caller may grant', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'senior_admin');
    const admin = kit.repo.seed({ role: 'admin' });
    kit.repo.grants.set(admin.id, new Set(['lessons.manage']));
    const r = await kit.service.getAdminPermissions(ctx, admin.id);
    if (!r.ok) throw new Error('view failed');
    expect(r.value.permissions.find((p) => p.key === 'lessons.manage')).toMatchObject({
      granted: true,
      grantableByCaller: true,
    });
    expect(r.value.permissions.find((p) => p.key === 'grades.manage')).toMatchObject({
      granted: false,
    });
    expect(
      r.value.permissions.some((p) => p.key === 'years.archive' || p.key === 'ownership.transfer'),
    ).toBe(false);
  });

  it('grants within bounded authority and refuses outside it, auditing refusals', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'senior_admin');
    const admin = kit.repo.seed({ role: 'admin' });
    expect(
      (
        await kit.service.setAdminPermission(ctx, admin.id, {
          permission: 'lessons.manage',
          granted: true,
        })
      ).ok,
    ).toBe(true);
    expect(kit.repo.grants.get(admin.id)?.has('lessons.manage')).toBe(true);
    expect(
      codeOf(
        await kit.service.setAdminPermission(ctx, admin.id, {
          permission: 'years.archive',
          granted: true,
        }),
      ),
    ).toBe('FORBIDDEN');
    expect(kit.audit.events.map((e) => e.event.action)).toEqual(['authz.denied.permission_grant']);
    expect(
      (
        await kit.service.setAdminPermission(ctx, admin.id, {
          permission: 'lessons.manage',
          granted: false,
        })
      ).ok,
    ).toBe(true);
  });

  it('an Admin cannot read or change permission grants at all; members are not valid grantees', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'admin', 'approved', [
      'admins.manage_permissions',
      'accounts.view',
      'lessons.manage',
    ]);
    const other = kit.repo.seed({ role: 'admin' });
    expect(
      codeOf(
        await kit.service.setAdminPermission(ctx, other.id, {
          permission: 'lessons.manage',
          granted: true,
        }),
      ),
    ).toBe('FORBIDDEN');
    const owner = actor(kit, 'owner');
    const member = kit.repo.seed({ role: 'member' });
    expect(
      codeOf(
        await kit.service.setAdminPermission(owner.ctx, member.id, {
          permission: 'lessons.manage',
          granted: true,
        }),
      ),
    ).toBe('PRECONDITION_FAILED');
    const noPerm = actor(kit, 'member');
    expect(codeOf(await kit.service.getAdminPermissions(noPerm.ctx, other.id))).toBe('FORBIDDEN');
  });
});

describe('ownership transfer (I-11)', () => {
  const NOW = new Date('2026-12-11T10:00:00Z');
  const fresh = new Date('2026-12-11T09:55:00Z');
  const phrase = 'TRANSFER OWNERSHIP';

  it('requires the Owner, a recent re-authentication, the typed phrase and an approved Senior Admin target', async () => {
    const kit = createIdentityTestKit();
    const owner = actor(kit, 'owner');
    const sa = kit.repo.seed({ role: 'senior_admin' });

    const notOwner = actor(kit, 'senior_admin');
    expect(
      codeOf(
        await kit.service.transferOwnership(
          notOwner.ctx,
          { newOwnerId: sa.id, confirmation: phrase },
          fresh,
          NOW,
        ),
      ),
    ).toBe('FORBIDDEN');
    expect(
      codeOf(
        await kit.service.transferOwnership(
          owner.ctx,
          { newOwnerId: sa.id, confirmation: 'yes' },
          fresh,
          NOW,
        ),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(
      codeOf(
        await kit.service.transferOwnership(
          owner.ctx,
          { newOwnerId: sa.id, confirmation: phrase },
          new Date('2026-12-11T09:30:00Z'),
          NOW,
        ),
      ),
    ).toBe('REAUTH_REQUIRED');
    expect(
      codeOf(
        await kit.service.transferOwnership(
          owner.ctx,
          { newOwnerId: sa.id, confirmation: phrase },
          null,
          NOW,
        ),
      ),
    ).toBe('REAUTH_REQUIRED');
    const plainMember = kit.repo.seed({ role: 'member' });
    expect(
      codeOf(
        await kit.service.transferOwnership(
          owner.ctx,
          { newOwnerId: plainMember.id, confirmation: phrase },
          fresh,
          NOW,
        ),
      ),
    ).toBe('PRECONDITION_FAILED');
    const pendingSa = kit.repo.seed({ role: 'senior_admin', accountStatus: 'pending' });
    expect(
      codeOf(
        await kit.service.transferOwnership(
          owner.ctx,
          { newOwnerId: pendingSa.id, confirmation: phrase },
          fresh,
          NOW,
        ),
      ),
    ).toBe('PRECONDITION_FAILED');
    expect(
      codeOf(
        await kit.service.transferOwnership(
          owner.ctx,
          { newOwnerId: owner.account.id, confirmation: phrase },
          fresh,
          NOW,
        ),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(kit.ops.calls).toHaveLength(0);

    const done = await kit.service.transferOwnership(
      owner.ctx,
      { newOwnerId: sa.id, confirmation: phrase },
      fresh,
      NOW,
    );
    expect(done.ok && done.value.newOwnerId).toBe(sa.id);
    expect(kit.ops.calls).toEqual([
      { fn: 'transferOwnership', args: [owner.ctx.userId, sa.id, fresh.toISOString()] },
    ]);
  });
});

describe('directory (I-12)', () => {
  it('approved callers see only approved members, as safe summaries', async () => {
    const kit = createIdentityTestKit();
    const { ctx } = actor(kit, 'member');
    kit.repo.seed({ accountStatus: 'pending', displayName: 'Hidden Pending' });
    kit.repo.seed({ accountStatus: 'approved', displayName: 'Visible Member' });
    const r = await kit.service.listDirectory(ctx, {});
    if (!r.ok) throw new Error('directory failed');
    expect(r.value.some((p) => p.displayName === 'Hidden Pending')).toBe(false);
    expect(r.value.some((p) => p.displayName === 'Visible Member')).toBe(true);
    expect(Object.keys(r.value[0] ?? {}).sort()).toEqual(['avatarUrl', 'displayName', 'id']);
  });
});
