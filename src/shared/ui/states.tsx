'use client';
import type { ReactNode } from 'react';
import { useLocale } from './LocaleProvider';

/** Required states every module must use (loading / empty / error / permission denied / success). */
export function LoadingState(props: { label?: string; compact?: boolean }) {
  const { t } = useLocale();
  return (
    <div
      className={`cl-state cl-loading${props.compact === true ? ' cl-loading--compact' : ''}`}
      role="status"
      aria-live="polite"
    >
      <div className="cl-loading__pill">
        <span className="cl-dots" aria-hidden="true">
          <b />
          <b />
          <b />
        </span>
        <span className="cl-loading__label">{props.label ?? t('state.loading')}</span>
      </div>
    </div>
  );
}

export function EmptyState(props: { title?: string; action?: ReactNode }) {
  const { t } = useLocale();
  return (
    <div className="cl-state">
      <p>{props.title ?? t('state.empty')}</p>
      {props.action}
    </div>
  );
}

export function ErrorState(props: { message?: string; onRetry?: () => void }) {
  const { t } = useLocale();
  return (
    <div className="cl-state cl-state--error" role="alert">
      <p>{props.message ?? t('state.error')}</p>
      {props.onRetry ? (
        <button type="button" className="cl-btn cl-btn--ghost" onClick={props.onRetry}>
          {t('state.retry')}
        </button>
      ) : null}
    </div>
  );
}

export function PermissionDenied(props: { message?: string }) {
  const { t } = useLocale();
  return (
    <div className="cl-state cl-state--denied" role="alert">
      <p>{props.message ?? t('state.permissionDenied')}</p>
    </div>
  );
}

export function SuccessToast(props: { message?: string }) {
  const { t } = useLocale();
  return (
    <div className="cl-toast" role="status" aria-live="polite">
      {props.message ?? t('state.success')}
    </div>
  );
}
