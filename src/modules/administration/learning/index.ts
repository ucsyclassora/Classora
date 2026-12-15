/** Learning-administration public API (re-exported through `src/modules/administration/index.ts`). */
export { ADMIN_LEARNING_PERMISSIONS, createAdminLearningService } from './services/dashboard';
export type {
  AdminLearningDeps,
  AdminLearningService,
  AssignmentProgressRow,
  GradingQueueRow,
  LearningDashboard,
} from './services/dashboard';
export { resolveAdminLearning, resolveAdminLearningForPage } from './runtime';
export type { AdminLearningRuntime } from './runtime';
export { adminLearningHandlers } from './http/handlers';
export { GradingQueueView, LearningDashboardView } from './ui/AdminViews';
