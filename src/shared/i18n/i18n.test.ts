import { describe, expect, it } from 'vitest';
import en from './messages/en.json';
import my from './messages/my.json';
import {
  DEFAULT_LOCALE,
  createTranslator,
  formatInstant,
  resolveLocale,
  resolveTheme,
} from './index';

describe('i18n catalogs', () => {
  it('English and Burmese have exactly the same keys', () => {
    expect(Object.keys(my).sort()).toEqual(Object.keys(en).sort());
  });
  it('no translation is empty', () => {
    for (const v of [...Object.values(en), ...Object.values(my)])
      expect(v.trim().length).toBeGreaterThan(0);
  });
  it('every error message key used by the platform exists in both catalogs', () => {
    for (const key of [
      'auth.unauthenticated',
      'auth.forbidden',
      'account.pending',
      'account.rejected',
      'account.suspended',
      'account.disabled',
      'year.read_only',
      'resource.not_found',
      'validation.failed',
      'error.internal',
      'rate_limit.exceeded',
      'service.unavailable',
    ]) {
      expect(key in en).toBe(true);
      expect(key in my).toBe(true);
    }
  });
});

describe('translator and helpers', () => {
  it('translates, interpolates and falls back to the key', () => {
    const t = createTranslator('my');
    expect(t('nav.home')).toBe(my['nav.home']);
    expect(createTranslator('en')('nav.home')).toBe('Home');
    expect(createTranslator('en')('missing.key' as never)).toBe('missing.key');
  });
  it('resolves locale and theme defensively', () => {
    expect(resolveLocale('my')).toBe('my');
    expect(resolveLocale('fr')).toBe(DEFAULT_LOCALE);
    expect(resolveLocale(undefined)).toBe('en');
    expect(resolveTheme('dark')).toBe('dark');
    expect(resolveTheme('neon')).toBe('system');
  });
  it('formats UTC instants in the classroom time zone (Asia/Yangon, UTC+6:30)', () => {
    expect(formatInstant('2026-12-10T08:46:00.000Z', 'en')).toContain('15:16');
  });
});
