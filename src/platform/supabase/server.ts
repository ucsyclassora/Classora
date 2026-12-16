// Server-only entry (`@/platform/supabase/server`). Never import from client components.
export { createServerSupabaseClient } from './server-client';
export { getServiceClient } from './service-client';
export { getOps } from './ops';
