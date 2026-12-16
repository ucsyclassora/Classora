import { describe, expect, it } from 'vitest';
import { classroomCatalog, createClassroomT, errorMessageKey } from './messages';

describe('classroom message catalog', () => {
  it('has English and Burmese for every key, with Myanmar script in the Burmese strings', () => {
    const en = classroomCatalog('en');
    const my = classroomCatalog('my');
    expect(Object.keys(en).sort()).toEqual(Object.keys(my).sort());
    for (const key of Object.keys(en)) {
      expect((en[key] ?? '') !== '').toBe(true);
      expect(/[\u1000-\u109F]/.test(my[key] ?? '')).toBe(true);
    }
  });

  it('shares the fallback and error-mapping rules', () => {
    expect(createClassroomT('my')('nav.home')).toBe('ပင်မ');
    expect(errorMessageKey({ code: 'ARCHIVE_READ_ONLY', message: 'year.read_only' })).toBe(
      'year.read_only',
    );
    expect(
      errorMessageKey({
        code: 'CONFLICT',
        message: 'duplicate key value violates unique constraint',
      }),
    ).toBe('code.CONFLICT');
  });
});
