import { z } from 'zod';
import { Instant } from './primitives';

/** What the uploader chooses. The CLIENT NEVER CHOOSES a Drive account; the server derives the target. */
export const UPLOAD_SHARINGS = ['only_me', 'subject', 'class'] as const;
export type UploadSharing = (typeof UPLOAD_SHARINGS)[number];
/** UI wording: only_me = "Private", subject|class = "Public" (visible to the audience). */

export const STORAGE_TARGETS = ['owner_drive', 'personal_drive'] as const;
export type StorageTarget = (typeof STORAGE_TARGETS)[number];

export const PERSONAL_DRIVE_STATES = ['not_connected', 'active', 'error', 'revoked'] as const;

/** GET /api/v1/me/drive */
export const PersonalDriveStatus = z.object({
  state: z.enum(PERSONAL_DRIVE_STATES),
  /** the Google account e-mail, shown ONLY to its owner */
  googleEmail: z.string().email().nullable(),
  connectedAt: Instant.nullable(),
  /** false when the deployment has no Google OAuth client configured -> Connect button disabled */
  oauthConfigured: z.boolean(),
});
export type PersonalDriveStatus = z.infer<typeof PersonalDriveStatus>;

/** POST /api/v1/me/drive/connect/start -> { authorizationUrl } (PKCE + signed state cookie, scope drive.file) */
export const StartConnectResponse = z.object({ authorizationUrl: z.string().url() });
export type StartConnectResponse = z.infer<typeof StartConnectResponse>;

export const UPLOAD_DISABLED_REASONS = [
  'DRIVE_NOT_CONNECTED', //  personal Drive missing  -> show "Connect Google Drive"
  'OWNER_DRIVE_UNAVAILABLE', // platform Drive missing -> show "Ask the Owner to connect Drive"
  'NOT_ALLOWED', //  role / permission / archived year
] as const;

/** GET /api/v1/files/upload-options?purpose=&subjectId=  — the ONLY source for the Public/Private selector state */
export const UploadOption = z.object({
  sharing: z.enum(UPLOAD_SHARINGS),
  storageTarget: z.enum(STORAGE_TARGETS),
  enabled: z.boolean(),
  disabledReason: z.enum(UPLOAD_DISABLED_REASONS).nullable(),
});
export type UploadOption = z.infer<typeof UploadOption>;
export const UploadOptionsResponse = z.object({
  options: z.array(UploadOption),
  /** option the UI preselects; null if none enabled */
  defaultSharing: z.enum(UPLOAD_SHARINGS).nullable(),
});
export type UploadOptionsResponse = z.infer<typeof UploadOptionsResponse>;
/** Upload init (existing `InitUploadRequest`) gains: `sharing: z.enum(UPLOAD_SHARINGS)` and `subjectId?: SubjectId` (required when sharing='subject'). */
