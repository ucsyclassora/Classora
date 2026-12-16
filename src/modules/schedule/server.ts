import 'server-only';
import { randomUUID } from 'node:crypto';
import type { EventId, UserId } from '@/shared/contracts';
import { getAuditService } from '@/platform/audit/server';
import { getAuthorizationService } from '@/platform/authz/server';
import { getEventBus } from '@/platform/events/server';
import type { JobHandler } from '@/platform/jobs';
import { serviceScheduleRpc } from './adapters/ops-schedule';
import {
  createJobScheduler,
  createPrivilegedClassroomPort,
  createScheduleDirectory,
  createScheduleRepository,
} from './adapters/schedule-ops';
import { getAssignmentReadPort } from '@/modules/learning';
import type { ScheduleRequestDeps } from './http';
import { createReminderJobHandler, registerScheduleHandlers } from './integration';
import type { ReminderNotifier } from './ports';
import { createScheduleService, REMINDER_JOB_TYPE, type ScheduleService } from './service';

/**
 * Schedule never imports notifications (IR-5): the composition root (`src/composition`) injects the notifier.
 * Outside the reminder job nothing delivers, so the default refuses loudly instead of silently dropping a reminder.
 */
const notifierNotWired: ReminderNotifier = {
  reminderDue: () =>
    Promise.reject(new Error('schedule: no reminder notifier is wired in this context')),
};

/** Composition root: the repository, directory and classroom facts are privileged (see adapters/schedule-ops.ts). */
export async function getScheduleService(
  notifier: ReminderNotifier = notifierNotWired,
): Promise<ScheduleService> {
  const rpc = serviceScheduleRpc;
  return createScheduleService({
    repo: createScheduleRepository(rpc),
    classroom: createPrivilegedClassroomPort(rpc),
    directory: createScheduleDirectory(rpc),
    authz: await getAuthorizationService(),
    assignments: getAssignmentReadPort(),
    jobs: createJobScheduler(rpc),
    notifier,
    audit: getAuditService(),
    events: getEventBus(),
    now: () => new Date(),
    newId: () => randomUUID(),
  });
}

/** Resolver for `createScheduleHandlers`. */
export const getScheduleRequestDeps: ScheduleRequestDeps = async () => ({
  authz: await getAuthorizationService(),
  schedule: await getScheduleService(),
});

/** The notifications module's `sources.calendar`: ids only, never content. Resolved lazily per call. */
export function getCalendarNotificationSource(): {
  notificationAudience(event: EventId): Promise<UserId[]>;
} {
  return {
    notificationAudience: async (event) => (await getScheduleService()).notificationAudience(event),
  };
}

/** `year.archived` cancels pending reminders. Called once per process by the composition root. */
export function registerScheduleBusHandlers(): void {
  registerScheduleHandlers(getEventBus(), {
    cancelRemindersForYear: async (year) =>
      (await getScheduleService()).cancelRemindersForYear(year),
  });
}

/** Job handlers for the platform job registry (jobType → handler). The notifier comes from the composition root. */
export function getScheduleJobHandlers(notifier: ReminderNotifier): Record<string, JobHandler> {
  return {
    [REMINDER_JOB_TYPE]: async (job) => {
      await createReminderJobHandler(await getScheduleService(notifier))(job);
    },
  };
}
