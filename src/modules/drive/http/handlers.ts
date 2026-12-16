import { appError, type AppError, type AuthContext, type Result } from '@/shared/contracts';
import { baseHeaders, jsonError, jsonOk, resolveRequestId, withApi } from '@/platform/http';
import { OAUTH_STATE_COOKIE, type DriveConnectionService } from '../oauth/connection-service';

export interface DriveRouteDeps {
  /** Resolves the server-side AuthContext (from `@/platform/authz/server`); never from client input. */
  authenticate(request: Request): Promise<Result<AuthContext, AppError>>;
  service: DriveConnectionService;
  /** Fresh re-authentication (<= 10 min) for connect/disconnect (RA). */
  requireRecentReauth(request: Request): Promise<Result<void, AppError>>;
}

export interface DriveRoutes {
  /** POST /api/v1/drive/connect/start */
  connectStart(request: Request): Promise<Response>;
  /** GET /api/v1/drive/connect/callback */
  connectCallback(request: Request): Promise<Response>;
  /** POST /api/v1/drive/disconnect */
  disconnect(request: Request): Promise<Response>;
  /** GET /api/v1/drive/status */
  status(request: Request): Promise<Response>;
}

const stateCookie = (value: string, maxAge: number): string =>
  `${OAUTH_STATE_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${String(maxAge)}`;

const readCookie = (request: Request, name: string): string | undefined => {
  const raw = request.headers.get('cookie');
  if (raw === null) return undefined;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return undefined;
};

/** F-10 route adapters. Thin: every decision lives in the connection service. */
export function createDriveRoutes(deps: DriveRouteDeps): DriveRoutes {
  return {
    async connectStart(request) {
      const requestId = resolveRequestId(request.headers);
      try {
        const ctx = await deps.authenticate(request);
        if (!ctx.ok) return jsonError(ctx.error, requestId);
        const reauth = await deps.requireRecentReauth(request);
        if (!reauth.ok) return jsonError(reauth.error, requestId);
        const started = await deps.service.start(ctx.value);
        if (!started.ok) return jsonError(started.error, requestId);
        const res = jsonOk({ authorizationUrl: started.value.authorizationUrl }, { requestId });
        res.headers.append(
          'Set-Cookie',
          stateCookie(started.value.cookie.value, started.value.cookie.maxAgeSeconds),
        );
        return res;
      } catch {
        return jsonError(appError('INTERNAL', 'error.internal'), requestId);
      }
    },

    async connectCallback(request) {
      const requestId = resolveRequestId(request.headers);
      // Browser navigation: answer with a redirect carrying only a fixed, safe result token.
      const redirect = (result: string): Response => {
        const headers = baseHeaders(requestId);
        headers.delete('Content-Type');
        headers.set('Location', `/drive?result=${result}`);
        headers.append('Set-Cookie', stateCookie('', 0));
        return new Response(null, { status: 302, headers });
      };
      try {
        const ctx = await deps.authenticate(request);
        if (!ctx.ok) return jsonError(ctx.error, requestId);
        const url = new URL(request.url);
        const done = await deps.service.callback(
          ctx.value,
          {
            code: url.searchParams.get('code') ?? undefined,
            state: url.searchParams.get('state') ?? undefined,
            error: url.searchParams.get('error') ?? undefined,
          },
          readCookie(request, OAUTH_STATE_COOKIE),
        );
        return done.ok ? redirect('connected') : redirect(`error_${done.error.reason}`);
      } catch {
        return jsonError(appError('INTERNAL', 'error.internal'), requestId);
      }
    },

    disconnect: withApi(async ({ request }) => {
      const ctx = await deps.authenticate(request);
      if (!ctx.ok) return ctx;
      const reauth = await deps.requireRecentReauth(request);
      if (!reauth.ok) return reauth;
      const done = await deps.service.disconnect(ctx.value);
      return done.ok ? { ok: true, value: { data: done.value } } : done;
    }),

    status: withApi(async ({ request }) => {
      const ctx = await deps.authenticate(request);
      if (!ctx.ok) return ctx;
      const s = await deps.service.status(ctx.value);
      return s.ok ? { ok: true, value: { data: s.value } } : s;
    }),
  };
}
