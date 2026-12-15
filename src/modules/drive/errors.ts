import { appError, type AppError } from '@/shared/contracts';

/** Safe message keys for Drive failures (localizable; never echo provider bodies, ids or tokens). */
export const DRIVE_MESSAGES = {
  notConfigured: 'drive.not_configured',
  notConnected: 'drive.not_connected',
  reauthRequired: 'drive.reauth_required',
  storageFull: 'drive.storage_full',
  objectMissing: 'drive.object_missing',
  rateLimited: 'drive.rate_limited',
  unavailable: 'drive.unavailable',
  rejected: 'drive.rejected',
} as const;

/**
 * Map a Drive HTTP status (+ the first error reason, if any) to a safe AppError.
 * 401 => token problem (reconnect); 403 quota/storage => storage full; 404 => object missing;
 * 429/5xx => transient (SERVICE_UNAVAILABLE); everything else => UPSTREAM_ERROR.
 */
export function mapDriveHttpError(
  status: number,
  reason?: string,
  retryAfterSeconds?: number,
): AppError {
  if (status === 401) return appError('UPSTREAM_ERROR', DRIVE_MESSAGES.reauthRequired);
  if (status === 403) {
    const quota = reason === 'storageQuotaExceeded' || reason === 'quotaExceeded';
    const rate =
      reason === 'rateLimitExceeded' ||
      reason === 'userRateLimitExceeded' ||
      reason === 'dailyLimitExceeded';
    if (quota) return appError('UPSTREAM_ERROR', DRIVE_MESSAGES.storageFull);
    if (rate)
      return appError(
        'RATE_LIMITED',
        DRIVE_MESSAGES.rateLimited,
        retryAfterSeconds === undefined ? undefined : { retryAfterSeconds },
      );
    return appError('UPSTREAM_ERROR', DRIVE_MESSAGES.rejected);
  }
  if (status === 404) return appError('UPSTREAM_ERROR', DRIVE_MESSAGES.objectMissing);
  if (status === 429) {
    return appError(
      'RATE_LIMITED',
      DRIVE_MESSAGES.rateLimited,
      retryAfterSeconds === undefined ? undefined : { retryAfterSeconds },
    );
  }
  if (status >= 500) return appError('SERVICE_UNAVAILABLE', DRIVE_MESSAGES.unavailable);
  return appError('UPSTREAM_ERROR', DRIVE_MESSAGES.rejected);
}

export const driveNotConfigured = (): AppError =>
  appError('SERVICE_UNAVAILABLE', DRIVE_MESSAGES.notConfigured);
export const driveNotConnected = (): AppError =>
  appError('SERVICE_UNAVAILABLE', DRIVE_MESSAGES.notConnected);
export const driveReauthRequired = (): AppError =>
  appError('UPSTREAM_ERROR', DRIVE_MESSAGES.reauthRequired);
