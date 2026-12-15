'use client';
import { useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useLocale } from '@/shared/ui';
import type { ActionResult, FormAction } from '../action-result';
import styles from './classroom.module.css';
import { createClassroomT } from './messages';

export interface FieldDef {
  name: string;
  /** Already-translated label (the page translates on the server). */
  label: string;
  type: 'text' | 'date' | 'textarea' | 'select' | 'checkbox' | 'checkboxgroup' | 'hidden';
  required?: boolean;
  hint?: string;
  autoComplete?: string;
  maxLength?: number;
  minLength?: number;
  defaultValue?: string;
  defaultChecked?: boolean;
  options?: readonly { value: string; label: string; checked?: boolean }[];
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
  const { action, fields, submitLabel, confirmText, destructive, resetOnSuccess, compact, footer } =
    props;
  const { locale } = useLocale();
  const t = createClassroomT(locale);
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
        if (f.type === 'checkboxgroup') {
          return (
            <fieldset key={f.name} className={styles.group}>
              <legend className={styles.label}>{f.label}</legend>
              {(f.options ?? []).map((o) => (
                <label key={o.value} className={styles.checkRow}>
                  <input
                    type="checkbox"
                    name={f.name}
                    value={o.value}
                    defaultChecked={o.checked ?? false}
                  />
                  <span>{o.label}</span>
                </label>
              ))}
            </fieldset>
          );
        }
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
              <input
                id={id}
                name={f.name}
                type={f.type}
                className={styles.input}
                required={f.required}
                maxLength={f.maxLength}
                minLength={f.minLength}
                autoComplete={f.autoComplete}
                defaultValue={f.defaultValue}
                aria-invalid={invalid}
                aria-describedby={f.hint ? `${id}-hint` : undefined}
              />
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
