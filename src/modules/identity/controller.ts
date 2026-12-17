import type { AppError, AuthContext, Result } from '@/shared/contracts';
import { toActionResult, failure, type ActionResult } from './action-result';
import { ROUTES, safeNextPath } from './domain/routes';
import type { IdentityRuntime } from './runtime-types';

const text = (form: FormData, name: string): string | undefined => {
  const v = form.get(name);
  return typeof v === 'string' ? v : undefined;
};
const bool = (form: FormData, name: string): boolean =>
  form.get(name) === 'on' || form.get(name) === 'true';

/**
 * Form -> service adapters. Each action PICKS the fields it accepts from the FormData by name: a hand-crafted POST
 * cannot smuggle `role`, `accountStatus` or any other field into a service call (the services also reject unknown keys).
 * Authority never comes from the form: the AuthContext is resolved on the server from the session cookie.
 */
export function createIdentityController(rt: IdentityRuntime) {
  const approved = async <T>(
    run: (ctx: AuthContext) => Promise<Result<T, AppError>>,
  ): Promise<Result<T, AppError>> => {
    const ctx = await rt.authContext();
    return ctx.ok ? run(ctx.value) : ctx;
  };

  return {
    async register(form: FormData): Promise<ActionResult> {
      const captcha = text(form, 'captchaToken');
      const r = await rt.service.register(
        {
          email: text(form, 'email'),
          password: text(form, 'password'),
          displayName: text(form, 'displayName'),
          ...(captcha === undefined || captcha === '' ? {} : { captchaToken: captcha }),
        },
        await rt.requestMeta(),
      );
      if (!r.ok) return failure(r.error);
      // With "Confirm email" off, sign-up already creates a session: go straight to the waiting page.
      return {
        ok: true,
        redirectTo: r.value.confirmationRequired ? ROUTES.checkEmail : ROUTES.accountStatus,
      };
    },

    async login(form: FormData, next: string | null): Promise<ActionResult> {
      const r = await rt.service.login(
        {
          email: text(form, 'email'),
          password: text(form, 'password'),
          rememberMe: bool(form, 'rememberMe'),
        },
        await rt.requestMeta(),
      );
      if (!r.ok) return failure(r.error);
      // `next` is honoured only for approved accounts, and only for same-origin paths.
      const target =
        r.value.accountStatus === 'approved'
          ? safeNextPath(next, r.value.nextPath)
          : r.value.nextPath;
      return { ok: true, redirectTo: target };
    },

    async logout(): Promise<ActionResult> {
      return toActionResult(await rt.service.logout(), { redirectTo: ROUTES.login });
    },

    async logoutAll(): Promise<ActionResult> {
      const ctx = await rt.onboardingContext();
      if (!ctx.ok) return failure(ctx.error);
      return toActionResult(await rt.service.logoutAll(ctx.value), { redirectTo: ROUTES.login });
    },

    async forgotPassword(form: FormData): Promise<ActionResult> {
      const r = await rt.service.requestPasswordReset(
        { email: text(form, 'email') },
        await rt.requestMeta(),
      );
      return toActionResult(r, { message: 'auth.forgot.sent' });
    },

    async resetPassword(form: FormData): Promise<ActionResult> {
      const r = await rt.service.resetPassword({ password: text(form, 'password') });
      return toActionResult(r, { redirectTo: ROUTES.login });
    },

    async resendConfirmation(form: FormData): Promise<ActionResult> {
      const r = await rt.service.resendConfirmation(
        { email: text(form, 'email') },
        await rt.requestMeta(),
      );
      return toActionResult(r, { message: 'auth.check_email.resent' });
    },

    async updateProfile(form: FormData): Promise<ActionResult> {
      const ctx = await rt.onboardingContext();
      if (!ctx.ok) return failure(ctx.error);
      const patch: Record<string, string> = {};
      for (const name of ['displayName', 'preferredLocale', 'themePreference']) {
        const v = text(form, name);
        if (v !== undefined && v !== '') patch[name] = v;
      }
      return toActionResult(await rt.service.updateOwnProfile(ctx.value, patch), {
        message: 'me.saved',
      });
    },

    setAccountStatus(userId: string, form: FormData): Promise<ActionResult> {
      const reason = text(form, 'reason')?.trim();
      return approved(async (ctx) =>
        rt.service.setAccountStatus(ctx, userId as never, {
          to: text(form, 'to'),
          ...(reason ? { reason } : {}),
        }),
      ).then((r) => toActionResult(r, { message: 'admin.account.status_done' }));
    },

    changeRole(userId: string, form: FormData): Promise<ActionResult> {
      return approved((ctx) =>
        rt.service.changeRole(ctx, userId as never, { to: text(form, 'to') }),
      ).then((r) => toActionResult(r, { message: 'admin.account.role_done' }));
    },

    setAdminPermission(adminId: string, form: FormData): Promise<ActionResult> {
      return approved((ctx) =>
        rt.service.setAdminPermission(ctx, adminId as never, {
          permission: text(form, 'permission'),
          granted: bool(form, 'granted'),
        }),
      ).then((r) => toActionResult(r, { message: 'admin.account.permission_done' }));
    },

    async transferOwnership(form: FormData): Promise<ActionResult> {
      const ctx = await rt.authContext();
      if (!ctx.ok) return failure(ctx.error);
      const reauthAt = await rt.lastAuthenticatedAt();
      const r = await rt.service.transferOwnership(
        ctx.value,
        { newOwnerId: text(form, 'newOwnerId'), confirmation: text(form, 'confirmation') },
        reauthAt,
      );
      return toActionResult(r, { message: 'ownership.done' });
    },
  };
}

export type IdentityController = ReturnType<typeof createIdentityController>;
