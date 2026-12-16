import type { AppError, Result } from '@/shared/contracts';

/** What a Server Action returns to a client component: plain JSON only (never an Error object or a stack). */
export type ActionResult<T = null> =
  | { readonly ok: true; readonly value: T }
  | {
      readonly ok: false;
      readonly error: {
        readonly code: string;
        readonly message: string;
        readonly details?: readonly { path: string; issue: string }[];
      };
    };

export function toActionResult<T, U = null>(
  result: Result<T, AppError>,
  map?: (value: T) => U,
): ActionResult<U> {
  if (result.ok) return { ok: true, value: (map === undefined ? null : map(result.value)) as U };
  const { code, message, details } = result.error;
  return { ok: false, error: { code, message, ...(details === undefined ? {} : { details }) } };
}

export const failedAction = (code: string, message: string): ActionResult<never> => ({
  ok: false,
  error: { code, message },
});
