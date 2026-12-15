import { CreateAnnouncementRequest, type AnnouncementRecord } from '../../contracts';
import type { MessageKey } from '../../i18n';
import { instantToYangonLocal, yangonLocalToInstant } from './time';

export interface AnnouncementDraft {
  title: string;
  body: string;
  audience: 'class' | 'subject';
  subjectId: string;
  /** Comma separated, as typed. */
  tags: string;
  pinned: boolean;
  publishAt: string;
  expiresAt: string;
  notifyMembers: boolean;
}

export const EMPTY_DRAFT: AnnouncementDraft = {
  title: '',
  body: '',
  audience: 'class',
  subjectId: '',
  tags: '',
  pinned: false,
  publishAt: '',
  expiresAt: '',
  notifyMembers: true,
};

export const draftFromRecord = (r: AnnouncementRecord): AnnouncementDraft => ({
  title: r.title,
  body: r.body,
  audience: r.audience,
  subjectId: r.subjectId ?? '',
  tags: r.tags.join(', '),
  pinned: r.pinned,
  publishAt: instantToYangonLocal(r.publishAt),
  expiresAt: r.expiresAt === null ? '' : instantToYangonLocal(r.expiresAt),
  notifyMembers: false,
});

export type DraftField = 'title' | 'body' | 'subject' | 'tags' | 'expires';

export type DraftResult =
  | { ok: true; value: CreateAnnouncementRequest }
  | { ok: false; errors: Partial<Record<DraftField, MessageKey>> };

/** Client-side mirror of `CreateAnnouncementRequest` (the server validates again). */
export function buildAnnouncement(draft: AnnouncementDraft): DraftResult {
  const publishAt = yangonLocalToInstant(draft.publishAt);
  const expiresAt = yangonLocalToInstant(draft.expiresAt);
  const candidate = {
    title: draft.title,
    body: draft.body,
    audience: draft.audience,
    ...(draft.audience === 'subject' && draft.subjectId !== ''
      ? { subjectId: draft.subjectId }
      : {}),
    tags: draft.tags
      .split(/[,၊]/)
      .map((t) => t.trim())
      .filter((t) => t !== ''),
    pinned: draft.pinned,
    ...(publishAt === null ? {} : { publishAt }),
    ...(expiresAt === null ? {} : { expiresAt }),
    notifyMembers: draft.notifyMembers,
  };
  const parsed = CreateAnnouncementRequest.safeParse(candidate);
  const errors: Partial<Record<DraftField, MessageKey>> = {};
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      if (issue.path[0] === 'title') errors.title = 'announce.invalid.title';
      else if (issue.path[0] === 'body') errors.body = 'announce.invalid.body';
      else if (issue.path[0] === 'tags') errors.tags = 'announce.invalid.tags';
      else if (issue.path[0] === 'subjectId') errors.subject = 'announce.invalid.subject';
      else errors.expires = 'announce.invalid.expires';
    }
  }
  if (draft.audience === 'subject' && draft.subjectId === '')
    errors.subject = 'announce.invalid.subject';
  if (
    expiresAt !== null &&
    Date.parse(expiresAt) <= Date.parse(publishAt ?? new Date().toISOString())
  )
    errors.expires = 'announce.invalid.expires';
  if (!parsed.success || Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, value: parsed.data };
}
