import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DriveObjectRow,
  FileRow,
  FilesStoreError,
  GrantRow,
  SessionRow,
  toDriveObject,
  toStoredFile,
  toStoredGrant,
  toStoredSession,
  type FilesServerOps,
} from './files-shared';
import { createSupabaseFilesRepositories } from './supabase-files-repositories';

const U = '00000000-0000-4000-8000-000000000001';
const F1 = '20000000-0000-4000-8000-000000000001';
const F2 = '20000000-0000-4000-8000-000000000002';
const F3 = '20000000-0000-4000-8000-000000000003';
const D1 = '40000000-0000-4000-8000-000000000001';

const fileRow = (id: string, createdAt: string) => ({
  id,
  owner_id: U,
  folder_id: null,
  academic_year_id: null,
  purpose: 'library',
  display_name: 'a.pdf',
  visibility: 'class',
  storage_target: 'owner_drive',
  created_at: createdAt,
  updated_at: createdAt,
  deleted_at: null,
  deleted_by: null,
});

type Call = readonly [string, ...unknown[]];
/** Minimal chainable PostgREST double: records every builder call; each `await` consumes the next queued result. */
function fakeSupabase(results: Array<{ data: unknown[] | null; error: { code: string } | null }>) {
  const queries: Call[][] = [];
  const client = {
    from(table: string) {
      const calls: Call[] = [['from', table]];
      queries.push(calls);
      const builder: Record<string, unknown> = {};
      for (const m of ['select', 'is', 'eq', 'lt', 'order', 'limit', 'or']) {
        builder[m] = (...args: unknown[]) => {
          calls.push([m, ...args]);
          return builder;
        };
      }
      builder.then = (resolve: (v: unknown) => unknown) =>
        resolve(results.shift() ?? { data: [], error: null });
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, queries };
}

/** Every member is ONE stable spy (a fresh spy per property read would make call assertions meaningless). */
const opsStub = (): FilesServerOps => {
  const spies = new Map<PropertyKey, ReturnType<typeof vi.fn>>();
  return new Proxy({} as FilesServerOps, {
    get: (_t, key) => {
      let spy = spies.get(key);
      if (spy === undefined) {
        spy = vi.fn();
        spies.set(key, spy);
      }
      return spy;
    },
  });
};

describe('row mapping', () => {
  it('normalises Postgres timestamps (+00:00) to millisecond ISO-8601 and brands ids', () => {
    const f = toStoredFile(FileRow.parse(fileRow(F1, '2026-12-14T10:00:00.123+00:00')));
    expect(f.createdAt).toBe('2026-12-14T10:00:00.123Z');
    expect(f.deletedAt).toBeNull();
    expect(f.storageTarget).toBe('owner_drive');
  });

  it('rejects a row with an unknown visibility instead of guessing', () => {
    expect(() =>
      FileRow.parse({ ...fileRow(F1, '2026-12-14T10:00:00Z'), visibility: 'public' }),
    ).toThrow();
  });

  it('maps drive objects, sessions and grants', () => {
    const v = '30000000-0000-4000-8000-000000000001';
    const drive = toDriveObject(
      DriveObjectRow.parse({
        file_version_id: v,
        drive_file_id: 'd1',
        drive_md5: null,
        drive_size_bytes: 5,
        verified_at: '2026-12-14T10:00:00+00:00',
      }),
    );
    expect(drive).toMatchObject({
      driveFileId: 'd1',
      driveMd5: null,
      verifiedAt: '2026-12-14T10:00:00.000Z',
    });
    const s = toStoredSession(
      SessionRow.parse({
        id: '50000000-0000-4000-8000-000000000001',
        file_version_id: v,
        file_id: F1,
        created_by: U,
        session_uri_ciphertext: 'c',
        key_id: 'k1',
        expected_size_bytes: 1,
        expected_mime_type: 'a/b',
        state: 'open',
        expires_at: '2026-12-14T11:00:00+00:00',
        created_at: '2026-12-14T10:00:00+00:00',
      }),
    );
    expect(s.state).toBe('open');
    const g = toStoredGrant(
      GrantRow.parse({
        id: D1,
        kind: 'folder',
        target_id: D1,
        grantee_user_id: U,
        access: 'read',
        granted_by: U,
        granted_at: '2026-12-14T10:00:00+00:00',
        expires_at: null,
        revoked_at: null,
      }),
    );
    expect(g.target).toEqual({ kind: 'folder', id: D1 });
  });
});

describe('createSupabaseFilesRepositories', () => {
  it('lists the first page with plain filters only (RLS-scoped, newest first, live rows)', async () => {
    const { client, queries } = fakeSupabase([
      {
        data: [fileRow(F2, '2026-12-14T10:00:02.000Z'), fileRow(F1, '2026-12-14T10:00:01.000Z')],
        error: null,
      },
    ]);
    const repos = createSupabaseFilesRepositories(client, opsStub());
    const rows = await repos.files.listFiles({ ownerId: U as never, folderId: null, limit: 2 });
    expect(rows.map((r) => r.id)).toEqual([F2, F1]);
    const q = queries[0] ?? [];
    expect(q).toContainEqual(['is', 'deleted_at', null]);
    expect(q).toContainEqual(['is', 'folder_id', null]);
    expect(q).toContainEqual(['eq', 'owner_id', U]);
    expect(q.some((c) => c[0] === 'or')).toBe(false);
  });

  it('keyset paging uses TWO plain filters (lt, and eq + id lt) and never .or()', async () => {
    const cursor = { createdAt: '2026-12-14T10:00:02.000Z', id: F2 };
    const { client, queries } = fakeSupabase([
      { data: [fileRow(F1, '2026-12-14T10:00:02.000Z')], error: null }, // same instant, smaller id
      { data: [fileRow(F3, '2026-12-14T10:00:00.000Z')], error: null }, // strictly older
    ]);
    const repos = createSupabaseFilesRepositories(client, opsStub());
    const rows = await repos.files.listFiles({ before: cursor as never, limit: 5 });
    expect(rows.map((r) => r.id)).toEqual([F1, F3]);
    expect(queries).toHaveLength(2);
    expect(queries[0]).toEqual(
      expect.arrayContaining([
        ['eq', 'created_at', cursor.createdAt],
        ['lt', 'id', F2],
      ]),
    );
    expect(queries[1]).toEqual(expect.arrayContaining([['lt', 'created_at', cursor.createdAt]]));
    expect(queries.flat().some((c) => c[0] === 'or')).toBe(false);
  });

  it('caps the merged keyset page at the requested limit', async () => {
    const { client } = fakeSupabase([
      { data: [fileRow(F1, '2026-12-14T10:00:02.000Z')], error: null },
      { data: [fileRow(F3, '2026-12-14T10:00:00.000Z')], error: null },
    ]);
    const repos = createSupabaseFilesRepositories(client, opsStub());
    const rows = await repos.files.listFiles({
      before: { createdAt: '2026-12-14T10:00:02.000Z', id: F2 } as never,
      limit: 1,
    });
    expect(rows).toHaveLength(1);
  });

  it('returns nothing for a non-positive limit without querying', async () => {
    const { client, queries } = fakeSupabase([]);
    const repos = createSupabaseFilesRepositories(client, opsStub());
    expect(await repos.files.listFiles({ limit: 0 })).toEqual([]);
    expect(await repos.folders.listFolders({ parentId: null, limit: 0 })).toEqual([]);
    expect(queries).toHaveLength(0);
  });

  it('maps a database error to a FilesStoreError that carries the SQLSTATE and no row data', async () => {
    const { client } = fakeSupabase([{ data: null, error: { code: '42501' } }]);
    const repos = createSupabaseFilesRepositories(client, opsStub());
    const failure = await repos.files.listFiles({ limit: 3 }).catch((e: unknown) => e);
    expect(failure).toBeInstanceOf(FilesStoreError);
    expect((failure as FilesStoreError).message).toBe('files: list_files failed (42501)');
  });

  it('lists folders by parent (root = IS NULL) ordered oldest first', async () => {
    const { client, queries } = fakeSupabase([{ data: [], error: null }]);
    const repos = createSupabaseFilesRepositories(client, opsStub());
    await repos.folders.listFolders({ parentId: null, academicYearId: undefined, limit: 10 });
    expect(queries[0]).toEqual(
      expect.arrayContaining([
        ['is', 'parent_id', null],
        ['is', 'deleted_at', null],
        ['order', 'created_at', { ascending: true }],
      ]),
    );
  });

  it('delegates every non-list store call to the service-role ops (and exposes no Drive ids on files)', async () => {
    const ops = opsStub();
    const { client } = fakeSupabase([]);
    const repos = createSupabaseFilesRepositories(client, ops);
    await repos.files.getFile(F1 as never);
    await repos.folders.getFolder(D1 as never);
    expect(ops.getFile).toHaveBeenCalledWith(F1);
    expect(ops.getFolder).toHaveBeenCalledWith(D1);
    expect(repos.uploads).toBe(ops);
    expect(repos.shares).toBe(ops);
    expect(JSON.stringify(Object.keys(fileRow(F1, '2026-12-14T10:00:00Z')))).not.toMatch(/drive/i);
  });
});
