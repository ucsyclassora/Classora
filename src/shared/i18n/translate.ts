import type { Locale } from '@/shared/contracts';
import { CLASSROOM_TIMEZONE } from '@/shared/contracts';
import en from './messages/en.json';
import my from './messages/my.json';

export type MessageKey = keyof typeof en;
const catalogs: Record<Locale, Readonly<Record<string, string>>> = { en, my };

export type Translator = (
  key: MessageKey,
  vars?: Readonly<Record<string, string | number>>,
) => string;

/** Falls back to English, then to the key itself, so a missing translation never crashes a page. */
export function createTranslator(locale: Locale): Translator {
  return (key, vars) => {
    const template = catalogs[locale][key] ?? catalogs.en[key] ?? key;
    return vars === undefined
      ? template
      : template.replace(/\{(\w+)\}/g, (m, name: string) =>
          name in vars ? String(vars[name]) : m,
        );
  };
}

export const hasMessage = (locale: Locale, key: string): boolean => key in catalogs[locale];

/** Instants are stored in UTC; display defaults to the classroom zone (Asia/Yangon, D-025). */
export function formatInstant(
  instant: string | Date,
  locale: Locale,
  options: {
    timeZone?: string;
    dateStyle?: 'short' | 'medium' | 'long';
    timeStyle?: 'short' | 'medium';
  } = {},
): string {
  const date = typeof instant === 'string' ? new Date(instant) : instant;
  return new Intl.DateTimeFormat(locale === 'my' ? 'my-MM' : 'en-GB', {
    dateStyle: options.dateStyle ?? 'medium',
    timeStyle: options.timeStyle ?? 'short',
    timeZone: options.timeZone ?? CLASSROOM_TIMEZONE,
  }).format(date);
}
