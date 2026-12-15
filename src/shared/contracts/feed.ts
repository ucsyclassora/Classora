import { z } from 'zod';
import { AcademicYearId, AnnouncementId, EventId, SubjectId, UserId } from './ids';
import { Instant } from './primitives';

/** A tag is DATA, not code: the UI renders whatever tags the server sends in a dynamic loop. */
export const TAG_TONES = ['info', 'success', 'warning', 'danger', 'neutral'] as const;
export const FeedTag = z
  .object({
    /** stable machine key, e.g. "schedule.today", "schedule.upcoming", "announcement.pinned", or an admin-typed slug */
    key: z.string().min(1).max(40),
    /** i18n message key for system tags ("feed.tag.today") OR the literal text for admin-typed tags */
    label: z.string().min(1).max(40),
    labelIsI18nKey: z.boolean(),
    tone: z.enum(TAG_TONES),
  })
  .strict();
export type FeedTag = z.infer<typeof FeedTag>;

export const FEED_KINDS = ['schedule', 'announcement'] as const;
export type FeedKind = (typeof FEED_KINDS)[number];

const FeedItemBase = z.object({
  tags: z.array(FeedTag).max(6),
  title: z.string().max(200),
  /** short plain text, always present (collapsed state) */
  summary: z.string().max(280),
  /** sort key / display time */
  occursAt: Instant,
  /** true when the list item already carries the full body (no lazy detail call needed) */
  detailIncluded: z.boolean(),
});

export const ScheduleFeedItem = FeedItemBase.extend({
  kind: z.literal('schedule'),
  id: EventId,
  endsAt: Instant.nullable(),
  subjectId: SubjectId.nullable(),
  location: z.string().max(200).nullable(),
});
export type ScheduleFeedItem = z.infer<typeof ScheduleFeedItem>;

export const AnnouncementFeedItem = FeedItemBase.extend({
  kind: z.literal('announcement'),
  id: AnnouncementId,
  authorId: UserId,
  authorName: z.string(),
  pinned: z.boolean(),
  /** viewer may edit/delete (server-computed from `announcements.manage`; UI only reflects it) */
  canManage: z.boolean(),
});
export type AnnouncementFeedItem = z.infer<typeof AnnouncementFeedItem>;

export const FeedItem = z.discriminatedUnion('kind', [ScheduleFeedItem, AnnouncementFeedItem]);
export type FeedItem = z.infer<typeof FeedItem>;

/** GET /api/v1/feed */
export const FeedQuery = z
  .object({
    kinds: z.array(z.enum(FEED_KINDS)).optional(),
    cursor: z.string().max(200).optional(),
    limit: z.number().int().min(1).max(50).default(20),
  })
  .strict();
export type FeedQuery = z.infer<typeof FeedQuery>;

/** GET /api/v1/feed/{kind}/{id}  — lazy detail for Expand */
export const FeedItemDetail = z.object({
  kind: z.enum(FEED_KINDS),
  id: z.string().uuid(),
  /** PLAIN TEXT with newlines. Never HTML. The UI renders it as text (pre-wrap). */
  body: z.string().max(10_000),
  attachments: z
    .array(
      z.object({
        attachmentId: z.string().uuid(),
        fileId: z.string().uuid(),
        displayName: z.string(),
        downloadPath: z.string(),
      }),
    )
    .max(10),
});
export type FeedItemDetail = z.infer<typeof FeedItemDetail>;

export const ANNOUNCEMENT_AUDIENCES = ['class', 'subject'] as const;
/** POST /api/v1/announcements  (requires `announcements.manage`; year must be active) */
export const CreateAnnouncementRequest = z
  .object({
    title: z.string().trim().min(1).max(200),
    body: z.string().trim().min(1).max(10_000),
    audience: z.enum(ANNOUNCEMENT_AUDIENCES).default('class'),
    subjectId: SubjectId.optional(),
    /** admin-typed tags, max 5; each is a short label that becomes a FeedTag with tone 'neutral' unless a known preset */
    tags: z.array(z.string().trim().min(1).max(40)).max(5).default([]),
    pinned: z.boolean().default(false),
    publishAt: Instant.optional(),
    expiresAt: Instant.optional(),
    notifyMembers: z.boolean().default(true),
  })
  .strict();
export type CreateAnnouncementRequest = z.infer<typeof CreateAnnouncementRequest>;
/** PATCH /api/v1/announcements/{id} */
export const UpdateAnnouncementRequest = CreateAnnouncementRequest.partial().strict();
export type UpdateAnnouncementRequest = z.infer<typeof UpdateAnnouncementRequest>;

export const AnnouncementRecord = z.object({
  id: AnnouncementId,
  academicYearId: AcademicYearId,
  authorId: UserId,
  title: z.string(),
  body: z.string(),
  audience: z.enum(ANNOUNCEMENT_AUDIENCES),
  subjectId: SubjectId.nullable(),
  tags: z.array(z.string()),
  pinned: z.boolean(),
  publishAt: Instant,
  expiresAt: Instant.nullable(),
  createdAt: Instant,
  updatedAt: Instant,
});
export type AnnouncementRecord = z.infer<typeof AnnouncementRecord>;
