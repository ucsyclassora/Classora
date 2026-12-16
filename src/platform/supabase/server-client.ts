import 'server-only';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { getPublicEnv } from '../config';

/**
 * User-scoped server client (cookie session, RLS applies). This is the DEFAULT data path.
 * `setAll` can throw in Server Components (read-only cookies); the middleware refreshes the session instead.
 */
export async function createServerSupabaseClient(): Promise<SupabaseClient> {
  const env = getPublicEnv();
  const cookieStore = await cookies();
  return createServerClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll: (cookiesToSet: { name: string; value: string; options: CookieOptions }[]) => {
        try {
          for (const { name, value, options } of cookiesToSet)
            cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component: safe to ignore because middleware refreshes the session.
        }
      },
    },
  });
}
