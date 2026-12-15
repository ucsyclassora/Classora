'use client';
import { createBrowserClient } from '@supabase/ssr';
import { getPublicEnv } from '../config/public';

/** Browser client: ANON key only. It can never carry the service-role key (that lives in service-client.ts). */
export function createBrowserSupabaseClient() {
  const env = getPublicEnv();
  return createBrowserClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
