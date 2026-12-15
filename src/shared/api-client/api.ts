import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  AcademicYear,
  AnnouncementRecord,
  AttachmentView,
  FeedItem,
  FeedItemDetail,
  FileRecord,
  NotepadView,
  PersonalDriveStatus,
  Profile,
  ROLES,
  StartConnectResponse,
  Subject,
  TAG_TONES,
  UploadOptionsResponse,
  type AttachRequest,
  type AttachmentTargetType,
  type CreateAnnouncementRequest,
  type FeedKind,
  type FilePurpose,
  type SaveNotepadRequest,
  type UpdateAnnouncementRequest,
} from '../contracts';
import { apiRequest, type FetchFn, type RequestOptions } from './client';

/** GET /me (identity I-4). `permissions` stays `string[]` so an unknown future key never locks a user out. */
export const MeView = z.object({
  profile: Profile,
  role: z.enum(ROLES),
  accountStatus: z.enum(ACCOUNT_STATUSES),
  permissions: z.array(z.string()),
});
export type MeView = z.infer<typeof MeView>;

/** A tone added by a newer server renders as neutral instead of failing the whole page. */
const tolerantTones = (item: unknown): unknown => {
  if (
    typeof item !== 'object' ||
    item === null ||
    !Array.isArray((item as { tags?: unknown }).tags)
  )
    return item;
  const tags = (item as { tags: unknown[] }).tags.map((tag) =>
    typeof tag === 'object' &&
    tag !== null &&
    !(TAG_TONES as readonly unknown[]).includes((tag as { tone?: unknown }).tone)
      ? { ...tag, tone: 'neutral' }
      : tag,
  );
  return { ...item, tags };
};

/** List endpoints in this codebase answer either `T[]` or `{ items: T[] }` (Member 5 convention). */
const items = <T extends z.ZodTypeAny>(item: T) =>
  z.union([z.array(item), z.object({ items: z.array(item) }).transform((v) => v.items)]);

const Nothing = z.unknown();

const qs = (params: Record<string, string | number | undefined>): string => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) p.set(k, String(v));
  const s = p.toString();
  return s === '' ? '' : `?${s}`;
};

export function createClassoraApi(fetchFn: FetchFn = (i, o) => fetch(i, o)) {
  const call = <S extends z.ZodTypeAny>(path: string, schema: S, options?: RequestOptions) =>
    apiRequest(fetchFn, path, schema, options);
  const id = (value: string): string => encodeURIComponent(value);

  return {
    me: () => call('/me', MeView),
    unreadCount: () =>
      call('/notifications/unread-count', z.object({ count: z.number().int().nonnegative() })),

    feed: (cursor?: string, limit = 20) =>
      call(`/feed${qs({ cursor, limit })}`, items(z.preprocess(tolerantTones, FeedItem))),
    feedDetail: (kind: FeedKind, itemId: string) =>
      call(`/feed/${kind}/${id(itemId)}`, FeedItemDetail),

    listAnnouncements: (cursor?: string) =>
      call(`/announcements${qs({ cursor, limit: 50 })}`, items(AnnouncementRecord)),
    createAnnouncement: (body: CreateAnnouncementRequest, idempotencyKey: string) =>
      call('/announcements', Nothing, { method: 'POST', body, idempotencyKey }),
    updateAnnouncement: (announcementId: string, body: UpdateAnnouncementRequest) =>
      call(`/announcements/${id(announcementId)}`, Nothing, { method: 'PATCH', body }),
    deleteAnnouncement: (announcementId: string) =>
      call(`/announcements/${id(announcementId)}`, Nothing, { method: 'DELETE' }),

    academicYears: () => call('/academic-years', items(AcademicYear)),
    subjects: (yearId: string) => call(`/academic-years/${id(yearId)}/subjects`, items(Subject)),

    notepad: () => call('/me/notepad', NotepadView),
    saveNotepad: (body: SaveNotepadRequest) =>
      call('/me/notepad', NotepadView, { method: 'PUT', body }),

    driveStatus: () => call('/me/drive', PersonalDriveStatus),
    driveConnectStart: () =>
      call('/me/drive/connect/start', StartConnectResponse, { method: 'POST' }),
    driveDisconnect: () => call('/me/drive/disconnect', Nothing, { method: 'POST' }),

    uploadOptions: (purpose: FilePurpose, subjectId?: string) =>
      call(`/files/upload-options${qs({ purpose, subjectId })}`, UploadOptionsResponse),
    listFiles: (scope: 'mine' | 'library', cursor?: string) =>
      call(`/files${qs({ scope, cursor, limit: 50 })}`, items(FileRecord)),

    attachments: (targetType: AttachmentTargetType, targetId: string) =>
      call(`/attachments${qs({ targetType, targetId })}`, items(AttachmentView)),
    attach: (body: AttachRequest, idempotencyKey: string) =>
      call('/attachments', Nothing, { method: 'POST', body, idempotencyKey }),
    detach: (attachmentId: string) =>
      call(`/attachments/${id(attachmentId)}`, Nothing, { method: 'DELETE' }),
  };
}

export type ClassoraApi = ReturnType<typeof createClassoraApi>;

/** Shared default instance. Components accept an `api` prop so tests can inject a fake `fetch`. */
export const classoraApi: ClassoraApi = createClassoraApi();
