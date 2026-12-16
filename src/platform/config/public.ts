import { parsePublicEnv, type PublicEnv } from './public-env';

let cached: PublicEnv | undefined;

/**
 * Browser-safe configuration. Next.js inlines NEXT_PUBLIC_* only for LITERAL `process.env.NAME` reads,
 * so each variable is referenced explicitly here (never via a dynamic lookup).
 */
export function getPublicEnv(): PublicEnv {
  cached ??= parsePublicEnv({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  });
  return cached;
}
