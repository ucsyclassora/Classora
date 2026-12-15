import type { LearningDeps } from '../ports/deps';
import { createAssignmentService, type AssignmentService } from './assignments';
import { createGradeService, type GradeService } from './grades';
import { createLessonService, type LessonService } from './lessons';
import { createSubmissionService, type SubmissionService } from './submissions';

export interface LearningServices {
  readonly lessons: LessonService;
  readonly assignments: AssignmentService;
  readonly submissions: SubmissionService;
  readonly grades: GradeService;
}

export function createLearningServices(deps: LearningDeps): LearningServices {
  return {
    lessons: createLessonService(deps),
    assignments: createAssignmentService(deps),
    submissions: createSubmissionService(deps),
    grades: createGradeService(deps),
  };
}

export type { AssignmentService, AssignmentView } from './assignments';
export type { GradeRevisionView, GradeService, StudentGradeView } from './grades';
export { toSharedGrade } from './grades';
export type { LessonService, LessonView } from './lessons';
export type { MySubmissionView, SubmissionReceipt, SubmissionService } from './submissions';
