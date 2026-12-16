/** Public surface of the schedule module. Other modules and `src/app` import only from here. */
export { createScheduleService, REMINDER_JOB_TYPE } from './service';
export type { ScheduleService, ScheduleServiceDeps } from './service';
export { createScheduleHandlers } from './http';
export {
  getCalendarNotificationSource,
  getScheduleJobHandlers,
  getScheduleRequestDeps,
  getScheduleService,
  registerScheduleBusHandlers,
} from './server';
export type { ScheduleRequestDeps } from './http';
export { createReminderJobHandler, registerScheduleHandlers } from './integration';
export type {
  AssignmentReadPort,
  EventRecord,
  JobScheduler,
  ReminderNotifier,
  ReminderRecord,
  ScheduleDirectory,
  ScheduleRepository,
} from './ports';
export { CalendarScreen, httpCalendarApi } from './ui/CalendarScreen';
export type { CalendarApi, CalendarViewer } from './ui/CalendarScreen';
