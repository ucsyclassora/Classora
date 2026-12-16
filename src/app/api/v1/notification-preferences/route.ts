import { createNotificationHandlers, getNotificationRequestDeps } from '@/modules/notifications';

export const dynamic = 'force-dynamic';

const h = createNotificationHandlers(getNotificationRequestDeps);

export const GET = h.getPreferences;
export const PUT = h.putPreferences;
