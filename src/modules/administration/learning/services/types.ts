import type { AcademicYear, AssignmentId, SubmissionVersionId, UserId } from '@/shared/contracts';

/** Serializable view types shared by the service and the (client) views. Leaf file: imports nothing from other modules. */
export interface AssignmentProgressRow {
  readonly assignmentId: AssignmentId;
  readonly submittedStudents: number;
  readonly latestVersionsGraded: number;
  readonly latestVersionsReleased: number;
}

/**
 * Each card is `null` when the caller lacks the permission that governs it, so a delegated admin with ONLY
 * `grades.manage` never receives lesson or submission aggregates. Everything here is an aggregate: no student content.
 */
export interface LearningDashboard {
  readonly year: AcademicYear;
  readonly readOnly: boolean;
  readonly lessons: { draft: number; published: number } | null;
  readonly assignments: { draft: number; published: number; closed: number } | null;
  readonly progress: readonly AssignmentProgressRow[] | null;
  readonly grading: { ungraded: number; unreleased: number; stale: number } | null;
}

export interface GradingQueueRow {
  readonly assignmentId: AssignmentId;
  readonly submissionVersionId: SubmissionVersionId;
  readonly studentId: UserId;
  readonly versionNo: number;
  readonly submittedAt: string;
  readonly isLate: boolean;
  readonly state: 'ungraded' | 'unreleased' | 'stale';
}
