import 'server-only';
import type { JobHandler, JobRegistry } from '@/platform/jobs';
import { getArchiveJobHandlers } from '@/modules/archive-server';
import { getFilesJobHandlers } from '@/modules/files-server';
import { getLearningJobHandlers } from '@/modules/learning';
import { getScheduleJobHandlers } from '@/modules/schedule';
import { reminderNotifier } from './schedule-wiring';

/**
 * Every module job handler, in ONE place. Permanent deletion is NEVER a background job (INV-11): the only archive jobs
 * allowed here are the two label sweeps (`modules/archive/jobs.ts`), which cannot reach deletion. Handlers that need request-scoped services build them lazily when the job runs.
 */
const lazy =
  (load: () => Promise<Record<string, JobHandler>>, type: string): JobHandler =>
  async (job) => {
    const handler = (await load())[type];
    if (handler === undefined) throw new Error(`job handler missing: ${type}`);
    await handler(job);
  };

export function registerJobHandlers(registry: JobRegistry): JobRegistry {
  for (const [type, handler] of Object.entries(getScheduleJobHandlers(reminderNotifier))) {
    registry.register(type, handler);
  }
  // Job types are static; their handlers are resolved when a job of that type runs.
  registry.register(
    'learning.assignment_due_soon',
    lazy(() => getLearningJobHandlers(), 'learning.assignment_due_soon'),
  );
  registry.register(
    'files.expire_stale_uploads',
    lazy(() => getFilesJobHandlers(), 'files.expire_stale_uploads'),
  );
  for (const type of ['archive.sweep_retention', 'archive.expire_approvals']) {
    registry.register(
      type,
      lazy(() => getArchiveJobHandlers(), type),
    );
  }
  return registry;
}
