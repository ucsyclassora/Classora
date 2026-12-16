import type { JobHandler } from '@/platform/jobs';
import type { ArchiveService } from './service';

/**
 * Background jobs of the archive module. They only move LABELS back in line with the clock. Permanent deletion is never
 * a background job (INV-11): the parameter type does not even include the deletion methods.
 */
export const SWEEP_RETENTION_JOB = 'archive.sweep_retention';
export const EXPIRE_APPROVALS_JOB = 'archive.expire_approvals';

export function createArchiveJobHandlers(
  service: () => Promise<Pick<ArchiveService, 'sweepRetention' | 'expireStaleApprovals'>>,
): Record<string, JobHandler> {
  return {
    [SWEEP_RETENTION_JOB]: async () => {
      await (await service()).sweepRetention(100);
    },
    [EXPIRE_APPROVALS_JOB]: async () => {
      await (await service()).expireStaleApprovals(100);
    },
  };
}
