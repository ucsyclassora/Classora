import type { Assignment, Grade, Lesson, LessonResource, Submission } from '@/shared/contracts';
import type { AcceptanceWindow } from '../domain/window';

/** Serializable props that Server Components hand to client views. Built from shared contracts; nothing here is persisted. */
export interface SubjectOption {
  readonly id: string;
  readonly name: string;
}
export interface LessonViewModel {
  readonly lesson: Lesson;
  readonly resources: readonly LessonResource[];
}
export interface AssignmentViewModel {
  readonly assignment: Assignment;
  readonly window: AcceptanceWindow;
}
export interface StudentGradeViewModel {
  readonly gradeId: string;
  readonly versionNo: number;
  readonly score: number;
  readonly maxScore: number;
  readonly feedback: string | null;
  readonly isEffective: boolean;
  readonly isStale: boolean;
  readonly releasedAt: string;
}
export type { Grade, Submission };
