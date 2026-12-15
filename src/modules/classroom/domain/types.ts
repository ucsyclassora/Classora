import type { Subject, YearMembership } from '@/shared/contracts';

/** Shared `Subject` plus the description column that exists in the table but not in the shared contract yet. */
export type SubjectView = Subject & { description: string | null };

/** Shared `YearMembership` plus a display name resolved through `get_profile_summaries` (safe fields only). */
export type MembershipView = YearMembership & { displayName: string };

export interface EnrollmentChange {
  added: number;
  removed: number;
}
