/**
 * Public surface of the `archive` module (Member 4). Isomorphic and free of environment reads. Real adapters
 * (Supabase persistence, database export, scratch restore, permanent deletion) are NOT implemented — they are
 * blocked on schema lock and decisions D-009 / D-010 / D-033; the ports and in-memory fakes make the workflow
 * and every guard testable today.
 */
export { ARCHIVE_RUN_STATES } from './types';
export type {
  ArchiveRetention,
  ArchiveRun,
  ArchiveRunState,
  ArchiveRunView,
  BackupRun,
  BackupVerification,
  CheckResult,
  DeletionApproval,
  DeletionState,
  RestoreTest,
} from './types';
export { ARCHIVE_TRANSITIONS, canTransitionRun } from './domain/states';
export {
  DEFAULT_RETENTION_POLICY,
  addCalendarMonthsUtc,
  computeRetentionWindow,
  isRetentionElapsed,
} from './domain/retention';
export type { RetentionPolicy } from './domain/retention';
export { buildManifest, manifestSha256 } from './domain/manifest';
export type { BackupManifest, ManifestEntry } from './domain/manifest';
export { evaluateVerification } from './domain/verification';
export { evaluateRestore } from './domain/restore';
export type { RestoreEvidence } from './domain/restore';
export { confirmationMatches, confirmationPhrase } from './domain/deletion';
export type {
  ArchiveRepository,
  BackupSource,
  DatabaseExporter,
  DeletionExecutor,
  RestoreExecutor,
  SourceFileRef,
} from './ports';
export { createArchiveService } from './service';
export type { ArchiveService, ArchiveServiceDeps, DeletionView, SensitiveInput } from './service';
export { createArchiveRoutes } from './http/routes';
export type {
  ArchiveIdempotencyKit,
  ArchiveRouteDeps,
  ArchiveRoutes,
  RouteContext,
  RouteHandler,
} from './http/routes';
/** Fakes for tests/dev only — never wire in production. */
export {
  createFakeArchiveWorld,
  createInMemoryArchiveRepository,
  goodEvidence,
} from './testing/memory';
export type { FakeArchiveWorld, InMemoryArchiveRepository } from './testing/memory';
/** UI (client components). */
export { ArchivePage } from './ui/ArchivePage';
export type { ArchivePageProps } from './ui/ArchivePage';
export { ArchiveScreen } from './ui/ArchiveScreen';
export { en as archiveMessagesEn, my as archiveMessagesMy } from './ui/messages';
/** Navigation the module needs (Senior Admin / Owner; Member 1 merges into the global navigation). */
export const ARCHIVE_NAV_ITEMS = [{ href: '/archive', labelKey: 'archive.title' }] as const;
/** Pure helpers used by the server composition (`@/modules/archive-server`). */
export { createArchiveJobHandlers, EXPIRE_APPROVALS_JOB, SWEEP_RETENTION_JOB } from './jobs';
export { archiveAcademicYear } from './year-archive';
export type { YearArchiveDeps } from './year-archive';
export {
  createDeletionExecutor,
  storageUnavailable,
  unavailableExporter,
  unavailableRestorer,
} from './adapters/unavailable';
