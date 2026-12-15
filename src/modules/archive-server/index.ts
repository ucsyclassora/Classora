/**
 * Server composition of the `archive` module (Part C3). A SIBLING module on purpose (same reason as `files-server`):
 * `@/modules/archive` is imported by client components, so its index must stay free of server code. Route files and the
 * composition root import from here.
 */
export { archiveRoute, archiveYearRoute, getArchiveJobHandlers, getArchiveRoutes } from './server';
