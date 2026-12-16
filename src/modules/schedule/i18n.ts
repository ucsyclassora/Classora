'use client';
/** React hook over the pure catalog in ./catalog.ts. */
import { useMemo } from 'react';
import { useLocale } from '@/shared/ui';
import { makeCalendarText } from './catalog';
import type { CalendarText } from './catalog';

export { CALENDAR_CATALOGS, calendarErrorText, makeCalendarText } from './catalog';
export type { CalendarText, CalendarTextKey } from './catalog';

export function useCalendarText(): CalendarText {
  const { locale } = useLocale();
  return useMemo(() => makeCalendarText(locale), [locale]);
}
