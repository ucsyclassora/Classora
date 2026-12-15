import 'server-only';
import { cookies } from 'next/headers';
import type { Locale } from '@/shared/contracts';
import { LOCALE_COOKIE, resolveLocale } from '@/shared/i18n';
import { createIdentityT, type IdentityTranslator } from './messages';

/** Locale for server-rendered text comes from the same cookie the root layout uses. */
export async function getServerT(): Promise<{ locale: Locale; t: IdentityTranslator }> {
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return { locale, t: createIdentityT(locale) };
}
