import {
  PERMISSION_CATALOG,
  PERMISSION_KEYS,
  RegisterRequest,
  SetAccountStatusRequest,
  SetAdminPermissionRequest,
  ChangeRoleRequest,
  UpdateOwnProfile,
  appError,
  err,
  ok,
  type AppError,
  type AuditService,
  type AuthContext,
  type EventBus,
  type PermissionKey,
  type Profile,
  type ProfileSummary,
  type Result,
  type UserId,
} from '@/shared/contracts';
import {
  requireApproved,
  requireOwner,
  requireRecentReauth,
  statusToError,
} from '@/platform/authz';
import { RATE_LIMIT_RULES, type RateLimiter } from '@/platform/rate-limit';
import type { OpsClient } from '@/platform/supabase';
import { validationFailed } from '@/platform/http';
import {
  PENDING_EDITABLE_PROFILE_FIELDS,
  evaluatePermissionGrant,
  evaluateRoleChange,
  evaluateStatusChange,
  isEligibleNewOwner,
  type Denial,
} from './domain/account-rules';
import { landingPathFor } from './domain/routes';
import {
  AccountListQuery,
  DirectoryQuery,
  ForgotPasswordRequest,
  LoginRequest,
  OwnershipTransferRequest,
  ResendConfirmationRequest,
  ResetPasswordRequest,
} from './domain/schemas';
import type { AccountPage, AccountRecord, AdminPermissionsView, MeView } from './domain/types';
import type { AuthGateway, IdentityRepository } from './ports';

export interface IdentityServiceDeps {
  repo: IdentityRepository;
  auth: AuthGateway;
  ops: Pick<
    OpsClient,
    'setAccountStatus' | 'changeRole' | 'setAdminPermission' | 'transferOwnership'
  >;
  audit: AuditService;
  events: EventBus;
  rateLimiter: RateLimiter;
}

export interface RequestMeta {
  /** Best-effort client address for rate limiting only (never stored, never logged). */
  ip: string;
}

export interface LoginOutcome {
  userId: UserId;
  accountStatus: Profile['accountStatus'];
  nextPath: string;
}

const NOT_FOUND = (): AppError => appError('NOT_FOUND', 'resource.not_found');

/**
 * Mobile keyboards routinely append whitespace to e-mail addresses. The shared `RegisterRequest` is strict about it,
 * so trim/lower-case the two text fields BEFORE validation (keys are untouched, so unknown keys still fail).
 */
function normalizeRegisterInput(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input;
  const copy: Record<string, unknown> = { ...(input as Record<string, unknown>) };
  if (typeof copy.email === 'string') copy.email = copy.email.trim().toLowerCase();
  if (typeof copy.displayName === 'string') copy.displayName = copy.displayName.trim();
  return copy;
}

/**
 * Identity services. Every function takes the SERVER-RESOLVED `AuthContext` (never client input) and returns a
 * `Result`; route handlers and Server Actions are thin adapters over these (API_CONTRACTS.md §1 "Style").
 */
export function createIdentityService(deps: IdentityServiceDeps) {
  const { repo, auth, ops, audit, events, rateLimiter } = deps;

  async function recordDenial(
    ctx: AuthContext,
    denial: Denial,
    targetId: UserId,
    attempted: Record<string, unknown>,
  ): Promise<void> {
    if (denial.auditAction === null) return;
    await audit.record(ctx, {
      action: denial.auditAction,
      targetType: 'profile',
      targetId,
      outcome: 'denied',
      reason: denial.reason,
      metadata: attempted,
    });
  }

  /** Existence oracle (API_CONTRACTS §1): callers without account-management visibility get NOT_FOUND. */
  async function loadVisibleTarget(
    ctx: AuthContext,
    userId: UserId,
  ): Promise<Result<AccountRecord, AppError>> {
    if (!ctx.permissions.has('accounts.view')) return err(NOT_FOUND());
    const found = await repo.getAccount(userId);
    if (!found.ok) return found;
    return found.value === null ? err(NOT_FOUND()) : ok(found.value);
  }

  return {
    // ------------------------------------------------------------------ public auth flows (I-1 … I-3)

    async register(
      input: unknown,
      meta: RequestMeta,
    ): Promise<Result<{ confirmationRequired: boolean }, AppError>> {
      const limited = await rateLimiter.hit(RATE_LIMIT_RULES.register, meta.ip);
      if (!limited.ok) return limited;
      const parsed = RegisterRequest.safeParse(normalizeRegisterInput(input));
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const created = await auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        displayName: parsed.data.displayName,
        captchaToken: parsed.data.captchaToken,
      });
      // Supabase reports this only when "Confirm email" is off. A fresh sign-up is signed in at once, so the two
      // cases can no longer look alike; say what happened instead of sending the person to wait for nothing.
      if (!created.ok && created.error.code === 'CONFLICT')
        return err(appError('CONFLICT', 'identity.error.email_taken'));
      return created;
    },

    async login(input: unknown, meta: RequestMeta): Promise<Result<LoginOutcome, AppError>> {
      const parsed = LoginRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const limited = await rateLimiter.hit(
        RATE_LIMIT_RULES.login,
        `${meta.ip}:${parsed.data.email}`,
      );
      if (!limited.ok) return limited;
      const session = await auth.signIn(parsed.data);
      if (!session.ok) return session;
      const profile = await repo.getProfile(session.value.userId);
      if (!profile.ok || profile.value === null) {
        await auth.signOut('local');
        return err(appError('UNAUTHENTICATED', 'auth.unauthenticated'));
      }
      const landing = landingPathFor(profile.value.accountStatus);
      if (landing === null) {
        // Disabled accounts are signed out immediately (UI plan §2.2).
        await auth.signOut('local');
        return err(appError('ACCOUNT_DISABLED', 'account.disabled'));
      }
      return ok({
        userId: session.value.userId,
        accountStatus: profile.value.accountStatus,
        nextPath: landing,
      });
    },

    logout: (): Promise<Result<void, AppError>> => auth.signOut('local'),

    async logoutAll(ctx: AuthContext): Promise<Result<void, AppError>> {
      const done = await auth.signOut('global');
      if (!done.ok) return done;
      await audit.record(ctx, {
        action: 'auth.logout_all',
        targetType: 'profile',
        targetId: ctx.userId,
      });
      return ok(undefined);
    },

    async requestPasswordReset(input: unknown, meta: RequestMeta): Promise<Result<void, AppError>> {
      const parsed = ForgotPasswordRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const limited = await rateLimiter.hit(
        RATE_LIMIT_RULES.passwordReset,
        `${meta.ip}:${parsed.data.email}`,
      );
      if (!limited.ok) return limited;
      const sent = await auth.requestPasswordReset(parsed.data.email);
      // Same reply whether or not the address exists; only infrastructure failures surface.
      if (
        !sent.ok &&
        sent.error.code !== 'SERVICE_UNAVAILABLE' &&
        sent.error.code !== 'RATE_LIMITED'
      )
        return ok(undefined);
      if (!sent.ok) return sent;
      await audit.record('system', {
        action: 'auth.password_reset_requested',
        targetType: 'profile',
      });
      return ok(undefined);
    },

    async resetPassword(input: unknown): Promise<Result<void, AppError>> {
      const parsed = ResetPasswordRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      return auth.updatePassword(parsed.data.password);
    },

    async resendConfirmation(input: unknown, meta: RequestMeta): Promise<Result<void, AppError>> {
      const parsed = ResendConfirmationRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const limited = await rateLimiter.hit(
        RATE_LIMIT_RULES.passwordReset,
        `resend:${meta.ip}:${parsed.data.email}`,
      );
      if (!limited.ok) return limited;
      const sent = await auth.resendConfirmation(parsed.data.email);
      return sent.ok || sent.error.code === 'CONFLICT' ? ok(undefined) : sent;
    },

    // ------------------------------------------------------------------ own account (I-4, I-5)

    /** Works for pending/rejected/suspended too (onboarding pages); disabled never reaches here. */
    async getMe(ctx: AuthContext): Promise<Result<MeView, AppError>> {
      const profile = await repo.getProfile(ctx.userId);
      if (!profile.ok) return profile;
      if (profile.value === null) return err(appError('UNAUTHENTICATED', 'auth.unauthenticated'));
      return ok({
        profile: profile.value,
        role: ctx.role,
        accountStatus: ctx.accountStatus,
        permissions: [...ctx.permissions].sort(),
      });
    },

    async updateOwnProfile(ctx: AuthContext, input: unknown): Promise<Result<Profile, AppError>> {
      if (ctx.accountStatus !== 'pending' && ctx.accountStatus !== 'approved') {
        const e = statusToError(ctx.accountStatus);
        return err(e ?? appError('FORBIDDEN', 'auth.forbidden'));
      }
      // `.strict()` rejects role/accountStatus/etc. outright (mass-assignment guard).
      const parsed = UpdateOwnProfile.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const patch = { ...parsed.data };
      if (patch.displayName !== undefined) {
        patch.displayName = patch.displayName.trim();
        if (patch.displayName.length === 0) {
          return err(
            appError('VALIDATION_FAILED', 'validation.failed', {
              details: [{ path: 'displayName', issue: 'too_small' }],
            }),
          );
        }
      }
      const keys = Object.keys(patch);
      if (keys.length === 0) {
        return err(
          appError('VALIDATION_FAILED', 'validation.failed', {
            details: [{ path: '(root)', issue: 'empty_patch' }],
          }),
        );
      }
      if (ctx.accountStatus === 'pending') {
        const extra = keys.filter(
          (k) => !(PENDING_EDITABLE_PROFILE_FIELDS as readonly string[]).includes(k),
        );
        if (extra.length > 0) {
          return err(
            appError('FORBIDDEN', 'identity.error.pending_profile_limit', {
              details: extra.map((path) => ({ path, issue: 'not_editable_while_pending' })),
            }),
          );
        }
      }
      return repo.updateProfile(ctx.userId, patch);
    },

    // ------------------------------------------------------------------ account administration (I-6 … I-10)

    async listAccounts(ctx: AuthContext, input: unknown): Promise<Result<AccountPage, AppError>> {
      const allowed = requireApproved(ctx);
      if (!allowed.ok) return allowed;
      if (!ctx.permissions.has('accounts.view'))
        return err(appError('FORBIDDEN', 'auth.forbidden'));
      const parsed = AccountListQuery.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      return repo.listAccounts(parsed.data);
    },

    async getAccount(ctx: AuthContext, userId: UserId): Promise<Result<AccountRecord, AppError>> {
      const allowed = requireApproved(ctx);
      if (!allowed.ok) return allowed;
      return loadVisibleTarget(ctx, userId);
    },

    async setAccountStatus(
      ctx: AuthContext,
      userId: UserId,
      input: unknown,
    ): Promise<Result<{ from: string; to: string }, AppError>> {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const parsed = SetAccountStatusRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const target = await loadVisibleTarget(ctx, userId);
      if (!target.ok) return target;

      const decision = evaluateStatusChange(ctx, target.value, parsed.data.to);
      if (!decision.allowed) {
        await recordDenial(ctx, decision, userId, { attempted: parsed.data.to });
        return err(decision.error);
      }
      const changed = await ops.setAccountStatus(ctx, userId, parsed.data.to, parsed.data.reason);
      if (!changed.ok) return changed;
      // Event handlers never fail the primary write (platform/events contract).
      await events.publish({
        type: 'account.status_changed',
        userId,
        from: changed.value.from,
        to: changed.value.to,
      });
      return ok({ from: changed.value.from, to: changed.value.to });
    },

    async changeRole(
      ctx: AuthContext,
      userId: UserId,
      input: unknown,
    ): Promise<Result<{ from: string; to: string }, AppError>> {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const parsed = ChangeRoleRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const target = await loadVisibleTarget(ctx, userId);
      if (!target.ok) return target;

      const decision = evaluateRoleChange(ctx, target.value, parsed.data.to);
      if (!decision.allowed) {
        await recordDenial(ctx, decision, userId, { attempted_role: parsed.data.to });
        return err(decision.error);
      }
      const changed = await ops.changeRole(ctx, userId, parsed.data.to);
      return changed.ok ? ok({ from: changed.value.from, to: changed.value.to }) : changed;
    },

    async getAdminPermissions(
      ctx: AuthContext,
      adminId: UserId,
    ): Promise<Result<AdminPermissionsView, AppError>> {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      if (!ctx.permissions.has('admins.manage_permissions'))
        return err(appError('FORBIDDEN', 'auth.forbidden'));
      const target = await loadVisibleTarget(ctx, adminId);
      if (!target.ok) return target;
      const grants = await repo.listActiveAdminGrants(adminId);
      if (!grants.ok) return grants;
      const granted = new Set<PermissionKey>(grants.value);
      return ok({
        adminId,
        role: target.value.role,
        permissions: PERMISSION_KEYS.filter((k) => PERMISSION_CATALOG[k].delegableToAdmin).map(
          (key) => ({
            key,
            module: PERMISSION_CATALOG[key].module,
            description: PERMISSION_CATALOG[key].description,
            delegable: true,
            granted: granted.has(key),
            grantableByCaller: ctx.permissions.has(key) && target.value.role === 'admin',
          }),
        ),
      });
    },

    async setAdminPermission(
      ctx: AuthContext,
      adminId: UserId,
      input: unknown,
    ): Promise<Result<{ changed: boolean }, AppError>> {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const parsed = SetAdminPermissionRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const target = await loadVisibleTarget(ctx, adminId);
      if (!target.ok) return target;

      const decision = evaluatePermissionGrant(
        ctx,
        target.value,
        parsed.data.permission,
        parsed.data.granted,
      );
      if (!decision.allowed) {
        await recordDenial(ctx, decision, adminId, {
          permission_key: parsed.data.permission,
          grant: parsed.data.granted,
        });
        return err(decision.error);
      }
      const changed = await ops.setAdminPermission(
        ctx,
        adminId,
        parsed.data.permission,
        parsed.data.granted,
      );
      return changed.ok ? ok({ changed: changed.value.changed }) : changed;
    },

    /** I-11 (Owner + recent re-authentication + typed confirmation). `reauthAt` comes from the verified session's amr claim. */
    async transferOwnership(
      ctx: AuthContext,
      input: unknown,
      reauthAt: Date | null,
      now: Date = new Date(),
    ): Promise<Result<{ newOwnerId: UserId }, AppError>> {
      const owner = requireOwner(ctx);
      if (!owner.ok) return owner;
      const parsed = OwnershipTransferRequest.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      const fresh = requireRecentReauth(reauthAt, now);
      if (!fresh.ok) return fresh;
      if (parsed.data.newOwnerId === ctx.userId)
        return err(
          appError('VALIDATION_FAILED', 'validation.failed', {
            details: [{ path: 'newOwnerId', issue: 'self' }],
          }),
        );
      const target = await loadVisibleTarget(ctx, parsed.data.newOwnerId);
      if (!target.ok) return target;
      if (!isEligibleNewOwner(target.value)) {
        return err(appError('PRECONDITION_FAILED', 'identity.error.new_owner_ineligible'));
      }
      const moved = await ops.transferOwnership(ctx, parsed.data.newOwnerId, fresh.value);
      return moved.ok ? ok({ newOwnerId: moved.value.newOwnerId }) : moved;
    },

    // ------------------------------------------------------------------ directory (I-12)

    async listDirectory(
      ctx: AuthContext,
      input: unknown,
    ): Promise<Result<ProfileSummary[], AppError>> {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const parsed = DirectoryQuery.safeParse(input);
      if (!parsed.success) return err(validationFailed(parsed.error.issues));
      return repo.listDirectory(parsed.data);
    },
  };
}

export type IdentityService = ReturnType<typeof createIdentityService>;
