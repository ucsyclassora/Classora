import { describe, expect, it } from 'vitest';
import { makeAuthContext } from '@/platform/testing';
import { YEAR_ID, createLearningTestKit } from '../testing/kit';
import { KEY1, KEY2, seedAssignment, unwrap } from '../testing/seed';

async function setup(maxScore = 10) {
  const kit = createLearningTestKit();
  const staff = kit.staff();
  const student = kit.student();
  const assignmentId = await seedAssignment(kit, staff, { maxScore });
  const receipt = unwrap(
    await kit.services.submissions.submit(
      student,
      assignmentId,
      { body: 'answer', fileIds: [] },
      KEY1,
    ),
  );
  return { kit, staff, student, assignmentId, versionId: receipt.version.id };
}

describe('grading: bounds and authority', () => {
  it('stores a grade pinned to the version, with the max-score snapshot taken from the assignment', async () => {
    const { kit, staff, versionId } = await setup(10);
    const g = unwrap(
      await kit.services.grades.setGrade(staff, versionId, { score: 8.5, feedback: 'Good' }),
    );
    expect(g).toMatchObject({
      submissionVersionId: versionId,
      score: 8.5,
      maxScore: 10,
      revisionNo: 1,
      released: false,
      gradedBy: staff.userId,
    });
  });

  it.each([[10.01], [-0.01], [1.234], [Number.POSITIVE_INFINITY]])(
    'rejects score %s',
    async (score) => {
      const { kit, staff, versionId } = await setup(10);
      const r = await kit.services.grades.setGrade(staff, versionId, { score });
      expect(!r.ok && r.error.code).toBe('VALIDATION_FAILED');
    },
  );

  it('accepts the exact boundaries 0 and max', async () => {
    const { kit, staff, versionId } = await setup(10);
    expect(unwrap(await kit.services.grades.setGrade(staff, versionId, { score: 0 })).score).toBe(
      0,
    );
    expect(
      unwrap(await kit.services.grades.setGrade(staff, versionId, { score: 10, reason: 'regrade' }))
        .score,
    ).toBe(10);
  });

  it('members and plain admins cannot grade or release', async () => {
    const { kit, staff, student, versionId } = await setup();
    const g = unwrap(await kit.services.grades.setGrade(staff, versionId, { score: 5 }));
    for (const actor of [student, makeAuthContext({ role: 'admin' })]) {
      expect((await kit.services.grades.setGrade(actor, versionId, { score: 1 })).ok).toBe(false);
      expect((await kit.services.grades.release(actor, g.id)).ok).toBe(false);
      expect((await kit.services.grades.listRevisions(actor, g.id)).ok).toBe(false);
    }
  });

  it('nobody grades their own submission — not even the Owner', async () => {
    const kit = createLearningTestKit();
    const owner = makeAuthContext({ role: 'owner' });
    kit.classroom.current.add(`${owner.userId}:${YEAR_ID}`);
    const staff = kit.staff();
    const id = await seedAssignment(kit, staff);
    const own = kit.student();
    void own;
    kit.classroom.enrollments.add(`${owner.userId}:33333333-3333-4333-8333-000000000001`);
    const receipt = unwrap(
      await kit.services.submissions.submit(owner, id, { body: 'owner work', fileIds: [] }, KEY1),
    );
    const r = await kit.services.grades.setGrade(owner, receipt.version.id, { score: 10 });
    expect(!r.ok && r.error).toMatchObject({
      code: 'FORBIDDEN',
      details: [{ issue: 'self_grading_forbidden' }],
    });
    unwrap(await kit.services.grades.setGrade(staff, receipt.version.id, { score: 9 })); // someone else can
  });

  it('unknown submission versions are NOT_FOUND', async () => {
    const { kit, staff } = await setup();
    const r = await kit.services.grades.setGrade(
      staff,
      '99999999-9999-4999-8999-999999999999' as never,
      { score: 1 },
    );
    expect(!r.ok && r.error.code).toBe('NOT_FOUND');
  });

  it('grading is blocked when the year is archived', async () => {
    const { kit, staff, versionId } = await setup();
    kit.classroom.years.set(YEAR_ID, { ...kit.classroom.years.get(YEAR_ID)!, status: 'archived' });
    const r = await kit.services.grades.setGrade(staff, versionId, { score: 5 });
    expect(!r.ok && r.error.code).toBe('ARCHIVE_READ_ONLY');
  });
});

describe('grade revisions are append-only and audited without scores', () => {
  it('first grade -> grade.created; revision needs a reason -> grade.changed; history keeps every revision', async () => {
    const { kit, staff, versionId } = await setup();
    const first = unwrap(
      await kit.services.grades.setGrade(staff, versionId, {
        score: 4,
        feedback: 'confidential feedback text',
      }),
    );
    const noReason = await kit.services.grades.setGrade(staff, versionId, { score: 6 });
    expect(!noReason.ok && noReason.error.details?.[0]).toEqual({
      path: 'reason',
      issue: 'revision_reason_required',
    });
    const second = unwrap(
      await kit.services.grades.setGrade(staff, versionId, { score: 6, reason: 'Missed a page' }),
    );
    expect(second.revisionNo).toBe(2);
    expect(second.id).toBe(first.id);
    const history = unwrap(await kit.services.grades.listRevisions(staff, first.id));
    expect(history.map((h) => [h.revisionNo, h.score])).toEqual([
      [1, 4],
      [2, 6],
    ]);
    expect(kit.audit.events.map((e) => e.event.action)).toEqual([
      'assignment.published',
      'grade.created',
      'grade.changed',
    ]);
    const gradeAudit = JSON.stringify(
      kit.audit.events.filter((e) => e.event.action.startsWith('grade.')),
    );
    expect(gradeAudit).not.toContain('confidential');
    expect(gradeAudit).not.toMatch(/"score"/);
  });

  it('concurrent revisions on the same version cannot both win', async () => {
    const { kit, staff, versionId } = await setup();
    const other = kit.staff();
    unwrap(await kit.services.grades.setGrade(staff, versionId, { score: 1 }));
    const results = await Promise.all([
      kit.services.grades.setGrade(staff, versionId, { score: 2, reason: 'a' }),
      kit.services.grades.setGrade(other, versionId, { score: 3, reason: 'b' }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const loser = results.find((r) => !r.ok);
    expect(loser && !loser.ok && loser.error.details?.[0]?.issue).toBe('stale_revision');
  });
});

describe('release and student visibility (D-015)', () => {
  it('the student sees nothing until release, then exactly the released revision', async () => {
    const { kit, staff, student, assignmentId, versionId } = await setup();
    const g = unwrap(
      await kit.services.grades.setGrade(staff, versionId, { score: 7, feedback: 'ok' }),
    );
    expect(unwrap(await kit.services.grades.myGradesForAssignment(student, assignmentId))).toEqual(
      [],
    );
    unwrap(await kit.services.grades.release(staff, g.id));
    const seen = unwrap(await kit.services.grades.myGradesForAssignment(student, assignmentId));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      score: 7,
      maxScore: 10,
      feedback: 'ok',
      versionNo: 1,
      isEffective: true,
      isStale: false,
    });
    expect(Object.keys(seen[0]!)).not.toContain('gradedBy'); // no grader identity for students
  });

  it('revising after release does not change what the student sees until it is released again', async () => {
    const { kit, staff, student, assignmentId, versionId } = await setup();
    const g = unwrap(await kit.services.grades.setGrade(staff, versionId, { score: 7 }));
    unwrap(await kit.services.grades.release(staff, g.id));
    const revised = unwrap(
      await kit.services.grades.setGrade(staff, versionId, { score: 9, reason: 'fix' }),
    );
    expect(revised.released).toBe(false); // staff view: current revision is not the released one
    expect(
      unwrap(await kit.services.grades.myGradesForAssignment(student, assignmentId))[0],
    ).toMatchObject({ score: 7, revisionNo: 1 });
    unwrap(await kit.services.grades.release(staff, g.id));
    expect(
      unwrap(await kit.services.grades.myGradesForAssignment(student, assignmentId))[0],
    ).toMatchObject({ score: 9, revisionNo: 2 });
  });

  it('release is idempotent, audited once and emits one event without score or feedback', async () => {
    const { kit, staff, versionId } = await setup();
    const g = unwrap(
      await kit.services.grades.setGrade(staff, versionId, { score: 7, feedback: 'secret' }),
    );
    unwrap(await kit.services.grades.release(staff, g.id));
    unwrap(await kit.services.grades.release(staff, g.id));
    expect(kit.audit.events.filter((e) => e.event.action === 'grade.released')).toHaveLength(1);
    const evts = kit.events.published.filter((e) => e.type === 'grade.released');
    expect(evts).toHaveLength(1);
    expect(JSON.stringify(evts)).not.toMatch(/score|secret|feedback/);
  });

  it("a student never sees another student's grade", async () => {
    const { kit, staff, assignmentId, versionId } = await setup();
    const g = unwrap(await kit.services.grades.setGrade(staff, versionId, { score: 7 }));
    unwrap(await kit.services.grades.release(staff, g.id));
    const other = kit.student();
    expect(unwrap(await kit.services.grades.myGradesForAssignment(other, assignmentId))).toEqual(
      [],
    );
    expect(unwrap(await kit.services.grades.myGrades(other, YEAR_ID))).toEqual([]);
  });

  it('marks the effective grade stale when a newer version exists', async () => {
    const { kit, staff, student, assignmentId, versionId } = await setup();
    const g = unwrap(await kit.services.grades.setGrade(staff, versionId, { score: 7 }));
    unwrap(await kit.services.grades.release(staff, g.id));
    // Resubmitting after release needs a reopen (D-014)
    const locked = await kit.services.submissions.submit(
      student,
      assignmentId,
      { body: 'v2', fileIds: [] },
      KEY2,
    );
    expect(!locked.ok && locked.error.details?.[0]?.issue).toBe('resubmission_locked');
    kit.clock.advanceMinutes(5);
    unwrap(await kit.services.assignments.close(staff, assignmentId));
    unwrap(
      await kit.services.assignments.reopen(staff, assignmentId, {
        dueAt: '2027-01-30T00:00:00.000Z',
      }),
    );
    kit.clock.advanceMinutes(5);
    unwrap(
      await kit.services.submissions.submit(
        student,
        assignmentId,
        { body: 'v2', fileIds: [] },
        KEY2,
      ),
    );
    const seen = unwrap(await kit.services.grades.myGradesForAssignment(student, assignmentId));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ versionNo: 1, isEffective: true, isStale: true });
  });

  it('effective grade is the latest graded+released version', async () => {
    const { kit, staff, student, assignmentId, versionId } = await setup();
    const g1 = unwrap(await kit.services.grades.setGrade(staff, versionId, { score: 3 }));
    unwrap(await kit.services.grades.release(staff, g1.id));
    kit.clock.advanceMinutes(1);
    unwrap(await kit.services.assignments.close(staff, assignmentId));
    kit.clock.advanceMinutes(1);
    unwrap(await kit.services.assignments.reopen(staff, assignmentId, {}));
    kit.clock.advanceMinutes(1);
    const v2 = unwrap(
      await kit.services.submissions.submit(
        student,
        assignmentId,
        { body: 'v2', fileIds: [] },
        KEY2,
      ),
    );
    const g2 = unwrap(await kit.services.grades.setGrade(staff, v2.version.id, { score: 9 }));
    unwrap(await kit.services.grades.release(staff, g2.id));
    const seen = unwrap(await kit.services.grades.myGradesForAssignment(student, assignmentId));
    expect(seen.map((s) => [s.versionNo, s.isEffective, s.isStale])).toEqual([
      [1, false, false],
      [2, true, false],
    ]);
    expect(unwrap(await kit.services.grades.myGrades(student, YEAR_ID))).toHaveLength(2);
  });
});
