import type {
  AcademicYearId,
  Assignment,
  AssignmentId,
  GradeId,
  Instant,
  Lesson,
  LessonResource,
  Submission,
  SubjectId,
  SubmissionId,
  SubmissionVersion,
  SubmissionVersionId,
  UserId,
} from '@/shared/contracts';

/**
 * Module-local persistence records. They WRAP the shared contract shapes and add only what persistence needs
 * (timestamps, soft-delete, denormalized ids). None of these crosses a module boundary or an API response.
 */

export interface LessonRecord {
  readonly lesson: Lesson;
  /** Ordered by `position` (position is the only address a resource has in the shared contract). */
  readonly resources: readonly LessonResource[];
  readonly createdAt: Instant;
  readonly updatedAt: Instant;
  readonly deletedAt: Instant | null;
}

export interface AssignmentRecord {
  readonly assignment: Assignment;
  readonly createdBy: UserId;
  readonly createdAt: Instant;
  readonly updatedAt: Instant;
  /**
   * Set by the assignment `/reopen` operation (D-014: "after grade release, a new version requires reopening").
   * A released grade stops locking resubmission if it was released BEFORE this instant. Interpretation pending
   * Member 1 confirmation — see docs/proposals/member-3/OPEN_ITEMS.md (U-01).
   */
  readonly reopenedAt: Instant | null;
}

export interface SubmissionVersionRecord {
  readonly version: SubmissionVersion;
  /** Idempotency replay data (L-7 IK). Never returned to clients. */
  readonly idempotencyKey: string;
  readonly requestFingerprint: string;
}

export interface SubmissionHeader {
  readonly submission: Omit<Submission, 'versions'>;
  readonly academicYearId: AcademicYearId;
  readonly subjectId: SubjectId;
}

export interface GradeRevisionRecord {
  readonly revisionNo: number;
  readonly score: number;
  readonly maxScore: number;
  readonly feedback: string | null;
  readonly reason: string | null;
  readonly gradedBy: UserId;
  readonly gradedAt: Instant;
}

/** One grade per submission version (D-015) with append-only revisions. */
export interface GradeRecord {
  readonly id: GradeId;
  readonly submissionVersionId: SubmissionVersionId;
  readonly versionNo: number;
  readonly submissionId: SubmissionId;
  readonly assignmentId: AssignmentId;
  readonly academicYearId: AcademicYearId;
  readonly studentId: UserId;
  readonly revisions: readonly GradeRevisionRecord[];
  /** The revision the student may see; null = nothing released. */
  readonly releasedRevisionNo: number | null;
  readonly releasedAt: Instant | null;
  readonly releasedBy: UserId | null;
}
