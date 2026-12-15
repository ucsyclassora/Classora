import type { Assignment } from '@/shared/contracts';

export type NotAcceptingReason = 'draft' | 'closed' | 'past_due';
export type AcceptanceWindow =
  | { readonly state: 'open' }
  | { readonly state: 'open_late' }
  | { readonly state: 'not_accepting'; readonly reason: NotAcceptingReason };

/**
 * Derived, never stored (D-014). Decided from SERVER time only:
 * - draft / closed                      → not accepting
 * - published, no due date             → open
 * - published, now <= dueAt            → open (exactly at the due instant is still on time)
 * - published, now > dueAt, allow_flagged → open_late (accepted and marked late)
 * - published, now > dueAt, block        → not accepting (past_due)
 */
export function computeWindow(
  assignment: Pick<Assignment, 'status' | 'dueAt' | 'latePolicy'>,
  now: Date,
): AcceptanceWindow {
  if (assignment.status === 'draft') return { state: 'not_accepting', reason: 'draft' };
  if (assignment.status === 'closed') return { state: 'not_accepting', reason: 'closed' };
  if (assignment.dueAt === null) return { state: 'open' };
  if (now.getTime() <= Date.parse(assignment.dueAt)) return { state: 'open' };
  return assignment.latePolicy === 'allow_flagged'
    ? { state: 'open_late' }
    : { state: 'not_accepting', reason: 'past_due' };
}
