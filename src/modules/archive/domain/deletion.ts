import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';
import { sha256Hex, timingSafeEqualStrings } from '@/modules/drive';
import type { ArchiveRetention, DeletionApproval } from '../types';
import { isRetentionElapsed } from './retention';

/** The exact words the Owner must type; includes the year label so the wrong year cannot be confirmed by habit. */
export const confirmationPhrase = (yearLabel: string): string =>
  `DELETE ${yearLabel.normalize('NFC').trim()}`;

export async function confirmationMatches(typed: string, yearLabel: string): Promise<boolean> {
  const a = await sha256Hex(typed.normalize('NFC').trim());
  const b = await sha256Hex(confirmationPhrase(yearLabel));
  return timingSafeEqualStrings(a, b);
}

const precondition = (key: string): AppError => appError('PRECONDITION_FAILED', key);

/** Guards shared by request / approve / execute. Returns the first violated invariant as a safe key. */
export function assertDeletionEligible(args: {
  retention: ArchiveRetention | null;
  verificationPassed: boolean;
  restorePassed: boolean;
  now: Date;
}): Result<void, AppError> {
  if (args.retention === null) return err(precondition('archive.retention_not_started'));
  if (!args.verificationPassed || !args.restorePassed)
    return err(precondition('archive.evidence_not_passed'));
  if (args.retention.state === 'held') return err(precondition('archive.retention_held'));
  if (!isRetentionElapsed(args.retention, args.now))
    return err(precondition('archive.retention_not_elapsed'));
  return ok(undefined);
}

/** The approval must be unexpired and must not predate the end of the retention window. */
export function assertApprovalExecutable(args: {
  approval: DeletionApproval;
  retention: ArchiveRetention;
  now: Date;
}): Result<void, AppError> {
  const { approval, retention, now } = args;
  if (
    approval.state !== 'approved' ||
    approval.approvedAt === null ||
    approval.approvalValidUntil === null
  ) {
    return err(precondition('archive.not_approved'));
  }
  if (new Date(approval.approvedAt).getTime() < new Date(retention.expiresAt).getTime())
    return err(precondition('archive.approved_too_early'));
  if (now.getTime() > new Date(approval.approvalValidUntil).getTime())
    return err(precondition('archive.approval_expired'));
  return ok(undefined);
}
