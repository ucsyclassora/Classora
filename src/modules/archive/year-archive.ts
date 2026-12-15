import {
  appError,
  err,
  type AcademicYearId,
  type AppError,
  type ArchiveRunId,
  type AuthContext,
  type AuthorizationService,
  type EventBus,
  type Result,
} from '@/shared/contracts';
import { REAUTH_MAX_AGE_SECONDS, requireRecentReauth } from '@/platform/authz';

export interface YearArchiveDeps {
  readonly authz: Pick<AuthorizationService, 'requirePermission'>;
  readonly archiveYear: (
    actor: AuthContext['userId'],
    yearId: AcademicYearId,
    requestId: string,
  ) => Promise<Result<{ academicYearId: AcademicYearId; archiveRunId: ArchiveRunId }, AppError>>;
  readonly events: Pick<EventBus, 'publish'>;
  readonly now?: () => Date;
}

/**
 * C-4 `POST /api/v1/academic-years/{id}/archive`: Owner only, permission `years.archive`, recent re-authentication.
 * The database function does snapshot + freeze + run + audit atomically; `year.archived` is published after it
 * succeeded (schedule cancels the year's pending reminders).
 */
export async function archiveAcademicYear(
  deps: YearArchiveDeps,
  ctx: AuthContext,
  yearId: AcademicYearId,
  input: { lastAuthenticatedAt: Date | null },
): Promise<Result<{ academicYearId: AcademicYearId; archiveRunId: ArchiveRunId }, AppError>> {
  if (ctx.accountStatus !== 'approved')
    return err(appError('ACCOUNT_PENDING', 'auth.account_not_approved'));
  const allowed = deps.authz.requirePermission(ctx, 'years.archive');
  if (!allowed.ok) return allowed;
  if (ctx.role !== 'owner') return err(appError('FORBIDDEN', 'auth.forbidden'));
  const fresh = requireRecentReauth(
    input.lastAuthenticatedAt,
    (deps.now ?? (() => new Date()))(),
    REAUTH_MAX_AGE_SECONDS,
  );
  if (!fresh.ok) return fresh;
  const archived = await deps.archiveYear(ctx.userId, yearId, ctx.requestId);
  if (archived.ok)
    await deps.events.publish({
      type: 'year.archived',
      academicYearId: archived.value.academicYearId,
    });
  return archived;
}
