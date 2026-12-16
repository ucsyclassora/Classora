/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { ApiError, ClassoraApi } from '../../api-client';
import type { AnnouncementRecord, Subject } from '../../contracts';
import type { MessageKey } from '../../i18n';
import { Dialog } from '../Dialog';
import { LoadingState } from '../states';
import { useLocale } from '../LocaleProvider';
import {
  EMPTY_DRAFT,
  buildAnnouncement,
  draftFromRecord,
  type AnnouncementDraft,
  type DraftField,
} from './announcementForm';

const MAX_PAGES = 10;

async function findRecord(
  api: ClassoraApi,
  id: string,
): Promise<AnnouncementRecord | ApiError | null> {
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const r = await api.listAnnouncements(cursor);
    if (!r.ok) return r.error;
    const hit = r.data.find((a) => a.id === id);
    if (hit !== undefined) return hit;
    if (r.nextCursor === null) break;
    cursor = r.nextCursor;
  }
  return null;
}

/** Create (no `editId`) or edit an announcement. Opened only for `announcements.manage`; the server decides. */
export function AnnouncementComposer(props: {
  api: ClassoraApi;
  editId: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { api, editId } = props;
  const { t } = useLocale();
  const uid = useId();
  const [draft, setDraft] = useState<AnnouncementDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<Partial<Record<DraftField, MessageKey>>>({});
  const [failure, setFailure] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(editId !== null);
  const [subjects, setSubjects] = useState<readonly Subject[]>([]);
  const attempt = useRef<{ key: string; payload: string } | null>(null);

  useEffect(() => {
    let live = true;
    void api.academicYears().then(async (years) => {
      if (!years.ok) return;
      const active = years.data.find((y) => y.status === 'active');
      if (active === undefined) return;
      const list = await api.subjects(active.id);
      if (live && list.ok) setSubjects(list.data.filter((s) => s.isActive));
    });
    return () => {
      live = false;
    };
  }, [api]);

  useEffect(() => {
    if (editId === null) return;
    let live = true;
    void findRecord(api, editId).then((found) => {
      if (!live) return;
      if (found !== null && 'title' in found) {
        setDraft(draftFromRecord(found));
        setLoading(false);
      } else setFailure(found === null ? 'announce.loadFailed' : found.messageKey);
    });
    return () => {
      live = false;
    };
  }, [api, editId]);

  const update = <K extends keyof AnnouncementDraft>(key: K, value: AnnouncementDraft[K]): void =>
    setDraft((d) => ({ ...d, [key]: value }));

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    const built = buildAnnouncement(draft);
    setFailure(null);
    if (!built.ok) return setErrors(built.errors);
    setErrors({});
    setBusy(true);
    let result;
    if (editId === null) {
      // One key per distinct content: retrying the same text cannot create a second announcement.
      const payload = JSON.stringify(built.value);
      if (attempt.current?.payload !== payload)
        attempt.current = { key: crypto.randomUUID(), payload };
      result = await api.createAnnouncement(built.value, attempt.current.key);
    } else {
      result = await api.updateAnnouncement(editId, { ...built.value, notifyMembers: false });
    }
    setBusy(false);
    if (result.ok) props.onSaved();
    else setFailure(result.error.messageKey);
  };

  const errorFor = (field: DraftField) => {
    const key = errors[field];
    return key === undefined ? null : (
      <span id={`${uid}-${field}-error`} className="cl-error" role="alert">
        {t(key)}
      </span>
    );
  };
  const invalid = (field: DraftField) =>
    errors[field] === undefined
      ? {}
      : { 'aria-invalid': true, 'aria-describedby': `${uid}-${field}-error` };

  return (
    <Dialog
      title={t(editId === null ? 'announce.new' : 'announce.editTitle')}
      closeLabel={t('shell.close')}
      onClose={props.onClose}
    >
      {loading ? (
        failure === null ? (
          <LoadingState compact />
        ) : (
          <p role="alert" className="cl-error">
            {t(failure)}
          </p>
        )
      ) : (
        <form className="cl-form" onSubmit={(e) => void submit(e)} noValidate>
          <label className="cl-field">
            <span>{t('announce.title')}</span>
            <input
              className="cl-input"
              value={draft.title}
              maxLength={200}
              autoFocus
              onChange={(e) => update('title', e.target.value)}
              {...invalid('title')}
            />
          </label>
          {errorFor('title')}
          <label className="cl-field">
            <span>{t('announce.body')}</span>
            <textarea
              className="cl-input"
              rows={6}
              value={draft.body}
              maxLength={10000}
              onChange={(e) => update('body', e.target.value)}
              {...invalid('body')}
            />
          </label>
          {errorFor('body')}
          <label className="cl-field">
            <span>{t('announce.audience')}</span>
            <select
              className="cl-input"
              value={draft.audience}
              onChange={(e) =>
                update('audience', e.target.value === 'subject' ? 'subject' : 'class')
              }
            >
              <option value="class">{t('announce.audience.class')}</option>
              <option value="subject">{t('announce.audience.subject')}</option>
            </select>
          </label>
          {draft.audience === 'subject' ? (
            <>
              <label className="cl-field">
                <span>{t('announce.subject')}</span>
                <select
                  className="cl-input"
                  value={draft.subjectId}
                  onChange={(e) => update('subjectId', e.target.value)}
                  {...invalid('subject')}
                >
                  <option value="">{t('announce.chooseSubject')}</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              {errorFor('subject')}
            </>
          ) : null}
          <label className="cl-field">
            <span>{t('announce.tags')}</span>
            <input
              className="cl-input"
              value={draft.tags}
              onChange={(e) => update('tags', e.target.value)}
              {...invalid('tags')}
            />
          </label>
          {errorFor('tags')}
          <label className="cl-check">
            <input
              type="checkbox"
              checked={draft.pinned}
              onChange={(e) => update('pinned', e.target.checked)}
            />
            <span>{t('announce.pinned')}</span>
          </label>
          <label className="cl-field">
            <span>{t('announce.publishAt')}</span>
            <input
              className="cl-input"
              type="datetime-local"
              value={draft.publishAt}
              onChange={(e) => update('publishAt', e.target.value)}
            />
          </label>
          <label className="cl-field">
            <span>{t('announce.expiresAt')}</span>
            <input
              className="cl-input"
              type="datetime-local"
              value={draft.expiresAt}
              onChange={(e) => update('expiresAt', e.target.value)}
              {...invalid('expires')}
            />
          </label>
          {errorFor('expires')}
          {editId === null ? (
            <label className="cl-check">
              <input
                type="checkbox"
                checked={draft.notifyMembers}
                onChange={(e) => update('notifyMembers', e.target.checked)}
              />
              <span>{t('announce.notify')}</span>
            </label>
          ) : null}
          {failure === null ? null : (
            <p role="alert" className="cl-error">
              {t(failure)}
            </p>
          )}
          <div className="cl-actions">
            <button type="button" className="cl-btn cl-btn--ghost" onClick={props.onClose}>
              {t('announce.cancel')}
            </button>
            <button type="submit" className="cl-btn" disabled={busy}>
              {busy
                ? t('announce.saving')
                : t(editId === null ? 'announce.publish' : 'announce.save')}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
