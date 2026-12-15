import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  ROLES,
  UserId,
  appError,
  err,
  isPermissionKey,
  ok,
  type AcademicYearId,
  type AppError,
  type AuthContext,
  type AuthorizationService,
  type Result,
} from '@/shared/contracts';
import { resolveRequestId } from '../http/request-id';
import { outranks, requireApproved, requirePermission } from './primitives';

export type YearStatus = 'planned' | 'active' | 'archived';

/** Server-resolved row from `public.get_my_auth_context()`. */
export const AuthContextRow = z.object({
  role: z.enum(ROLES),
  account_status: z.enum(ACCOUNT_STATUSES),
  permissions: z.array(z.string()),
});
export type AuthContextRow = z.infer<typeof AuthContextRow>;

/** Data access needed by authorization; implemented over Supabase in `platform/supabase/authz-db.ts`. */
export interface AuthzDb {
  /** Verified identity from the session (server-side `auth.getUser()`); never from decoded cookies alone. */
  getAuthenticatedUserId(request: Request): Promise<Result<string, AppError>>;
  loadAuthContextRow(request: Request): Promise<Result<unknown, AppError>>;
  readYearStatus(year: AcademicYearId): Promise<Result<YearStatus | null, AppError>>;
}

export interface AuthorizationServiceImpl extends AuthorizationService {
  /**
   * For `(onboarding)` status pages only: returns the context for pending/rejected/suspended accounts too.
   * Disabled accounts and unauthenticated callers still fail.
   */
  getOnboardingContext(request: Request): Promise<Result<AuthContext, AppError>>;
}

export function createAuthorizationService(db: AuthzDb): AuthorizationServiceImpl {
  const resolve = async (request: Request): Promise<Result<AuthContext, AppError>> => {
    const requestId = resolveRequestId(request.headers);
    const who = await db.getAuthenticatedUserId(request);
    if (!who.ok) return who;
    const userId = UserId.safeParse(who.value);
    if (!userId.success) return err(appError('UNAUTHENTICATED', 'auth.unauthenticated'));

    const loaded = await db.loadAuthContextRow(request);
    if (!loaded.ok) return loaded;
    const row = AuthContextRow.safeParse(
      Array.isArray(loaded.value) ? loaded.value[0] : loaded.value,
    );
    // An authenticated auth user without a profile row cannot exist (signup trigger); treat as unauthenticated.
    if (!row.success) return err(appError('UNAUTHENTICATED', 'auth.unauthenticated'));

    const ctx: AuthContext = {
      userId: userId.data,
      role: row.data.role,
      accountStatus: row.data.account_status,
      permissions: new Set(row.data.permissions.filter(isPermissionKey)),
      requestId,
    };
    if (ctx.accountStatus === 'disabled')
      return err(appError('ACCOUNT_DISABLED', 'account.disabled'));
    return ok(ctx);
  };

  return {
    getOnboardingContext: resolve,
    async getContext(request) {
      const ctx = await resolve(request);
      if (!ctx.ok) return ctx;
      const gate = requireApproved(ctx.value);
      return gate.ok ? ctx : gate;
    },
    requireApproved,
    requirePermission,
    outranks,
    async assertYearWritable(year) {
      const status = await db.readYearStatus(year);
      if (!status.ok) return status;
      if (status.value === null) return err(appError('NOT_FOUND', 'resource.not_found'));
      return status.value === 'active'
        ? ok(undefined)
        : err(appError('ARCHIVE_READ_ONLY', 'year.read_only'));
    },
  };
}
