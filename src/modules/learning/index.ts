/**
 * PUBLIC API of the learning module (lessons, assignments, submissions, grades).
 * Other modules and `src/app` import ONLY from here (`@/modules/learning`).
 * In-memory adapters and the test kit are intentionally NOT exported.
 */

// Request schemas owned by this module (cross-module shapes stay in `@/shared/contracts`).
export * from './contracts/schemas';

// Services and their view types.
export { createLearningServices, toSharedGrade } from './services';
export type {
  AssignmentService,
  AssignmentView,
  GradeRevisionView,
  GradeService,
  LearningServices,
  LessonService,
  LessonView,
  MySubmissionView,
  StudentGradeView,
  SubmissionReceipt,
  SubmissionService,
} from './services';

// Persistence / integration ports (Member 1 implements the adapters).
export { DEFAULT_LEARNING_POLICY } from './ports/deps';
export type {
  DirectoryPort,
  LearningDeps,
  LearningPolicy,
  SubjectDirectoryPort,
} from './ports/deps';
export type {
  AppendRevisionInput,
  AppendVersionInput,
  AssignmentRepository,
  GradeRepository,
  LearningStatsReader,
  LessonRepository,
  SubmissionRepository,
} from './ports/repositories';
export type {
  AssignmentRecord,
  GradeRecord,
  GradeRevisionRecord,
  LessonRecord,
  SubmissionHeader,
  SubmissionVersionRecord,
} from './ports/records';
export type { Page } from './domain/pagination';

// Domain helpers needed by pages.
export { computeWindow } from './domain/window';
export type { AcceptanceWindow } from './domain/window';
export { classroomLocalToInstant, instantToClassroomLocal } from './domain/time';
export { LEARNING_ISSUES, issueMessageKey } from './domain/errors';
export type { LearningIssue } from './domain/errors';

// Server composition seam + HTTP adapters (server only).
export { registerLearningDeps, resolveLearning, resolveLearningForPage } from './runtime';
export type { LearningDepsFactory, LearningRuntime } from './runtime';
export { learningHandlers } from './http/handlers';
// Composition root: importing this index registers the Supabase adapters once per process.
export {
  DUE_SOON_JOB,
  getAssignmentReadPort,
  getLearningFileResolvers,
  getLearningJobHandlers,
  getLearningNotificationSource,
  listLearningAttachments,
} from './server';

export { firstParam, pickYear, studentLabels, subjectOptions } from './ui/pageData';

// UI (client components; props are plain serializable data).
export { toActionResult, failedAction } from './ui/actionResult';
export type { ActionResult } from './ui/actionResult';
export { PageFailure } from './ui/common';
export {
  AssignmentDetailView,
  AssignmentsView,
  LessonDetailView,
  LessonsView,
} from './ui/StudentViews';
export type { SubmitAction, SubmitInput } from './ui/StudentViews';
export {
  AssignmentEditor,
  LessonEditor,
  ManageAssignmentList,
  ManageLessonList,
  SubmissionReview,
  SubmissionsTable,
} from './ui/StaffViews';
export type {
  AssignmentFormValues,
  GradeFormValues,
  LessonFormValues,
  ReviewRevision,
  ReviewRow,
} from './ui/StaffViews';
export type {
  AssignmentViewModel,
  LessonViewModel,
  StudentGradeViewModel,
  SubjectOption,
} from './ui/viewModels';
