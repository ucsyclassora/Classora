import 'server-only';
import { getDriveStatus, parseServerEnv, type DriveConfigStatus, type ServerEnv } from './env';

let cached: ServerEnv | undefined;

/** Server-only configuration (includes the service-role key). Validated once; throws on first bad read. */
export function getServerEnv(): ServerEnv {
  cached ??= parseServerEnv(process.env);
  return cached;
}

export function getDriveConfigStatus(): DriveConfigStatus {
  return getDriveStatus(getServerEnv());
}
