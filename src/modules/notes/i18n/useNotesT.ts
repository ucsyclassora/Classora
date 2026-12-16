'use client';
import { useCallback } from 'react';
import { createTranslator, hasMessage } from '@/shared/i18n';
import { useLocale } from '@/shared/ui';
import { en, my, type NotesKey } from './messages';

export function useNotesT() {
  const { locale, t: shared } = useLocale();
  const t = useCallback(
    (key: NotesKey, vars?: Readonly<Record<string, string | number>>) => {
      const template = (locale === 'my' ? my : en)[key] ?? en[key] ?? key;
      return vars === undefined
        ? template
        : template.replace(/\{(\w+)\}/g, (m, n: string) => (n in vars ? String(vars[n]) : m));
    },
    [locale],
  );
  /** Error message keys: notes catalog first, then the shared catalog, then the generic error. */
  const tError = useCallback(
    (error: { message: string; details?: readonly { path: string; issue: string }[] }): string => {
      const specific = `notes.error.${error.details?.[0]?.issue ?? ''}`;
      if (specific in en) return t(specific as NotesKey);
      if (error.message in en) return t(error.message as NotesKey);
      if (hasMessage('en', error.message))
        return createTranslator(locale)(error.message as Parameters<typeof shared>[0]);
      return shared('state.error');
    },
    [locale, shared, t],
  );
  return { t, tError, locale };
}
