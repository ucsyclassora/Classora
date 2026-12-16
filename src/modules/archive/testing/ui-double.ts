import { createContext, createElement, useContext, useState, type ReactNode } from 'react';
import type { Locale } from '@/shared/contracts';
import { createTranslator, type Translator } from '@/shared/i18n';

/**
 * Test double for `@/shared/ui`. The Foundation's Vitest config does not enable React's automatic JSX runtime,
 * so the real shared components cannot render under Vitest (see docs/proposals/member-4/FOUNDATION_CHANGE_REQUEST.md).
 * The double mirrors the public API and class names used by this module; it is for TESTS ONLY.
 */
interface Ctx {
  locale: Locale;
  setLocale(l: Locale): void;
  t: Translator;
}
const LocaleCtx = createContext<Ctx | null>(null);

export function LocaleProvider(props: { initialLocale: Locale; children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(props.initialLocale);
  return createElement(
    LocaleCtx.Provider,
    { value: { locale, setLocale, t: createTranslator(locale) } },
    props.children,
  );
}
export function useLocale(): Ctx {
  const c = useContext(LocaleCtx);
  if (c === null) throw new Error('useLocale must be used inside <LocaleProvider>');
  return c;
}
export const ThemeProvider = (props: { children: ReactNode; initialPreference?: string }) =>
  createElement('div', null, props.children);

export function LoadingState(props: { label?: string }) {
  const { t } = useLocale();
  return createElement(
    'div',
    { className: 'cl-state', role: 'status' },
    createElement('span', null, props.label ?? t('state.loading')),
  );
}
export function EmptyState(props: { title?: string; action?: ReactNode }) {
  const { t } = useLocale();
  return createElement(
    'div',
    { className: 'cl-state' },
    createElement('p', null, props.title ?? t('state.empty')),
    props.action,
  );
}
export function ErrorState(props: { message?: string; onRetry?: () => void }) {
  const { t } = useLocale();
  return createElement(
    'div',
    { className: 'cl-state cl-state--error', role: 'alert' },
    createElement('p', null, props.message ?? t('state.error')),
    props.onRetry
      ? createElement('button', { type: 'button', onClick: props.onRetry }, t('state.retry'))
      : null,
  );
}
export function PermissionDenied(props: { message?: string }) {
  const { t } = useLocale();
  return createElement(
    'div',
    { className: 'cl-state cl-state--denied', role: 'alert' },
    createElement('p', null, props.message ?? t('state.permissionDenied')),
  );
}
export function SuccessToast(props: { message?: string }) {
  const { t } = useLocale();
  return createElement(
    'div',
    { className: 'cl-toast', role: 'status' },
    props.message ?? t('state.success'),
  );
}
export const AppShell = (props: { children: ReactNode }) =>
  createElement('div', { className: 'cl-shell' }, props.children);
