import { describe, expect, it } from 'vitest';
import {
  IDENTITY_MESSAGE_KEYS,
  createIdentityT,
  errorMessageKey,
  identityCatalog,
} from './messages';

describe('identity message catalog', () => {
  it('has a non-empty English and Burmese string for every key (placeholders preserved)', () => {
    const en = identityCatalog('en');
    const my = identityCatalog('my');
    for (const key of IDENTITY_MESSAGE_KEYS) {
      expect(typeof en[key] === 'string' && en[key] !== '').toBe(true);
      expect(typeof my[key] === 'string' && my[key] !== '').toBe(true);
      const ph = (v: string | undefined): string => (v?.match(/\{\w+\}/g) ?? []).sort().join(',');
      expect(ph(my[key])).toBe(ph(en[key]));
    }
  });

  it('Burmese strings are real Myanmar-script text (Unicode block), not copies of the English', () => {
    const en = identityCatalog('en');
    const my = identityCatalog('my');
    const untranslatedAllowed = new Set(['conflict']);
    for (const key of IDENTITY_MESSAGE_KEYS) {
      if (untranslatedAllowed.has(key)) continue;
      expect(/[\u1000-\u109F]/.test(my[key] ?? '')).toBe(true);
      expect(my[key]).not.toBe(en[key]);
    }
  });

  it('falls back from the module catalog to the shared catalog and then to the key', () => {
    const t = createIdentityT('my');
    expect(t('role.admin')).toBe(identityCatalog('my')['role.admin']);
    expect(t('nav.home')).toBe('ပင်မ');
    expect(createIdentityT('en')('totally.unknown' as never)).toBe('totally.unknown');
  });

  it('maps errors to our own keys, shared keys, or a stable per-code key — never raw database text', () => {
    expect(errorMessageKey({ code: 'FORBIDDEN', message: 'auth.forbidden' })).toBe(
      'auth.forbidden',
    );
    expect(errorMessageKey({ code: 'CONFLICT', message: 'identity.error.already_has_role' })).toBe(
      'identity.error.already_has_role',
    );
    expect(
      errorMessageKey({
        code: 'CONFLICT',
        message: 'duplicate key value violates "profiles_pkey"',
      }),
    ).toBe('code.CONFLICT');
    expect(errorMessageKey({ code: 'SOMETHING_NEW', message: 'raw' })).toBe('code.INTERNAL');
  });
});
