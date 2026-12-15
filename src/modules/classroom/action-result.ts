import type { AppError, Result } from '@/shared/contracts';
import { errorMessageKey, type ClassroomKey } from './ui/messages';

export type ActionResult =
  | { ok: true; message?: ClassroomKey; redirectTo?: string }
  | { ok: false; code: string; messageKey: ClassroomKey; fieldErrors?: Record<string, string> };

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
  success: { message?: ClassroomKey; redirectTo?: string } = {},
): ActionResult {
  return result.ok ? { ok: true, ...success } : failure(result.error);
}
