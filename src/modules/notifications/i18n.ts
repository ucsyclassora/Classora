'use client';
/** React hook over the pure catalog in ./catalog.ts. */
import { useMemo } from 'react';
import { useLocale } from '@/shared/ui';
import { makeNotificationText } from './catalog';
import type { NotificationText } from './catalog';

export { NOTIFICATION_CATALOGS, makeNotificationText, notificationErrorText } from './catalog';
export type { NotificationText, NotificationTextKey } from './catalog';

export function useNotificationText(): NotificationText {
  const { locale } = useLocale();
  return useMemo(() => makeNotificationText(locale), [locale]);
}
