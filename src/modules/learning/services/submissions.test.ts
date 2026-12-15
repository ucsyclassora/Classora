import { describe, expect, it } from 'vitest';
import { FileId, UserId } from '@/shared/contracts';
import { makeAuthContext } from '@/platform/testing';
import { ART_ID, YEAR_ID, createLearningTestKit } from '../testing/kit';
import { KEY1, KEY2, KEY3, seedAssignment, unwrap } from '../testing/seed';
import { createSubmissionService } from './submissions';

const page = { page: { limit: 30 } } as const;
const file = (n: number) =>
  FileId.parse(`66666666-6666-4666-8666-${n.toString().padStart(12, '0')}`);

async function setup(options: Parameters<typeof seedAssignment>[2] = {}) {
  const kit = createLearningTestKit();
  const staff = kit.staff();
  const student = kit.student();
  const assignmentId = await seedAssignment(kit, staff, options);
  return { kit, staff, student, assignmentId };
}

describe('submit: ownership, membership, status', () => {
  it('a member submits for THEMSELVES; the studentId always comes from the server context', async () => {
    const { kit, student, assignmentId } = await setup();
    const receipt = unwrap(
      await kit.services.submissions.submit(
        student,
        assignmentId,
        { body: 'my answer', fileIds: [] },
        KEY1,
      ),
    );
    expect(receipt.submission.studentId).toBe(student.userId);
    expect(receipt.version).toMatchObject({ versionNo: 1, isLate: false, body: 'my answer' });
    expect(receipt.replayed).toBe(false);
  });

  it.each(['pending', 'rejected', 'suspended', 'disabled'] as const)(
    '%s accounts are denied',
    async (status) => {
      const { kit, assignmentId } = await setup();
      const ctx = makeAuthContext({ role: 'member', accountStatus: status });
      const r = await kit.services.submissions.submit(
        ctx,
        assignmentId,
        { body: 'x', fileIds: [] },
        KEY1,
      );
      expect(!r.ok && r.error.code).toBe(`ACCOUNT_${status.toUpperCase()}`);
    },
  );

  it('non-members and members not enrolled in the subject get NOT_FOUND (no existence leak)', async () => {
    const { kit, assignmentId } = await setup();
    const outsider = makeAuthContext({ role: 'member' });
    const o = await kit.services.submissions.submit(
      outsider,
      assignmentId,
      { body: 'x', fileIds: [] },
      KEY1,
    );
    expect(!o.ok && o.error.code).toBe('NOT_FOUND');
    const notEnrolled = makeAuthContext({ role: 'member' });
    kit.classroom.current.add(`${notEnrolled.userId}:${YEAR_ID}`);
    const n = await kit.services.submissions.submit(
      notEnrolled,
      assignmentId,
      { body: 'x', fileIds: [] },
      KEY1,
    );
    expect(!n.ok && n.error.code).toBe('NOT_FOUND');
  });

  it('drafts cannot be submitted to (NOT_FOUND)', async () => {
    const { kit, staff, student } = await setup();
    const draft = await seedAssignment(kit, staff, { publish: false });
    const r = await kit.services.submissions.submit(
      student,
      draft,
      { body: 'x', fileIds: [] },
      KEY1,
    );
    expect(!r.ok && r.error.code).toBe('NOT_FOUND');
  });

  it('archived years are read-only for members', async () => {
    const { kit, student, assignmentId } = await setup();
    kit.classroom.years.set(YEAR_ID, { ...kit.classroom.years.get(YEAR_ID)!, status: 'archived' });
    kit.classroom.former.add(`${student.userId}:${YEAR_ID}`);
    const r = await kit.services.submissions.submit(
      student,
      assignmentId,
      { body: 'x', fileIds: [] },
      KEY1,
    );
    expect(!r.ok && r.error.code).toBe('ARCHIVE_READ_ONLY');
  });

  it('rejects empty submissions, duplicate files, control characters and bad idempotency keys', async () => {
    const { kit, student, assignmentId } = await setup();
    const s = kit.services.submissions;
    kit.files.allow(student.userId, file(1));
    expect((await s.submit(student, assignmentId, { body: '   ', fileIds: [] }, KEY1)).ok).toBe(
      false,
    );
    const dup = await s.submit(student, assignmentId, { fileIds: [file(1), file(1)] }, KEY1);
    expect(!dup.ok && dup.error.details?.[0]?.issue).toBe('duplicate_files');
    const ctl = await s.submit(student, assignmentId, { body: 'a\u0000b', fileIds: [] }, KEY1);
    expect(!ctl.ok && ctl.error.details?.[0]?.issue).toBe('control_characters');
    const key = await s.submit(student, assignmentId, { body: 'x', fileIds: [] }, 'not-a-uuid');
    expect(!key.ok && key.error.code).toBe('VALIDATION_FAILED');
  });

  it('every attached file must be attachable by the SUBMITTER', async () => {
    const { kit, student, assignmentId } = await setup();
    const denied = await kit.services.submissions.submit(
      student,
      assignmentId,
      { fileIds: [file(5)] },
      KEY1,
    );
    expect(!denied.ok && denied.error.code).toBe('VALIDATION_FAILED');
    kit.files.allow(student.userId, file(5));
    const okRes = unwrap(
      await kit.services.submissions.submit(student, assignmentId, { fileIds: [file(5)] }, KEY1),
    );
    expect(okRes.version.fileIds).toEqual([file(5)]);
  });
});

describe('submit: deadlines and late policy (D-014)', () => {
  it('on time up to the due instant, flagged late afterwards when allowed', async () => {
    const { kit, student, assignmentId } = await setup({ dueAt: '2026-12-11T09:00:00.000Z' });
    kit.clock.set('2026-12-11T09:00:00.000Z');
    expect(
      unwrap(
        await kit.services.submissions.submit(
          student,
          assignmentId,
          { body: 'a', fileIds: [] },
          KEY1,
        ),
      ).version.isLate,
    ).toBe(false);
    kit.clock.set('2026-12-11T09:00:00.001Z');
    expect(
      unwrap(
        await kit.services.submissions.submit(
          student,
          assignmentId,
          { body: 'b', fileIds: [] },
          KEY2,
        ),
      ).version.isLate,
    ).toBe(true);
  });

  it('blocks after the due date when latePolicy is block', async () => {
    const { kit, student, assignmentId } = await setup({
      dueAt: '2026-12-11T09:00:00.000Z',
      latePolicy: 'block',
    });
    kit.clock.set('2026-12-12T00:00:00.000Z');
    const r = await kit.services.submissions.submit(
      student,
      assignmentId,
      { body: 'a', fileIds: [] },
      KEY1,
    );
    expect(!r.ok && r.error).toMatchObject({
      code: 'CONFLICT',
      details: [{ path: '(root)', issue: 'past_due' }],
    });
  });

  it('closed assignments do not accept submissions', async () => {
    const { kit, staff, student, assignmentId } = await setup();
    unwrap(await kit.services.assignments.close(staff, assignmentId));
    const r = await kit.services.submissions.submit(
      student,
      assignmentId,
      { body: 'a', fileIds: [] },
      KEY1,
    );
    expect(!r.ok && r.error.details?.[0]?.issue).toBe('assignment_closed');
  });
});

describe('submission versions are immutable and idempotent', () => {
  it('a resubmission creates version 2; version 1 is unchanged and cannot be mutated', async () => {
    const { kit, student, assignmentId } = await setup();
    const first = unwrap(
      await kit.services.submissions.submit(
        student,
        assignmentId,
        { body: 'first', fileIds: [] },
        KEY1,
      ),
    );
    const second = unwrap(
      await kit.services.submissions.submit(
        student,
        assignmentId,
        { body: 'second', fileIds: [] },
        KEY2,
      ),
    );
    expect(second.version.versionNo).toBe(2);
    expect(second.submission.latestVersionNo).toBe(2);
    const mine = unwrap(await kit.services.submissions.getMine(student, assignmentId));
    expect(mine.submission?.versions?.map((v) => v.body)).toEqual(['first', 'second']);
    expect(mine.submission?.versions?.[0]).toEqual(first.version);
    const v1 = mine.submission!.versions![0]!;
    expect(() => {
      (v1 as { body: string | null }).body = 'tampered';
    }).toThrow();
    const again = unwrap(await kit.services.submissions.getMine(student, assignmentId));
    expect(again.submission?.versions?.[0]?.body).toBe('first');
  });

  it('same key + same body replays the receipt without a new version', async () => {
    const { kit, student, assignmentId } = await setup();
    const a = unwrap(
      await kit.services.submissions.submit(
        student,
        assignmentId,
        { body: 'x', fileIds: [] },
        KEY1,
      ),
    );
    const b = unwrap(
      await kit.services.submissions.submit(
        student,
        assignmentId,
        { body: 'x', fileIds: [] },
        KEY1,
      ),
    );
    expect(b.replayed).toBe(true);
    expect(b.version.id).toBe(a.version.id);
    expect(
      unwrap(await kit.services.submissions.getMine(student, assignmentId)).submission
        ?.latestVersionNo,
    ).toBe(1);
  });

  it('same key + different body is IDEMPOTENCY_KEY_REUSED', async () => {
    const { kit, student, assignmentId } = await setup();
    unwrap(
      await kit.services.submissions.submit(
        student,
        assignmentId,
        { body: 'x', fileIds: [] },
        KEY1,
      ),
    );
    const r = await kit.services.submissions.submit(
      student,
      assignmentId,
      { body: 'different', fileIds: [] },
      KEY1,
    );
    expect(!r.ok && r.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('a replay still succeeds after the deadline has passed', async () => {
    const { kit, student, assignmentId } = await setup({
      dueAt: '2026-12-11T09:00:00.000Z',
      latePolicy: 'block',
    });
    unwrap(
      await kit.services.submissions.submit(
        student,
        assignmentId,
        { body: 'x', fileIds: [] },
        KEY1,
      ),
    );
    kit.clock.set('2026-12-30T00:00:00.000Z');
    expect(
      unwrap(
        await kit.services.submissions.submit(
          student,
          assignmentId,
          { body: 'x', fileIds: [] },
          KEY1,
        ),
      ).replayed,
    ).toBe(true);
  });

  it('two submits that both read the same latest version cannot both become the same version number', async () => {
    const { kit, student, assignmentId } = await setup();
    // Deterministic race: hold both requests at the header read until both have arrived, then let them append.
    let arrived = 0;
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => {
      release = resolve;
    });
    const gated = {
      ...kit.repos.submissions,
      findHeader: async (...args: Parameters<typeof kit.repos.submissions.findHeader>) => {
        const header = await kit.repos.submissions.findHeader(...args);
        arrived += 1;
        if (arrived === 2) release();
        await barrier;
        return header;
      },
    };
    const racing = createSubmissionService({ ...kit.deps, submissions: gated });
    const results = await Promise.all([
      racing.submit(student, assignmentId, { body: 'a', fileIds: [] }, KEY1),
      racing.submit(student, assignmentId, { body: 'b', fileIds: [] }, KEY2),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const loser = results.find((r) => !r.ok);
    expect(loser && !loser.ok && loser.error.details?.[0]?.issue).toBe('stale_version');
    expect(
      unwrap(await kit.services.submissions.getMine(student, assignmentId)).submission?.versions,
    ).toHaveLength(1);
  });

  it('enforces the version cap', async () => {
    const kit = createLearningTestKit({ policy: { maxSubmissionVersions: 2 } });
    const staff = kit.staff();
    const student = kit.student();
    const id = await seedAssignment(kit, staff);
    unwrap(await kit.services.submissions.submit(student, id, { body: '1', fileIds: [] }, KEY1));
    unwrap(await kit.services.submissions.submit(student, id, { body: '2', fileIds: [] }, KEY2));
    const r = await kit.services.submissions.submit(student, id, { body: '3', fileIds: [] }, KEY3);
    expect(!r.ok && r.error.details?.[0]?.issue).toBe('max_versions_reached');
  });
});

describe('reading submissions (IDOR and bulk access)', () => {
  it("getMine returns only the caller's own submission, even for an assignment others submitted to", async () => {
    const { kit, student, assignmentId } = await setup();
    const other = kit.student();
    unwrap(
      await kit.services.submissions.submit(
        other,
        assignmentId,
        { body: 'other secret', fileIds: [] },
        KEY1,
      ),
    );
    const mine = unwrap(await kit.services.submissions.getMine(student, assignmentId));
    expect(mine.submission).toBeNull();
    expect(JSON.stringify(mine)).not.toContain('other secret');
  });

  it('listing all submissions needs submissions.view_all (members and plain admins are denied)', async () => {
    const { kit, student, assignmentId } = await setup();
    for (const actor of [student, makeAuthContext({ role: 'admin' })]) {
      const r = await kit.services.submissions.listForAssignment(actor, assignmentId, { ...page });
      expect(!r.ok && r.error.code).toBe('FORBIDDEN');
    }
    const admin = makeAuthContext({ role: 'admin', permissions: ['submissions.view_all'] });
    expect(
      unwrap(await kit.services.submissions.listForAssignment(admin, assignmentId, { ...page }))
        .items,
    ).toHaveLength(0);
  });

  it('bulk reads across more than one page are audited (counts only, no content)', async () => {
    const { kit, staff, assignmentId } = await setup();
    for (let i = 0; i < 3; i += 1) {
      const s = kit.student();
      unwrap(
        await kit.services.submissions.submit(
          s,
          assignmentId,
          { body: 'private text', fileIds: [] },
          KEY1,
        ),
      );
    }
    unwrap(
      await kit.services.submissions.listForAssignment(staff, assignmentId, {
        page: { limit: 100 },
      }),
    );
    expect(kit.audit.events.filter((e) => e.event.action === 'submissions.exported')).toHaveLength(
      0,
    );
    const first = unwrap(
      await kit.services.submissions.listForAssignment(staff, assignmentId, { page: { limit: 2 } }),
    );
    expect(first.nextCursor).not.toBeNull();
    const logged = kit.audit.events.filter((e) => e.event.action === 'submissions.exported');
    expect(logged).toHaveLength(1);
    expect(JSON.stringify(logged)).not.toContain('private text');
  });

  it('studentId filter returns just that student with versions', async () => {
    const { kit, staff, student, assignmentId } = await setup();
    unwrap(
      await kit.services.submissions.submit(
        student,
        assignmentId,
        { body: 'mine', fileIds: [] },
        KEY1,
      ),
    );
    unwrap(
      await kit.services.submissions.submit(
        kit.student(),
        assignmentId,
        { body: 'theirs', fileIds: [] },
        KEY1,
      ),
    );
    const r = unwrap(
      await kit.services.submissions.listForAssignment(staff, assignmentId, {
        studentId: student.userId,
        page: { limit: 10 },
      }),
    );
    expect(r.items).toHaveLength(1);
    expect(r.items[0]?.versions?.[0]?.body).toBe('mine');
  });

  it('unknown student filter ids are just empty results', async () => {
    const { kit, staff, assignmentId } = await setup();
    const r = unwrap(
      await kit.services.submissions.listForAssignment(staff, assignmentId, {
        studentId: UserId.parse('77777777-7777-4777-8777-000000000001'),
        page: { limit: 10 },
      }),
    );
    expect(r.items).toHaveLength(0);
    void ART_ID;
  });
});
