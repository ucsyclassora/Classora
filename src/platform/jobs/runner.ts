import { errorSummary, type Logger } from '../logging';

export interface ClaimedJob {
  id: string;
  job_type: string;
  dedupe_key: string;
  payload: Record<string, unknown>;
  attempts: number;
}

/** Backing store: ops.claim_jobs / ops.complete_job / ops.fail_job (service role). */
export interface JobStore {
  claim(limit: number, lockSeconds: number): Promise<ClaimedJob[]>;
  complete(id: string): Promise<void>;
  fail(id: string, error: string, retryInSeconds: number): Promise<void>;
}

export type JobHandler = (job: ClaimedJob) => Promise<void>;

export interface JobRegistry {
  register(jobType: string, handler: JobHandler): void;
  get(jobType: string): JobHandler | undefined;
}

export function createJobRegistry(): JobRegistry {
  const handlers = new Map<string, JobHandler>();
  return {
    register(jobType, handler) {
      if (handlers.has(jobType)) throw new Error(`job handler already registered: ${jobType}`);
      handlers.set(jobType, handler);
    },
    get: (jobType) => handlers.get(jobType),
  };
}

export interface RunSummary {
  claimed: number;
  succeeded: number;
  failed: number;
}

/**
 * Process due jobs. Handlers must be idempotent (the ledger dedupes enqueues, but at-least-once delivery
 * is possible). Only a sanitized error string (<= 500 chars, no stack) is stored. Permanent deletion is
 * NEVER a job: no scheduler path may call ops.execute_deletion (INV-11).
 */
export async function processDueJobs(
  deps: { store: JobStore; registry: JobRegistry; logger: Logger },
  options: { limit?: number; lockSeconds?: number; retryInSeconds?: number } = {},
): Promise<RunSummary> {
  const jobs = await deps.store.claim(options.limit ?? 10, options.lockSeconds ?? 300);
  const summary: RunSummary = { claimed: jobs.length, succeeded: 0, failed: 0 };
  for (const job of jobs) {
    const handler = deps.registry.get(job.job_type);
    try {
      if (handler === undefined)
        throw new Error(`no handler registered for job type ${job.job_type}`);
      await handler(job);
      await deps.store.complete(job.id);
      summary.succeeded += 1;
    } catch (error) {
      summary.failed += 1;
      const e = errorSummary(error);
      deps.logger.error('job failed', {
        jobId: job.id,
        jobType: job.job_type,
        attempts: job.attempts,
        error: e,
      });
      await deps.store.fail(
        job.id,
        `${e.name}: ${e.message}`.slice(0, 500),
        options.retryInSeconds ?? 60,
      );
    }
  }
  return summary;
}
