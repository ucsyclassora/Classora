import 'server-only';
import { getServiceClient } from '../supabase/service-client';
import type { ClaimedJob, JobStore } from './runner';

/** Job ledger over ops.claim_jobs / complete_job / fail_job (service role). */
export function createSupabaseJobStore(): JobStore {
  const rpc = (fn: string, args: Record<string, unknown>) =>
    getServiceClient().schema('ops').rpc(fn, args);
  return {
    async claim(limit, lockSeconds) {
      const res = await rpc('claim_jobs', { p_limit: limit, p_lock_seconds: lockSeconds });
      if (res.error !== null) throw new Error('claim_jobs failed');
      const data = res.data as unknown;
      return (Array.isArray(data) ? data : []) as ClaimedJob[];
    },
    async complete(id) {
      const { error } = await rpc('complete_job', { p_id: id });
      if (error !== null) throw new Error('complete_job failed');
    },
    async fail(id, message, retryInSeconds) {
      const { error } = await rpc('fail_job', {
        p_id: id,
        p_error: message,
        p_retry_in_seconds: retryInSeconds,
      });
      if (error !== null) throw new Error('fail_job failed');
    },
  };
}
