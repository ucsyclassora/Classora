import { describe, expect, it } from 'vitest';
import { makeAuthContext } from '@/platform/testing';
import { NoteCreate, NoteSharesPut, NoteUpdate } from '../contracts/schemas';
import { MATH_ID, OLD_MATH_ID, OLD_YEAR_ID, YEAR_ID, createNotesTestKit } from '../testing/kit';
import type { NoteId } from '@/shared/contracts';

const page = { page: { limit: 30 } } as const;
const create = (over: Record<string, unknown> = {}) =>
  NoteCreate.parse({ academicYearId: YEAR_ID, title: 'My note', body: 'private words', ...over });

async function ok<T>(
  p: Promise<{ ok: true; value: T } | { ok: false; error: { code: string } }>,
): Promise<T> {
  const r = await p;
  if (!r.ok) throw new Error(`expected ok, got ${r.error.code}`);
  return r.value;
}

describe('notes: ownership and privacy (D-016)', () => {
  it('the owner is taken from the context, never the request; new notes are private', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const v = await ok(kit.service.create(alice, create()));
    expect(v.note.ownerId).toBe(alice.userId);
    expect(v.note.visibility).toBe('private');
    expect(NoteCreate.safeParse({ ...create(), ownerId: alice.userId }).success).toBe(false);
  });

  it('a private note is invisible to everyone else — including Owner, senior admin and admins — as NOT_FOUND', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const note = await ok(kit.service.create(alice, create()));
    const missing = await kit.service.get(
      kit.member(),
      '99999999-9999-4999-8999-999999999999' as NoteId,
    );
    for (const role of ['member', 'admin', 'senior_admin', 'owner'] as const) {
      const other = kit.member(role);
      const r = await kit.service.get(other, note.note.id);
      expect(!r.ok && r.error.code).toBe('NOT_FOUND');
      if (!r.ok && !missing.ok) expect(r.error).toEqual(missing.error); // no existence oracle
      const listed = await ok(
        kit.service.list(other, { academicYearId: YEAR_ID, scope: 'class', ...page }),
      );
      expect(listed.items).toHaveLength(0);
    }
  });

  it('there is no admin path even with every permission key', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const note = await ok(kit.service.create(alice, create()));
    const god = makeAuthContext({
      role: 'owner',
      permissions: ['audit.view', 'submissions.view_all', 'memberships.manage', 'lessons.manage'],
    });
    kit.current.add(`${god.userId}:${YEAR_ID}`);
    expect((await kit.service.get(god, note.note.id)).ok).toBe(false);
  });

  it.each(['pending', 'rejected', 'suspended', 'disabled'] as const)(
    '%s accounts are denied',
    async (accountStatus) => {
      const kit = createNotesTestKit();
      const ctx = makeAuthContext({ role: 'member', accountStatus });
      kit.current.add(`${ctx.userId}:${YEAR_ID}`);
      const r = await kit.service.list(ctx, { academicYearId: YEAR_ID, scope: 'mine', ...page });
      expect(!r.ok && r.error.code).toBe(`ACCOUNT_${accountStatus.toUpperCase()}`);
    },
  );

  it('only the owner can edit or delete; a recipient who can read gets FORBIDDEN, an outsider NOT_FOUND', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const bob = kit.member();
    const eve = kit.member();
    const note = await ok(kit.service.create(alice, create({ visibility: 'shared' })));
    await ok(kit.service.setShares(alice, note.note.id, { userIds: [bob.userId] }));
    const edit = await kit.service.update(bob, note.note.id, { title: 'hijack' });
    expect(!edit.ok && edit.error.code).toBe('FORBIDDEN');
    expect((await kit.service.remove(bob, note.note.id)).ok).toBe(false);
    const outsider = await kit.service.update(eve, note.note.id, { title: 'x' });
    expect(!outsider.ok && outsider.error.code).toBe('NOT_FOUND');
  });
});

describe('notes: sharing', () => {
  it('a named recipient reads read-only without seeing the recipient list; others cannot read', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const bob = kit.member();
    const carol = kit.member();
    const note = await ok(kit.service.create(alice, create({ visibility: 'shared' })));
    await ok(kit.service.setShares(alice, note.note.id, { userIds: [bob.userId] }));
    const asBob = await ok(kit.service.get(bob, note.note.id));
    expect(asBob).toMatchObject({ isOwner: false, readOnly: true });
    expect(asBob.note.sharedWith).toBeUndefined();
    expect((await kit.service.get(carol, note.note.id)).ok).toBe(false);
    const sharedList = await ok(
      kit.service.list(bob, { academicYearId: YEAR_ID, scope: 'shared', ...page }),
    );
    expect(sharedList.items.map((i) => i.note.id)).toEqual([note.note.id]);
  });

  it('validates recipients: current members only, not self, deduped, max 50', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const note = await ok(kit.service.create(alice, create({ visibility: 'shared' })));
    const stranger = makeAuthContext({ role: 'member' });
    const r = await kit.service.setShares(alice, note.note.id, { userIds: [stranger.userId] });
    expect(!r.ok && r.error.details?.[0]).toEqual({
      path: 'userIds.0',
      issue: 'recipient_not_eligible',
    });
    const self = await kit.service.setShares(alice, note.note.id, { userIds: [alice.userId] });
    expect(self.ok).toBe(false);
    const bob = kit.member();
    const deduped = await ok(
      kit.service.setShares(alice, note.note.id, { userIds: [bob.userId, bob.userId] }),
    );
    expect(deduped.note.sharedWith).toEqual([bob.userId]);
    const many = Array.from(
      { length: 51 },
      (_, i) => `99999999-9999-4999-8999-${i.toString().padStart(12, '0')}`,
    );
    expect(NoteSharesPut.safeParse({ userIds: many }).success).toBe(false);
  });

  it('shares need visibility=shared', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const note = await ok(kit.service.create(alice, create()));
    const r = await kit.service.setShares(alice, note.note.id, { userIds: [] });
    expect(!r.ok && r.error.code).toBe('CONFLICT');
  });

  it('revoking or leaving shared visibility removes access immediately and is audited with counts only', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const bob = kit.member();
    const note = await ok(
      kit.service.create(alice, create({ visibility: 'shared', title: 'TOP SECRET TITLE' })),
    );
    await ok(kit.service.setShares(alice, note.note.id, { userIds: [bob.userId] }));
    await ok(kit.service.setShares(alice, note.note.id, { userIds: [] }));
    expect((await kit.service.get(bob, note.note.id)).ok).toBe(false);
    await ok(kit.service.setShares(alice, note.note.id, { userIds: [bob.userId] }));
    await ok(kit.service.update(alice, note.note.id, { visibility: 'private' }));
    expect((await kit.service.get(bob, note.note.id)).ok).toBe(false);
    const back = await ok(kit.service.update(alice, note.note.id, { visibility: 'shared' }));
    expect(back.note.sharedWith).toEqual([]); // old recipients do not silently come back
    const actions = kit.audit.events.map((e) => e.event.action);
    expect(actions).toContain('note.shared');
    expect(actions).toContain('note.share_revoked');
    expect(actions).toContain('note.visibility_changed');
    const log = JSON.stringify(kit.audit.events);
    expect(log).not.toContain('TOP SECRET');
    expect(log).not.toContain(bob.userId);
  });

  it('class notes are readable by members of that year only', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const bob = kit.member();
    const note = await ok(kit.service.create(alice, create({ visibility: 'class' })));
    expect((await ok(kit.service.get(bob, note.note.id))).readOnly).toBe(true);
    expect((await kit.service.get(makeAuthContext({ role: 'member' }), note.note.id)).ok).toBe(
      false,
    );
    const classList = await ok(
      kit.service.list(bob, { academicYearId: YEAR_ID, scope: 'class', ...page }),
    );
    expect(classList.items).toHaveLength(1);
  });

  it('a recipient who left the class loses access', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const bob = kit.member();
    const note = await ok(kit.service.create(alice, create({ visibility: 'shared' })));
    await ok(kit.service.setShares(alice, note.note.id, { userIds: [bob.userId] }));
    kit.current.delete(`${bob.userId}:${YEAR_ID}`);
    expect((await kit.service.get(bob, note.note.id)).ok).toBe(false);
  });
});

describe('notes: writes, validation, archive', () => {
  it('rejects a subject from another year and unknown fields', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const r = await kit.service.create(alice, create({ subjectId: OLD_MATH_ID }));
    expect(!r.ok && r.error.details?.[0]?.issue).toBe('subject_year_mismatch');
    expect((await kit.service.create(alice, create({ subjectId: MATH_ID }))).ok).toBe(true);
    expect(NoteUpdate.safeParse({ ownerId: 'x' }).success).toBe(false);
    expect(NoteUpdate.safeParse({}).success).toBe(false);
  });

  it('non-members cannot create notes in a year', async () => {
    const kit = createNotesTestKit();
    const r = await kit.service.create(makeAuthContext({ role: 'member' }), create());
    expect(!r.ok && r.error.code).toBe('NOT_FOUND');
  });

  it('archived-year notes stay readable to their owner but are read-only', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const note = await ok(kit.service.create(alice, create()));
    const record = await kit.deps.notes.findById(note.note.id);
    await kit.deps.notes.update({
      ...record!,
      note: { ...record!.note, academicYearId: OLD_YEAR_ID },
    });
    kit.former.add(`${alice.userId}:${OLD_YEAR_ID}`);
    const read = await ok(kit.service.get(alice, note.note.id));
    expect(read.readOnly).toBe(true);
    const edit = await kit.service.update(alice, note.note.id, { title: 'new' });
    expect(!edit.ok && edit.error.code).toBe('ARCHIVE_READ_ONLY');
    const del = await kit.service.remove(alice, note.note.id);
    expect(!del.ok && del.error.code).toBe('ARCHIVE_READ_ONLY');
  });

  it('deleted notes disappear for everyone', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const note = await ok(kit.service.create(alice, create()));
    await ok(kit.service.remove(alice, note.note.id));
    expect((await kit.service.get(alice, note.note.id)).ok).toBe(false);
    expect(
      await ok(kit.service.list(alice, { academicYearId: YEAR_ID, scope: 'mine', ...page })),
    ).toMatchObject({ items: [] });
  });

  it('fails closed when auditing a visibility change fails', async () => {
    const kit = createNotesTestKit();
    const alice = kit.member();
    const note = await ok(kit.service.create(alice, create()));
    const { createNoteService } = await import('./notes');
    const failing = createNoteService({
      ...kit.deps,
      audit: { record: () => Promise.reject(new Error('down')) },
    });
    const r = await failing.update(alice, note.note.id, { visibility: 'class' });
    expect(!r.ok && r.error.code).toBe('INTERNAL');
  });
});
