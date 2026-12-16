import { z } from 'zod';
import {
  appError,
  err,
  ok,
  type AppError,
  type AuditService,
  type AuthContext,
  type PersonalDriveStatus,
  type Result,
} from '@/shared/contracts';
import {
  createSigner,
  randomBytes,
  timingSafeEqualStrings,
  toBase64Url,
  type SecretBox,
  type Signer,
} from '../crypto';
import { driveNotConfigured } from '../errors';
import type { Clock, PersonalDriveRecord, PersonalDriveStore } from '../types';
import { validateGrantedScopes, type GoogleOAuthClient } from './client';
import type { DriveCallbackError } from './connection-service';

/** Separate cookie + signer purpose from the Owner flow, so a cookie of one flow can never complete the other. */
export const PERSONAL_STATE_COOKIE = '__Host-classora-pdrive-oauth';
/** `~` is not in the base64url alphabet, so the shared callback can tell the two flows apart from `state` alone. */
export const PERSONAL_STATE_PREFIX = 'p~';
const STATE_TTL_SECONDS = 10 * 60;

const StatePayload = z.object({ s: z.string(), v: z.string(), u: z.string(), e: z.number() });
const Email = z.string().email();

export interface PersonalStateCookie {
  readonly name: typeof PERSONAL_STATE_COOKIE;
  readonly value: string;
  readonly maxAgeSeconds: number;
}

export interface PersonalDriveService {
  status(ctx: AuthContext): Promise<Result<PersonalDriveStatus, AppError>>;
  start(
    ctx: AuthContext,
  ): Promise<Result<{ authorizationUrl: string; cookie: PersonalStateCookie }, AppError>>;
  callback(
    ctx: AuthContext,
    query: { code?: string | undefined; state?: string | undefined; error?: string | undefined },
    cookieValue: string | undefined,
  ): Promise<Result<PersonalDriveStatus, { error: AppError; reason: DriveCallbackError }>>;
  disconnect(ctx: AuthContext): Promise<Result<PersonalDriveStatus, AppError>>;
}

export async function createPersonalDriveStateSigner(keyMaterial: string): Promise<Signer> {
  return createSigner(keyMaterial, 'drive-personal-oauth-state');
}

const approved = (ctx: AuthContext): Result<void, AppError> =>
  ctx.accountStatus === 'approved'
    ? ok(undefined)
    : err(appError('ACCOUNT_PENDING', 'auth.account_not_approved'));

const notConnected = (oauthConfigured: boolean): PersonalDriveStatus => ({
  state: 'not_connected',
  googleEmail: null,
  connectedAt: null,
  oauthConfigured,
});

const toStatus = (r: PersonalDriveRecord | null): PersonalDriveStatus => {
  // `revoked` = the person disconnected: from their point of view there is no connection.
  if (r === null || r.status === 'revoked') return notConnected(true);
  const email = Email.safeParse(r.accountLabel);
  return {
    state: r.status,
    googleEmail: email.success ? email.data : null,
    connectedAt: r.connectedAt,
    oauthConfigured: true,
  };
};

/** Google OAuth unconfigured: nothing can be connected, but a stored token can still be wiped locally. */
export function createDisabledPersonalDriveService(deps: {
  store?: PersonalDriveStore;
  audit?: AuditService;
  clock?: Clock;
}): PersonalDriveService {
  const clock = deps.clock ?? (() => new Date());
  return {
    status: (ctx) => {
      const a = approved(ctx);
      return Promise.resolve(a.ok ? ok(notConnected(false)) : a);
    },
    start: (ctx) => {
      const a = approved(ctx);
      return Promise.resolve(a.ok ? err(driveNotConfigured()) : a);
    },
    callback: (ctx) => {
      const a = approved(ctx);
      return Promise.resolve(
        err({ error: a.ok ? driveNotConfigured() : a.error, reason: 'unavailable' as const }),
      );
    },
    async disconnect(ctx) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const existing = deps.store === undefined ? null : await deps.store.get(ctx.userId);
      if (deps.store !== undefined && existing !== null && existing.status !== 'revoked') {
        await deps.store.setStatus(ctx.userId, 'revoked', clock().toISOString());
        await deps.audit?.record(ctx, {
          action: 'drive.disconnected',
          targetType: 'personal_drive_connection',
          targetId: ctx.userId,
        });
      }
      return ok(notConnected(false));
    },
  };
}

export function createPersonalDriveService(deps: {
  oauth: GoogleOAuthClient;
  store: PersonalDriveStore;
  vault: SecretBox;
  signer: Signer;
  audit: AuditService;
  clock?: Clock;
}): PersonalDriveService {
  const clock = deps.clock ?? (() => new Date());
  const fail = (reason: DriveCallbackError, error: AppError) => err({ error, reason });

  /** Best effort: the old refresh token is replaced/removed, so revoke it at Google too. */
  async function revokeStored(record: PersonalDriveRecord | null): Promise<void> {
    if (record === null || record.refreshTokenCiphertext === null) return;
    try {
      await deps.oauth.revoke(await deps.vault.decrypt(record.refreshTokenCiphertext));
    } catch {
      // Undecryptable ciphertext: nothing usable to revoke remotely.
    }
  }

  return {
    async status(ctx) {
      const a = approved(ctx);
      if (!a.ok) return a;
      return ok(toStatus(await deps.store.get(ctx.userId)));
    },

    async start(ctx) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const state = `${PERSONAL_STATE_PREFIX}${toBase64Url(randomBytes(24))}`;
      const verifier = toBase64Url(randomBytes(48));
      const challenge = toBase64Url(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
      );
      const exp = Math.floor(clock().getTime() / 1000) + STATE_TTL_SECONDS;
      const value = await deps.signer.sign(
        JSON.stringify({ s: state, v: verifier, u: ctx.userId, e: exp }),
      );
      return ok({
        authorizationUrl: deps.oauth.buildAuthorizationUrl({ state, codeChallenge: challenge }),
        cookie: { name: PERSONAL_STATE_COOKIE, value, maxAgeSeconds: STATE_TTL_SECONDS },
      });
    },

    async callback(ctx, query, cookieValue) {
      const a = approved(ctx);
      if (!a.ok) return fail('state', a.error);
      if (query.error !== undefined)
        return fail('denied', appError('FORBIDDEN', 'drive.consent_denied'));
      if (query.code === undefined || query.state === undefined || cookieValue === undefined) {
        return fail('state', appError('VALIDATION_FAILED', 'validation.failed'));
      }
      const text = await deps.signer.verify(cookieValue);
      let payload: z.infer<typeof StatePayload> | null = null;
      if (text !== null) {
        try {
          const parsed = StatePayload.safeParse(JSON.parse(text));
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
      if (!exchanged.ok) {
        return fail(
          exchanged.error.code === 'SERVICE_UNAVAILABLE' ? 'unavailable' : 'exchange',
          exchanged.error,
        );
      }
      const grant = exchanged.value;
      const scopes = validateGrantedScopes(grant.scopes);
      if (!scopes.ok) {
        await deps.oauth.revoke(grant.refreshToken ?? grant.accessToken);
        return fail('scope', scopes.error);
      }
      if (grant.refreshToken === null) {
        await deps.oauth.revoke(grant.accessToken);
        return fail('no_refresh_token', appError('UPSTREAM_ERROR', 'drive.reauth_required'));
      }
      const label = await deps.oauth.describeAccount(grant.accessToken);
      const previous = await deps.store.get(ctx.userId);
      const record: PersonalDriveRecord = {
        userId: ctx.userId,
        accountLabel: label.ok ? label.value : 'Google Drive',
        rootFolderDriveId: null,
        scopes: grant.scopes,
        refreshTokenCiphertext: await deps.vault.encrypt(grant.refreshToken),
        keyId: deps.vault.keyId,
        status: 'active',
        connectedAt: clock().toISOString(),
        revokedAt: null,
      };
      await deps.store.save(record);
      await revokeStored(previous);
      await deps.audit.record(ctx, {
        action: 'drive.connected',
        targetType: 'personal_drive_connection',
        targetId: ctx.userId,
        metadata: { scopes: [...record.scopes] },
      });
      return ok(toStatus(record));
    },

    async disconnect(ctx) {
      const a = approved(ctx);
      if (!a.ok) return a;
      const existing = await deps.store.get(ctx.userId);
      if (existing === null || existing.status === 'revoked') return ok(notConnected(true));
      await revokeStored(existing);
      await deps.store.setStatus(ctx.userId, 'revoked', clock().toISOString());
      await deps.audit.record(ctx, {
        action: 'drive.disconnected',
        targetType: 'personal_drive_connection',
        targetId: ctx.userId,
      });
      return ok(notConnected(true));
    },
  };
}
