import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';

export interface RateLimitRule {
  readonly name: string;
  readonly limit: number;
  readonly windowSeconds: number;
}

/** Proposed defaults from API_CONTRACTS.md §1 (tune later). The production store is decision D-012 (open). */
export const RATE_LIMIT_RULES = {
  login: { name: 'login', limit: 10, windowSeconds: 60 },
  register: { name: 'register', limit: 5, windowSeconds: 3600 },
  passwordReset: { name: 'password_reset', limit: 5, windowSeconds: 3600 },
  messageSend: { name: 'message_send', limit: 30, windowSeconds: 60 },
  uploadInit: { name: 'upload_init', limit: 20, windowSeconds: 3600 },
  adminMutation: { name: 'admin_mutation', limit: 60, windowSeconds: 60 },
} as const satisfies Record<string, RateLimitRule>;

const MAX_TRACKED_WINDOWS = 10_000;
const MAX_WINDOW_MS = 3600 * 1000;

export interface RateLimiter {
  /** Count one hit for `subject` (e.g. `${userId}` or `${ip}:${account}`). */
  hit(rule: RateLimitRule, subject: string): Promise<Result<void, AppError>>;
}

/**
 * Fixed-window in-memory limiter: correct for a single process (local dev, tests). It is NOT sufficient for
 * a multi-instance deployment — a shared store must replace it once D-012 is decided.
 */
export function createInMemoryRateLimiter(now: () => number = Date.now): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    hit(rule, subject) {
      const key = `${rule.name}:${subject}`;
      const t = now();
      if (windows.size > MAX_TRACKED_WINDOWS) {
        // Bound memory: drop windows that have already expired (rule windows are <= 1 hour).
        for (const [k, w] of windows) if (t - w.start >= MAX_WINDOW_MS) windows.delete(k);
      }
      const windowMs = rule.windowSeconds * 1000;
      const w = windows.get(key);
      if (w === undefined || t - w.start >= windowMs) {
        windows.set(key, { start: t, count: 1 });
        return Promise.resolve(ok(undefined));
      }
      w.count += 1;
      if (w.count > rule.limit) {
        const retry = Math.ceil((w.start + windowMs - t) / 1000);
        return Promise.resolve(
          err(
            appError('RATE_LIMITED', 'rate_limit.exceeded', {
              retryAfterSeconds: Math.max(1, retry),
            }),
          ),
        );
      }
      return Promise.resolve(ok(undefined));
    },
  };
}
