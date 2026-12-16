// Client-safe entry (`@/platform/supabase`): browser client + pure types/helpers only.
export { createBrowserSupabaseClient } from './browser-client';
export { createOpsClient, mapDbError } from './ops-client';
export type { AuditRpc, OpsClient, OpsRpcClient } from './ops-client';
