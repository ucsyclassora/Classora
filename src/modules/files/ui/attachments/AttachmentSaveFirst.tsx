/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useMemo } from 'react';
import { createTranslator } from '@/shared/i18n';
import { useLocale } from '@/shared/ui';

/** Shown on "new" forms: files can only be attached once the item has an id. */
export function AttachmentSaveFirst() {
  const { locale } = useLocale();
  const t = useMemo(() => createTranslator(locale), [locale]);
  return <p className="cl-muted">{t('attach.saveFirst')}</p>;
}
