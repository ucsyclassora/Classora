import { describe, expect, it } from 'vitest';
import { applySessionPolicy } from './session-policy';

describe('applySessionPolicy', () => {
  const opts = {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 34_560_000,
    expires: new Date('2027-01-01'),
  };
  it('keeps persistent cookies untouched when Remember me is on', () => {
    expect(applySessionPolicy(opts, true)).toEqual(opts);
  });
  it('turns the cookie into a session cookie (no Max-Age/Expires) but keeps every security attribute', () => {
    const r = applySessionPolicy(opts, false);
    expect('maxAge' in r).toBe(false);
    expect('expires' in r).toBe(false);
    expect(r).toEqual({ path: '/', httpOnly: true, sameSite: 'lax' });
  });
});
