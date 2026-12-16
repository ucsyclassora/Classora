import type { SupabaseClient } from '@supabase/supabase-js';
import { UserId, appError, err, ok, type AppError, type Result } from '@/shared/contracts';
import type { AuthGateway, SignInInput } from '../ports';

/** What the gateway needs to tell the cookie layer before Supabase writes the session cookies. */
export interface SessionPolicy {
  /** false => session cookie (no Max-Age/Expires). Set BEFORE signIn so the very first Set-Cookie honours it. */
  persistent: boolean;
}

interface AuthErrorLike {
  code?: string | undefined;
  status?: number | undefined;
  message?: string | undefined;
}

/** Map Supabase Auth failures to SAFE app errors. The raw message is never forwarded. */
export function mapAuthError(error: AuthErrorLike): AppError {
  switch (error.code) {
    case 'invalid_credentials':
      return appError('UNAUTHENTICATED', 'identity.error.invalid_credentials');
    case 'email_not_confirmed':
      return appError('UNAUTHENTICATED', 'identity.error.email_not_confirmed');
    case 'user_already_exists':
    case 'email_exists':
      return appError('CONFLICT', 'conflict');
    case 'weak_password':
      return appError('VALIDATION_FAILED', 'validation.failed', {
        details: [{ path: 'password', issue: 'weak_password' }],
      });
    case 'captcha_failed':
      return appError('VALIDATION_FAILED', 'validation.failed', {
        details: [{ path: 'captchaToken', issue: 'captcha_failed' }],
      });
    case 'over_request_rate_limit':
    case 'over_email_send_rate_limit':
      return appError('RATE_LIMITED', 'rate_limit.exceeded', { retryAfterSeconds: 60 });
    case 'same_password':
      return appError('VALIDATION_FAILED', 'validation.failed', {
        details: [{ path: 'password', issue: 'same_password' }],
      });
    case 'session_not_found':
    case 'session_expired':
    case 'no_authorization':
    case 'bad_jwt':
      return appError('UNAUTHENTICATED', 'auth.unauthenticated');
    case 'bad_code_verifier':
    case 'flow_state_not_found':
    case 'flow_state_expired':
    case 'otp_expired':
      return appError('UNAUTHENTICATED', 'identity.error.link_expired');
    default:
      return error.status !== undefined && error.status >= 500
        ? appError('UPSTREAM_ERROR', 'service.unavailable')
        : appError('INTERNAL', 'error.internal');
  }
}

export function createSupabaseAuthGateway(
  supabase: SupabaseClient,
  options: { appUrl: string; policy: SessionPolicy },
): AuthGateway {
  const redirect = (path: string): string => `${options.appUrl.replace(/\/$/, '')}${path}`;
  const guard = async <T>(
    run: () => Promise<Result<T, AppError>>,
  ): Promise<Result<T, AppError>> => {
    try {
      return await run();
    } catch {
      return err(appError('SERVICE_UNAVAILABLE', 'service.unavailable'));
    }
  };
  const voidResult = (error: AuthErrorLike | null): Result<void, AppError> =>
    error === null ? ok(undefined) : err(mapAuthError(error));

  return {
    signUp: (input) =>
      guard(async () => {
        // Only `display_name` travels as metadata; the DB trigger fixes role=member/status=pending regardless.
        const { data, error } = await supabase.auth.signUp({
          email: input.email,
          password: input.password,
          options: {
            data: { display_name: input.displayName },
            emailRedirectTo: redirect('/auth/callback?next=/auth/login'),
            ...(input.captchaToken === undefined ? {} : { captchaToken: input.captchaToken }),
          },
        });
        if (error !== null) return err(mapAuthError(error));
        return ok({ confirmationRequired: data.session === null });
      }),

    signIn: (input: SignInInput) =>
      guard(async () => {
        options.policy.persistent = input.rememberMe;
        const { data, error } = await supabase.auth.signInWithPassword({
          email: input.email,
          password: input.password,
        });
        if (error !== null) return err(mapAuthError(error));
        const id = UserId.safeParse(data.user.id);
        return id.success ? ok({ userId: id.data }) : err(appError('INTERNAL', 'error.internal'));
      }),

    signOut: (scope) =>
      guard(async () => {
        const { error } = await supabase.auth.signOut({ scope });
        return voidResult(error);
      }),

    requestPasswordReset: (email) =>
      guard(async () => {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: redirect('/auth/callback?next=/auth/reset-password'),
        });
        return voidResult(error);
      }),

    updatePassword: (newPassword) =>
      guard(async () => {
        const { error } = await supabase.auth.updateUser({ password: newPassword });
        return voidResult(error);
      }),

    resendConfirmation: (email) =>
      guard(async () => {
        const { error } = await supabase.auth.resend({
          type: 'signup',
          email,
          options: { emailRedirectTo: redirect('/auth/callback?next=/auth/login') },
        });
        return voidResult(error);
      }),

    exchangeCodeForSession: (code) =>
      guard(async () => {
        const { error } = await supabase.auth.exchangeCodeForSession(code);
        return voidResult(error);
      }),
  };
}
