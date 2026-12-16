import 'server-only';
import { cookies } from 'next/headers';
import type { Locale } from '@/shared/contracts';
import { LOCALE_COOKIE, resolveLocale } from '@/shared/i18n';
import { createClassroomT, type ClassroomTranslator } from './messages';

export async function getServerT(): Promise<{ locale: Locale; t: ClassroomTranslator }> {
  const locale = resolveLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return { locale, t: createClassroomT(locale) };
}
