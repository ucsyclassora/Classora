import { describe, expect, it } from 'vitest';
import { appError, err, ok, type AuthContext } from '@/shared/contracts';
import { parseIdempotencyKey, runIdempotent } from '@/platform/idempotency';
import { createInMemoryIdempotencyStore } from '@/modules/files';
import { createArchiveKit, type ArchiveKit } from '../testing/kit';
import { createArchiveRoutes, type ArchiveRoutes } from './routes';

async function setup(): Promise<{
  k: ArchiveKit;
  routes: ArchiveRoutes;
  as: (c: AuthContext | null) => void;
  lastAuth: { at: Date | null };
}> {
  const k = await createArchiveKit();
  let current: AuthContext | null = k.owner;
  const lastAuth = { at: null as Date | null };
  const routes = createArchiveRoutes({
    authenticate: () =>
      Promise.resolve(
        current === null ? err(appError('UNAUTHENTICATED', 'auth.unauthenticated')) : ok(current),
      ),
    service: k.service,
    idempotency: {
      parseKey: parseIdempotencyKey,
      run: runIdempotent,
      store: createInMemoryIdempotencyStore(),
    },
    lastAuthenticatedAt: () => Promise.resolve(lastAuth.at),
  });
  return { k, routes, as: (c) => void (current = c), lastAuth };
}
const ctxOf = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (body?: unknown, headers: Record<string, string> = {}): Request =>
  new Request('http://localhost/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

describe('archive routes', () => {
  it('401 unauthenticated, 403 without archive permissions, 404 for malformed ids', async () => {
    const { k, routes, as } = await setup();
    as(null);
    expect((await routes.listRuns(new Request('http://localhost/x'), { params: {} })).status).toBe(
      401,
    );
    as(k.member);
    expect((await routes.listRuns(new Request('http://localhost/x'), { params: {} })).status).toBe(
      403,
    );
    expect(
      (await routes.backup(post(undefined, { 'idempotency-key': 'key-12345678' }), ctxOf(k.runId)))
        .status,
    ).toBe(403);
    as(k.owner);
    expect((await routes.getRun(new Request('http://localhost/x'), ctxOf('nope'))).status).toBe(
      404,
    );
  });

  it('backup requires an Idempotency-Key and replays instead of running twice', async () => {
    const { k, routes } = await setup();
    expect((await routes.backup(post(), ctxOf(k.runId))).status).toBe(422);
    const h = { 'idempotency-key': 'key-abcdefgh-1' };
    const a = await routes.backup(post(undefined, h), ctxOf(k.runId));
    const b = await routes.backup(post(undefined, h), ctxOf(k.runId));
    expect([a.status, b.status]).toEqual([202, 202]);
    expect(k.repo.state.backups.filter((x) => x.kind === 'drive')).toHaveLength(1);
    const body = (await a.json()) as { data: { state: string } };
    expect(body.data.state).toBe('verifying');
  });

  it('drives the lifecycle over HTTP and exposes metadata only', async () => {
    const { k, routes } = await setup();
    await routes.backup(post(undefined, { 'idempotency-key': 'key-abcdefgh-2' }), ctxOf(k.runId));
    for (const h of [routes.verify, routes.restoreTest, routes.startRetention])
      expect((await h(post(), ctxOf(k.runId))).status).toBe(200);
    const res = await routes.getRun(new Request('http://localhost/x'), ctxOf(k.runId));
    const text = await res.text();
    expect(text).toContain('retention_running');
    expect(text).not.toMatch(/loc_|drv_|bk_|locationRef|manifest/);
    const list = await routes.listRuns(new Request('http://localhost/x?limit=5'), { params: {} });
    expect(((await list.json()) as { data: unknown[] }).data).toHaveLength(1);
  });

  it('approve needs a typed phrase body and a fresh login; the Owner-only rule holds over HTTP', async () => {
    const { k, routes, as, lastAuth } = await setup();
    await k.advanceTo('retention_expired');
    const req = await routes.requestDeletion(post(), ctxOf(k.runId));
    expect(req.status).toBe(201);
    const { data } = (await req.json()) as { data: { id: string; confirmationPhrase: string } };
    expect((await routes.approveDeletion(post({}), ctxOf(data.id))).status).toBe(422);
    expect(
      (
        await routes.approveDeletion(
          post({ confirmation: data.confirmationPhrase, extra: 1 }),
          ctxOf(data.id),
        )
      ).status,
    ).toBe(422);
    const noReauth = await routes.approveDeletion(
      post({ confirmation: data.confirmationPhrase }),
      ctxOf(data.id),
    );
    expect(noReauth.status).toBe(403);
    expect(((await noReauth.json()) as { error: { code: string } }).error.code).toBe(
      'REAUTH_REQUIRED',
    );
    as(k.operator);
    lastAuth.at = k.clock.now();
    const operator = await routes.approveDeletion(
      post({ confirmation: data.confirmationPhrase }),
      ctxOf(data.id),
    );
    expect([
      operator.status,
      ((await operator.json()) as { error: { code: string } }).error.code,
    ]).toEqual([403, 'FORBIDDEN']);
    as(k.owner);
    expect(
      (
        await routes.approveDeletion(
          post({ confirmation: data.confirmationPhrase }),
          ctxOf(data.id),
        )
      ).status,
    ).toBe(200);
    expect((await routes.executeDeletion(post(), ctxOf(data.id))).status).toBe(200);
    expect(k.world.deleter.executed).toEqual([k.runId]);
  });
});
