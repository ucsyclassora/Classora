import type { AppError, AuthContext, Result } from '@/shared/contracts';
import type { IdentityService, RequestMeta } from './service';

/** What the controller needs from the per-request composition root (kept free of server-only imports so tests can fake it). */
export interface IdentityRuntime {
  service: IdentityService;
  /** Approved accounts only. */
  authContext(): Promise<Result<AuthContext, AppError>>;
  /** Also resolves pending/rejected/suspended accounts (onboarding pages). Disabled/unauthenticated still fail. */
  onboardingContext(): Promise<Result<AuthContext, AppError>>;
  requestMeta(): Promise<RequestMeta>;
  /** Time of the last real authentication (amr claim of the verified session) for re-auth checks. */
  lastAuthenticatedAt(): Promise<Date | null>;
}
