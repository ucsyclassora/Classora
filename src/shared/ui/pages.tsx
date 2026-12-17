/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import Link from 'next/link';
import { BrandLogo } from './BrandLogo';
import { InfoIcon } from './icons';
import { useLocale } from './LocaleProvider';

export function SkipLink() {
  const { t } = useLocale();
  return (
    <a className="cl-skip" href="#main-content">
      {t('shell.skip')}
    </a>
  );
}

export function AboutLink() {
  const { t } = useLocale();
  return (
    <Link href="/about" className="cl-aboutlink" aria-label={t('nav.about')} title={t('nav.about')}>
      <InfoIcon size={20} />
    </Link>
  );
}

export function NotFoundView() {
  const { t } = useLocale();
  return (
    <div id="main-content" className="cl-splash" tabIndex={-1}>
      <BrandLogo variant="hero" />
      <h1>{t('page.notFound.title')}</h1>
      <p>{t('page.notFound.body')}</p>
      <Link href="/" className="cl-btn">
        {t('page.goHome')}
      </Link>
    </div>
  );
}

/** Route error boundary. Shows the digest only, never the error text. */
export function PageError(props: { digest?: string | undefined; onRetry: () => void }) {
  const { t } = useLocale();
  return (
    <div className="cl-splash" role="alert">
      <BrandLogo variant="hero" />
      <h1>{t('page.error.title')}</h1>
      {props.digest === undefined ? null : (
        <p className="cl-muted">{t('error.requestId', { id: props.digest })}</p>
      )}
      <button type="button" className="cl-btn" onClick={props.onRetry}>
        {t('state.retry')}
      </button>
    </div>
  );
}
