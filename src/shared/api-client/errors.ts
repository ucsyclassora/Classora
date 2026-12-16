import type { ErrorCode } from '../contracts';
import type { MessageKey } from '../i18n';

const BY_CODE: Readonly<Record<ErrorCode, MessageKey>> = {
  UNAUTHENTICATED: 'auth.unauthenticated',
  ACCOUNT_PENDING: 'account.pending',
  ACCOUNT_REJECTED: 'account.rejected',
  ACCOUNT_SUSPENDED: 'account.suspended',
  ACCOUNT_DISABLED: 'account.disabled',
  FORBIDDEN: 'auth.forbidden',
  OWNER_PROTECTED: 'auth.forbidden',
  NOT_FOUND: 'resource.not_found',
  VALIDATION_FAILED: 'validation.failed',
  CONFLICT: 'error.conflict',
  IDEMPOTENCY_KEY_REUSED: 'error.conflict',
  ARCHIVE_READ_ONLY: 'year.read_only',
  PRECONDITION_FAILED: 'error.conflict',
  REAUTH_REQUIRED: 'auth.unauthenticated',
  PAYLOAD_TOO_LARGE: 'error.tooLarge',
  UNSUPPORTED_MEDIA_TYPE: 'error.type',
  UPLOAD_NOT_VERIFIED: 'error.internal',
  RATE_LIMITED: 'rate_limit.exceeded',
  UPSTREAM_ERROR: 'service.unavailable',
  SERVICE_UNAVAILABLE: 'service.unavailable',
  INTERNAL: 'error.internal',
  DRIVE_NOT_CONNECTED: 'error.driveNotConnected',
  OWNER_DRIVE_UNAVAILABLE: 'error.ownerDriveUnavailable',
  ATTACHMENT_NOT_ALLOWED: 'error.attachmentNotAllowed',
  NOTEPAD_VERSION_CONFLICT: 'error.notepadConflict',
  NOTEPAD_TOO_LARGE: 'error.notepadTooLarge',
};

export function errorKeyFor(code: string): MessageKey {
  if (code === 'NETWORK') return 'error.network';
  return Object.prototype.hasOwnProperty.call(BY_CODE, code)
    ? BY_CODE[code as ErrorCode]
    : 'error.internal';
}
