/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useEffect, useMemo, useState } from 'react';
import { classoraApi } from '@/shared/api-client';
import {
  UPLOAD_SHARINGS,
  type FilePurpose,
  type FileRecord,
  type UploadSharing,
} from '@/shared/contracts';
import { createTranslator, type MessageKey } from '@/shared/i18n';
import { useLocale } from '@/shared/ui';
import { Dialog } from '@/shared/ui/Dialog';
import type { FilesApi } from '../api';
import { formatBytes } from '../format';
import type { UploadTransport } from '../uploader';
import { UploadBox } from '../UploadBox';
import { isPrivateFile, type AttachmentGateway } from './types';

export interface PickerSettings {
  readonly purpose: FilePurpose;
  readonly subjectId?: string | undefined;
  readonly fixedSharing?: boolean;
  readonly allowedSharings?: readonly UploadSharing[] | undefined;
  /** The target is visible to other people, so private files are refused. */
  readonly sharedTarget: boolean;
  readonly gateway?: AttachmentGateway | undefined;
  readonly uploadApi?: FilesApi | undefined;
  readonly transport?: UploadTransport | undefined;
}

type Existing =
  { s: 'loading' } | { s: 'error'; key: MessageKey } | { s: 'ready'; files: readonly FileRecord[] };

export function FilePickerDialog(
  props: PickerSettings & {
    /** File ids already on the target. */
    attached: readonly string[];
    /** Returns a message key when the file could not be attached. */
    onPick: (file: FileRecord) => Promise<MessageKey | null>;
    onClose: () => void;
  },
) {
  const gateway = props.gateway ?? classoraApi;
  const { locale } = useLocale();
  const t = useMemo(() => createTranslator(locale), [locale]);
  const [tab, setTab] = useState<'upload' | 'existing'>('upload');
  const [scope, setScope] = useState<'mine' | 'library'>('mine');
  const [existing, setExisting] = useState<Existing>({ s: 'loading' });
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const allowed = props.sharedTarget
    ? (props.allowedSharings ?? UPLOAD_SHARINGS).filter((s) => s !== 'only_me')
    : props.allowedSharings;

  useEffect(() => {
    if (tab !== 'existing') return;
    let live = true;
    setExisting({ s: 'loading' });
    void gateway.listFiles(scope).then((r) => {
      if (live)
        setExisting(
          r.ok
            ? { s: 'ready', files: r.data.filter((f) => f.uploadState === 'complete') }
            : { s: 'error', key: r.error.messageKey },
        );
    });
    return () => {
      live = false;
    };
  }, [gateway, scope, tab]);

  const pick = async (file: FileRecord): Promise<void> => {
    setBusy(file.id);
    setError(null);
    const failed = await props.onPick(file);
    setBusy(null);
    setError(failed);
  };

  return (
    <Dialog title={t('attach.pickerTitle')} closeLabel={t('shell.close')} onClose={props.onClose}>
      <div className="cl-actions" role="group" aria-label={t('attach.pickerTitle')}>
        {(['upload', 'existing'] as const).map((id) => (
          <button
            key={id}
            type="button"
            className={tab === id ? 'cl-btn' : 'cl-btn cl-btn--ghost'}
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
          >
            {t(`attach.tab.${id}`)}
          </button>
        ))}
      </div>
      {error === null ? null : (
        <p role="alert" className="cl-error">
          {t(error)}
        </p>
      )}
      <div hidden={tab !== 'upload'}>
        <UploadBox
          purpose={props.purpose}
          subjectId={props.subjectId}
          allowedSharings={allowed}
          {...(props.fixedSharing === undefined ? {} : { fixedSharing: props.fixedSharing })}
          api={props.uploadApi}
          transport={props.transport}
          gateway={gateway}
          onUploaded={(record) => void pick(record)}
        />
      </div>
      {tab !== 'existing' ? null : (
        <div className="cl-stack">
          <div className="cl-actions">
            {(['mine', 'library'] as const).map((id) => (
              <button
                key={id}
                type="button"
                className="cl-btn cl-btn--ghost"
                aria-pressed={scope === id}
                onClick={() => setScope(id)}
              >
                {t(`attach.scope.${id}`)}
              </button>
            ))}
          </div>
          {existing.s === 'loading' ? <p role="status">{t('state.loading')}</p> : null}
          {existing.s === 'error' ? (
            <p role="alert" className="cl-error">
              {t(existing.key)}
            </p>
          ) : null}
          {existing.s === 'ready' && existing.files.length === 0 ? (
            <p className="cl-muted">{t('attach.noFiles')}</p>
          ) : null}
          {existing.s === 'ready' ? (
            <ul className="cl-attachlist">
              {existing.files.map((f) => {
                const blocked = props.sharedTarget && isPrivateFile(f);
                const done = props.attached.includes(f.id);
                return (
                  <li key={f.id}>
                    <span className="cl-attach__name">
                      {f.displayName}{' '}
                      <span className="cl-muted">
                        {formatBytes(f.sizeBytes)}
                        {isPrivateFile(f) ? ` · ${t('attach.private')}` : ''}
                      </span>
                    </span>
                    <button
                      type="button"
                      className="cl-btn cl-btn--ghost"
                      disabled={blocked || done || busy !== null}
                      aria-label={`${t('attach.select')}: ${f.displayName}`}
                      onClick={() => void pick(f)}
                    >
                      {done ? t('attach.selected') : t('attach.select')}
                    </button>
                    {blocked ? (
                      <p className="cl-option__reason">{t('attach.privateBlocked')}</p>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
