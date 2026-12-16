import 'server-only';
import { getServiceClient } from '@/platform/supabase/service-client';
import type { ScheduleRpc } from './schedule-ops';

/** Service-role binding (IR-6: allow-listed `ops-*.ts`). Errors carry only the function name and SQLSTATE, never row data. */
export const serviceScheduleRpc: ScheduleRpc = async (fn, args) => {
  const res = await getServiceClient().schema('ops').rpc(fn, args);
  if (res.error !== null) {
    const code = typeof res.error.code === 'string' ? res.error.code : 'unknown';
    throw new Error(`schedule: ${fn} failed (${code})`);
  }
  return res.data as unknown;
};
