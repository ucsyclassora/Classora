import type {
  AppError,
  Assignment,
  AssignmentId,
  AuthContext,
  Result,
  SubjectId,
} from '@/shared/contracts';
import { AssignmentCreate } from '../contracts/schemas';
import type { LessonView } from '../services';
import { MATH_ID, YEAR_ID, type LearningTestKit } from './kit';

/** Unwrap a Result in a test; throws with the error code so a failing precondition is easy to read. */
export function unwrap<T>(result: Result<T, AppError>): T {
  if (!result.ok) throw new Error(`expected ok, got ${result.error.code}: ${result.error.message}`);
  return result.value;
}

export async function seedLesson(
  kit: LearningTestKit,
  staff: AuthContext,
  options: { subjectId?: SubjectId; publish?: boolean; title?: string } = {},
): Promise<LessonView> {
  const created = unwrap(
    await kit.services.lessons.create(staff, {
      academicYearId: YEAR_ID,
      subjectId: options.subjectId ?? MATH_ID,
      title: options.title ?? 'Fractions',
      body: 'Intro',
    }),
  );
  if (options.publish === false) return created;
  return unwrap(await kit.services.lessons.publish(staff, created.lesson.id));
}

export async function seedAssignment(
  kit: LearningTestKit,
  staff: AuthContext,
  options: {
    publish?: boolean;
    dueAt?: string | null;
    maxScore?: number;
    latePolicy?: Assignment['latePolicy'];
    lessonId?: Assignment['lessonId'];
    subjectId?: SubjectId;
  } = {},
): Promise<AssignmentId> {
  const input = AssignmentCreate.parse({
    academicYearId: YEAR_ID,
    subjectId: options.subjectId ?? MATH_ID,
    title: 'Homework 1',
    instructions: 'Solve all',
    maxScore: options.maxScore ?? 10,
    dueAt: options.dueAt === undefined ? '2026-12-20T00:00:00.000Z' : options.dueAt,
    latePolicy: options.latePolicy ?? 'allow_flagged',
    ...(options.lessonId === undefined ? {} : { lessonId: options.lessonId }),
  });
  const created = unwrap(await kit.services.assignments.create(staff, input));
  if (options.publish !== false)
    unwrap(await kit.services.assignments.publish(staff, created.assignment.id));
  return created.assignment.id;
}

export const KEY1 = '44444444-4444-4444-8444-000000000001';
export const KEY2 = '44444444-4444-4444-8444-000000000002';
export const KEY3 = '44444444-4444-4444-8444-000000000003';
