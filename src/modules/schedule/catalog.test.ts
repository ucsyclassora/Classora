import { describe, expect, it } from 'vitest';
import { CALENDAR_CATALOGS, calendarErrorText, makeCalendarText } from './catalog';

describe('calendar catalog', () => {
  it('has the same keys and placeholders in English and Burmese', () => {
    const { en, my } = CALENDAR_CATALOGS;
    expect(Object.keys(my).sort()).toEqual(Object.keys(en).sort());
    const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(my[key].trim().length).toBeGreaterThan(0);
      expect(slots(my[key])).toEqual(slots(en[key]));
    }
  });
  it('fills variables and falls back to a generic error', () => {
    const t = makeCalendarText('my');
    expect(t('cal.agenda', { date: '2026-12-15' })).toContain('2026-12-15');
    expect(calendarErrorText(t, 'NOPE')).toBe(t('err.default'));
  });
});
