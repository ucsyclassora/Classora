import { appError, type AppError, type AuthContext, type Result } from '@/shared/contracts';
import { baseHeaders, jsonError, jsonOk, resolveRequestId, withApi } from '@/platform/http';
import { OAUTH_STATE_COOKIE, type DriveConnectionService } from '../oauth/connection-service';
import {
  PERSONAL_STATE_COOKIE,
  PERSONAL_STATE_PREFIX,
  type PersonalDriveService,
} from '../oauth/personal-service';

const cookie = (name: string, value: string, maxAge: number): string =>
  `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${String(maxAge)}`;

const readCookie = (request: Request, name: string): string | undefined => {
  const raw = request.headers.get('cookie');
  if (raw === null) return undefined;
  for (const part of raw.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return undefined;
};

export interface PersonalDriveRouteDeps {
  authenticate(request: Request): Promise<Result<AuthContext, AppError>>;
  service: PersonalDriveService;
}

export interface PersonalDriveRoutes {
  /** GET /api/v1/me/drive */
  status(request: Request): Promise<Response>;
  /** POST /api/v1/me/drive/connect/start */
  connectStart(request: Request): Promise<Response>;
  /** POST /api/v1/me/drive/disconnect */
  disconnect(request: Request): Promise<Response>;
}

/** Personal Drive endpoints (paths of `shared/api-client`). Every decision lives in the service. */
export function createPersonalDriveRoutes(deps: PersonalDriveRouteDeps): PersonalDriveRoutes {
  return {
    status: withApi(async ({ request }) => {
      const ctx = await deps.authenticate(request);
      if (!ctx.ok) return ctx;
      const s = await deps.service.status(ctx.value);
      return s.ok ? { ok: true, value: { data: s.value } } : s;
    }),

    async connectStart(request) {
      const requestId = resolveRequestId(request.headers);
      try {
        const ctx = await deps.authenticate(request);
        if (!ctx.ok) return jsonError(ctx.error, requestId);
        const started = await deps.service.start(ctx.value);
        if (!started.ok) return jsonError(started.error, requestId);
        const res = jsonOk({ authorizationUrl: started.value.authorizationUrl }, { requestId });
        res.headers.append(
          'Set-Cookie',
          cookie(
            PERSONAL_STATE_COOKIE,
            started.value.cookie.value,
            started.value.cookie.maxAgeSeconds,
          ),
        );
        return res;
      } catch {
        return jsonError(appError('INTERNAL', 'error.internal'), requestId);
      }
    },

    disconnect: withApi(async ({ request }) => {
      const ctx = await deps.authenticate(request);
      if (!ctx.ok) return ctx;
      const done = await deps.service.disconnect(ctx.value);
      return done.ok ? { ok: true, value: { data: done.value } } : done;
    }),
  };
}

export interface DriveCallbackDeps {
  authenticate(request: Request): Promise<Result<AuthContext, AppError>>;
  owner: DriveConnectionService;
  personal: PersonalDriveService;
}

/**
 * GET /api/v1/drive/connect/callback — the ONE redirect URI registered at Google. The flow is told apart by the `state`
 * prefix (personal states start with `p~`); each flow still verifies its own signed, user-bound cookie. The redirect
 * carries only a fixed result token and never provider text.
 */
export function createDriveCallbackRoute(
  deps: DriveCallbackDeps,
): (request: Request) => Promise<Response> {
  return async (request) => {
    const requestId = resolveRequestId(request.headers);
    const redirect = (query: string): Response => {
      const headers = baseHeaders(requestId);
      headers.delete('Content-Type');
      headers.set('Location', `/drive?${query}`);
      headers.append('Set-Cookie', cookie(OAUTH_STATE_COOKIE, '', 0));
      headers.append('Set-Cookie', cookie(PERSONAL_STATE_COOKIE, '', 0));
      return new Response(null, { status: 302, headers });
    };
    try {
      const ctx = await deps.authenticate(request);
      if (!ctx.ok) return jsonError(ctx.error, requestId);
      const url = new URL(request.url);
      const query = {
        code: url.searchParams.get('code') ?? undefined,
        state: url.searchParams.get('state') ?? undefined,
        error: url.searchParams.get('error') ?? undefined,
      };
      if (query.state?.startsWith(PERSONAL_STATE_PREFIX) === true) {
        const done = await deps.personal.callback(
          ctx.value,
          query,
          readCookie(request, PERSONAL_STATE_COOKIE),
        );
        return redirect(`personal=${done.ok ? 'connected' : 'failed'}`);
      }
      const done = await deps.owner.callback(
        ctx.value,
        query,
        readCookie(request, OAUTH_STATE_COOKIE),
      );
      return redirect(`result=${done.ok ? 'connected' : `error_${done.error.reason}`}`);
    } catch {
      return jsonError(appError('INTERNAL', 'error.internal'), requestId);
    }
  };
}
