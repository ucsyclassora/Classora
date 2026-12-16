import 'server-only';
import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';
import { decodeJwtPayload, lastAuthenticatedAt } from '@/platform/authz';
import { getAuthorizationService } from '@/platform/authz/server';
import { getAuditService } from '@/platform/audit/server';
import { getEventBus } from '@/platform/events/server';
import { createInMemoryRateLimiter, type RateLimiter } from '@/platform/rate-limit';
import { getPublicEnv } from '@/platform/config';
import { getOps } from '@/platform/supabase/server';
import {
  applySessionPolicy,
  SESSION_MODE_COOKIE,
  type CookieOptionsLike,
} from './adapters/session-policy';
import { createSupabaseAuthGateway, type SessionPolicy } from './adapters/supabase-auth-gateway';
import { createSupabaseIdentityRepository } from './adapters/supabase-identity-repository';
import type { IdentityRuntime } from './runtime-types';
import { createIdentityService } from './service';

declare global {
  var __classoraIdentityRateLimiter: RateLimiter | undefined;
}

/**
 * Process-wide singletons. The platform has no shared accessors for these yet (see FOUNDATION_CHANGE_REQUEST.md);
 * `globalThis` keeps one instance per server process. The in-memory rate limiter is per-instance (documented platform limit).
 */
const rateLimiter = (): RateLimiter =>
  (globalThis.__classoraIdentityRateLimiter ??= createInMemoryRateLimiter());

async function syntheticRequest(): Promise<Request> {
  // Server Actions and Server Components have no Request object; the platform only reads headers from it.
  return new Request('http://classora.internal/', { headers: new Headers(await headers()) });
}

/** Per-request composition root for identity. Create one per request/action. */
export async function getIdentityRuntime(): Promise<IdentityRuntime> {
  const env = getPublicEnv();
  const cookieStore = await cookies();
  const policy: SessionPolicy = { persistent: true };

  const supabase = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (list: { name: string; value: string; options: CookieOptionsLike }[]) => {
          try {
            for (const { name, value, options } of list) {
              cookieStore.set(name, value, applySessionPolicy(options, policy.persistent));
            }
            // Visible marker so the platform's session refresh can keep honouring "session only" (see change request).
            if (!policy.persistent) {
              cookieStore.set(SESSION_MODE_COOKIE, 'session', {
                path: '/',
                sameSite: 'lax',
                secure: env.NEXT_PUBLIC_APP_URL.startsWith('https://'),
              });
            }
          } catch {
            // Read-only cookie store (Server Component): the middleware refreshes the session instead.
          }
        },
      },
    },
  ) as unknown as SupabaseClient;

  const service = createIdentityService({
    repo: createSupabaseIdentityRepository(supabase),
    auth: createSupabaseAuthGateway(supabase, { appUrl: env.NEXT_PUBLIC_APP_URL, policy }),
    ops: getOps(),
    audit: getAuditService(),
    events: getEventBus(),
    rateLimiter: rateLimiter(),
  });

  return {
    service,
    async authContext() {
      return (await getAuthorizationService()).getContext(await syntheticRequest());
    },
    async onboardingContext() {
      return (await getAuthorizationService()).getOnboardingContext(await syntheticRequest());
    },
    async requestMeta() {
      const h = await headers();
      const forwarded = h.get('x-forwarded-for')?.split(',')[0]?.trim();
      return {
        ip:
          forwarded !== undefined && forwarded !== ''
            ? forwarded
            : (h.get('x-real-ip') ?? 'unknown'),
      };
    },
    async lastAuthenticatedAt() {
      // `getUser()` verifies the session with the Auth server before the token is decoded for `amr`.
      const verified = await supabase.auth.getUser();
      if (verified.error !== null) return null;
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (token === undefined) return null;
      return lastAuthenticatedAt(decodeJwtPayload(token)?.amr);
    },
  };
}
