import {
  PERMISSION_CATALOG,
  appError,
  type AccountStatus,
  type AppError,
  type AuditAction,
  type AuthContext,
  type PermissionKey,
  type Role,
  type UserId,
} from '@/shared/contracts';
import { outranks, statusToError } from '@/platform/authz';

/**
 * Pure authorization decisions for identity operations. They MIRROR the rules enforced transactionally by
 * `ops.set_account_status`, `ops.change_role` and `ops.set_admin_permission` (migration 0006) so the app can
 * refuse early (and audit the denial) — the database stays the authority and re-checks everything.
 */
export type Denial = {
  allowed: false;
  error: AppError;
  auditAction: AuditAction | null;
  reason: string;
};
export type Allowed<T extends object = object> = { allowed: true } & T;
export type Decision<T extends object = object> = Allowed<T> | Denial;

export interface TargetAccount {
  id: UserId;
  role: Role;
  accountStatus: AccountStatus;
}

const deny = (error: AppError, auditAction: AuditAction | null, reason: string): Denial => ({
  allowed: false,
  error,
  auditAction,
  reason,
});
const forbidden = (auditAction: AuditAction | null, reason: string): Denial =>
  deny(appError('FORBIDDEN', 'auth.forbidden'), auditAction, reason);

const actorGate = (actor: AuthContext): Denial | null => {
  const e = statusToError(actor.accountStatus);
  return e === null ? null : deny(e, null, 'actor not approved');
};

/** Legal account-status transitions and the permission each one needs. `null` = not a legal transition. */
export function requiredPermissionForStatusChange(
  from: AccountStatus,
  to: AccountStatus,
): PermissionKey | null {
  if (from === 'pending' && to === 'approved') return 'accounts.approve';
  if (from === 'pending' && to === 'rejected') return 'accounts.reject';
  if (from === 'approved' && to === 'suspended') return 'accounts.suspend';
  if (from === 'suspended' && to === 'approved') return 'accounts.reactivate';
  if ((from === 'approved' || from === 'suspended') && to === 'disabled') return 'accounts.disable';
  if (from === 'disabled' && to === 'approved') return 'accounts.disable';
  return null;
}

export function evaluateStatusChange(
  actor: AuthContext,
  target: TargetAccount,
  to: AccountStatus,
): Decision<{ permission: PermissionKey }> {
  const gate = actorGate(actor);
  if (gate !== null) return gate;
  if (actor.userId === target.id) return forbidden('authz.denied.account_status', 'self action');
  if (target.role === 'owner') {
    return deny(
      appError('OWNER_PROTECTED', 'identity.error.owner_protected'),
      'authz.denied.owner_protection',
      'owner is protected',
    );
  }
  const permission = requiredPermissionForStatusChange(target.accountStatus, to);
  const ranks = outranks(actor, target.role);
  if (permission === null) {
    // Learning that a transition is illegal still requires account-management authority (no oracle).
    if (!ranks || !actor.permissions.has('accounts.view')) return forbidden(null, 'no authority');
    return deny(
      appError('CONFLICT', 'identity.error.transition_not_allowed'),
      null,
      'illegal transition',
    );
  }
  if (!actor.permissions.has(permission) || !ranks) {
    return forbidden('authz.denied.account_status', 'missing permission or insufficient rank');
  }
  return { allowed: true, permission };
}

/** Role changes never involve `owner` (ownership moves only through the transfer operation). */
export function requiredPermissionForRoleChange(
  from: Role,
  to: Exclude<Role, 'owner'>,
): PermissionKey {
  if (from === 'senior_admin') return 'roles.remove_senior_admin';
  if (to === 'senior_admin') return 'roles.appoint_senior_admin';
  if (to === 'admin') return 'roles.appoint_admin';
  return 'roles.remove_admin';
}

export function evaluateRoleChange(
  actor: AuthContext,
  target: TargetAccount,
  to: Exclude<Role, 'owner'>,
): Decision<{ permission: PermissionKey }> {
  const gate = actorGate(actor);
  if (gate !== null) return gate;
  // `to` can never be 'owner' by type and by schema; the runtime check is defence in depth (mirrors the SQL).
  if (target.role === 'owner' || (to as Role) === 'owner') {
    return deny(
      appError('OWNER_PROTECTED', 'identity.error.owner_protected'),
      'authz.denied.owner_protection',
      'owner role is not changed here',
    );
  }
  if (actor.userId === target.id) return forbidden('authz.denied.role_change', 'self action');
  const permission = requiredPermissionForRoleChange(target.role, to);
  if (!actor.permissions.has(permission) || !outranks(actor, target.role)) {
    return forbidden('authz.denied.role_change', 'missing permission or insufficient rank');
  }
  if (target.role === to)
    return deny(appError('CONFLICT', 'identity.error.already_has_role'), null, 'no change');
  if ((to === 'senior_admin' || to === 'admin') && target.accountStatus !== 'approved') {
    return deny(
      appError('PRECONDITION_FAILED', 'identity.error.only_approved_appointed'),
      null,
      'target not approved',
    );
  }
  return { allowed: true, permission };
}

/** Keys an Admin may ever receive by delegation (catalog flag; owner-only keys are never delegable). */
export const DELEGABLE_KEYS: readonly PermissionKey[] = (
  Object.keys(PERMISSION_CATALOG) as PermissionKey[]
).filter((k) => PERMISSION_CATALOG[k].delegableToAdmin && !PERMISSION_CATALOG[k].ownerOnly);

export function evaluatePermissionGrant(
  actor: AuthContext,
  target: TargetAccount,
  key: PermissionKey,
  grant: boolean,
): Decision {
  const gate = actorGate(actor);
  if (gate !== null) return gate;
  if (
    actor.userId === target.id ||
    (actor.role !== 'owner' && actor.role !== 'senior_admin') ||
    !actor.permissions.has('admins.manage_permissions') ||
    !outranks(actor, target.role)
  ) {
    return forbidden('authz.denied.permission_grant', 'not allowed to manage permissions');
  }
  if (target.role !== 'admin') {
    return deny(
      appError('PRECONDITION_FAILED', 'identity.error.admins_only_delegation'),
      null,
      'target is not an admin',
    );
  }
  if (grant) {
    const entry = PERMISSION_CATALOG[key];
    if (entry.ownerOnly || !entry.delegableToAdmin || !actor.permissions.has(key)) {
      return forbidden('authz.denied.permission_grant', 'key not delegable or not held by grantor');
    }
  }
  return { allowed: true };
}

/** I-5: a pending account may only edit its display name. */
export const PENDING_EDITABLE_PROFILE_FIELDS = ['displayName'] as const;

/** I-11: the new Owner must be an approved Senior Admin. */
export const isEligibleNewOwner = (t: TargetAccount): boolean =>
  t.role === 'senior_admin' && t.accountStatus === 'approved';
