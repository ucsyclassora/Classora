'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import {
  AcademicYearId,
  AssignmentId,
  GradeId,
  LessonId,
  SetGrade,
  SubmissionVersionId,
  SubjectId,
  type AppError,
  type Result,
} from '@/shared/contracts';
import {
  AssignmentCreate,
  AssignmentUpdate,
  LessonCreate,
  LessonUpdate,
  ResourceInput,
  classroomLocalToInstant,
  failedAction,
  resolveLearningForPage,
  toActionResult,
  type ActionResult,
  type AssignmentFormValues,
  type GradeFormValues,
  type LessonFormValues,
  type LearningRuntime,
} from '@/modules/learning';

/**
 * Staff Server Actions. They parse input and delegate; every authorization decision (permission keys, year
 * writability, self-grading, archive read-only) is taken by the services, never by the UI or by these wrappers.
 */
const invalid = (): ActionResult<never> => failedAction('VALIDATION_FAILED', 'validation.failed');

async function withRuntime<T>(
  run: (rt: LearningRuntime) => Promise<ActionResult<T>>,
): Promise<ActionResult<T>> {
  const rt = await resolveLearningForPage();
  return rt.ok ? run(rt.value) : toActionResult<never, T>(rt);
}
const done = <T>(result: Result<T, AppError>, paths: readonly string[]): ActionResult<null> => {
  if (result.ok) for (const p of paths) revalidatePath(p);
  return toActionResult(result);
};

/* ---------------- lessons ---------------- */
export async function createLessonAction(
  yearId: string,
  values: LessonFormValues,
): Promise<ActionResult<null>> {
  const input = LessonCreate.safeParse({
    academicYearId: yearId,
    subjectId: values.subjectId,
    title: values.title,
    body: values.body,
  });
  if (!input.success) return invalid();
  const created = await withRuntime((rt) =>
    rt.services.lessons
      .create(rt.ctx, input.data)
      .then((r) =>
        r.ok ? { ok: true, value: r.value.lesson.id } : toActionResult<never, string>(r),
      ),
  );
  if (!created.ok) return created;
  revalidatePath('/admin/learning/lessons');
  redirect(`/admin/learning/lessons/${created.value}`);
}

export async function updateLessonAction(
  lessonId: string,
  values: LessonFormValues,
): Promise<ActionResult<null>> {
  const id = LessonId.safeParse(lessonId);
  const patch = LessonUpdate.safeParse({ title: values.title, body: values.body });
  if (!id.success || !patch.success) return invalid();
  return withRuntime(async (rt) =>
    done(await rt.services.lessons.update(rt.ctx, id.data, patch.data), [
      `/admin/learning/lessons/${id.data}`,
      '/lessons',
    ]),
  );
}
export async function publishLessonAction(lessonId: string): Promise<ActionResult<null>> {
  const id = LessonId.safeParse(lessonId);
  if (!id.success) return invalid();
  return withRuntime(async (rt) =>
    done(await rt.services.lessons.publish(rt.ctx, id.data), [
      `/admin/learning/lessons/${id.data}`,
      '/lessons',
    ]),
  );
}
export async function unpublishLessonAction(lessonId: string): Promise<ActionResult<null>> {
  const id = LessonId.safeParse(lessonId);
  if (!id.success) return invalid();
  return withRuntime(async (rt) =>
    done(await rt.services.lessons.unpublish(rt.ctx, id.data), [
      `/admin/learning/lessons/${id.data}`,
      '/lessons',
    ]),
  );
}
export async function deleteLessonAction(lessonId: string): Promise<ActionResult<null>> {
  const id = LessonId.safeParse(lessonId);
  if (!id.success) return invalid();
  const result = await withRuntime(async (rt) =>
    done(await rt.services.lessons.remove(rt.ctx, id.data), [
      '/admin/learning/lessons',
      '/lessons',
    ]),
  );
  if (result.ok) redirect('/admin/learning/lessons');
  return result;
}
export async function addLessonLinkAction(
  lessonId: string,
  link: { url: string; title: string },
): Promise<ActionResult<null>> {
  const id = LessonId.safeParse(lessonId);
  const input = ResourceInput.safeParse({ kind: 'url', url: link.url, title: link.title });
  if (!id.success || !input.success) return invalid();
  return withRuntime(async (rt) =>
    done(await rt.services.lessons.addResource(rt.ctx, id.data, input.data), [
      `/admin/learning/lessons/${id.data}`,
    ]),
  );
}
export async function removeLessonResourceAction(
  lessonId: string,
  position: number,
): Promise<ActionResult<null>> {
  const id = LessonId.safeParse(lessonId);
  if (!id.success || !Number.isInteger(position) || position < 0) return invalid();
  return withRuntime(async (rt) =>
    done(await rt.services.lessons.removeResource(rt.ctx, id.data, position), [
      `/admin/learning/lessons/${id.data}`,
    ]),
  );
}

/* ---------------- assignments ---------------- */
function assignmentPayload(values: AssignmentFormValues) {
  const dueAt = values.dueAtLocal === '' ? null : classroomLocalToInstant(values.dueAtLocal);
  return {
    title: values.title,
    instructions: values.instructions === '' ? null : values.instructions,
    dueAt,
    maxScore: Number(values.maxScore),
    latePolicy: values.latePolicy,
  };
}
export async function createAssignmentAction(
  yearId: string,
  values: AssignmentFormValues,
): Promise<ActionResult<null>> {
  const input = AssignmentCreate.safeParse({
    academicYearId: AcademicYearId.safeParse(yearId).success ? yearId : '',
    subjectId: SubjectId.safeParse(values.subjectId).success ? values.subjectId : '',
    ...assignmentPayload(values),
  });
  if (!input.success) return invalid();
  const created = await withRuntime((rt) =>
    rt.services.assignments
      .create(rt.ctx, input.data)
      .then((r) =>
        r.ok ? { ok: true, value: r.value.assignment.id } : toActionResult<never, string>(r),
      ),
  );
  if (!created.ok) return created;
  revalidatePath('/admin/learning/assignments');
  redirect(`/admin/learning/assignments/${created.value}`);
}
export async function updateAssignmentAction(
  assignmentId: string,
  values: AssignmentFormValues,
): Promise<ActionResult<null>> {
  const id = AssignmentId.safeParse(assignmentId);
  const { title, instructions, dueAt, maxScore, latePolicy } = assignmentPayload(values);
  const patch = AssignmentUpdate.safeParse({ title, instructions, dueAt, maxScore, latePolicy });
  if (!id.success || !patch.success) return invalid();
  return withRuntime(async (rt) =>
    done(await rt.services.assignments.update(rt.ctx, id.data, patch.data), [
      `/admin/learning/assignments/${id.data}`,
      `/assignments/${id.data}`,
    ]),
  );
}
const lifecycle =
  (op: 'publish' | 'close') =>
  async (assignmentId: string): Promise<ActionResult<null>> => {
    const id = AssignmentId.safeParse(assignmentId);
    if (!id.success) return invalid();
    return withRuntime(async (rt) =>
      done(await rt.services.assignments[op](rt.ctx, id.data), [
        `/admin/learning/assignments/${id.data}`,
        '/assignments',
      ]),
    );
  };
export async function publishAssignmentAction(assignmentId: string): Promise<ActionResult<null>> {
  return lifecycle('publish')(assignmentId);
}
export async function closeAssignmentAction(assignmentId: string): Promise<ActionResult<null>> {
  return lifecycle('close')(assignmentId);
}
export async function reopenAssignmentAction(
  assignmentId: string,
  dueAtLocal: string,
): Promise<ActionResult<null>> {
  const id = AssignmentId.safeParse(assignmentId);
  const dueAt = dueAtLocal === '' ? undefined : classroomLocalToInstant(dueAtLocal);
  if (!id.success || dueAt === null) return invalid();
  return withRuntime(async (rt) =>
    done(
      await rt.services.assignments.reopen(rt.ctx, id.data, dueAt === undefined ? {} : { dueAt }),
      [`/admin/learning/assignments/${id.data}`, '/assignments'],
    ),
  );
}

/* ---------------- grading ---------------- */
export async function gradeVersionAction(
  assignmentId: string,
  versionId: string,
  values: GradeFormValues,
): Promise<ActionResult<null>> {
  const aid = AssignmentId.safeParse(assignmentId);
  const vid = SubmissionVersionId.safeParse(versionId);
  const input = SetGrade.safeParse({
    score: Number(values.score),
    ...(values.feedback.trim() === '' ? {} : { feedback: values.feedback }),
    ...(values.reason.trim() === '' ? {} : { reason: values.reason }),
  });
  if (!aid.success || !vid.success || !input.success) return invalid();
  return withRuntime(async (rt) =>
    done(await rt.services.grades.setGrade(rt.ctx, vid.data, input.data), [
      `/admin/learning/assignments/${aid.data}/submissions`,
      '/admin/learning/grading-queue',
    ]),
  );
}
export async function releaseGradeAction(
  assignmentId: string,
  gradeId: string,
): Promise<ActionResult<null>> {
  const aid = AssignmentId.safeParse(assignmentId);
  const gid = GradeId.safeParse(gradeId);
  if (!aid.success || !gid.success) return invalid();
  return withRuntime(async (rt) =>
    done(await rt.services.grades.release(rt.ctx, gid.data), [
      `/admin/learning/assignments/${aid.data}/submissions`,
      '/admin/learning/grading-queue',
      `/assignments/${aid.data}`,
    ]),
  );
}
