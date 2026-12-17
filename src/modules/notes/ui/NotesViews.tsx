'use client';
import { useId, useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { ErrorState, EmptyState, PermissionDenied } from '@/shared/ui';
import { useNotesT } from '../i18n/useNotesT';
import type { NotesKey } from '../i18n/messages';
import styles from './notes.module.css';

export interface NoteItem {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly visibility: 'private' | 'shared' | 'class';
  readonly sharedWith: readonly string[];
  readonly isOwner: boolean;
  readonly readOnly: boolean;
}
export type NoteActionResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly error: {
        readonly code: string;
        readonly message: string;
        readonly details?: readonly { path: string; issue: string }[];
      };
    };
export interface NoteFormValues {
  readonly title: string;
  readonly body: string;
  readonly visibility: NoteItem['visibility'];
}
const SCOPES = ['mine', 'shared', 'class'] as const;

export function NotesFailure(props: { code: string }) {
  const { t } = useNotesT();
  if (
    props.code === 'FORBIDDEN' ||
    props.code.startsWith('ACCOUNT_') ||
    props.code === 'UNAUTHENTICATED'
  )
    return <PermissionDenied />;
  if (props.code === 'SERVICE_UNAVAILABLE') return <ErrorState message={t('notes.notWired')} />;
  if (props.code === 'NO_ACTIVE_YEAR')
    return (
      <EmptyState
        title={t('notes.noYear')}
        action={
          <a className="cl-btn cl-btn--sm" href="/classroom?tab=years">
            {t('notes.noYearCta')}
          </a>
        }
      />
    );
  return <ErrorState />;
}

export function NotesList(props: {
  scope: (typeof SCOPES)[number];
  notes: readonly NoteItem[];
  yearId: string;
}) {
  const { t } = useNotesT();
  return (
    <section className={styles.page} aria-labelledby="notes-h">
      <div className={styles.header}>
        <h1 id="notes-h" className={styles.title}>
          {t('notes.title')}
        </h1>
        <a className="cl-btn" href={`/notes/new?yearId=${props.yearId}`}>
          {t('notes.new')}
        </a>
      </div>
      <nav className={styles.tabs} aria-label={t('notes.title')}>
        {SCOPES.map((s) => (
          <a
            key={s}
            href={`/notes?yearId=${props.yearId}&scope=${s}`}
            className={`${styles.tab}${s === props.scope ? ` ${styles.tabActive}` : ''}`}
            aria-current={s === props.scope ? 'page' : undefined}
          >
            {t(`notes.tab.${s}` as NotesKey)}
          </a>
        ))}
      </nav>
      <p className={styles.muted}>{t('notes.privacyNote')}</p>
      {props.notes.length === 0 ? (
        <EmptyState title={t('notes.empty')} />
      ) : (
        <ul className={styles.list}>
          {props.notes.map((n) => (
            <li key={n.id} className={styles.card}>
              <a className={styles.link} href={`/notes/${n.id}`}>
                <strong>{n.title}</strong>
              </a>
              <span className={styles.badge}>
                {t(`notes.visibility.${n.visibility}` as NotesKey)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function NoteEditor(props: {
  note: NoteItem | null;
  archived: boolean;
  candidates: readonly { id: string; label: string }[];
  save: (values: NoteFormValues) => Promise<NoteActionResult>;
  saveShares?: (userIds: readonly string[]) => Promise<NoteActionResult>;
  remove?: () => Promise<NoteActionResult>;
  /** Filled by the route with the shared attachment component. */
  attachments?: ReactNode;
}) {
  const { t, tError } = useNotesT();
  const [pending, start] = useTransition();
  const [status, setStatus] = useState<
    { kind: 'idle' } | { kind: 'ok' } | { kind: 'error'; message: string }
  >({ kind: 'idle' });
  const [title, setTitle] = useState(props.note?.title ?? '');
  const [body, setBody] = useState(props.note?.body ?? '');
  const [visibility, setVisibility] = useState<NoteItem['visibility']>(
    props.note?.visibility ?? 'private',
  );
  const [selected, setSelected] = useState<readonly string[]>(props.note?.sharedWith ?? []);
  const uid = useId();
  const locked =
    (props.note !== null && (!props.note.isOwner || props.note.readOnly)) || props.archived;

  function exec(action: () => Promise<NoteActionResult>) {
    start(async () => {
      try {
        const r = await action();
        setStatus(r.ok ? { kind: 'ok' } : { kind: 'error', message: tError(r.error) });
      } catch {
        setStatus({ kind: 'error', message: tError({ message: 'state.error' }) });
      }
    });
  }
  function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    exec(() => props.save({ title, body, visibility }));
  }
  const toggle = (id: string) =>
    setSelected((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  return (
    <section className={styles.page} aria-labelledby={`${uid}-h`}>
      <h1 id={`${uid}-h`} className={styles.title}>
        {props.note === null ? t('notes.new') : props.note.title}
      </h1>
      {props.archived ? (
        <p role="status" className={styles.alertError}>
          {t('notes.archived')}
        </p>
      ) : null}
      {props.note !== null && !props.note.isOwner ? (
        <p role="status" className={styles.muted}>
          {t('notes.readOnly')}
        </p>
      ) : null}
      {locked ? (
        <div className={`${styles.card} ${styles.body}`}>{props.note?.body}</div>
      ) : (
        <form className={styles.form} onSubmit={onSave} aria-busy={pending}>
          <div className={styles.field}>
            <label htmlFor={`${uid}-t`}>{t('notes.fieldTitle')}</label>
            <input
              id={`${uid}-t`}
              className={styles.input}
              value={title}
              maxLength={200}
              required
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`${uid}-b`}>{t('notes.fieldBody')}</label>
            <textarea
              id={`${uid}-b`}
              className={styles.textarea}
              value={body}
              maxLength={50000}
              onChange={(e) => setBody(e.target.value)}
              lang="my"
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={`${uid}-v`}>{t('notes.fieldVisibility')}</label>
            <select
              id={`${uid}-v`}
              className={styles.select}
              value={visibility}
              onChange={(e) =>
                setVisibility(
                  e.target.value === 'shared'
                    ? 'shared'
                    : e.target.value === 'class'
                      ? 'class'
                      : 'private',
                )
              }
            >
              {(['private', 'shared', 'class'] as const).map((v) => (
                <option key={v} value={v}>
                  {t(`notes.visibility.${v}` as NotesKey)}
                </option>
              ))}
            </select>
          </div>
          <p className={styles.muted}>{t('notes.privacyNote')}</p>
          <button type="submit" className="cl-btn" disabled={pending || title.trim() === ''}>
            {pending ? t('notes.saving') : t('notes.save')}
          </button>
        </form>
      )}
      {props.attachments === undefined ? null : (
        <div className={styles.card}>{props.attachments}</div>
      )}
      {props.note === null || locked || props.saveShares === undefined ? null : (
        <fieldset className={styles.card}>
          <legend>{t('notes.sharesTitle')}</legend>
          {props.note.visibility !== 'shared' ? (
            <p className={styles.muted}>{t('notes.sharesNeedShared')}</p>
          ) : props.candidates.length === 0 ? (
            <p className={styles.muted}>{t('notes.sharesNoCandidates')}</p>
          ) : (
            <>
              <div className={styles.checks}>
                {props.candidates.map((c) => (
                  <label key={c.id} className={styles.checkRow}>
                    <input
                      type="checkbox"
                      checked={selected.includes(c.id)}
                      onChange={() => toggle(c.id)}
                    />{' '}
                    {c.label}
                  </label>
                ))}
              </div>
              <button
                type="button"
                className="cl-btn"
                disabled={pending}
                onClick={() =>
                  exec(() => (props.saveShares as NonNullable<typeof props.saveShares>)(selected))
                }
              >
                {t('notes.sharesSave')}
              </button>
            </>
          )}
        </fieldset>
      )}
      {props.remove === undefined || locked ? null : (
        <button
          type="button"
          className="cl-btn cl-btn--ghost"
          disabled={pending}
          onClick={() => exec(props.remove as NonNullable<typeof props.remove>)}
        >
          {t('notes.delete')}
        </button>
      )}
      {status.kind === 'idle' ? (
        <div aria-live="polite" />
      ) : (
        <p
          role={status.kind === 'error' ? 'alert' : 'status'}
          className={status.kind === 'error' ? styles.alertError : styles.alertOk}
        >
          {status.kind === 'error' ? status.message : t('notes.saved')}
        </p>
      )}
    </section>
  );
}
