import { describe, expect, it } from 'vitest';
import { LEARNING_ISSUES, issueMessageKey } from '../domain/errors';
import { en, my } from './messages';

describe('learning message catalogs', () => {
  it('Burmese covers exactly the English keys, with no empty strings and the same placeholders', () => {
    expect(Object.keys(my).sort()).toEqual(Object.keys(en).sort());
    for (const [key, value] of Object.entries(en)) {
      const mine = (my as Record<string, string>)[key] ?? '';
      expect(mine.length).toBeGreaterThan(0);
      const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
      expect(ph(mine)).toBe(ph(value));
    }
  });

  it('every issue code that a service can return has a localized message in both languages', () => {
    for (const issue of LEARNING_ISSUES) {
      expect(issueMessageKey(issue) in en).toBe(true);
    }
  });

  it('Burmese text uses Unicode Myanmar (no Zawgyi-only code points in the common range)', () => {
    for (const value of Object.values(my)) {
      // Zawgyi commonly emits U+1060–U+1097 (Shan/Mon extended) for medials; Unicode Burmese UI copy should not.
      expect(/[\u1060-\u1097]/u.test(value)).toBe(false);
    }
  });
});
