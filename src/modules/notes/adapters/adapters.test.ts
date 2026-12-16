import { describe, expect, it } from 'vitest';
import type {
  NoteId,
  UserId,
  FileId,
  AcademicYearId,
  AttachmentId,
  ClassroomPort,
} from '@/shared/contracts';
import { createShareDirectory } from '../server';
import { createNotesServerOps } from './ops-notes';
import { createSupabaseNoteAttachmentStore } from './supabase-note-attachments';
import {
  createSupabaseNoteRepository,
  decodeNoteCursor,
  toNoteRecord,
} from './supabase-note-repository';

type Response = { data: unknown; error: { message: string; code?: string } | null };
const OK: Response = { data: [], error: null };

/** Records every builder call; a queue per key lets successive queries answer differently. */
function fakeClient(responses: Record<string, Response | Response[]> = {}) {
  const log: { table: string; calls: [string, unknown[]][] }[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const answer = (key: string): Response => {
    const r = responses[key];
    return Array.isArray(r) ? (r.shift() ?? OK) : (r ?? OK);
  };
  const rpc = (fn: string, args: Record<string, unknown>) => {
    rpcs.push({ fn, args });
    return Promise.resolve(answer(`rpc:${fn}`));
  };
  const client = {
    from(table: string) {
      const entry = { table, calls: [] as [string, unknown[]][] };
      log.push(entry);
      const b: unknown = new Proxy(
        {},
        {
          get(_t, prop) {
            if (prop === 'then')
              return (resolve: (r: Response) => unknown) => resolve(answer(table));
            return (...args: unknown[]) => {
              entry.calls.push([String(prop), args]);
              return b;
            };
          },
        },
      );
      return b;
    },
    rpc,
    schema: () => ({ rpc }),
  };
  return { client: client as never, log, rpcs };
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const year = id(100) as AcademicYearId;
const row = (n: number, extra: Record<string, unknown> = {}) => ({
  id: id(n),
  owner_id: id(1),
  academic_year_id: year,
  subject_id: null,
  title: `N${n}`,
  body: '',
  visibility: 'shared',
  created_at: '2026-12-01T10:00:00.123+00:00',
  updated_at: '2026-12-01T10:00:00.123+00:00',
  deleted_at: null,
  note_shares: [{ user_id: id(2) }],
  ...extra,
});

describe('note repository', () => {
  it('maps rows, recipients and timestamps', () => {
    const r = toNoteRecord(row(5));
    expect(r.note.sharedWith).toEqual([id(2)]);
    expect(r.createdAt).toBe('2026-12-01T10:00:00.123Z');
  });

  it('pages with two plain keyset filters, never .or()', async () => {
    const f = fakeClient({ notes: [{ data: [row(5), row(4), row(3)], error: null }] });
    const repo = createSupabaseNoteRepository(f.client);
    const filter = {
      academicYearId: year,
      scope: { kind: 'mine', ownerId: id(1) as UserId },
    } as const;
    const first = await repo.list(filter, { limit: 2 });
    if (!first.ok) throw new Error('expected ok');
    expect(first.value.items.map((i) => i.note.title)).toEqual(['N5', 'N4']);
    expect(decodeNoteCursor(first.value.nextCursor ?? undefined)).toEqual({
      k: '2026-12-01T10:00:00.123Z',
      i: id(4),
    });

    f.log.length = 0;
    await repo.list(filter, { limit: 2, cursor: first.value.nextCursor ?? '' });
    const calls = f.log.map((l) => l.calls.map(([m, a]) => `${m}:${String(a[0])}`));
    expect(calls[0]).toContain('eq:created_at');
    expect(calls[0]).toContain('lt:id');
    expect(calls[1]).toContain('lt:created_at');
    expect(calls.flat().some((c) => c.startsWith('or:'))).toBe(false);
  });

  it('shared scope joins on the caller own share row', async () => {
    const f = fakeClient();
    await createSupabaseNoteRepository(f.client).list(
      { academicYearId: year, scope: { kind: 'shared', recipientId: id(2) as UserId } },
      { limit: 10 },
    );
    const calls = f.log[0]?.calls ?? [];
    expect(String(calls[0]?.[1][0])).toContain('note_shares!inner');
    expect(calls).toContainEqual(['eq', ['note_shares.user_id', id(2)]]);
  });

  it('rejects a forged cursor before querying', async () => {
    const f = fakeClient();
    const r = await createSupabaseNoteRepository(f.client).list(
      { academicYearId: year, scope: { kind: 'class' } },
      { limit: 10, cursor: 'bm90LWpzb24=' },
    );
    expect(r.ok).toBe(false);
    expect(f.log).toHaveLength(0);
  });

  it('saves row and recipients through one rpc and fails when the database refuses', async () => {
    const f = fakeClient({
      'rpc:notes_save': [
        { data: true, error: null },
        { data: false, error: null },
      ],
    });
    const repo = createSupabaseNoteRepository(f.client);
    const record = { ...toNoteRecord(row(5)), deletedAt: '2026-12-02T00:00:00.000Z' };
    await repo.update(record);
    expect(f.rpcs[0]).toEqual({
      fn: 'notes_save',
      args: {
        p_id: id(5),
        p_title: 'N5',
        p_body: '',
        p_visibility: 'shared',
        p_delete: true,
        p_shared_with: [id(2)],
      },
    });
    await expect(repo.update(record)).rejects.toThrow('notes: update failed');
  });

  it('never leaks a database message', async () => {
    const f = fakeClient({ notes: { data: null, error: { message: 'relation secret_table' } } });
    await expect(createSupabaseNoteRepository(f.client).findById(id(1) as NoteId)).rejects.toThrow(
      /^notes: read failed$/,
    );
  });
});

describe('note attachment store', () => {
  const input = { noteId: id(5) as NoteId, academicYearId: year, fileId: id(9) as FileId };
  it('maps insert outcomes', async () => {
    const answers: [Response, string][] = [
      [{ data: null, error: null }, 'ok'],
      [{ data: null, error: { message: 'x', code: '23505' } }, 'duplicate'],
      [{ data: null, error: { message: 'x', code: '23514' } }, 'rejected'],
    ];
    for (const [response, expected] of answers) {
      const f = fakeClient({ note_attachments: response });
      expect(await createSupabaseNoteAttachmentStore(f.client).insert(input)).toBe(expected);
    }
    const f = fakeClient({
      note_attachments: { data: null, error: { message: 'x', code: '42501' } },
    });
    await expect(createSupabaseNoteAttachmentStore(f.client).insert(input)).rejects.toThrow();
  });

  it('remove reports whether a row changed', async () => {
    const f = fakeClient({ note_attachments: [{ data: [{ id: id(1) }], error: null }, OK] });
    const store = createSupabaseNoteAttachmentStore(f.client);
    expect(await store.remove(id(1) as AttachmentId)).toBe(true);
    expect(await store.remove(id(1) as AttachmentId)).toBe(false);
  });
});

describe('ops + directory', () => {
  it('reference check is true only on a literal true', async () => {
    const f = fakeClient({
      'rpc:notes_file_readable': [
        { data: true, error: null },
        { data: null, error: null },
      ],
    });
    const ops = createNotesServerOps(() => f.client);
    expect(await ops.canReadFile(id(1) as UserId, id(9) as FileId)).toBe(true);
    expect(await ops.canReadFile(id(1) as UserId, id(9) as FileId)).toBe(false);
  });

  it('answers membership of OTHER users from the candidates rpc, once per year', async () => {
    const f = fakeClient({
      'rpc:notes_share_candidates': { data: [{ id: id(2), display_name: 'B' }], error: null },
    });
    const base = { isCurrentMember: () => Promise.resolve(false) } as unknown as ClassroomPort;
    const { classroom, directory } = createShareDirectory(f.client, base);
    expect(await classroom.isCurrentMember(id(2) as UserId, year)).toBe(true);
    expect(await classroom.isCurrentMember(id(3) as UserId, year)).toBe(false);
    expect(await directory.listMembers(year)).toEqual([{ id: id(2), label: 'B' }]);
    expect(f.rpcs).toHaveLength(1);
  });
});
