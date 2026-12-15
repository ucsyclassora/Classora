import { describe, expect, it } from 'vitest';
import { YEAR_ID, createLearningTestKit } from '../testing/kit';
import { KEY1, KEY2, seedAssignment, unwrap } from '../testing/seed';

describe('learning stats read model (aggregates for administration)', () => {
  it('counts lessons/assignments and classifies the grading queue', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const id = await seedAssignment(kit, staff);
    const [a, b, c, d] = [kit.student(), kit.student(), kit.student(), kit.student()];
    const sub = async (ctx: typeof a, key = KEY1) =>
      unwrap(await kit.services.submissions.submit(ctx, id, { body: 'x', fileIds: [] }, key));
    const ra = await sub(a);
    const rb = await sub(b);
    await sub(c);
    const rd = await sub(d);

    unwrap(await kit.services.grades.setGrade(staff, rb.version.id, { score: 5 })); // graded, not released
    const gA = unwrap(await kit.services.grades.setGrade(staff, ra.version.id, { score: 9 }));
    unwrap(await kit.services.grades.release(staff, gA.id)); // fully done: leaves the queue
    const gD = unwrap(await kit.services.grades.setGrade(staff, rd.version.id, { score: 3 }));
    unwrap(await kit.services.grades.release(staff, gD.id));
    kit.clock.advanceMinutes(1);
    unwrap(await kit.services.assignments.close(staff, id));
    kit.clock.advanceMinutes(1);
    unwrap(await kit.services.assignments.reopen(staff, id, {}));
    kit.clock.advanceMinutes(1);
    unwrap(await kit.services.submissions.submit(d, id, { body: 'v2', fileIds: [] }, KEY2)); // d now has a stale graded v1

    const counts = await kit.deps.stats.gradingQueueCounts(YEAR_ID);
    expect(counts).toEqual({ ungraded: 1, unreleased: 1, stale: 1 });
    const queue = unwrap(await kit.deps.stats.gradingQueue(YEAR_ID, {}, { limit: 10 }));
    expect(queue.items.map((q) => q.state).sort()).toEqual(['stale', 'ungraded', 'unreleased']);

    const progress = await kit.deps.stats.assignmentProgress(YEAR_ID, 10);
    expect(progress[0]).toMatchObject({
      assignmentId: id,
      submittedStudents: 4,
      latestVersionsGraded: 2,
      latestVersionsReleased: 1,
    });
    expect(await kit.deps.stats.countAssignmentsByStatus(YEAR_ID)).toEqual({
      draft: 0,
      published: 1,
      closed: 0,
    });
    expect(await kit.deps.stats.countLessonsByStatus(YEAR_ID)).toEqual({ draft: 0, published: 0 });
  });
});
