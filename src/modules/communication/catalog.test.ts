import { describe, expect, it } from 'vitest';
import { CHAT_CATALOGS, errorText, makeText } from './catalog';

describe('chat catalog', () => {
  it('has the same keys in English and Burmese, none empty', () => {
    expect(Object.keys(CHAT_CATALOGS.my).sort()).toEqual(Object.keys(CHAT_CATALOGS.en).sort());
    for (const catalog of [CHAT_CATALOGS.en, CHAT_CATALOGS.my]) {
      for (const text of Object.values(catalog)) expect(text.trim().length).toBeGreaterThan(0);
    }
  });
  it('keeps the same placeholders in both languages', () => {
    const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(CHAT_CATALOGS.en) as (keyof typeof CHAT_CATALOGS.en)[]) {
      expect(slots(CHAT_CATALOGS.my[key])).toEqual(slots(CHAT_CATALOGS.en[key]));
    }
  });
  it('fills variables and falls back to a generic error', () => {
    const t = makeText(CHAT_CATALOGS, 'en');
    expect(t('chat.unread', { count: 3 })).toBe('3 unread');
    expect(errorText(t, 'SOMETHING_NEW')).toBe(t('err.default'));
  });
});
