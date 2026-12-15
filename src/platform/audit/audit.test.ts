import { describe, expect, it } from 'vitest';
import { makeAuthContext } from '../testing';
import {
  AuditWriteError,
  MAX_AUDIT_METADATA_BYTES,
  createAuditService,
  sanitizeAuditMetadata,
  type AuditRow,
} from './index';

describe('audit service', () => {
  it('redacts secrets and sizes metadata', () => {
    const m = sanitizeAuditMetadata({
      password: 'x',
      token: 'y',
      count: 2,
      nested: { authorization: 'z' },
    });
    expect(m.password).toBe('[redacted]');
    expect(m.count).toBe(2);
    const big = sanitizeAuditMetadata({ a: 'x'.repeat(MAX_AUDIT_METADATA_BYTES + 10) });
    expect(big.truncated).toBe(true);
  });

  it('maps user and system actors and applies defaults', async () => {
    const rows: AuditRow[] = [];
    const svc = createAuditService({
      write: (r) => {
        rows.push(r);
        return Promise.resolve();
      },
    });
    const ctx = makeAuthContext({ requestId: 'req-12345678' });
    await svc.record(ctx, {
      action: 'year.created',
      targetType: 'academic_year',
      targetId: 'abc',
      metadata: { secret: 's' },
    });
    await svc.record('system', { action: 'job.dead_lettered', outcome: 'failed' });
    expect(rows[0]?.actorId).toBe(ctx.userId);
    expect(rows[0]?.requestId).toBe('req-12345678');
    expect(rows[0]?.outcome).toBe('success');
    expect(rows[0]?.metadata.secret).toBe('[redacted]');
    expect(rows[1]?.actorId).toBeNull();
    expect(rows[1]?.outcome).toBe('failed');
  });

  it('rejects malformed action keys', async () => {
    const svc = createAuditService({ write: () => Promise.resolve() });
    let threw = false;
    try {
      await svc.record('system', { action: 'Not An Action' });
    } catch {
      threw = true;
    }
    expect(threw).toBe(true);
  });

  it('fails closed: a failed write throws AuditWriteError', async () => {
    const svc = createAuditService({
      write: () => Promise.reject(new Error('db down with secret details')),
    });
    let caught: unknown;
    try {
      await svc.record('system', { action: 'year.created' });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(AuditWriteError);
    expect((caught as Error).message.includes('secret')).toBe(false);
  });
});
