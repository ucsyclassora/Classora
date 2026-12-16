import { describe, expect, it } from 'vitest';
import { makeAuthContext } from '@/platform/testing';
import {
  ARCHIVED_YEAR_ID,
  ART_ID,
  MATH_ID,
  OLD_MATH_ID,
  YEAR_ID,
  createLearningTestKit,
} from '../testing/kit';
import { seedAssignment, seedLesson, unwrap } from '../testing/seed';
import { FileId, type LessonId } from '@/shared/contracts';

const page = { page: { limit: 30 } } as const;

describe('lessons: reads', () => {
  it('members see only PUBLISHED lessons of subjects they are enrolled in', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const student = kit.student(); // enrolled in MATH only
    await seedLesson(kit, staff, { title: 'Published math' });
    await seedLesson(kit, staff, { title: 'Draft math', publish: false });
    await seedLesson(kit, staff, { title: 'Art', subjectId: ART_ID });

    const listed = unwrap(
      await kit.services.lessons.list(student, { academicYearId: YEAR_ID, ...page }),
    );
    expect(listed.items.map((l) => l.title)).toEqual(['Published math']);
  });

  it('staff with lessons.manage see drafts too', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    await seedLesson(kit, staff, { publish: false });
    const listed = unwrap(
      await kit.services.lessons.list(staff, { academicYearId: YEAR_ID, ...page }),
    );
    expect(listed.items).toHaveLength(1);
  });

  it('a hidden draft and a non-existent lesson are indistinguishable (NOT_FOUND, same message)', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const student = kit.student();
    const draft = await seedLesson(kit, staff, { publish: false });
    const hidden = await kit.services.lessons.get(student, draft.lesson.id);
    const missing = await kit.services.lessons.get(
      student,
      '99999999-9999-4999-8999-999999999999' as LessonId,
    );
    expect(hidden.ok || missing.ok).toBe(false);
    if (!hidden.ok && !missing.ok) expect(hidden.error).toEqual(missing.error);
  });

  it('a lesson of a subject the member is not enrolled in is NOT_FOUND', async () => {
    const kit = createLearningTestKit();
    const art = await seedLesson(kit, kit.staff(), { subjectId: ART_ID });
    const r = await kit.services.lessons.get(kit.student(), art.lesson.id);
    expect(!r.ok && r.error.code).toBe('NOT_FOUND');
  });

  it('a user who is not a member of the year gets NOT_FOUND for the whole listing', async () => {
    const kit = createLearningTestKit();
    const outsider = makeAuthContext({ role: 'member' });
    const r = await kit.services.lessons.list(outsider, { academicYearId: YEAR_ID, ...page });
    expect(!r.ok && r.error.code).toBe('NOT_FOUND');
  });

  it.each(['pending', 'rejected', 'suspended', 'disabled'] as const)(
    '%s accounts are denied with the ACCOUNT_* code',
    async (status) => {
      const kit = createLearningTestKit();
      const ctx = makeAuthContext({ role: 'member', accountStatus: status });
      const r = await kit.services.lessons.list(ctx, { academicYearId: YEAR_ID, ...page });
      expect(!r.ok && r.error.code).toBe(`ACCOUNT_${status.toUpperCase()}`);
    },
  );
});

describe('lessons: writes and permissions', () => {
  it('members and admins without lessons.manage cannot create, update, publish or delete', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const lesson = await seedLesson(kit, staff, { publish: false });
    const member = kit.student();
    const plainAdmin = makeAuthContext({ role: 'admin' }); // admin without a grant
    for (const actor of [member, plainAdmin]) {
      const input = { academicYearId: YEAR_ID, subjectId: MATH_ID, title: 'x' };
      expect((await kit.services.lessons.create(actor, input)).ok).toBe(false);
      expect((await kit.services.lessons.update(actor, lesson.lesson.id, { title: 'y' })).ok).toBe(
        false,
      );
      expect((await kit.services.lessons.publish(actor, lesson.lesson.id)).ok).toBe(false);
      expect((await kit.services.lessons.remove(actor, lesson.lesson.id)).ok).toBe(false);
    }
  });

  it('an admin holding the delegated lessons.manage grant can create', async () => {
    const kit = createLearningTestKit();
    const admin = makeAuthContext({ role: 'admin', permissions: ['lessons.manage'] });
    const r = await kit.services.lessons.create(admin, {
      academicYearId: YEAR_ID,
      subjectId: MATH_ID,
      title: 'ok',
    });
    expect(r.ok).toBe(true);
  });

  it('rejects a subject that does not belong to the lesson year', async () => {
    const kit = createLearningTestKit();
    const r = await kit.services.lessons.create(kit.staff(), {
      academicYearId: YEAR_ID,
      subjectId: OLD_MATH_ID,
      title: 'x',
    });
    expect(!r.ok && r.error.details?.[0]).toEqual({
      path: 'subjectId',
      issue: 'subject_year_mismatch',
    });
  });

  it('archived years are read-only: ARCHIVE_READ_ONLY for create/update/publish', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const create = await kit.services.lessons.create(staff, {
      academicYearId: ARCHIVED_YEAR_ID,
      subjectId: OLD_MATH_ID,
      title: 'x',
    });
    expect(!create.ok && create.error.code).toBe('ARCHIVE_READ_ONLY');
    // A lesson that exists in the archived year (written while the year was active) cannot be changed any more.
    const lesson = await seedLesson(kit, staff, { publish: false });
    const record = await kit.repos.lessons.findById(lesson.lesson.id);
    await kit.repos.lessons.update({
      ...record!,
      lesson: { ...record!.lesson, academicYearId: ARCHIVED_YEAR_ID, subjectId: OLD_MATH_ID },
    });
    const upd = await kit.services.lessons.update(staff, lesson.lesson.id, { title: 'changed' });
    expect(!upd.ok && upd.error.code).toBe('ARCHIVE_READ_ONLY');
    const pub = await kit.services.lessons.publish(staff, lesson.lesson.id);
    expect(!pub.ok && pub.error.code).toBe('ARCHIVE_READ_ONLY');
  });

  it('former members can READ published lessons of an archived year but see nothing for other users', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const lesson = await seedLesson(kit, staff);
    const record = await kit.repos.lessons.findById(lesson.lesson.id);
    await kit.repos.lessons.update({
      ...record!,
      lesson: { ...record!.lesson, academicYearId: ARCHIVED_YEAR_ID, subjectId: OLD_MATH_ID },
    });
    const former = makeAuthContext({ role: 'member' });
    kit.classroom.former.add(`${former.userId}:${ARCHIVED_YEAR_ID}`);
    expect(unwrap(await kit.services.lessons.get(former, lesson.lesson.id)).lesson.title).toBe(
      'Fractions',
    );
    const stranger = makeAuthContext({ role: 'member' });
    const r = await kit.services.lessons.get(stranger, lesson.lesson.id);
    expect(!r.ok && r.error.code).toBe('NOT_FOUND');
  });

  it('publish and unpublish are audited, idempotent and never log lesson text', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const draft = await seedLesson(kit, staff, { publish: false, title: 'Secret title' });
    unwrap(await kit.services.lessons.publish(staff, draft.lesson.id));
    unwrap(await kit.services.lessons.publish(staff, draft.lesson.id)); // safe re-call
    expect(kit.audit.events.filter((e) => e.event.action === 'lesson.published')).toHaveLength(1);
    unwrap(await kit.services.lessons.unpublish(staff, draft.lesson.id));
    expect(kit.audit.events.map((e) => e.event.action)).toEqual([
      'lesson.published',
      'lesson.unpublished',
    ]);
    expect(JSON.stringify(kit.audit.events)).not.toContain('Secret title');
  });

  it('fails closed when the audit write fails (no success reported)', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const draft = await seedLesson(kit, staff, { publish: false });
    const failing = { ...kit.deps, audit: { record: () => Promise.reject(new Error('db down')) } };
    const { createLessonService } = await import('./lessons');
    const r = await createLessonService(failing).publish(staff, draft.lesson.id);
    expect(!r.ok && r.error.code).toBe('INTERNAL');
  });

  it('deleting a lesson with a linked assignment is blocked; otherwise soft-deletes', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const lesson = await seedLesson(kit, staff);
    await seedAssignment(kit, staff, { lessonId: lesson.lesson.id, publish: false });
    const blocked = await kit.services.lessons.remove(staff, lesson.lesson.id);
    expect(!blocked.ok && blocked.error.code).toBe('CONFLICT');
    const free = await seedLesson(kit, staff, { title: 'Free', publish: false });
    unwrap(await kit.services.lessons.remove(staff, free.lesson.id));
    const gone = await kit.services.lessons.get(staff, free.lesson.id);
    expect(!gone.ok && gone.error.code).toBe('NOT_FOUND');
  });
});

describe('lesson resources', () => {
  it('stores validated https URLs, rejects unsafe ones', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const lesson = await seedLesson(kit, staff, { publish: false });
    const ok1 = unwrap(
      await kit.services.lessons.addResource(staff, lesson.lesson.id, {
        kind: 'url',
        url: 'https://example.org/a',
        title: 'Ref',
      }),
    );
    expect(ok1.resources).toHaveLength(1);
    const bad = await kit.services.lessons.addResource(staff, lesson.lesson.id, {
      kind: 'url',
      url: 'http://example.org',
      title: 'x',
    });
    expect(!bad.ok && bad.error.code).toBe('VALIDATION_FAILED');
    const ip = await kit.services.lessons.addResource(staff, lesson.lesson.id, {
      kind: 'url',
      url: 'https://10.0.0.1/x',
      title: 'x',
    });
    expect(ip.ok).toBe(false);
  });

  it('attaches a file only if the ACTOR may attach it (confused-deputy guard)', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const lesson = await seedLesson(kit, staff, { publish: false });
    const fileId = FileId.parse('66666666-6666-4666-8666-000000000001');
    const denied = await kit.services.lessons.addResource(staff, lesson.lesson.id, {
      kind: 'file',
      fileId,
      title: 'Sheet',
    });
    expect(!denied.ok && denied.error.code).toBe('FORBIDDEN');
    kit.files.allow(staff.userId, fileId);
    const allowed = unwrap(
      await kit.services.lessons.addResource(staff, lesson.lesson.id, {
        kind: 'file',
        fileId,
        title: 'Sheet',
      }),
    );
    expect(allowed.resources[0]).toMatchObject({ kind: 'file', position: 0 });
  });

  it('removing a resource renumbers positions; publish re-validates files', async () => {
    const kit = createLearningTestKit();
    const staff = kit.staff();
    const lesson = await seedLesson(kit, staff, { publish: false });
    const fileId = FileId.parse('66666666-6666-4666-8666-000000000002');
    kit.files.allow(staff.userId, fileId);
    unwrap(
      await kit.services.lessons.addResource(staff, lesson.lesson.id, {
        kind: 'url',
        url: 'https://example.org/1',
        title: 'one',
      }),
    );
    unwrap(
      await kit.services.lessons.addResource(staff, lesson.lesson.id, {
        kind: 'file',
        fileId,
        title: 'two',
      }),
    );
    const after = unwrap(await kit.services.lessons.removeResource(staff, lesson.lesson.id, 0));
    expect(after.resources.map((r) => [r.position, r.title])).toEqual([[0, 'two']]);
    kit.files.attachable.clear(); // file became unavailable before publish
    const pub = await kit.services.lessons.publish(staff, lesson.lesson.id);
    expect(!pub.ok && pub.error.details?.[0]).toEqual({
      path: 'resources.0',
      issue: 'resource_unavailable',
    });
  });
});
