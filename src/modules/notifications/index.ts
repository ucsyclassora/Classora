/** Public surface of the notifications module. Other modules and `src/app` import only from here. */
export { createNotificationService } from './service';
export type { NotificationService, NotificationServiceDeps } from './service';
export { createNotificationHandlers } from './http';
export type { NotificationRequestDeps } from './http';
export { registerNotificationHandlers } from './integration';
export {
  getNotificationService,
  getNotificationRequestDeps,
  notifyAnnouncementPublished,
} from './server';
export type {
  NotificationDirectory,
  NotificationRecord,
  NotificationRepository,
  NotificationSources,
} from './ports';
export { NotificationsScreen, httpNotificationsApi } from './ui/NotificationsScreen';
export type { NotificationsApi, NotificationsViewer } from './ui/NotificationsScreen';
