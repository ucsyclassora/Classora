import { randomUUID } from 'node:crypto';
import {
  appError,
  err,
  ok,
  type AuthContext,
  type PermissionKey,
  type Role,
} from '@/shared/contracts';
import type { AnnouncementEntity } from './domain';
import type { FeedRepository, NotepadRow } from './ports';
import { createFeedService } from './service';

export const YEAR_ID = '11111111-1111-4111-8111-111111111111';
export const SUBJECT_ID = '22222222-2222-4222-8222-222222222222';

/** In-memory FeedRepository that mimics the ordering/keyset behaviour of the Supabase adapter (RLS is not modelled). */
export function createFeedTestKit(options: { activeYear?: boolean; now?: Date } = {}) {
  const clock = { now: options.now ?? new Date('2026-12-14T10:00:00.000Z') };
  const announcements = new Map<string, AnnouncementEntity>();
  const notepads = new Map<string, NotepadRow>();
  const names = new Map<string, string>();
  const hasYear = options.activeYear ?? true;

  const repo: FeedRepository = {
    activeYearId: () => Promise.resolve(ok(hasYear ? YEAR_ID : null)),
    listAnnouncements(q) {
      const rows = [...announcements.values()]
        .filter((a) => a.academicYearId === q.yearId)
        .filter(
          (a) =>
            q.liveAt === null ||
            (Date.parse(a.publishAt) <= Date.parse(q.liveAt) &&
              (a.expiresAt === null || Date.parse(a.expiresAt) > Date.parse(q.liveAt))),
        )
        .sort(
          (x, y) =>
            Number(y.pinned) - Number(x.pinned) ||
            Date.parse(y.publishAt) - Date.parse(x.publishAt) ||
            y.id.localeCompare(x.id),
        )
        .filter((a) => {
          if (q.after === null) return true;
          if (Number(a.pinned) !== Number(q.after.pinned))
            return Number(a.pinned) < Number(q.after.pinned);
          if (a.publishAtRaw !== q.after.publishAtRaw)
            return Date.parse(a.publishAtRaw) < Date.parse(q.after.publishAtRaw);
          return a.id < q.after.id;
        });
      return Promise.resolve(ok({ items: rows.slice(0, q.limit), hasMore: rows.length > q.limit }));
    },
    getAnnouncement: (id) => Promise.resolve(ok(announcements.get(id) ?? null)),
    createAnnouncement(input) {
      const at = input.publishAt ?? clock.now.toISOString();
      const row: AnnouncementEntity = {
        id: randomUUID(),
        academicYearId: input.academicYearId,
        authorId: input.authorId,
        title: input.title,
        body: input.body,
        audience: input.audience,
        subjectId: input.subjectId,
        tags: input.tags,
        pinned: input.pinned,
        publishAt: at,
        publishAtRaw: at,
        expiresAt: input.expiresAt,
        createdAt: clock.now.toISOString(),
        updatedAt: clock.now.toISOString(),
      };
      announcements.set(row.id, row);
      return Promise.resolve(ok(row));
    },
    updateAnnouncement(id, patch) {
      const cur = announcements.get(id);
      if (cur === undefined) return Promise.resolve(ok(null));
      const next: AnnouncementEntity = { ...cur, ...patch, updatedAt: clock.now.toISOString() };
      if (patch.publishAt !== undefined) next.publishAtRaw = patch.publishAt;
      announcements.set(id, next);
      return Promise.resolve(ok(next));
    },
    deleteAnnouncement: (id) => Promise.resolve(ok(announcements.delete(id))),
    authorNames: (ids) =>
      Promise.resolve(
        ok(
          new Map(ids.flatMap((i) => (names.has(i) ? [[i, names.get(i) as string] as const] : []))),
        ),
      ),
    getNotepad: (userId) => Promise.resolve(ok(notepads.get(userId) ?? null)),
    saveNotepad(userId, content, expected) {
      const cur = notepads.get(userId);
      const stored = cur?.version ?? 0;
      if (stored !== expected) return Promise.resolve(ok(null));
      const row = { content, version: stored + 1, updatedAt: clock.now.toISOString() };
      notepads.set(userId, row);
      return Promise.resolve(ok(row));
    },
  };

  const failingRepo = (): FeedRepository => ({
    ...repo,
    activeYearId: () =>
      Promise.resolve(err(appError('SERVICE_UNAVAILABLE', 'service.unavailable'))),
  });

  const makeAuthContext = (
    o: { role?: Role; permissions?: PermissionKey[]; userId?: string } = {},
  ): AuthContext => ({
    userId: (o.userId ?? randomUUID()) as AuthContext['userId'],
    role: o.role ?? 'member',
    accountStatus: 'approved',
    permissions: new Set(o.permissions ?? []),
    requestId: 'test-request',
  });

  return {
    repo,
    failingRepo,
    announcements,
    names,
    clock,
    makeAuthContext,
    service: createFeedService({ repo, now: () => clock.now }),
  };
}
