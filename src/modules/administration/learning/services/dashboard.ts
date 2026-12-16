import {
  appError,
  err,
  ok,
  type AcademicYearId,
  type AppError,
  type AssignmentId,
  type AuthContext,
  type ClassroomPort,
  type PageQuery,
  type PermissionKey,
  type Result,
} from '@/shared/contracts';
import { requireApproved } from '@/platform/authz';
import type { LearningStatsReader } from '@/modules/learning';
import type { GradingQueueRow, LearningDashboard } from './types';

export type { AssignmentProgressRow, GradingQueueRow, LearningDashboard } from './types';

export interface AdminLearningDeps {
  readonly stats: LearningStatsReader;
  readonly classroom: Pick<ClassroomPort, 'getYear'>;
}

export interface AdminLearningService {
  dashboard(ctx: AuthContext, yearId: AcademicYearId): Promise<Result<LearningDashboard, AppError>>;
  gradingQueue(
    ctx: AuthContext,
    yearId: AcademicYearId,
    query: { assignmentId?: AssignmentId; page: PageQuery },
  ): Promise<Result<{ items: readonly GradingQueueRow[]; nextCursor: string | null }, AppError>>;
}

export const ADMIN_LEARNING_PERMISSIONS = [
  'lessons.manage',
  'assignments.manage',
  'submissions.view_all',
  'grades.manage',
  'grades.release',
] as const satisfies readonly PermissionKey[];

const forbidden = (): Result<never, AppError> => err(appError('FORBIDDEN', 'auth.forbidden'));

export function createAdminLearningService(deps: AdminLearningDeps): AdminLearningService {
  return {
    async dashboard(ctx, yearId) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const has = (k: PermissionKey): boolean => ctx.permissions.has(k);
      if (!ADMIN_LEARNING_PERMISSIONS.some(has)) return forbidden();
      const year = await deps.classroom.getYear(yearId);
      if (year === null) return err(appError('NOT_FOUND', 'resource.not_found'));
      const gradingAllowed = has('grades.manage') || has('grades.release');
      return ok({
        year,
        readOnly: year.status !== 'active',
        lessons: has('lessons.manage') ? await deps.stats.countLessonsByStatus(yearId) : null,
        assignments: has('assignments.manage')
          ? await deps.stats.countAssignmentsByStatus(yearId)
          : null,
        progress: has('submissions.view_all')
          ? await deps.stats.assignmentProgress(yearId, 50)
          : null,
        grading: gradingAllowed ? await deps.stats.gradingQueueCounts(yearId) : null,
      });
    },

    async gradingQueue(ctx, yearId, query) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      // Rows expose per-student submission metadata (no content): same gate as grading itself.
      if (!ctx.permissions.has('grades.manage')) return forbidden();
      const year = await deps.classroom.getYear(yearId);
      if (year === null) return err(appError('NOT_FOUND', 'resource.not_found'));
      const page = await deps.stats.gradingQueue(
        yearId,
        query.assignmentId === undefined ? {} : { assignmentId: query.assignmentId },
        query.page,
      );
      if (!page.ok) return page;
      return ok({
        items: page.value.items.map((r) => ({
          assignmentId: r.assignmentId,
          submissionVersionId: r.submissionVersionId,
          studentId: r.studentId,
          versionNo: r.versionNo,
          submittedAt: r.submittedAt,
          isLate: r.isLate,
          state: r.state,
        })),
        nextCursor: page.value.nextCursor,
      });
    },
  };
}
