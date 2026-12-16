import 'server-only';
import { createOpsClient, type AuditRpc, type OpsClient } from './ops-client';
import { getServiceClient } from './service-client';

let ops: (OpsClient & AuditRpc) | undefined;

/**
 * The typed, audited gateway to `ops.*` database functions. Modules call this instead of importing the
 * service client. Authorization is checked inside each function; callers still run app-layer checks first.
 */
export function getOps(): OpsClient & AuditRpc {
  // justified: SupabaseClient#schema().rpc() is structurally compatible with OpsRpcClient (no generated DB types offline).
  ops ??= createOpsClient(getServiceClient());
  return ops;
}
