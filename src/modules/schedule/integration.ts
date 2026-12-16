/** Hooks the composition root (Member 1) connects to platform jobs and the event bus. */
import type { EventBus } from '@/shared/contracts';
import type { JobHandler } from '@/platform/jobs';
import type { ScheduleService } from './service';

/** Register with the platform job registry under `REMINDER_JOB_TYPE`. */
export function createReminderJobHandler(
  schedule: Pick<ScheduleService, 'deliverReminder'>,
): JobHandler {
  return async (job) => {
    const id = job.payload['reminderId'];
    if (typeof id !== 'string') throw new Error('reminder job without reminderId');
    await schedule.deliverReminder(id);
  };
}

export function registerScheduleHandlers(
  bus: EventBus,
  schedule: Pick<ScheduleService, 'cancelRemindersForYear'>,
): void {
  bus.subscribe('year.archived', (e) => schedule.cancelRemindersForYear(e.academicYearId));
}
