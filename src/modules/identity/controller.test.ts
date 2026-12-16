import { describe, expect, it } from 'vitest';
import { err, appError, ok } from '@/shared/contracts';
import { makeAuthContext } from '@/platform/testing';
import { createIdentityController } from './controller';
import type { IdentityRuntime } from './runtime-types';
import { createIdentityTestKit } from './testing';

const form = (fields: Record<string, string>): FormData => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

function setup(
  role: 'owner' | 'senior_admin' | 'member' = 'senior_admin',
  status: 'approved' | 'pending' = 'approved',
) {
  const kit = createIdentityTestKit();
  const actor = kit.repo.seed({ role, accountStatus: status });
  const ctx = makeAuthContext({ userId: actor.id, role, accountStatus: status });
  const rt: IdentityRuntime = {
    service: kit.service,
    authContext: () =>
      Promise.resolve(
        status === 'approved' ? ok(ctx) : err(appError('ACCOUNT_PENDING', 'account.pending')),
      ),
    onboardingContext: () => Promise.resolve(ok(ctx)),
    requestMeta: () => Promise.resolve({ ip: '198.51.100.9' }),
    lastAuthenticatedAt: () => Promise.resolve(new Date()),
  };
  return { kit, actor, ctx, controller: createIdentityController(rt) };
}

describe('identity controller (form -> service)', () => {
  it('register: only whitelisted fields reach the service; a smuggled role is ignored by the form picker', async () => {
    const { kit, controller } = setup();
    const r = await controller.register(
      form({
        email: 'a@example.com',
        password: 'correct horse battery',
        displayName: 'Aye',
        role: 'owner',
        accountStatus: 'approved',
      }),
    );
    expect(r).toEqual({ ok: true, redirectTo: '/auth/check-email' });
    expect(Object.keys(kit.auth.signedUp[0] ?? {}).sort()).toEqual([
      'captchaToken',
      'displayName',
      'email',
      'password',
    ]);
  });

  it('login: honours a safe `next` only for approved accounts and never for open redirects', async () => {
    const { kit, controller } = setup();
    const approved = kit.repo.seed({ accountStatus: 'approved' });
    kit.auth.users.set('ok@example.com', { password: 'pw-correct-1', userId: approved.id });
    const good = await controller.login(
      form({ email: 'ok@example.com', password: 'pw-correct-1' }),
      '/classroom/subjects',
    );
    expect(good).toEqual({ ok: true, redirectTo: '/classroom/subjects' });
    const evil = await controller.login(
      form({ email: 'ok@example.com', password: 'pw-correct-1' }),
      'https://evil.example',
    );
    expect(evil).toEqual({ ok: true, redirectTo: '/' });

    const pending = kit.repo.seed({ accountStatus: 'pending' });
    kit.auth.users.set('p@example.com', { password: 'pw-correct-1', userId: pending.id });
    const p = await controller.login(
      form({ email: 'p@example.com', password: 'pw-correct-1' }),
      '/classroom/subjects',
    );
    expect(p).toEqual({ ok: true, redirectTo: '/accounts/status' });
  });

  it('login: failures carry a stable message key, never provider text; rememberMe is read from the checkbox', async () => {
    const { kit, controller } = setup();
    const bad = await controller.login(
      form({ email: 'x@example.com', password: 'whatever-1' }),
      null,
    );
    expect(bad).toMatchObject({
      ok: false,
      code: 'UNAUTHENTICATED',
      messageKey: 'identity.error.invalid_credentials',
    });
    await controller.login(
      form({ email: 'x@example.com', password: 'whatever-1', rememberMe: 'on' }),
      null,
    );
    expect(kit.auth.signedIn.map((s) => s.rememberMe)).toEqual([false, true]);
  });

  it('setAccountStatus: the target and the decision come from trusted arguments, not from extra form fields', async () => {
    const { kit, controller } = setup('senior_admin');
    const t = kit.repo.seed({ accountStatus: 'pending' });
    const r = await controller.setAccountStatus(
      t.id,
      form({ to: 'approved', reason: ' ok ', userId: 'other', role: 'owner' }),
    );
    expect(r).toEqual({ ok: true, message: 'admin.account.status_done' });
    expect(kit.ops.calls).toHaveLength(1);
    expect(kit.ops.calls[0]?.fn).toBe('setAccountStatus');
    expect(kit.ops.calls[0]?.args.slice(1)).toEqual([t.id, 'approved', 'ok']);
  });

  it('a database English message is never shown: it is replaced by the per-code key', async () => {
    const { kit, controller } = setup('senior_admin');
    const t = kit.repo.seed({ accountStatus: 'pending' });
    kit.ops.failWith = {
      code: 'CONFLICT',
      message: 'duplicate key value violates unique constraint "x"',
    };
    const r = await controller.setAccountStatus(t.id, form({ to: 'approved' }));
    expect(r).toMatchObject({ ok: false, code: 'CONFLICT', messageKey: 'code.CONFLICT' });
    expect(JSON.stringify(r)).not.toContain('duplicate key');
  });

  it('validation failures expose per-field issue codes for the form', async () => {
    const { controller } = setup();
    const r = await controller.register(
      form({ email: 'nope', password: 'short', displayName: '' }),
    );
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(Object.keys(r.fieldErrors ?? {}).sort()).toEqual(['displayName', 'email', 'password']);
  });

  it('a pending user cannot use admin actions, whatever the form says', async () => {
    const { controller } = setup('member', 'pending');
    const r = await controller.setAccountStatus(
      '00000000-0000-4000-8000-000000000001',
      form({ to: 'approved' }),
    );
    expect(r).toMatchObject({ ok: false, code: 'ACCOUNT_PENDING' });
  });

  it('transferOwnership passes the verified re-auth time and requires the phrase', async () => {
    const { kit, controller } = setup('owner');
    const sa = kit.repo.seed({ role: 'senior_admin' });
    const bad = await controller.transferOwnership(
      form({ newOwnerId: sa.id, confirmation: 'yes' }),
    );
    expect(bad).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
    const done = await controller.transferOwnership(
      form({ newOwnerId: sa.id, confirmation: 'TRANSFER OWNERSHIP' }),
    );
    expect(done).toEqual({ ok: true, message: 'ownership.done' });
  });

  it('updateProfile only forwards the three profile fields', async () => {
    const { kit, actor, controller } = setup('member');
    const r = await controller.updateProfile(
      form({ displayName: 'New', role: 'owner', preferredLocale: 'my' }),
    );
    expect(r.ok).toBe(true);
    const saved = kit.repo.accounts.get(actor.id);
    expect(saved?.role).toBe('member');
    expect(saved?.displayName).toBe('New');
    expect(saved?.preferredLocale).toBe('my');
  });
});
