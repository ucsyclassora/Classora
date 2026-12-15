import { describe, expect, it } from 'vitest';
import {
  ATTACHMENT_TARGET_TYPES,
  AnnouncementId,
  AttachRequest,
  AttachmentId,
  CreateAnnouncementRequest,
  DriveConnectionId,
  ERROR_CODES,
  FILE_PURPOSES,
  FeedItem,
  FeedItemDetail,
  FeedQuery,
  FeedTag,
  HTTP_STATUS_BY_ERROR_CODE,
  InitUploadRequest,
  MAX_ATTACHMENTS_PER_TARGET,
  NOTEPAD_MAX_CHARS,
  PERMISSION_CATALOG,
  PERMISSION_KEYS,
  SaveNotepadRequest,
  UPLOAD_SHARINGS,
  UpdateAnnouncementRequest,
  UploadOptionsResponse,
  type DomainEvent,
} from './index';

const U = '00000000-0000-4000-8000-000000000001';
const U2 = '00000000-0000-4000-8000-000000000002';
const NOW = '2026-12-13T08:00:00.000Z';

describe('v2 ids, error codes and permission (patches.md)', () => {
  it('new branded ids accept UUIDs only', () => {
    for (const schema of [AnnouncementId, AttachmentId, DriveConnectionId]) {
      expect(schema.safeParse(U).success).toBe(true);
      expect(schema.safeParse('nope').success).toBe(false);
    }
  });
  it('new error codes exist with the HTTP statuses of patches.md', () => {
    const expected = {
      DRIVE_NOT_CONNECTED: 409,
      OWNER_DRIVE_UNAVAILABLE: 503,
      ATTACHMENT_NOT_ALLOWED: 403,
      NOTEPAD_VERSION_CONFLICT: 409,
      NOTEPAD_TOO_LARGE: 413,
    } as const;
    for (const [code, status] of Object.entries(expected)) {
      expect(ERROR_CODES.includes(code as (typeof ERROR_CODES)[number])).toBe(true);
      expect(HTTP_STATUS_BY_ERROR_CODE[code as keyof typeof HTTP_STATUS_BY_ERROR_CODE]).toBe(
        status,
      );
    }
    expect(new Set(ERROR_CODES).size).toBe(ERROR_CODES.length);
  });
  it('announcements.manage is a catalog key (feed module)', () => {
    expect(PERMISSION_KEYS.includes('announcements.manage')).toBe(true);
    expect(PERMISSION_CATALOG['announcements.manage'].module).toBe('feed');
  });
  it('assignment_resource is a file purpose', () => {
    expect(FILE_PURPOSES.includes('assignment_resource')).toBe(true);
  });
  it('domain events for announcements / year.activated / subject.created type-check', () => {
    const events: DomainEvent[] = [
      {
        type: 'announcement.created',
        announcementId: AnnouncementId.parse(U),
        academicYearId: U2 as never,
      },
      { type: 'year.activated', academicYearId: U2 as never },
      { type: 'subject.created', subjectId: U as never, academicYearId: U2 as never },
    ];
    expect(events.map((e) => e.type)).toEqual([
      'announcement.created',
      'year.activated',
      'subject.created',
    ]);
  });
});

describe('feed contract (D-V2-001)', () => {
  const base = { tags: [], title: 't', summary: 's', occursAt: NOW, detailIncluded: false };
  it('discriminates schedule vs announcement items', () => {
    expect(
      FeedItem.safeParse({
        ...base,
        kind: 'schedule',
        id: U,
        endsAt: null,
        subjectId: null,
        location: null,
      }).success,
    ).toBe(true);
    expect(
      FeedItem.safeParse({
        ...base,
        kind: 'announcement',
        id: U,
        authorId: U2,
        authorName: 'A',
        pinned: false,
        canManage: false,
      }).success,
    ).toBe(true);
    expect(FeedItem.safeParse({ ...base, kind: 'other', id: U }).success).toBe(false);
  });
  it('tags are strict data with a tone', () => {
    expect(
      FeedTag.safeParse({
        key: 'schedule.today',
        label: 'feed.tag.today',
        labelIsI18nKey: true,
        tone: 'info',
      }).success,
    ).toBe(true);
    expect(
      FeedTag.safeParse({ key: 'x', label: 'x', labelIsI18nKey: false, tone: 'rainbow' }).success,
    ).toBe(false);
    expect(
      FeedTag.safeParse({ key: 'x', label: 'x', labelIsI18nKey: false, tone: 'neutral', extra: 1 })
        .success,
    ).toBe(false);
  });
  it('announcement creation: strict, ≤5 tags, defaults, no client-supplied author/year', () => {
    const ok = CreateAnnouncementRequest.parse({ title: ' Hello ', body: 'Body' });
    expect(ok).toMatchObject({
      title: 'Hello',
      audience: 'class',
      pinned: false,
      notifyMembers: true,
      tags: [],
    });
    expect(
      CreateAnnouncementRequest.safeParse({
        title: 'a',
        body: 'b',
        tags: ['1', '2', '3', '4', '5', '6'],
      }).success,
    ).toBe(false);
    expect(
      CreateAnnouncementRequest.safeParse({ title: 'a', body: 'b', authorId: U }).success,
    ).toBe(false);
    expect(
      CreateAnnouncementRequest.safeParse({ title: 'a', body: 'b', academicYearId: U }).success,
    ).toBe(false);
    expect(CreateAnnouncementRequest.safeParse({ title: '', body: 'b' }).success).toBe(false);
    expect(
      CreateAnnouncementRequest.safeParse({ title: 'a', body: 'x'.repeat(10_001) }).success,
    ).toBe(false);
    expect(UpdateAnnouncementRequest.safeParse({ pinned: true }).success).toBe(true);
  });
  it('feed query/detail limits', () => {
    expect(FeedQuery.parse({}).limit).toBe(20);
    expect(FeedQuery.safeParse({ limit: 51 }).success).toBe(false);
    expect(
      FeedItemDetail.safeParse({ kind: 'announcement', id: U, body: 'plain', attachments: [] })
        .success,
    ).toBe(true);
  });
});

describe('notepad contract (D-V2-002)', () => {
  it('limits content and requires expectedVersion', () => {
    expect(SaveNotepadRequest.safeParse({ content: 'x', expectedVersion: 0 }).success).toBe(true);
    expect(SaveNotepadRequest.safeParse({ content: 'x' }).success).toBe(false);
    expect(
      SaveNotepadRequest.safeParse({
        content: 'x'.repeat(NOTEPAD_MAX_CHARS + 1),
        expectedVersion: 0,
      }).success,
    ).toBe(false);
    expect(
      SaveNotepadRequest.safeParse({ content: 'x', expectedVersion: 0, userId: U }).success,
    ).toBe(false);
    expect(NOTEPAD_MAX_CHARS).toBe(20_000);
  });
});

describe('upload sharing (D-V2-003)', () => {
  const base = {
    displayName: 'a.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 10,
    purpose: 'library',
  } as const;
  it('exposes only_me / subject / class and never a Drive account field', () => {
    expect([...UPLOAD_SHARINGS]).toEqual(['only_me', 'subject', 'class']);
    expect(
      InitUploadRequest.safeParse({ ...base, sharing: 'only_me', driveConnectionId: U }).success,
    ).toBe(false);
    expect(
      InitUploadRequest.safeParse({ ...base, sharing: 'only_me', storageTarget: 'personal_drive' })
        .success,
    ).toBe(false);
  });
  it('requires sharing; subject needs subjectId and only subject may carry it', () => {
    expect(InitUploadRequest.safeParse(base).success).toBe(false);
    expect(InitUploadRequest.safeParse({ ...base, sharing: 'class' }).success).toBe(true);
    expect(InitUploadRequest.safeParse({ ...base, sharing: 'only_me' }).success).toBe(true);
    expect(InitUploadRequest.safeParse({ ...base, sharing: 'subject' }).success).toBe(false);
    expect(InitUploadRequest.safeParse({ ...base, sharing: 'subject', subjectId: U }).success).toBe(
      true,
    );
    expect(InitUploadRequest.safeParse({ ...base, sharing: 'class', subjectId: U }).success).toBe(
      false,
    );
  });
  it('upload options response shape', () => {
    expect(
      UploadOptionsResponse.safeParse({
        options: [
          {
            sharing: 'only_me',
            storageTarget: 'personal_drive',
            enabled: false,
            disabledReason: 'DRIVE_NOT_CONNECTED',
          },
        ],
        defaultSharing: null,
      }).success,
    ).toBe(true);
  });
});

describe('attachments (D-V2-004)', () => {
  it('covers the five targets and caps at 10 per target', () => {
    expect([...ATTACHMENT_TARGET_TYPES]).toEqual([
      'lesson',
      'assignment',
      'submission_version',
      'note',
      'message',
    ]);
    expect(MAX_ATTACHMENTS_PER_TARGET).toBe(10);
  });
  it('attach request is strict', () => {
    expect(AttachRequest.safeParse({ targetType: 'lesson', targetId: U, fileId: U2 }).success).toBe(
      true,
    );
    expect(
      AttachRequest.safeParse({ targetType: 'lesson', targetId: U, fileId: U2, attachedBy: U })
        .success,
    ).toBe(false);
    expect(AttachRequest.safeParse({ targetType: 'course', targetId: U, fileId: U2 }).success).toBe(
      false,
    );
  });
});
