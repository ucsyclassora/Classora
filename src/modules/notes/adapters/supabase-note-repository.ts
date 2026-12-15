import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  appError,
  err,
  ok,
  type AcademicYearId,
  type NoteId,
  type PageQuery,
  type SubjectId,
  type UserId,
} from '@/shared/contracts';
import type { NoteRecord, NoteRepository } from '../ports';

/**
 * Notes persistence on the CALLER'S user-scoped client only (never service role): RLS (migration 0019) is the authority.
 * Faults throw; `withApi` turns that into a generic INTERNAL so no SQL reaches a client.
 */
export interface DbResponse {
  readonly data: unknown;
  readonly error: { message: string; code?: string | undefined } | null;
}

/** The part of a PostgREST filter builder used here. */
export interface NoteQuery extends PromiseLike<DbResponse> {
  eq(column: string, value: unknown): NoteQuery;
  is(column: string, value: unknown): NoteQuery;
  lt(column: string, value: unknown): NoteQuery;
  order(column: string, options: { ascending: boolean }): NoteQuery;
  limit(count: number): NoteQuery;
}

const COLUMNS =
  'id,owner_id,academic_year_id,subject_id,title,body,visibility,created_at,updated_at,deleted_at';
const uuid = z.string().uuid();
const instant = z.string().transform((v) => new Date(v).toISOString());

const Row = z.object({
  id: uuid,
  owner_id: uuid,
  academic_year_id: uuid,
  subject_id: uuid.nullable(),
  title: z.string(),
  body: z.string(),
  visibility: z.enum(['private', 'shared', 'class']),
  created_at: instant,
  updated_at: instant,
  deleted_at: instant.nullable(),
  note_shares: z.array(z.object({ user_id: uuid })).default([]),
});

export function toNoteRecord(row: unknown): NoteRecord {
  const r = Row.parse(row);
  return {
    note: {
      id: r.id as NoteId,
      ownerId: r.owner_id as UserId,
      academicYearId: r.academic_year_id as AcademicYearId,
      subjectId: r.subject_id as SubjectId | null,
      title: r.title,
      body: r.body,
      visibility: r.visibility,
      sharedWith: r.note_shares.map((s) => s.user_id as UserId),
    },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
}

const rows = (res: DbResponse, what: string): unknown[] => {
  if (res.error !== null || !Array.isArray(res.data)) throw new Error(`notes: ${what} failed`);
  return res.data as unknown[];
};

const Cursor = z.object({ k: z.string().datetime({ offset: true }), i: uuid });
const encode = (k: string, i: string): string => btoa(JSON.stringify({ k, i }));
export function decodeNoteCursor(
  cursor: string | undefined,
): z.infer<typeof Cursor> | null | 'invalid' {
  if (cursor === undefined) return null;
  try {
    const parsed = Cursor.safeParse(JSON.parse(atob(cursor)));
    return parsed.success ? parsed.data : 'invalid';
  } catch {
    return 'invalid';
  }
}

export function createSupabaseNoteRepository(db: SupabaseClient): NoteRepository {
  return {
    async insert(record) {
      const n = record.note;
      const res = await db.from('notes').insert({
        id: n.id,
        academic_year_id: n.academicYearId,
        subject_id: n.subjectId,
        title: n.title,
        body: n.body,
        visibility: n.visibility,
      });
      if (res.error !== null) throw new Error('notes: insert failed');
    },

    async findById(id) {
      const res = await db
        .from('notes')
        .select(`${COLUMNS},note_shares(user_id)`)
        .eq('id', id)
        .limit(1);
      const [row] = rows(res, 'read');
      return row === undefined ? null : toNoteRecord(row);
    },

    /** Row + recipient list in one transaction (`public.notes_save`, security invoker). */
    async update(record) {
      const n = record.note;
      const res = await db.rpc('notes_save', {
        p_id: n.id,
        p_title: n.title,
        p_body: n.body,
        p_visibility: n.visibility,
        p_delete: record.deletedAt !== null,
        p_shared_with: [...n.sharedWith],
      });
      if (res.error !== null || res.data !== true) throw new Error('notes: update failed');
    },

    async list(filter, page: PageQuery) {
      const position = decodeNoteCursor(page.cursor);
      if (position === 'invalid') {
        return err(
          appError('VALIDATION_FAILED', 'validation.failed', {
            details: [{ path: 'cursor', issue: 'invalid_cursor' }],
          }),
        );
      }
      const { scope } = filter;
      const build = (): NoteQuery => {
        // 'shared' needs an inner join on the caller's own share row; the other scopes only embed what RLS shows.
        const select =
          scope.kind === 'shared'
            ? `${COLUMNS},note_shares!inner(user_id)`
            : `${COLUMNS},note_shares(user_id)`;
        let q = db.from('notes').select(select) as unknown as NoteQuery;
        q = q.eq('academic_year_id', filter.academicYearId).is('deleted_at', null);
        if (filter.subjectId !== undefined) q = q.eq('subject_id', filter.subjectId);
        if (scope.kind === 'mine') return q.eq('owner_id', scope.ownerId);
        if (scope.kind === 'shared')
          return q.eq('visibility', 'shared').eq('note_shares.user_id', scope.recipientId);
        return q.eq('visibility', 'class');
      };
      const want = page.limit + 1;
      const newest = (q: NoteQuery) =>
        q.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(want);
      let found: unknown[];
      if (position === null) {
        found = rows(await newest(build()), 'list');
      } else {
        // Keyset as TWO plain filters (same instant + smaller id, then older instants), never `.or()` with timestamps.
        const [same, older] = await Promise.all([
          newest(build().eq('created_at', position.k).lt('id', position.i)),
          newest(build().lt('created_at', position.k)),
        ]);
        found = [...rows(same, 'list'), ...rows(older, 'list')].slice(0, want);
      }
      const items = found.slice(0, page.limit).map(toNoteRecord);
      const last = items[items.length - 1];
      return ok({
        items,
        nextCursor:
          found.length > page.limit && last !== undefined
            ? encode(last.createdAt, last.note.id)
            : null,
      });
    },
  };
}
