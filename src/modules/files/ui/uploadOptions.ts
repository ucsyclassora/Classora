import type { UploadOptionsResponse, UploadSharing } from '@/shared/contracts';

export type UploadOption = UploadOptionsResponse['options'][number];

/**
 * Which option is in force. Privacy rule: a choice the person made is never swapped for another one behind
 * their back — if it stops being available, nothing is selected. Before they choose, the server's default
 * applies (falling back to the first enabled option).
 */
export function effectiveSharing(
  response: UploadOptionsResponse,
  chosen: UploadSharing | null,
  allowed: readonly UploadSharing[] | undefined,
): UploadSharing | null {
  const usable = (s: UploadSharing | null): boolean =>
    s !== null &&
    (allowed === undefined || allowed.includes(s)) &&
    response.options.some((o) => o.sharing === s && o.enabled);
  if (chosen !== null) return usable(chosen) ? chosen : null;
  if (usable(response.defaultSharing)) return response.defaultSharing;
  return response.options.find((o) => usable(o.sharing))?.sharing ?? null;
}
