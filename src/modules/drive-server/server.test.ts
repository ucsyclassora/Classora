import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let env: Record<string, string | undefined> = {};
let rpcResult: { data: unknown; error: { code: string } | null } = { data: null, error: null };
const rpcCalls: string[] = [];

vi.mock('@/platform/config/server', () => ({ getServerEnv: () => env }));
vi.mock('@/platform/config/public', () => ({
  getPublicEnv: () => ({ NEXT_PUBLIC_APP_URL: 'https://app.example.test' }),
}));
vi.mock('@/platform/authz/server', () => ({
  getAuthorizationService: () => Promise.reject(new Error('not used')),
}));
vi.mock('@/platform/audit/server', () => ({
  getAuditService: () => ({ record: () => Promise.resolve() }),
}));
vi.mock('@/platform/supabase/server', () => ({
  createServerSupabaseClient: () => Promise.reject(new Error('not used')),
}));
vi.mock('@/modules/classroom', () => ({
  getClassroomPort: () => Promise.reject(new Error('not used')),
}));
vi.mock('@/platform/supabase/service-client', () => ({
  getServiceClient: () => ({
    schema: () => ({
      rpc: (fn: string) => {
        rpcCalls.push(fn);
        return Promise.resolve(rpcResult);
      },
    }),
  }),
}));

import { getDriveGateway, getDriveRuntimeConfig } from './server';

const GOOGLE = {
  GOOGLE_CLIENT_ID: 'cid',
  GOOGLE_CLIENT_SECRET: 'CLIENT-SECRET',
  GOOGLE_REDIRECT_URI: 'https://app.example.test/api/v1/drive/connect/callback',
  GOOGLE_DRIVE_ROOT_FOLDER_ID: 'ROOT',
  GOOGLE_TOKEN_ENCRYPTION_KEY: 'k'.repeat(40),
};
const session = { objectName: 'o', mimeType: 'application/pdf', sizeBytes: 1, uploadMarker: 'm' };

beforeEach(() => {
  globalThis.__classoraDriveGateway = undefined;
  globalThis.__classoraDriveVault = undefined;
  rpcCalls.length = 0;
  rpcResult = { data: null, error: null };
});
afterEach(() => vi.restoreAllMocks());

describe('getDriveGateway', () => {
  it('stays disabled (fails closed) when every GOOGLE_* variable is empty', async () => {
    env = {};
    expect(getDriveRuntimeConfig()).toBeNull();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const gateway = await getDriveGateway();
    const r = await gateway.createResumableSession(session);
    expect(!r.ok && r.error.code).toBe('SERVICE_UNAVAILABLE');
    const s = await gateway.openStream('x');
    expect(!s.ok && s.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(rpcCalls).toEqual([]);
  });

  it.each(Object.keys(GOOGLE))('stays disabled when only %s is missing', async (missing) => {
    env = { ...GOOGLE, [missing]: undefined };
    expect(getDriveRuntimeConfig()).toBeNull();
    const r = await (await getDriveGateway()).trashObject('x');
    expect(!r.ok && r.error.code).toBe('SERVICE_UNAVAILABLE');
  });

  it('configured but no Owner connection: fails closed WITHOUT calling Google', async () => {
    env = { ...GOOGLE };
    expect(getDriveRuntimeConfig()).toMatchObject({
      rootFolderId: 'ROOT',
      appOrigin: 'https://app.example.test',
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const r = await (await getDriveGateway()).createResumableSession(session);
    expect(r.ok).toBe(false);
    expect(rpcCalls).toContain('drive_get_connection');
    expect(fetchSpy).not.toHaveBeenCalled();
    if (!r.ok) expect(JSON.stringify(r.error)).not.toMatch(/CLIENT-SECRET|ROOT/);
  });

  it('is a process singleton', async () => {
    env = {};
    expect(await getDriveGateway()).toBe(await getDriveGateway());
  });
});
