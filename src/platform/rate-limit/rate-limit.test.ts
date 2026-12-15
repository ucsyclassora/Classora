import { describe, expect, it } from 'vitest';
import { RATE_LIMIT_RULES, createInMemoryRateLimiter } from './index';

describe('in-memory rate limiter', () => {
  const rule = { name: 'test', limit: 3, windowSeconds: 60 };
  it('allows up to the limit then returns RATE_LIMITED with Retry-After', async () => {
    let t = 1_000_000;
    const limiter = createInMemoryRateLimiter(() => t);
    for (let i = 0; i < 3; i += 1) expect((await limiter.hit(rule, 'u')).ok).toBe(true);
    t += 10_000;
    const blocked = await limiter.hit(rule, 'u');
    expect(blocked.ok ? 'OK' : blocked.error.code).toBe('RATE_LIMITED');
    if (!blocked.ok) expect(blocked.error.retryAfterSeconds).toBe(50);
  });
  it('resets after the window and isolates subjects and rules', async () => {
    let t = 0;
    const limiter = createInMemoryRateLimiter(() => t);
    for (let i = 0; i < 4; i += 1) await limiter.hit(rule, 'u');
    expect((await limiter.hit(rule, 'other')).ok).toBe(true);
    expect((await limiter.hit({ ...rule, name: 'other_rule' }, 'u')).ok).toBe(true);
    t += 61_000;
    expect((await limiter.hit(rule, 'u')).ok).toBe(true);
  });
  it('bounds memory by pruning expired windows', async () => {
    let t = 0;
    const limiter = createInMemoryRateLimiter(() => t);
    for (let i = 0; i < 10_050; i += 1) await limiter.hit(rule, `s${String(i)}`);
    t += 2 * 3600 * 1000;
    // Triggers pruning; the old subject then starts a fresh window instead of being blocked.
    expect((await limiter.hit(rule, 's0')).ok).toBe(true);
  });
  it('ships the documented default rules', () => {
    expect(RATE_LIMIT_RULES.login.limit).toBe(10);
    expect(RATE_LIMIT_RULES.register.windowSeconds).toBe(3600);
    expect(RATE_LIMIT_RULES.messageSend.limit).toBe(30);
  });
});
