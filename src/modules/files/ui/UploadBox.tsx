/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent } from 'react';
import { classoraApi, type ClassoraApi } from '@/shared/api-client';
import type {
  FilePurpose,
  FileRecord,
  Subject,
  UploadOptionsResponse,
  UploadSharing,
} from '@/shared/contracts';
import { createTranslator, type MessageKey } from '@/shared/i18n';
import { LoadingState, useLocale } from '@/shared/ui';
import { DEFAULT_UPLOAD_POLICY } from '../domain/policy';
import { createFilesApi, type FilesApi } from './api';
import { formatBytes } from './format';
import { FileIcon, UploadIcon } from './icons';
import { createFilesT, errorText, type FilesT } from './messages';
import { createXhrTransport, type UploadTransport } from './uploader';
import { effectiveSharing } from './uploadOptions';
import { useUploads, type UploadItem } from './useUploads';
import styles from './files.module.css';

/** The read endpoints the upload form needs. Injectable so tests can fake them. */
export type UploadGateway = Pick<ClassoraApi, 'uploadOptions' | 'academicYears' | 'subjects'>;

export interface UploadBoxProps {
  readonly purpose: FilePurpose;
  /** Set when the target already belongs to a subject (lesson, assignment, submission). */
  readonly subjectId?: string | undefined;
  /** Submission and message attachments: the purpose decides who sees the file, so there is nothing to choose. */
  readonly fixedSharing?: boolean;
  /** Narrows the server's options to what the attachment target may hold. */
  readonly allowedSharings?: readonly UploadSharing[] | undefined;
  readonly folderId?: string | undefined;
  readonly academicYearId?: string | undefined;
  readonly multiple?: boolean;
  readonly api?: FilesApi | undefined;
  readonly transport?: UploadTransport | undefined;
  readonly gateway?: UploadGateway | undefined;
  readonly onUploaded?: ((record: FileRecord) => void) | undefined;
}

type Options =
  | { readonly s: 'loading' }
  | { readonly s: 'error'; readonly key: MessageKey }
  | { readonly s: 'ready'; readonly data: UploadOptionsResponse };

const LABELS: Readonly<Record<UploadSharing, MessageKey>> = {
  only_me: 'upload.private',
  subject: 'upload.publicSubject',
  class: 'upload.publicClass',
};
const REASONS = {
  DRIVE_NOT_CONNECTED: 'upload.reason.drive',
  OWNER_DRIVE_UNAVAILABLE: 'upload.reason.owner',
  NOT_ALLOWED: 'upload.reason.notAllowed',
} as const;

/** The one upload control of the app, driven by `GET /files/upload-options` (spec §5). */
export function UploadBox(props: UploadBoxProps) {
  const { locale } = useLocale();
  const t = useMemo(() => createTranslator(locale), [locale]);
  const filesT = useMemo(() => createFilesT(locale), [locale]);
  const api = useMemo(() => props.api ?? createFilesApi(), [props.api]);
  const transport = useMemo(() => props.transport ?? createXhrTransport(), [props.transport]);
  const gateway = props.gateway ?? classoraApi;
  const uid = useId();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [options, setOptions] = useState<Options>({ s: 'loading' });
  const [chosen, setChosen] = useState<UploadSharing | null>(null);
  const [pickedSubject, setPickedSubject] = useState('');
  const [subjects, setSubjects] = useState<readonly Subject[]>([]);
  const subjectId = props.subjectId ?? (pickedSubject === '' ? undefined : pickedSubject);
  const { purpose, allowedSharings } = props;
  const request = useRef(0);

  const loadOptions = useCallback(() => {
    const mine = ++request.current;
    setOptions({ s: 'loading' });
    void gateway.uploadOptions(purpose, subjectId).then((r) => {
      if (mine !== request.current) return;
      setOptions(r.ok ? { s: 'ready', data: r.data } : { s: 'error', key: r.error.messageKey });
    });
  }, [gateway, purpose, subjectId]);
  useEffect(loadOptions, [loadOptions]);
  useEffect(() => setChosen(null), [purpose]);

  const visible =
    options.s === 'ready'
      ? options.data.options.filter(
          (o) => allowedSharings === undefined || allowedSharings.includes(o.sharing),
        )
      : [];
  const sharing =
    options.s === 'ready' ? effectiveSharing(options.data, chosen, allowedSharings) : null;
  const needsSubject = sharing === 'subject' && subjectId === undefined;
  // Every choice refused for the same reason (usually: no active academic year yet) is one notice, not three errors.
  const noneAllowed =
    options.s === 'ready' &&
    visible.length > 0 &&
    visible.every((o) => !o.enabled && o.disabledReason === 'NOT_ALLOWED');
  const offersSubject = visible.some((o) => o.sharing === 'subject');

  useEffect(() => {
    if (!offersSubject || props.subjectId !== undefined) return;
    let live = true;
    void gateway.academicYears().then(async (years) => {
      const active = years.ok ? years.data.find((y) => y.status === 'active') : undefined;
      if (active === undefined) return;
      const list = await gateway.subjects(active.id);
      if (live && list.ok) setSubjects(list.data.filter((s) => s.isActive));
    });
    return () => {
      live = false;
    };
  }, [gateway, offersSubject, props.subjectId]);

  const uploads = useUploads({
    api,
    transport,
    purpose,
    sharing: sharing ?? undefined,
    subjectId: sharing === 'subject' ? subjectId : undefined,
    folderId: props.folderId,
    academicYearId: props.academicYearId,
    ...(props.onUploaded === undefined ? {} : { onUploaded: props.onUploaded }),
  });

  const ready = sharing !== null && !needsSubject;
  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setOver(false);
    if (ready) uploads.add(Array.from(e.dataTransfer.files));
  };

  return (
    <div className="cl-stack">
      {options.s === 'loading' ? <LoadingState compact /> : null}
      {options.s === 'error' ? (
        <div role="alert">
          <p className="cl-error">
            {t('upload.unavailable')} — {t(options.key)}
          </p>
          <button type="button" className="cl-btn cl-btn--ghost" onClick={loadOptions}>
            {t('state.retry')}
          </button>
        </div>
      ) : null}
      {noneAllowed ? (
        <p role="status" className="cl-notice">
          {t('upload.reason.noneAllowed')}
        </p>
      ) : null}
      {options.s === 'ready' && !props.fixedSharing && !noneAllowed ? (
        <fieldset className="cl-options">
          <legend>{t('upload.sharing')}</legend>
          {visible.map((o) => (
            <div key={o.sharing}>
              <label className="cl-check">
                <input
                  type="radio"
                  name={`${uid}-sharing`}
                  value={o.sharing}
                  checked={sharing === o.sharing}
                  disabled={!o.enabled}
                  aria-describedby={o.enabled ? undefined : `${uid}-${o.sharing}-why`}
                  onChange={() => setChosen(o.sharing)}
                />
                <span>{t(LABELS[o.sharing])}</span>
              </label>
              {o.enabled ? null : (
                <p id={`${uid}-${o.sharing}-why`} className="cl-option__reason">
                  {t(REASONS[o.disabledReason ?? 'NOT_ALLOWED'])}{' '}
                  {o.disabledReason === 'DRIVE_NOT_CONNECTED' ? (
                    <a href="/drive">{t('upload.connectCta')}</a>
                  ) : null}
                </p>
              )}
            </div>
          ))}
        </fieldset>
      ) : null}
      {options.s === 'ready' && props.fixedSharing && sharing === null && !noneAllowed ? (
        <p role="alert" className="cl-error">
          {t(REASONS[visible.find((o) => !o.enabled)?.disabledReason ?? 'NOT_ALLOWED'])}
        </p>
      ) : null}
      {sharing === 'subject' && props.subjectId === undefined ? (
        <label className="cl-field">
          <span>{t('upload.subject')}</span>
          <select
            className="cl-input"
            value={pickedSubject}
            onChange={(e) => setPickedSubject(e.target.value)}
          >
            <option value="">{t('upload.chooseSubject')}</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div
        className={`cl-drop${over ? ' cl-drop--over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
        aria-disabled={!ready}
        onClick={(e) => {
          if (ready && !(e.target as Element).closest('button, input')) input.current?.click();
        }}
      >
        <UploadIcon />
        <button
          type="button"
          className="cl-btn"
          disabled={!ready}
          onClick={() => input.current?.click()}
        >
          {t('upload.choose')}
        </button>
        <input
          ref={input}
          type="file"
          multiple={props.multiple !== false}
          hidden
          data-testid="file-input"
          onChange={(e) => {
            if (ready) uploads.add(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <span>{t('upload.drop')}</span>
        {options.s === 'ready' && !ready && !noneAllowed ? (
          <strong className="cl-error">
            {needsSubject
              ? t('upload.chooseSubject')
              : t(REASONS[visible.find((o) => !o.enabled)?.disabledReason ?? 'NOT_ALLOWED'])}
          </strong>
        ) : null}
        <small>
          {t('upload.limits', { size: formatBytes(DEFAULT_UPLOAD_POLICY.maxFileBytes) })}
        </small>
      </div>
      {uploads.items.length > 0 ? (
        <ul className={styles.list} aria-label={t('upload.title')}>
          {uploads.items.map((i) => (
            <UploadRow
              key={i.id}
              t={filesT}
              item={i}
              onCancel={() => uploads.cancel(i.id)}
              onRetry={() => uploads.retry(i.id)}
              onDismiss={() => uploads.dismiss(i.id)}
            />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function UploadRow(props: {
  t: FilesT;
  item: UploadItem;
  onCancel: () => void;
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const { t, item } = props;
  const active =
    item.state === 'queued' ||
    item.state === 'preparing' ||
    item.state === 'uploading' ||
    item.state === 'verifying';
  const label =
    item.state === 'uploading'
      ? t('files.upload.state.uploading', { percent: item.percent })
      : t(`files.upload.state.${item.state}`);
  const err =
    item.errorKey === null
      ? null
      : item.errorKey.startsWith('rejected.')
        ? t(`files.upload.${item.errorKey as 'rejected.type' | 'rejected.size'}`)
        : errorText(t, item.errorKey);
  return (
    <li className={styles.item}>
      <div className={styles.row}>
        <span className={`${styles.name} ${styles.grow}`}>
          <FileIcon />
          {item.name}
        </span>
        <span className={styles.meta}>{formatBytes(item.size)}</span>
      </div>
      {active ? (
        <div
          className={styles.progress}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={item.percent}
          aria-label={item.name}
        >
          <div className={styles.progressBar} style={{ width: `${String(item.percent)}%` }} />
        </div>
      ) : null}
      <div className={styles.row}>
        <span role="status" className={styles.meta}>
          {label}
        </span>
        {err !== null ? (
          <p className={styles.error} role="alert">
            {err}
          </p>
        ) : null}
        <span className={styles.actions}>
          {active ? (
            <button type="button" className={styles.btn} onClick={props.onCancel}>
              {t('files.upload.cancel')}
            </button>
          ) : null}
          {item.state === 'failed' &&
          item.errorKey !== null &&
          !item.errorKey.startsWith('rejected.') ? (
            <button type="button" className={styles.btn} onClick={props.onRetry}>
              {t('files.upload.retry')}
            </button>
          ) : null}
          {!active ? (
            <button type="button" className={styles.btn} onClick={props.onDismiss}>
              {t('files.upload.dismiss')}
            </button>
          ) : null}
        </span>
      </div>
    </li>
  );
}
