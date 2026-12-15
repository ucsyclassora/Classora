import { z } from 'zod';
import {
  appError,
  err,
  ok,
  type AppError,
  type AuditService,
  type AuthContext,
  type AuthorizationService,
  type Result,
} from '@/shared/contracts';
import {
  createSigner,
  randomBytes,
  randomUuid,
  timingSafeEqualStrings,
  toBase64Url,
  type SecretBox,
  type Signer,
} from '../crypto';
import { driveNotConfigured } from '../errors';
import type { Clock, DriveConnectionRecord, DriveConnectionStore, DriveStatusDto } from '../types';
import { validateGrantedScopes, type GoogleOAuthClient } from './client';

export const OAUTH_STATE_COOKIE = '__Host-classora-drive-oauth';
const STATE_TTL_SECONDS = 10 * 60;

const StatePayload = z.object({ s: z.string(), v: z.string(), u: z.string(), e: z.number() });

export interface OAuthStateCookie {
  readonly name: typeof OAUTH_STATE_COOKIE;
  readonly value: string;
  readonly maxAgeSeconds: number;
}

/** Safe, fixed vocabulary for the callback redirect (never provider text). */
export const DRIVE_CALLBACK_ERRORS = [
  'denied',
  'state',
  'scope',
  'exchange',
  'no_refresh_token',
  'folder',
  'unavailable',
] as const;
export type DriveCallbackError = (typeof DRIVE_CALLBACK_ERRORS)[number];

export interface DriveConnectionService {
  status(ctx: AuthContext): Promise<Result<DriveStatusDto, AppError>>;
  start(
    ctx: AuthContext,
  ): Promise<Result<{ authorizationUrl: string; cookie: OAuthStateCookie }, AppError>>;
  callback(
    ctx: AuthContext,
    query: { code?: string | undefined; state?: string | undefined; error?: string | undefined },
    cookieValue: string | undefined,
  ): Promise<Result<DriveStatusDto, { error: AppError; reason: DriveCallbackError }>>;
  disconnect(ctx: AuthContext): Promise<Result<DriveStatusDto, AppError>>;
}

export interface DriveConnectionDeps {
  authz: Pick<AuthorizationService, 'requirePermission'>;
  oauth: GoogleOAuthClient;
  store: DriveConnectionStore;
  vault: SecretBox;
  signer: Signer;
  audit: AuditService;
  rootFolderId: string;
  clock?: Clock;
  newId?: () => string;
}

export async function createDriveStateSigner(keyMaterial: string): Promise<Signer> {
  return createSigner(keyMaterial, 'drive-oauth-state');
}

/** Used when Google OAuth is unconfigured: status reports `disabled`; everything else fails closed. */
export function createDisabledConnectionService(
  authz: Pick<AuthorizationService, 'requirePermission'>,
): DriveConnectionService {
  const gate = (ctx: AuthContext): Result<void, AppError> =>
    authz.requirePermission(ctx, 'drive.manage_connection');
  const disabled: DriveStatusDto = {
    configuration: 'disabled',
    connection: 'none',
    accountLabel: null,
    connectedAt: null,
  };
  return {
    status: (ctx) => {
      const g = gate(ctx);
      return Promise.resolve(g.ok ? ok(disabled) : g);
    },
    start: (ctx) => {
      const g = gate(ctx);
      return Promise.resolve(g.ok ? err(driveNotConfigured()) : g);
    },
    callback: (ctx) => {
      const g = gate(ctx);
      return Promise.resolve(
        err({ error: g.ok ? driveNotConfigured() : g.error, reason: 'unavailable' as const }),
      );
    },
    disconnect: (ctx) => {
      const g = gate(ctx);
      return Promise.resolve(g.ok ? err(driveNotConfigured()) : g);
    },
  };
}

export function createDriveConnectionService(deps: DriveConnectionDeps): DriveConnectionService {
  const clock = deps.clock ?? (() => new Date());
  const newId = deps.newId ?? randomUuid;
  const gate = (ctx: AuthContext): Result<void, AppError> =>
    deps.authz.requirePermission(ctx, 'drive.manage_connection');

  const toDto = (c: DriveConnectionRecord | null): DriveStatusDto =>
    c === null
      ? { configuration: 'configured', connection: 'none', accountLabel: null, connectedAt: null }
      : {
          configuration: 'configured',
          connection: c.status,
          accountLabel: c.accountLabel,
          connectedAt: c.connectedAt,
        };

  const fail = (reason: DriveCallbackError, error: AppError) => err({ error, reason });

  return {
    async status(ctx) {
      const g = gate(ctx);
      if (!g.ok) return g;
      return ok(toDto(await deps.store.getActive()));
    },

    async start(ctx) {
      const g = gate(ctx);
      if (!g.ok) return g;
      const state = toBase64Url(randomBytes(24));
      const verifier = toBase64Url(randomBytes(48));
      const challenge = toBase64Url(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
      );
      const exp = Math.floor(clock().getTime() / 1000) + STATE_TTL_SECONDS;
      const cookieValue = await deps.signer.sign(
        JSON.stringify({ s: state, v: verifier, u: ctx.userId, e: exp }),
      );
      return ok({
        authorizationUrl: deps.oauth.buildAuthorizationUrl({ state, codeChallenge: challenge }),
        cookie: { name: OAUTH_STATE_COOKIE, value: cookieValue, maxAgeSeconds: STATE_TTL_SECONDS },
      });
    },

    async callback(ctx, query, cookieValue) {
      const g = gate(ctx);
      if (!g.ok) return fail('state', g.error);
      if (query.error !== undefined)
        return fail('denied', appError('FORBIDDEN', 'drive.consent_denied'));
      if (query.code === undefined || query.state === undefined || cookieValue === undefined) {
        return fail('state', appError('VALIDATION_FAILED', 'validation.failed'));
      }
      const payloadText = await deps.signer.verify(cookieValue);
      let payload: z.infer<typeof StatePayload> | null = null;
      if (payloadText !== null) {
        try {
          const parsed = StatePayload.safeParse(JSON.parse(payloadText));
          payload = parsed.success ? parsed.data : null;
        } catch {
          payload = null;
        }
      }
      const nowSec = Math.floor(clock().getTime() / 1000);
      if (
        payload === null ||
        payload.e < nowSec ||
        payload.u !== ctx.userId ||
        !timingSafeEqualStrings(payload.s, query.state)
      ) {
        return fail('state', appError('VALIDATION_FAILED', 'validation.failed'));
      }

      const exchanged = await deps.oauth.exchangeCode({
        code: query.code,
        codeVerifier: payload.v,
      });
      if (!exchanged.ok)
        return fail(
          exchanged.error.code === 'SERVICE_UNAVAILABLE' ? 'unavailable' : 'exchange',
          exchanged.error,
        );
      const grant = exchanged.value;
      const scopes = validateGrantedScopes(grant.scopes);
      if (!scopes.ok) {
        // Do not keep a token with unexpected scope: revoke it immediately.
        await deps.oauth.revoke(grant.refreshToken ?? grant.accessToken);
        return fail('scope', scopes.error);
      }
      if (grant.refreshToken === null) {
        await deps.oauth.revoke(grant.accessToken);
        return fail('no_refresh_token', appError('UPSTREAM_ERROR', 'drive.reauth_required'));
      }
      const folder = await deps.oauth.checkRootFolder(grant.accessToken, deps.rootFolderId);
      if (!folder.ok) {
        await deps.oauth.revoke(grant.refreshToken);
        return fail('folder', folder.error);
      }
      const label = await deps.oauth.describeAccount(grant.accessToken);

      const record: DriveConnectionRecord = {
        id: newId(),
        provider: 'google_drive',
        accountLabel: label.ok ? label.value : 'Google Drive',
        rootFolderDriveId: deps.rootFolderId,
        scopes: grant.scopes,
        refreshTokenCiphertext: await deps.vault.encrypt(grant.refreshToken),
        keyId: deps.vault.keyId,
        status: 'active',
        connectedBy: ctx.userId,
        connectedAt: clock().toISOString(),
        revokedAt: null,
      };
      await deps.store.saveActive(record);
      await deps.audit.record(ctx, {
        action: 'drive.connected',
        targetType: 'drive_connection',
        targetId: record.id,
        metadata: { scopes: [...record.scopes] },
      });
      return ok(toDto(record));
    },

    async disconnect(ctx) {
      const g = gate(ctx);
      if (!g.ok) return g;
      const active = await deps.store.getActive();
      if (active === null) return ok(toDto(null));
      try {
        const token = await deps.vault.decrypt(active.refreshTokenCiphertext);
        await deps.oauth.revoke(token);
      } catch {
        // Undecryptable ciphertext: nothing usable to revoke remotely; still mark the connection revoked.
      }
      await deps.store.setStatus(active.id, 'revoked', clock().toISOString());
      await deps.audit.record(ctx, {
        action: 'drive.disconnected',
        targetType: 'drive_connection',
        targetId: active.id,
      });
      return ok(toDto(null));
    },
  };
}

/** Exposed for tests/consumers that need a PKCE challenge for a verifier. */
export const pkceChallenge = async (verifier: string): Promise<string> =>
  toBase64Url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  );
