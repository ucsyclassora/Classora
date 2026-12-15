import { describe, expect, it } from 'vitest';
import {
  appError,
  err,
  ok,
  type AttachmentId,
  type FileId,
  type FileRecord,
  type FilesPort,
  type NoteId,
  type UserId,
} from '@/shared/contracts';
import type { NoteAttachmentRecord, NoteAttachmentStore } from '../ports';
import { createNotesTestKit, YEAR_ID } from '../testing/kit';
import { createNoteAttachmentService } from './attachments';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function setup(visibility: 'private' | 'shared' = 'shared') {
  const kit = createNotesTestKit();
  const owner = kit.member();
  const other = kit.member();
  const links: NoteAttachmentRecord[] = [];
  const store: NoteAttachmentStore = {
    listActive: (noteId) => Promise.resolve(links.filter((l) => l.noteId === noteId)),
    findActive: (a) => Promise.resolve(links.find((l) => l.id === a) ?? null),
    insert: (i) => {
      links.push({
        ...i,
        id: id(500 + links.length) as AttachmentId,
        attachedBy: owner.userId,
        attachedAt: '2026-12-11T08:00:00.000Z',
      });
      return Promise.resolve('ok');
    },
    remove: (a) => {
      const at = links.findIndex((l) => l.id === a);
      if (at >= 0) links.splice(at, 1);
      return Promise.resolve(at >= 0);
    },
  };
  const fileOwner = new Map<string, UserId>();
  const fileVisibility = new Map<string, FileRecord['visibility']>();
  const files: FilesPort = {
    assertAttachable: (ctx, f) =>
      Promise.resolve(
        fileOwner.get(f) === ctx.userId
          ? ok(undefined)
          : err(appError('NOT_FOUND', 'resource.not_found')),
      ),
    canRead: () => Promise.resolve(false),
    describe: (ctx, f) => {
      const v = fileVisibility.get(f);
      if (v === undefined || (v === 'private' && fileOwner.get(f) !== ctx.userId)) {
        return Promise.resolve(err(appError('NOT_FOUND', 'resource.not_found')));
      }
      return Promise.resolve(
        ok({
          id: f,
          displayName: 'a.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 1,
          visibility: v,
        } as FileRecord),
      );
    },
  };
  const file = (n: number, v: FileRecord['visibility'], by = owner.userId) => {
    fileOwner.set(id(n), by);
    fileVisibility.set(id(n), v);
    return id(n) as FileId;
  };
  const attachments = createNoteAttachmentService({
    notes: kit.service,
    store,
    files,
    authz: kit.deps.authz,
  });
  const note = async () => {
    const r = await kit.service.create(owner, {
      academicYearId: YEAR_ID,
      title: 't',
      body: '',
      visibility,
    });
    if (!r.ok) throw new Error('create');
    if (visibility === 'shared')
      await kit.service.setShares(owner, r.value.note.id, { userIds: [other.userId] });
    return r.value.note.id;
  };
  return { kit, owner, other, attachments, file, note, links };
}

describe('note attachments', () => {
  it('owner attaches once (replay is a no-op), recipient lists without detach rights', async () => {
    const t = setup();
    const noteId = await t.note();
    const f = t.file(1, 'shared');
    expect((await t.attachments.attach(t.owner, noteId, f)).ok).toBe(true);
    expect((await t.attachments.attach(t.owner, noteId, f)).ok).toBe(true);
    expect(t.links).toHaveLength(1);
    const seen = await t.attachments.list(t.other, noteId);
    expect(seen.ok && seen.value.map((a) => a.canDetach)).toEqual([false]);
    const denied = await t.attachments.detach(t.other, t.links[0]!.id);
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    expect((await t.attachments.detach(t.owner, t.links[0]!.id)).ok).toBe(true);
  });

  it('a shared note never takes a private file', async () => {
    const t = setup();
    const r = await t.attachments.attach(t.owner, await t.note(), t.file(1, 'private'));
    expect(!r.ok && r.error.code).toBe('ATTACHMENT_NOT_ALLOWED');
    expect(t.links).toHaveLength(0);
  });

  it('refuses somebody else’s file and limits a note to ten', async () => {
    const t = setup('private');
    const noteId = await t.note();
    expect(
      (await t.attachments.attach(t.owner, noteId, t.file(1, 'private', t.other.userId))).ok,
    ).toBe(false);
    for (let n = 10; n < 20; n += 1)
      expect((await t.attachments.attach(t.owner, noteId, t.file(n, 'private'))).ok).toBe(true);
    const over = await t.attachments.attach(t.owner, noteId, t.file(30, 'private'));
    expect(!over.ok && over.error.code).toBe('ATTACHMENT_NOT_ALLOWED');
  });

  it('a non-recipient learns nothing and an unknown attachment is NOT_FOUND', async () => {
    const t = setup('private');
    const noteId = await t.note();
    const r = await t.attachments.list(t.other, noteId);
    expect(!r.ok && r.error.code).toBe('NOT_FOUND');
    const d = await t.attachments.detach(t.owner, id(999) as AttachmentId);
    expect(!d.ok && d.error.code).toBe('NOT_FOUND');
    expect((await t.attachments.list(t.owner, id(998) as NoteId)).ok).toBe(false);
  });
});
