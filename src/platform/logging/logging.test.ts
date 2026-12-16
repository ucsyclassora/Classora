import { describe, expect, it } from 'vitest';
import { createLogger, isSensitiveKey, redactString, redactValue, REDACTED } from './index';

describe('redaction', () => {
  it('redacts by key name, deeply', () => {
    const out = redactValue({
      ok: 1,
      authorization: 'Bearer abc',
      nested: {
        password: 'p',
        refresh_token: 't',
        client_secret: 's',
        body: 'private message',
        email: 'a@b.c',
      },
      list: [{ cookie: 'c' }],
    }) as Record<string, unknown>;
    expect(JSON.stringify(out).includes('private message')).toBe(false);
    expect(JSON.stringify(out).includes('a@b.c')).toBe(false);
    expect((out.nested as Record<string, unknown>).password).toBe(REDACTED);
    expect(out.ok).toBe(1);
    expect(((out.list as Record<string, unknown>[])[0] as Record<string, unknown>).cookie).toBe(
      REDACTED,
    );
  });

  it('redacts by value shape (bearer, JWT, Drive upload URLs)', () => {
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.c2lnbmF0dXJlLXZhbHVl';
    const s = redactString(
      `auth Bearer abc.def-ghi and ${jwt} and https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=XYZ`,
    );
    expect(s.includes('abc.def-ghi')).toBe(false);
    expect(s.includes('eyJhbGci')).toBe(false);
    expect(s.includes('upload_id')).toBe(false);
  });

  it('handles cycles, depth and errors without leaking stacks', () => {
    const a: Record<string, unknown> = { name: 'a' };
    a.self = a;
    expect((redactValue(a) as Record<string, unknown>).self).toBe('[circular]');
    const e = redactValue(new Error('boom Bearer secretvalue123')) as {
      name: string;
      message: string;
    };
    expect(e.name).toBe('Error');
    expect(e.message.includes('secretvalue123')).toBe(false);
    expect(JSON.stringify(e).includes('at ')).toBe(false);
  });

  it('classifies sensitive keys', () => {
    for (const k of [
      'password',
      'accessToken',
      'client_secret',
      'Authorization',
      'sessionUri',
      'driveFileId',
      'body',
    ]) {
      expect(isSensitiveKey(k)).toBe(true);
    }
    for (const k of ['requestId', 'userId', 'status', 'count'])
      expect(isSensitiveKey(k)).toBe(false);
  });
});

describe('logger', () => {
  it('writes redacted structured JSON and honours the level', () => {
    const lines: string[] = [];
    const log = createLogger({
      level: 'info',
      sink: (l) => lines.push(l),
      now: () => new Date('2026-12-10T00:00:00Z'),
      bindings: { requestId: 'r1' },
    });
    log.debug('hidden');
    log.info('hello', { userId: 'u1', password: 'hunter2' });
    log.child({ module: 'x' }).warn('careful');
    expect(lines).toHaveLength(2);
    const first = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(first.msg).toBe('hello');
    expect(first.requestId).toBe('r1');
    expect(first.password).toBe(REDACTED);
    expect(first.time).toBe('2026-12-10T00:00:00.000Z');
    expect((JSON.parse(lines[1] ?? '{}') as Record<string, unknown>).module).toBe('x');
  });
});
