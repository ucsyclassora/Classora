import { z } from 'zod';
import { ACCOUNT_STATUSES, PageQuery, ROLES, UserId } from '@/shared/contracts';

/**
 * Module-local request schemas for flows that the shared contracts do not define yet
 * (see docs/proposals/member-2/CONTRACT_PROPOSAL.md). Everything that already exists in
 * `@/shared/contracts` (RegisterRequest, UpdateOwnProfile, SetAccountStatusRequest,
 * ChangeRoleRequest, SetAdminPermissionRequest) is reused as-is, never redefined.
 */
export const EmailAddress = z.string().trim().toLowerCase().email().max(254);
/** Same bounds as the shared RegisterRequest password so every password entry point agrees. */
export const NewPassword = z.string().min(10).max(128);

export const LoginRequest = z
  .object({
    email: EmailAddress,
    /** No complexity rule on sign-in: only presence and a sane cap (the cap prevents abuse of the hasher). */
    password: z.string().min(1).max(128),
    rememberMe: z.boolean().default(false),
  })
  .strict();
export type LoginRequest = z.infer<typeof LoginRequest>;

export const ForgotPasswordRequest = z.object({ email: EmailAddress }).strict();
export type ForgotPasswordRequest = z.infer<typeof ForgotPasswordRequest>;

export const ResetPasswordRequest = z.object({ password: NewPassword }).strict();
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequest>;

export const ResendConfirmationRequest = z.object({ email: EmailAddress }).strict();
export type ResendConfirmationRequest = z.infer<typeof ResendConfirmationRequest>;

export const AccountListQuery = PageQuery.extend({
  status: z.enum(ACCOUNT_STATUSES).optional(),
  role: z.enum(ROLES).optional(),
  q: z.string().trim().min(1).max(80).optional(),
});
export type AccountListQuery = z.infer<typeof AccountListQuery>;

/** The directory is bounded by one classroom, so it is a single capped page (no offset pagination, no cursor). */
export const DirectoryQuery = z.object({
  q: z.string().trim().min(1).max(80).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});
export type DirectoryQuery = z.infer<typeof DirectoryQuery>;

/** I-11: the Owner must type the confirmation phrase; the target must be an approved Senior Admin. */
export const OWNERSHIP_CONFIRMATION = 'TRANSFER OWNERSHIP' as const;
export const OwnershipTransferRequest = z
  .object({ newOwnerId: UserId, confirmation: z.literal(OWNERSHIP_CONFIRMATION) })
  .strict();
export type OwnershipTransferRequest = z.infer<typeof OwnershipTransferRequest>;
