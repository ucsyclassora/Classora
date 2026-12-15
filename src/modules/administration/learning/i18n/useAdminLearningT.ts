'use client';
import { useCallback } from 'react';
import { useLocale } from '@/shared/ui';
import { en, my, type AdminLearningKey } from './messages';

export function useAdminLearningT(): {
  t: (key: AdminLearningKey, vars?: Readonly<Record<string, string | number>>) => string;
  locale: 'en' | 'my';
} {
  const { locale } = useLocale();
  const t = useCallback(
    (key: AdminLearningKey, vars?: Readonly<Record<string, string | number>>) => {
      const template = (locale === 'my' ? my : en)[key] ?? en[key] ?? key;
      return vars === undefined
        ? template
        : template.replace(/\{(\w+)\}/g, (m, n: string) => (n in vars ? String(vars[n]) : m));
    },
    [locale],
  );
  return { t, locale };
}
