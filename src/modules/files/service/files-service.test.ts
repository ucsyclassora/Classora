import { describe, expect, it } from 'vitest';
import {
  FileId,
  type AuthContext,
  type FileRecord,
  type InitUploadRequest,
} from '@/shared/contracts';
import { PDF_BYTES, PNG_BYTES, createFilesKit, type FilesKit } from '../testing/kit';

const req = (over: Partial<InitUploadRequest> = {}): InitUploadRequest => ({
  displayName: 'notes.pdf',
  mimeType: 'application/pdf',
  sizeBytes: PDF_BYTES.byteLength,
  purpose: 'note_attachment',
  sharing: 'class',
  ...over,
});

async function upload(
  k: FilesKit,
  ctx: AuthContext,
  over: Partial<InitUploadRequest> = {},
  bytes: Uint8Array = PDF_BYTES,
): Promise<FileRecord> {
  const init = await k.service.initUpload(ctx, req({ sizeBytes: bytes.byteLength, ...over }));
  if (!init.ok) throw new Error(`init failed: ${init.error.message}`);
  k.drive.simulateUpload(init.value.resumableUploadUrl, bytes);
  const done = await k.service.completeUpload(ctx, init.value.uploadId);
  if (!done.ok) throw new Error(`complete failed: ${done.error.message}`);
  return done.value;
}

describe('initUpload', () => {
  it('creates a pending file + version + encrypted session and returns the contract response', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const r = await k.service.initUpload(ctx, req());
    if (!r.ok) throw new Error('x');
    expect(r.value.resumableUploadUrl).toMatch(/^https:\/\/www\.googleapis\.com\//);
    const session = [...k.repos.state.sessions.values()][0];
    expect(session?.sessionUriCiphertext).not.toContain('googleapis');
    expect(session?.state).toBe('open');
    const file = k.repos.state.files.get(r.value.fileId);
    expect(file).toMatchObject({
      ownerId: ctx.userId,
      visibility: 'private',
      purpose: 'note_attachment',
      academicYearId: k.year,
    });
    expect([...k.repos.state.versions.values()][0]?.uploadState).toBe('pending');
    // The Drive object name is opaque, never the user's file name.
    expect([...k.drive.sessions.values()][0]?.input.objectName).toMatch(/^cls_/);
  });

  it('rejects pending accounts, bad names, disallowed types and oversize declarations', async () => {
    const k = await createFilesKit({ policy: { maxFileBytes: 1000 } });
    const code = async (ctx: AuthContext, r: Partial<InitUploadRequest>) => {
      const x = await k.service.initUpload(ctx, req(r));
      return x.ok ? 'OK' : x.error.code;
    };
    expect(await code(k.user({ status: 'pending' }), {})).toBe('ACCOUNT_PENDING');
    expect(await code(k.user(), { displayName: '../x.pdf' })).toBe('VALIDATION_FAILED');
    expect(
      await code(k.user(), { displayName: 'a.exe', mimeType: 'application/x-msdownload' }),
    ).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(await code(k.user(), { sizeBytes: 1001 })).toBe('PAYLOAD_TOO_LARGE');
    expect(k.drive.sessions.size).toBe(0); // nothing was created at Drive for rejected requests
  });

  it('enforces year rules: archived year is read-only, non-members are refused, avatars are year-independent', async () => {
    const k = await createFilesKit();
    const archived = k.classroom.addYear('archived');
    const ctx = k.user();
    k.classroom.addMember(ctx.userId, archived);
    const a = await k.service.initUpload(ctx, req({ academicYearId: archived }));
    expect(!a.ok && a.error.code).toBe('ARCHIVE_READ_ONLY');
    const outsider = k.user({ member: false });
    const b = await k.service.initUpload(outsider, req());
    expect(!b.ok && b.error.code).toBe('FORBIDDEN');
    const c = await k.service.initUpload(
      ctx,
      req({
        purpose: 'avatar',
        displayName: 'me.png',
        mimeType: 'image/png',
        academicYearId: k.year,
      }),
    );
    expect(!c.ok && c.error.code).toBe('VALIDATION_FAILED');
    const d = await k.service.initUpload(
      outsider,
      req({ purpose: 'avatar', displayName: 'me.png', mimeType: 'image/png' }),
    );
    expect(d.ok).toBe(true);
    expect(k.repos.state.files.get(d.ok ? d.value.fileId : '')?.academicYearId).toBeNull();
  });

  it('requires the managing permission for library and lesson resources', async () => {
    const k = await createFilesKit();
    const lib = await k.service.initUpload(k.user(), req({ purpose: 'library' }));
    expect(!lib.ok && lib.error.code).toBe('FORBIDDEN');
    const ok1 = await k.service.initUpload(
      k.user({ permissions: ['files.manage_library'], member: false }),
      req({ purpose: 'library' }),
    );
    expect(ok1.ok).toBe(true);
    const ok2 = await k.service.initUpload(
      k.user({ permissions: ['lessons.manage'] }),
      req({ purpose: 'lesson_resource' }),
    );
    expect(ok2.ok).toBe(true);
  });

  it('applies the per-user quota, the concurrent-open-upload cap and the init rate limit', async () => {
    const k = await createFilesKit({ policy: { perUserQuotaBytes: 40, maxOpenUploadsPerUser: 2 } });
    const ctx = k.user();
    await upload(k, ctx);
    await upload(k, ctx);
    const over = await k.service.initUpload(ctx, req({ sizeBytes: 20 }));
    expect(!over.ok && over.error.message).toBe('files.quota_exceeded');

    const k2 = await createFilesKit({ policy: { maxOpenUploadsPerUser: 2 } });
    const c2 = k2.user();
    expect((await k2.service.initUpload(c2, req())).ok).toBe(true);
    expect((await k2.service.initUpload(c2, req())).ok).toBe(true);
    const third = await k2.service.initUpload(c2, req());
    expect(!third.ok && third.error.code).toBe('RATE_LIMITED');

    const k3 = await createFilesKit({ policy: { maxOpenUploadsPerUser: 1000 } });
    const c3 = k3.user();
    let last = 'OK';
    for (let i = 0; i < 21; i += 1) {
      const r = await k3.service.initUpload(c3, req());
      last = r.ok ? 'OK' : r.error.code;
    }
    expect(last).toBe('RATE_LIMITED');
  });

  it('does not persist anything when Drive refuses the session', async () => {
    const k = await createFilesKit();
    k.drive.failNext('createSession');
    const r = await k.service.initUpload(k.user(), req());
    expect(!r.ok && r.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(
      k.repos.state.files.size + k.repos.state.versions.size + k.repos.state.sessions.size,
    ).toBe(0);
  });

  it('keeps a file in a writable folder of the same year only', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const folder = await k.folders.createFolder(ctx, { name: 'Week 1' });
    if (!folder.ok) throw new Error('x');
    expect((await k.service.initUpload(ctx, req({ folderId: folder.value.id }))).ok).toBe(true);
    const other = k.user();
    const denied = await k.service.initUpload(other, req({ folderId: folder.value.id }));
    expect(!denied.ok && denied.error.code).toBe('NOT_FOUND');
  });
});

describe('completeUpload (server-side verification)', () => {
  it('verifies the Drive object, commits atomically and exposes only the shared FileRecord', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const rec = await upload(k, ctx);
    expect(rec).toMatchObject({
      uploadState: 'complete',
      mimeType: 'application/pdf',
      sizeBytes: PDF_BYTES.byteLength,
      versionNo: 1,
      ownerId: ctx.userId,
    });
    expect(rec.downloadPath).toBe(`/api/v1/files/${rec.id}/download`);
    expect(JSON.stringify(rec)).not.toMatch(/drv_|googleapis|sessionUri|driveFileId/);
    expect([...k.repos.state.sessions.values()][0]?.state).toBe('completed');
    expect(k.repos.state.driveObjects.size).toBe(1);
  });

  it('is idempotent once completed and refuses other users with 404', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const init = await k.service.initUpload(ctx, req());
    if (!init.ok) throw new Error('x');
    k.drive.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
    const first = await k.service.completeUpload(ctx, init.value.uploadId);
    const again = await k.service.completeUpload(ctx, init.value.uploadId);
    expect(first.ok && again.ok && again.value.id === first.value.id).toBe(true);
    const other = await k.service.completeUpload(k.user(), init.value.uploadId);
    expect(!other.ok && other.error.code).toBe('NOT_FOUND');
  });

  it('answers UPLOAD_NOT_VERIFIED while the bytes have not arrived and stays retryable', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const init = await k.service.initUpload(ctx, req());
    if (!init.ok) throw new Error('x');
    const early = await k.service.completeUpload(ctx, init.value.uploadId);
    expect(!early.ok && early.error.code).toBe('UPLOAD_NOT_VERIFIED');
    k.drive.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
    expect((await k.service.completeUpload(ctx, init.value.uploadId)).ok).toBe(true);
  });

  it('keeps the upload retryable after a transient Drive failure', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const init = await k.service.initUpload(ctx, req());
    if (!init.ok) throw new Error('x');
    k.drive.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
    k.drive.failNext('find');
    expect((await k.service.completeUpload(ctx, init.value.uploadId)).ok).toBe(false);
    k.drive.failNext('head');
    expect((await k.service.completeUpload(ctx, init.value.uploadId)).ok).toBe(false);
    expect((await k.service.completeUpload(ctx, init.value.uploadId)).ok).toBe(true);
  });

  it('fails a size mismatch and trashes the Drive object', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const init = await k.service.initUpload(ctx, req({ sizeBytes: 999 }));
    if (!init.ok) throw new Error('x');
    const obj = k.drive.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
    const r = await k.service.completeUpload(ctx, init.value.uploadId);
    expect(!r.ok && r.error.code).toBe('UPLOAD_NOT_VERIFIED');
    expect(k.drive.objects.get(obj.driveFileId)?.trashed).toBe(true);
    expect([...k.repos.state.versions.values()][0]?.uploadState).toBe('failed');
    expect([...k.repos.state.sessions.values()][0]?.state).toBe('failed');
  });

  it('quarantines content whose bytes contradict the declared type (executable named .pdf)', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const exe = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0]);
    const init = await k.service.initUpload(ctx, req({ sizeBytes: exe.byteLength }));
    if (!init.ok) throw new Error('x');
    const obj = k.drive.simulateUpload(init.value.resumableUploadUrl, exe);
    const r = await k.service.completeUpload(ctx, init.value.uploadId);
    expect(!r.ok && r.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect([...k.repos.state.versions.values()][0]?.uploadState).toBe('quarantined');
    expect(k.drive.objects.get(obj.driveFileId)?.trashed).toBe(true);
    const rec = await k.service.getFile(
      ctx,
      FileId.parse([...k.repos.state.files.keys()][0] ?? ''),
    );
    expect(rec.ok && rec.value.uploadState).toBe('quarantined');
    expect(
      (await k.service.openDownload(ctx, FileId.parse([...k.repos.state.files.keys()][0] ?? '')))
        .ok,
    ).toBe(false);
  });

  it('quarantines a PNG declared as a PDF and HTML smuggled as text', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    for (const [bytes, over] of [
      [PNG_BYTES, {}],
      [
        new TextEncoder().encode('<html><script>x</script></html>'),
        { displayName: 'a.txt', mimeType: 'text/plain' },
      ],
    ] as const) {
      const init = await k.service.initUpload(ctx, req({ sizeBytes: bytes.byteLength, ...over }));
      if (!init.ok) throw new Error('x');
      k.drive.simulateUpload(init.value.resumableUploadUrl, bytes);
      const r = await k.service.completeUpload(ctx, init.value.uploadId);
      expect(!r.ok && r.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    }
  });

  it('rejects an expired session and an archived year at completion', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const init = await k.service.initUpload(ctx, req());
    if (!init.ok) throw new Error('x');
    k.drive.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
    k.classroom.setStatus(k.year, 'archived');
    const a = await k.service.completeUpload(ctx, init.value.uploadId);
    expect(!a.ok && a.error.code).toBe('ARCHIVE_READ_ONLY');
    k.classroom.setStatus(k.year, 'active');
    k.clock.advance(25 * 3600 * 1000);
    const b = await k.service.completeUpload(ctx, init.value.uploadId);
    expect(!b.ok && b.error.message).toBe('files.upload_expired');
  });

  it('fails when two Drive objects carry the same marker', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const init = await k.service.initUpload(ctx, req());
    if (!init.ok) throw new Error('x');
    k.drive.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
    k.drive.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
    const r = await k.service.completeUpload(ctx, init.value.uploadId);
    expect(!r.ok && r.error.code).toBe('UPLOAD_NOT_VERIFIED');
  });

  it('re-checks quota at completion, not only at init', async () => {
    const k = await createFilesKit({ policy: { perUserQuotaBytes: 40 } });
    const ctx = k.user();
    // All three pass the init pre-check (nothing is complete yet): 15 bytes each, quota 40.
    const inits = [
      await k.service.initUpload(ctx, req()),
      await k.service.initUpload(ctx, req()),
      await k.service.initUpload(ctx, req()),
    ];
    for (const i of inits) {
      if (!i.ok) throw new Error('init should pass the pre-check');
      k.drive.simulateUpload(i.value.resumableUploadUrl, PDF_BYTES);
    }
    const [a, b, c] = inits;
    if (!a?.ok || !b?.ok || !c?.ok) throw new Error('x');
    expect((await k.service.completeUpload(ctx, a.value.uploadId)).ok).toBe(true);
    expect((await k.service.completeUpload(ctx, b.value.uploadId)).ok).toBe(true);
    const third = await k.service.completeUpload(ctx, c.value.uploadId);
    expect(!third.ok && third.error.message).toBe('files.quota_exceeded');
    expect(
      [...k.repos.state.versions.values()].filter((v) => v.uploadState === 'failed'),
    ).toHaveLength(1);
  });
});

describe('cancel, resume and cleanup', () => {
  it('cancel closes the session, trashes stray bytes and is idempotent; others get 404', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const init = await k.service.initUpload(ctx, req());
    if (!init.ok) throw new Error('x');
    const obj = k.drive.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
    expect((await k.service.cancelUpload(k.user(), init.value.uploadId)).ok).toBe(false);
    expect((await k.service.cancelUpload(ctx, init.value.uploadId)).ok).toBe(true);
    expect((await k.service.cancelUpload(ctx, init.value.uploadId)).ok).toBe(true);
    expect(k.drive.objects.get(obj.driveFileId)?.trashed).toBe(true);
    const done = await k.service.completeUpload(ctx, init.value.uploadId);
    expect(!done.ok && done.error.message).toBe('files.upload_not_open');
  });

  it('resumeUpload re-derives the response for the owner only', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const init = await k.service.initUpload(ctx, req());
    if (!init.ok) throw new Error('x');
    const again = await k.service.resumeUpload(ctx, init.value.uploadId);
    expect(again.ok && again.value.resumableUploadUrl).toBe(init.value.resumableUploadUrl);
    expect((await k.service.resumeUpload(k.user(), init.value.uploadId)).ok).toBe(false);
  });

  it('expireStaleUploads fails abandoned sessions', async () => {
    const k = await createFilesKit();
    const init = await k.service.initUpload(k.user(), req());
    if (!init.ok) throw new Error('x');
    k.clock.advance(25 * 3600 * 1000);
    expect(await k.service.expireStaleUploads()).toBe(1);
    expect([...k.repos.state.sessions.values()][0]?.state).toBe('expired');
    expect([...k.repos.state.versions.values()][0]?.uploadState).toBe('failed');
  });
});

describe('download', () => {
  it('streams bytes for the owner with a safe plan; supports ranges', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const rec = await upload(k, ctx);
    const plan = await k.service.openDownload(ctx, rec.id);
    if (!plan.ok) throw new Error('x');
    expect(plan.value).toMatchObject({
      contentType: 'application/pdf',
      inline: false,
      fileName: 'notes.pdf',
    });
    const bytes = new Uint8Array(await new Response(plan.value.stream.body).arrayBuffer());
    expect(Array.from(bytes)).toEqual(Array.from(PDF_BYTES));
    const part = await k.service.openDownload(ctx, rec.id, { start: 2, end: 4 });
    expect(part.ok && [part.value.stream.status, part.value.stream.contentRange]).toEqual([
      206,
      `bytes 2-4/${String(PDF_BYTES.byteLength)}`,
    ]);
  });

  it('answers 404 (never 403) to strangers and for deleted files', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const rec = await upload(k, owner);
    const stranger = await k.service.openDownload(k.user(), rec.id);
    expect(!stranger.ok && stranger.error.code).toBe('NOT_FOUND');
    const missing = await k.service.openDownload(
      owner,
      FileId.parse('99999999-0000-4000-8000-000000000001'),
    );
    expect(!missing.ok && missing.error.code).toBe('NOT_FOUND');
    await k.service.deleteFile(owner, rec.id);
    const gone = await k.service.openDownload(owner, rec.id);
    expect(!gone.ok && gone.error.code).toBe('NOT_FOUND');
  });

  it('re-authorizes on every request: revoking a share or suspending the account stops access immediately', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const grantee = k.user();
    const rec = await upload(k, owner);
    await k.service.setShares(owner, rec.id, {
      grants: [{ granteeUserId: grantee.userId, access: 'read' }],
    });
    expect((await k.service.openDownload(grantee, rec.id)).ok).toBe(true);
    await k.service.setShares(owner, rec.id, { grants: [] });
    expect((await k.service.openDownload(grantee, rec.id)).ok).toBe(false);
    expect(
      (await k.service.openDownload({ ...owner, accountStatus: 'suspended' }, rec.id)).ok,
    ).toBe(false);
  });

  it('does not leak Drive failures: a missing object surfaces as a safe upstream error', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const rec = await upload(k, ctx);
    k.drive.failNext('stream');
    const r = await k.service.openDownload(ctx, rec.id);
    expect(!r.ok && r.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(JSON.stringify(r)).not.toMatch(/drv_/);
  });
});

describe('update / delete / versions / shares', () => {
  it('rename keeps the type; visibility changes are rule-checked and audited', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const rec = await upload(k, ctx);
    const renamed = await k.service.updateFile(ctx, rec.id, { displayName: 'မြန်မာ.pdf' });
    expect(renamed.ok && renamed.value.displayName).toBe('မြန်မာ.pdf');
    const wrongType = await k.service.updateFile(ctx, rec.id, { displayName: 'x.exe' });
    expect(!wrongType.ok && wrongType.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    const vis = await k.service.updateFile(ctx, rec.id, { visibility: 'shared' });
    expect(vis.ok && vis.value.visibility).toBe('shared');
    expect(k.audit.events.at(-1)?.event).toMatchObject({
      action: 'file.visibility_changed',
      metadata: { from: 'private', to: 'shared' },
    });
    const classVis = await k.service.updateFile(ctx, rec.id, { visibility: 'class' });
    expect(!classVis.ok && classVis.error.code).toBe('VALIDATION_FAILED');
    const adminOnly = await k.service.updateFile(ctx, rec.id, { visibility: 'admin_only' });
    expect(adminOnly.ok).toBe(false);
    expect((await k.service.updateFile(k.user(), rec.id, { displayName: 'hijack.pdf' })).ok).toBe(
      false,
    );
  });

  it('soft-deletes (owner) and moderates class-visible files only (files.moderate)', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const mod = k.user({ permissions: ['files.moderate'] });
    const priv = await upload(k, owner);
    expect((await k.service.deleteFile(mod, priv.id)).ok).toBe(false); // private: no moderation, 404
    expect(k.repos.state.files.get(priv.id)?.deletedAt).toBeNull();
    const lib = await upload(k, k.user({ permissions: ['files.manage_library'] }), {
      purpose: 'library',
    });
    expect((await k.service.deleteFile(mod, lib.id)).ok).toBe(true);
    expect(k.audit.events.at(-1)?.event.action).toBe('file.moderated_removed');
    expect((await k.service.deleteFile(owner, priv.id)).ok).toBe(true);
    expect(k.audit.events.at(-1)?.event.action).toBe('file.deleted');
    expect((await k.service.getFile(owner, priv.id)).ok).toBe(false);
    // Drive bytes are retained (recoverable); only the archive workflow may ever delete permanently.
    expect(k.drive.calls).not.toContain('delete');
  });

  it('versions: manager uploads v2 of a library file; submissions are never versionable', async () => {
    const k = await createFilesKit();
    const mgr = k.user({ permissions: ['files.manage_library'] });
    const v1 = await upload(k, mgr, { purpose: 'library' });
    const init = await k.service.initVersion(mgr, v1.id, {
      mimeType: 'application/pdf',
      sizeBytes: PDF_BYTES.byteLength,
    });
    if (!init.ok) throw new Error('x');
    expect(init.value.fileId).toBe(v1.id);
    k.drive.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
    const done = await k.service.completeUpload(mgr, init.value.uploadId);
    expect(done.ok && done.value.versionNo).toBe(2);
    const student = k.user();
    const sub = await upload(k, student, { purpose: 'submission' });
    const bad = await k.service.initVersion(student, sub.id, {
      mimeType: 'application/pdf',
      sizeBytes: 5,
    });
    expect(!bad.ok && bad.error.message).toBe('files.not_versionable');
  });

  it('shares: owner only, approved + eligible grantees, no self/duplicate/expired, audited', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const friend = k.user();
    const outsider = k.user({ member: false });
    const rec = await upload(k, owner);
    const set = (
      ctx: AuthContext,
      grants: {
        granteeUserId: typeof friend.userId;
        access?: 'read' | 'write';
        expiresAt?: string | null;
      }[],
    ) =>
      k.service.setShares(ctx, rec.id, {
        grants: grants.map((g) => ({ access: 'read' as const, ...g })),
      });
    expect((await set(friend, [])).ok).toBe(false);
    expect((await set(owner, [{ granteeUserId: owner.userId }])).ok).toBe(false);
    expect(
      (await set(owner, [{ granteeUserId: friend.userId }, { granteeUserId: friend.userId }])).ok,
    ).toBe(false);
    expect((await set(owner, [{ granteeUserId: outsider.userId }])).ok).toBe(false);
    k.accountStatuses.set(friend.userId, 'suspended');
    expect((await set(owner, [{ granteeUserId: friend.userId }])).ok).toBe(false);
    k.accountStatuses.set(friend.userId, 'approved');
    expect(
      (await set(owner, [{ granteeUserId: friend.userId, expiresAt: '2020-01-01T00:00:00.000Z' }]))
        .ok,
    ).toBe(false);
    const ok1 = await set(owner, [
      { granteeUserId: friend.userId, expiresAt: '2027-01-01T00:00:00.000Z' },
    ]);
    expect(ok1.ok && ok1.value).toHaveLength(1);
    expect(k.audit.events.at(-1)?.event).toMatchObject({
      action: 'file.shared',
      metadata: { added: 1, revoked: 0 },
    });
    await set(owner, []);
    expect(k.audit.events.at(-1)?.event).toMatchObject({
      action: 'file.unshared',
      metadata: { revoked: 1 },
    });
    // expired grants stop working by themselves
    await set(owner, [{ granteeUserId: friend.userId, expiresAt: '2026-09-01T09:00:00.000Z' }]);
    expect((await k.service.getFile(friend, rec.id)).ok).toBe(true);
    k.clock.advance(2 * 3600 * 1000);
    expect((await k.service.getFile(friend, rec.id)).ok).toBe(false);
  });

  it('cannot share admin-only files', async () => {
    const k = await createFilesKit();
    const admin = k.user({ permissions: ['files.manage_library', 'files.view_admin_only'] });
    const rec = await upload(k, admin, { purpose: 'library' });
    expect((await k.service.updateFile(admin, rec.id, { visibility: 'admin_only' })).ok).toBe(true);
    const r = await k.service.setShares(admin, rec.id, { grants: [] });
    expect(!r.ok && r.error.message).toBe('files.cannot_share_admin_only');
  });
});

describe('listing', () => {
  it("lists own files newest-first with a working cursor and never lists others' private files", async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const made: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      k.clock.advance(1000);
      made.push((await upload(k, ctx, { displayName: `f${String(i)}.pdf` })).id);
    }
    await upload(k, k.user());
    const p1 = await k.service.listFiles(ctx, { limit: 2, scope: 'mine' });
    if (!p1.ok) throw new Error('x');
    expect(p1.value.items.map((f) => f.displayName)).toEqual(['f4.pdf', 'f3.pdf']);
    const p2 = await k.service.listFiles(ctx, {
      limit: 2,
      scope: 'mine',
      cursor: p1.value.nextCursor ?? '',
    });
    expect(p2.ok && p2.value.items.map((f) => f.displayName)).toEqual(['f2.pdf', 'f1.pdf']);
    const p3 = await k.service.listFiles(ctx, {
      limit: 2,
      scope: 'mine',
      cursor: p2.ok ? (p2.value.nextCursor ?? '') : '',
    });
    expect(p3.ok && [p3.value.items.length, p3.value.nextCursor]).toEqual([1, null]);
    const bad = await k.service.listFiles(ctx, { limit: 2, scope: 'mine', cursor: '!!!' });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
  });

  it('library lists class-visible files to year members; shared scope lists what was shared with me', async () => {
    const k = await createFilesKit();
    const mgr = k.user({ permissions: ['files.manage_library'] });
    const lib = await upload(k, mgr, { purpose: 'library' });
    const reader = k.user();
    const l = await k.service.listFiles(reader, { limit: 10, scope: 'library' });
    expect(l.ok && l.value.items.map((f) => f.id)).toEqual([lib.id]);
    const outsider = k.user({ member: false });
    const o = await k.service.listFiles(outsider, { limit: 10, scope: 'library' });
    expect(o.ok && o.value.items).toHaveLength(0);
    const owner = k.user();
    const priv = await upload(k, owner);
    await k.service.setShares(owner, priv.id, {
      grants: [{ granteeUserId: reader.userId, access: 'read' }],
    });
    const s = await k.service.listFiles(reader, { limit: 10, scope: 'shared' });
    expect(s.ok && s.value.items.map((f) => f.id)).toEqual([priv.id]);
  });
});

describe('FilesPort', () => {
  it('assertAttachable: owner-only, complete, purpose must match, year must be writable', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const rec = await upload(k, ctx, { purpose: 'message_attachment' });
    expect((await k.port.assertAttachable(ctx, rec.id, 'message_attachment')).ok).toBe(true);
    const wrongPurpose = await k.port.assertAttachable(ctx, rec.id, 'submission');
    expect(!wrongPurpose.ok && wrongPurpose.error.code).toBe('VALIDATION_FAILED');
    expect((await k.port.assertAttachable(k.user(), rec.id, 'message_attachment')).ok).toBe(false);
    const init = await k.service.initUpload(ctx, req({ purpose: 'message_attachment' }));
    if (!init.ok) throw new Error('x');
    const pending = await k.port.assertAttachable(ctx, init.value.fileId, 'message_attachment');
    expect(!pending.ok && pending.error.message).toBe('files.upload_not_complete');
    k.classroom.setStatus(k.year, 'archived');
    const archived = await k.port.assertAttachable(ctx, rec.id, 'message_attachment');
    expect(!archived.ok && archived.error.code).toBe('ARCHIVE_READ_ONLY');
  });

  it('canRead / describe follow the same access decision', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const rec = await upload(k, owner);
    expect(await k.port.canRead(owner, rec.id)).toBe(true);
    expect(await k.port.canRead(k.user(), rec.id)).toBe(false);
    expect((await k.port.describe(owner, rec.id)).ok).toBe(true);
    expect((await k.port.describe(k.user(), rec.id)).ok).toBe(false);
  });
});
