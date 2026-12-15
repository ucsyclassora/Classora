import { z } from 'zod';
import {
  AnnouncementRecord,
  CreateAnnouncementRequest,
  NOTEPAD_MAX_CHARS,
  SaveNotepadRequest,
  UpdateAnnouncementRequest,
  appError,
  err,
  ok,
  type AnnouncementFeedItem,
  type AppError,
  type AuthContext,
  type FeedItem,
  type FeedItemDetail,
  type FeedKind,
  type NotepadView,
  type Result,
} from '@/shared/contracts';
import {
  announcementTags,
  decodeCursor,
  encodeCursor,
  summarize,
  type AnnouncementEntity,
} from './domain';
import type { AnnouncementPatch, FeedRepository, NewAnnouncement } from './ports';

const MANAGE = 'announcements.manage' as const;
const NOT_FOUND = (): AppError => appError('NOT_FOUND', 'resource.not_found');
const FORBIDDEN = (): AppError => appError('FORBIDDEN', 'auth.forbidden');
const invalid = (path: string, issue: string): AppError =>
  appError('VALIDATION_FAILED', 'validation.failed', { details: [{ path, issue }] });
const zodInvalid = (issues: readonly z.ZodIssue[]): AppError =>
  appError('VALIDATION_FAILED', 'validation.failed', {
    details: issues
      .slice(0, 20)
      .map((i) => ({ path: i.path.join('.') || '(root)', issue: i.code })),
  });

export const FeedListQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().max(300).optional(),
});
export type FeedListQuery = z.infer<typeof FeedListQuery>;

/** What a notification fan-out needs to know about a freshly published announcement. Metadata only. */
export interface AnnouncementPublished {
  id: string;
  academicYearId: string;
  authorId: string;
  audience: 'class' | 'subject';
  subjectId: string | null;
  title: string;
  body: string;
}

export interface FeedServiceDeps {
  repo: FeedRepository;
  now?: () => Date;
  /**
   * Called after a successful create when `notifyMembers` is true and the announcement is already live.
   * Best-effort by design: a failure here must never undo or fail the announcement itself.
   */
  onPublished?: (announcement: AnnouncementPublished) => Promise<void>;
}

export type Page<T> = { items: T[]; nextCursor: string | null };

export function createFeedService({ repo, now = () => new Date(), onPublished }: FeedServiceDeps) {
  const canManage = (ctx: AuthContext): boolean => ctx.permissions.has(MANAGE);

  const toRecord = (a: AnnouncementEntity): AnnouncementRecord => {
    const parsed = AnnouncementRecord.parse({
      id: a.id,
      academicYearId: a.academicYearId,
      authorId: a.authorId,
      title: a.title,
      body: a.body,
      audience: a.audience,
      subjectId: a.subjectId,
      tags: a.tags,
      pinned: a.pinned,
      publishAt: a.publishAt,
      expiresAt: a.expiresAt,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    });
    return parsed;
  };

  const cursorOf = (items: AnnouncementEntity[], hasMore: boolean): string | null => {
    const last = items[items.length - 1];
    return hasMore && last !== undefined
      ? encodeCursor({ pinned: last.pinned, publishAtRaw: last.publishAtRaw, id: last.id })
      : null;
  };

  /** Audience rule shared by create and update: `subject` needs a subject, `class` must not carry one. */
  const checkAudience = (
    audience: 'class' | 'subject',
    subjectId: string | null | undefined,
  ): AppError | null => {
    if (audience === 'subject' && (subjectId === null || subjectId === undefined))
      return invalid('subjectId', 'required');
    if (audience === 'class' && subjectId !== null && subjectId !== undefined)
      return invalid('subjectId', 'not_allowed');
    return null;
  };

  return {
    /** GET /announcements — management list (everything the caller's RLS allows, newest first, pinned first). */
    async listAnnouncements(
      _ctx: AuthContext,
      query: FeedListQuery,
    ): Promise<Result<Page<AnnouncementRecord>, AppError>> {
      const year = await repo.activeYearId();
      if (!year.ok) return year;
      if (year.value === null) return ok({ items: [], nextCursor: null });
      const after = decodeCursor(query.cursor);
      if (after === null) return err(invalid('cursor', 'invalid_cursor'));
      const page = await repo.listAnnouncements({
        yearId: year.value,
        limit: query.limit,
        after: after ?? null,
        liveAt: null,
      });
      if (!page.ok) return page;
      return ok({
        items: page.value.items.map(toRecord),
        nextCursor: cursorOf(page.value.items, page.value.hasMore),
      });
    },

    async createAnnouncement(
      ctx: AuthContext,
      raw: unknown,
    ): Promise<Result<AnnouncementRecord, AppError>> {
      if (!canManage(ctx)) return err(FORBIDDEN());
      const body = CreateAnnouncementRequest.safeParse(raw);
      if (!body.success) return err(zodInvalid(body.error.issues));
      const input = body.data;
      const audienceProblem = checkAudience(input.audience, input.subjectId ?? null);
      if (audienceProblem !== null) return err(audienceProblem);
      if (
        input.publishAt !== undefined &&
        input.expiresAt !== undefined &&
        Date.parse(input.expiresAt) <= Date.parse(input.publishAt)
      ) {
        return err(invalid('expiresAt', 'too_small'));
      }
      if (
        input.publishAt === undefined &&
        input.expiresAt !== undefined &&
        Date.parse(input.expiresAt) <= now().getTime()
      ) {
        return err(invalid('expiresAt', 'too_small'));
      }
      const year = await repo.activeYearId();
      if (!year.ok) return year;
      if (year.value === null) return err(appError('PRECONDITION_FAILED', 'error.conflict'));
      const row: NewAnnouncement = {
        academicYearId: year.value,
        authorId: ctx.userId,
        title: input.title,
        body: input.body,
        audience: input.audience,
        subjectId: input.audience === 'subject' ? (input.subjectId ?? null) : null,
        tags: [...new Set(input.tags)],
        pinned: input.pinned,
        publishAt: input.publishAt ?? null,
        expiresAt: input.expiresAt ?? null,
      };
      const created = await repo.createAnnouncement(row);
      if (!created.ok) return created;
      const a = created.value;
      if (
        input.notifyMembers &&
        onPublished !== undefined &&
        Date.parse(a.publishAt) <= now().getTime()
      ) {
        try {
          await onPublished({
            id: a.id,
            academicYearId: a.academicYearId,
            authorId: a.authorId,
            audience: a.audience,
            subjectId: a.subjectId,
            title: a.title,
            body: a.body,
          });
        } catch {
          // Swallowed on purpose: the announcement is already saved and visible in the feed.
        }
      }
      return ok(toRecord(a));
    },

    async updateAnnouncement(
      ctx: AuthContext,
      id: string,
      raw: unknown,
    ): Promise<Result<AnnouncementRecord, AppError>> {
      if (!canManage(ctx)) return err(FORBIDDEN());
      if (!z.string().uuid().safeParse(id).success) return err(NOT_FOUND());
      const body = UpdateAnnouncementRequest.safeParse(raw);
      if (!body.success) return err(zodInvalid(body.error.issues));
      const input = body.data;
      const current = await repo.getAnnouncement(id);
      if (!current.ok) return current;
      if (current.value === null) return err(NOT_FOUND());
      const existing = current.value;

      const audience = input.audience ?? existing.audience;
      const subjectId =
        audience === 'class'
          ? null
          : input.subjectId !== undefined
            ? input.subjectId
            : existing.subjectId;
      const audienceProblem = checkAudience(
        audience,
        input.audience === 'class' ? null : subjectId,
      );
      if (audienceProblem !== null) return err(audienceProblem);
      const publishAt = input.publishAt ?? existing.publishAt;
      const expiresAt = input.expiresAt !== undefined ? input.expiresAt : existing.expiresAt;
      if (expiresAt !== null && Date.parse(expiresAt) <= Date.parse(publishAt))
        return err(invalid('expiresAt', 'too_small'));

      const patch: AnnouncementPatch = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.body !== undefined) patch.body = input.body;
      if (input.audience !== undefined || input.subjectId !== undefined) {
        patch.audience = audience;
        patch.subjectId = subjectId;
      }
      if (input.tags !== undefined) patch.tags = [...new Set(input.tags)];
      if (input.pinned !== undefined) patch.pinned = input.pinned;
      if (input.publishAt !== undefined) patch.publishAt = input.publishAt;
      if (input.expiresAt !== undefined) patch.expiresAt = input.expiresAt;
      if (Object.keys(patch).length === 0) return ok(toRecord(existing));

      const updated = await repo.updateAnnouncement(id, patch);
      if (!updated.ok) return updated;
      return updated.value === null ? err(NOT_FOUND()) : ok(toRecord(updated.value));
    },

    async deleteAnnouncement(
      ctx: AuthContext,
      id: string,
    ): Promise<Result<{ id: string }, AppError>> {
      if (!canManage(ctx)) return err(FORBIDDEN());
      if (!z.string().uuid().safeParse(id).success) return err(NOT_FOUND());
      const removed = await repo.deleteAnnouncement(id);
      if (!removed.ok) return removed;
      return removed.value ? ok({ id }) : err(NOT_FOUND());
    },

    /** GET /feed — published, unexpired announcements of the active year (pinned first). Schedule items arrive with the schedule module. */
    async getFeed(
      ctx: AuthContext,
      query: FeedListQuery,
    ): Promise<Result<Page<FeedItem>, AppError>> {
      const year = await repo.activeYearId();
      if (!year.ok) return year;
      if (year.value === null) return ok({ items: [], nextCursor: null });
      const after = decodeCursor(query.cursor);
      if (after === null) return err(invalid('cursor', 'invalid_cursor'));
      const at = now();
      const page = await repo.listAnnouncements({
        yearId: year.value,
        limit: query.limit,
        after: after ?? null,
        liveAt: at.toISOString(),
      });
      if (!page.ok) return page;
      const names = await repo.authorNames([...new Set(page.value.items.map((a) => a.authorId))]);
      if (!names.ok) return names;
      const manage = canManage(ctx);
      const items: AnnouncementFeedItem[] = page.value.items.map((a) => {
        const { summary, detailIncluded } = summarize(a.body);
        return {
          kind: 'announcement',
          id: a.id as AnnouncementFeedItem['id'],
          authorId: a.authorId as AnnouncementFeedItem['authorId'],
          authorName: names.value.get(a.authorId) ?? 'Former member',
          pinned: a.pinned,
          canManage: manage,
          tags: announcementTags(a, at),
          title: a.title,
          summary,
          occursAt: a.publishAt,
          detailIncluded,
        };
      });
      return ok({ items, nextCursor: cursorOf(page.value.items, page.value.hasMore) });
    },

    /** GET /feed/{kind}/{id} — the full body for "Expand". */
    async getFeedDetail(
      _ctx: AuthContext,
      kind: string,
      id: string,
    ): Promise<Result<FeedItemDetail, AppError>> {
      if (kind !== ('announcement' satisfies FeedKind) || !z.string().uuid().safeParse(id).success)
        return err(NOT_FOUND());
      const found = await repo.getAnnouncement(id);
      if (!found.ok) return found;
      const a = found.value;
      const at = now().getTime();
      if (a === null || (a.expiresAt !== null && Date.parse(a.expiresAt) <= at && !canManage(_ctx)))
        return err(NOT_FOUND());
      return ok({ kind: 'announcement', id: a.id, body: a.body, attachments: [] });
    },

    async getNotepad(ctx: AuthContext): Promise<Result<NotepadView, AppError>> {
      const row = await repo.getNotepad(ctx.userId);
      if (!row.ok) return row;
      return ok(row.value === null ? { content: '', version: 0, updatedAt: null } : row.value);
    },

    /** PUT /me/notepad — optimistic concurrency: a stale `expectedVersion` answers NOTEPAD_VERSION_CONFLICT. */
    async saveNotepad(ctx: AuthContext, raw: unknown): Promise<Result<NotepadView, AppError>> {
      const tooLarge =
        typeof raw === 'object' &&
        raw !== null &&
        typeof (raw as { content?: unknown }).content === 'string' &&
        (raw as { content: string }).content.length > NOTEPAD_MAX_CHARS;
      if (tooLarge) return err(appError('NOTEPAD_TOO_LARGE', 'error.notepadTooLarge'));
      const body = SaveNotepadRequest.safeParse(raw);
      if (!body.success) return err(zodInvalid(body.error.issues));
      const saved = await repo.saveNotepad(
        ctx.userId,
        body.data.content,
        body.data.expectedVersion,
      );
      if (!saved.ok) return saved;
      return saved.value === null
        ? err(appError('NOTEPAD_VERSION_CONFLICT', 'error.notepadConflict'))
        : ok(saved.value);
    },
  };
}

export type FeedService = ReturnType<typeof createFeedService>;
