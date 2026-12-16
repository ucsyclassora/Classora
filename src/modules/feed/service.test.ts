import { describe, expect, it } from 'vitest';
import type { AppError, Result } from '@/shared/contracts';
import { NOTEPAD_MAX_CHARS } from '@/shared/contracts';
import { announcementTags, decodeCursor, encodeCursor, summarize, tagSlug } from './domain';
import { createFeedService } from './service';
import { SUBJECT_ID, createFeedTestKit } from './testing';

const codeOf = <T>(r: Result<T, AppError>): string => (r.ok ? 'OK' : r.error.code);
const MISSING = '00000000-0000-4000-8000-00000000ffff';

const setup = () => {
  const kit = createFeedTestKit();
  const manager = kit.makeAuthContext({
    role: 'senior_admin',
    permissions: ['announcements.manage'],
  });
  const member = kit.makeAuthContext({ role: 'member' });
  kit.names.set(manager.userId, 'Daw Mya');
  return { kit, manager, member };
};

describe('announcements', () => {
  it('only announcements.manage holders create, edit or delete', async () => {
    const { kit, manager, member } = setup();
    expect(
      codeOf(await kit.service.createAnnouncement(member, { title: 'Hi', body: 'There' })),
    ).toBe('FORBIDDEN');
    const created = await kit.service.createAnnouncement(manager, { title: 'Hi', body: 'There' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.value.authorId).toBe(manager.userId);
    expect(
      codeOf(await kit.service.updateAnnouncement(member, created.value.id, { title: 'X' })),
    ).toBe('FORBIDDEN');
    expect(codeOf(await kit.service.deleteAnnouncement(member, created.value.id))).toBe(
      'FORBIDDEN',
    );
    expect(codeOf(await kit.service.deleteAnnouncement(manager, created.value.id))).toBe('OK');
    expect(codeOf(await kit.service.deleteAnnouncement(manager, created.value.id))).toBe(
      'NOT_FOUND',
    );
  });

  it('validates the body strictly and the audience/subject pair', async () => {
    const { kit, manager } = setup();
    const create = (b: unknown) => kit.service.createAnnouncement(manager, b);
    expect(codeOf(await create({ title: '', body: 'x' }))).toBe('VALIDATION_FAILED');
    expect(codeOf(await create({ title: 'a', body: 'b', authorId: manager.userId }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(codeOf(await create({ title: 'a', body: 'b', audience: 'subject' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      codeOf(await create({ title: 'a', body: 'b', audience: 'class', subjectId: SUBJECT_ID })),
    ).toBe('VALIDATION_FAILED');
    expect(
      codeOf(await create({ title: 'a', body: 'b', audience: 'subject', subjectId: SUBJECT_ID })),
    ).toBe('OK');
    expect(
      codeOf(
        await create({
          title: 'a',
          body: 'b',
          publishAt: '2026-12-20T00:00:00Z',
          expiresAt: '2026-12-19T00:00:00Z',
        }),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(codeOf(await create({ title: 'a', body: 'b', expiresAt: '2026-12-01T00:00:00Z' }))).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('needs an active academic year', async () => {
    const kit = createFeedTestKit({ activeYear: false });
    const manager = kit.makeAuthContext({ permissions: ['announcements.manage'] });
    expect(codeOf(await kit.service.createAnnouncement(manager, { title: 'a', body: 'b' }))).toBe(
      'PRECONDITION_FAILED',
    );
    const feed = await kit.service.getFeed(manager, { limit: 20 });
    expect(feed.ok && feed.value.items).toEqual([]);
  });

  it('update keeps the audience/subject pair consistent and rejects bad ids', async () => {
    const { kit, manager } = setup();
    const created = await kit.service.createAnnouncement(manager, {
      title: 'a',
      body: 'b',
      audience: 'subject',
      subjectId: SUBJECT_ID,
    });
    if (!created.ok) throw new Error('setup failed');
    const id = created.value.id;
    const toClass = await kit.service.updateAnnouncement(manager, id, { audience: 'class' });
    expect(toClass.ok && toClass.value.subjectId).toBe(null);
    expect(codeOf(await kit.service.updateAnnouncement(manager, id, { audience: 'subject' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      codeOf(
        await kit.service.updateAnnouncement(manager, id, { expiresAt: '2020-01-01T00:00:00Z' }),
      ),
    ).toBe('VALIDATION_FAILED');
    expect(codeOf(await kit.service.updateAnnouncement(manager, MISSING, { title: 'x' }))).toBe(
      'NOT_FOUND',
    );
    expect(
      codeOf(await kit.service.updateAnnouncement(manager, 'not-a-uuid', { title: 'x' })),
    ).toBe('NOT_FOUND');
    const renamed = await kit.service.updateAnnouncement(manager, id, {
      title: 'renamed',
      pinned: true,
    });
    expect(renamed.ok && [renamed.value.title, renamed.value.pinned]).toEqual(['renamed', true]);
  });
});

describe('feed', () => {
  it('lists live announcements pinned-first with tags, author name, summary and canManage', async () => {
    const { kit, manager, member } = setup();
    await kit.service.createAnnouncement(manager, {
      title: 'Older',
      body: 'old news',
      publishAt: '2026-12-01T00:00:00Z',
    });
    await kit.service.createAnnouncement(manager, {
      title: 'Pinned',
      body: 'important',
      pinned: true,
      tags: ['Exam', 'Exam'],
      publishAt: '2026-12-02T00:00:00Z',
    });
    await kit.service.createAnnouncement(manager, {
      title: 'Future',
      body: 'later',
      publishAt: '2027-01-01T00:00:00Z',
    });
    await kit.service.createAnnouncement(manager, {
      title: 'Expired',
      body: 'gone',
      publishAt: '2026-11-01T00:00:00Z',
      expiresAt: '2026-11-02T00:00:00Z',
    });
    const feed = await kit.service.getFeed(member, { limit: 20 });
    expect(feed.ok).toBe(true);
    if (!feed.ok) return;
    expect(feed.value.items.map((i) => i.title)).toEqual(['Pinned', 'Older']);
    const [first] = feed.value.items;
    expect(first).toMatchObject({
      kind: 'announcement',
      authorName: 'Daw Mya',
      pinned: true,
      canManage: false,
      detailIncluded: true,
      summary: 'important',
    });
    expect(first?.tags.map((t) => t.key)).toEqual(['announcement.pinned', 'exam']);
    const asManager = await kit.service.getFeed(manager, { limit: 20 });
    expect(
      asManager.ok && asManager.value.items.every((i) => i.kind === 'announcement' && i.canManage),
    ).toBe(true);
  });

  it('pages with an opaque keyset cursor and rejects a forged one', async () => {
    const { kit, manager, member } = setup();
    for (let i = 1; i <= 5; i += 1) {
      await kit.service.createAnnouncement(manager, {
        title: `n${i}`,
        body: 'b',
        pinned: i === 3,
        publishAt: `2026-12-0${i}T00:00:00Z`,
      });
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page += 1) {
      const r = await kit.service.getFeed(
        member,
        cursor === undefined ? { limit: 2 } : { limit: 2, cursor },
      );
      if (!r.ok) throw new Error('page failed');
      seen.push(...r.value.items.map((i) => i.title));
      if (r.value.nextCursor === null) break;
      cursor = r.value.nextCursor;
    }
    expect(seen).toEqual(['n3', 'n5', 'n4', 'n2', 'n1']);
    expect(codeOf(await kit.service.getFeed(member, { limit: 2, cursor: 'garbage' }))).toBe(
      'VALIDATION_FAILED',
    );
    const forged = Buffer.from(
      JSON.stringify({ p: true, t: "x'),or(id.gt.0", id: MISSING }),
      'utf8',
    ).toString('base64url');
    expect(codeOf(await kit.service.getFeed(member, { limit: 2, cursor: forged }))).toBe(
      'VALIDATION_FAILED',
    );
  });

  it('long bodies get a one-line preview and load the full text through the detail call', async () => {
    const { kit, manager, member } = setup();
    const body = `${'word '.repeat(100)}\nsecond line`;
    const created = await kit.service.createAnnouncement(manager, { title: 'Long', body });
    if (!created.ok) throw new Error('setup failed');
    const feed = await kit.service.getFeed(member, { limit: 5 });
    const item = feed.ok ? feed.value.items[0] : undefined;
    expect(item?.detailIncluded).toBe(false);
    expect(item?.summary.length).toBeLessThanOrEqual(280);
    expect(item?.summary.endsWith('…')).toBe(true);
    const detail = await kit.service.getFeedDetail(member, 'announcement', created.value.id);
    expect(detail.ok && detail.value.body).toBe(body);
    expect(codeOf(await kit.service.getFeedDetail(member, 'schedule', created.value.id))).toBe(
      'NOT_FOUND',
    );
    expect(codeOf(await kit.service.getFeedDetail(member, 'announcement', MISSING))).toBe(
      'NOT_FOUND',
    );
  });

  it('hides an expired announcement from members but not from managers on detail', async () => {
    const { kit, manager, member } = setup();
    const created = await kit.service.createAnnouncement(manager, {
      title: 'E',
      body: 'b',
      publishAt: '2026-11-01T00:00:00Z',
      expiresAt: '2026-11-02T00:00:00Z',
    });
    if (!created.ok) throw new Error('setup failed');
    expect(codeOf(await kit.service.getFeedDetail(member, 'announcement', created.value.id))).toBe(
      'NOT_FOUND',
    );
    expect(codeOf(await kit.service.getFeedDetail(manager, 'announcement', created.value.id))).toBe(
      'OK',
    );
  });

  it('propagates repository failures', async () => {
    const kit = createFeedTestKit();
    const service = createFeedService({ repo: kit.failingRepo() });
    expect(codeOf(await service.getFeed(kit.makeAuthContext(), { limit: 5 }))).toBe(
      'SERVICE_UNAVAILABLE',
    );
  });
});

describe('personal notepad', () => {
  it('starts empty at version 0 and versions each save', async () => {
    const { kit, member } = setup();
    const empty = await kit.service.getNotepad(member);
    expect(empty.ok && empty.value).toEqual({ content: '', version: 0, updatedAt: null });
    const first = await kit.service.saveNotepad(member, { content: 'hello', expectedVersion: 0 });
    expect(first.ok && first.value.version).toBe(1);
    const second = await kit.service.saveNotepad(member, {
      content: 'hello again',
      expectedVersion: 1,
    });
    expect(second.ok && second.value.version).toBe(2);
    const read = await kit.service.getNotepad(member);
    expect(read.ok && read.value.content).toBe('hello again');
  });

  it('a stale write conflicts and never overwrites; notepads are per user', async () => {
    const { kit, member } = setup();
    await kit.service.saveNotepad(member, { content: 'v1', expectedVersion: 0 });
    expect(
      codeOf(await kit.service.saveNotepad(member, { content: 'stale', expectedVersion: 0 })),
    ).toBe('NOTEPAD_VERSION_CONFLICT');
    expect(
      codeOf(await kit.service.saveNotepad(member, { content: 'stale', expectedVersion: 5 })),
    ).toBe('NOTEPAD_VERSION_CONFLICT');
    const read = await kit.service.getNotepad(member);
    expect(read.ok && read.value.content).toBe('v1');
    const other = kit.makeAuthContext();
    const otherRead = await kit.service.getNotepad(other);
    expect(otherRead.ok && otherRead.value.version).toBe(0);
  });

  it('answers NOTEPAD_TOO_LARGE for oversize text and VALIDATION_FAILED for malformed bodies', async () => {
    const { kit, member } = setup();
    expect(
      codeOf(
        await kit.service.saveNotepad(member, {
          content: 'x'.repeat(NOTEPAD_MAX_CHARS + 1),
          expectedVersion: 0,
        }),
      ),
    ).toBe('NOTEPAD_TOO_LARGE');
    expect(
      codeOf(
        await kit.service.saveNotepad(member, {
          content: 'x'.repeat(NOTEPAD_MAX_CHARS),
          expectedVersion: 0,
        }),
      ),
    ).toBe('OK');
    expect(codeOf(await kit.service.saveNotepad(member, { content: 'a' }))).toBe(
      'VALIDATION_FAILED',
    );
    expect(
      codeOf(await kit.service.saveNotepad(member, { content: 'a', expectedVersion: 0, extra: 1 })),
    ).toBe('VALIDATION_FAILED');
    expect(codeOf(await kit.service.saveNotepad(member, null))).toBe('VALIDATION_FAILED');
  });
});

describe('domain helpers', () => {
  it('cursor round-trips and rejects anything else', () => {
    const c = { pinned: true, publishAtRaw: '2026-12-14T10:00:00.123456+00:00', id: MISSING };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
    expect(decodeCursor(undefined)).toBeUndefined();
    expect(decodeCursor('###')).toBeNull();
  });
  it('slugs tags, including Burmese text, and caps the tag list at six', () => {
    expect(tagSlug('Mid-Term Exam!')).toBe('mid-term-exam');
    expect(tagSlug('စာမေးပွဲ')).not.toBe('tag');
    expect(tagSlug('!!!')).toBe('tag');
    const tags = announcementTags(
      { pinned: true, publishAt: '2026-12-14T09:00:00.000Z', tags: ['a', 'b', 'c', 'd', 'e'] },
      new Date('2026-12-14T10:00:00.000Z'),
    );
    expect(tags).toHaveLength(6);
    expect(tags[0]?.labelIsI18nKey).toBe(true);
  });
  it('summarize keeps short bodies whole', () => {
    expect(summarize('  short  ')).toEqual({ summary: 'short', detailIncluded: true });
  });
});
