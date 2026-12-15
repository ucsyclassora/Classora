/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import Link from 'next/link';
import { useState } from 'react';
import { APP_INFO } from '../app-info';
import { Preferences } from './AppShell';
import { BrandLogo } from './BrandLogo';
import { CopyIcon, GmailIcon, TelegramIcon } from './icons';
import { useLocale } from './LocaleProvider';

type Copy = 'idle' | 'copied' | 'failed';

/** Clipboard API first; older in-app browsers need the select-and-copy fallback. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/** Public page: static application details and the developer's contacts. No tracking, no third-party code. */
export function AboutView() {
  const { t } = useLocale();
  const [copy, setCopy] = useState<Copy>('idle');
  const { developer } = APP_INFO;
  return (
    <main id="main-content" className="cl-public" tabIndex={-1}>
      <div className="cl-actions">
        <Link href="/" className="cl-aboutlink">
          {t('page.goHome')}
        </Link>
        <Preferences />
      </div>
      <header className="cl-stack cl-public__head">
        <BrandLogo variant="login" />
        <h1>{t('about.title')}</h1>
        <p>
          <strong>{t(APP_INFO.taglineKey)}</strong>
        </p>
        <p>{t(APP_INFO.descriptionKey)}</p>
        <p className="cl-muted">
          {APP_INFO.organisation} · {t('about.version', { version: APP_INFO.version })}
          {APP_INFO.build === null ? '' : ` · ${t('about.build', { build: APP_INFO.build })}`}
        </p>
      </header>
      <section className="cl-card" aria-labelledby="about-features">
        <h2 id="about-features">{t('about.features')}</h2>
        <ul>
          {APP_INFO.featureKeys.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
      </section>
      <section className="cl-card" aria-labelledby="about-stack">
        <h2 id="about-stack">{t('about.stack')}</h2>
        <p>{APP_INFO.stack.join(' · ')}</p>
      </section>
      <section className="cl-card" aria-labelledby="about-privacy">
        <h2 id="about-privacy">{t('about.privacy')}</h2>
        <p>{t('about.privacyNote')}</p>
      </section>
      <section className="cl-card cl-stack" aria-labelledby="about-dev">
        <h2 id="about-dev">{t('about.developer')}</h2>
        <div className="cl-contactgrid">
          <a
            className="cl-contactbox cl-contactbox--telegram"
            href={developer.telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className="cl-contactbox__icon" aria-hidden="true">
              <TelegramIcon size={26} />
            </span>
            <span className="cl-contactbox__title">{t('about.telegram')}</span>
            <span className="cl-contactbox__hint">
              {t('about.telegram.open')}
              <span className="cl-sr-only"> ({t('about.newTab')})</span>
            </span>
          </a>
          <a className="cl-contactbox cl-contactbox--gmail" href={`mailto:${developer.email}`}>
            <span className="cl-contactbox__icon" aria-hidden="true">
              <GmailIcon size={26} />
            </span>
            <span className="cl-contactbox__title">{t('about.gmail')}</span>
            <span className="cl-contactbox__hint">{t('about.gmail.open')}</span>
          </a>
        </div>
        <div className="cl-actions">
          <button
            type="button"
            className="cl-btn cl-btn--ghost"
            onClick={() =>
              void copyText(developer.email).then((ok) => setCopy(ok ? 'copied' : 'failed'))
            }
          >
            <CopyIcon size={18} />
            {t('about.copyEmail')}
          </button>
          <span role="status">
            {copy === 'copied' ? t('about.copied') : copy === 'failed' ? t('about.copyFailed') : ''}
          </span>
        </div>
      </section>
      <p className="cl-muted">{t('about.license', { year: APP_INFO.year })}</p>
    </main>
  );
}
