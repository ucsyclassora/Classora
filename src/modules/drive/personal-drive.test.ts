import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/shared/contracts';
import { createRecordingAuditService, makeAuthContext } from '@/platform/testing';
import { createSecretBox, createSigner } from './crypto';
import { createDriveCallbackRoute, createPersonalDriveRoutes } from './http/personal-handlers';
import type { FetchLike } from './gateway/google';
import { createGoogleOAuthClient } from './oauth/client';
import {
  OAUTH_STATE_COOKIE,
  createDisabledConnectionService,
  createDriveConnectionService,
} from './oauth/connection-service';
import {
  PERSONAL_STATE_COOKIE,
  PERSONAL_STATE_PREFIX,
  createDisabledPersonalDriveService,
  createPersonalDriveService,
} from './oauth/personal-service';
import {
  createInMemoryDriveConnectionStore,
  createInMemoryPersonalDriveStore,
} from './testing/memory';
import { DRIVE_REQUIRED_SCOPE } from './types';

const KEY = 'drive-test-key-material-0123456789abcd';
const SECRETS = ['RT-secret', 'AT-secret', 'CLIENT-SECRET'];

interface Script {
  scope?: string;
  refresh?: string | null;
  displayName?: string;
  exchangeStatus?: number;
}

async function build(script: Script = {}) {
  const requests: { url: string; body: string }[] = [];
  const fetch: FetchLike = (url, init) => {
    requests.push({ url, body: typeof init?.body === 'string' ? init.body : '' });
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      if (script.exchangeStatus !== undefined)
        return Promise.resolve(new Response('{"error":"x"}', { status: script.exchangeStatus }));
      return Promise.resolve(
        new Response(
          JSON.stringify({
            access_token: 'AT-secret',
            expires_in: 3600,
            ...(script.refresh === null ? {} : { refresh_token: script.refresh ?? 'RT-secret' }),
            scope: script.scope ?? DRIVE_REQUIRED_SCOPE,
          }),
          { status: 200 },
        ),
      );
    }
    if (url.startsWith('https://oauth2.googleapis.com/revoke'))
      return Promise.resolve(new Response('{}', { status: 200 }));
    if (url.includes('/about'))
      return Promise.resolve(
        new Response(
          JSON.stringify({ user: { displayName: script.displayName ?? 'Student Drive' } }),
          { status: 200 },
        ),
      );
    return Promise.resolve(new Response('{}', { status: 200 }));
  };
  const oauth = createGoogleOAuthClient({
    config: {
      clientId: 'cid',
      clientSecret: 'CLIENT-SECRET',
      redirectUri: 'https://app.example.test/api/v1/drive/connect/callback',
    },
    fetch,
  });
  const store = createInMemoryPersonalDriveStore();
  const vault = await createSecretBox(KEY);
  const audit = createRecordingAuditService();
  let now = new Date('2026-09-01T00:00:00.000Z').getTime();
  const service = createPersonalDriveService({
    oauth,
    store,
    vault,
    signer: await createSigner(KEY, 'drive-personal-oauth-state'),
    audit,
    clock: () => new Date(now),
  });
  return {
    service,
    store,
    vault,
    audit,
    requests,
    oauth,
    advance: (ms: number) => void (now += ms),
  };
}

const stateOf = (url: string): string => new URL(url).searchParams.get('state') ?? '';
const cookieHeader = (value: string): string => `${PERSONAL_STATE_COOKIE}=${value}`;

async function connect(h: Awaited<ReturnType<typeof build>>, ctx: AuthContext) {
  const started = await h.service.start(ctx);
  if (!started.ok) throw new Error('start failed');
  return h.service.callback(
    ctx,
    { code: 'CODE', state: stateOf(started.value.authorizationUrl) },
    started.value.cookie.value,
  );
}

afterEach(() => vi.restoreAllMocks());

describe('personal drive service', () => {
  it('start: PKCE S256, drive.file only, personal state prefix, bound cookie', async () => {
    const h = await build();
    const started = await h.service.start(makeAuthContext());
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    const url = new URL(started.value.authorizationUrl);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')).toBe(DRIVE_REQUIRED_SCOPE);
    expect(url.searchParams.get('state')?.startsWith(PERSONAL_STATE_PREFIX)).toBe(true);
    expect(started.value.cookie.name).toBe(PERSONAL_STATE_COOKIE);
    expect(started.value.cookie.maxAgeSeconds).toBe(600);
  });

  it('a pending account can neither start nor read status nor disconnect', async () => {
    const h = await build();
    const pending = makeAuthContext({ accountStatus: 'pending' });
    for (const r of [
      await h.service.start(pending),
      await h.service.status(pending),
      await h.service.disconnect(pending),
    ]) {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error.code).toBe('ACCOUNT_PENDING');
    }
  });

  it('connect stores only ciphertext and reports an active status (no secrets in the result)', async () => {
    const h = await build({ displayName: 'student@example.test' });
    const ctx = makeAuthContext();
    const done = await connect(h, ctx);
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.value).toMatchObject({
      state: 'active',
      googleEmail: 'student@example.test',
      oauthConfigured: true,
    });
    const row = h.store.rows.get(ctx.userId);
    expect(row?.refreshTokenCiphertext).not.toBeNull();
    expect(row?.refreshTokenCiphertext).not.toContain('RT-secret');
    expect(await h.vault.decrypt(row?.refreshTokenCiphertext ?? '')).toBe('RT-secret');
    const dump = JSON.stringify([done.value, h.audit.events ?? []]);
    for (const s of SECRETS) expect(dump).not.toContain(s);
    expect((await h.service.status(ctx)).ok).toBe(true);
  });

  it('a display name that is not an e-mail yields googleEmail = null', async () => {
    const h = await build({ displayName: 'Student Drive' });
    const done = await connect(h, makeAuthContext());
    expect(done.ok && done.value.googleEmail).toBe(null);
  });

  it('rejects a foreign user, an expired state, a tampered cookie and a wrong state parameter', async () => {
    const h = await build();
    const ctx = makeAuthContext();
    const started = await h.service.start(ctx);
    if (!started.ok) throw new Error('start');
    const state = stateOf(started.value.authorizationUrl);
    const cookie = started.value.cookie.value;
    const other = await h.service.callback(makeAuthContext(), { code: 'C', state }, cookie);
    expect(!other.ok && other.error.reason).toBe('state');
    const tampered = await h.service.callback(
      ctx,
      { code: 'C', state },
      `${cookie.slice(0, -2)}xx`,
    );
    expect(!tampered.ok && tampered.error.reason).toBe('state');
    const wrong = await h.service.callback(ctx, { code: 'C', state: `${state}x` }, cookie);
    expect(!wrong.ok && wrong.error.reason).toBe('state');
    const missing = await h.service.callback(ctx, { code: 'C', state }, undefined);
    expect(!missing.ok && missing.error.reason).toBe('state');
    h.advance(11 * 60 * 1000);
    const expired = await h.service.callback(ctx, { code: 'C', state }, cookie);
    expect(!expired.ok && expired.error.reason).toBe('state');
    expect(h.store.rows.size).toBe(0);
    expect(h.requests.some((r) => r.url.includes('/token'))).toBe(false);
  });

  it('an Owner-flow cookie cannot complete a personal callback (separate signer purpose)', async () => {
    const h = await build();
    const ctx = makeAuthContext();
    const ownerSigner = await createSigner(KEY, 'drive-oauth-state');
    const state = `${PERSONAL_STATE_PREFIX}abc`;
    const forged = await ownerSigner.sign(
      JSON.stringify({ s: state, v: 'v', u: ctx.userId, e: Math.floor(Date.now() / 1000) + 600 }),
    );
    const r = await h.service.callback(ctx, { code: 'C', state }, forged);
    expect(!r.ok && r.error.reason).toBe('state');
  });

  it('consent denied, token exchange failure and a missing refresh token store nothing', async () => {
    const ctx = makeAuthContext();
    const h1 = await build();
    const denied = await h1.service.callback(ctx, { error: 'access_denied' }, undefined);
    expect(!denied.ok && denied.error.reason).toBe('denied');
    const h2 = await build({ exchangeStatus: 400 });
    const failed = await connect(h2, ctx);
    expect(!failed.ok).toBe(true);
    const h3 = await build({ refresh: null });
    const noRefresh = await connect(h3, ctx);
    expect(!noRefresh.ok && noRefresh.error.reason).toBe('no_refresh_token');
    expect(h3.requests.some((r) => r.url.includes('/revoke'))).toBe(true);
    for (const h of [h1, h2, h3]) expect(h.store.rows.size).toBe(0);
  });

  it('a broader scope than drive.file is refused AND revoked', async () => {
    const h = await build({ scope: 'https://www.googleapis.com/auth/drive' });
    const r = await connect(h, makeAuthContext());
    expect(!r.ok && r.error.reason).toBe('scope');
    expect(h.store.rows.size).toBe(0);
    expect(h.requests.some((q) => q.url.includes('/revoke'))).toBe(true);
  });

  it('reconnecting replaces the token and revokes the previous one at Google', async () => {
    const h = await build();
    const ctx = makeAuthContext();
    await connect(h, ctx);
    const before = h.requests.filter((q) => q.url.includes('/revoke')).length;
    await connect(h, ctx);
    expect(h.requests.filter((q) => q.url.includes('/revoke')).length).toBe(before + 1);
    expect(h.store.rows.size).toBe(1);
  });

  it('disconnect revokes remotely, wipes the token, is idempotent and audited', async () => {
    const h = await build();
    const ctx = makeAuthContext();
    await connect(h, ctx);
    const first = await h.service.disconnect(ctx);
    expect(first.ok && first.value.state).toBe('not_connected');
    const row = h.store.rows.get(ctx.userId);
    expect(row?.status).toBe('revoked');
    expect(row?.refreshTokenCiphertext).toBeNull();
    expect(h.requests.some((q) => q.url.includes('/revoke') && q.body.includes('RT-secret'))).toBe(
      true,
    );
    const again = await h.service.disconnect(ctx);
    expect(again.ok).toBe(true);
    const audited = JSON.stringify(h.audit.events);
    expect(audited).toContain('drive.disconnected');
    expect(audited).toContain('personal_drive_connection');
    const status = await h.service.status(ctx);
    expect(status.ok && status.value.state).toBe('not_connected');
  });

  it("a user never sees another user's connection", async () => {
    const h = await build();
    await connect(h, makeAuthContext());
    const other = await h.service.status(makeAuthContext());
    expect(other.ok && other.value.state).toBe('not_connected');
  });

  it('disabled service: status says not configured, start fails closed, disconnect still wipes a stored token', async () => {
    const store = createInMemoryPersonalDriveStore();
    const ctx = makeAuthContext();
    await store.save({
      userId: ctx.userId,
      accountLabel: 'x',
      rootFolderDriveId: null,
      scopes: [DRIVE_REQUIRED_SCOPE],
      refreshTokenCiphertext: 'ct',
      keyId: 'k1',
      status: 'active',
      connectedAt: '2026-09-01T00:00:00.000Z',
      revokedAt: null,
    });
    const service = createDisabledPersonalDriveService({
      store,
      audit: createRecordingAuditService(),
    });
    const status = await service.status(ctx);
    expect(status.ok && status.value).toMatchObject({
      state: 'not_connected',
      oauthConfigured: false,
    });
    const start = await service.start(ctx);
    expect(!start.ok && start.error.code).toBe('SERVICE_UNAVAILABLE');
    await service.disconnect(ctx);
    expect(store.rows.get(ctx.userId)?.refreshTokenCiphertext).toBeNull();
  });
});

describe('personal drive routes + shared callback', () => {
  const requestFor = (path: string, init: RequestInit = {}): Request =>
    new Request(`https://app.example.test${path}`, init);

  it('connect/start sets an HttpOnly Secure SameSite cookie and returns only the authorization URL', async () => {
    const h = await build();
    const ctx = makeAuthContext();
    const routes = createPersonalDriveRoutes({
      authenticate: () => Promise.resolve({ ok: true, value: ctx }),
      service: h.service,
    });
    const res = await routes.connectStart(
      requestFor('/api/v1/me/drive/connect/start', { method: 'POST' }),
    );
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${PERSONAL_STATE_COOKIE}=`);
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).toMatch(/SameSite=Lax/);
    const body = (await res.json()) as { data: Record<string, unknown> };
    expect(Object.keys(body.data)).toEqual(['authorizationUrl']);
  });

  it('shared callback: personal state -> personal flow, fixed redirect, both state cookies cleared', async () => {
    const h = await build();
    const ctx = makeAuthContext();
    const started = await h.service.start(ctx);
    if (!started.ok) throw new Error('start');
    const route = createDriveCallbackRoute({
      authenticate: () => Promise.resolve({ ok: true, value: ctx }),
      owner: createDisabledConnectionService({
        requirePermission: () => ({ ok: true, value: undefined }),
      }),
      personal: h.service,
    });
    const res = await route(
      requestFor(
        `/api/v1/drive/connect/callback?code=CODE&state=${encodeURIComponent(stateOf(started.value.authorizationUrl))}`,
        {
          headers: { cookie: cookieHeader(started.value.cookie.value) },
        },
      ),
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/drive?personal=connected');
    const cookies = res.headers.getSetCookie().join('\n');
    expect(cookies).toContain(`${PERSONAL_STATE_COOKIE}=;`);
    expect(cookies).toContain(`${OAUTH_STATE_COOKIE}=;`);
    expect(h.store.rows.get(ctx.userId)?.status).toBe('active');
    for (const s of SECRETS) expect(`${res.headers.get('location')}${cookies}`).not.toContain(s);
  });

  it('shared callback: a failed personal flow redirects to ?personal=failed without provider text', async () => {
    const h = await build();
    const ctx = makeAuthContext();
    const route = createDriveCallbackRoute({
      authenticate: () => Promise.resolve({ ok: true, value: ctx }),
      owner: createDisabledConnectionService({
        requirePermission: () => ({ ok: true, value: undefined }),
      }),
      personal: h.service,
    });
    const res = await route(
      requestFor(
        `/api/v1/drive/connect/callback?error=access_denied&state=${PERSONAL_STATE_PREFIX}zzz`,
      ),
    );
    expect(res.headers.get('location')).toBe('/drive?personal=failed');
  });

  it('shared callback: an unprefixed state goes to the Owner flow (error_<reason> token)', async () => {
    const h = await build();
    const ctx = makeAuthContext({ role: 'owner' });
    const ownerService = createDriveConnectionService({
      authz: { requirePermission: () => ({ ok: true, value: undefined }) },
      oauth: h.oauth,
      store: createInMemoryDriveConnectionStore(),
      vault: h.vault,
      signer: await createSigner(KEY, 'drive-oauth-state'),
      audit: h.audit,
      rootFolderId: 'ROOT',
    });
    const route = createDriveCallbackRoute({
      authenticate: () => Promise.resolve({ ok: true, value: ctx }),
      owner: ownerService,
      personal: h.service,
    });
    const res = await route(requestFor('/api/v1/drive/connect/callback?code=C&state=abc'));
    expect(res.headers.get('location')).toBe('/drive?result=error_state');
  });

  it('shared callback: unauthenticated requests get the error envelope, never a redirect', async () => {
    const h = await build();
    const route = createDriveCallbackRoute({
      authenticate: () =>
        Promise.resolve({
          ok: false,
          error: { code: 'UNAUTHENTICATED', message: 'auth.unauthenticated' },
        }),
      owner: createDisabledConnectionService({
        requirePermission: () => ({ ok: true, value: undefined }),
      }),
      personal: h.service,
    });
    const res = await route(requestFor('/api/v1/drive/connect/callback?code=C&state=p~x'));
    expect(res.status).toBe(401);
    expect(res.headers.get('location')).toBeNull();
  });

  it('no token, client secret or ciphertext appears in any response or console output of a full connect + status + disconnect', async () => {
    const logs: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, m).mockImplementation(
        (...a: unknown[]) => void logs.push(a.map(String).join(' ')),
      );
    }
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
      logs.push(String(chunk));
      return true;
    });
    const h = await build();
    const ctx = makeAuthContext();
    const auth = () => Promise.resolve({ ok: true as const, value: ctx });
    const routes = createPersonalDriveRoutes({ authenticate: auth, service: h.service });
    const callback = createDriveCallbackRoute({
      authenticate: auth,
      owner: createDisabledConnectionService({
        requirePermission: () => ({ ok: true, value: undefined }),
      }),
      personal: h.service,
    });
    const started = await routes.connectStart(requestFor('/x', { method: 'POST' }));
    const startBody = (await started.clone().json()) as { data: { authorizationUrl: string } };
    const cookie = (started.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
    const cb = await callback(
      requestFor(
        `/cb?code=CODE&state=${encodeURIComponent(stateOf(startBody.data.authorizationUrl))}`,
        { headers: { cookie } },
      ),
    );
    const ciphertext = h.store.rows.get(ctx.userId)?.refreshTokenCiphertext ?? '';
    expect(ciphertext.length).toBeGreaterThan(10);
    const status = await routes.status(requestFor('/me/drive'));
    const gone = await routes.disconnect(requestFor('/me/drive/disconnect', { method: 'POST' }));
    const all = [
      await started.text(),
      [...started.headers.entries()].join(),
      [...cb.headers.entries()].join(),
      await status.text(),
      await gone.text(),
      logs.join('\n'),
    ].join('\n');
    for (const s of [...SECRETS, ciphertext]) expect(all).not.toContain(s);
    expect(h.store.rows.get(ctx.userId)?.refreshTokenCiphertext).toBeNull(); // wiped by the disconnect above
  });
});
