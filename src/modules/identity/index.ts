/**
 * Public surface of the identity module (IR-1: the app imports ONLY this file).
 * Client components must not import this file (it reaches server-only code); they use `@/shared/contracts`.
 */
export { createIdentityService } from './service';
export type { IdentityService, IdentityServiceDeps, LoginOutcome, RequestMeta } from './service';
export { createIdentityController } from './controller';
export type { IdentityController } from './controller';
export type { ActionResult, FormAction } from './action-result';
export type { IdentityRuntime } from './runtime-types';
export type { IdentityRepository, AuthGateway } from './ports';
export type { AccountPage, AccountRecord, AdminPermissionsView, MeView } from './domain/types';
export {
  AccountListQuery,
  ForgotPasswordRequest,
  LoginRequest,
  OwnershipTransferRequest,
  ResendConfirmationRequest,
  ResetPasswordRequest,
} from './domain/schemas';
export { ROUTES as IDENTITY_ROUTES, landingPathFor, safeNextPath } from './domain/routes';
export { getIdentityRuntime } from './server';
export { createSupabaseAuthGateway } from './adapters/supabase-auth-gateway';
export {
  AccountStatusPage,
  AdminAccountDetailPage,
  AdminAccountsPage,
  CheckEmailPage,
  ForgotPasswordPage,
  LoginPage,
  MyAccountPage,
  OwnershipPage,
  RegisterPage,
  ResetPasswordPage,
} from './ui/pages';
export { createIdentityHandlers } from './http';
