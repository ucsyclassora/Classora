import {
  ROLE_RANK,
  appError,
  err,
  ok,
  type AccountStatus,
  type AppError,
  type AuthContext,
  type ErrorCode,
  type PermissionKey,
  type Result,
  type Role,
} from '@/shared/contracts';

/** Non-approved statuses map to ACCOUNT_* codes (PERMISSION_MATRIX.md §2). */
export const ACCOUNT_STATUS_ERROR: Readonly<Record<Exclude<AccountStatus, 'approved'>, ErrorCode>> =
  {
    pending: 'ACCOUNT_PENDING',
    rejected: 'ACCOUNT_REJECTED',
    suspended: 'ACCOUNT_SUSPENDED',
    disabled: 'ACCOUNT_DISABLED',
  };

export function statusToError(status: AccountStatus): AppError | null {
  return status === 'approved' ? null : appError(ACCOUNT_STATUS_ERROR[status], `account.${status}`);
}

/** Gate for every protected operation: only `approved` accounts pass. */
export function requireApproved(ctx: AuthContext): Result<void, AppError> {
  const e = statusToError(ctx.accountStatus);
  return e === null ? ok(undefined) : err(e);
}

/** Effective permissions are resolved by the database; this only checks membership of the set. */
export function requirePermission(ctx: AuthContext, key: PermissionKey): Result<void, AppError> {
  const approved = requireApproved(ctx);
  if (!approved.ok) return approved;
  return ctx.permissions.has(key) ? ok(undefined) : err(appError('FORBIDDEN', 'auth.forbidden'));
}

export function requireAnyPermission(
  ctx: AuthContext,
  keys: readonly PermissionKey[],
): Result<void, AppError> {
  const approved = requireApproved(ctx);
  if (!approved.ok) return approved;
  return keys.some((k) => ctx.permissions.has(k))
    ? ok(undefined)
    : err(appError('FORBIDDEN', 'auth.forbidden'));
}

/** Strict rank rule INV-06: the actor must STRICTLY outrank the target role. */
export function outranks(ctx: AuthContext, targetRole: Role): boolean {
  return ROLE_RANK[ctx.role] > ROLE_RANK[targetRole];
}

export function requireOwner(ctx: AuthContext): Result<void, AppError> {
  const approved = requireApproved(ctx);
  if (!approved.ok) return approved;
  return ctx.role === 'owner' ? ok(undefined) : err(appError('FORBIDDEN', 'auth.forbidden'));
}

/** Resources the caller may not know exist are reported as NOT_FOUND, never FORBIDDEN (no existence oracle). */
export const notFound = (): AppError => appError('NOT_FOUND', 'resource.not_found');
