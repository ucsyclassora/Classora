'use client';
/** React hook over the pure catalog in ./catalog.ts. */
import { useMemo } from 'react';
import { useLocale } from '@/shared/ui';
import { CHAT_CATALOGS, makeText } from './catalog';
import type { ChatTextKey, TextFn } from './catalog';

export { CHAT_CATALOGS, errorText, makeText } from './catalog';
export type { ChatTextKey, TextFn } from './catalog';

export function useChatText(): TextFn<ChatTextKey> {
  const { locale } = useLocale();
  return useMemo(() => makeText(CHAT_CATALOGS, locale), [locale]);
}
