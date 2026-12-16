import { describe, expect, it } from 'vitest';
import { NOTIFICATION_TYPES } from '@/shared/contracts';
import { NOTIFICATION_CATALOGS, makeNotificationText, notificationErrorText } from './catalog';

describe('notification catalog', () => {
  it('has the same keys and placeholders in English and Burmese', () => {
    const { en, my } = NOTIFICATION_CATALOGS;
    expect(Object.keys(my).sort()).toEqual(Object.keys(en).sort());
    const slots = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(my[key].trim().length).toBeGreaterThan(0);
      expect(slots(my[key])).toEqual(slots(en[key]));
    }
  });
  it('has display text and a settings label for every shared notification type', () => {
    for (const type of NOTIFICATION_TYPES) {
      expect(`n.type.${type}` in NOTIFICATION_CATALOGS.en).toBe(true);
      expect(`n.cat.${type}` in NOTIFICATION_CATALOGS.en).toBe(true);
    }
  });
  it('falls back to a generic error', () => {
    const t = makeNotificationText('en');
    expect(notificationErrorText(t, 'NOPE')).toBe(t('err.default'));
  });
});
