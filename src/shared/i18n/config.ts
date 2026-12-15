import { LOCALES, THEME_PREFERENCES, type Locale, type ThemePreference } from '@/shared/contracts';

export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_COOKIE = 'classora-locale';
export const THEME_COOKIE = 'classora-theme';

export function resolveLocale(value: unknown): Locale {
  return (LOCALES as readonly unknown[]).includes(value) ? (value as Locale) : DEFAULT_LOCALE;
}

export function resolveTheme(value: unknown): ThemePreference {
  return (THEME_PREFERENCES as readonly unknown[]).includes(value)
    ? (value as ThemePreference)
    : 'system';
}
