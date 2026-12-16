import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from './cursor';
import { ROUTES, landingPathFor, safeNextPath } from './routes';

describe('landingPathFor', () => {
  it('approved -> home feed, onboarding statuses -> status page, disabled -> none', () => {
    expect(landingPathFor('approved')).toBe(ROUTES.home);
    for (const s of ['pending', 'rejected', 'suspended'] as const)
      expect(landingPathFor(s)).toBe(ROUTES.accountStatus);
    expect(landingPathFor('disabled')).toBeNull();
  });
});

describe('safeNextPath (open-redirect guard)', () => {
  it('keeps same-origin paths', () => {
    expect(safeNextPath('/classroom/subjects', '/x')).toBe('/classroom/subjects');
  });
  it('rejects absolute, protocol-relative, backslash and control-character values', () => {
    for (const bad of [
      'https://evil.example',
      '//evil.example',
      '/\\evil',
      'javascript:alert(1)',
      '/a\nb',
      '',
    ]) {
      expect(safeNextPath(bad, '/fallback')).toBe('/fallback');
    }
    expect(safeNextPath(null, '/fallback')).toBe('/fallback');
  });
});

describe('keyset cursor', () => {
  const sample = {
    createdAt: '2026-12-10T09:05:08.440799+00:00',
    id: '00000000-0000-4000-8000-000000000001',
  };
  it('round-trips', () => {
    expect(decodeCursor(encodeCursor(sample))).toEqual(sample);
    expect(decodeCursor(undefined)).toBeUndefined();
  });
  it('rejects forged cursors, including filter-injection attempts', () => {
    const forge = (c: string, i: string): string =>
      Buffer.from(JSON.stringify({ c, i }), 'utf8').toString('base64url');
    expect(decodeCursor('not-base64-json')).toBeNull();
    expect(decodeCursor(forge('2026-12-10T09:05:08Z),id.gt.0', sample.id))).toBeNull();
    expect(decodeCursor(forge(sample.createdAt, "x'; drop table profiles;--"))).toBeNull();
    expect(decodeCursor(Buffer.from('{"c":1,"i":2}').toString('base64url'))).toBeNull();
  });
});
