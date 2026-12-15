import { createNotificationHandlers, getNotificationRequestDeps } from '@/modules/notifications';

export const dynamic = 'force-dynamic';

const h = createNotificationHandlers(getNotificationRequestDeps);

export const GET = h.unreadCount;
