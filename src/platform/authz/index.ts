// Public API of platform/authz (client-safe: pure primitives and the service factory).
// The request-scoped, Supabase-backed instance lives in `@/platform/authz/server`.
export {
  ACCOUNT_STATUS_ERROR,
  notFound,
  outranks,
  requireAnyPermission,
  requireApproved,
  requireOwner,
  requirePermission,
  statusToError,
} from './primitives';
export {
  REAUTH_MAX_AGE_SECONDS,
  decodeJwtPayload,
  lastAuthenticatedAt,
  requireRecentReauth,
} from './reauth';
export { AuthContextRow, createAuthorizationService } from './service';
export type { AuthorizationServiceImpl, AuthzDb, YearStatus } from './service';
