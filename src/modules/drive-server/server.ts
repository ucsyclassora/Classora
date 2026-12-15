import 'server-only';
import {
  createDisabledConnectionService,
  createDisabledDriveGateway,
  createDisabledPersonalDriveService,
  createDriveCallbackRoute,
  createDriveConnectionService,
  createDriveRoutes,
  createDriveStateSigner,
  createGoogleDriveGateway,
  createGoogleOAuthClient,
  createPersonalDriveService,
  createPersonalDriveRoutes,
  createPersonalDriveStateSigner,
  createSecretBox,
  createTokenProvider,
  type DriveGateway,
  type DriveRoutes,
  type PersonalDriveRoutes,
  type SecretBox,
} from '@/modules/drive';
import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';
import { decodeJwtPayload, lastAuthenticatedAt, requireRecentReauth } from '@/platform/authz';
import { getAuthorizationService } from '@/platform/authz/server';
import { getAuditService } from '@/platform/audit/server';
import { getPublicEnv } from '@/platform/config/public';
import { getServerEnv } from '@/platform/config/server';
import { parseQuery, withApi } from '@/platform/http';
import { createServerSupabaseClient } from '@/platform/supabase/server';
import { getClassroomPort } from '@/modules/classroom';
import {
  createSupabaseDriveConnectionStore,
  createSupabasePersonalDriveStore,
  getOwnerDriveSummary,
} from './adapters/ops-drive';
import { UploadOptionsQuery, resolveUploadOptions } from './upload-options';

declare global {
  var __classoraDriveGateway: Promise<DriveGateway> | undefined;
  var __classoraDriveVault: Promise<SecretBox> | undefined;
}

interface DriveRuntimeConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
  readonly rootFolderId: string;
  readonly encryptionKey: string;
  readonly appOrigin: string;
}

/**
 * Fully configured Google Drive, or null. `env.ts` already enforces all-or-nothing, but this re-checks every value so that
 * ANY empty `GOOGLE_*` keeps Drive disabled (fail closed) even if validation were ever relaxed.
 */
export function getDriveRuntimeConfig(): DriveRuntimeConfig | null {
  const env = getServerEnv();
  const {
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_REDIRECT_URI,
    GOOGLE_DRIVE_ROOT_FOLDER_ID,
    GOOGLE_TOKEN_ENCRYPTION_KEY,
  } = env;
  if (
    GOOGLE_CLIENT_ID === undefined ||
    GOOGLE_CLIENT_SECRET === undefined ||
    GOOGLE_REDIRECT_URI === undefined ||
    GOOGLE_DRIVE_ROOT_FOLDER_ID === undefined ||
    GOOGLE_TOKEN_ENCRYPTION_KEY === undefined
  ) {
    return null;
  }
  return {
    clientId: GOOGLE_CLIENT_ID,
    clientSecret: GOOGLE_CLIENT_SECRET,
    redirectUri: GOOGLE_REDIRECT_URI,
    rootFolderId: GOOGLE_DRIVE_ROOT_FOLDER_ID,
    encryptionKey: GOOGLE_TOKEN_ENCRYPTION_KEY,
    appOrigin: new URL(getPublicEnv().NEXT_PUBLIC_APP_URL).origin,
  };
}

const vault = (key: string): Promise<SecretBox> =>
  (globalThis.__classoraDriveVault ??= createSecretBox(key));
const oauthClient = (cfg: DriveRuntimeConfig) =>
  createGoogleOAuthClient({
    config: {
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
      redirectUri: cfg.redirectUri,
    },
    fetch: (input, init) => fetch(input, init),
  });

async function buildGateway(): Promise<DriveGateway> {
  const cfg = getDriveRuntimeConfig();
  if (cfg === null) return createDisabledDriveGateway();
  const tokens = createTokenProvider({
    store: createSupabaseDriveConnectionStore(),
    vault: await vault(cfg.encryptionKey),
    oauth: oauthClient(cfg),
    audit: getAuditService(),
  });
  return createGoogleDriveGateway({
    fetch: (input, init) => fetch(input, init),
    tokens,
    config: { rootFolderId: cfg.rootFolderId, appOrigin: cfg.appOrigin },
  });
}

/**
 * The Drive gateway of the platform (Owner) Drive. A process singleton so the access-token cache survives requests.
 * `disabled` (every call fails closed with SERVICE_UNAVAILABLE) unless all `GOOGLE_*` variables are set; with them set
 * but no active connection every call fails closed with the "not connected" error from the token provider.
 */
export function getDriveGateway(): Promise<DriveGateway> {
  const existing = globalThis.__classoraDriveGateway;
  if (existing !== undefined) return existing;
  const created = buildGateway();
  globalThis.__classoraDriveGateway = created;
  // A failed build (e.g. bad key material) must not stay cached forever.
  created.catch(() => {
    if (globalThis.__classoraDriveGateway === created)
      globalThis.__classoraDriveGateway = undefined;
  });
  return created;
}

/** Freshness of the last real authentication, read from the `amr` claim of a session the Auth server just verified. */
async function recentReauth(): Promise<Result<void, AppError>> {
  const supabase = await createServerSupabaseClient();
  const verified = await supabase.auth.getUser();
  if (verified.error !== null) return err(appError('REAUTH_REQUIRED', 'auth.reauth_required'));
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  const at = token === undefined ? null : lastAuthenticatedAt(decodeJwtPayload(token)?.amr);
  const fresh = requireRecentReauth(at);
  return fresh.ok ? ok(undefined) : fresh;
}

async function buildServices() {
  const authz = await getAuthorizationService();
  const audit = getAuditService();
  const authenticate = (request: Request) => authz.getContext(request);
  const ownerStore = createSupabaseDriveConnectionStore();
  const personalStore = createSupabasePersonalDriveStore();
  const cfg = getDriveRuntimeConfig();
  if (cfg === null) {
    return {
      authenticate,
      owner: createDisabledConnectionService(authz),
      personal: createDisabledPersonalDriveService({ store: personalStore, audit }),
    };
  }
  const box = await vault(cfg.encryptionKey);
  const oauth = oauthClient(cfg);
  return {
    authenticate,
    owner: createDriveConnectionService({
      authz,
      oauth,
      store: ownerStore,
      vault: box,
      signer: await createDriveStateSigner(cfg.encryptionKey),
      audit,
      rootFolderId: cfg.rootFolderId,
    }),
    personal: createPersonalDriveService({
      oauth,
      store: personalStore,
      vault: box,
      signer: await createPersonalDriveStateSigner(cfg.encryptionKey),
      audit,
    }),
  };
}

type DriveHandler = (request: Request) => Promise<Response>;
export type OwnerDriveRouteName = Exclude<keyof DriveRoutes, 'connectCallback'>;

/** `/api/v1/drive/{connect/start,disconnect,status}` (Owner / `drive.manage_connection`). */
export const driveRoute =
  (name: OwnerDriveRouteName): DriveHandler =>
  async (request) => {
    const s = await buildServices();
    return createDriveRoutes({
      authenticate: s.authenticate,
      service: s.owner,
      requireRecentReauth: recentReauth,
    })[name](request);
  };

/** `/api/v1/me/drive`, `/me/drive/connect/start`, `/me/drive/disconnect` (any approved account). */
export const personalDriveRoute =
  (name: keyof PersonalDriveRoutes): DriveHandler =>
  async (request) => {
    const s = await buildServices();
    return createPersonalDriveRoutes({ authenticate: s.authenticate, service: s.personal })[name](
      request,
    );
  };

/** `/api/v1/drive/connect/callback` — the single redirect URI for both the Owner and the personal flow. */
export const driveCallbackRoute: DriveHandler = async (request) => {
  const s = await buildServices();
  return createDriveCallbackRoute({
    authenticate: s.authenticate,
    owner: s.owner,
    personal: s.personal,
  })(request);
};

/** `/api/v1/files/upload-options` */
export const uploadOptionsRoute: DriveHandler = withApi(async ({ request }) => {
  const authz = await getAuthorizationService();
  const ctx = await authz.getContext(request);
  if (!ctx.ok) return ctx;
  const query = parseQuery(request.url, UploadOptionsQuery);
  if (!query.ok) return query;
  const configured = getDriveRuntimeConfig() !== null;
  const result = await resolveUploadOptions(ctx.value, query.value.purpose, {
    driveConfigured: configured,
    ownerDrive: () => getOwnerDriveSummary(),
    classroom: await getClassroomPort(),
    assertYearWritable: (yearId) => authz.assertYearWritable(yearId),
  });
  return result.ok ? { ok: true, value: { data: result.value } } : result;
});
