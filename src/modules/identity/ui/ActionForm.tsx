'use client';
import { useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useLocale } from '@/shared/ui';
import type { ActionResult, FormAction } from '../action-result';
import styles from './identity.module.css';
import { createIdentityT } from './messages';

export interface FieldDef {
  name: string;
  /** Already-translated label (the page translates on the server). */
  label: string;
  type: 'text' | 'email' | 'password' | 'textarea' | 'select' | 'checkbox' | 'hidden';
  required?: boolean;
  hint?: string;
  autoComplete?: string;
  maxLength?: number;
  minLength?: number;
  defaultValue?: string;
  defaultChecked?: boolean;
  options?: readonly { value: string; label: string }[];
}

/**
 * One generic accessible form for every Server Action in this module. The action is passed as a prop from a server
 * component, so no server-only code is ever imported here. Shows loading, success (role=status) and error
 * (role=alert) states and locks the button while working.
 */
export function ActionForm(props: {
  action: FormAction;
  fields: readonly FieldDef[];
  submitLabel: string;
  confirmText?: string;
  destructive?: boolean;
  resetOnSuccess?: boolean;
  compact?: boolean;
  footer?: ReactNode;
}) {
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const { action, fields, submitLabel, confirmText, destructive, resetOnSuccess, compact, footer } =
    props;
  const { locale } = useLocale();
  const t = createIdentityT(locale);
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<ActionResult | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const uid = useId();

  const failed = result !== null && !result.ok ? result : null;
  const succeeded = result !== null && result.ok ? result : null;

  return (
    <form
      ref={formRef}
      className={styles.form}
      noValidate={false}
      onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (pending) return;
        if (confirmText !== undefined && !window.confirm(confirmText)) return;
        const data = new FormData(event.currentTarget);
        startTransition(async () => {
          const r = await action(data);
          setResult(r);
          if (r.ok && resetOnSuccess === true) formRef.current?.reset();
        });
      }}
    >
      {fields.map((f) => {
        const id = `${uid}-${f.name}`;
        const invalid = failed?.fieldErrors?.[f.name] !== undefined;
        if (f.type === 'hidden')
          return (
            <input key={f.name} type="hidden" name={f.name} defaultValue={f.defaultValue ?? ''} />
          );
        if (f.type === 'checkbox') {
          return (
            <label key={f.name} className={styles.checkRow} htmlFor={id}>
              <input
                id={id}
                type="checkbox"
                name={f.name}
                defaultChecked={f.defaultChecked ?? false}
              />
              <span>{f.label}</span>
            </label>
          );
        }
        return (
          <div key={f.name} className={styles.field}>
            <label className={styles.label} htmlFor={id}>
              {f.label}
            </label>
            {f.type === 'textarea' ? (
              <textarea
                id={id}
                name={f.name}
                className={styles.textarea}
                required={f.required}
                maxLength={f.maxLength}
                defaultValue={f.defaultValue}
                aria-invalid={invalid}
              />
            ) : f.type === 'select' ? (
              <select
                id={id}
                name={f.name}
                className={styles.select}
                required={f.required}
                defaultValue={f.defaultValue}
                aria-invalid={invalid}
              >
                {(f.options ?? []).map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <span className={styles.inputWrap}>
                <input
                  id={id}
                  name={f.name}
                  type={f.type === 'password' && shown[f.name] ? 'text' : f.type}
                  className={styles.input}
                  required={f.required}
                  maxLength={f.maxLength}
                  minLength={f.minLength}
                  autoComplete={f.autoComplete}
                  defaultValue={f.defaultValue}
                  aria-invalid={invalid}
                  aria-describedby={f.hint ? `${id}-hint` : undefined}
                  {...(f.type === 'email'
                    ? { inputMode: 'email' as const, autoCapitalize: 'none', spellCheck: false }
                    : {})}
                />
                {f.type === 'password' ? (
                  <button
                    type="button"
                    className={styles.eye}
                    aria-label={shown[f.name] ? 'Hide password' : 'Show password'}
                    aria-pressed={Boolean(shown[f.name])}
                    onClick={() => setShown((v) => ({ ...v, [f.name]: !v[f.name] }))}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      width="22"
                      height="22"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                      <circle cx="12" cy="12" r="3" />
                      {shown[f.name] ? null : <path d="M4 20 20 4" />}
                    </svg>
                  </button>
                ) : null}
              </span>
            )}
            {f.hint ? (
              <span id={`${id}-hint`} className={styles.hint}>
                {f.hint}
              </span>
            ) : null}
          </div>
        );
      })}

      {failed ? (
        <p role="alert" className={styles.error}>
          {t(failed.messageKey)}
        </p>
      ) : null}
      {succeeded?.message ? (
        <p role="status" className={styles.success}>
          {t(succeeded.message)}
        </p>
      ) : null}

      <div className={styles.row}>
        <button
          type="submit"
          className={`cl-btn ${destructive ? styles.danger : ''}`}
          disabled={pending}
          aria-busy={pending}
          style={compact ? { minHeight: 44 } : undefined}
        >
          {pending ? t('form.working') : submitLabel}
        </button>
        {footer}
      </div>
    </form>
  );
}
