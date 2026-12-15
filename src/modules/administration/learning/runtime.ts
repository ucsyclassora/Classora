import 'server-only';
import { ok, type AppError, type AuthContext, type Result } from '@/shared/contracts';
import { resolveLearning, resolveLearningForPage } from '@/modules/learning';
import { createAdminLearningService, type AdminLearningService } from './services/dashboard';

/**
 * Learning administration reuses the learning module's request-scoped dependencies (stats reader + classroom port),
 * so Member 1 registers ONE factory (`registerLearningDeps`) for both. Until it is registered every call answers
 * SERVICE_UNAVAILABLE.
 */
export interface AdminLearningRuntime {
  readonly ctx: AuthContext;
  readonly service: AdminLearningService;
}

function toRuntime(
  r: Awaited<ReturnType<typeof resolveLearning>>,
): Result<AdminLearningRuntime, AppError> {
  if (!r.ok) return r;
  const { ctx, deps } = r.value;
  return ok({
    ctx,
    service: createAdminLearningService({ stats: deps.stats, classroom: deps.classroom }),
  });
}

export const resolveAdminLearning = async (
  request: Request,
): Promise<Result<AdminLearningRuntime, AppError>> => toRuntime(await resolveLearning(request));
export const resolveAdminLearningForPage = async (): Promise<
  Result<AdminLearningRuntime, AppError>
> => toRuntime(await resolveLearningForPage());
