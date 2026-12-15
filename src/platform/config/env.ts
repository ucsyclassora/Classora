import { z } from 'zod';
import {
  EnvValidationError,
  PublicEnvSchema,
  emptyToUndefined,
  requiredString,
  toIssues,
  type EnvSource,
} from './public-env';

// Re-exported so existing imports of './env' keep working. The browser-safe half lives in ./public-env.
export { EnvValidationError, PublicEnvSchema, parsePublicEnv } from './public-env';
export type { EnvSource, PublicEnv } from './public-env';

export const GOOGLE_ENV_NAMES = [
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REDIRECT_URI',
  'GOOGLE_DRIVE_ROOT_FOLDER_ID',
  'GOOGLE_TOKEN_ENCRYPTION_KEY',
] as const;

const optionalString = z.preprocess(emptyToUndefined, z.string().optional());

export const ServerEnvSchema = PublicEnvSchema.extend({
  SUPABASE_SERVICE_ROLE_KEY: requiredString(20),
  GOOGLE_CLIENT_ID: optionalString,
  GOOGLE_CLIENT_SECRET: optionalString,
  GOOGLE_REDIRECT_URI: z.preprocess(emptyToUndefined, z.string().url().optional()),
  GOOGLE_DRIVE_ROOT_FOLDER_ID: optionalString,
  GOOGLE_TOKEN_ENCRYPTION_KEY: z.preprocess(emptyToUndefined, z.string().min(32).optional()),
  CRON_SECRET: z.preprocess(
    emptyToUndefined,
    z.string().min(32, 'must be at least 32 characters').optional(),
  ),
  LOG_LEVEL: z.preprocess(
    emptyToUndefined,
    z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  ),
}).superRefine((env, ctx) => {
  // Drive integration is all-or-nothing: either entirely unconfigured (disabled) or fully configured.
  const present = GOOGLE_ENV_NAMES.filter((n) => env[n] !== undefined);
  if (present.length > 0 && present.length < GOOGLE_ENV_NAMES.length) {
    for (const name of GOOGLE_ENV_NAMES) {
      if (env[name] === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [name],
          message: 'is required when any other GOOGLE_* variable is set (Drive is all-or-nothing)',
        });
      }
    }
  }
});
export type ServerEnv = z.infer<typeof ServerEnvSchema>;

export function parseServerEnv(source: EnvSource): ServerEnv {
  const r = ServerEnvSchema.safeParse(source);
  if (!r.success) throw new EnvValidationError(toIssues(r.error));
  return r.data;
}

export type DriveConfigStatus = 'disabled' | 'configured';
/** Google Drive stays disabled until the Owner configures OAuth (ADR-008). */
export function getDriveStatus(env: ServerEnv): DriveConfigStatus {
  return GOOGLE_ENV_NAMES.every((n) => env[n] !== undefined) ? 'configured' : 'disabled';
}
