import { z } from 'zod';
import { ACCOUNT_STATUSES, PERMISSION_KEYS, ROLES } from './auth';
import { UserId } from './ids';
import { Instant, Locale, ThemePreference } from './primitives';

/** Safe to show to other approved members (directory fields; D-026 minimal set). */
export const ProfileSummary = z.object({
  id: UserId,
  displayName: z.string().min(1).max(80),
  /** Opaque app URL, never a Drive URL. */
  avatarUrl: z.string().nullable(),
});
export type ProfileSummary = z.infer<typeof ProfileSummary>;

/** Own profile / admin view. Email is NOT part of Profile (authoritative in Supabase Auth; D-026). */
export const Profile = ProfileSummary.extend({
  role: z.enum(ROLES),
  accountStatus: z.enum(ACCOUNT_STATUSES),
  preferredLocale: Locale,
  themePreference: ThemePreference,
  createdAt: Instant,
  approvedAt: Instant.nullable(),
});
export type Profile = z.infer<typeof Profile>;

/** `.strict()`: role/accountStatus keys are rejected, not ignored. */
export const UpdateOwnProfile = z
  .object({
    displayName: z.string().min(1).max(80).optional(),
    preferredLocale: Locale.optional(),
    themePreference: ThemePreference.optional(),
  })
  .strict();
export type UpdateOwnProfile = z.infer<typeof UpdateOwnProfile>;

/** No role/status/permission fields exist on registration. */
export const RegisterRequest = z
  .object({
    email: z.string().email().max(254),
    password: z.string().min(10).max(128),
    displayName: z.string().min(1).max(80),
    captchaToken: z.string().optional(),
  })
  .strict();
export type RegisterRequest = z.infer<typeof RegisterRequest>;

export const SetAccountStatusRequest = z
  .object({
    to: z.enum(['approved', 'rejected', 'suspended', 'disabled']),
    reason: z.string().max(500).optional(),
  })
  .strict();
export type SetAccountStatusRequest = z.infer<typeof SetAccountStatusRequest>;

/** `'owner'` is impossible by construction. */
export const ChangeRoleRequest = z
  .object({ to: z.enum(['senior_admin', 'admin', 'member']) })
  .strict();
export type ChangeRoleRequest = z.infer<typeof ChangeRoleRequest>;

export const SetAdminPermissionRequest = z
  .object({ permission: z.enum(PERMISSION_KEYS), granted: z.boolean() })
  .strict();
export type SetAdminPermissionRequest = z.infer<typeof SetAdminPermissionRequest>;
