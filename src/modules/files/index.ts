/**
 * Public surface of the `files` module (Member 4). Isomorphic: no environment reads and no server-only
 * imports, so other modules' client components can import UI pieces from here. Route wiring, the Supabase
 * adapters and secrets are supplied by the composition root (Member 1) — see docs/proposals/member-4/.
 */
export type { UploadPolicy } from './domain/policy';
export {
  ALLOWED_MIME_TYPES,
  ALLOWED_TYPES,
  DEFAULT_UPLOAD_POLICY,
  PURPOSE_RULES,
  checkDeclaredSize,
  checkDeclaredType,
  normalizeDisplayName,
} from './domain/policy';
export { sniffContent } from './domain/sniff';
export type { SniffResult } from './domain/sniff';
export { createAccessPolicy } from './domain/access';
export type { AccessDecision, AccessPolicy, FileAction } from './domain/access';
export * from './schemas';
export type {
  FileListFilter,
  FileStore,
  FilesRepositories,
  FolderStore,
  GranteeDirectory,
  Seams,
  ShareStore,
  UploadStore,
} from './ports';
export type {
  GrantAccess,
  ShareTarget,
  StoredDriveObject,
  StoredFile,
  StoredFileVersion,
  StoredFolder,
  StoredGrant,
  StoredUploadSession,
  UploadSessionState,
} from './types';
export { FileVersionId, GRANT_ACCESS, UPLOAD_SESSION_STATES } from './types';
export { createFilesService, DOWNLOAD_RATE_RULE } from './service/files-service';
export type {
  DownloadPlan,
  FilePage,
  FilesService,
  FilesServiceDeps,
} from './service/files-service';
export { createFolderService } from './service/folder-service';
export type { FolderService, FolderServiceDeps } from './service/folder-service';
export { createFilesPort } from './service/files-port';
export type { GrantView } from './service/view';
export { createFilesRoutes } from './http/routes';
export type {
  FilesRouteDeps,
  FilesRoutes,
  IdempotencyKit,
  RouteContext,
  RouteHandler,
} from './http/routes';
export { contentDisposition, parseRange } from './http/download-headers';
/** Fakes for tests/dev only — never wire in production. */
export { createInMemoryFilesRepositories } from './testing/memory';
export type { InMemoryFilesRepositories } from './testing/memory';
export { createInMemoryIdempotencyStore } from './testing/idempotency';
/** UI (client components). */
export { FilesPage } from './ui/FilesPage';
export type { FilesPageProps } from './ui/FilesPage';
export { FilesScreen } from './ui/FilesScreen';
/** Added by the frontend integration (spec §6): the one attachment component family and its upload box. */
export {
  AttachmentField,
  AttachmentList,
  AttachmentSaveFirst,
  DraftAttachmentField,
  FilePickerDialog,
} from './ui/attachments';
export type { AttachmentGateway, AttachmentTargetRef, DraftAttachment } from './ui/attachments';
export { UploadBox } from './ui/UploadBox';
export { createFilesApi } from './ui/api';
export type { FilesApi } from './ui/api';
export { createFilesT } from './ui/messages';
export { en as filesMessagesEn, my as filesMessagesMy } from './ui/messages';
/** Navigation the module needs (Member 1 merges these into the global navigation). */
export const FILES_NAV_ITEMS = [{ href: '/files', labelKey: 'files.title' }] as const;
