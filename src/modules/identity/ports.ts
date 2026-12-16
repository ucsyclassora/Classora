import type {
  AppError,
  PermissionKey,
  Profile,
  ProfileSummary,
  Result,
  UpdateOwnProfile,
  UserId,
} from '@/shared/contracts';
import type { AccountListQuery, DirectoryQuery } from './domain/schemas';
import type { AccountPage, AccountRecord } from './domain/types';

/**
 * Persistence port for identity data that ALREADY exists in migrations 001–008 (`profiles`,
 * `admin_permission_grants`, `member_directory()`). The Supabase adapter uses the USER-SCOPED client, so RLS applies.
 */
export interface IdentityRepository {
  getProfile(userId: UserId): Promise<Result<Profile | null, AppError>>;
  /** Column-limited update (display_name, preferred_locale, theme_preference). Role/status are impossible by construction. */
  updateProfile(userId: UserId, patch: UpdateOwnProfile): Promise<Result<Profile, AppError>>;
  listAccounts(query: AccountListQuery): Promise<Result<AccountPage, AppError>>;
  getAccount(userId: UserId): Promise<Result<AccountRecord | null, AppError>>;
  listActiveAdminGrants(adminId: UserId): Promise<Result<PermissionKey[], AppError>>;
  listDirectory(query: DirectoryQuery): Promise<Result<ProfileSummary[], AppError>>;
}

export interface SignUpInput {
  email: string;
  password: string;
  displayName: string;
  captchaToken?: string | undefined;
}

export interface SignInInput {
  email: string;
  password: string;
  /** true => persistent cookie; false => session cookie (shared-device safe). Never a localStorage token. */
  rememberMe: boolean;
}

/** Thin boundary over Supabase Auth (credentials and sessions live ONLY there; no password is ever stored by Classora). */
export interface AuthGateway {
  signUp(input: SignUpInput): Promise<Result<{ confirmationRequired: boolean }, AppError>>;
  signIn(input: SignInInput): Promise<Result<{ userId: UserId }, AppError>>;
  signOut(scope: 'local' | 'global'): Promise<Result<void, AppError>>;
  requestPasswordReset(email: string): Promise<Result<void, AppError>>;
  /** Requires the recovery (or any valid) session established by the email-link callback. */
  updatePassword(newPassword: string): Promise<Result<void, AppError>>;
  resendConfirmation(email: string): Promise<Result<void, AppError>>;
  /** PKCE code exchange used by the email-link callback route. */
  exchangeCodeForSession(code: string): Promise<Result<void, AppError>>;
}
