import { createFeedHandlers, getFeedRuntime } from '@/modules/feed';

export const dynamic = 'force-dynamic';

const h = createFeedHandlers(getFeedRuntime);

export const PATCH = h.announcements.PATCH;
export const DELETE = h.announcements.DELETE;
