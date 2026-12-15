import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';

export const REAUTH_MAX_AGE_SECONDS = 10 * 60;

interface AmrEntry {
  method?: unknown;
  timestamp?: unknown;
}

/**
 * Latest authentication time from the `amr` claim of an ALREADY-VERIFIED access token. `amr` timestamps
 * record when each method was actually used, so (unlike `iat`) they do not advance on token refresh.
 * Used ONLY for the re-auth freshness check — never for role, status or permission decisions.
 */
export function lastAuthenticatedAt(amr: unknown): Date | null {
  if (!Array.isArray(amr)) return null;
  let latest: number | null = null;
  for (const entry of amr as AmrEntry[]) {
    const ts = typeof entry === 'object' && entry !== null ? entry.timestamp : undefined;
    if (typeof ts === 'number' && Number.isFinite(ts) && (latest === null || ts > latest))
      latest = ts;
  }
  return latest === null ? null : new Date(latest * 1000);
}

/** Decode (not verify) a JWT payload. Call only after `auth.getUser()` verified the session. */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const part = token.split('.')[1];
  if (part === undefined) return null;
  try {
    const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    const parsed: unknown = JSON.parse(json);
    return typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

export function requireRecentReauth(
  lastAuthAt: Date | null,
  now: Date = new Date(),
  maxAgeSeconds: number = REAUTH_MAX_AGE_SECONDS,
): Result<Date, AppError> {
  if (lastAuthAt === null) return err(appError('REAUTH_REQUIRED', 'auth.reauth_required'));
  const ageSeconds = (now.getTime() - lastAuthAt.getTime()) / 1000;
  if (ageSeconds > maxAgeSeconds || ageSeconds < -60)
    return err(appError('REAUTH_REQUIRED', 'auth.reauth_required'));
  return ok(lastAuthAt);
}
