// Client-safe public API of platform/config. Server-only readers live in `@/platform/config/server`.
export {
  EnvValidationError,
  GOOGLE_ENV_NAMES,
  PublicEnvSchema,
  ServerEnvSchema,
  getDriveStatus,
  parsePublicEnv,
  parseServerEnv,
} from './env';
export type { DriveConfigStatus, EnvSource, PublicEnv, ServerEnv } from './env';
export { getPublicEnv } from './public';
