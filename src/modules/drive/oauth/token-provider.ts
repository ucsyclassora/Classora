import { err, ok, type AuditService } from '@/shared/contracts';
import { driveNotConnected, driveReauthRequired } from '../errors';
import type { AccessTokenProvider } from '../gateway/google';
import type { SecretBox } from '../crypto';
import type { Clock, DriveConnectionStore } from '../types';
import type { GoogleOAuthClient } from './client';

/** Refresh slightly early so a token never expires mid-request. */
const SKEW_MS = 60 * 1000;

/**
 * Access-token provider backed by the encrypted refresh token. The refresh token is decrypted only inside
 * this function, used once per refresh and never returned or logged. `invalid_grant` (revoked/expired
 * consent) flips the connection to `error` and is audited; transient failures do not.
 */
export function createTokenProvider(deps: {
  store: DriveConnectionStore;
  vault: SecretBox;
  oauth: GoogleOAuthClient;
  audit: AuditService;
  clock?: Clock;
}): AccessTokenProvider {
  const clock = deps.clock ?? (() => new Date());
  let cached: { token: string; expiresAtMs: number } | null = null;
  let inflight: ReturnType<AccessTokenProvider['getAccessToken']> | null = null;

  async function refresh(): ReturnType<AccessTokenProvider['getAccessToken']> {
    const connection = await deps.store.getActive();
    if (connection === null || connection.status !== 'active') return err(driveNotConnected());
    let refreshToken: string;
    try {
      refreshToken = await deps.vault.decrypt(connection.refreshTokenCiphertext);
    } catch {
      // Wrong/rotated key or corrupted ciphertext: treat as needing reconnection, never expose why.
      await deps.store.setStatus(connection.id, 'error', clock().toISOString());
      return err(driveReauthRequired());
    }
    const result = await deps.oauth.refreshAccessToken(refreshToken);
    if (!result.ok) {
      if (result.error.kind === 'invalid_grant') {
        await deps.store.setStatus(connection.id, 'error', clock().toISOString());
        await deps.audit.record('system', {
          action: 'drive.token_refresh_failed',
          targetType: 'drive_connection',
          targetId: connection.id,
          outcome: 'failed',
          reason: 'invalid_grant',
        });
        cached = null;
        return err(driveReauthRequired());
      }
      return err({ code: 'SERVICE_UNAVAILABLE', message: 'drive.unavailable' });
    }
    cached = {
      token: result.value.accessToken,
      expiresAtMs: clock().getTime() + result.value.expiresInSeconds * 1000 - SKEW_MS,
    };
    return ok(result.value.accessToken);
  }

  return {
    async getAccessToken() {
      if (cached !== null && cached.expiresAtMs > clock().getTime()) return ok(cached.token);
      // Coalesce concurrent refreshes into one network call.
      inflight ??= refresh().finally(() => {
        inflight = null;
      });
      return inflight;
    },
    invalidate() {
      cached = null;
    },
  };
}
