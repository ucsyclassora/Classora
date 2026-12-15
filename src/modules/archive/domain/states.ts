import type { ArchiveRunState } from '../types';

/**
 * Validated transition table. `failed` is retryable only back into `backing_up`; once the retention clock
 * runs, a run can no longer fail (the evidence it rests on is immutable). `deleted` is terminal.
 * `deletion_approved -> retention_expired` models an approval that lapsed or was cancelled.
 */
export const ARCHIVE_TRANSITIONS: Readonly<Record<ArchiveRunState, readonly ArchiveRunState[]>> = {
  frozen: ['backing_up'],
  backing_up: ['verifying', 'failed'],
  verifying: ['restore_testing', 'failed'],
  restore_testing: ['retention_pending', 'failed'],
  retention_pending: ['retention_running'],
  retention_running: ['retention_expired'],
  retention_expired: ['deletion_approved'],
  deletion_approved: ['deleted', 'retention_expired'],
  deleted: [],
  failed: ['backing_up'],
};

export const canTransitionRun = (from: ArchiveRunState, to: ArchiveRunState): boolean =>
  ARCHIVE_TRANSITIONS[from].includes(to);
