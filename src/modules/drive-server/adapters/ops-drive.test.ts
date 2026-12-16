import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: { fn: string; args: Record<string, unknown> }[] = [];
let next: { data: unknown; error: { code: string } | null } = { data: null, error: null };
vi.mock('@/platform/supabase/service-client', () => ({
  getServiceClient: () => ({
    schema: (name: string) => {
      expect(name).toBe('ops');
      return {
        rpc: (fn: string, args: Record<string, unknown>) => {
          calls.push({ fn, args });
          return Promise.resolve(next);
        },
      };
    },
  }),
}));

import {
  DriveStoreError,
  createSupabaseDriveConnectionStore,
  createSupabasePersonalDriveStore,
  getOwnerDriveSummary,
} from './ops-drive';

const U = '00000000-0000-4000-8000-000000000001';
const C = '60000000-0000-4000-8000-000000000001';
const ownerRow = {
  id: C,
  account_label: 'Drive',
  root_folder_drive_id: 'ROOT-ID',
  scopes: ['https://www.googleapis.com/auth/drive.file'],
  refresh_token_ciphertext: 'CT',
  key_id: 'k1',
  status: 'active',
  connected_by: U,
  connected_at: '2026-12-14T10:00:00+00:00',
  revoked_at: null,
};

beforeEach(() => {
  calls.length = 0;
  next = { data: null, error: null };
});

describe('owner connection store', () => {
  it('maps the live row and normalises timestamps', async () => {
    next = { data: ownerRow, error: null };
    const rec = await createSupabaseDriveConnectionStore().getActive();
    expect(calls).toEqual([{ fn: 'drive_get_connection', args: {} }]);
    expect(rec).toMatchObject({
      id: C,
      status: 'active',
      refreshTokenCiphertext: 'CT',
      connectedBy: U,
      connectedAt: '2026-12-14T10:00:00.000Z',
      revokedAt: null,
    });
  });

  it('returns null when there is no live connection', async () => {
    expect(await createSupabaseDriveConnectionStore().getActive()).toBeNull();
  });

  it('a row without ciphertext fails closed as an empty string (decrypt will reject it)', async () => {
    next = { data: { ...ownerRow, status: 'error', refresh_token_ciphertext: null }, error: null };
    expect((await createSupabaseDriveConnectionStore().getActive())?.refreshTokenCiphertext).toBe(
      '',
    );
  });

  it('saveActive sends the snake_case payload; setStatus passes id, status and instant', async () => {
    const store = createSupabaseDriveConnectionStore();
    await store.saveActive({
      id: C,
      provider: 'google_drive',
      accountLabel: 'Drive',
      rootFolderDriveId: 'ROOT-ID',
      scopes: ['s'],
      refreshTokenCiphertext: 'CT',
      keyId: 'k1',
      status: 'active',
      connectedBy: U as never,
      connectedAt: '2026-12-14T10:00:00.000Z',
      revokedAt: null,
    });
    await store.setStatus(C, 'revoked', '2026-12-14T11:00:00.000Z');
    expect(calls[0]).toEqual({
      fn: 'drive_save_connection',
      args: {
        p: {
          id: C,
          account_label: 'Drive',
          root_folder_drive_id: 'ROOT-ID',
          scopes: ['s'],
          refresh_token_ciphertext: 'CT',
          key_id: 'k1',
          connected_by: U,
          connected_at: '2026-12-14T10:00:00.000Z',
        },
      },
    });
    expect(calls[1]).toEqual({
      fn: 'drive_set_connection_status',
      args: { p_id: C, p_status: 'revoked', p_at: '2026-12-14T11:00:00.000Z' },
    });
  });

  it('rejects a malformed row instead of guessing', async () => {
    next = { data: { id: 'not-a-uuid' }, error: null };
    await expect(createSupabaseDriveConnectionStore().getActive()).rejects.toThrow();
  });

  it('error mapping: only the function name and SQLSTATE, never row data', async () => {
    next = {
      data: { secret: 'RT-secret', refresh_token_ciphertext: 'CT' },
      error: { code: '22023' },
    };
    const failure = await createSupabaseDriveConnectionStore()
      .setStatus(C, 'revoked', '2026-12-14T11:00:00.000Z')
      .catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(DriveStoreError);
    expect((failure as DriveStoreError).message).toBe(
      'drive store call failed: drive_set_connection_status (22023)',
    );
    expect((failure as DriveStoreError).message).not.toContain('CT');
  });
});

describe('personal drive store', () => {
  const row = {
    user_id: U,
    account_label: 'me@example.test',
    root_folder_drive_id: null,
    scopes: ['s'],
    refresh_token_ciphertext: 'PCT',
    key_id: 'k1',
    status: 'active',
    connected_at: '2026-12-14T10:00:00+00:00',
    revoked_at: null,
  };

  it('get scopes the call to the user id and maps the row', async () => {
    next = { data: row, error: null };
    const rec = await createSupabasePersonalDriveStore().get(U as never);
    expect(calls).toEqual([{ fn: 'personal_drive_get', args: { p_user: U } }]);
    expect(rec).toMatchObject({
      userId: U,
      accountLabel: 'me@example.test',
      refreshTokenCiphertext: 'PCT',
      status: 'active',
      rootFolderDriveId: null,
    });
  });

  it('a revoked row maps with a null token', async () => {
    next = {
      data: {
        ...row,
        status: 'revoked',
        refresh_token_ciphertext: null,
        revoked_at: '2026-12-14T12:00:00+00:00',
      },
      error: null,
    };
    const rec = await createSupabasePersonalDriveStore().get(U as never);
    expect(rec?.refreshTokenCiphertext).toBeNull();
    expect(rec?.revokedAt).toBe('2026-12-14T12:00:00.000Z');
  });

  it('save / setStatus call the matching ops functions', async () => {
    const store = createSupabasePersonalDriveStore();
    await store.save({
      userId: U as never,
      accountLabel: 'x',
      rootFolderDriveId: null,
      scopes: ['s'],
      refreshTokenCiphertext: 'PCT',
      keyId: 'k1',
      status: 'active',
      connectedAt: '2026-12-14T10:00:00.000Z',
      revokedAt: null,
    });
    await store.setStatus(U as never, 'error', '2026-12-14T11:00:00.000Z');
    expect(calls.map((c) => c.fn)).toEqual(['personal_drive_save', 'personal_drive_set_status']);
    expect(calls[1]?.args).toEqual({
      p_user: U,
      p_status: 'error',
      p_at: '2026-12-14T11:00:00.000Z',
    });
  });
});

describe('owner summary', () => {
  it('maps the status-only view', async () => {
    next = {
      data: { status: 'active', account_label: 'Drive', connected_at: '2026-12-14T10:00:00+00:00' },
      error: null,
    };
    expect(await getOwnerDriveSummary()).toEqual({
      status: 'active',
      accountLabel: 'Drive',
      connectedAt: '2026-12-14T10:00:00.000Z',
    });
    expect(calls[0]?.fn).toBe('drive_connection_summary');
  });
  it('null when there is none', async () => {
    expect(await getOwnerDriveSummary()).toBeNull();
  });
});
