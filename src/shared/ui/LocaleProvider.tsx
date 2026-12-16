'use client';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Locale } from '@/shared/contracts';
import { LOCALE_COOKIE } from '../i18n/config';
import { createTranslator, type Translator } from '../i18n/translate';

interface LocaleContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: Translator;
}
const LocaleContext = createContext<LocaleContextValue | null>(null);

/** English/Burmese scaffolding. Unicode Myanmar text only (Zawgyi is not supported). */
export function LocaleProvider(props: {
  initialLocale: Locale;
  onLocaleChange?: (next: Locale) => void;
  children: ReactNode;
}) {
  const { initialLocale, onLocaleChange, children } = props;
  const [locale, setLocaleState] = useState<Locale>(initialLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const setLocale = useCallback(
    (next: Locale) => {
      setLocaleState(next);
      document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`;
      onLocaleChange?.(next);
    },
    [onLocaleChange],
  );

  const value = useMemo(
    () => ({ locale, setLocale, t: createTranslator(locale) }),
    [locale, setLocale],
  );
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (ctx === null) throw new Error('useLocale must be used inside <LocaleProvider>');
  return ctx;
}
