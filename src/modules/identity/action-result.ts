import type { AppError, Result } from '@/shared/contracts';
import { errorMessageKey, type IdentityKey } from './ui/messages';

/** Serializable outcome of a Server Action (crosses the server/client boundary — plain data only). */
export type ActionResult =
  | { ok: true; message?: IdentityKey; redirectTo?: string }
  | { ok: false; code: string; messageKey: IdentityKey; fieldErrors?: Record<string, string> };

export type FormAction = (formData: FormData) => Promise<ActionResult>;

export function failure(error: AppError): ActionResult {
  const fieldErrors: Record<string, string> = {};
  for (const d of error.details ?? []) if (!(d.path in fieldErrors)) fieldErrors[d.path] = d.issue;
  return {
    ok: false,
    code: error.code,
    messageKey: errorMessageKey(error),
    ...(Object.keys(fieldErrors).length > 0 ? { fieldErrors } : {}),
  };
}

export function toActionResult<T>(
  result: Result<T, AppError>,
  success: { message?: IdentityKey; redirectTo?: string } = {},
): ActionResult {
  return result.ok ? { ok: true, ...success } : failure(result.error);
}
