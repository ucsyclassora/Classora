import { z } from 'zod';
import type { FeedTag } from '@/shared/contracts';

/** Announcement as the repository returns it: camelCase, instants normalised to `…Z`. */
export interface AnnouncementEntity {
  id: string;
  academicYearId: string;
  authorId: string;
  title: string;
  body: string;
  audience: 'class' | 'subject';
  subjectId: string | null;
  tags: string[];
  pinned: boolean;
  publishAt: string;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** publish_at exactly as the database returned it (microsecond precision) — used only to build keyset cursors. */
  publishAtRaw: string;
}

export interface AnnouncementCursor {
  pinned: boolean;
  publishAtRaw: string;
  id: string;
}

const CursorSchema = z
  .object({ p: z.boolean(), t: z.string().min(1).max(64), id: z.string().uuid() })
  .strict();

export const encodeCursor = (c: AnnouncementCursor): string =>
  Buffer.from(JSON.stringify({ p: c.pinned, t: c.publishAtRaw, id: c.id }), 'utf8').toString(
    'base64url',
  );

export function decodeCursor(value: string | undefined): AnnouncementCursor | null | undefined {
  if (value === undefined) return undefined;
  try {
    const parsed = CursorSchema.safeParse(
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8')),
    );
    // The timestamp ends up inside a PostgREST filter: accept only plain ISO-8601 characters.
    if (
      !parsed.success ||
      !/^[0-9T:.+\-Z]+$/.test(parsed.data.t) ||
      Number.isNaN(Date.parse(parsed.data.t))
    )
      return null;
    return { pinned: parsed.data.p, publishAtRaw: parsed.data.t, id: parsed.data.id };
  } catch {
    return null;
  }
}

const TAG_SLUG_MAX = 40;
export function tagSlug(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, TAG_SLUG_MAX);
  return slug === '' ? 'tag' : slug;
}

const NEW_WINDOW_MS = 48 * 3600 * 1000;
export const SUMMARY_MAX = 280;

/** System tags first (pinned, new), then the admin-typed ones. At most 6, as the FeedItem contract allows. */
export function announcementTags(
  a: Pick<AnnouncementEntity, 'pinned' | 'publishAt' | 'tags'>,
  now: Date,
): FeedTag[] {
  const out: FeedTag[] = [];
  if (a.pinned)
    out.push({
      key: 'announcement.pinned',
      label: 'feed.tag.pinned',
      labelIsI18nKey: true,
      tone: 'info',
    });
  if (now.getTime() - Date.parse(a.publishAt) < NEW_WINDOW_MS) {
    out.push({
      key: 'announcement.new',
      label: 'feed.tag.new',
      labelIsI18nKey: true,
      tone: 'success',
    });
  }
  for (const label of a.tags)
    out.push({
      key: tagSlug(label),
      label: label.slice(0, 40),
      labelIsI18nKey: false,
      tone: 'neutral',
    });
  return out.slice(0, 6);
}

/** `summary` is the whole body when it fits (then no detail call is needed), otherwise a trimmed single-line preview. */
export function summarize(body: string): { summary: string; detailIncluded: boolean } {
  const text = body.trim();
  if (text.length <= SUMMARY_MAX) return { summary: text, detailIncluded: true };
  const flat = text.replace(/\s+/g, ' ');
  return { summary: `${flat.slice(0, SUMMARY_MAX - 1).trimEnd()}…`, detailIncluded: false };
}
