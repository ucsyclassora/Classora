import { createHash, timingSafeEqual } from 'node:crypto';

const sha256 = (v: string): Buffer => createHash('sha256').update(v, 'utf8').digest();

/**
 * Constant-time check of `Authorization: Bearer <CRON_SECRET>`. Both sides are hashed first so the
 * comparison is fixed-length. An unset/short secret NEVER authenticates (fails closed).
 */
export function verifyCronAuthorization(
  header: string | null,
  secret: string | undefined,
): boolean {
  if (secret === undefined || secret.length < 32 || header === null) return false;
  const match = /^Bearer (.+)$/.exec(header);
  if (match === null || match[1] === undefined) return false;
  return timingSafeEqual(sha256(match[1]), sha256(secret));
}
