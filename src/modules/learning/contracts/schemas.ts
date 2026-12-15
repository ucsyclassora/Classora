import { z } from 'zod';
import {
  AcademicYearId,
  AssignmentId,
  FileId,
  Instant,
  LessonId,
  PageQuery,
  SubjectId,
  UserId,
} from '@/shared/contracts';
import { hasForbiddenControlCharacters, normalizeText } from '../domain/text';
import { MAX_SCORE_LIMIT, toHundredths } from '../domain/score';

/**
 * Module-local request schemas. Every write body is `.strict()` (unknown keys => 422; blocks mass assignment).
 * Cross-module shapes (Lesson, Assignment, SetGrade, CreateSubmissionVersion, …) stay in `@/shared/contracts`.
 * Client-controlled identity (userId, ownerId, createdBy, gradedBy), timestamps, status transitions and
 * `isLate` are deliberately absent from every schema.
 */

/** Unicode text: NFC-normalized, no control characters (newline/tab allowed). */
export const safeText = (min: number, max: number) =>
  z
    .string()
    .transform(normalizeText)
    .pipe(z.string().min(min).max(max))
    .refine((v) => !hasForbiddenControlCharacters(v), { message: 'control_characters' });

const title = safeText(1, 200);
const longText = safeText(0, 50_000);

export const LessonCreate = z
  .object({
    academicYearId: AcademicYearId,
    subjectId: SubjectId,
    title,
    body: longText.nullable().optional(),
  })
  .strict();
export type LessonCreate = z.infer<typeof LessonCreate>;

export const LessonUpdate = z
  .object({ title: title.optional(), body: longText.nullable().optional() })
  .strict()
  .refine((v) => v.title !== undefined || v.body !== undefined, { message: 'empty_patch' });
export type LessonUpdate = z.infer<typeof LessonUpdate>;

export const ResourceInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('file'), fileId: FileId, title }).strict(),
  z.object({ kind: z.literal('url'), url: z.string().min(1).max(2048), title }).strict(),
]);
export type ResourceInput = z.infer<typeof ResourceInput>;

export const ResourcePositionQuery = z.object({ position: z.coerce.number().int().min(0) });
export type ResourcePositionQuery = z.infer<typeof ResourcePositionQuery>;

const maxScore = z
  .number()
  .positive()
  .max(MAX_SCORE_LIMIT)
  .refine((v) => toHundredths(v) !== null, { message: 'score_precision' });

export const AssignmentCreate = z
  .object({
    academicYearId: AcademicYearId,
    subjectId: SubjectId,
    lessonId: LessonId.nullable().optional(),
    title,
    instructions: longText.nullable().optional(),
    dueAt: Instant.nullable().optional(),
    maxScore,
    /** D-014: late submissions are allowed and flagged unless the author explicitly blocks them. */
    latePolicy: z.enum(['block', 'allow_flagged']).default('allow_flagged'),
  })
  .strict();
export type AssignmentCreate = z.infer<typeof AssignmentCreate>;

export const AssignmentUpdate = z
  .object({
    title: title.optional(),
    instructions: longText.nullable().optional(),
    dueAt: Instant.nullable().optional(),
    maxScore: maxScore.optional(),
    latePolicy: z.enum(['block', 'allow_flagged']).optional(),
    lessonId: LessonId.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'empty_patch' });
export type AssignmentUpdate = z.infer<typeof AssignmentUpdate>;

/** `dueAt` is optional: omitting it keeps the previous due date (which may already be in the past). */
export const AssignmentReopen = z.object({ dueAt: Instant.nullable().optional() }).strict();
export type AssignmentReopen = z.infer<typeof AssignmentReopen>;

export const LessonListQuery = PageQuery.extend({
  yearId: AcademicYearId,
  subjectId: SubjectId.optional(),
});
export type LessonListQuery = z.infer<typeof LessonListQuery>;

export const AssignmentListQuery = PageQuery.extend({
  yearId: AcademicYearId,
  subjectId: SubjectId.optional(),
  status: z.enum(['draft', 'published', 'closed']).optional(),
});
export type AssignmentListQuery = z.infer<typeof AssignmentListQuery>;

/** L-9. `studentId` is a proposed filter on the existing endpoint (used by the review screen). */
export const SubmissionListQuery = PageQuery.extend({ studentId: UserId.optional() });
export type SubmissionListQuery = z.infer<typeof SubmissionListQuery>;

export const IdempotencyKey = z.string().uuid();
export const AssignmentIdParam = AssignmentId;
