/**
 * "Remember me" policy for Supabase session cookies. Supabase SSR writes persistent cookies (Max-Age ~400 days).
 * When the user did NOT tick "Remember me" the cookie must be a browser-session cookie: no Max-Age, no Expires.
 * Tokens stay in httpOnly cookies managed by Supabase SSR either way — never in localStorage.
 */
export interface CookieOptionsLike {
  maxAge?: number | undefined;
  expires?: Date | undefined;
}

export const SESSION_MODE_COOKIE = 'classora-session-mode';

export function applySessionPolicy<T extends CookieOptionsLike>(
  options: T,
  persistent: boolean,
): T {
  if (persistent) return options;
  const { maxAge: _maxAge, expires: _expires, ...rest } = options;
  return rest as T;
}
