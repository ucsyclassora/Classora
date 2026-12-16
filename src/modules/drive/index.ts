/**
 * Public surface of the `drive` module (Member 4). Everything here is isomorphic code with NO environment
 * reads: secrets and configuration are injected by the composition root (route wiring owned by Member 1).
 */
export {
  createSecretBox,
  createSigner,
  fromBase64Url,
  randomBytes,
  randomUuid,
  sha256Hex,
  sha256OfJson,
  stableStringify,
  timingSafeEqualStrings,
  toBase64Url,
  toHex,
  utf8,
} from './crypto';
export type { SecretBox, Signer } from './crypto';
export {
  DRIVE_MESSAGES,
  driveNotConfigured,
  driveNotConnected,
  driveReauthRequired,
  mapDriveHttpError,
} from './errors';
export {
  DRIVE_ALLOWED_SCOPES,
  DRIVE_CONNECTION_STATUSES,
  DRIVE_REQUIRED_SCOPE,
  UPLOAD_MARKER_KEY,
} from './types';
export type {
  PersonalDriveRecord,
  PersonalDriveStore,
  ByteRange,
  Clock,
  CopyObjectInput,
  CreateSessionInput,
  DriveConnectionRecord,
  DriveConnectionStatus,
  DriveConnectionStore,
  DriveGateway,
  DriveObject,
  DriveStatusDto,
  DriveStream,
  ResumableSession,
} from './types';
export { createDisabledDriveGateway } from './gateway/disabled';
export { createGoogleDriveGateway, escapeDriveQueryValue } from './gateway/google';
export type { AccessTokenProvider, FetchLike, GoogleGatewayConfig } from './gateway/google';
export { createGoogleOAuthClient, validateGrantedScopes } from './oauth/client';
export type {
  GoogleOAuthClient,
  GoogleOAuthConfig,
  RefreshFailure,
  TokenGrant,
} from './oauth/client';
export { createTokenProvider } from './oauth/token-provider';
export {
  DRIVE_CALLBACK_ERRORS,
  OAUTH_STATE_COOKIE,
  createDisabledConnectionService,
  createDriveConnectionService,
  createDriveStateSigner,
  pkceChallenge,
} from './oauth/connection-service';
export type {
  DriveCallbackError,
  DriveConnectionDeps,
  DriveConnectionService,
  OAuthStateCookie,
} from './oauth/connection-service';
export {
  PERSONAL_STATE_COOKIE,
  PERSONAL_STATE_PREFIX,
  createDisabledPersonalDriveService,
  createPersonalDriveService,
  createPersonalDriveStateSigner,
} from './oauth/personal-service';
export type { PersonalDriveService, PersonalStateCookie } from './oauth/personal-service';
export { createPersonalDriveRoutes, createDriveCallbackRoute } from './http/personal-handlers';
export type {
  DriveCallbackDeps,
  PersonalDriveRouteDeps,
  PersonalDriveRoutes,
} from './http/personal-handlers';
export { createDriveRoutes } from './http/handlers';
export type { DriveRouteDeps, DriveRoutes } from './http/handlers';
/** Deterministic fakes for tests/dev only — never wire these in production. */
export {
  createFakeDrive,
  createInMemoryDriveConnectionStore,
  createInMemoryPersonalDriveStore,
} from './testing/memory';
export type { FakeDrive, FakeDriveOp } from './testing/memory';
/** UI (client components). */
export { DrivePanel } from './ui/DrivePanel';
export type { DrivePanelProps } from './ui/DrivePanel';
export { DriveScreen } from './ui/DriveScreen';
export { en as driveMessagesEn, my as driveMessagesMy } from './ui/messages';
/** Navigation the module needs (Owner only; Member 1 merges into the global navigation). */
export const DRIVE_NAV_ITEMS = [{ href: '/drive', labelKey: 'drive.title' }] as const;
