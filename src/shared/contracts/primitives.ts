import { z } from 'zod';

/** All instants are ISO-8601 UTC strings on the wire (e.g. "2026-12-10T08:46:00.000Z"). */
export const Instant = z.string().datetime({ offset: false });
export type Instant = z.infer<typeof Instant>;

export const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export type DateOnly = z.infer<typeof DateOnly>;

export const LOCALES = ['en', 'my'] as const;
export const Locale = z.enum(LOCALES);
export type Locale = z.infer<typeof Locale>;

export const THEME_PREFERENCES = ['light', 'dark', 'system'] as const;
export const ThemePreference = z.enum(THEME_PREFERENCES);
export type ThemePreference = z.infer<typeof ThemePreference>;

/** v1 classroom display/default time zone (D-025). Instants are always persisted in UTC. */
export const CLASSROOM_TIMEZONE = 'Asia/Yangon' as const;
