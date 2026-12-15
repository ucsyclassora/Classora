import 'server-only';
import { randomUUID } from 'node:crypto';
import type { FileReferenceResolver, FilesPort, UserId } from '@/shared/contracts';
import { getAuthorizationService } from '@/platform/authz/server';
import { getAuditService } from '@/platform/audit/server';
import { getServerEnv } from '@/platform/config/server';
import { parseIdempotencyKey, runIdempotent } from '@/platform/idempotency';
import { createSupabaseIdempotencyStore } from '@/platform/idempotency/server';
import type { JobHandler } from '@/platform/jobs';
import { createInMemoryRateLimiter, type RateLimiter } from '@/platform/rate-limit';
import { createServerSupabaseClient } from '@/platform/supabase/server';
import { getClassroomPort } from '@/modules/classroom';
import { createSecretBox, type SecretBox } from '@/modules/drive';
import { getDriveGateway } from '@/modules/drive-server';
import {
  createFilesPort,
  createFilesRoutes,
  createFilesService,
  createFolderService,
  type FilesRepositories,
  type FilesRoutes,
  type FilesService,
  type FolderService,
  type RouteHandler,
} from '@/modules/files';
import { createFilesServerOps } from './adapters/ops-files';
import { createSupabaseFilesRepositories } from './adapters/supabase-files-repositories';

declare global {
  var __classoraFilesRateLimiter: RateLimiter | undefined;
  var __classoraFilesVault: Promise<SecretBox> | undefined;
  var __classoraFileReferences: Map<string, FileReferenceResolver> | undefined;
}

/** Process singleton: a per-request limiter would reset on every call (in-memory, per instance — documented platform limit). */
const rateLimiter = (): RateLimiter =>
  (globalThis.__classoraFilesRateLimiter ??= createInMemoryRateLimiter());

/**
 * Encrypts upload-session URIs at rest. Uses GOOGLE_TOKEN_ENCRYPTION_KEY; when Google is not configured the Drive gateway is
 * disabled, no session can exist, and a per-process random key is enough (nothing is ever persisted under it).
 */
const vault = (): Promise<SecretBox> =>
  (globalThis.__classoraFilesVault ??= createSecretBox(
    getServerEnv().GOOGLE_TOKEN_ENCRYPTION_KEY ?? `${randomUUID()}${randomUUID()}`,
  ));

const referenceRegistry = (): Map<string, FileReferenceResolver> =>
  (globalThis.__classoraFileReferences ??= new Map<string, FileReferenceResolver>());

/**
 * Consumers (chat attachments, learning, notes) register how a file becomes readable through them, so `files` never
 * imports them (IR-9). Idempotent per `referenceType`; safe to call on every request from the consumer's composition root.
 */
export function registerFileReferenceResolver(resolver: FileReferenceResolver): void {
  referenceRegistry().set(resolver.referenceType, resolver);
}

interface Built {
  readonly repos: FilesRepositories;
  readonly files: FilesService;
  readonly folders: FolderService;
  readonly port: FilesPort;
}

/** Per-request composition root: lists use the caller's user-scoped client (RLS); lookups and writes go through ops.files_*. */
async function build(): Promise<Built> {
  const ops = createFilesServerOps();
  const repos = createSupabaseFilesRepositories(await createServerSupabaseClient(), ops);
  const authz = await getAuthorizationService();
  const classroom = await getClassroomPort();
  const audit = getAuditService();
  const directory = { getAccountStatus: (userId: UserId) => ops.getAccountStatus(userId) };
  const references = [...referenceRegistry().values()];
  const files = createFilesService({
    repos,
    // Disabled (fails closed) unless every GOOGLE_* variable is set; see @/modules/drive-server.
    drive: await getDriveGateway(),
    vault: await vault(),
    classroom,
    authz,
    audit,
    directory,
    references,
    rateLimiter: rateLimiter(),
    seams: { now: () => new Date(), newId: () => randomUUID() },
  });
  const folders = createFolderService({
    repos,
    classroom,
    authz,
    access: files.access,
    audit,
    directory,
    seams: { now: () => new Date(), newId: () => randomUUID() },
  });
  const port = createFilesPort({
    repos,
    service: files,
    assertYearWritable: (yearId) => authz.assertYearWritable(yearId),
  });
  return { repos, files, folders, port };
}

export async function getFilesService(): Promise<FilesService> {
  return (await build()).files;
}

/** Cross-part integration point: chat / learning / notes attach and read files only through this port. */
export async function getFilesPort(): Promise<FilesPort> {
  return (await build()).port;
}

/** Resolver for the mounted `/api/v1/files|folders` routes. */
export async function getFilesRoutes(): Promise<FilesRoutes> {
  const { files, folders } = await build();
  const authz = await getAuthorizationService();
  return createFilesRoutes({
    authenticate: (request) => authz.getContext(request),
    files,
    folders,
    idempotency: {
      parseKey: parseIdempotencyKey,
      run: runIdempotent,
      store: createSupabaseIdempotencyStore(),
    },
  });
}

/** Job handlers for the merge owner to register (`jobType` -> handler). Does not touch the job registry route. */
export async function getFilesJobHandlers(): Promise<Record<string, JobHandler>> {
  const { files } = await build();
  return {
    'files.expire_stale_uploads': async () => {
      await files.expireStaleUploads(200);
    },
  };
}

/** Lazy route handler: composes per request (user-scoped Supabase client), so route files stay one line each. */
export const filesRoute =
  (name: keyof FilesRoutes): RouteHandler =>
  async (request, context) =>
    (await getFilesRoutes())[name](request, context);
