import { z } from 'zod';
import type {
  AcademicYearId,
  AssignmentId,
  FileId,
  GradeId,
  LessonId,
  LessonResource,
  SubjectId,
  SubmissionId,
  SubmissionVersion,
  SubmissionVersionId,
  UserId,
} from '@/shared/contracts';
import type {
  AssignmentRecord,
  GradeRecord,
  LessonRecord,
  SubmissionHeader,
} from '../ports/records';

/** Row parsers/mappers. Ids are format-checked by zod and then branded; timestamps are normalised to ISO milliseconds. */
const uuid = z.string().uuid();
const instant = z.string().transform((v) => new Date(v).toISOString());
const nullableInstant = instant.nullable();

export const LESSON_COLUMNS =
  'id,academic_year_id,subject_id,title,body,status,published_at,created_by,created_at,updated_at,deleted_at,lesson_resources(position,kind,file_id,url,title)';

const ResourceRow = z.object({
  position: z.number().int(),
  kind: z.enum(['file', 'url']),
  file_id: uuid.nullable(),
  url: z.string().nullable(),
  title: z.string(),
});

export const LessonRow = z.object({
  id: uuid,
  academic_year_id: uuid,
  subject_id: uuid,
  title: z.string(),
  body: z.string().nullable(),
  status: z.enum(['draft', 'published']),
  published_at: nullableInstant,
  created_by: uuid,
  created_at: instant,
  updated_at: instant,
  deleted_at: nullableInstant,
  lesson_resources: z.array(ResourceRow),
});

const toResource = (r: z.infer<typeof ResourceRow>): LessonResource =>
  r.kind === 'file'
    ? { kind: 'file', fileId: r.file_id as FileId, title: r.title, position: r.position }
    : { kind: 'url', url: r.url ?? '', title: r.title, position: r.position };

export const toLessonRecord = (row: unknown): LessonRecord => {
  const r = LessonRow.parse(row);
  return {
    lesson: {
      id: r.id as LessonId,
      academicYearId: r.academic_year_id as AcademicYearId,
      subjectId: r.subject_id as SubjectId,
      title: r.title,
      body: r.body,
      status: r.status,
      publishedAt: r.published_at,
      createdBy: r.created_by as UserId,
    },
    resources: [...r.lesson_resources].sort((a, b) => a.position - b.position).map(toResource),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at,
  };
};

export const ASSIGNMENT_COLUMNS =
  'id,academic_year_id,subject_id,lesson_id,title,instructions,due_at,max_score,status,late_policy,created_by,created_at,updated_at,reopened_at';

const AssignmentRow = z.object({
  id: uuid,
  academic_year_id: uuid,
  subject_id: uuid,
  lesson_id: uuid.nullable(),
  title: z.string(),
  instructions: z.string().nullable(),
  due_at: nullableInstant,
  max_score: z.coerce.number(),
  status: z.enum(['draft', 'published', 'closed']),
  late_policy: z.enum(['block', 'allow_flagged']),
  created_by: uuid,
  created_at: instant,
  updated_at: instant,
  reopened_at: nullableInstant,
});

export const toAssignmentRecord = (row: unknown): AssignmentRecord => {
  const r = AssignmentRow.parse(row);
  return {
    assignment: {
      id: r.id as AssignmentId,
      academicYearId: r.academic_year_id as AcademicYearId,
      subjectId: r.subject_id as SubjectId,
      lessonId: r.lesson_id as LessonId | null,
      title: r.title,
      instructions: r.instructions,
      dueAt: r.due_at,
      maxScore: r.max_score,
      status: r.status,
      latePolicy: r.late_policy,
    },
    createdBy: r.created_by as UserId,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    reopenedAt: r.reopened_at,
  };
};

export const HEADER_COLUMNS =
  'id,assignment_id,student_id,latest_version_no,academic_year_id,subject_id,last_submitted_at';

export const HeaderRow = z.object({
  id: uuid,
  assignment_id: uuid,
  student_id: uuid,
  latest_version_no: z.number().int(),
  academic_year_id: uuid,
  subject_id: uuid,
  last_submitted_at: instant,
});

export const toHeader = (r: z.infer<typeof HeaderRow>): SubmissionHeader => ({
  submission: {
    id: r.id as SubmissionId,
    assignmentId: r.assignment_id as AssignmentId,
    studentId: r.student_id as UserId,
    latestVersionNo: r.latest_version_no,
  },
  academicYearId: r.academic_year_id as AcademicYearId,
  subjectId: r.subject_id as SubjectId,
});

export const VERSION_COLUMNS =
  'id,submission_id,version_no,body,submitted_at,is_late,submission_files(position,file_id)';

export const VersionRow = z.object({
  id: uuid,
  submission_id: uuid,
  version_no: z.number().int(),
  body: z.string().nullable(),
  submitted_at: instant,
  is_late: z.boolean(),
  submission_files: z.array(z.object({ position: z.number().int(), file_id: uuid })),
});

export const toVersion = (r: z.infer<typeof VersionRow>): SubmissionVersion => ({
  id: r.id as SubmissionVersionId,
  submissionId: r.submission_id as SubmissionId,
  versionNo: r.version_no,
  body: r.body,
  fileIds: [...r.submission_files]
    .sort((a, b) => a.position - b.position)
    .map((f) => f.file_id as FileId),
  submittedAt: r.submitted_at,
  isLate: r.is_late,
});

export const GRADE_COLUMNS =
  'id,submission_version_id,submission_id,assignment_id,academic_year_id,student_id,version_no,released_revision_no,released_at,grade_revisions(revision_no,score,max_score,feedback,graded_at)';

export const GradeRow = z.object({
  id: uuid,
  submission_version_id: uuid,
  submission_id: uuid,
  assignment_id: uuid,
  academic_year_id: uuid,
  student_id: uuid,
  version_no: z.number().int(),
  released_revision_no: z.number().int().nullable(),
  released_at: nullableInstant,
  grade_revisions: z.array(
    z.object({
      revision_no: z.number().int(),
      score: z.coerce.number(),
      max_score: z.coerce.number(),
      feedback: z.string().nullable(),
      graded_at: instant,
    }),
  ),
});

export const GradePrivateRow = z.object({
  grade_id: uuid,
  revision_no: z.number().int(),
  reason: z.string().nullable(),
  graded_by: uuid,
  released_by: uuid.nullable(),
});

/** Stands in for the grader id in records built for callers who may not know it (students; never serialised to them). */
export const WITHHELD_USER = '00000000-0000-0000-0000-000000000000' as UserId;

export const toGradeRecord = (
  r: z.infer<typeof GradeRow>,
  privateRows: readonly z.infer<typeof GradePrivateRow>[],
): GradeRecord => {
  const mine = privateRows.filter((p) => p.grade_id === r.id);
  return {
    id: r.id as GradeId,
    submissionVersionId: r.submission_version_id as SubmissionVersionId,
    versionNo: r.version_no,
    submissionId: r.submission_id as SubmissionId,
    assignmentId: r.assignment_id as AssignmentId,
    academicYearId: r.academic_year_id as AcademicYearId,
    studentId: r.student_id as UserId,
    revisions: [...r.grade_revisions]
      .sort((a, b) => a.revision_no - b.revision_no)
      .map((rev) => {
        const hidden = mine.find((p) => p.revision_no === rev.revision_no);
        return {
          revisionNo: rev.revision_no,
          score: rev.score,
          maxScore: rev.max_score,
          feedback: rev.feedback,
          reason: hidden?.reason ?? null,
          gradedBy: (hidden?.graded_by as UserId | undefined) ?? WITHHELD_USER,
          gradedAt: rev.graded_at,
        };
      }),
    releasedRevisionNo: r.released_revision_no,
    releasedAt: r.released_at,
    releasedBy: (mine[0]?.released_by as UserId | null | undefined) ?? null,
  };
};
