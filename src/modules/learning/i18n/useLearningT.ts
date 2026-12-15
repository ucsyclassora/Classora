'use client';
import { useCallback } from 'react';
import { createTranslator, hasMessage } from '@/shared/i18n';
import { useLocale } from '@/shared/ui';
import { LEARNING_LOCALES, type LearningMessageKey } from './messages';

export type LearningTranslator = (
  key: LearningMessageKey,
  vars?: Readonly<Record<string, string | number>>,
) => string;

/** Module translator bound to the active locale; falls back to English then to the key. */
export interface ActionErrorLike {
  readonly message: string;
  readonly details?: readonly { path: string; issue: string }[];
}

export function useLearningT(): {
  t: LearningTranslator;
  locale: 'en' | 'my';
  tError: (messageKey: string) => string;
  tAction: (error: ActionErrorLike) => string;
} {
  const { locale, t: shared } = useLocale();
  const t = useCallback<LearningTranslator>(
    (key, vars) => {
      const template = LEARNING_LOCALES[locale][key] ?? LEARNING_LOCALES.en[key] ?? key;
      return vars === undefined
        ? template
        : template.replace(/\{(\w+)\}/g, (m, n: string) => (n in vars ? String(vars[n]) : m));
    },
    [locale],
  );
  /** AppError.message is a message KEY: module key first, then the shared catalog, then a generic error. */
  const tError = useCallback(
    (messageKey: string): string => {
      if (messageKey in LEARNING_LOCALES.en) return t(messageKey as LearningMessageKey);
      if (hasMessage('en', messageKey))
        return createTranslator(locale)(messageKey as Parameters<typeof shared>[0]);
      return shared('state.error');
    },
    [locale, shared, t],
  );
  /** Prefer the specific module issue (e.g. `past_due`) over the generic message key (`validation.failed`). */
  const tAction = useCallback(
    (error: ActionErrorLike): string => {
      const issue = error.details?.[0]?.issue;
      if (issue !== undefined && `learning.error.${issue}` in LEARNING_LOCALES.en)
        return t(`learning.error.${issue}` as LearningMessageKey);
      return tError(error.message);
    },
    [t, tError],
  );
  return { t, locale, tError, tAction };
}
export type { LearningMessageKey };
