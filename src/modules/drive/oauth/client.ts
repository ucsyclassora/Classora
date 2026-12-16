import { z } from 'zod';
import { appError, err, ok, type AppError, type Result } from '@/shared/contracts';
import { DRIVE_MESSAGES } from '../errors';
import { DRIVE_ALLOWED_SCOPES, DRIVE_REQUIRED_SCOPE } from '../types';
import type { FetchLike } from '../gateway/google';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const ABOUT_URL = 'https://www.googleapis.com/drive/v3/about?fields=user(displayName)';
const FILE_URL = 'https://www.googleapis.com/drive/v3/files';

export interface GoogleOAuthConfig {
  readonly clientId: string;
  /** Server-only secret. Never logged, never returned. */
  readonly clientSecret: string;
  readonly redirectUri: string;
}

export interface TokenGrant {
  readonly accessToken: string;
  readonly expiresInSeconds: number;
  readonly refreshToken: string | null;
  readonly scopes: readonly string[];
}

export type RefreshFailure = 'invalid_grant' | 'transient';

const TokenResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
  token_type: z.string().optional(),
});

const reauth = (): AppError => appError('UPSTREAM_ERROR', DRIVE_MESSAGES.reauthRequired);
const unavailable = (): AppError => appError('SERVICE_UNAVAILABLE', DRIVE_MESSAGES.unavailable);

/** Granted scopes must include the required one and nothing broader than the allow-list. */
export function validateGrantedScopes(scopes: readonly string[]): Result<void, AppError> {
  const ok_ =
    scopes.includes(DRIVE_REQUIRED_SCOPE) && scopes.every((s) => DRIVE_ALLOWED_SCOPES.includes(s));
  return ok_ ? ok(undefined) : err(appError('FORBIDDEN', 'drive.scope_not_allowed'));
}

export interface GoogleOAuthClient {
  buildAuthorizationUrl(args: { state: string; codeChallenge: string }): string;
  exchangeCode(args: { code: string; codeVerifier: string }): Promise<Result<TokenGrant, AppError>>;
  refreshAccessToken(refreshToken: string): Promise<Result<TokenGrant, { kind: RefreshFailure }>>;
  revoke(token: string): Promise<Result<void, AppError>>;
  /** Display name of the connected Google account (no email is stored). */
  describeAccount(accessToken: string): Promise<Result<string, AppError>>;
  /** Confirms the configured root folder is reachable with the granted token. */
  checkRootFolder(accessToken: string, rootFolderId: string): Promise<Result<void, AppError>>;
}

export function createGoogleOAuthClient(deps: {
  config: GoogleOAuthConfig;
  fetch: FetchLike;
}): GoogleOAuthClient {
  const { config } = deps;

  async function tokenCall(body: URLSearchParams): Promise<{ status: number; json: unknown }> {
    const res = await deps.fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    return { status: res.status, json };
  }

  const toGrant = (json: unknown): TokenGrant | null => {
    const p = TokenResponse.safeParse(json);
    if (!p.success) return null;
    return {
      accessToken: p.data.access_token,
      expiresInSeconds: p.data.expires_in,
      refreshToken: p.data.refresh_token ?? null,
      scopes: (p.data.scope ?? '').split(' ').filter((s) => s !== ''),
    };
  };

  return {
    buildAuthorizationUrl({ state, codeChallenge }) {
      const u = new URL(AUTH_URL);
      u.searchParams.set('client_id', config.clientId);
      u.searchParams.set('redirect_uri', config.redirectUri);
      u.searchParams.set('response_type', 'code');
      u.searchParams.set('scope', DRIVE_REQUIRED_SCOPE);
      // offline + consent => Google issues a refresh token; PKCE binds the code to this browser session.
      u.searchParams.set('access_type', 'offline');
      u.searchParams.set('prompt', 'consent');
      u.searchParams.set('include_granted_scopes', 'false');
      u.searchParams.set('state', state);
      u.searchParams.set('code_challenge', codeChallenge);
      u.searchParams.set('code_challenge_method', 'S256');
      return u.toString();
    },

    async exchangeCode({ code, codeVerifier }) {
      try {
        const r = await tokenCall(
          new URLSearchParams({
            grant_type: 'authorization_code',
            code,
            code_verifier: codeVerifier,
            client_id: config.clientId,
            client_secret: config.clientSecret,
            redirect_uri: config.redirectUri,
          }),
        );
        if (r.status >= 500) return err(unavailable());
        if (r.status !== 200) return err(reauth());
        const grant = toGrant(r.json);
        return grant === null ? err(reauth()) : ok(grant);
      } catch {
        return err(unavailable());
      }
    },

    async refreshAccessToken(refreshToken) {
      try {
        const r = await tokenCall(
          new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
            client_id: config.clientId,
            client_secret: config.clientSecret,
          }),
        );
        if (r.status >= 500 || r.status === 429) return err({ kind: 'transient' as const });
        if (r.status !== 200) return err({ kind: 'invalid_grant' as const });
        const grant = toGrant(r.json);
        return grant === null ? err({ kind: 'transient' as const }) : ok(grant);
      } catch {
        return err({ kind: 'transient' as const });
      }
    },

    async revoke(token) {
      try {
        const res = await deps.fetch(REVOKE_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token }).toString(),
        });
        // 400 = already revoked/expired: the goal (no usable token) is met.
        return res.ok || res.status === 400 ? ok(undefined) : err(unavailable());
      } catch {
        return err(unavailable());
      }
    },

    async describeAccount(accessToken) {
      try {
        const res = await deps.fetch(ABOUT_URL, {
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!res.ok) return err(res.status >= 500 ? unavailable() : reauth());
        const body = (await res.json()) as { user?: { displayName?: unknown } };
        const name = body.user?.displayName;
        return ok(
          typeof name === 'string' && name.trim() !== ''
            ? name.trim().slice(0, 80)
            : 'Google Drive',
        );
      } catch {
        return err(unavailable());
      }
    },

    async checkRootFolder(accessToken, rootFolderId) {
      try {
        const res = await deps.fetch(
          `${FILE_URL}/${encodeURIComponent(rootFolderId)}?fields=id,mimeType,trashed`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
        if (!res.ok) return err(appError('UPSTREAM_ERROR', DRIVE_MESSAGES.objectMissing));
        const body = (await res.json()) as { mimeType?: unknown; trashed?: unknown };
        const isFolder =
          body.mimeType === 'application/vnd.google-apps.folder' && body.trashed !== true;
        return isFolder
          ? ok(undefined)
          : err(appError('UPSTREAM_ERROR', DRIVE_MESSAGES.objectMissing));
      } catch {
        return err(unavailable());
      }
    },
  };
}
