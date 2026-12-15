/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { classoraApi, type ClassoraApi } from '@/shared/api-client';
import type { PersonalDriveStatus } from '@/shared/contracts';
import { createTranslator, formatInstant, type MessageKey } from '@/shared/i18n';
import { useLocale } from '@/shared/ui';
import { ConfirmDialog } from '@/shared/ui/Dialog';

export type PersonalDriveApi = Pick<
  ClassoraApi,
  'driveStatus' | 'driveConnectStart' | 'driveDisconnect'
>;

export interface PersonalDrivePanelProps {
  /** Result token from the personal OAuth callback (`/drive?personal=…`). Only fixed values are shown. */
  readonly result?: string | undefined;
  readonly api?: PersonalDriveApi;
  /** Navigation seam (tests). Defaults to `window.location.assign`. */
  readonly navigate?: (url: string) => void;
}

type Load =
  { s: 'loading' } | { s: 'error'; key: MessageKey } | { s: 'ready'; status: PersonalDriveStatus };

/** Every member's own Google Drive, used for private files. Tokens never reach the browser. */
export function PersonalDrivePanel(props: PersonalDrivePanelProps) {
  const api = props.api ?? classoraApi;
  const { locale } = useLocale();
  const t = useMemo(() => createTranslator(locale), [locale]);
  const [load, setLoad] = useState<Load>({ s: 'loading' });
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<MessageKey | null>(null);

  const refresh = useCallback(async () => {
    const r = await api.driveStatus();
    setLoad(r.ok ? { s: 'ready', status: r.data } : { s: 'error', key: r.error.messageKey });
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const connect = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const r = await api.driveConnectStart();
    // The address comes from our own server, but only ever follow an https URL.
    if (r.ok && r.data.authorizationUrl.startsWith('https://')) {
      (props.navigate ?? ((url: string) => window.location.assign(url)))(r.data.authorizationUrl);
      return; // stay disabled while the browser leaves
    }
    setError(r.ok ? 'drive.personal.result.failed' : r.error.messageKey);
    setBusy(false);
  };

  const disconnect = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    const r = await api.driveDisconnect();
    if (r.ok) setConfirm(false);
    else setError(r.error.messageKey);
    await refresh();
    setBusy(false);
  };

  const result =
    props.result === 'connected'
      ? ({ ok: true, key: 'drive.personal.result.connected' } as const)
      : props.result === 'failed'
        ? ({ ok: false, key: 'drive.personal.result.failed' } as const)
        : null;

  const status = load.s === 'ready' ? load.status : null;

  return (
    <section className="cl-card cl-stack" aria-labelledby="pdrive-h">
      <h1 id="pdrive-h">{t('drive.personal.title')}</h1>
      <p>{t('drive.personal.intro')}</p>
      {result === null ? null : (
        <p role="status" className={result.ok ? 'cl-success' : 'cl-error'}>
          {t(result.key)}
        </p>
      )}
      {load.s === 'loading' ? <p role="status">{t('state.loading')}</p> : null}
      {load.s === 'error' ? (
        <div role="alert">
          <p className="cl-error">{t(load.key)}</p>
          <button type="button" className="cl-btn cl-btn--ghost" onClick={() => void refresh()}>
            {t('state.retry')}
          </button>
        </div>
      ) : null}
      {status === null ? null : (
        <>
          <p role="status">
            <strong>
              {status.state === 'active'
                ? t('drive.personal.active', { email: status.googleEmail ?? '' })
                : status.state === 'error'
                  ? t('drive.personal.error')
                  : status.state === 'revoked'
                    ? t('drive.personal.revoked')
                    : t('drive.personal.not_connected')}
            </strong>
          </p>
          {status.state === 'active' && status.connectedAt !== null ? (
            <p className="cl-muted">
              {t('drive.personal.since', { when: formatInstant(status.connectedAt, locale) })}
            </p>
          ) : null}
          {status.oauthConfigured ? null : (
            <p className="cl-muted" id="pdrive-unconfigured">
              {t('drive.personal.notConfigured')}
            </p>
          )}
          <div className="cl-actions">
            {status.state === 'active' ? (
              <button
                type="button"
                className="cl-btn cl-btn--danger"
                disabled={busy}
                onClick={() => setConfirm(true)}
              >
                {t('drive.personal.disconnect')}
              </button>
            ) : (
              <button
                type="button"
                className="cl-btn"
                disabled={busy || !status.oauthConfigured}
                aria-describedby={status.oauthConfigured ? undefined : 'pdrive-unconfigured'}
                onClick={() => void connect()}
              >
                {busy
                  ? t('drive.personal.working')
                  : status.state === 'error'
                    ? t('drive.personal.reconnect')
                    : t('drive.personal.connect')}
              </button>
            )}
          </div>
        </>
      )}
      {error === null || confirm ? null : (
        <p role="alert" className="cl-error">
          {t(error)}
        </p>
      )}
      <p className="cl-muted">{t('drive.personal.stored')}</p>
      <p className="cl-muted">{t('drive.personal.privacy')}</p>
      {confirm ? (
        <ConfirmDialog
          title={t('drive.personal.confirmTitle')}
          body={t('drive.personal.confirmBody')}
          confirmLabel={t('drive.personal.disconnect')}
          cancelLabel={t('shell.cancel')}
          closeLabel={t('shell.close')}
          busy={busy}
          error={error === null ? null : t(error)}
          onConfirm={() => void disconnect()}
          onCancel={() => {
            setConfirm(false);
            setError(null);
          }}
        />
      ) : null}
    </section>
  );
}
