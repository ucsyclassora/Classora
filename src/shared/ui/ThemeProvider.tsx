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
import type { ThemePreference } from '@/shared/contracts';
import { THEME_COOKIE } from '../i18n/config';

interface ThemeContextValue {
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
}
const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * Light/dark/system theme via `data-theme` on <html> (CSS variables do the rest). The initial value comes
 * from the server (profile preference or cookie); `onPreferenceChange` lets the identity module persist it
 * to the profile. The cookie only mirrors the preference so the first paint matches (no auth data in it).
 */
export function ThemeProvider(props: {
  initialPreference: ThemePreference;
  onPreferenceChange?: (next: ThemePreference) => void;
  children: ReactNode;
}) {
  const { initialPreference, onPreferenceChange, children } = props;
  const [preference, setPreferenceState] = useState<ThemePreference>(initialPreference);

  useEffect(() => {
    document.documentElement.dataset.theme = preference;
  }, [preference]);

  const setPreference = useCallback(
    (next: ThemePreference) => {
      setPreferenceState(next);
      document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; SameSite=Lax`;
      onPreferenceChange?.(next);
    },
    [onPreferenceChange],
  );

  const value = useMemo(() => ({ preference, setPreference }), [preference, setPreference]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (ctx === null) throw new Error('useTheme must be used inside <ThemeProvider>');
  return ctx;
}
