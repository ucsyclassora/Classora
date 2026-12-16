import { describe, expect, it } from 'vitest';
import { appError, err, ok, type AuthContext } from '@/shared/contracts';
import { createRecordingAuditService, makeAuthContext } from '@/platform/testing';
import { createSecretBox, createSigner } from './crypto';
import { createGoogleOAuthClient, validateGrantedScopes } from './oauth/client';
import {
  OAUTH_STATE_COOKIE,
  createDisabledConnectionService,
  createDriveConnectionService,
  pkceChallenge,
} from './oauth/connection-service';
import { createTokenProvider } from './oauth/token-provider';
import { createInMemoryDriveConnectionStore } from './testing/memory';
import { DRIVE_REQUIRED_SCOPE } from './types';
import type { FetchLike } from './gateway/google';

const KEY = 'drive-test-key-material-0123456789abcd';
const owner = (): AuthContext => makeAuthContext({ role: 'owner' });
const member = (): AuthContext => makeAuthContext({ role: 'member' });
const authz = {
  requirePermission: (c: AuthContext, k: Parameters<AuthContext['permissions']['has']>[0]) =>
    c.permissions.has(k) ? ok(undefined) : err(appError('FORBIDDEN', 'auth.forbidden')),
};

interface Script {
  token?: () => Response;
  revoke?: () => Response;
  about?: () => Response;
  folder?: () => Response;
}
function setup(script: Script = {}) {
  const requests: { url: string; body: string }[] = [];
  const fetch: FetchLike = (url, init) => {
    requests.push({ url, body: typeof init?.body === 'string' ? init.body : '' });
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      return Promise.resolve(
        (
          script.token ??
          (() =>
            new Response(
              JSON.stringify({
                access_token: 'AT',
                expires_in: 3600,
                refresh_token: 'RT-secret',
                scope: DRIVE_REQUIRED_SCOPE,
              }),
              { status: 200 },
            ))
        )(),
      );
    }
    if (url.startsWith('https://oauth2.googleapis.com/revoke'))
      return Promise.resolve((script.revoke ?? (() => new Response('{}', { status: 200 })))());
    if (url.includes('/about'))
      return Promise.resolve(
        (
          script.about ??
          (() =>
            new Response(JSON.stringify({ user: { displayName: 'Classora Drive' } }), {
              status: 200,
            }))
        )(),
      );
    return Promise.resolve(
      (
        script.folder ??
        (() =>
          new Response(JSON.stringify({ mimeType: 'application/vnd.google-apps.folder' }), {
            status: 200,
          }))
      )(),
    );
  };
  return { fetch, requests };
}

async function build(script?: Script) {
  const { fetch, requests } = setup(script);
  const oauth = createGoogleOAuthClient({
    config: {
      clientId: 'cid',
      clientSecret: 'CLIENT-SECRET',
      redirectUri: 'https://app.example.test/api/v1/drive/connect/callback',
    },
    fetch,
  });
  const store = createInMemoryDriveConnectionStore();
  const vault = await createSecretBox(KEY);
  const audit = createRecordingAuditService();
  let now = new Date('2026-09-01T00:00:00.000Z').getTime();
  const service = createDriveConnectionService({
    authz,
    oauth,
    store,
    vault,
    signer: await createSigner(KEY, 'drive-oauth-state'),
    audit,
    rootFolderId: 'ROOT',
    clock: () => new Date(now),
    newId: () => 'conn-1',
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

const stateFrom = (url: string): string => new URL(url).searchParams.get('state') ?? '';

describe('Drive OAuth connection service', () => {
  it('start: permission gated, least-privilege scope, offline + PKCE S256, signed cookie', async () => {
    const k = await build();
    expect((await k.service.start(member())).ok).toBe(false);
    const r = await k.service.start(owner());
    if (!r.ok) throw new Error('start failed');
    const u = new URL(r.value.authorizationUrl);
    expect(u.searchParams.get('scope')).toBe(DRIVE_REQUIRED_SCOPE);
    expect(u.searchParams.get('access_type')).toBe('offline');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
    expect(u.searchParams.get('include_granted_scopes')).toBe('false');
    expect(r.value.cookie.name).toBe(OAUTH_STATE_COOKIE);
    expect(r.value.authorizationUrl).not.toContain('CLIENT-SECRET');
  });

  it('callback: connects, stores ONLY ciphertext, audits, and exposes no token via status', async () => {
    const k = await build();
    const ctx = owner();
    const s = await k.service.start(ctx);
    if (!s.ok) throw new Error('x');
    const done = await k.service.callback(
      ctx,
      { code: 'CODE', state: stateFrom(s.value.authorizationUrl) },
      s.value.cookie.value,
    );
    expect(done.ok && done.value.connection).toBe('active');
    const stored = k.store.records[0];
    expect(stored?.refreshTokenCiphertext).not.toContain('RT-secret');
    expect(await k.vault.decrypt(stored?.refreshTokenCiphertext ?? '')).toBe('RT-secret');
    expect(JSON.stringify(await k.service.status(ctx))).not.toMatch(
      /RT-secret|CLIENT-SECRET|ciphertext/i,
    );
    expect(k.audit.events.map((e) => e.event.action)).toContain('drive.connected');
    const exchange = k.requests.find((r) => r.url.includes('/token'));
    expect(exchange?.body).toContain('code_verifier=');
  });

  it('callback: rejects wrong state, another user, expired state, missing cookie and tampering', async () => {
    const k = await build();
    const ctx = owner();
    const s = await k.service.start(ctx);
    if (!s.ok) throw new Error('x');
    const good = stateFrom(s.value.authorizationUrl);
    const bad = async (c: AuthContext, state: string, cookie: string | undefined) =>
      (await k.service.callback(c, { code: 'C', state }, cookie)).ok;
    expect(await bad(ctx, 'wrong', s.value.cookie.value)).toBe(false);
    expect(await bad(owner(), good, s.value.cookie.value)).toBe(false);
    expect(await bad(ctx, good, undefined)).toBe(false);
    expect(await bad(ctx, good, `${s.value.cookie.value}x`)).toBe(false);
    k.advance(11 * 60 * 1000);
    expect(await bad(ctx, good, s.value.cookie.value)).toBe(false);
    expect(k.store.records).toHaveLength(0);
  });

  it('callback: refuses broader scopes and a missing refresh token, revoking what Google issued', async () => {
    const broad = await build({
      token: () =>
        new Response(
          JSON.stringify({
            access_token: 'AT',
            expires_in: 3600,
            refresh_token: 'RT',
            scope: `${DRIVE_REQUIRED_SCOPE} https://www.googleapis.com/auth/drive`,
          }),
          { status: 200 },
        ),
    });
    const ctx = owner();
    const s = await broad.service.start(ctx);
    if (!s.ok) throw new Error('x');
    const r = await broad.service.callback(
      ctx,
      { code: 'C', state: stateFrom(s.value.authorizationUrl) },
      s.value.cookie.value,
    );
    expect(!r.ok && r.error.reason).toBe('scope');
    expect(broad.requests.some((q) => q.url.includes('/revoke'))).toBe(true);
    expect(broad.store.records).toHaveLength(0);

    const norefresh = await build({
      token: () =>
        new Response(
          JSON.stringify({ access_token: 'AT', expires_in: 3600, scope: DRIVE_REQUIRED_SCOPE }),
          { status: 200 },
        ),
    });
    const s2 = await norefresh.service.start(ctx);
    if (!s2.ok) throw new Error('x');
    const r2 = await norefresh.service.callback(
      ctx,
      { code: 'C', state: stateFrom(s2.value.authorizationUrl) },
      s2.value.cookie.value,
    );
    expect(!r2.ok && r2.error.reason).toBe('no_refresh_token');
  });

  it('callback: fails closed when the configured root folder is not reachable (S3 risk under drive.file)', async () => {
    const k = await build({ folder: () => new Response('{}', { status: 404 }) });
    const ctx = owner();
    const s = await k.service.start(ctx);
    if (!s.ok) throw new Error('x');
    const r = await k.service.callback(
      ctx,
      { code: 'C', state: stateFrom(s.value.authorizationUrl) },
      s.value.cookie.value,
    );
    expect(!r.ok && r.error.reason).toBe('folder');
    expect(k.store.records).toHaveLength(0);
  });

  it('consent denied by the user is reported without contacting Google', async () => {
    const k = await build();
    const r = await k.service.callback(owner(), { error: 'access_denied' }, undefined);
    expect(!r.ok && r.error.reason).toBe('denied');
    expect(k.requests).toHaveLength(0);
  });

  it('disconnect: revokes remotely, marks revoked, audits; members are denied', async () => {
    const k = await build();
    const ctx = owner();
    const s = await k.service.start(ctx);
    if (!s.ok) throw new Error('x');
    await k.service.callback(
      ctx,
      { code: 'C', state: stateFrom(s.value.authorizationUrl) },
      s.value.cookie.value,
    );
    expect((await k.service.disconnect(member())).ok).toBe(false);
    const d = await k.service.disconnect(ctx);
    expect(d.ok && d.value.connection).toBe('none');
    expect(k.store.records[0]?.status).toBe('revoked');
    expect(k.requests.some((q) => q.url.includes('/revoke') && q.body.includes('RT-secret'))).toBe(
      true,
    );
    expect(k.audit.events.map((e) => e.event.action)).toContain('drive.disconnected');
  });

  it('disabled service reports `disabled` and fails closed for everything else', async () => {
    const s = createDisabledConnectionService(authz);
    const st = await s.status(owner());
    expect(st.ok && st.value.configuration).toBe('disabled');
    const start = await s.start(owner());
    expect(!start.ok && start.error.message).toBe('drive.not_configured');
    expect((await s.status(member())).ok).toBe(false);
  });

  it('pkceChallenge is the base64url SHA-256 of the verifier (RFC 7636 vector)', async () => {
    expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe(
      'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
    );
  });

  it('validateGrantedScopes', () => {
    expect(validateGrantedScopes([DRIVE_REQUIRED_SCOPE]).ok).toBe(true);
    expect(validateGrantedScopes([]).ok).toBe(false);
    expect(
      validateGrantedScopes([DRIVE_REQUIRED_SCOPE, 'https://www.googleapis.com/auth/drive']).ok,
    ).toBe(false);
  });
});

describe('token provider', () => {
  async function provider(refresh: () => Response) {
    const k = await build({ token: refresh });
    const ctx = owner();
    const s = await k.service.start(ctx);
    if (!s.ok) throw new Error('x');
    // connect first with the default script by temporarily using a good response
    await k.store.saveActive({
      id: 'c1',
      provider: 'google_drive',
      accountLabel: 'x',
      rootFolderDriveId: 'ROOT',
      scopes: [DRIVE_REQUIRED_SCOPE],
      refreshTokenCiphertext: await k.vault.encrypt('RT'),
      keyId: k.vault.keyId,
      status: 'active',
      connectedBy: ctx.userId,
      connectedAt: '2026-09-01T00:00:00.000Z',
      revokedAt: null,
    });
    let t = Date.parse('2026-09-01T00:00:00.000Z');
    const tp = createTokenProvider({
      store: k.store,
      vault: k.vault,
      oauth: k.oauth,
      audit: k.audit,
      clock: () => new Date(t),
    });
    return { tp, k, advance: (ms: number) => void (t += ms) };
  }

  it('caches the access token until just before expiry and coalesces concurrent refreshes', async () => {
    let n = 0;
    const { tp, advance } = await provider(() => {
      n += 1;
      return new Response(JSON.stringify({ access_token: `AT${String(n)}`, expires_in: 3600 }), {
        status: 200,
      });
    });
    const [a, b] = await Promise.all([tp.getAccessToken(), tp.getAccessToken()]);
    expect(a.ok && a.value).toBe('AT1');
    expect(b.ok && b.value).toBe('AT1');
    expect(n).toBe(1);
    advance(30 * 60_000);
    expect((await tp.getAccessToken()).ok).toBe(true);
    expect(n).toBe(1);
    advance(31 * 60_000);
    const c = await tp.getAccessToken();
    expect(c.ok && c.value).toBe('AT2');
  });

  it('invalid_grant flips the connection to error and audits; transient failures do not', async () => {
    const bad = await provider(() => new Response('{"error":"invalid_grant"}', { status: 400 }));
    const r = await bad.tp.getAccessToken();
    expect(!r.ok && r.error.message).toBe('drive.reauth_required');
    expect(bad.k.store.records[0]?.status).toBe('error');
    expect(bad.k.audit.events.map((e) => e.event.action)).toContain('drive.token_refresh_failed');

    const flaky = await provider(() => new Response('', { status: 503 }));
    const f = await flaky.tp.getAccessToken();
    expect(!f.ok && f.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(flaky.k.store.records[0]?.status).toBe('active');
  });

  it('reports not connected when there is no active connection', async () => {
    const k = await build();
    const tp = createTokenProvider({
      store: k.store,
      vault: k.vault,
      oauth: k.oauth,
      audit: k.audit,
    });
    const r = await tp.getAccessToken();
    expect(!r.ok && r.error.message).toBe('drive.not_connected');
  });
});
