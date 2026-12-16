/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatInstant } from '@/shared/i18n';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PermissionDenied,
  SuccessToast,
  useLocale,
} from '@/shared/ui';
import { confirmationPhrase } from '../domain/deletion';
import type { ArchiveRunView } from '../types';
import { createArchiveApi, type ApiResult, type ArchiveApi } from './api';
import { archiveErrorText, createArchiveT, type ArchiveT } from './messages';
import styles from './archive.module.css';

export interface ArchivePageProps {
  readonly api?: ArchiveApi;
}

const formatBytes = (n: number | null): string => {
  if (n === null) return '—';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${i === 0 ? String(v) : v.toFixed(v >= 10 ? 0 : 1)} ${u[i] ?? 'B'}`;
};

/** A malformed timestamp must never crash the page. */
function safeFormat(instant: string, locale: 'en' | 'my'): string {
  try {
    return formatInstant(instant, locale, { timeStyle: 'short' });
  } catch {
    return '—';
  }
}

type ListState =
  | { s: 'loading' }
  | { s: 'denied' }
  | { s: 'error' }
  | { s: 'ready'; runs: ArchiveRunView[]; next: string | null };

export function ArchivePage(props: ArchivePageProps) {
  const { locale } = useLocale();
  const t = useMemo(() => createArchiveT(locale), [locale]);
  const api = useMemo(() => props.api ?? createArchiveApi(), [props.api]);
  const [list, setList] = useState<ListState>({ s: 'loading' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(() => {
    void api.listRuns().then((r) => {
      if (r.ok) setList({ s: 'ready', runs: r.data, next: r.nextCursor });
      else setList(r.status === 403 ? { s: 'denied' } : { s: 'error' });
    });
  }, [api]);
  useEffect(() => {
    load();
  }, [load]);

  const replaceRun = (run: ArchiveRunView): void =>
    setList((l) =>
      l.s === 'ready' ? { ...l, runs: l.runs.map((x) => (x.id === run.id ? run : x)) } : l,
    );
  const selected = list.s === 'ready' ? list.runs.find((r) => r.id === selectedId) : undefined;

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>{t('archive.title')}</h1>
      {list.s === 'loading' ? <LoadingState /> : null}
      {list.s === 'denied' ? <PermissionDenied message={t('aerr.auth.forbidden')} /> : null}
      {list.s === 'error' ? <ErrorState message={t('aerr.generic')} onRetry={load} /> : null}
      {list.s === 'ready' && list.runs.length === 0 ? (
        <EmptyState title={t('archive.empty')} />
      ) : null}
      {list.s === 'ready' && list.runs.length > 0 ? (
        selected === undefined ? (
          <section className={styles.card} aria-labelledby="arch-h">
            <h2 id="arch-h" className={styles.h2}>
              {t('archive.runs')}
            </h2>
            <ul className={styles.list}>
              {list.runs.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    className={styles.btn}
                    style={{ width: '100%', textAlign: 'start' }}
                    onClick={() => setSelectedId(r.id)}
                  >
                    <strong>{r.yearLabel}</strong>{' '}
                    <span className={styles.meta}>{t(`archive.state.${r.state}`)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : (
          <RunDetail
            t={t}
            api={api}
            run={selected}
            locale={locale}
            onBack={() => setSelectedId(null)}
            onChanged={replaceRun}
            toast={(m) => {
              setToast(m);
              setTimeout(() => setToast(null), 3000);
            }}
          />
        )
      ) : null}
      {toast !== null ? <SuccessToast message={toast} /> : null}
    </div>
  );
}

function Result({
  t,
  state,
}: {
  t: ArchiveT;
  state: 'passed' | 'failed' | 'completed' | 'pending';
}) {
  const cls = state === 'failed' ? styles.bad : state === 'pending' ? '' : styles.ok;
  return <span className={`${styles.badge} ${cls}`}>{t(`archive.result.${state}`)}</span>;
}

function RunDetail(props: {
  t: ArchiveT;
  api: ArchiveApi;
  run: ArchiveRunView;
  locale: 'en' | 'my';
  onBack: () => void;
  onChanged: (r: ArchiveRunView) => void;
  toast: (m: string) => void;
}) {
  const { t, api, run } = props;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = (name: string, call: () => Promise<ApiResult<ArchiveRunView>>): void => {
    if (busy !== null) return;
    setBusy(name);
    setError(null);
    void call().then((r) => {
      setBusy(null);
      if (r.ok) {
        props.onChanged(r.data);
        props.toast(t('archive.toast.done'));
      } else setError(archiveErrorText(t, r.code, r.message));
    });
  };

  const backup = run.backup;
  const dbState = backup?.database?.state;
  const driveState = backup?.drive?.state;
  const fmt = (i: string): string => safeFormat(i, props.locale);
  const btn = (name: string, label: string, call: () => Promise<ApiResult<ArchiveRunView>>) => (
    <button
      type="button"
      className={`${styles.btn} ${styles.primary}`}
      disabled={busy !== null}
      onClick={() => act(name, call)}
    >
      {busy === name ? t('archive.action.working') : label}
    </button>
  );

  return (
    <section className={styles.card} aria-labelledby="run-h">
      <div className={styles.row}>
        <button type="button" className={`${styles.btn} cl-back`} onClick={props.onBack}>
          {t('archive.back')}
        </button>
        <h2 id="run-h" className={`${styles.h2} ${styles.grow}`}>
          {run.yearLabel}
        </h2>
        <span className={`${styles.badge} ${run.state === 'failed' ? styles.bad : ''}`}>
          {t(`archive.state.${run.state}`)}
        </span>
      </div>
      {run.failureReason !== null ? (
        <p className={styles.error}>{t('archive.failure', { reason: run.failureReason })}</p>
      ) : null}

      <ol className={styles.steps} aria-label={t('archive.title')}>
        <li className={`${styles.step} cl-back`}>
          <strong>{t('archive.step.backup')}</strong>
          {backup === null ? (
            <Result t={t} state="pending" />
          ) : (
            <Result
              t={t}
              state={
                dbState === 'failed' || driveState === 'failed'
                  ? 'failed'
                  : dbState === 'completed' && driveState === 'completed'
                    ? 'completed'
                    : 'pending'
              }
            />
          )}
          {backup?.drive?.fileCount != null ? (
            <span className={styles.meta}>
              {t('archive.files', {
                count: backup.drive.fileCount,
                size: formatBytes(backup.drive.totalBytes),
              })}
            </span>
          ) : null}
        </li>
        <li className={styles.step}>
          <strong>{t('archive.step.verify')}</strong>
          <Result t={t} state={run.verification?.state ?? 'pending'} />
          {run.verification !== null ? (
            <span className={styles.meta}>{fmt(run.verification.verifiedAt)}</span>
          ) : null}
        </li>
        <li className={styles.step}>
          <strong>{t('archive.step.restore')}</strong>
          <Result t={t} state={run.restoreTest?.state ?? 'pending'} />
          {run.restoreTest !== null ? (
            <span className={styles.meta}>{fmt(run.restoreTest.testedAt)}</span>
          ) : null}
        </li>
        <li className={styles.step}>
          <strong>{t('archive.step.retention')}</strong>
          {run.retention === null ? (
            <Result t={t} state="pending" />
          ) : (
            <span className={styles.meta}>
              {t('archive.retention.window', {
                start: fmt(run.retention.startedAt),
                end: fmt(run.retention.expiresAt),
              })}
            </span>
          )}
        </li>
        <li className={styles.step}>
          <strong>{t('archive.step.deletion')}</strong>
          {run.state === 'deleted' ? (
            <Result t={t} state="completed" />
          ) : (
            <Result t={t} state="pending" />
          )}
        </li>
      </ol>

      <div className={`${styles.row} cl-back`}>
        {run.state === 'frozen' || run.state === 'failed'
          ? btn('backup', t('archive.action.backup'), () => api.backup(run.id, crypto.randomUUID()))
          : null}
        {run.state === 'verifying'
          ? btn('verify', t('archive.action.verify'), () => api.verify(run.id))
          : null}
        {run.state === 'restore_testing'
          ? btn('restore', t('archive.action.restore'), () => api.restoreTest(run.id))
          : null}
        {run.state === 'retention_pending'
          ? btn('retention', t('archive.action.retention'), () => api.startRetention(run.id))
          : null}
      </div>

      {run.retention?.eligibleForDeletionRequest === true &&
      run.deletion === null &&
      (run.state === 'retention_running' || run.state === 'retention_expired') ? (
        <DeletionRequest t={t} api={api} run={run} onChanged={props.onChanged} onError={setError} />
      ) : null}
      {run.deletion !== null ? (
        <DeletionPanel
          t={t}
          api={api}
          run={run}
          locale={props.locale}
          onChanged={props.onChanged}
          toast={props.toast}
        />
      ) : null}
      {run.state === 'deleted' ? <p role="status">{t('archive.deletion.done')}</p> : null}
      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function DeletionRequest(props: {
  t: ArchiveT;
  api: ArchiveApi;
  run: ArchiveRunView;
  onChanged: (r: ArchiveRunView) => void;
  onError: (m: string | null) => void;
}) {
  const { t } = props;
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={`${styles.btn} ${styles.danger}`}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        props.onError(null);
        void props.api.requestDeletion(props.run.id).then(async (r) => {
          if (!r.ok) {
            setBusy(false);
            props.onError(archiveErrorText(t, r.code, r.message));
            return;
          }
          const fresh = await props.api.getRun(props.run.id);
          setBusy(false);
          if (fresh.ok) props.onChanged(fresh.data);
        });
      }}
    >
      {t('archive.action.requestDeletion')}
    </button>
  );
}

/**
 * Approve / execute. The typed phrase check here is a convenience that keeps the button disabled; the SERVER
 * re-checks the phrase, the Owner role, a fresh login, the retention clock and the evidence on every call.
 */
function DeletionPanel(props: {
  t: ArchiveT;
  api: ArchiveApi;
  run: ArchiveRunView;
  locale: 'en' | 'my';
  onChanged: (r: ArchiveRunView) => void;
  toast: (m: string) => void;
}) {
  const { t, run } = props;
  const deletion = run.deletion;
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmExec, setConfirmExec] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (deletion === null) return null;
  const phrase = confirmationPhrase(run.yearLabel);
  const matches = typed.normalize('NFC').trim() === phrase;
  const refresh = async (): Promise<void> => {
    const fresh = await props.api.getRun(run.id);
    if (fresh.ok) props.onChanged(fresh.data);
  };
  const handle = (r: ApiResult<unknown>): boolean => {
    setBusy(false);
    if (r.ok) return true;
    setError(archiveErrorText(t, r.code, r.message));
    return false;
  };

  return (
    <div className={styles.warn} role="group" aria-labelledby="del-h">
      <h3 id="del-h" className={styles.h2}>
        {t('archive.deletion.title')}
      </h3>
      <p>{t('archive.deletion.warning')}</p>
      {deletion.state === 'requested' ? (
        <>
          <p className={styles.meta}>{t('archive.deletion.requested')}</p>
          <label className={styles.label}>
            {t('archive.deletion.type', { phrase })}
            <input
              className={styles.input}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              spellCheck={false}
            />
          </label>
          <button
            type="button"
            className={`${styles.btn} ${styles.danger}`}
            disabled={!matches || busy}
            onClick={() => {
              setBusy(true);
              setError(null);
              void props.api
                .approveDeletion(deletion.id, typed.normalize('NFC').trim())
                .then(async (r) => {
                  if (handle(r)) {
                    setTyped('');
                    await refresh();
                  }
                });
            }}
          >
            {t('archive.action.approve')}
          </button>
        </>
      ) : null}
      {deletion.state === 'approved' ? (
        <>
          {deletion.approvalValidUntil !== null ? (
            <p className={styles.meta}>
              {t('archive.deletion.validUntil', {
                when: safeFormat(deletion.approvalValidUntil, props.locale),
              })}
            </p>
          ) : null}
          {!confirmExec ? (
            <button
              type="button"
              className={`${styles.btn} ${styles.danger}`}
              onClick={() => setConfirmExec(true)}
            >
              {t('archive.action.execute')}
            </button>
          ) : (
            <div className={styles.row}>
              <button
                type="button"
                className={`${styles.btn} ${styles.danger}`}
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  setError(null);
                  void props.api.executeDeletion(deletion.id).then(async (r) => {
                    if (handle(r)) {
                      props.toast(t('archive.deletion.done'));
                      await refresh();
                    }
                  });
                }}
              >
                {t('archive.action.execute')}
              </button>
              <button type="button" className={styles.btn} onClick={() => setConfirmExec(false)}>
                {t('archive.cancel')}
              </button>
            </div>
          )}
        </>
      ) : null}
      {error !== null ? (
        <p className={styles.error} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
