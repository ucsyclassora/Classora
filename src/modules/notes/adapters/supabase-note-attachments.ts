import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { NoteAttachmentRecord, NoteAttachmentStore } from '../ports';
import type { DbResponse } from './supabase-note-repository';

const COLUMNS = 'id,note_id,academic_year_id,file_id,attached_by,attached_at';
const uuid = z.string().uuid();
const Row = z.object({
  id: uuid,
  note_id: uuid,
  academic_year_id: uuid,
  file_id: uuid,
  attached_by: uuid,
  attached_at: z.string().transform((v) => new Date(v).toISOString()),
});

export function toAttachmentRecord(row: unknown): NoteAttachmentRecord {
  const r = Row.parse(row);
  return {
    id: r.id,
    noteId: r.note_id,
    academicYearId: r.academic_year_id,
    fileId: r.file_id,
    attachedBy: r.attached_by,
    attachedAt: r.attached_at,
  } as NoteAttachmentRecord;
}

const rows = (res: DbResponse): unknown[] => {
  if (res.error !== null || !Array.isArray(res.data))
    throw new Error('notes: attachment read failed');
  return res.data as unknown[];
};

/** User-scoped client: RLS + the 0019/0022 triggers enforce ownership, limit and the private-file rule. */
export function createSupabaseNoteAttachmentStore(db: SupabaseClient): NoteAttachmentStore {
  return {
    async listActive(noteId) {
      const res = await db
        .from('note_attachments')
        .select(COLUMNS)
        .eq('note_id', noteId)
        .is('removed_at', null)
        .order('attached_at', { ascending: true })
        .limit(10);
      return rows(res as DbResponse).map(toAttachmentRecord);
    },

    async findActive(id) {
      const res = await db
        .from('note_attachments')
        .select(COLUMNS)
        .eq('id', id)
        .is('removed_at', null)
        .limit(1);
      const [row] = rows(res);
      return row === undefined ? null : toAttachmentRecord(row);
    },

    async insert(input) {
      const res = await db.from('note_attachments').insert({
        note_id: input.noteId,
        academic_year_id: input.academicYearId,
        file_id: input.fileId,
      });
      if (res.error === null) return 'ok';
      if (res.error.code === '23505') return 'duplicate';
      if (res.error.code === '23514' || res.error.code === '23503') return 'rejected';
      throw new Error('notes: attachment insert failed');
    },

    async remove(id) {
      const res = await db
        .from('note_attachments')
        .update({ removed_at: new Date().toISOString() })
        .eq('id', id)
        .is('removed_at', null)
        .select('id');
      return rows(res).length === 1;
    },
  };
}
