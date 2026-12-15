import { createFeedHandlers, getFeedRuntime } from '@/modules/feed';

export const dynamic = 'force-dynamic';

const h = createFeedHandlers(getFeedRuntime);

export const GET = h.announcements.GET;
export const POST = h.announcements.POST;
