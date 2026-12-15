import { NextResponse } from 'next/server';
import { IDENTITY_ROUTES, createSupabaseAuthGateway, safeNextPath } from '@/modules/identity';
import { createServerSupabaseClient } from '@/platform/supabase/server';
import { getPublicEnv } from '@/platform/config';

export const dynamic = 'force-dynamic';

/**
 * Email-link landing (sign-up confirmation and password recovery, PKCE flow). NOT in the API catalog: it is required
 * infrastructure for Supabase email links and is flagged in the handoff report. Open-redirect safe: `next` must be a
 * same-origin path; failures go to the login page with a generic notice (no provider detail).
 */
export async function GET(request: Request): Promise<NextResponse> {
  const url = new URL(request.url);
  const code = url.searchParams.get('code');
  const next = safeNextPath(url.searchParams.get('next'), IDENTITY_ROUTES.login);
  const origin = getPublicEnv().NEXT_PUBLIC_APP_URL;
  const fail = NextResponse.redirect(
    new URL(`${IDENTITY_ROUTES.login}?notice=link_invalid`, origin),
  );
  if (code === null || code === '') return fail;

  const gateway = createSupabaseAuthGateway(await createServerSupabaseClient(), {
    appUrl: origin,
    policy: { persistent: true },
  });
  const exchanged = await gateway.exchangeCodeForSession(code);
  return exchanged.ok ? NextResponse.redirect(new URL(next, origin)) : fail;
}
