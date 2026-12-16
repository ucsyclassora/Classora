import {
  AuditEventInput as AuditEventInputSchema,
  type AuditEventInput,
  type AuditService,
  type AuthContext,
} from '@/shared/contracts';
import { errorSummary, redactValue, type Logger } from '../logging';

export const MAX_AUDIT_METADATA_BYTES = 4096;

/** Redacts known-secret keys/values and caps the serialized size (the DB enforces < 8 KiB as well). */
export function sanitizeAuditMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
  const redacted = redactValue(metadata) as Record<string, unknown>;
  const size = new TextEncoder().encode(JSON.stringify(redacted)).byteLength;
  if (size <= MAX_AUDIT_METADATA_BYTES) return redacted;
  return { truncated: true, original_bytes: size, keys: Object.keys(redacted).slice(0, 20) };
}

export interface AuditRow {
  actorId: string | null;
  action: string;
  targetType: string | null;
  targetId: string | null;
  academicYearId: string | null;
  outcome: 'success' | 'denied' | 'failed';
  reason: string | null;
  metadata: Record<string, unknown>;
  requestId: string | null;
}

/** Persists a row through `ops.record_app_audit` (see platform/supabase/ops-client.ts). */
export interface AuditWriter {
  write(row: AuditRow): Promise<void>;
}

export class AuditWriteError extends Error {
  constructor() {
    super('audit write failed');
    this.name = 'AuditWriteError';
  }
}

/**
 * Application-level audit. A failure THROWS (fail closed): callers recording a sensitive action must not
 * report success if the audit row could not be written. DB-level ops functions audit transactionally themselves.
 */
export function createAuditService(writer: AuditWriter, logger?: Logger): AuditService {
  return {
    async record(ctx: AuthContext | 'system', event: AuditEventInput): Promise<void> {
      const parsed = AuditEventInputSchema.parse(event);
      const row: AuditRow = {
        actorId: ctx === 'system' ? null : ctx.userId,
        action: parsed.action,
        targetType: parsed.targetType ?? null,
        targetId: parsed.targetId ?? null,
        academicYearId: parsed.academicYearId ?? null,
        outcome: parsed.outcome,
        reason: parsed.reason ?? null,
        metadata: sanitizeAuditMetadata(parsed.metadata),
        requestId: ctx === 'system' ? null : ctx.requestId,
      };
      try {
        await writer.write(row);
      } catch (error) {
        logger?.error('audit write failed', { action: parsed.action, error: errorSummary(error) });
        throw new AuditWriteError();
      }
    },
  };
}
