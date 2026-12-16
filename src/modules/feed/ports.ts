import type { AppError, Result } from '@/shared/contracts';
import type { AnnouncementCursor, AnnouncementEntity } from './domain';

export interface AnnouncementListQuery {
  yearId: string;
  limit: number;
  after: AnnouncementCursor | null;
  /** When set, only announcements that are published and not expired at this instant (ISO, `Z`). */
  liveAt: string | null;
}

export interface NewAnnouncement {
  academicYearId: string;
  authorId: string;
  title: string;
  body: string;
  audience: 'class' | 'subject';
  subjectId: string | null;
  tags: string[];
  pinned: boolean;
  publishAt: string | null;
  expiresAt: string | null;
}

export interface AnnouncementPatch {
  title?: string;
  body?: string;
  audience?: 'class' | 'subject';
  subjectId?: string | null;
  tags?: string[];
  pinned?: boolean;
  publishAt?: string;
  expiresAt?: string | null;
}

export interface NotepadRow {
  content: string;
  version: number;
  updatedAt: string;
}

/**
 * Persistence for the feed module. The user-scoped Supabase client is the only implementation: row-level security
 * (permission `announcements.manage`, active year, enrolment) decides what is visible or writable.
 */
export interface FeedRepository {
  activeYearId(): Promise<Result<string | null, AppError>>;
  listAnnouncements(
    query: AnnouncementListQuery,
  ): Promise<Result<{ items: AnnouncementEntity[]; hasMore: boolean }, AppError>>;
  getAnnouncement(id: string): Promise<Result<AnnouncementEntity | null, AppError>>;
  createAnnouncement(input: NewAnnouncement): Promise<Result<AnnouncementEntity, AppError>>;
  updateAnnouncement(
    id: string,
    patch: AnnouncementPatch,
  ): Promise<Result<AnnouncementEntity | null, AppError>>;
  deleteAnnouncement(id: string): Promise<Result<boolean, AppError>>;
  authorNames(ids: readonly string[]): Promise<Result<Map<string, string>, AppError>>;

  getNotepad(userId: string): Promise<Result<NotepadRow | null, AppError>>;
  /** `expectedVersion` 0 = first save. Returns `null` when the stored version differs (stale write). */
  saveNotepad(
    userId: string,
    content: string,
    expectedVersion: number,
  ): Promise<Result<NotepadRow | null, AppError>>;
}
