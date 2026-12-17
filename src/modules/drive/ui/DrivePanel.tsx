/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatInstant } from '@/shared/i18n';
import { ErrorState, LoadingState, PermissionDenied, useLocale } from '@/shared/ui';
import type { DriveStatusDto } from '../types';
import { createDriveT, driveErrorText, type DriveMessageKey } from './messages';
import styles from './drive.module.css';

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export interface DrivePanelProps {
  /** Result token from the OAuth callback redirect (`/drive?result=…`). */
  readonly result?: string | undefined;
  readonly fetchFn?: FetchFn;
  /** Navigation seam (tests). Defaults to `window.location.assign`. */
  readonly navigate?: (url: string) => void;
  /** Set when another screen already owns the page heading. */
  readonly embedded?: boolean;
}

const RESULT_TOKENS = [
  'connected',
  'error_denied',
  'error_state',
  'error_scope',
  'error_exchange',
  'error_no_refresh_token',
  'error_folder',
  'error_unavailable',
] as const;

function safeFormat(instant: string, locale: 'en' | 'my'): string {
  try {
    return formatInstant(instant, locale);
  } catch {
    return '—';
  }
}

type Load =
  { s: 'loading' } | { s: 'denied' } | { s: 'error' } | { s: 'ready'; status: DriveStatusDto };

/** Owner-only Google Drive connection panel (F-10). Tokens never reach the browser: only a status DTO does. */
export function DrivePanel(props: DrivePanelProps) {
  const { locale } = useLocale();
  const t = useMemo(() => createDriveT(locale), [locale]);
  const doFetch = useMemo<FetchFn>(() => props.fetchFn ?? ((i, o) => fetch(i, o)), [props.fetchFn]);
  const [load, setLoad] = useState<Load>({ s: 'loading' });
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const call = useCallback(
    async <T,>(
      path: string,
      init: RequestInit = {},
    ): Promise<
      { ok: true; data: T } | { ok: false; status: number; code: string; message: string }
    > => {
      try {
        const res = await doFetch(`/api/v1/drive${path}`, { credentials: 'same-origin', ...init });
        const body = (await res.json().catch(() => null)) as {
          data?: T;
          error?: { code?: string; message?: string };
        } | null;
        if (res.ok && body?.data !== undefined) return { ok: true, data: body.data };
        return {
          ok: false,
          status: res.status,
          code: body?.error?.code ?? 'INTERNAL',
          message: body?.error?.message ?? 'error.internal',
        };
      } catch {
        return { ok: false, status: 0, code: 'NETWORK', message: 'network' };
      }
    },
    [doFetch],
  );

  const refresh = useCallback(() => {
    void call<DriveStatusDto>('/status').then((r) => {
      if (r.ok) setLoad({ s: 'ready', status: r.data });
      else setLoad(r.status === 403 && r.code === 'FORBIDDEN' ? { s: 'denied' } : { s: 'error' });
    });
  }, [call]);
  useEffect(() => {
    refresh();
  }, [refresh]);

  // Only a fixed vocabulary is ever rendered; arbitrary `?result=` text is ignored.
  const resultText =
    props.result !== undefined && (RESULT_TOKENS as readonly string[]).includes(props.result)
      ? t(`drive.result.${props.result}` as DriveMessageKey)
      : null;

  const connect = (): void => {
    setBusy(true);
    setError(null);
    void call<{ authorizationUrl: string }>('/connect/start', { method: 'POST' }).then((r) => {
      setBusy(false);
      if (r.ok)
        (props.navigate ?? ((u: string) => window.location.assign(u)))(r.data.authorizationUrl);
      else setError(driveErrorText(t, r.code, r.message));
    });
  };
  const disconnect = (): void => {
    setBusy(true);
    setError(null);
    void call<DriveStatusDto>('/disconnect', { method: 'POST' }).then((r) => {
      setBusy(false);
      setConfirm(false);
      if (r.ok) setLoad({ s: 'ready', status: r.data });
      else setError(driveErrorText(t, r.code, r.message));
    });
  };

  return (
    <div className={styles.page}>
      {props.embedded === true ? null : <h1 className={styles.title}>{t('drive.title')}</h1>}
      {props.embedded === true ? null : <p className={styles.meta}>{t('drive.intro')}</p>}
      {resultText !== null ? (
        <p role="status" className={props.result === 'connected' ? styles.ok : styles.error}>
          {resultText}
        </p>
      ) : null}
      {load.s === 'loading' ? <LoadingState compact /> : null}
      {load.s === 'denied' ? <PermissionDenied message={t('derr.auth.forbidden')} /> : null}
      {load.s === 'error' ? <ErrorState message={t('derr.generic')} onRetry={refresh} /> : null}
      {load.s === 'ready' ? (
        <section className={styles.card} aria-labelledby="drive-status-h">
          <h2 id="drive-status-h" className={styles.h2}>
            {t('drive.title')}
          </h2>
          {props.embedded === true ? <p className={styles.meta}>{t('drive.intro')}</p> : null}
          <p role="status">
            {load.status.configuration === 'disabled'
              ? t('drive.status.disabled')
              : load.status.connection === 'active'
                ? t('drive.status.active', {
                    account: load.status.accountLabel ?? '',
                    since:
                      load.status.connectedAt === null
                        ? ''
                        : safeFormat(load.status.connectedAt, locale),
                  })
                : t(`drive.status.${load.status.connection}`)}
          </p>
          <p className={styles.meta}>{t('drive.scope')}</p>
          <div className={styles.row}>
            {load.status.configuration === 'configured' && load.status.connection !== 'active' ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.primary}`}
                disabled={busy}
                onClick={connect}
              >
                {busy
                  ? t('drive.action.working')
                  : load.status.connection === 'error'
                    ? t('drive.action.reconnect')
                    : t('drive.action.connect')}
              </button>
            ) : null}
            {load.status.connection === 'active' && !confirm ? (
              <button
                type="button"
                className={`${styles.btn} ${styles.danger}`}
                onClick={() => setConfirm(true)}
              >
                {t('drive.action.disconnect')}
              </button>
            ) : null}
          </div>
          {confirm ? (
            <div className={styles.warn} role="group" aria-label={t('drive.action.disconnect')}>
              <p>{t('drive.action.confirmDisconnect')}</p>
              <div className={styles.row}>
                <button
                  type="button"
                  className={`${styles.btn} ${styles.danger}`}
                  disabled={busy}
                  onClick={disconnect}
                >
                  {t('drive.action.confirmYes')}
                </button>
                <button type="button" className={styles.btn} onClick={() => setConfirm(false)}>
                  {t('drive.action.cancel')}
                </button>
              </div>
            </div>
          ) : null}
          {error !== null ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
