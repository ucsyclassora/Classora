import { createFeedHandlers, getFeedRuntime } from '@/modules/feed';

export const dynamic = 'force-dynamic';

const h = createFeedHandlers(getFeedRuntime);

export const GET = h.feed.detail;
