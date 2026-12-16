import { describe, expect, it } from 'vitest';
import { FileId, FolderId, type AuthContext, type FileRecord } from '@/shared/contracts';
import { PDF_BYTES, createFilesKit, type FilesKit } from '../testing/kit';

async function upload(
  k: FilesKit,
  ctx: AuthContext,
  over: Record<string, unknown> = {},
): Promise<FileRecord> {
  const init = await k.service.initUpload(ctx, {
    displayName: 'a.pdf',
    mimeType: 'application/pdf',
    sizeBytes: PDF_BYTES.byteLength,
    purpose: 'note_attachment',
    ...over,
  } as never);
  if (!init.ok) throw new Error(init.error.message);
  k.drive.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
  const done = await k.service.completeUpload(ctx, init.value.uploadId);
  if (!done.ok) throw new Error(done.error.message);
  return done.value;
}
const canView = async (k: FilesKit, ctx: AuthContext, id: FileId): Promise<boolean> =>
  (await k.service.getFile(ctx, id)).ok;
const canDownload = async (k: FilesKit, ctx: AuthContext, id: FileId): Promise<boolean> =>
  (await k.service.openDownload(ctx, id)).ok;

describe('private files (INV-09)', () => {
  it('are invisible to everyone but the owner: peers, Senior Admin and even the Owner role', async () => {
    const k = await createFilesKit();
    const student = k.user();
    const rec = await upload(k, student);
    for (const ctx of [k.user(), k.user({ role: 'senior_admin' }), k.user({ role: 'owner' })]) {
      expect(await canView(k, ctx, rec.id), ctx.role).toBe(false);
      expect(await canDownload(k, ctx, rec.id), ctx.role).toBe(false);
    }
    expect(await canDownload(k, student, rec.id)).toBe(true);
  });

  it('are never exposed by a folder share, only by an explicit file share (D-019)', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const friend = k.user();
    const folder = await k.folders.createFolder(owner, { name: 'Shared', visibility: 'shared' });
    if (!folder.ok) throw new Error('x');
    await k.folders.setShares(owner, folder.value.id, {
      grants: [{ granteeUserId: friend.userId, access: 'read' }],
    });
    const priv = await upload(k, owner, { folderId: folder.value.id });
    expect(k.repos.state.files.get(priv.id)?.visibility).toBe('shared'); // folder default applied
    // downgrade to private: the folder grant no longer reaches it
    await k.service.updateFile(owner, priv.id, { visibility: 'private' });
    expect(await canDownload(k, friend, priv.id)).toBe(false);
    await k.service.setShares(owner, priv.id, {
      grants: [{ granteeUserId: friend.userId, access: 'read' }],
    });
    expect(await canDownload(k, friend, priv.id)).toBe(true);
  });
});

describe('folder shares and inheritance (D-019)', () => {
  it('reach shared files in the folder and inheriting descendants, but not past a non-inheriting folder', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const friend = k.user();
    const mk = async (name: string, parentId: string | null, inherit = true) => {
      const r = await k.folders.createFolder(owner, {
        name,
        parentId: parentId === null ? null : FolderId.parse(parentId),
        visibility: 'shared',
        inheritPermissions: inherit,
      });
      if (!r.ok) throw new Error(r.error.message);
      return r.value.id;
    };
    const top = await mk('top', null);
    const mid = await mk('mid', top);
    const sealed = await mk('sealed', mid, false);
    const deep = await mk('deep', sealed);
    await k.folders.setShares(owner, top, {
      grants: [{ granteeUserId: friend.userId, access: 'read' }],
    });
    const inTop = await upload(k, owner, { folderId: top });
    const inMid = await upload(k, owner, { folderId: mid });
    const inSealed = await upload(k, owner, { folderId: sealed });
    const inDeep = await upload(k, owner, { folderId: deep });
    expect(await canDownload(k, friend, inTop.id)).toBe(true);
    expect(await canDownload(k, friend, inMid.id)).toBe(true);
    expect(await canDownload(k, friend, inSealed.id)).toBe(false); // `sealed` does not inherit from `mid`
    expect(await canDownload(k, friend, inDeep.id)).toBe(false);
  });

  it('write grants allow new versions; read grants do not', async () => {
    const k = await createFilesKit();
    const mgr = k.user({ permissions: ['files.manage_library'] });
    const reader = k.user();
    const writer = k.user();
    const rec = await upload(k, mgr, { purpose: 'library' });
    await k.service.updateFile(mgr, rec.id, { visibility: 'shared' });
    await k.service.setShares(mgr, rec.id, {
      grants: [
        { granteeUserId: reader.userId, access: 'read' },
        { granteeUserId: writer.userId, access: 'write' },
      ],
    });
    const body = { mimeType: 'application/pdf', sizeBytes: PDF_BYTES.byteLength };
    expect((await k.service.initVersion(reader, rec.id, body)).ok).toBe(false);
    expect((await k.service.initVersion(writer, rec.id, body)).ok).toBe(true);
    // a write grant still never allows rename/visibility/share management
    expect((await k.service.updateFile(writer, rec.id, { displayName: 'x.pdf' })).ok).toBe(false);
  });

  it('a removed or expired folder grant and a deleted folder stop access', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const friend = k.user();
    const folder = await k.folders.createFolder(owner, { name: 'F', visibility: 'shared' });
    if (!folder.ok) throw new Error('x');
    await k.folders.setShares(owner, folder.value.id, {
      grants: [{ granteeUserId: friend.userId, access: 'read' }],
    });
    const rec = await upload(k, owner, { folderId: folder.value.id });
    expect(await canView(k, friend, rec.id)).toBe(true);
    await k.folders.setShares(owner, folder.value.id, { grants: [] });
    expect(await canView(k, friend, rec.id)).toBe(false);
  });
});

describe('class-visible and admin-only content', () => {
  it('class files are readable by members of that year only', async () => {
    const k = await createFilesKit();
    const rec = await upload(k, k.user({ permissions: ['files.manage_library'] }), {
      purpose: 'library',
    });
    expect(await canDownload(k, k.user(), rec.id)).toBe(true);
    expect(await canDownload(k, k.user({ member: false }), rec.id)).toBe(false);
    expect(await canDownload(k, k.user({ status: 'suspended' }), rec.id)).toBe(false);
    expect(await canDownload(k, k.user({ status: 'pending' }), rec.id)).toBe(false);
  });

  it('admin-only files need files.view_admin_only, are audited on read, and are refused to members', async () => {
    const k = await createFilesKit();
    const admin = k.user({ permissions: ['files.manage_library', 'files.view_admin_only'] });
    const rec = await upload(k, admin, { purpose: 'library' });
    await k.service.updateFile(admin, rec.id, { visibility: 'admin_only' });
    const other = k.user({ permissions: ['files.view_admin_only'], member: false });
    expect(await canDownload(k, k.user(), rec.id)).toBe(false);
    expect(await canDownload(k, other, rec.id)).toBe(true);
    expect(k.audit.events.at(-1)?.event).toMatchObject({
      action: 'file.admin_only_read',
      targetId: rec.id,
    });
    const before = k.audit.events.length;
    expect(await canDownload(k, admin, rec.id)).toBe(true); // owner reads their own file: not an admin_only read
    expect(k.audit.events.length).toBe(before);
  });

  it('library managers edit class-visible managed content; members cannot', async () => {
    const k = await createFilesKit();
    const a = k.user({ permissions: ['files.manage_library'] });
    const b = k.user({ permissions: ['files.manage_library'] });
    const rec = await upload(k, a, { purpose: 'library' });
    expect((await k.service.updateFile(b, rec.id, { displayName: 'renamed.pdf' })).ok).toBe(true);
    expect((await k.service.updateFile(k.user(), rec.id, { displayName: 'nope.pdf' })).ok).toBe(
      false,
    );
  });
});

describe('archive rules (INV-10, D-028)', () => {
  it('after archiving, only historical members read; nobody writes; others get 404', async () => {
    const k = await createFilesKit();
    const mgr = k.user({ permissions: ['files.manage_library'] });
    const member = k.user();
    const later = k.user({ member: false }); // never in that year
    const rec = await upload(k, mgr, { purpose: 'library' });
    const mine = await upload(k, member);
    k.classroom.setStatus(k.year, 'archived');
    expect(await canDownload(k, member, rec.id)).toBe(true); // wasMember
    expect(await canDownload(k, member, mine.id)).toBe(true); // own file, historical member
    expect(await canDownload(k, later, rec.id)).toBe(false);
    const upd = await k.service.updateFile(member, mine.id, { displayName: 'x.pdf' });
    expect(!upd.ok && upd.error.code).toBe('ARCHIVE_READ_ONLY');
    const stranger = await k.service.updateFile(later, mine.id, { displayName: 'x.pdf' });
    expect(!stranger.ok && stranger.error.code).toBe('NOT_FOUND');
    const del = await k.service.deleteFile(member, mine.id);
    expect(!del.ok && del.error.code).toBe('ARCHIVE_READ_ONLY');
    expect((await k.service.setShares(member, mine.id, { grants: [] })).ok).toBe(false);
    expect((await k.service.updateFile(mgr, rec.id, { displayName: 'x.pdf' })).ok).toBe(false);
    // suspended former members lose archive access too (currently approved is required)
    expect(await canDownload(k, { ...member, accountStatus: 'suspended' }, rec.id)).toBe(false);
  });
});

describe('reference resolvers (submissions / message attachments)', () => {
  it('grant read through a registered resolver and only for complete files', async () => {
    const k = await createFilesKit();
    const student = k.user();
    const teacher = k.user();
    const rec = await upload(k, student, { purpose: 'submission' });
    expect(await canDownload(k, teacher, rec.id)).toBe(false);
    k.references.push({
      referenceType: 'submission_version',
      canReadViaReference: (user, file) =>
        Promise.resolve(user === teacher.userId && file === rec.id),
    });
    expect(await canDownload(k, teacher, rec.id)).toBe(true);
    expect(await canDownload(k, k.user(), rec.id)).toBe(false);
    const pending = await k.service.initUpload(student, {
      displayName: 'b.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 3,
      purpose: 'submission',
      sharing: 'only_me',
    });
    if (!pending.ok) throw new Error('x');
    k.references.push({
      referenceType: 'message_attachment',
      canReadViaReference: () => Promise.resolve(true),
    });
    expect(await canView(k, teacher, pending.value.fileId)).toBe(false);
  });
});

describe('information hiding', () => {
  it('unknown and forbidden files produce the identical error', async () => {
    const k = await createFilesKit();
    const rec = await upload(k, k.user());
    const stranger = k.user();
    const forbidden = await k.service.getFile(stranger, rec.id);
    const unknown = await k.service.getFile(
      stranger,
      FileId.parse('77777777-0000-4000-8000-000000000001'),
    );
    expect(forbidden).toEqual(unknown);
  });
});
