import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { LOCALE_COOKIE, createTranslator, resolveLocale, type MessageKey } from './index';

/** Server only (reads the locale cookie), so it is deliberately not re-exported from the i18n index. */
export async function pageMetadata(key: MessageKey): Promise<Metadata> {
  const store = await cookies();
  return { title: createTranslator(resolveLocale(store.get(LOCALE_COOKIE)?.value))(key) };
}
