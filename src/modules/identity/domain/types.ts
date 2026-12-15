import type {
  AccountStatus,
  Instant,
  PermissionKey,
  Profile,
  Role,
  UserId,
} from '@/shared/contracts';

/**
 * Admin-facing account row: the shared `Profile` plus review metadata. Email is intentionally absent
 * (authoritative in Supabase Auth only; D-026) — reviewers see display name, role and status.
 * Module-local because the shared contracts have no admin account projection yet.
 */
export type AccountRecord = Profile & {
  statusReason: string | null;
  statusChangedAt: Instant | null;
};

export interface AccountPage {
  items: AccountRecord[];
  nextCursor: string | null;
}

export interface MeView {
  profile: Profile;
  role: Role;
  accountStatus: AccountStatus;
  /** Effective permissions as resolved by the database for this request (sorted). */
  permissions: PermissionKey[];
}

export interface AdminPermissionEntry {
  key: PermissionKey;
  module: string;
  description: string;
  /** The catalog allows delegating this key to an Admin at all. */
  delegable: boolean;
  granted: boolean;
  /** The caller may grant/revoke it right now (delegable, not owner-only, and the caller holds it). */
  grantableByCaller: boolean;
}

export interface AdminPermissionsView {
  adminId: UserId;
  role: Role;
  permissions: AdminPermissionEntry[];
}

export type AuthLanding = 'approved' | 'onboarding';
