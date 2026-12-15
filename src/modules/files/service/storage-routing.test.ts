import { describe, expect, it } from 'vitest';
import type { AuthContext, FileRecord } from '@/shared/contracts';
import { InitUploadWithPrivacyRequest } from '../schemas';
import { PDF_BYTES, createFilesKit, type FilesKit } from '../testing/kit';

const body = (over: Record<string, unknown> = {}) => ({
  displayName: 'revision.pdf',
  mimeType: 'application/pdf',
  sizeBytes: PDF_BYTES.byteLength,
  purpose: 'note_attachment',
  privacy: 'private',
  ...over,
});

async function upload(
  k: FilesKit,
  ctx: AuthContext,
  over: Record<string, unknown> = {},
): Promise<FileRecord> {
  const init = await k.service.initUpload(ctx, body(over) as never);
  if (!init.ok) throw new Error(init.error.message);
  k.storage.simulateUpload(init.value.resumableUploadUrl, PDF_BYTES);
  const done = await k.service.completeUpload(ctx, init.value.uploadId);
  if (!done.ok) throw new Error(done.error.message);
  return done.value;
}

const placementOf = (k: FilesKit, id: string) => k.repos.state.files.get(id as never)?.storage;

describe('two-destination upload routing (shared -> Owner Drive, private -> own Personal Drive)', () => {
  it('stores a "shared" upload in the Owner Drive', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const rec = await upload(k, a, { privacy: 'shared' });
    const p = placementOf(k, rec.id);
    expect(p?.storageType).toBe('owner_drive');
    expect(k.storage.ownerDrive.objects.size).toBe(1);
    expect(k.storage.personalDrive(a.userId).objects.size).toBe(0);
    expect(rec.visibility).toBe('shared');
  });

  it('stores a "private" upload in the uploader\'s own Personal Drive, never the Owner Drive', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const b = k.user();
    const rec = await upload(k, a, { privacy: 'private' });
    const p = placementOf(k, rec.id);
    expect(p?.storageType).toBe('personal_drive');
    expect(p?.storageOwnerId).toBe(a.userId);
    expect(k.storage.personalDrive(a.userId).objects.size).toBe(1);
    expect(k.storage.personalDrive(b.userId).objects.size).toBe(0);
    expect(k.storage.ownerDrive.objects.size).toBe(0);
    expect(rec.visibility).toBe('private');
  });

  it('the connection recorded on the file is the uploader\'s own connection, not the Owner\'s', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const rec = await upload(k, a, { privacy: 'private' });
    const conn = await k.storage.store.getById(placementOf(k, rec.id)?.driveConnectionId ?? '');
    expect(conn?.kind).toBe('personal');
    expect(conn?.ownerUserId).toBe(a.userId);
  });

  it('two members in the same shared area keep their private files in their own Drives', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const b = k.user();
    const shared = await upload(k, a, { privacy: 'shared' });
    const aPriv = await upload(k, a, { privacy: 'private' });
    const bPriv = await upload(k, b, { privacy: 'private' });
    expect(placementOf(k, shared.id)?.storageType).toBe('owner_drive');
    expect(placementOf(k, aPriv.id)?.storageOwnerId).toBe(a.userId);
    expect(placementOf(k, bPriv.id)?.storageOwnerId).toBe(b.userId);
    expect(k.storage.ownerDrive.objects.size).toBe(1);
    expect(k.storage.personalDrive(a.userId).objects.size).toBe(1);
    expect(k.storage.personalDrive(b.userId).objects.size).toBe(1);
  });
});

describe('missing connections stop the upload (no fallback, no widening)', () => {
  it('private without a connected Personal Drive: stops, creates nothing, never uses the Owner Drive', async () => {
    const k = await createFilesKit();
    const a = k.user({ personalDrive: false });
    const r = await k.service.initUpload(a, body({ privacy: 'private' }) as never);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('PRECONDITION_FAILED');
      expect(r.error.message).toBe('drive.personal_not_connected');
    }
    expect(k.repos.state.files.size).toBe(0);
    expect(k.repos.state.sessions.size).toBe(0);
    expect(k.storage.ownerDrive.sessions.size).toBe(0);
    expect(k.storage.ownerDrive.calls).toEqual([]);
  });

  it('the Owner token can never stand in for a member (another member\'s Drive is not used either)', async () => {
    const k = await createFilesKit();
    const a = k.user({ personalDrive: false });
    const b = k.user(); // b has a Personal Drive; a must not be routed to it
    const r = await k.service.initUpload(a, body({ privacy: 'private' }) as never);
    expect(r.ok).toBe(false);
    expect(k.storage.personalDrive(b.userId).sessions.size).toBe(0);
  });

  it('shared with an unusable Owner Drive: stops with owner_unavailable, never uses a Personal Drive', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const owner = [...k.storage.store.records].find((r) => r.kind === 'owner');
    if (owner === undefined) throw new Error('owner connection missing');
    await k.storage.setStatus(owner.id, 'revoked');
    const r = await k.service.initUpload(a, body({ privacy: 'shared' }) as never);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('SERVICE_UNAVAILABLE');
      expect(r.error.message).toBe('drive.owner_unavailable');
    }
    expect(k.storage.personalDrive(a.userId).sessions.size).toBe(0);
    expect(k.repos.state.files.size).toBe(0);
  });
});

describe('request validation: storage is derived on the server, never supplied by the client', () => {
  it('requires an explicit privacy value (no silent default)', () => {
    const { privacy: _omit, ...rest } = body();
    expect(InitUploadWithPrivacyRequest.safeParse(rest).success).toBe(false);
    expect(InitUploadWithPrivacyRequest.safeParse(body()).success).toBe(true);
  });

  it('rejects client-supplied storage_type / storage_owner_id / drive_connection_id (any spelling used by the app)', () => {
    for (const extra of [
      { storageType: 'owner_drive' },
      { storageOwnerId: '00000000-0000-4000-8000-000000000001' },
      { driveConnectionId: 'c1' },
      { storage_type: 'owner_drive' },
    ]) {
      expect(InitUploadWithPrivacyRequest.safeParse(body(extra)).success).toBe(false);
    }
  });

  it('rejects an unknown privacy value', () => {
    expect(InitUploadWithPrivacyRequest.safeParse(body({ privacy: 'public' })).success).toBe(false);
  });

  it('"private" is only allowed for study uploads (note_attachment)', async () => {
    const k = await createFilesKit();
    const mgr = k.user({ permissions: ['files.manage_library'] });
    for (const purpose of ['library', 'lesson_resource', 'avatar', 'submission', 'message_attachment'] as const) {
      const r = await k.service.initUpload(
        mgr,
        body({ purpose, privacy: 'private', ...(purpose === 'avatar' ? { mimeType: 'image/png', displayName: 'a.png' } : {}) }) as never,
      );
      expect(r.ok).toBe(false);
    }
    expect(k.storage.ownerDrive.sessions.size).toBe(0);
  });

  it('audience-bound purposes (submission, message_attachment) go to the Owner Drive but stay access-private', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const rec = await upload(k, a, { purpose: 'message_attachment', privacy: 'shared' });
    expect(placementOf(k, rec.id)?.storageType).toBe('owner_drive');
    expect(rec.visibility).toBe('private');
  });
});

describe('privacy is enforced on every read (not by hiding UI)', () => {
  it('other members and admins cannot see, fetch or list a private study file', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const b = k.user();
    const admin = k.user({ role: 'admin', permissions: ['files.manage_library'] });
    const rec = await upload(k, a, { privacy: 'private' });
    for (const other of [b, admin]) {
      expect((await k.service.getFile(other, rec.id)).ok).toBe(false);
      expect((await k.service.openDownload(other, rec.id)).ok).toBe(false);
      const list = await k.service.listFiles(other, { limit: 50, scope: 'mine' });
      expect(list.ok && list.value.items.some((f) => f.id === rec.id)).toBe(false);
    }
    expect((await k.service.getFile(a, rec.id)).ok).toBe(true);
  });

  it('a visibility change may not cross the storage boundary (no silent move to the Owner Drive)', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const rec = await upload(k, a, { privacy: 'private' });
    const r = await k.service.updateFile(a, rec.id, { visibility: 'shared' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toBe('files.storage_mismatch');
    expect(k.repos.state.files.get(rec.id)?.visibility).toBe('private');
    expect(k.storage.ownerDrive.objects.size).toBe(0);
  });

  it('nobody may add a version to another member\'s Personal Drive file', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const b = k.user();
    const rec = await upload(k, a, { privacy: 'private' });
    const r = await k.service.initVersion(b, rec.id, { mimeType: 'application/pdf', sizeBytes: 5 });
    expect(r.ok).toBe(false);
    expect(k.storage.personalDrive(b.userId).sessions.size).toBe(0);
  });
});

describe('disconnect and reconnect of a Personal Drive', () => {
  it('after disconnect: file rows survive, nothing moves to the Owner Drive, downloads and new private uploads stop', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const rec = await upload(k, a, { privacy: 'private' });
    const conn = placementOf(k, rec.id)?.driveConnectionId ?? '';
    await k.storage.setStatus(conn, 'revoked');

    expect(k.repos.state.files.get(rec.id)).toBeDefined();
    expect(k.storage.personalDrive(a.userId).objects.size).toBe(1); // the member's Drive files are untouched
    expect(k.storage.ownerDrive.objects.size).toBe(0);
    const dl = await k.service.openDownload(a, rec.id);
    expect(dl.ok).toBe(false);
    if (!dl.ok) expect(dl.error.message).toBe('drive.personal_not_connected');
    const up = await k.service.initUpload(a, body() as never);
    expect(up.ok).toBe(false);
    expect(k.storage.ownerDrive.sessions.size).toBe(0);
  });

  it('reconnecting the SAME Google account restores access to earlier private files', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const rec = await upload(k, a, { privacy: 'private' });
    await k.storage.setStatus(placementOf(k, rec.id)?.driveConnectionId ?? '', 'revoked');
    k.storage.connectPersonal(a.userId); // same account label as before
    expect((await k.service.openDownload(a, rec.id)).ok).toBe(true);
  });

  it('reconnecting a DIFFERENT Google account does not expose or reuse the earlier files', async () => {
    const k = await createFilesKit();
    const a = k.user();
    const rec = await upload(k, a, { privacy: 'private' });
    await k.storage.setStatus(placementOf(k, rec.id)?.driveConnectionId ?? '', 'revoked');
    k.storage.connectPersonal(a.userId, 'someone-else@example.test');
    expect((await k.service.openDownload(a, rec.id)).ok).toBe(false);
  });
});
