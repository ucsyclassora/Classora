import { describe, expect, it } from 'vitest';
import type { AuthContext, FolderId } from '@/shared/contracts';
import { createFilesKit } from '../testing/kit';

describe('folders', () => {
  it('creates nested folders in the active year with unique sibling names (case-insensitive)', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const a = await k.folders.createFolder(ctx, { name: ' မြန်မာ ' });
    if (!a.ok) throw new Error('x');
    expect(a.value.name).toBe('မြန်မာ');
    const dup = await k.folders.createFolder(ctx, { name: 'မြန်မာ' });
    expect(!dup.ok && dup.error.message).toBe('folders.name_taken');
    const child = await k.folders.createFolder(ctx, { name: 'Week 1', parentId: a.value.id });
    expect(child.ok).toBe(true);
    const same = await k.folders.createFolder(ctx, { name: 'WEEK 1', parentId: a.value.id });
    expect(same.ok).toBe(false);
    expect((await k.folders.createFolder(ctx, { name: 'Week 1' })).ok).toBe(true); // other parent: fine
  });

  it('validates names, visibility permissions and year mismatches', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    expect((await k.folders.createFolder(ctx, { name: 'a/b' })).ok).toBe(false);
    expect((await k.folders.createFolder(ctx, { name: '   ' })).ok).toBe(false);
    const cls = await k.folders.createFolder(ctx, { name: 'C', visibility: 'class' });
    expect(!cls.ok && cls.error.code).toBe('FORBIDDEN');
    expect(
      (
        await k.folders.createFolder(k.user({ permissions: ['files.manage_library'] }), {
          name: 'C',
          visibility: 'class',
        })
      ).ok,
    ).toBe(true);
    const parent = await k.folders.createFolder(ctx, { name: 'P' });
    if (!parent.ok) throw new Error('x');
    const other = k.classroom.addYear('active');
    const mismatch = await k.folders.createFolder(ctx, {
      name: 'Q',
      parentId: parent.value.id,
      academicYearId: other,
    });
    expect(!mismatch.ok && mismatch.error.code).toBe('VALIDATION_FAILED');
  });

  it('prevents cycles and over-deep trees on move', async () => {
    const k = await createFilesKit({ policy: { maxFolderDepth: 3 } });
    const ctx = k.user();
    const mk = async (name: string, parentId: FolderId | null) => {
      const r = await k.folders.createFolder(ctx, { name, parentId });
      if (!r.ok) throw new Error(`${name}: ${r.error.message}`);
      return r.value.id;
    };
    const a = await mk('a', null);
    const b = await mk('b', a);
    const c = await mk('c', b);
    const tooDeep = await k.folders.createFolder(ctx, { name: 'd', parentId: c });
    expect(!tooDeep.ok && tooDeep.error.message).toBe('folders.too_deep');
    const cycle = await k.folders.updateFolder(ctx, a, { parentId: c });
    expect(!cycle.ok && cycle.error.message).toBe('folders.cycle');
    const self = await k.folders.updateFolder(ctx, a, { parentId: a });
    expect(!self.ok && self.error.message).toBe('folders.cycle');
    const x = await mk('x', null);
    const heavy = await k.folders.updateFolder(ctx, x, { parentId: c });
    expect(!heavy.ok && heavy.error.message).toBe('folders.too_deep');
    const lift = await k.folders.updateFolder(ctx, c, { parentId: null });
    expect(lift.ok).toBe(true);
  });

  it('only the owner (or a library manager for class folders) manages; strangers get 404, viewers 403', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const stranger = k.user();
    const f = await k.folders.createFolder(owner, { name: 'Private' });
    if (!f.ok) throw new Error('x');
    const priv = await k.folders.updateFolder(stranger, f.value.id, { name: 'hack' });
    expect(!priv.ok && priv.error.code).toBe('NOT_FOUND');
    const mgr = k.user({ permissions: ['files.manage_library'] });
    const lib = await k.folders.createFolder(mgr, { name: 'Library', visibility: 'class' });
    if (!lib.ok) throw new Error('x');
    const viewer = await k.folders.updateFolder(stranger, lib.value.id, { name: 'hack' });
    expect(!viewer.ok && viewer.error.code).toBe('FORBIDDEN');
    expect(
      (
        await k.folders.updateFolder(
          k.user({ permissions: ['files.manage_library'] }),
          lib.value.id,
          { name: 'Renamed' },
        )
      ).ok,
    ).toBe(true);
  });

  it('lists only visible folders', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const viewer = k.user();
    await k.folders.createFolder(owner, { name: 'mine-private' });
    await k.folders.createFolder(k.user({ permissions: ['files.manage_library'] }), {
      name: 'class-visible',
      visibility: 'class',
    });
    const list = async (ctx: AuthContext) => {
      const r = await k.folders.listFolders(ctx, { limit: 50 });
      return r.ok ? r.value.items.map((f) => f.name) : [];
    };
    expect(await list(owner)).toEqual(['class-visible', 'mine-private']);
    expect(await list(viewer)).toEqual(['class-visible']);
  });

  it('deletes only empty folders and never in an archived year', async () => {
    const k = await createFilesKit();
    const ctx = k.user();
    const parent = await k.folders.createFolder(ctx, { name: 'p' });
    if (!parent.ok) throw new Error('x');
    const child = await k.folders.createFolder(ctx, { name: 'c', parentId: parent.value.id });
    if (!child.ok) throw new Error('x');
    const notEmpty = await k.folders.deleteFolder(ctx, parent.value.id);
    expect(!notEmpty.ok && notEmpty.error.message).toBe('folders.not_empty');
    expect((await k.folders.deleteFolder(ctx, child.value.id)).ok).toBe(true);
    k.classroom.setStatus(k.year, 'archived');
    const archived = await k.folders.deleteFolder(ctx, parent.value.id);
    expect(!archived.ok && archived.error.code).toBe('ARCHIVE_READ_ONLY');
  });

  it('folder shares require a shared folder and eligible grantees; audited', async () => {
    const k = await createFilesKit();
    const owner = k.user();
    const friend = k.user();
    const f = await k.folders.createFolder(owner, { name: 'f' });
    if (!f.ok) throw new Error('x');
    const notShared = await k.folders.setShares(owner, f.value.id, {
      grants: [{ granteeUserId: friend.userId, access: 'read' }],
    });
    expect(!notShared.ok && notShared.error.message).toBe('folders.not_shared');
    await k.folders.updateFolder(owner, f.value.id, { visibility: 'shared' });
    const done = await k.folders.setShares(owner, f.value.id, {
      grants: [{ granteeUserId: friend.userId, access: 'write' }],
    });
    expect(done.ok && done.value[0]?.access).toBe('write');
    expect(k.audit.events.at(-1)?.event).toMatchObject({
      action: 'file.shared',
      targetType: 'folder',
    });
    expect((await k.folders.setShares(friend, f.value.id, { grants: [] })).ok).toBe(false);
  });
});
