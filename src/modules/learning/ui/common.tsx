'use client';
import { useId, useState, useTransition, type ReactNode } from 'react';
import { ErrorState, PermissionDenied } from '@/shared/ui';
import { useLearningT } from '../i18n/useLearningT';
import type { ActionResult } from './actionResult';
import styles from './learning.module.css';

export { styles };

export function Badge(props: { children: ReactNode; tone?: 'warn' | 'ok' }) {
  const tone =
    props.tone === 'warn'
      ? ` ${styles.badgeWarn}`
      : props.tone === 'ok'
        ? ` ${styles.badgeOk}`
        : '';
  return <span className={`${styles.badge}${tone}`}>{props.children}</span>;
}

export function Field(props: {
  label: string;
  hint?: string;
  children: (id: string, describedBy: string | undefined) => ReactNode;
}) {
  const id = useId();
  const hintId = props.hint === undefined ? undefined : `${id}-hint`;
  return (
    <div className={styles.field}>
      <label htmlFor={id}>{props.label}</label>
      {props.children(id, hintId)}
      {props.hint === undefined ? null : (
        <span id={hintId} className={styles.muted}>
          {props.hint}
        </span>
      )}
    </div>
  );
}

/** Renders the right required state for a failed page load (never raw error text). */
export function PageFailure(props: { code: string; message: string }) {
  const { t, tError } = useLearningT();
  if (
    props.code === 'FORBIDDEN' ||
    props.code.startsWith('ACCOUNT_') ||
    props.code === 'UNAUTHENTICATED'
  )
    return <PermissionDenied />;
  if (props.code === 'SERVICE_UNAVAILABLE')
    return <ErrorState message={t('learning.page.notWired')} />;
  return <ErrorState message={tError(props.message)} />;
}

/** Shared pending/error/success handling for a single action. `status` is announced politely to assistive tech. */
export function useRunAction() {
  const { tAction } = useLearningT();
  const [pending, start] = useTransition();
  const [state, setState] = useState<
    { kind: 'idle' } | { kind: 'ok'; message: string } | { kind: 'error'; message: string }
  >({ kind: 'idle' });
  function run<T>(action: () => Promise<ActionResult<T>>, onOk: (value: T) => string): void {
    start(async () => {
      try {
        const result = await action();
        setState(
          result.ok
            ? { kind: 'ok', message: onOk(result.value) }
            : { kind: 'error', message: tAction(result.error) },
        );
      } catch {
        setState({ kind: 'error', message: tAction({ message: 'state.error' }) });
      }
    });
  }
  return { pending, state, run };
}

export function Status(props: { state: ReturnType<typeof useRunAction>['state'] }) {
  if (props.state.kind === 'idle') return <div aria-live="polite" />;
  return (
    <p
      role={props.state.kind === 'error' ? 'alert' : 'status'}
      className={props.state.kind === 'error' ? styles.alertError : styles.alertOk}
    >
      {props.state.message}
    </p>
  );
}
