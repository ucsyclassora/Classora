import { describe, expect, it } from 'vitest';
import { makeAuthContext } from '@/platform/testing';
import { ART_ID, MATH_ID, YEAR_ID, createLearningTestKit } from '../testing/kit';
import { KEY1, seedAssignment, seedLesson, unwrap } from '../testing/seed';

const page = { page: { limit: 30 } } as const;

describe('assignments: lifecycle', () => {
  it('draft -> published -> closed -> reopened, audited, with ONE assignment.published event', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const id = await seedAssignment(kit, staff, { publish: false });
    unwrap(await kit.services.assignments.publish(staff, id));
    unwrap(await kit.services.assignments.publish(staff, id)); // safe re-call
    expect(kit.events.published.filter((e) => e.type === 'assignment.published')).toHaveLength(1);
    expect(kit.events.published[0]).toMatchObject({
      type: 'assignment.published',
      assignmentId: id,
      academicYearId: YEAR_ID,
      subjectId: MATH_ID,
    });
    const closed = unwrap(await kit.services.assignments.close(staff, id));
    expect(closed.assignment.status).toBe('closed');
    const reopened = unwrap(
      await kit.services.assignments.reopen(staff, id, { dueAt: '2027-01-10T00:00:00.000Z' }),
    );
    expect(reopened.assignment).toMatchObject({
      status: 'published',
      dueAt: '2027-01-10T00:00:00.000Z',
    });
    expect(kit.audit.events.map((e) => e.event.action)).toEqual([
      'assignment.published',
      'assignment.closed',
      'assignment.reopened',
    ]);
  });

  it('rejects illegal transitions with CONFLICT', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const draft = await seedAssignment(kit, staff, { publish: false });
    const closeDraft = await kit.services.assignments.close(staff, draft);
    expect(!closeDraft.ok && closeDraft.error.code).toBe('CONFLICT');
    const reopenDraft = await kit.services.assignments.reopen(staff, draft, {});
    expect(!reopenDraft.ok && reopenDraft.error.code).toBe('CONFLICT');
  });

  it('only assignments.manage holders may create/publish/close/reopen', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const id = await seedAssignment(kit, staff);
    for (const actor of [kit.student(), makeAuthContext({ role: 'admin' })]) {
      expect((await kit.services.assignments.publish(actor, id)).ok).toBe(false);
      expect((await kit.services.assignments.close(actor, id)).ok).toBe(false);
      expect((await kit.services.assignments.reopen(actor, id, {})).ok).toBe(false);
      expect((await kit.services.assignments.update(actor, id, { title: 'x' })).ok).toBe(false);
    }
  });

  it('members never see drafts; they see published and closed assignments of enrolled subjects', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const student = kit.student();
    const draft = await seedAssignment(kit, staff, { publish: false });
    const pub = await seedAssignment(kit, staff);
    await seedAssignment(kit, staff, { subjectId: ART_ID });
    const listed = unwrap(
      await kit.services.assignments.list(student, { academicYearId: YEAR_ID, ...page }),
    );
    expect(listed.items.map((v) => v.assignment.id)).toEqual([pub]);
    const hidden = await kit.services.assignments.get(student, draft);
    expect(!hidden.ok && hidden.error.code).toBe('NOT_FOUND');
  });

  it('the acceptance window is derived from server time', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const id = await seedAssignment(kit, staff, { dueAt: '2026-12-11T09:00:00.000Z' });
    expect(unwrap(await kit.services.assignments.get(staff, id)).window.state).toBe('open');
    kit.clock.set('2026-12-11T09:00:01.000Z');
    expect(unwrap(await kit.services.assignments.get(staff, id)).window.state).toBe('open_late');
  });
});

describe('assignments: consistency and frozen fields', () => {
  it('a linked lesson must share the assignment subject', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const artLesson = await seedLesson(kit, staff, { subjectId: ART_ID });
    const r = await kit.services.assignments.create(staff, {
      academicYearId: YEAR_ID,
      subjectId: MATH_ID,
      lessonId: artLesson.lesson.id,
      title: 'x',
      maxScore: 5,
      latePolicy: 'block',
    });
    expect(!r.ok && r.error.details?.[0]).toEqual({
      path: 'lessonId',
      issue: 'lesson_subject_mismatch',
    });
  });

  it('maxScore is editable before any submission and frozen after the first one', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const student = kit.student();
    const id = await seedAssignment(kit, staff);
    unwrap(await kit.services.assignments.update(staff, id, { maxScore: 20 }));
    unwrap(
      await kit.services.submissions.submit(student, id, { body: 'answer', fileIds: [] }, KEY1),
    );
    const frozen = await kit.services.assignments.update(staff, id, { maxScore: 30 });
    expect(!frozen.ok && frozen.error.details?.[0]?.issue).toBe('max_score_frozen');
    unwrap(await kit.services.assignments.update(staff, id, { title: 'Renamed' })); // other fields still editable
  });

  it('subject/year are not part of the patch schema and lessonId is frozen once published', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const lesson = await seedLesson(kit, staff);
    const id = await seedAssignment(kit, staff);
    const r = await kit.services.assignments.update(staff, id, { lessonId: lesson.lesson.id });
    expect(!r.ok && r.error.details?.[0]?.issue).toBe('frozen_field');
  });

  it('a closed assignment changes its due date only through reopen', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const id = await seedAssignment(kit, staff);
    unwrap(await kit.services.assignments.close(staff, id));
    const r = await kit.services.assignments.update(staff, id, {
      dueAt: '2027-02-01T00:00:00.000Z',
    });
    expect(!r.ok && r.error.code).toBe('CONFLICT');
  });

  it('archived years are read-only for every assignment write', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const id = await seedAssignment(kit, staff);
    kit.classroom.years.set(YEAR_ID, { ...kit.classroom.years.get(YEAR_ID)!, status: 'archived' });
    const results = await Promise.all([
      kit.services.assignments.update(staff, id, { title: 'x' }),
      kit.services.assignments.close(staff, id),
      kit.services.assignments.create(staff, {
        academicYearId: YEAR_ID,
        subjectId: MATH_ID,
        title: 'n',
        maxScore: 1,
        latePolicy: 'block',
      }),
    ]);
    for (const r of results) expect(!r.ok && r.error.code).toBe('ARCHIVE_READ_ONLY');
  });
});
