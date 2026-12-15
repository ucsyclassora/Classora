import { z } from 'zod';
import {
  AcademicYearId,
  AssignmentId,
  FileId,
  GradeId,
  LessonId,
  NoteId,
  SubjectId,
  SubmissionId,
  SubmissionVersionId,
  UserId,
} from './ids';
import { Instant } from './primitives';

export const Lesson = z.object({
  id: LessonId,
  academicYearId: AcademicYearId,
  subjectId: SubjectId,
  title: z.string(),
  body: z.string().nullable(),
  status: z.enum(['draft', 'published']),
  publishedAt: Instant.nullable(),
  createdBy: UserId,
});
export type Lesson = z.infer<typeof Lesson>;

export const LessonResource = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('file'),
    fileId: FileId,
    title: z.string(),
    position: z.number().int(),
  }),
  z.object({
    kind: z.literal('url'),
    url: z.string().url().startsWith('https://'),
    title: z.string(),
    position: z.number().int(),
  }),
]);
export type LessonResource = z.infer<typeof LessonResource>;

export const Assignment = z.object({
  id: AssignmentId,
  academicYearId: AcademicYearId,
  subjectId: SubjectId,
  lessonId: LessonId.nullable(),
  title: z.string(),
  instructions: z.string().nullable(),
  dueAt: Instant.nullable(),
  maxScore: z.number().positive(),
  status: z.enum(['draft', 'published', 'closed']),
  latePolicy: z.enum(['block', 'allow_flagged']),
});
export type Assignment = z.infer<typeof Assignment>;

/** Immutable once created. */
export const SubmissionVersion = z.object({
  id: SubmissionVersionId,
  submissionId: SubmissionId,
  versionNo: z.number().int().min(1),
  body: z.string().nullable(),
  fileIds: z.array(FileId),
  submittedAt: Instant,
  isLate: z.boolean(),
});
export type SubmissionVersion = z.infer<typeof SubmissionVersion>;

export const Submission = z.object({
  id: SubmissionId,
  assignmentId: AssignmentId,
  studentId: UserId,
  latestVersionNo: z.number().int(),
  versions: z.array(SubmissionVersion).optional(),
});
export type Submission = z.infer<typeof Submission>;

export const Grade = z.object({
  id: GradeId,
  submissionVersionId: SubmissionVersionId,
  score: z.number().min(0),
  maxScore: z.number().positive(),
  feedback: z.string().nullable(),
  released: z.boolean(),
  revisionNo: z.number().int(),
  gradedBy: UserId,
  gradedAt: Instant,
});
export type Grade = z.infer<typeof Grade>;

export const CreateSubmissionVersion = z
  .object({
    body: z.string().max(50_000).optional(),
    fileIds: z.array(FileId).max(10).default([]),
  })
  .strict();
export type CreateSubmissionVersion = z.infer<typeof CreateSubmissionVersion>;

/** Server rejects score > assignment.maxScore; the max-score snapshot is never client-supplied. */
export const SetGrade = z
  .object({
    score: z.number().min(0),
    feedback: z.string().max(5000).optional(),
    reason: z.string().max(500).optional(),
  })
  .strict();
export type SetGrade = z.infer<typeof SetGrade>;

export const NOTE_VISIBILITIES = ['private', 'shared', 'class'] as const;
export const Note = z.object({
  id: NoteId,
  ownerId: UserId,
  academicYearId: AcademicYearId,
  subjectId: SubjectId.nullable(),
  title: z.string(),
  body: z.string(),
  visibility: z.enum(NOTE_VISIBILITIES),
  sharedWith: z.array(UserId).optional(),
});
export type Note = z.infer<typeof Note>;
