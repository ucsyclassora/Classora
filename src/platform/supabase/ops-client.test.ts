import { describe, expect, it } from 'vitest';
import { makeAuthContext, newTestUserId } from '../testing';
import { createOpsClient, mapDbError, type OpsRpcClient } from './ops-client';

type Reply = { data: unknown; error: { message: string; code?: string } | null };
function fakeClient(
  reply: Reply | (() => never),
): OpsRpcClient & { calls: { fn: string; args: Record<string, unknown> | undefined }[] } {
  const calls: { fn: string; args: Record<string, unknown> | undefined }[] = [];
  return {
    calls,
    schema: () => ({
      rpc: (fn, args) => {
        calls.push({ fn, args });
        if (typeof reply === 'function') return Promise.reject(new Error('network down'));
        return Promise.resolve(reply);
      },
    }),
  };
}

describe('ops client', () => {
  const ctx = makeAuthContext({ role: 'senior_admin', requestId: 'req-12345678' });
  const target = newTestUserId();

  it('sends snake_case arguments including actor and request id, and parses the success envelope', async () => {
    const client = fakeClient({
      data: {
        ok: true,
        data: { userId: target, from: 'pending', to: 'approved', sessionsRevoked: false },
      },
      error: null,
    });
    const r = await createOpsClient(client).setAccountStatus(ctx, target, 'approved');
    expect(r.ok).toBe(true);
    expect(client.calls[0]?.fn).toBe('set_account_status');
    expect(client.calls[0]?.args).toEqual({
      p_actor: ctx.userId,
      p_user: target,
      p_to: 'approved',
      p_reason: null,
      p_request_id: 'req-12345678',
    });
  });

  it('maps denied envelopes to AppError codes', async () => {
    const client = fakeClient({
      data: { ok: false, code: 'OWNER_PROTECTED', message: 'The Owner account is protected' },
      error: null,
    });
    const r = await createOpsClient(client).changeRole(ctx, target, 'member');
    expect(r.ok ? 'OK' : r.error.code).toBe('OWNER_PROTECTED');
  });

  it('treats a malformed envelope or data as INTERNAL (never trusts the shape)', async () => {
    const garbage = await createOpsClient(
      fakeClient({ data: { nope: true }, error: null }),
    ).activateYear(ctx, '00000000-0000-4000-8000-0000000000bb' as never);
    expect(garbage.ok ? 'OK' : garbage.error.code).toBe('INTERNAL');
    const wrongData = await createOpsClient(
      fakeClient({ data: { ok: true, data: { userId: 'not-a-uuid' } }, error: null }),
    ).changeRole(ctx, target, 'admin');
    expect(wrongData.ok ? 'OK' : wrongData.error.code).toBe('INTERNAL');
  });

  it('maps database errors without leaking messages', async () => {
    const r = await createOpsClient(
      fakeClient({
        data: null,
        error: { message: 'relation "secret_table" does not exist', code: '42P01' },
      }),
    ).changeRole(ctx, target, 'admin');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('INTERNAL');
      expect(JSON.stringify(r.error).includes('secret_table')).toBe(false);
    }
  });

  it('maps transport failures to SERVICE_UNAVAILABLE', async () => {
    const r = await createOpsClient(
      fakeClient(() => {
        throw new Error('x');
      }),
    ).changeRole(ctx, target, 'admin');
    expect(r.ok ? 'OK' : r.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('mapDbError table', () => {
    expect(
      mapDbError({ message: 'ARCHIVE_READ_ONLY: academic year is archived', code: '55000' }).code,
    ).toBe('ARCHIVE_READ_ONLY');
    expect(mapDbError({ message: 'x', code: '42501' }).code).toBe('FORBIDDEN');
    expect(mapDbError({ message: 'x', code: '23505' }).code).toBe('CONFLICT');
    expect(mapDbError({ message: 'x', code: '22P02' }).code).toBe('VALIDATION_FAILED');
    expect(mapDbError({ message: 'x', code: 'PGRST301' }).code).toBe('SERVICE_UNAVAILABLE');
    expect(mapDbError({ message: 'x' }).code).toBe('INTERNAL');
  });

  it('transferOwnership passes the re-auth time as ISO', async () => {
    const client = fakeClient({
      data: { ok: true, data: { previousOwnerId: ctx.userId, newOwnerId: target } },
      error: null,
    });
    const at = new Date('2026-12-10T10:00:00Z');
    await createOpsClient(client).transferOwnership(ctx, target, at);
    expect(client.calls[0]?.args?.p_reauth_at).toBe('2026-12-10T10:00:00.000Z');
  });
});
