/** @jsxRuntime automatic @jsxImportSource react */
'use client';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { classoraApi } from '@/shared/api-client';
import type { FileRecord } from '@/shared/contracts';
import { createTranslator, type MessageKey } from '@/shared/i18n';
import { useLocale } from '@/shared/ui';
import { PaperclipIcon } from '@/shared/ui/icons';
import { BoundRows, useAttachments, type AttachmentTargetRef } from './AttachmentList';
import { AttachmentRow } from './AttachmentRow';
import { FilePickerDialog, type PickerSettings } from './FilePickerDialog';
import { draftOf, type DraftAttachment } from './types';

const DEFAULT_MAX = 10;

type FieldProps = PickerSettings & { readonly max?: number; readonly readOnly?: boolean };

/** Attach to something that already exists (lesson, assignment, note): changes are saved immediately. */
export function AttachmentField(props: FieldProps & { readonly target: AttachmentTargetRef }) {
  const gateway = props.gateway ?? classoraApi;
  const state = useAttachments(props.target, gateway);
  const [picking, setPicking] = useState(false);
  /** One Idempotency-Key per file, reused if the person retries after a lost response. */
  const keys = useRef(new Map<string, string>());
  const attached = state.load.s === 'ready' ? state.load.items.map((a) => a.fileId as string) : [];

  const onPick = async (file: FileRecord): Promise<MessageKey | null> => {
    const key = keys.current.get(file.id) ?? crypto.randomUUID();
    keys.current.set(file.id, key);
    const r = await gateway.attach(
      { targetType: props.target.targetType, targetId: props.target.targetId, fileId: file.id },
      key,
    );
    if (!r.ok) return r.error.messageKey;
    keys.current.delete(file.id);
    await state.reload();
    setPicking(false);
    return null;
  };

  return (
    <Frame {...props} count={attached.length} onAdd={() => setPicking(true)}>
      <BoundRows state={state} editable={props.readOnly !== true} />
      {picking ? (
        <FilePickerDialog
          {...props}
          attached={attached}
          onPick={onPick}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </Frame>
  );
}

/** Collect files before the target exists; the ids travel with the submission or message. */
export function DraftAttachmentField(
  props: FieldProps & {
    readonly value: readonly DraftAttachment[];
    readonly onChange: (next: readonly DraftAttachment[]) => void;
  },
) {
  const { locale } = useLocale();
  const t = useMemo(() => createTranslator(locale), [locale]);
  const [picking, setPicking] = useState(false);
  const latest = useRef(props.value);
  latest.current = props.value;
  const max = props.max ?? DEFAULT_MAX;

  const onPick = (file: FileRecord): Promise<MessageKey | null> => {
    const current = latest.current;
    if (current.some((d) => d.fileId === file.id)) return Promise.resolve(null);
    if (current.length >= max) return Promise.resolve('error.attachmentNotAllowed');
    const next = [...current, draftOf(file)];
    latest.current = next; // several uploads can finish before the parent re-renders
    props.onChange(next);
    if (next.length >= max) setPicking(false);
    return Promise.resolve(null);
  };

  return (
    <Frame {...props} count={props.value.length} onAdd={() => setPicking(true)}>
      {props.value.length === 0 ? null : (
        <ul className="cl-attachlist" aria-label={t('attach.title')}>
          {props.value.map((d) => (
            <AttachmentRow
              key={d.fileId}
              fileId={d.fileId}
              name={d.displayName}
              downloadLabel={null}
              removeLabel={t('attach.remove', { name: d.displayName })}
              removeText={t('attach.removeShort')}
              onRemove={() => props.onChange(props.value.filter((x) => x.fileId !== d.fileId))}
            />
          ))}
        </ul>
      )}
      {picking ? (
        <FilePickerDialog
          {...props}
          attached={props.value.map((d) => d.fileId)}
          onPick={onPick}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </Frame>
  );
}

function Frame(props: {
  count: number;
  max?: number;
  readOnly?: boolean;
  onAdd: () => void;
  children: ReactNode;
}) {
  const { locale } = useLocale();
  const t = useMemo(() => createTranslator(locale), [locale]);
  const labelId = useId();
  const max = props.max ?? DEFAULT_MAX;
  return (
    <div className="cl-stack" role="group" aria-labelledby={labelId}>
      <strong id={labelId}>{t('attach.title')}</strong>
      {props.children}
      {props.readOnly === true ? null : (
        <div className="cl-actions">
          <button
            type="button"
            className="cl-btn cl-btn--ghost"
            disabled={props.count >= max}
            onClick={props.onAdd}
          >
            <PaperclipIcon size={18} />
            {t('attach.add')}
          </button>
          {props.count >= max ? (
            <span className="cl-muted">{t('attach.limit', { max })}</span>
          ) : null}
        </div>
      )}
    </div>
  );
}
