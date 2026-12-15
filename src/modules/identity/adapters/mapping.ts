import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  Locale,
  ROLES,
  ThemePreference,
  UserId,
  appError,
  type AppError,
  type Profile,
} from '@/shared/contracts';
import type { AccountRecord } from '../domain/types';

/** PostgREST returns `+00:00` offsets and microseconds; the shared `Instant` contract is strict `...Z` UTC. */
export function toInstant(value: string): string {
  return new Date(value).toISOString();
}

export const PROFILE_COLUMNS =
  'id,display_name,preferred_locale,theme_preference,role,account_status,status_reason,status_changed_at,approved_at,created_at';

export const ProfileRow = z.object({
  id: UserId,
  display_name: z.string(),
  preferred_locale: Locale,
  theme_preference: ThemePreference,
  role: z.enum(ROLES),
  account_status: z.enum(ACCOUNT_STATUSES),
  status_reason: z.string().nullable(),
  status_changed_at: z.string().nullable(),
  approved_at: z.string().nullable(),
  created_at: z.string(),
});
export type ProfileRow = z.infer<typeof ProfileRow>;

export function rowToProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    displayName: row.display_name,
    // Opaque app URL for avatars is owned by the Files module (Member 4); until a FilesPort URL scheme exists, none is exposed.
    avatarUrl: null,
    role: row.role,
    accountStatus: row.account_status,
    preferredLocale: row.preferred_locale,
    themePreference: row.theme_preference,
    createdAt: toInstant(row.created_at),
    approvedAt: row.approved_at === null ? null : toInstant(row.approved_at),
  };
}

export function rowToAccount(row: ProfileRow): AccountRecord {
  return {
    ...rowToProfile(row),
    statusReason: row.status_reason,
    statusChangedAt: row.status_changed_at === null ? null : toInstant(row.status_changed_at),
  };
}

/** Never echo database messages (they can contain identifiers); callers get a stable, safe error. */
export const dbUnavailable = (): AppError => appError('SERVICE_UNAVAILABLE', 'service.unavailable');
export const dbInternal = (): AppError => appError('INTERNAL', 'error.internal');

/** Escape LIKE metacharacters so a search term is matched literally. */
export const escapeLike = (term: string): string => term.replace(/[\\%_]/g, (c) => `\\${c}`);
