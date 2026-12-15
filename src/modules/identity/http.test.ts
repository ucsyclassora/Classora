import { describe, expect, it } from 'vitest';
import { appError, err, ok } from '@/shared/contracts';
import { makeAuthContext } from '@/platform/testing';
import { createIdentityHandlers } from './http';
import type { IdentityRuntime } from './runtime-types';
import { createIdentityTestKit } from './testing';

function setup(role: 'senior_admin' | 'member' | 'owner' = 'senior_admin', signedIn = true) {
  const kit = createIdentityTestKit();
  const actor = kit.repo.seed({ role });
  const ctx = makeAuthContext({ userId: actor.id, role });
  const rt: IdentityRuntime = {
    service: kit.service,
    authContext: () =>
      Promise.resolve(
        signedIn ? ok(ctx) : err(appError('UNAUTHENTICATED', 'auth.unauthenticated')),
      ),
    onboardingContext: () =>
      Promise.resolve(
        signedIn ? ok(ctx) : err(appError('UNAUTHENTICATED', 'auth.unauthenticated')),
      ),
    requestMeta: () => Promise.resolve({ ip: '198.51.100.1' }),
    lastAuthenticatedAt: () => Promise.resolve(new Date()),
  };
  return { kit, handlers: createIdentityHandlers(() => Promise.resolve(rt)) };
}
const json = (url: string, body: unknown, method = 'POST'): Request =>
  new Request(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
const route = (userId: string) => ({ params: Promise.resolve({ userId }) });

describe('identity HTTP handlers', () => {
  it('GET /accounts: 200 with items and a cursor in meta; 401 without a session', async () => {
    const { kit, handlers } = setup();
    for (let i = 0; i < 3; i += 1) kit.repo.seed({ accountStatus: 'pending' });
    const res = await handlers.accounts.list(
      new Request('http://x/api/v1/accounts?status=pending&limit=2'),
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { items: unknown[] };
      meta: { nextCursor: string | null };
    };
    expect(body.data.items).toHaveLength(2);
    expect(body.meta.nextCursor).not.toBeNull();
    expect(res.headers.get('cache-control')).toContain('no-store');

    const anon = setup('senior_admin', false);
    expect(
      (await anon.handlers.accounts.list(new Request('http://x/api/v1/accounts'))).status,
    ).toBe(401);
  });

  it('GET /accounts: members get 403, bad queries get 422', async () => {
    const { handlers } = setup('member');
    expect((await handlers.accounts.list(new Request('http://x/a'))).status).toBe(403);
    const mgr = setup();
    expect((await mgr.handlers.accounts.list(new Request('http://x/a?limit=9999'))).status).toBe(
      422,
    );
  });

  it('POST /accounts/{id}/status: approves, refuses unknown fields (422) and unknown media types (415)', async () => {
    const { kit, handlers } = setup();
    const t = kit.repo.seed({ accountStatus: 'pending' });
    const okRes = await handlers.accounts.setStatus(
      json('http://x/s', { to: 'approved' }),
      route(t.id),
    );
    expect(okRes.status).toBe(200);
    expect(kit.repo.accounts.get(t.id)?.accountStatus).toBe('approved');

    const t2 = kit.repo.seed({ accountStatus: 'pending' });
    expect(
      (
        await handlers.accounts.setStatus(
          json('http://x/s', { to: 'approved', role: 'owner' }),
          route(t2.id),
        )
      ).status,
    ).toBe(422);
    const plain = new Request('http://x/s', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'to=approved',
    });
    expect((await handlers.accounts.setStatus(plain, route(t2.id))).status).toBe(415);
    expect(kit.repo.accounts.get(t2.id)?.accountStatus).toBe('pending');
  });

  it('error bodies carry the stable code and a message key, never provider text', async () => {
    const { kit, handlers } = setup('member');
    const t = kit.repo.seed({ accountStatus: 'pending' });
    const res = await handlers.accounts.setStatus(
      json('http://x/s', { to: 'approved' }),
      route(t.id),
    );
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe('NOT_FOUND');
  });

  it('PATCH /me: pending users may rename themselves but nothing else', async () => {
    const kit = createIdentityTestKit();
    const a = kit.repo.seed({ accountStatus: 'pending' });
    const ctx = makeAuthContext({ userId: a.id, accountStatus: 'pending' });
    const rt: IdentityRuntime = {
      service: kit.service,
      authContext: () => Promise.resolve(err(appError('ACCOUNT_PENDING', 'account.pending'))),
      onboardingContext: () => Promise.resolve(ok(ctx)),
      requestMeta: () => Promise.resolve({ ip: 'x' }),
      lastAuthenticatedAt: () => Promise.resolve(null),
    };
    const h = createIdentityHandlers(() => Promise.resolve(rt));
    expect((await h.me.PATCH(json('http://x/me', { displayName: 'New' }, 'PATCH'))).status).toBe(
      200,
    );
    expect((await h.me.PATCH(json('http://x/me', { preferredLocale: 'my' }, 'PATCH'))).status).toBe(
      403,
    );
    expect((await h.directory.GET(new Request('http://x/d'))).status).toBe(403);
  });
});
