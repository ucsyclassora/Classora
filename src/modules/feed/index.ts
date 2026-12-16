// Public surface of the feed module (home feed, announcements, personal notepad). Other layers import only from here.
export { createFeedService, FeedListQuery } from './service';
export type { FeedService, AnnouncementPublished } from './service';
export { createFeedHandlers } from './http';
export { getFeedRuntime } from './server';
export type { FeedRuntime } from './runtime-types';
export type { FeedRepository } from './ports';
