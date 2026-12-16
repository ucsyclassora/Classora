import type {
  AcademicYearId,
  AppError,
  AssignmentId,
  GradeId,
  LessonId,
  PageQuery,
  Result,
  Submission,
  SubmissionId,
  SubmissionVersion,
  SubmissionVersionId,
  SubjectId,
  UserId,
} from '@/shared/contracts';
import type { Page } from '../domain/pagination';
import type {
  AssignmentRecord,
  GradeRecord,
  GradeRevisionRecord,
  LessonRecord,
  SubmissionHeader,
  SubmissionVersionRecord,
} from './records';

/**
 * Persistence interfaces owned by this module. NO Supabase adapter exists yet: the learning tables are not part of
 * migrations 001–008 and Member 1 owns the final schema. Tests use `testing/in-memory.ts`.
 * Implementations MUST enforce the atomicity noted on each method (the services rely on it) and must apply
 * RLS / the user-scoped client; none of these may be backed by an unchecked service-role write.
 */

export interface LessonRepository {
  insert(record: LessonRecord): Promise<void>;
  /** Soft-deleted rows are only returned when `includeDeleted`. */
  findById(id: LessonId, options?: { includeDeleted?: boolean }): Promise<LessonRecord | null>;
  list(
    filter: {
      academicYearId: AcademicYearId;
      /** undefined = every subject; otherwise only these (the service passes the caller's eligible subjects). */
      subjectIds?: readonly SubjectId[];
      statuses: readonly ('draft' | 'published')[];
    },
    page: PageQuery,
  ): Promise<Result<Page<LessonRecord>, AppError>>;
  update(record: LessonRecord): Promise<void>;
}

export interface AssignmentRepository {
  insert(record: AssignmentRecord): Promise<void>;
  findById(id: AssignmentId): Promise<AssignmentRecord | null>;
  list(
    filter: {
      academicYearId: AcademicYearId;
      subjectIds?: readonly SubjectId[];
      statuses: readonly ('draft' | 'published' | 'closed')[];
    },
    page: PageQuery,
  ): Promise<Result<Page<AssignmentRecord>, AppError>>;
  update(record: AssignmentRecord): Promise<void>;
  countByLesson(lessonId: LessonId): Promise<number>;
}

export interface AppendVersionInput {
  readonly assignmentId: AssignmentId;
  readonly studentId: UserId;
  readonly academicYearId: AcademicYearId;
  readonly subjectId: SubjectId;
  /** Used only if the submission header does not exist yet. */
  readonly newSubmissionId: SubmissionId;
  readonly newVersionId: SubmissionVersionId;
  /** 0 when no version exists. The append MUST fail when the stored latest differs (concurrent submit). */
  readonly expectedLatestVersionNo: number;
  readonly body: string | null;
  readonly fileIds: SubmissionVersion['fileIds'];
  readonly submittedAt: SubmissionVersion['submittedAt'];
  readonly isLate: boolean;
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
}

export interface SubmissionRepository {
  findHeader(assignmentId: AssignmentId, studentId: UserId): Promise<SubmissionHeader | null>;
  /** Versions ordered by versionNo ascending. */
  listVersions(submissionId: SubmissionId): Promise<readonly SubmissionVersion[]>;
  findVersionById(
    id: SubmissionVersionId,
  ): Promise<{ readonly header: SubmissionHeader; readonly version: SubmissionVersion } | null>;
  findVersionByIdempotencyKey(
    studentId: UserId,
    assignmentId: AssignmentId,
    key: string,
  ): Promise<SubmissionVersionRecord | null>;
  /**
   * Atomic: creates the header when missing and appends the version iff the current latest versionNo equals
   * `expectedLatestVersionNo`. Versions are IMMUTABLE: this interface has no update or delete for them.
   */
  appendVersion(
    input: AppendVersionInput,
  ): Promise<Result<{ header: SubmissionHeader; version: SubmissionVersion }, 'stale'>>;
  listForAssignment(
    assignmentId: AssignmentId,
    filter: { studentId?: UserId },
    page: PageQuery,
  ): Promise<Result<Page<{ header: SubmissionHeader; submission: Submission }>, AppError>>;
  countForAssignment(assignmentId: AssignmentId): Promise<number>;
}

export interface AppendRevisionInput {
  /** Used only when this is the first revision for the version. */
  readonly newGradeId: GradeId;
  readonly submissionVersionId: SubmissionVersionId;
  readonly versionNo: number;
  readonly submissionId: SubmissionId;
  readonly assignmentId: AssignmentId;
  readonly academicYearId: AcademicYearId;
  readonly studentId: UserId;
  /** 0 when no grade exists. Fails ('stale') if the stored current revision differs. */
  readonly expectedRevisionNo: number;
  readonly revision: Omit<GradeRevisionRecord, 'revisionNo'>;
}

export interface GradeRepository {
  findById(id: GradeId): Promise<GradeRecord | null>;
  findByVersion(id: SubmissionVersionId): Promise<GradeRecord | null>;
  /** Atomic create-or-append of a revision. Revisions are append-only: no update/delete exists. */
  appendRevision(input: AppendRevisionInput): Promise<Result<GradeRecord, 'stale'>>;
  /** Atomic: sets the released pointer iff the current revision still equals `expectedCurrentRevisionNo`. */
  release(input: {
    readonly gradeId: GradeId;
    readonly expectedCurrentRevisionNo: number;
    readonly releasedAt: GradeRecord['releasedAt'];
    readonly releasedBy: UserId;
  }): Promise<Result<GradeRecord, 'stale'>>;
  listForAssignmentAndStudent(
    assignmentId: AssignmentId,
    studentId: UserId,
  ): Promise<readonly GradeRecord[]>;
  listForStudent(
    studentId: UserId,
    academicYearId: AcademicYearId,
  ): Promise<readonly GradeRecord[]>;
}

/** Read-model queries used by the learning administration module (aggregates only — never private content). */
export interface LearningStatsReader {
  countLessonsByStatus(
    academicYearId: AcademicYearId,
  ): Promise<{ draft: number; published: number }>;
  countAssignmentsByStatus(
    academicYearId: AcademicYearId,
  ): Promise<{ draft: number; published: number; closed: number }>;
  /** Per assignment: how many distinct students have submitted and how many versions have a grade / released grade. */
  assignmentProgress(
    academicYearId: AcademicYearId,
    limit: number,
  ): Promise<
    readonly {
      assignmentId: AssignmentId;
      submittedStudents: number;
      latestVersionsGraded: number;
      latestVersionsReleased: number;
    }[]
  >;
  /** Counts for the dashboard (same states as `gradingQueue`). */
  gradingQueueCounts(
    academicYearId: AcademicYearId,
  ): Promise<{ ungraded: number; unreleased: number; stale: number }>;
  /** Latest submission versions without a grade, with a grade not yet released, or graded before a newer version. */
  gradingQueue(
    academicYearId: AcademicYearId,
    filter: { assignmentId?: AssignmentId },
    page: PageQuery,
  ): Promise<
    Result<
      Page<{
        assignmentId: AssignmentId;
        submissionId: SubmissionId;
        submissionVersionId: SubmissionVersionId;
        studentId: UserId;
        versionNo: number;
        submittedAt: SubmissionVersion['submittedAt'];
        isLate: boolean;
        state: 'ungraded' | 'unreleased' | 'stale';
      }>,
      AppError
    >
  >;
}
