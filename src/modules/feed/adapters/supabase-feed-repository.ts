import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';
import { mapDbError } from '@/platform/supabase';
import type { AnnouncementEntity } from '../domain';
import type {
  AnnouncementListQuery,
  AnnouncementPatch,
  FeedRepository,
  NewAnnouncement,
  NotepadRow,
} from '../ports';

const iso = (v: string): string => new Date(v).toISOString();
const internal = (): AppError => appError('INTERNAL', 'error.internal');
const dbErr = (e: { message: string; code?: string | undefined }): AppError => mapDbError(e);

const COLUMNS =
  'id,academic_year_id,author_id,title,body,audience,subject_id,tags,pinned,publish_at,expires_at,created_at,updated_at';
const AnnouncementRow = z.object({
  id: z.string().uuid(),
  academic_year_id: z.string().uuid(),
  author_id: z.string().uuid(),
  title: z.string(),
  body: z.string(),
  audience: z.enum(['class', 'subject']),
  subject_id: z.string().uuid().nullable(),
  tags: z.array(z.string()),
  pinned: z.boolean(),
  publish_at: z.string(),
  expires_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
type AnnouncementRow = z.infer<typeof AnnouncementRow>;

const toEntity = (r: AnnouncementRow): AnnouncementEntity => ({
  id: r.id,
  academicYearId: r.academic_year_id,
  authorId: r.author_id,
  title: r.title,
  body: r.body,
  audience: r.audience,
  subjectId: r.subject_id,
  tags: r.tags,
  pinned: r.pinned,
  publishAt: iso(r.publish_at),
  expiresAt: r.expires_at === null ? null : iso(r.expires_at),
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
  publishAtRaw: r.publish_at,
});

const NotepadDbRow = z.object({
  content: z.string(),
  version: z.number().int(),
  updated_at: z.string(),
});
const toNotepad = (r: z.infer<typeof NotepadDbRow>): NotepadRow => ({
  content: r.content,
  version: r.version,
  updatedAt: iso(r.updated_at),
});
const SummaryRow = z.object({ id: z.string().uuid(), display_name: z.string() });

type DbResult = PromiseLike<{
  data: unknown;
  error: { message: string; code?: string | undefined } | null;
}>;

/** Feed persistence on the caller's user-scoped client: RLS is the authority for every read and write. */
export function createSupabaseFeedRepository(supabase: SupabaseClient): FeedRepository {
  async function one(run: DbResult): Promise<Result<AnnouncementEntity | null, AppError>> {
    const { data, error } = await run;
    if (error !== null) return err(dbErr(error));
    if (!Array.isArray(data) || data.length === 0) return ok(null);
    const row = AnnouncementRow.safeParse(data[0]);
    return row.success ? ok(toEntity(row.data)) : err(internal());
  }

  return {
    async activeYearId() {
      const { data, error } = await supabase
        .from('academic_years')
        .select('id')
        .eq('status', 'active')
        .limit(1);
      if (error !== null) return err(dbErr(error));
      const row = z.array(z.object({ id: z.string().uuid() })).safeParse(data);
      if (!row.success) return err(internal());
      return ok(row.data[0]?.id ?? null);
    },

    async listAnnouncements(query: AnnouncementListQuery) {
      let q = supabase
        .from('announcements')
        .select(COLUMNS)
        .eq('academic_year_id', query.yearId)
        .order('pinned', { ascending: false })
        .order('publish_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(query.limit + 1);
      if (query.liveAt !== null) {
        q = q
          .lte('publish_at', query.liveAt)
          .or(`expires_at.is.null,expires_at.gt.${query.liveAt}`);
      }
      if (query.after !== null) {
        const { pinned, publishAtRaw: t, id } = query.after;
        // Keyset over (pinned desc, publish_at desc, id desc). Values are validated (boolean / uuid / ISO characters only).
        q = q.or(
          `pinned.lt.${String(pinned)},and(pinned.eq.${String(pinned)},publish_at.lt.${t}),and(pinned.eq.${String(pinned)},publish_at.eq.${t},id.lt.${id})`,
        );
      }
      const { data, error } = await q;
      if (error !== null) return err(dbErr(error));
      const rows = z.array(AnnouncementRow).safeParse(data);
      if (!rows.success) return err(internal());
      return ok({
        items: rows.data.slice(0, query.limit).map(toEntity),
        hasMore: rows.data.length > query.limit,
      });
    },

    getAnnouncement: (id) =>
      one(supabase.from('announcements').select(COLUMNS).eq('id', id).limit(1)),

    async createAnnouncement(input: NewAnnouncement) {
      const row: Record<string, unknown> = {
        academic_year_id: input.academicYearId,
        author_id: input.authorId,
        title: input.title,
        body: input.body,
        audience: input.audience,
        subject_id: input.subjectId,
        tags: input.tags,
        pinned: input.pinned,
        expires_at: input.expiresAt,
      };
      if (input.publishAt !== null) row.publish_at = input.publishAt;
      const created = await one(supabase.from('announcements').insert(row).select(COLUMNS));
      if (!created.ok) return created;
      return created.value === null ? err(internal()) : ok(created.value);
    },

    updateAnnouncement(id: string, patch: AnnouncementPatch) {
      const columns: Record<string, unknown> = {};
      if (patch.title !== undefined) columns.title = patch.title;
      if (patch.body !== undefined) columns.body = patch.body;
      if (patch.audience !== undefined) columns.audience = patch.audience;
      if (patch.subjectId !== undefined) columns.subject_id = patch.subjectId;
      if (patch.tags !== undefined) columns.tags = patch.tags;
      if (patch.pinned !== undefined) columns.pinned = patch.pinned;
      if (patch.publishAt !== undefined) columns.publish_at = patch.publishAt;
      if (patch.expiresAt !== undefined) columns.expires_at = patch.expiresAt;
      return one(supabase.from('announcements').update(columns).eq('id', id).select(COLUMNS));
    },

    async deleteAnnouncement(id: string) {
      const { data, error } = await supabase
        .from('announcements')
        .delete()
        .eq('id', id)
        .select('id');
      if (error !== null) return err(dbErr(error));
      return ok(Array.isArray(data) && data.length > 0);
    },

    async authorNames(ids: readonly string[]) {
      const names = new Map<string, string>();
      for (let i = 0; i < ids.length; i += 200) {
        // get_profile_summaries: safe fields only, anonymised accounts read 'Former member'.
        const res = await supabase.rpc('get_profile_summaries', { p_ids: ids.slice(i, i + 200) });
        if (res.error !== null) return err(dbErr(res.error));
        const rows = z.array(SummaryRow).safeParse(res.data as unknown);
        if (!rows.success) return err(internal());
        for (const r of rows.data) names.set(r.id, r.display_name);
      }
      return ok(names);
    },

    async getNotepad(userId: string) {
      const { data, error } = await supabase
        .from('personal_notepads')
        .select('content,version,updated_at')
        .eq('user_id', userId)
        .limit(1);
      if (error !== null) return err(dbErr(error));
      if (!Array.isArray(data) || data.length === 0) return ok(null);
      const row = NotepadDbRow.safeParse(data[0]);
      return row.success ? ok(toNotepad(row.data)) : err(internal());
    },

    async saveNotepad(userId: string, content: string, expectedVersion: number) {
      const run =
        expectedVersion === 0
          ? supabase
              .from('personal_notepads')
              .insert({ user_id: userId, content })
              .select('content,version,updated_at')
          : supabase
              .from('personal_notepads')
              .update({ content })
              .eq('user_id', userId)
              .eq('version', expectedVersion)
              .select('content,version,updated_at');
      const { data, error } = await run;
      // 23505: a first save raced another tab/device that already created the row => stale write.
      if (error !== null) return error.code === '23505' ? ok(null) : err(dbErr(error));
      if (!Array.isArray(data) || data.length === 0) return ok(null);
      const row = NotepadDbRow.safeParse(data[0]);
      return row.success ? ok(toNotepad(row.data)) : err(internal());
    },
  };
}
