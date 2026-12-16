import 'server-only';
import { getOps } from '../supabase/ops';
import { getLogger } from '../logging';
import { AuditWriteError, createAuditService, type AuditWriter } from './service';
import type { AuditService } from '@/shared/contracts';

const writer: AuditWriter = {
  async write(row) {
    const res = await getOps().recordAppAudit(row);
    if (!res.ok) throw new AuditWriteError();
  },
};

/** Process-wide application audit service (writes via ops.record_app_audit). */
export function getAuditService(): AuditService {
  return createAuditService(writer, getLogger());
}
