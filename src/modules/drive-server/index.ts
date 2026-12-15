/**
 * Server composition of the `drive` module (Part B2). A SIBLING module on purpose, like `files-server`: `@/modules/drive`
 * is reachable from client components (through the `files` index), so its index cannot re-export server code (IR-7).
 * Cross-part consumers import `getDriveGateway` from here.
 */
export {
  driveCallbackRoute,
  driveRoute,
  getDriveGateway,
  getDriveRuntimeConfig,
  personalDriveRoute,
  uploadOptionsRoute,
} from './server';
export type { OwnerDriveRouteName } from './server';
