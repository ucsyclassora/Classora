import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getServerEnv } from '../config/server';

/**
 * SERVICE-ROLE client (bypasses RLS). IR-6: this is the ONLY place it is constructed, and only
 * `platform/**` and allow-listed `ops-*.ts` files may import it (enforced by scripts/check-boundaries.mjs
 * and ESLint). Allowed uses (RLS_POLICY_DESIGN.md §6): ops.* functions, server-only tables, job
 * processing, Auth Admin API. Reading private content with it is a review blocker.
 */
let client: SupabaseClient | undefined;

export function getServiceClient(): SupabaseClient {
  if (typeof window !== 'undefined')
    throw new Error('service client must never run in the browser');
  const env = getServerEnv();
  client ??= createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return client;
}
